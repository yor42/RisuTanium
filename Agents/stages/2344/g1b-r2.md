[EDITORIAL]

# Gate 1 round 2, #2344 PR-B plan revision 2 (`Agents/stages/2344/PLANB2.md`)

Reviewer: opus-reviewer, fresh and independent of round 1, the designer and the implementer.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b2b2`, HEAD `812861511`. The working tree is dirty only in records: `M Agents/mc/b2b2b.md`, plus untracked `?? Agents/stages/2344/PLANB.md`, `PLANB2.md` and `g1b-r1.md`. No application file is modified.
Method: source reads, greps, and line-ending and attribute checks. No vitest, gradle or `pnpm check` was run (Gate 1). Every claim below comes from reading source unless it is marked executed.

## Summary
- All five round-1 SUBSTANTIVE findings (S1-S5) and all five editorials (E1-E5) are closed. I checked each against source, not against the plan's own dispositions.
- The new material holds on the critical contracts: the counted set, the bounded wait, the header narrowing on both sides, the flip test list and the device-row Wi-Fi split.
- There is no SUBSTANTIVE finding. Seven EDITORIAL corrections follow. The most consequential:
  - E-R2-1: the export's Cancel cannot be reached where the wait runs. Android is the only platform whose probe can answer `open`, and Android is a Tauri page, which gets no Cancel. The 30 s ceiling is the real bound.
  - E-R2-2: D1 and D6 name a "typed event" as acceptance, but no production code subscribes to schedule events, so a device run cannot observe it.
- There is one Maintainer question: the premise behind the non-ASCII header narrowing is unverified (see below). It does not block.

## Round-1 closure check
| item | status | evidence (source, not the plan) |
|---|---|---|
| S1: counted set | CLOSED | The row-less `deferred` exit (`scheduleIntake.ts:396-398`) is reachable only for an occurrence created at `:487`, which is from a readable blob; occurrences from rows are created at `:464`. So the premise "only through a readable record" holds. Live exit `:404-406`. The `ack` deferral (`:321-324`), both `consume` holds (`:389-391`, `:416-418`) and `not-saved` (`:386-388`) are excluded. Every counted `held` reason is pre-write: `blockedBy` `:337-340`, parse holds `:341-356`, and stretch reasons `:378-380`, where `:368-370` returns before any write. T-B1 (f)-(j) and M-B12/M-B13 cover the four state kinds round 1 named plus `not-saved`. The `not-saved` rationale holds: `.rtb` `saveFirst` `:292` and `unsavedExcluded` `:296`; `.bin` names Utility conversations (`backuplocal.ts:1446`). |
| S2: Wi-Fi | CLOSED | MC-13804 (`Agents/mc/b2b2b.md:17`) grants D1 and D3 only. PLANB2 has exactly D1 and D3 Wi-Fi on and every other row off. D1 acceptance now needs `dumpsys jobscheduler` job history plus three `hidden`-ended outbox records, read before reopening. The `hidden` marker is real (`SchedSender.kt:187`). The three-attempt premise holds under the default caps (`SchedDue.kt:53`, 5 min) and the expedited bound (`SchedSender.kt:21`, 150 s). Both retry fits pass: 20+30 < 150 and 60+30 < 130 (`:200-202`). |
| S3: K-T2 | CLOSED | K-T2 now scripts `NotConnected` three times, as r10 does (`SchedSenderTest.kt:415-423`, gates `(1,0),(2,0),(3,0)`, used 0). The pre-fix and post-fix statements are consistent with `prepare` `:81-103` / `:109`. |
| S4: M-B11 | CLOSED | T-B2b fires the Iris prompt and asserts pass, then iris, then (key), then replies. Under M-B11 the order becomes iris, pass, replies, so the mutant is killed. The harness mocks `alertConfirm` (`exportIrisHistory.svelte.test.ts:127-133`). |
| S5: test list | CLOSED | `SchedRegistrationTest.kt:163-178` is listed with intent K-T9. The `IntakeStart` literal sites match my grep: `scheduleHostLifecycle.test.ts:99`, `:125`, `:140`, and `scheduledRunBootNative.test.ts:214`. `:118` (`async () => { throw }`) infers `Promise<never>` and stays assignable. Both `vi.mock` factories are untyped. I found 6 `SchedBridge(` constructions under `src/test`, matching the plan. `scheduleIntake.test.ts:627` (`runPass()` resolves undefined) stays green because `runPass` wraps `start` (`:217-219`). |
| E1 | CLOSED | Invariant 2 is restated as "no wait between the last prompt and the writer", matching `backuplocal.ts:1967-1968`. |
| E2 | CLOSED | The R-B3 mechanism is restated (`NotConnected`, V4). |
| E3 | CLOSED | K-T1 gives every row a bearer header. |
| E4 | CLOSED | The copy direction makes no "later" promise. |
| E5 | CLOSED | `held()` is kept. `toTail` has no caller outside `:640` (grep over `src`: 0 other hits). |

## Findings

### E-R2-1. EDITORIAL: the export's Cancel cannot be reached where the pass runs; the ceiling is the bound
- **What the source shows:**
  - `runExport` hands Cancel only to non-Tauri pages: `task.useToken(isTauri ? null : cancel)` and `createExportWaitGate(cancel, !isTauri)` (`exportShell.ts:235-238`, `:247`). The comment at `:227` reads "A web export offers a Cancel ... (a desktop export does not)".
  - `isTauri` is `__TAURI_INTERNALS__` (`platform.ts:19`), which is true on the Android Tauri page. The T-B2 harness itself sets `isTauri: true` (`exportIrisHistory.svelte.test.ts:23`, `:73-74`).
  - The probe answers `open` only from the Android host channel. Desktop and the web get `none`, which maps to `unavailable` (`schedHost.ts:43-52`, `:320-321`).
- **Consequence:** the `session.cancel.race` branch, AS-6, the T-B4 Cancel row and M-B15 test a path that production cannot reach. The plan's statement "The `.bin` wait already shows `collect` with Cancel (`backuplocal.ts:1836`)" is false on Android. On Android the person waits up to the 30 s ceiling plus up to 15 s for a first probe still in flight (`schedHost.ts:13`, `:424-427`; that wait sits outside `withCeiling`). The wait is bounded, so no contract fails.
- **Correction:**
  - Restate improvement 1 and invariant 3: the bound is `SCHED_HOST_TIMEOUT_MS` for the probe plus `EXPORT_INTAKE_CEILING_MS`. Cancel is a web-only guard and is unreachable while the probe can be open.
  - Keep the race (it is cheap), but label AS-6, T-B4's Cancel row and M-B15 as a defensive guard, not acceptance of user-visible behaviour.

### E-R2-2. EDITORIAL: D1 and D6 name a "typed event" that a device cannot observe
- **What the source shows:**
  - `scheduleRunEvents.ts:4-5`: "Nothing here renders anything; a later screen subscribes with `onScheduleRunEvent`. With no listener an event is dropped."
  - A grep for `onScheduleRunEvent(` outside tests finds only its definition (`scheduleRunEvents.ts:42`).
  - The debug APK runs a production bundle (`live-checks.md:83`, `:89`), so a CDP session has no module handle to subscribe with.
- **Consequence:** D1's "the typed failed event (`network`) appears" and D6's "the typed refusal event at the slot" cannot be met as written. The device runner would report the clause unobservable on a gating row.
- **Correction:** name observable channels and keep the event clause out of gating acceptance.
  - For the outcome, the schedule card's last line ("failed"/"missed" from `runCopy.ts:123-131` `lastLine`), read through CDP DOM text.
  - For "row acked", the host outcome files, read through `run-as` (read only).
  - For D6's refusal, "no native entry", already in its acceptance, read from due-v1.

### E-R2-3. EDITORIAL: parallel B-S1/B-S2 coders need separate worktrees or serialization (ownership.md)
`PLANB2.md:70` and `:95` run B-S1 (coder 1) and B-S2 (coder 2) in parallel, and the plan names only worktree `b2b2`. `docs/workflow/ownership.md:7` says "Only one application-code writer per checkout may be active at a time". `:9` requires separate worktrees and a named integration owner for parallel writers.

The file sets are disjoint. However, each stage's TS run over `src/ts/process/utility` and `pnpm check` would observe the other coder's half-edited files, and the vectors regeneration rewrites files.

Earlier stages of this ticket used the same wording (`PLAN.md:90`, `:239`, `:257`), so the Orchestrator's dispatch practice decides this. State it as: separate worktree plus integration owner, or B-S2 after B-S1.

### E-R2-4. EDITORIAL: the vectors regeneration rewrites the due vectors too, with LF endings
- `SCHED_WRITE_VECTORS=1` writes both `DUE_FILE` and `HEADER_FILE` (`scheduleDueVectors.test.ts:191-194`) as `\n` text (`:183-185`).
- Executed: both files are CRLF in this worktree (`header-control-vectors.json` CR=130/LF=130, `due-entry-vectors.json` CR=2527/LF=2527).
- Executed: `git ls-files --eol` gives `i/lf w/crlf attr/` for both.
- The blobs therefore stay equal through autocrlf, but the working-tree bytes of an unrelated file change.
- **Correction:** after regeneration, `git diff --stat` must show only the one `sendable` line in `header-control-vectors.json`, and `due-entry-vectors.json` must show no content diff. The plan's "One line changes" should name that check.

### E-R2-5. EDITORIAL: the shared vectors do not pin the name-token class beyond space, colon and empty
- The plan's Kotlin predicate refuses "a name that is not an RFC 7230 token (the class of `HEADER_NAME_TOKEN`)". The vectors carry only `name-with-space`, `name-with-colon` and `name-empty` (`scheduleDueVectors.test.ts:174-176`).
- A Kotlin implementation using `Char.isLetterOrDigit()` or `!isWhitespace()` would accept `é` or NUL in a name and still pass K-T1, which breaks invariant 8 ("agree on every row") in spirit.
- **Correction:** add producer rows `name-non-ascii` (`'Xé': 'a'`) and `name-with-nul` (`'X\u0000': 'a'`), both `sendable: false`. The page already refuses both through the regex at `scheduleTripwire.ts:17`. Add a mutant "name check by letter/digit class" killed by those rows.

### E-R2-6. EDITORIAL: invariant 7 is broader than the mechanism
Invariant 7 says "A header outside the vectors' sendable set never reaches the transport".
- The Kotlin predicate runs on the stored (placeholder) headers in `prepare`.
- The placed key value is checked later, by `SchedPlacement.hasControl`, for C0 and DEL only (`SchedPlacement.kt:34-37`), not for characters `>= 0x80`.
- The page closes this at confirm: `headersAreSendable(captured.headers)` runs on the captured request carrying the plain key (`schedulePrepare.ts:408-431`), and the envelope must match (`:395`).

Restate invariant 7 as "the stored headers", and name the page check as what guarantees the placed key. Optionally extend `SchedPlacement.hasControl` to `>= 0x7f` (one token).

### E-R2-7. EDITORIAL: two small misstatements
- R-B1 cites `rtbExport.ts:12-14` for "a visible-triggered pass during the walk is pre-existing". Those lines are about the store2 garbage collection pass pausing while busy, not the intake. The pre-existing exposure is real: a visible trigger after the Android save dialog returns runs `runIntake('visible')` (`scheduleHostLifecycle.ts:86-87`) while the walk proceeds. The citation is wrong.
- B-S2 says `hasControl`/`hasControlCharacter` "are unchanged for their other users". `hasControlCharacter` has no production user; only `scheduleTripwire.test.ts:10`, `:80` import it. This is harmless.

## Checked premises (verified, no finding)
- **Intake:**
  - `start()` and `running`/`rerun` (`scheduleIntake.ts:513-530`): a `start` during a pass returns the same `running` promise, and the loop runs again. So resolving with the final pass's count gives every caller the count of a pass begun after its call. That is safe under the shared `lastCount`, cleared per pass.
  - `pass()` early returns are at `:445-452`.
- **Boot registration:** the intake is registered on the open path whatever the switch (`scheduledRunBoot.ts:110-115`). So a never-used device with the probe open runs a cheap pass and asks nothing. A failed incarnation or registration gives the unchecked confirm, as round 1 accepted.
- **Module graph:**
  - `utilityRuns.svelte.ts` has no imports, so the hub adds only itself, `schedHost` and `hostBridge` to `backuplocal`/`rtbExport`.
  - `scheduleModuleGraph.test.ts` checks only modules inside `schedules/` and value-import cycles among them. The new module lives in `drive/` and adds no edge inside `schedules/`.
- **Existing export tests:** the only drive test that installs `__risuTaniumHost` is `nativeImportRoute.svelte.test.ts`, an import test. Export tests get `none`, which gives `unavailable`, and no prompt.
- **`.bin` sites:** `backuplocal.ts:1964-1976` and `:2401-2409` match the plan. Every `.bin` and `.rtb` entry is user-initiated (`UserSettings.svelte`, `DataBackupRow.svelte`, `productionBootUi.ts:118`, `rtbExportEntry.ts:165`). No unattended export would meet the new confirm.
- **`.rtb`:** `RtbExportDeps` literal members exist only at `rtbExportKeys.test.ts:167` and `rtbFixtures.ts:573`; the line numbers differ slightly from the plan's but the sites are the same. Live `:572`. The order `:253-265`, `:283`, `:292` holds.
- **No production event subscriber,** so the export pass's `deliver`/`emit` posts no alert that could replace an export prompt (alert slot interleave checked).
- **Flip:**
  - Main sites: `SchedBridge.kt:12-13`, `:33`, `:46`, `:108`; `SchedState.kt:18`.
  - Test sites: `SchedBridgeTest.kt:111`, `:359-363`; `SchedClaimsBridgeOpsTest.kt:498` (`ops.kit.sync` only, with the switch off, `:275`, `:327`, `:362`; no `SchedSync` through its bridge); `SchedSyncProbeTest.kt:54-58`, `:84`; `SchedRegistrationTest.kt:163-178`.
  - `MainActivity.kt:531` passes no `syncOpen`.
- **Header vectors:** the `value-non-ascii-text` row is `sendable: true` today (`scheduleDueVectors.test.ts:173`). No Kotlin test reads the file yet, so K-T1 is its first consumer. The prepare refusal path is `schedulePrepare.ts:428-431`. The non-ASCII names in the app's own provider headers are ASCII (`openAI/requests.ts:597-598`).
- **MC-13802/13803:** still recorded limitations. No disarm sweep and no R2 Kotlin. The invariants hold and no reopen trigger fired.

## Maintainer questions
- **Non-ASCII header values (improvement 2, MC-091).** The plan narrows sendable header values to printable ASCII on both sides. That refuses at confirm a schedule the page path could send, since browser `fetch` accepts Latin-1 ByteString values.
  - The stated justification is "a schedule that likely retries on every slot and never sends". That is UNVERIFIED: neither round found the Android HTTP client source in the repository.
  - My recollection, UNVERIFIED and not reopened here, is that AOSP's bundled OkHttp skips header-value validation for app compatibility. If so, such a value would be sent as UTF-8 and work.
  - Options:
    - (a) Adopt as a conservative rule, recorded as such (an MC-091 amendment naming the unverified failure).
    - (b) Ask the maintainer.
    - (c) Keep the page rule at C0/DEL and let F3 refuse only control characters.
  - Either way the record must not state the failure as established. Security (CR/LF/NUL) is unaffected by the choice.

## Non-blocking improvements (advisory)
1. **Wait wording in D1.** "Wait to slot +5 min" may be short under app-standby job deferral. Better: "wait until the job history shows a finished SCHED_RUN, up to N min, then read the outbox". Cost: none.
2. **A counted-but-in-flight note.** `deferred` counts live and between-retry failure records as replies. That is conservative and matches round 1's closure, but the copy says "replies". A neutral "scheduled replies or runs in progress" would be fully accurate. The translator cost is small.

## Simpler path (MC-777, advisory)
None found. The counting lives in the one place that already classifies outcomes. The only structural simplification is to drop the Cancel race in favour of the ceiling alone, since Cancel cannot be reached where the probe is open. The race costs about 3 lines, so keeping it as a guard is fine.

## Rebuttals from the previous round
- The plan answers every S and E item as ADDRESSED, with no rebuttal.
- Declining improvement 3 (lazy hub import) is an advisory decline. ACCEPTED: the added graph is three small modules (`utilityRuns.svelte.ts` has no imports), and a lazy chunk would need its own failure arm.

## Gate routing note
Gate 2 as `opus-reviewer` over the three named contracts fits. I see no structural change that warrants a new senior-advisor challenge.

## Evidence and artifacts
Commands, all read-only:
- `git log --oneline -3` and `git status --short` in the worktree.
- `Get-ChildItem` of `Agents/stages/2344`.
- Executed: CR/LF byte counts of `header-control-vectors.json` and `due-entry-vectors.json`.
- Executed: `git ls-files --eol` and `git check-attr -a` over `src-tauri/gen/android/app/src/test/resources/sched/`.

Greps:
- `SchedBridge(`, `syncOpen` and `SCHED_SYNC_OPEN` in Kotlin main and test;
- `SchedSync(`, `sched.sync` and `dormant` in Kotlin tests;
- `registerIntake(`, `IntakeStart`, `startScheduleIntake` and `IntakeTrigger`;
- `toTail`, `heldScheduledReplies` and `intakeToTail`;
- `hasControlCharacter` and `headersAreSendable`;
- `onScheduleRunEvent` and `scheduleRunEvents` importers;
- `__risuTaniumHost` in tests;
- `.bin` and `.rtb` entry callers and `RtbExportDeps` `conversations:` sites;
- `isTauri` definition and `useToken`;
- `X-Title`/`HTTP-Referer`;
- `minutes` caps in Kotlin;
- `'missed'` in schedules;
- `parallel` in stage files;
- ownership.md checkout rule.

Nothing was executed against the code: no vitest, gradle or `pnpm check`.

Artifacts: this file only, `C:\Users\yor42\AppData\Local\Temp\risu-b2b2\g1b-r2.md`. No repository writes.
