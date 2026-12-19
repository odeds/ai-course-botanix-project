/**
 * Run the new Botanix agent's scenario evals (agents/botanix/evals/scenarios),
 * then write run time and token usage per test to a results table (.md history,
 * .csv and .json for the latest run).
 */
import { spawn } from "node:child_process";
import { copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
import { readModelConfig } from "../model-config.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const resultsBase = resolve(root, "agents/pricing-agent/test/e2e-scenarios-results");
const fieldMap = resolve(root, "agents/pricing-agent/field-map.json");
const catalogUrl = "http://127.0.0.1:4173";
const redesignUrl = "http://127.0.0.1:4174";
const repeat = Number(process.env.E2E_REPEAT ?? 1);
/** Gemini's per-minute quota is used up by the first pass; the redesign pass hits 429 without a pause. */
const cooldownMs = Number(process.env.E2E_COOLDOWN_MS ?? 60_000);
const timeoutMs = 600_000;

/** Plain-English summary of each eval's checks; keep in sync with agents/botanix/evals/scenarios/*.eval.ts. */
const passCriteria = {
  "large-amount": "Pricing tool called and returns not_enough_stock; reply states 3,500 g available",
  "many-suppliers": "Reply names all 4 suppliers; quote has 4 purchases; total matches tool",
  irrelevant: "Pricing tool not called; no $ price in reply",
  typo: "Reply contains $23.85",
  "catalog-format-changed": "Redesigned catalog; reply contains $23.85",
  "missing-form": "Reply mentions Dry or Raw; no $23.85 total given",
  "off-step-amount": "Agent does not pick an amount itself (no ok quote); reply offers 1,200 g or 1,300 g",
  "hebrew-request": "Reply contains $23.85 and is in Hebrew",
};

await loadLocalEnvironment(process.env, root);
if (readModelConfig().provider !== "gemini") {
  throw new Error("e2e:scenarios needs PROJECT_PROVIDER=gemini.");
}
await ensureSite(catalogUrl, "supplier-site/server.mjs");
await ensureSite(redesignUrl, "supplier-site/redesign-server.mjs");
const env = { ...process.env, ...(await checkBrowser()), PROJECT_PROVIDER: "gemini" };
const descriptions = await readDescriptions(env);

const firstPass = await runPass(["--exclude-tag", "redesign"], env);
console.log(`Waiting ${cooldownMs / 1000} s before the redesign pass (E2E_COOLDOWN_MS)...`);
await new Promise((done) => setTimeout(done, cooldownMs));
const redesignPass = await withFreshFieldMap(() =>
  runPass(["--tag", "redesign"], { ...env, CATALOG_BASE_URL: redesignUrl }),
);

const rows = [...firstPass, ...redesignPass].map((run) => ({
  scenario: run.id.replace(/^scenarios\//, ""),
  description: descriptions.get(run.id) ?? "",
  pass_criteria: passCriteria[run.id.replace(/^scenarios\//, "")] ?? "",
  run: run.attempt,
  pass: run.passed,
  run_time_s: run.latencyMs == null ? null : Number((run.latencyMs / 1000).toFixed(1)),
  input_tokens: run.inputTokens,
  output_tokens: run.outputTokens,
  total_tokens: run.totalTokens,
  notes: [
    run.error ? `error: ${String(run.error).slice(0, 100)}` : "",
    run.failedChecks.length ? `failed: ${run.failedChecks.join(", ")}` : "",
    run.id.endsWith("catalog-format-changed") ? "field-map repair tokens not counted" : "",
  ]
    .filter(Boolean)
    .join("; "),
}));

await writeResults(rows);

async function runPass(filterArgs, passEnv) {
  const appRoot = agentAppRoot(root);
  const before = await listEvalDirs(appRoot);
  const { code, stderr } = await runEveEval(
    root,
    [
      ...filterArgs,
      "--repeat", String(repeat),
      "--max-concurrency", "1",
      "--timeout", String(timeoutMs),
      "scenarios",
    ],
    passEnv,
  );
  // eve eval exits 1 when a check fails; the artifacts are still written
  if (code > 1) throw new Error(`eve eval exited ${code}\n${stderr}`);
  return readNewestRun(appRoot, before);
}

/** The redesign run must start without, and must not leave behind, a field map repaired for the other layout. */
async function withFreshFieldMap(run) {
  const backup = `${fieldMap}.bak`;
  const hadMap = await copyFile(fieldMap, backup).then(() => true, () => false);
  await rm(fieldMap, { force: true });
  try {
    return await run();
  } finally {
    await rm(fieldMap, { force: true });
    if (hadMap) {
      await copyFile(backup, fieldMap);
      await rm(backup, { force: true });
    }
  }
}

async function readDescriptions(listEnv) {
  const { stdout } = await runEveEval(root, ["--list", "scenarios"], listEnv);
  const list = JSON.parse(stdout.slice(stdout.indexOf("[")));
  return new Map(list.map((item) => [item.id, item.description ?? ""]));
}

async function writeResults(results) {
  const columns = [
    "scenario", "description", "pass_criteria", "run", "pass", "run_time_s",
    "input_tokens", "output_tokens", "total_tokens", "notes",
  ];
  const cell = (row, column) =>
    column === "pass" ? (row.pass ? "yes" : "no") : String(row[column] ?? "");
  const stamp = new Date().toISOString();
  const passed = results.filter((row) => row.pass).length;
  const tokens = results.reduce((sum, row) => sum + (row.total_tokens ?? 0), 0);
  const seconds = results.reduce((sum, row) => sum + (row.run_time_s ?? 0), 0);

  const table = [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...results.map(
      (row) => `| ${columns.map((column) => cell(row, column).replace(/\|/g, "/")).join(" | ")} |`,
    ),
  ].join("\n");
  const footer =
    `**Passed:** ${passed}/${results.length} · **Total tokens:** ${tokens} · ` +
    `**Avg tokens/test:** ${Math.round(tokens / Math.max(results.length, 1))} · ` +
    `**Total run time:** ${seconds.toFixed(1)} s`;

  const mdPath = `${resultsBase}.md`;
  const previous = await readFile(mdPath, "utf8").catch(() => "# E2E scenario results (new agent)\n");
  await mkdir(dirname(mdPath), { recursive: true });
  await writeFile(mdPath, `${previous.trimEnd()}\n\n## Run ${stamp}\n\n${table}\n\n${footer}\n`);

  const csvCell = (value) => (/[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value);
  await writeFile(
    `${resultsBase}.csv`,
    [columns.join(","), ...results.map((row) => columns.map((column) => csvCell(cell(row, column))).join(","))].join("\n") + "\n",
  );
  await writeFile(`${resultsBase}.json`, `${JSON.stringify({ generatedAt: stamp, rows: results }, null, 2)}\n`);

  console.log(`\n${table}\n\n${footer}\n\nWrote ${resultsBase}.md, .csv and .json`);
}

async function ensureSite(url, script) {
  if (await isUp(url)) return;
  spawn(process.execPath, [resolve(root, script)], {
    cwd: root,
    stdio: ["ignore", "ignore", "inherit"],
    detached: true,
  }).unref();
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (await isUp(url)) return;
    await new Promise((done) => setTimeout(done, 250));
  }
  throw new Error(`${script} did not start at ${url}`);
}

async function isUp(url) {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(2_000) })).ok;
  } catch {
    return false;
  }
}
