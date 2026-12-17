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
export function validateVector(vector: number[], dimensions: number): void {
  if (!Array.isArray(vector) || !Number.isSafeInteger(dimensions) || dimensions < 1 || vector.length !== dimensions) throw new Error('dimension mismatch');
  if (vector.some(x => !Number.isFinite(x))) throw new Error('nonfinite vector');
  if (!vector.some(x => x !== 0)) throw new Error('zero vector');
}

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length || !a.length) throw new Error(`dimension mismatch: ${a.length} and ${b.length}`);
  validateVector(a, a.length);
  validateVector(b, a.length);
  // Scale before computing norms to avoid overflow/underflow.
  const unit = (v: number[]) => {
    const scale = v.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
    const scaled = v.map(x => x / scale);
    const norm = Math.sqrt(scaled.reduce((sum, x) => sum + x*x, 0));
    return scaled.map(x => x / norm);
  };
  const x = unit(a), y = unit(b);
  return Math.max(-1, Math.min(1, x.reduce((sum, value, i) => sum + value*y[i], 0)));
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
    validateVector(entry.vector, index.dimensions);
    return { messageId: document.id, vector: entry.vector };
  });

  return {
    async search(question, k) {
      if (!question.trim()) return topHits([], k);
      const questionVector = await embedder.embed(question);
      validateVector(questionVector, index.dimensions);
      return topHits(
        vectors.map(({ messageId, vector }) => ({ messageId, score: cosine(questionVector, vector) })),
        k,
      );
    },
  };
}
