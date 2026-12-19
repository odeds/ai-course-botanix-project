import { z } from 'zod';

const RESPONSES_URL = 'https://api.openai.com/v1/responses';
const DEFAULT_TIMEOUT_MS = 60000;
const MAX_TIMEOUT_MS = 300000;
const DEFAULT_MAX_OUTPUT_TOKENS = 4096;

export interface OpenAIConfig {
  apiKey: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
}

export function openAIConfigFromEnv(env: NodeJS.ProcessEnv = process.env): OpenAIConfig {
  const apiKey = env.OPENAI_API_KEY?.trim();
  const model = env.OPENAI_MODEL?.trim();
  if (!apiKey) throw new Error('OPENAI_API_KEY is required');
  if (!model) throw new Error('OPENAI_MODEL is required');
  const timeoutMs = Number(env.OPENAI_TIMEOUT_MS ?? String(DEFAULT_TIMEOUT_MS));
  const maxOutputTokens = Number(env.OPENAI_MAX_OUTPUT_TOKENS ?? String(DEFAULT_MAX_OUTPUT_TOKENS));
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT_MS) throw new Error('Invalid OPENAI_TIMEOUT_MS');
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) throw new Error('Invalid OPENAI_MAX_OUTPUT_TOKENS');
  return { apiKey, model, timeoutMs, maxOutputTokens };
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface StructuredPrompt {
  system: string;
  user: string;
}

export interface StructuredFormat<S extends z.ZodType> {
  name: string;
  schema: S;
}

export interface StructuredResult<T> {
  output: T;
  model: string;
  usage: TokenUsage | null;
}

/** OpenAI strict mode requires every property to be present; use nullable fields for absence. */
export function strictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _dialect, ...jsonSchema } = z.toJSONSchema(schema);
  return jsonSchema;
}

const EnvelopeSchema = z.object({
  status: z.string(), model: z.string().min(1),
  output: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({
      type: z.string(), text: z.string().optional(),
    })).optional(),
  })).optional(),
  usage: z.object({
    input_tokens: z.number().int().nonnegative(),
    output_tokens: z.number().int().nonnegative(),
    total_tokens: z.number().int().nonnegative(),
  }).nullish(),
});

class OpenAIHttpError extends Error {
  constructor(status: number) { super('OpenAI HTTP ' + status); }
}

async function postResponses(config: OpenAIConfig, body: unknown, request: typeof fetch): Promise<unknown> {
  const signal = AbortSignal.timeout(config.timeoutMs);
  try {
    const response = await request(RESPONSES_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + config.apiKey, 'Content-Type': 'application/json' },
      signal,
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new OpenAIHttpError(response.status);
    return await response.json();
  } catch (error) {
    if (signal.aborted) throw new Error('OpenAI request timed out');
    if (error instanceof OpenAIHttpError) throw error;
    throw new Error('OpenAI request or response decoding failed');
  }
}

function readOutputText(payload: unknown): { text: string; model: string; usage: TokenUsage | null } {
  let usage: TokenUsage | null = null;
  const envelope = EnvelopeSchema.safeParse(payload);
  if (!envelope.success) throw new Error('Invalid OpenAI response envelope');
  const result = envelope.data;
  if (result.status !== 'completed') throw new Error('OpenAI response not completed');
  const messages = (result.output ?? []).filter(item => item.type === 'message');
  const parts = messages.flatMap(item => item.content ?? []);
  if (parts.some(part => part.type === 'refusal')) throw new Error('OpenAI refused the request');
  const texts = parts.filter(part => part.type === 'output_text');
  if (texts.length !== 1 || !texts[0].text) throw new Error('Expected one OpenAI output text');
  if (result.usage) {
    usage = {
      inputTokens: result.usage.input_tokens,
      outputTokens: result.usage.output_tokens,
      totalTokens: result.usage.total_tokens,
    };
  }
  return { text: texts[0].text, model: result.model, usage };
}

/**
 * One Responses API call with a strict JSON schema. Errors never echo upstream bodies, headers or
 * transport messages, because they can contain the key.
 */
export async function callStructured<S extends z.ZodType>(
  config: OpenAIConfig,
  prompt: StructuredPrompt,
  format: StructuredFormat<S>,
  request: typeof fetch = fetch,
): Promise<StructuredResult<z.infer<S>>> {
  let decoded: unknown;
  const payload = await postResponses(config, {
    model: config.model, store: false,
    max_output_tokens: config.maxOutputTokens,
    input: [
      { role: 'system', content: prompt.system },
      { role: 'user', content: prompt.user },
    ],
    text: { format: { type: 'json_schema', name: format.name, strict: true, schema: strictJsonSchema(format.schema) } },
  }, request);
  const { text, model, usage } = readOutputText(payload);
  try {
    decoded = JSON.parse(text);
  } catch {
    throw new Error('Invalid model JSON');
  }
  const parsed = format.schema.safeParse(decoded);
  if (!parsed.success) throw new Error('Invalid structured model output');
  return { output: parsed.data, model, usage };
}
