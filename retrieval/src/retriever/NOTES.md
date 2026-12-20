# Retriever (graph RAG)

Plan: [docs/04-retriever-plan.md](../../docs/04-retriever-plan.md). Reads Neo4j only; never `data/` or `src/baseline/`.

## Commands (from `retrieval/`)

- `npm run retriever:prepare` — checks every `Message` embedding has one model and dimension, then makes sure `Message.body` has a full-text index and `Message.embedding` a vector index, reusing existing ones whatever their name and creating only what is missing (`message_body`, `message_embedding`, cosine), and waits until both are online. Safe to run again. Run it after `npm run import` and `npm run index -- --neo4j`.
- `npm run retriever -- --q "question" [--topK 5] [--evidenceLimit 30]` — prints the result as JSON on stdout; logs go to stderr. Needs `OPENAI_API_KEY`, `OPENAI_MODEL` and `EMBEDDING_MODEL` (must match `Message.embeddingModel`).

Before any stage runs, the retriever checks that both indexes are online and that `EMBEDDING_MODEL` matches the stored embeddings, and names the command to run if not.

## Flow

`text2cypher.ts` (LLM Cypher, guards, one retry, evidence graph) → `search.ts` (`rankCandidates` over the graph candidates, or `searchAllMessages` as fallback; full-text + vector, RRF) → `answer.ts` (cited answer from the top `evidenceLimit` messages; quotes must be exact passages, others are dropped into `gaps`).
