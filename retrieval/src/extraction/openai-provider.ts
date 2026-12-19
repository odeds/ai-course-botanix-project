import { z } from 'zod';
import { createHash } from 'node:crypto';
import { callStructured, strictJsonSchema, type OpenAIConfig } from '../shared/openai-structured.js';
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

const TRANSPORT_INSTRUCTION = '\n\nFor this API transport only, use null for unknown or inapplicable optional fields instead of omitting them. All schema properties must be present.';
export function openAIFingerprint(config: OpenAIConfig): string {
  return createHash('sha256').update(JSON.stringify(['responses-v1',config.model,config.maxOutputTokens,TRANSPORT_INSTRUCTION,strictJsonSchema(WireSchema)])).digest('hex');
}

function omitNulls<T extends object>(value: T) {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null));
}

export class OpenAIProvider implements LLMProvider {
  constructor(private readonly config: OpenAIConfig, private readonly request: typeof fetch = fetch) {}

  async generate(prompt: ExtractionPrompt): Promise<Generation> {
    const result = await callStructured(
      this.config,
      { system: prompt.system + TRANSPORT_INSTRUCTION, user: prompt.user },
      { name: 'extraction', schema: WireSchema },
      this.request,
    );
    return {
      output: { entities: result.output.entities.map(omitNulls), claims: result.output.claims.map(omitNulls) },
      model: result.model,
      usage: result.usage,
    };
  }
}
