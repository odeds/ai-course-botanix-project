/**
 * Run the locked Centella France quote twice on new + original Botanix agents,
 * then append an E2E token/latency table to the results log.
 */
import { spawn } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { checkBrowser } from "./browser-check.mjs";
import {
  agentAppRoot,
  listEvalDirs,
  readNewestRun,
  runEveEval,
} from "./eve-eval-results.mjs";
import { loadLocalEnvironment } from "../local-settings.mjs";
import { readModelConfig, printModelGuidance } from "../model-config.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const newRoot = resolve(__dirname, "..");
const originalRoot = resolve(
  newRoot,
  "../../botanix-original/agent",
);
const resultsPath = resolve(
  newRoot,
  "agents/pricing-agent/test/e2e-token-compare-results.md",
);
const resultsJsonPath = resolve(
  newRoot,
  "agents/pricing-agent/test/e2e-token-compare-results.json",
);
const siteUrl = "http://127.0.0.1:4173";
const goldTotal = "23.85";
const prompt =
  "What is the cheapest way to buy 2 kg of dry centella from France?";
const repeats = 2;
const timeoutMs = 600_000;

const allDesigns = [
  { label: "new", root: newRoot },
  { label: "original", root: originalRoot },
];
const selectedLabels = (process.env.E2E_DESIGNS ?? "new,original")
  .split(",")
  .map((label) => label.trim())
  .filter(Boolean);
const designs = allDesigns.filter((design) =>
  selectedLabels.includes(design.label),
);
const cooldownMs = Number(process.env.E2E_COOLDOWN_MS ?? 90_000);

await main();

async function main() {
  if (!designs.length) {
    throw new Error(
      `No designs selected. Set E2E_DESIGNS to a subset of: ${allDesigns
        .map((design) => design.label)
        .join(",")}`,
    );
  }

  await ensureCatalog();
  await loadLocalEnvironment(process.env, newRoot);
  const modelConfig = readModelConfig();
  if (modelConfig.provider !== "gemini") {
    throw new Error(
      `E2E compare requires PROJECT_PROVIDER=gemini (got ${modelConfig.provider}).`,
    );
  }
  process.env.PROJECT_PROVIDER = "gemini";
  printModelGuidance(modelConfig);

  const browserEnvironment = await checkBrowser();
  Object.assign(process.env, browserEnvironment);

  const allRows = [];
  for (const [index, design] of designs.entries()) {
    if (index > 0 && cooldownMs > 0) {
      console.log(`\nCooling down ${cooldownMs}ms before ${design.label}…`);
      await sleep(cooldownMs);
    }
    console.log(`\n=== design=${design.label} root=${design.root} ===`);
    await assertGeminiReady(design.root);
    const rows = await runDesign(design, browserEnvironment);
    allRows.push(...rows);
  }

  await writeResults(allRows);
  printScorecard(allRows);
  console.log(`\nWrote ${resultsPath}`);
}

async function ensureCatalog() {
  if (await siteIsReady()) {
    console.log(`Supplier site ready at ${siteUrl}`);
    return;
  }
  console.log("Starting supplier catalog on :4173 …");
  const child = spawn(
    process.execPath,
    [resolve(newRoot, "supplier-site/server.mjs")],
    {
      cwd: newRoot,
      stdio: ["ignore", "ignore", "inherit"],
      detached: true,
    },
  );
  child.unref();
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await siteIsReady()) {
      console.log(`Supplier site ready at ${siteUrl}`);
      return;
    }
    await sleep(250);
  }
  throw new Error(`Catalog did not become ready at ${siteUrl}`);
}

async function siteIsReady() {
  try {
    const response = await fetch(siteUrl, { signal: AbortSignal.timeout(2_000) });
    return response.ok;
  } catch {
    return false;
  }
}

async function assertGeminiReady(root) {
  await loadLocalEnvironment(process.env, root);
  const config = readModelConfig();
  if (config.provider !== "gemini") {
    throw new Error(
      `${root}: expected gemini provider after loading .env (got ${config.provider}).`,
    );
  }
  const evalFile = resolve(
    root,
    "agents/botanix/evals/centella-france-quote.eval.ts",
  );
  await readFile(evalFile, "utf8");
}

async function runDesign(design, browserEnvironment) {
  const appRoot = agentAppRoot(design.root);
  const before = await listEvalDirs(appRoot);
  const env = { ...process.env, ...browserEnvironment, PROJECT_PROVIDER: "gemini" };
  const { code, stdout, stderr } = await runEveEval(
    design.root,
    [
      "--repeat", String(repeats),
      "--max-concurrency", "1",
      "--timeout", String(timeoutMs),
      "centella-france-quote",
    ],
    env,
  );
  // eve eval exits 1 when assertions fail; still parse results
  if (code > 1) {
    throw new Error(
      `eve eval failed for ${design.label} with exit ${code}\n${stderr || stdout}`,
    );
  }

  const rows = (await readNewestRun(appRoot, before)).map((run) => {
    const pass = run.passed && run.reply.includes(goldTotal);
    const notes = [
      run.verdict !== "passed" ? `verdict=${run.verdict}` : null,
      run.error ? `error=${String(run.error).slice(0, 120)}` : null,
      !run.reply.includes(goldTotal) ? "missing gold 23.85" : null,
      run.totalTokens == null ? "usage missing" : null,
    ]
      .filter(Boolean)
      .join("; ");
    return {
      design: design.label,
      run: run.attempt,
      pass,
      total_usd: extractTotalUsd(run.reply),
      input_tokens: run.inputTokens,
      output_tokens: run.outputTokens,
      total_tokens: run.totalTokens,
      latency_ms: run.latencyMs,
      notes,
      reply_excerpt: excerpt(run.reply),
      artifact: run.artifactDir,
    };
  });

  if (rows.length < repeats) {
    console.warn(
      `Expected ${repeats} runs for ${design.label}; got ${rows.length}. stdout tail:\n${stdout.slice(-2000)}`,
    );
  }
  return rows;
}

function extractTotalUsd(reply) {
  if (typeof reply !== "string") return null;
  if (reply.includes(goldTotal)) return Number(goldTotal);
  const match = reply.match(/\$?\s*(23[.,]85)\b/);
  return match ? Number(match[1].replace(",", ".")) : null;
}

function excerpt(reply, max = 160) {
  if (typeof reply !== "string" || !reply) return "";
  const oneLine = reply.replace(/\s+/g, " ").trim();
  return oneLine.length <= max ? oneLine : `${oneLine.slice(0, max - 1)}…`;
}

async function writeResults(rows) {
  await mkdir(dirname(resultsPath), { recursive: true });
  const stamp = new Date().toISOString();
  const header = [
    `| design | run | pass | total_usd | input_tokens | output_tokens | total_tokens | latency_ms | notes |`,
    `| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |`,
  ];
  const body = rows.map((row) =>
    [
      row.design,
      row.run,
      row.pass ? "yes" : "no",
      row.total_usd ?? "",
      row.input_tokens ?? "",
      row.output_tokens ?? "",
      row.total_tokens ?? "",
      row.latency_ms ?? "",
      row.notes.replace(/\|/g, "/"),
    ]
      .map((cell) => String(cell))
      .join(" | ")
      .replace(/^/, "| ")
      .concat(" |"),
  );

  const footer = [
    "",
    buildFooter(rows),
    "",
    `_Prompt:_ \`${prompt}\``,
    `_Gold:_ $${goldTotal} (Juniper & Row 1.5kg @ $14.25 + Stone Mill 500g @ $9.60)`,
    `_Generated:_ ${stamp}`,
  ].join("\n");

  const section = [
    `## Run ${stamp}`,
    "",
    ...header,
    ...body,
    footer,
    "",
  ].join("\n");

  let previous = "";
  try {
    previous = await readFile(resultsPath, "utf8");
  } catch (error) {
    if (!error || error.code !== "ENOENT") throw error;
    previous = `# E2E token compare results\n\n`;
  }
  const temporary = `${resultsPath}.${process.pid}.tmp`;
  await writeFile(temporary, `${previous.trimEnd()}\n\n${section}`);
  await rename(temporary, resultsPath);

  await writeFile(
    resultsJsonPath,
    `${JSON.stringify({ generatedAt: stamp, prompt, goldTotal, rows }, null, 2)}\n`,
  );
}

function buildFooter(rows) {
  const neu = rows.filter((row) => row.design === "new");
  const old = rows.filter((row) => row.design === "original");
  const newPass =
    neu.length > 0 ? (neu.every((row) => row.pass) ? "yes" : "no") : "n/a";
  const newUnder50k =
    neu.length > 0
      ? neu.every(
          (row) => row.total_tokens != null && row.total_tokens < 50_000,
        )
        ? "yes"
        : "no"
      : "n/a";
  const originalWaste =
    old.length > 0
      ? old.some(
          (row) => row.total_tokens != null && row.total_tokens > 500_000,
        )
        ? "yes"
        : "no"
      : "n/a";
  const originalPartial = old
    .map((row) => row.total_tokens)
    .filter((value) => typeof value === "number");
  const newAvgLatency = average(neu.map((row) => row.latency_ms));
  const oldAvgLatency = average(old.map((row) => row.latency_ms));
  const faster =
    newAvgLatency != null &&
    oldAvgLatency != null &&
    newAvgLatency < oldAvgLatency
      ? "new faster"
      : newAvgLatency != null &&
          oldAvgLatency != null &&
          oldAvgLatency < newAvgLatency
        ? "original faster"
        : "latency inconclusive";
  const originalNote = originalPartial.length
    ? ` original peak tokens before failure=${Math.max(...originalPartial)}.`
    : "";

  return [
    `**Scorecard:** new gold pass=${newPass}; new <50K tokens=${newUnder50k}; original >500K observed=${originalWaste}; ${faster}.${originalNote}`,
  ].join("\n");
}

function average(values) {
  const nums = values.filter((value) => typeof value === "number");
  if (!nums.length) return null;
  return nums.reduce((sum, value) => sum + value, 0) / nums.length;
}

function printScorecard(rows) {
  console.log("\n--- results ---");
  console.log(
    "| design | run | pass | total_usd | total_tokens | latency_ms | notes |",
  );
  for (const row of rows) {
    console.log(
      `| ${row.design} | ${row.run} | ${row.pass ? "yes" : "no"} | ${row.total_usd ?? ""} | ${row.total_tokens ?? ""} | ${row.latency_ms ?? ""} | ${row.notes} |`,
    );
  }
  console.log(buildFooter(rows));
}

function sleep(ms) {
  return new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
}
