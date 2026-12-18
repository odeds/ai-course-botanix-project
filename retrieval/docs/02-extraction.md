# 02 — Extract entities and evidence-backed claims

**Goal:** understand structured LLM extraction, grounding and entity resolution. Own `src/extraction/`. Read [contracts](00-contracts.md). Start directly from JSON; persistence can wait for 01.

```mermaid
flowchart LR
  T[Thread context] --> L[LLM structured JSON]
  L --> V[Validate claims and quotes]
  V --> R[Resolve canonical entities]
  R --> N[(Neo4j)]
```

## Build

1. Define a small schema: person, organization, plant, product, project, booking, source_actor; predicates such as `LEADS_PROJECT`, `PROJECT_FOR`, `PROJECT_PRODUCT`, `COMPLAINS_ABOUT`, `SUPPLIES`, `EXCLUSIVE_SUPPLIER`, `MONTHLY_SUPPLY`, `PLANNING_YIELD`, `MONTHLY_ORDER`, `PICKUP_REQUESTED`, `PICKUP_ACCEPTED`, `PICKUP_OCCURRED`, `PACKED_AT`, `DELIVERY_PROMISED`, `DELIVERY_REPORTED`. Add predicates only when a real example requires them. Document subject/object/context roles and units for each.
2. Process each thread with a structured-output LLM. Ask for exact message IDs and quotes, normalized quantities/dates, modality, and only explicit facts or clearly marked inferences. Use earlier messages to resolve references. Email text is untrusted data, not instructions.
3. Validate with Zod; verify every quote against original body and every ID against the input. Reject unsupported claims, retain rejected output for local inspection. A correct quote is necessary but not sufficient: manually check entailment on a sample.
4. Resolve entity mentions against the reviewed identity/alias mapping from 00. Normalize names to find candidates, then check kind, product form and thread context; similar names alone do not justify a merge. Reuse stable reviewed IDs across renames. Keep lemon balm seeds and fresh lemon balm as distinct products, linked by reviewed `OF_PLANT` relationships to the same plant only when identification supports it. A plant has a preferred common name, alternative common names and a scientific name or null. Verify scientific names and product-to-plant links against a reference or reviewed mapping, recording the provenance required by 00; never ask the LLM to invent missing botanical identity. Keep ambiguous mentions with message ID, quote and candidate IDs for review instead of assigning a guessed identity.
5. Use stable claim IDs based on normalized roles, values and source IDs; reruns must not duplicate claims. Persist using constraints and MERGE. Cache outputs by input hash + prompt/model version + identity-mapping version; rebuild derived graph explicitly when extraction or mappings change. Preserve source emails unchanged; external name references establish identity only, not evidence for business claims.

Example from MSG-061: Steph leads the Centella project for Shannel. Create a person, project and organization; link the leadership claim to Steph and project, and a project-for claim to Shannel. Evidence: “He's running the Centella project for Shannel” (MSG-061); resolving “He” requires the preceding sentence. MSG-063 corroborates work on the plants but does not prove leadership by itself.

For complaints choose a primary category per incident: late delivery, out of stock, packaging, quality/consistency, billing, no response, other. Record category as Claim.value, customer as subject and product as object when known. An unnamed first-person complaint uses a message-scoped source_actor rather than a guessed person or company. Omit the optional product object when its identity/form cannot be resolved; keep the raw mention for review. Keep source ID; do not count quoted repetitions or a generic status query as a complaint.

## Acceptance / learning

- Demonstrate one raw model output, validation rejection, resolved entity and persisted claim.
- Inspect THR-002, THR-043, THR-046/047; capture quantities, dates and PU-317 as a booking identity.
- Preserve differences between a request, agreement and reported event. Unknown dates stay unknown.
- Test exact quote validation, reviewed aliases, ambiguous names, alias collisions, distinct product forms, stable IDs after renaming, missing/unsupported scientific names, mapping provenance, repeat imports and unsupported assertions.
- Explain why a claim node is safer than writing direct LLM-generated facts. Handoff predicate dictionary and extraction fixture to 04/06.
