import type { Driver } from 'neo4j-driver';
import type { Evidence, GraphEdge, Hit, Retriever, RetrieverRequest, Step } from '../shared/contracts.js';
import type { DocumentEmbedder } from '../shared/openai-embedder.js';
import type { OpenAIConfig } from '../shared/openai-structured.js';
import { createReadRunner, type ReadRunner } from './neo4j-run.js';
import { answerFromEvidence } from './answer.js';
import { assertRetrieverReady, type RetrieverIndexes } from './prepare.js';
import { rankCandidates, searchAllMessages } from './search.js';
import { runText2Cypher } from './text2cypher.js';

export interface RetrieverDependencies {
  driver: Driver;
  database: string;
  llm: OpenAIConfig;
  embedder: DocumentEmbedder;
}

export type ValidRetrieverRequest = Required<RetrieverRequest>;
export type GraphNode = Retriever['graph']['nodes'][number];

export interface RunContext {
  request: ValidRetrieverRequest;
  deps: RetrieverDependencies;
  read: ReadRunner;
  indexes: RetrieverIndexes;
}

export interface Text2CypherOutcome {
  messageIds: string[];
  steps: Step[];
  nodes: GraphNode[];
  error: string | null;
}

export interface SearchOutcome {
  hits: Hit[];
  steps: Step[];
}

export interface AnswerOutcome {
  answer: string;
  evidence: Evidence[];
  gaps: string[];
  conflicts: string[];
  contextMessageIds: string[];
  contextTokens: number | null;
}

export interface RetrieverStages {
  text2cypher(context: RunContext): Promise<Text2CypherOutcome>;
  rank(context: RunContext, candidateIds: string[]): Promise<SearchOutcome>;
  fallback(context: RunContext): Promise<SearchOutcome>;
  answer(context: RunContext, hits: Hit[]): Promise<AnswerOutcome>;
}

const UNKNOWN_NODE_KIND = 'unknown';

const DEFAULT_STAGES: RetrieverStages = {
  text2cypher: runText2Cypher,
  rank: rankCandidates,
  fallback: searchAllMessages,
  answer: answerFromEvidence,
};

function fallbackReason(cypherResult: Text2CypherOutcome): string {
  let reason: string;
  if (cypherResult.error) {
    reason = `Graph query failed (${cypherResult.error}); used full-text and vector search over all messages instead.`;
  } else {
    reason = 'Graph query returned no messages; used full-text and vector search over all messages instead.';
  }
  return reason;
}

function edgeKey(edge: GraphEdge): string {
  return `${edge.source}|${edge.label}|${edge.target}`;
}

/** Nodes and edges from the traverse steps. An edge endpoint with no known node gets an `unknown` node. */
export function buildGraph(steps: Step[], knownNodes: GraphNode[]): Retriever['graph'] {
  const edges = new Map<string, GraphEdge>();
  const nodes = new Map<string, GraphNode>(knownNodes.map((node) => [node.id, node]));
  for (const step of steps) {
    if (step.kind !== 'traverse') continue;
    for (const edge of step.relationships) edges.set(edgeKey(edge), edge);
  }
  for (const edge of edges.values()) {
    for (const id of [edge.source, edge.target]) {
      if (!nodes.has(id)) nodes.set(id, { id, label: id, kind: UNKNOWN_NODE_KIND });
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** Text2Cypher first; its candidates are ranked, or index search over all messages runs when it fails or finds none. */
export async function runStages(context: RunContext, stages: RetrieverStages): Promise<Retriever> {
  let search: SearchOutcome;
  const { topK, evidenceLimit } = context.request;
  const fallbackGaps: string[] = [];

  const cypherResult = await stages.text2cypher(context);
  if (cypherResult.messageIds.length > 0) {
    console.error('[runStages] ranking graph candidates', { candidates: cypherResult.messageIds.length });
    search = await stages.rank(context, cypherResult.messageIds);
  } else {
    console.error('[runStages] falling back to index search', { error: cypherResult.error });
    fallbackGaps.push(fallbackReason(cypherResult));
    search = await stages.fallback(context);
  }

  const contextHits = search.hits.slice(0, evidenceLimit);
  const answered = await stages.answer(context, contextHits);
  const steps = [...cypherResult.steps, ...search.steps];

  return {
    answer: answered.answer,
    evidence: answered.evidence,
    steps,
    gaps: [...fallbackGaps, ...answered.gaps],
    conflicts: answered.conflicts,
    budget: {
      topK,
      evidenceLimit,
      contextMessageIds: answered.contextMessageIds,
      contextTokens: answered.contextTokens,
    },
    graph: buildGraph(steps, cypherResult.nodes),
  };
}

export async function runRetriever(
  request: ValidRetrieverRequest,
  deps: RetrieverDependencies,
  stages: RetrieverStages = DEFAULT_STAGES,
): Promise<Retriever> {
  const read = createReadRunner(deps.driver, deps.database);
  console.error('[runRetriever] start', { question: request.question });
  try {
    const indexes = await assertRetrieverReady(read, deps.embedder.model);
    const result = await runStages({ request, deps, read, indexes }, stages);
    console.error('[runRetriever] done', { steps: result.steps.length, evidence: result.evidence.length });
    return result;
  } catch (error) {
    console.error('[runRetriever] failed', { question: request.question, error: error instanceof Error ? error.message : error });
    throw error;
  }
}
