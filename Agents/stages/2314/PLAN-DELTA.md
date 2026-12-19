STATUS: PLAN READY

# #2314 R-1a: plan delta to `Agents/stages/2192/PLAN.md` (revision 5) on main after R-1a1 (#2280)

Designer, 2026-12-19. Base `f220055ca` (origin/main, worktree `claude/r1a`). This file amends PLAN.md and answers `g1-delta.md`. Where it says nothing, PLAN.md stands, and so does the reminder mechanism. All tests are DESIGNED, NOT DEMONSTRATED. Nothing was run.

Destination: `Agents/stages/2314/PLAN-DELTA.md` in the r1a worktree. The write there was refused by the hook (no grant for the designer), so this copy sits in scratch.

## Summary
- R-1a1 landed the list, the writer, the state file, the arm hash, the restore step, its seven path hooks, all nine B3.2 rows and the durable key. R-1a must not redo any of it (section 1).
- `scheduleState.ts` gets exactly one additive export, `updateScheduleState`. It is one read-modify-write chain step for every member besides `arms`. The Tauri delivery runs inside it, and B-1a can reuse it (section 2).
- The Node clear goes inside `disarmSchedulesForRestore`, after the state clear and through a lazy import (section 3).
- C4, C5, C6 and C7 are folded in. E7 is fixed in copy, with one residual known limitation, L-R13. No product question is open (section 4).
- The work is four coder stages, A to D, then the translator (T) (section 6).

## 1 Corrected scope (C1, F1)
**Already landed in R-1a1, do not redo.** `scheduleList.ts`, `scheduleStore.ts`, `scheduleState.ts` (reads and writes `arms`, the clear, the seal), `scheduleArmHash.ts`, `scheduleRestoreClear.ts` with its six call sites covering seven paths, all nine B3.2 rows (type, store2 root, effect 6a, `.bin` leave-out and the MC-13400 label, `.rtb` exclusion, overlay, no `secretFields`), and the durable key.

**Modified by R-1a:**
- Shared files, kept minimal because B-1a #2301 edits them too:
  - `scheduleActions.ts`: the table gains `remind` and stays frozen and null-prototype. The table is built as `Object.create(null)`, `remind` is set, then it is frozen, so B-1a's `run` is one more line.
  - `scheduleState.ts`: section 2.
  - `scheduleRestoreClear.ts`: section 3.
- `store2/saveLoop.ts`: one read-only export (section 4, C7).
- `bootstrap.ts`: one timer start.
- `UtilityScreen.svelte`: the "Remind me" button.
- Settings registration (stage D).
- `src/lang/en.ts` plus 7 locales.
- **Deliberate test amendment:** `schedules/tests/scheduleList.test.ts:101-106` turns red by design. It becomes "the shipped table holds exactly `['remind']`; `run` reads inert; a `remind` entry with `target.kind:'self'` reads inert". `scheduleStore.svelte.test.ts:77-82` stays green, because its `self` target is inert under the rule.

**New in R-1a:**
- In `schedules/`:
  - `remindRule.ts`: the rule, pure, with no hash import, so `scheduleList` stays light.
  - `remindArm.ts`: C4.
  - `remindLedger.ts`: member readers (F8), `matchedEntry`, transitions, cleanup selection.
  - `remindDue.ts`: instant, slot key, derived state.
  - `remindArmsLocal.ts`: the Node store.
  - `pageCanNotify.ts`.
  - `reminderTimer.ts`.
  - `remindCommands.ts`: create, Edit, Turn on again, Dismiss, Dismiss all, Delete, cleanup.
- `store2/baselineStamp.ts`.
- `src/lib/Setting/Pages/RemindersSettings.svelte`.
- `src/lib/Utility/ReminderEditor.svelte`.
- Their tests.

PLAN 4's "11 DESIGN B3.2 files" and its new `scheduleList`/`scheduleStore`/`scheduleState` entries are dropped.

## 2 The shared step in `scheduleState.ts` (C2, F2, F8)
```ts
export type ScheduleStateObject = Record<string, unknown>
export type ScheduleStateUpdate<T> =
    | { ok: true, result: T }
    | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' }
export async function updateScheduleState<T>(
    step: (state: Readonly<ScheduleStateObject>) => { write: ScheduleStateObject | null, result: T },
): Promise<ScheduleStateUpdate<T>>
```
**Semantics (the pattern of `writeScheduleArm`):**
1. `sealed` → `'sealed'` before the chain, and again as the first act inside the `inChain` step.
2. A store kind other than `'tauri'` → `'unsupported'`.
3. Read fresh bytes. `unreadable` → `'unreadable'`; `step` is never called and the bytes are untouched.
4. `step` receives `copyOwn(raw)`, or `copyOwn({v:1})` when the file is absent.
5. `step` is synchronous, and nothing awaits between the read and the write. A throw → `'failed'`, nothing written. A `write` of `null` → no write.
6. A `write` that would not decode back as `loaded` (`v !== 1`, non-record `arms`) → `'failed'`, nothing written. Otherwise `putState`, then `{ok:true, result}`.
7. A failed `putState` → `'failed'`. Anything `step` did (a post) has already happened. The posted set covers that case (PLAN 3.2, L-R11).

The module doc comment changes from "created only by `writeScheduleArm`" to "created only by `writeScheduleArm` or `updateScheduleState`". The format is unchanged.

**Member rule (F8, in `remindLedger.ts`, shared with the Node store):**
- `ledger` or `remind` present but not a plain object → that member is unreadable.
- A `remind` that is a plain object with `notify` neither absent (absent means on) nor boolean → also unreadable.
- For an unreadable member, the reminder code returns `write:null` for every write that touches it, posts nothing, and shows the B2.6 banner. The bytes stay.
- A malformed single ledger entry is not member-level. It matches nothing and is replaced by the next record for the current key (PLAN 3.1).

**Tauri delivery is one call.** Inside `step`, in this order:
1. Re-read the arm from `state.arms`, against a `remindArmHash` computed before the call.
2. Re-read the item by raw-object identity from `DBState.db.utilitySchedules`. The writer replaces the raw on every change, so an edited item no longer matches.
3. Check settled through `matchedEntry`, then the switch.
4. Post or record per PLAN 3.2, then return the new ledger.

The seal refuses ledger and switch writes too (`DESIGN.md:113`), so a sealed page posts nothing.

**Why B-1a can reuse it (record in OI1).** The step is generic, so claim, settle, `day` and `caps` are each one call. Remind entries are only `notified` or `missed`, never `claimed`, and ids are unique across the list (`scheduleStore.ts:100-102`). B-1a's `release()` conversion runs while sealed, so it cannot use this step. It belongs inside `clearScheduleArmsForRestore`'s `release`, which is internal to the module. That is B-1a's edit, not R-1a's.

**Stage handoff correction.** R-1a's stage handoff corrects the R-1a1 line "neither changes the state file": the format is unchanged, and the module gains one export.

## 3 Node clear in `disarmSchedulesForRestore` (C3, F6)
**Order:**
1. `clearScheduleArmsForRestore()` runs first and sets the seal synchronously. `ok:false` → return it.
2. `await import('./remindArmsLocal')`, then `clearRemindArmsForRestore()`. A throw on the import or the call is a failure.
3. Node failure (lock rejects, `setItem` throws) → call the state clear's `release()` and return `{ok:false, detail}`. The state file stays cleared, which is the accepted "declined after the clear" outcome (L-R5).
4. Otherwise `{ok:true, release}`, where `release` is the one composed release. The Node clear holds no seal of its own and relies on the state seal, so the composition is `release: state.release`, kept as a composition point for B-2a and R-2.

**The Node clear:**
- No `navigator.locks`, a store kind other than `'node'`, or no key → no-op `ok:true`.
- Otherwise, inside `navigator.locks.request('risutanium.remind.store')`: a readable store gets `arms:{}`, and `ledger`, `remind` and unknown members are kept. An unreadable store is kept byte for byte and returns `ok:true`. Nothing in it is honoured, and the stamp already voids every pre-restore arm.

**Static imports.** `scheduleRestoreClear.ts` keeps only `import type` statically (its comment and #2194 PLAN 5.10). Only types come from `remindArmsLocal`.

**Seal checks.** The Node deliver step, every Node arm write and every switch write check `scheduleStateSealed()` inside the lock callback. Sealed → nothing posted or written.

**Hook count.** "Four hooks" is replaced by seven paths and six call sites: `backuplocal.ts:3861` boot `.bin`, `:3922` page `.bin` and numbered backup, `rtbRestoreInstall.ts:339`, `rtbBootRestore.ts:345`, `storeRestore.ts:317` restore point, `recoveryController.ts:203` installPick. No call site changes.

## 4 Folded corrections
**C4 (F3).** `remindArm.ts` exports:
- `remindArmHash(raw) = scheduleArmHash(raw)`, with no second argument;
- `remindIsArmed(arm, hash) = isArmed(arm, hash)`.

They are the only hash entries for remind arm writes and checks. R-T4's model row becomes "the remind path equals the hand-computed `sha256Hex(canonicalJson({hv:1,item}))` and passes no `model`". MR84 is retargeted (section 5).

**C5 (F4).** PLAN 3.1 now reads:
- A missing `target` or `trigger`, or one without a string `kind`, is **unreadable**, Delete only (`scheduleList.ts:41-47`).
- A mistyped `text` is inert at the envelope (`:52-57`).
- The `remind` rule makes these inert: a missing `text`, `conversationId`, `date` or `time`; a `target.kind` other than `utility`; a `trigger.kind` other than `wall`; a `repeat.kind` other than `once`.
- A missing `zone` is readable.

**C6 (F5): carry-forwards.**
- **E7, fix in R-1a.** Once the schedule clear has run, five texts become inexact: `toolGrantsClearFailed`, `restoreFolderClearFailed`, `restoreScriptsClearFailed`, `mcpStdioApprovalsClearFailed` (`en.ts:5605-5609`) and `binImportConsent.clearedNotImported` (`:5580`). Stage D appends one fixed English sentence to each, in substance: reminders and scheduled runs on this device were turned off first and stay off until turned on again in Settings. Wording follows ui-copy. The sentence is unconditional, so with no arms it is vacuously true. This is copy for an effect the existing MCs already settle (MC-13291, L-R5), not a product choice. Stage T translates it under MC-058.
  - Rejected alternative: a conditional sentence would need the clear to report whether it cleared any arm, which changes the shared `ToolGrantsClear` result and four call sites.
  - Residual, new **L-R13**: a refused `.bin` import that removed no consent store shows no notice. The list then shows Needs confirmation.
- **G2 F2, wrap.** `remindCommands.editRemind` builds its `change` from values already validated (plain assignments) and calls `updateSchedule` inside `try`. A throw → `{ok:false}`, nothing assigned, and a message. `scheduleStore.ts` is not changed.
- **Inherited known limitations:** E3 (`flushed:false` counts as written), E8 (an older build's restore drops a newer file's ledger; forward-format rule per `2280/g1-r2.md:83-86`), R6 (the seal is one boolean).

**C7 (F7): baseline stamp accessor.** New file `src/ts/storage/store2/baselineStamp.ts`:
```ts
export type BaselineStamp = { known: false } | { known: true, stamp: string | null }
export function currentBaselineStamp(): BaselineStamp
```
- It is synchronous and read-only.
- It reads `getActiveStore2Save()?.lineage?.base`. No context, no `lineage`, or `'unknown'` → `{known:false}`.
- `lineage` exists only on Node (`saveActive.ts:91-92`), so on Tauri and Android it always answers `{known:false}`. B-2a needs another source on Android.

The `tree-replaced` signal that `canNotify()` needs (OI11) has no export on main. A park of reason `tree-replaced` does not call `setStopped` (`saveLoop.ts:1166-1183`). It gets one read-only export in `saveLoop.ts`, `isSaveLoopTreeReplaced(): boolean`, which follows `isSaveLoopParked` (`:703-715`, set at `:785`) and is true only while the park reason is `'tree-replaced'`.

**Design choice for Gate 2.** A Node page whose baseline is unknown treats the arm store as missing: it creates the item unarmed and shows Listed only, because `canNotify()` is false there. An arm with no stamp is never written.

**Registration.** RemindersSettings is a legacy-style page rendered in both Settings UIs, following `UsageStatisticsPage`:
- legacy index 21, which no `SettingsMenuIndex` assignment uses (grep);
- a `settingsPages.ts` entry `{id:'reminders'}`;
- added to `LEGACY_VIEWS` (`SettingsShellPage.svelte:45`);
- a `Settings.svelte` menu button and branch;
- not hidden in Lite.

## 5 R-1a tests and mutants
Base `f220055ca`. Each row below is a new-rule guard: it fails on the base only because the rule or module is missing, and the mutant kills are the evidence. Classes are as in PLAN 7 unless stated. There are no regression reproducers: no pre-existing defect is fixed.

**Already landed in R-1a1, no new rows:**
- R-T6, R-T7, R-T8, R-T9 and R-T17;
- R-T5's seven-path hook rows;
- R-T2's generic writer rows;
- R-T3's state-file clear rows: `scheduleState.test.ts:90`, `:121`, `:182`;
- R-T4's generic rows: `scheduleArmHash.test.ts`.

| ID | Scenario (R-1a-owned rows only) | Class | Fixture |
|---|---|---|---|
| R-T1 | PLAN rows, worded per C5; plus the amended `scheduleList.test.ts:101-106` (table is `['remind']`) | guard; the amendment passes before in its old form and is changed deliberately | pure |
| R-T2r | remind-specific: Dismiss and Dismiss all and cleanup delete only readable matched items and keep inert and unreadable as stored; Turn on again and arm writes never call the list writer (`updatedAt` and bytes unchanged) | guard | real writer |
| R-T3 | ledger transitions as in PLAN, through `updateScheduleState` | guard | `memoryByteStore` |
| R-T3s | step: sealed before and inside (seal set while queued) → `'sealed'`, no write; Node kind → `'unsupported'`; unreadable → callback not called, bytes identical; absent → `{v:1}`; throw → `'failed'`, no write; `null` → no write; a write that does not read back `loaded` → `'failed'`; a `writeScheduleArm` queued during the step lands after it and both members survive; F8: a non-object `ledger` or `remind` and a malformed `notify` → no write, no post, banner state | guard | `memoryByteStore`, new file `scheduleStateStep.test.ts` (the shared test file stays untouched) |
| R-T4 | remind rows; the model row per C4 | guard | real objects |
| R-T4b | unchanged | guard | |
| R-T5r | composition: state ok and Node failure → `ok:false`, seal lifted, state file stays cleared; Node no-op on Tauri, on an insecure page and with no key; Node clear empties `arms`, keeps `ledger`, `remind` and unknown members; unreadable Node store bytes identical; when the Node clear runs the seal is already set; lazy import: a `vi.mock('./remindArmsLocal')` factory that flags evaluation is not evaluated by importing `scheduleRestoreClear`, only by calling it; after restore all Needs confirmation and the timer stays silent; clear then refused commit → Notified stay Notified, no miss toast | guard | `memoryByteStore`, localStorage fake, `fakeWebLocks.ts` |
| R-T10, R-T11, R-T11b, R-T11c, R-T11d, R-T14, R-T15 | PLAN rows; R-T11 adds "a restore clear declined between scan and deliver → no post (arm re-read in the step)" and "item edited between scan and deliver → no post"; R-T11d adds "sealed → Node deliver, arm and switch writes refused" | guard | as PLAN |
| R-T11e | `currentBaselineStamp`: no context, no lineage, `'unknown'` → `{known:false}`; `{stamp:null}` → `{known:true, stamp:null}`; `isSaveLoopTreeReplaced` true only for a `tree-replaced` park, false for `peer-commit` | guard | save-context fixture, the loop harness of `saveLoop` tests |
| R-T16 | locale parity | compatibility guard: passes before, fails until T lands | `localeParity.test.ts` |
| R-T18 | registration: `pageForIndex(21)` → reminders; both Settings UIs render the page at 21; the census tests (`schemeHostCensus`, `escapeWalk.settings`, `settingsRegistryRoots`, `settingsParts`) are updated, not weakened; "Remind me" is enabled only for a saved Utility or Hybrid conversation | guard, plus compatibility guard for the census tests (pass before and after with their lists updated) | the `Settings.statistics` / `SettingsShell.statistics` patterns |
| R-T49 | Edit wrap: `updateSchedule` throwing (module mock) → `{ok:false}`, list unchanged, no throw | guard | module mock |

**Mutants already killed by R-1a1 tests** (g1-delta Q2; reasoning, not re-run): MR1, MR3, MR5, MR6, MR7, MR8, MR9, MR10, MR11, MR12 (state-file half), MR15, MR16, MR96, and MR2 at the writer level.

**Retargeted:**
- MR2 → "a remind cleanup or Dismiss all removes an inert or unreadable entry" → R-T2r.
- MR12n → "the Node clear empties `ledger` or `remind`" → R-T5r.
- MR84 → "the remind path passes a model" → R-T4.

**Kept as PLAN 8:** MR4, MR13, MR14, MR17-MR19, MR60-MR69, MR80-MR83, MR91-MR95, MR97-MR101, MR104, MR106-MR110.

**New:**

| Mutant | Must fail |
|---|---|
| MR111: the step drops its in-step seal re-check | R-T3s |
| MR112: the step writes over an unreadable file | R-T3s |
| MR113: the step runs outside the chain | R-T3s (queued `writeScheduleArm` row) |
| MR114: the step writes a state that does not read back `loaded` | R-T3s |
| MR115: a non-object `ledger` is read as empty and overwritten | R-T3s |
| MR116: a malformed `notify` reads as on | R-T3s, R-T11 |
| MR117: a Node failure keeps the seal | R-T5r |
| MR118: a Node failure answers `ok:true` | R-T5r |
| MR119: `remindArmsLocal` imported statically | R-T5r (lazy row) |
| MR120: the Node deliver ignores the seal | R-T11d |
| MR121: the Node clear runs before the state clear | R-T5r |
| MR122: `'unknown'` answers `{known:true, stamp:null}` | R-T11e |
| MR123: `isSaveLoopTreeReplaced` true for any park | R-T11e |
| MR124: the Edit wrap removed | R-T49 |
| MR125: deliver uses the arms read before the step | R-T11 (declined-clear row) |
| MR126: deliver skips the item identity re-check | R-T11 (edited row) |
| MR127: the table lacks `remind` or keeps a prototype | R-T1 (amended row, `constructor` row) |

## 6 Implementation sequence (one coder at a time, disjoint files)
**A. Pure records and the step.**
- Files: `scheduleActions.ts`, `scheduleState.ts` (export only), `remindRule.ts`, `remindArm.ts`, `remindLedger.ts`, `remindDue.ts`, the `scheduleList.test.ts` amendment.
- Read first: section 2 above; `scheduleState.ts`; `scheduleArmHash.ts`; `scheduleList.ts`; `scheduleStore.ts`; `tests/scheduleState.test.ts` (fixture pattern); `src/ts/process/files/tests/memoryByteStore.ts`; `folderConsent.ts` at `src/ts/process/mcp/folder/folderConsent.ts` (chain precedent).
- Vitest: `remindRule`, `remindLedger`, `remindDue`, `scheduleStateStep`, `scheduleList`, `scheduleArmHash`, `scheduleState`, `scheduleStore.svelte`.
- Mutants: MR4, MR13, MR19, MR91-MR95, MR111-MR116, MR127.

**B. Node store, clear, stamp, capability.**
- Files: `remindArmsLocal.ts`, `scheduleRestoreClear.ts`, `pageCanNotify.ts`, `store2/baselineStamp.ts`, `store2/saveLoop.ts` (export only).
- Read first: `soleTab.ts:30-45`, `storageTabLocks.ts`, `tests/fakeWebLocks.ts`, `saveActive.ts:38-40` and `:84-95`, `saveLoop.ts:703-801`, `commitKey.ts:156-169`, `gui/notificationPermission.ts`, `platform.ts`, `tests/scheduleRestoreClear.test.ts`.
- Vitest: `remindArmsLocal`, `scheduleRestoreClear`, `pageCanNotify`, `baselineStamp`, the saveLoop tree-replaced row, the existing `saveLoop` tests touched by the export.
- Mutants: MR12n, MR60, MR61, MR67, MR81, MR82, MR106, MR117-MR123.
- Windows desktop `canNotify()` stays false until PC-4 passes.

**C. Timer and commands.**
- Files: `reminderTimer.ts`, `remindCommands.ts`, `bootstrap.ts` (one never-awaited start in the writable branch beside `folderGrantsAtBoot`, inside `try`; cleanup on start).
- Read first: `process/replyNotice.ts:140-170` (Notification precedent), `scheduleStore.ts`, sections 2 and 3 above, PLAN 3.1-3.2.
- Vitest: `reminderTimer`, `remindCommands`, R-T11 to R-T11d, R-T14, R-T15, R-T49, the bootstrap tests that list boot starts.
- Mutants: MR14, MR17, MR18, MR62-MR66, MR68, MR69, MR80, MR83, MR97-MR101, MR104, MR107-MR110, MR124-MR126.

**D. UI, registration, English.**
- Files: `RemindersSettings.svelte`, `ReminderEditor.svelte`, `UtilityScreen.svelte` (button beside "Copy Markdown"), `Settings.svelte`, `settingsShell/settingsPages.ts`, `SettingsShellPage.svelte`, the four census tests, `areaParts.ts` only if the page renders `settings-*` parts, and `en.ts` (new keys plus the five E7 sentences).
- Read first: `UsageStatisticsPage.svelte` and its two `statistics` Settings tests; `docs/workflow/ui-copy.md`; theme colours in `src/styles.css`.
- Vitest: the page tests, R-T18, `settingsRoute`, the census files.
- MC-3638: no pack guard is added.

**T. Translator.** The 7 locales for the new keys and the 5 E7 values. Vitest: `localeParity`.

`pnpm check` runs after each stage. Gate 2 uses opus-reviewer.

**PC-4 procedure** (after D, before Gate 2 closes; Windows desktop Tauri, synthetic sandbox profile, `live-checks.md` PC rules):
1. Record the snapshot and build, `Notification.permission`, and `readNotificationStatus()`.
2. Through CDP evaluate only, create a Utility conversation, save it and set a reminder 2 minutes ahead.
3. Minimize through the page's Tauri window API; this needs no OS input.
4. Repeat with the window behind another window. That leg, and seeing the toast at all, need the maintainer present or an "I'm away" ruling. Ask with AskUserQuestion.
5. Pass: an OS toast is seen in both legs, and the state file's ledger entry reads `notified`, with only allowlisted fields read.
6. `notified` without a toast, or a status of `'denied'` or `'unsupported'`, is a fail. On a fail, Windows desktop stays Listed only in this PR (RK8). The result goes in the stage handoff.

## Finding dispositions (`g1-delta.md`)
| Finding | Disposition | Where |
|---|---|---|
| F1 / C1 | ADDRESSED | sections 1 and 5 |
| F2 / C2 | ADDRESSED | section 2 |
| F3 / C4 | ADDRESSED | sections 4 and 5 |
| F4 / C5 | ADDRESSED | section 4 |
| F5 / C6 | ADDRESSED | section 4; E7 fixed in copy, L-R13 new |
| F6 / C3 | ADDRESSED | section 3 |
| F7 / C7 | ADDRESSED | section 4, plus the `tree-replaced` export |
| F8 | ADDRESSED | section 2 member rule |

## Premises
**REOPENED at `f220055ca`:**
- `scheduleState.ts:37-235`;
- `scheduleRestoreClear.ts:1-25`;
- `scheduleActions.ts:33-35`;
- `scheduleArmHash.ts:22-56`;
- `scheduleList.ts:41-57`;
- `scheduleStore.ts:129-190`;
- `scheduleList.test.ts:101-106`;
- `scheduleRestoreClear.test.ts`;
- `saveLoop.ts:703-801`, `:947-976`, `:1166-1197`;
- `saveActive.ts:38-40`, `:91-95`;
- `settingsPages.ts`;
- `Settings.svelte:58-284`;
- `SettingsShellPage.svelte:42-45`;
- `en.ts:5580`, `:5605-5609`;
- `bootstrap.ts:595-668`.

**INHERITED FROM GATE 1 DELTA:** the six call sites, the stamp writers, and the unchanged premise files (g1-delta Q3).

**INHERITED FROM SIZING:** everything else in PLAN 13.

## Open items
- The Orchestrator copies this file to `Agents/stages/2314/PLAN-DELTA.md`. The designer's direct write there was refused.
- Lane A (OI1): whether B-1a #2301 accepts `updateScheduleState` and puts its `release()` conversion inside the clear's `release`. Serialize edits to `scheduleActions.ts`, `scheduleState.ts`, `scheduleRestoreClear.ts` and `bootstrap.ts` with #2301.
- OI5 and OI11 stay Gate 2 items: the accessor's module, and that both new store2 exports only read.
- PC-4 needs the maintainer present, or an "I'm away" ruling, for the behind-window leg and the toast observation.
- Artifacts: this scratch file only. No repository writes landed; nothing executed.
