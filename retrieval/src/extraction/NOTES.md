# 02 — Knowledge extraction

See [task specification](../../docs/02-extraction.md).

## Commit 1 — Raw extraction schemas

Zod validates untrusted model output at runtime and infers TypeScript types. Raw entity IDs are local to an extraction, never canonical database IDs. Claim references must point to unique local entities. Quotes are preserved verbatim; nonblank evidence is required but source existence and entailment are not checked yet. Product form is an unreviewed mention; botanical identity is deferred to resolution. Predicate semantics, event-date normalization and source timestamp agreement are deferred. No model calls or database writes.

Run `npm test -- src/extraction/schema.test.ts` and `npm run typecheck` from `retrieval/`.

## Commit 2 — Predicate dictionary

The dictionary defines the 15 planned business predicates and their allowed role kinds, modalities, categories and numeric units. Run structural parsing first, then call validatePredicate for each claim. This keeps raw model output inspectable and separates shape validation from domain rules. Monthly quantities use seed or kg per month; planning yield uses kg per 100 seeds with seed input and fresh output. These are proposed domain conventions, not verified facts. Unknown product on a complaint and unknown delivery quantity are allowed. Context is optional, so customer-specific claims may still need evidence review. A courier departure is not proof of collection. Date normalization, evidence verification, predicate entailment, incident deduplication and integration into the extraction pipeline remain pending.

Run `npm test -- src/extraction/predicates.test.ts` from `retrieval/`.
