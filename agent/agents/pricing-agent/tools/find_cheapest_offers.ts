import { defineTool } from "eve/tools";
import { z } from "zod";
import { DEFAULT_PURCHASE_STEP_GRAMS } from "../consts.ts";
import type { QuoteResponse } from "../interfaces.ts";
import { findCheapestOffers } from "../lib/quote.ts";
import { userNamedForm, userTexts } from "../lib/user-named-form.ts";

/*
 * The input uses zod because the model needs a JSON schema to call a tool. The price
 * calculator itself takes plain TypeScript interfaces (see lib/price-calculator.ts).
 * The tool returns a small QuoteResponse (interfaces.ts), built in lib/quote.ts.
 */
export default defineTool({
  description:
    "Find the cheapest way to buy an exact quantity of a plant from the Field & Petal catalog. Give the plant name (common or botanical), the amount and unit as the user said them and, if the user said so, the form and origin. Returns `status`: ok (purchases with list price, discount and line price as proof, totalUsd, sourceUrl), not_enough_stock (availableGrams), not_found or invalid_input (reason, options). If an option is another name for the same thing, call again with it; otherwise tell the user the reason and offer the options. Never pick an amount or a form for the user. Use the numbers as given; never recalculate.",
  inputSchema: z.object({
    plant: z.string().min(1).describe("Plant name in English, common or botanical. Translate it if needed, e.g. \"centella\" or \"gotu kola\"."),
    amount: z.number().positive().describe("Amount exactly as the user said it, e.g. 2 for 2 kg. Do not convert."),
    unit: z.enum(["g", "kg", "other"]).describe('Grams, kilos, or "other" for any other unit, e.g. pounds. Never convert.'),
    form: z.string().optional().describe("\"Dry\" if the user said dried. \"Raw\" if the user said fresh, raw or unprocessed. Wet, moist, frozen or powdered plants are different products, not \"Raw\": for any such word send its English translation and the tool will check it. Omit if the user did not say a form."),
    origin: z.string().optional().describe("Country of origin in English, e.g. \"France\". Omit for any origin."),
    stepGrams: z.number().int().positive().optional()
      .describe(`Purchase step in grams. Omit for ${DEFAULT_PURCHASE_STEP_GRAMS} g.`),
  }),
  async execute(input, ctx): Promise<QuoteResponse> {
    // The model sometimes invents a form; keep it only if the user named one.
    const messages = ctx?.messages;
    if (input.form && messages?.length && !userNamedForm(userTexts(messages))) {
      return findCheapestOffers({ ...input, form: undefined });
    }
    return findCheapestOffers(input);
  },
});
