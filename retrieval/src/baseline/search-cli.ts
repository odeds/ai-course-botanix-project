import '../shared/env.js';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import type { RetrieverRequest, SearchRetriever } from '../shared/contracts.js';
import { runBaseline } from './baseline.js';
import { loadDocuments, type MessageDocument } from './documents.js';
import { readEmbeddingIndex } from './embedding-index.js';
import { createKeywordRetriever } from './keyword.js';
import { createOpenAIEmbedder, embeddingConfigFromEnv } from '../shared/openai-embedder.js';
import { createVectorRetriever } from './vector.js';

const USAGE = 'Usage: npm run search -- "question" [--mode keyword|vector] [--top-k 5] [--evidence-limit 30]';

async function loadVectorRetriever(documents: MessageDocument[]): Promise<SearchRetriever> {
  const embedder = createOpenAIEmbedder(embeddingConfigFromEnv());
  const index = await readEmbeddingIndex();
  if (!index) throw new Error('no embedding index yet; run npm run index');
  return createVectorRetriever(documents, index, embedder);
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      mode: { type: 'string', default: 'keyword' },
      'top-k': { type: 'string' },
      'evidence-limit': { type: 'string' },
    },
  });
  if (positionals.length !== 1) throw new Error(USAGE);

  // runBaseline validates these values, so the cast does not let a bad one through.
  const request = {
    question: positionals[0],
    mode: values.mode,
    topK: values['top-k'] === undefined ? undefined : Number(values['top-k']),
    evidenceLimit: values['evidence-limit'] === undefined ? undefined : Number(values['evidence-limit']),
  } as RetrieverRequest;

  const documents = await loadDocuments();
  const retrievers =
    request.mode === 'vector'
      ? { vector: await loadVectorRetriever(documents) }
      : { keyword: createKeywordRetriever(documents) };
  const { step, budget, context } = await runBaseline(request, { documents, retrievers });

  console.log(step.explanation);
  step.hits.forEach((hit, i) => {
    const { subject, body } = context[i];
    console.log(`${String(i + 1).padStart(2)}. ${hit.messageId}  ${hit.score.toFixed(4)}  [${subject}] ${body.slice(0, 700)}`);
  });
  console.log('Budget:', JSON.stringify(budget));
}

main().catch((error: unknown) => {
  console.error(error instanceof z.ZodError ? z.prettifyError(error) : error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
