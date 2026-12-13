# #1995 copyinv, class E3 (confirmation and destructive-action text) stage handoff, 2026-12-13

Branch `claude/copyinv-e3`, judged at origin/main 54f1d03e6 and stacked on `claude/copyinv-e2` (PR for E2 first, merge commit), one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-e3.md`: MC-11640; the scope ruling MC-11620 is in the E4+E5 PR's file `Agents/mc/copyinv-e45.md`).

## What this PR does
- Judges the 443 E3 paths not judged before, in ko, ja, cn, zh-Hant, de, es and vi (3098 pairs): 212 locale edits, 16 maintainer-approved English edits, the rest kept or left for the maintainer. Per-pair record: `docs/workflow/ui-copy-coverage-e3.md` and `ui-copy-coverage-e3-keys.md`.
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts` only. No test pins any of the 16 old English strings. Placeholders, interpolations, CBS tags and line endings are unchanged (deterministic AST replace of the value node; diff check passed). The typed parameter list of every function is unchanged (a signature scan over all eight files found none after the round-2 fix).
- Destructive text: every English string that says a step cannot be undone or is permanent was checked in every locale for the same statement; no locale softened a delete or added a reassurance the English does not give.
- German: three of the six approved du strings are converted in this PR (`backupPresetLocksConfirm`, `iris.assistantCloseDiscardConfirm`, `iris.assistantResetConfirm`); `settingsShellInputSwipeHint` is written in Sie because its English changed. `hypaV3Modal.keepNewestConfirm` keeps du (English unchanged; edited only for the plural).

## Decisions taken in this stage
- Gate 2 round 1 (two partition reviewers, opus-reviewer) rejected the half-applied `utility.hooks.presets.no-deletes.description` edit (ko, cn, zh-Hant: the three preset descriptions are shown together, so changing one breaks the list; the edit is dropped), the German string still in du, and an es agreement defect in `settingsShellModesConfirmBody` (a singular verb after a comma-joined list; now a colon list). Also fixed: cn `utility.toolAudit.deletedWorkspace` now matches its twin, and zh-Hant/cn `utility.toolGrants.revokeAllConfirm` no longer say that each tool asks.
- Gate 2 round 2 (a fresh opus-reviewer) rejected two things, both fixed: the round-1 es fix and the de register edit had dropped the type annotations of two function signatures (es settingsShellModesConfirmBody, de backupPresetLocksConfirm; restored, and a signature scan added to the checks), and es deleteFolder had been put in sentence case while the other folder-menu labels it is shown with stay in Title Case (the edit is dropped). Also: de studioHistoryAlreadyUndone is marked as redone if the English changes; ko connectionsDeleted is now listed under Register edits; the doc wording on punctuation, register counts, the Korean before/after columns and the English-stays cross-note was corrected.
- Delta review (lane A required a fresh independent review of the round-2 fix delta before merge): a registered opus-reviewer returned `[EDITORIAL]`, no substantive defect. It re-ran its own signature scan (955 functions per file, 0 differences, a planted change caught), checked es deleteFolder byte-identical to origin/main, matched the E3 language diff line for line against the round-2 snapshot (only the two signatures and deleteFolder differ), checked the ko.ts conflict resolution, and confirmed the counts. Its four wording nits are fixed.
- Settings labels that entered the class only by key name (`SwipeRegenerate` in cn, de, es, vi; `removePunctuationHypa` in cn; `removeIncompleteResponse` in ko) are not edited; they are listed under Needs review for the settings-label pass with the proposed text. The German `SwipeRegenerate` string currently means pull-to-refresh, which is a real defect worth that pass.
- `utility.history.deleteConfirm` and `deleteAllConfirm` (English presumes an older backup exists) and four more English claims are left for the maintainer; they are listed under Needs review and the English-stays table says so.
- A defect in my merge script that dropped function-valued edits was found and fixed before anything was committed (details in the E4+E5 stage handoff).

## Evidence
- Diff check against the base: 0 problems.
- `localeParity`, `pluralCounts`, the 11 test files that read changed keys and the full unit suite on a scratch checkout with all three classes applied: see the PR description for the final numbers. `svelte-check`: 0 errors, 9 warnings.
- Nothing is native-speaker or device verified. Subagent token use is stated in the coverage page and the PR description.

## Open items for the maintainer
- Korean: the strings listed under "Korean for maintainer review" in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- English claims raised after the approved batch (Needs review): a second English batch needs the maintainer's approval.
- Classes E6 and E7 are untouched except where the maintainer approved an English change; ask before starting them.

## Next stage
After all three PRs merge, fold the new coverage links into `docs/workflow/ui-copy-handoff.md`. This stage starts only after the maintainer is asked (MC-3621, MC-3622).
