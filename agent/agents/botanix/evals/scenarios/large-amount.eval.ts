import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";

export default defineEval({
  description: "20 kg order, more than the stock",
  async test(t) {
    const turn = await t.send("Buy 20 kg of dry centella from France.");
    t.succeeded();
    t.calledTool("find_cheapest_offers");
    t.check(
      turn.toolCalls.map((call) => (call.output as { status?: string })?.status),
      satisfies((statuses: string[]) => statuses.includes("not_enough_stock"), "tool said not_enough_stock"),
    );
    t.check(turn.reply ?? "", includes(/3[,.]?500\s?g|3\.5\s?kg/i));
  },
});
