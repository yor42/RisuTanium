STATUS: PLAN READY

# #2451 S2 plan r1: Node backend seam for the schedule state (stage S2 of #2395)

Designer, 2026-12-21. Worktree `nodes2` at `1d237a8b2` (origin/main, clean per brief). Read only; nothing executed. `S/` = `src/ts/process/utility/schedules/`. Labels: VERIFIED (opened at the cited lines), INFERRED, DESIGNED NOT DEMONSTRATED (DND). Premise tags: REOPENED / INHERITED FROM SIZING (D0 r4).

## Summary

- One Node backend module, `S/scheduleStateNode.ts`, loaded on demand from `S/scheduleState.ts`. It gives `updateScheduleState`, `patchScheduleState`, `writeScheduleArm` and the restore clear a GET, decide, PUT loop against S1's `/api/schedule/state`. The loop re-decides up to 5 times, reads back on an indeterminate answer through `?writeId`, then answers `failed`. Tauri is byte-for-byte unchanged.
- Notices (same-CAS displaced reports, `clock:` items, 8/200 cap, `more`) live in a pure module, `S/scheduleNotices.ts`. A Node viewer poller, `S/scheduleNoticeViewer.ts`, polls `?since` every 5 s while visible, shows notices and removes them in one CAS. `notify` for the runner seam answers true only after a confirmed write (S3a wires it).
- Stop mark `cancels[id]={slot,slotAt}` is set only while id is `claimed` for that slot and is removed by settle and by both conversions. The Node clear writes `arms:{}` and `restoreGen+1` and keeps the ledger. It follows the F28 order.
- **Gate kept closed (MC-14217, P5):** command writes (`patchScheduleState`, `writeScheduleArm`) on Node still answer `unsupported` in production. Without that, the Settings "Scheduled runs" section (`ScheduledRunsSection.svelte:82`) would go live on Node pages in S2 (finding F-1 below).
- Size: prod about 560-680 lines (plus 1 en key and 7 locale lines). That is above the D0 400-550 band, because D0 did not count the gate, the viewer drain wiring or the adaptation of 2 existing Node test files. Tests about 1,000-1,200 lines. Tier 2, `opus-reviewer`.
- Product questions: none decision-critical (section 8).

## 1. Requirements and scope

In: D0 sec 3 obligations 1-6; CAS plus `writeId` read-back; notices, `more` (F25) and the confirmed notify seam; viewer poll and removal; the Stop mark; the Node clear (F28 order, caps rules); `ID_KEYED_MEMBERS = ['arms','ledger','cancels','notices']`; Tauri unchanged (T2-1/T2-1b).

Out (S3a/S3b/S4): runner role and boot, `noteAttempt` answering `cancelled` from a mark, the runner's 2 s cancel/restore poll and its `restoreGen` compare, enrol and heartbeat, the authority model (MC-14240..14243 untouched: no member here carries a grant, handle or approval, and the guard enforces that), headless prompts, the supervisor, the tools member, `onException`, opening the Node gate, and non-holder reason copy (S4b).

Seam-only items S2 exports without a production caller: `createNodeNoticeNotifier` (S3a wires it into `scheduledRun.ts:70,676-677`) and the Node claim port behaviour (the port is created only by the Tauri boot today, `scheduledRunBoot.ts:147-154`).

## 2. Premises from merged code (VERIFIED, REOPENED)

Server (`server/node/scheduleState.cjs`, `server.cjs`):
- **PUT body.** `{kind,ifRev,writeId,doc,replaceUnreadable?}`. Kinds are `change|notice|restore-clear` (`:21`, `:100-121`). `writeId` is 32 lowercase hex. `replaceUnreadable` is accepted only on restore-clear. `kind` changes nothing except the restore-clear absent rule and the 423 body.
- **Restore-clear of an absent file.** 200 `{rev,written:false}` before `lease.ensure()` (`:387-401`). F28 also holds server-side.
- **Lock.** A non-holder answers 423 `{error:'schedule-lock',code:'schedule-lock',kind,reason:'not-holder'|'fenced'|'lost'}` (`:380-382`, `:403-413`). A lock I/O error answers 500 `schedule-lock-io`.
- **409.** 409 `schedule-rev` `{rev,mode}` with no doc (`:420-422`, guard `:368-376`). 409 `schedule-unreadable` (`:423-425`). 413 `schedule-too-large` (`:430-432`); express also answers 413 above 4 MiB (`server.cjs:2323`).
- **Equal doc.** No rename. The `writeId` is recorded at the *current* rev and the answer is `{rev,flushed,unchanged:true}` (`:434-445`).
- **Commit point.** The rename (`:467-482`). After it, a directory-sync throw answers 500 `{code:'schedule-flush-failed',rev,applied:true}` (`:314-323`). A temp or rename failure answers 500 `schedule-write-failed`, not applied (`:447-473`). A 200 is `{rev,flushed}`, and `flushed:false` is a warning only.
- **GET.** `{mode,rev,doc|null,holder}`; `?since=rev` gives `{same:true}`; `?writeId` gives `{applied,rev,holder}`; 500 `schedule-io` (`:251-275`). Off the holder, an absent or unreadable file reports rev 0 (`:243-249`). The writeId set keeps 64 entries and lives in memory only (`:20`, `:277-283`), so it is lost on restart.
- **Routes.** Caps `scheduleState:1, scheduleLock:1, scheduleRunner:false` (`server.cjs:2300-2306`). GET and PUT at `:2310-2332` send `no-store`. Limiter 600/min (`:744-752`). Unauthenticated requests get 400 (`nodeScheduleRoutes.test.ts:115`).
- **Windows risk** (`Agents/stages/2450/STAGE_HANDOFF.md:26`). A second process reading the file can make the holder's rename fail with EPERM, which answers 500 `schedule-write-failed` with nothing applied. **Decision:** the page treats every 5xx except `flush-failed`+`applied:true` as indeterminate and reads back. `applied:false` re-decides inside the 5-attempt budget. No special case, no server change. It happens only while a second process exists (F4 window).

Page:
- `S/scheduleState.ts`. `ID_KEYED_MEMBERS` `:145`; `putState` with guard and `'unconditional'` `:152-162`. The Tauri gate (`getAppStoreKind() !== 'tauri'`) is at `:177`, `:226` and `:284`. Encode check `:252-255`. `updateScheduleState` `:272-308`: `after` only on the completed path, `onEnd` in `finally`. Clear `:317-356`, absent rule `:335-337`. The chain and seal are page-local (`:45-47`).
- Accumulators that live outside `decide`:
  - `claim`: `dropped` (`S/scheduleClaimPort.ts:259,304,311`).
  - `recordOutcome`: `dropped` (`:390,408,413`).
  - `resolveAbandonedClaims`: `settled` (`:422,448,458`).
  - `convertStrandedClaims`: `reports` and `settled` (`S/scheduleClaimRegistry.ts:123-124`).
  - The report store keeps its accumulators inside `decide` (`S/scheduleReportStore.ts:50-100`), so it needs no change.
- `lookSlot` answers `resolved` before any owner check (`S/scheduleClaimPort.ts:107-109`).
- **F-1.** Two paths reach the Settings section on Node pages today:
  - `readRunState` and every switch, caps and arm command go through `patchScheduleState`/`writeScheduleArm` (`S/runCommands.ts:245-246,713,744,782,420,653`).
  - `ScheduledRunsSection.svelte:82` renders read-only only because the answer is `unsupported`.
  - Utility itself is off on Node (`utilityConversation.svelte.ts:521-523`).
- `remindStore.ts:42-51,117-141` routes Node reminders to localStorage before ever calling `patchScheduleState`. A Node backend for `patch` therefore never receives reminder steps (VERIFIED). That matters because those steps post (`:145-150`) and would repeat on a re-decide.
- Boot: the Node page today is `no-host` with no drain (`scheduledRunBoot.ts:200-205`). `bootstrap.ts:614-617` calls it on every writable page. The drain is `setReportDrain` (`scheduleRunEvents.ts:144-149`).
- Notices: `runNotices.ts:158-187` handles outcome and clock buckets; events at `scheduleRunEvents.ts:21-31`; `showReport` dedupes per page life (`:79-92`).
- Module graph guard: `scheduleModuleGraph.test.ts:33-36,55-58`.
- The Node auth header comes from `NodeStorage.authHeader()` inside `appStore.selectStore` (`appStore.ts:70-79`). The page has no separate accessor.
- Retry helpers `retryOnRateLimit` and `retryTransientRequest` are exported (`nodeHttpStore.ts:227,257`).

INHERITED FROM SIZING: D0 sec 3 obligations, notice key format, cap 8/200, poll 5 s, retry 5, `restoreGen` integer, the sec 5 non-holder table, the T2 rows (T2-3/4/7/8 text from D0 r1, `%TEMP%\risu-b715\d0design\D0-DESIGN-r1.md:219-224`).

## 3. Files

| File | New/chg | Owns | Est. |
|---|---|---|---|
| `S/scheduleStateNode.ts` | new, **dynamic import only** | transport (fetch, auth, base, 429 retry); caps read with a per-page-life cache of a *successful* answer; the attempt loop; read-back; the Node clear; the Stop mark; the notice notifier; the command gate predicate; test seams | 260-300 |
| `S/scheduleNotices.ts` | new, pure, imports nothing at run time | merge displaced reports into `notices` (keys, cap, `more`); list for display; ack-removal patch; `clock:` item | 90-120 |
| `S/scheduleNoticeViewer.ts` | new, dynamic from boot | 5 s visible-only poll, rev gate, notice drain (show, then remove in one CAS), teardown | 100-130 |
| `S/scheduleState.ts` | chg | backend dispatch in the 4 functions; `ID_KEYED_MEMBERS`; optional `displacedOf` on `updateScheduleState` | +60-80 |
| `S/scheduleClaimPort.ts` | chg | reset accumulators per attempt; `displacedOf` for claim and recordOutcome; settle and `resolveAbandonedClaims` remove a matching `cancels[id]` | +25-35 |
| `S/scheduleClaimRegistry.ts` | chg | `convertStrandedClaims` resets per attempt and removes a matching mark | +10 |
| `S/scheduledRunBoot.ts` | chg | Node viewer boot: no port, no `resolveAbandonedClaims`, no runner; drain registered; poller started | +30-40 |
| `S/runCommands.ts` | chg | `stopRun` on Node sets the mark (behind the command gate); `runsSupported` comment | +10-15 |
| `S/scheduleRunEvents.ts`, `S/runNotices.ts`, `S/runCopy.ts` | chg | event `{kind:'outcomes-not-kept',id,count}`, held in the outcome bucket; formatter | +15 |
| `src/ts/storage/store/appStore.ts` | chg | `nodeRequestAuth()`: the auth function the Node selection captured; rejects off Node | +10-15 |
| `src/lang/en.ts` + 7 locales | chg | `scheduledRuns.outcomesNotKept(count)` (MC-058, localeParity) | 1+7 |

The server is unchanged. A non-holder GET memo stays a follow-up.

**Static graph (T2-12).** `scheduleState.ts` keeps its one value import (`./scheduleRecordGuard`). Its dynamic imports become `['./scheduleStateNode','src/ts/storage/store/appStore']`. `scheduleStateNode.ts` may value-import `scheduleNotices`, `scheduleLedger`, `scheduleRecordGuard` and `nodeHttpStore` helpers. It must never be value-imported by `scheduleRestoreClear.ts`, the registry, the ledger or the state module.

## 4. Seam design

**Selection.** Per call: `getAppStoreKind()`.
- `tauri`: today's code, untouched.
- `node`: import the backend, then `caps()`:
  - a 2xx JSON object with `scheduleState===1` enables Node;
  - a successful answer without it means `unsupported`;
  - any failure means `failed`.
- Purposes:
  - *run* (`updateScheduleState`, the report store, conversions): open on Node.
  - *clear*: open on Node.
  - *command* (`patchScheduleState`, `writeScheduleArm`, `stopRun`): also needs `nodeCommandsOpen()`. That function is `false` in S2, a test seam can open it, and S4b replaces it with its own rule (T4-4). This keeps F-1 closed.

**Attempt loop** (one `inChain` step, same seal checks as Tauri):
1. Fresh GET.
2. The page `decode`s `doc`; a `mode:'unreadable'` wrapper also counts as unreadable.
3. View: `copyOwn` of the doc. Stored: `structuredClone` of it.
4. Run `decide`/`step`.
5. Merge notices (`displacedOf`).
6. Run the guard and the encode check (obligation 3).
7. PUT `{kind,ifRev:rev,writeId:new}`.

Answers:

| Answer | Action |
|---|---|
| 200 | done (`flushed:false` gives the same warning as Tauri) |
| 409 `schedule-rev` | re-decide |
| 409 `schedule-unreadable` | `unreadable` |
| 423 | `failed`, detail `schedule-lock` |
| 413 or 400 | `failed` |
| 500 `flush-failed` with `applied:true` | done |
| any other 5xx, network error, non-JSON 2xx | read-back |
| GET failure | `failed` (callers retry at their own cadence) |

- Budget: 5 decides, then `refusals.failed`.
- **Read-back (obligation 6).** GET `?writeId`, up to 3 tries (0, 250 ms, 1 s).
  - `applied:true` (at any `rev`, including `ifRev+2`) means done.
  - `applied:false` with `rev===ifRev+1` means a full GET; if `JSON.stringify(doc)` equals what was sent (the server stores the parsed body in key order), done. This is the fallback when the holder restarted.
  - Otherwise re-decide.
  - Read-back still unknown means `failed`. A claim that did land becomes own-stranded and is converted later (INFERRED, existing rule).
- **Obligation 1.** Each closure accumulator is emptied at the top of its `decide`. The four sites are listed in sec 2.
- **Obligation 2.** `after` runs once, only on the final attempt that completed (write confirmed, or no write). `onEnd` runs once in `finally`. Exhaustion, refusal and throw answer the refusal with `onEnd` only. This matches Tauri, where `after` never sees a refusal. (D0's "after ... exhaustion included" is read as "at most once, never per attempt"; Gate 1 to confirm.)

Failure each obligation prevents:

| # | Prevents |
|---|---|
| 1 | double `dropGranted` or a report delivered twice (F12) |
| 2 | a grant recorded per attempt, `leaveInFlight` twice or never |
| 3 | a forbidden member reaching the server (MC-13207) |
| 4 | a fresh server made unrestorable (MC-223), restores refused for no reason |
| 5 | the recovery screen pulling in fetch, caps and the store graph |
| 6 | a lost 200 granting twice (F13); `lookSlot` answers `resolved` first |

**Ports on Node.** Each method is one loop with its existing `decide`:

| Method | Writes | Node extra |
|---|---|---|
| `claim` | yes | `displacedOf: r=>r.reports` |
| `noteAttempt` | yes | none |
| `settle` | yes | removes a matching `cancels[id]` |
| `recordOutcome` | yes | `displacedOf` |
| `resolveAbandonedClaims` | yes | removes marks of converted ids |
| `resolveByYou` | yes | none |
| `caps` | GET only | none |
| `snapshot` | GET only | none |

D0 counts `resolveByYou` with the 7 port methods; the interface has 8.

**Node clear.** It runs inside `clearScheduleArmsForRestore`, after the synchronous seal and on the chain:
1. Caps. Success without the member: `ok:true`, no request. Failure: `ok:false`.
2. GET.
   - `absent`: `ok:true`, no PUT, before any lock involvement (F28).
   - Wrapper or doc unreadable: PUT `{v:1,arms:{},restoreGen:1}` with `replaceUnreadable` when the wrapper is unreadable.
   - Otherwise: a copy with `arms:{}` and `restoreGen:(int>=0 ? n+1 : 1)`; ledger, cancels, notices and unknown members kept.
3. PUT `kind:'restore-clear'`.
   - 423: `ok:false, detail:'schedule-lock'`.
   - 200 `written:false`: `ok:true`.
   - 409: re-decide within the budget.
4. On Node the byte-store key is not read: it was never written there (MC-13206).

**Stop mark.** `markScheduleStop(id)` runs one loop: write `cancels[id]={slot,slotAt}` only if `ledger[id]` is `claimed`; otherwise answer `not-running` with no PUT. It removes nothing.

**Notify seam.** `createNodeNoticeNotifier()` gives `notify(event)` for `clock-changed`:
- confirmed key: true;
- pending: false;
- otherwise: start a `kind:'notice'` loop writing `clock:<slotAt>` and answer false.
- A failed write clears the pending flag, so the next call retries.
- Any other event kind answers false.

## 5. Notices, cancels, restoreGen, viewers

**Notices format.**
- Shape: `notices[id]={items:{key:item},more?:n}`. A report item is `report:<slotAt>:<state>` with the `ScheduleOutcomeReport` fields; a clock item is `clock:<slotAt>`.
- Merge rule: for each report from `displacedOf` that the *next* ledger does not hold unshown (as entry or `prior`), add it.
  - An existing key is overwritten, which makes a re-decide idempotent.
  - Past 8 per id or 200 in total, `more+=1`.
- The rule is result-based, not a ledger diff: a diff would turn `resolveByYou`'s replaced `missed` into a false notice (`S/scheduleClaimPort.ts:236-248`).
- Tauri ignores `displacedOf`; its runner still shows displaced reports directly.

**Viewer.**
- Boot: Node viewer boot registers a drain that runs the existing state-file report drain over the backend (ledger reports, `reported` marks) plus the notice drain.
- Poll:
  - `GET ?since=lastRev` every 5 s only while `document.visibilityState==='visible'`.
  - Hidden: the timer is cancelled. Visible again: poll at once.
  - `same`: nothing. A new rev: store it, then `requestReportDrain(null)` and the notice drain.
- Notice drain:
  - Read notices and emit each unseen item: an outcome through `showReport`; a clock event; `more` as `outcomes-not-kept`.
  - A per-page-life key set prevents a re-show.
  - Then one CAS (`kind:'notice'`) removes exactly the shown item keys and subtracts the shown `more`. It deletes `notices[id]` when the entry is empty, and drops `notices` when it is empty.
- Failures: a removal refused by 423 leaves the item (D0 sec 5) and the page does not re-show it (L-c covers other pages). A GET failure waits for the next tick; a 429 goes through `retryOnRateLimit`.
- Notices of ids missing from the current list are shown with no name (nothing lost, MC-13930).
- Teardown: an uninstaller cancels the timer, removes the visibility listener and clears the drain (tests).

**Cancels.**
- Set: viewer CAS (above).
- Removed by: settle and both conversions, when `slot` and `slotAt` match. A non-matching mark stays.
- On Tauri: no `cancels` member ever exists, and the removal touches nothing when the member is absent, so Tauri bytes are unchanged.

**restoreGen.** Only the clear changes it. The S3a runner compares it for inequality.

## 6. Tests

Fixture rules:
- "fixture" = `src/ts/storage/tests/nodeServerFixture.ts` (the real `server.cjs`). It supplies `createReplyDropper`, `restart` and `workDir` for a second process.
- "rig" = `createStateRig` from `scheduleTestHarness.ts`, the real S1 modules in process behind a route-shaped transport.
- "scripted" = a fake fetch. Docs are built by page producers through the backend (MC-329).
- All rows are DND. Pre-S2 Node paths answer `unsupported`, so there are no regression reproducers.

New files:
- `S/tests/scheduleStateNode.test.ts` (scripted and rig, `// @vitest-environment node`)
- `S/tests/scheduleStateNodeServer.test.ts` (fixture)
- `S/tests/scheduleNotices.test.ts`
- `S/tests/scheduleNoticeViewer.test.ts`
- `S/tests/scheduledRunBootNode.test.ts`

| Id | Scenario | Class | File, fixture | Mutants that must fail it |
|---|---|---|---|---|
| T2-1 | existing Tauri suites green | compat guard (before and after) | `S/tests/*` | any Tauri change |
| T2-1b | a fake Tauri store refuses any state-key write that is not `'unconditional'` | compat guard | `scheduleState.test.ts` (added case) | Tauri path made conditional |
| T2-2 | forced 409: `dropGranted` once per key; `convertStrandedClaims` delivers each report once | new rule | Node, scripted | accumulator not reset; `after` per attempt |
| T2-3 | two module instances (`vi.resetModules`), two owners, a GET barrier: one grant, the other `resolved` | new rule (F1) | ServerTest, fixture | PUT without `ifRev`; 409 treated as success |
| T2-4 | Node boot: no `resolveAbandonedClaims`, no `./scheduledRun` import, drain registered, poller started | new rule (F11) | BootNode | Node boot runs the Tauri path |
| T2-5 | clear: arms `{}`, ledger and unknown members kept, `restoreGen` +1; absent doc: no PUT, no lock file; the body yields `introducedForbidden(...)=[]` | new rule | ServerTest, fixture | no bump; writes `approvals`; PUT on absent |
| T2-6 | read-back: applied at `rev+2`; not applied: re-decide; reply dropped then holder restarted: fallback compare; never a second grant | new rule (F13) | scripted plus fixture (`createReplyDropper`, `restart`) | read-back ignores `writeId`; fallback skipped; `rev===ifRev+1` alone accepted |
| T2-7 | caps without `scheduleState`: update and patch `unsupported`, zero PUTs | compat guard | scripted | gate ignores caps |
| T2-8 | `/api/list` and `/api/read` never expose `__schedule-state.json`; `.bin`/`.rtb` untouched | compat guard (before and after) | the S1 route tests, run as they are | none new |
| T2-9 | non-holder with a doc (second fixture on `workDir`): `ok:false` `schedule-lock`; non-holder without a doc (foreign lock from `foreignLockText`): `ok:true`, no PUT; caps without the member: `ok:true`; caps 5xx or network: `ok:false` | new rule | ServerTest | lock checked before the absent rule; failed caps read as pre-S1 |
| T2-10 | a claim that pushes out an unshown `prior`: the notice is in the same rev as the claim; the viewer drains and removes it | new rule (F20) | ServerTest | notices in a separate CAS |
| T2-11 | 5 forced 409s: exactly 5 decides and 5 PUTs, `failed`, `onEnd` once, `after` zero | new rule | scripted | `onEnd` skipped; budget not 5; unbounded |
| T2-12 | static closure of `scheduleRestoreClear.ts` excludes `scheduleStateNode.ts`; dynamic list updated | compat guard (closure part passes before) | `scheduleModuleGraph.test.ts` | value import of the backend |
| T2-13 | a 9th item raises `more`; 200 total caps; the viewer emits the items plus `outcomes-not-kept` and removes all in ONE PUT; producer-built maximum doc (50 arms, 50 entries with `prior`, 200 items, 50 marks) under 2 MiB | new rule (F25) | Notices, Viewer, ServerTest | cap removed; `more` never shown; removal per item |
| T2-14 | the notice write fails: `notify` false and a new PUT on the next call; confirmed: true | new rule | Node, scripted | true before confirmation; no retry |
| T2-G | a decide adding `grantX`: no PUT, `failed`; a patch that does not decode: no PUT | new rule (obligation 3) | Node | guard skipped on Node |
| T2-K | id `grant-1` in `cancels` and `notices` writes; a member `approval` inside an item is refused | new rule | Node | `ID_KEYED_MEMBERS` unchanged |
| T2-S | mark only while `claimed`; settle, `resolveAbandonedClaims` and `convertStrandedClaims` remove a matching mark; another `slotAt` stays | new rule | Node, rig | no claimed check; settle keeps the mark |
| T2-C | S2 production: Node `patchScheduleState`, `writeScheduleArm`, `readRunState` answer `unsupported` with zero requests | compat guard (before and after) | Node | command gate open |
| T2-V | poll only while visible; hidden: zero GETs; visible: immediate GET; `same`: no drain; uninstall stops everything | new rule | Viewer, fake timers | poll while hidden; drain on `same` |

Existing files that change, because their Node rows assumed "Node = byte store or nothing":
- `scheduleRestoreClearNode.test.ts` (6 rows, `:103-193`): they now inject a scripted transport and assert the server doc.
- `scheduledRunBoot.test.ts:77-84,169-185`: Node rows become T2-4 assertions.

## 7. Neighbours and greps

Run:
- `src/ts/process/utility/schedules/tests/`
- `src/ts/storage/tests/nodeSchedule*.test.ts`
- `src/ts/drive/tests/restoreClearsScheduleArms.test.ts`
- `src/ts/storage/tests/store2/recoveryController.test.ts`
- `src/ts/bootstrap.scheduledRuns.test.ts`
- the Settings tests that render `ScheduledRunsSection`
- `localeParity.test.ts`
- `pnpm check`

Grep consumers:
- `updateScheduleState|patchScheduleState|writeScheduleArm|clearScheduleArmsForRestore|readScheduleArms|ID_KEYED_MEMBERS|runsSupported|setReportDrain|ScheduleRunEvent`
- `disarmSchedulesForRestore` (`drive/storeRestore.ts`, `rtbRestoreInstall.ts`, `rtbBootRestore.ts`, `backuplocal.ts`, `recoveryController.ts`)

`readScheduleArms` (Android preparer) stays on the byte store.

## 8. PRODUCT QUESTIONS

None is decision-critical. Considered:
- (a) `more` copy. F25 shows it, and the wording follows the ui-copy skill. Proposed en: "`${count}` more results of this scheduled run weren't kept", with the schedule name as `sub`. This adds a key, so the PR carries 7 locales: one translator dispatch, scope already in D0.
- (b) Non-holder read-only text. S4b owns it, because the gate is closed in S2.
- (c) Notices of deleted schedules. Shown without a name; no loss (MC-13930).
- (d) Polling on servers with no doc. 5 s while visible (D0); cheap `same`. Gate 1 may ask for a 60 s cadence while `mode:'absent'` (an INFERRED refinement, scope).

## 9. Coder staging (serial, one writer per checkout)

| Step | Writer | File grant |
|---|---|---|
| 1 | sonnet-coder | `scheduleNotices.ts`, `scheduleStateNode.ts`, `scheduleState.ts`, `appStore.ts`; tests `scheduleNotices`, `scheduleStateNode`, `scheduleModuleGraph`, `scheduleState` (T2-1b), `scheduleRestoreClearNode` |
| 2 | sonnet-coder | `scheduleClaimPort.ts`, `scheduleClaimRegistry.ts`, `runCommands.ts`; T2-2, T2-S, T2-C in `scheduleStateNode.test.ts` (append) |
| 3 | sonnet-coder | `scheduleNoticeViewer.ts`, `scheduledRunBoot.ts`, `scheduleRunEvents.ts`, `runNotices.ts`, `runCopy.ts`, `src/lang/en.ts`; tests `scheduleNoticeViewer`, `scheduledRunBootNode`, `scheduledRunBoot` |
| 4 | translator | the 7 locale files (one key) |
| 5 | test writer | `scheduleStateNodeServer.test.ts` (T2-3, 5, 6, 9, 10, 13 size) |
| 6 | session | mutants (scratch copy), neighbours, `pnpm check` |

## 10. Critical contracts (for opus-reviewer)

- **CAS and read-back.**
  - Every Node write is ifRev-guarded.
  - An indeterminate answer is never treated as success without `applied:true`, a `flush-failed`+`applied`, or the fallback (`rev===ifRev+1` AND deep-equal doc).
  - Failure scenarios: a lost 200 (F13) giving a double grant; a stale view overwriting another page's write; a Windows EPERM 500 treated as success.
- **Commit order and once-only effects.**
  - `after` runs only after confirmation; `onEnd` runs once.
  - Accumulators are reset per attempt.
  - Failure scenarios: a grant recorded without a durable claim; `leaveInFlight` skipped, which leaves an in-flight ghost; duplicate reports (F12).
- **Same-CAS notices.**
  - Displaced reports and the ledger change share one rev.
  - Failure scenario: an outcome lost when the notice write fails after the ledger write (F20).
- **Clear semantics.**
  - Absent before lock; caps rules; `restoreGen` +1; ledger kept; unreadable kept unless this restore clear replaces it (MC-350); 423 refuses the restore (MC-14219).
  - Failure scenarios: a fresh server cannot restore (MC-223); a restore through a non-holder leaves live arms (F5).
- **Record guard and `ID_KEYED_MEMBERS`** (MC-13207). Failure scenario: an approval-like member reaching the server file.
- **Gate.** Command writes stay closed on Node (MC-14217, P5). Failure scenario: Node Settings arms schedules that no runner fires.

## Mutants to kill

Everything in the T2 table's last column, plus the D0 sec 9 rows for S2:
- conditional write on Tauri (T2-1b)
- no bump or writing `approvals` (T2-5)
- read-back ignores `writeId` (T2-6)
- lock before the absent rule, or failed caps read as pre-S1 (T2-9)
- separate notice CAS (T2-10)
- `onEnd` skipped (T2-11)
- cap removed or `more` never shown (T2-13)
- notify early (T2-14)

Each mutant runs in a scratch copy and must turn its named test red.

## Risks and trade-offs

- **Chain held across the network.** One page's steps wait on round trips. Bounded: 5 attempts times (GET, PUT and up to 3 read-backs) at about 1.25 s of read-back sleep each.
- **Arm race across pages.** A page that arms between another page's clear and its commit writes an arm for the old definition. The arm hash then blocks firing (F6; INFERRED).
- **Viewer poll load.** 12 requests per minute per visible tab, against a limiter of 600/min per IP.
- Size is above the D0 band (Summary).
- **Read-back unknown on a landed claim.** It falls back to own-stranded conversion (L-a class).

## Open items

1. Gate 1: confirm the `after`-on-exhaustion reading (sec 4, obligation 2).
2. Gate 1: confirm `restoreGen:1` when an unreadable doc is replaced. The runner compares for inequality, so a "decrease" still aborts.
3. The 2 MiB T2-13 doc needs the longest schedule id the list accepts. The coder cites the validator; without one, use 256 characters.
4. T1-1, T1-3 and T1-7, which S1 dropped as undefined, are defined in D0 r1 (`D0-DESIGN-r1.md:214-216`). This is a records note for lane A, not S2 scope.
