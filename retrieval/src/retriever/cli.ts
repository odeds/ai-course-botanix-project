import '../shared/env.js';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { createDriver, neo4jConfigFromEnv } from '../shared/neo4j.js';
import { createOpenAIEmbedder, embeddingConfigFromEnv } from '../shared/openai-embedder.js';
import { openAIConfigFromEnv } from '../shared/openai-structured.js';
import { RetrieverRequestSchema } from '../shared/request.js';
import { runRetriever, type ValidRetrieverRequest } from './runner.js';

const USAGE = 'Usage: npm run retriever -- --q "question" [--topK 5] [--evidenceLimit 30]';

function optionalNumber(value: string | undefined): number | undefined {
  let parsed: number | undefined;
  if (value === undefined) {
    parsed = undefined;
  } else {
    parsed = Number(value);
  }
  return parsed;
}

/** Parses and validates the arguments before anything connects to Neo4j or OpenAI. */
export function parseRequest(args: string[]): ValidRetrieverRequest {
  const { values } = parseArgs({
    args,
    strict: true,
    allowPositionals: false,
    options: {
      q: { type: 'string' },
      topK: { type: 'string' },
      evidenceLimit: { type: 'string' },
    },
  });
  if (values.q === undefined) throw new Error(USAGE);
  return RetrieverRequestSchema.parse({
    question: values.q,
    mode: 'graph',
    topK: optionalNumber(values.topK),
    evidenceLimit: optionalNumber(values.evidenceLimit),
  });
}

async function main(): Promise<void> {
  const request = parseRequest(process.argv.slice(2));
  const neo4jConfig = neo4jConfigFromEnv();
  const llm = openAIConfigFromEnv();
  const embedder = createOpenAIEmbedder(embeddingConfigFromEnv());
  const driver = createDriver(neo4jConfig);
  console.error('[retriever-cli] start', { topK: request.topK, evidenceLimit: request.evidenceLimit });
  try {
    const result = await runRetriever(request, { driver, database: neo4jConfig.database, llm, embedder });
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await driver.close();
  }
}

function describeError(error: unknown): unknown {
  let message: unknown;
  if (error instanceof z.ZodError) {
    message = z.prettifyError(error);
  } else if (error instanceof Error) {
    message = error.message;
  } else {
    message = error;
  }
  return message;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error('[retriever-cli] failed', describeError(error));
    process.exitCode = 1;
  });
}
