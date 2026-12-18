import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { EmailDatasetSchema } from '../import/schema.js';
import { IdentityReviewsSchema, createContextResolver } from './context-resolver.js';
import { loadIdentityRegistry } from './identity-registry.js';
import { resolveClaims } from './resolve-claims.js';
import type { ExtractedClaim, ExtractedEntity } from './schema.js';

const dataset = EmailDatasetSchema.parse(JSON.parse(await readFile(new URL('../../data/emails.json', import.meta.url), 'utf8')));
const registry = await loadIdentityRegistry();
const reviews = IdentityReviewsSchema.parse(JSON.parse(await readFile(new URL('../shared/identity-reviews.json', import.meta.url), 'utf8')));
const thread = (id: string) => dataset.find(t => t.thread_id === id)!;
function resolve(id: string, entities: ExtractedEntity[], claim: Omit<ExtractedClaim, 'assertedAt' | 'evidence' | 'contextIds'>, messageIds: string[], assertionId = messageIds[0]) {
  return resolveClaims(thread(id), { entities, claims: [{
    ...claim, contextIds: [],
    evidence: thread(id).messages.filter(m => messageIds.includes(m.message_id)).map(m => ({ messageId: m.message_id, quote: m.body })),
    assertedAt: thread(id).messages.find(m => m.message_id === assertionId)!.sent_at,
  }] }, registry, reviews);
}
const seeds: ExtractedEntity = { localId: 'seeds', name: 'lemon balm', kind: 'product', form: 'seed' };
const fresh: ExtractedEntity = { localId: 'fresh', name: 'lemon balm', kind: 'product', form: 'fresh' };
const supplier: ExtractedEntity = { localId: 'supplier', name: 'Selssen', kind: 'organization' };
const steph: ExtractedEntity = { localId: 'leader', name: 'Steph', kind: 'person' };
const project: ExtractedEntity = { localId: 'project', name: 'Centella project', kind: 'project' };

describe('committed source-reviewed mappings', () => {
  it('validates every decision target and exact passage against the real dataset', () => {
    expect(reviews.decisions.length).toBeGreaterThan(0);
    expect(() => createContextResolver(registry, reviews)).not.toThrow();
    for (const d of reviews.decisions) {
      const source = thread(d.threadId)?.messages.find(m => m.message_id === d.evidence.messageId);
      expect(source?.body, JSON.stringify(d)).toContain(d.evidence.quote);
    }
  });
  it('resolves exclusive supply and 600 seeds/month using the defaults', () => {
    for (const claim of [
      { predicate: 'EXCLUSIVE_SUPPLIER', modality: 'asserted' as const },
      { predicate: 'MONTHLY_SUPPLY', modality: 'requested' as const, quantity: 600, unit: 'seed', period: 'month' },
    ]) {
      const run = resolve('THR-002', [supplier, seeds], { ...claim, subjectId: 'supplier', objectId: 'seeds' }, ['MSG-002']);
      expect(run.rejectedClaims).toEqual([]);
      expect(run.claims).toHaveLength(1);
      expect(run.claims[0]).toMatchObject({ subjectId: 'organization-selssen', objectId: 'product-001' });
    }
  });
  it('resolves 1 kg/100 seeds without merging fresh goods and seeds', () => {
    const run = resolve('THR-012', [seeds, fresh], { predicate: 'PLANNING_YIELD', subjectId: 'seeds', objectId: 'fresh', modality: 'asserted', quantity: 1, unit: 'kg', period: '100 seeds' }, ['MSG-017', 'MSG-018'], 'MSG-018');
    expect(run.rejectedClaims).toEqual([]);
    expect(run.claims[0]).toMatchObject({ subjectId: 'product-001', objectId: 'product-002' });
    expect(run.entities.every(e => !('plantId' in e))).toBe(true);
  });
  it('resolves Steph, the project and Shannel from the leadership passage', () => {
    const leader = resolve('THR-043', [steph, project], { predicate: 'LEADS_PROJECT', subjectId: 'leader', objectId: 'project', modality: 'asserted' }, ['MSG-061']);
    expect(leader.rejectedClaims).toEqual([]);
    expect(leader.claims[0]).toMatchObject({ subjectId: 'person-steph', objectId: 'project-centella-shannel' });
    const client = resolve('THR-043', [project, { localId: 'client', name: 'Shannel', kind: 'organization' }], { predicate: 'PROJECT_FOR', subjectId: 'project', objectId: 'client', modality: 'asserted' }, ['MSG-061']);
    expect(client.claims[0]).toMatchObject({ subjectId: 'project-centella-shannel', objectId: 'organization-shannel' });
    const unrelated = resolve('THR-044', [steph, project], { predicate: 'LEADS_PROJECT', subjectId: 'leader', objectId: 'project', modality: 'asserted' }, ['MSG-063']);
    expect(unrelated.claims).toEqual([]);
  });
  it('resolves the pickup acceptance with its booking and named addressee context', () => {
    const run = resolve('THR-047', [
      { localId: 'actor', name: 'Michael', kind: 'person' },
      { localId: 'booking', name: 'PU-317', kind: 'booking' },
    ], { predicate: 'PICKUP_ACCEPTED', subjectId: 'actor', objectId: 'booking', modality: 'booked', eventDate: '2020-03-31', value: 'noon' }, ['MSG-068', 'MSG-069'], 'MSG-069');
    expect(run.rejectedClaims).toEqual([]);
    expect(run.claims[0]).toMatchObject({ subjectId: 'person-michael', objectId: 'booking-001', modality: 'booked' });
  });
  it('keeps unknown forms and unsupported names unresolved', () => {
    const unknown = resolve('THR-002', [supplier, { ...seeds, form: 'unknown' }], { predicate: 'SUPPLIES', subjectId: 'supplier', objectId: 'seeds', modality: 'asserted' }, ['MSG-002']);
    expect(unknown.claims).toEqual([]);
    expect(unknown.mentions).toContainEqual(expect.objectContaining({ status: 'unresolved', reason: 'unknown-form' }));
    const invented = resolve('THR-043', [{ ...steph, name: 'Stephen Smith' }, project], { predicate: 'LEADS_PROJECT', subjectId: 'leader', objectId: 'project', modality: 'asserted' }, ['MSG-061']);
    expect(invented.claims).toEqual([]);
  });
});
