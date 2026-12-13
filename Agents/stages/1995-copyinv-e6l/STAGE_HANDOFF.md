# #1995 copyinv, E6L (long text) stage handoff, 2026-12-13

Branch `claude/copyinv-e6l` on origin/main c17506905 (language files identical to cb99ead59), one PR, `Refs #1995` (issue stays open). MC block 11620..11699 (`Agents/mc/copyinv-e6l.md`: MC-11680).

## What this PR does
- Judges the 986 paths (6,861 pairs, class E6L: function-valued or six or more words) that no earlier pass had judged, for ko, ja, cn, zh-Hant, de, es and vi, plus two E6S paths (6 pairs) that Gate 2 sent here.
- Applies 44 maintainer-approved English changes in `en.ts` and 537 locale edits (301 of them follow the new English), plus the two tests that pinned old English (`reportFailure.test.ts`, `characters.importChat.test.ts`).
- Per-pair record: `docs/workflow/ui-copy-coverage-e6l.md` (with the exact final English) and `ui-copy-coverage-e6l-keys.md`.
- Edits are in `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`, the two tests and the docs.

## Decisions taken in this stage
- `alerts.translationJsonDownloaded` English stays (maintainer). `settingsShellPersonaBoundNone` (class E6S) is changed here together with its `...Active` sibling and is out of the E6S pass.
- 81 pairs on 51 paths are Needs review, none applied: 32 German du-block pairs (including `presetTrashInList`, whose impersonal text is proposed) and 49 pairs on 21 paths that wait on an English or caller decision. `setup.igpPrompt` has no call site.
- 23 function signatures that the translators returned untyped were restored from the base; the signature scan reports 0 differences.
- Gate 2: round 1 four fresh opus-reviewer dispatches (A REJECT, B1 EDITORIAL, B2 REJECT, C REJECT), every finding fixed or recorded; round 2 two fresh dispatches (A EDITORIAL, B APPROVE), the four editorial findings fixed; no reviewer claims native or device verification

## Evidence
- Diff check against the base: 0 problems; signature scan 0 differences; `git diff --check` clean; the 537 edited pairs equal the real diff of the locale values; 44 English strings changed.
- Tests and type check: svelte-check 0 errors and 9 warnings (the same 9 as the base); vitest over src/lang (17 files) plus 41 test files that name the changed texts, including characters.importChat and reportFailure: 58 files, 1691 tests passed; the StudioScriptsForm tests: 19 files, 467 tests passed
- Nothing is native-speaker or device verified. Subagent token use is stated in the coverage page and the PR description.

## Open items for the maintainer
- Korean: the strings listed under "Korean for maintainer review" in the coverage page.
- Six locales are recorded not native-reviewed; no merge waits for that.
- The 81 Needs review pairs, in particular the English or caller decisions (`studioHistoryNone`, `store2Boot.recoveryPickTitle`, `studioTgKeyLocked`, `connectionsKeyLocal`).

## Carry-forward to class E6S
- Leave out: `settingsShellPersonaBoundNone` (all locales) and the 6 pairs of `studioScriptsImportAskTitle` and `studioScriptsLowLevelOff` in ko, ja and zh-Hant (edited here).
- Judge, because this PR changed a sibling: vi `homePersonaChipUnnamed`, `homePersonaChipHint`, `homePersonaChipGo` (still "nhân cách" next to `homePersonaChip` "Persona"); vi `chatShellLoreUsedList` (aria-label of the control whose visible text now says "Lorebook"); `allowPrivateNetworkNative` in ja, cn, es and vi (still "private network" next to the NotSaved and Help strings that say local network) and in zh-Hant (label and NotSaved 私有網路, Help 本機網路).
- Pre-existing leads from Gate 2 round 2, unchanged here: `studioScriptsLowLevelChange` names the Advanced section ja "高度で変更" and vi "Đổi trong Trình độ cao" (the section label is ja 詳細設定, vi Nâng cao); es `studioZipImported` "Se añadieron 1 del ZIP, 1 omitidos" (number agreement, as fixed in `studioZipExported`); de `studioScriptsImportAskBody` is a du string.
- Task preset term in de and vi (`compactNeedsPreset`, `settingsShellDataKindTaskPresets`): a whole-locale decision, not a one-key edit.

## Next stage
Class E6S (short labels, 4,129 paths after this PR) follows in its own PR. This stage starts only after the maintainer is asked (MC-3621, MC-3622).
