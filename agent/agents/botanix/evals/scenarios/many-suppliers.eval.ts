import { defineEval } from "eve/evals";
import { includes, satisfies } from "eve/evals/expect";

interface OkQuote {
  status: "ok";
  totalUsd: number;
  purchases: { supplier: string }[];
}

export default defineEval({
  description: "4 kg from any origin, needs 4 suppliers",
  async test(t) {
    const turn = await t.send(
      "What is the cheapest way to buy 4 kg of dry centella from any origin?",
    );
    t.succeeded();
    const reply = turn.reply ?? "";
    for (const supplier of ["Alder Creek", "Juniper & Row", "Stone Mill", "Kaveri"]) {
      t.check(reply, includes(supplier));
    }
    const quote = turn.toolCalls
      .map((call) => call.output as OkQuote | undefined)
      .find((output) => output?.status === "ok");
    t.check(quote?.purchases.length ?? 0, satisfies((count: number) => count === 4, "tool bought from 4 suppliers"));
    t.check(reply, includes(quote ? quote.totalUsd.toFixed(2) : "missing tool total"));
  },
});
