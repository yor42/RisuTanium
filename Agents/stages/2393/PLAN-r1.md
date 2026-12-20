STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

## Summary
Ticket #2393, Tier 2, base `claude/schedswitch` at 6bf8f100e (worktree clean except untracked `Agents/mc/schedswitch.md`). Rulings MC-14040..14043.
Five parts: (1) live master switch with a confirm on ON (MC-14042); (2) runner status line from a new tiny status module (MC-14041); (3) one app-wide report listener installed at App script level, with hidden-page holding and per-kind coalescing (MC-14040); (4) refusal copy: `native-refused`, `prepare-refused`, `clock-changed` (MC-14043); (5) en.ts keys plus 7 locales.
Engine touch: one small, non-persisted seam (`scheduleRunnerStatus.ts`; boot delegates to it). It is not a critical-contract change. Q1 below is an optional at-least-once engine change, and it is critical if chosen.
Deviation from the brief: toasts use `postToast({ kind: 'info', text, sub })`, not `alertToast`. `alertToast` drops a toast whose text is already visible (`src/ts/alert.ts:485-490`), so two different runs that failed at the same time would collapse into one toast.
Five open questions (Q1-Q5). Only Q1 changes code structure (S1/S3). The others change mapping tables or one condition.

## Requirements and scope
- R1 Switch (`ScheduledRunsSection.svelte:141-147`): replace the disabled `CheckInput` and `switchLockedNote` with a live box bound to local state and disabled while `busy`. ON: `alertConfirm(switchConfirm)`. Cancel restores the box to off and calls nothing. Confirm calls `run(() => setScheduleSwitch(true))`. OFF: `run(() => setScheduleSwitch(false))` with no confirm. A failure goes through `failureText` into the existing `actionError` line (`:100-118`, `:158-160`). `setScheduleSwitch` is at `runCommands.ts:772-810`.
- R2 Status line: render it only when `read.ok && read.switchOn` and status is `waiting-for-host` (copy `runnerWaiting`) or `gave-up` (copy `runnerGaveUp`). `running` and `no-host` render nothing; off-app keeps `offAppNote`. Add `role="status"` and `data-testid="scheduled-runs-runner-status"`.
- R3 Listener (MC-14040): installed once per page life from `App.svelte` script level, next to `installReplyNotifications()` (`App.svelte:52-56`). It takes `outcome` (failed, skipped or missed; `showReport` already filters out done and claimed, `scheduleRunEvents.ts:79-92`), `prepare-refused` and `clock-changed`. `intake-held`, `sync-*`, `probe-*` and `runner-status` are ignored (console-only per MC-14043). While `document.visibilityState !== 'visible'` the listener holds notices in memory and posts them on `visibilitychange` to visible. It never throws on a taken event.
- R4 Copy (MC-14043): `FAILURE_TEXT['native-refused']` becomes `failNativeRefused` (`runCopy.ts:40`). Add `prepare-refused` reason groups and `clock-changed` copy. MC-13800's exclusion in `runCopy.test.ts:18-21,48` is removed.
- R5 en.ts keys in the `scheduledRuns` group (`src/lang/en.ts:5046-5132`); the 7 locales come from the translator; `localeParity.test.ts` must pass.
- Out of scope: #2346 (Run now, Done by you), system notifications, Kotlin, the Node state file, new themeable parts (none is added; `ToastHost.svelte:290-291` already has `toast-sub`).

## Approach and stages
One app-code writer at a time. Each step ends with its targeted tests green and its mutants killed in a scratch copy.

- **S1 Status seam (engine, small).** New `src/ts/process/utility/schedules/scheduleRunnerStatus.ts`:
  - module state `status = 'waiting-for-host'` and a subscriber set;
  - `currentRunnerStatus()`;
  - `onRunnerStatus(fn) => () => void`, which neither requests a drain nor counts as a taker;
  - `setRunnerStatus(next)`: on a change, sets the status, calls the subscribers (each in try/catch), then `emitScheduleRunEvent({ kind: 'runner-status', status })`;
  - `resetRunnerStatusForTests()`.
  In `scheduledRunBoot.ts:46-59`, `runnerStatus()` returns `currentRunnerStatus()`, `setStatus` calls `setRunnerStatus`, and `resetScheduledRunBootForTests` (`:241-249`) calls the reset. The value set and transitions do not change (`:36-38`, `:61-73`, `:159-169`, `:203-220`). The legacy read-only page never calls `scheduledRunsAtBoot` (`bootstrap.ts:617` sits in the writable branch), so the status stays `waiting-for-host` there, which meets the obligation.
  - Why not subscribe through `onScheduleRunEvent`? Every attach requests a full drain (`scheduleRunEvents.ts:61-69`). Any listener that returns normally also "takes" outcome reports (`:48-58`), so a status-only subscriber in Settings would mark reports shown that only the app listener displays.
  - Why not a `runCommands` wrapper? It still needs a subscription.
  - Alternative considered (S-c): track the status inside the App listener, relying on App mounting before `loadData` (`main.ts:35,52`). Rejected because it depends on that implicit order.
- **S2 Copy.** In `runCopy.ts` (pure, `language` plus type imports only):
  - `failNativeRefused` in `FAILURE_TEXT`;
  - `outcomeHeadline(state: 'failed'|'skipped'|'missed')` and `outcomesSummary(n)`;
  - `PREPARE_GROUP: Record<PrepareRefusal, 'key'|'connection'|'too-large'|'conversation'|'generic'|'none'>`, typed against `scheduledRequestRest.ts:63-70` with a type import, so a new reason fails `pnpm check`. `prepareRefusedText(group)` and `prepareRefusedSummary(n)`. An unknown reason string maps to `generic`;
  - `clockChangedText()` and `clockChangedSummary(n)`;
  - `runnerStatusText(status)` returns null for `running` and `no-host`;
  - `noticeName(text)`: first line, at most 60 code points, `…` when cut.
  Add the en.ts keys below and remove `switchLockedNote`. Update `runCopy.test.ts`.
- **S3 Listener.** New `src/ts/process/utility/schedules/runNotices.ts` with `installRunNotices(deps?: Partial<RunNoticeDeps>): () => void`.
  - Deps: `post` (default `postToast`), `visible`, `onVisible` (a `visibilitychange` listener on `document`), `after` (setTimeout with cancel), and `nameOf(id)`. The default `nameOf` reads `DBState.db.utilitySchedules` through `readSchedules` (`scheduleList.ts:83`) and returns `noticeName(envelope.text)` or null.
  - Install is idempotent: a second call returns the first uninstaller, so an App remount never doubles toasts.
  - Static imports only: `scheduleRunEvents`, `scheduleList`, `runCopy`, `toast/toastHost.svelte`, `stores.svelte`, and type imports. Never `runCommands`, `scheduledRun` or `scheduledRunBoot`; this keeps the App graph light.
  - Event handling: an outcome adds `{ kind: 'outcome', state, id }` to `held`. A `prepare-refused` maps to its group; a `none` group is taken and dropped. A `clock-changed` adds to `held`. Then a flush is scheduled if the page is visible.
  - Flush (visible only): debounce 400 ms after the last arrival, at most 2 s after the first, so one drain's reports with awaited acks (`scheduleReportStore.ts:110-125`) land in one batch. Per kind, outcomes then refusals then clock: with fewer than 3 of a kind, post one info toast each (`text` = headline, `sub` = name when known); with 3 or more, post one summary toast for that kind.
  - `onVisible` schedules a flush.
  - App wiring: one script-level line `installRunNotices()` beside `installReplyNotifications()`. Attaching requests the replay drain (`scheduleRunEvents.ts:63-65`); a request before the boot registers its drain stays pending (`:135-149`).
  - Add `runNotices.ts` and `App.svelte` to `GUARDED` in `runDormancy.test.ts:11-20`.
- **S4 Section.** Add the switch and the status line in `ScheduledRunsSection.svelte`.
  - Local `switchShown = $state(false)`, set from `next.state` inside `refresh()` after `listing = next` (`:33-44`). Use `<CheckInput bind:check={switchShown} disabled={busy} onChange={onSwitch} …>`. A plain `check={…}` prop cannot revert a cancelled tick, because `CheckInput` keeps its own `$bindable` value (`CheckInput.svelte:19-20,48-50`).
  - `onSwitch(on)`: when on, ask `alertConfirm`; on decline set `switchShown = false` and return. Then `await run(() => setScheduleSwitch(on))`; the `refresh()` in `run`'s finally block re-syncs the box.
  - Status: `let runner = $state(currentRunnerStatus())`, plus `onRunnerStatus` inside the existing `onMount` cleanup (`:51-58`).
  - Theme tokens: `text-textcolor2` for waiting, `text-draculared` for gave-up, and no `data-part` (the test at `ScheduledRunsSection.svelte.test.ts:452-458` checks `data-part`).
- **S5 Locales.** The translator adds the new keys in ko, cn, zh-Hant, ja, vi, de and es and removes `switchLockedNote`. Run `pnpm exec vitest run src/lang`.
- **S3' (only if Q1 = B).** In `scheduleRunEvents.ts`, the `Listener` type becomes `(event) => void | false` and `emitScheduleRunEvent` counts a listener as taking only when it returns something other than `false`. `runNotices` returns `false` for an outcome while hidden, and on visible calls `requestReportDrain(null)` before the flush. This changes the at-least-once delivery contract (MC-13930), so Gate 2 for S1+S3' goes to opus-reviewer.

Sizing (INFERRED): about 330-400 production lines (runNotices 140, runnerStatus 45, runCopy +70, section +45, boot ±10, App +2, en +20), about 650 test lines, plus 7 locale files. Gate 2: opus-reviewer for S3 even under Q1 = A, because the listener implements the shown half of MC-13930; the others can go to a native Sonnet reviewer.

## Expected files
| File | Kind | Step |
|---|---|---|
| src/ts/process/utility/schedules/scheduleRunnerStatus.ts | new | S1 |
| src/ts/process/utility/schedules/scheduledRunBoot.ts | edit (delegate) | S1 |
| src/ts/process/utility/schedules/scheduleRunEvents.ts | edit, only if Q1=B | S3' |
| src/ts/process/utility/schedules/runCopy.ts | edit | S2 |
| src/ts/process/utility/schedules/runNotices.ts | new | S3 |
| src/App.svelte | one import, one call | S3 |
| src/lib/Setting/Pages/ScheduledRunsSection.svelte | edit | S4 |
| src/lang/en.ts | keys | S2 |
| src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts | translator | S5 |
| tests: scheduleRunnerStatus.test.ts (new), scheduledRunBoot.test.ts (+1 case), scheduleModuleGraph.test.ts (+2), runDormancy.test.ts (GUARDED), runCopy.test.ts, runNotices.test.ts (new, jsdom), src/App.runNotices.svelte.test.ts (new; harness of `App.taskHost.svelte.test.ts`), ScheduledRunsSection.svelte.test.ts (rewrite the switch rows at `:164-179,198-203,452-458`), scheduleRunEvents.test.ts (only if Q1=B) | | per step |

Proposed en.ts keys (`scheduledRuns.*`). Wording is a proposal; Gate 2 reviews it against ui-copy:
- `switchConfirm`: "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed." (MC-14042 content)
- `runnerWaiting`: "Scheduled runs will start once the app has finished starting."
- `runnerGaveUp`: "Scheduled runs couldn't start. Restart the app to try again."
- `failNativeRefused`: "Couldn't update background runs, so nothing was changed. Try again."
- `outcomeFailed`: "Scheduled run failed" · `outcomeSkipped`: "Scheduled run skipped" · `outcomeMissed`: "Scheduled run missed"
- `outcomesSummary(count)`: `${count} scheduled runs didn't complete`
- `prepareRefusedKey`: "This scheduled run can't use its API key" · `prepareRefusedConnection`: "This connection can't be used for scheduled runs" · `prepareRefusedTooLarge`: "This conversation is too long for a scheduled run" · `prepareRefusedConversation`: "This scheduled run's conversation can't be changed" · `prepareRefusedGeneric`: "This scheduled run can't run on this device"
- `prepareRefusedSummary(count)`: `${count} scheduled runs can't run on this device`
- `clockChanged`: "The clock was set back. This run waits until it catches up." · `clockChangedSummary(count)`: `The clock was set back. ${count} scheduled runs wait until it catches up.`
- Removed: `switchLockedNote`.

Proposed `PREPARE_GROUP` (Q2):
- key: secret-ref, key-unknown, key-not-wrapped, key-reentry, multi-line-key, key-mismatch, placement, tripwire
- connection: format, vertex, bedrock, http, needs-plugin, needs-tools, header-control
- too-large: too-large
- conversation: conversation
- generic: stamp-unknown, ledger-unreadable, prepare-threw, and the transient key-pending, key-unavailable, key-changed (never emitted: `scheduleReconcile.ts:256-259`)
- none: unarmed, paused, no-slots

## Invariants and compatibility
- I1: no UI file and neither `runNotices.ts` nor `App.svelte` imports `scheduledRun` or `scheduledRunBoot` (runDormancy I10).
- I2: `runnerStatus()` values and transitions are unchanged, and the `runner-status` event is still emitted. It is `waiting-for-host` on a page that never boots.
- I3: an outcome the listener took is posted once while the page is visible: immediately if visible, otherwise on the next visible. Never twice for one take.
- I4: the switch is written only through `setScheduleSwitch`. A cancelled confirm writes nothing. OFF never asks.
- I5: no persisted format change (MC-350, MC-175, MC-223 unaffected). No new themeable part. No `$DBState`. Untrusted run text is rendered as text only (`ToastHost.svelte:291` text node).
- I6: install is idempotent.

## Acceptance scenarios
- A1 Tapping the off switch asks the confirm. Cancel: box off, no command. Confirm: `setScheduleSwitch(true)`, then refresh.
- A2 Tapping the on switch calls `setScheduleSwitch(false)` with no confirm. `native-refused` shows `failNativeRefused`.
- A3 Status line: switch on with waiting, gave-up, running and no-host statuses; it follows `runner-status` changes live and is absent with the switch off.
- A4 An outcome while visible gives one toast (headline plus name). With 3 or more in one batch, one summary toast.
- A5 An outcome while hidden gives no toast and returns taken. On visible, the toast appears.
- A6 `prepare-refused` gives its group's toast; a `none` group gives nothing. `clock-changed` gives its toast. `intake-held` and sync events give nothing.
- A7 The App mount installs the listener: an outcome emitted after mount is taken and toasted. A second install adds nothing.
- A8 The legacy read-only page keeps `waiting-for-host` (I2), with the Q4 display rule.

## Required tests
All DESIGNED, NOT DEMONSTRATED. Pre-fix base for reproducers: 6bf8f100e.
| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 cancel leaves box unchecked, no `setScheduleSwitch`; confirm calls it with `true` once | regression reproducer | 6bf8f100e: box `disabled`, the click does not change it, so `expect(setScheduleSwitch).toHaveBeenCalledWith(true)` fails on the assertion (add `setScheduleSwitch` to the existing runCommands mock) | section test, mocks of `alertConfirm`, runCommands |
| T2 | A2 OFF calls `false`, `alertConfirm` not called; a refused result shows `failureText` | regression reproducer | as T1: no call is recorded | same |
| T3 | A2 `failureText({reason:'native-refused'})` equals `failNativeRefused` and differs from `failGeneric`; every reason now has distinct copy (remove the exclusion) | regression reproducer | 6bf8f100e returns `failGeneric`, so `not.toBe(failGeneric)` fails | runCopy.test |
| T4 | A3 line shown for waiting and gave-up with the switch on; absent for running, no-host and switch off; updates on `setRunnerStatus` | guard (new) | none: the status module does not exist pre-fix | real `scheduleRunnerStatus`, section mocks |
| T5 | I2 `setRunnerStatus` notifies subscribers and emits `runner-status` once per change; unchanged no-op; `onRunnerStatus` attach does not request a drain (spy `requestReportDrain` via a registered drain that counts calls); boot `runnerStatus()` equals `currentRunnerStatus()` across the existing boot transitions | guard (new) + compatibility guard (boot cases pass before and after) | none | scheduleRunnerStatus.test, scheduledRunBoot.test |
| T6 | A4 visible: 1 and 2 outcomes give 2 posts with `sub` names; 3 outcomes give 1 summary; mixed kinds are summarized per kind; debounce is joined across an awaited ack | guard (new) | none | runNotices.test with `showReport` and a fake drain built like `drainStoredReports` (real `createStateFileReportStore` not needed; use real `showReport` plus an in-memory store implementing `ScheduleReportStore`, MC-329) |
| T7 | A5 hidden: `showReport` answers `shown` (Q1=A) and nothing is posted; a visibilitychange to visible posts it once; a second visible posts nothing more | guard (new) | none | runNotices.test, jsdom `visibilityState` stub |
| T8 | A6 group mapping for every `PrepareRefusal` (table-driven), unknown string gives generic, `none` gives no post; clock posts; `intake-held` and `sync-refused` give no post | guard (new) | none | runCopy.test + runNotices.test |
| T9 | A7 App mount, then `emitScheduleRunEvent(outcome)` returns true and `toastHost.visible` holds the headline | regression reproducer | 6bf8f100e: no listener, so `emit` returns false and the assertion fails (E1 "no production listener") | App.runNotices.svelte.test (App.taskHost harness) |
| T10 | I6 second `installRunNotices()` gives one post per event | guard (new) | none | runNotices.test |
| T11 | I1 GUARDED includes `runNotices.ts` and `App.svelte`; module graph: `scheduleRunnerStatus.ts` value-imports only `./scheduleRunEvents`; `runNotices.ts` does not reach `runCommands` | compatibility guard | not a reproducer: before S3 the new GUARDED path is absent (a setup failure); it must pass after S3 and keeps I1 | runDormancy, scheduleModuleGraph |
| T12 | Section rows that pinned the lock (`:164-179`, `:198-203`, `:452-458`) are rewritten to the live switch; the off-app row keeps no switch and no status line | compatibility guard (rewritten) | the old rows fail after the change by design | section test |
| T13 | localeParity with the new keys | compatibility guard | fails until S5 lands | `src/lang/localeParity.test.ts` |
| T14 (Q1=B) | a listener returning `false` leaves `showReport` at `not-taken` with no key; a later drain after visible shows it and acks | regression reproducer | 6bf8f100e: `false` counts as taken, so `shown` is returned and the test fails | scheduleRunEvents.test |

## Mutants to kill
- M1 ON skips the confirm → T1
- M2 cancel still calls `setScheduleSwitch(true)` → T1
- M3 cancel leaves `switchShown` true → T1 (box state)
- M4 OFF asks confirm → T2
- M5 `native-refused` maps to `failGeneric` → T3
- M6 status line shown for `running` → T4
- M7 status line shown with switch off → T4
- M8 section ignores `onRunnerStatus` (initial read only) → T4
- M9 `setRunnerStatus` stops emitting `runner-status` → T5
- M10 `onRunnerStatus` implemented on `onScheduleRunEvent` (drain requested) → T5
- M11 boot keeps its own `status` copy (no delegation) → T5
- M12 summary threshold `>= 2` or `> 3` → T6
- M13 summary across kinds instead of per kind → T6
- M14 no debounce (post per event) → T6 (3 outcomes give 3 posts)
- M15 post while hidden → T7
- M16 held list not cleared after flush (double post on second visible) → T7
- M17 hidden notices dropped instead of held → T7
- M18 `none` group posts → T8
- M19 `intake-held` posts → T8
- M20 `alertToast` instead of `postToast` with `sub` (two runs with equal headline collapse) → T6
- M21 App install line removed → T9
- M22 install not idempotent → T10
- M23 `runNotices.ts` imports `scheduledRunBoot` → T11
- M24 (Q1=B) `false` still counts as taken → T14

## Risks and trade-offs
- K1 (Q1=A, as ruled) An outcome taken while hidden lives only in memory. If Android kills the WebView before the person returns, that toast is lost; the row's last-outcome line stays (MC-14040). This weakens MC-13930's "never lose" for the toast.
- K2 `prepare-refused` is deduplicated per page life by the reconcile (`scheduleReconcile.ts:175-180`) and emitted whether or not anyone took it. An event emitted before App installs is lost. App mounts before `loadData` (`main.ts:35,52`), so in practice it is not.
- K3 The toast host shows at most 3 toasts and evicts the oldest timed one (`toastHost.svelte.ts:557-584`). Per-kind summaries keep a burst to at most 3 toasts; mixed bursts can still evict one.
- K4 The MC-14042 confirm says "even when the app is closed". That is accurate on Android only; desktop runs only while the app is open (Q5).
- K5 A switch-off aborts live runs as `failed: stopped` (`scheduledRun.ts:346`), which would show "Scheduled run failed" right after the person's own action (Q3).
- K6 The switch on the legacy read-only page writes the state file (existing #2318 behaviour); no runner starts there (Q4).
- K7 First boot of this build can show up to two old outcomes per run (MC-13936); the summary covers a large backlog.

## Premises
- P1 runDormancy forbids only direct `scheduledRun(Boot)` specifiers in GUARDED files; runCommands may import the boot: REOPENED (`runDormancy.test.ts:11-27`).
- P2 Any non-throwing listener takes outcomes, and attaching requests a full drain: REOPENED (`scheduleRunEvents.ts:48-69`).
- P3 The boot is called only on the writable branch: REOPENED (`bootstrap.ts:609-620`).
- P4 The `alertToast` deduplication and info-only behaviour; `postToast` supports `sub`: REOPENED (`alert.ts:485-490`, `toastHost.svelte.ts:55-63`, `ToastHost.svelte:290-291`).
- P5 `CheckInput`'s local `$bindable`: REOPENED (`CheckInput.svelte:19-50`).
- P6 Transient refusals are never emitted: REOPENED (`scheduleReconcile.ts:246-262`, `scheduledRequestRest.ts:76`).
- P7 The engine obligations for #2393 and E1: INHERITED FROM HANDOFF (`Agents/stages/2345/STAGE_HANDOFF.md:25-26,21`).
- P8 The D1/D3/D4 definitions: REOPENED (`Agents/stages/2344/PLANB2.md:201-204`).
- P9 The App test harness can mount App with stubs: INHERITED (pattern in `App.taskHost.svelte.test.ts:1-40`, not run).

## Device rows (after merge; Note 9, synthetic data, never Fold 7)
- DV-1 fire in front: the confirm appears on ON; the run replies; no toast (done is not reported); row shows "Last: done".
- DV-2 hide mid-run, streaming off: completes; no toast on return.
- DV-3 grace return runs, later missed: the late return gives a "Scheduled run missed" toast with the name on return; row "Last: missed".
- DV-4 kill after claim: on relaunch exactly one "Scheduled run failed" toast, none on the next relaunch.
- DV-5 notification Stop: as decided by Q3 (no toast or a failed toast); row "Last: failed"; the Stop notification itself is UNVERIFIED (MC-13937).
- DV-6 idle open target: the reply shows in the open conversation; no toast.
- Switch-off in flight: OFF without a confirm; the live run is aborted, behaviour per Q3, no further run.
- Native-owned outcome, page closed: open the app, then after boot one failed toast; the host claims row is acked afterwards (E1).
- D1 / D3 (Wi-Fi window; needs a new MC-13804-style grant for this ticket): the switch can now be turned on; no status line once the boot ended (`running`); on reopen one "Scheduled run failed" toast (network).
- D4 preview cost: no UI change; measure only; a supported synthetic preset must give no `prepare-refused` toast.
- New row: with a key the background cannot use (a `${NAME}` secret-ref), turning ON shows "This scheduled run can't use its API key".

## Open items
- Q1 (error behaviour) A notice taken while the page is hidden. A = keep it in memory (MC-14040 literally; K1 loss on a kill while hidden). B = decline while hidden and drain on return (S3'+T14; a critical engine change, opus-reviewer). Recommended: B, since MC-13930 says never lose.
- Q2 (copy) The prepare-refused grouping (five groups, three reasons silent) versus one generic line. Recommended: the grouping above.
- Q3 (product) `failed` with reason `stopped`, caused by the person's own Stop, switch-off or delete. Recommended: take it silently, with no toast; the row line still shows it.
- Q4 (product) The status line on the legacy read-only page, where the status stays waiting forever. Recommended: hide the line when `pageStorageModeStore` is `read-only`.
- Q5 (copy) The MC-14042 confirm wording on desktop, where runs stop when the app closes. Recommended: keep the ruled text and accept the Android-first wording.
- Q6 The removal of `switchLockedNote` from all 8 locales in this PR. Recommended: yes (feature PR, not a copy pass).
- A Wi-Fi grant for D1/D3 in this ticket's device session (MC-13804 covered PR-B only).
- Artifacts: only this file. No repository writes.
