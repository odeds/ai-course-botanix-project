import type { Driver } from 'neo4j-driver';
import { EmbeddingIndexSchema, type EmbeddingIndex } from './embedding-index.js';

export const STORE_EMBEDDINGS = `
UNWIND $rows AS row
MATCH (m:Message {id: row.id})
SET m.embedding = row.vector, m.embeddingModel = $model
RETURN count(m) AS n`;

/** Copies the index onto the Message nodes made by `npm run import`. All or nothing: a missing message rolls it back. */
export async function storeEmbeddings(driver: Driver, database: string, index: EmbeddingIndex): Promise<number> {
  const rows = Object.entries(EmbeddingIndexSchema.parse(index).entries).map(([id, { vector }]) => ({ id, vector }));
  const session = driver.session({ database });
  try {
    return await session.executeWrite(async (tx) => {
      const result = await tx.run(STORE_EMBEDDINGS, { rows, model: index.model });
      const stored = Number(result.records[0].get('n').toString());
      if (stored !== rows.length) {
        throw new Error(`Neo4j has ${stored} of ${rows.length} messages; run npm run import first`);
      }
      return stored;
    });
  } finally {
    await session.close();
  }
}
