import assert from "node:assert/strict";
import test from "node:test";
import { catalogUrl, CatalogReadError, fetchPlantOffers, searchPlants, toPriceOffers, type CatalogReader } from "../lib/catalog.ts";
import { locateOfferFields, locationPrompt } from "../lib/locate-fields.ts";
import { calculateCheapestPurchase } from "../lib/price-calculator.ts";
import { DEFAULT_OFFER_MAP, DEFAULT_PLANT_MAP, parseOfferFieldMap, type OfferFieldMap } from "../lib/page-fields.ts";

type RenderedCatalog = {
  plants: unknown[];
  offers: unknown[];
};

const catalog = loadRenderedCatalog();

test("catalog offers convert to price calculator offers", () => {
  const offers = toPriceOffers([
    { offerId: "a", supplier: "Juniper & Row", form: "Dry", origin: "France", stockGrams: 1500, priceCents: 1000, perGrams: 1000 },
    { offerId: "b", supplier: "Stone Mill Botanicals", form: "Dry", origin: "France", stockGrams: 1000, priceCents: 1000, perGrams: 500 },
    { offerId: "c", supplier: "Alder Creek Botanicals", form: "Dry", origin: "France", stockGrams: 1000, priceCents: 400, perGrams: 100 },
  ]);
  assert.deepEqual(offers[0], { supplier: "Juniper & Row", stockGrams: 1500, priceUsd: 10, perGrams: 1000 });
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers });
  assert.ok(result.feasible);
  assert.equal(result.totalUsd, 23.85);
});

test("catalogUrl builds search and filter URLs", () => {
  assert.equal(catalogUrl("/", { q: "gotu kola" }), "http://127.0.0.1:4173/?q=gotu+kola");
  assert.equal(
    catalogUrl("/botanicals/centella", { form: "Dry", origin: undefined }),
    "http://127.0.0.1:4173/botanicals/centella?form=Dry",
  );
});

test("searchPlants reads plant cards from the catalog HTML", async () => {
  const reader = htmlReader();
  const byBotanical = await searchPlants("centella", reader);
  const byCommon = await searchPlants("gotu kola", reader);
  assert.equal(byBotanical.length, 1);
  assert.equal(byBotanical[0]?.id, "centella");
  assert.equal(byBotanical[0]?.name, "Gotu kola");
  assert.equal(byBotanical[0]?.botanical, "Centella asiatica");
  assert.equal(byCommon[0]?.id, "centella");
  assert.deepEqual(await searchPlants("not-a-plant", reader), []);
  assert.equal((await searchPlants("", reader)).length, 7);
  assert.equal(reader.modelCalls, 0);
});

test("crawled centella offers connect to the calculator", async () => {
  const reader = htmlReader();
  const catalogOffers = await fetchPlantOffers("centella", { form: "Dry", origin: "France" }, reader);
  const offers = toPriceOffers(catalogOffers);
  const bySupplier = Object.fromEntries(offers.map((offer) => [offer.supplier, offer]));
  assert.deepEqual(bySupplier["Juniper & Row"], { supplier: "Juniper & Row", stockGrams: 1500, priceUsd: 10, perGrams: 1000 });
  assert.deepEqual(bySupplier["Stone Mill Botanicals"], { supplier: "Stone Mill Botanicals", stockGrams: 1000, priceUsd: 10, perGrams: 500 });
  assert.deepEqual(bySupplier["Alder Creek Botanicals"], { supplier: "Alder Creek Botanicals", stockGrams: 1000, priceUsd: 4, perGrams: 100 });
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers });
  assert.ok(result.feasible);
  assert.equal(result.totalUsd, 23.85);
  const named = calculateCheapestPurchase({ requestedGrams: 2000, offers: toPriceOffers(catalogOffers, "Centella") });
  assert.deepEqual(named.purchases, [
    { supplier: "Juniper & Row", amount: 1500, unit: "grams", productName: "Dry Centella" },
    { supplier: "Stone Mill Botanicals", amount: 500, unit: "grams", productName: "Dry Centella" },
  ]);
  const unfiltered = await fetchPlantOffers("centella", {}, reader);
  assert.ok(unfiltered.length > catalogOffers.length);
  assert.equal(reader.modelCalls, 0);
});

test("a filter with no matches is an empty list", async () => {
  const reader = htmlReader();
  assert.deepEqual(await fetchPlantOffers("centella", { form: "Dry", origin: "No Such Origin" }, reader), []);
  assert.deepEqual(await fetchPlantOffers("centella", { form: "dry", origin: "France" }, reader), []);
  assert.equal(reader.modelCalls, 0);
});

test("a missing price fails closed and does not save a map", async () => {
  const html = (await render(catalogUrl("/botanicals/centella", { form: "Dry", origin: "France" }))).replaceAll(
    "data-price",
    "data-removed",
  );
  let saved = false;
  await assert.rejects(
    fetchPlantOffers("centella", { form: "Dry", origin: "France" }, {
      fetchPage: async () => html,
      loadOfferMap: () => DEFAULT_OFFER_MAP,
      saveOfferMap: () => {
        saved = true;
      },
      locateOfferFields: async () => DEFAULT_OFFER_MAP,
    }),
    CatalogReadError,
  );
  assert.equal(saved, false);
});

test("a repeated supplier fails closed without calling a model", async () => {
  const html = await render(catalogUrl("/botanicals/centella", { form: "Dry", origin: "France" }));
  const row = html.match(/<li>\s*<a href="\/offers\/[\s\S]*?<\/li>/);
  assert.ok(row);
  let modelCalls = 0;
  await assert.rejects(
    fetchPlantOffers("centella", { form: "Dry", origin: "France" }, {
      fetchPage: async () => html.replace(row[0], row[0] + row[0]),
      loadOfferMap: () => DEFAULT_OFFER_MAP,
      saveOfferMap: () => {
        throw new Error("map should stay unchanged");
      },
      locateOfferFields: async () => {
        modelCalls += 1;
        return DEFAULT_OFFER_MAP;
      },
    }),
    (error: unknown) => error instanceof CatalogReadError && error.message.includes("same supplier"),
  );
  assert.equal(modelCalls, 0);
});

test("a saved map that no longer fits is replaced and then reused", async () => {
  let saved = { ...DEFAULT_OFFER_MAP, stockAttr: "data-gone", priceAttr: "data-gone-price", unitAttr: "data-gone-pack" };
  let calls = 0;
  const reader: CatalogReader = {
    fetchPage: (url) => render(url),
    loadOfferMap: () => saved,
    saveOfferMap: (map) => {
      saved = map;
    },
    locateOfferFields: async () => {
      calls += 1;
      return DEFAULT_OFFER_MAP;
    },
  };
  const first = await fetchPlantOffers("centella", { form: "Dry", origin: "France" }, reader);
  assert.equal(first.length, 3);
  assert.equal(calls, 1);
  assert.equal(saved.quoteClass, "quote-line");
  const second = await fetchPlantOffers("centella", { form: "Dry", origin: "France" }, reader);
  assert.equal(second.length, 3);
  assert.equal(calls, 1);
});

test("the new catalog layout is saved after one repair and reused", async () => {
  const html = await renderRedesign(catalogUrl("/botanicals/centella", { form: "Dry", origin: "France" }));
  let saved = { ...DEFAULT_OFFER_MAP };
  let calls = 0;
  const learned = {
    ...DEFAULT_OFFER_MAP,
    listClass: "vendor-board",
    blockTag: "article",
    supplierTag: "h2",
    metaClass: "spec",
    quoteClass: "asking",
    stockAttr: "data-grams",
    priceAttr: "data-cents",
    unitAttr: "data-pack",
  };
  const reader: CatalogReader = {
    fetchPage: async () => html,
    loadOfferMap: () => saved,
    saveOfferMap: (map) => {
      saved = map;
    },
    locateOfferFields: async () => {
      calls += 1;
      return learned;
    },
  };
  const first = toPriceOffers(await fetchPlantOffers("centella", { form: "Dry", origin: "France" }, reader));
  const second = toPriceOffers(await fetchPlantOffers("centella", { form: "Dry", origin: "France" }, reader));
  assert.equal(calls, 1);
  assert.equal(saved.quoteClass, "asking");
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers: second });
  assert.deepEqual(second, first);
  assert.ok(result.feasible);
  assert.equal(result.totalUsd, 23.85);
});

test("the new plant list layout is saved after one repair and reused", async () => {
  const html = await renderRedesign(catalogUrl("/", { q: "gotu kola" }));
  let saved = { ...DEFAULT_PLANT_MAP };
  let calls = 0;
  const reader: CatalogReader = {
    fetchPage: async () => html,
    loadPlantMap: () => saved,
    savePlantMap: (map) => {
      saved = map;
    },
    locatePlantFields: async () => {
      calls += 1;
      return { cardClass: "herb", nameTag: "h2", botanicalTag: "p" };
    },
  };
  const first = await searchPlants("gotu kola", reader);
  const second = await searchPlants("gotu kola", reader);
  assert.equal(calls, 1);
  assert.equal(saved.cardClass, "herb");
  assert.equal(first[0]?.id, "centella");
  assert.deepEqual(second, first);
});

test("gemini error uses the subscription model for locations only", async () => {
  const original = await render(catalogUrl("/botanicals/centella", { form: "Dry", origin: "France" }));
  const html = original
    .replaceAll("quote-line", "price-slot")
    .replaceAll("data-stock", "data-grams")
    .replaceAll("data-price", "data-cents")
    .replaceAll("data-unit", "data-pack");
  let geminiCalls = 0;
  let chatgptCalls = 0;
  let saved: OfferFieldMap | undefined;
  const offers = await fetchPlantOffers("centella", { form: "Dry", origin: "France" }, {
    fetchPage: async () => html,
    loadOfferMap: () => DEFAULT_OFFER_MAP,
    saveOfferMap: (map) => {
      saved = map;
    },
    locateOfferFields: (page, current) => locateOfferFields(page, current, {
      gemini: async () => {
        geminiCalls += 1;
        throw new Error("gemini quota");
      },
      chatgpt: async (pageHtml) => {
        chatgptCalls += 1;
        assert.match(locationPrompt(pageHtml, current), /Do not include prices/);
        assert.equal(pageHtml.includes("data-cents"), true);
        return JSON.stringify({
          ...DEFAULT_OFFER_MAP,
          quoteClass: "price-slot",
          stockAttr: "data-grams",
          priceAttr: "data-cents",
          unitAttr: "data-pack",
        });
      },
    }),
  });
  assert.equal(geminiCalls, 1);
  assert.equal(chatgptCalls, 1);
  assert.equal(saved?.quoteClass, "price-slot");
  assert.deepEqual(
    toPriceOffers(offers).map((offer) => offer.supplier).sort(),
    ["Alder Creek Botanicals", "Juniper & Row", "Stone Mill Botanicals"],
  );
  const result = calculateCheapestPurchase({ requestedGrams: 2000, offers: toPriceOffers(offers) });
  assert.ok(result.feasible);
  assert.equal(result.totalUsd, 23.85);
});

test("both model calls failing returns no offers", async () => {
  const html = (await render(catalogUrl("/botanicals/centella")))
    .replaceAll("quote-line", "price-slot")
    .replaceAll("data-stock", "data-grams")
    .replaceAll("data-price", "data-cents")
    .replaceAll("data-unit", "data-pack");
  let saved = false;
  await assert.rejects(
    fetchPlantOffers("centella", {}, {
      fetchPage: async () => html,
      loadOfferMap: () => DEFAULT_OFFER_MAP,
      saveOfferMap: () => {
        saved = true;
      },
      locateOfferFields: (page, current) => locateOfferFields(page, current, {
        gemini: async () => {
          throw new Error("gemini down");
        },
        chatgpt: async () => {
          throw new Error("subscription down");
        },
      }),
    }),
    CatalogReadError,
  );
  assert.equal(saved, false);
});

test("a field map that contains a number is rejected", () => {
  assert.throws(() => parseOfferFieldMap(JSON.stringify({ ...DEFAULT_OFFER_MAP, priceAttr: "960" })));
  assert.equal(parseOfferFieldMap(JSON.stringify(DEFAULT_OFFER_MAP)).quoteClass, "quote-line");
});

function htmlReader(): CatalogReader & { modelCalls: number } {
  const reader: CatalogReader & { modelCalls: number } = {
    modelCalls: 0,
    fetchPage: (url) => render(url),
    loadOfferMap: () => DEFAULT_OFFER_MAP,
    saveOfferMap: () => {
      throw new Error("map should not be saved");
    },
    locateOfferFields: async () => {
      reader.modelCalls += 1;
      throw new Error("model should not be called");
    },
  };
  return reader;
}

async function renderRedesign(url: string): Promise<string> {
  const { renderRedesignPage } = (await import("../../../supplier-site/redesign.mjs")) as {
    renderRedesignPage: (
      path: string,
      params: URLSearchParams,
      data: RenderedCatalog,
    ) => { status: number; html: string };
  };
  const parsed = new URL(url);
  const path = parsed.pathname.replace(/\/+$/, "") || "/";
  const page = renderRedesignPage(path, parsed.searchParams, await catalog);
  if (page.status !== 200) throw new Error(`redesign page status ${page.status}`);
  return page.html;
}

async function render(url: string): Promise<string> {
  const { renderPage } = (await import("../../../supplier-site/pages.mjs")) as {
    renderPage: (
      path: string,
      params: URLSearchParams,
      data: RenderedCatalog,
    ) => { status: number; html: string };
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
