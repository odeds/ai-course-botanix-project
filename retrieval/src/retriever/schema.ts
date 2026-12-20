import { readFile } from 'node:fs/promises';
import { PREDICATES } from '../extraction/predicates.js';
import type { JsonValue } from '../shared/contracts.js';
import type { ReadRunner } from './neo4j-run.js';

const SCHEMA_NOTE_FILE = new URL('./schema-note.md', import.meta.url);
const HIDDEN_PROPERTIES = new Set(['embedding', 'embeddingModel']);
const SOURCE_ACTOR_KIND = 'source_actor';

export const READ_NODE_PROPERTIES = `
CALL db.schema.nodeTypeProperties() YIELD nodeLabels, propertyName, propertyTypes
RETURN nodeLabels, propertyName, propertyTypes`;

export const READ_RELATIONSHIP_PROPERTIES = `
CALL db.schema.relTypeProperties() YIELD relType, propertyName, propertyTypes
RETURN relType, propertyName, propertyTypes`;

export const READ_RELATIONSHIP_PATTERNS = `
MATCH (a)-[r]->(b)
RETURN DISTINCT labels(a) AS from, type(r) AS type, labels(b) AS to
ORDER BY type`;

export const READ_ENTITY_CATALOG = `
MATCH (e:Entity)
RETURN e.id AS id, e.kind AS kind, e.name AS name, coalesce(e.aliases, []) AS aliases
ORDER BY kind, id`;

export interface CatalogEntity {
  id: string;
  kind: string;
  name: string;
  aliases: string[];
}

export interface SchemaContext {
  liveSchema: string;
  note: string;
  predicates: string;
  catalog: CatalogEntity[];
}

interface PredicateView {
  description: string;
  subject: { kinds: readonly string[] };
  object?: { kinds: readonly string[]; optional?: boolean };
  context?: { kinds: readonly string[] };
  modalities: readonly string[];
  units?: readonly string[];
  period?: string;
  values?: readonly string[];
  quantityMeaning?: string;
}

function asStrings(value: JsonValue | undefined): string[] {
  let strings: string[] = [];
  if (Array.isArray(value)) strings = value.map((item) => String(item));
  return strings;
}

function propertyLine(name: JsonValue | undefined, types: JsonValue | undefined): string | null {
  if (typeof name !== 'string' || HIDDEN_PROPERTIES.has(name)) return null;
  return `${name}: ${asStrings(types).join('|')}`;
}

function groupProperties(rows: Record<string, JsonValue>[], keyOf: (row: Record<string, JsonValue>) => string): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const properties = groups.get(key) ?? [];
    const line = propertyLine(row.propertyName, row.propertyTypes);
    if (line) properties.push(line);
    groups.set(key, properties);
  }
  return groups;
}

function renderGroups(title: string, groups: Map<string, string[]>): string {
  const lines = [...groups].map(([key, properties]) => `- ${key} {${properties.join(', ')}}`);
  return [`${title}:`, ...lines].join('\n');
}

async function readLiveSchema(read: ReadRunner): Promise<string> {
  const nodes = await read(READ_NODE_PROPERTIES);
  const relationships = await read(READ_RELATIONSHIP_PROPERTIES);
  const patterns = await read(READ_RELATIONSHIP_PATTERNS);
  const nodeGroups = groupProperties(nodes.rows, (row) => asStrings(row.nodeLabels).map((label) => `:${label}`).join(''));
  const relationshipGroups = groupProperties(relationships.rows, (row) => String(row.relType).replaceAll('`', ''));
  const patternLines = patterns.rows.map((row) => {
    const from = asStrings(row.from).join(':');
    const to = asStrings(row.to).join(':');
    return `- (:${from})-[:${String(row.type)}]->(:${to})`;
  });
  return [
    renderGroups('Node labels and properties', nodeGroups),
    renderGroups('Relationship types and properties', relationshipGroups),
    ['Relationship patterns present:', ...patternLines].join('\n'),
  ].join('\n\n');
}

async function readCatalog(read: ReadRunner): Promise<CatalogEntity[]> {
  const { rows } = await read(READ_ENTITY_CATALOG);
  return rows.map((row) => ({
    id: String(row.id),
    kind: String(row.kind),
    name: String(row.name),
    aliases: asStrings(row.aliases),
  }));
}

function renderRole(label: string, role: { kinds: readonly string[]; optional?: boolean } | undefined): string | null {
  if (!role) return null;
  let optional = '';
  if (role.optional) optional = ' (optional)';
  return `${label} ${role.kinds.join('|')}${optional}`;
}

/** The extraction predicate dictionary, so generated Cypher uses real predicate names, roles and units. */
export function renderPredicates(): string {
  const lines = Object.entries(PREDICATES).map(([name, definition]) => {
    const view = definition as PredicateView;
    const parts = [
      renderRole('SUBJECT', view.subject),
      renderRole('OBJECT', view.object),
      renderRole('CONTEXT', view.context),
      `modality ${view.modalities.join('|')}`,
    ];
    if (view.values) parts.push(`value one of ${view.values.map((value) => `'${value}'`).join(', ')}`);
    if (view.units) parts.push(`unit ${view.units.join('|')}`);
    if (view.period) parts.push(`period '${view.period}'`);
    if (view.quantityMeaning) parts.push(`quantity = ${view.quantityMeaning}`);
    const roles = parts.filter((part): part is string => part !== null).join('; ');
    return `- ${name}: ${view.description}. ${roles}`;
  });
  return ['Claim predicates:', ...lines].join('\n');
}

/** Source actors are message-scoped and reached by kind, so they are counted instead of listed. */
export function renderCatalog(catalog: CatalogEntity[]): string {
  if (catalog.length === 0) return 'Entity catalog: empty (no extracted entities in the graph; match message text instead).';
  const named = catalog.filter((entity) => entity.kind !== SOURCE_ACTOR_KIND);
  const sourceActors = catalog.length - named.length;
  const lines = named.map((entity) => {
    let aliases = '';
    if (entity.aliases.length > 0) aliases = ` aka ${entity.aliases.join(', ')}`;
    return `- ${entity.id} (${entity.kind}): ${entity.name}${aliases}`;
  });
  if (sourceActors > 0) {
    lines.push(`- plus ${sourceActors} ${SOURCE_ACTOR_KIND} entities (unnamed message authors); match them with {kind: '${SOURCE_ACTOR_KIND}'} and sourceMessageId, never by id.`);
  }
  return ['Entity catalog (use these exact ids):', ...lines].join('\n');
}

export function renderSchemaContext(context: SchemaContext): string {
  return [
    '## Live graph schema',
    context.liveSchema,
    context.note.trim(),
    '## Predicates',
    context.predicates,
    '## Entities',
    renderCatalog(context.catalog),
  ].join('\n\n');
}

/** Prompt context for Text2Cypher: live schema, the hand-written note, predicates and entity catalog. */
export async function loadSchemaContext(read: ReadRunner): Promise<SchemaContext> {
  try {
    const liveSchema = await readLiveSchema(read);
    const catalog = await readCatalog(read);
    const note = await readFile(SCHEMA_NOTE_FILE, 'utf8');
    console.error('[loadSchemaContext] loaded', { entities: catalog.length });
    return { liveSchema, note, predicates: renderPredicates(), catalog };
  } catch (error) {
    console.error('[loadSchemaContext] failed', { error: error instanceof Error ? error.message : error });
    throw error;
  }
}
