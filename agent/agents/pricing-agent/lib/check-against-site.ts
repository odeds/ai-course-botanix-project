import { catalogUrl, readPage, type CatalogReader } from "./catalog.ts";
import { checkNames } from "./check-names.ts";

export async function checkAgainstSite(plantId: string, form?: string, origin?: string, reader?: CatalogReader) {
  const html = await readPage(catalogUrl(`/botanicals/${plantId}`), reader);
  return checkNames(html, form, origin);
}
