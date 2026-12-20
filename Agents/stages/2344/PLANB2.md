STATUS: PLAN READY

# #2344 PR-B plan, revision 2 (B-2b2 final PR): export warning, F3 backstop, flip

Worktree `b2b2`, base origin/main `812861511`. Read-only; citations are file:line at that base, re-verified for this revision. `K/` = `src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/`, `KT/` = the matching `src/test/java/...` dir, `S/` = `src/ts/process/utility/schedules/`. Replaces `Agents/stages/2344/PLANB.md`; answers `g1b-r1.md` (round 1 [REJECT]).

## Summary
- Stages unchanged in shape: B-S1 (TS export warning, `.bin` and `.rtb`), B-S1t (translator), B-S2 (Kotlin F3 backstop plus the narrowed header vectors), B-S3 (flip, last).
- S1: the count is now a precise, disjoint set tagged at each `handle` exit. Ack failures, consume failures and `not-saved` are not counted (reasons below).
- The export's pass wait is raced against a 30 s ceiling and the export's Cancel (improvement 1); a timeout gives the unchecked confirm.
- Improvement 2 adopted: header values with any character `>= 0x7f` are refused on both sides, through the shared vectors. This closes R-B3. About 25 changed lines.
- Device rows: D1 and D3 run in the Wi-Fi window MC-13804 granted, against a `*.invalid` host. D1 must show the native job ran (job history plus hidden-ended outbox records read before reopening).
- Flip test list: 4 Kotlin files now (`SchedRegistrationTest.kt` added). The `IntakeStart` type change touches 2 TS test files, at 4 literal sites.
- No open product question. One item for the Orchestrator: whether the header narrowing needs a maintainer ask (Open items; recommendation: no).

## Requirements and scope
1. Before any `.bin` (full and partial) or `.rtb` (full) export opens its writer, name the scheduled replies this device holds outside the database (the counted set in B-S1 item 1). A confirm whose decline writes nothing (MC-223, MC-774). The settings-only `.rtb` (`rtbSettingsExport.ts`) carries no conversations and is out of scope.
2. Before counting, run one intake pass to its tail (bounded, cancellable), so a reply it can import lands first. For `.rtb` this happens before `saveFirst`.
3. Kotlin F3 backstop in the sender, sharing `header-control-vectors.json` with the page. Narrow the value rule to printable ASCII on both sides.
4. Flip `SCHED_SYNC_OPEN` last, with every test that depends on it.
5. MC-13802 and MC-13803: recorded limitations plus device rows only. MC-13804: Wi-Fi window for D1 and D3 only.
6. Out of scope: refusal copy (MC-13703, MC-13800), the preview memo (R4 follow-up rule in D4), and a counted-reply device row (none can be produced on a device without a V1 success; see D5).

## Approach and stages

### B-S1: export warning (Sonnet coder 1)
1. `S/scheduleIntake.ts`. The counted set (closes S1):
   - `Outcome` (`:223`) carries a `counted` flag on `deferred` and `held`.
   - Counted `deferred`: only the two pre-import exits. The row-less exit (`:396-398`) is reached only through a readable record, because an occurrence without rows is created only at `:487`. The live-record exit is `:404-406`.
   - Not counted `deferred`: `ack()`'s answer (`:321-324`). It is reached after a covered import (`:392`) or after a record-less or no-success occurrence was settled (`:419`); none of these holds a reply outside the database.
   - Counted `held`, category `unreadable`: `:407-408`, plus `strays` (`:475-485`).
   - Counted `held`, category `held`: refusals before any write. These are `blockedBy` (`:337-340`), the parse holds (`:341-356`) and the stretch's reasons (`:378-380`; the stretch writes nothing when it returns a reason, `:368-370`).
   - Not counted: `not-saved` (`:386-388`) and both `consume` holds (`:389-391`, `:416-418`).
     - `consume` after a covered import: the reply is in the saved database.
     - `consume` on no success: there are only failure records.
     - `not-saved`: the pair is in the page's database in memory. `.rtb` commits it in `saveFirst` before its walk (`rtbExport.ts:292`), and unsaved data there takes its existing unsaved-excluded path (`:296`). `.bin` already leaves out and names every Utility conversation (`backuplocal.ts:1446`). The record also stays in the outbox, so the next pass re-imports it as `exists` and consumes it.
   - `pass()` (`:444-511`) clears a per-pass `lastCount` at its start. It assigns `{held, deferred, unreadable}` (disjoint) only at its end, beside `heldNow` (`:504`).
   - `start()` (`:513-530`) resolves with the final pass's `lastCount`. That is null when the pass returned early (`:445-452`); a throw still rejects. A `start` during a running pass sets `rerun` and so resolves with a pass begun after the call.
   - E5: `held()` and `heldNow` stay as they are: every held occurrence plus strays, asserted at 13 sites in `S/tests/scheduleIntake.test.ts`. `toTail()` (`:228`, `:532-540`) is removed with the dead module exports `heldScheduledReplies`/`intakeToTail` (`:633-641`). A grep over `src` finds no caller of `toTail` other than `:640`.
2. `S/scheduleHostLifecycle.ts`:
   - Declare `IntakeCount` here, because the hub imports nothing from the intake (`:4-6`; the intake already type-imports `IntakeTrigger`, `scheduleIntake.ts:18`).
   - `IntakeTrigger` gains `'export'` (`:16`). `IntakeStart` resolves `IntakeCount | null` (`:17`).
   - Add `runIntakeForCount(trigger)`: `'unregistered'` with no intake, null on a rejection (logged), else the count.
   - `runIntake` (`:60-69`) keeps its void contract.
3. New `src/ts/drive/exportScheduledReplies.ts`, modelled on `exportKeys.ts:60-84` and `exportConversations.ts`. Static imports, like its siblings; improvement 3 is not adopted (Risks).
   - `scheduledRepliesLeftOut(session)` awaits `nativeSyncState()` (`src/ts/android/schedHost.ts:424-427`; a settled re-probe replaces `probeFirst`, `:364-365`):
     - `dormant` or `unavailable`: none.
     - `unknown`: unchecked.
     - `open`: `session.cancel.race(withCeiling(runIntakeForCount('export'), EXPORT_INTAKE_CEILING_MS = 30_000))` (`exportCancel.ts:63-82`). A Cancel rejects with `ExportCancelledError`, which takes the export's existing cancel path. The timeout, `'unregistered'` and null each give unchecked. A total of 0 gives none. Otherwise counted `{total: held + deferred + unreadable, unreadable}`.
     - The ceiling timer is cleared on settle. The pass itself is not aborted: it is the same pass a visible trigger runs.
   - `confirmScheduledReplies(session, leftOut)` goes through `confirmDuringExport` and asks nothing for none.
   - `RtbExportScheduledReplies { leftOut(session), confirm(session, leftOut) }` and `liveRtbExportScheduledReplies()`.
   - No new progress phase. The `.bin` wait already shows `collect` with Cancel (`backuplocal.ts:1836`), and `.rtb` shows `opening` (`rtbExport.ts:253`).
4. `src/ts/drive/backuplocal.ts`:
   - At both `.bin` sites, call `scheduledRepliesLeftOut(session)` right after `binKeySnapshot(db)` and before `session.cancel.throwIfCancelled()`: full `:1969-1970`, partial `:2402-2403`.
   - Ask the confirm right after `confirmOmitConnectionKeys` (`:1974-1976`, `:2407-2409`). A decline returns `{status:'declined', cause:'incomplete-data-declined'}`.
   - Not part of `binLeaveOutSummary`, so the sheet files are untouched.
5. `src/ts/drive/rtbExport.ts`:
   - A required member `scheduledReplies: RtbExportScheduledReplies | null` beside `conversations` (`:123-128`), with the same "required so a caller cannot drop the confirm" doc.
   - In `writeExport`, `leftOut` runs after `:254` and before the key snapshot (`:257`). The confirm follows the conversation confirm (`:262-265`).
   - Both come before the seal (`:274-281`), the writer (`:283`) and `saveFirst` (`:292`). Live deps at `:571-572`.
6. `RtbExportDeps` literals: only 2 sites list members (`src/ts/drive/tests/rtb/rtbExportKeys.test.ts:159`, `src/ts/storage/tests/store2/rtbFixtures.ts:534`); they gain `scheduledReplies: null`. The other three (`rtbExportDialogBusy.test.ts:98`, `rtbExportTask.test.ts:229`, `rtbNativeHarness.ts:103`) spread `built.deps` from the fixtures and need nothing. This corrects PLANB's count of 5.
7. `src/lang/en.ts`, beside `backupSchedulesConfirm` (`:4921`): `backupScheduledRepliesConfirm(total, unreadable)` and `backupScheduledRepliesUncheckedConfirm`.
   - Copy direction (E4, `docs/workflow/ui-copy.md`): this device keeps these replies outside your data, so this backup does not carry them. Name the unreadable part separately, as not readable.
   - Make no promise that they are added later. Do not say a `.rtb` carries them. Keep the text format-neutral.

### B-S1t: translator (after B-S1's `en.ts` is final)
- The 2 keys in `cn, de, es, ja, ko, vi, zh-Hant` (MC-058; keep the maintainer's ko edits). `localeParity.test.ts` and `pluralCounts.test.ts` must pass.

### B-S2: Kotlin F3 backstop and the narrowed vectors (Sonnet coder 2, parallel with B-S1)
- `K/SchedSender.kt`: one pure predicate (an `internal object SchedHeaderRules` in that file). It answers false for:
  - a name that is not an RFC 7230 token (the class of `HEADER_NAME_TOKEN`, `S/scheduleTripwire.ts:17`; empty is not a token);
  - a reserved name, lowercased (`RESERVED_HEADERS`, `:28`);
  - a value with any character `< 0x20` or `>= 0x7f`.
- `prepare` (`:81-103`) collects the list, then returns null when the predicate refuses. This replaces the inline check at `:89`, giving `failed("prepare (request)")` at `:109`, before scheme, gate 1, unwrap, placement, record and transport. `checkEntry` (`K/SchedDue.kt:314-350`) is unchanged, for the reasons PLANB gave; Gate 1 accepted them.
- Improvement 2, page side, about 25 lines in all:
  - `S/scheduleTripwire.ts`: `headersAreSendable` (`:38-46`) checks values with a printable-ASCII rule (`< 0x20 || >= 0x7f`). `hasControl` and `hasControlCharacter` (`:19-32`) are unchanged for their other users.
  - Producer `S/tests/scheduleDueVectors.test.ts:173`: `value-non-ascii-text` becomes `sendable: false`. Regenerate `src-tauri/gen/android/app/src/test/resources/sched/header-control-vectors.json` with `SCHED_WRITE_VECTORS=1` (`:61`, `:191-194`), the real producer (MC-329). One line changes.
  - `S/tests/scheduleTripwire.test.ts` gains rows. `S/tests/schedulePrepareRefusals.test.ts:283-296` gains an `X-A: café` edit giving `header-control`.
  - Effect: a native schedule whose request carries a non-ASCII header value is refused at confirm with the existing `header-control` reason (`schedulePrepare.ts:429-431`, `scheduledRequestRest.ts:68`), instead of being armed and failing on every slot. No stored entry exists to migrate: sync is dormant on BASE.
- `KT/SchedSenderTest.kt`: K-T1..K-T3 below.

### B-S3: flip (coder 2 after B-S2; starts only when B-S1, B-S1t and B-S2 are green)
- `K/SchedBridge.kt:33` becomes `true`.
  - Reword `:11-13` and `:31-32`: sync answers `dormant` and touches no file while no RunSender is registered, and the seam can still close it.
  - Reword `K/SchedState.kt:15-19` the same way.
  - Keep the `syncOpen` parameter (`:45-46`).
- Kotlin tests. A grep of `SchedBridge(` over `src/test` finds 6 constructions. Those without `syncOpen` are `SchedBridgeTest.kt:58` (`productionBridge`), `SchedClaimsBridgeOpsTest.kt:41`, `SchedRegistrationTest.kt:170` and `SchedSyncProbeTest.kt:58`. `BridgeScopeTest.kt:681` only parses a command.
  - `KT/SchedBridgeTest.kt:106-119`: rewritten as K-T5 and K-T6. The construction guard at `:359-363` stays, with its comment changed to "relies on the default".
  - `KT/SchedClaimsBridgeOpsTest.kt:498`: delete the `assertFalse`. The test sends no sync (only `ops.kit.sync` with the switch off), so its "no install" subject holds.
  - `KT/SchedSyncProbeTest.kt:54-59`: the `false` branch passes `syncOpen = false` explicitly. Rewrite `:81-89` as K-T7.
  - `KT/SchedRegistrationTest.kt:163-178` (S5): new intent K-T9. The production-built bridge over the registered state answers `gen`, creates the sched directory and records one SYNC rearm. Its class comment `:25-26` is updated.
- No TS production change in this stage.

Order: B-S1 and B-S2 in parallel, then B-S1t, then B-S3, then the device rows on the HEAD debug APK.

## Expected files
- Production TS: `S/scheduleIntake.ts`, `S/scheduleHostLifecycle.ts`, `S/scheduleTripwire.ts`, new `src/ts/drive/exportScheduledReplies.ts`, `src/ts/drive/backuplocal.ts`, `src/ts/drive/rtbExport.ts`, `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`.
- Production Kotlin: `K/SchedSender.kt`, `K/SchedBridge.kt`, `K/SchedState.kt` (comment only).
- Vectors: `.../test/resources/sched/header-control-vectors.json` (regenerated).
- Tests (TS):
  - new `src/ts/drive/tests/exportScheduledReplies.test.ts`;
  - new `src/ts/drive/tests/exportScheduledRepliesBin.svelte.test.ts` (harness of `exportIrisHistory.svelte.test.ts`);
  - `S/tests/scheduleIntake.test.ts`;
  - `S/tests/scheduleHostLifecycle.test.ts`: new rows, plus the type-change literals at `:99`, `:125`, `:140`;
  - `S/tests/scheduledRunBootNative.test.ts:214` (literal passed to `registerIntake`). Its `vi.mock` factory at `:35-36` is untyped and unchanged;
  - `S/tests/scheduleDueVectors.test.ts`, `S/tests/scheduleTripwire.test.ts`, `S/tests/schedulePrepareRefusals.test.ts`;
  - `src/ts/drive/tests/rtb/rtbExport.test.ts` (rows), `rtbExportKeys.test.ts`, `src/ts/storage/tests/store2/rtbFixtures.ts`.
  - Checked, no edit: `scheduleNativeBoot.test.ts`. Its mocked `startScheduleIntake` is inside an untyped `vi.mock` factory (`:36-38`), and it calls only `registerIntake(null)` (`:145`). `scheduleIntakeBoot.test.ts:112` is the same.
- Tests (Kotlin): `KT/SchedSenderTest.kt`, `KT/SchedBridgeTest.kt`, `KT/SchedClaimsBridgeOpsTest.kt`, `KT/SchedSyncProbeTest.kt`, `KT/SchedRegistrationTest.kt`.
- Records: `Agents/mc/b2b2b.md` (the session's own), `Agents/stages/2344/STAGE_HANDOFF.md`.

## Invariants and compatibility
1. No `.bin` or `.rtb` writer opens while this device holds counted replies, unless a confirm naming the total and the unreadable part (or the unchecked confirm) was answered yes. A decline writes nothing (MC-223, MC-774).
2. (E1, restated) No new wait sits between the last prompt and the writer. The pass runs before the fork-only, key, conversation and replies prompts of that export (`backuplocal.ts:1967-1968`; for `.rtb`, before `:257`). Earlier prompts, such as the size prompts at `:1932-1958`, may precede it.
3. The export's pass wait ends within `EXPORT_INTAKE_CEILING_MS` or at Cancel. A timeout never reads as "none".
4. A counted reply is one held outside the database: pre-import deferred, unreadable or stray, or refused before any write. Nothing already in the page's database is counted.
5. Desktop, the Node server, the legacy WebView and a dormant host get no prompt and no bridge call beyond the cached probe.
6. The export adds no consume or ack path. It runs the same pass under A1's rules.
7. A header outside the vectors' sendable set never reaches the transport. The failure is final: `prepare (request)`, with no gate, unwrap, record or token charge.
8. The Kotlin predicate and `headersAreSendable` agree on every row of the one vectors file, which only the page producer writes.
9. `checkEntry`, the due-v1 format, and the `.bin`/`.rtb` shapes are unchanged. Upstream to fork import is untouched (MC-175, MC-223).
10. After the flip, production sync opens only with a registered sender (`K/SchedBridge.kt:108`).
11. MC-350: the flip build reads pre-flip state-file arms in place (D6).
12. MC-13802 and MC-13803 stay recorded limitations.

## Acceptance scenarios
- AS-1: a `.bin` (full or partial) with counted replies asks one confirm naming the total and the unreadable part. Yes writes; no writes nothing.
- AS-2: the same for `.rtb`. The pass runs before the key snapshot and `saveFirst`.
- AS-3: probe `unknown`, an unregistered intake, a rejected or early-returning pass, or the ceiling reached: the unchecked confirm.
- AS-4: nothing counted, or the probe dormant or unavailable: nothing extra is asked.
- AS-5: ack, consume and `not-saved` outcomes count nothing.
- AS-6: Cancel during the pass ends the export as cancelled, and no file is written.
- AS-7: a stored entry whose header has CR, LF, NUL, tab, DEL, a non-ASCII value, a non-token name or a reserved name ends `failed: prepare (request)` once, with no retry and no transport call. The page refuses the same at confirm.
- AS-8: the production bridge with a sender answers a sync with a generation and writes due-v1. Without a sender it answers `dormant` and creates no file.
- AS-9: device rows D1-D6.

## Required tests
Pre-fix base for every reproducer: origin/main `812861511`. Every reproducer is DESIGNED, NOT DEMONSTRATED until the coder shows the stated pre-fix failure in a scratch copy.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-B1 | AS-1/3/5 in `S/tests/scheduleIntake.test.ts`. `await intake.start('boot')` resolves the count. Counted rows: (a) success record with conversation gone gives held 1; (b) unreadable listing of a row occurrence gives unreadable 1; (c) stray gives unreadable 1; (d) row-less readable record gives deferred 1; (e) live record gives deferred 1. Not-counted rows, each all zero: (f) `ackAnswer` refused after a covered import; (g) ack refused on a record-less occurrence; (h) `consumeAnswer` refused after a covered import; (i) consume refused on a no-success occurrence; (j) `commit=false` (`not-saved`). Then: (k) a counted pass, then `listAnswer:'refused'`, resolves null; (l) a `start` during a running pass resolves the re-run's count. | new-rule guard. Fails pre-fix only because `start` resolves `undefined` (an assertion, not an import). Its evidence is the kills of M-B5, M-B6, M-B12, M-B13 and M-B14. | – | existing `env` and `seams()` (`scheduleIntake.test.ts:100-206`); record keys from `schedRecordKey` (real producer) |
| T-B2 | AS-1: full `.bin`. `schedHost` is mocked with `nativeSyncState` and `peekNativeSyncState` answering `open`. A fake intake registered with `registerIntake` returns `{held:2,deferred:1,unreadable:1}`. The replies prompt answers false. | regression reproducer | outcome `saved`, `backupSink.writes` non-empty, fake never called with `'export'` | `exportIrisHistory.svelte.test.ts` harness |
| T-B2b | AS-1 order (S4). Iris history `withUserLine` (as at `:426-449`) so the fork-only prompt fires. Every prompt answers true. A shared `order` array records `pass:export`, `prompt:iris`, `prompt:key` (only if the harness can script an unreadable key in `binKeySnapshot`; optional) and `prompt:replies`. Asserts `pass, iris, [key,] replies` and that the replies text names 4 and 1. | new-rule guard; kills M-B11 | – | same |
| T-B3 | AS-1 partial path (`SavePartialLocalBackup` with `assetsExplained`), as T-B2 | regression reproducer | writer opens, outcome `saved` | same |
| T-B4 | AS-3/4/6 unit of `exportScheduledReplies.ts`. The probe answers x the intake answers: count / 0 / null / `'unregistered'` / rejects / never settles (fake timers past 30 s give unchecked) / Cancel mid-wait (rejects `ExportCancelledError`, ceiling timer cleared). Plus the confirm text, and nothing asked for none. | new-module guard (import fails pre-fix, so not a reproducer) | – | mocked `schedHost` and hub; a real `ExportCancelToken` |
| T-B5 | AS-2: `runRtbExportGuarded` with `rtbDeps` and a fake `scheduledReplies` (counted) recording order. `leftOut` comes before the key snapshot, and the confirm after the conversation confirm, both before `openWriter` and `saveFirst`. A decline is `declined` with no writer. None asks nothing. `liveRtbExportDeps().scheduledReplies` is not null. | regression reproducer (decline row and order row); the rest are guards | pre-fix ignores the member: no confirm, the writer opens | `rtbFixtures.ts` `rtbDeps` |
| T-B6 | hub `runIntakeForCount`: unregistered, rejection gives null, trigger passed through, count passed through | new-rule guard | – | `scheduleHostLifecycle.test.ts` |
| T-B7 | `localeParity`, `pluralCounts`, `rtbExport*.test.ts`, `backupConnectionKeys`, `exportIrisHistory`, `dataBackupFlow`, `binLeaveOut`, `scheduleModuleGraph`, `scheduledRunBootNative`, `scheduleNativeBoot`, `src/ts/bootstrap`; `pnpm check` | compatibility guard (passes before and after) | – | existing |
| T-P1 | AS-7 page: the regenerated vectors equal the producer (`scheduleDueVectors.test.ts:188-197`); `headersAreSendable` agrees on every row (`:223-228`); tripwire rows `café`, `\u0080`, `ÿ`, an emoji give false, printable ASCII gives true; prepare refusal `X-A: café` gives `header-control` | regression reproducer for the non-ASCII rows | `headersAreSendable({'X-Note':'café'})` is true; prepare is not refused | producer, `schedulePrepareRefusals` kit |
| K-T1 | AS-7: every row of `/sched/header-control-vectors.json` (loaded as `SchedPlacementTest.kt:10` does). Headers = the row's headers plus `Authorization: Bearer <placeholder>` when the row has none, built with `SchedJson.stringify` (E3: every sendable row then places by bearer). Transport scripted `thenStatus(200)`. Unsendable rows: `prepare (request)`, gates empty, vault calls 0, transport calls 0. Sendable rows: 1 transport call, not `prepare (*)`. The file's `reserved` equals the sender's set. | regression reproducer for tab, CR, LF, NUL, DEL, non-ASCII, space, colon and empty-name rows; reserved rows are compatibility guards | those rows reach gate 1 and the transport (gates non-empty, 1 call) | page-produced vectors; `SenderKit` (`KT/SchedSenderTest.kt:62-151`) |
| K-T2 | AS-7 (S3): header `X-Note: a\rb` with the default bearer headers. The fake transport is scripted `NotConnected("connect")` three times, as r10 (`:416-423`), mirroring `UrlConnectionCall` (`K/SchedTransport.kt:155`, `:159-160`). Post-fix: 0 transport calls, `prepare (request)`, gates empty, no record (`k.listing(1)` null), used tokens 0. | regression reproducer | 3 transport calls, gates `(1,0),(2,0),(3,0)`, reason `network`, used tokens 0, 3 records | `SenderKit` |
| K-T3 | default `SenderKit` headers plus `anthropic-version: 2023-06-01` still send | compatibility guard | – | `SenderKit` |
| K-T5 | AS-8: `productionBridge` with a sender answers `{"ok":true,"gen":...}`, due-v1 exists, one SYNC rearm | regression reproducer | answers `dormant` (`SchedBridgeTest.kt:109-119`) | `BridgeKit` |
| K-T6 | AS-8: `productionBridge` without a sender answers `dormant` and creates no file | compatibility guard | – | `BridgeKit` |
| K-T7 | `SchedSyncProbeTest`: production construction with a sender answers `bad-patch`; explicit `syncOpen = false` answers `dormant` | first row a regression reproducer, second a guard | first row answers `dormant` | existing kit |
| K-T8 | `SchedClaimsBridgeOpsTest` no-install row without the `assertFalse`; construction guard `SchedBridgeTest.kt:359-363`; all `Sched*Test` and r25 (`SchedSenderTest.kt:746-774`) | compatibility guard | – | existing |
| K-T9 | S5: `SchedRegistrationTest` production-built bridge over the registered state answers `gen`, creates `sched/`, records one SYNC rearm | regression reproducer | answers `dormant`, no directory (`:173-177`) | existing `build()` |

Kotlin runs in a scratch gradle copy with JDK 21. TS runs `node node_modules/vitest/vitest.mjs run` over `src/ts/drive src/ts/process/utility src/ts/android src/ts/bootstrap src/lang src/ts/setting src/ts/storage/tests/store2`, then `pnpm check`.

## Mutants to kill
| id | breaks | must fail |
|---|---|---|
| M-B1 | drop the replies confirm in `writeLocalBackupWithModules` | T-B2 |
| M-B2 | same in `writePartialLocalBackupWithModules` | T-B3 |
| M-B3 | drop it in `rtbExport.writeExport` | T-B5 |
| M-B4 | proceed on a decline (`.bin`, `.rtb`) | T-B2, T-B5 |
| M-B5 | deferred left out of the count | T-B1 (d), (e) |
| M-B6 | `lastCount` not cleared at pass start | T-B1 (k) |
| M-B12 | count every `deferred`/`held` outcome (ignore `counted`) | T-B1 (f)-(i) |
| M-B13 | count `not-saved` | T-B1 (j) |
| M-B14 | strays left out of `unreadable` | T-B1 (c) |
| M-B7 | `unknown` probe treated as none | T-B4 |
| M-B8 | `'unregistered'` or null treated as none | T-B4, T-B6 |
| M-B9 | use the last count without running a pass | T-B2 (fake not called) |
| M-B10 | `.rtb` `leftOut` moved after `saveFirst` | T-B5 order row |
| M-B11 | `.bin` pass moved after the fork-only consent | T-B2b |
| M-B15 | wait not raced with `session.cancel` | T-B4 Cancel row |
| M-B16 | ceiling timeout treated as none, or ceiling removed | T-B4 timeout row |
| M-P1 | page value rule back to `== 0x7f` | T-P1 |
| M-K1 | value control check removed | K-T1 (CR/LF/NUL), K-T2 |
| M-K2 | tab allowed | K-T1 tab row |
| M-K3 | DEL allowed | K-T1 DEL row |
| M-K7 | values `>= 0x80` allowed | K-T1 non-ASCII row |
| M-K4 | name token check removed | K-T1 space, colon, empty rows |
| M-K5 | check moved after gate 1 | K-T1 (gates non-empty) |
| M-K6 | reserved check dropped from the predicate | K-T1 reserved rows, r25 |
| M-F1 | `SCHED_SYNC_OPEN = false` | K-T5, K-T7, K-T9 |
| M-F2 | drop `current.runSender == null` (`K/SchedBridge.kt:108`) | K-T6, `SchedBridgeTest.kt:97-104` |

## Device rows (Note 9, debug HEAD APK, synthetic profile, throwaway key, connection URL `https://sched-mock.invalid/v1`; device checklist of `docs/workflow/live-checks.md`)
Every native run job requires a network (`K/SchedPlatform.kt:61`, `:284`). With Wi-Fi off a job never starts.

In the Wi-Fi window (MC-13804), DNS for `*.invalid` fails. `conn.connect()` throws inside `exchange`, giving `NotConnected`, V4, cost 0 (`K/SchedTransport.kt:147-160`; `K/SchedAttemptEnd.kt:27-28`, `:58`; `K/SchedVerdict.kt:45-46`). Retries come after 20 s and 60 s (`K/SchedSender.kt:27`), then the run ends `network`. Each attempt opens an outbox record before the transport (`:163-187`), so 3 records are left. No V1 success path runs on the device (no trusted https mock; `K/SchedSender.kt:110`).

| row | steps | acceptance | gating |
|---|---|---|---|
| D6 MC-13802, MC-350 upgrade (first, Wi-Fi off) | on BASE `812861511`, arm a schedule on an `http://` connection; update in place to HEAD | still armed, no native entry, `missed`/`late` with the typed refusal event at the slot, other data intact | yes |
| D1 flip smoke (Wi-Fi ON, MC-13804) | arm one schedule (slot +3 min), switch on, hide; wait to slot +5 min; before reopening, run `dumpsys jobscheduler` for the package and list the sched outbox directory via `run-as` (read only) | the job history shows a finished SCHED_RUN execution after the slot; the outbox holds 3 records for the occurrence, each end marked `hidden`. Then reopen: the intake consumes them and acks the row, the typed failed event (`network`) appears, the outbox is empty, no crash lines. Wi-Fi off and read back. | yes |
| D2 R1/R5 hide sync landing (Wi-Fi off) | edit the schedule's preset text, press HOME within 1 s; 5 reps; read the due-v1 `rev` via `run-as` at +5 s and after the next open | count of reps landed while hidden; FAIL only if stale after the next open plus its reconcile (MC-13709 1) | yes |
| D3 R2 observation (Wi-Fi ON, MC-13804) | as D2 with the slot at about +60 s, 3 reps | whether the occurrence ran with the old rev, the new rev, or was lost until restart (MC-13803); Wi-Fi off and read back | no |
| D4 R4 preview cost (Wi-Fi off) | 50 synthetic schedules; one save-mark move; CDP trace of the reconcile | total pass time and long tasks. Soft bar: over 2 s or a long task over 200 ms opens a memo follow-up | no |
| D5 export with the probe open (Wi-Fi off, after D1) | export `.bin` and `.rtb` | both complete with no replies prompt (nothing counted after D1's intake), with no hang across the pass. The counted prompt stays unit-covered (T-B2..T-B5): a device cannot produce a counted reply without a V1 success or hand-edited state | yes |

Tab S9: none.

## Gate classification
Gate 2 is `opus-reviewer` over three changed critical contracts:
- (a) Export compatibility (MC-223, MC-774). Failure: a file written without naming counted replies, a decline that writes, a count that names replies already in the file, or an unbounded wait.
- (b) Native sender security enforcement. Failure: a CR/LF or non-ASCII header reaches the transport, or a bad entry retries three times.
- (c) The flip. Failure: still dormant, or open without a sender.

Translator output goes to the ordinary reviewer.

## Risks and trade-offs
- R-B1: the export pass can import a pair during an export.
  - `.bin`: Utility conversations are already named and left out (`backuplocal.ts:1446`).
  - `.rtb`: the pair lands before `saveFirst`. A visible-triggered pass during the walk is pre-existing A1 behaviour (`rtbExport.ts:12-14`).
- R-B2: an `unknown` probe or a slow pass (over 30 s) gives the unchecked confirm. This is honest, and rare.
- R-B3 closed by the narrowing. For the record (E2): a `setRequestProperty` throw becomes `NotConnected` in `UrlConnectionCall` (V4, 3 tries, cost 0), not `NoHead("io")`. Remaining cost: a header with non-ASCII text, rare in provider requests, is refused at confirm.
- R-B4: `.bin` asks one more confirm outside the leave-out sheet, as the key confirm does.
- R-B5: the flip is expensive to reverse in effect. It goes last, gated by D1, D2, D5 and D6.
- R-B6: the pass keeps running after a timeout or Cancel. It is the same idempotent pass a visible trigger runs, and A1's settle-gated consume applies.
- Improvement 3 is not adopted. Its static-graph cost is unmeasured, and a lazy chunk needs its own failure arm, which on desktop would wrongly show the unchecked confirm. Candidate follow-up.
- Carried: R1-R10 (`PLAN.md:497-512`).

## Finding dispositions
- S1 ADDRESSED: B-S1 item 1 (counted set; `not-saved` decided not counted, with reasons), T-B1 (f)-(j), M-B12, M-B13, M-B14.
- S2 ADDRESSED: option (a) under MC-13804. D1 and D3 in the Wi-Fi window; D1 acceptance requires job history plus hidden-ended outbox records read before reopening. D2, D4, D5 and D6 stay Wi-Fi off.
- S3 ADDRESSED: K-T2 scripts `NotConnected` as r10 does; pre- and post-fix expectations restated.
- S4 ADDRESSED: T-B2b fires the Iris prompt and asserts pass, fork-only, [key,] replies; M-B11 is killed by T-B2b.
- S5 ADDRESSED: `SchedRegistrationTest.kt` listed with intent K-T9; `scheduledRunBootNative.test.ts:214` and `scheduleHostLifecycle.test.ts:99/125/140` listed; `scheduleNativeBoot.test.ts` checked (no edit); flip premise restated from the `SchedBridge(` grep.
- E1 ADDRESSED: invariant 2. E2 ADDRESSED: R-B3 mechanism. E3 ADDRESSED: K-T1 bearer for every row. E4 ADDRESSED: copy direction. E5 ADDRESSED: `held()` kept, `toTail()` removed.
- Improvement 1 adopted (B-S1 item 3, T-B4, M-B15, M-B16). Improvement 2 adopted (B-S2, T-P1, K-T1, M-P1, M-K7). Improvement 3 not adopted (Risks).

## Premises
1. REOPENED: intake outcomes, `handle`, `importOccurrence`, `ack`, pass, `start`, dead exports (`S/scheduleIntake.ts:223-230`, `:303-420`, `:444-548`, `:629-641`); test env knobs (`scheduleIntake.test.ts:100-209`); `held()` 13 sites; `toTail` no other caller (grep over `src`).
2. REOPENED: hub (`S/scheduleHostLifecycle.ts:1-69`); `IntakeStart` literal sites (grep `registerIntake`, `startScheduleIntake`); probe (`schedHost.ts:307-336`, `:344-365`, `:403-432`); `ExportCancelToken.race` (`src/ts/exportCancel.ts:63-82`).
3. REOPENED: `.bin` sites (`backuplocal.ts:1932-1994`, `:2390-2413`); `.rtb` (`rtbExport.ts:100-144`, `:251-297`, `:527`, `:571-572`); `RtbExportDeps` literals (grep: 2 listing members, 3 spreading); `en.ts:4911`, `:4921`.
4. REOPENED: sender (`K/SchedSender.kt:20-28`, `:81-110`, `:146-217`); transport (`K/SchedTransport.kt:139-174`); verdicts (`K/SchedAttemptEnd.kt:27-30`, `:56-62`; `K/SchedVerdict.kt:45-50`); placement (`K/SchedPlacement.kt:34-75`); `SenderKit`, r10, r11, r25 (`KT/SchedSenderTest.kt:62-151`, `:414-434`, `:746-774`); vectors file and producer (`scheduleDueVectors.test.ts:60-61`, `:164-197`, `:222-228`); `scheduleTripwire.ts:15-46`; `schedulePrepare.ts:428-431`; `schedulePrepareRefusals.test.ts:283-296`.
5. REOPENED: flip sites (`K/SchedBridge.kt:11-13`, `:31-46`, `:107-116`; `K/SchedState.kt:15-19`); every `SCHED_SYNC_OPEN`/`syncOpen` and `SchedBridge(` use in `src/test` (grep, 13 and 6 hits); `SchedRegistrationTest.kt:163-178`; `SchedClaimsBridgeOpsTest.kt:494-500`; `SchedSyncProbeTest.kt:54-95`; `SchedBridgeTest.kt:38-119`.
6. REOPENED: job network constraint (`K/SchedPlatform.kt:61`, `:284`).
7. INHERITED FROM REVIEW (verified there, not reopened): `saveAndWait` ceiling 120 s (`commitWait.ts:93-118`); the save loop's only busy check (`saveLoop.ts:1396`); no `networkSecurityConfig`; the vectors file holds a raw DEL that `SchedJson` accepts.
8. INHERITED FROM SIZING: the due copy and outbox never enter `.bin` or `.rtb`.

## Open items
- Product questions: none.
- For the Orchestrator: the header narrowing (improvement 2) refuses, at confirm, a native schedule with a non-ASCII header value, using existing copy. It is adopted as directed by the brief. If the Orchestrator judges it a product trade-off (MC-091), ask the maintainer, with "adopt" recommended: the alternative is a schedule that likely retries on every slot and never sends.
- Records: MC-13805.. may record the `not-saved`/ack/consume counting rule and the narrowing; the session writes them.
- Closing keywords: `Closes #2344`; #2150 per MC-13709 3, which the Orchestrator checks.
- Senior-advisor: no new challenge recommended (no structural change from round 1); the Orchestrator decides.
- Device path for the outbox directory: the coder or device runner takes it from `SchedState`'s root on HEAD (`SchedRegistrationTest.kt:111` shows the `sched/outbox/native-reply/r` layout).

Artifacts: this file only. No repository writes. Commands were reads, greps, `git log`, `git status` and `Get-Content` slices in the worktree.
