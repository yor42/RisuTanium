# #2344 B-2b2 stage handoff: PR-A1 (page claim path and intake, dormant)

Session 2026-12-20, worktree `b2b2`, branch `claude/b2b2`, base origin/main `bad527082`. PR-A1 is `Refs #2344` and `Refs #2150`; neither issue closes here (MC-13709 3). Next stages: PR-A2 (preparer, writers, reconcile), then PR-B (export warning with 8 locales, Kotlin F3 backstop, `SCHED_SYNC_OPEN` flip, `Closes #2344`).

## Completed (PR-A1)
- **S1:** bridge wrappers and the probe in `schedHost.ts`; `nativeClaimPort.ts` (claim, noteAttempt, claimState polling cancel path, settle, stranded converter); arm authority (the state file's arm drives the native port's snapshot, so an owed entry is never recorded `needs-confirmation`); Android owner and boot selection (unknown probe never selects the state-file port); `scheduleHostLifecycle.ts` hub (`registerIntake`, visible, hidden, busy set); `abortScheduledRuns(cause, ids?)`; typed events; `SchedSyncProbeTest.kt`.
- **S4a/S4b:** stamp holder (`baselineStamp`, unknown fails closed); `importScheduledPair`; `saveAndWait` moved to `storage/commitWait.ts` with a shim; `scheduleVerdict.ts`; `scheduleIntake.ts` (settle-gated consume, ack last, held/deferred never acked); wiring statement in the boot (awaited; a rejected import fails the boot closed).
- **Gate 2 remediation:** `scheduleRecordKey.ts` attributes blob-less UNREADABLE outbox listings to their occurrence by the deterministic record key (attempts 1..8, TS derivation pinned to the Kotlin vectors); `exists` without a save mark fails closed.
- No Kotlin production change; `SCHED_SYNC_OPEN` stays false.

## Gates
Plan: designer revisions 1-5, Gate 1 `g1-r1..r4` [REJECT], `g1-r5` [EDITORIAL]; senior-advisor `ADVISOR.md` after three rejects; maintainer rulings MC-13700..13709 in `Agents/mc/b2b2.md`. Implementation: Sonnet coders (S1, S4, remediation `rem1.md`), mutants 24 + 26 + 5 killed in scratch copies. Gate 2 (opus-reviewer): `g2-a1-r1.md` [REJECT] F1 (unreadable record stranded), F2 (`exists` + no mark); `g2-a1-r2.md` [APPROVE]. Accepted deviations: S1 2 (a cancel before the run starts ends `failed: stopped`), 3 (native owner built in the boot), 4 (stranded converter set through `setStrandedClaimConverter`), 6 (probe state semantics); S4 usage modelKey, the fifth `importScheduledPair` parameter.

## Tests
`node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/android src/ts/bootstrap src/ts/storage/tests/store2 src/ts/pluginImport`: 643 files, 15,085 passed, 72 skipped, 0 failed (reviewer and orchestrator). svelte-check 0 errors. Kotlin `SchedSyncProbeTest` passed in a scratch gradle copy (S1 coder). CI is the full run.

## Leftovers
1. PR-A2 per `PLAN.md` (A2 sections); it starts from merged A1.
2. PR-B per `PLAN.md` Open items: pre-flip arms Android refuses, post-flip armed schedules that become non-transiently refused, possible small Kotlin change for the pick-to-claim window, device rows (stale residual hide event, R2), update of the flip tests (`SchedBridgeTest.kt:111`, `SchedClaimsBridgeOpsTest.kt:498`).
3. Gate 2 non-blocking: a SHA-1 padding vector gap and a lone-surrogate id divergence in `scheduleRecordKey.ts` (theoretical); the reason label on a blob-less live listing.
4. Governance: the sonnet-coder worktree auto-grant did not apply because the hook saw the main checkout as cwd; exact grants were registered per coder. MC block 13700..13709 is used up; more entries need a new block from lane A.
5. The shared `node_modules` junction was created in the worktree (ignored).

---

# PR-A2 (preparer, revocation, content reconcile, commands), dormant

Branch `claude/b2b2` from origin/main with A1 merged (PR #2362). `Refs #2344`, `Refs #2150`; no closing keyword (MC-13709 3).

## Completed
- **S2:** `schedulePrepare.ts` (`prepareDueEntry`), `scheduleTripwire.ts`, `scheduledRequestRest.ts`, slot window in `scheduleDue.ts`, `hasPendingConnectionKey`, due-entry vectors shared with Kotlin (`SchedDueVectorsTest.kt`, `due-entry-vectors.json`, `header-control-vectors.json`). Typed refusals only; http, Bedrock, Vertex, `${NAME}`, multi-line key, header control characters, tool-bearing (enabled MCP), too-large pre-bound, envelope-equals-placed-key checks.
- **S3/S3w:** `scheduleRevoke.ts` (override-only native-first revocation), `scheduleReconcile.ts` (one epoch, `lastSent`, `owed` flag, backoff), `scheduleNativeSync.ts` (boot reconcile and triggers) with one awaited wiring line in `scheduledRunBoot.ts`, `runCommands.ts` writers (arm/edit, disarm/delete, pause, switch, caps, cancel, Stop). Switch-on starts the runner in every probe state; switch-off and Stop call `abortScheduledRuns('cancelled')`.
- **Gate 2 remediation (`rem2.md`):** the first sync carries the new caps with entries prepared under them; the reconcile re-checks the seal before every native write.
- No Kotlin production change; `SCHED_SYNC_OPEN` stays false.

## Gates
Gate 2 (opus-reviewer): `g2-a2-r1.md` [REJECT] F1 (caps order), F2 (seal re-check); `g2-a2-r2.md` [EDITORIAL], F1 and F2 closed. Coder reports `impl-a2s2.md`, `impl-a2s3.md`, `rem2.md`. Mutants: 51 (S2), 48 (S3), plus the touched ones in rem2, all killed in scratch copies. Records: MC-13800 (a refused native revoke shows `failGeneric`), MC-13801 (shell edits outside the write guard) in `Agents/mc/b2b2b.md`.

## Tests
`node node_modules/vitest/vitest.mjs run src/ts/process/utility src/ts/android src/ts/bootstrap src/ts/connections src/ts/storage/tests/store2 src/ts/pluginImport src/lib/Setting`: 910 files, 17,696 passed, 0 failed before the remediation; affected dirs 493 files, 7,300 passed after it (coder). svelte-check 0 errors. Kotlin `SchedDueVectorsTest` 7 tests passed in a scratch gradle copy (JDK 21). CI is the full run.

## Leftovers
1. Gate 2 round 2 editorials, non-blocking: the `maxSchedules` min() wording and direction, the E1 comment reason, two surviving fallback mutants, the "every native write" wording.
2. PR-B: export warning with 8 locales, Kotlin F3 header backstop (share `header-control-vectors.json`), the `SCHED_SYNC_OPEN` flip and its tests (`SchedBridgeTest.kt:111`, `SchedClaimsBridgeOpsTest.kt:498`), flip-time handling of pre-flip Android arms and of schedules that become non-transiently refused (they record `missed`), the pick-to-claim window decision, device rows (hide with owed sync, R2).
3. Product: user-facing copy for refusals and the `native-refused` message (UI ticket); notice titles use existing keys.
4. A Responses-format preset cannot be armed through the real path (`UTILITY_FORMATS`); its preparer branch is tested through the scripted preview only.
5. One test-only `Record<string, any>` in `schedulePrepare.test.ts`.

---

# PR-B (export warning, native header backstop, flip), closes #2344

Branch `claude/b2b2` from origin/main 812861511 (A1 #2362 and A2 #2380 merged). Carries `Closes #2344` and `Refs #2150`.

## Completed
- **B-S1:** `src/ts/drive/exportScheduledReplies.ts` runs one intake pass (bounded by `SCHED_HOST_TIMEOUT_MS` plus `EXPORT_INTAKE_CEILING_MS`, Cancel race is a defensive guard) and asks one confirm naming scheduled replies held outside the database before any `.bin` (full, partial) or `.rtb` export; a decline writes nothing. Counted set per Gate 1 (deferred only from pre-import branches; held only unreadable, refused-before-write, strays). `scheduleIntake.ts` and `scheduleHostLifecycle.ts` return the count; two new en.ts keys in all 7 locales (translator).
- **B-S2:** `SchedHeaderRules` in `SchedSender.kt` (token names, reserved names, values with C0 or DEL refuse; failure `prepare (request)`, no retry), shared `header-control-vectors.json` (rows `name-non-ascii`, `name-with-nul` added). Non-ASCII narrowing dropped (MC-13805; R-B3 stays an UNVERIFIED follow-up).
- **B-S3:** `SCHED_SYNC_OPEN = true`; `SchedBridgeTest`, `SchedClaimsBridgeOpsTest`, `SchedSyncProbeTest`, `SchedRegistrationTest` updated (production sync opens only with a registered sender).
- Rulings MC-13802 (refused-for-good armed schedules stay as is), MC-13803 (R2 window accepted), MC-13804 (Wi-Fi window for D1/D3), MC-13805 (orchestrator decision) in `Agents/mc/b2b2b.md`.

## Gates
Gate 1: `g1b-r1.md` [REJECT] S1-S5, `g1b-r2.md` [EDITORIAL]. Plan: `PLANB2.md` plus `AMEND-B.md`. Gate 2 (opus-reviewer, three contracts): `g2b-r1.md` [EDITORIAL].

## Leftovers
1. Gate 2 non-blocking: two uncovered counted-held exits in T-B1 (stretch refusal, first parse hold), a vectors row with token punctuation in a header name, cn/zh-Hant singular pronoun.
2. R-B3: whether Android's client sends non-ASCII header values (UNVERIFIED).
3. Refusal copy, the typed `native-refused` message and notice titles for the UI ticket.
4. Device rows (Note 9 phone 1, debug HEAD APK b4b8395a, base APK fd32271f at 812861511, Wi-Fi off; evidence in %TEMP%isu-b2b2dev1 and dev2): D6 schedule armed before the update stays armed with the same data after `install -r`, no crash lines, native per-id absence UNVERIFIED (the page does not expose the id; snapshot returns no entry text). D5: probe `bad-patch` (open), the `.bin` export asked its three fork-only confirms and no scheduled-replies confirm (nothing held) and reached the native save sheet in under 3 s; the sheet is the maintainer's to tap, so the write and the `.rtb` export are UNVERIFIED. After HOME at the save sheet and relaunch the page was alive but painted blank (undiagnosed, not reproduced). D2: three edits each reached the native arm (arm.at) within about 100 ms of the Save click, before HOME; CDP answered while hidden (R5: JS runs after hide); the hidden-landing path itself was not exercised. D1 and D3 (native run after the flip, Wi-Fi window MC-13804) NOT RUN: the master "Scheduled runs" switch is a disabled checkbox on this build ("can be set up, but they won't run until a later update"), so no schedule is switched on, no SCHED_RUN job or alarm is registered (dumpsys jobscheduler/alarm checked) and the native send path is unreachable until the UI ticket enables the switch. D4 (preview cost) NOT RUN. Native run behaviour after the flip therefore stays UNVERIFIED on a device; unit and mutant evidence only.
