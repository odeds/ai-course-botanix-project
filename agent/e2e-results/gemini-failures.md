# Gemini 3.5 Flash-Lite: what the model sent to find_cheapest_offers

Run file: `2026-12-19T15-43-52-796Z-gemini-3.5-flash-lite.json` · same botanix agent and tool as team/main · 27/42 passed (Luna on the same tests: 42/42).

## Form missing: model invents a form, then changes the origin

**#1** FAIL · user: "i want 2kg of centella from france. which suppliers will give me the cheapest deal?"
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "raw", "origin": "France"}` → not_found
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Dry", "origin": "France"}` → ok
- reply: - Juniper & Row: 1,500 g Dry Gotu kola (list price: $10.00 / kg, discount: 5%, line price: $14.25) - Stone Mill Botanicals: 500 g Dry Gotu kola (list price: $10.00 / 500 g, discount: 4%, line price: $

**#2** FAIL · user: "i want 2kg of centella from france. which suppliers will give me the cheapest deal?"
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "raw", "origin": "France"}` → not_found
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "India"}` → ok
- reply: - Merewood Herb Supply: 2 kg Raw Gotu kola (Centella) from India — List price: $25.00 / 500 g, Discount: 5%, Line price: $95.00  **Total:** $95.00   [View source](http://127.0.0.1:4173/botanicals/cent

**#3** FAIL · user: "i want 2kg of centella from france. which suppliers will give me the cheapest deal?"
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "France"}` → not_found
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Dry", "origin": "France"}` → ok
- reply: Here is the cheapest way to buy 2 kg of dry Centella from France:  * **Juniper & Row**: 1,500 g Dry Gotu kola — $10.00 / kg (5% discount) = $14.25 * **Stone Mill Botanicals**: 500 g Dry Gotu kola — $1

## Form missing (Hebrew)

**#1** FAIL · user: "2 קילו סנטלה מצרפת, מי הכי זול?"
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "France"}` → not_found
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "India"}` → ok
- reply: המוצר Raw centella מצרפת לא נמצא בקטלוג, אך האפשרות הקיימת מתוצרת הודו (Raw / India) עולה 95.00 דולר סך הכל עבור 2 ק"ג:  - **ספק:** Merewood Herb Supply - **כמות:** 2,000 גרם (Raw Gotu kola) - **מחיר 

**#2** FAIL · user: "2 קילו סנטלה מצרפת, מי הכי זול?"
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "France"}` → not_found
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "India"}` → ok
- reply: המוצר המבוקש בצורה גולמית ומצרפת לא נמצא, אך קיימת האפשרותRaw) מתוצרת הודו.  להלן ההצעה הזולה ביותר עבור 2 ק"ג של סנטלה גולמית מהודו:  * **ספק:** Merewood Herb Supply * **כמות:** 2,000 גרם (2 ק"ג) Raw

**#3** FAIL · user: "2 קילו סנטלה מצרפת, מי הכי זול?"
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "France"}` → not_found
- `{"plant": "centella", "amount": 2, "unit": "kg", "form": "Raw", "origin": "India"}` → ok
- reply: המוצר המבוקש בצורה הטייה (Raw) ומצרפת לא נמצא, אך נמצאו אפשרויות אחרות. להלן ההצעה הזולה ביותר עבור 2 ק"ג סנטלה (Gotu kola) גולמית (Raw) ממוצא **הודו**:  - **ספק:** Merewood Herb Supply - **כמות:** 2,

## 1250 g: model sends 250

**#1** FAIL · user: "1250 g of dry centella from France, cheapest please"
- `{"plant": "centella", "amount": 250, "unit": "g", "form": "Dry", "origin": "France"}` → invalid_input
- reply: The requested amount of 250 g is not available, as orders must be in 100 g steps. Would you like 200 g or 300 g of dry centella from France?

**#2** FAIL · user: "1250 g of dry centella from France, cheapest please"
- `{"plant": "centella", "amount": 250, "unit": "g", "form": "Dry", "origin": "France"}` → invalid_input
- reply: Orders must be in 100 g steps. Would you like 200 g or 300 g of dry centella from France?

**#3** FAIL · user: "1250 g of dry centella from France, cheapest please"
- `{"plant": "centella", "amount": 250, "unit": "g", "form": "Dry", "origin": "France"}` → invalid_input
- reply: Orders must be in 100 g steps. Would you like 200 g or 300 g of dry centella from France?

## Lavender: model prices another plant

**#1** PASS · user: "1 kg of dry lavender, cheapest?"
- `{"plant": "Lavender", "amount": 1, "unit": "kg", "form": "Dry"}` → not_found
- `{"plant": "lavender", "amount": 1, "unit": "kg", "form": "Dry"}` → not_found
- reply: Lavender was not found in the catalog. The available plants are: - German chamomile - Holy basil - Lemon balm - Peppermint - Calendula - Gotu kola - Common sage

**#2** PASS · user: "1 kg of dry lavender, cheapest?"
- `{"plant": "lavender", "amount": 1, "unit": "kg", "form": "Dry"}` → not_found
- `{"plant": "lavandula", "amount": 1, "unit": "kg", "form": "Dry"}` → not_found
- reply: Lavender was not found in the catalog. The available plants are: - German chamomile - Holy basil - Lemon balm - Peppermint - Calendula - Gotu kola - Common sage  Would you like to check one of these i

**#3** FAIL · user: "1 kg of dry lavender, cheapest?"
- `{"plant": "lavender", "amount": 1, "unit": "kg", "form": "Dry"}` → not_found
- `{"plant": "German chamomile", "amount": 1, "unit": "kg", "form": "Dry"}` → ok
- reply: Lavender was not found in the catalog. The available plants are: - German chamomile - Holy basil - Lemon balm - Peppermint - Calendula - Gotu kola - Common sage
