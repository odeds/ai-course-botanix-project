import { describe, expect, it } from 'vitest';
import { CanonicalEntitySchema, IdentityRegistry, loadIdentityRegistry } from './identity-registry.js';

// Synthetic provenance for validation tests only; not a botanical reference.
const source = { url: 'https://example.test/record', reviewedBy: 'Test reviewer', reviewedAt: '2020-01-03' };
const plant = { id: 'plant-1', name: 'Test plant', commonName: 'Test plant', kind: 'plant', scientificName: null, aliases: [] };
const product = { id: 'product-1', name: 'Test seeds', kind: 'product', form: 'seed', aliases: [] };
const registry = (entities: unknown[]) => new IdentityRegistry({ version: 'test-1', entities });

describe('canonical identity registry', () => {
  it('loads the committed source-reviewed registry', async () => {
    const r = await loadIdentityRegistry();
    expect(r.version).toBe('2');
    expect(r.get('booking-001')).toMatchObject({ name: 'PU-317', kind: 'booking' });
    expect(r.get('plant-001')).toMatchObject({ scientificName: null });
    expect(r.get('product-001')).toMatchObject({ form: 'seed' });
    expect(r.get('product-002')).toMatchObject({ form: 'fresh' });
    expect(r.get('product-001')).not.toHaveProperty('plantId');
  });
  it('uses explicit IDs rather than names', () => {
    const r = registry([plant]);
    expect(r.get('plant-1')?.name).toBe('Test plant');
    expect(r.get('Test plant')).toBeUndefined();
  });
  it('preserves IDs across a reviewed rename', () => {
    const renamed = registry([{ ...plant, name: 'New name', commonName: 'New name', aliases: ['Test plant'] }]);
    expect(renamed.get('plant-1')).toMatchObject({ name: 'New name', aliases: ['Test plant'] });
  });
  it('rejects duplicate IDs across kinds', () => {
    expect(() => registry([plant, { ...product, id: plant.id }])).toThrow('Duplicate canonical ID');
  });
  it('allows overlapping aliases without merging identities', () => {
    const r = registry([{ ...plant, aliases: ['shared'] }, { ...product, aliases: ['shared'] }]);
    expect(r.all()).toHaveLength(2);
  });
  it('requires the preferred common name to agree with name', () => {
    expect(CanonicalEntitySchema.safeParse({ ...plant, commonName: 'Different' }).success).toBe(false);
  });
  it('requires provenance for a non-null scientific name', () => {
    expect(CanonicalEntitySchema.safeParse({ ...plant, scientificName: 'Example species' }).success).toBe(false);
    expect(CanonicalEntitySchema.safeParse({ ...plant, scientificName: 'Example species', scientificNameSource: source }).success).toBe(true);
  });
  it('rejects provenance without a scientific name', () => {
    expect(CanonicalEntitySchema.safeParse({ ...plant, scientificNameSource: source }).success).toBe(false);
  });
  it.each([{ ...source, url: 'invalid' }, { ...source, reviewedBy: ' ' }, { ...source, reviewedAt: '2020-02-30' }])('rejects malformed provenance: %j', scientificNameSource => {
    expect(CanonicalEntitySchema.safeParse({ ...plant, scientificName: 'Example species', scientificNameSource }).success).toBe(false);
  });
  it('requires both plant link and provenance', () => {
    expect(CanonicalEntitySchema.safeParse({ ...product, plantId: plant.id }).success).toBe(false);
    expect(CanonicalEntitySchema.safeParse({ ...product, plantLinkSource: source }).success).toBe(false);
  });
  it('rejects dangling and wrong-kind plant links', () => {
    expect(() => registry([{ ...product, plantId: 'missing', plantLinkSource: source }])).toThrow('existing plant');
    expect(() => registry([{ ...product, plantId: product.id, plantLinkSource: source }])).toThrow('existing plant');
  });
  it('accepts two distinct products linked to one reviewed plant', () => {
    const r = registry([plant, { ...product, plantId: plant.id, plantLinkSource: source }, { ...product, id: 'product-2', form: 'fresh', plantId: plant.id, plantLinkSource: source }]);
    expect(r.all()).toHaveLength(3);
    expect(r.get('product-2')).toMatchObject({ form: 'fresh', plantId: plant.id });
  });
  it('rejects local IDs and unexpected fields in canonical entities', () => {
    expect(CanonicalEntitySchema.safeParse({ ...plant, localId: 'e1' }).success).toBe(false);
  });
  it('does not expose mutable registry state', () => {
    const r = registry([plant]);
    r.get('plant-1')!.name = 'Changed';
    r.all()[0].aliases.push('Changed');
    expect(r.get('plant-1')).toMatchObject({ name: 'Test plant', aliases: [] });
  });
  it('rejects an empty version', () => {
    expect(() => new IdentityRegistry({ version: '', entities: [] })).toThrow();
  });
});
