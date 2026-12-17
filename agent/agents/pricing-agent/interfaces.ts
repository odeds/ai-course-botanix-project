/*
 * All interfaces and types of the pricing agent.
 * - Price calculator: Offer, PriceRequest, PurchaseLine, PurchaseItem, PriceResult (lib/price-calculator.ts).
 * - Tool response to the model: QuoteResponse, QuoteLine, QuoteFound, QuoteNotEnoughStock, QuoteNotFound, QuoteInvalidInput.
 * - Catalog reading: CatalogPlant, OfferFilters, CatalogOffer (lib/catalog.ts).
 */

// ---- Price calculator ----

/** One supplier's offer for the plant, as read from the catalog. */
export interface Offer {
  /** Supplier name as shown on the offer, e.g. "Juniper & Row". Must be unique within one request. */
  supplier: string;
  /** Grams in stock for this offer (whole number, 0 or more). Only whole purchase steps can be bought; any remainder is ignored. */
  stockGrams: number;
  /** Base list price in USD for `perGrams` grams, before any discount, e.g. 10 for "$10.00 / 1 kg". */
  priceUsd: number;
  /** How many grams `priceUsd` buys (whole number, more than 0), e.g. 1000 for "$10.00 / 1 kg". */
  perGrams: number;
  /** Optional product name for the result's `purchases`, e.g. "Dry Centella". */
  productName?: string;
}

/** Input of `calculateCheapestPurchase`. */
export interface PriceRequest {
  /** Total grams to buy, exactly (2 kg = 2000). Must be a whole multiple of `stepGrams`. */
  requestedGrams: number;
  /** Offers that already match the plant, form and origin. At least one, each supplier at most once. */
  offers: Offer[];
  /** Purchase step in grams. Optional, defaults to DEFAULT_PURCHASE_STEP_GRAMS in consts.ts (100). Set it only for plants sold in smaller units. */
  stepGrams?: number;
}

/** One supplier to buy from in the cheapest combination. */
export interface PurchaseLine {
  supplier: string;
  /** Grams to buy from this supplier. */
  grams: number;
  /** The offer's base price in USD for `perGrams` grams. */
  basePriceUsd: number;
  perGrams: number;
  /** Line price before the discount, in USD. */
  undiscountedUsd: number;
  /** Discount on this line, 0 to MAX_DISCOUNT_PERCENT (consts.ts). */
  discountPercent: number;
  /** Line price after the discount, rounded to the cent, in USD. */
  lineUsd: number;
}

/** One thing to buy, in the short form the agent reports, e.g. { supplier: "Juniper & Row", amount: 1500, unit: "grams", productName: "Dry Centella" }. */
export interface PurchaseItem {
  supplier: string;
  /** How much to buy from this supplier, in `unit`. */
  amount: number;
  /** Always PURCHASE_UNIT (consts.ts). */
  unit: "grams";
  /** The offer's `productName`, or "" when the offer has none. */
  productName: string;
}

/** The cheapest combination that buys exactly the requested grams. */
export interface FeasiblePriceResult {
  feasible: true;
  requestedGrams: number;
  stepGrams: number;
  totalGrams: number;
  /** Sum of the lines' `lineUsd`. */
  totalUsd: number;
  /** Only suppliers to buy from, in the order of the request's offers. */
  lines: PurchaseLine[];
  /** The same purchase as `lines`, one item per supplier, without the prices. */
  purchases: PurchaseItem[];
}

/** Returned when all the offers together don't have enough stock. */
export interface InfeasiblePriceResult {
  feasible: false;
  requestedGrams: number;
  stepGrams: number;
  /** Grams that can be bought across all offers, in whole steps. */
  availableGrams: number;
  reason: string;
  /** Always empty: nothing can be bought. */
  purchases: PurchaseItem[];
}

/** Output of `calculateCheapestPurchase`. Check `feasible` first. */
export type PriceResult = FeasiblePriceResult | InfeasiblePriceResult;

// ---- Tool response to the model ----

/** What find_cheapest_offers returns to the model. Check `status` first. */
export type QuoteResponse = QuoteFound | QuoteNotEnoughStock | QuoteNotFound | QuoteInvalidInput;

/** One supplier line: what to buy plus its proof (list price, discount, line price). */
export interface QuoteLine extends PurchaseItem {
  /** List price as the catalog shows it, e.g. "$10.00 / kg" or "$10.00 / 500 g". */
  listPrice: string;
  /** Discount on this line, 0 to MAX_DISCOUNT_PERCENT (consts.ts). */
  discountPercent: number;
  /** Line price after the discount, rounded to the cent, in USD. */
  lineUsd: number;
}

/** The cheapest purchase was found. */
export interface QuoteFound {
  status: "ok";
  requestedGrams: number;
  /** Sum of the lines' `lineUsd`. */
  totalUsd: number;
  /** Only the suppliers to buy from. */
  purchases: QuoteLine[];
  /** The filtered catalog page the offers were read from, so the user can check it. */
  sourceUrl: string;
}

/** The matching offers together don't have enough stock. */
export interface QuoteNotEnoughStock {
  status: "not_enough_stock";
  requestedGrams: number;
  /** Grams that can be bought across all matching offers. */
  availableGrams: number;
  sourceUrl: string;
}

/** No plant, several plants, or no offers match the request. */
export interface QuoteNotFound {
  status: "not_found";
  /** E.g. "No plant matches ...", "This plant has no form ...", "Form is missing. Ask the user.", or a catalog read error. */
  reason: string;
  /** Values the model can retry with or offer the user: plant names, forms, origins, or "form / origin" pairs. */
  options?: string[];
}

/** The request can't be priced as given, e.g. an unknown unit or 2050 g with 100 g steps. */
export interface QuoteInvalidInput {
  status: "invalid_input";
  /** What is wrong, e.g. "Orders go in 100 g steps. Ask the user which amount." */
  reason: string;
  /** For an amount between steps: the nearest amounts in grams, e.g. [2000, 2100]. */
  options?: number[];
}

// ---- Catalog reading ----

/** A plant found by the catalog search. */
export interface CatalogPlant {
  /** The id in the plant's URL, `/botanicals/<id>`. */
  id: string;
  /** Common name, e.g. "Centella". */
  name: string;
  /** Botanical name, e.g. "Centella asiatica". */
  botanical: string;
}

/** Filters for a plant's offers. Leave a field out to accept any value. */
export interface OfferFilters {
  /** Form as written in the catalog, e.g. "Dry". */
  form?: string;
  /** Country of origin as written in the catalog, e.g. "France". */
  origin?: string;
}

/** One offer as read from a plant page. */
export interface CatalogOffer {
  /** The id in the offer's URL, `/offers/<id>`. */
  offerId: string;
  supplier: string;
  form: string;
  origin: string;
  /** `data-stock` on the offer's quote line. */
  stockGrams: number;
  /** `data-price` on the offer's quote line, in cents. */
  priceCents: number;
  /** `data-unit` on the offer's quote line: grams that `priceCents` buys. */
  perGrams: number;
}
