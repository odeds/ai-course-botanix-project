import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_PURCHASE_STEP_GRAMS } from "../consts.ts";
import type { Offer } from "../interfaces.ts";
import { calculateCheapestPurchase, discountPercent, lineCents } from "../lib/price-calculator.ts";

// Dry centella from France, from the Field & Petal catalog.
const centellaFrance: Offer[] = [
  { supplier: "Alder Creek Botanicals", stockGrams: 1000, priceUsd: 4, perGrams: 100 },
  { supplier: "Juniper & Row", stockGrams: 1500, priceUsd: 10, perGrams: 1000 },
  { supplier: "Stone Mill Botanicals", stockGrams: 1000, priceUsd: 10, perGrams: 500 },
];

test("2 kg dry centella from France costs $23.85", () => {
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers: centellaFrance });
  assert.ok(result.feasible);
  assert.equal(result.totalUsd, 23.85);
  assert.equal(result.totalGrams, 2000);
  assert.deepEqual(
    result.lines.map(({ supplier, grams, discountPercent, lineUsd }) => ({ supplier, grams, discountPercent, lineUsd })),
    [
      { supplier: "Juniper & Row", grams: 1500, discountPercent: 5, lineUsd: 14.25 },
      { supplier: "Stone Mill Botanicals", grams: 500, discountPercent: 4, lineUsd: 9.6 },
    ],
  );
});

test("purchases list supplier, amount, unit and product name", () => {
  const named = centellaFrance.map((offer) => ({ ...offer, productName: "Dry Centella" }));
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers: named });
  assert.deepEqual(result.purchases, [
    { supplier: "Juniper & Row", amount: 1500, unit: "grams", productName: "Dry Centella" },
    { supplier: "Stone Mill Botanicals", amount: 500, unit: "grams", productName: "Dry Centella" },
  ]);
  const unnamed = calculateCheapestPurchase({ requestedGrams: 2000, offers: centellaFrance });
  assert.equal(unnamed.purchases[0].productName, "");
  assert.deepEqual(calculateCheapestPurchase({ requestedGrams: 4000, offers: centellaFrance }).purchases, []);
});

test("line prices follow quote.js discounts", () => {
  const offer = centellaFrance[0];
  assert.equal(lineCents(offer, 100), 400);
  assert.equal(lineCents(offer, 200), 792);
  assert.equal(lineCents(offer, 600), 2280);
  assert.equal(lineCents(offer, 1000), 3800);
});

test("reports infeasible when stock is too low", () => {
  const result = calculateCheapestPurchase({ requestedGrams: 4000, offers: centellaFrance });
  assert.equal(result.feasible, false);
  assert.equal(result.feasible ? 0 : result.availableGrams, 3500);
});

function bruteForceCents(offers: Offer[], requestedGrams: number, stepGrams: number): number {
  let best = Infinity;
  const walk = (i: number, grams: number, cents: number) => {
    if (i === offers.length) {
      if (grams === requestedGrams) best = Math.min(best, cents);
      return;
    }
    for (let g = 0; g <= offers[i].stockGrams; g += stepGrams) {
      walk(i + 1, grams + g, cents + (g ? lineCents(offers[i], g) : 0));
    }
  };
  walk(0, 0, 0);
  return best;
}

for (const stepGrams of [DEFAULT_PURCHASE_STEP_GRAMS, 50]) {
  test(`matches brute force on random catalogs (${stepGrams} g steps)`, () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2 ** 31) % n;
    for (let round = 0; round < 200; round++) {
      const offers: Offer[] = Array.from({ length: 1 + random(3) }, (_, i) => ({
        supplier: `S${i}`,
        // Some stock levels are not a multiple of the step; the remainder must be ignored.
        stockGrams: [500, 1000, 1500, 2000, 2500, 730, 1260][random(7)],
        priceUsd: 1 + random(40),
        perGrams: [100, 500, 1000][random(3)],
      }));
      const requestedGrams = stepGrams * (1 + random(30));
      const best = bruteForceCents(offers, requestedGrams, stepGrams);
      const result = calculateCheapestPurchase({ requestedGrams, offers, stepGrams });
      if (best === Infinity) {
        assert.equal(result.feasible, false);
      } else {
        assert.ok(result.feasible);
        assert.equal(Math.round(result.totalUsd * 100), best);
        const sum = result.lines.reduce((total, line) => total + Math.round(line.lineUsd * 100), 0);
        assert.equal(sum, best);
        for (const line of result.lines) assert.equal(line.grams % stepGrams, 0);
      }
    }
  });
}

test("uses 100 g steps when stepGrams is left out", () => {
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers: centellaFrance });
  assert.equal(result.stepGrams, DEFAULT_PURCHASE_STEP_GRAMS);
});

test("a smaller step can buy quantities and stock remainders that 100 g steps cannot", () => {
  const offers: Offer[] = [{ supplier: "Small Lots", stockGrams: 1050, priceUsd: 2, perGrams: 100 }];
  // 1050 g is not reachable in 100 g steps: only 1000 g of the stock counts.
  const coarse = calculateCheapestPurchase({ requestedGrams: 1100, offers });
  assert.equal(coarse.feasible, false);
  assert.equal(coarse.feasible ? 0 : coarse.availableGrams, 1000);
  // In 50 g steps the whole 1050 g can be bought. Discount stays tied to 100 g tiers: 1050 g -> 5% (capped).
  const fine = calculateCheapestPurchase({ requestedGrams: 1050, offers, stepGrams: 50 });
  assert.ok(fine.feasible);
  assert.equal(fine.stepGrams, 50);
  assert.deepEqual(
    fine.lines.map(({ grams, discountPercent, lineUsd }) => ({ grams, discountPercent, lineUsd })),
    [{ grams: 1050, discountPercent: 5, lineUsd: 19.95 }],
  );
  // Only full extra 100 g tiers earn a discount: 150 g gets 0%, 250 g gets 1%.
  const partial = calculateCheapestPurchase({ requestedGrams: 250, offers, stepGrams: 50 });
  assert.ok(partial.feasible);
  assert.equal(partial.lines[0].discountPercent, 1);
});

test("discount follows the catalog's quote terms", () => {
  // "the first 100 g is full price. Each extra 100 g takes another 1% off ... up to 5%."
  const expected: Record<number, number> = { 50: 0, 100: 0, 150: 0, 200: 1, 250: 1, 300: 2, 500: 4, 600: 5, 2000: 5 };
  for (const [grams, percent] of Object.entries(expected)) assert.equal(discountPercent(Number(grams)), percent, `${grams} g`);
  // On 100 g steps it matches quote.js exactly: min(5, max(0, grams / 100 - 1)).
  for (let grams = 100; grams <= 3000; grams += 100) {
    assert.equal(discountPercent(grams), Math.min(5, Math.max(0, grams / 100 - 1)));
  }
});

test("rejects invalid offers", () => {
  const offer = centellaFrance[0];
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 100, offers: [] }));
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 100, offers: [offer, offer] }), /more than once/);
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 100, offers: [{ ...offer, priceUsd: -1 }] }), RangeError);
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 100, offers: [{ ...offer, perGrams: 0 }] }), RangeError);
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 100, offers: [offer], stepGrams: 0 }), RangeError);
});

test("rejects a requested quantity that is not a multiple of the step", () => {
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 1050, offers: centellaFrance }));
  assert.throws(() => calculateCheapestPurchase({ requestedGrams: 120, offers: centellaFrance, stepGrams: 50 }));
});
