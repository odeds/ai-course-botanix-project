import { z } from 'zod';

// Raw model output: local IDs are not canonical database identities.
const NonBlank = z.string().min(1).refine(s => s.trim().length > 0, 'Must not be blank');

export const EntityKindSchema = z.enum([
  'person', 'organization', 'plant', 'product', 'project', 'booking', 'source_actor',
]);

export const ModalitySchema = z.enum([
  'asserted', 'requested', 'booked', 'reported', 'inferred',
]);

export const EvidenceSchema = z.strictObject({
  messageId: NonBlank,
  quote: NonBlank,
});

export const ExtractedEntitySchema = z.strictObject({
  localId: NonBlank,
  name: NonBlank,
  kind: EntityKindSchema,
  sourceMessageId: NonBlank.optional(),
  // A raw mention of product form, not a reviewed botanical identity.
  form: z.enum(['seed', 'fresh', 'dried', 'other', 'unknown']).optional(),
}).refine(e => e.form === undefined || e.kind === 'product', {
  message: 'Only products have a form', path: ['form'],
}).refine(e => (e.kind === 'source_actor') === (e.sourceMessageId !== undefined), {
  message: 'Only source actors require sourceMessageId', path: ['sourceMessageId'],
});

// A source actor identifies a message author without guessing their name or employer.
// Require the provenance field exclusively for this kind.
// Preserve date-only precision; offset timestamps represent instants and use UTC.
export const EventDateSchema = z.union([z.iso.date(), z.iso.datetime({ offset: true })])
  .transform(value => value.includes('T') ? new Date(value).toISOString() : value);

export const ExtractedClaimSchema = z.strictObject({
  predicate: NonBlank,
  subjectId: NonBlank,
  objectId: NonBlank.optional(),
  contextIds: z.array(NonBlank),
  value: NonBlank.optional(),
  quantity: z.number().optional(),
  unit: NonBlank.optional(),
  period: NonBlank.optional(),
  eventDate: EventDateSchema.optional(),
  assertedAt: z.iso.datetime({ offset: true }),
  modality: ModalitySchema,
  evidence: z.array(EvidenceSchema).min(1),
});

export const ExtractionResultSchema = z.strictObject({
  entities: z.array(ExtractedEntitySchema),
  claims: z.array(ExtractedClaimSchema),
}).superRefine(({ entities, claims }, ctx) => {
  const ids = new Set<string>();
  entities.forEach((entity, i) => {
    if (ids.has(entity.localId)) {
      ctx.addIssue({ code: 'custom', path: ['entities', i, 'localId'], message: 'Duplicate local ID' });
    }
    ids.add(entity.localId);
  });
  claims.forEach((claim, i) => {
    const check = (id: string, path: (string | number)[]) => {
      if (!ids.has(id)) ctx.addIssue({ code: 'custom', path: ['claims', i, ...path], message: 'Unknown local entity ID' });
    };
    check(claim.subjectId, ['subjectId']);
    if (claim.objectId !== undefined) check(claim.objectId, ['objectId']);
    claim.contextIds.forEach((id, j) => check(id, ['contextIds', j]));
  });
});

export type ExtractedEntity = z.infer<typeof ExtractedEntitySchema>;
export type ExtractedClaim = z.infer<typeof ExtractedClaimSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;
