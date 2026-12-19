---
name: e2e-scenarios
description: >-
  Run the new Botanix agent's E2E scenario test set (large order, many
  suppliers, irrelevant request, typo, changed catalog layout, missing form,
  off-step amount, Hebrew request) and report run time and tokens per test.
  Use when the user asks to run the scenario tests or the new-agent test set.
---

# E2E scenarios (new agent only)

Work in `ai-course-botanix-project/agent`.

1. Needs `PROJECT_PROVIDER=gemini` and a `GEMINI_API_KEY` with credit.
2. Run `npm run e2e:scenarios` (optional `E2E_REPEAT=2`; `E2E_COOLDOWN_MS`, default 60000, pauses before the redesign pass to avoid Gemini 429). It starts the catalog on 4173 and the redesign on 4174 itself.
3. Read `agents/pricing-agent/test/e2e-scenarios-results.md` and report pass/fail, run time and tokens per scenario. The downloadable copy is `e2e-scenarios-results.csv`.

Never run the original agent here; that is the `e2e-token-compare` skill.
