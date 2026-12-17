# Pricing agent: price calculator

Finds the cheapest way to buy an exact quantity of a plant from Field & Petal supplier offers, and returns the purchase lines as proof.

The price calculator is a **library method, not an agent tool**. The agent's tool, `find_cheapest_offers`, reads the matching offers from the HTML catalog and calls `calculateCheapestPurchase` with them. The model should never do price arithmetic itself: it gets the calculator's result from that tool and reports it.

`find_cheapest_offers` reads the catalog HTML and calls `calculateCheapestPurchase`. The model reports that result and does not do the price arithmetic.

## Folder layout

| File | What it holds |
| --- | --- |
| `interfaces.ts` | All interfaces: `Offer`, `PriceRequest`, `PurchaseLine`, `PurchaseItem`, `PriceResult`, `CatalogPlant`, `OfferFilters`, `CatalogOffer` |
| `lib/price-calculator.ts` | `calculateCheapestPurchase`, `discountPercent` and `lineCents` |
| `lib/catalog.ts` | Catalog reading: `searchPlants`, `fetchPlantOffers`, `toPriceOffers`, and `catalogUrl` |
| `lib/to-grams.ts` | `toGrams`: converts g or kg to grams and checks the purchase step (`stepGrams`, default 100 g) |
| `lib/check-against-site.ts` | `checkAgainstSite`: checks the form and origin against the plant page (uses `check-names.ts`, `read-options.ts`, `match-name.ts`) |
| `lib/list-plant-names.ts` | `listPlantNames`: all plant names in the catalog |
| `lib/quote.ts` | `findCheapestOffers`: convert the amount, search the plant, check form and origin, read its offers, call the calculator, and build the `QuoteResponse` for the model |
| `tools/find_cheapest_offers.ts` | The agent's tool. Its `execute` returns `findCheapestOffers(input)` |
| `consts.ts` | Constants: default purchase step, discount tier, discount cap, cents per dollar, catalog URL |
| `test/price-calculator.test.ts` | Calculator tests, including the 2 kg dry centella case and a brute-force comparison |
| `test/quote.test.ts` | `QuoteResponse` tests: ok ($23.85), not_enough_stock, not_found (with options) and invalid_input |
| `test/catalog.test.ts` | Catalog helper tests, and a placeholder test that the stubs throw |
| `test/validate-request.test.ts` | Amount, form, origin and plant checks, and the whole tool on the real supplier pages |
| `agent.ts` | Agent definition (model selection). The framework picks up tools from `tools/` by file name. |

## How to use it

```ts
import type { Offer } from "../pricing-agent/interfaces.ts";
import { calculateCheapestPurchase } from "../pricing-agent/lib/price-calculator.ts";

// Offers that already match the plant, form and origin, read from the catalog.
const offers: Offer[] = [
  { supplier: "Alder Creek Botanicals", stockGrams: 1000, priceUsd: 4, perGrams: 100 },  // "$4.00 / 100 g", 1 kg in stock
  { supplier: "Juniper & Row", stockGrams: 1500, priceUsd: 10, perGrams: 1000 },         // "$10.00 / 1 kg", 1.5 kg in stock
  { supplier: "Stone Mill Botanicals", stockGrams: 1000, priceUsd: 10, perGrams: 500 },  // "$10.00 / 500 g", 1 kg in stock
];

const result = calculateCheapestPurchase({ requestedGrams: 2000, offers });
if (result.feasible) {
  // result.totalUsd === 23.85
  // result.lines: Juniper & Row 1500 g $14.25 (5% off) + Stone Mill Botanicals 500 g $9.60 (4% off)
  // result.purchases: [{ supplier: "Juniper & Row", amount: 1500, unit: "grams", productName: "" },
  //                    { supplier: "Stone Mill Botanicals", amount: 500, unit: "grams", productName: "" }]
} else {
  // result.availableGrams, result.reason
}
```

Return the whole result from your tool to the model. The `lines` are the proof the brief asks for.

### Input: `PriceRequest`

All the interfaces below are in `interfaces.ts`.

| Field | Type | Meaning |
| --- | --- | --- |
| `requestedGrams` | whole number | Total grams to buy, exactly (2 kg = 2000). Must be a multiple of `stepGrams`. |
| `offers` | `Offer[]` | At least one offer, already filtered to the right plant, form and origin. Each supplier at most once. |
| `stepGrams` | whole number, optional | Purchase step. Defaults to `DEFAULT_PURCHASE_STEP_GRAMS` (100). Set it only for plants sold in smaller units. |

### `Offer`

| Field | Type | Meaning |
| --- | --- | --- |
| `supplier` | string | Supplier name as shown in the catalog. |
| `stockGrams` | whole number | Grams in stock. Any remainder that isn't a whole step is ignored. |
| `priceUsd` | number | List price in USD for `perGrams` grams, before discount ("$10.00 / 1 kg" is 10). |
| `perGrams` | whole number | Grams that `priceUsd` buys ("$10.00 / 1 kg" is 1000). |
| `productName` | string, optional | Product name copied to `purchases`, e.g. "Dry Centella". `toPriceOffers(offers, plantName)` fills it as "<form> <plant name>". |

### Output: `PriceResult`

Check `feasible` first.

- `feasible: true` gives `totalUsd`, `totalGrams`, `stepGrams` and `lines`. Each line has `supplier`, `grams`, `basePriceUsd`, `perGrams`, `undiscountedUsd`, `discountPercent` and `lineUsd`. Only suppliers you buy from appear.
- Both results also have `purchases: PurchaseItem[]`, the short form of the purchase: `{ supplier, amount, unit: "grams", productName }` per supplier (empty when `feasible` is false).
- `feasible: false` means the offers don't have enough stock together. It gives `availableGrams` and a `reason`.

### Errors

The method throws a `RangeError` or `Error` with a clear message when the input is invalid: a gram amount that isn't a whole number, `requestedGrams` not a multiple of `stepGrams`, no offers, a negative price, `perGrams` of 0 or a repeated supplier. Not having enough stock is not an error; it returns `feasible: false`.

## Catalog reading

`searchPlants` and `fetchPlantOffers` in `lib/catalog.ts` copy the catalog HTML. Their return types (`CatalogPlant`, `CatalogOffer`) are in `interfaces.ts`. A normal page uses the saved field map and calls no model. When that map no longer returns a complete offer list, Gemini is asked for locations, then the ChatGPT subscription model if Gemini errors. Neither model writes prices. A page that cannot be read throws `CatalogReadError`, and the tool does not call the calculator.

1. **`searchPlants(query): Promise<CatalogPlant[]>`**
   Fetch `catalogUrl("/", { q: query })`. The search matches common and botanical names, so "centella" and "gotu kola" find the same plant. Return `{ id, name, botanical }` for each plant card; `id` is the part after `/botanicals/` in its link. Return `[]` when nothing matches.
2. **`fetchPlantOffers(plantId, { form, origin }): Promise<CatalogOffer[]>`**
   Fetch `catalogUrl(`/botanicals/${plantId}`, { form, origin })`. Each offer is an `li` in `ul.offer-list`:
   - `h3`: supplier name
   - `p.muted` under it: `"<form> · <origin>"`
   - `a.offer-row` link: `/offers/<offerId>`
   - `div.quote-line`: `data-stock` (grams in stock), `data-price` (price in **cents**) and `data-unit` (grams the price buys)

   Reading the `data-*` attributes is easier and safer than parsing "$10.00 / kg". Return `[]` when the page says "No matching offers.".

`toPriceOffers` converts `CatalogOffer[]` to the calculator's `Offer[]` (cents to dollars). `tools/find_cheapest_offers.ts` chains the amount conversion, search, form and origin check, offers, and the calculator. When the amount, plant, form or origin is missing or not in the catalog, it returns `found: false` with a `reason` and, when there are any, the valid `options`. A missing origin searches all origins. Several matching plants are returned to the user instead of being priced. A repeated supplier throws `CatalogReadError` and is not priced.

The catalog server must be running for the tool to work (`agent/supplier-site/server.mjs`, port 4173; the URL is `CATALOG_BASE_URL` in `consts.ts`).

## Pricing rules

From the catalog's quote page (`supplier-site/pages.mjs`), implemented in `supplier-site/public/quote.js`:

> Build a quote in 100 g steps. For each supplier, the first 100 g is full price. Each extra 100 g takes another 1% off that supplier's entire line, up to 5%.

- A line of `grams` gets `min(5, floor(grams / 100) - 1)` percent off, never below 0. So 100 g is 0%, 200 g is 1%, 500 g is 4% and 600 g or more is 5%.
- Only full 100 g tiers count, even with a smaller `stepGrams` (150 g gets 0%).
- Each line is priced as `round(priceCents × grams × (100 − discount) / (perGrams × 100))` cents, exactly as `quote.js` does, and the total is the sum of the rounded lines.
- A line can't exceed the offer's stock.

## Prompt snippet for the agent that uses the tool

Add this to the instructions of the agent that registers `find_cheapest_offers` (botanix):

```md
## Plant prices
For a price or purchase question, call find_cheapest_offers once. Use its numbers as given; never recalculate.
- ok: one line per purchase: supplier, amount and product, list price, discount %, line price. Then the total and sourceUrl as proof.
- not_enough_stock: say how many grams are available and ask how to continue.
- not_found: retry once with a value from options, else ask the user.
- invalid_input: tell the user the reason.
```

## Algorithm

A multiple-choice min-cost knapsack, solved with dynamic programming over step units (20 units for 2 kg in 100 g steps). Each offer is a group, and we choose exactly one quantity from each (0 allowed) so that the total is exactly `requestedGrams` at the lowest cost. Ties go to the option with fewer suppliers. It runs in O(offers × units²), which is instant for catalog sizes. A greedy "cheapest per gram first" approach is not enough, because the discount depends on how much you buy from each supplier.

## Tests

From `agent/` with Node 24 or newer:

```sh
npm test
```

Or only this folder's tests:

```sh
node --test agents/pricing-agent/test/*.test.ts
```

The calculator tests cover the brief's example (2 kg dry centella from France = $23.85), the discount rule, line rounding, not enough stock, smaller steps, invalid input and a brute-force comparison over random catalogs.
