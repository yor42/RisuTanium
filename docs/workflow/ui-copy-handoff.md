# Multilingual UI copy handoff · 2026-12-14

Use the [copy workflow](ui-copy.md) for the current rules, including [Korean ownership](ui-copy.md#korean-ownership). Start from [the coverage table](ui-copy-coverage.md). This is a dated local audit of `claude/langaudit` on `8acea431a821f98c8e07869cb43a4aacfd8a8b7b` plus the 17-file working diff. It does not establish a merge, a release or a new ticket. Check the current tree and open work before resuming.

## Resume here

1. Pick a bounded screen or flow under the active ticket. A useful first group is `patternTaskNothingChanged`, `importTaskNothingImported` and `importUndoDone`. Compare what the task card already says with the result after a refusal, a cancellation and a partial undo. Include only reachable cases. Then work through [the other matches](ui-copy-coverage.md#repeated-wording-to-inspect). No phrase is an automatic deletion.
2. Resume steps for what is left are the open items under "What remains before #1995 can close". For a complete inventory (every class E1 to E7 is done, see the class passes below; run it only for a changed source, as a re-check of the open items), flatten the current English table to dotted paths, writing array elements as `path[i]`. Count functions once. Cross each path with each registered UI locale. Review all unlisted pairs and all `-` or `C` cells. Recheck `R` and `P` against the open questions below. Reopen any previously judged pair whose source, translation or screen changed. Resolve missing direct references before rewriting.
3. Give each translator the same English source, the relevant controls and outcome paths, and an explicit subset of locale/key pairs. Keep related buttons, headings, errors, accessibility names and history entries together. Verify the integrated screen and update the coverage record or link its successor. Preserve the snapshot date and separate proposals, retained text, unresolved questions, edits and actual device observations.

## What was covered

The raw modules in [src/lang](../../src/lang) had 5,710 static strings and 939 message functions each. The app uses English as the base and loads seven translations. Check [registration and fallback](../../src/lang/index.ts) and [Intl tags](../../src/ts/intlTag.ts) again if the inventory changes.

| Measure | Count | Interpretation |
|---|---:|---|
| Structural inspection | 53,192 | 6,649 paths × 8 locales, excluding array lengths |
| Context judgments | 1,209 | First pass 393 and error pass 816, with no duplicate pair |
| Original decisions | 652 proposals, 442 retained, 115 open | Codes A, K + T, R + P respectively |
| No formal context judgment | 51,983 | Includes 19 companion edits. Structural coverage alone cannot close these rows. |
| Actual edited pairs | 675 across 140 paths | 652 proposed, 3 previously retained, 1 partially addressed, 19 companion edits |
| Remaining wording leads | 185 keys | Search matches may overlap the rows above. Each needs confirmation. |

The search sampled static text and function results with 0, 1, 2 and 12345 where applicable. It looked for variants of “nothing”, “아무것도”, “何も”, “任何内容”, “任何內容”, “nichts”, “nada” and “không có gì”. Check other patterns too, especially long chains of reasons, repeated warnings, unexplained passive voice and literal translations of setting names.

## Class passes since the snapshot (2026-12-13)

The snapshot above predates the full-inventory passes of #1995. Those judged the keys the first two passes had not, by exposure class (definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md) and the [European inventory](ui-copy-coverage-inventory-european.md)). Each page covers all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi), keeps proposals, retained text and open questions apart, and ends with a Needs review list that was reported and not applied. Only Korean was reviewed by the maintainer; the other six locales are not native-reviewed. Nothing was device verified.

| Class | Page | PR | Paths judged | Edited pairs | Needs review when written |
|---|---|---|---:|---:|---:|
| E4 and E5 (accessibility, tooltips, onboarding) | [coverage](ui-copy-coverage-e45.md), [keys](ui-copy-coverage-e45-keys.md) | #2013 | 71 | 17 | 1 |
| E2 (error and refusal text) | [coverage](ui-copy-coverage-e2.md), [keys](ui-copy-coverage-e2-keys.md) | #2015 | 447 | 394 | 35 |
| E3 (confirmation and destructive-action text) | [coverage](ui-copy-coverage-e3.md), [keys](ui-copy-coverage-e3-keys.md) | #2016 | 443 | 212 | 18 |
| Parked English fixes and five settings strings | [coverage](ui-copy-coverage-b2.md), [keys](ui-copy-coverage-b2-keys.md) | #2019 | 17 | 86 | 0 |
| E7 (help text) | [coverage](ui-copy-coverage-e7.md), [keys](ui-copy-coverage-e7-keys.md) | #2022 | 134 | 205 | 1 |
| E6L (long and function-valued strings) | [coverage](ui-copy-coverage-e6l.md), [keys](ui-copy-coverage-e6l-keys.md) | #2025 | 988 | 537 | 81 pairs on 51 paths |
| E6S (short labels, tooltips, messages) | [coverage](ui-copy-coverage-e6s.md), [keys](ui-copy-coverage-e6s-keys.md) | #2027 | 4,130 | 858 | 244 pairs on 127 paths |
| E1 tail (de, es, vi) and 16 unrecorded paths | [coverage](ui-copy-coverage-e1tail.md) | #2047 | see page | see page | see page |

Copyleft PR 1 (#2047, merged 2026-12-14) is the tail pass of class E1 for de, es and vi plus 16 paths no page had recorded, with the four English edits of MC-11800 and the German Sie standard of MC-11801. Copyleft PR 2 converts the remaining German du strings to Sie (the maintainer approved converting all held du blocks, MC-11622, MC-11773): 191 values in `de.ts`, no key, English or other-locale change. It does not touch three terse node-description labels (`v2SetVarDesc`, `v2SetLorebookActivationDesc`, `v2SetCharAtDesc`, 'Setze ...'), which read as labels. The German du/Sie count by heuristic word markers was 592 lines Sie only, 76 du only and 7 both before that conversion (the audit's earlier 636, 93 and 8 used a marker list that was not recorded).

The last row settles the Needs review items of the three rows above that the maintainer approved: 11 keys whose English had to change first (the 8 + 3 English fixes), five settings strings that belong to classes E6 and E7, and the German help line of the reply-notification switch. Needs review rows of the other pages that the last row does not name stay reported only. They need a behavior or product answer, or a caller fix: `chatShellLoadFailed` (one shared key serves two screens and is wrong for the renderer-chunk confirm, so it needs a split key), the German `du` blocks (`pluginImportModuleBlocked`, `pluginsPage.*`, `studioLoreFolderDeleteConfirm`) and the dead copy `sidebarUi.modelsFetchError` (removal belongs to #1048). Edited pairs on a page are what that PR changed; a pair edited again by a later PR is counted by each page.

Class E1 (`errors.*`) was judged in the first full-inventory PR for ko, ja, cn and zh-Hant only; de, es and vi were judged in the E1 tail PR (#2047). Classes E6 (settings labels and everything else not named above) and E7 (`help.*`) were judged by the three PRs in the table (the `pickedAssetLimit` strings stay with #2003, merged as #2012).

## What remains before #1995 can close

#1995 stays open until the maintainer closes it (MC-3621, MC-3622). What remains:

- Korean: the maintainer reviews the strings listed under "Korean for maintainer review" on the class pages. Korean is the maintainer's.
- Held Needs review pairs (380 as written on the class pages, 160 of them German; most German du pairs are settled by the German register PR): the maintainer chooses which to apply, keep or send to an English or caller fix (`chatShellLoadFailed` needs a split key, `allowPrivateNetworkNative` and `nativePrivateNetworkBlocked`, the Low Level Access keys, `settingsPage.positiveNodeField`, the de and vi "task preset" term).
- Dead keys (no call site): removal belongs to #1048.
- Unverified: no locale other than Korean is native-speaker reviewed (German Sie wording included), and nothing is device verified.
- Chinese 您/你 register was not ruled (MC-11622).

## Open questions from the two passes

Dispositions of the backup, save, restore, store2, theme-pack and cleanup wording leads are in [the backup dispositions](ui-copy-coverage-backup-open.md).

These 17 paths account for 115 open pairs. Use the per-locale cells to determine scope. Preserve uncertainty until the behavior or product decision is settled.

| Key or group | What to verify before changing it |
|---|---|
| `charMetaUnreadable` | [Bulk duplication](../../src/ts/characterBulk.ts) can report successful clones followed by a memo or thumbnail failure. Separate that partial outcome from [single-item editing](../../src/ts/characterMetaNotice.ts). |
| `rtbRestoreDamaged` | Compare early refusal with [withCopiedKept](../../src/ts/drive/rtbRestoreCopy.ts) and [installation](../../src/ts/drive/rtbRestoreInstall.ts). Scope database preservation separately from files that might already have been replaced. |
| `iris.proposalFailed` | [settledCard](../../src/ts/iris/irisSession.svelte.ts) maps an unknown result and a failed apply to one message. Establish which outcomes actually imply a History failure. Preserve the rollback distinction in MC-6968. |
| `iris.proposalPartial`, `iris.proposalPartialStudioOff` | [Read-back failure](../../src/ts/iris/irisApply.ts) can return all attempted fields. Distinguish confirmed partial changes from an unknown result. Check both paths to undo. |
| `updateErrorStorage` | Compare Android `AppUpdateJobs.kt` storage failures with [installErrorMessage](../../src/ts/update.ts). A failed seal can omit the required size. Check the missing-size case before displaying zero. |
| `updateErrorVerification`, `updateErrorWrongSigner` | Check cleanup results in `AppUpdateJobs.kt` and `AppUpdateService.kt` before claiming a download was deleted. Preserve the blocked install, signature distinction and MC-3575 requirements. |
| `errors.hypaV2NoSummaryModel` | Vietnamese AI model terminology was corrected. Check the composed feature and model labels in [OtherBotSettings](../../src/lib/Setting/Pages/OtherBotSettings.svelte) against the [summary request guard](../../src/ts/process/memory/hypav2.ts) in all languages. Preserve the non-transmission fact and the actual navigation path. |
| `chatModulesInfo` | [ModuleChatMenu](../../src/lib/Setting/Pages/Module/ModuleChatMenu.svelte) shares guidance across selection and enablement modes. Verify long press on device and the missing character-specific gesture in cn and es. |
| `staticsDisclaimer` | Verify whether July 2024 itself is included in [exported statistics](../../src/lib/Setting/Pages/Advanced/SettingsExportButtons.svelte). English and German imply different boundaries. |
| `chatShellNumberError`, `chatShellBookmarksHeading`, `chatShellBookmarksFirst` | [JumpSheet](../../src/lib/ChatShell/JumpSheet.svelte) uses numbers formatted with the runtime default. Check mismatched app and device locales against [appIntl](../../src/ts/appIntl.svelte.ts). |
| `help.oaiapikey` (de), `help.urllora` (es), `help.comfyWorkflow` (zh-Hant) | Verify intended external links and menu paths. Inspect the rendered example before treating one fewer occurrence of `{{risu_prompt}}` as a missing runtime token. |

## Cross-screen checks still open

- [First run](../../src/ts/firstRun/firstRunChoices.ts) reduces browser language to its first subtag. The [test](../../src/ts/firstRun/firstRunChoices.test.ts) expects English for zh-TW. Confirm desired Chinese script detection before changing that contract. Compare the two Chinese options in Welcome and Settings.
- Simulate failure to load a translation. Check displayed language, saved choice, document language, date and number formatting and screen reader pronunciation together. Inspect the fixed English progress label in [NexusBootScreen](../../src/lib/Nexus/boot/NexusBootScreen.svelte).
- Review joined fragments such as the HypaMemory toggle, MB versus MiB in [pickedAssetLimit](../../src/ts/storage/pickedAssetLimit.ts), and locale-specific register, including German du/Sie. Verify long labels, large fonts, mixed-direction names, placeholders, Markdown, CBS and TalkBack on device. Browser and native rendering and a native-speaker pass remain unverified.
- Empty arrays produced `undefined` in `assetFilesTooLargeForLimit` and in some translations of `othersUi.editFolderRemoveConfirm`. The inspected file and [folder](../../src/lib/Others/GridCatalog.svelte) callers guard against empty lists. Establish reachability before reporting a UI defect.

## Evidence at handoff

The 17-file application diff had PowerShell `git diff --binary -- src | git hash-object --stdin` output `bcabe9f2c480e81315de85fce4ef13085fb4cc6a` before these documentation edits. The local application pass used Node 24.19.0, TypeScript 5.9.3 and Vitest 4.1.12. It preserved key order, placeholders and CRLF. The 41 changed message functions were sampled at four inputs. The Korean NovelList label test failed before the settings fix and passed afterward. A second static review cleared the shared preset restore and bulk deletion errors.

The final targeted Vitest run passed all 897 tests in 43 files. `pnpm check` passed with 0 errors and 9 warnings outside the changed files after increasing the process heap to 12 GiB. `git diff --check` passed. These are local results for that snapshot. No device check, full CI or release verification is implied.

To reproduce the targeted selection from the repository root with dependencies installed, use the following PowerShell command.

```powershell
$targets = @(
    'src/lang'
    'src/ts/setting/novelBlocks.test.ts'
    'src/lib/Setting/Pages/BotSettings.novelParams.svelte.test.ts'
    'src/lib/Setting/Pages/BotSettings.valueNames.svelte.test.ts'
    'src/lib/Studio/StudioPresetAdvancedForm.novel.svelte.test.ts'
    'src/lib/Others/IrisModal.i18n.svelte.test.ts'
    'src/lib/Studio/StudioHistoryPanel.svelte.test.ts'
    'src/ts/iris/tests/irisSession.svelte.test.ts'
    'src/ts/cardUpdateFlow.test.ts'
    'src/ts/update.android.test.ts'
    'src/ts/update.test.ts'
    'src/ts/chatShell/stopDelete.svelte.test.ts'
    'src/lib/Utility/tests/LibraryPage.svelte.test.ts'
    'src/ts/triggerEffectDisplay.test.ts'
    'src/ts/triggerEffectDisplay.summary.test.ts'
    'src/lib/Studio/StudioTriggerEvents.svelte.test.ts'
    'src/lib/Studio/StudioRestoreSheet.svelte.test.ts'
    'src/ts/storage/presetKeep/tests/view.test.ts'
    'src/ts/drive/tests/rtbExportNativeBusy.test.ts'
    'src/ts/characterBulk.duplicate.svelte.test.ts'
    'src/lib/Setting/botpreset.presetKeep.svelte.test.ts'
    'src/ts/storage/presetKeep/tests/restorePoint.svelte.test.ts'
    'src/ts/storage/presetKeep/tests/deleteFlow.test.ts'
    'src/lib/Studio/StudioScriptsForm.modes.svelte.test.ts'
    'src/ts/drive/tests/settingsRestore'
)
node node_modules/vitest/vitest.mjs run @targets --maxWorkers=3
```
