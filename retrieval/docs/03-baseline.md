# 03 — Keyword and vector baseline

**Goal:** establish what ordinary RAG can do before adding graph traversal. Own `src/baseline/`. Can develop on JSON without 01; implement the shared SearchRetriever interface.

```mermaid
flowchart LR
  Q[Question] --> K[Keyword search]
  Q --> V[Embed question]
  V --> C[Cosine similarity]
  K --> H[Ranked email IDs]
  C --> H
```

## Build

1. One short message = one retrieval document. Include thread subject plus body in searchable text; keep original source separately. No chunking needed for this corpus.
2. Implement keyword retrieval (Neo4j full-text index or transparent token scoring). Implement vector retrieval using the same embedding model for query and documents; cache embeddings. Exact cosine over 56 vectors is acceptable and easier to explain; optionally compare native Neo4j vector index.
3. Return ranked message IDs and scores; use deterministic tie-breaking. Accept `topK` and `evidenceLimit` through the request contract in 00 (defaults 5 and 30, integer range 1–56, `topK <= evidenceLimit`). Return a typed search step with method, effective topK and actual hits; record context IDs and token count in the response budget. In baseline mode use at most topK messages and do not expand through the graph. For answer generation use the same prompt/model as 04 and same citation policy.
4. Optional experiment: combine ranks using reciprocal rank fusion, not raw incomparable scores.

Example cosine similarity:

```ts
const cosine = (a: number[], b: number[]) => {
  if (a.length !== b.length || !a.length) throw Error('dimension mismatch');
  const dot = a.reduce((s, x, i) => s + x * b[i], 0);
  const norm = (v: number[]) => Math.sqrt(v.reduce((s, x) => s + x*x, 0));
  const den = norm(a) * norm(b);
  if (!den) throw Error('zero vector');
  return dot / den;
};
```

## Acceptance / learning

- Rank the 56 actual messages for “who runs the Centella project for Shannel?” and “why was the Sage delivery late?” Print IDs and scores.
- Compare keyword vs semantic matches; note whether PU-317 emails appear without graph expansion.
- Test cosine, ties, empty queries, embedding dimension mismatch, request defaults and invalid limits. Verify returned hits and budget match actual retrieval. Record provider/model and indexing cost.
- Explain why similarity is not truth, and why top-k can miss a necessary piece of evidence.
- Handoff: SearchRetriever implementations and index command. 04 can use a fake ranked list while you build.
