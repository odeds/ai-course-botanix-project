import { describe, expect, it } from 'vitest';
import { resolveClaims, stableClaimId } from './resolve-claims.js';
import { IdentityRegistry } from './identity-registry.js';
import type { EmailThread } from '../import/schema.js';
import type { ExtractedClaim, ExtractionResult } from './schema.js';

const body = 'Morgan accepted pickup PU-317 for the trial.';
const thread: EmailThread = { thread_id: 'T1', subject: 'Pickup', messages: [
  { message_id: 'M1', in_reply_to: null, sent_at: '2020-01-03T10:00:00+01:00', sender: 'a@example.test', to: ['b@example.test'], body },
  { message_id: 'M2', in_reply_to: 'M1', sent_at: '2020-01-03T11:00:00+01:00', sender: 'b@example.test', to: ['a@example.test'], body: 'Confirmed.' },
]};
const registry = new IdentityRegistry({ version: '1', entities: [
  { id: 'person-1', name: 'Morgan', kind: 'person', aliases: [] },
  { id: 'booking-1', name: 'PU-317', kind: 'booking', aliases: [] },
  { id: 'project-1', name: 'trial', kind: 'project', aliases: [] },
]});
const evidence = [{ messageId: 'M1', quote: body }];
const reviews = { version: 'r1', registryVersion: '1', decisions: [
  { threadId: 'T1', name: 'Morgan', kind: 'person', canonicalId: 'person-1', evidence: { messageId: 'M1', quote: 'Morgan accepted pickup' }, reviewedBy: 'Test reviewer', reviewedAt: '2020-01-04' },
  { threadId: 'T1', name: 'trial', kind: 'project', canonicalId: 'project-1', evidence: { messageId: 'M1', quote: 'for the trial' }, reviewedBy: 'Test reviewer', reviewedAt: '2020-01-04' },
]};
const claim: ExtractedClaim = { predicate: 'PICKUP_ACCEPTED', subjectId: 'e1', objectId: 'e2', contextIds: ['e3'], assertedAt: thread.messages[0].sent_at, modality: 'booked', evidence };
const raw: ExtractionResult = { entities: [
  { localId: 'e1', name: 'Morgan', kind: 'person' },
  { localId: 'e2', name: 'PU-317', kind: 'booking' },
  { localId: 'e3', name: 'trial', kind: 'project' },
], claims: [claim] };
const run = (input: unknown = raw, mappings: unknown = reviews) => resolveClaims(thread, input, registry, mappings);

describe('canonical claim resolution', () => {
  it('rewrites all roles and records versions and source evidence', () => {
    const result = run();
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0]).toMatchObject({ subjectId: 'person-1', objectId: 'booking-1', contextIds: ['project-1'], evidence, assertedAt: '2020-01-03T09:00:00.000Z' });
    expect(result.claims[0].id).toMatch(/^claim-[0-9a-f]{64}$/);
    expect(result.entities.map(e => e.id)).toEqual(['booking-1','person-1','project-1']);
    expect(result).toMatchObject({ registryVersion: '1', reviewsVersion: 'r1', rejectedClaims: [] });
  });
  it('quarantines unresolved subject, object or context without partial rewriting', () => {
    const result = run(raw, { ...reviews, decisions: [] });
    expect(result.claims).toEqual([]);
    expect(result.entities).toEqual([]);
    expect(result.rejectedClaims[0]).toMatchObject({ reason: 'unresolved-roles', unresolvedLocalIds: ['e1','e3'], claim });
    const unknown = { ...raw, entities: raw.entities.map(e => e.localId === 'e2' ? { ...e, name: 'PU-999' } : e) };
    expect(run(unknown).rejectedClaims[0]).toMatchObject({ unresolvedLocalIds: ['e2'] });
  });
  it('rejects invalid evidence and retains original diagnostics', () => {
    const bad = { ...claim, evidence: [{ messageId: 'M1', quote: 'Invented' }] };
    expect(run({ ...raw, claims: [bad] }).rejectedClaims[0]).toMatchObject({ reason: 'invalid-evidence', claim: bad, evidenceIssues: [expect.objectContaining({ code: 'quote-mismatch' }), expect.objectContaining({ code: 'assertion-time-mismatch' })] });
  });
  it('does not borrow identity evidence from another claim', () => {
    const second = { ...claim, assertedAt: thread.messages[1].sent_at, evidence: [{ messageId: 'M2', quote: 'Confirmed.' }] };
    const result = run({ ...raw, claims: [claim, second] });
    expect(result.claims).toHaveLength(1);
    expect(result.rejectedClaims[0]).toMatchObject({ claimIndex: 1, reason: 'unresolved-roles' });
  });
  it('deduplicates equivalent claims and merges exact evidence', () => {
    const duplicate = { ...claim, contextIds: ['e3','e3'], evidence: [...evidence, { messageId: 'M1', quote: 'PU-317' }] };
    const result = run({ ...raw, claims: [duplicate, claim] });
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0].evidence).toEqual([...evidence, { messageId: 'M1', quote: 'PU-317' }]);
    expect(result.claims[0].id).toBe(run().claims[0].id);
  });
  it('keeps claim IDs stable across different local IDs', () => {
    const renamed = { ...raw, entities: raw.entities.map(e => ({ ...e, localId: 'x' + e.localId })), claims: [{ ...claim, subjectId: 'xe1', objectId: 'xe2', contextIds: ['xe3'] }] };
    expect(run(renamed).claims).toEqual(run().claims);
  });
  it('rejects invalid predicates before resolving', () => {
    expect(() => run({ ...raw, claims: [{ ...claim, predicate: 'MADE_UP' }] })).toThrow('Invalid extraction predicates');
  });
  it('handles empty claims without persisting orphan entities', () => {
    expect(run({ ...raw, claims: [] })).toMatchObject({ claims: [], entities: [], rejectedClaims: [] });
  });
  it('does not mutate source data', () => {
    const before = structuredClone(raw);
    run();
    expect(raw).toEqual(before);
  });
});

describe('stable claim identity', () => {
  const canonical = { ...claim, subjectId: 'person-1', objectId: 'booking-1', contextIds: ['project-1','project-2'] };
  it('ignores ordering, duplicate context IDs, quote wording and equivalent timestamp offsets', () => {
    const changed = { ...canonical, contextIds: ['project-2','project-1','project-1'], assertedAt: '2020-01-03T09:00:00Z', evidence: [{ messageId: 'M1', quote: 'Different excerpt' }, ...evidence] };
    expect(stableClaimId(changed)).toBe(stableClaimId(canonical));
  });
  it.each([
    { modality: 'requested' as const }, { quantity: 0 }, { value: 'noon' }, { eventDate: '2020-01-04' },
    { assertedAt: '2020-01-04T09:00:00Z' }, { objectId: 'booking-2' },
    { evidence: [{ messageId: 'M2', quote: 'Confirmed.' }] },
  ])('changes identity when claim semantics or source changes: %j', change => {
    expect(stableClaimId({ ...canonical, ...change })).not.toBe(stableClaimId(canonical));
  });
  it('distinguishes zero from absent quantity', () => {
    expect(stableClaimId({ ...canonical, quantity: 0 })).not.toBe(stableClaimId(canonical));
  });
});


describe('canonical event identity', () => {
  it('deduplicates equivalent event instants and stores the UTC representation', () => {
    const a = { ...claim, eventDate: '2020-01-04T10:00:00+01:00' };
    const b = { ...claim, eventDate: '2020-01-04T09:00:00Z' };
    expect(stableClaimId(a)).toBe(stableClaimId(b));
    const result = run({ ...raw, claims: [a, b] });
    expect(result.claims).toHaveLength(1);
    expect(result.claims[0].eventDate).toBe('2020-01-04T09:00:00.000Z');
  });
  it('keeps date-only events distinct from known instants', () => {
    expect(stableClaimId({ ...claim, eventDate: '2020-01-04' })).not.toBe(
      stableClaimId({ ...claim, eventDate: '2020-01-04T00:00:00Z' }));
  });
});
