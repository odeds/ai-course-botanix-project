import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { CATALOG_BASE_URL, CENTS_PER_USD } from "../consts.ts";
import type { CatalogOffer, CatalogPlant, Offer, OfferFilters } from "../interfaces.ts";
import { locateOfferFields, locatePlantFields } from "./locate-fields.ts";
import {
  DEFAULT_OFFER_MAP,
  DEFAULT_PLANT_MAP,
  parseOfferFieldMap,
  parsePlantFieldMap,
  readOffers,
  readPlants,
  type OfferFieldMap,
  type PlantFieldMap,
} from "./page-fields.ts";

/*
 * Catalog reading for the pricing agent.
 *
 * The catalog is the local Field & Petal site (agent/supplier-site, start it with
 * the repo's dev script). Useful pages:
 * - `/?q=<text>` searches plants by common and botanical name (e.g. "centella" or "gotu kola").
 * - `/botanicals/<plantId>?form=<form>&origin=<origin>` lists the offers for one plant,
 *   filtered by form and origin. Leave a filter out for "any".
 * - `/offers/<offerId>` shows one offer.
 *
 * On a plant page each offer is an `li` in `ul.offer-list`. The supplier name is the `h3`,
 * "<form> · <origin>" is the `p.muted` under it, and `div.quote-line` carries the numbers
 * the quote uses: `data-stock` (grams), `data-price` (cents) and `data-unit` (grams the price buys).
 *
 * A normal page is copied with the saved field map and no model. When that map no longer
 * returns a complete offer list, a model may return new locations only. The numbers are
 * still copied from the HTML. A failed read throws CatalogReadError and does not invent offers.
 */

export class NotImplementedError extends Error {
  constructor(what: string) {
    super(`${what} is not implemented yet. See agent/agents/pricing-agent/README.md.`);
    this.name = "NotImplementedError";
  }
}

/** The page could not be turned into a complete plant or offer list. Do not price it. */
export class CatalogReadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CatalogReadError";
  }
}

export type CatalogReader = {
  fetchPage?: (url: string) => Promise<string>;
  loadOfferMap?: () => Promise<OfferFieldMap> | OfferFieldMap;
  saveOfferMap?: (map: OfferFieldMap) => Promise<void> | void;
  locateOfferFields?: (html: string, current: OfferFieldMap) => Promise<OfferFieldMap>;
  loadPlantMap?: () => Promise<PlantFieldMap> | PlantFieldMap;
  savePlantMap?: (map: PlantFieldMap) => Promise<void> | void;
  locatePlantFields?: (html: string, current: PlantFieldMap) => Promise<PlantFieldMap>;
};

const CANNOT_QUOTE = "Cannot quote. The catalog page did not yield a complete offer list.";
const DUPLICATE_SUPPLIER = "Cannot quote. The page lists the same supplier twice.";
const mapFile = fileURLToPath(new URL("../field-map.json", import.meta.url));

/** Builds a catalog URL, e.g. catalogUrl("/botanicals/centella", { form: "Dry" }). Empty values are left out. */
export function catalogUrl(path: string, params: Record<string, string | undefined> = {}): string {
  const url = new URL(path, CATALOG_BASE_URL);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  return url.href;
}

/**
 * Finds the plants that match a name (common or botanical).
 * Returns [] when the page itself says there are no matches.
 */
export async function searchPlants(query: string, reader?: CatalogReader): Promise<CatalogPlant[]> {
  const html = await readPage(catalogUrl("/", { q: query }), reader);
  const saved = await currentPlantMap(reader);
  const first = readPlants(html, saved);
  if (first.kind === "ok") return first.plants;

  let next: PlantFieldMap;
  try {
    const locate = reader?.locatePlantFields ?? ((page, current) => locatePlantFields(page, current));
    next = await locate(html, saved);
  } catch {
    throw new CatalogReadError("Cannot quote. The catalog page did not yield a plant list.");
  }
  const repaired = readPlants(html, next);
  if (repaired.kind !== "ok") {
    throw new CatalogReadError("Cannot quote. The catalog page did not yield a plant list.");
  }
  if (!samePlantMap(next, saved)) await storePlantMap(next, reader);
  return repaired.plants;
}

/**
 * Reads the offers for one plant that match the filters.
 * Returns [] when the page says "No matching offers.".
 * Throws CatalogReadError when the page shape or a repeated supplier makes a quote unsafe.
 */
export async function fetchPlantOffers(
  plantId: string,
  filters: OfferFilters = {},
  reader?: CatalogReader,
): Promise<CatalogOffer[]> {
  const html = await readPage(
    catalogUrl(`/botanicals/${plantId}`, { form: filters.form, origin: filters.origin }),
    reader,
  );
  const saved = await currentOfferMap(reader);
  const first = settle(readOffers(html, saved));
  if (first) return first;

  let next: OfferFieldMap;
  try {
    const locate = reader?.locateOfferFields ?? ((page, current) => locateOfferFields(page, current));
    next = await locate(html, saved);
  } catch {
    throw new CatalogReadError(CANNOT_QUOTE);
  }
  const repaired = readOffers(html, next);
  if (repaired.kind === "duplicate") throw new CatalogReadError(DUPLICATE_SUPPLIER);
  if (repaired.kind !== "ok") throw new CatalogReadError(CANNOT_QUOTE);
  if (!sameMap(next, saved)) await storeOfferMap(next, reader);
  return repaired.offers;
}

/**
 * Converts catalog offers to the price calculator's `Offer` input.
 * With a plant name, each offer also gets a productName of "<form> <plant name>", e.g. "Dry Centella".
 */
export function toPriceOffers(catalogOffers: CatalogOffer[], plantName?: string): Offer[] {
  return catalogOffers.map((offer) => ({
    supplier: offer.supplier,
    stockGrams: offer.stockGrams,
    priceUsd: offer.priceCents / CENTS_PER_USD,
    perGrams: offer.perGrams,
    ...(plantName ? { productName: `${offer.form} ${plantName}` } : {}),
  }));
}

/** A finished read. Undefined means the map did not fit the page, so another map may be tried. */
function settle(parsed: ReturnType<typeof readOffers>): CatalogOffer[] | undefined {
  if (parsed.kind === "ok") return parsed.offers;
  if (parsed.kind === "empty") return [];
  if (parsed.kind === "duplicate") throw new CatalogReadError(DUPLICATE_SUPPLIER);
  return undefined;
}

export async function readPage(url: string, reader?: CatalogReader): Promise<string> {
  if (reader?.fetchPage) return reader.fetchPage(url);
  const response = await fetch(url);
  if (!response.ok) throw new CatalogReadError(`Cannot read catalog page (${response.status}).`);
  return response.text();
}

async function currentOfferMap(reader?: CatalogReader): Promise<OfferFieldMap> {
  if (reader) return Promise.resolve(reader.loadOfferMap?.() ?? DEFAULT_OFFER_MAP);
  return (await loadSavedMaps()).offers;
}

async function currentPlantMap(reader?: CatalogReader): Promise<PlantFieldMap> {
  if (reader) return Promise.resolve(reader.loadPlantMap?.() ?? DEFAULT_PLANT_MAP);
  return (await loadSavedMaps()).plants;
}

async function storeOfferMap(map: OfferFieldMap, reader?: CatalogReader): Promise<void> {
  if (reader) {
    await reader.saveOfferMap?.(map);
    return;
  }
  const saved = await loadSavedMaps();
  await writeSavedMaps({ offers: map, plants: saved.plants });
}

async function storePlantMap(map: PlantFieldMap, reader?: CatalogReader): Promise<void> {
  if (reader) {
    await reader.savePlantMap?.(map);
    return;
  }
  const saved = await loadSavedMaps();
  await writeSavedMaps({ offers: saved.offers, plants: map });
}

async function loadSavedMaps(): Promise<{ offers: OfferFieldMap; plants: PlantFieldMap }> {
  try {
    const parsed = JSON.parse(await readFile(mapFile, "utf8")) as unknown;
    if (!parsed || typeof parsed !== "object") return freshMaps();
    const record = parsed as Record<string, unknown>;
    if (record.offers && record.plants) {
      return {
        offers: parseOfferFieldMap(JSON.stringify(record.offers)),
        plants: parsePlantFieldMap(JSON.stringify(record.plants)),
      };
    }
    return { offers: parseOfferFieldMap(JSON.stringify(parsed)), plants: DEFAULT_PLANT_MAP };
  } catch {
    return freshMaps();
  }
}

function freshMaps(): { offers: OfferFieldMap; plants: PlantFieldMap } {
  return { offers: DEFAULT_OFFER_MAP, plants: DEFAULT_PLANT_MAP };
}

async function writeSavedMaps(maps: { offers: OfferFieldMap; plants: PlantFieldMap }): Promise<void> {
  await writeFile(mapFile, `${JSON.stringify(maps, null, 2)}\n`);
}

function samePlantMap(left: PlantFieldMap, right: PlantFieldMap): boolean {
  return (Object.keys(DEFAULT_PLANT_MAP) as (keyof PlantFieldMap)[]).every((key) => left[key] === right[key]);
}

function sameMap(left: OfferFieldMap, right: OfferFieldMap): boolean {
  return (Object.keys(DEFAULT_OFFER_MAP) as (keyof OfferFieldMap)[]).every((key) => left[key] === right[key]);
}
