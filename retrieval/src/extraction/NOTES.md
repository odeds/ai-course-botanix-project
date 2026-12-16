# 02 — Knowledge extraction

See [task specification](../../docs/02-extraction.md).

## Commit 1 — Raw extraction schemas

Zod validates untrusted model output at runtime and infers TypeScript types. Raw entity IDs are local to an extraction, never canonical database IDs. Claim references must point to unique local entities. Quotes are preserved verbatim; nonblank evidence is required but source existence and entailment are not checked yet. Product form is an unreviewed mention; botanical identity is deferred to resolution. Predicate semantics, event-date normalization and source timestamp agreement are deferred. No model calls or database writes.

Run `npm test -- src/extraction/schema.test.ts` and `npm run typecheck` from `retrieval/`.
