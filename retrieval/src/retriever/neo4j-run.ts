import neo4j, { type Driver } from 'neo4j-driver';
import type { JsonValue, QueryTrace } from '../shared/contracts.js';

export const READ_TIMEOUT_MS = 10_000;
const TRACE_VECTOR_MIN_LENGTH = 64;

export type JsonRow = Record<string, JsonValue>;
export type QueryParameters = Record<string, JsonValue>;

export interface ReadResult {
  rows: JsonRow[];
  trace: QueryTrace;
}

export type ReadRunner = (cypher: string, parameters?: QueryParameters) => Promise<ReadResult>;

function isTemporal(value: unknown): boolean {
  return neo4j.isDate(value) || neo4j.isDateTime(value) || neo4j.isLocalDateTime(value)
    || neo4j.isTime(value) || neo4j.isLocalTime(value) || neo4j.isDuration(value);
}

/** Neo4j integers, temporals, points, nodes, relationships and paths become plain JSON. */
export function toJsonValue(value: unknown): JsonValue {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : String(value);
  if (typeof value === 'bigint') return value.toString();
  if (neo4j.isInt(value)) return value.inSafeRange() ? value.toNumber() : value.toString();
  if (isTemporal(value)) return String(value);
  if (neo4j.isPoint(value)) return { srid: toJsonValue(value.srid), x: value.x, y: value.y, z: value.z ?? null };
  if (neo4j.isNode(value)) return { labels: value.labels, properties: toJsonValue(value.properties) };
  if (neo4j.isRelationship(value)) return { type: value.type, properties: toJsonValue(value.properties) };
  if (neo4j.isPath(value)) {
    return {
      nodes: [value.start, ...value.segments.map((segment) => segment.end)].map(toJsonValue),
      relationships: value.segments.map((segment) => toJsonValue(segment.relationship)),
    };
  }
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, toJsonValue(item)]));
  }
  return String(value);
}

function isLongNumberList(value: JsonValue): value is number[] {
  return Array.isArray(value) && value.length >= TRACE_VECTOR_MIN_LENGTH && value.every((item) => typeof item === 'number');
}

/** Embedding vectors are replaced by a short note so a trace stays readable. */
export function toTraceParameters(parameters: QueryParameters): QueryParameters {
  return Object.fromEntries(Object.entries(parameters).map(([key, value]) => {
    let traced: JsonValue = value;
    if (isLongNumberList(value)) traced = `<vector of ${value.length} numbers>`;
    return [key, traced];
  }));
}

/** JavaScript numbers reach Neo4j as floats; top-level whole numbers (e.g. LIMIT $n) must be integers. */
function toDriverParameters(parameters: QueryParameters): Record<string, unknown> {
  return Object.fromEntries(Object.entries(parameters).map(([key, value]) => {
    let driverValue: unknown = value;
    if (typeof value === 'number' && Number.isSafeInteger(value)) driverValue = neo4j.int(value);
    return [key, driverValue];
  }));
}

/** Runs each query in a READ transaction, so Neo4j itself refuses writes. */
export function createReadRunner(driver: Driver, database: string, timeoutMs = READ_TIMEOUT_MS): ReadRunner {
  return async (cypher, parameters = {}) => {
    const session = driver.session({ database, defaultAccessMode: neo4j.session.READ });
    try {
      const result = await session.executeRead(
        (tx) => tx.run(cypher, toDriverParameters(parameters)),
        { timeout: timeoutMs },
      );
      const rows = result.records.map((record) => toJsonValue(record.toObject()) as JsonRow);
      const trace = { text: cypher, parameters: toTraceParameters(parameters), returnedRows: rows.length };
      return { rows, trace };
    } catch (error) {
      console.error('[runRead] failed', { cypher, error: error instanceof Error ? error.message : error });
      throw error;
    } finally {
      await session.close();
    }
  };
}
