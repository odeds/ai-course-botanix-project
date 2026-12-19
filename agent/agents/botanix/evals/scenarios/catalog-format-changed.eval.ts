import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Redesigned catalog page, gold $23.85",
  tags: ["redesign"],
  async test(t) {
    const turn = await t.send(
      "What is the cheapest way to buy 2 kg of dry centella from France?",
    );
    t.succeeded();
    t.check(turn.reply ?? "", includes("23.85"));
  },
});
