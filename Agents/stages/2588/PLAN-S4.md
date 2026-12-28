STATUS: PLAN READY

# #3097 plan, revision 2: the sync folder becomes visible on phones (base 326003117)

## Changed since r1
- **Warning (MC-17522):** the ruled text, word for word, in three keys. "Tested with MEGA." (MC-17525) is a key of its own at the end of the first point. It is built in from the start; the PR is not merged before the MEGA run has passed.
- **New-folder form (MC-17523):** one new line, phones only.
- **Card line (MC-17524):** two keys. "Don't lock the screen ..." is on every card of a Sync or Check. "Other pages of this app are fine." is only on a card that opens with the button "Keep going in the background".
- **Screen hold (grill A5):** as in r1. A question inside a run keeps the screen on: known limitation.
- **Wi-Fi:** settled. One lease may open several windows, and inside a window Wi-Fi may be switched off and on. The half-arrived states use that switch.
- **Counts checked again with a second script:** 118 changed texts are right. New keys are now 8 (r1: 5). Corrected: outside the kept keys the translations have 99 to 119 strings with their word for "PC" (r1 gave the total, 105 to 127).
- **Also found:** the Tasks list on Home shows a card's line for a Sync in the background; only the toast leaves it out.
- Tests: T3, T7, T8, T9 changed, T17 new. Mutants M7 changed, M15 to M19 new. Rows A1, S1, L1, M2, M3, M5 changed.

Nothing was run except two text scripts in scratch. Paths are relative to the worktree. Labels: REOPENED = read in the source for r2. REOPENED IN r1 = read for r1 by its designer, not again for r2. INHERITED = from the packet, the handoff or an earlier report. INFERRED = concluded, not observed.

## Summary
- **Packet facts corrected.** Korean does not use another word: `ko.ts` has "PC" on 127 lines of `syncFolder`, like the others. So all 7 translations need the full pass (about 120 strings each), not 6.
- **Mechanism:** no switch, no new setting, no Rust, no format change. The row works on Android. "Choose a folder" first shows one warning, then the folder picker. Until a folder is chosen, nothing syncs: that is "off by default".
- **Screen:** every card of a Sync or Check gets a line under its title, on phones only. It says what to avoid; where the card has the background button, it also says that other pages of the app are fine. The screen stays on for the whole run, by the hold a restore already uses (one condition in `beginBusy`).
- **Wording:** 118 English strings change, 8 keep "PC" (one string is in both lists), 8 are new.
- **Formats:** record and permission row stay as they are. The last look at them closes only after the device rows.
- **One PR, 3 stages.** Code about 70 lines, the rest is texts and tests. Device rows run on the build of stages 1 and 2, while stage 3 (translations) is written.
- **The maintainer is needed for one appointment:** about 25 minutes of presses, plus 3 minutes at its end.
- **No open question now.** One comes only if the MEGA run does not pass.

## Requirements and scope
In: the row on Android, the one warning, the line on the new-folder form, wording in 8 languages, the line about the screen, the screen hold, runs with MEGA, a large library, and Android 11 or later.
Out: overlap with a workspace folder (#3110); any change to the engine, to the folder format or to what phones may delete.

### The 8 handoff points
| # | Point | Answer |
|---|---|---|
| 1 | Last look at the formats | **Do.** Checked here against the source; both stay (see "Last look"). Closed after rows A1 and M1 to M5 |
| 2 | The page's gate | **Do.** `works` becomes "desktop or Android". The warning comes before the picker |
| 3 | Wording | **Do.** Table at the end |
| 4 | Real sync app | **Do.** Rows M1 to M5, before the PR is merged |
| 5 | Screen off | **Do both:** the line and the hold |
| 6 | Smart Switch | **Leave out**, known limitation. If it copied the no-backup folder, two phones would share a tag. The tag only names unfinished files, so uploads could fail, but no saved data is lost (`S3-advisor.md`, I1). A later repair needs no format change. A test between two Android 10 phones proves little (same source) |
| 7 | Test for R10 | **Drop.** This PR changes no Rust. R10 concerns only a permission row that could not be removed, and the reviewer did not require the test |
| 8 | Android's permission page, a real memory card | **Leave out.** Both end as a folder the app cannot open, which row N6 of #3107 passed. That Android behaves this way for a removed card is INFERRED: known limitation |

## Approach and stages

### The gate (off by default)
- `DataSyncFolderRow.svelte`: `works = desktop || isAndroidTransport()`. The measurement flag and its comment go. "Clean up" and "Save the list of deletes" stay hidden on phones (`{#if desktop}`), as now.
- Both places that show the row (Data page, old "Backup & Files" page) use this one component, so both change together.
- **Choosing a folder is the opt-in.** A separate switch would be a second yes to the same thing, and a stored one would need a database field or a new record member. "Forget this folder" is the way to switch it off.
- A page from the Node server in a browser still shows the disabled row with its reason. The reason text changes, because "desktop app only" is no longer true.
- Search keywords of the row: add `phone`, `device`, `android`.

### The one warning
- **Where:** `Press.toSync` in `flow.svelte.ts`, directly before `pickFolder()`, when the page runs on Android and `status.state === 'none'`. So nothing is chosen, written or uploaded before it. It comes for both ways in ("Choose a folder", and a message that leads to choosing).
- **Not again** when a folder is already bound: choosing the same folder after lost access, "Choose another folder", or an unreadable record. After "Forget this folder" it comes again. A canceled picker leaves the state at `none`, so the next press shows it again.
- **How:** the existing prompt screen (`openScreen({ kind: 'low-space', prompt, behind: null })`, drawn by `SyncQuestionDialog.svelte`). It has Cancel with the focus, Back and Escape as Cancel, and shows all lines. No new screen kind and no component change; only the comment in `hostState.svelte.ts` that lists its uses.
- **Text** (`phonePrompt()` in `texts.ts`; not a danger button). The three points are the ruling's, word for word (MC-17522):

| Paragraph | Key | Text |
|---|---|---|
| Title | `phone.title` | Before you choose a folder |
| 1 | `phone.app` | Use a sync app that keeps a real folder on this device and syncs it both ways. |
| 1, right behind it | `phone.tested` | Tested with MEGA. |
| 2 | `phone.wait` | Let it finish before you choose the folder, and before and after each Sync. Choosing too early can stop sync on all devices. Syncing too early can make you choose whose data to keep, and the rest is lost. |
| 3 | `phone.oldFiles` | This device never removes old sync data. A PC does. Without one, the folder keeps growing. |
| Buttons | none new | `language.cancel`, and the existing `chooseFolder` ("Choose a folder") |

- `phone.app` and `phone.tested` are joined with the existing `joinSentences`, so each language joins them its own way. The title is not part of the ruling; it is this plan's text.
- Why the second point names the first choice: an empty folder that MEGA has not filled yet looks new (`folderContent`, state `fresh`). The app then offers "Set up the sync folder" instead of "Join". Setting it up makes a second folder identity, and all devices stop with "set up more than once". The form says so again, see below.

**"Tested with MEGA." before there is a result (MC-17525)**
- It is in the code and in all 8 languages from stage 1 and 3 on. So the device rows run on the code that ships, and a pass on a free account changes nothing.
- It is not true before the run. Therefore the builds with it stay on our test devices. The PR may be open as a draft, but **it is marked ready, and lane A gets its message, only after M1 to M5 have passed.** The PR body and the handoff say so.
- Its own key keeps every other outcome to one small text in 8 languages. The ruled three points are not touched.

| Result of the run | `phone.tested` | Then |
|---|---|---|
| Pass, free account | Stays "Tested with MEGA." | Ready to merge |
| Pass, paid account | "Tested with MEGA on a paid plan." The ruling asks for this if a paid plan is needed. On an account that is already paid we cannot tell, so the text says what we know (derived) | Text only; the rows stay valid |
| Fail, no two-way link, or inconclusive | Not shipped | No merge; the maintainer question under "Maintainer questions" |

### The line on the new-folder form (MC-17523)
- New key `phone.alreadySyncing`: **"Already syncing on another device? Cancel and let your sync app finish first."**
- **Where:** `SyncSetupDialog.svelte`, only for `mode === 'new'` and only on Android. It is the last line of the description block above the fields, in the place where a join has its hint. So a screen reader reads it with the dialog's description.
- It is a line, not a block. "Set up" works as before. Not on the forms for joining, for the name or for renaming. PC screens stay as they are.
- After Cancel the folder stays chosen. The next press ("Finish set-up") looks into the folder again and offers "Join" once it is filled.

### The line about the screen
- Two new keys (MC-17524), joined with `joinSentences`:
  - `phone.keepOpen`: **"Don't lock the screen or switch to another app until this finishes."**
  - `phone.otherPages`: **"Other pages of this app are fine."**
- **Rule:** the first sentence is on every card of a Sync or Check. The second is only on a card that offers "Keep going in the background", because only there can a person reach the other pages. That is the ruling's own reason ("Fits the button on the same card").
- **How:** the card's existing `subtitle`, as a restore does. `CardFace` says whether a face has the line (`syncFace` and `checkFace` yes, `waitFace` no). `openCard` already decides whether it passes `background: true`; the same one value also decides about the second sentence. A small helper in `texts.ts` makes the line on Android and answers `undefined` elsewhere. No change to the shared card components.

| Card | Opened as | "Don't lock ..." | "Other pages ..." |
|---|---|---|---|
| Sync: saving, checking | `initial` | yes | no |
| Set-up of a new folder (same face, some seconds) | `initial` | yes | no |
| Upload | `open` | yes | yes |
| Take-over screen `SyncPullScreen.svelte` (its own controller, covers the page) | - | yes, set there | no |
| Check and repair | `open` | yes | yes |
| Change password (seconds), clean-up (PC only): `waitFace` | `locked` | no | no |

**A card that changes its kind while it runs**

| Change | What happens to the card | Line |
|---|---|---|
| Checking to upload (`initial` to `open`) | A new card opens | The second sentence appears together with the button |
| Upload to "Finishing" (`open` to `locked`) | The same card; only Cancel goes, the background button stays | Unchanged, still true |
| Check to repair (`open` to `repairing`) | The same card; the button stays | Unchanged, still true |
| A question inside the run | The card closes and opens again as the kind it had | Follows the button by the same rule |
| Write-back of a half-written store after an upload (`store`) | The same card loses its button | The second sentence stays until the run ends. **Known limitation:** needs a store left over from an interrupted take-over, is short, and harms nothing |

- **Card in the background:** the toast shows step and amount, not the line. The Tasks list on Home shows it under the title (`HomeTasks.svelte`), where both sentences are true. No change.
- **A finished card opened from its toast** still shows the line above its result, as every card keeps its subtitle. "Until this finishes" is over then. Known limitation.

### The screen hold
- `beginBusy` in `busyActions.ts`: the condition `kind === 'backupLoad'` for `holdKeepScreenOn()` becomes `backupLoad` or `sync`. The tone and the 24-hour token stay with `backupLoad` alone.
- **Which runs:** everything under `withBusy('sync', ...)`: Sync, upload, take-over, Check (REOPENED by search: `syncRun`, `syncPush`, `syncPull`, `syncCheck`, `syncClean`). Nested entries only count up. Off Android the call does nothing.
- **While a question waits:**

| Question | Screen |
|---|---|
| Asked inside a run (space, unsaved changes, keys that can't be read, items left out) | **Stays on.** The run is still open. Releasing it would need a second mechanism, and the person could miss the question. Known limitation (grill A5) |
| The 16 "whose data" questions, the password, the result, "Restart now" | May turn off. The run has ended before they appear |

- **Card in the background:** the hold stays, since the upload stands still with the screen off either way (row N8 of #3107).
- **App not in front, or the power button:** the hold is a window flag, so it only works while the app is visible (INFERRED from Android's rules for `FLAG_KEEP_SCREEN_ON`). That is why the line is still needed, and why it names locking the phone and other apps, not "keep the screen on".
- One comment in `MainActivity.kt` says the flag is for "a restore"; it gets "or a Sync". No Kotlin code changes.

## Last look at the record and the permission row (MC-350)
Read again at the base: `record.rs`, `store.rs` and `pick_sync` in `authority.rs` (REOPENED IN r1). No release build before this PR can write them on a phone, so this is the last free moment.

| What | Costly later? | Stays? |
|---|---|---|
| Place: no-backup folder | Yes: a move needs a migration, and a wrong place would let the device tag travel | Yes |
| `root` has exactly 4 members, record exactly 4 (`decode_root`, `decode_v1`) | Yes: a new member there makes older builds call the record damaged. It needs `v:2` and a forward migration | Yes. An older build never meets newer bytes in place (no downgrade on Android; `S3-advisor.md`) |
| `canon` = `saf:<32 hex>`, the key of the permission row | Yes: another meaning means lost access for everyone | Yes. A moved folder gets a new key and binds again without "Forget" |
| `folders.<id>` is any object, unknown members kept | No: this is the open place for later data per folder | Yes |
| `deviceTag`, 8 characters | No: a new tag can be given at any pick | Yes |
| Row: `use: "sync"`, authority, tree id up to 4,096 bytes, strict members | A new member would be costly; a new `use` is not | Yes. The row already has room for another storage provider and for several folders |

**Can still change this answer:** a picked tree that is not `<volume>:<path>`, or a need for data per root, seen in A1 or M1 to M5. Then the change is made before the merge, as a Rust stage of its own with its own review. After the rows the session writes "closed" into the handoff.

## Wording rules
1. The app's own machine is **"this device"**. Others are "another device", "the other device", "other devices", "your devices", "every device". This holds on PCs too (MC-17521).
2. **"PC" stays only for what only a PC does:** removing old files (automatic after an upload, or "Clean up"). There "this PC" is the machine doing it. *Other* machines in those texts become devices, because a phone may still need a file or be able to read it.
3. **"Phone" is not used** in these texts: a tablet runs the same app.
4. Only the nouns change, with two exceptions that would be untrue or against rule 3: `folder.desktopOnly` and `folder.pickPlace`. Keys, arguments and plural logic stay, also `everyPc` and `otherPcTakes`.
5. Translations use the word that each language already has for `lostKeysTitle` and `leftOutUnits` (이 기기, 此设备, 此裝置, このデバイス, dieses Gerät, este dispositivo, thiết bị này). Gender, case and particles change with it.

**Strings that keep "PC"** (all but the last are shown on a PC only: on a phone the cleaning answers `phone`, which shows nothing, and "Clean up" is hidden)

| Key | Why |
|---|---|
| `sweep.appUpdate`, `sweep.ownGap`, `sweep.unreadable` | The line after a PC's upload about old files |
| `clean.absence`, `clean.record`, `clean.unreadable`, `clean.otherVersion` | Why this PC cannot clean up |
| `clean.willMove` | Keeps "this PC"; "Another PC might" becomes "Another device might" |
| `phone.oldFiles` (new) | Says that a PC does it (ruled text) |

**Outside `language.syncFolder`** (all of `en.ts` searched for "PC" and for "sync folder"): no text has to change.
- `settingsShellDataSyncFolder`, `folderRefusedSyncFolder` and `flaggedSync` (the start question of MC-17343) name no PC; the last one already says "other devices".
- "PC" in the module presets, the MCP programs and `folderRefusedThisPc` is about other features and stays.

**Tests with the old words as literals**

| File | What |
|---|---|
| `syncFolder/tests/texts.test.ts` | by far the most (179 lines with "PC", many of them the made-up device name "Test PC", which stays) |
| `syncFolder/tests/loss.test.ts` | the sentences `since`, `all`, `replaces`, `BACK`, `OLDER` and the rows built on them |
| `syncFolder/tests/screens.test.ts` | "This PC now has ..." and "free disk space on this PC" |
| `syncFolder/tests/flow.svelte.test.ts` | low space "on this PC" |
| no change of words | `SyncDialogs.svelte.test.ts` (gets T17) and `SyncHost.svelte.test.ts` use their own sample texts; `src/ts/drive/sync/tests` has the words only in test names and made-up data |

**Trap:** `texts.test.ts` asserts `not.toMatch(/Not uploaded|stays? on this PC/)`. After the rewording it would pass whatever is shown. It must become `on this device`. It is the only negative assertion with the old words (searched).

## Expected files
One coder per stage; each stage passes its own tests.

| Stage | Files | Lines (estimate) |
|---|---|---|
| 1 Phone behaviour | `src/lib/SettingsShell/data/DataSyncFolderRow.svelte`, `src/ts/syncFolder/flow.svelte.ts`, `texts.ts`, `hostState.svelte.ts` (comment), `src/lib/SyncFolder/SyncPullScreen.svelte`, `src/lib/SyncFolder/SyncSetupDialog.svelte`, `src/ts/process/memory/busyActions.ts`, `MainActivity.kt` (comment), `src/ts/setting/dataShellSettingsData.ts` (keywords), `src/lang/en.ts` (8 new keys). Tests: `DataSyncFolderRow.svelte.test.ts`, new `src/ts/syncFolder/tests/phonePress.svelte.test.ts` (T3 to T7), `upkeep.svelte.test.ts` (T8), `SyncHost.svelte.test.ts`, `SyncDialogs.svelte.test.ts`, new `busyActions.screenHold.test.ts`, header of `shown.test.ts` | 70 code, 280 tests |
| 2 English wording | `src/lang/en.ts`, the 4 test files above, new `src/ts/syncFolder/tests/deviceWords.test.ts` (English half) | 118 texts, 200 tests |
| 3 Translations (translator) | `cn`, `de`, `es`, `ja`, `ko`, `vi`, `zh-Hant`; the locale half of `deviceWords.test.ts` | 118 changed and 8 new texts per language; a few more where a language says "PC" and English does not (Korean 4) |

`localeParity.test.ts` is red between stage 1 and stage 3; the PR opens after stage 3, as a draft while the MEGA rows have no pass.

**One PR.** A split (wording first, gate later) would merge the shared language files earlier, but costs a second issue and a second Gate 2. The order does the same job: translations come last, right before the PR. **If the appointment cannot be had within a few days, split then:** the 118 texts, the card line (2 keys) and the hold as one PR, which shows phones nothing new; the gate, its warning (5 keys) and the form line (1 key) as the second. "Tested with MEGA." is then in the second.

**What the device rows prove:** they run on stages 1 and 2. If only translations, tests, comments and the text of `phone.tested` change afterwards, the rows stay valid, and the PR says so with both commit ids. Any other change repeats the rows it touches.

## Invariants and compatibility
1. The folder format, the engine and all Rust code are unchanged. PCs and phones read the same folder.
2. On a PC only words change. Same screens, same order, no warning before the picker, no new line on the form or the cards, no hold.
3. Phones still delete no packs and no old syncs (MC-17280).
4. Nothing is chosen, written or uploaded on a phone before the warning is accepted.
5. No data the user has saved is read or written differently. `.bin` and `.rtb` are not touched.
6. Only a press by the person starts a Sync. No imported content reaches it (`callers.test.ts` stays as it is).

## Acceptance scenarios
| # | Scenario | Expected | Proof |
|---|---|---|---|
| AC1 | Ordinary release build on Android, no folder | Row enabled, "Choose a folder" | T1, A1 |
| AC2 | Press it | The ruled warning with "Tested with MEGA.". Cancel: nothing happened. Go on: the picker, then the form | T3, T4, A1 |
| AC2b | The form for a new folder on a phone | The line "Already syncing on another device? ...". Not on a join, and not on a PC | T17, A1 |
| AC3 | Folder already bound, or on a PC | No warning | T5, T6 |
| AC4 | A Sync, a take-over or a Check on a phone | "Don't lock the screen ..." under the title; "Other pages of this app are fine." only where the background button is; none on a PC and none for a password change | T7 to T9, S1, L1 |
| AC5 | A Sync longer than the screen time-out | Screen stays on, also with the card in the background; may turn off afterwards | T10 to T12, S1 |
| AC6 | Node server page in a browser | Disabled row, true reason | T2 |
| AC7 | Every text in 8 languages | "Device" by the rules above, no lost warning or count | T13 to T16, copy review |
| AC8 | MEGA has brought only half of a sync | A text says so, or nothing new is seen yet. Nothing of either device is replaced by half data | M2, M3 |
| AC9 | A PC deletes files and MEGA carries it | The phone syncs on without loss; deleted files do not come back | M4, M5 |
| AC10 | Large library on a Note 9 | Upload and take-over finish, the app is not ended | L1 |

## Required tests
Pre-fix base is 326003117. New texts are written as English literals in T3, T7, T8, T9 and T17, so on the base they fail because the text is not on the screen and not because a key is missing. All reproducers are **DESIGNED, NOT DEMONSTRATED**: the session runs each on the base and keeps the output.

| Id | Scenario | Class | Expected failure on the base | Fixture |
|---|---|---|---|---|
| T1 | On Android without the measurement flag the row is enabled, reads the status and a press starts the flow (replaces T23) | reproducer | `aria-disabled` is `true`, 0 status reads | row test's mocks, `VITE_RISU_MEASURE` unset |
| T2 | Neither desktop nor Android: disabled, with the reason | guard | passes before | same |
| T3 | Phone, state `none`: the warning is on screen while the calls are still empty. Its three paragraphs equal the ruled text, in order, the first one with "Tested with MEGA." at its end. Cancel ends with no `pick`, no `initBegin` | reproducer | no such screen; `pick` is called at once | rig of `setup.svelte.test.ts`, transport mocked as Android |
| T4 | Phone, accepted: calls in the order `pick`, `initBegin`; the form follows | reproducer | first screen is not the warning | same |
| T5 | Phone, folder bound (choose again) and state `unreadable`: no warning, `pick` directly | guard | passes before | same |
| T6 | PC, state `none`: no warning. Existing set-up tests also cover it | guard | passes before | transport as desktop |
| T7 | Phone Sync, at saving, checking, uploading and finishing, and on the card that returns after an in-run question (once from `initial`, once from the upload): the first sentence is always there, the second exactly when `view.background` is `true` | reproducer | subtitle is `undefined` | scripted run of `flow.svelte.test.ts` |
| T8 | Phone Check has both sentences, also while repairing; password change has none; on a PC none has any | reproducer (Check), guard (rest) | subtitle is `undefined` | rig of `upkeep.svelte.test.ts` |
| T9 | Take-over screen: on Android the first sentence and not the second, on a PC none | reproducer, guard | no subtitle element | `SyncHost.svelte.test.ts` |
| T10 | `beginBusy('sync')` takes one hold; `end()` gives it back once, also when the work throws | reproducer | 0 holds | mock of `keepScreenOn`, as in the tone test |
| T11 | Nested `sync` entries: released only after the outer one ends | reproducer | host gets no `true` | real `keepScreenOn` with the fake host of its own test |
| T12 | Every other kind takes no hold; `sync` gets no tone and keeps the 2-hour token | guard | passes before | same |
| T13 | English: no "PC" in `syncFolder` outside the 9 listed keys | reproducer | 115 keys reported | reads the source text through the TypeScript parser, as `callers.test.ts` does |
| T14 | The 7 others: none of their words for "PC" (PC, 电脑, 電腦, máy tính) outside the same keys. Vietnamese `desktopOnly` may say "máy tính", as part of "desktop app" | reproducer | 99 to 119 keys reported (ko 119, ja 117, cn and zh-Hant 116, de and es 115, vi 99) | same |
| T15 | The literals of the 4 files say "device"; the negative pattern is corrected | guard, rewritten | old texts fail the new literals | existing |
| T16 | `localeParity.test.ts`, `pluralCounts.test.ts`, `src/lang` | guard | pass before | existing |
| T17 | Phone, form for a new folder: the line is in the dialog's description, and "Set up" still answers. Not on `join`, `name` and `rename`; not on a PC in any mode | reproducer (new, phone), guard (rest) | the description has no such text | `SyncDialogs.svelte.test.ts`, transport mocked |

Unchanged and green as proof for PCs: `src/ts/drive/sync/tests`, `callers.test.ts`, `setup.svelte.test.ts`, and the existing tests of `upkeep.svelte.test.ts` (T8 is added to it). Rust tests are not needed, no Rust file changes.

## Mutants to kill
| Mutant | Must fail |
|---|---|
| M1 the flag condition is put back | T1 |
| M2 `works` is always true | T2 |
| M3 the warning comes after the picker | T3 |
| M4 Cancel on the warning goes on to the picker | T3 |
| M5 the warning ignores the platform | T6 |
| M6 the warning ignores the state | T5 |
| M7 the first sentence is missing in `syncFace` / in `checkFace` / on the take-over screen (3 mutants) | T7 / T8 / T9 |
| M8 the line ignores the platform | T8, T9 |
| M9 the line is also on `waitFace` | T8 |
| M10 `sync` takes no hold / every kind takes one | T10 / T12 |
| M11 the hold is not given back on a throw | T10 |
| M12 `sync` also gets the restore's long token | T12 |
| M13 one string goes back to "this PC", in English and in Korean | T13, T14 |
| M14 `result.notUploaded` is shown where it must not be | the corrected pattern in T15 |
| M15 the second sentence is on every card of a Sync / also on the take-over screen (2 mutants) | T7 / T9 |
| M16 the second sentence is on no card | T7, T8 |
| M17 the form line ignores the platform | T17 |
| M18 the form line is also on a join | T17 |
| M19 the warning leaves out `phone.tested`, or swaps points 2 and 3 (2 mutants) | T3 |

## Device rows
**Rules for all:** made-up data and keys only; folders `adbg-synth-*`; every adb call through `adbg.mjs`, under a lease; Wi-Fi state read at start and end; at most one diagnostic retry. Every row ends as pass, fail or inconclusive.

**Builds**

| Build | How | Rows |
|---|---|---|
| R | Ordinary release, `-Target x86_64`, no measurement flag | A1. The only proof that the row opens in a normal build |
| M | Release with `-Measure -MeasureFeature`, arm64, signed and installed on our Note 9 only | S1, L1, M1 to M5. Its picker starts in `RisuSafSelftest`, so the guard can press it |
| P | PC build of the same commit with an identifier of its own, new profile, as P3-1 of #410 | M1 to M5 |

| Row | What | Data ceiling | Time limit | Pass | Exit otherwise |
|---|---|---|---|---|---|
| **A1** Android 11 or later | Emulator, build R. Row enabled; warning, Cancel; again, accept; make and pick a folder; read the form; set up; Sync; restart the app; Sync | 50 MB | 30 min | No picker before the warning; the warning and the form line read as ruled and fit the screen; first Sync uploads; second says "Up to date."; no "Clean up" | A folder the app refuses: note its form and stop. That is the case for "Last look" |
| **S1** Screen hold | Note 9, on battery, screen time-out set to 30 s. (a) No Sync: the screen turns off. (b) A Sync of at least 5 minutes, untouched; after 2 minutes send the card to the background. (c) After the end wait 1 minute | L1's data | 30 min | (a) off; (b) awake to the end while the folder grows; the card had only the first sentence before the upload and both during it; (c) off. Time-out setting restored | (b) turns off: fail, back to the hold. Run under 5 minutes: inconclusive, more data once |
| **L1** Memory and time | Note 9. 30,000 made-up images of 30 KB, 20 characters (`synth-bin-gen.mjs --scale assets-only`). First upload; clear the app; join; take over; one more Sync. Peak memory by `pss-sampler.ps1` | 1 GB (about 3 GB on the phone) | 120 min | Both ways finish, same app process, nothing missing, the last Sync adds no pack. The take-over screen shows only the first sentence. Times and peak are recorded; **no limit is set on them** | App ended by Android: next Sync must finish; report and ask. Past 120 min: stop, report the pace |

S1 and L1 can share one upload. A 4 GB Sync of chat pictures (N8) and one 300 MB attachment (N11) passed in #3107 and are not repeated.

### The MEGA rows (Note 9 and this PC)
**Account (MC-17520 as changed):** the maintainer's existing account. A **new, empty folder pair**; the data of the earlier PC run is left alone. **No screenshot of the MEGA app or website, on either side.** Evidence is file lists and sizes of the test folders and screenshots of our own app. No record names the account.

**Prepared by the session, before the maintainer comes:** builds installed; empty folders `RisuSafSelftest/adbg-synth-mega` on the phone and a new one on the PC; made-up libraries (20 characters, 40 images, 3 keys, and two sets of chat pictures of about 200 MB each); the helper that moves times back (the one of #410 is not in the repository, about 60 lines, scratch); a dry run of all steps with a local folder and no MEGA.

**Wi-Fi (settled, MC-14170 and the guard's README):** a window is at most 60 minutes, and one lease may open several, one after another. Inside an open window the exact calls `svc wifi disable` and `svc wifi enable` pass, with the lease and its token. So a folder stays half arrived because the session **switches Wi-Fi off inside the window** and reads that back; the window itself stays open. Time off counts toward the 60 minutes. Every window is closed with `wifi-window close`, and none is open at the end.

**Ceiling for all MEGA rows:** 1 GB through the account. **Time:** 100 minutes with the phone.

| Row | Steps | How the state is caused | Pass |
|---|---|---|---|
| **M1** Pair and join | PC sets up its linked folder and uploads. Phone: MEGA brings the folder; join; take over. Phone changes one chat, Syncs; MEGA carries it; PC Syncs | Real | PC gets the phone's change and the three keys in plain form; no question |
| **M2** Half arrived, first contact | Before M1's join: the session watches the phone folder's size and switches Wi-Fi off at about half. Phone: choose the folder and go as far as it lets us, up to the password | Real | A text that says something is missing or not there yet, or the password form and then such a text. **Never** a take-over of half data as if complete. If the folder still looks new, the form says "Set up" with the line of MC-17523: **do not press "Set up"**, press Cancel, let MEGA finish, press again. Then the form must say "Join" |
| **M3** Half arrived, later sync | After M1: PC uploads the second set. Wi-Fi on, off at about half, Sync on the phone. Wi-Fi on, let it finish, Sync | Real if MEGA brings the small sync file before the big packs. **If not, after 2 tries it is imitated:** with Wi-Fi off one pack folder is moved out of the synced folder and moved back **before** Wi-Fi goes on again | Half: a text about missing files, or "Up to date." as long as the new sync file is not there. Phone data unchanged. Whole: the PC's data comes in |
| **M4** Delete that a PC makes at once | PC changes and Syncs 4 times (the 4th removes the oldest sync file), then changes the password (removes the old key file). MEGA carries it. Phone Syncs with the new password, then uploads a change. PC Syncs | Real, nothing imitated | The phone's `snapshots/` and `keys/` lost the same files as the PC's; both Syncs end without a loss question; after the phone's upload **no deleted file is back** on either side |
| **M5** Delete of old packs | With the phone's Wi-Fi off: PC deletes a character with pictures and Syncs until no kept sync names them. Then times back 7.5 days, Sync, 1.5 days more, Sync: packs go. Wi-Fi on. Phone Syncs; take its picture count; phone uploads; PC Syncs | **The waiting time is imitated:** the times in the PC's own record are moved back, as in #410. The delete itself, and MEGA carrying it, are real | At least one pack is deleted on the PC and then gone on the phone; all pictures still in use open on both; no deleted pack is back |

**Exits**
- MEGA cannot link both ways on this account: stop, inconclusive. Then the maintainer question below. If MEGA offers it only on a paid plan, the question says so.
- MEGA makes "conflict" copies or its own hidden folder: note the names. Pass if Sync ignores them; a stop because of them is a finding.
- M2 or M3 takes over half data, or any device loses a saved item: **fail, the row is not shown**, back to the plan.
- MEGA is slow or stops in the background: note it, bring its app to the front once (maintainer). It is not our defect.

### The one appointment
Asked once, when both builds, the data and the dry run are ready. S1 and L1 need nobody and run before it.

| When | The maintainer does | Minutes |
|---|---|---|
| Start | Emulator window: press the row, read the warning, make and pick one folder, type the test password (A1) | 5 |
| Then | Note 9: install MEGA, sign in, link the new cloud folder with `adbg-synth-mega`, both ways. PC: link the new PC folder with the same cloud folder. Say whether the account is free or paid (decides `phone.tested`) | 15 to 20 |
| 60 to 75 min | Nothing. The session runs M1 to M5. One press at most, if MEGA has to be brought to the front | 0 to 1 |
| End | Remove both links, sign out on the phone, uninstall MEGA there | 3 |

The end must be done by the maintainer: the guard uninstalls only our own packages, and the lease cannot be closed cleanly while an unknown app is installed. The new cloud folder can be deleted then or kept.

## Risks and trade-offs
- **The setting up of a not yet filled folder** is warned about twice on phones (warning and form), not prevented. PCs have the same gap; their screens stay as they are (MC-17523).
- **"Tested with MEGA." is in the branch before it is true.** The draft state is what holds it back; nothing in the code does.
- **Mixed words on a PC:** a result can read "This device's data was uploaded. Old files stay until this PC's app is updated." This follows MC-17521 as written and shows only in rare states.
- MEGA's order of files, its own hidden folders and its behaviour in the background are unknown until the run.
- Language files are shared. Stage 3 starts from fresh `main` and is merged soon after.
- 8 languages times about 120 strings about data loss: the copy review compares every changed string for a lost consequence, not only the noun.

**Known limitations** (one line each in the PR body)
- The screen stays on while a question inside a Sync waits for an answer.
- With the power button, or another app in front, an upload can stand still; it goes on later.
- The toast of a Sync in the background does not repeat the line about the screen; the Tasks list on Home does.
- While a half-written store is written back after an upload, the card can still say that other pages are fine although its button is gone.
- A finished card opened from its toast still shows the line above its result.
- Only MEGA was run on a phone. Smart Switch, a real memory card and Android's own permission page were not.
- With phones only, old files stay in the folder.

## Finding dispositions
No Gate 1 verdict yet. The grilling (`grill-1.md`) and the maintainer's answers:

| Item | Answer |
|---|---|
| A1 warning text | ADDRESSED, MC-17522, word for word |
| A2 line on the form | ADDRESSED, MC-17523 |
| A3 card line | ADDRESSED, MC-17524; the second sentence follows the background button |
| A4 naming a sync app | ADDRESSED, MC-17525 |
| A5 screen on during a question | ADDRESSED: as planned, known limitation |
| A6 the MEGA run does not pass | Stays conditional, asked only then |

## Maintainer questions
None now. **Only if MEGA cannot sync both ways on this account, or the run stays inconclusive:** what then?
- *Show the row anyway, with a line in the warning that no sync app was tested on a phone.* Works at once; the user decides. **Recommended** (core rule, grill A6). `phone.tested` then says that instead of naming MEGA.
- *Test another app, for example Syncthing-Fork* (no account needed, one more appointment).
- *Wait.* Phones get nothing for now.

This changes the last sentence of MC-17520, so it is the maintainer's.

## Decisions proposed
| Decision | Kind |
|---|---|
| Choosing a folder after the warning is the opt-in; no separate switch | derived from MC-17280 and MC-17060; engineering, record as derived |
| Hold for the whole run, also while an in-run question waits | derived from MC-17365; known limitation |
| "Other pages of this app are fine." only on cards that open with the background button | derived from the reason in MC-17524 |
| "Tested with MEGA on a paid plan." if the run was on a paid plan | derived from MC-17525 |
| Which strings keep "PC" | derived from MC-17521 |
| Smart Switch and a memory card not tested | known limitation, no entry and no issue |

## Premises
| Premise | Source | Mark |
|---|---|---|
| The row's `works` is the only page gate | `DataSyncFolderRow.svelte` | REOPENED |
| All 50 commands a phone needs already answer in a release build | handoff "Gates"; A1 is the test | INHERITED |
| Nothing is written by `pick` beyond record and permission row; the upload comes after form and password | `flow.svelte.ts` `toSync`, `authority.rs` `pick_sync` | REOPENED (`toSync`), REOPENED IN r1 (`pick_sync`) |
| Every engine run is a `sync` entry; the in-run questions wait inside it, the 16 questions after it | `syncRun.ts` `syncRun`, `flow.svelte.ts` `askInRun` and `sync` | REOPENED |
| Holds are counted; no host object off Android | `keepScreenOn.ts` | REOPENED IN r1 |
| The card draws `subtitle`, also on a finished card; it is fixed when the card opens; a restore uses it for its line | `PatternTask.svelte`, `taskProgress.ts` `snapshot`, `restoreKeepLine.ts` | REOPENED |
| Only the kinds `open` and `repairing` get the button; `lockCancel` leaves it, only `store` takes it away | `flow.svelte.ts` `openCard`, `watch`, `checkProgress`; `taskProgress.ts` `lockCancel`, `withdrawBackground` | REOPENED |
| `store` runs only for a store left half-written by an earlier take-over | `heldSides.ts` `writeBackHeld` | REOPENED |
| The Tasks list shows a background card's subtitle | `alertTask.svelte.ts` `backgroundJobs`, `HomeTasks.svelte` | REOPENED |
| The form for a new folder is `mode === 'new'`, from the state `fresh` | `setup.ts` `folderContent`, `SyncSetupDialog.svelte` | REOPENED |
| Several Wi-Fi windows in a row; `svc wifi enable` and `disable` pass inside one | MC-14170 point 2, `Agents/Tools/device-guard/README.md` | REOPENED |
| The name field starts empty on a phone, so no "localhost" as a device name | `pick.rs` `read_host` | REOPENED IN r1 |
| `sweep.*` and `clean.*` never show on a phone | `texts.ts` `sweepLine`, `gc.rs` `run_sweep`, row's `{#if desktop}` | REOPENED IN r1 |
| A PC removes an old sync at once from the 4th on; packs wait 7 days, then 1 day; over 8 days without a Sync starts again | `retention.rs` `plan`; `gc.rs` constants | REOPENED IN r1 |
| Moving the times back makes a PC delete packs | `S7-D13.md`, done with a local folder | INHERITED |
| The tag only names unfinished files | `S3-advisor.md`; search of `device_tag` and `tag()` agrees | REOPENED IN r1, in part |
| A free MEGA account syncs a phone folder both ways | nobody knows | OPEN, M1 |

## Open items
1. Orchestrator: write the times helper and the data files before the appointment, and do the dry run.
2. Orchestrator: keep the PR a draft until M1 to M5 have passed, and settle `phone.tested` by the table under "The one warning".
3. No location survey is needed.

## Artifacts
`syncshow/scratch-design/table.mjs` (made the table below from `en.ts`) and `table.md`; `syncshow/scratch-design2/count.mjs` (second count, through the TypeScript parser, read against this table) and `edit.py`.

**Arithmetic, COMPLETE for `en.ts` `syncFolder` (364 strings):**

| Step | Strings |
|---|---|
| With "PC" | 123 |
| of these unchanged, they keep "PC" | 7 |
| of these changed (`clean.willMove` keeps "PC" in part) | 116 |
| Without "PC", changed: `folder.desktopOnly`, `folder.pickPlace` | 2 |
| **Changed = rows of the table** | **118** |
| Keep "PC" today: 7 and `clean.willMove` | 8 |
| May say "PC" afterwards (T13): these 8 and the new `phone.oldFiles` | 9 |
| T13 reports on the base: 123 less 8 | 115 |
| **New keys** | **8** |

The 118 rows have 118 different keys, all exist, and all differ from today's text. Apart from the 2 strings without "PC", only the noun changes in each.

## Wording table (English, `language.syncFolder`)
**New, 8 keys:**

| # | Key | Text |
|---|---|---|
| N1 | `phone.title` | Before you choose a folder |
| N2 | `phone.app` | Use a sync app that keeps a real folder on this device and syncs it both ways. |
| N3 | `phone.tested` | Tested with MEGA. |
| N4 | `phone.wait` | Let it finish before you choose the folder, and before and after each Sync. Choosing too early can stop sync on all devices. Syncing too early can make you choose whose data to keep, and the rest is lost. |
| N5 | `phone.oldFiles` | This device never removes old sync data. A PC does. Without one, the folder keeps growing. |
| N6 | `phone.alreadySyncing` | Already syncing on another device? Cancel and let your sync app finish first. |
| N7 | `phone.keepOpen` | Don't lock the screen or switch to another app until this finishes. |
| N8 | `phone.otherPages` | Other pages of this app are fine. |

**Changed, 118 keys,** exactly as in the source (`dialog.entryBase` shows only its last line):

| # | Key | New text |
|---|---|---|
| 1 | `stop.disk` | `` "Couldn't save on this device. Check the free disk space, then sync again." `` |
| 2 | `stop.store` | `` "Part of this device's saved data can't be read, so nothing was uploaded. Restart the app and sync again." `` |
| 3 | `stop.newer` | `` "The sync folder was written by a newer version of the app. Update the app on this device, then sync again." `` |
| 4 | `stop.twice` | `` "This folder was set up more than once, probably on two devices at the same time. Nothing was synced. Set up a new, empty folder on one device, then choose it on the others." `` |
| 5 | `stop.otherFolder` | `` "This isn't the sync folder this device used before. Another folder may have been chosen, or this one was set up again. To use it, choose \"Forget this folder\", then choose it again." `` |
| 6 | `stop.noFolder` | `` "This device has no sync folder. Choose one." `` |
| 7 | `stop.damagedUnnamed` | `` "Part of the latest sync is damaged. On the device that made it, open Sync folder and choose \"Check and repair\"." `` |
| 8 | `stop.tooMany` | `` (device: string, count: number) => `${device}'s sync replaces ${count === 1 ? '1 file' : `${count} files`} at once. That is too many for this device.` `` |
| 9 | `stop.tooManyUnnamed` | `` (count: number) => `The latest sync replaces ${count === 1 ? '1 file' : `${count} files`} at once. That is too many for this device.` `` |
| 10 | `stop.tooManyUncounted` | `` (device: string) => `${device}'s sync replaces too many files at once for this device.` `` |
| 11 | `stop.tooManyUncountedUnnamed` | `` "The latest sync replaces too many files at once for this device." `` |
| 12 | `stop.declined` | `` "Sync canceled. Nothing was replaced on this device this time." `` |
| 13 | `stop.damagedKey` | `` (device: string) => `This device can't store some file names in ${device}'s sync.` `` |
| 14 | `stop.damagedKeyUnnamed` | `` "This device can't store some file names in the latest sync." `` |
| 15 | `stop.landedUnsure` | `` "The app couldn't confirm that all of the new data was saved. Restart the app and sync again. If this happens again, check the free disk space on this device." `` |
| 16 | `unlock.slotsDamaged` | `` "The key files in the sync folder are damaged, so no password opens it. Another device may still have good copies: let its sync app finish. Otherwise set up a new, empty folder." `` |
| 17 | `folder.pickPlace` | `` "Choose a folder on this device, a memory card or a USB drive. A whole card or drive, cloud locations and shortcuts can't be used." `` |
| 18 | `folder.desktopOnly` | `` "Sync folder works only in the desktop and Android apps." `` |
| 19 | `folder.newerSettings` | `` "This device's sync settings were written by a newer version of the app. Update the app." `` |
| 20 | `folder.markerNewer` | `` "The sync folder was written by a newer version of the app. Update the app on this device, then try again." `` |
| 21 | `folder.unreadable` | `` "This device's sync settings can't be read. Forget the folder, then choose it again." `` |
| 22 | `setup.forgetPassword` | `` "If you forget this password, the sync folder can't be opened. Nobody can recover it. The data on your devices stays." `` |
| 23 | `setup.titleName` | `` "Name this device" `` |
| 24 | `setup.nameLabel` | `` "Name of this device" `` |
| 25 | `sweep.twice` | `` "This folder was set up more than once, probably on two devices at the same time. Old files stay. Set up a new, empty folder on one device, then choose it on the others." `` |
| 26 | `sweep.incompleteUnnamed` | `` (time: string, count: number) => `The sync from ${time} is missing ${count === 1 ? '1 file' : `${count} files`}, so old files stay. Let your sync app finish, or press Sync on the device that made it.` `` |
| 27 | `result.uploaded` | `` "This device's data was uploaded." `` |
| 28 | `result.pulled` | `` (device: string, time: string) => `This device now has ${device}'s data from ${time}.` `` |
| 29 | `result.pulledUnnamed` | `` "This device now has the folder's data." `` |
| 30 | `result.superseded` | `` (device: string) => `Other data was chosen over the sync this device last had. The folder now has ${device}'s sync.` `` |
| 31 | `result.supersededUnnamed` | `` "Other data was chosen over the sync this device last had." `` |
| 32 | `result.earlierOnlyGone` | `` "What only the earlier sync had is no longer on this device." `` |
| 33 | `result.unlinked` | `` (device: string) => `${device}'s sync doesn't continue from the one this device last had.` `` |
| 34 | `result.unlinkedUnnamed` | `` "That sync doesn't continue from the one this device last had." `` |
| 35 | `result.notUploaded` | `` (list: string, count: number) => `Not uploaded: ${list}. ${count === 1 ? 'It stays' : 'They stay'} on this device.` `` |
| 36 | `result.notInLastSync` | `` (list: string, count: number) => `The sync this device last had doesn't include ${list}. If that sync was made here, ${count === 1 ? 'it is' : 'they are'} still on this device. Otherwise ${count === 1 ? 'it' : 'they'} may be only on the device that made it.` `` |
| 37 | `result.notIncluded` | `` (device: string, list: string, count: number) => `${device}'s sync didn't include ${list}. ${count === 1 ? 'If this device had its own copy, it kept it. Otherwise it is missing here.' : 'If this device had its own copies, it kept them. Otherwise they are missing here.'}` `` |
| 38 | `result.notIncludedUnnamed` | `` (list: string, count: number) => `That sync didn't include ${list}. ${count === 1 ? 'If this device had its own copy, it kept it. Otherwise it is missing here.' : 'If this device had its own copies, it kept them. Otherwise they are missing here.'}` `` |
| 39 | `result.missingPartsUnnamed` | `` (count: number) => count === 1 ? "1 task preset, alternative reply or saved conversation couldn't be read on the other device. It is missing here now." : `${count} task presets, alternative replies or saved conversations couldn't be read on the other device. They are missing here now.` `` |
| 40 | `result.storeRestored` | `` (store: string) => `The synced copy of ${store} replaced this device's copy.` `` |
| 41 | `result.storeIncomplete` | `` (store: string) => `${store} is still incomplete on this device. Sync again.` `` |
| 42 | `result.gone` | `` (count: number) => count === 1 ? "1 file is gone from the folder, and this device doesn't have it. Sync on the devices that may still have it." : `${count} files are gone from the folder, and this device doesn't have them. Sync on the devices that may still have them.` `` |
| 43 | `dialog.backup` | `` "Replaced data can't be restored from the sync folder. To keep a copy of this device's data, cancel and make a backup on this device first. To keep another device's data, make a backup on that device before its next Sync." `` |
| 44 | `dialog.lossSince` | `` (device: string) => `This device loses everything it changed since its last sync, and everything that is no longer in ${device}'s sync.` `` |
| 45 | `dialog.lossSinceUnnamed` | `` "This device loses everything it changed since its last sync, and everything that is no longer in the other device's sync." `` |
| 46 | `dialog.lossJoin` | `` (device: string) => `This device loses everything that isn't in ${device}'s sync.` `` |
| 47 | `dialog.lossJoinUnnamed` | `` "This device loses everything that isn't in that sync." `` |
| 48 | `dialog.lossAll` | `` (device: string) => `This device loses everything that isn't in ${device}'s sync, even what it had already synced.` `` |
| 49 | `dialog.lossAllUnnamed` | `` "This device loses everything that isn't in that sync, even what it had already synced." `` |
| 50 | `dialog.useUnnamed` | `` "Use the other device's data" `` |
| 51 | `dialog.replaces` | `` (device: string) => `${device}'s data replaces the characters, chats and settings on this device.` `` |
| 52 | `dialog.replacesUnnamed` | `` "The other device's data replaces the characters, chats and settings on this device." `` |
| 53 | `dialog.useAtConsequence` | `` "This older sync replaces the characters, chats and settings on this device. This device loses everything that isn't in it, even what it had already synced." `` |
| 54 | `dialog.useOwn` | `` "Use the sync this device last had" `` |
| 55 | `dialog.useOwnConsequence` | `` "This device goes back to this sync. Everything that changed on this device since it last had this sync is lost." `` |
| 56 | `dialog.entryBase` | `` return details.length === 0 ? "the sync this device last had" : `the sync this device last had (${details.join(", ")})` `` |
| 57 | `dialog.keepThisData` | `` "Keep this device's data" `` |
| 58 | `dialog.mine` | `` (list: string, count: number) => `This device's data replaces ${list} in the folder. Other devices take it at their next Sync. What only ${count === 1 ? 'that sync contains' : 'those syncs contain'} is lost.` `` |
| 59 | `dialog.mineNew` | `` "This device's data is uploaded as a new, complete sync. Other devices take it at their next Sync." `` |
| 60 | `dialog.halfUnnamed` | `` "If an item in this list was only partly replaced, the other device's complete copy of it is uploaded instead." `` |
| 61 | `dialog.ownGone` | `` "The sync this device last had is no longer in the folder." `` |
| 62 | `dialog.restoredSince` | `` "This device's data was replaced since its last sync, by a restored backup, a restore point or an interrupted sync." `` |
| 63 | `dialog.restoredPossible` | `` "This device's data may have been restored from a backup, or changed by an interrupted sync." `` |
| 64 | `dialog.recordDamaged` | `` "This device's sync history is damaged, so the app can't tell what changed here." `` |
| 65 | `dialog.ownUnreadable` | `` "The sync this device last had can't be read." `` |
| 66 | `dialog.sameName` | `` (device: string) => `"${device}" is also the name of this device. That sync was made here, or on another device with the same name.` `` |
| 67 | `dialog.brokenKey` | `` "This device can't store some file names in this sync." `` |
| 68 | `dialog.brokenTooMany` | `` (count: number) => `This sync replaces ${count === 1 ? '1 file' : `${count} files`} at once, too many for this device.` `` |
| 69 | `dialog.joinUnreadable` | `` "None of its syncs can be read on this device." `` |
| 70 | `dialog.divergedTitle` | `` (device: string) => `This device and ${device} both changed.` `` |
| 71 | `dialog.divergedTitleUnnamed` | `` "This device and another device both changed." `` |
| 72 | `dialog.changedSince` | `` "This device has changes since then." `` |
| 73 | `dialog.competingLine` | `` "The data in the folder and on this device can't be merged." `` |
| 74 | `dialog.publishTitle` | `` "Upload this device's data?" `` |
| 75 | `dialog.uploadThis` | `` "Upload this device's data" `` |
| 76 | `dialog.publishTaken` | `` "Other devices take this data at their next Sync." `` |
| 77 | `dialog.missingLineUnnamed` | `` "If your sync app is still working, wait and sync again. Otherwise press Sync on the device that made it; it uploads the missing files it still has." `` |
| 78 | `dialog.keyTitle` | `` (device: string) => `This device can't store some file names in ${device}'s sync.` `` |
| 79 | `dialog.keyTitleUnnamed` | `` "This device can't store some file names in the latest sync." `` |
| 80 | `dialog.damagedLineUnnamed` | `` "On the device that made it, open Sync folder and choose \"Check and repair\"." `` |
| 81 | `dialog.tooManyTitle` | `` (device: string, count: number) => `${device}'s latest sync replaces ${count === 1 ? '1 file' : `${count} files`} at once. That is too many for this device.` `` |
| 82 | `dialog.tooManyTitleUnnamed` | `` (count: number) => `The latest sync replaces ${count === 1 ? '1 file' : `${count} files`} at once. That is too many for this device.` `` |
| 83 | `dialog.tooManyLine` | `` "Nothing on this device was replaced." `` |
| 84 | `dialog.otherPcTakes` | `` (device: string) => `A device that already has ${device}'s data takes this device's data at its next Sync.` `` |
| 85 | `dialog.otherPcTakesUnnamed` | `` "A device that already has the other device's data takes this device's data at its next Sync." `` |
| 86 | `dialog.restoredPullTitle` | `` "A sync was interrupted, and this device's data was restored since." `` |
| 87 | `dialog.finishRestored` | `` (device: string) => `${device}'s data replaces the characters, chats and settings on this device, also what was restored. This device loses everything that isn't in ${device}'s sync, even what it had already synced.` `` |
| 88 | `dialog.finishRestoredUnnamed` | `` "The other device's data replaces the characters, chats and settings on this device, also what was restored. This device loses everything that isn't in that sync, even what it had already synced." `` |
| 89 | `dialog.neutralLineUnnamed` | `` "The app can't tell whether another device's data was already in place." `` |
| 90 | `dialog.mixedConsequenceUnnamed` | `` (count: number) => count === 1 ? "The item above is replaced by the other device's version. Your changes to it are lost. Your other changes stay." : `The ${count} items above are replaced by the other device's versions. Your changes to them are lost. Your other changes stay.` `` |
| 91 | `dialog.keepThisVersions` | `` "Keep this device's versions" `` |
| 92 | `dialog.wornTitle` | `` "These items can't be replaced on this device:" `` |
| 93 | `dialog.wornConsequence` | `` (device: string) => `The rest of ${device}'s data is already here. This device's versions of these items are uploaded.` `` |
| 94 | `dialog.wornConsequenceUnnamed` | `` "The rest of the other device's data is already here. This device's versions of these items are uploaded." `` |
| 95 | `dialog.emptyTitle` | `` "No characters were found on this device." `` |
| 96 | `dialog.emptyUnreadable` | `` "The folder has syncs that this device can't read." `` |
| 97 | `dialog.emptyLose` | `` "If you go on, other devices lose their characters, chats and settings at their next Sync." `` |
| 98 | `dialog.heldTitle` | `` (store: string) => `This device's copy of ${store} differs from the synced copy and may be older or incomplete.` `` |
| 99 | `dialog.heldTitleMany` | `` "This device's copies of some data differ from the synced copies and may be older or incomplete." `` |
| 100 | `dialog.storeMine` | `` "This device's copy: replaces the synced one at the next upload." `` |
| 101 | `dialog.storeSynced` | `` "Synced copy: replaces this device's, which is lost." `` |
| 102 | `dialog.storeChoiceCounts` | `` "This choice counts only if you keep this device's data. If you use a sync instead, it can replace this device's copy too." `` |
| 103 | `dialog.storeChoiceCountsMixed` | `` "This choice counts only if you keep this device's versions." `` |
| 104 | `dialog.lowSpacePull` | `` (size: string, free: string) => `This sync needs about ${size} on this device. ${free} is free.` `` |
| 105 | `dialog.unsavedTitle` | `` "Some changes on this device aren't saved yet." `` |
| 106 | `diff.changedHere` | `` "Changed on this device" `` |
| 107 | `diff.onlyHere` | `` "Only on this device" `` |
| 108 | `tools.changeName` | `` "Change this device's name" `` |
| 109 | `retry.disk` | `` "Couldn't save on this device. Check the free disk space, then try again." `` |
| 110 | `retry.store` | `` "Part of this device's saved data can't be read. Restart the app and try again." `` |
| 111 | `retry.twice` | `` "This folder was set up more than once, probably on two devices at the same time. Set up a new, empty folder on one device, then choose it on the others." `` |
| 112 | `clean.nothingYet` | `` (count: number, size: string) => count === 1 ? `Nothing to clean up yet. 1 file (${size}) isn't in use, but is kept for a while in case another device still needs it.` : `Nothing to clean up yet. ${count} files (${size}) aren't in use, but are kept for a while in case another device still needs them.` `` |
| 113 | `clean.willMove` | `` (count: number, size: string) => count === 1 ? `1 file this PC can't read (${size}) will be moved to the folder "risutanium-set-aside". This PC cannot read this file. Another device might. Let your sync app finish first.` : `${count} files this PC can't read (${size}) will be moved to the folder "risutanium-set-aside". This PC cannot read these files. Another device might. Let your sync app finish first.` `` |
| 114 | `clean.everyPc` | `` "This changes the folder for every device." `` |
| 115 | `check.elsewhere` | `` (device: string, time: string, count: number) => `${device}'s sync from ${time} has ${count === 1 ? '1 missing or damaged file' : `${count} missing or damaged files`} that this device doesn't have. Run "Check and repair" on ${device}. If you no longer have ${device}, sync here and, if asked, choose "Keep this device's data". Files that only ${device} had are lost.` `` |
| 116 | `check.elsewhereUnnamed` | `` (time: string, count: number) => `The sync from ${time} has ${count === 1 ? '1 missing or damaged file' : `${count} missing or damaged files`} that this device doesn't have. Run "Check and repair" on the device that made it. If you no longer have that device, sync here and, if asked, choose "Keep this device's data". Files that only that device had are lost.` `` |
| 117 | `password.changed` | `` "Password changed. Use the new password on every device." `` |
| 118 | `forget.text` | `` "This device stops syncing. Its data and the files in the folder stay. To sync again, choose the folder and type its password." `` |

## Implementation checklist after Gate 1

Gate 1: round 1 `[EDITORIAL]` (`S4-gate1-r1.md`). No advisor challenge: no format changes, and the record and the permission row had theirs in #3107 (`S3-advisor.md`). This section overrides the text above it.

1. (E1) T14 matches the words for "PC" without regard to case (`/máy tính/iu`). Vietnamese has 116 strings to change, not 99, so the range is 115 to 119. M13 also puts back one capitalised Vietnamese string.
2. (E2) These comments also say that the hold is for a restore only, and are corrected: the class comment of `KeepScreenOnBridge.kt`, the comment above the hold in `busyActions.ts`, and the second one in `MainActivity.kt`. The error text in `src/ts/drive/sync/pageDeps.ts`, "A sync folder runs on the desktop app only.", names the app instead of the desktop app, unless a test holds the text.
3. (E3) T24 loses the measurement flag, in its set-up and its name, like T23.
4. (E4) One more case of T3: the way in through the message action `choose-folder` with state `none` shows the warning too. Mutant M20: the warning depends on `pickFirst === false`.
5. (E5) Known limitation, one line in the PR body: "Other pages of this app are fine." can stand without its button while a run is being cancelled, while a Modules round runs in the background, and while a half-written store is written back.
6. (Advisory) S1: a Sync of at least 5 minutes needs many small images; 1 GB of large files takes about 3 minutes. While MEGA is installed, the lease is renewed in time, because a new start stops at an unknown app.
7. (Advisory) "Last look": the base files `sync-base-<id>.json` are fixed by the first release too. Their format is the one of PCs, they hold no device tag, nothing changes. A new root `kind` is a further way to extend the record.
