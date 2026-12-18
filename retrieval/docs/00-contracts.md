# 00 — Shared contracts (agree before coding)

Keep this file the single source of truth. All other packages may use mocks implementing these interfaces. Proposed layout under `retrieval/` (do not overwrite the assignment README or data):

```text
retrieval/
  data/emails.json
  docs/                      # these documents
  src/shared/                # shared types, driver, configuration
  src/import/                # package 01
  src/extraction/            # package 02
  src/baseline/              # package 03
  src/investigation/         # package 04 + HTTP routes
  ui/                        # package 05
  evaluation/                # package 06
  package.json, compose.yaml, .env.example
```

```mermaid
flowchart LR
  T[Thread] <-->|IN_THREAD| M[Message]
  A[EmailAddress] -->|SENT| M
  M -->|TO| R[EmailAddress]
  M -->|REPLY_TO| P[Message]
  C[Claim] -->|SUPPORTED_BY| M
  C -->|SUBJECT| S[Entity]
  C -->|OBJECT| O[Entity]
  C -->|CONTEXT| X[Entity]
  PR[Entity: product] -->|OF_PLANT| PL[Entity: plant]
```

`IN_THREAD` is directed Message → Thread (the diagram groups them). All other arrows are literal. Use claim nodes for extracted business facts. Keep one generic `Entity` label with `kind` (person, organization, plant, product, project, booking, source_actor). A plant is the botanical identity; products such as seeds and fresh leaves remain distinct entities linked to it by a reviewed `OF_PLANT` reference relationship. This relationship is identity metadata, not an LLM-generated business fact. Add other kinds only after team agreement. An email address is not automatically a person or employer.

```ts
export interface EmailThread {
  thread_id: string; subject: string; messages: EmailMessage[];
}
export interface EmailMessage {
  message_id: string; in_reply_to: string | null; sent_at: string;
  sender: string; to: string[]; body: string;
}
export interface Evidence { messageId: string; quote: string }
export interface NameSource {
  url: string; recordId?: string; reviewedBy: string; reviewedAt: string;
}
export interface EntityBase { id: string; name: string; aliases: string[] }
export interface Plant extends EntityBase {
  kind: 'plant'; commonName: string; scientificName: string | null;
  scientificNameSource?: NameSource;
}
export interface Product extends EntityBase {
  kind: 'product'; form: 'seed' | 'fresh' | 'dried' | 'other' | 'unknown';
  plantId?: string; plantLinkSource?: NameSource;
}
export interface OtherEntity extends EntityBase {
  kind: 'person' | 'organization' | 'project' | 'booking';
}
export interface SourceActor extends EntityBase {
  kind: 'source_actor'; sourceMessageId: string;
}
export type Entity = Plant | Product | OtherEntity | SourceActor;
export interface Claim {
  id: string; predicate: string; subjectId: string;
  resolutionIncomplete?: boolean;
  objectId?: string; contextIds: string[]; value?: string;
  quantity?: number; unit?: string; period?: string;
  eventDate?: string; assertedAt: string;
  modality: 'asserted' | 'requested' | 'booked' | 'reported' | 'inferred';
  evidence: Evidence[];
}
export interface Hit { messageId: string; score: number }
export type JsonValue = string | number | boolean | null
  | JsonValue[] | { [key: string]: JsonValue };
export interface QueryTrace {
  text: string; parameters: Record<string, JsonValue>; returnedRows: number;
}
export interface GraphEdge { source: string; target: string; label: string }
export interface StepBase {
  explanation: string; messageIds: string[]; query?: QueryTrace;
}
export interface AggregateGroup {
  key: string; count: number; incidentIds: string[]; messageIds: string[];
}
export interface CalculationInput {
  name: string; value: number; unit: string; messageIds: string[];
}
export type Step = StepBase & (
  | { kind: 'search'; method: 'keyword' | 'vector'; topK: number; hits: Hit[] }
  | { kind: 'traverse'; relationships: GraphEdge[] }
  | { kind: 'aggregate'; scope: 'whole-corpus' | 'retrieved';
      groups: AggregateGroup[]; denominator: number }
  | { kind: 'calculate'; inputs: CalculationInput[]; formula: string;
      result: { value: number; unit: string } }
);
export interface InvestigationRequest {
  question: string; mode: 'keyword' | 'vector' | 'graph';
  topK?: number; evidenceLimit?: number;
}
export interface RetrievalBudget {
  topK: number; evidenceLimit: number;
  contextMessageIds: string[]; contextTokens: number | null;
}
export interface Investigation {
  answer: string; evidence: Evidence[]; steps: Step[];
  gaps: string[]; conflicts: string[]; budget: RetrievalBudget;
  graph: { nodes: {id: string; label: string; kind: string}[];
           edges: GraphEdge[] };
}
export interface Retriever { search(question: string, k: number): Promise<Hit[]> }
export interface Embedder { embed(text: string): Promise<number[]> }
```

Plant identity rules: `Plant.name` equals its preferred `commonName`; `aliases` stores reviewed alternative common names. IDs are stable reviewed identifiers, not hashes of mutable names. A non-null scientific name requires `scientificNameSource`; unknown names remain null. A product's `plantId` requires `plantLinkSource`; omit both when unresolved. Keep a small versioned, reviewed mapping in `src/shared/plant-names.json`, separate from the unchanged email dataset. Record reference URL, optional record ID, reviewer and ISO review date; preserve the source's scientific spelling. Name normalization generates candidates only. Never merge solely on similarity or guess a scientific name. Keep unresolved mentions with message ID, exact quote and candidate IDs for review; Zod checks structure, not botanical correctness.

Trace rules: populate each variant from actual operations. `query`, when present, contains the executed parameterized Cypher, its JSON-safe parameters and actual returned row count. `messageIds` lists the step's source messages; traversal edges use the same IDs as `Investigation.graph`. Search includes actual ranked hits and scores. Aggregate groups retain distinct incident IDs and supporting messages; each count equals the number of distinct incident IDs in that group. `denominator` counts distinct incidents across the selected population. Calculation inputs retain units and sources, and `formula` refers to input names. Convert Neo4j integers and timestamps at the API boundary. The UI must not parse `explanation` to reconstruct results.

Neo4j property map: `Thread.id`, `Message.id`, `Message.body`, `Message.sentAt` (Neo4j datetime), `EmailAddress.address`, `Entity.id/kind/name/aliases`, `Claim.id/predicate/value/quantity/unit/period/eventDate/assertedAt/modality`. `SUPPORTED_BY` has `quotes: string[]` per message. Claim role IDs map to relationships, not nested objects. Plant entities also store `commonName` and `scientificName` (absent in Neo4j when unknown, null at API boundary). Flatten `scientificNameSource` into `scientificNameSourceUrl/scientificNameSourceRecordId/scientificNameReviewedBy/scientificNameReviewedAt` properties. Product entities store `form`; `plantId` maps to `(product)-[:OF_PLANT]->(plant)`, with `plantLinkSource` flattened onto that relationship as `sourceUrl/sourceRecordId/reviewedBy/reviewedAt`. Do not persist the API source objects as nested properties. Store message embedding and model ID on Message. Normalize all timestamps to ISO strings at API boundary. Use stable IDs and parameterized Cypher. Do not store arbitrary nested JSON as Neo4j properties. Validate evidence as exact substrings and deduplicate quotes.

HTTP contracts (04 owns route registration; 05 consumes):
- `GET /api/messages/:id` → EmailMessage plus threadId and subject, 404 if missing.
- `POST /api/investigate` with `InvestigationRequest` → `Investigation`.
- Optional `topK` defaults to 5; optional `evidenceLimit` defaults to 30. Both must be integers from 1 to 56 for this corpus, with `topK <= evidenceLimit`; reject invalid values with HTTP 400 rather than silently clamping. `topK` controls ranked baseline hits or graph seed hits; `evidenceLimit` caps distinct original messages supplied to answer generation after any expansion.
- Return effective limits and actual distinct context IDs in `budget`. `contextTokens` counts the serialized source-message context using the answer model's tokenizer, or is null if unavailable; never invent a count. Whole-corpus aggregation may inspect more messages than `evidenceLimit`; retain its full incident/message provenance in aggregate steps and mark its scope explicitly. The limit caps original-message context, not aggregate rows or source IDs.
- Return explicit errors, not mock success. UI can use fixtures matching the contract.

Setup owner provides `.env.example`, driver lifecycle, schema migrations per module and scripts `npm run import`, `npm run extract`, `npm run index`, `npm run dev`, `npm test`, `npm run evaluate`. No secrets committed. Record model/version and embedding dimension; changing models requires rebuilding the relevant index. Use a dedicated test database or isolated container. Agree on changes to this contract before implementation.

Learning check: explain why a message, a claim and an entity are different objects; why IDs must stay stable; and why evidence belongs to a claim rather than an entire thread.


## Source actors (coverage correction)

`source_actor` represents only the author role of one original message. It asserts no legal person, real-world name or employer, and never merges authors across messages or by mailbox. Its ID hashes the thread/message IDs, its display name is generated by the application, and `sourceMessageId` is stored as an Entity property. Each referencing claim must cite valid literal evidence from that actor's original message. The raw schema requires sourceMessageId only for source_actor. Named persons/organizations continue to require reviewed contextual identity.

The generic actor roles (complaints, pickup, packing, delivery and monthly order) accept source_actor. Leadership still requires a reviewed person and MONTHLY_SUPPLY still requires a supplier organization. A complaint with an unresolved product may omit OBJECT while retaining category, source actor and exact evidence. Unknown product mentions remain in raw diagnostics; there is no guessed product-to-plant link. Consumers must handle the new kind as a message-scoped reference, not a customer identity suitable for distinct-customer counts. Distinct incident/thread counts remain the complaint counting rule.


For COMPLAINS_ABOUT only, an unresolved optional OBJECT or CONTEXT may be omitted from the canonical core complaint. Subject, category and literal evidence must still validate. Such claims expose resolutionIncomplete=true, persisted as a Claim boolean; the resolution report retains omittedRoles with local ID, object/context role and claim index, plus original raw output and unresolved mention diagnostics. Other predicates keep all roles mandatory for resolution. Consumers must not treat a missing product or recipient on an incomplete-resolution complaint as evidence that none was involved. DELIVERY_PROMISED accepts explicit seed/kg quantities; this remains a promise modality, not completed delivery.
