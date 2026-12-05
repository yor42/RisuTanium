# S4 (#1400) Gate 2 record

Reviewer: opus-reviewer, fresh each round. Changed contract: security-boundary (the skill read gate: only enabled skills are pinned or read; a skill disabled after pinning is refused at read). Base 19e327c62.

## Round 1: [REJECT]

- The read gate held: pin is a label only, consumed synchronously at run start, cleared at workspace change, New/delete, opening another conversation and every started run; the read goes through the exported `readSkillTool`, which re-resolves the label against the live `runSkillCandidates` of the run's workspace; tools and `advertised` are fixed before the read. `/compact` and `/skill` are unreachable on the chat surface. Mutants A-D (each clear point), an M4.1 variant (read bypassing the live gate) and M4.4 (chat surface) were killed.
- F1 SUBSTANTIVE (accepted, fixed): risk R-f met only on a conversation's first turn; the incremental `lastPrompt` estimate left the pinned skill out on later turns (probe: later-turn rows failed, first-turn control passed).
- F2 EDITORIAL (fixed): T4.9 rows relabelled (G); parse rows relabelled (Gn), backed by M4.5.
- F3 EDITORIAL (fixed): `skillReadFailed`, `compactUnavailable`, `skillNoWorkspace` reworded; locales followed.
- F4 EDITORIAL (known limitation): accepting a skill from the list with the caret mid-draft replaces the text after it (S2 `argumentStage` range runs to the draft end).
- F5 EDITORIAL (known limitation): skill text is capped at 64 KiB by `readSkillTool`; the notice does not say it was cut.
- F6 EDITORIAL (known limitation): `/compact` and `/?` ignore trailing text; `/?` needs a chosen task preset (it goes through Send).
- Rulings: a refused or stale send before the run starts keeps the pin and chip (consistent with "cleared on any outcome", which binds run outcomes).

## Remediation

- Correction dispatch (sonnet-coder): a pinned run takes the full `estimatePrompt(assemble())` path, and records no `lastPrompt` (null plus the existing `clearStoredLastPrompt`; no stored-format change). New later-turn rows; mutants "predicate reverted" (2 failing) and "pinned run records lastPrompt" (1 failing) killed.

## Round 2: [EDITORIAL]

- F1 closed (executed probes: later turns, next send, saved-copy clear, refusal path, compaction interaction). Read gate and clear points byte-identical to round 1.
- R2-1 (known limitation): two mutants that skip clearing an earlier or saved size survive the PR's own tests (the reviewer's probe P1 kills them).
- R2-2 (known limitation): `slashS4.parse.test.ts` header defines only (Gn) while two rows say (G).
- R2-3 (known limitation): `skillReadFailed` prints the label unquoted, so a label with a space copied back as `/skill my skill` cuts at the space.
- Substantive reject streak: one round.

Reports (outside the tree): `%TEMP%\risu-b715\slash-s4\gate2-report.md`, `gate2-r2-result.md`, `impl-report.md`, `fix1-result.md`.
