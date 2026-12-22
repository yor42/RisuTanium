STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan S3b-1a (#2607): schedule `tools`/`onException` members, arm `auth`, card switches, Tauri skip, Android refusal

Designer `nodes3b1a-design-1`, 2026-12-22. Base: worktree `.claude/worktrees/nodes3b1a`, `origin/main` `498b3ed58` (S3a-2 #2714 merged). Source authority: plan r4 `Agents/stages/2454/PLAN-S3b-S4a.md` S3b-1a (`:116-122`), invariants 3/4/8/9 (`:163-173`), A9-A13 (`:179`), T3b rows (`:216-226`), mutants (`:275-281`); ADVISOR `:76`. Paths: `Sch/` = `src/ts/process/utility/schedules/`. All line numbers below are this base.

## Summary

- Additive, hash-compatible item members `tools: true` and `onException: 'deny'|'skip'|'notify'`; entries without them keep their hashes byte for byte. A present non-`true` `tools` or non-string `onException` makes the entry inert; an absent or unknown string `onException` reads `deny`.
- Optional arm member `auth: {tools: true, files: boolean}`, written only through `writeArm` -> `makeArm`; never hashed, emptied with `arms` by both restore clears, malformed or `files` alone reads off.
- Tauri/Android page runner skips a `tools:true` item before the claim and reports it; the Android preparer refuses it before any preview.
- Card: "May use tools", "File operations", "If a step isn't allowed" (three options), shown only when the new async seam `scheduleToolHost()` holds and the conversation has an assistant (QS-1a). `fileOperationsAvailable()` is `() => false`. One Save writes the members and the arm `auth`.
- Ships dark: `nodeCommandsOpen()` stays false (MC-14540) and `utilityAvailable()` excludes Node pages, so nothing new is visible in production.
- Two deviations from r4, both reasoned below: D-1 a new refusal/skip code `tools-marked` instead of reusing `needs-tools` (copy correctness); D-2 `scheduleToolHost()` is async (module-graph rule).
- No regression reproducer: every row is a new rule or a guard, DESIGNED, NOT DEMONSTRATED.
- Open: QS-1a (switches in a conversation with no assistant). Blocks only the card's show condition.

## Requirements and scope

In: r4 S3b-1a; MC-14240 (row only narrows; record carries no grant), MC-14241/14693 (two switches; no delete/transfer/execution), MC-14242/14697 (deny/skip/notify; pause not offered before #2323), MC-14243/14766 (restore clears; card says so), MC-14633 (older build re-arms tool-free), MC-13931 (skipped is reported), MC-14213 (arms device-local, cleared on restore), MC-14826 (P4 limits stated on the card), MC-058 (en + 7), MC-175/MC-223.
Out: S3b-1b (grant writes, epoch, `fileOperationsAvailable` wiring), S3b-2 (any tool execution, `tools requested` stays on the Node runner, `exception-report`), HTTP MCP for schedules (MC-14824 scope cut, #2612), own unattended limit (MC-14826 scope cut, #2613), pause (#2323), Tauri/Android tool runs (#2322). No theme data-part, no `src/styles.css` edit.

## Approach and stages (ordered implementation steps)

One PR, one stage. Steps in dependency order:

1. **Readers** (`Sch/scheduleRunRule.ts`). In `runRule.read` (`:57-76`), after the `run`/`text` check (`:68-70`): `Object.hasOwn(raw,'tools') && raw.tools !== true` -> `inert`; `Object.hasOwn(raw,'onException') && typeof raw.onException !== 'string'` -> `inert`. Export `type ScheduleOnException = 'deny'|'skip'|'notify'`, `runToolsOf(raw): boolean` (`raw.tools === true`) and `runOnExceptionOf(raw): ScheduleOnException` (`'skip'`/`'notify'` as is, every other value `'deny'`). Module keeps importing types only. Update the header comment (`:4-12`) to name the two members.
2. **Arm auth type and reader** (`Sch/scheduleState.ts`). `ScheduleArm` (`:31`) gains `auth?: ScheduleArmAuth`; export `type ScheduleArmAuth = {tools: boolean, files: boolean}`, `ARM_AUTH_OFF`, and pure `armAuthOf(arm: unknown): ScheduleArmAuth`: off unless `arm.auth` is a plain object with `tools === true` and `files` absent or boolean; then `{tools:true, files: files === true}`. So `{files:true}` alone, `{tools:'yes'}`, `{tools:true, files:'x'}` and a non-object all read off. `armsOf` (`:108-119`, copy at `:114`) adds `auth` when `armAuthOf(arm).tools`. `isArm` (`:102-105`) unchanged. Header comment (`:11`) names `auth?`. Restore clears need no code: Tauri sets `arms` to an empty map (`:505`), Node `nodeClear` likewise (`Sch/scheduleStateNode.ts:417`); both drop `auth` with its arm.
3. **Constructor** (`Sch/scheduleArmHash.ts`). `makeArm(hash, at, auth?: ScheduleArmAuth)` (`:67-69`) returns `{hv:1, hash, at}` unless `auth?.tools === true`, then `{hv:1, hash, at, auth:{tools:true, files: auth.files === true}}`. `scheduleArmHashInput(definition, model)` (`:26-47`) and `isArmed` (`:59-65`, reads `hv/hash/at` only) unchanged: `auth` can never reach the hash.
4. **Commands** (`Sch/runCommands.ts`).
   - `export type RunAuthorityInput = {tools: boolean, files: boolean, onException: ScheduleOnException}`; `RunInput` (`:69`) and `RunEditValues` (`:334`) gain optional `authority?`. Absent = "this page sets no authority" (every non-tool host).
   - `RunFields` (`:95-103`) gains `tools: boolean`, `onException: ScheduleOnException`, filled in `readRunFields` (`:117-129`) by the step 1 readers.
   - `buildRunItem` (`:363-375`): with `authority?.tools` adds `tools: true, onException`; otherwise the object is exactly today's (golden).
   - `applyRunEdit` (`:340-360`): `authority === undefined` touches neither member; `tools` on sets `tools:true` and `onException`; `tools` off deletes both. Never writes `files` or `auth` into the item.
   - `writeArm(id, hash, at, auth?)` (`:419-425`) passes `auth` to `makeArm`; it stays the only arm writer of runs. `createRunInner` (`:496`) and `editRunInner` (`:586`) pass `authorityAuth(values.authority)` = `{tools:true, files}` only when `authority?.tools`, else `undefined`. Arm before item order unchanged (`:494-514`, `:584-597`), so one Save writes members and `auth`, and a failure between them leaves an orphan arm or a "Needs confirmation" row whose `auth` is not honoured (hash mismatch).
   - Listing prefill: `RunViewRead` (`:210`) gains `auth: ScheduleArmAuth` = `isArmed(arm, armHash) ? armAuthOf(arm) : ARM_AUTH_OFF` (`:261`); `withHostView` copier (`:994`) carries `view.auth`; `RunListEntry` (`:956-968`) gains `auth`, set in `listRuns` (`:1059-1062`). An unconfirmed row prefills off.
   - `PrepareRunResult` (`:698`) gains `assistantName: string | null` from `scheduleBoundAssistant(saved.record)` in `prepareRun` (`:701-720`), so the card names the assistant (C10) with no second call.
5. **Seam** (new `Sch/scheduleToolHost.ts`). `scheduleToolHost(): Promise<boolean>`: `getAppStoreKind() === 'node'` (lazy `import('src/ts/storage/store/appStore')`, as `runsSupported` does at `:135-142`), `getPageStorageMode().kind === 'store2'`, and `(await import('./scheduleStateNode')).nodeCommandsOpen()`; any throw -> false. `fileOperationsAvailable(): boolean` returns `false` (S3b-1b rewires). `fileOperationLimits(): Promise<{changes:number, megabytes:number}>` from `readFolderChangeLimit()` (`src/ts/process/mcp/folder/folderTier.ts:140`, default/min/max `:29-31`) and `FOLDER_UNDO_BLOB_MAX` (`folderUndoPlan.ts:13`) / 2^20, both imported lazily. **D-2:** r4 implied a synchronous seam; `scheduleModuleGraph.test.ts:65-69` forbids any `Sch/*.ts` value import of `./scheduleStateNode`, so the seam is async with a dynamic import.
6. **Hosts without tools.**
   - Page runner (`Sch/scheduledRun.ts`): `Item` gains `tools` from `runToolsOf(raw)` in `readItem` (`:192-215`). `staticReason` (`:279-308`) returns `'tools-marked'` when `item.tools && seams.nodeRunner === undefined`, placed after the `preset` check (`:290-292`) and before `needs-confirmation` (`:293-295`), so an unconfirmed tools item names the reason that still holds after confirming. `handleDue` records it `skipped` at `:370-373`, before grace, waits and `port.claim` (`:416`); `record` reports through `seams.outcomes` (MC-13931). The Node runner is untouched: a `tools:true` item there still meets `tools requested` (`:641`, `:669`) until S3b-2 (r4 `:122`; unreachable while commands are closed). Update the header comment (`:59-60`).
   - Android preparer (`Sch/schedulePrepare.ts`): after the conversation check (`:308-311`), before the stamp, `if (runToolsOf(item.raw)) return refuse('tools-marked')`, so no key unwrap or preview happens. The existing `needs-tools` (`:439-441`, body carries tools or MCP route) keeps its meaning. The entry copies only `hv/hash/at` (`:482`): `auth` never reaches native.
   - `PrepareRefusal` (`Sch/scheduledRequestRest.ts:63-70`) gains `'tools-marked'` (final, not transient `:76`).
   - **D-1:** r4/sizing say `refuse('needs-tools')`, but `PREPARE_GROUP['needs-tools']` is `'connection'` (`Sch/runCopy.ts:181`), whose text is "This connection can't be used for scheduled runs" (`en.ts:5093`), false for a tools-marked schedule. One new code for both hosts keeps cause and copy true.
7. **Copy routing** (`Sch/runCopy.ts`). `PrepareGroup` (`:174`) gains `'tools'`; `PREPARE_GROUP` (`:177-187`) maps `'tools-marked': 'tools'`; `prepareRefusedText` (`:194-203`) adds the case; `outcomeHeadlineFor` (`:149-161`) adds `case 'tools-marked'` under `skipped`.
8. **Card** (`src/lib/Utility/ScheduleRunCard.svelte`). Props: `editing` (`:14`) gains optional `auth?: ScheduleArmAuth`. State: `toolHost` (from the existing `$effect` `:61-80`, awaiting `scheduleToolHost()` beside `prepareRun`), `assistantName`, `tools`, `files`, `onException` (start values from `editing.fields` and `editing.auth`, `:34-46`; new runs: off, off, `deny`). Shown only when `toolHost && assistantName !== null` (QS-1a): a `CheckInput` "May use tools" with the C10 note; a radio group "If a step isn't allowed" (three options, same peer-radio markup as the repeat group `:169-179`), disabled while tools is off; "File operations" only when `fileOperationsAvailable()`, disabled while tools is off, with its note and, when on, the limits line from `fileOperationLimits()`. Save (`:118`) adds `authority: {tools, files: tools && files && fileOperationsAvailable(), onException}` only when the controls are shown; otherwise the input is exactly today's. Wrappers carry `data-testid` only (no `data-part`, so `src/ts/themePack/areaParts.ts` is untouched); theme colors only (`text-textcolor2`, `text-draculared`, `border-darkborderc`).
9. **Settings list** (`src/lib/Setting/Pages/ScheduledRunsSection.svelte:200-204`): `openCard` passes `auth: entry.auth`.
10. **Locales**: en keys below, then the translator writes ko, cn, zh-Hant, ja, vi, de, es in the same PR (MC-058).
11. Tests (below), mutants, `node node_modules/vitest/vitest.mjs run <files>` from the worktree, `pnpm check`.

## Proposed en.ts keys (`scheduledRuns`, `en.ts:5074`)

Placed after `outcomeSkippedOutboxFull` (`:5086`), `prepareRefusedPageOnly` (`:5094`) and `limitsInForce` (`:5149`) respectively. 11 keys, 4 functions.

| Key | English |
|---|---|
| `outcomeSkippedTools` | `"Scheduled run skipped: runs that use tools can't run on this device"` |
| `prepareRefusedTools` | `"Scheduled runs that use tools can't run on this device"` |
| `cardToolsLabel` | `'May use tools'` |
| `cardToolsNote` | `(assistant: string) => \`Runs with nobody present, using the permissions ${assistant} has in its settings on this server. A restore turns them off.\`` |
| `cardExceptionLabel` | `"If a step isn't allowed"` |
| `cardExceptionDeny` | `'Skip it and report'` |
| `cardExceptionSkip` | `'Skip it without reporting'` |
| `cardExceptionNotify` | `'Skip it, report and notify me'` |
| `cardFilesLabel` | `'File operations'` |
| `cardFilesNote` | `(assistant: string) => \`Read, create, change and move files in ${assistant}'s workspace. The workspace must be on.\`` |
| `cardFilesLimits` | `(changes: number, megabytes: number) => \`At most ${changes} file changes per run. Files over ${megabytes} MB, moves included, and program or script files are refused. Files are never deleted.\`` |

C10 is met by the tools note (assistant named, its settings, per server, nobody present, cleared by a restore) and the files note (workspace on). The schedule has no name of its own; the card is the schedule's own card (title `cardTitle`/`cardEditTitle`). Labels follow MC-14697 semantics: in all three options the run continues; only deny and notify report. Copy is reviewed at Gate 2 under ui-copy.

## Expected files

Production: `Sch/scheduleRunRule.ts`, `Sch/scheduleState.ts`, `Sch/scheduleArmHash.ts`, `Sch/runCommands.ts`, `Sch/scheduledRun.ts`, `Sch/schedulePrepare.ts`, `Sch/scheduledRequestRest.ts`, `Sch/runCopy.ts`, `Sch/scheduleToolHost.ts` (new), `src/lib/Utility/ScheduleRunCard.svelte`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `src/lang/en.ts`, `ko.ts`, `cn.ts`, `zh-Hant.ts`, `ja.ts`, `vi.ts`, `de.ts`, `es.ts`. Not changed: `Sch/scheduleRecordGuard.ts` (no fragment matches `tools`, `onException`, `auth`, `files`; `:15-21`), `scheduleStateNode.ts`, server files, `areaParts.ts`, `src/styles.css`.
Tests: `Sch/tests/scheduleRunRule.test.ts`, `scheduleArmHash.test.ts`, `scheduleRecordGuard.test.ts` (+ `scheduleRecordGuardWrites.svelte.test.ts`), `runCommandsStateFile.test.ts`, `runCommands.test.ts`, `scheduleState.test.ts`, `scheduleStateNodeServer.test.ts`, `scheduleRestoreClear.test.ts`, `scheduleRestoreClearNode.test.ts`, `scheduledRun.test.ts` (harness `scheduledRunHarness.ts`), `schedulePrepareRefusals.test.ts`, `runCopy.test.ts`, new `scheduleToolHost.test.ts`, `src/lib/Utility/ScheduleRunCard.svelte.test.ts`, `src/lang/localeParity.test.ts`. Estimate 230-340 prod / 400-540 test lines.

## Invariants and compatibility

1. An item without the members hashes as at base; `auth` is never an input of `scheduleArmHashInput` (no arm parameter).
2. A schedule record never carries a grant, handle, alias or approval (MC-13207, MC-14240): `files` and `auth` live only in the device-local arm; the guard still refuses the four fragments.
3. `auth` is written only by `writeArm` -> `makeArm`; `files` is never true without `tools`; anything malformed reads off; a restore clear removes it with `arms` (MC-14213, MC-14243).
4. A host that runs no tools never runs a tools-marked item: Tauri/Android page skips before the claim and reports; the Android preparer refuses before a preview.
5. Nothing new is visible or writable in production: `nodeCommandsOpen()` false (MC-14540), Node excluded by `utilityAvailable()` (`utilityConversation.svelte.ts:598-600`); `fileOperationsAvailable()` false.
6. No provider check anywhere (MC-14640).
7. **`.bin`/`.rtb`.** `utilitySchedules` is removed from the `.bin` (`src/ts/drive/backuplocal.ts:433`) and carried by the full `.rtb` only (`rtb/settingsFields.ts:240`), so upstream never sees the members (MC-175, MC-223 untouched; upstream-to-fork import unaffected). In a `.rtb` the members are additive JSON inside an existing fork-only entry; older fork builds keep unknown members and read the entry (`scheduleRunRule.ts:11`), hash them consistently, and run it tool-free once re-armed (MC-14633). Arms are in `consent/schedule-state.json`, never in a backup (`scheduleState.ts:9`); native never reads that file (no match for `schedule-state` in `src-tauri` Kotlin/Rust/Java). No migration: absent `auth` reads off, an older build's `isArmed` ignores it and its arm writes copy other ids verbatim (`:262`, `:287`), so live Android MVP data reads unchanged (MC-350).

## Acceptance scenarios

A9 an item built without the members hashes to the base golden; setting either member changes the hash and Save re-arms the new one; an arm with `auth` hashes and checks (`isArmed`) as without. A10 `grant*`, `handle*`, `alias*`, `approv*` still refused; `tools`, `onException`, `auth`, `files` pass, including real `buildRunItem`/`writeArm` output. A11 `auth` written only with the arm, read back by `armsOf` and the listing, malformed or `files` alone reads off, unconfirmed rows prefill off, both restore clears remove it. A12 Tauri/Android page skips `tools:true` with `tools-marked` before the claim and reports it with its own headline; the Android preparer refuses it before any preview with its own notice; the Node runner path is unchanged. A13 switches appear only with `scheduleToolHost()` true and an assistant; "File operations" only with the seam true, disabled and sent false while tools is off; the limits line states the setting's limit, 5 MB, script names and no deletes; on any other host Save sends today's input.

## Required tests

Classes: RR regression reproducer, NR new rule, CG compatibility guard. No RR exists (no pre-fix defect; every behaviour is new). NR rows whose imports exist at base must still be shown red on an assertion at base (not an import error) before green; rows on new exports (`scheduleToolHost`, `armAuthOf`) are NR without a base run. Every row DESIGNED, NOT DEMONSTRATED. Fixtures come from the real producers (`buildRunItem` through `createRun`/`editRun`, `writeArm` through the real state file) (MC-329).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T3b-1 | `createRun` without authority (fixed `now`, `newId`, zone) stores an arm whose hash equals a literal computed at `498b3ed58`; with `tools` on, and with `onException` `skip` vs `deny`, the hash differs; page (`runArmHashOf`) and runner (`readItem` input via harness) agree; an arm with `auth:{tools:true,files:true}` written by the real `writeArm` keeps the same hash and `isArmed` | CG (golden half: passes before and after) + NR | golden: n/a; NR half fails at base on the assertion that the stored item has `tools` (createRun ignores `authority`) | `runCommandsStateFile.test.ts`, real store, real runner |
| T3b-2 | `runRule.read`: `onException` absent, `'pause'`, `''` readable and `runOnExceptionOf` = `deny`; `skip`/`notify` kept; `onException: 1`/`null`/`{}` inert; `tools: false`/`'true'`/`null` inert; `tools: true` readable; unknown members still readable | NR (CG: unknown-member row) | base: `{onException:1}` reads `readable` (assertion failure) | unit |
| T3b-3 | `isForbiddenMemberName` false for `tools`, `onException`, `auth`, `files`; existing forbidden rows (`scheduleRecordGuard.test.ts:10-13`) stay green; `introducedForbidden` over a real `createRun` item with authority and a real state file with an `auth` arm is empty | CG (refusal rows) + NR | allowed rows pass at base too (CG); real-output row needs the producer change | guard unit; real producers |
| T3b-9 | `armAuthOf` table (`{tools:true}`, `{tools:true,files:true}`, `{files:true}`, `{tools:'yes'}`, `{tools:true,files:'x'}`, `null`, array); `makeArm` never writes `files:true` without `tools`; `readScheduleArms`/`armsOf` returns `auth` on Tauri; Node arm write through `nodeServerFixture` keeps `auth`; Tauri and Node restore clears leave no `auth` (existing clear suites green) | NR + CG | n/a (new exports) | `scheduleState.test.ts`, `scheduleStateNodeServer.test.ts`, clear suites |
| T3b-10 | Tauri page (harness): an armed item created by `createRun` with `tools` on is recorded `skipped`/`tools-marked` at its slot; `port.claim` and `request` spies at zero; outcome report emitted; an unarmed tools item reports `tools-marked`, not `needs-confirmation`. Node runner seam: the same item is not skipped `tools-marked` (CG). Same item without tools runs (existing rows) | NR + CG | base: the item runs (claim called, ledger `done`) - assertion failure | `scheduledRunHarness.ts` |
| T3b-10b | Preparer: armed `tools:true` item refused `tools-marked` with zero preview requests and no key read; without the member prepares as today | NR + CG | base: refusal is not `tools-marked` (it prepares or refuses later) | `schedulePrepareHarness.ts`, `schedulePrepareRefusals.test.ts` |
| T3b-31 | Commands: `createRun` with `{tools:true, files:true, onException:'notify'}` writes item `tools`/`onException` (no `files`, no `auth` in the item) and arm `auth:{tools:true,files:true}`; `files` with tools off writes neither; `editRun` with `authority` undefined keeps both members and writes an arm without `auth`; `tools` off deletes both members; the item hash is the same with `files` on or off | NR | base: no members written (assertion failure) | `runCommandsStateFile.test.ts` |
| T3b-32 | `listRuns`: an active row carries the arm's `auth`; a needs-confirmation row whose stale arm has `auth` carries off | NR | n/a (new member) | state-file fixture |
| T3b-33 | `prepareGroupOf('tools-marked')` = `tools` with `prepareRefusedTools`; `needs-tools` stays `connection`; `outcomeHeadlineFor('skipped','tools-marked')` = `outcomeSkippedTools` | NR + CG | base: `generic` (assertion failure) | `runCopy.test.ts` |
| T3b-34 | `scheduleToolHost()`: true only with store kind `node`, mode `store2` and `setNodeCommandsOpenForTests(true)`; false for `tauri`, read-only mode, gate closed, a throwing store; `fileOperationsAvailable()` false; graph test `:65-69` stays green | NR + CG | n/a (new module) | injected app store, mode setter |
| T3b-14 | Card (jsdom, `scheduleToolHost` and `prepareRun` mocked): no tool host or no assistant: no switches and `createRun` called exactly as today; tool host + assistant: switches present, exception options disabled while tools off; `fileOperationsAvailable` false: no "File operations"; mocked true: present, disabled while tools off, limits line with the mocked limit; turning tools off after checking files sends `files:false`; Save sends `authority` once; edit prefill from `fields` and `auth` | NR + CG (non-host rows pass before and after) | non-host rows: CG | `ScheduleRunCard.svelte.test.ts` |
| T3b-15 | Locale parity for the 11 keys | CG | n/a | `localeParity.test.ts` |

## Mutants to kill

Applied one at a time in a scratch copy of the worktree under `%TEMP%` (never in the worktree), each a single-expression edit, reverted after the run.

| Mutant (how applied) | Must fail |
|---|---|
| `buildRunItem` always adds `onException:'deny'` | T3b-1 (golden) |
| `buildRunItem` drops `onException` | T3b-1, T3b-31 |
| `files` or `auth` copied into the item | T3b-31, T3b-3 |
| `scheduleArmHashInput` gains an `auth` input (thread `makeArm`'s auth into `runArmHashOf`) | T3b-1 (arm-with-`auth` row) |
| `runOnExceptionOf` default `'skip'` | T3b-2 |
| `runRule.read` drops the non-string `onException` or non-`true` `tools` check | T3b-2 |
| `applyRunEdit` deletes members when `authority` is undefined; or keeps them when tools is off | T3b-31 |
| Guard fragments trimmed | `scheduleRecordGuard.test.ts:10-13` |
| `armsOf` copies only `hv/hash/at` | T3b-9 |
| `armAuthOf` reads `files` alone on, or a malformed `files` as off-but-tools-on | T3b-9 |
| `makeArm` writes `files` whatever `tools` | T3b-9, T3b-31 |
| `writeArm` ignores `auth` | T3b-31 |
| Listing reads `auth` without `isArmed` | T3b-32 |
| `staticReason` check removed, or moved after the claim (into the stretch) | T3b-10 |
| Skip applied on the Node runner too | T3b-10 (Node row) |
| Preparer check removed, or placed after the preview | T3b-10b |
| `tools-marked` grouped `connection` | T3b-33 |
| `scheduleToolHost` ignores `nodeCommandsOpen()` or the store kind | T3b-34 |
| `scheduleToolHost` value-imports `./scheduleStateNode` | `scheduleModuleGraph.test.ts:65-69` |
| Card: `files` sent with tools off; "File operations" shown with the seam false; switches shown without tool host; `authority` sent on a non-tool host | T3b-14 |

## Risks and trade-offs

- D-1 and D-2 depart from r4's literal text; Gate 1 judges them. Fallback for D-1: reuse `needs-tools` and accept the connection copy.
- Editing on a tool host an item whose `onException` is a newer build's string shows `deny` and Save writes `deny`: the person confirms what the card shows.
- A tools item on Tauri/Android is skipped and reported at every slot until edited (as other static reasons); Run now is not offered for it (`RUN_NOW_SKIP_REASONS`, `scheduleLedger.ts:212`).
- Android may show both a preparer notice (hidden) and a skip toast (visible) for one item, as other static reasons can.
- "Needs confirmation" rows prefill file operations off; the person sets it again when confirming.
- The card adds an async seam call; switches appear after it resolves (as the "Runs with" line does).

## Premises

- REOPENED (this pass, base `498b3ed58`): every `file:line` above in `Sch/scheduleRunRule.ts`, `scheduleArmHash.ts`, `scheduleRecordGuard.ts`, `scheduleState.ts` (`:1-150`, `:225-298`, `:466-519`), `runCommands.ts` (`:1-610`, `:690-720`, `:940-1065`), `scheduledRun.ts` (`:40-80`, `:180-680`), `schedulePrepare.ts` (`:270-485`), `scheduledRequestRest.ts:55-85`, `runCopy.ts:120-209`, `runNotices.ts:150-193`, `scheduleStateNode.ts:40-99`, `:417`, `remindArmsLocal.ts:1-30`, `:200-224`, `ScheduleRunCard.svelte` (whole), `ScheduledRunsSection.svelte:190-214`, `scheduleModuleGraph.test.ts:60-80`, `scheduleRecordGuard.test.ts:1-25`, `ScheduleRunCard.svelte.test.ts:1-70`, `en.ts:5074-5183`, `platform.ts:1-25`, `pageStorageMode.ts:1-40`, `appStore.ts:47`, `:90-96`, `utilityConversation.svelte.ts:594-600`, `folderTier.ts:27-31`, `:140`, `folderUndoPlan.ts:13`, `backuplocal.ts:433`, `settingsFields.ts:240`; MC-14240..14243, 14633, 14693, 14697, 14213, 14217, 14540, 14640, 14641, 13931, 14823..14829, 14950..14956; S3a-2 handoff.
- REOPENED, server: `server/node/scheduleState.cjs` treats the doc as opaque (no `arms` reference); native: no `schedule-state` reader in `src-tauri` sources.
- INHERITED FROM r4/Gate 1 r1 (CONFIRMED there, rechecked here at new lines): hash covers the whole item; `isArmed` ignores extra members; guard fragments.
- UNVERIFIED: whether every Node page is a store2 page (the seam checks it anyway); exact red-on-base behaviour of each NR row (implementer records).

## Open items

- **QS-1a (product; blocks only the card's show condition).** "A schedule's tool switches narrow what its assistant may do. Should they appear for a scheduled run in a Utility conversation that has no assistant?" (a) Only in conversations with an assistant **(Recommended)** [product ruling]; (b) "May use tools" everywhere, "File operations" only with an assistant [product ruling]; (c) Not in this ticket, build later [scope cut]. The plan implements (a); (b) drops `assistantName !== null` from the tools row and needs a no-assistant variant of `cardToolsNote`.
- D-1/D-2 for Gate 1 (not product).
- Translator dispatch for the 11 keys (MC-058); Gate 2 copy review under ui-copy.
- Reviewer: `opus-reviewer` (persisted member, arm format).
- Artifacts: this file and `issue2607.txt` in `%TEMP%\risu-b715\nodes3b1a\`. No repository write, no git or index operation.
