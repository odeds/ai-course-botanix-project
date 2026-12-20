# 04 — Graph investigation and answer generation

**Goal:** learn how graph traversal, aggregation and calculation supplement similarity search. Own `src/retriever/` and HTTP endpoints. Use [contracts](00-contracts.md). Start with a tiny hand-built graph or mocked SearchRetriever before 01–03 finish.

```mermaid
flowchart LR
  Q[Question] --> S[Search seeds]
  S --> E[Find linked entities and claims]
  E --> G[Bounded graph expansion]
  G --> A[Aggregate or calculate if needed]
  A --> L[LLM answer with sources]
  L --> R[Answer and actual trace]
```

## Build

1. Validate request limits using 00. Use topK keyword/vector seed hits and exact entity/booking IDs. Expand from messages to claims and entities, then related claims and messages. Follow thread/reply edges and reviewed product-to-plant links when helpful; sharing a plant does not make two product forms interchangeable. Bound expansion (e.g. 2–3 logical hops) and supply at most evidenceLimit distinct original messages to answer generation (default 30); avoid sender hubs overwhelming evidence. Return typed search/traverse steps with actual hits, traversed relationships, executed query text, parameters and row counts. Record effective limits, actual context IDs and source-context token count in budget.
2. Implement reusable parameterized query templates for project lookup, event timelines, complaint counts and supply dependencies. Select via a small intent router; no arbitrary generated write queries or hardcoded answers.
3. Build a timeline across threads by shared booking/entity ID. Sort timestamped events and distinguish observed events from inferred causes.
4. Aggregate complaints in Cypher by primary category and distinct incident ID (thread ID for this dataset). Return an aggregate step with scope `whole-corpus`, groups containing category key, count, distinct incident IDs and supporting message IDs, plus the distinct-incident denominator. Run over the whole complaint graph, independently of topK/evidenceLimit. Preserve full aggregate provenance even when original-message context is capped.
5. For dependency analysis, use numeric facts with units and deterministic TypeScript calculations. Return a calculate step with named inputs, units, supporting message IDs, formula and numeric result/unit. Example: seeds/month × kg/seed = planned kg/month; compare with customer's standing order. Report assumptions and do not infer revenue without prices.
6. Generate an answer only from returned evidence; validate cited IDs/quotes and expose missing/conflicting evidence. Baseline and graph modes share answer prompt and response shape. Serve routes defined in 00; use read-only parameterized queries for investigation.

Example traversal from evidence to shared context (entity roles):

```cypher
MATCH (m:Message {id:$id})<-[:SUPPORTED_BY]-(c:Claim)
MATCH (c)-[:SUBJECT|OBJECT|CONTEXT]->(e:Entity)
MATCH (e)<-[:SUBJECT|OBJECT|CONTEXT]-(other:Claim)
      -[:SUPPORTED_BY]->(source:Message)
RETURN DISTINCT source.id AS id, e.name AS via LIMIT 30
```

Do not stop at this generic query: exact booking and domain-specific constraints improve precision.

## Acceptance / learning

- Demonstrate PU-317 bridging packing and courier threads; include customer delivery promise and receipt, identify stale board timing as inference, not proof of who failed to update it.
- Show complaint counts and denominator; trace one category back to original messages.
- Show Selssen → seeds → planning yield → fresh lemon balm → Buyfon, with calculation and limitations.
- Test no evidence, conflicting claims, irrelevant seeds, absent quantities, request limits and whole-corpus aggregation with capped message context. Verify trace fields and budget against actual operations. No fabricated trace steps or uncited claims.
- Explain multi-hop retrieval versus chain-of-thought: trace actual database actions, not hidden model reasoning. Handoff API and sample responses to 05/06.
