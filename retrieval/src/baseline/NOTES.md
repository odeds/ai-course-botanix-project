# 03 Baseline — notes

**What it does:** treats each email (thread subject + body) as one document and ranks all 56 against a question, by keyword (BM25) or by meaning (embedding + cosine). It returns the typed search step, the budget and the original messages. It never follows threads, bookings or the graph.

**Status:** keyword and vector results below are measured on the real emails. Storing embeddings in Neo4j has not been run against a real database.

**Commands**
- `npm test` — no database, key or network needed. The Neo4j test uses the same `NEO4J_TEST_*` switches as 01.
- `npm run search -- "question" [--mode keyword|vector] [--top-k 5] [--evidence-limit 30]` — prints IDs, scores and budget. Keyword mode needs no key.
- `npm run index` — updates `data/embeddings.json`, which is committed. Only new or changed emails are sent to OpenAI, and only then is `OPENAI_API_KEY` needed in `.env`. Prints model, dimensions, tokens and list price.
- `npm run index -- --neo4j` — also copies the vectors onto the `Message` nodes.

**Using the shared vectors in Neo4j (no OpenAI key needed)**
1. Put `NEO4J_PASSWORD=...` in `retrieval/.env`, then run `npm install` and `docker compose up -d`.
2. `npm run import` creates the messages.
3. `npm run index -- --neo4j` sets `embedding` and `embeddingModel` on each one.

Searching by vector still needs a key: each new question has to be embedded with the same model.

## Handoff to 04

```ts
const documents = await loadDocuments();
const keyword = createKeywordRetriever(documents); // implements SearchRetriever
const { step, budget, context } = await runBaseline(request, { documents, retrievers: { keyword } });
```

- `context` holds the original messages to give the answer model. Answer generation is not here: it must use 04's prompt and citation policy.
- `budget.contextTokens` is null until 04 passes `countContextTokens`, because the answer model and its tokenizer are not chosen yet.
- `RetrieverRequestSchema` in `src/shared/request.ts` holds the limits for both modes. Turn its `ZodError` into HTTP 400.
- `src/shared/contracts.ts` is a verbatim copy of the types in `docs/00-contracts.md`.
- `src/shared/env.ts` loads `retrieval/.env` with dotenv. Make `import '../shared/env.js'` the first line of any new command that reads settings. Tests do not load it.

## Decisions

- **Embedding model:** OpenAI `text-embedding-3-small`, kept after the local model trial below. The team still has to agree on it. Change it with `EMBEDDING_MODEL`, then re-index: vectors from two models cannot be compared, and search refuses to try.
- **Neo4j property names:** `Message.embedding` and `Message.embeddingModel`. 00 asks for both values but does not name them, so add the names there if the team agrees.
- **Shared vectors:** `data/embeddings.json` is committed so nobody has to embed the same emails twice. An email is re-embedded only when its text or the model changes; commit the file again when that happens.
- **Ties:** equal scores are ordered by message ID.
- **Limits:** invalid values are rejected, never clamped. `evidenceLimit: 3` alone fails, because the default `topK` is 5.
- **No stemming**, so each keyword score can be checked by hand.

## One score by hand

"who runs the Centella project for Shannel?" becomes `runs, centella, project, shannel`. For MSG-061:

| Word | Emails containing it | Times in MSG-061 | Adds |
|---|---|---|---|
| runs | 1 | 0 ("running" is a different word) | 0 |
| centella | 4 | 1 | 2.70 |
| project | 1 | 1 | 3.86 |
| shannel | 4 | 2 | 3.64 |
| **Score** | | | **10.20** |

## Results (2026-12-16, topK 5)

Vector model: OpenAI `text-embedding-3-small`, 1536 dimensions. Indexing all 56 emails used 2,187 tokens in one request, $0.000044 at list price.

**Who runs the Centella project for Shannel?** The answer is in MSG-061, which names Steph.

| Rank | Keyword (BM25) | Vector (cosine) |
|---|---|---|
| 1 | MSG-061 (10.1982) | MSG-061 (0.5741) |
| 2 | MSG-065 (6.0137) | MSG-065 (0.5238) |
| 3 | MSG-060 (5.9142) | MSG-060 (0.5163) |
| 4 | MSG-063 (4.6767) | MSG-063 (0.3809) |
| 5 | MSG-018 (3.1696), only matches "recent **runs**" | MSG-022 (0.2170), calendula out of stock |

**Why was the Sage delivery late?** Bold = about the Alder House sage delivery.

| Rank | Keyword (BM25) | Vector (cosine) |
|---|---|---|
| 1 | MSG-059 (4.9054) | **MSG-071** (0.5390), packed, board still says 3 pm |
| 2 | MSG-050 (4.6729) | MSG-030 (0.5363), sage out of stock |
| 3 | **MSG-072** (3.3060), arrived a day late | **MSG-067** (0.5233), packing, names PU-317 |
| 4 | **MSG-066** (3.1107), the promise | MSG-034 (0.5156) |
| 5 | **MSG-067** (3.0654), packing, names PU-317 | MSG-059 (0.5109) |

Scores from the two methods are on different scales. Compare ranks, not scores.

**Do the PU-317 emails appear without graph expansion?** The packing thread does, the courier thread does not.

| Email | Keyword rank | Vector rank |
|---|---|---|
| MSG-067, packing, names PU-317 | 5 | 3 |
| MSG-071, board still says 3 pm | 7 | 1 |
| MSG-068, courier asks to move PU-317 to noon | never | 33 |
| MSG-069, Michael agrees | never | 29 |
| MSG-070, van left at noon | never | 38 |

The courier emails explain the delay. Keyword search cannot reach them at any `topK`, because they contain none of the words sage, delivery or late. Vector search needs `topK` 38 to collect all three, which is most of the corpus. The booking number in MSG-067 leads straight to MSG-068, and its thread holds the other two: that is the hop 04 has to make.

## Local model trial (2026-12-16)

We tried `Xenova/all-MiniLM-L6-v2` (compressed, 384 dimensions), which needs no API key. Relevant emails found, using the evidence lists in `docs/06-evaluation.md`:

| Question | Keyword | OpenAI | Local |
|---|---|---|---|
| Who runs the Centella project for Shannel? (top 5) | 4 of 4 | 4 of 4 | 4 of 4 |
| Why was the Sage delivery late? (top 5) | 3 of 7 | 2 of 7 | 4 of 7 |
| How would losing Selssen as a supplier affect our sales to Buyfon? (top 10) | 2 of 12 | 6 of 12 | 1 of 12 |
| The same Selssen question (top 30) | 2 of 12 | 11 of 12 | 6 of 12 |

We kept OpenAI because of the Selssen question. Three questions are a hint, not proof. The local model is the fallback if teammates cannot get keys; it adds about 470 MB of packages, and each email must be embedded on its own, because embedding them in a batch changed the vectors slightly.

## What we learned

- **Similarity is not truth.** A score says a text looks like the question, not that it answers it. For the Sage question, keyword search puts two other customers' late deliveries first, and vector search puts a sage stock complaint second.
- **top-k can miss necessary evidence.** Each email is judged alone against the question. The courier emails only matter because of the booking number in another email, so both methods rank them low or not at all.
- **The methods fail differently.** Asked "what is the capital of Peru?", keyword search returns nothing, while vector search still returns 5 emails (best score 0.10). A full list is not a sign of good evidence.
- **Meaning helps when words differ.** MSG-071 never says "late" or "delivery", yet vector search ranks it first; keyword search ranks it seventh.

**One failure and its fix:** Vitest runs test files in parallel, but the import test wipes the same test database this module's Neo4j test uses. With a database configured they could break each other, so `npm test` now runs files one at a time.

**Not done:** rank fusion (optional in the plan). Two questions are too few to show whether it helps; the question set in 06 would be a better test.

## Review fixes

Retriever output is rejected if it exceeds topK, duplicates IDs or contains nonfinite scores. Embedding vectors are validated for dimensions, finite components and nonzero magnitude at cache, retrieval and persistence boundaries; cache replacement is atomic. OpenAI embeddings accept only the official HTTPS base URL and refuse redirects. Custom endpoints are deliberately unsupported. Regression tests added. Live Neo4j verification remains outstanding unless the opt-in suite is actually run.
