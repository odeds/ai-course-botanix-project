import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const NonBlank = z.string().min(1).refine(s => s.trim().length > 0);
export const NameSourceSchema = z.strictObject({
  url: z.url().refine(s => /^https?:\/\//i.test(s), 'Expected HTTP(S) reference URL'),
  recordId: NonBlank.optional(),
  reviewedBy: NonBlank,
  reviewedAt: z.iso.date(),
});
const base = { id: NonBlank, name: NonBlank, aliases: z.array(NonBlank) };
const PlantSchema = z.strictObject({
  ...base, kind: z.literal('plant'), commonName: NonBlank,
  scientificName: NonBlank.nullable(), scientificNameSource: NameSourceSchema.optional(),
});
const ProductSchema = z.strictObject({
  ...base, kind: z.literal('product'),
  form: z.enum(['seed', 'fresh', 'dried', 'other', 'unknown']),
  plantId: NonBlank.optional(), plantLinkSource: NameSourceSchema.optional(),
});
const OtherEntitySchema = z.strictObject({
  ...base, kind: z.enum(['person', 'organization', 'project', 'booking']),
});
const SourceActorSchema = z.strictObject({
  ...base, kind: z.literal('source_actor'), sourceMessageId: NonBlank,
});
export const CanonicalEntitySchema = z.union([PlantSchema, ProductSchema, OtherEntitySchema, SourceActorSchema])
  .superRefine((entity, ctx) => {
    const issue = (path: string[], message: string) =>
      ctx.addIssue({ code: 'custom', path, message });
    if (entity.kind === 'plant') {
      if (entity.name !== entity.commonName) issue(['commonName'], 'Plant name must equal preferred common name');
      if ((entity.scientificName !== null) !== (entity.scientificNameSource !== undefined)) {
        issue(['scientificNameSource'], 'Scientific name and reference must be present together');
      }
    }
    if (entity.kind === 'product' &&
        (entity.plantId !== undefined) !== (entity.plantLinkSource !== undefined)) {
      issue(['plantLinkSource'], 'Plant ID and reference must be present together');
    }
  });

export type CanonicalEntity = z.infer<typeof CanonicalEntitySchema>;
export type NameSource = z.infer<typeof NameSourceSchema>;

export const IdentityRegistrySchema = z.strictObject({
  version: NonBlank,
  entities: z.array(CanonicalEntitySchema),
}).superRefine(({ entities }, ctx) => {
  const byId = new Map<string, CanonicalEntity>();
  entities.forEach((entity, i) => {
    if (byId.has(entity.id)) ctx.addIssue({
      code: 'custom', path: ['entities', i, 'id'], message: 'Duplicate canonical ID',
    });
    byId.set(entity.id, entity);
  });
  entities.forEach((entity, i) => {
    if (entity.kind === 'product' && entity.plantId !== undefined &&
        byId.get(entity.plantId)?.kind !== 'plant') {
      ctx.addIssue({ code: 'custom', path: ['entities', i, 'plantId'], message: 'Plant link must reference an existing plant' });
    }
  });
});

export type IdentityRegistryData = z.infer<typeof IdentityRegistrySchema>;

/** Registry of explicit reviewed IDs. No name matching or inferred identities. */
export class IdentityRegistry {
  private readonly data: IdentityRegistryData;
  private readonly byId: Map<string, CanonicalEntity>;

  constructor(raw: unknown) {
    this.data = IdentityRegistrySchema.parse(raw);
    this.byId = new Map(this.data.entities.map(entity => [entity.id, entity]));
  }

  get version(): string { return this.data.version; }

  get(id: string): CanonicalEntity | undefined {
    const entity = this.byId.get(id);
    return entity === undefined ? undefined : structuredClone(entity);
  }

  all(): CanonicalEntity[] {
    return structuredClone(this.data.entities);
  }
}

export const REGISTRY_FILE = fileURLToPath(new URL('../shared/plant-names.json', import.meta.url));

export async function loadIdentityRegistry(path = REGISTRY_FILE): Promise<IdentityRegistry> {
  return new IdentityRegistry(JSON.parse(await readFile(path, 'utf8')));
}
