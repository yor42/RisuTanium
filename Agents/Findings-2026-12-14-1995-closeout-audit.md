# #1995 closeout audit: what the 7-locale copy inventory still does not cover · 2026-12-14

Read-only audit of the merged state of #1995 (Refs only; the issue stays open). Base: `origin/main` `8ca3aeb8b` (2026-12-14). Sources: `docs/workflow/ui-copy-handoff.md`, `ui-copy-coverage.md`, the class pages `ui-copy-coverage-{e45,e2,e3,b2,e6s,e6l,e7}.md` with their `-keys.md` reports, the inventory pages, `ui-copy-coverage-backup-open*.md`, Maintainer-Context (MC-11620, MC-11622, MC-11660, MC-11773) and the current `src/lang/*.ts`. Nothing here is native-speaker or device verified, and no application file was changed.

## Verdict

The E2 to E7 classes are all merged for ko, ja, cn, zh-Hant, de, es and vi (E4/E5 #2013, E2 #2015, E3 #2016, follow-up #2019, E7 #2022, E6L #2025, E6S #2027). By path arithmetic and a mechanical re-flatten, what is **not** covered is small: class E1 (`errors.*`) for de, es and vi, a recorded-judgment gap on 7 paths, and the held Needs review list. Closing #1995 is the maintainer's call; the open items below are what a closing comment would have to name.

## 1. Mechanical coverage check (confidence: high for the counts, medium for the explanation of the residue)

Method: copied `src/lang/*.ts` to a scratch directory outside the tree, rewrote the `./formatByteLimit` import to `.ts`, and flattened each locale with Node 24 type stripping (arrays as `path[i]`, functions once, as in the East Asian inventory). Result: **6,652 paths** per locale, the same in all eight (the handoff recorded 6,649; three paths were added since, which ones was not traced). Then crossed every path with every locale against the per-pair codes in the seven key reports (E6S is a path-by-locale matrix, the others one row per pair).

| Measure (per locale, ko / ja / cn / zh-Hant / de / es / vi) | Count |
|---|---:|
| Paths on a class-page key report (6,652 minus the three rows below) | 6,191 to 6,194 for ko, ja, cn, zh-Hant, 6,184 for de, 6,172 for es, 6,187 for vi |
| Not on a class page, `errors.*` (E1) | 122 in every locale |
| Not on a class page: judged in the main coverage table (A, K, T, R, P or C cell) | 144 to 156 |
| Not on a class page: no main-table cell | 191 to 202 |
| of those, not named as a code span in the backup, open-question, cross-screen or inventory pages | 79 to 88 |

The last row collapses to **16 distinct paths** once names in the main table and the coverage pages' code spans are matched (the nine es/vi memory-name paths below do appear in page prose, but not as a judged pair) (list in section 3). The other roughly 175 are the paths the class pages dropped as "already judged or edited by #1996 to #2019": the page rule, and the main table, the backup, open-question and cross-screen pages name them. That explanation is by the pages' own stated rule; I did not re-derive each path's earlier judgment.

## 2. What is still not covered

| Gap | Size | Evidence | Confidence |
|---|---|---|---|
| **E1 `errors.*` for de, es, vi.** No class page includes `errors.*`. #1998 judged E1 for ko, ja, cn and zh-Hant only. For de/es/vi the #1999 slice screened the whole table for leads (257, 363 and 381 candidates) and reviewed only those; the rest has structural coverage only. | 122 paths × 3 locales = 366 pairs | `ui-copy-coverage-inventory-european.md` "not screened (structural only)"; no `errors.*` row in any `-keys.md` | High |
| **E1 retained cells with no per-key record** for cn and zh-Hant (the #1998 pass was reported PARTIAL and wrote no report); ko and ja carry only a generic KEEP reason. Treated as "read, kept", not call-site verified. | cn 110 + zh-Hant 113 retained pairs | `ui-copy-coverage-inventory-eastasian.md` E1 section | High (as documented) |
| **E6 and E7 remainder.** None in the sense of class: E6 is 5,293 paths in the inventory, E6S judged 4,130 and E6L 988, E7 judged 134 of 142; the 175 and 8 paths left were dropped as already judged. | 175 + 8 paths | class pages' counts; section 1 | Medium: by arithmetic and the pages' rule, not per path |
| **Seven paths with no recorded judgment anywhere in docs/workflow/ui-copy*.md** (section 3). | 7 paths × 7 locales | the flatten against the pages | Medium |
| **The first-pass "unlisted pairs"** the handoff said to review (no recorded context judgment) are the pairs the class passes now cover; the 19 `C` cells (companion edits, no judgment of their own) were dropped by the pages' "A/K/T/R/P/C already judged" rule. | 19 cells | main table counts: A 584, K 378, R 100, T 2, P 1, C 19, `-` 260 | Medium |

Native review: only Korean is maintainer-reviewed (MC-11620); ko, and the six others, are not native-reviewed and no device check was run. The handoff's own "browser and native rendering, long labels, large fonts, TalkBack on device" list is still open for every locale.

## 3. The 16 paths with no per-pair record

Seven in all seven locales: `backupSlashCommandsConfirm`, `cardFileEntryTooLarge`, `chatShellJumpLatestWithNew`, `getFullDatabaseConsent`, `restoreAssetsSkippedTooLarge`, `restoreInlaysTooLarge`, `utility.workspaces.archive.zip64`. Likely explanations from `git log -G` (medium to low): `cardFileEntryTooLarge` and `chatShellJumpLatestWithNew` were edited by #2003 (#2012, decimal MB), and the two `restore*TooLarge` strings by the MB passes #2012/#2018 (not confirmed per string); `backupSlashCommandsConfirm` was last changed by the slash S5 PR on 2026-12-06 and `getFullDatabaseConsent` and `utility.workspaces.archive.zip64` show no change since 2026-12-04, so they were most likely dropped by a rule and never read. These are the concrete candidates for a tail pass.

Nine more are es-only or es and vi only and concern the Hypa/Supa/Super memory product names (`formating.memory`, `hanuraiMemory`, `maxSupaChunkSize`, `resetSupaMemory`, `HypaMemory`, `SuperMemory`, `ToggleHypaMemory`, `ToggleSuperMemory`, `replyNotificationsHelp` for es/vi): likely settled by #2017/#2018 ("product names stay whole in es and vi", MC-11701), not confirmed.

## 4. Held Needs review counts (as written on each class page; a count after the follow-ups is not in the record)

| Page | Needs review pairs | Of which de | Notes |
|---|---:|---:|---|
| E4 and E5 (#2013) | 1 | 0 | es |
| E2 (#2015) | 35 | 5 | ko 8, ja 4, cn 2, zh-Hant 3, es 8, vi 5 |
| E3 (#2016) | 18 | 4 | ko 1, ja 3, cn 2, zh-Hant 2, es 5, vi 1 |
| Follow-up (#2019) | 0 | 0 | settled the approved English fixes, five settings strings and the German reply-notification help |
| E6S (#2027) | 244 on 127 paths | 105 | 16 German pairs are du outside the approved list |
| E6L (#2025) | 81 on 51 paths | 45 | 32 German pairs are du inside whole du blocks |
| E7 (#2022) | 1 | 1 | `help.lorePlus` du, Sie text proposed not applied |
| **Total as written** | **380** | **160** | |

#2019 settled part of the E4/E5, E2 and E3 rows; how many of their 54 pairs remain is not recorded (UNKNOWN). The pages say what stays: `chatShellLoadFailed` (one key serves two screens, needs a split key and a caller fix), the German du blocks (`pluginImportModuleBlocked`, `pluginsPage.*`, `studioLoreFolderDeleteConfirm`) and the dead `sidebarUi.modelsFetchError` (removal belongs to #1048). The E6S page also records a whole-locale term question for the de and vi "task preset" wording. From the open-question pages: `charMetaUnreadable` (plugin import path), `iris.proposalPartial`, `chatShellNumberError`/`chatShellBookmarksHeading`/`chatShellBookmarksFirst` (number formatting is a code question), `help.comfyWorkflow` cn menu label and `chatModulesInfo` mode-specific wording plus a device long-press check.

## 5. German du/Sie outcome

- Count (heuristic word markers per line of `de.ts`, base `54f1d03e6`, repeated on the E2, E3, E4/E5 and follow-up pages): **636 lines with only Sie markers, 93 with only du, 8 with both**. MC-11622 states 625 strings with Sie markers and the same 93 and 8; the 11 difference is not explained in the record (the unit differs: strings versus lines, or the marker list; UNKNOWN). Both are heuristics, not a reading of every string.
- Ruling (MC-11773, MC-11622): keep the majority register (Sie); the count was reported before the change; **6 du strings converted** (`chatShellFlipRefusedDraft`, `backupPresetLocksConfirm`, `iris.assistantCloseDiscardConfirm`, `iris.assistantResetConfirm`, `onboarding.hideUnusedHintStories`, `onboarding.hideUnusedHintTools`) and **10 stay** for a dedicated ticket. A string whose English changed was written in Sie, so `replyNotificationsBlocked` also moved. #1999 had already converted five du strings in Sie flows (`backupTaskParametersConfirm`, `presetExportTaskParametersConfirm`, `rtbRestoreSettingsAtStart`, `iris.assistantIntroTip`, `utility.slash.skillReadFailed`).
- Still du, held: whole du blocks (ChroMemory, slash commands, Studio lore test, module strings, the leave-out sheet, `cardUpdate`), 16 du pairs outside the approved list on the E6S page with proposed Sie text kept in its key report, 32 in the E6L page and `help.lorePlus`. No ticket for them is recorded in this repository (UNKNOWN whether one exists; the pages say "a dedicated ticket").
- Chinese 您/你 was not ruled (MC-11622): `cn.ts` 229 lines with 您 against 112 with 你, `zh-Hant.ts` 241 against 82.

## 6. Documentation gaps found

1. **`ui-copy-handoff.md` is stale.** It still says "E6 and E7 remain" (resume steps and the paragraph after the class table) and its class table has rows for E4/E5, E2, E3 and the follow-up only; E7, E6L and E6S merged after #2020 folded the pages in. Its E1 sentence says E1 was judged in the first full-inventory PR without saying that this was ko, ja, cn and zh-Hant only.
2. **Snapshot counts in the handoff** (6,649 paths, 53,192 structural pairs) differ from the current flatten (6,652 paths); not reconciled.
3. **Main coverage table** (`ui-copy-coverage.md`) is not updated by the class pages (each page says so), so its R and P cells (101 of them) overstate what is open: most were settled by #2009 and the class pages.

## 7. Suggested next steps (for lane A and the maintainer; nothing was started)

1. Decide whether #1995 closes now with this list named, or after a tail pass: E1 de/es/vi (366 pairs), the seven unrecorded paths, and the stale handoff rows.
2. Ask separately for the German du-block ticket and the cn/zh-Hant 您/你 question; neither is decided.
3. Keep the Korean-only native-review rule; record "not native-reviewed" for the other six on any closing comment.
