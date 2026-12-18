import type { ExtractedClaim, ExtractedEntity } from './schema.js';

type Kind = ExtractedEntity['kind'];
type Modality = ExtractedClaim['modality'];
type Role = { kinds: readonly Kind[]; description: string };
type Definition = {
  description: string;
  subject: Role;
  object?: Role & { optional?: boolean };
  context?: Role;
  modalities: readonly Modality[];
  units?: readonly string[];
  period?: string;
  values?: readonly string[];
  quantityMeaning?: string;
};

const actor = { kinds: ['person', 'organization', 'source_actor'], description: 'Actor explicitly identified in the source' } as const;
const org = { kinds: ['organization'], description: 'Organization' } as const;
const product = { kinds: ['product'], description: 'Specific product form when known' } as const;
const project = { kinds: ['project'], description: 'Project' } as const;
const booking = { kinds: ['booking'], description: 'Shared pickup booking identity' } as const;
const context = { kinds: ['person', 'organization', 'product', 'project', 'booking', 'source_actor'], description: 'Explicitly relevant participant, product, project or booking' } as const;

export const COMPLAINT_CATEGORIES = [
  'late delivery', 'out of stock', 'packaging', 'quality/consistency',
  'billing', 'no response', 'other',
] as const;

// These are domain constraints, not evidence that a claim is true.
export const PREDICATES = {
  LEADS_PROJECT: { description: 'Person leads a project', subject: { kinds: ['person'], description: 'Project leader' }, object: project, modalities: ['asserted', 'reported', 'inferred'] },
  PROJECT_FOR: { description: 'Project is for an organization', subject: project, object: org, modalities: ['asserted', 'reported', 'inferred'] },
  PROJECT_PRODUCT: { description: 'Project concerns a plant or product', subject: project, object: { kinds: ['plant', 'product'], description: 'Plant or product concerned' }, modalities: ['asserted', 'reported', 'inferred'] },
  COMPLAINS_ABOUT: { description: 'Customer expresses dissatisfaction; one primary category per incident', subject: actor, object: { ...product, optional: true }, context, modalities: ['asserted', 'reported'], values: COMPLAINT_CATEGORIES },
  SUPPLIES: { description: 'Supplier provides a product', subject: org, object: product, context: org, modalities: ['asserted', 'reported', 'inferred'] },
  EXCLUSIVE_SUPPLIER: { description: 'Only supplier of a product for the identified customer', subject: org, object: product, context: org, modalities: ['asserted', 'reported', 'inferred'] },
  MONTHLY_SUPPLY: { description: 'Recurring supply commitment or request, not an individual delivery', subject: org, object: product, context: org, modalities: ['asserted', 'requested', 'booked', 'reported'], units: ['seed', 'kg'], period: 'month', quantityMeaning: 'Quantity supplied per month' },
  PLANNING_YIELD: { description: 'Estimated fresh output per 100 seeds sown; not actual yield', subject: product, object: product, modalities: ['asserted', 'reported'], units: ['kg'], period: '100 seeds', quantityMeaning: 'Kilograms of output per 100 seeds of input' },
  MONTHLY_ORDER: { description: 'Recurring customer order', subject: actor, object: product, context: org, modalities: ['asserted', 'requested', 'booked', 'reported'], units: ['seed', 'kg'], period: 'month', quantityMeaning: 'Quantity ordered per month' },
  PICKUP_REQUESTED: { description: 'Requested pickup schedule', subject: actor, object: booking, context, modalities: ['requested'] },
  PICKUP_ACCEPTED: { description: 'Accepted pickup schedule', subject: actor, object: booking, context, modalities: ['booked'] },
  PICKUP_OCCURRED: { description: 'Reported pickup or courier departure; do not imply goods collected', subject: actor, object: booking, context, modalities: ['reported'] },
  PACKED_AT: { description: 'Reported packing time', subject: actor, object: product, context, modalities: ['reported'] },
  DELIVERY_PROMISED: { description: 'Promised delivery, not proof of arrival', subject: actor, object: product, context, modalities: ['asserted', 'booked'], units: ['seed', 'kg'], quantityMeaning: 'Promised quantity when explicitly stated' },
  DELIVERY_REPORTED: { description: 'Reported delivery or receipt', subject: actor, object: product, context, modalities: ['reported'], units: ['seed', 'kg'], quantityMeaning: 'Delivered quantity when known' },
} as const satisfies Record<string, Definition>;

export type Predicate = keyof typeof PREDICATES;

export function isPredicate(value: string): value is Predicate {
  return Object.prototype.hasOwnProperty.call(PREDICATES, value);
}

/** Input must already pass ExtractionResultSchema. Does not verify source text. */
export function validatePredicate(claim: ExtractedClaim, entities: readonly ExtractedEntity[]): string[] {
  if (!isPredicate(claim.predicate)) return ['Unknown predicate: ' + claim.predicate];
  const rule: Definition = PREDICATES[claim.predicate];
  const byId = new Map(entities.map(e => [e.localId, e]));
  const errors: string[] = [];
  const checkRole = (id: string, role: Role, label: string) => {
    const entity = byId.get(id);
    if (!entity || !role.kinds.includes(entity.kind)) errors.push('Invalid ' + label + ': ' + id);
  };
  checkRole(claim.subjectId, rule.subject, 'subject');
  if (claim.objectId !== undefined) {
    if (rule.object) checkRole(claim.objectId, rule.object, 'object');
    else errors.push('Unexpected object');
  } else if (rule.object && !rule.object.optional) errors.push('Missing object');
  for (const id of claim.contextIds) {
    if (rule.context) checkRole(id, rule.context, 'context');
    else errors.push('Unexpected context: ' + id);
  }
  if (!rule.modalities.includes(claim.modality)) errors.push('Invalid modality');
  if (rule.values && (claim.value === undefined || !rule.values.includes(claim.value))) errors.push('Invalid category');
  if (rule.period !== undefined && claim.period !== rule.period) errors.push('Invalid or missing period');
  if (rule.period !== undefined && claim.quantity === undefined) errors.push('Missing quantity');
  if (claim.quantity !== undefined) {
    if (!rule.units || claim.unit === undefined || !rule.units.includes(claim.unit)) errors.push('Invalid or missing unit');
    if (!Number.isFinite(claim.quantity) || claim.quantity < 0) errors.push('Invalid quantity');
  } else if (claim.unit !== undefined) errors.push('Unit without quantity');
  if (claim.predicate === 'PLANNING_YIELD') {
    if (byId.get(claim.subjectId)?.form !== 'seed' || byId.get(claim.objectId ?? '')?.form !== 'fresh') {
      errors.push('Planning yield requires seed input and fresh output');
    }
  }
  return errors;
}
