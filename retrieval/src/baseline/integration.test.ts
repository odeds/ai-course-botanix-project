import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Driver } from 'neo4j-driver';
import { importDataset } from '../import/import.js';
import { createDriver } from '../shared/neo4j.js';
import type { EmbeddingIndex } from './embedding-index.js';
import { storeEmbeddings } from './persist.js';

// Same switches as the import integration test. It imports with MERGE and wipes nothing itself,
// but it does overwrite embeddings, so it needs the same dedicated test database.
const uri = process.env.NEO4J_TEST_URI;
const database = process.env.NEO4J_TEST_DATABASE ?? 'neo4j';
const user = process.env.NEO4J_TEST_USER ?? 'neo4j';
const password = process.env.NEO4J_TEST_PASSWORD;
const wipeConfirmed = process.env.NEO4J_TEST_WIPE === 'yes';
const dataset = JSON.parse(readFileSync(new URL('../../data/emails.json', import.meta.url), 'utf8')) as unknown;

const makeIndex = (...ids: string[]): EmbeddingIndex => ({
  provider: 'fake',
  model: 'fake-1',
  dimensions: 2,
  entries: Object.fromEntries(ids.map((id) => [id, { textHash: 'x', vector: [1, 0.5] }])),
});

describe.skipIf(!uri || !password || !wipeConfirmed)('storing embeddings in Neo4j (integration)', () => {
  let driver: Driver;

  const readMessage = async (id: string) => {
    const session = driver.session({ database, defaultAccessMode: 'READ' });
    try {
      const result = await session.run('MATCH (m:Message {id: $id}) RETURN m.embedding AS v, m.embeddingModel AS model', { id });
      return { vector: result.records[0].get('v'), model: result.records[0].get('model') };
    } finally {
      await session.close();
    }
  };

  beforeAll(async () => {
    driver = createDriver({ uri: uri!, user, password: password!, database });
    await importDataset(driver, database, dataset);
  });

  afterAll(async () => {
    await driver?.close();
  });

  it('stores the vector and model on the message', async () => {
    expect(await storeEmbeddings(driver, database, makeIndex('MSG-001'))).toBe(1);
    expect(await readMessage('MSG-001')).toEqual({ vector: [1, 0.5], model: 'fake-1' });
  });

  it('stores nothing when a message is missing', async () => {
    const before = await readMessage('MSG-002');
    await expect(storeEmbeddings(driver, database, makeIndex('MSG-002', 'MSG-999'))).rejects.toThrow('npm run import');
    expect(await readMessage('MSG-002')).toEqual(before);
  });
});
