import { createHash } from 'node:crypto';
import type { EmailThread } from '../import/schema.js';
import { EventDateSchema, ExtractionResultSchema, type ExtractedClaim } from './schema.js';
import { validatePredicate } from './predicates.js';
import { checkEvidence, type EvidenceIssue } from './evidence.js';
import { createContextResolver, IdentityReviewsSchema, type IdentityResolution } from './context-resolver.js';
import { sourceActor } from './source-actor.js';
import { IdentityRegistry, type CanonicalEntity } from './identity-registry.js';

export type CanonicalClaim = ExtractedClaim & { id: string; resolutionIncomplete?: boolean };
export type RejectedResolution = {
  claimIndex: number;
  claim: ExtractedClaim;
  reason: 'invalid-evidence' | 'unresolved-roles' | 'canonical-predicate';
  unresolvedLocalIds: string[];
  evidenceIssues?: EvidenceIssue[];
  details?: string[];
};

export interface ResolutionRun {
  registryVersion: string;
  reviewsVersion: string;
  entities: CanonicalEntity[];
  claims: CanonicalClaim[];
  mentions: IdentityResolution[];
  rejectedClaims: RejectedResolution[];
  omittedRoles?: { claimIndex: number; localId: string; role: 'object' | 'context'; reason: 'unresolved-optional-role' }[];
}

const uniqueSorted = (values: string[]) => [...new Set(values)].sort();
const compareText = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/** Versioned, ordered key; evidence wording is not identity, source IDs are. */
export function stableClaimId(claim: ExtractedClaim): string {
  const key = [
    'claim-v1', claim.predicate, claim.subjectId, claim.objectId ?? null,
    uniqueSorted(claim.contextIds), claim.value ?? null, claim.quantity ?? null,
    claim.unit ?? null, claim.period ?? null, claim.eventDate === undefined ? null : EventDateSchema.parse(claim.eventDate),
    new Date(claim.assertedAt).toISOString(), claim.modality,
    uniqueSorted(claim.evidence.map(e => e.messageId)),
  ];
  return 'claim-' + createHash('sha256').update(JSON.stringify(key)).digest('hex');
}

function mergeEvidence(a: ExtractedClaim['evidence'], b: ExtractedClaim['evidence']) {
  const pairs = new Map<string, ExtractedClaim['evidence'][number]>();
  for (const item of [...a, ...b]) pairs.set(JSON.stringify([item.messageId, item.quote]), item);
  return [...pairs.values()].sort((x, y) => compareText(x.messageId, y.messageId) || compareText(x.quote, y.quote));
}

/** Produce a persistence-ready candidate set; literal evidence is not entailment. */
export function resolveClaims(thread: EmailThread, raw: unknown, registry: IdentityRegistry, rawReviews: unknown): ResolutionRun {
  const input = ExtractionResultSchema.parse(raw);
  const reviews = IdentityReviewsSchema.parse(rawReviews);
  // Source-scoped actors never enter the reviewed identity mapping or merge by name.
  const generated = new Map<string, CanonicalEntity>();
  for (const entity of input.entities) {
    if (entity.kind !== 'source_actor' || !thread.messages.some(m => m.message_id === entity.sourceMessageId)) continue;
    const actor = sourceActor(thread.thread_id, entity.sourceMessageId!);
    if (registry.get(actor.id)) throw new Error('Reserved source actor ID in registry');
    generated.set(actor.id, actor);
  }
  const effectiveRegistry = new IdentityRegistry({ version: registry.version, entities: [...registry.all(), ...generated.values()] });
  const errors = input.claims.flatMap((claim, i) =>
    validatePredicate(claim, input.entities).map(error => 'claims.' + i + ': ' + error));
  if (errors.length) throw new Error('Invalid extraction predicates: ' + errors.join('; '));

  const checked = checkEvidence(thread, input);
  const resolve = createContextResolver(effectiveRegistry, reviews);
  const mentions = resolve(thread, checked.result);
  const byLocalId = new Map(mentions.map(m => [m.mention.localId, m]));
  const byClaimId = new Map<string, CanonicalClaim>();
  const rejectedClaims: RejectedResolution[] = [];
  const referenced = new Set<string>();
  const omittedRoles: NonNullable<ResolutionRun['omittedRoles']> = [];

  // Resolve against each claim's own evidence as well as the aggregate result.
  // This prevents a review or booking token on one claim from authorizing another.
  input.claims.forEach((claim, claimIndex) => {
    const evidenceIssues = checked.issues.filter(issue => issue.claimIndex === claimIndex);
    if (evidenceIssues.length) {
      rejectedClaims.push({ claimIndex, claim, reason: 'invalid-evidence', unresolvedLocalIds: [], evidenceIssues });
      return;
    }
    const single = checkEvidence(thread, { entities: input.entities, claims: [claim] }).result;
    const scoped = new Map(resolve(thread, single).map(m => [m.mention.localId, m]));
    const roles = uniqueSorted([claim.subjectId, ...claim.contextIds, ...(claim.objectId === undefined ? [] : [claim.objectId])]);
    const resolved = new Map<string, string>();
    for (const localId of roles) {
      const total = byLocalId.get(localId);
      const current = scoped.get(localId);
      if (total?.status === 'matched' && current?.status === 'matched' && total.canonicalId === current.canonicalId) {
        resolved.set(localId, total.canonicalId);
      }
    }
    const unresolvedLocalIds = roles.filter(id => !resolved.has(id));
    // A complaint's category and source author remain meaningful without an optional
    // product/context identity. No other predicate may lose an unresolved role.
    const requiredMissing = unresolvedLocalIds.filter(id => claim.predicate !== 'COMPLAINS_ABOUT' || id === claim.subjectId);
    if (requiredMissing.length) {
      rejectedClaims.push({ claimIndex, claim, reason: 'unresolved-roles', unresolvedLocalIds });
      return;
    }
    const canonical: Omit<CanonicalClaim, 'id'> = {
      ...single.claims[0],
      subjectId: resolved.get(claim.subjectId)!,
      objectId: claim.objectId === undefined ? undefined : resolved.get(claim.objectId),
      contextIds: uniqueSorted(claim.contextIds.filter(id => resolved.has(id)).map(id => resolved.get(id)!)),
      assertedAt: new Date(claim.assertedAt).toISOString(),
      ...(unresolvedLocalIds.length ? { resolutionIncomplete: true } : {}),
    };
    if (canonical.objectId === undefined) delete canonical.objectId;
    const canonicalEntities = uniqueSorted([...resolved.values()]).map(id => effectiveRegistry.get(id)!);
    const predicateErrors = validatePredicate(canonical, canonicalEntities.map(entity => ({
      localId: entity.id, name: entity.name, kind: entity.kind,
      ...(entity.kind === 'product' ? { form: entity.form } : {}),
    })));
    if (predicateErrors.length) {
      rejectedClaims.push({ claimIndex, claim, reason: 'canonical-predicate', unresolvedLocalIds: [], details: predicateErrors });
      return;
    }
    for (const localId of unresolvedLocalIds) {
      if (claim.objectId === localId) omittedRoles.push({ claimIndex, localId, role: 'object', reason: 'unresolved-optional-role' });
      if (claim.contextIds.includes(localId)) omittedRoles.push({ claimIndex, localId, role: 'context', reason: 'unresolved-optional-role' });
    }
    const id = stableClaimId(canonical);
    const prior = byClaimId.get(id);
    byClaimId.set(id, { ...canonical, id, ...((prior?.resolutionIncomplete || canonical.resolutionIncomplete) ? { resolutionIncomplete: true } : {}), evidence: mergeEvidence(prior?.evidence ?? [], canonical.evidence) });
    for (const entity of canonicalEntities) referenced.add(entity.id);
  });
  // Include reviewed plant targets for any referenced products; no orphan raw entities.
  for (const id of [...referenced]) {
    const entity = effectiveRegistry.get(id)!;
    if (entity.kind === 'product' && entity.plantId !== undefined) referenced.add(entity.plantId);
  }
  return {
    registryVersion: registry.version, reviewsVersion: reviews.version,
    entities: [...referenced].sort().map(id => effectiveRegistry.get(id)!),
    claims: [...byClaimId.values()].sort((a, b) => compareText(a.id, b.id)),
    mentions, rejectedClaims, omittedRoles,
  };
}
