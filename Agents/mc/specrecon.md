# MC entries for the specrecon session (Hybrid v2 spec reconciliation, #2150; block 12910-12919)

The 2026-12-18 maintainer answers that this session's brief relayed are recorded on main by recfold3 (PR #2208) as MC-12895, MC-12897 and MC-12898, with record corrections in MC-12899. This session therefore records no ruling. IDs 12910 to 12915 were drafted for those answers before PR #2208 merged and are left unused, as are 12918 and 12919. Analysis: `Agents/stages/hybrid-v2/SPEC-RECONCILIATION.md`.

### MC-12916 — specrecon: classification of the v2 spec against primary records (session disposition), 2026-12-18

- Tag: session disposition, not a maintainer ruling. Date: 2026-12-18. Related: #2150, MC-12895 to MC-12899, `Agents/stages/hybrid-v2/SPEC-RECONCILIATION.md`.

Every spec section and default is classified APPROVED, SUPERSEDED, DESIGN INSTRUCTION, UNRATIFIED (design default or needs ruling), CONFLICT or FACT, with the deciding record quoted. Spec rows and the affected sizing-document lines are tagged in place; nothing is deleted. D1 R(9) is not treated as amended: MC-12898 leaves its reconciliation with the opt-in Create grant to the D1/D2 designs. The remaining questions for lane A's waves are QA-2 (legacy chats, CAND-07), QA-3 (external transfer), QA-4 (streaming for tool turns), QA-5a to QA-5d (D3), QA-6 (B1 remainder) and QA-8 (D4); QA-1 and QA-7 are withdrawn (a confirm-only note and a stated policy under MC-12896). The W1 classifier change is ticket stub M1-W, not filed.

### MC-12917 — specrecon: Gate 2 disposition, 2026-12-18

- Tag: session disposition, not a maintainer ruling. Date: 2026-12-18. Related: MC-12916, #2150.

Gate 2 ran three rounds, each with a fresh doc-verifier on every "approved by MC-x" claim and a fresh native adversarial reviewer on the reconciliation logic (an Opus reviewer was refused by the dispatch policy without a named escalation trigger; the adversarial-reviewer route was used, as the brief allows). Round 1 REJECT: the base was stale; PR #2208 had already recorded the same 2026-12-18 answers as MC-12895 to MC-12899, so the draft's own MC-12910 to MC-12915 were dropped and every citation moved to those entries. Round 2 REJECT: the Create scope's card waiver and post-cap outcome were stated as decided, which MC-12898 leaves to the D1/D2 designs; MC-12894 Q-Q1 was missed; stale tags. Round 3 APPROVE [EDITORIAL]. Doc-verifier rounds: no REFUTED claim; all CORRECTED items fixed. Nits accepted as known limitations: SR-05 and SR-13 wording; the QA-2 (b2) gloss left to the stage's Gate 1. The decision on the mechanism was not changed at the second rejection because every finding was a text-level misstatement, not a design flaw. Reports: session scratch, not committed.
