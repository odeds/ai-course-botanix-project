import type { Embedder, Retriever } from '../shared/contracts.js';
import { textHash, type MessageDocument } from './documents.js';
import type { EmbeddingIndex } from './embedding-index.js';
import { topHits } from './rank.js';

/** An embedder that says which model it is and can embed many texts in one request. */
export interface DocumentEmbedder extends Embedder {
  readonly provider: string;
  readonly model: string;
  /** Vectors in the order of `texts`. `tokens` is what the provider billed, or null if it did not say. */
  embedMany(texts: string[]): Promise<{ vectors: number[][]; tokens: number | null }>;
}

/** Cosine of the angle between two vectors: 1 = same direction, 0 = unrelated. Vector length is ignored. */
export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) throw new Error(`dimension mismatch: ${a.length} and ${b.length}`);
  const dot = a.reduce((sum, x, i) => sum + x * b[i], 0);
  const norm = (v: number[]) => Math.sqrt(v.reduce((sum, x) => sum + x * x, 0));
  const denominator = norm(a) * norm(b);
  if (!denominator) throw new Error('zero vector');
  return dot / denominator;
}

/**
 * Exact cosine search: compares the question with every email. Unlike keyword search it always
 * returns k hits when there are k emails, however unrelated they are.
 */
export function createVectorRetriever(
  documents: MessageDocument[],
  index: EmbeddingIndex,
  embedder: DocumentEmbedder,
): Retriever {
  if (index.provider !== embedder.provider || index.model !== embedder.model) {
    throw new Error(
      `index was built with ${index.provider}/${index.model} but questions would use ` +
        `${embedder.provider}/${embedder.model}; run npm run index`,
    );
  }
  const vectors = documents.map((document) => {
    const entry = index.entries[document.id];
    if (entry?.textHash !== textHash(document.searchText)) {
      throw new Error(`no current embedding for ${document.id}; run npm run index`);
    }
    return { messageId: document.id, vector: entry.vector };
  });

  return {
    async search(question, k) {
      if (!question.trim()) return topHits([], k);
      const questionVector = await embedder.embed(question);
      return topHits(
        vectors.map(({ messageId, vector }) => ({ messageId, score: cosine(questionVector, vector) })),
        k,
      );
    },
  };
}
