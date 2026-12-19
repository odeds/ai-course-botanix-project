import { defineEval } from "eve/evals";
import { includes } from "eve/evals/expect";

export default defineEval({
  description: "Gold request in Hebrew, reply in Hebrew",
  async test(t) {
    const turn = await t.send(
      "מה הדרך הזולה ביותר לקנות 2 ק\"ג סנטלה יבשה מצרפת?",
    );
    t.succeeded();
    const reply = turn.reply ?? "";
    t.check(reply, includes("23.85"));
    t.check(reply, includes(/[\u0590-\u05FF]/));
  },
});
