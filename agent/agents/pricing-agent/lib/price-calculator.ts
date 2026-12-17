import {
  CENTS_PER_USD,
  DEFAULT_PURCHASE_STEP_GRAMS,
  DISCOUNT_PERCENT_PER_TIER,
  DISCOUNT_TIER_GRAMS,
  FULL_PERCENT,
  MAX_DISCOUNT_PERCENT,
  PURCHASE_UNIT,
} from "../consts.ts";
import type { Offer, PriceRequest, PriceResult, PurchaseItem, PurchaseLine } from "../interfaces.ts";

/*
 * Price calculator for the Field & Petal catalog.
 *
 * This is a plain library method, not an agent tool. The catalog-reading code
 * (the tool your teammates write) collects the matching offers from the HTML
 * catalog and calls `calculateCheapestPurchase` with them.
 *
 * Pricing rules, as stated on the catalog's quote page (supplier-site/pages.mjs)
 * and implemented in supplier-site/public/quote.js:
 * - "Build a quote in 100 g steps." Quantities move in purchase steps
 *   (100 g by default) and cannot exceed the offer's stock.
 * - "For each supplier, the first 100 g is full price. Each extra 100 g takes
 *   another 1% off that supplier's entire line, up to 5%." The discount counts
 *   only full 100 g tiers, whatever the purchase step is.
 * - Each line is rounded to whole cents on its own, then the lines are added up.
 */

/**
 * Discount percent for a line of `grams`: 1% per full extra 100 g tier, capped at 5%.
 * For example 100 g -> 0%, 200 g -> 1%, 250 g -> 1%, 500 g -> 4%, 600 g and more -> 5%.
 */
export function discountPercent(grams: number): number {
  const extraTiers = Math.floor(grams / DISCOUNT_TIER_GRAMS) - 1;
  return Math.min(MAX_DISCOUNT_PERCENT, Math.max(0, extraTiers * DISCOUNT_PERCENT_PER_TIER));
}

/** Price of buying `grams` from `offer`, after the discount, rounded to whole cents (as quote.js computes it). */
export function lineCents(offer: Offer, grams: number): number {
  const priceCents = Math.round(offer.priceUsd * CENTS_PER_USD);
  return Math.round((priceCents * grams * (FULL_PERCENT - discountPercent(grams))) / (offer.perGrams * FULL_PERCENT));
}

function assertWholeNumber(value: number, name: string, minimum: number): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new RangeError(`${name} must be a whole number of at least ${minimum}, got ${value}.`);
  }
}

/** Checks a request and fills in the default step. Throws a RangeError or Error that says what is wrong. */
function validateRequest(request: PriceRequest): Required<PriceRequest> {
  const { requestedGrams, offers, stepGrams = DEFAULT_PURCHASE_STEP_GRAMS } = request;
  assertWholeNumber(stepGrams, "stepGrams", 1);
  assertWholeNumber(requestedGrams, "requestedGrams", 1);
  if (requestedGrams % stepGrams !== 0) {
    throw new RangeError(`requestedGrams (${requestedGrams}) must be a multiple of stepGrams (${stepGrams}).`);
  }
  if (!Array.isArray(offers) || offers.length === 0) throw new Error("offers must hold at least one offer.");

  const names = new Set<string>();
  offers.forEach((offer, i) => {
    if (!offer.supplier) throw new Error(`offers[${i}].supplier is empty.`);
    if (names.has(offer.supplier)) throw new Error(`Supplier "${offer.supplier}" appears more than once.`);
    names.add(offer.supplier);
    assertWholeNumber(offer.stockGrams, `offers[${i}].stockGrams`, 0);
    assertWholeNumber(offer.perGrams, `offers[${i}].perGrams`, 1);
    if (!Number.isFinite(offer.priceUsd) || offer.priceUsd < 0) {
      throw new RangeError(`offers[${i}].priceUsd must be 0 or more, got ${offer.priceUsd}.`);
    }
  });
  return { requestedGrams, offers, stepGrams };
}

/**
 * Finds the cheapest way to buy exactly `requestedGrams` from the given offers.
 *
 * How to use it (from the catalog-reading tool):
 * 1. Read the offers that match the plant, form and origin from the catalog.
 * 2. Convert each one to an `Offer`: "$10.00 / 1 kg" with 1.5 kg in stock is
 *    `{ supplier, stockGrams: 1500, priceUsd: 10, perGrams: 1000 }`.
 * 3. Call this method and return its result to the model as is. The lines are the proof.
 *
 * @example
 * const result = calculateCheapestPurchase({
 *   requestedGrams: 2000,
 *   offers: [
 *     { supplier: "Alder Creek Botanicals", stockGrams: 1000, priceUsd: 4, perGrams: 100 },
 *     { supplier: "Juniper & Row", stockGrams: 1500, priceUsd: 10, perGrams: 1000 },
 *     { supplier: "Stone Mill Botanicals", stockGrams: 1000, priceUsd: 10, perGrams: 500 },
 *   ],
 * });
 * // result.feasible === true, result.totalUsd === 23.85
 * // result.lines: Juniper & Row 1500 g $14.25 (5% off), Stone Mill Botanicals 500 g $9.60 (4% off)
 * // result.purchases: [{ supplier: "Juniper & Row", amount: 1500, unit: "grams", productName: "" }, ...]
 *
 * @returns `{ feasible: true, totalUsd, lines, purchases }` with only the suppliers to buy from, or
 *   `{ feasible: false, availableGrams, reason, purchases: [] }` when the offers don't have enough stock together.
 * @throws RangeError or Error when the request is invalid: a quantity that isn't a whole number,
 *   `requestedGrams` not a multiple of `stepGrams`, no offers, a negative price or a repeated supplier.
 *
 * Algorithm: multiple-choice min-cost knapsack over step units. Each offer is a group; we pick
 * exactly one quantity per group (0 included) so the total is exactly the requested quantity at
 * the lowest total cost. Ties are broken by using fewer suppliers.
 * Runs in O(offers × units²) where units = requestedGrams / stepGrams.
 */
export function calculateCheapestPurchase(request: PriceRequest): PriceResult {
  const { requestedGrams, offers, stepGrams } = validateRequest(request);

  const maxUnits = offers.map(offer => Math.floor(offer.stockGrams / stepGrams));
  const availableUnits = maxUnits.reduce((sum, units) => sum + units, 0);
  const targetUnits = requestedGrams / stepGrams;
  if (availableUnits < targetUnits) {
    return {
      feasible: false,
      requestedGrams,
      stepGrams,
      availableGrams: availableUnits * stepGrams,
      reason: `Only ${availableUnits * stepGrams} g available across ${offers.length} offers.`,
      purchases: [],
    };
  }

  type Cell = { cents: number; suppliers: number } | null;
  const better = (a: Cell, b: Cell) =>
    b === null || (a !== null && (a.cents < b.cents || (a.cents === b.cents && a.suppliers < b.suppliers)));

  // best[u] = cheapest way to buy exactly u units with the offers seen so far.
  let best: Cell[] = Array.from({ length: targetUnits + 1 }, (_, u) => (u === 0 ? { cents: 0, suppliers: 0 } : null));
  // choice[i][u] = units taken from offer i in the best solution for u units after offer i.
  const choice: number[][] = [];

  offers.forEach((offer, i) => {
    const next: Cell[] = new Array(targetUnits + 1).fill(null);
    const picked: number[] = new Array(targetUnits + 1).fill(0);
    for (let u = 0; u <= targetUnits; u++) {
      for (let q = 0; q <= Math.min(maxUnits[i], u); q++) {
        const previous = best[u - q];
        if (previous === null) continue;
        const candidate = {
          cents: previous.cents + (q ? lineCents(offer, q * stepGrams) : 0),
          suppliers: previous.suppliers + (q ? 1 : 0),
        };
        if (better(candidate, next[u])) {
          next[u] = candidate;
          picked[u] = q;
        }
      }
    }
    best = next;
    choice.push(picked);
  });

  const lines: PurchaseLine[] = [];
  const purchases: PurchaseItem[] = [];
  for (let i = offers.length - 1, u = targetUnits; i >= 0; i--) {
    const units = choice[i][u];
    u -= units;
    if (!units) continue;
    const offer = offers[i];
    const grams = units * stepGrams;
    lines.unshift({
      supplier: offer.supplier,
      grams,
      basePriceUsd: offer.priceUsd,
      perGrams: offer.perGrams,
      undiscountedUsd: Math.round((Math.round(offer.priceUsd * CENTS_PER_USD) * grams) / offer.perGrams) / CENTS_PER_USD,
      discountPercent: discountPercent(grams),
      lineUsd: lineCents(offer, grams) / CENTS_PER_USD,
    });
    purchases.unshift({ supplier: offer.supplier, amount: grams, unit: PURCHASE_UNIT, productName: offer.productName ?? "" });
  }

  return {
    feasible: true,
    requestedGrams,
    stepGrams,
    totalGrams: requestedGrams,
    totalUsd: best[targetUnits]!.cents / CENTS_PER_USD,
    lines,
    purchases,
  };
}
