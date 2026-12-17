import assert from "node:assert/strict";
import test from "node:test";
import type { PriceResult } from "../interfaces.ts";
import type { CatalogReader } from "../lib/catalog.ts";
import { DEFAULT_OFFER_MAP, DEFAULT_PLANT_MAP } from "../lib/page-fields.ts";
import { findCheapestOffers, formatListPrice, toQuoteResponse } from "../lib/quote.ts";

type RenderedCatalog = { plants: unknown[]; offers: unknown[] };
const catalog = loadRenderedCatalog();

test("list prices read like the catalog", () => {
  assert.equal(formatListPrice(10, 1000), "$10.00 / kg");
  assert.equal(formatListPrice(10, 500), "$10.00 / 500 g");
  assert.equal(formatListPrice(4, 100), "$4.00 / 100 g");
});

test("ok: 2 kg dry centella from France is $23.85 with proof per line", async () => {
  const response = await findCheapestOffers(
    { plant: "centella", amount: 2, unit: "kg", form: "Dry", origin: "France" },
    htmlReader(),
  );
  assert.deepEqual(response, {
    status: "ok",
    requestedGrams: 2000,
    totalUsd: 23.85,
    purchases: [
      { supplier: "Juniper & Row", amount: 1500, unit: "grams", productName: "Dry Gotu kola", listPrice: "$10.00 / kg", discountPercent: 5, lineUsd: 14.25 },
      { supplier: "Stone Mill Botanicals", amount: 500, unit: "grams", productName: "Dry Gotu kola", listPrice: "$10.00 / 500 g", discountPercent: 4, lineUsd: 9.6 },
    ],
    sourceUrl: "http://127.0.0.1:4173/botanicals/centella?form=Dry&origin=France",
  });
});

test("not_enough_stock: reports the grams that can be bought", async () => {
  const response = await findCheapestOffers(
    { plant: "centella", amount: 100, unit: "kg", form: "Dry", origin: "France" },
    htmlReader(),
  );
  assert.equal(response.status, "not_enough_stock");
  assert.equal(response.status === "not_enough_stock" && response.availableGrams, 3500);
});

test("ok: form and origin are matched to the site's spelling", async () => {
  const response = await findCheapestOffers({ plant: "centella", amount: 2, unit: "kg", form: "dry", origin: "france" }, htmlReader());
  assert.equal(response.status, "ok");
  assert.equal(response.status === "ok" && response.totalUsd, 23.85);
});

test("not_found: a form the plant doesn't have lists the forms it has", async () => {
  const response = await findCheapestOffers({ plant: "centella", amount: 2, unit: "kg", form: "Wet" }, htmlReader());
  assert.equal(response.status, "not_found");
  assert.deepEqual(response.status === "not_found" && response.options, ["Dry", "Raw"]);
});

test("not_found: an unknown plant", async () => {
  const response = await findCheapestOffers({ plant: "no-such-plant", amount: 2, unit: "kg", form: "Dry" }, htmlReader());
  assert.equal(response.status, "not_found");
  assert.equal(response.status === "not_found" && response.reason, 'No plant matches "no-such-plant".');
  assert.ok(response.status === "not_found" && response.options?.includes("Holy basil"));
});

test("invalid_input: an amount between steps offers the nearest steps", async () => {
  const response = await findCheapestOffers({ plant: "centella", amount: 2050, unit: "g", form: "Dry", origin: "France" }, htmlReader());
  assert.equal(response.status, "invalid_input");
  assert.deepEqual(response.status === "invalid_input" && response.options, [2000, 2100]);
  const fifty = await findCheapestOffers({ plant: "centella", amount: 50, unit: "g", form: "Dry", origin: "France" }, htmlReader());
  assert.deepEqual(fifty.status === "invalid_input" && fifty.options, [100]);
});

test("ok: 50 g is priced when the request uses a 50 g step", async () => {
  const response = await findCheapestOffers(
    { plant: "centella", amount: 50, unit: "g", form: "Dry", origin: "France", stepGrams: 50 },
    htmlReader(),
  );
  assert.equal(response.status, "ok");
  assert.equal(response.status === "ok" && response.purchases.reduce((sum, line) => sum + line.amount, 0), 50);
});

test("invalid_input: an unknown unit", async () => {
  const response = await findCheapestOffers({ plant: "centella", amount: 2, unit: "other", form: "Dry" }, htmlReader());
  assert.equal(response.status, "invalid_input");
});

test("toQuoteResponse keeps only what the model needs", () => {
  const infeasible: PriceResult = {
    feasible: false, requestedGrams: 4000, stepGrams: 100, availableGrams: 3500, reason: "x", purchases: [],
  };
  assert.deepEqual(toQuoteResponse(infeasible, "u"), {
    status: "not_enough_stock", requestedGrams: 4000, availableGrams: 3500, sourceUrl: "u",
  });
});

function htmlReader(): CatalogReader {
  const fail = async () => {
    throw new Error("model should not be called");
  };
  return {
    fetchPage: (url) => render(url),
    loadOfferMap: () => DEFAULT_OFFER_MAP,
    loadPlantMap: () => DEFAULT_PLANT_MAP,
    saveOfferMap: () => {},
    savePlantMap: () => {},
    locateOfferFields: fail,
    locatePlantFields: fail,
  };
}

async function render(url: string): Promise<string> {
  const { renderPage } = (await import("../../../supplier-site/pages.mjs")) as {
    renderPage: (path: string, params: URLSearchParams, data: RenderedCatalog) => { status: number; html: string };
  };
  const parsed = new URL(url);
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  const page = renderPage(path, parsed.searchParams, await catalog);
  if (page.status !== 200) throw new Error(`catalog page status ${page.status}`);
  return page.html;
}

async function loadRenderedCatalog(): Promise<RenderedCatalog> {
  const { loadCatalog } = (await import("../../../supplier-site/catalog.mjs")) as {
    loadCatalog: () => Promise<RenderedCatalog>;
  };
  return loadCatalog();
}
