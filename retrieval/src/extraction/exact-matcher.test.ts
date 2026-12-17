import { describe, expect, it } from 'vitest';
import { createExactMatcher, normalizeName } from './exact-matcher.js';
import { IdentityRegistry, loadIdentityRegistry } from './identity-registry.js';
import type { ExtractedEntity } from './schema.js';

const booking = { id: 'booking-1', name: 'PU-317', kind: 'booking', aliases: ['Pickup 317'] };
const person = { id: 'person-1', name: 'Morgan', kind: 'person', aliases: [] };
const seeds = { id: 'product-1', name: 'Lemon balm', kind: 'product', form: 'seed', aliases: [] };
const fresh = { ...seeds, id: 'product-2', form: 'fresh' };
const matcher = (entities: unknown[]) => createExactMatcher(new IdentityRegistry({ version: 'test', entities }));
const mention = (name: string, kind: ExtractedEntity['kind'] = 'booking', form?: ExtractedEntity['form']): ExtractedEntity =>
  ({ localId: 'e1', name, kind, ...(form === undefined ? {} : { form }) });

describe('name normalization', () => {
  it.each([
    ['  PU-317  ', 'pu-317'],
    ['LEMON\tBALM\nSEEDS', 'lemon balm seeds'],
    ['Cafe\u0301', 'café'],
    ['PU 317', 'pu 317'],
    ['PU-0317', 'pu-0317'],
    ['Café', 'café'],
  ])('normalizes %j to %j', (input, expected) => expect(normalizeName(input)).toBe(expected));
  it('does not strip accents, punctuation or leading zeros', () => {
    expect(normalizeName('Café')).not.toBe(normalizeName('Cafe'));
    expect(normalizeName('PU-317')).not.toBe(normalizeName('PU317'));
    expect(normalizeName('PU-0317')).not.toBe(normalizeName('PU-317'));
  });
});

describe('exact entity matching', () => {
  it('matches the real registry booking across case and whitespace variants', async () => {
    const match = createExactMatcher(await loadIdentityRegistry());
    expect(match(mention('  pu-317 '))).toEqual({ localId: 'e1', normalizedName: 'pu-317', status: 'matched', canonicalId: 'booking-001' });
  });
  it('keeps local identifiers separate from canonical IDs', () => {
    const match = matcher([booking]);
    expect(match({ ...mention('PU-317'), localId: 'e9' })).toMatchObject({ localId: 'e9', canonicalId: 'booking-1' });
  });
  it('does not match similar booking codes or invent IDs', () => {
    const match = matcher([booking]);
    for (const name of ['PU-318', 'PU317', 'PU-0317']) expect(match(mention(name))).toMatchObject({ status: 'unresolved', reason: 'no-match', candidateIds: [] });
  });
  it('does not use aliases in 7B', () => {
    expect(matcher([booking])(mention('Pickup 317'))).toMatchObject({ reason: 'no-match' });
  });
  it('rejects a mismatched kind', () => {
    expect(matcher([booking])(mention('PU-317', 'person'))).toMatchObject({ reason: 'kind-mismatch', candidateIds: ['booking-1'] });
  });
  it('filters cross-kind collisions', () => {
    expect(matcher([booking, { ...person, name: 'PU-317' }])(mention('PU-317'))).toMatchObject({ status: 'matched', canonicalId: 'booking-1' });
  });
  it('keeps same-kind collisions ambiguous in deterministic ID order', () => {
    const other = { ...booking, id: 'booking-0', name: 'pu-317' };
    const input = mention('PU-317');
    const expected = { status: 'unresolved', reason: 'ambiguous', candidateIds: ['booking-0', 'booking-1'] };
    expect(matcher([booking, other])(input)).toMatchObject(expected);
    expect(matcher([other, booking])(input)).toMatchObject(expected);
  });
  it('does not equate an exact personal name with identity', () => {
    expect(matcher([person])(mention('Morgan', 'person'))).toMatchObject({ status: 'unresolved', reason: 'context-required', candidateIds: ['person-1'] });
  });
  it('does not automatically match arbitrary booking labels', () => {
    expect(matcher([{ ...booking, name: 'Monday pickup' }])(mention('Monday pickup'))).toMatchObject({ reason: 'context-required' });
  });
  it('separates seed and fresh candidates even with identical names', () => {
    const match = matcher([seeds, fresh]);
    expect(match(mention('lemon balm', 'product', 'seed'))).toMatchObject({ reason: 'context-required', candidateIds: ['product-1'] });
    expect(match(mention('lemon balm', 'product', 'fresh'))).toMatchObject({ reason: 'context-required', candidateIds: ['product-2'] });
  });
  it('does not infer a product form when missing or unknown', () => {
    const match = matcher([seeds, fresh]);
    for (const form of [undefined, 'unknown'] as const) expect(match(mention('lemon balm', 'product', form))).toMatchObject({ reason: 'unknown-form', candidateIds: ['product-1', 'product-2'] });
  });
  it('rejects conflicting product forms', () => {
    expect(matcher([seeds])(mention('lemon balm', 'product', 'fresh'))).toMatchObject({ reason: 'form-mismatch', candidateIds: ['product-1'] });
  });
  it('keeps unknown registry forms ambiguous alongside a known form', () => {
    expect(matcher([seeds, { ...seeds, id: 'product-3', form: 'unknown' }])(mention('lemon balm', 'product', 'seed'))).toMatchObject({ reason: 'ambiguous', candidateIds: ['product-1', 'product-3'] });
  });
  it('does not mutate mentions or the registry', () => {
    const registry = new IdentityRegistry({ version: 'test', entities: [booking] });
    const input = mention(' PU-317 ');
    const before = structuredClone(input);
    createExactMatcher(registry)(input);
    expect(input).toEqual(before);
    expect(registry.get('booking-1')).toEqual(booking);
  });
});
