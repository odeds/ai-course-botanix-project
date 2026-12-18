import { z } from 'zod';
import { createHash } from 'node:crypto';
import { PREDICATES } from './predicates.js';
import { EntityKindSchema, ModalitySchema } from './schema.js';
import type { ExtractionPrompt } from './prompt.js';
import type { Generation, LLMProvider } from './provider.js';

// OpenAI strict schemas require every property. Nullable fields represent absence
// on the wire; the application schema uses omitted optional fields instead.
const WireSchema = z.strictObject({
  entities: z.array(z.strictObject({
    localId: z.string(), name: z.string(), kind: EntityKindSchema,
    form: z.enum(['seed', 'fresh', 'dried', 'other', 'unknown']).nullable(),
    sourceMessageId: z.string().nullable(),
  })),
  claims: z.array(z.strictObject({
    predicate: z.enum(Object.keys(PREDICATES) as [string, ...string[]]),
    subjectId: z.string(), objectId: z.string().nullable(),
    contextIds: z.array(z.string()), value: z.string().nullable(),
    quantity: z.number().nullable(), unit: z.string().nullable(),
    period: z.string().nullable(), eventDate: z.string().nullable(),
    assertedAt: z.string(), modality: ModalitySchema,
    evidence: z.array(z.strictObject({ messageId: z.string(), quote: z.string() })),
  })),
});
const { $schema: _dialect, ...wireJsonSchema } = z.toJSONSchema(WireSchema);

const TRANSPORT_INSTRUCTION = '\n\nFor this API transport only, use null for unknown or inapplicable optional fields instead of omitting them. All schema properties must be present.';
export function openAIFingerprint(config: OpenAIConfig): string {
  return createHash('sha256').update(JSON.stringify(['responses-v1',config.model,config.maxOutputTokens,TRANSPORT_INSTRUCTION,wireJsonSchema])).digest('hex');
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
  const timeoutMs = Number(env.OPENAI_TIMEOUT_MS ?? '60000');
  const maxOutputTokens = Number(env.OPENAI_MAX_OUTPUT_TOKENS ?? '4096');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300000) throw new Error('Invalid OPENAI_TIMEOUT_MS');
  if (!Number.isSafeInteger(maxOutputTokens) || maxOutputTokens < 1) throw new Error('Invalid OPENAI_MAX_OUTPUT_TOKENS');
  return { apiKey, model, timeoutMs, maxOutputTokens };
}

function omitNulls<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null));
}

export class OpenAIProvider implements LLMProvider {
  constructor(private readonly config: OpenAIConfig, private readonly request: typeof fetch = fetch) {}

  async generate(prompt: ExtractionPrompt): Promise<Generation> {
    const signal = AbortSignal.timeout(this.config.timeoutMs);
    let payload: unknown;
    try {
      const response = await this.request('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + this.config.apiKey, 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: this.config.model, store: false,
          max_output_tokens: this.config.maxOutputTokens,
          input: [
            { role: 'system', content: prompt.system + TRANSPORT_INSTRUCTION },
            { role: 'user', content: prompt.user },
          ],
          text: { format: { type: 'json_schema', name: 'extraction', strict: true, schema: wireJsonSchema } },
        }),
      });
      if (!response.ok) throw new OpenAIHttpError(response.status);
      payload = await response.json();
    } catch (error) {
      if (signal.aborted) throw new Error('OpenAI request timed out');
      if (error instanceof OpenAIHttpError) throw error;
      // Do not echo upstream bodies, headers or transport errors containing secrets.
      throw new Error('OpenAI request or response decoding failed');
    }
    const envelope = EnvelopeSchema.safeParse(payload);
    if (!envelope.success) throw new Error('Invalid OpenAI response envelope');
    const result = envelope.data;
    if (result.status !== 'completed') throw new Error('OpenAI response not completed');
    const parts = (result.output ?? []).filter(item => item.type === 'message').flatMap(item => item.content ?? []);
    if (parts.some(part => part.type === 'refusal')) throw new Error('OpenAI refused extraction');
    const texts = parts.filter(part => part.type === 'output_text');
    if (texts.length !== 1 || !texts[0].text) throw new Error('Expected one OpenAI output text');
    let decoded: unknown;
    try { decoded = JSON.parse(texts[0].text); } catch { throw new Error('Invalid model JSON'); }
    const wire = WireSchema.safeParse(decoded);
    if (!wire.success) throw new Error('Invalid structured model output');
    return {
      output: { entities: wire.data.entities.map(omitNulls), claims: wire.data.claims.map(omitNulls) },
      model: result.model,
      usage: result.usage ? {
        inputTokens: result.usage.input_tokens,
        outputTokens: result.usage.output_tokens,
        totalTokens: result.usage.total_tokens,
      } : null,
    };
  }
}

class OpenAIHttpError extends Error {
  constructor(status: number) { super('OpenAI HTTP ' + status); }
}
