---
name: e2e-token-compare
description: >-
  Run the Botanix original-vs-new supplier-agent E2E token/latency compare and
  write the analytics table. Use when the user asks to run the E2E token test,
  compare original vs new agent cost, or produce e2e-token-compare results.
---

# E2E token compare

Work in `ai-course-botanix-project/agent`.

1. Ensure Gemini is configured (`PROJECT_PROVIDER=gemini`, `GEMINI_API_KEY`).
2. Ensure original checkout exists (git worktree of `upstream/main` if needed).
3. Run: `npm run e2e:token-compare` (script `scripts/e2e-token-compare.mjs`).
   Optional: `E2E_DESIGNS=new|original|new,original`, `E2E_COOLDOWN_MS` between designs.
4. Read `agents/pricing-agent/test/e2e-token-compare-results.md`.

Report the table and whether new runs pass gold `$23.85`, stay under 50K tokens, and beat original latency. Do not paste prompts into Eve by hand.
