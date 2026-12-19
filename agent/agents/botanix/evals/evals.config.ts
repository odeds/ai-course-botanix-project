import { defineEvalConfig } from "eve/evals";

export default defineEvalConfig({
  timeoutMs: 600_000,
  maxConcurrency: 1,
});
