import { DEFAULT_PURCHASE_STEP_GRAMS } from "../consts.ts";

/**
 * Converts the user's amount to grams and checks it is a whole number of purchase steps.
 * `step` is the request's stepGrams (default 100 g), so 50 g passes with a 50 g step.
 * An amount between steps is never rounded: the result offers the nearest steps instead.
 */
export function toGrams(amount: number, unit: string, step: number = DEFAULT_PURCHASE_STEP_GRAMS) {
  const gramsPerUnit: Record<string, number> = { g: 1, kg: 1000 };
  const perUnit = gramsPerUnit[unit.toLowerCase()];
  if (!perUnit) return { ok: false, reason: `Unknown unit "${unit}". Ask for grams or kg.` };
  // Removes decimal noise (16.1 * 1000 = 16100.000000000002) without rounding what the user asked for.
  const grams = Number((amount * perUnit).toFixed(6));
  if (grams <= 0) return { ok: false, reason: "The amount must be more than 0." };
  if (grams % step !== 0) {
    const below = Math.floor(grams / step) * step;
    const options = [below, below + step].filter((option) => option > 0);
    return { ok: false, reason: `Orders go in ${step} g steps. Ask the user which amount (options are grams).`, options };
  }
  return { ok: true, grams };
}
