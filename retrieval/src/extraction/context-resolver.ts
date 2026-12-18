import { z } from 'zod';
import type { EmailThread } from '../import/schema.js';
import { ExtractionResultSchema, EvidenceSchema, EntityKindSchema, type ExtractedEntity } from './schema.js';
import { sourceActor } from './source-actor.js';
import { checkEvidence } from './evidence.js';
import { normalizeName } from './exact-matcher.js';
import type { IdentityRegistry, CanonicalEntity } from './identity-registry.js';

const NonBlank = z.string().refine(s => s.trim().length > 0);
export const IdentityDecisionSchema = z.strictObject({
  threadId: NonBlank, name: NonBlank, kind: EntityKindSchema,
  form: z.enum(['seed', 'fresh', 'dried', 'other']).optional(),
  canonicalId: NonBlank, evidence: EvidenceSchema,
  reviewedBy: NonBlank, reviewedAt: z.iso.date(),
});
export const IdentityReviewsSchema = z.strictObject({
  version: NonBlank, registryVersion: NonBlank,
  decisions: z.array(IdentityDecisionSchema),
});
type Decision = z.infer<typeof IdentityDecisionSchema>;
type Evidence = z.infer<typeof EvidenceSchema>;
type Reason = 'no-match' | 'kind-mismatch' | 'form-mismatch' | 'unknown-form' |
  'ambiguous' | 'context-required' | 'no-evidence' | 'review-conflict' | 'review-not-applicable';
type Base = { threadId: string; mention: ExtractedEntity; evidence: Evidence[]; candidateIds: string[] };
export type IdentityResolution = Base & (
  | { status: 'matched'; canonicalId: string; method: 'reviewed-context' | 'booking-code' | 'source-message' }
  | { status: 'unresolved'; reason: Reason }
);

function compatible(mention: ExtractedEntity, entity: CanonicalEntity): boolean {
  return mention.kind === entity.kind &&
    (entity.kind !== 'product' || (mention.form !== undefined && mention.form !== 'unknown' && entity.form === mention.form));
}
function names(entity: CanonicalEntity): string[] {
  return [entity.name, ...entity.aliases].map(normalizeName);
}
function ids(entities: CanonicalEntity[]): string[] {
  return [...new Set(entities.map(e => e.id))].sort();
}

/** Reviews are trusted, manually maintained inputs, never model outputs. */
export function createContextResolver(registry: IdentityRegistry, rawReviews: unknown) {
  const reviews = IdentityReviewsSchema.parse(rawReviews);
  if (reviews.registryVersion !== registry.version) throw new Error('Review registry version mismatch');
  const entities = registry.all();
  for (const decision of reviews.decisions) {
    const target = registry.get(decision.canonicalId);
    if (!target || !compatible({ ...decision, localId: 'review' }, target) ||
        !names(target).includes(normalizeName(decision.name)) ||
        (decision.kind !== 'product' && decision.form !== undefined)) {
      throw new Error('Invalid reviewed identity target: ' + decision.canonicalId);
    }
  }

  return (thread: EmailThread, rawResult: unknown): IdentityResolution[] => {
    const parsed = ExtractionResultSchema.parse(rawResult);
    const checked = checkEvidence(thread, parsed);
    const messages = new Map(thread.messages.map(m => [m.message_id, m]));
    return parsed.entities.map(mention => {
      const name = normalizeName(mention.name);
      const named = entities.filter(e => names(e).includes(name));
      const sameKind = named.filter(e => e.kind === mention.kind);
      const candidates = sameKind.filter(e => compatible(mention, e));
      const evidence: Evidence[] = [];
      for (const claim of checked.result.claims) {
        if (![claim.subjectId, claim.objectId, ...claim.contextIds].includes(mention.localId)) continue;
        for (const item of claim.evidence) {
          if (!evidence.some(e => e.messageId === item.messageId && e.quote === item.quote)) evidence.push(item);
        }
      }
      const base: Base = { threadId: thread.thread_id, mention, evidence, candidateIds: ids(candidates) };
      const unresolved = (reason: Reason, pool = candidates): IdentityResolution =>
        ({ ...base, candidateIds: ids(pool), status: 'unresolved', reason });
      if (mention.kind === 'source_actor') {
        const messageId = mention.sourceMessageId!;
        if (!messages.has(messageId) || !evidence.some(e => e.messageId === messageId)) return unresolved('no-evidence', []);
        const actor = sourceActor(thread.thread_id, messageId);
        return { ...base, candidateIds: [actor.id], status: 'matched', canonicalId: actor.id, method: 'source-message' };
      }
      if (!named.length) return unresolved('no-match', []);
      if (!sameKind.length) return unresolved('kind-mismatch', named);
      if (mention.kind === 'product' && (!mention.form || mention.form === 'unknown')) return unresolved('unknown-form', sameKind);
      if (!candidates.length) return unresolved('form-mismatch', sameKind);
      if (!evidence.length) return unresolved('no-evidence');

      const scoped = reviews.decisions.filter(d => d.threadId === thread.thread_id &&
        normalizeName(d.name) === name && d.kind === mention.kind && d.form === mention.form);
      // Require exact reviewed text in the source AND within evidence attached to this mention.
      // A review in another thread or an unrelated quote cannot authorize a link.
      const applicable = scoped.filter(d => messages.get(d.evidence.messageId)?.body.includes(d.evidence.quote) &&
        evidence.some(e => e.messageId === d.evidence.messageId && e.quote.includes(d.evidence.quote)));
      const targets = [...new Set(applicable.map(d => d.canonicalId))];
      if (targets.length > 1) return unresolved('review-conflict');
      if (targets.length === 1) return { ...base, status: 'matched', canonicalId: targets[0], method: 'reviewed-context' };
      if (scoped.length) return unresolved('review-not-applicable');

      const uncertain = sameKind.filter(e => e.kind === 'product' && e.form === 'unknown');
      if (candidates.length > 1 || uncertain.length) return unresolved('ambiguous', [...candidates, ...uncertain]);
      // Booking codes must be literal tokens in accepted claim evidence, not just model names.
      if (mention.kind === 'booking' && /^pu-[0-9]+$/.test(name) &&
          normalizeName(candidates[0].name) === name &&
          evidence.some(e => new RegExp('(?:^|[^a-z0-9_-])' + name + '(?:$|[^a-z0-9_-])', 'i').test(e.quote))) {
        return { ...base, status: 'matched', canonicalId: candidates[0].id, method: 'booking-code' };
      }
      return unresolved('context-required');
    });
  };
}
