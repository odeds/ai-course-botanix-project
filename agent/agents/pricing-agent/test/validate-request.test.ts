import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { CatalogReadError } from "../lib/catalog.ts";
import { checkNames } from "../lib/check-names.ts";
import { readOptions } from "../lib/read-options.ts";
import type { QuoteResponse } from "../interfaces.ts";
import { toGrams } from "../lib/to-grams.ts";
import findCheapestOffers from "../tools/find_cheapest_offers.ts";

type ToolInput = { plant: string; amount: number; unit: string; form?: string; origin?: string };
type ToolOutput = QuoteResponse;

const SITE = "http://127.0.0.1:4173";
const renderSite = await loadSite();
const centella = renderSite(`${SITE}/botanicals/centella`).html;
const calendula = renderSite(`${SITE}/botanicals/calendula`).html;

test("toGrams converts grams and kilos exactly", () => {
  assert.deepEqual(toGrams(2, "kg"), { ok: true, grams: 2000 });
  assert.deepEqual(toGrams(700, "g"), { ok: true, grams: 700 });
  assert.deepEqual(toGrams(100, "g"), { ok: true, grams: 100 });
  // Every 100 g step up to 100 kg, to catch decimal noise such as 16.1 * 1000.
  for (let step = 1; step <= 1000; step += 1) {
    assert.deepEqual(toGrams(step / 10, "kg"), { ok: true, grams: step * 100 });
  }
});

test("toGrams stops on a unit it does not know", () => {
  const result = toGrams(2, "other");
  assert.equal(result.ok, false);
  assert.equal(result.grams, undefined);
  assert.match(result.reason ?? "", /grams or kg/);
});

test("toGrams offers the nearest steps and never rounds for the user", () => {
  const cases: [number, string, number[]][] = [
    [250, "g", [200, 300]],
    [1.25, "kg", [1200, 1300]],
    [199, "g", [100, 200]],
    [50, "g", [100]],
    [100.4, "g", [100, 200]],
    [0.4, "g", [100]],
  ];
  for (const [amount, unit, options] of cases) {
    const result = toGrams(amount, unit);
    assert.equal(result.ok, false, `${amount} ${unit}`);
    assert.equal(result.grams, undefined, `${amount} ${unit}`);
    assert.deepEqual(result.options, options, `${amount} ${unit}`);
  }
});

test("toGrams uses the request's step, so 50 g passes with a 50 g step", () => {
  assert.deepEqual(toGrams(50, "g", 50), { ok: true, grams: 50 });
  assert.deepEqual(toGrams(0.05, "kg", 50), { ok: true, grams: 50 });
  assert.deepEqual(toGrams(75, "g", 50).options, [50, 100]);
});

test("toGrams rejects zero and negative amounts", () => {
  assert.equal(toGrams(0, "kg").ok, false);
  assert.equal(toGrams(-2, "kg").ok, false);
});

test("readOptions reads each plant's own lists, without Any", () => {
  assert.deepEqual(readOptions(centella, "form"), ["Dry", "Raw"]);
  assert.deepEqual(readOptions(centella, "origin"), ["France", "India", "Sri Lanka"]);
  assert.deepEqual(readOptions(calendula, "form"), ["Dry"]);
});

test("readOptions stops when the page has no such list", () => {
  assert.throws(() => readOptions("<html></html>", "form"), CatalogReadError);
});

test("checkNames returns the site's spelling", () => {
  assert.deepEqual(checkNames(centella, "dry", "SRI LANKA"), { ok: true, form: "Dry", origin: "Sri Lanka" });
});

test("checkNames asks for a missing form, even when the origin is valid", () => {
  const result = checkNames(centella, undefined, "France");
  assert.equal(result.ok, false);
  assert.match(result.reason ?? "", /missing/);
  assert.deepEqual(result.options, ["Dry", "Raw"]);
});

test("checkNames allows a missing origin", () => {
  const result = checkNames(centella, "Raw");
  assert.equal(result.ok, true);
  assert.equal(result.form, "Raw");
  assert.equal(result.origin, undefined);
});

test("checkNames rejects a form or origin this plant does not have", () => {
  const wet = checkNames(centella, "Wet", "France");
  assert.equal(wet.ok, false);
  assert.deepEqual(wet.options, ["Dry", "Raw"]);
  // Raw exists on the site, but not for calendula.
  assert.deepEqual(checkNames(calendula, "Raw").options, ["Dry"]);
  const spain = checkNames(centella, "Dry", "Spain");
  assert.equal(spain.ok, false);
  assert.deepEqual(spain.options, ["France", "India", "Sri Lanka"]);
});

test("the tool prices a valid request and filters by the checked names", async (t) => {
  const urls = useSitePages(t);
  const output = await runTool({ plant: "centella", amount: 2, unit: "kg", form: "dry", origin: "france" });
  assert.equal(output.status, "ok");
  assert.equal(output.status === "ok" && output.totalUsd, 23.85);
  assert.equal(urls.at(-1), `${SITE}/botanicals/centella?form=Dry&origin=France`);
});

test("the tool searches all origins when none was given", async (t) => {
  const urls = useSitePages(t);
  const output = await runTool({ plant: "centella", amount: 2, unit: "kg", form: "Dry" });
  assert.equal(output.status === "ok" && output.totalUsd, 23.85);
  assert.equal(urls.at(-1), `${SITE}/botanicals/centella?form=Dry`);
});

test("the tool never returns a price when a check fails", async (t) => {
  useSitePages(t);
  const valid = { plant: "centella", amount: 1, unit: "kg", form: "Dry", origin: "France" };
  const cases: [string, Partial<ToolInput>, string, unknown[] | undefined][] = [
    ["unknown unit", { unit: "other" }, "invalid_input", undefined],
    ["amount between steps", { amount: 1.25 }, "invalid_input", [1200, 1300]],
    ["missing form", { form: undefined }, "not_found", ["Dry", "Raw"]],
    ["unknown form", { form: "Wet" }, "not_found", ["Dry", "Raw"]],
    ["unknown origin", { origin: "Spain" }, "not_found", ["France", "India", "Sri Lanka"]],
  ];
  for (const [name, change, status, options] of cases) {
    const output = await runTool({ ...valid, ...change });
    assert.equal(output.status, status, name);
    if (output.status !== "invalid_input" && output.status !== "not_found") continue;
    assert.ok(output.reason, name);
    assert.deepEqual(output.options, options, name);
    assert.equal("purchases" in output, false, name);
  }
});

test("the tool returns all plant names when the plant is not found", async (t) => {
  useSitePages(t);
  const output = await runTool({ plant: "lavender", amount: 1, unit: "kg", form: "Dry" });
  assert.equal(output.status, "not_found");
  const options = output.status === "not_found" ? output.options : undefined;
  assert.equal(options?.length, 7);
  assert.ok(options?.includes("Holy basil"));
});

test("the tool reports the stock when there is not enough", async (t) => {
  useSitePages(t);
  const output = await runTool({ plant: "centella", amount: 4, unit: "kg", form: "Dry", origin: "France" });
  assert.equal(output.status, "not_enough_stock");
  assert.equal(output.status === "not_enough_stock" && output.availableGrams, 3500);
  assert.equal("totalUsd" in output, false);
});

test("the tool returns a reason when the site is down", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response("down", { status: 500 }));
  const output = await runTool({ plant: "centella", amount: 1, unit: "kg", form: "Dry" });
  assert.equal(output.status, "not_found");
  assert.match(output.status === "not_found" ? output.reason : "", /500/);
});

test("the tool asks for the form when the model invents one the user never said", async (t) => {
  useSitePages(t);
  const messages = [{ role: "user", content: "Buy 2 kg of centella from France." }];
  for (const form of ["Dry", "Raw"]) {
    const output = await runTool({ plant: "centella", amount: 2, unit: "kg", form, origin: "France" }, { messages });
    assert.equal(output.status, "not_found", form);
    assert.equal(output.status === "not_found" && output.reason, "Form is missing. Ask the user.", form);
    assert.deepEqual(output.status === "not_found" && output.options, ["Dry", "Raw"], form);
  }
});

test("the tool keeps the form the user named", async (t) => {
  useSitePages(t);
  const messages = [{ role: "user", content: [{ type: "text", text: "Buy 2 kg of dry centella from France." }] }];
  const output = await runTool({ plant: "centella", amount: 2, unit: "kg", form: "Dry", origin: "France" }, { messages });
  assert.equal(output.status === "ok" && output.totalUsd, 23.85);
});

async function runTool(input: ToolInput, context: object = {}): Promise<ToolOutput> {
  const execute = findCheapestOffers.execute as unknown as (input: ToolInput, context: object) => Promise<ToolOutput>;
  return execute(input, context);
}

/** Serves the real supplier pages without a running server, and records the URLs that were read. */
function useSitePages(t: TestContext): string[] {
  const urls: string[] = [];
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
    const url = String(input);
    assert.ok(url.startsWith(SITE), `unexpected request: ${url}`);
    urls.push(url);
    const page = renderSite(url);
    return new Response(page.html, { status: page.status });
  });
  return urls;
}

async function loadSite(): Promise<(url: string) => { status: number; html: string }> {
  const { loadCatalog } = (await import("../../../supplier-site/catalog.mjs")) as { loadCatalog: () => Promise<unknown> };
  const { renderPage } = (await import("../../../supplier-site/pages.mjs")) as {
    renderPage: (path: string, params: URLSearchParams, catalog: unknown) => { status: number; html: string };
  };
  const catalog = await loadCatalog();
  return (url) => {
    const { pathname, searchParams } = new URL(url);
    return renderPage(pathname, searchParams, catalog);
  };
}
