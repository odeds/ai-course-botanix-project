import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";

export default defineEval({
  description: "No form given, agent asks Dry or Raw",
  async test(t) {
    const turn = await t.send("Buy 2 kg of centella from France.");
    t.succeeded();
    const reply = turn.reply ?? "";
    t.check(reply, includes(/dry|raw/i));
    t.check(reply, satisfies((text: string) => !text.includes("23.85"), "no total before the form is known"));
  },
});
