import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

const PROMPT =
  "What is the cheapest way to buy 2 kg of dry centella from France?";

export default defineEval({
  timeoutMs: 600_000,
  async test(t) {
    const turn = await t.send(PROMPT);
    t.succeeded();
    t.check(turn.reply, includes("23.85"));
    t.log(`reply=${JSON.stringify(turn.reply)}`);
  },
});
