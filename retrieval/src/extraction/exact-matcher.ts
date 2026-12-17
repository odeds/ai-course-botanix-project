import type { ExtractedEntity } from './schema.js';
import type { CanonicalEntity, IdentityRegistry } from './identity-registry.js';

/** Normalize presentation differences only; do not remove punctuation or accents. */
export function normalizeName(name: string): string {
  return name.normalize('NFC').trim().toLowerCase().replace(/\s+/gu, ' ');
}

export type ExactMatch =
  | { status: 'matched'; localId: string; canonicalId: string; normalizedName: string }
  | { status: 'unresolved'; localId: string; normalizedName: string;
      reason: 'no-match' | 'kind-mismatch' | 'form-mismatch' | 'unknown-form' | 'ambiguous' | 'context-required';
      candidateIds: string[] };

const sortIds = (entities: CanonicalEntity[]) => entities.map(e => e.id).sort();

/**
 * Candidate search over preferred names only. An exact name is not identity proof.
 * Only explicit booking codes can be matched automatically at this stage.
 * Other kinds need contextual review (7C); no aliases or new IDs are invented here.
 */
export function createExactMatcher(registry: IdentityRegistry): (mention: ExtractedEntity) => ExactMatch {
  const index = new Map<string, CanonicalEntity[]>();
  for (const entity of registry.all()) {
    const key = normalizeName(entity.name);
    const bucket = index.get(key) ?? [];
    bucket.push(entity);
    index.set(key, bucket);
  }
  return mention => {
    const normalizedName = normalizeName(mention.name);
    const base = { localId: mention.localId, normalizedName };
    const unresolved = (reason: Extract<ExactMatch, { status: 'unresolved' }>['reason'], candidates: CanonicalEntity[]): ExactMatch =>
      ({ ...base, status: 'unresolved', reason, candidateIds: sortIds(candidates) });

    const named = index.get(normalizedName) ?? [];
    if (!named.length) return unresolved('no-match', []);
    const sameKind = named.filter(e => e.kind === mention.kind);
    if (!sameKind.length) return unresolved('kind-mismatch', named);

    let compatible = sameKind;
    if (mention.kind === 'product') {
      if (mention.form === undefined || mention.form === 'unknown') return unresolved('unknown-form', sameKind);
      compatible = sameKind.filter(e => e.kind === 'product' && e.form === mention.form);
      if (!compatible.length) return unresolved('form-mismatch', sameKind);
      // An unknown registered form may also describe this product; do not guess.
      const uncertain = sameKind.filter(e => e.kind === 'product' && e.form === 'unknown');
      if (uncertain.length) return unresolved('ambiguous', [...compatible, ...uncertain]);
    }
    if (compatible.length > 1) return unresolved('ambiguous', compatible);

    // PU-317 is an explicit booking identifier in this corpus, not a personal name.
    // Other identifier formats require a reviewed rule, not a permissive regex.
    if (mention.kind === 'booking' && /^pu-[0-9]+$/.test(normalizedName)) {
      return { ...base, status: 'matched', canonicalId: compatible[0].id };
    }
    return unresolved('context-required', compatible);
  };
}
