# 04 — Retriever plan (graph RAG)

Implementation plan for [04-investigation](04-investigation.md). Decisions below override that doc where they differ.

## Decisions

- **Neo4j only.** The retriever never reads `data/emails.json`, `data/embeddings.json` or `src/baseline/`. Baseline is for evaluation and testing only. Only the question embedding comes from OpenAI, using the same model as `Message.embeddingModel`.
- **No seed search first.** Text2Cypher runs first; keyword/vector search ranks its candidates or acts as fallback.
- **Text2Cypher first, hybrid later.** The LLM writes read-only Cypher now; parameterized templates + intent router come in a later round.
- **Scope this round:** graph mode with cited answer and a CLI. Out of scope: templates, timeline, aggregate, calculate, baseline-mode answers, `getMessage`, HTTP server.
- **CLI wrapper** over plain functions, so a server can wrap them later.
- **LLM:** OpenAI (`OPENAI_API_KEY`, `OPENAI_MODEL`).
- **Tokens:** `budget.contextTokens` = `prompt_tokens` from the answer call's API usage. Note: this includes the prompt and question, not only source messages.
- **Every query** (Text2Cypher, ranking, fallback) is recorded as a step with executed Cypher, parameters and row count.

## Renames (code, `shared/contracts.ts`, docs 00/04/05/06)

| Old | New |
|---|---|
| `Retriever` (search interface) | `SearchRetriever` (touches `baseline/`) |
| `Investigation` | `Retriever` |
| `InvestigationRequest` / `InvestigationRequestSchema` | `RetrieverRequest` / `RetrieverRequestSchema` |
| `src/investigation/` | `src/retriever/` |

## Reuse

| Reuse | From | Used for |
|---|---|---|
| `neo4jConfigFromEnv`, `createDriver`, `env.ts` | `shared/` | CLI, Neo4j access |
| Request schema (limits 1–56, `topK ≤ evidenceLimit`, no clamping) | `shared/request.ts` | CLI input check |
| `Step`, `Hit`, `QueryTrace`, `RetrievalBudget`, `Evidence` | `shared/contracts.ts` | trace and result |
| Move `createOpenAIEmbedder` → `shared/openai-embedder.ts` | `baseline/openai.ts` | question embedding |
| Move generic Responses call `callStructured(config, prompt, zodSchema)` returning output + usage → `shared/openai-structured.ts`; extraction provider uses it too | `extraction/openai-provider.ts` | Text2Cypher, answer |
| `openAIConfigFromEnv` → shared | `extraction/openai-provider.ts` | both LLM calls |
| `CREATE … IF NOT EXISTS` style | `import/graph.ts` | migrations |

## Run flow (`src/retriever/`)

```mermaid
flowchart LR
  Q[Question] --> S[Schema + note + entity catalog]
  S --> T[Text2Cypher read-only]
  T -->|candidates| R[Rank candidates: fulltext + cosine, RRF]
  T -->|error or 0 rows| F[Fallback: index search over all messages]
  R --> C[Cap at evidenceLimit]
  F --> C
  C --> A[Cited answer]
  A --> O[Retriever result + steps]
```

0. **Refactor first.** Move embedder and structured-output call to `shared/`; apply renames; baseline and extraction still typecheck and pass tests.
1. **`migrations.ts`** — `CREATE FULLTEXT INDEX … IF NOT EXISTS` on `Message.body`; `CREATE VECTOR INDEX … IF NOT EXISTS` on `Message.embedding` (cosine). Dimension read from a stored embedding; fail if none exists.
2. **`cli.ts`** — `npm run retriever -- --q "…" [--topK N --evidenceLimit N]`. Validates with `RetrieverRequestSchema`, calls the runner, prints JSON.
3. **`runner.ts`** — orchestrates the flow; collects steps. **`neo4j-run.ts`** — `runRead(cypher, params)` in a READ session, returns rows + `QueryTrace`, converts Neo4j integers/datetimes to JSON-safe values.
4. **`schema.ts`** — prompt context: live schema (labels, relationship types, properties via `db.schema.*`), hand-written `schema-note.md` (role meanings, `OF_PLANT`, count by thread, source_actor rules), entity catalog (`id`, `kind`, `name`, `aliases`) from Neo4j.
5. **`text2cypher.ts`** — `callStructured` returns `{cypher, params}` that must `RETURN` message IDs. Guards: READ session, `EXPLAIN` before run, deny-list (write clauses, `CALL`, `LOAD CSV`, admin), forced `LIMIT`, timeout. Result: candidate message IDs + `traverse` step.
6. **Branch:**
   - **Candidates found → `rank.ts`** — keyword: full-text index scores filtered to candidates; vector: exact `vector.similarity.cosine` against the question embedding over candidates; merge with RRF. Two `search` steps.
   - **Error or 0 rows → `fallback.ts`** — full-text and vector index search over all messages, `topK` each, merge with RRF. Two `search` steps; the failed/empty Text2Cypher step stays in the trace.
7. **`answer.ts`** — cap ranked messages at `evidenceLimit`, load bodies from Neo4j, `callStructured` → `{answer, citations[{messageId, quote}], gaps, conflicts}`. Each quote must be an exact substring of its cited context message; invalid citations are dropped and reported in `gaps`.
8. **`runner.ts`** — builds the `Retriever` result: `answer`, `evidence`, `steps`, `gaps`, `conflicts`, `budget` (`topK`, `evidenceLimit`, `contextMessageIds`, `contextTokens`), `graph` (nodes/edges from traverse steps).
9. **Tests (last)** — mocked runner; guard tests (write Cypher rejected); fallback on error/0 rows; refactor regression (baseline + extraction suites); opt-in live PU-317 run.

## Risks / open items

- Extraction coverage is partial (~46 accepted claims; some incomplete complaints), so many messages have no claims — hence the fallback.
- Generated Cypher safety depends on the guards; READ session is the hard backstop.
- `contextTokens` includes prompt overhead (see Decisions).
- Neo4j credentials in `.env` currently fail; fix before live run and migrations.
- Docs 00/04/05/06 need the renames above.
