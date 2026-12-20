import type { Hit, JsonValue, QueryTrace, Step } from '../shared/contracts.js';
import { validateVector } from '../shared/openai-embedder.js';
import type { QueryParameters } from './neo4j-run.js';
import type { RunContext, SearchOutcome } from './runner.js';

export const RRF_K = 60;

export enum SearchMethod {
  Keyword = 'keyword',
  Vector = 'vector',
}

const LUCENE_SPECIAL = /[+\-&|!(){}[\]^"~*?:\\/]/g;
const QUESTION_TOKEN = /[\p{L}\p{N}][\p{L}\p{N}'\-]*/gu;

export const KEYWORD_OVER_CANDIDATES = `
CALL db.index.fulltext.queryNodes($index, $query) YIELD node, score
WHERE node.id IN $candidateIds
RETURN node.id AS messageId, score
ORDER BY score DESC, messageId
LIMIT $k`;

export const VECTOR_OVER_CANDIDATES = `
MATCH (m:Message)
WHERE m.id IN $candidateIds AND m.embedding IS NOT NULL
WITH m, vector.similarity.cosine(m.embedding, $embedding) AS score
RETURN m.id AS messageId, score
ORDER BY score DESC, messageId
LIMIT $k`;

export const KEYWORD_OVER_ALL = `
CALL db.index.fulltext.queryNodes($index, $query, {limit: $k}) YIELD node, score
RETURN node.id AS messageId, score
ORDER BY score DESC, messageId`;

export const VECTOR_OVER_ALL = `
CALL db.index.vector.queryNodes($index, $k, $embedding) YIELD node, score
RETURN node.id AS messageId, score
ORDER BY score DESC, messageId`;

/** Question words as escaped Lucene terms joined by OR, so punctuation in the question cannot break the query. */
export function toLuceneQuery(question: string): string {
  const tokens = question.match(QUESTION_TOKEN) ?? [];
  const terms = [...new Set(tokens.map((token) => token.replace(LUCENE_SPECIAL, (char) => `\\${char}`)))];
  return terms.join(' OR ');
}

function compareHits(a: Hit, b: Hit): number {
  let order = b.score - a.score;
  if (order === 0 && a.messageId < b.messageId) order = -1;
  if (order === 0 && a.messageId > b.messageId) order = 1;
  return order;
}

/** Reciprocal rank fusion: each list adds 1 / (RRF_K + rank). Ties are broken by message ID. */
export function reciprocalRankFusion(lists: Hit[][]): Hit[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((hit, index) => {
      const rank = index + 1;
      scores.set(hit.messageId, (scores.get(hit.messageId) ?? 0) + 1 / (RRF_K + rank));
    });
  }
  const fused = [...scores].map(([messageId, score]) => ({ messageId, score }));
  return fused.sort(compareHits);
}

function toHits(rows: Record<string, JsonValue>[]): Hit[] {
  return rows
    .filter((row) => typeof row.messageId === 'string' && typeof row.score === 'number')
    .map((row) => ({ messageId: row.messageId as string, score: row.score as number }));
}

function searchStep(method: SearchMethod, topK: number, hits: Hit[], explanation: string, query?: QueryTrace): Step {
  const step: Step = { kind: 'search', method, topK, hits, explanation, messageIds: hits.map((hit) => hit.messageId) };
  if (query) step.query = query;
  return step;
}

async function runSearch(
  context: RunContext,
  method: SearchMethod,
  cypher: string,
  parameters: QueryParameters,
  topK: number,
  explanation: string,
): Promise<Step> {
  const result = await context.read(cypher, { ...parameters, k: topK });
  const hits = toHits(result.rows);
  return searchStep(method, topK, hits, `${explanation} ${hits.length} hits.`, result.trace);
}

async function keywordStep(context: RunContext, cypher: string, parameters: QueryParameters, topK: number, explanation: string): Promise<Step> {
  const query = toLuceneQuery(context.request.question);
  if (!query) return searchStep(SearchMethod.Keyword, topK, [], `${explanation} Skipped: the question has no searchable words.`);
  return runSearch(context, SearchMethod.Keyword, cypher, { ...parameters, index: context.indexes.fulltext, query }, topK, explanation);
}

async function embedQuestion(context: RunContext): Promise<number[]> {
  const embedding = await context.deps.embedder.embed(context.request.question);
  validateVector(embedding, embedding.length);
  return embedding;
}

function fuse(steps: Step[], limit: number): Hit[] {
  const lists = steps.map((step) => {
    let hits: Hit[] = [];
    if (step.kind === 'search') hits = step.hits;
    return hits;
  });
  return reciprocalRankFusion(lists).slice(0, limit);
}

/**
 * Ranks the Text2Cypher candidates: full-text scores filtered to the candidates and exact cosine against the question,
 * merged with RRF. Both lists keep up to evidenceLimit hits, since the graph already chose the candidates.
 */
export async function rankCandidates(context: RunContext, candidateIds: string[]): Promise<SearchOutcome> {
  const { evidenceLimit } = context.request;
  const embedding = await embedQuestion(context);
  const keyword = await keywordStep(
    context, KEYWORD_OVER_CANDIDATES, { candidateIds }, evidenceLimit,
    `Full-text search over the ${candidateIds.length} graph candidates.`,
  );
  const vector = await runSearch(
    context, SearchMethod.Vector, VECTOR_OVER_CANDIDATES, { candidateIds, embedding }, evidenceLimit,
    `Exact cosine similarity to the question over the ${candidateIds.length} graph candidates.`,
  );
  const steps = [keyword, vector];
  return { hits: fuse(steps, evidenceLimit), steps };
}

/** Fallback when Text2Cypher fails or finds nothing: full-text and vector index search over all messages, topK each, merged with RRF. */
export async function searchAllMessages(context: RunContext): Promise<SearchOutcome> {
  const { topK, evidenceLimit } = context.request;
  const embedding = await embedQuestion(context);
  const keyword = await keywordStep(context, KEYWORD_OVER_ALL, {}, topK, 'Full-text index search over all messages.');
  const vector = await runSearch(
    context, SearchMethod.Vector, VECTOR_OVER_ALL, { index: context.indexes.vector, embedding }, topK,
    'Vector index search over all messages.',
  );
  const steps = [keyword, vector];
  return { hits: fuse(steps, evidenceLimit), steps };
}
