# Stage handoff: #2087 tainted pass that commits drops carried residents' bases (single stage, known limit)

Date: 2026-12-15. Branch `claude/storesave6` from origin/main 568be8acc. Closes #2087 as a known limit (MC-12110). Follow-up: #2096.

## Completed

- Trace: a committing tainted pass already gives a basis back to every character it encoded (`scoped.basis`). Only carried, unread residents lose theirs. Re-minting those would break the taint's protection, so no re-mint was implemented.
- `saveEncoder.ts`: in measurement builds only, the ids an acknowledged tainted plan dropped (`droppedByCommit`), and a `hasBasis` wrapper that notes the first refused view-only or narrowed read for each dropped id. The set is cleared on an adoption, a fast-forward or a pending attempt.
- `savePassMeter.ts`: `basisCommitDrop()` tally `{ commits, taken, reproved, dropped, denied }`, cleared by `reset()`.
- Tests: `basisGiveBackMeter.test.ts`, seven new diagnostics: the commit tally; a refusal counted, and served again after the whole encode commits; a second refusal not counted again; an id that regained a basis no longer attributed; a pending attempt forgetting the ids; the switch off; an unchanged settle recording no commit.
- Findings: `Agents/Findings-2026-12-15-2087-tainted-commit-basis.md`. MC-12110 in `Agents/mc/storesave6.md`.

## Architectural decisions

- No change to the save rule, format, digest, manifest or commit order. Release builds behave the same: every new statement that changes state sits behind `MEASURE`, and the set of dropped ids is allocated but stays empty there.
- The remaining lever (a create should not taint other residents) belongs to the taint classifier and is filed as #2096.

## Tests and evidence (scratch `%TEMP%\risu-b715\storesave6`)

- `trace.md`; PC rows `pc\result.md` (C3 5 of 5: commits 1, taken 2, reproved 1, dropped 1, denied 1; CTL 0); raw JSON per row.
- Targeted: store2 test folder 386 files green on f531a9bf9; meter file 10/10 after remediation; `pnpm check` 0 errors.
- Gate 2: `g2-opus.md` [REJECT] F1 (counter semantics untested), fixed with three tests; scratch mutants M1-M5 all killed (M3 delete-once, M4 forget at acknowledge, M5 keepAsPending clear). F2-F6 editorial, fixed. Round 2: `g2-r2.md` [EDITORIAL], E1 and E2 wording fixed; adopt/fastForward clears and the grantRestoreBasis forget accepted as known limits.

## Unresolved / leftovers

- Known limits of the counter (Gate 2 F5): `dropped` also counts split-core, skipped and unlisted ids. A refusal inside a later tainted plan counts against the earlier drop. No test pins the clears in `adoptIfCurrent` and `fastForward`, or the forget in `grantRestoreBasis`; they are measurement only.

- #2096: narrowing the create taint (Tier 2, critical contract).
- Other whole encodes of wide characters seen on the PC (B on reload and on the A revisit in the controls) and on the Note 9 (A while B is selected) are other mechanisms. They belong to the #2092/#2093 session and are not touched here.
- Not run: duplicate and import (expected to taint the same way), and a Note 9 run (the attribution came from the PC).

## Next

Nothing further in #2087 once the PR merges.
