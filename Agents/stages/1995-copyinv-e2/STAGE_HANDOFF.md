# #1995 copyinv, class E2 (other error and refusal text) stage handoff, 2026-12-13

Branch `claude/copyinv-e2`, judged at origin/main 54f1d03e6 and rebased onto origin/main 5ef0a8b22, one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-e2.md`: MC-11630; the scope ruling MC-11620 is in the E4+E5 PR's file `Agents/mc/copyinv-e45.md`).

## What this PR does
- Judges the 447 E2 paths not judged before, in ko, ja, cn, zh-Hant, de, es and vi (3107 pairs): 394 locale edits, 49 maintainer-approved English edits, 2678 kept, 35 left for the maintainer (13 paths, listed under Needs review in `docs/workflow/ui-copy-coverage-e2.md`). Per-pair record: that page and `ui-copy-coverage-e2-keys.md`.
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts` and in 13 test files whose assertions pinned the old text of `backupRestoreFailed` ("Restore failed. The file may be corrupted." became "Restore failed.") and `utility.refusalHooksCorrupt`, and the Korean `convertErrorMessage` (spelling 하는 데). The test edits replace the literal only; every matcher and call count is unchanged.
- German: `chatShellFlipRefusedDraft` (one of the six du strings the maintainer approved) is converted; `themePackRefuseNotThisKind` fixes a capitalised pronoun that wrongly read as the user's own manifest. A German string whose English changed is written in Sie (`connectionsKeyWriteFailed` was corrected after Gate 2).

## Decisions taken in this stage
- Eleven hooks and scripts refusal keys had been reported as having no call site. They are live (`text.refusal[result.reason]`, a computed lookup through an alias), so the 77 pairs were judged again: all kept.
- Gate 2 round 1 (two partition reviewers) rejected a set of cn, zh-Hant, ja and de edits and the stale counts in the page. Fixed: ASCII colon in `cardUpdate.undoRefusal.work` and `groupWork` (cn, zh-Hant) brought into line with the other eight strings; cn `undoRefusal.gone` keeps 你 (the 您 change had no same-flow basis); the cn trash term stays 回收站 in three strings (the flow uses it elsewhere; a rename is a terminology pass); cn `inlayErrorResponse` is a settings label (class E6) and is left for that pass; ja `studioLoreProbabilityUnreadable` was a taste-only rewrite and is kept as it was; de `connectionsKeyWriteFailed` now uses Sie. ja `utility.refusalHookBlocked` keeps the corner brackets 「」 (the ja file already quotes names that way); the reviewer called this a nit.
- Gate 2 round 2 (a fresh adversarial reviewer) found no substantive defect; its documentation nits are fixed (final counts, the Method note on the one string with an unreachable call site, the punctuation wording). A signature scan run afterwards for all PRs found that two English function strings (`utility.servers.secretUnavailable`, `utility.library.skills.configUnreadable`) had lost their type annotations in the edit; both are restored, and the typed parameter list of every function is now checked as part of the diff check.
- Delta review (lane A asked for it; a fresh registered opus-reviewer, `[EDITORIAL]`, no substantive defect) covered this branch's changes made after the round-2 snapshot: the two restored English signatures, the `HypaV3Modal.rerollConvert` literal and the regenerated docs. Its four wording nits (the test-file count here, the branch base in this file, the German figure in the Register edits intro, the stale "no third review" line in the E3 PR) are fixed.
- A defect in my merge script that dropped function-valued edits was found and fixed before anything was committed (details in the E4+E5 stage handoff).

## Evidence
- Diff check against the base (only intended pairs changed, token and arity parity, sample calls of changed functions): 0 problems.
- `localeParity` and `pluralCounts`, the 13 changed test files and the full unit suite on a scratch checkout with all three classes applied: see the PR description for the final numbers. `svelte-check`: see the PR description.
- Subagent token use is measured and stated in the coverage page. Nothing is native-speaker or device verified.

## Open items for the maintainer
- Korean: the strings listed under "Korean for maintainer review" in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- English claims raised after the approved batch (the Needs review table): the strings whose English must change first are not changed; a second English batch needs the maintainer's approval.
- Classes E6 and E7 are untouched; ask before starting them.

## Next stage
E3 is a separate PR (`claude/copyinv-e3`). After all three merge, fold the new coverage links into `docs/workflow/ui-copy-handoff.md`. This stage starts only after the maintainer is asked (MC-3621, MC-3622).
