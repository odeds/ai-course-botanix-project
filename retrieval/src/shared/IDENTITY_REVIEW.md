# Source-text identity review — version 2

Reviewed by Codex on 2026-12-18 against the committed `data/emails.json`. These are source-text identity decisions, not a botanical reference review or a live extraction result. Every decision records its exact thread, passage and reviewer in `identity-reviews.json`; the resolver also requires that passage in the claim's own evidence. IDs from version 1 are preserved.

| Source | Decision and boundary |
| --- | --- |
| THR-002, MSG-002/005 | Selssen is explicitly the supplier. “these seeds” refers to lemon balm earlier in MSG-002. The seed product and the fresh product share the reviewed alias “lemon balm” but remain distinct by form. |
| THR-012, MSG-017/018 | The seed question and fresh-output answer concern the same lemon balm planning yield. This is an estimate, not evidence of actual harvest. |
| THR-019/033/041 | Explicit “fresh lemon balm” identifies only the fresh product. No customer identity is inferred from a mailbox domain. |
| THR-022/036 | Explicit “lemon balm seeds” identifies the seed product. |
| THR-043, MSG-061 | “I'll check with Steph. He's running the Centella project for Shannel” establishes the antecedent, named project and client. The plant's source name is Centella; no scientific identity is assigned. MSG-063 alone does not establish leadership. |
| THR-046, MSG-067 | Diego is the named addressee asked to prepare the goods. A subsequent packing claim must cite its antecedent context to use this mapping. |
| THR-047, MSG-068/070 | Michael is explicitly addressed. MSG-069's acceptance can resolve Michael and PU-317 when cited with MSG-068's name/booking context. Acceptance remains distinct from collection. |

No scientific names or product-to-plant links were added: those still require referenced identity evidence. Unspecified product forms, unsupported names and mailbox-to-person/employer assumptions remain unresolved. The regression fixtures exercise core claims using real email passages and simulated extraction output; they do not certify model coverage, all complaint identities, a complete corpus extraction or a database run. Extend reviews from evidence as those cases are inspected; do not relax identity matching to increase acceptance counts. Bump both mapping versions for subsequent reviews.


## Version 3 — live-report follow-up

Reviewed by Codex on 2026-12-18 against the original source text. Added the explicit alias “saleable fresh lemon balm” for the existing fresh product in MSG-018. Added Botanix for the literal organization references in MSG-068/070, and Ellis for the named recipient passages in MSG-031/047. The exact passages and reviewer remain in identity-reviews.json. Existing IDs are preserved. A reply quoting only “I've signed off” still cannot use an Ellis review from an uncited earlier message; unknown product forms and botanical identities remain unresolved.
