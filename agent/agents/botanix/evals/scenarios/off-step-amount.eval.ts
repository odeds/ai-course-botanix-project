import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";

export default defineEval({
  description: "1250 g, not a 100 g step",
  async test(t) {
    const turn = await t.send("Buy 1250 g of dry centella from France.");
    t.succeeded();
    t.check(turn.reply ?? "", includes(/1[,.]?[23]00\s?g|1\.[23]\s?kg/i));
    t.check(
      turn.toolCalls.map((call) => (call.output as { status?: string })?.status),
      satisfies((statuses: string[]) => !statuses.includes("ok"), "agent did not pick an amount itself"),
    );
  },
});
