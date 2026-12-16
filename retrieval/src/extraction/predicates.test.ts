import { describe, expect, it } from 'vitest';
import { PREDICATES, isPredicate, validatePredicate } from './predicates.js';
import type { ExtractedClaim, ExtractedEntity } from './schema.js';

const entities: ExtractedEntity[] = [
  { localId: 'p', kind: 'person', name: 'Steph' },
  { localId: 'o', kind: 'organization', name: 'Supplier' },
  { localId: 'j', kind: 'project', name: 'Centella' },
  { localId: 's', kind: 'product', name: 'Lemon balm seeds', form: 'seed' },
  { localId: 'f', kind: 'product', name: 'Fresh lemon balm', form: 'fresh' },
  { localId: 'b', kind: 'booking', name: 'PU-317' },
];
const base: ExtractedClaim = {
  predicate: 'LEADS_PROJECT', subjectId: 'p', objectId: 'j', contextIds: [],
  assertedAt: '2020-01-03T16:13:00+01:00', modality: 'asserted',
  evidence: [{ messageId: 'MSG-X', quote: 'Example only' }],
};
const supply: ExtractedClaim = {
  ...base, predicate: 'MONTHLY_SUPPLY', subjectId: 'o', objectId: 's',
  modality: 'requested', quantity: 600, unit: 'seed', period: 'month',
};
const yieldClaim: ExtractedClaim = {
  ...base, predicate: 'PLANNING_YIELD', subjectId: 's', objectId: 'f',
  quantity: 1, unit: 'kg', period: '100 seeds',
};
describe('predicate dictionary', () => {
  it('contains the 15 planned predicates', () => expect(Object.keys(PREDICATES)).toHaveLength(15));
  it('rejects unknown and inherited names', () => {
    expect(isPredicate('LEADS_PROJECT')).toBe(true);
    expect(isPredicate('toString')).toBe(false);
    expect(validatePredicate({ ...base, predicate: 'MADE_UP' }, entities)).toEqual(['Unknown predicate: MADE_UP']);
  });
  it('accepts valid leadership', () => expect(validatePredicate(base, entities)).toEqual([]));
  it('rejects wrong subject kind', () => expect(validatePredicate({ ...base, subjectId: 'o' }, entities)).toContain('Invalid subject: o'));
  it('rejects wrong object kind', () => expect(validatePredicate({ ...base, objectId: 'p' }, entities)).toContain('Invalid object: p'));
  it('requires an object for leadership', () => expect(validatePredicate({ ...base, objectId: undefined }, entities)).toContain('Missing object'));
  it('rejects unexpected context', () => expect(validatePredicate({ ...base, contextIds: ['o'] }, entities)).toContain('Unexpected context: o'));
  it('distinguishes accepted and reported pickups', () => {
    const pickup = { ...base, predicate: 'PICKUP_ACCEPTED', objectId: 'b', modality: 'booked' as const };
    expect(validatePredicate(pickup, entities)).toEqual([]);
    expect(validatePredicate({ ...pickup, modality: 'reported' }, entities)).toContain('Invalid modality');
  });
  it('accepts monthly supply', () => expect(validatePredicate(supply, entities)).toEqual([]));
  it('requires the monthly period', () => expect(validatePredicate({ ...supply, period: 'week' }, entities)).toContain('Invalid or missing period'));
  it('requires quantity for recurring supply', () => expect(validatePredicate({ ...supply, quantity: undefined, unit: undefined }, entities)).toContain('Missing quantity'));
  it('rejects unsupported units', () => expect(validatePredicate({ ...supply, unit: 'litre' }, entities)).toContain('Invalid or missing unit'));
  it('rejects negative quantities', () => expect(validatePredicate({ ...supply, quantity: -1 }, entities)).toContain('Invalid quantity'));
  it('accepts planning yield with explicit denominator', () => expect(validatePredicate(yieldClaim, entities)).toEqual([]));
  it('rejects reversed yield product forms', () => expect(validatePredicate({ ...yieldClaim, subjectId: 'f', objectId: 's' }, entities)).toContain('Planning yield requires seed input and fresh output'));
  it('accepts complaint without known product but requires a category', () => {
    const complaint = { ...base, predicate: 'COMPLAINS_ABOUT', subjectId: 'o', objectId: undefined, value: 'billing' };
    expect(validatePredicate(complaint, entities)).toEqual([]);
    expect(validatePredicate({ ...complaint, value: 'unknown category' }, entities)).toContain('Invalid category');
  });
  it('allows reported delivery without known quantity', () => expect(validatePredicate({ ...base, predicate: 'DELIVERY_REPORTED', objectId: 's', modality: 'reported' }, entities)).toEqual([]));
});
