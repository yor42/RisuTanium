STATUS: IMPLEMENTED; localeParity red until translator adds ko, cn, zh-Hant, vi, de, es, ja

# code-r1 (RapidCBS S2, #2812)

## Files changed (worktree C:/Projects/RisuAI/.claude/worktrees/rcbs2, base 286b3e12a; all CRLF files edited CRLF-preserving)
- src/ts/storage/database.svelte.ts: `rapidCbsEngine?:boolean` + JSDoc after `useExperimental` (no predicate named).
- src/ts/setting/advancedSettingsData.ts: row `adv.exp.rapidCbs` (check, bindKey, `condition: ctx.db.useExperimental === true`, helpKey, showExperimental); no setValue.
- src/ts/setting/advancedShellSettingsData.ts: `plain('adv.exp.rapidCbs')` in adv.experimental after cachePoint.
- src/ts/drive/backuplocal.ts: `delete plain.rapidCbsEngine` with comment after irisEnabled.
- src/lang/en.ts: label and help.rapidCbsEngine, text exactly per dispositions. (en.ts is CRLF in this worktree, not LF; edited CRLF.)
- Tests: new advancedRapidCbsRow.test.ts (T5c, T5d), databaseRapidCbsDefault.test.ts (T5a), settingsExcludesRapidCbs.test.ts (T7a), rtbRapidCbsRoundTrip.test.ts (T7b); appended T6a to exportIrisHistory.svelte.test.ts (header sentence, PageFields widened), T6b to binImportAssistants.svelte.test.ts (asserts stored true before loadBin). No predicate file, no non-English locale, no styles.css edit.

## Tests
`node node_modules/vitest/vitest.mjs run` of the 6 new/extended files + advancedShellSettingsData.test.ts + settingsSearch.test.ts + src/lang + productName: 22 files passed, 2 failed; 450 passed, 14 failed. All 14 failures are the expected missing locale keys: 7 localeParity (ko..ja missing help.rapidCbsEngine, rapidCbsEngine) and 7 locale cases in advancedRapidCbsRow T5d (the 7 non-English locales). Everything else (T5a, T5c, T6a, T6b, T7a, T7b, G1, G2) passes. T5d en case passes.

## pnpm check
NODE_OPTIONS=--max-old-space-size=8192, pnpm check from the worktree: COMPLETED 12995 FILES 0 ERRORS 9 WARNINGS (all existing svelte/tsconfig warnings), exit 0.

## Red-before-green and mutants
Scratch: C:\Users\yor42\AppData\Local\Temp\risu-b715\rcbs2\mutants\base (copy of src + config, node_modules junction removed with rmdir afterward; src re-synced from worktree before each mutant). Never applied in the worktree. M24 removes the delete, which is exactly the unmodified backuplocal.ts for T6a.
| Mutant | Result | Failing assertion |
|---|---|---|
| M6a (prepareDatabase `data.rapidCbsEngine ??= true`) | KILLED | T5a: 3 failures, expected true to be false (hasOwn) |
| M6d (legacy row without condition) | KILLED | T5c: expected undefined to be false |
| M6e (shell row moved into adv.gates) | KILLED | T5c: expected 'adv.gates' to be 'adv.experimental' |
| M24 / unmodified backuplocal (T6a red) | KILLED | T6a: expected true to be false (Object.hasOwn written rapidCbsEngine); 1 failed, 8 passed in file; passes with the delete |
| M25 (key added to SETTINGS_FIELDS with bool rule) | KILLED | T7a: all 3 tests fail (allowlist includes key; records contain key; file field read) |
| M-L en (link removed from English help) | KILLED | T5d en case: help does not contain '](https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md)' |
| M-L ko | not separately run: ko currently lacks the key, so T5d ko already fails; re-check after translator |

## Notes
- T6b is a compatibility guard (passes before and after).
- T7b is a compatibility guard; T7a passes on base and is red only under M25.
- Pre-existing dirty state in the worktree (if any) untouched; see status below.

## git status --short
 M src/lang/en.ts
 M src/ts/drive/backuplocal.ts
 M src/ts/drive/tests/binImportAssistants.svelte.test.ts
 M src/ts/drive/tests/exportIrisHistory.svelte.test.ts
 M src/ts/setting/advancedSettingsData.ts
 M src/ts/setting/advancedShellSettingsData.ts
 M src/ts/storage/database.svelte.ts
?? src/ts/drive/tests/rtb/rtbRapidCbsRoundTrip.test.ts
?? src/ts/drive/tests/rtb/settingsExcludesRapidCbs.test.ts
?? src/ts/setting/advancedRapidCbsRow.test.ts
?? src/ts/storage/tests/databaseRapidCbsDefault.test.ts

## git diff --stat
 src/lang/en.ts                                       |  3 +++
 src/ts/drive/backuplocal.ts                          |  2 ++
 .../drive/tests/binImportAssistants.svelte.test.ts   | 13 +++++++++++++
 src/ts/drive/tests/exportIrisHistory.svelte.test.ts  | 20 +++++++++++++++++++-
 src/ts/setting/advancedSettingsData.ts               |  4 ++++
 src/ts/setting/advancedShellSettingsData.ts          |  1 +
 src/ts/storage/database.svelte.ts                    |  2 ++
 7 files changed, 44 insertions(+), 1 deletion(-)

