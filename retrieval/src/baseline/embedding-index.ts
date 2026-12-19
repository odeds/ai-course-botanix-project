import { mkdir, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { textHash, type MessageDocument } from './documents.js';
import { validateVector, type DocumentEmbedder } from '../shared/openai-embedder.js';

/** Committed to Git, so teammates can use the vectors without paying to embed the emails again. */
export const INDEX_FILE = fileURLToPath(new URL('../../data/embeddings.json', import.meta.url));

export const EmbeddingIndexSchema = z.object({
  provider: z.string(),
  model: z.string(),
  dimensions: z.int().min(1),
  entries: z.record(z.string(), z.object({ textHash: z.string(), vector: z.array(z.number()) })),
}).superRefine((index, ctx) => {
  for (const [id, entry] of Object.entries(index.entries)) {
    try { validateVector(entry.vector, index.dimensions); }
    catch (error) { ctx.addIssue({ code: 'custom', path: ['entries', id, 'vector'], message: String(error) }); }
  }
});

export type EmbeddingIndex = z.infer<typeof EmbeddingIndexSchema>;

export interface IndexResult {
  index: EmbeddingIndex;
  embedded: number; // messages sent to the provider in this run
  reused: number; // messages taken from the cache
  tokens: number | null; // billed in this run
}

/**
 * Embeds every document, reusing cached vectors whose model and text are unchanged.
 * A different model reuses nothing: vectors from two models cannot be compared.
 */
export async function buildEmbeddingIndex(
  documents: MessageDocument[],
  embedder: DocumentEmbedder,
  previous: EmbeddingIndex | null = null,
): Promise<IndexResult> {
  const { provider, model } = embedder;
  const cached = previous?.provider === provider && previous.model === model ? EmbeddingIndexSchema.parse(previous).entries : {};

  const entries: EmbeddingIndex['entries'] = {};
  const pending: { id: string; text: string; hash: string }[] = [];
  for (const { id, searchText } of documents) {
    const hash = textHash(searchText);
    if (cached[id]?.textHash === hash) entries[id] = cached[id];
    else pending.push({ id, text: searchText, hash });
  }
  const reused = documents.length - pending.length;

  let tokens: number | null = 0;
  if (pending.length > 0) {
    const result = await embedder.embedMany(pending.map((p) => p.text));
    if (result.vectors.length !== pending.length) throw new Error('embedding batch size mismatch');
    const dimensions = Object.values(entries)[0]?.vector.length ?? result.vectors[0]?.length;
    for (const vector of result.vectors) validateVector(vector, dimensions);
    tokens = result.tokens;
    pending.forEach((p, i) => (entries[p.id] = { textHash: p.hash, vector: result.vectors[i] }));
  }

  const sizes = new Set(Object.values(entries).map((entry) => entry.vector.length));
  if (sizes.size !== 1) throw new Error(`expected one embedding dimension, got ${[...sizes].join(', ') || 'none'}`);
  const [dimensions] = sizes;
  return { index: { provider, model, dimensions, entries }, embedded: pending.length, reused, tokens };
}

/** Returns null when no index has been built yet. */
export async function readEmbeddingIndex(path = INDEX_FILE): Promise<EmbeddingIndex | null> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
  try {
    return EmbeddingIndexSchema.parse(JSON.parse(text));
  } catch (error) {
    throw new Error(`${path} is damaged; delete it and run npm run index`, { cause: error });
  }
}

export async function writeEmbeddingIndex(index: EmbeddingIndex, path = INDEX_FILE): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const validated = EmbeddingIndexSchema.parse(index);
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(validated), { flag: 'wx' });
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}
