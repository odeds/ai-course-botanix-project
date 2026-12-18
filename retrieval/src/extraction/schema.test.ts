import { describe, expect, it } from 'vitest';
import {
  EvidenceSchema, ExtractedEntitySchema, ExtractedClaimSchema, ExtractionResultSchema,
} from './schema.js';

const evidence = { messageId: 'MSG-X', quote: 'Please collect at noon.' };
const person = { localId: 'e1', name: 'Courier', kind: 'person' };
const booking = { localId: 'e2', name: 'PU-X', kind: 'booking' };
const claim = {
  predicate: 'PICKUP_REQUESTED',
  subjectId: 'e1',
  objectId: 'e2',
  contextIds: [],
  assertedAt: '2020-01-03T16:13:00+01:00',
  modality: 'requested',
  evidence: [evidence],
};

describe('raw extraction schemas', () => {
  it('accepts an internally consistent extraction', () => {
    const input = { entities: [person, booking], claims: [claim] };
    expect(ExtractionResultSchema.parse(input)).toEqual(input);
  });

  it('accepts empty extraction results', () => {
    expect(ExtractionResultSchema.parse({ entities: [], claims: [] })).toEqual({ entities: [], claims: [] });
  });

  it('rejects unsupported entity kinds', () => {
    expect(ExtractedEntitySchema.safeParse({ ...person, kind: 'vehicle' }).success).toBe(false);
  });

  it('rejects unsupported modalities', () => {
    expect(ExtractedClaimSchema.safeParse({ ...claim, modality: 'certain' }).success).toBe(false);
  });

  it('requires at least one evidence item', () => {
    expect(ExtractedClaimSchema.safeParse({ ...claim, evidence: [] }).success).toBe(false);
  });

  it.each([
    { ...evidence, messageId: '' },
    { ...evidence, quote: '' },
    { ...evidence, quote: '   ' },
  ])('rejects blank evidence fields: %j', input => {
    expect(EvidenceSchema.safeParse(input).success).toBe(false);
  });

  it('preserves exact quote whitespace', () => {
    const input = { ...evidence, quote: '  Please collect at noon. ' };
    expect(EvidenceSchema.parse(input)).toEqual(input);
  });

  it('rejects a string quantity', () => {
    expect(ExtractedClaimSchema.safeParse({ ...claim, quantity: '600' }).success).toBe(false);
  });

  it('rejects timestamps without timezone offsets', () => {
    expect(ExtractedClaimSchema.safeParse({ ...claim, assertedAt: '2020-01-03T16:13:00' }).success).toBe(false);
  });

  it('rejects duplicate local IDs', () => {
    expect(ExtractionResultSchema.safeParse({ entities: [person, person], claims: [] }).success).toBe(false);
  });

  it.each([
    { ...claim, subjectId: 'missing' },
    { ...claim, objectId: 'missing' },
    { ...claim, contextIds: ['missing'] },
  ])('rejects dangling claim references: %j', input => {
    expect(ExtractionResultSchema.safeParse({ entities: [person, booking], claims: [input] }).success).toBe(false);
  });

  it('allows product forms only for products', () => {
    expect(ExtractedEntitySchema.safeParse({ localId: 'e3', name: 'Lemon balm seeds', kind: 'product', form: 'seed' }).success).toBe(true);
    expect(ExtractedEntitySchema.safeParse({ ...person, form: 'seed' }).success).toBe(false);
  });

  it('rejects unreviewed canonical IDs and botanical metadata', () => {
    expect(ExtractedEntitySchema.safeParse({ ...person, id: 'canonical-1' }).success).toBe(false);
    expect(ExtractedEntitySchema.safeParse({ localId: 'e3', name: 'Lemon balm', kind: 'plant', scientificName: 'Melissa officinalis' }).success).toBe(false);
  });

  it('does not pretend to verify source evidence or predicate semantics', () => {
    expect(ExtractedClaimSchema.safeParse({ ...claim, predicate: 'NOT_YET_CHECKED', evidence: [{ messageId: 'missing', quote: 'invented' }] }).success).toBe(true);
  });
});


describe('event dates', () => {
  it.each(['next Tuesday', '2020-02-30', '2020-01-03T16:13:00', '2020-13-01', ''])('rejects ambiguous or invalid event date %j', eventDate => {
    expect(ExtractedClaimSchema.safeParse({ ...claim, eventDate }).success).toBe(false);
  });
  it('preserves date-only precision and normalizes offset timestamps', () => {
    expect(ExtractedClaimSchema.parse({ ...claim, eventDate: '2020-01-03' }).eventDate).toBe('2020-01-03');
    expect(ExtractedClaimSchema.parse({ ...claim, eventDate: '2020-01-03T16:13:00+01:00' }).eventDate).toBe('2020-01-03T15:13:00.000Z');
    expect(ExtractedClaimSchema.parse(claim)).not.toHaveProperty('eventDate');
  });
});
