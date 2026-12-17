import { DEFAULT_PURCHASE_STEP_GRAMS } from "../consts.ts";
import type { CatalogOffer, CatalogPlant, PriceResult, QuoteFound, QuoteNotEnoughStock, QuoteResponse } from "../interfaces.ts";
import { CatalogReadError, catalogUrl, fetchPlantOffers, searchPlants, toPriceOffers, type CatalogReader } from "./catalog.ts";
import { checkAgainstSite } from "./check-against-site.ts";
import { listPlantNames } from "./list-plant-names.ts";
import { calculateCheapestPurchase } from "./price-calculator.ts";
import { toGrams } from "./to-grams.ts";

/*
 * Builds the small QuoteResponse that find_cheapest_offers returns to the model
 * (see QuoteResponse in interfaces.ts). The calculator keeps its full PriceResult;
 * this file keeps only what the model needs to answer and to show the proof.
 */

/** What the tool asks for. Same fields as the tool's input. */
export interface QuoteRequest {
  plant: string;
  /** Amount exactly as the user said it, e.g. 2 for 2 kg. */
  amount: number;
  /** "g", "kg", or anything else (rejected as an unknown unit). */
  unit: string;
  form?: string;
  origin?: string;
  stepGrams?: number;
}

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

/** The list price as the catalog shows it, e.g. "$10.00 / kg", "$10.00 / 500 g" or "$4.00 / 100 g". */
export function formatListPrice(priceUsd: number, perGrams: number): string {
  const unit = perGrams === 1000 ? "kg" : perGrams < 1000 ? `${perGrams} g` : `${perGrams / 1000} kg`;
  return `${usd.format(priceUsd)} / ${unit}`;
}

/** Turns the calculator's result into the "ok" or "not_enough_stock" response. */
export function toQuoteResponse(result: PriceResult, sourceUrl: string): QuoteFound | QuoteNotEnoughStock {
  if (!result.feasible) {
    return {
      status: "not_enough_stock",
      requestedGrams: result.requestedGrams,
      availableGrams: result.availableGrams,
      sourceUrl,
    };
  }
  return {
    status: "ok",
    requestedGrams: result.requestedGrams,
    totalUsd: result.totalUsd,
    // `lines` and `purchases` list the same suppliers in the same order.
    purchases: result.lines.map((line, i) => ({
      ...result.purchases[i],
      listPrice: formatListPrice(line.basePriceUsd, line.perGrams),
      discountPercent: line.discountPercent,
      lineUsd: line.lineUsd,
    })),
    sourceUrl,
  };
}

/**
 * Converts the amount, searches the plant, checks the form and origin against the plant page,
 * reads the matching offers and prices them. Never throws for a request the model can fix:
 * a bad amount or unit is invalid_input, and an unknown plant, form or origin, no matching
 * offers or an unreadable page is not_found. Neither ever carries a price.
 */
export async function findCheapestOffers(request: QuoteRequest, reader?: CatalogReader): Promise<QuoteResponse> {
  const { plant, amount, unit, form, origin } = request;
  const stepGrams = request.stepGrams ?? DEFAULT_PURCHASE_STEP_GRAMS;

  const quantity = toGrams(amount, unit, stepGrams);
  if (!quantity.ok || !quantity.grams) {
    return { status: "invalid_input", reason: quantity.reason ?? "Invalid amount.", ...(quantity.options ? { options: quantity.options } : {}) };
  }
  const requestedGrams = quantity.grams;

  let match: CatalogPlant;
  let offers: CatalogOffer[];
  let sourceUrl: string;
  try {
    const plants = await searchPlants(plant, reader);
    if (plants.length === 0) {
      return { status: "not_found", reason: `No plant matches "${plant}".`, options: await listPlantNames(reader) };
    }
    if (plants.length > 1) {
      return {
        status: "not_found",
        reason: `Several plants match "${plant}". Ask the user which one.`,
        options: plants.map((found) => found.name),
      };
    }
    match = plants[0];

    // Use the site's own spelling of the form and origin, e.g. "dry" -> "Dry".
    const names = await checkAgainstSite(match.id, form, origin, reader);
    if (!names.ok) return { status: "not_found", reason: names.reason ?? "Unknown form or origin.", options: names.options };

    sourceUrl = catalogUrl(`/botanicals/${match.id}`, { form: names.form, origin: names.origin });
    offers = await fetchPlantOffers(match.id, { form: names.form, origin: names.origin }, reader);
    if (offers.length === 0) {
      return {
        status: "not_found",
        reason: `No ${match.name} offers match that form and origin. Options are "form / origin" pairs that exist.`,
        options: await formOriginOptions(match.id, reader),
      };
    }
  } catch (error) {
    if (error instanceof CatalogReadError) return { status: "not_found", reason: error.message };
    throw error;
  }

  let result: PriceResult;
  try {
    result = calculateCheapestPurchase({ requestedGrams, offers: toPriceOffers(offers, match.name), stepGrams });
  } catch (error) {
    return { status: "invalid_input", reason: error instanceof Error ? error.message : String(error) };
  }
  return toQuoteResponse(result, sourceUrl);
}

/** The "form / origin" pairs the plant is sold in, e.g. ["Dry / France", "Raw / India"]. */
async function formOriginOptions(plantId: string, reader?: CatalogReader): Promise<string[]> {
  const all = await fetchPlantOffers(plantId, {}, reader);
  return [...new Set(all.map((offer) => `${offer.form} / ${offer.origin}`))].sort();
}
