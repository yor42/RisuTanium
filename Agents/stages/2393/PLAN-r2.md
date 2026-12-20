STATUS: PLAN READY

## Summary
Ticket #2393, Tier 2, revision r2 after Gate 1 `[REJECT]` (g1-r1.md). Base `claude/schedswitch` at 6bf8f100e; the worktree is clean except the untracked `Agents/mc/schedswitch.md`. Rulings MC-14040..14048 are folded in.
Five parts: (1) a live master switch with a per-platform confirm on ON (MC-14042, MC-14046); (2) a runner status line, hidden on the read-only page (MC-14041, MC-14047); (3) one app-wide report listener at App script level that holds notices in memory while hidden (MC-14040, MC-14044), never toasts `failed: stopped` (MC-14045), and re-checks visibility when its timer fires (F1); (4) refusal copy for `native-refused`, `prepare-refused` (five groups, three silent) and `clock-changed` (MC-14043, MC-14048); (5) en.ts keys plus 7 locales, with `switchLockedNote` removed from all 8.
Engine touch: one small, non-persisted status seam. There is no delivery-contract change: Q1 = A, so S3', T14 and M24 are removed.
Toasts use `postToast` with `sub`, not `alertToast`. The mutant for that is now killed through the real default `post` path (F2).
No open product questions.

## Requirements and scope
- R1 Switch (`ScheduledRunsSection.svelte:141-147`). Replace the disabled `CheckInput` and the `switchLockedNote` paragraph with a live box, disabled while `busy`.
  - ON asks `alertConfirm` with `switchConfirmAndroid` when `isAndroidTransport()` is true, otherwise `switchConfirmDesktop` (MC-14046). The platform is read at click time.
  - Cancel restores the box to off and calls nothing. Confirm calls `run(() => setScheduleSwitch(true))`.
  - OFF calls `run(() => setScheduleSwitch(false))` with no confirm.
  - A refusal goes through `failureText` into the existing `actionError` line.
- R2 Status line. Rendered only when all three hold: `read.ok && read.switchOn`, `$pageStorageModeStore.kind !== 'read-only'` (MC-14047), and a status of `waiting-for-host` (`runnerWaiting`) or `gave-up` (`runnerGaveUp`).
  - `running` and `no-host` render nothing. Off the app, the existing `offAppNote` stays.
  - The line has `role="status"` and `data-testid="scheduled-runs-runner-status"`.
- R3 Listener, installed once per page life from `App.svelte` script level next to `installReplyNotifications()` (`App.svelte:55`). It takes these events:
  - `outcome`: failed, skipped or missed; `showReport` already drops done and claimed. An outcome with `state === 'failed' && reason === 'stopped'` is taken and dropped with no toast (MC-14045). `skipped: saving-stopped` still toasts.
  - `prepare-refused`: mapped to its group; the silent group is taken and dropped.
  - `clock-changed`.
  - `intake-held`, `sync-*`, `probe-*` and `runner-status` are ignored (MC-14043).
  While the page is hidden, the listener holds notices in memory and posts them after it becomes visible (MC-14044). The flush timer re-checks visibility when it fires (F1). The listener never throws on an event.
- R4 Copy (MC-14043):
  - `FAILURE_TEXT['native-refused']` becomes `failNativeRefused`.
  - Add the prepare-refused groups (MC-14048 / Q2), clock copy, and outcome headlines and summaries.
  - Remove the MC-13800 exclusion in `schedules/tests/runCopy.test.ts:20-21,47-49`.
- R5 en.ts keys in `scheduledRuns` (`src/lang/en.ts` near `:5050`). The translator writes the 7 locales and removes `switchLockedNote` from all 8 (Q6, MC-14048). `localeParity.test.ts` must pass.
- Out of scope: #2346 (Run now, Done by you), Kotlin, system notifications (MC-13590 stays), the Node state file, persisted formats, new themeable parts.

## Approach and stages
One app-code writer at a time. Each stage ends with its targeted tests green and its mutants killed in a scratch copy.

**S1 Status seam.** New `src/ts/process/utility/schedules/scheduleRunnerStatus.ts`, whose only value import is `./scheduleRunEvents`. It holds module state `status = 'waiting-for-host'` and a subscriber set, and exports:
- `currentRunnerStatus()`;
- `onRunnerStatus(fn): () => void`, which neither requests a drain nor counts as a taker;
- `setRunnerStatus(next)`: on a change, sets the status, calls each subscriber in try/catch, then emits `{ kind: 'runner-status', status }`;
- `resetRunnerStatusForTests()`.

`scheduledRunBoot.ts:46-59` delegates to it: `runnerStatus()` returns `currentRunnerStatus()`, `setStatus` calls `setRunnerStatus`, and `resetScheduledRunBootForTests` calls the reset. Values, transitions and the event order (status, `runner-status`, `setReportDrain`) are unchanged. The read-only page never boots (`bootstrap.ts:614-620`), so it stays `waiting-for-host`.
- Why not `onScheduleRunEvent`? Attaching requests a full drain, and any listener that does not throw takes outcomes (`scheduleRunEvents.ts:48-69`).

**S2 Copy.** In `runCopy.ts` (pure; `language` plus type imports only):
- `failNativeRefused` in `FAILURE_TEXT`.
- `outcomeHeadline(state)` for failed, skipped and missed.
- `outcomesSummary(n)`.
- `PREPARE_GROUP: Record<PrepareRefusal, Group | 'none'>`, typed through `import type { PrepareRefusal }` from `scheduledRequestRest.ts:63-70` so that a new reason fails `pnpm check`.
- `prepareGroupOf(reason: string)`: an unknown string maps to `generic`.
- `prepareRefusedText(group)` and `prepareRefusedSummary(n)`.
- `clockChangedText()` and `clockChangedSummary(n)`.
- `runnerStatusText(status)`, which returns null for `running` and `no-host`.
- `noticeName(text)`: the first line, at most 60 code points, with `…` when cut.

Also update the stale doc comment on `PrepareRefusal` ("no copy exists for them"; a comment-only edit), add the en.ts keys and remove `switchLockedNote`.

**S3 Listener.** New `src/ts/process/utility/schedules/runNotices.ts` exports `installRunNotices(deps?: Partial<RunNoticeDeps>): () => void` and `resetRunNoticesForTests()`.
- Deps and their defaults:
  - `post`: `postToast` from `src/ts/toast/toastHost.svelte`. Never `src/ts/alert`, which the App tests mock to `{ alertError }`.
  - `visible`: `() => document.visibilityState === 'visible'`.
  - `onVisible(cb)`: a `visibilitychange` listener on `document`; it returns its remover.
  - `after(ms, fn)`: `setTimeout`, returning a cancel function.
  - `nameOf(id)`.
- Default `nameOf`: `try { const list = readSchedules(DBState.db.utilitySchedules); … return noticeName(envelope.text) or null } catch { return null }`.
  - The try covers a missing `DBState` export or `db` on a test mock, which throws on access (F2).
  - It returns null for `absent`, `container`, an unreadable item, no match or an empty text. `readSchedules(undefined)` returns `absent` (`scheduleList.ts:83-86`); `text` is optional (`scheduleActions.ts:18`).
- Install is idempotent: a second call returns the first uninstaller. The uninstaller detaches the event listener and the visibility listener, cancels the timers, clears `held` and resets the installed flag.
- Value imports only: `./scheduleRunEvents`, `./scheduleList`, `./runCopy`, `src/ts/toast/toastHost.svelte`, `src/ts/stores.svelte`. Never `runCommands`, `scheduledRun` or `scheduledRunBoot`.
- `held` is bounded (E6). It has three buckets, `outcome`, `refusal` and `clock`. Each bucket holds `{ count: number, items: Array<{ text: string, sub: string | null }> }`, and `items` keeps at most 2 entries; the summary needs only `count`. The headline and name are resolved when the event arrives, inside the listener. `nameOf` never throws, so the listener cannot throw.
- Event handling: an event is classified (R3). The stopped filter and the silent group return before anything is held. Otherwise the event goes into its bucket, then `schedule()` runs.
- `schedule()`: if `!visible()`, it does nothing; the notice stays held. Otherwise it re-arms a 400 ms debounce and, if none is armed, a 2 s cap timer. Both call `flush()`.
- `flush()` (F1): it first cancels both timers. If `!visible()`, it returns and leaves `held` intact. Otherwise it posts the buckets in order (outcome, refusal, clock) and then empties `held`. For each bucket:
  - `count >= 3` posts one summary;
  - `count` of 1 or 2 posts one toast per item, `{ kind: 'info', text, sub }`, with `sub` left out when null.
- On visible, `schedule()` runs, so the toast posts 400 ms after the return. A page that hides again within that time keeps the notice held, by the fire-time check.
- App wiring: one import and one script-level call next to `installReplyNotifications()`. Attaching requests the replay drain, which stays pending until the boot registers its drain (`scheduleRunEvents.ts:135-149`, `scheduledRunBoot.ts:68-73`).
- Add `runNotices.ts`, `scheduleRunnerStatus.ts` and `src/App.svelte` to `GUARDED` in `schedules/tests/runDormancy.test.ts:11-20`.

**S4 Section** (`ScheduledRunsSection.svelte`).
- New imports: `setScheduleSwitch` (runCommands); `currentRunnerStatus` and `onRunnerStatus`; `runnerStatusText`; `pageStorageModeStore` (`src/ts/storage/pageStorageMode`, a writable store read with `$pageStorageModeStore`, as in `App.svelte:69`); `isAndroidTransport` (`src/ts/storage/tauriByteTransport`). `isAndroidTransport` is synchronous. It wraps `osType()` in try/catch (`tauriByteTransport.ts:109-127`), so it returns false off Tauri and in jsdom. `App.svelte:33` and `ShellMessage.svelte:109` already import it.
- `let switchShown = $state(false)` and `let confirming = false`. In `refresh()`, after `listing = next`: `if (!busy && !confirming) switchShown = next.state.ok === true && next.state.switchOn` (E3).
- `<CheckInput bind:check={switchShown} disabled={busy} onChange={onSwitch} name={language.scheduledRuns.switchLabel} />`. The `bind:` is needed because `CheckInput` keeps its own `$bindable` value.
- `onSwitch(on)`:
  1. If `busy`, revert `switchShown` from `read` and return (E3).
  2. If `on`: set `confirming = true`, then `ok = await alertConfirm(isAndroidTransport() ? switchConfirmAndroid : switchConfirmDesktop)`, then `confirming = false`. If not `ok`, set `switchShown = false` and return.
  3. Call `await run(() => setScheduleSwitch(on))`. The `refresh()` in `run`'s finally block re-syncs the box, since `busy` is already false there.
- `let runner = $state(currentRunnerStatus())`. In `onMount`: `const stopStatus = onRunnerStatus((s) => { runner = s })`, then `runner = currentRunnerStatus()` (E4). Add `stopStatus()` to the existing cleanup.
- The status line is `<p class="mb-4 text-sm {runner === 'gave-up' ? 'text-draculared' : 'text-textcolor2'}" role="status" data-testid="scheduled-runs-runner-status">`, under R2's condition. No `data-part`.

**S5 Locales.** The translator adds the new keys to ko, cn, zh-Hant, ja, vi, de and es, removes `switchLockedNote` (8 sites, listed under Premises), and checks the term "scheduled runs" against each locale's existing wording (E2). Run `pnpm exec vitest run src/lang`.

Sizing (INFERRED): about 360-420 production lines (runNotices 150, runnerStatus 45, runCopy +75, section +55, boot ±10, App +2, en +22), about 750 test lines, plus 7 locale files.
Gate 2 recommendation, for the Orchestrator to decide: opus-reviewer for S3, since it implements the "shown" half of MC-13930 although the contract is unchanged; a native Sonnet reviewer for the rest.

## Expected files
| File | Kind | Stage |
|---|---|---|
| src/ts/process/utility/schedules/scheduleRunnerStatus.ts | new | S1 |
| src/ts/process/utility/schedules/scheduledRunBoot.ts | edit (delegate) | S1 |
| src/ts/process/utility/schedules/scheduledRequestRest.ts | doc comment on `PrepareRefusal` only | S2 |
| src/ts/process/utility/schedules/runCopy.ts | edit | S2 |
| src/ts/process/utility/schedules/runNotices.ts | new | S3 |
| src/App.svelte | one import, one call | S3 |
| src/lib/Setting/Pages/ScheduledRunsSection.svelte | edit | S4 |
| src/lang/en.ts | keys | S2 |
| src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts | translator | S5 |
| schedules/tests/scheduleRunnerStatus.test.ts | new | S1 |
| schedules/tests/scheduledRunBoot.test.ts | +1 case | S1 |
| schedules/tests/scheduleModuleGraph.test.ts | +2 cases | S1/S3 |
| schedules/tests/runDormancy.test.ts | GUARDED +3 | S3 |
| schedules/tests/runCopy.test.ts | edit | S2 |
| schedules/tests/runNotices.test.ts | new, jsdom | S3 |
| src/App.runNotices.svelte.test.ts | new; copies the `App.taskHost.svelte.test.ts` harness | S3 |
| src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts | edit | S4 |

Proposed en.ts keys (`scheduledRuns.*`). Gate 2 reviews the wording against ui-copy.
- `switchConfirmAndroid`: "Turn on scheduled runs? They'll send messages with your API keys at their set times, even when the app is closed."
- `switchConfirmDesktop`: "Turn on scheduled runs? They'll send messages with your API keys at their set times while the app is open."
- `runnerWaiting`: "Scheduled runs will start once the app has finished starting."
- `runnerGaveUp`: "Scheduled runs couldn't start. Restart the app to try again."
- `failNativeRefused`: "Couldn't update scheduled runs, so nothing was changed. Try again." (E2)
- `outcomeFailed`: "Scheduled run failed". `outcomeSkipped`: "Scheduled run skipped". `outcomeMissed`: "Scheduled run missed".
- `outcomesSummary(count)`: `${count} scheduled runs didn't complete`
- Refusals:
  - `prepareRefusedKey`: "This scheduled run can't use its API key"
  - `prepareRefusedConnection`: "This connection can't be used for scheduled runs"
  - `prepareRefusedTooLarge`: "This conversation is too long for a scheduled run"
  - `prepareRefusedConversation`: "This scheduled run's conversation can't be changed"
  - `prepareRefusedGeneric`: "This scheduled run can't run on this device"
  - `prepareRefusedSummary(count)`: `${count} scheduled runs can't run on this device`
- `clockChanged`: "The clock was set back. This run waits until it catches up."
- `clockChangedSummary(count)`: `The clock was set back. ${count} scheduled runs wait until it catches up.`
- Removed: `switchLockedNote`. The r1 single `switchConfirm` key is never added.

`PREPARE_GROUP` (MC-14048), 26 of 26 reasons:
- key: secret-ref, key-unknown, key-not-wrapped, key-reentry, multi-line-key, key-mismatch, placement, tripwire
- connection: format, vertex, bedrock, http, needs-plugin, needs-tools, header-control
- too-large: too-large
- conversation: conversation
- generic: stamp-unknown, ledger-unreadable, prepare-threw, key-pending, key-unavailable, key-changed
- none (silent): unarmed, paused, no-slots

## Invariants and compatibility
- I1: no UI file, `runNotices.ts`, `scheduleRunnerStatus.ts` or `App.svelte` value-imports `scheduledRun` or `scheduledRunBoot` (runDormancy I10). `runNotices.ts` does not reach `runCommands`.
- I2: `runnerStatus()` values and transitions are unchanged, and `runner-status` is still emitted. A page that never boots stays `waiting-for-host`.
- I3: a notice the listener took is posted at most once, and only while visible. A hidden page holds it until visible, including when a timer fires while hidden. Q1 = A: a kill while hidden loses only the toast (K1, MC-14044).
- I4: the switch is written only through `setScheduleSwitch`. A cancelled confirm writes nothing. OFF never asks.
- I5: no persisted format change (MC-350, MC-175, MC-223 unaffected). No new themeable part. No `$DBState`. Run text is rendered as a text node only (`ToastHost.svelte:291`).
- I6: install is idempotent.
- I7: `failed` plus `stopped` is never toasted. No other state or reason is suppressed by that filter.
- I8: `held` stays bounded: 3 counters and at most 6 items.

## Acceptance scenarios
- A1 ON asks the platform's confirm. Cancel: the box is off and no command runs. Confirm: `setScheduleSwitch(true)`, then refresh. Android uses the Android key; any other platform uses the desktop key.
- A2 OFF calls `setScheduleSwitch(false)` with no confirm. A `native-refused` result shows `failNativeRefused`.
- A3 Status line: shown for waiting and gave-up with the switch on; absent for running, no-host and the switch off; follows `setRunnerStatus` live; absent on a read-only page.
- A4 Visible page: 1 or 2 outcomes post one toast each (headline plus name); 3 or more post one summary per kind. Two runs with the same headline stay two toasts.
- A5 Hidden page: no toast, and the report is taken (`shown`). On visible, it is posted once. A timer armed while visible that fires after hiding posts nothing until visible again.
- A6 A `prepare-refused` posts its group's toast; the silent group posts nothing. `clock-changed` posts. `intake-held` and sync events post nothing.
- A7 A `failed: stopped` outcome is taken and not posted. `failed: interrupted` and `skipped: saving-stopped` are posted.
- A8 Mounting App installs the listener. An outcome emitted after mount is taken and toasted through the real toast host. A second install adds nothing.
- A9 A tick refresh during a pending confirm does not flip the box.

## Required tests
All DESIGNED, NOT DEMONSTRATED. The pre-fix base for reproducers is 6bf8f100e. Section tests add `setScheduleSwitch` to the runCommands mock, so a pre-fix failure is an assertion failure, not a missing export. They also partially mock `tauriByteTransport` (`async (orig) => ({ ...await orig(), isAndroidTransport: mocks.isAndroid })`), and `beforeEach` calls `resetRunnerStatusForTests()` and `resetPageStorageModeForTests()` (E5).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1: cancel leaves the box unchecked with no `setScheduleSwitch` call; confirm calls it once with `true` | regression reproducer | 6bf8f100e: the box is `disabled`, so `toHaveBeenCalledWith(true)` fails | section test |
| T1b | A1: `mocks.isAndroid` true gives `alertConfirm(text.switchConfirmAndroid)`; false gives `switchConfirmDesktop`. Both are asserted and differ | guard (new) | none (keys absent pre-fix) | section test, partial transport mock |
| T1c | A9: with `alertConfirm` pending, `requestRescan()` resolves a listing with `switchOn: false` and the box stays checked; after confirm, the final refresh syncs | guard (new) | none | section test, deferred `alertConfirm` |
| T2 | A2: OFF calls `false` and `alertConfirm` is not called; a refused result shows `failureText` | regression reproducer | as T1, no call is recorded | section test |
| T3 | A2: `failureText({reason:'native-refused'})` is `failNativeRefused`, not `failGeneric`; every reason has distinct copy with the exclusion removed | regression reproducer | 6bf8f100e returns `failGeneric`, so `not.toBe(failGeneric)` fails | runCopy.test |
| T4 | A3: line shown for waiting and gave-up with the switch on; absent for running, no-host and switch off; updates on `setRunnerStatus` | guard (new) | none | real `scheduleRunnerStatus`, section mocks |
| T4b | A3: `setPageStorageMode({ kind: 'read-only', reason: <a valid Store2LegacyReadOnlyReason> })` with the switch on and status `gave-up`, then `waiting-for-host`: no status line; after `store2`, the line shows | guard (new) | none | real `pageStorageMode` |
| T5 | I2: `setRunnerStatus` notifies subscribers and emits `runner-status` once per change; no-op when unchanged; `onRunnerStatus` attach requests no drain (spy through a registered drain that counts calls); boot `runnerStatus()` equals `currentRunnerStatus()` across the existing boot transitions | guard (new) + compatibility guard (the boot cases pass before and after) | none | scheduleRunnerStatus.test, scheduledRunBoot.test |
| T6 | A4 with an injected `post`: 1 or 2 outcomes give one post each with `sub` names; 3 give 1 summary; mixed kinds are summarised per kind; the debounce joins arrivals across an awaited ack | guard (new) | none | runNotices.test; real `showReport` plus an in-memory `ScheduleReportStore` drain built like `drainStoredReports` (MC-329) |
| T6b | A4 on the default `post` (F2): install with `visible`, `onVisible`, `after` and `nameOf` injected and `post` omitted; two `failed` outcomes, ids `a` and `b`, names "Alpha" and "Beta"; flush; `toastHost.visible` has 2 info entries with headline `outcomeFailed` and `sub` "Alpha" and "Beta" | guard (new) | none | runNotices.test, `resetToastHostForTests()` in `beforeEach` |
| T7 | A5: hidden, so `showReport` answers `shown` and nothing is posted; visibilitychange to visible plus the debounce posts once; a second visible posts nothing more | guard (new) | none | runNotices.test, `Object.defineProperty(document,'visibilityState',…)` as in `Scrubber.svelte.test.ts:232` |
| T7b | A5 (F1): visible, 3 outcomes, timers armed; flip to hidden; fire both the debounce and the cap timer; no post and `held` intact; flip to visible plus the debounce gives exactly 1 summary post | guard (new) | none | runNotices.test, manual `after` |
| T8 | A6: table-driven group for every `PrepareRefusal`; an unknown string gives generic; the silent group posts nothing; clock posts; `intake-held` and `sync-refused` post nothing | guard (new) | none | runCopy.test + runNotices.test |
| T9 | A8: mount App, stub `visibilityState` visible, emit two `failed` outcomes (ids `a` and `b`); both `emitScheduleRunEvent` calls return true; `vi.waitFor` (≤3 s) until `toastHost.visible` holds 2 `outcomeFailed` entries; `nameOf` returns null under the harness's `DBState` mock, so there is no `sub` | regression reproducer | 6bf8f100e: no listener, so `emit` returns false and the first assertion fails (E1 "no production listener") | App.runNotices.svelte.test (the App.taskHost harness; real toast host) |
| T10 | I6: a second `installRunNotices()` gives one post per event | guard (new) | none | runNotices.test |
| T11 | I1: GUARDED includes the three new paths; `scheduleRunnerStatus.ts` value-imports exactly `['./scheduleRunEvents']`; the relative closure of `runNotices.ts` contains none of `runCommands.ts`, `scheduledRun.ts`, `scheduledRunBoot.ts` | compatibility guard | not a reproducer: the new paths are absent before S1/S3 (a setup failure) | runDormancy, scheduleModuleGraph |
| T12 | Rewritten section rows `:164-179`, `:181-190`, `:198-203` and `:452-458`: live switch, no `switchLockedNote`; off-app has no switch and no status line; unreadable state has no switch and no note; `data-part` absent | compatibility guard (rewritten) | the old rows fail after the change by design | section test |
| T13 | localeParity with the new and removed keys | compatibility guard | fails until S5 lands | `src/lang/localeParity.test.ts` |
| T14 | removed (Q1 = A, MC-14044) | | | |
| T15 | A7 (MC-14045): `showReport({state:'failed', reason:'stopped'})` returns `shown` with no post after flush; `failed: interrupted` posts; `skipped: saving-stopped` posts; `missed` with no reason posts | guard (new) | none | runNotices.test, real `showReport` |

## Mutants to kill
Each breaks one rule and names the test that must fail.
- M1 ON skips the confirm → T1
- M2 Cancel still calls `setScheduleSwitch(true)` → T1
- M3 Cancel leaves `switchShown` true → T1
- M4 OFF asks the confirm → T2
- M5 `native-refused` maps to `failGeneric` → T3
- M6 Status line shown for `running` → T4
- M7 Status line shown with the switch off → T4
- M8 Section ignores `onRunnerStatus` → T4
- M9 `setRunnerStatus` stops emitting `runner-status` → T5
- M10 `onRunnerStatus` built on `onScheduleRunEvent` → T5
- M11 Boot keeps its own status copy → T5
- M12 Summary threshold `>= 2` or `> 3` → T6
- M13 Summary across kinds → T6
- M14 No debounce → T6
- M15 Post while hidden at arrival → T7
- M16 `held` not cleared after a flush → T7
- M17 Hidden notices dropped → T7
- M18 Silent group posts → T8
- M19 `intake-held` posts → T8
- M20 Default `post` is `alertToast` (from `src/ts/alert`) instead of `postToast` → T6b. The two same-headline entries collapse to 1 and `sub` is lost, so this is an assertion failure. T9 also fails, because the harness mocks `./ts/alert`.
- M21 App install line removed → T9
- M22 Install not idempotent → T10
- M23 `runNotices.ts` imports `scheduledRunBoot` → T11
- M25 `flush()` without the fire-time `visible()` re-check → T7b (F1)
- M26 `failed: stopped` posted → T15
- M27 Stopped filter matches any state with reason `stopped`, or any `failed` regardless of reason → T15 (the `skipped: saving-stopped` and `failed: interrupted` rows)
- M28 Status line shown on the read-only page → T4b
- M29 Android and desktop confirm keys swapped → T1b
- M30 One key for both platforms → T1b
- M31 `refresh()` assigns `switchShown` while `confirming` → T1c
- M32 Default `nameOf` without try/catch → T9 (the harness `DBState` mock), only if the access throws there. Otherwise it is a diagnostic: run T9 against a variant mock with no `DBState` export and record the result.

## Risks and trade-offs
- K1 (accepted, MC-14044): a notice held while hidden is lost if Android kills the WebView before the person returns. The row's last-outcome line remains.
- K2: `prepare-refused` and `clock-changed` are deduplicated per page life by their emitters (`scheduleReconcile.ts:175-180`, `scheduledRun.ts:676`). An emission before the install is lost. App mounts before `loadData` (`main.ts:35,52`), so in practice it is not.
- K3: the toast host shows at most 3 toasts and evicts the oldest timed one. Per-kind summaries cap a burst at 3 toasts.
- K4 (E1, PR-body note): on Android, the "even when the app is closed" text assumes the native host. A dormant or unavailable host leaves runs on the in-app path (`scheduledRunBoot.ts:189-190`). The ruling is applied per platform as given.
- K5: names are resolved on arrival. A run renamed later toasts its old name. A run deleted while it is running is `failed: stopped` and is filtered.
- K6: the switch on the read-only page still writes the state file (existing #2318 behaviour, noted by Gate 1, not blocking).
- K7: the first boot of this build can show a backlog of old outcomes (MC-13936). The summary keeps it to one toast per kind.
- K8: every `App.*.svelte.test.ts` (11 files) now installs the listener. It attaches a document listener and queues one drain request; no test emits events, so the only effect is idle state. If one fails, it is a harness gap, not a product defect; add `resetRunNoticesForTests` to that file.

## Finding dispositions
- F1 ADDRESSED: `flush()` cancels both timers, re-checks `visible()` at fire time and returns with `held` intact. On visible, `schedule()` re-arms. Covered by T7b and M25.
- F2 ADDRESSED: T6b uses the real default `post` and the real `toastHost` with two same-headline outcomes, so M20 fails on an assertion. T9 also covers it. The default `nameOf` catches a throwing or missing `DBState` and returns null (M32).
- F3 ADDRESSED:
  - Q3 → R3 filter, T15, M26 and M27; K5/Q3 and the DV-5 alternative removed. The reason is `ScheduleOutcomeReport.reason` (`scheduleLedger.ts:30`); the producers are listed under Premises.
  - Q4 → `$pageStorageModeStore`, T4b, M28.
  - Q5 → two keys, `isAndroidTransport()`, T1b, M29 and M30; old `switchConfirm` dropped.
  - Q1 = A → S3', T14 and M24 removed; K1 accepted.
  - Q6 → 8 sites removed; T12 drops the assertions at `:169,186,202`.
- E1 ADDRESSED: K4, plus the PR-body note.
- E2 ADDRESSED: `failNativeRefused` reworded; the S5 translator check.
- E3 ADDRESSED: `confirming` and `busy` gate the sync in `refresh()`; the busy revert in `onSwitch`; T1c and M31.
- E4 ADDRESSED: re-read after subscribing (S4).
- E5 ADDRESSED: paths corrected to `schedules/tests/`; `resetRunnerStatusForTests()` and `resetPageStorageModeForTests()` in the section `beforeEach`.
- E6 ADDRESSED: `held` is counters plus at most 2 items per kind (I8).

## Premises
- P1 Every non-throwing listener takes an event; attaching requests a full drain; a pending request survives until `setReportDrain`. REOPENED (`scheduleRunEvents.ts:48-69`; Gate 1 confirmed `:135-149`).
- P2 `reason?: string` is on `ScheduleOutcomeReport`. REOPENED (`scheduleLedger.ts:30`).
- P3 `'stopped'` is produced at `scheduledRun.ts:346` (cause `cancelled`), `:561` and `:589`; `skipped: saving-stopped` at `:371`. REOPENED.
- P4 `pageStorageModeStore` is a `writable`; `setPageStorageMode` and `resetPageStorageModeForTests` exist; the module's value imports are only `svelte/store`. REOPENED (`pageStorageMode.ts:1-3,36-57`).
- P5 `isAndroidTransport()` is synchronous and never throws, returning false off Tauri. REOPENED (`tauriByteTransport.ts:109-127`).
- P6 The App test harness mocks `./ts/alert` to `{ alertError }`, `./ts/stores.svelte` with `DBState: { db: { didFirstSetup: true } }`, and `tauriByteTransport`. It imports the real `toastHost`. REOPENED (`App.taskHost.svelte.test.ts:31,51-79,86,98`). All 11 `App.*.svelte.test.ts` files mock `stores.svelte` (grep).
- P7 `readSchedules(undefined)` returns `absent`; `ScheduleEnvelope.text` is optional. REOPENED (`scheduleList.ts:83-86`, `scheduleActions.ts:9-19`).
- P8 `postToast(PlainToastInit)` carries `sub`; `alertToast` deduplicates by text and has no `sub`. REOPENED (`toastHost.svelte.ts:55-63,1117`, `alert.ts:485-490`).
- P9 The section test's runCommands mock lacks `setScheduleSwitch`; `vi.clearAllMocks` runs in `beforeEach`. REOPENED (section test `:40-50,132-133`).
- P10 The boot status lines and the delegation point. REOPENED (`scheduledRunBoot.ts:44-59`).
- P11 `switchLockedNote` is at en `:5050`, cn `:4903`, de `:4909`, es `:4909`, ja `:5043`, ko `:4902`, vi `:4903` and zh-Hant `:4949`: 8 of 8, COMPLETE for `src/lang`. REOPENED (grep).
- P12 `clock-changed` is deduplicated by `clockSeen` and emitted only from the runner. REOPENED (`scheduledRun.ts:674-676`).
- P13 The boot runs only on the writable branch; `CheckInput` uses `$bindable`; `PREPARE_GROUP` covers 26 of 26. INHERITED FROM SIZING (r1; confirmed by Gate 1).
- P14 The engine obligations for #2393 and E1. INHERITED FROM HANDOFF (`Agents/stages/2345/STAGE_HANDOFF.md:21,25-26`).
- P15 The jsdom default `document.visibilityState` under vitest: UNCERTAIN. T9 and the runNotices tests stub it explicitly, so this premise is not load-bearing.

## Device rows (after merge; Note 9, synthetic data, never Fold 7)
- DV-1 Fire in front: the Android confirm appears on ON; the run replies; no toast; the row shows "Last: done".
- DV-2 Hide mid-run with streaming off: the run completes; no toast on return.
- DV-3 Grace return, later missed: a "Scheduled run missed" toast with the name appears on return.
- DV-4 Kill after claim: on relaunch, exactly one "Scheduled run failed" toast; none on the next relaunch.
- DV-5 Notification Stop: no toast; the row shows "Last: failed". The Stop notification itself is UNVERIFIED (MC-13937).
- Switch-off in flight: OFF needs no confirm; the live run is aborted with no toast; no further run.
- A native-owned outcome with the page closed: on open, one failed toast after boot.
- D1/D3 (Wi-Fi window asked separately, MC-14048): the switch turns on; no status line once `running`; on reopen, one failed toast (network).
- D4: a supported synthetic preset gives no `prepare-refused` toast.
- A `${NAME}` secret-ref key: turning ON then gives "This scheduled run can't use its API key".
- Desktop (PC sandbox profile, synthetic): ON shows the "while the app is open" confirm.

## Open items
- None for the maintainer.
- For the Orchestrator: the Gate 2 routing recommendation (S3 to opus-reviewer) and the separate Wi-Fi ask for D1/D3.
- Artifacts: only this file. No repository writes.
