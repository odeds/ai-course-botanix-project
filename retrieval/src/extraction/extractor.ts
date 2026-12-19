import type { EmailThread } from '../import/schema.js';
import { buildExtractionPrompt } from './prompt.js';
import type { TokenUsage } from '../shared/openai-structured.js';
import type { Generation, LLMProvider } from './provider.js';
import { ExtractionResultSchema, type ExtractionResult } from './schema.js';
import { validatePredicate } from './predicates.js';
import { checkEvidence, type EvidenceIssue } from './evidence.js';

export interface ExtractionRun {
  result: ExtractionResult;
  model: string;
  promptVersion: string;
  usage: TokenUsage | null;
  evidenceStatus: 'literal-checked';
  rejectedClaims: { claimIndex: number; claim: ExtractionResult['claims'][number]; issues: EvidenceIssue[] }[];
}

export class ExtractionValidationError extends Error {
  constructor(public readonly stage: 'schema' | 'predicate', public readonly details: string[], public readonly generation: Generation) {
    super('Extraction failed ' + stage + ' validation');
  }
}

/** Literal source checks are not semantic entailment or persistence. */
export async function extract(thread: EmailThread, provider: LLMProvider): Promise<ExtractionRun> {
  const prompt = buildExtractionPrompt(thread);
  const generation = await provider.generate(prompt);
  const parsed = ExtractionResultSchema.safeParse(generation.output);
  if (!parsed.success) {
    throw new ExtractionValidationError('schema', parsed.error.issues.map(i => i.path.join('.') + ': ' + i.message), generation);
  }
  const result = parsed.data;
  const errors = result.claims.flatMap((claim, i) =>
    validatePredicate(claim, result.entities).map(error => 'claims.' + i + ': ' + error));
  if (errors.length) throw new ExtractionValidationError('predicate', errors, generation);
  const checked = checkEvidence(thread, result);
  const rejectedClaims = result.claims.flatMap((claim, claimIndex) => {
    const issues = checked.issues.filter(issue => issue.claimIndex === claimIndex);
    return issues.length ? [{ claimIndex, claim, issues }] : [];
  });
  return { result: checked.result, model: generation.model, promptVersion: generation.promptVersion ?? prompt.version, usage: generation.usage, evidenceStatus: 'literal-checked', rejectedClaims };
}
