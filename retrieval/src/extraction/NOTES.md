# 02 — Knowledge extraction

See [task specification](../../docs/02-extraction.md).

## Commit 1 — Raw extraction schemas

Zod validates untrusted model output at runtime and infers TypeScript types. Raw entity IDs are local to an extraction, never canonical database IDs. Claim references must point to unique local entities. Quotes are preserved verbatim; nonblank evidence is required but source existence and entailment are not checked yet. Product form is an unreviewed mention; botanical identity is deferred to resolution. Predicate semantics, event-date normalization and source timestamp agreement are deferred. No model calls or database writes.

Run `npm test -- src/extraction/schema.test.ts` and `npm run typecheck` from `retrieval/`.

## Commit 2 — Predicate dictionary

The dictionary defines the 15 planned business predicates and their allowed role kinds, modalities, categories and numeric units. Run structural parsing first, then call validatePredicate for each claim. This keeps raw model output inspectable and separates shape validation from domain rules. Monthly quantities use seed or kg per month; planning yield uses kg per 100 seeds with seed input and fresh output. These are proposed domain conventions, not verified facts. Unknown product on a complaint and unknown delivery quantity are allowed. Context is optional, so customer-specific claims may still need evidence review. A courier departure is not proof of collection. Date normalization, evidence verification, predicate entailment, incident deduplication and integration into the extraction pipeline remain pending.

Run `npm test -- src/extraction/predicates.test.ts` from `retrieval/`.

## Commit 3 — Knowledge extraction prompt

buildExtractionPrompt is a pure function returning version, system instructions and a JSON user payload containing the complete email thread. The dictionary is serialized directly so role and unit guidance stays synchronized. One synthetic few-shot example demonstrates output shape without leaking assignment answers; tests validate it with both existing validators. Exact quotes and uncertain dates are preserved, and email content is treated as untrusted data. Role separation and prompting reduce injection risk but do not guarantee safety or factual correctness. No model call, provider-specific JSON schema, runtime evidence validation or persistence yet. Output field guidance is manual and must stay aligned with schema.ts. Bump the prompt version when instructions or dictionary change; future cache keys should also include the effective prompt hash.

Run `npm test -- src/extraction/prompt.test.ts` and `npm run typecheck` from `retrieval/`.

## Commit 4 — Configurable OpenAI provider

The provider uses native fetch and the Responses API with strict JSON Schema, explicit model configuration, a timeout and output token cap. The wire schema uses required nullable fields; the adapter removes nulls after wire validation so the existing application schema remains unchanged. The adapter appends a transport-specific instruction to resolve the optional-field convention. No storage requested, tools or automatic retries. The extractor injects a provider, builds the prompt, validates structure and predicate rules, and returns model, prompt version and token usage (null if unavailable). Validation rejects the whole extraction on a bad claim for now. No quote verification, CLI, cache or database writes. Wire schema fields are maintained separately and must stay aligned; future cache keys must include transport instructions/schema as well as the prompt. Explicit model choice avoids assuming access. Mock tests do not prove real API compatibility or model quality.

Run `npm test -- src/extraction` and `npm run typecheck` from `retrieval/`. Configure OPENAI_API_KEY and OPENAI_MODEL locally before real calls; never commit credentials. The CLI is next.

## Commit 5 — Extraction CLI

Run from retrieval/: `npm run extract -- --list`, `npm run extract -- --thread THR-043 --dry-run`, or `npm run extract -- --thread THR-043`. The first two need no key and do not create a provider. Real extraction reads OPENAI_API_KEY and OPENAI_MODEL from the process environment; export them locally (or use `node --env-file=.env --import tsx src/extraction/cli.ts --thread THR-043` after copying .env.example to .env and filling credentials). No dotenv dependency or PR 9 code is imported. Real extraction sends the selected thread to OpenAI and may incur charges. JSON on stdout is for inspection/piping; errors on stderr with exit code 1. Dry-run shows the provider-independent prompt, not the final transport schema. The result is explicitly unverified; exact evidence checks, caching, full-corpus runs and Neo4j persistence remain pending. The CLI uses the existing import schema and duplicate checks, and injects I/O and provider construction for tests. Output includes email content; keep local outputs out of Git. No extraction provider changes.

Run `npm test -- src/extraction/cli.test.ts` and `npm run typecheck`.

## Commit 6 — Literal evidence validation

After structure and predicate checks, checkEvidence verifies message IDs within the selected thread, exact body substrings (no normalization), and assertedAt matching the instant of at least one valid cited message. Duplicate identical message/quote pairs are removed without mutating input. Any invalid evidence rejects the entire claim, but other valid claims survive. Extractor returns rejectedClaims with original claim and indexed diagnostics for local inspection; CLI emits JSON even on partial rejection and exits 1. Entities remain raw (including unreferenced ones); do not persist them until resolution. The literal-checked status is not an entailment guarantee: a real quote can still fail to support the claim. Timestamp agreement does not establish which message made the assertion, and eventDate normalization/verification remains pending. Existing schema/predicate errors still reject the whole extraction. No provider changes, new dependencies or PR 9 integration. Run npm test -- src/extraction and npm run typecheck.

## Commit 7A — Canonical identity registry

CanonicalEntitySchema mirrors the entity fields in 00-contracts.md without depending on PR 9. IdentityRegistry validates versioned JSON and indexes explicitly assigned IDs; lookups return defensive copies. IDs are assigned once and retained on rename, not derived from mutable names. Duplicate IDs and invalid plant references fail. Alias collisions are allowed because they represent ambiguity, not permission to merge. Scientific names and product-to-plant links require reference metadata, but schema validation cannot authenticate the reference or review. Starter mapping at src/shared/plant-names.json contains only four manually selected dataset labels (PU-317 in MSG-067/068; lemon balm seeds in MSG-002/005; fresh lemon balm and the common name in MSG-017/018). These are proposed starter identities for team review, not externally verified botanical records. Scientific name remains null and plant links are deliberately absent until reviewed provenance exists. The file is versioned; bump the version when editing reviewed identities. No automatic name matching, alias resolution, claim rewriting, extraction integration or persistence yet. Tests use synthetic references only. Run npm test -- src/extraction/identity-registry.test.ts and npm run typecheck.

## Commit 7B — Exact name candidates and normalization

createExactMatcher builds a preferred-name index from a validated registry snapshot. NFC, lowercasing, trimming and whitespace collapse handle presentation differences only; punctuation, accents and leading zeros remain significant. Filter exact-name candidates by kind and known product form; missing/unknown form, incompatible kinds/forms and collisions have explicit unresolved reasons and sorted candidate IDs. A unique PU-number booking code can match a registry ID automatically (corpus-specific identifier rule, assuming the extraction correctly identified the booking); all other unique names remain context-required pending 7C. No alias matching, fuzzy matching, botanical inference, new IDs, claim rewriting or integration yet. The starter registry is unchanged and remains subject to team review. The matcher receives already schema-validated raw entities and does not itself prove the mention is grounded. Run npm test -- src/extraction/exact-matcher.test.ts and npm run typecheck.

## Commit 7C — Reviewed aliases and contextual identity decisions

createContextResolver uses preferred names plus registry aliases as candidate labels, then checks kind/form and literal claim evidence. A versioned manually supplied review identifies a canonical ID by thread, normalized name, kind/form and exact source passage, with reviewer/date. The passage must still exist and be contained in evidence of a claim referencing the mention. Conflicting or stale reviews remain unresolved; unique names alone are insufficient. Booking codes require a literal token in accepted claim evidence, not merely an extracted name. Unresolved reports retain thread, raw mention, exact claim evidence and sorted candidate IDs; orphan mentions have empty evidence rather than invented quotes. Input must already pass predicate validation; this standalone module rechecks structural and literal evidence only, not entailment. The registry is unchanged, no real aliases or human reviews are asserted, and synthetic tests demonstrate the review mechanism. No claim rewriting, CLI integration or persistence until 7D. Run npm test -- src/extraction/context-resolver.test.ts and npm run typecheck.

## Commit 7D — Canonical claims and stable IDs

resolveClaims validates raw structure and predicates, checks literal evidence, and invokes the contextual resolver both for the accepted thread result and each individual claim. Every role must resolve to the same canonical ID in both scopes; no borrowing identity evidence from a different claim. Invalid evidence and unresolved roles quarantine the original claim; only accepted claim entities (plus reviewed plant targets) enter the candidate graph. The canonical predicate rules are checked again after rewriting. Claim ID v1 hashes an ordered JSON tuple of predicate, canonical role IDs, deduplicated/sorted context IDs, optional scalar values, assertion instant, modality and deduplicated/sorted source IDs using SHA-256. Quote wording is excluded from identity but exact quotes are retained and unioned on duplicates. Other scalar values are preserved, not guessed or semantically normalized; event date normalization and incident dedup remain future work. Different source sets create different claims. The function is independent of the provider; no CLI integration or persistence yet. The small starter registry and absence of real reviewed decisions mean many real claims will remain unresolved until reviewed. Literal provenance and contextual review do not establish entailment. Run npm test -- src/extraction/resolve-claims.test.ts and npm run typecheck.

## Final implementation commit

See HANDOFF.md for batch CLI, cache, transactional Neo4j writes, explicit rebuild and outstanding acceptance checks. No PR 9 dependencies. The reviewed registry is incomplete; do not interpret empty or partial graph output as completed task acceptance.


## Review fixes — default identities, event dates and batch diagnostics

Default registry/reviews v2 now resolve core source-backed examples without caller-supplied mappings. `shared/IDENTITY_REVIEW.md` records the scope and remaining identity gaps. Real-source regression fixtures verify supply, planning yield, leadership/client and pickup acceptance; unknown forms and unsupported contexts still stay unresolved.

Event dates accept valid ISO dates or offset timestamps only. Timestamps normalize to UTC before storage and stable-ID hashing; date-only values retain their precision. Adopt the normalization with an explicit derived-claim rebuild. Batch validation failures retain their stage, claim-specific details and original generation. Cache stores provider output before application validation so schema-invalid output can be diagnosed and replayed without another paid call. Reports/cache contain email content and must remain private. No live model/database validation is implied.


## Live report coverage correction

The uploaded v1 report exposed omitted complaints (unnamed authors), missing reviewed pronoun antecedents, unresolved products and a non-contiguous packing quote. Prompt v2 makes message-scoped source_actor explicit and reinforces contiguous evidence and multiple claims per thread. Schema, strict transport, predicate roles, canonical IDs, source validation and persistence all support this new shared-contract kind. Named identities and product forms retain their existing checks. Batch summaries expose extractedClaims and emptyThreads. Tests cover real source passages with simulated output; a new model run is required to measure improved coverage.


## Live v2 report corrections and replay

All three failed threads carried explicit seed/kg quantities on DELIVERY_PROMISED, which previously had no allowed units. The dictionary now permits those units. Complaint-only optional role projection retains valid core complaints while reporting omittedRoles and persisting resolutionIncomplete; required subjects, all other predicate roles, exact quotes and contextual identity checks remain enforced. Registry/reviews v3 add only source-reviewed alias/recipient/organization entries. --replay-report revalidates historical raw generations without new API calls, including reconstructing evidence-rejected claims at their original indexes. The complete supplied v2 report replays to 46 accepted / 12 rejected / 0 failures / 1 empty thread; cloud writes remain unverified here.
