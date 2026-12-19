/**
 * Runs `eve eval` for the botanix agent and reads the artifacts it writes
 * (summary.json and evals/*.json) into per-run rows with tokens and latency.
 */
import { spawn } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Spawn `eve eval --agent botanix --json ...args` in `root`, echoing output. */
export function runEveEval(root, args, env) {
  const eveCli = resolve(root, "node_modules/eve/bin/eve.js");
  return new Promise((resolveRun) => {
    const child = spawn(
      process.execPath,
      [eveCli, "eval", "--agent", "botanix", "--json", ...args],
      { cwd: root, env, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    child.on("exit", (code, signal) => {
      resolveRun({ code: code ?? (signal ? 1 : 0), stdout, stderr });
    });
  });
}

export function agentAppRoot(root) {
  return join(root, "agents", "botanix");
}

/** Names of the eval run folders under `<appRoot>/.eve/evals`. */
export async function listEvalDirs(appRoot) {
  const dir = join(appRoot, ".eve", "evals");
  try {
    const names = [];
    for (const name of await readdir(dir)) {
      if ((await stat(join(dir, name))).isDirectory()) names.push(name);
    }
    return names;
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
}

/**
 * Read the run folder created after `before` was listed and return one row per
 * eval attempt: reply, verdict, error, token usage and latency.
 */
export async function readNewestRun(appRoot, before) {
  const after = await listEvalDirs(appRoot);
  const created = after.filter((name) => !before.includes(name)).sort();
  const latest = created.at(-1);
  if (!latest) throw new Error(`No new eval artifacts under ${appRoot}/.eve/evals`);

  const artifactRoot = join(appRoot, ".eve", "evals", latest);
  const summary = JSON.parse(await readFile(join(artifactRoot, "summary.json"), "utf8"));
  const artifacts = await loadArtifacts(join(artifactRoot, "evals"));

  return summary.evals.map((result, index) => {
    const artifact =
      artifacts.find(
        (item) =>
          item.id === result.id &&
          (result.attempt === undefined || item.attempt === result.attempt),
      ) ?? artifacts[index];
    const usage = artifact?.result?.derived?.usage;
    const inputTokens = usage?.inputTokens ?? null;
    const outputTokens = usage?.outputTokens ?? null;
    const latencyMs = Date.parse(result.completedAt) - Date.parse(result.startedAt);
    const failedChecks = (result.assertions ?? [])
      .filter((assertion) => assertion.passed === false)
      .map((assertion) => assertion.name);
    return {
      id: result.id,
      attempt: result.attempt ?? 1,
      verdict: result.verdict,
      passed: result.verdict === "passed",
      reply: artifact?.result?.reply ?? "",
      error:
        result.error ||
        artifact?.result?.error?.message ||
        artifact?.result?.error?.code ||
        "",
      failedChecks,
      inputTokens,
      outputTokens,
      cacheReadTokens: usage?.cacheReadTokens ?? null,
      totalTokens:
        inputTokens != null && outputTokens != null ? inputTokens + outputTokens : null,
      latencyMs: Number.isFinite(latencyMs) ? latencyMs : null,
      artifactDir: join(artifactRoot, "evals"),
    };
  });
}

async function loadArtifacts(dir) {
  let files = [];
  try {
    files = (await readdir(dir, { recursive: true })).filter((name) => name.endsWith(".json"));
  } catch (error) {
    if (error?.code === "ENOENT") return [];
    throw error;
  }
  return Promise.all(
    files.map(async (file) => JSON.parse(await readFile(join(dir, file), "utf8"))),
  );
}
