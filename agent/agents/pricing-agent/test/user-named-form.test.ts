import assert from "node:assert/strict";
import test from "node:test";
import { userNamedForm, userTexts } from "../lib/user-named-form.ts";

test("userNamedForm is false when the user did not say a form", () => {
  assert.equal(userNamedForm(["Buy 2 kg of centella from France."]), false);
  assert.equal(userNamedForm(["Put it in the drawer, 2 kg of centella"]), false);
  assert.equal(userNamedForm(["קנה 2 מטרים של סנטלה מצרפת"]), false);
});

test("userNamedForm finds English and Hebrew form words", () => {
  assert.equal(userNamedForm(["Buy 2 kg of DRY centella"]), true);
  assert.equal(userNamedForm(["2 kg fresh gotu kola"]), true);
  assert.equal(userNamedForm(["2 kg of frozen centella"]), true);
  assert.equal(userNamedForm(['מה הדרך הזולה ביותר לקנות 2 ק"ג סנטלה יבשה מצרפת?']), true);
  assert.equal(userNamedForm(["סנטלה טרייה"]), true);
});

test("userTexts reads every user turn, so a later answer counts", () => {
  const messages = [
    { role: "user", content: "Buy 2 kg of centella from France." },
    { role: "assistant", content: [{ type: "text", text: "Dry or Raw?" }] },
    { role: "user", content: [{ type: "text", text: "Raw" }] },
  ];
  assert.deepEqual(userTexts(messages), ["Buy 2 kg of centella from France.", "Raw"]);
  assert.equal(userNamedForm(userTexts(messages)), true);
  assert.equal(userNamedForm(userTexts(messages.slice(0, 2))), false);
});
