# #1995 copyinv, follow-up (parked English fixes and five label and help strings) stage handoff, 2026-12-13

Branch `claude/copyinv-b2` on origin/main 05c139665 (the PRs for E2 and E3 merged first, with merge commits), one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-b2.md`: MC-11650; the scope ruling MC-11620 is in the E4+E5 PR's file `Agents/mc/copyinv-e45.md`).

## What this PR does
- Applies the maintainer-approved English fixes that the E2 and E3 pages had parked: 8 E2 strings and 3 E3 strings change in `en.ts`, and the seven locales (ko, ja, cn, zh-Hant, de, es, vi) are rewritten against the new English: 77 locale edits.
- Edits five label and help strings that the earlier PRs had left for later passes, in the locales that carried the defect only (8 locale edits, no English change): `SwipeRegenerate` (cn, de, es, vi), `removePunctuationHypa` (cn), `removeIncompleteResponse` (ko), `inlayErrorResponse` (cn), `help.defaultVariables` (es).
- Converts the German help line `replyNotificationsHelp` from du to Sie (1 locale edit), so that it matches the rewritten status line under the same switch. 86 locale edits in all.
- Per-pair record: `docs/workflow/ui-copy-coverage-b2.md` and `ui-copy-coverage-b2-keys.md`. The three earlier pages got one cross-reference line under their Needs review heading.
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`, two tests and the docs. The tests are `src/lang/conversationStrings.test.ts` and `src/lib/Utility/tests/ConversationHistory.svelte.test.ts`: both pinned the old English of the two delete confirmations ("older backup files keep a copy"), so their expected strings follow the approved English. The first literal-fragment scan matched whole sentences and missed the second test; Gate 2 found it. The scan now splits on punctuation and finds no other pinned text. Placeholders, interpolations, CBS tags and line endings are unchanged (deterministic AST replace of the value node; diff check passed). The typed parameter list of every function is unchanged against the E3 head (a signature scan over all eight files found none).

## Decisions taken in this stage
- Three English claims that reviewers had raised (`othersUi.libraryUndoTrashRefused`, `slashConfirmRebuild`, `studioHistoryAlreadyUndone`) were checked against the call site and do not hold, so the English and the mirrored locale texts stay. The page says why for each.
- Gate 2 round 1 (a registered opus-reviewer) returned `[REJECT]` with two substantive findings, both fixed. (1) A pinned test was red (see above). (2) The English the maintainer had approved for `replyNotificationsBlocked` was false: the line shows only while Android allows the app's notifications and the reply channel is off, and tapping the switch opens Android settings, so "Tap the switch to turn them on" promised an outcome the app never produces. The defect claim it was approved from had that case the wrong way round. The maintainer chose a corrected English ("Reply notifications are turned off in Android settings. Tap the switch to open those settings."), and also approved adding "that a context rule has text" to the `utility.hooks.refusal.bad-entry` checklist (a context rule with no text is refused by the same check, and the editor can produce one) and converting the German help line to Sie (a seventh du-to-Sie conversion beyond the six of MC-11620). The two keys were translated again through the same pipeline (9 agents).
- Gate 2 editorial notes taken: the three earlier pages' notes say "some of the pending fixes", the Register edits table now lists only real register changes (the cn and zh-Hant delete confirmations had no pronoun before, so nothing changed there), and the vi `bad-entry` text attaches the length limits to the rule.
- `utility.history.deleteConfirm` and `deleteAllConfirm` are data-loss text, so the independent Gate 2 review of this PR is an opus-reviewer.

## Evidence
- Diff check against the E3 head: 0 problems; signature scan: 0 differences; `git diff --check` clean.
- `localeParity`, `pluralCounts` and the tests that read the changed keys (`src/lang`, `src/lib/Utility`, `src/lib/UI/Home`, `src/ts/process/utility`, the Studio, SettingsShell, Setting Display and Advanced folders, the store2 boot text test and `src/ts/studio/history`): see the PR description for the final numbers. `svelte-check`: see the PR description.
- Nothing is native-speaker or device verified. Subagent token use is stated in the coverage page and the PR description.

## Open items for the maintainer
- Korean: the strings listed under "Korean for maintainer review" in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- Still reported only, not applied: `chatShellLoadFailed` (a caller bug), the German strings that use du inside a du block (`pluginImportModuleBlocked`, `pluginsPage.*`, `studioLoreFolderDeleteConfirm`) and the dead `sidebarUi.modelsFetchError`.
- Classes E6 and E7 are untouched except for the five strings above; ask before starting them.

## Next stage
After the PRs for E2, E3 and this follow-up merge, fold the new coverage links into `docs/workflow/ui-copy-handoff.md` (ask the maintainer first). This stage starts only after the maintainer is asked (MC-3621, MC-3622).
