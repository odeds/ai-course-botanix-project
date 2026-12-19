import '../shared/env.js';
import { parseArgs } from 'node:util';
import { createDriver, neo4jConfigFromEnv } from '../shared/neo4j.js';
import { loadDocuments } from './documents.js';
import { buildEmbeddingIndex, INDEX_FILE, readEmbeddingIndex, writeEmbeddingIndex } from './embedding-index.js';
import { createOpenAIEmbedder, listPriceUsd, embeddingConfigFromEnv } from '../shared/openai-embedder.js';
import { storeEmbeddings } from './persist.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { neo4j: { type: 'boolean', default: false } } });
  const embedder = createOpenAIEmbedder(embeddingConfigFromEnv());
  const { index, embedded, reused, tokens } = await buildEmbeddingIndex(
    await loadDocuments(),
    embedder,
    await readEmbeddingIndex(),
  );
  await writeEmbeddingIndex(index);

  const cost = listPriceUsd(index.model, tokens);
  console.log(`Model: ${index.provider}/${index.model}, ${index.dimensions} dimensions`);
  console.log(`Messages: ${embedded} embedded, ${reused} reused from cache`);
  console.log(`Tokens: ${tokens ?? 'not reported'}, list price: ${cost === null ? 'unknown' : `$${cost.toFixed(6)}`}`);
  console.log(`Saved to ${INDEX_FILE}`);

  if (values.neo4j) {
    const config = neo4jConfigFromEnv();
    const driver = createDriver(config);
    try {
      console.log(`Stored on ${await storeEmbeddings(driver, config.database, index)} Message nodes.`);
    } finally {
      await driver.close();
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
