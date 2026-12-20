import { z } from 'zod';
import type { Embedder } from './contracts.js';

/** An embedder that says which model it is and can embed many texts in one request. */
export interface DocumentEmbedder extends Embedder {
  readonly provider: string;
  readonly model: string;
  /** Vectors in the order of `texts`. `tokens` is what the provider billed, or null if it did not say. */
  embedMany(texts: string[]): Promise<{ vectors: number[][]; tokens: number | null }>;
}

export function validateVector(vector: number[], dimensions: number): void {
  if (!Array.isArray(vector) || !Number.isSafeInteger(dimensions) || dimensions < 1 || vector.length !== dimensions) throw new Error('dimension mismatch');
  if (vector.some(x => !Number.isFinite(x))) throw new Error('nonfinite vector');
  if (!vector.some(x => x !== 0)) throw new Error('zero vector');
}

const OFFICIAL_BASE = 'https://api.openai.com/v1';
function officialBase(value: string): string {
  if (value.replace(/\/+$/, '') !== OFFICIAL_BASE) throw new Error('OPENAI_BASE_URL must be the official HTTPS OpenAI endpoint');
  return OFFICIAL_BASE;
}

export interface EmbeddingConfig {
  apiKey: string | undefined; // only needed when something has to be embedded
  model: string;
  baseUrl: string;
}

/** Reads the embedding settings from the environment. A missing key fails only when a request needs it. */
export function embeddingConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EmbeddingConfig {
  return {
    apiKey: env.OPENAI_API_KEY?.trim() || undefined,
    model: env.EMBEDDING_MODEL?.trim() || 'text-embedding-3-small',
    baseUrl: officialBase(env.OPENAI_BASE_URL?.trim() || OFFICIAL_BASE),
  };
}

// OpenAI list prices in USD per million input tokens, read on 2026-12-16.
const PRICE_PER_MILLION: Record<string, number> = {
  'text-embedding-3-small': 0.02,
  'text-embedding-3-large': 0.13,
};

/** Cost at list price, or null when the price or token count is unknown. */
export function listPriceUsd(model: string, tokens: number | null): number | null {
  const price = PRICE_PER_MILLION[model];
  return price === undefined || tokens === null ? null : (tokens / 1_000_000) * price;
}

const EmbeddingResponseSchema = z.object({
  data: z.array(z.object({ index: z.int(), embedding: z.array(z.number()).min(1) })),
  usage: z.object({ prompt_tokens: z.int() }).optional(),
});

/** Questions and emails both go through here, so they always use the same model. */
export function createOpenAIEmbedder(config: EmbeddingConfig, fetchFn: typeof fetch = fetch): DocumentEmbedder {
  const baseUrl = officialBase(config.baseUrl);
  async function embedMany(texts: string[]) {
    if (!config.apiKey) throw new Error('OPENAI_API_KEY is not set (see .env.example)');
    const response = await fetchFn(`${baseUrl}/embeddings`, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({ model: config.model, input: texts, encoding_format: 'float' }),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`OpenAI embeddings failed: ${await describeFailure(response)}`);

    const { data, usage } = EmbeddingResponseSchema.parse(await response.json());
    const vectors = texts.map((_, i) => data.find((item) => item.index === i)?.embedding);
    if (data.length !== texts.length || vectors.includes(undefined)) {
      throw new Error(`OpenAI returned ${data.length} embeddings for ${texts.length} texts`);
    }
    const ordered = vectors as number[][];
    for (const vector of ordered) validateVector(vector, ordered[0].length);
    return { vectors: ordered, tokens: usage?.prompt_tokens ?? null };
  }

  return {
    provider: 'openai',
    model: config.model,
    embedMany,
    embed: async (text) => (await embedMany([text])).vectors[0],
  };
}

/** Status plus OpenAI's error code. Its message is left out because it can repeat part of the key. */
async function describeFailure(response: Response): Promise<string> {
  const body = (await response.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  const code = typeof body?.error?.code === 'string' ? ` (${body.error.code})` : '';
  const hint =
    response.status === 401 ? '; check OPENAI_API_KEY'
    : response.status === 429 ? '; rate limit reached, or the account has no quota left'
    : '';
  return `HTTP ${response.status}${code}${hint}`;
}
