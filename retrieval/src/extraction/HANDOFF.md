# Task 02 handoff

## Run locally (Node 22+, existing task 01 database)

```sh
npm ci
npm run typecheck
npm test
npm run extract -- --list
npm run extract -- --thread THR-043 --dry-run
# export OPENAI_API_KEY and OPENAI_MODEL locally
npm run extract:batch -- --thread THR-043
npm run extract:batch -- --all > /tmp/botanix-extraction.json
# import original messages first; review diagnostics and mappings before writing
npm run import
npm run extract:batch -- --all --persist
```

Use a dedicated database. The old single-thread CLI remains unchanged. Batch reports contain original evidence and rejected outputs; keep them private. Schema/predicate failures include validation.stage, validation.details and validation.generation (original provider output, model and usage). Failed threads remain failures and prevent persistence. Cache stores raw provider output locally, including application-schema-invalid output, and revalidates on every run, and uses prompt content, transport fingerprint and mapping versions. Usage is historical generation usage on cache hits, not new billed usage. Bump versions when reviewing mappings; use --refresh for a new model run. Use a pinned model snapshot for reproducibility.

Registry and review paths can be supplied with --registry and --reviews. The committed version-2 registry and contextual reviews cover the named seed supplier, seed/fresh product forms, Centella leadership/client, and named pickup participants (see ../shared/IDENTITY_REVIEW.md). Inspect unresolved mentions and add reviewed entries for additional coverage. The supplied mappings enable the core examples but do not claim complete corpus coverage. Do not fabricate botanical provenance. --persist writes accepted claims only if no thread failed; rejected claims remain reported and cause exit 1. --rebuild requires a full successful nonempty run with zero rejected claims; it removes task02-owned claims in the same transaction, preserving messages and embeddings. Old unused entities are retained; no automatic garbage collection. Run one writer at a time. A changed mapping should be followed by an explicit rebuild, not an append. Event dates now accept only valid ISO dates or offset timestamps; timestamp instants normalize to UTC before claim hashing. Date-only precision is preserved. Rebuild previously derived claims when adopting this normalization.

## Contract for 04/06

Use predicates.ts and the canonical Claim and Entity shapes from resolve-claims.ts and identity-registry.ts. Claim role edges SUBJECT, OBJECT, CONTEXT point to Entity; SUPPORTED_BY points to original Message with quotes array. OF_PLANT is reviewed identity metadata. A claim is a source-specific assertion, not a guarantee of truth. Count complaints by distinct incident/thread rather than raw claim count. Do not infer successful collection from courier departure.

Inspect THR-002, THR-012, THR-019, THR-043, THR-046/047. Verify 600 seeds/month, 1 kg/100 seeds, 4 kg/month, project leadership and booking/time distinctions manually. Record real raw output, rejection, resolved entity, persisted claim and entailment review before acceptance. Unknown dates and scientific names stay unknown. No real model/database run or test execution is claimed by this handoff.
