// Starts the botanix agent without the UI on port 2000, for scripts/e2e-scenarios.mjs.
import { spawn } from "node:child_process";
import { agentRoot, eveCli } from "./runtime.mjs";
import { checkBrowser } from "./browser-check.mjs";
import { loadLocalEnvironment } from "../local-settings.mjs";
import { readModelConfig } from "../model-config.mjs";

await loadLocalEnvironment();
process.env.PROJECT_PROVIDER = readModelConfig().provider;
const env = await checkBrowser();

const eve = spawn(
  process.execPath,
  [eveCli, "dev", "--agent", "botanix", "--no-ui", "--port", "2000"],
  { cwd: agentRoot, stdio: "inherit", env },
);
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => eve.kill(signal));
eve.on("exit", (code) => process.exit(code ?? 0));
