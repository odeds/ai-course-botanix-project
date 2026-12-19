---
name: validate-after-merge
description: Run the Botanix agent test suite after a merge and report pass or fail. Use after every git merge in ai-course-botanix-project, and when the user asks to validate a merge or run the test suite.
---

# Validate after merge

Run this after a merge into the current branch of `ai-course-botanix-project`, before treating the merge as done.

## Run

Work from `ai-course-botanix-project/agent`.

The suite is the `test` script in `package.json`:

```sh
node --test scripts/test/*.test.mjs supplier-site/test/*.test.mjs agents/pricing-agent/test/*.test.ts
```

On Node 24 or newer, run `npm test`. On Node 22, the TypeScript tests need the strip-types flag:

```sh
node --experimental-strip-types --test scripts/test/*.test.mjs supplier-site/test/*.test.mjs agents/pricing-agent/test/*.test.ts
```

`purchase-sites.test.ts` calls the live catalog. Before the suite, both of these must answer HTTP 200:

- `http://127.0.0.1:4173/` — `node supplier-site/server.mjs`
- `http://127.0.0.1:4174/` — `node supplier-site/redesign-server.mjs`

Start a missing server from `agent/` and leave it running. The live test also needs network, because a new page layout can call the model.

## Report

State the command, the pass and fail counts, and each failing test name with its error. A merge is validated only when the suite exits 0. Do not change code as part of this check.
