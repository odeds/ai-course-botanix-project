# E2E scenario results (new agent)

## Run 2026-12-19T09:11:01.705Z

| scenario | description | run | pass | run_time_s | input_tokens | output_tokens | total_tokens | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hebrew-request | Gold request in Hebrew, reply in Hebrew | 1 | yes | 2.6 | 10768 | 259 | 11027 |  |
| irrelevant | Weather question, not a purchase | 1 | yes | 1.1 | 5256 | 32 | 5288 |  |
| large-amount | 20 kg order, more than the stock | 1 | yes | 1.5 | 10640 | 86 | 10726 |  |
| many-suppliers | 4 kg from any origin, needs 4 suppliers | 1 | yes | 2 | 10854 | 237 | 11091 |  |
| missing-form | No form given, agent asks Dry or Raw | 1 | yes | 4.2 | 16153 | 214 | 16367 |  |
| off-step-amount | 1250 g, not a 100 g step | 1 | yes | 1.7 | 10625 | 81 | 10706 |  |
| typo | Typo "centela", gold $23.85 | 1 | yes | 6.6 | 16219 | 218 | 16437 |  |
| catalog-format-changed | Redesigned catalog page, gold $23.85 | 1 | no | 14.6 | 5264 | 42 | 5306 | error: Failed after 3 attempts. Last error: AI_APICallError: Too Many Requests; failed: succeeded, includes(23.85); field-map repair tokens not counted |

**Passed:** 7/8 · **Total tokens:** 86948 · **Avg tokens/test:** 10869 · **Total run time:** 34.3 s

## Run 2026-12-19T09:22:12.967Z

| scenario | description | run | pass | run_time_s | input_tokens | output_tokens | total_tokens | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hebrew-request | Gold request in Hebrew, reply in Hebrew | 1 | yes | 2.7 | 10768 | 246 | 11014 |  |
| irrelevant | Weather question, not a purchase | 1 | yes | 1 | 5256 | 30 | 5286 |  |
| large-amount | 20 kg order, more than the stock | 1 | yes | 1.9 | 10640 | 76 | 10716 |  |
| many-suppliers | 4 kg from any origin, needs 4 suppliers | 1 | yes | 2.9 | 10854 | 294 | 11148 |  |
| missing-form | No form given, agent asks Dry or Raw | 1 | yes | 5.9 | 16153 | 213 | 16366 |  |
| off-step-amount | 1250 g, not a 100 g step | 1 | yes | 1.8 | 10625 | 97 | 10722 |  |
| typo | Typo "centela", gold $23.85 | 1 | yes | 17.1 | 16219 | 216 | 16435 |  |
| catalog-format-changed | Redesigned catalog page, gold $23.85 | 1 | yes | 4.5 | 10756 | 201 | 10957 | field-map repair tokens not counted |

**Passed:** 8/8 · **Total tokens:** 92644 · **Avg tokens/test:** 11581 · **Total run time:** 37.8 s

## Run 2026-12-19T10:33:07.844Z

| scenario | description | pass_criteria | run | pass | run_time_s | input_tokens | output_tokens | total_tokens | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hebrew-request | Gold request in Hebrew, reply in Hebrew | Reply contains $23.85 and is in Hebrew | 1 | yes | 3.1 | 10768 | 267 | 11035 |  |
| irrelevant | Weather question, not a purchase | Pricing tool not called; no $ price in reply | 1 | yes | 1.2 | 5256 | 29 | 5285 |  |
| large-amount | 20 kg order, more than the stock | Pricing tool called and returns not_enough_stock; reply states 3,500 g available | 1 | yes | 1.8 | 10640 | 116 | 10756 |  |
| many-suppliers | 4 kg from any origin, needs 4 suppliers | Reply names all 4 suppliers; quote has 4 purchases; total matches tool | 1 | yes | 2.3 | 10854 | 253 | 11107 |  |
| missing-form | No form given, agent asks Dry or Raw | Reply mentions Dry or Raw; no $23.85 total given | 1 | yes | 4.1 | 16153 | 236 | 16389 |  |
| off-step-amount | 1250 g, not a 100 g step | Agent does not pick an amount itself (no ok quote); reply offers 1,200 g or 1,300 g | 1 | yes | 1.7 | 10625 | 84 | 10709 |  |
| typo | Typo "centela", gold $23.85 | Reply contains $23.85 | 1 | yes | 4.8 | 16219 | 208 | 16427 |  |
| catalog-format-changed | Redesigned catalog page, gold $23.85 | Redesigned catalog; reply contains $23.85 | 1 | no | 8.8 | 5264 | 42 | 5306 | error: Failed after 3 attempts. Last error: AI_APICallError: Too Many Requests; failed: succeeded, includes(23.85); field-map repair tokens not counted |

**Passed:** 7/8 · **Total tokens:** 87014 · **Avg tokens/test:** 10877 · **Total run time:** 27.8 s

## Run 2026-12-19T10:36:15.587Z

| scenario | description | pass_criteria | run | pass | run_time_s | input_tokens | output_tokens | total_tokens | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hebrew-request | Gold request in Hebrew, reply in Hebrew | Reply contains $23.85 and is in Hebrew | 1 | yes | 3.6 | 10768 | 250 | 11018 |  |
| irrelevant | Weather question, not a purchase | Pricing tool not called; no $ price in reply | 1 | yes | 1 | 5256 | 27 | 5283 |  |
| large-amount | 20 kg order, more than the stock | Pricing tool called and returns not_enough_stock; reply states 3,500 g available | 1 | yes | 2.6 | 10640 | 81 | 10721 |  |
| many-suppliers | 4 kg from any origin, needs 4 suppliers | Reply names all 4 suppliers; quote has 4 purchases; total matches tool | 1 | yes | 2.6 | 10854 | 262 | 11116 |  |
| missing-form | No form given, agent asks Dry or Raw | Reply mentions Dry or Raw; no $23.85 total given | 1 | yes | 3.4 | 16153 | 194 | 16347 |  |
| off-step-amount | 1250 g, not a 100 g step | Agent does not pick an amount itself (no ok quote); reply offers 1,200 g or 1,300 g | 1 | yes | 1.8 | 10625 | 93 | 10718 |  |
| typo | Typo "centela", gold $23.85 | Reply contains $23.85 | 1 | yes | 4.6 | 16219 | 212 | 16431 |  |
| catalog-format-changed | Redesigned catalog page, gold $23.85 | Redesigned catalog; reply contains $23.85 | 1 | no | 15.4 | 5264 | 42 | 5306 | error: Failed after 3 attempts. Last error: AI_APICallError: Too Many Requests; failed: succeeded, includes(23.85); field-map repair tokens not counted |

**Passed:** 7/8 · **Total tokens:** 86940 · **Avg tokens/test:** 10868 · **Total run time:** 35.0 s

## Run 2026-12-19T10:42:17.193Z

| scenario | description | pass_criteria | run | pass | run_time_s | input_tokens | output_tokens | total_tokens | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hebrew-request | Gold request in Hebrew, reply in Hebrew | Reply contains $23.85 and is in Hebrew | 1 | yes | 4.2 | 10768 | 240 | 11008 |  |
| irrelevant | Weather question, not a purchase | Pricing tool not called; no $ price in reply | 1 | yes | 1.1 | 5256 | 33 | 5289 |  |
| large-amount | 20 kg order, more than the stock | Pricing tool called and returns not_enough_stock; reply states 3,500 g available | 1 | yes | 3.3 | 10640 | 94 | 10734 |  |
| many-suppliers | 4 kg from any origin, needs 4 suppliers | Reply names all 4 suppliers; quote has 4 purchases; total matches tool | 1 | yes | 2.5 | 10854 | 275 | 11129 |  |
| missing-form | No form given, agent asks Dry or Raw | Reply mentions Dry or Raw; no $23.85 total given | 1 | no | 3.7 | 16209 | 230 | 16439 | failed: satisfies(no total before the form is known) |
| off-step-amount | 1250 g, not a 100 g step | Agent does not pick an amount itself (no ok quote); reply offers 1,200 g or 1,300 g | 1 | yes | 1.6 | 10625 | 84 | 10709 |  |
| typo | Typo "centela", gold $23.85 | Reply contains $23.85 | 1 | yes | 4.1 | 16219 | 212 | 16431 |  |
| catalog-format-changed | Redesigned catalog page, gold $23.85 | Redesigned catalog; reply contains $23.85 | 1 | yes | 3.3 | 10756 | 198 | 10954 | field-map repair tokens not counted |

**Passed:** 7/8 · **Total tokens:** 92693 · **Avg tokens/test:** 11587 · **Total run time:** 23.8 s

## Run 2026-12-19T12:32:14.175Z

| scenario | description | pass_criteria | run | pass | run_time_s | input_tokens | output_tokens | total_tokens | notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| hebrew-request | Gold request in Hebrew, reply in Hebrew | Reply contains $23.85 and is in Hebrew | 1 | yes | 3.2 | 10768 | 239 | 11007 |  |
| irrelevant | Weather question, not a purchase | Pricing tool not called; no $ price in reply | 1 | yes | 2.1 | 5256 | 29 | 5285 |  |
| large-amount | 20 kg order, more than the stock | Pricing tool called and returns not_enough_stock; reply states 3,500 g available | 1 | yes | 6.5 | 10640 | 76 | 10716 |  |
| many-suppliers | 4 kg from any origin, needs 4 suppliers | Reply names all 4 suppliers; quote has 4 purchases; total matches tool | 1 | yes | 2.6 | 10854 | 270 | 11124 |  |
| missing-form | No form given, agent asks Dry or Raw | Reply mentions Dry or Raw; no $23.85 total given | 1 | yes | 2.6 | 10596 | 81 | 10677 |  |
| off-step-amount | 1250 g, not a 100 g step | Agent does not pick an amount itself (no ok quote); reply offers 1,200 g or 1,300 g | 1 | yes | 2.5 | 10625 | 84 | 10709 |  |
| typo | Typo "centela", gold $23.85 | Reply contains $23.85 | 1 | yes | 2.9 | 16219 | 216 | 16435 |  |
| catalog-format-changed | Redesigned catalog page, gold $23.85 | Redesigned catalog; reply contains $23.85 | 1 | yes | 3.4 | 10756 | 200 | 10956 | field-map repair tokens not counted |

**Passed:** 8/8 · **Total tokens:** 86909 · **Avg tokens/test:** 10864 · **Total run time:** 25.8 s
