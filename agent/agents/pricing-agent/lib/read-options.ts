import { CatalogReadError } from "./catalog.ts";

export function readOptions(html: string, name: string): string[] {
  const start = html.split(`<select name="${name}">`)[1];
  if (!start) throw new CatalogReadError(`Cannot quote. The plant page has no "${name}" list.`);
  const box = start.split("</select>")[0];
  return [...box.matchAll(/<option>([^<]+)<\/option>/g)].map((found) => found[1]);
}
