import type { InvestigationRequest, RetrievalBudget, Retriever, Step } from '../shared/contracts.js';
import { InvestigationRequestSchema } from '../shared/request.js';
import type { MessageDocument, SourceMessage } from './documents.js';

export interface BaselineResult {
  step: Extract<Step, { kind: 'search' }>;
  budget: RetrievalBudget;
  context: SourceMessage[]; // original messages for answer generation, best hit first
}

export interface BaselineDependencies {
  documents: MessageDocument[];
  retrievers: Partial<Record<'keyword' | 'vector', Retriever>>;
  /** Counts the context as the answer model sees it. Leave out when unknown: the budget then reports null. */
  countContextTokens?: (context: SourceMessage[]) => number;
}

const METHOD = { keyword: 'BM25 keyword', vector: 'Embedding cosine' };

/** Ordinary RAG retrieval: one search, at most topK messages, no graph expansion. Throws a ZodError on invalid limits. */
export async function runBaseline(
  request: InvestigationRequest,
  { documents, retrievers, countContextTokens }: BaselineDependencies,
): Promise<BaselineResult> {
  const { question, mode, topK, evidenceLimit } = InvestigationRequestSchema.parse(request);
  if (mode === 'graph') throw new Error('graph mode belongs to src/investigation, not the baseline');
  const retriever = retrievers[mode];
  if (!retriever) throw new Error(`no ${mode} retriever is configured`);

  const hits = await retriever.search(question, topK);
  if (hits.length > topK) throw new Error('retriever exceeded topK');
  if (new Set(hits.map(h => h.messageId)).size !== hits.length) throw new Error('retriever returned duplicate messages');
  if (hits.some(h => !Number.isFinite(h.score))) throw new Error('retriever returned nonfinite score');
  const sources = new Map(documents.map((document) => [document.id, document.source]));
  const context = hits.map(({ messageId }) => {
    const source = sources.get(messageId);
    if (!source) throw new Error(`search returned unknown message ${messageId}`);
    return source;
  });
  const messageIds = hits.map((hit) => hit.messageId);

  return {
    step: {
      kind: 'search',
      method: mode,
      topK,
      hits,
      messageIds,
      explanation: `${METHOD[mode]} search over ${documents.length} messages returned ${hits.length} of at most ${topK}.`,
    },
    budget: {
      topK,
      evidenceLimit,
      contextMessageIds: messageIds,
      contextTokens: countContextTokens?.(context) ?? null,
    },
    context,
  };
}
