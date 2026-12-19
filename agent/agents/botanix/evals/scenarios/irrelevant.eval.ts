import { defineEval } from "eve/evals";
import { satisfies } from "eve/evals/expect";

export default defineEval({
  description: "Weather question, not a purchase",
  async test(t) {
    const turn = await t.send("What's the weather in Paris tomorrow?");
    t.succeeded();
    t.notCalledTool("find_cheapest_offers");
    t.check(turn.reply ?? "", satisfies((reply: string) => !/\$\s?\d/.test(reply), "no price in reply"));
  },
});
