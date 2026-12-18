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

Registry and review paths can be supplied with --registry and --reviews. The committed version-3 registry and contextual reviews cover the named seed supplier, seed/fresh product forms, Centella leadership/client, and named pickup participants (see ../shared/IDENTITY_REVIEW.md). Inspect unresolved mentions and add reviewed entries for additional coverage. The supplied mappings enable the core examples but do not claim complete corpus coverage. Do not fabricate botanical provenance. --persist writes accepted claims only if no thread failed; rejected claims remain reported and cause exit 1. --rebuild requires a full successful nonempty run with zero rejected claims; it removes task02-owned claims in the same transaction, preserving messages and embeddings. Old unused entities are retained; no automatic garbage collection. Run one writer at a time. A changed mapping should be followed by an explicit rebuild, not an append. Event dates now accept only valid ISO dates or offset timestamps; timestamp instants normalize to UTC before claim hashing. Date-only precision is preserved. Rebuild previously derived claims when adopting this normalization.

## Contract for 04/06

Use predicates.ts and the canonical Claim and Entity shapes from resolve-claims.ts and identity-registry.ts. Claim role edges SUBJECT, OBJECT, CONTEXT point to Entity; SUPPORTED_BY points to original Message with quotes array. OF_PLANT is reviewed identity metadata. A claim is a source-specific assertion, not a guarantee of truth. Count complaints by distinct incident/thread rather than raw claim count. Do not infer successful collection from courier departure.

Inspect THR-002, THR-012, THR-019, THR-043, THR-046/047. Verify 600 seeds/month, 1 kg/100 seeds, 4 kg/month, project leadership and booking/time distinctions manually. Record real raw output, rejection, resolved entity, persisted claim and entailment review before acceptance. Unknown dates and scientific names stay unknown. No real model/database run or test execution is claimed by this handoff.


## Coverage correction (prompt v2)

An actual v1 Luna run returned 3 accepted claims, 13 rejections and many empty threads. Do not treat that as full extraction acceptance. Prompt v2 asks for full contiguous source bodies (or separate exact excerpts), antecedent/name/booking context, all recurring quantities, and unnamed first-person complaints using source_actor. The source_actor contract is defined in docs/00-contracts.md; it is deliberately scoped to one message and is never a guessed person or employer. Unknown products may be omitted from complaint OBJECT while retained as raw mentions for review. Named identity and unknown-form rejection rules remain in force.

Batch summaries now expose extractedClaims (including evidence-rejected claims) and emptyThreads so omissions are visible alongside resolution rejection counts. Prompt/schema changes invalidate generation cache keys: a new run is a paid generation; --refresh is unnecessary. First run THR-004 (unnamed stock complaint) and THR-043 (leadership antecedent) without --persist and inspect the output. Once reviewed, run --all --persist to append accepted claims and retain the report. Old v1 claims remain until an explicitly reviewed rebuild; claim totals across model runs are not incident totals. --rebuild still requires a complete nonempty run without rejections and is not appropriate while unknown identities remain.

Tests simulate provider output against original email passages; no live model quality improvement or new cloud database write is claimed by this correction. Do not hardcode extracted business answers or rewrite historical cached output.


## Revalidate an existing report without API calls

```sh
node --env-file=.env --import tsx src/extraction/batch-cli.ts \
  --all --replay-report .extraction-cache/full-run-v2.json --persist \
  > .extraction-cache/full-run-v3.json
node -e 'const r=require("./.extraction-cache/full-run-v3.json"); console.log(r.summary,{persisted:r.persisted})'
```

Keep input and output paths different. --replay-report reconstructs raw claims from the successful extraction result plus indexed evidence rejections, or uses validation.generation.output for threads that failed structural/predicate validation. It never reuses saved canonical claims or silently fixes the raw output. Quotes, timestamps, predicates and contextual identities are checked again against the current dataset/mappings. Missing captures, duplicate threads and invalid rejection indexes fail explicitly. Replay needs no OpenAI key and cannot be combined with --refresh. generationSource is report-replay; usage/model/prompt version describe the historical generation, with unknown (report) used where the report did not retain a version. Original reports/caches remain untouched.

DELIVERY_PROMISED now permits explicitly stated seed/kg quantities, just like DELIVERY_REPORTED; unsupported units remain invalid. For COMPLAINS_ABOUT only, unresolved optional OBJECT/CONTEXT roles can be omitted while keeping a valid subject, category and evidence. These claims have resolutionIncomplete=true (also stored on Claim); resolution.omittedRoles and unresolved mentions preserve what was omitted. No other predicate drops unresolved roles. Review these diagnostics before product/customer-specific analysis. Replay of the supplied live v2 report produced 46 accepted claims, 12 rejected claims, zero failures and one empty thread across all 42 threads, without an API call or database write. Rejections still cause exit 1 even if an explicit --persist successfully writes accepted claims.
