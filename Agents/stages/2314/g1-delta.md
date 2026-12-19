[REJECT]

# #2314 R-1a: Gate 1 delta review of Agents/stages/2192/PLAN.md (revision 5) against the merged code

Reviewer: opus-reviewer (fresh, independent). Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\r1a`, branch `claude/r1a` at `f220055ca` (origin/main), clean status at session start. Plan base `bc637622b` is an ancestor (`git merge-base --is-ancestor` exit 0; 82 commits between them). Scope: PLAN 3.1, 3.2, 3.5, 4 (R-1a), 7 (R-1a rows), 8 (R-1a mutants), the OI1 amendments, B3.2 rows and hooks, and the PLAN 13 / 3.2 premises. This is a delta check, not a re-review of the whole plan.

## Summary

- The mechanism still holds on main. All four OI1 amendments are met by the merged code or can be met by a caller convention (Q1). None of the premises in PLAN 13 or 3.2 moved: the cited files are byte-unchanged since `bc637622b` (Q3).
- The plan is stale about who owns what. R-1a1 (#2280) already landed the list module, the writer, the state file, the arm hash, the restore step and all seven path hooks, all nine B3.2 registrations, the durable key, effect 6a and its test, the `.bin` leave-out with its MC-13400 label, and the `.rtb` carriage. PLAN 4 still lists `scheduleList`, `scheduleStore` and `scheduleState` as new files, plus "the 11 DESIGN B3.2 files". PLAN 7 still treats R-T6..R-T9 and R-T17 as new R-1a guards (R-T7 even says "fails: key not overlaid" on base).
- The state file module (`scheduleState.ts`) reads and writes only `arms`. PLAN 3.1 and 3.2 need the ledger and `remind.notify` written, and the Tauri deliver step run, inside the same chain and seal. No export allows that today. The R-1a1 handoff says R-1a "does not change the state file", which contradicts PLAN 3.1. The plan has to name one small additive export (C2).
- Verdict [REJECT]: two SUBSTANTIVE corrections (C1, C2), both plan-level and both small. Neither changes the reminder mechanism. The rest are EDITORIAL. Nothing was executed (see Evidence).

## Findings

### F1 SUBSTANTIVE: PLAN 4, 3.5 and 7 assign landed work to R-1a and miss the files R-1a must actually change
- plan-level: yes (PLAN 3.1 "List and writer", 3.5 R-1a, 4, 7, 8). Follow-up class: fix-in-this-PR (plan revision before implementation).
- PLAN 4 lists `scheduleList, scheduleStore, scheduleState` as new and "the 11 DESIGN B3.2 files". All of them already exist on main (Q2 table).
- R-1a must instead modify these:
  - `scheduleActions.ts`: add one `remind` entry to the frozen null-prototype table (`scheduleActions.ts:33-35`).
  - `scheduleState.ts`: add the step from C2.
  - `scheduleRestoreClear.ts`: add the Node clear (C3).
  - `scheduleList.test.ts:101-106`: this test asserts `Object.keys(SCHEDULE_ACTIONS)` equals `[]`. It turns red by design once `remind` lands and must be amended. The other "shipped table" test (`scheduleStore.svelte.test.ts:77-82`) uses `target:{kind:'self'}`, so it stays inert and stays green under the planned `remind` rule.
- Correction: see C1.

### F2 SUBSTANTIVE: no shared way to write the ledger or the `remind` member inside the chain and seal
- plan-level: yes (PLAN 3.1 "State file", "Ledger and delivery key"; 3.2 "Deliver"; 14 OI1 (c)). Follow-up class: fix-in-this-PR.
- `scheduleState.ts` exports only `readScheduleArms` (`:120-134`), `writeScheduleArm` (`:148-176`), `clearScheduleArmsForRestore` (`:185-224`), `scheduleStateSealed` and the test reset. `chain`, `sealed`, `decode`, `copyOwn` and `putState` are module-private (`:37-39`, `:55-84`, `:137-142`).
- PLAN 3.1 says "#2192 writes `v`, `arms`, `ledger`, `remind:{notify}`", and 3.2 makes Tauri delivery "one chain step" (re-read, settled check, post, record). On merged code that can only be built by duplicating the chain, which breaks DESIGN B3.3's "one chain, one seal" (`DESIGN.md:111`, `:113`). The only other route is to change the private internals, and the plan does not say which.
- The R-1a1 handoff (`Agents/stages/2280/STAGE_HANDOFF.md:37`) says neither R-1a nor B-1a "changes ... the state file". That is true of the file format, but R-1a cannot avoid an additive module change.
- Correction: see C2, which states the minimal API and why it does not collide with B-1a.

### F3 EDITORIAL: OI1 (b) is a caller convention, not a branch inside the hash
- The merged `scheduleArmHash(definition, model?)` (`scheduleArmHash.ts:22-43`) adds `model` only when the argument is not `undefined` (`:32-38`). The input is otherwise `{hv:1, item}`, with `item` equal to `toPlainJson(definition)` minus top-level `paused` and `updatedAt` (`:24-31`).
- A `remind` caller that passes no `model` produces exactly PLAN 3.1's `SHA-256(canonicalJson({hv:1, item}))`. It is equivalent byte for byte. `scheduleArmHash.test.ts:18` pins the no-model canonical string.
- Nothing in the shared code branches on `action`. A shared code path (for example a generic Turn-on-again added later by B-1a) could pass `requestTargetIdentity` for every item, and a remind arm would then stop matching.
- R-T4's row "unchanged by a model change" can no longer be stated against the shared function, because `scheduleArmHash.test.ts:24` asserts the opposite. MR84 needs a new target.
- Correction: C4.

### F4 EDITORIAL: PLAN 3.1's inert/unreadable split for a missing target or trigger contradicts the merged reader and DESIGN B3.1
- PLAN 3.1: "Missing target, trigger or text: inert".
- `scheduleList.ts:41-47` makes an entry unreadable (Delete only) when `target` or `trigger` lacks a string `kind`. That matches DESIGN B3.1 (`DESIGN.md:100`). A mistyped `text` is inert at the envelope (`:52-57`). A missing `text`, a missing `conversationId`, `date` or `time`, or another `target.kind`/`repeat.kind`, is the rule's inert.
- R-T1's last row ("broken envelope unreadable") already agrees with the code. Correction: C5.

### F5 EDITORIAL: carry-forwards from R-1a1 are absent from the plan
From `Agents/stages/2280/STAGE_HANDOFF.md:23-34`:
- **E7.** The four `.rtb` clear-failure texts and D1-2b's `clearedNotImported` become inexact once arms exist. R-1a is the first build that creates arms ("Nothing in your current data was changed" while reminders were already disarmed; `Agents/stages/2280/g1-r2.md:79-81`).
- **G2 F2.** `updateSchedule` runs the caller's `change` callback without a `try` (`scheduleStore.ts:150`). A throw escapes, although the writer otherwise "never throws" (`:22-23`).
- **E8.** The forward-format rule for a later state-file version.
- **E3.** `flushed:false` counts as written.
- **R6.** The seal is one boolean.
- Correction: C6.

### F6 EDITORIAL: "four hooks" is now seven paths, and the Node clear must respect the step module's import rule
- PLAN 3.1 ("four hooks") and R-T5 ("both `.rtb` installs and both store2 import commits") predate MC-13401 and MC-13402. The merged step has six call sites covering the seven named paths:
  - `backuplocal.ts:3861` (boot `.bin`)
  - `backuplocal.ts:3922` (page `.bin`; per the comment at `:3928`, the numbered backup shares this commit)
  - `rtbRestoreInstall.ts:339`
  - `rtbBootRestore.ts:345`
  - `storeRestore.ts:317` (restore point)
  - `recoveryController.ts:203` (installPick)
- `scheduleRestoreClear.ts:10-12` states that the module's imports are type-only so that the recovery screen's module graph stays small. #2194 PLAN 5.10 (`Agents/stages/2194/PLAN.md:436-440`) adopts the same rule for B-2a and adds a static-import test row.
- PLAN 3.1 says only "The hooks clear `arms` in the committing browser". Correction: C3.

### F7 EDITORIAL: the baseline-stamp accessor is now a shared contract
- #2194 B-2 intake depends on "the 2192 F5 stamp accessor" and calls its synchronous signature REOPENED (`Agents/stages/2194/PLAN.md:364`, `:375`, `:995`).
- The baseline it reads lives in `context.lineage.base`. Per `saveActive.ts:91-92`, `lineage` is "present for node only", seeded at `bootDispatch.ts:268-271` and `saveLoop.ts:972-975`.
- R-1a's own use is Node only, so that is enough for R-1a. B-2a on Android cannot use a lineage-based accessor as it stands.
- Correction: C7. This is advisory for B-2 and does not block R-1a.

### F8 EDITORIAL: member-level unreadability inside a loaded v1 file is undefined
- `decode` treats a file as unreadable only when `v !== 1` or when `arms` is present and is not a record (`scheduleState.ts:76-78`). A v1 file whose `ledger` or `remind` is an array or a string reads as `loaded`.
- PLAN 3.1 and I-R3 ("unreadable ... data never edited") do not say what the reminder code does with such a member.
- Correction: C2 (refusal rule).

## Q1: the four OI1 amendments against the merged code

| OI1 | Merged code | Stands? |
|---|---|---|
| (a) Unreadable or newer file replaced at the clear by empty v1 plus a readable `remind` | `scheduleState.ts:202-211`: absent writes nothing. A loaded file becomes a copy with `arms:{}`. An unreadable one (`decode` `:63-80`: parse failure, non-object, `v !== 1`, non-record `arms`) becomes `{v:1}`, plus `remind` when that member is a plain object (`:207-209`), then `arms:{}`. Tested: `scheduleState.test.ts:121` ("an unreadable file that holds a plain-object remind keeps it; a remind of another kind is dropped"), `:90` (keeps everything but arms, nested unknown members included). | YES. "Readable" here means a plain object; R-1a's `remind.notify` reader must handle a plain object with a malformed `notify` (F8). |
| (b) Hash branches on `action`; `remind` has no model | `scheduleArmHash.ts:22-43`, with `model` optional and caller-supplied. A remind caller passing no model gives the planned bytes exactly. | YES by convention. It must be enforced at the remind call site (F3, C4). |
| (c) Ledger entries carry `rev` and match by slot and rev through `matchedEntry` | Nothing in the shared code reads or writes `ledger`; `decode` keeps it as an opaque value (`:76-79`), and the clear keeps it on a loaded file (`:206`). `matchedEntry` is R-1a's own `remindLedger.ts`. | The matching rule stands. The write path is missing (F2, C2). |
| (d) The shared writer changes `updatedAt` only through Edit | `updateSchedule` sets `max(now, stored + 1)` (`scheduleStore.ts:151`; tested at `scheduleStore.svelte.test.ts:132`). `setSchedulePaused` keeps it (`:178`, test `:187`). `deleteSchedule` removes the entry. `createSchedule` stores the caller's value. `writeScheduleArm` never touches the list. | YES. A Pause exists in the shared writer (`:169-180`); R-1a's UI must not offer it for `remind`, and no R-1a1 UI exists that could. MR96 is already killed by `:132`. |

**C2 collision check with B-1a (#2194, unmerged).**
- DESIGN B3.3 ledger entries are keyed by item id (`DESIGN.md:110`), and ids are unique across the shared list (`createSchedule` refuses any duplicate id: `scheduleStore.ts:100-102`). Remind and run entries therefore never share a key.
- B-1a's owner/claim rules act only on `state:'claimed'` entries: `release()` (`DESIGN.md:114`), the boot rule (`:120`), and the owner shape `{host, incarnation, instance}` (`Agents/stages/2194/STAGE_HANDOFF.md:30`). A `remind` entry is only ever `notified` or `missed`, so B-1a's sweeps skip it as long as they filter on `state`.
- `day` and `caps` are B-1a's alone.
- A generic read-modify-write step serves claim, settle, day, caps and the `release()` conversion as well. If R-1a lands it first, B-1a reuses it rather than adding a second, parallel helper to the same file.

## Q2: B3.2 rows and hooks already landed (R-1a must not redo them)

| Item | Landed at (merged) | Test already present | Left for R-1a |
|---|---|---|---|
| (1) type | `database.svelte.ts:1023` | n/a | none |
| (2) store2 config root | outside the partitioned fields | `schedulesKind.test.ts:59-78` | none |
| (3) effect 6a dirty tracking (R-T9, MR16) | generic effect | `scheduleDirty.svelte.test.ts:78-91` (the key added after mount, nested edit, pause, delete) | none |
| (4) `.bin` delete and confirm | `backuplocal.ts:424`, `:1453` | `binExportSchedules.svelte.test.ts:425-494` | none |
| (5) `binLeaveOut.ts` | `:46-47`, `:81-82`, `:155-156` | same | none |
| (6) `dataLeaveOutSheet.ts`, en key, locales, MC-13400 label | `:126-127`, `:170` | `dataLeaveOutSheet.test.ts` (adapted per the handoff) | none. Fixtures use `remind` with `target.kind:'self'`, which stays inert under R-1a's rule, so the counts do not change. |
| (7) `.rtb` settings exclusion | `rtb/settingsFields.ts:230` | `settingsExcludesSchedules.test.ts:29-57`, `rtbSettingsRoundTrip.test.ts:434` | none |
| (8) overlay | `importTree.ts:120`, `:357-359`; `importStream.ts:67`; `storeImport.ts:857`, `:950`, `:999`, `:1039` | `binImportSchedules.svelte.test.ts:307-413` (both arms, the boot import, a container kept verbatim) | none |
| (9) no `secretFields` entry | no match for `chedule` in `secretFields*` (grep count 0) | n/a | none |
| Durable key (R-T17, MR15) | `tauriDurableWrite.ts:53` | `tauriDurableWrite.test.ts:125`, `:164-166` | none |
| Seven-path hooks (MR7, MR8) | six call sites listed in F6 | `scheduleRestoreClear.test.ts`, the R-1a1 stage B mutants (36/36 per the handoff, not re-run) | none for the state file |
| Node arm-store clear inside `disarmSchedulesForRestore` | not present (`scheduleRestoreClear.ts:14-16` returns the state clear only) | none | **R-1a** (C3) |
| `remind` rule, ledger/`remind` writes, Node store, `canNotify`, timer, UI, stamp accessor | absent | none | **R-1a** |

Also already covered by R-1a1 tests (reasoning from test names and bodies read; mutants not re-run here):
- MR1, MR2 (writer level), MR3: `scheduleStore.svelte.test.ts:104`, `:117`, `:140`, `:166`.
- MR5, MR6: `scheduleArmHash.test.ts:31`, `:38`.
- MR9: `binExportSchedules`.
- MR10: `binImportSchedules`.
- MR11 (unreadable kept outside the clear): `scheduleState.test.ts:182`.
- MR12: `:90`.
- MR15: `tauriDurableWrite.test.ts:164`.
- MR16: `scheduleDirty`.
- MR96: `scheduleStore.svelte.test.ts:132`.

## Q3: premises

`git diff --stat bc637622b HEAD` over `saveLoop.ts`, `bootDispatch.ts`, `commitKey.ts`, `soleTab.ts`, `storageTabLocks.ts`, `tests/fakeWebLocks.ts`, `gui/notificationPermission.ts`, `platform.ts`, `process/replyNotice.ts` and `dbChangeEffects.svelte.ts` gave empty output: none changed. All paths were confirmed to exist with Glob. Only `tauriDurableWrite.ts` changed (+4/-2, the R-1a1 durable key).

Spot re-reads at HEAD:
- `saveLoop.ts:950-965`: `tree-replaced` when the stamp differs from the baseline, `descends`.
- `saveLoop.ts:972-975`: `seedBaseline`.
- `bootDispatch.ts:267-272`: `baselineOf`.
- `commitKey.ts:156-169`: `withReplaced`, synchronous `replacedStamp`.
- `soleTab.ts:38-45`: `liveLockQuery`.
- `notificationPermission.ts:1-18`: `'denied'` is a status; `readNotificationStatus` never throws.

Stamp writers: `withReplaced` is called at `commit.ts:697`, `:944` (import), `:1083` (restore: covers the restore point and the numbered restore) and `recoveryPick.ts:729` (install). So the F5 marker premise ("only import, restore and install stamp") holds for the MC-13401/13402 paths too. OI5 stays a Gate 2 item.

## Corrections for the plan (numbered)

1. **C1 [REJECT]-class.** Add a "Delta to R-1a1" subsection to 3.1 and 3.5, and rewrite PLAN 4 for R-1a.
   - Modified: `scheduleActions.ts` (one `remind` entry, from a new `remindRule.ts`), `scheduleState.ts` (C2), `scheduleRestoreClear.ts` (C3), `scheduleList.test.ts:101-106` (deliberate amendment).
   - New: `remindRule.ts`, `remindLedger.ts`, `remindArmsLocal.ts`, `remindDue.ts`, `reminderTimer.ts`, `pageCanNotify.ts`, `RemindersSettings.svelte`, the conversation menu entry, the stamp accessor, locales.
   - Drop "the 11 DESIGN B3.2 files" and the `scheduleList`/`scheduleStore`/`scheduleState` "new" entries.
   - In PLAN 7, mark R-T6, R-T7, R-T8, R-T9 and R-T17 as LANDED in R-1a1 (Q2 table), with no new R-1a rows. Keep the R-T5 remind-specific rows (C3) and the R-T3 ledger-transition rows.
   - Reduce R-T2 to the remind-specific rows: Dismiss and Dismiss all, cleanup touching only readable matched items and keeping the others as stored; Turn on again and arm writes never calling the list writer. The generic rows are landed.
   - In PLAN 8, mark MR1-3, 5, 6, 9-12, 15, 16 and 96 "killed by R-1a1 tests (named in Q2)". Retarget MR2 to "a remind cleanup or Dismiss all removes an inert or unreadable entry" (`deleteSchedule` deletes any status by design, `scheduleStore.ts:182-190`).
2. **C2 [REJECT]-class.** Name one additive export in `scheduleState.ts`. Suggested shape:

   `updateScheduleState<T>(step: (state: Readonly<StateObject>) => { write: StateObject | null, result: T }): Promise<{ ok: true, result: T } | { ok: false, reason: 'sealed' | 'unreadable' | 'unsupported' | 'failed' }>`

   - It runs inside `inChain`, re-checks `sealed` inside the step, and is Tauri only, as `writeScheduleArm` is.
   - It refuses an unreadable file with the bytes untouched. It passes the callback a `copyOwn` of the loaded state (or `{v:1}` when absent).
   - The callback is synchronous, so the Tauri deliver step does re-read → settled check → post → record with no `await` in between, as PLAN 3.2 requires. It writes only when the callback returns an object.
   - State the member rule (F8): a `ledger` or `remind` member that is present but not a plain object is unreadable. The reminder code then refuses every write to it, posts nothing, and shows the B2.6 banner; the file bytes stay.
   - The seal refuses ledger and switch writes too (`DESIGN.md:113`: "the seal is the only write ban"), so a deliver step under the seal posts nothing.
   - Record in OI1 that B-1a reuses this step for claim, settle, day, caps and `release()`, and that remind entries never use `state:'claimed'`.
   - Correct the R-1a1 handoff's "neither changes the state file" in R-1a's own stage handoff: the format is unchanged and only the module gains an export.
3. **C3 [EDITORIAL].** Specify the Node clear inside `disarmSchedulesForRestore`:
   - Order: the state clear first (it sets the seal synchronously). Then the Node store clear, loaded through a lazy `import()` so the module's static imports stay type-only, as `scheduleRestoreClear.ts:10-12` and #2194 5.10 already require.
   - The Node clear's own failure (lock rejects, `setItem` throws) calls the state clear's `release()` and answers `ok:false`.
   - No `navigator.locks`, no Node kind, or no stored key: a no-op `ok:true`.
   - Release is one composed `release`.
   - The Node deliver step also checks `scheduleStateSealed()` inside its lock callback.
   - Tests: R-T5 rows for the composition (state ok + Node fail → `ok:false` and the seal lifted; Node no-op on Tauri and on an insecure page) and a static-import row. Replace "four hooks" with the seven paths and six call sites in F6.
4. **C4 [EDITORIAL].** Add `remindArmHash(raw) = scheduleArmHash(raw)` (no second argument) as the only hash entry for every remind arm write and `isArmed` check. Rewrite R-T4's model row as: "the remind path equals the hand-computed `{hv:1,item}` digest and passes no `model`". Retarget MR84: "the remind path passes a model".
5. **C5 [EDITORIAL].** Change PLAN 3.1 to: missing `target`/`trigger` (or their `kind`) is unreadable, Delete only, per `scheduleList.ts:41-47`. A missing `text`, `conversationId`, `date` or `time`, or another `target.kind`/`repeat.kind`, is inert. R-T1 and MR4 are otherwise unchanged.
6. **C6 [EDITORIAL].** Add the R-1a1 carry-forwards to R-1a scope:
   - E7: rewrite the four `.rtb` clear-failure texts and `clearedNotImported` (ui-copy, translator, MC-058), or record each as a known limitation with the maintainer.
   - G2 F2: R-1a's Edit callback either cannot throw or is wrapped.
   - E3, E8, R6: list as inherited known limitations.
7. **C7 [EDITORIAL, advisory for B-2].** Give the PLAN 3.1 F5 accessor a synchronous signature that tells an unknown baseline apart from a known `null` stamp. For example: `currentBaselineStamp(): { known: false } | { known: true, stamp: string | null }`. Note that it reads Node `lineage` (`saveActive.ts:91-92`), so B-2a needs another source on Android.

## Simpler path (advisory, MC-777)

- The C1 and C2 corrections come from sequencing (R-1a1 landed first), not from the subsystem's structure.
- C2's generic step is the smallest mechanism that keeps one chain and one seal for every member. It also removes the need for per-member helpers in R-1a and B-1a.
- No bounded rewrite would remove a failure class here. The g1-r3 OI13 idea (an IndexedDB record for the Node store) stays advisory and is unaffected by this delta.

## Previous-round rebuttals

None addressed to this reviewer: this is a fresh delta review. g1-r3's dispositions (PLAN 16) are not reopened.

## Evidence

- **Reads (Read/Grep at HEAD `f220055ca`).**
  - `src/ts/process/utility/schedules/{scheduleState,scheduleArmHash,scheduleActions,scheduleRestoreClear,scheduleStore,scheduleList}.ts`, all read in full.
  - Test names: `schedules/tests/*.test.ts`, `scheduleDirty.svelte.test.ts` (full), `binExportSchedules`/`binImportSchedules`/`settingsExcludesSchedules`.
  - Hook call sites: `backuplocal.ts:3835-3954`, `storeRestore.ts:290-334`, `recoveryController.ts:185-229`.
  - Store2: `commitKey.ts:145-174`, `saveLoop.ts:948-983`, `bootDispatch.ts:260-275`, `saveActive.ts:84-95`, `soleTab.ts:30-45`, `notificationPermission.ts`, `keyRules.ts:110-169`, `rtb/settingsFields.ts:185-234`.
  - Docs: `DESIGN.md:97-128`; `Agents/stages/2280/STAGE_HANDOFF.md`; `Agents/mc/r1a1.md`; `Agents/stages/2280/g1-r2.md` E7/E8; `Agents/stages/2194/STAGE_HANDOFF.md`; `Agents/stages/2194/PLAN.md` (grep: remind, ledger, stamp, R-1a).
- **Git commands (read-only).** `git merge-base --is-ancestor bc637622b HEAD` (exit 0); `git rev-list --count bc637622b..HEAD` (82); `git diff --stat bc637622b HEAD -- <premise files>` (only `tauriDurableWrite.ts`); `git log --first-parent bc637622b..HEAD` (30 merges listed; `dd4015bcf`, `5b6ca3dbd`, `b832fc921` and `4d235e91f` inspected by `--stat`, and none touches the schedule modules except as recorded).
- **Grep enumerations.**
  - `disarmSchedules|clearSchedules|schedule-arms` in non-test `src/ts`: 18 lines, all listed, COMPLETE. They give six call sites.
  - `withReplaced\(` in non-test `src/ts`: 5 lines (4 callers plus the definition), COMPLETE.
  - `utilitySchedules` in `*.test.ts`: 8 files, COMPLETE.
  - `action: 'remind'` fixtures in tests: 8 lines, COMPLETE. All use `target.kind:'self'` except `scheduleList.test.ts:103`, which uses the default `entry()`, also `self`.
- **Executed.** Nothing beyond the git and grep commands above. Vitest was not run: the worktree has no `node_modules` (`Test-Path node_modules` returned False), and installing is outside this role. Statements that a test covers a mutant are REASONING from test bodies and names, not mutant runs.

## Open items
- The numbered-backup restore path was identified through the comment at `backuplocal.ts:3928` ("the old numbered backup shares the commit") and was not traced further. That is enough for C3, because the Node clear sits inside the shared step.
- Whether B-1a accepts C2's step shape is lane A's question (OI1).

## Artifacts
- This report only: `C:\Users\yor42\AppData\Local\Temp\r1a-scratch\g1-delta.md`. No other scratch files; no repository writes.
