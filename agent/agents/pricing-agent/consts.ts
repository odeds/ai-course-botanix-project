// Pricing constants for the pricing agent.
// The discount and rounding rules mirror supplier-site/public/quote.js.

/** Default purchase step: quantities are bought in multiples of this many grams. Callers can pass a smaller step. */
export const DEFAULT_PURCHASE_STEP_GRAMS = 100;

/** The volume discount grows by DISCOUNT_PERCENT_PER_TIER for every this many grams beyond the first tier. */
export const DISCOUNT_TIER_GRAMS = 100;

/** Discount percent earned per extra DISCOUNT_TIER_GRAMS. */
export const DISCOUNT_PERCENT_PER_TIER = 1;

/** Highest discount percent a single supplier line can get. */
export const MAX_DISCOUNT_PERCENT = 5;

/** Unit of `PurchaseItem.amount` in the calculator's result. */
export const PURCHASE_UNIT = "grams";

/** Cents in one US dollar, used to round each line to whole cents. */
export const CENTS_PER_USD = 100;

/** 100%, the base for turning a discount percent into a price multiplier. */
export const FULL_PERCENT = 100;

/** Base URL of the local Field & Petal catalog (agent/supplier-site/server.mjs listens here). Tests set CATALOG_BASE_URL to reach the redesigned catalog. */
export const CATALOG_BASE_URL = process.env.CATALOG_BASE_URL ?? "http://127.0.0.1:4173";
