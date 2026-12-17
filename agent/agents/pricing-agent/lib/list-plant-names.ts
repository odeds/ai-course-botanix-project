import { CatalogReadError, searchPlants, type CatalogReader } from "./catalog.ts";

/** All plant names in the catalog. The list only helps the model, so a failed read returns []. */
export async function listPlantNames(reader?: CatalogReader): Promise<string[]> {
  try {
    return (await searchPlants("", reader)).map((plant) => plant.name);
  } catch (error) {
    if (error instanceof CatalogReadError) return [];
    throw error;
  }
}
