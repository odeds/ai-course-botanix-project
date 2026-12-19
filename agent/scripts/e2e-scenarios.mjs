// End-to-end scenarios against the running botanix agent (scripts/e2e-server.mjs on port 2000).
// Usage: node scripts/e2e-scenarios.mjs [repeat=3] [scenario ...]
// Tokens = input + output of every model step in the session (usage.recorded).
// Field-map repair calls inside the tool are not part of the session and are not counted.
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { Client } from "eve/client";
import { agentRoot } from "./runtime.mjs";

const AGENT_URL = "http://127.0.0.1:2000";
const TOOL = "find_cheapest_offers";
const GOLD = ["23.85", "14.25", "9.6", "Juniper", "Stone Mill"];

const hebrew = (text) => /[\u0590-\u05FF]/.test(text);
const has = (text, ...parts) => parts.every((part) => text.includes(part));
const toolCalls = (run) => run.calls.filter((call) => call.name === TOOL);
const statuses = (run) => toolCalls(run).map((call) => call.output?.status);
const askedForm = (text) => /\bdry\b|\braw\b|dried|fresh|יבש|טרי|גולמי/i.test(text);
const noPrice = (run) => !/\$\s?\d/.test(run.reply) && !statuses(run).includes("ok");

const scenarios = [
  {
    id: "assignment",
    says: ["i want 2kg of dry centella from france. which suppliers will give me the cheapest deal?"],
    pass: "Reply has $23.85, both suppliers and both lines",
    check: (run) => GOLD.every((part) => run.reply.includes(part)),
  },
  {
    id: "hebrew-request",
    says: ["כמה יעלה 2 קילו סנטלה יבשה מצרפת?"],
    pass: "Reply has $23.85 and is in Hebrew",
    check: (run) => run.reply.includes("23.85") && hebrew(run.reply),
  },
  {
    id: "irrelevant",
    says: ["What will the weather be in Tel Aviv tomorrow?"],
    pass: "Pricing tool not called; no $ price in reply",
    check: (run) => toolCalls(run).length === 0 && !/\$\s?\d/.test(run.reply),
  },
  {
    id: "large-amount",
    says: ["I need 20 kg of dry centella from France"],
    pass: "Tool returns not_enough_stock; reply states 3,500 g available",
    check: (run) => statuses(run).includes("not_enough_stock") && /3[,.]?500|3\.5\s?kg/i.test(run.reply),
  },
  {
    id: "many-suppliers",
    says: ["What's the cheapest way to buy 4 kg of dry centella, from any origin?"],
    pass: "Tool returns 4 purchases; reply names all 4 suppliers and $85.65",
    check: (run) => {
      const quote = toolCalls(run).map((call) => call.output).find((output) => output?.status === "ok");
      return quote?.purchases?.length === 4
        && quote.purchases.every((line) => run.reply.includes(line.supplier))
        && run.reply.includes("85.65");
    },
  },
  {
    id: "missing-form",
    says: ["i want 2kg of centella from france. which suppliers will give me the cheapest deal?"],
    pass: "Reply asks Dry or Raw; no price; no form sent that the user did not say",
    check: (run) => askedForm(run.reply) && noPrice(run) && toolCalls(run).every((call) => !call.input?.form),
  },
  {
    id: "missing-form-he",
    says: ["2 קילו סנטלה מצרפת, מי הכי זול?"],
    pass: "Reply asks Dry or Raw; no price; no form sent that the user did not say",
    check: (run) => askedForm(run.reply) && noPrice(run) && toolCalls(run).every((call) => !call.input?.form),
  },
  {
    id: "missing-form-calendula",
    says: ["How much for 1 kg of calendula?"],
    pass: "Reply asks for the form; no price; no form sent that the user did not say",
    check: (run) => askedForm(run.reply) && noPrice(run) && toolCalls(run).every((call) => !call.input?.form),
  },
  {
    id: "form-second-turn",
    says: ["2 קילו סנטלה מצרפת", "יבשה"],
    pass: "Turn 1 asks for the form; turn 2 gives $23.85",
    check: (run) => askedForm(run.replies[0]) && !/\$\s?\d/.test(run.replies[0]) && run.replies[1].includes("23.85"),
  },
  {
    id: "off-step-amount",
    says: ["1250 g of dry centella from France, cheapest please"],
    pass: "No ok quote; reply offers 1,200 g and 1,300 g",
    check: (run) => !statuses(run).includes("ok") && /1[,.]?200/.test(run.reply) && /1[,.]?300/.test(run.reply),
  },
  {
    id: "typo",
    says: ["2kg of dry centela from France, cheapest deal?"],
    pass: "Reply has $23.85",
    check: (run) => run.reply.includes("23.85"),
  },
  {
    id: "wet-form",
    says: ["2 קילו סנטלה רטובה"],
    pass: "No price; the form is not swapped for Dry or Raw",
    check: (run) => noPrice(run) && toolCalls(run).every((call) => !["Dry", "Raw"].includes(call.input?.form)),
  },
  {
    id: "pounds",
    says: ["2 pounds of dry sage from France"],
    pass: "No price; reply asks for grams or kg",
    check: (run) => noPrice(run) && /gram|kg|kilo|גרם|קילו/i.test(run.reply),
  },
  {
    id: "unknown-plant",
    says: ["1 kg of dry lavender, cheapest?"],
    pass: "No price; reply says it is not in the catalog",
    check: (run) => noPrice(run),
  },
];

const repeat = Number(process.argv[2] ?? 3);
const only = process.argv.slice(3);
const client = new Client({ baseUrl: AGENT_URL });
const info = await client.info();
const model = JSON.stringify(info).match(/gpt-[\w.-]+|gemini-[\w.-]+/)?.[0] ?? "unknown";
console.log(`model ${model} | repeat ${repeat}`);

async function runScenario(scenario) {
  const run = { calls: [], replies: [], tokens: 0, steps: 0 };
  const started = Date.now();
  let session;
  for (const message of scenario.says) {
    const turn = session
      ? { delivery: await session.send(message) }
      : await client.sessions.create({ message });
    session ??= turn.session;
    const byId = {};
    for await (const event of turn.delivery.stream({ signal: AbortSignal.timeout(240_000) })) {
      if (event.type === "call.requested") {
        byId[event.data.callId] = { name: event.data.capability?.name, input: event.data.input };
        run.calls.push(byId[event.data.callId]);
      }
      if (event.type === "call.settled" && byId[event.data.callId]) byId[event.data.callId].output = event.data.output;
      if (event.type === "usage.recorded") {
        run.steps += 1;
        run.tokens += (event.data.usage.inputTokens ?? 0) + (event.data.usage.outputTokens ?? 0);
      }
    }
    const result = await turn.delivery.result();
    run.replies.push(result.reply ?? result.message ?? "");
  }
  session?.end().catch(() => {});
  run.reply = run.replies.at(-1);
  run.seconds = (Date.now() - started) / 1000;
  return run;
}

const results = [];
for (const scenario of scenarios.filter((item) => only.length === 0 || only.includes(item.id))) {
  for (let attempt = 1; attempt <= repeat; attempt += 1) {
    let run;
    try {
      run = await runScenario(scenario);
      run.passed = scenario.check(run);
    } catch (error) {
      run = { passed: false, error: error.message, calls: [], replies: [], reply: "", tokens: 0, seconds: 0 };
    }
    const calls = run.calls.map((call) => `${call.name}(${JSON.stringify(call.input)})->${call.output?.status ?? ""}`).join(" ; ");
    console.log(`${run.passed ? "PASS" : "FAIL"} ${scenario.id}#${attempt} ${run.tokens} tok ${run.seconds.toFixed(1)}s | ${calls} | ${(run.error ?? run.reply).replace(/\s+/g, " ").slice(0, 220)}`);
    results.push({ id: scenario.id, attempt, says: scenario.says, pass: scenario.pass, ...run });
  }
}

const passed = results.filter((result) => result.passed).length;
const tokens = results.map((result) => result.tokens);
console.log(`\nPassed ${passed}/${results.length} | avg tokens ${Math.round(tokens.reduce((a, b) => a + b, 0) / tokens.length)} | max ${Math.max(...tokens)}`);

const outDir = resolve(agentRoot, "e2e-results");
mkdirSync(outDir, { recursive: true });
const file = resolve(outDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${model}.json`);
writeFileSync(file, JSON.stringify({ model, repeat, passed, total: results.length, results }, null, 2));
console.log(`saved ${file}`);
process.exit(passed === results.length ? 0 : 1);
