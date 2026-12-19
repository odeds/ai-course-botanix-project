# E2E token compare results

## Run 2026-12-17T21:55:06.525Z

| design | run | pass | total_usd | input_tokens | output_tokens | total_tokens | latency_ms | notes |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| new | 1 | no |  | 10756 | 114 | 10870 | 2537 | verdict=failed; missing gold 23.85 |
| new | 2 | yes | 23.85 | 10756 | 198 | 10954 | 1854 |  |
| original | 1 | no |  | 243856 | 83 | 243939 | 16820 | verdict=failed; missing gold 23.85 |
| original | 2 | no |  |  |  |  | 7556 | verdict=failed; missing gold 23.85; usage missing |

**Scorecard:** new gold pass=no; new <50K tokens=yes; original >500K observed=no; new faster.

_Prompt:_ `What is the cheapest way to buy 2 kg of dry centella from France?`
_Gold:_ $23.85 (Juniper & Row 1.5kg @ $14.25 + Stone Mill 500g @ $9.60)
_Generated:_ 2026-12-17T21:55:06.525Z

## Run 2026-12-17T22:04:16.881Z

| design | run | pass | total_usd | input_tokens | output_tokens | total_tokens | latency_ms | notes |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| original | 1 | no |  | 194993 | 65 | 195058 | 25554 | verdict=failed; error=Failed after 3 attempts. Last error: AI_APICallError: Too Many Requests; missing gold 23.85 |
| original | 2 | no |  |  |  |  | 7735 | verdict=failed; error=Failed after 3 attempts. Last error: AI_APICallError: Too Many Requests; missing gold 23.85; usage missing |

**Scorecard:** new gold pass=yes; new <50K tokens=yes; original >500K observed=no; latency inconclusive.

_Prompt:_ `What is the cheapest way to buy 2 kg of dry centella from France?`
_Gold:_ $23.85 (Juniper & Row 1.5kg @ $14.25 + Stone Mill 500g @ $9.60)
_Generated:_ 2026-12-17T22:04:16.881Z

## Consolidated score (plan goals)

| Goal | Result | Evidence |
| --- | --- | --- |
| Reliability (new = $23.85) | Partial | New run 2 passed with `$23.85`; run 1 truncated mid-quote without the total |
| Token reduction (new <50K) | Pass | New totals ~10.9K tokens both runs |
| Original waste (>500K) | Incomplete | Original hit Gemini `Too Many Requests` after ~195K–244K input tokens (before finishing); PDF baseline is >500K on a full browser quote |
| Latency | New faster | New ~1.9–2.5s vs original ~17–25s before rate-limit failure |

Notes: fair model was Gemini on both designs. Original browser agent could not complete under current Gemini rate limits because each call already ships ~200K tokens of tool/instructions context.

## Run 2026-12-17T22:35:19.762Z

| design | run | pass | total_usd | input_tokens | output_tokens | total_tokens | latency_ms | notes |
| --- | ---: | --- | ---: | ---: | ---: | ---: | ---: | --- |
| new | 1 | no |  |  |  |  | 603 | verdict=failed; error=Payment Required; missing gold 23.85; usage missing |
| new | 2 | no |  |  |  |  | 267 | verdict=failed; error=Payment Required; missing gold 23.85; usage missing |
| original | 1 | no |  |  |  |  | 712 | verdict=failed; error=Payment Required; missing gold 23.85; usage missing |
| original | 2 | no |  |  |  |  | 347 | verdict=failed; error=Payment Required; missing gold 23.85; usage missing |

**Scorecard:** new gold pass=no; new <50K tokens=no; original >500K observed=no; new faster.

_Prompt:_ `What is the cheapest way to buy 2 kg of dry centella from France?`
_Gold:_ $23.85 (Juniper & Row 1.5kg @ $14.25 + Stone Mill 500g @ $9.60)
_Generated:_ 2026-12-17T22:35:19.762Z
