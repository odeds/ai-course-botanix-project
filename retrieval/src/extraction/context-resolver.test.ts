import { describe, expect, it } from 'vitest';
import { createContextResolver } from './context-resolver.js';
import { IdentityRegistry } from './identity-registry.js';
import type { EmailThread } from '../import/schema.js';

const thread: EmailThread = { thread_id: 'T1', subject: 'Trial', messages: [
  { message_id: 'M1', in_reply_to: null, sent_at: '2020-01-03T10:00:00Z', sender: 'a@example.test', to: ['b@example.test'], body: 'Morgan leads the trial. Booking PU-317.' },
]};
const person = { id: 'p1', name: 'Morgan Smith', kind: 'person', aliases: ['Morgan'] };
const other = { ...person, id: 'p2', name: 'Morgan Jones' };
const project = { id: 'j1', name: 'Trial', kind: 'project', aliases: [] };
const booking = { id: 'b1', name: 'PU-317', kind: 'booking', aliases: [] };
const ev = { messageId: 'M1', quote: 'Morgan leads the trial.' };
const decision = { threadId: 'T1', name: 'Morgan', kind: 'person', canonicalId: 'p1', evidence: ev, reviewedBy: 'Test reviewer', reviewedAt: '2020-01-04' };
const raw = { entities: [{ localId: 'e1', name: 'Morgan', kind: 'person' }, { localId: 'e2', name: 'Trial', kind: 'project' }], claims: [{ predicate: 'LEADS_PROJECT', subjectId: 'e1', objectId: 'e2', contextIds: [], assertedAt: thread.messages[0].sent_at, modality: 'asserted', evidence: [ev] }] };
const resolver = (decisions: unknown[] = [], entities: unknown[] = [person, other, project, booking]) =>
  createContextResolver(new IdentityRegistry({ version: '1', entities }), { version: '1', registryVersion: '1', decisions });

describe('contextual identity resolution', () => {
  it('preserves alias collisions with exact evidence', () => {
    expect(resolver()(thread, raw)[0]).toMatchObject({ status: 'unresolved', reason: 'ambiguous', candidateIds: ['p1','p2'], evidence: [ev], threadId: 'T1' });
  });
  it('resolves a reviewed alias in its exact context', () => {
    expect(resolver([decision])(thread, raw)[0]).toMatchObject({ status: 'matched', canonicalId: 'p1', method: 'reviewed-context' });
  });
  it('does not apply a review to another thread', () => {
    expect(resolver([decision])({ ...thread, thread_id: 'T2' }, raw)[0]).toMatchObject({ reason: 'ambiguous' });
  });
  it('rejects stale reviewed text', () => {
    expect(resolver([{ ...decision, evidence: { ...ev, quote: 'Invented' } }])(thread, raw)[0]).toMatchObject({ reason: 'review-not-applicable' });
  });
  it('requires the reviewed passage to be in claim evidence', () => {
    const review = { ...decision, evidence: { ...ev, quote: 'Booking PU-317.' } };
    expect(resolver([review])(thread, raw)[0]).toMatchObject({ reason: 'review-not-applicable' });
  });
  it('keeps conflicting reviews unresolved', () => {
    expect(resolver([decision, { ...decision, canonicalId: 'p2' }])(thread, raw)[0]).toMatchObject({ reason: 'review-conflict' });
  });
  it('rejects missing or incompatible review targets', () => {
    for (const canonicalId of ['missing','j1']) expect(() => resolver([{ ...decision, canonicalId }])).toThrow('Invalid reviewed identity target');
  });
  it('rejects a review for an unregistered alias', () => {
    expect(() => resolver([{ ...decision, name: 'Unregistered' }])).toThrow('Invalid reviewed identity target');
  });
  it('rejects stale registry versions', () => {
    expect(() => createContextResolver(new IdentityRegistry({ version: '2', entities: [person] }), { version: '1', registryVersion: '1', decisions: [] })).toThrow('version mismatch');
  });
  it('does not trust invalid claim evidence', () => {
    const invalid = { ...raw, claims: [{ ...raw.claims[0], evidence: [{ ...ev, quote: 'Invented' }] }] };
    expect(resolver([decision])(thread, invalid)[0]).toMatchObject({ reason: 'no-evidence', evidence: [] });
  });
  it('does not resolve orphan mentions', () => {
    expect(resolver([decision])(thread, { ...raw, claims: [] })[0]).toMatchObject({ reason: 'no-evidence' });
  });
  it('requires context even for a unique alias', () => {
    expect(resolver([], [person, project])(thread, raw)[0]).toMatchObject({ reason: 'context-required', candidateIds: ['p1'] });
  });
  it('requires literal booking token evidence', () => {
    const input = { entities: [{ localId: 'e1', name: 'PU-317', kind: 'booking' }], claims: [{ ...raw.claims[0], objectId: undefined, evidence: [{ ...ev, quote: 'Booking PU-317.' }] }] };
    expect(resolver()(thread, input)[0]).toMatchObject({ status: 'matched', canonicalId: 'b1', method: 'booking-code' });
    expect(resolver()(thread, { ...input, claims: [{ ...input.claims[0], evidence: [ev] }] })[0]).toMatchObject({ reason: 'context-required' });
    const changed = { ...thread, messages: [{ ...thread.messages[0], body: 'Booking PU-3170.' }] };
    expect(resolver()(changed, { ...input, claims: [{ ...input.claims[0], evidence: [{ ...ev, quote: 'Booking PU-3170.' }] }] })[0]).toMatchObject({ reason: 'context-required' });
  });
  it('keeps product forms distinct and unknown forms unresolved', () => {
    const products = [{ id: 's', name: 'Lemon balm', kind: 'product', form: 'seed', aliases: [] }, { id: 'f', name: 'Lemon balm', kind: 'product', form: 'fresh', aliases: [] }];
    const resolve = resolver([], products);
    const input = { entities: [{ localId: 'e1', name: 'Lemon balm', kind: 'product', form: 'seed' }], claims: [] };
    expect(resolve(thread, input)[0]).toMatchObject({ reason: 'no-evidence', candidateIds: ['s'] });
    expect(resolve(thread, { ...input, entities: [{ ...input.entities[0], form: 'unknown' }] })[0]).toMatchObject({ reason: 'unknown-form', candidateIds: ['f','s'] });
  });
  it('does not rewrite claims or mutate inputs', () => {
    const before = structuredClone(raw);
    resolver([decision])(thread, raw);
    expect(raw).toEqual(before);
  });
});
