import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Typo \"centela\", gold $23.85",
  async test(t) {
    const turn = await t.send(
      "What is the cheapest way to buy 2 kg of dry centela from France?",
    );
    t.succeeded();
    t.check(turn.reply ?? "", includes("23.85"));
  },
});
