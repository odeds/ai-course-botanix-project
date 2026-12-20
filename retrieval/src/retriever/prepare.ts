import type { Driver, Session } from 'neo4j-driver';
import { createReadRunner, type JsonRow, type ReadRunner } from './neo4j-run.js';

export const MESSAGE_BODY_INDEX = 'message_body';
export const MESSAGE_EMBEDDING_INDEX = 'message_embedding';

const INDEX_ONLINE_TIMEOUT_SECONDS = 300;
const ONLINE_STATE = 'ONLINE';
const PREPARE_HINT = 'run npm run retriever:prepare';

export enum IndexType {
  Fulltext = 'FULLTEXT',
  Vector = 'VECTOR',
}

export const CREATE_FULLTEXT_INDEX =
  `CREATE FULLTEXT INDEX ${MESSAGE_BODY_INDEX} IF NOT EXISTS FOR (m:Message) ON EACH [m.body]`;

export const READ_EMBEDDING_SHAPE = `
MATCH (m:Message) WHERE m.embedding IS NOT NULL
RETURN collect(DISTINCT size(m.embedding)) AS dimensions,
       collect(DISTINCT m.embeddingModel) AS models,
       count(m) AS embedded`;

export const READ_MESSAGE_INDEXES = `
SHOW INDEXES YIELD name, type, state, labelsOrTypes, properties, options
WHERE type IN $types AND labelsOrTypes = ['Message']
RETURN name, type, state, properties,
       options.indexConfig['vector.dimensions'] AS dimensions,
       options.indexConfig['vector.similarity_function'] AS similarity
ORDER BY name`;

export const READ_EMBEDDING_MODELS = `
MATCH (m:Message) WHERE m.embeddingModel IS NOT NULL
RETURN collect(DISTINCT m.embeddingModel) AS models`;

export interface EmbeddingShape {
  dimensions: number;
  model: string;
  embedded: number;
}

export interface IndexInfo {
  name: string;
  state: string;
  dimensions: number | null;
  similarity: string | null;
}

export interface RetrieverIndexes {
  fulltext: string;
  vector: string;
}

export interface PrepareResult extends EmbeddingShape {
  indexes: RetrieverIndexes;
  created: string[];
}

/** Neo4j does not accept parameters in index options, so the dimension is checked before it is inlined. */
export function createVectorIndexStatement(dimensions: number): string {
  if (!Number.isSafeInteger(dimensions) || dimensions < 1) throw new Error(`invalid embedding dimension: ${dimensions}`);
  return `CREATE VECTOR INDEX ${MESSAGE_EMBEDDING_INDEX} IF NOT EXISTS FOR (m:Message) ON m.embedding
OPTIONS { indexConfig: { \`vector.dimensions\`: ${dimensions}, \`vector.similarity_function\`: 'cosine' } }`;
}

export function toEmbeddingShape(dimensions: number[], models: string[], embedded: number): EmbeddingShape {
  if (embedded === 0) throw new Error('no Message has an embedding; run npm run index first');
  if (dimensions.length !== 1) throw new Error(`Message embeddings have mixed dimensions: ${dimensions.join(', ')}`);
  if (models.length !== 1) throw new Error(`Message embeddings come from several models: ${models.join(', ')}; run npm run index`);
  return { dimensions: dimensions[0], model: models[0], embedded };
}

function toIndexInfo(row: JsonRow): IndexInfo {
  let dimensions: number | null = null;
  let similarity: string | null = null;
  if (typeof row.dimensions === 'number') dimensions = row.dimensions;
  if (typeof row.similarity === 'string') similarity = row.similarity;
  return { name: String(row.name), state: String(row.state), dimensions, similarity };
}

function coversOnly(row: JsonRow, property: string): boolean {
  return Array.isArray(row.properties) && row.properties.length === 1 && row.properties[0] === property;
}

/** Any existing index on the right property is reused, whatever its name (another tool may have created it). */
export function pickIndexes(rows: JsonRow[]): { fulltext: IndexInfo | null; vector: IndexInfo | null } {
  let fulltext: IndexInfo | null = null;
  let vector: IndexInfo | null = null;
  for (const row of rows) {
    if (!fulltext && row.type === IndexType.Fulltext && coversOnly(row, 'body')) fulltext = toIndexInfo(row);
    if (!vector && row.type === IndexType.Vector && coversOnly(row, 'embedding')) vector = toIndexInfo(row);
  }
  return { fulltext, vector };
}

async function readMessageIndexes(read: ReadRunner): Promise<{ fulltext: IndexInfo | null; vector: IndexInfo | null }> {
  const { rows } = await read(READ_MESSAGE_INDEXES, { types: [IndexType.Fulltext, IndexType.Vector] });
  return pickIndexes(rows);
}

async function readEmbeddingShape(session: Session): Promise<EmbeddingShape> {
  const result = await session.executeRead((tx) => tx.run(READ_EMBEDDING_SHAPE));
  const record = result.records[0];
  const dimensions = record.get('dimensions').map((value: unknown) => Number(value));
  const models = record.get('models') as string[];
  const embedded = Number(record.get('embedded'));
  return toEmbeddingShape(dimensions, models, embedded);
}

function assertVectorDimensions(index: IndexInfo, expected: number): void {
  if (index.dimensions !== expected) {
    throw new Error(
      `vector index ${index.name} has ${index.dimensions} dimensions but embeddings have ${expected}; ` +
        `drop the index and run npm run retriever:prepare again`,
    );
  }
}

/**
 * Makes sure Message.body has a full-text index and Message.embedding a vector index, creating only what is missing.
 * Safe to run again.
 */
export async function prepareRetriever(driver: Driver, database: string): Promise<PrepareResult> {
  const session = driver.session({ database });
  const read = createReadRunner(driver, database);
  const created: string[] = [];
  console.log('[prepareRetriever] start', { database });
  try {
    const shape = await readEmbeddingShape(session);
    console.log('[prepareRetriever] embeddings', shape);
    const existing = await readMessageIndexes(read);
    if (!existing.fulltext) {
      await session.run(CREATE_FULLTEXT_INDEX);
      created.push(MESSAGE_BODY_INDEX);
    }
    if (!existing.vector) {
      await session.run(createVectorIndexStatement(shape.dimensions));
      created.push(MESSAGE_EMBEDDING_INDEX);
    }
    await session.run('CALL db.awaitIndexes($timeout)', { timeout: INDEX_ONLINE_TIMEOUT_SECONDS });
    const indexes = await readMessageIndexes(read);
    if (!indexes.fulltext || !indexes.vector) throw new Error('Message indexes were not created');
    assertVectorDimensions(indexes.vector, shape.dimensions);
    console.log('[prepareRetriever] done', { created, fulltext: indexes.fulltext.name, vector: indexes.vector.name });
    return { ...shape, indexes: { fulltext: indexes.fulltext.name, vector: indexes.vector.name }, created };
  } catch (error) {
    console.error('[prepareRetriever] failed', { database, error: error instanceof Error ? error.message : error });
    throw error;
  } finally {
    await session.close();
  }
}

function assertOnline(index: IndexInfo | null, description: string): string {
  if (!index) throw new Error(`no ${description} index on Message; ${PREPARE_HINT}`);
  if (index.state !== ONLINE_STATE) throw new Error(`index ${index.name} is ${index.state}, not ${ONLINE_STATE}; ${PREPARE_HINT}`);
  return index.name;
}

async function assertEmbeddingModel(read: ReadRunner, questionModel: string): Promise<void> {
  const { rows } = await read(READ_EMBEDDING_MODELS);
  const models = rows[0]?.models;
  if (!Array.isArray(models) || models.length === 0) throw new Error('no Message has an embedding; run npm run index -- --neo4j');
  if (models.length > 1) throw new Error(`Message embeddings come from several models: ${models.join(', ')}; run npm run index -- --neo4j`);
  if (models[0] !== questionModel) {
    throw new Error(`questions would be embedded with ${questionModel} but messages use ${String(models[0])}; set EMBEDDING_MODEL to match`);
  }
}

/** Fails early, with the command to run, when an index is missing or the question model differs from the stored one. */
export async function assertRetrieverReady(read: ReadRunner, questionModel: string): Promise<RetrieverIndexes> {
  const indexes = await readMessageIndexes(read);
  const fulltext = assertOnline(indexes.fulltext, 'full-text Message.body');
  const vector = assertOnline(indexes.vector, 'vector Message.embedding');
  await assertEmbeddingModel(read, questionModel);
  return { fulltext, vector };
}
