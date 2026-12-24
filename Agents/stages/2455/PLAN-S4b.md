STATUS: PLAN READY

# PLAN S4b (#2455), revision 3: open the Node gate on a paired runner; server-zone times, Run now, Stop for server-held runs and Unpair on Node pages

Base: worktree `C:\Projects\RisuAI\.claude\worktrees\nodes4b`, origin/main `e296a13aa` (untracked: `Agents/mc/nodes4b.md`, `Agents/stages/2455/`). `S/` = `src/ts/process/utility/schedules/`. Tier 2, `opus-reviewer` (security boundary: the gate; release scan; one server status field; a page authority path for Run now; Node zone source; a page caller of the unpair route; runner start lifecycle). Read-only planning; nothing executed. This revision is self-contained except for rows marked "as r0", which are defined in `Agents/stages/2455/PLAN-S4b-r0.md`. Inputs: the previous plan text, the two Gate 1 reviews in `Agents/stages/2455/`, `Agents/mc/nodes4b.md` (MC-15920..15929 with the MC-15926 and MC-15928 amendments), MC-14655, MC-13334, MC-14219, MC-14857, `Agents/stages/2235/STAGE_HANDOFF.md:29-35`.

## Summary
1. Gate (Stage A): one holder `S/nodeRunnerGate.ts`, settled once per page life from `nodeCaps().scheduleRunner === true` before the store2 boot; four readers; override removed (MC-15923).
2. Exposed defects (Stage B): Stop on Node writes the server mark; a runner booted switch-off starts on a later heartbeat (MC-15925), only after the boot's own start finished, never after `stopNodeRunner` or on a blocked page; a rejected start is handled as the boot handles it.
3. Settings reason lines from one runner status read, and the MC-15924 pre-check (Stage C). Server: one additive status field `holder`.
4. Server zone on Node pages (Stage D, MC-15927a/b; MC-15928 and its amendment: unknown or unusable zone → device zone, a line, arming allowed).
5. Run now on Node pages (Stage E, MC-15927c): an attended send plus a `done`/`by-you` ledger write through the existing `PUT /api/schedule/state`; no server change.
6. Stop for server-held runs (Stage F, MC-15929): Settings rows and the Utility screen's existing writing line; refresh on the viewer's existing 5 s revision poll; Stop goes `stopRun` → `markScheduleStop`.
7. Settings Unpair (Stage G, MC-14655): confirm, existing `DELETE /api/schedule/runner` with the page's own key; afterwards the MC-15922 reload line.
8. No open product questions: QL and QR are ruled (MC-15926 and MC-15928 amendments).

## Requirements and scope
- MC-14217 (product): Utility and Hybrid show on Node pages of a server whose `/api/caps` reports a paired runner; closed on every other Node server. MC-14540 (scope cut, background): S4b replaces `nodeCommandsOpen()`.
- MC-15920: the gate follows pairing, not liveness; Settings shows an offline line when the runner has not checked in recently; arming stays allowed. MC-15921: the `${NAME}` effect is told in the supervisor console (exists, `server/node/readme.md:58`), the readme and a Settings line. MC-15922: caps read once per page life; Utility, Hybrid and arming follow pairing at the next load; a stale command fails safely with a reload line. MC-15923: remove `nodeDevGate`/`nodeDevOverride`, their release-dist markers and tests.
- MC-15924: after unpairing, create, edit, resume (`setRunPaused(false)`) and switch-on refuse with the reload line and write nothing; delete, pause, switch-off, Stop, limits, disarm and Run now proceed. MC-15925: B2 included.
- MC-15926 (with its amendment): #2235 L1, L2, L3, L4 and N1 are accepted known limitations of Utility on paired Node servers, named in the PR body; PC live row L7 observes how often an import parks an attended page.
- MC-15927 (a) the Utility schedule card shows "Times use the server's time zone (X)"; (b) Node pages validate times and show next/last instants in the server's zone (MC-14219); (c) Node pages offer Run now; `RUN_NOW_SKIP_REASONS` gains `runner-plugin-model` (`Agents/stages/2452/STAGE_HANDOFF-S3a2.md:29`). MC-15928 (with its amendment): while the zone is unknown, or when this page's Intl does not recognise it, validation, defaults and lines use the device zone, a line names the zone(s), arming stays allowed.
- MC-15929: Settings "Scheduled runs", and the Utility surface where it costs little, show each run the server's runner has claimed, with Stop through the existing Stop mark.
- MC-14655: the Settings unpair button arrives with S4b, through `DELETE /api/schedule/runner` for signed-in pages, never the runner key.
- MC-14857: a non-holder process refuses every schedule write; Settings does not offer Run now, Stop or Unpair on a page whose note is `not-holder`.
- D0 §9 S4b obligations: MC-13334 re-check (below); readme names the manual path for `unreadable` outbox records; the zone line; C7. MC-14542 deferred "S4b non-holder reason lines" (scope cut, background; planned here as permitted).
- Out of scope: reminders' zones (page-local items that store their own zone, `RemindersSettings.svelte:117-123`), plugin models on the runner (MC-14956, scope cut; its follow-up stands), wiki pages, times inside outcome notices, the supervisor's console wording (it still names the DELETE route, which stays true).

### MC-13334 re-check (L1-L4, N1)
Source: `Agents/stages/2235/STAGE_HANDOFF.md:31-35`. Trigger on paired Node servers: an attended page parks on a runner import only when it also changed that conversation or another record class moved (P9, as r0). S4b adds no path to and changes nothing about any of them.
- L1 (other Utility forms register no drafts), L3 (held writes on a parked page are lost on Reload), L4 (`.bin` rescue leaves out Utility/Hybrid, its confirm names them): as ruled, MC-15926.
- L2 (a tool call already handed to its client completes; an approval or "Always" grant given after the park is still recorded): reachable under the same trigger; as ruled, MC-15926 amendment.
- N1 (consent while a client starts or signs in is not re-gated): reachability on Node pages NOT VERIFIED; as ruled, MC-15926 amendment.

## Approach and stages
Stage A, gate (page):
- A1 New `S/nodeRunnerGate.ts`, no value or dynamic imports: `nodeRunnerGateOpen(): boolean` (test override ?? settled value, default false); `loadNodeRunnerGate(read)` memoized, first settle wins, a rejecting reader settles closed, never rejects; `setNodeRunnerGateForTests(open | null)`, `resetNodeRunnerGateForTests()`.
- A2 `src/ts/storage/nodeStorage.ts` `NodeCaps` gains `scheduleRunner` = `fields.scheduleRunner === true` (`NO_CAPS` false).
- A3 `src/ts/bootstrap.ts` Node branch: after `await getAppStore()`, before `runStore2Boot()` (`:309-310`), `if (!isRunnerPage()) await loadNodeRunnerGate(async () => (await import('./storage/nodeStorage')).nodeCaps())`. The gate is settled before `bootDispatch.ts:457` can set `store2`.
- A4 Shared predicate `utilityAllowedIn(mode)` in `utilityAvailable.ts` = `mode.kind === 'store2' && (desktop || android || (onNodeServer() && nodeRunnerGateOpen()))`; `utilityAvailable()` and `utilityVisible` (`src/lib/Utility/utilityGate.ts:12-14`) delegate. Keeps the `__NODE__` read, no `platform.ts`.
- A5 `runsSupported` (`S/runCommands.ts:149-161`): Tauri true; else `nodeRunnerGateOpen() && store2`. A6 `nodeCommandsOpen()` (`S/scheduleStateNode.ts:83-85`) = `commandsOpenOverride ?? nodeRunnerGateOpen()`; drop `loadNodeDevGate` (`:309`); `setNodeCommandsOpenForTests` stays.
- A7 Delete `S/nodeDevGate.ts`, `S/nodeDevOverride.ts`; `src/main.ts` import and call; `util/checkReleaseDist.mjs` `OVERRIDE_MARKERS` and its comments.

Stage B, defects the open gate exposes:
- B1 `stopRun` (`S/runCommands.ts:895-915`): call `markScheduleStop(id)` when the page store kind is not `tauri` (replaces `!runsSupported()`); Tauri unchanged.
- B2 (MC-15925) runner `beat()` (`S/scheduledRunBoot.ts:409-427`). A module flag `switchWatch`, false at boot, set true only after the boot's own `await startScheduledRunsIfOn()` returned without throwing and `runnerStopped` is false; reset by `stopNodeRunner`. After a heartbeat that is not `replaced`, `beat` starts only when `switchWatch && started === null && !runnerStopped && page.runnerState() !== 'blocked'`, all read after the heartbeat await. Then `try { await startScheduledRunsIfOn(); if (runnerStopped) await stopNodeRunner() } catch (error) { console.error(...); await stopNodeRunner(); block('runner-start') }`, the boot's own handling (`:418-427`). The blocked check matters because `startSaveObserver` sets `blocked`/`saving-stopped` without calling `stopNodeRunner` (`S/nodeRunnerPoll.ts:126-128`; wired at `scheduledRunBoot.ts:366-373`). One state read per 30 s while the switch is off; switch-off is honoured at claim (`S/scheduleClaimPort.ts:268-269`).

Stage C, status read, fail-safe, Settings lines:
- C1 Server `server/node/scheduleRunnerBinding.cjs` `status()` (`:384-395`): paired answers add `holder: lease.isHolder()`; unpaired adds `holder: false`. Route unchanged.
- C2 `S/nodeRunnerTransport.ts` `RunnerStatus` gains `paired` (`body.paired === true`) and `holder` (`body.holder !== false`, so an answer without the field never reads as not holding). The `nodeRunnerBoot.test.ts` row "runnerGet reads isMe and outboxFull" that pins the four-field shape is updated.
- C3 New `S/nodeRunnerNote.ts`: `readNodeRunnerNote(): Promise<NodeRunnerNote>`, kinds `not-node` (store kind not node) | `no-runner` (gate closed; no status request) | `unknown` (status read failed) | `unpaired` (gate open, `paired:false`) | `not-holder` | `paired { offline, zone, zoneRejected }`. `offline` = `heartbeatAgeMs === null || heartbeatAgeMs > RUNNER_OFFLINE_MS`, `RUNNER_OFFLINE_MS = 120_000` (four 30 s heartbeats; a supervisor hang is declared at 180 s, readme `:61`). Precedence unpaired > not-holder > offline. `zone` is set only when `new Intl.DateTimeFormat('en-US', { timeZone: zone })` does not throw; otherwise `zone` is null and `zoneRejected` holds the string. Zone cache `lastNodeRunnerZone(): string | null`, set from each answered note (the `paired` zone, else null); `unknown` leaves it. `lastNodeRunnerNote(): NodeRunnerNote | null` (null until a read answered this page life). Sequence guard: each read takes a number at start; an answer updates the caches only when no later-started read has already updated them. Static imports: `./nodeRunnerGate` only; the transport and `appStore` are dynamic.
- C4 `S/runCommands.ts`: `RunFailureReason` gains `'unpaired'`; `nodePreCheck()` reads the note once and refuses only on an answered `unpaired` (a failed read proceeds to the write, whose own failure handling applies). Called first in `createRun`, `editRun`, `setRunPaused(false)`, `setScheduleSwitch(true)`; refusal is `fail('unpaired')` with no write. The read also refreshes the zone cache, so it runs before `checkFields`.
- C5 `S/runCopy.ts`: `FAILURE_TEXT.unpaired` = `nodeUnpairedReload`; pure `nodeRunnerLines(note): { key, text, tone }[]`, including the zone line choice of D3(a).
- C6 `ScheduledRunsSection.svelte`: on Node pages `refresh()` (`:46-60`) reads the note, then `listRuns()`. A `no-runner` note shows `nodeNoRunner` in place of `offAppNote` (`offApp`, `:83,212-213`); under the switch (`:215-221`) the lines render with testids `scheduled-runs-node-unpaired|not-holder|offline|zone|key-ref`; `onSwitch` (`:182`) uses `switchConfirmNode` on Node pages. Until the first note answers, Settings offers no Run now, Stop or Unpair on a Node page.
- C7 `server/node/readme.md` "Schedule runner pairing" gains: (a) Utility, Hybrid and schedule arming appear on pages loaded while a runner is paired; a pairing change shows at the next page load; (b) the `${NAME}` effect, and that unpairing ends it; (c) outbox `unreadable` records hold cap slots until an upgrade: stop the server, then move or delete the named files under `save/__schedule-outbox/`; (d) the Settings zone line follows `RISU_RUNNER_TZ`/`TZ` (`:53`); (e) on Node pages the run card's checks and the next-run lines use the zone the runner reports; (f) Settings > Scheduled runs on a page of this server offers Unpair runner, which sends the same `DELETE /api/schedule/runner` with that page's key.
- C8 `en.ts` keys under `scheduledRuns` (proposed English; Opus ui-copy review, since several state unavailability or loss; translator adds the 7 locales, MC-058; `localeParity`):
  - `nodeNoRunner`: "This server has no schedule runner. Set one up on the server, then reload this page."
  - `nodeUnpairedReload`: "This server no longer has a schedule runner. Reload the page."
  - `nodeRunnerOffline`: "The server's schedule runner hasn't checked in recently. Runs wait until it's back."
  - `nodeNotHolder`: "Another server process is handling scheduled runs for this save folder. Changes here can't be saved until it stops."
  - `nodeTimeZone(zone)`: `` `Times use the server's time zone (${zone}).` ``
  - `nodeZoneUnknown(zone)`: "The server's time zone isn't known yet. Times here use this device's time zone (${zone})."
  - `nodeZoneUnsupported(zone, local)`: "This device can't use the server's time zone (${zone}). Times here use this device's time zone (${local})."
  - `nodeKeyRefNote`: "Scheduled runs skip connections that use a ${NAME} key from the server's environment. Give those connections a key of their own." (double-quoted literal, as `apiKeyEnvRefNote`)
  - `switchConfirmNode`: "Turn on scheduled runs? The server will send messages with your API keys at their set times, even when this page is closed."
  - `nodeUnpair`: "Unpair runner"
  - `nodeUnpairConfirm`: "Unpair the server's schedule runner? Scheduled runs stop and the runner program on the server quits. After a reload, this server's pages hide Utility and Hybrid until a runner is paired again on the server. Schedules, conversations and replies already written are kept."
  - `nodeUnpairFailed`: "Couldn't unpair the schedule runner. Try again."

Stage D, server zone on Node pages (MC-15927a/b, MC-15928):
- D1 Zone source: `defaultRunDeps()` (`S/runCommands.ts:61-63`) `zone: () => lastNodeRunnerZone() ?? localZone()`. On Tauri and Android no note is read (`not-node` sets nothing), so their zone stays `localZone()`. Every Node consumer refreshes the cache first in the same flow: C4 before validation, C6 before listing, the card on open (D3), the viewer boot prime (D2). Existing tests keep passing `zone` in `partial`; T4-23 and T4-24 use the defaults.
- D2 Prime: `bootNodeViewer` (`S/scheduledRunBoot.ts:208-250`), after `openNodeBackend('run')` is `open`, when `nodeRunnerGateOpen()`: `void readNodeRunnerNote()` (one status GET per page load).
- D3 `src/lib/Utility/ScheduleRunCard.svelte`: (a) on open, read the note; on a Node page one line under the time field, testid `schedule-run-zone`: Intl rejected the zone → `nodeZoneUnsupported(zoneRejected, localZone())`; zone known → `nodeTimeZone(zone)`; otherwise (no heartbeat since the server started, or an `unknown` note with an empty cache) → `nodeZoneUnknown(localZone())`. Settings uses the same choice (C5). Non-Node pages show none. (b) Defaults come from a new pure export `wallFieldsAt(instant, zone): { date, h, m }` in `S/scheduleDue.ts` (wraps its private `localFields`, `:52`) at `now + 1 h` in `lastNodeRunnerZone() ?? localZone()`: a new run's time and once date, and the fallback once date of an edited run that is not `once` (`startValues()`, `:37-50`). While the person has not touched the time field, its default follows a later note answer, and the same holds for the once date; a field the person edited is never rewritten; an edited run's stored time and days never follow the note.
- D4 Instants in the run zone: `formatRunWhen(at, zone?)` (`S/runCopy.ts:96-98`) adds `timeZone: zone` when given; `nextLine`, `lastLine` (`:120-134`) and `lastRunLine` (`S/runNowAction.ts:159-161`) pass it through. Settings passes `lastNodeRunnerZone() ?? undefined` on Node pages, so times and the zone line agree (an unknown zone formats in the device zone, which the line names). Wall-time formatters (`formatRunTime`, `formatRunDate`, `weekdayLabel`) are zone-free and stay.
- D5 Unchanged: the arm hash has no zone (`S/scheduleArmHash.ts`, zero `zone` matches), so existing arms keep confirming; the runner keeps its own zone (`runnerZone()`, `S/scheduledRunBoot.ts:259-265`).

Stage E, Run now on Node pages (MC-15927c):
- Trace. Settings `canRunNow` (`ScheduledRunsSection.svelte:120-122`) requires `runner !== 'no-host'`; Node viewers are `no-host` (`S/scheduledRunBoot.ts:209`). `runNowAction` sends from the page (open the conversation, ordinary attended `sendUtility`) and then `runNow` (`S/runCommands.ts:942-997`) needs `activeClaimPort()` (`:951`; null on a viewer) for `snapshot` and `resolveByYou` only. On Node both are `updateScheduleState` steps (`S/scheduleClaimPort.ts:205-251,484-489`) through `openNodeBackend('run')` (`S/scheduleState.ts:452-457`) and the existing CAS `PUT /api/schedule/state` (`server/node/server.cjs:2484-2493`), which any signed-in key may use; the lease refuses a non-holder (`scheduleState.cjs:416-427`). The runner is not involved; it reads the `done`/`by-you` entry as the slot's newest outcome.
- E1 `S/scheduleClaimPort.ts`: extract the state-file `snapshot` method body (`:484-489`) into exported `snapshotInStateFile(items)`; `createStateFileClaimPort().snapshot` calls it (no behaviour change).
- E2 `S/scheduledRunBoot.ts`: `export function runNowPort(): Pick<ScheduleClaimPort, 'snapshot' | 'resolveByYou'> | null` = `activeClaimPort()?.port ?? (nodeRunnerGateOpen() ? { snapshot: snapshotInStateFile, resolveByYou: (a) => resolveByYouInStateFile(a, Date.now) } : null)`. The gate is settled only in the Node attended branch, never on Tauri, Android or the runner page; `updateScheduleState` opens the Node backend on each call, so a transient boot failure does not strand Run now. `activeClaimPort()` and its other callers (`runCommands.ts:1032`, `scheduleNativeSync.ts:60`) stay.
- E3 `runNow` (`S/runCommands.ts:951`) uses `runNowPort()`; the order (fresh snapshot, send, record only after a stored send) is untouched.
- E4 `S/scheduleLedger.ts:212` `RUN_NOW_SKIP_REASONS` gains `'runner-plugin-model'` (an attended page runs plugin models; MC-14640).
- E5 Settings `canRunNow`: `(runner !== 'no-host' || nodeRunNowOpen) && not read-only && eligible`, where `nodeRunNowOpen` = Node page, gate open, a note has answered, and it is not `not-holder`. `unpaired` and `unknown` still offer it (MC-15924: only arming refuses).
- Guards against a double send or a wrong mark: the runner cannot claim a slot whose newest entry is that slot's outcome (`lookSlot` `resolved`, `S/scheduleClaimPort.ts:108-110`); a claim of a newer slot makes `resolveByYou` answer `resolved` (`:228-230`), shown as `runNowSentSettled` (`S/runNowAction.ts:74-77`); `runNow`'s fresh snapshot refuses a changed, newer or already-done entry before sending (`S/runCommands.ts:961-980`). The `busy` branch (`:237-239`) needs a `claimed` entry for that exact slot after its outcome, which no producer writes; it stays as defensive code, not a planned guard.

Stage F, Stop for server-held runs (MC-15929).
- Trace. Settings already lists claimed runs: `listRuns` reads each run's ledger entry through `readRunState` (`S/runCommands.ts:265-299,1083,1101`); a `claimed` entry is `entry.last`, rendered `lastRunning(when)` (`S/runCopy.ts:132`; Settings `:281-283`); cadence today is the 30 s tick (`:27,69`), rescans and DB changes. The Node viewer polls the doc revision every 5 s while visible and acts only on `changed` (`S/scheduleNoticeViewer.ts:20,138-159`); a doc that changed bumps `rev` (`scheduleState.cjs:460-542`). The runner reads the doc every 2 s while it holds a ticket and aborts a run whose `cancels[id]` names its slot and instant (`S/nodeRunnerPoll.ts:18,46-52,91-94`). The only `stopRun` caller covers native and page-own ids (`UtilityScreen.svelte:230-261`); `ScheduleRunCard` is a create/edit form without a run list (`:14-23`), so the Utility surface is the screen's writing line (`:923-927`).
- F1 New leaf `S/nodeStateRevision.ts` (no imports): `onNodeStateRevision(cb): () => void`, `noteNodeStateRevision()`. `startNoticeViewer`'s tick calls `noteNodeStateRevision()` on each `changed` answer it acts on (beside `onRevision`), never on `same` or `failed`.
- F2 Settings: on Node pages the section also refreshes on `onNodeStateRevision` (subscribed in `onMount`, removed on destroy). A row whose `entry.last?.state === 'claimed'` shows Stop (label `language.utility.stop`, testid `scheduled-run-stop`) on a Node page with the gate open, not read-only, a note answered and not `not-holder`. Tap: `stopRun(id)` through the section's `run()`; the id joins a local `stopping` set; the button stays disabled while the row still shows a `claimed` entry with that slot and instant, and the id leaves the set once a refresh shows another entry. A refusal shows `failureText(result)` and frees the id. Tauri and Android rows never show it. No confirm (the Utility screen's Stop has none). No new key.
- F3 New `S/nodeHeldRuns.svelte.ts`: `nodeHeldRuns = $state({ shownIds: [] as string[] })`; `followNodeHeldRuns(conversationId | null)`. While a conversation is followed, the page is a Node page with the gate open, visible, and the conversation has `run` items: on follow, on each `onNodeStateRevision` and on becoming visible it calls `readRunState(ids)` for that conversation's run ids and shows the ids whose entry is `claimed`. A generation counter drops an answer that returns after the follow changed; a refused read empties the view. Static imports: `./nodeStateRevision`, `./nodeRunnerGate`, `./scheduleList`, `./runCommands`.
- F4 `UtilityScreen.svelte`: `writingIds` also takes `nodeHeldRuns.shownIds`; an effect follows the shown saved conversation as `followNativeRuns` does. The existing Stop calls `stopRun(id)`. On a not-holder process this line still shows, and Stop answers the store-refused notice (MC-14857 holds: the PUT answers 423, `markScheduleStop` answers `failed`).
- F3-F4 is the designer's reading of "where it costs little": about 60 source lines and one state GET per doc revision while a Utility conversation with run items is visible; no new timer. Dropping it removes T4-35, T4-36, M40, M41 and nothing else.

Stage G, Settings Unpair (MC-14655).
- G1 `S/nodeRunnerTransport.ts`: `runnerUnpair(): Promise<'removed' | 'not-holder' | 'failed'>` = `call('DELETE', RUNNER_PATH)` with the page's own key (`nodeRequestAuth`, `:66-69`). 200 with `result` `removed` or `absent` → `removed`; 423 → `not-holder`; anything else or a rejection → `failed`. Server answers: `server.cjs:2545-2561,2624-2636` (runner key 403); `scheduleRunnerBinding.cjs:303-316,400-433` (423 from a non-holder, 500 on lock or write failure, 200 `removed`/`absent`).
- G2 Settings: under the Node lines, when the latest note is `paired` (offline included), an outlined `nodeUnpair` button (testid `scheduled-runs-node-unpair`, disabled while busy). Tap: `alertConfirm(nodeUnpairConfirm)`; cancel sends nothing. Confirm: `runnerUnpair()`, then `refresh()`. `removed`: the note answers `unpaired`, so the reload line (`nodeUnpairedReload`) shows and the button goes; Utility, Hybrid and the list stay until the next load (MC-15922) and arming refuses (MC-15924). No reload control: MC-15922 rules a line that tells the person to reload. `not-holder` → action error `nodeNotHolder`; `failed` → `nodeUnpairFailed`.
- Never the runner key: the runner page never settles the gate, so its note is `no-runner` and no button shows; the server refuses the runner key regardless (route test T3-13).

Order: A, B, C1-C2, C3-C6, D, E, F1-F2, G, F3-F4, C8, C7. One coder, one PR.

## Expected files
- New: `S/nodeRunnerGate.ts`, `S/nodeRunnerNote.ts`, `S/nodeStateRevision.ts`, `S/nodeHeldRuns.svelte.ts`; tests `S/tests/nodeRunnerGate.test.ts`, `S/tests/nodeRunnerNote.test.ts`, `S/tests/nodeRunNow.test.ts`, `S/tests/nodeRunStop.test.ts`, `S/tests/nodeHeldRuns.test.ts`, `src/ts/bootstrap.runnerGate.svelte.test.ts`, `src/lib/Utility/tests/openViewLineNode.svelte.test.ts` (may be folded into `openViewLine.svelte.test.ts`).
- Delete: `S/nodeDevGate.ts`, `S/nodeDevOverride.ts`, `S/tests/nodeDevOverride.test.ts`.
- Edit source: `src/main.ts`, `src/ts/bootstrap.ts`, `src/ts/storage/nodeStorage.ts`, `src/ts/process/utility/utilityAvailable.ts`, `src/lib/Utility/utilityGate.ts`, `S/runCommands.ts`, `S/scheduleStateNode.ts`, `S/scheduledRunBoot.ts`, `S/nodeRunnerTransport.ts`, `S/runCopy.ts`, `S/runNowAction.ts`, `S/scheduleLedger.ts`, `S/scheduleClaimPort.ts`, `S/scheduleDue.ts`, `S/scheduleNoticeViewer.ts`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `src/lib/Utility/ScheduleRunCard.svelte`, `src/lib/Utility/UtilityScreen.svelte`, `util/checkReleaseDist.mjs`, `server/node/scheduleRunnerBinding.cjs`, `server/node/readme.md`, `src/lang/en.ts` (translator: the 7 locale files per `src/lang/index.ts`).
- Edit tests: `S/tests/scheduleModuleGraph.test.ts`, `S/tests/scheduleStateNode.test.ts`, `S/tests/scheduleToolHost.test.ts`, `S/tests/scheduleClaimNode.test.ts`, `S/tests/nodeRunnerBoot.test.ts`, `S/tests/runCommands.test.ts`, `S/tests/runCommandsRunNow.test.ts`, `S/tests/runCopy.test.ts`, `S/tests/runNowAction.test.ts`, `S/tests/scheduleLedger.test.ts`, `S/tests/scheduleDue.test.ts`, `S/tests/scheduleNoticeViewer.test.ts`, `src/ts/process/utility/tests/utilityConversation.test.ts`, `src/lib/Utility/tests/utilityGate.test.ts`, `src/lib/Utility/ScheduleRunCard.svelte.test.ts`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts`, `src/ts/storage/tests/nodeCaps.test.ts`, `src/ts/storage/tests/nodeScheduleRunnerBinding.test.ts`, `src/ts/storage/tests/nodeScheduleRunnerRoutes.test.ts`.
- Never touch: `src/styles.css`, `.github/workflows/ci.yml`, `.claude/settings.json`, `docs/branding/**`, `src/lib/Others/Legal.svelte`, `server/node/server.cjs`, `server/node/scheduleRunner.cjs`. No static `platform.ts` import in node-run code.

## Invariants and compatibility
- I1-I9 as r0 (one gate source; once per page life; fail closed on absent, `1`, `"true"` or unreadable caps; settled before `store2`; the runner page never opens the attended gate; desktop/Android unchanged; no override marker; plugin providers never refused, MC-14640; no persisted format change).
- I10 Zone: on Node pages every zone consumer (validation, next/last lines, card defaults and line) reads `lastNodeRunnerZone() ?? localZone()`, refreshed by a status read earlier in the same flow. Tauri and Android never read a note, so their zone is `localZone()`.
- I11 The zone changes only interpretation on the page: arm hash, item fields and the state doc carry no zone (D5); MC-350/MC-175 unaffected.
- I12 Run now on Node claims nothing and writes only the `by-you` entry, after the stored send, through the existing CAS PUT; the guards are those listed under Stage E; a stale `rev` reruns the step on a fresh read (`scheduleStateNode.ts:378-379`).
- I13 `runNowPort()` answers a Node viewer port only while the gate is open; Tauri, Android and the runner page keep `activeClaimPort()` exactly.
- I14 `RUN_NOW_SKIP_REASONS` grows by one; every other reason keeps its answer; the native and state-file ports share `isRunNowOutcome`.
- I15 Stop for a server-held run writes only `cancels[id]` through `markScheduleStop`, which writes only while the entry is `claimed` (`S/scheduleState.ts:542-567`). Settings offers it only on Node pages with the gate open and an answered note other than `not-holder`; the Utility line follows F4.
- I16 B2 never starts a runner before the boot's own start finished, after `stopNodeRunner`, or on a blocked page; a rejected start ends as the boot's does (stopped, blocked `runner-start`, retry reload).
- I17 Unpair goes only through the existing route with the attended page's key, only after a confirm, and only on a `paired` note. The gate does not change until the next load (MC-15922).
- I18 The revision signal adds no timer and no request; it relays the viewer's existing `changed` answers.
- Server: honest-agent, private LAN/VPN; one additive status field; no new route, authorization or refusal.

## Acceptance scenarios
- AS1, AS3-AS5, AS8, AS9 as r0 (gate open/closed and `nodeNoRunner`; offline line with arming allowed; zone and `${NAME}` lines; not-holder line; no override in dist; desktop/Android unchanged).
- AS2 Pairing changes after load: the page does not change; create, edit, resume and switch-on answer the reload line and write nothing; delete, pause, switch-off, Stop, limits, disarm and Run now proceed; Settings shows the reload line at its next refresh.
- AS6 On a Node page, while the server's runner holds a run: Settings shows that row's "started" line with Stop within one revision poll (about 5 s) of the claim; the Utility screen of that conversation shows "Scheduled reply being written" with Stop. Either Stop writes the mark; the runner aborts within its 2 s poll; the row leaves the running state at the next revision. Tauri and Android rows show no Settings Stop.
- AS7 A runner booted with the switch off starts within one heartbeat after the switch turns on.
- AS7b It never starts after `stopNodeRunner` or on a blocked page; a start that rejects on a heartbeat blocks the page with `runner-start`, without an unhandled rejection.
- AS10 The card on a Node page shows the zone line, or the unknown-zone or unusable-zone line (D3a); non-Node pages show none.
- AS11 Server zone ahead of the page: a once run already past in the server zone is refused `past`. Server zone behind: a once run past on the page clock but future in the server zone is saved.
- AS12 Settings next and last lines use the server zone; the card's untouched defaults follow the server's wall clock, also after a late note answer; an edited field is kept.
- AS13 Zone not yet known or unusable: device zone, its line, arming allowed (MC-15928).
- AS14 A Node run skipped `runner-plugin-model` (or `missed`, or a listed skip) offers Run now in Settings; tapping it sends from the page, marks the slot done by you, and the runner does not run that slot.
- AS15 Run now is not offered on a Node page with the gate closed, before a note answered, or on a non-holder process; it is offered on a stale unpaired page.
- AS16 On a paired Node page Settings offers Unpair runner; cancel changes nothing; confirm unpairs (supervisor exits with status 4), the section shows the reload line and no Unpair; a create then answers the reload line; after a reload Utility and Hybrid are closed. A non-holder process shows no Unpair; a refused or failed call shows its error and leaves the runner paired.

## Required tests
Every row DESIGNED, NOT DEMONSTRATED. Pre-fix base `e296a13aa`. "Dev-override variant": a scratch copy of the test that opens the base gate the base's way (`vi.stubEnv('VITE_RISU_NODE_SCHEDULE_OVERRIDE','1')`, the `risu-dev-node-schedules` key, `__NODE__`), as `nodeDevOverride.test.ts:113-124` does; the committed form uses `setNodeRunnerGateForTests(true)`.
Zone rule: no row reads the host's zone. Rows that need the page zone mock it with `vi.mock('../remindRuntime', async (orig) => ({ ...await orig(), localZone: () => 'UTC' }))` (`runCommands` imports `localZone` from `./remindRuntime`, `S/runCommands.ts:15,62`) and assert in `beforeAll` that `localZone()` answers `UTC` and that the note zones differ from it. `process.env.TZ` is not used: it is process-wide, and whether Date and Intl re-read it inside vitest's worker pool is NOT VERIFIED. Where the base reads the host clock directly (the card's `getHours()`), the reproducer is a pair of rows with two zones whose wall clocks differ at the fixed instant, so at least one fails on base on every host.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T4-4a..e | as r0 (gate holder; four surfaces; `utilityVisible` Node clause; bootstrap ordering and runner page; caps field) | as r0; T4-4c regression reproducer | T4-4c dev-override variant: `utilityAvailable()` true, `utilityVisible(store2)` false | as r0 |
| T4-5 | `scheduleClaimNode.test.ts`: with the real gate open, `stopRun('r1')` marks `cancels.r1` | regression reproducer | dev-override variant: `runsSupported()` true skips the mark; `cancels` undefined | `createStateRig` |
| T4-6 | as r0 (closed gate: commands `unsupported`, zero requests) | compat guard | n/a | as today |
| T4-7 | `nodeRunnerBoot.test.ts`: runner boots switch-off; the fixture turns it on; after one heartbeat the runner is started once; a second beat starts no second | regression reproducer | base: `createPageScheduledRunner` called 0 times, expected 1 | fake timers, file seams |
| T4-7b | Same file: boot with switch on, `runner.start` rejects (page blocked `runner-start`); one more heartbeat with 204: runner created once, `requestRunnerReload('retry')` once | compat guard (passes before and after) | n/a | fake timers |
| T4-7c | Same file: boot switch-off; switch on; the beat's `runner.start` rejects: page `blocked` with `runner-start`, runner stopped, no unhandled rejection | new rule | n/a (base never starts on a beat) | as T4-7 |
| T4-7d | Same file: the boot's state read held while the first heartbeat answers 204; released with switch on and `runner.start` rejecting: reload requested once, runner created once | new rule | n/a | deferred state GET |
| T4-7e | Same file: boot switch-off (so `switchWatch` is set); the save-loop mock's `isSaveLoopStopped` turns true so the real save observer sets the page `blocked`/`saving-stopped`; switch on; advance one heartbeat: `createPageScheduledRunner` not called | new rule (base never starts on a beat, so it passes there too; it exists to kill M31) | n/a | fake timers, save-loop mock, page mock |
| T4-8 | `nodeRunnerNote.test.ts`: `heartbeatAgeMs` 120000 not offline, 120001 offline, null offline; `holder:false` hides offline and zone; an answer without `holder` is not `not-holder`; `paired:false` with the gate open is `unpaired`; gate closed is `no-runner` without a request; failed read `unknown`; zone cache set from `paired`, nulled by `unpaired`/`no-runner`/`not-holder`, kept by `unknown`; `Not/AZone` gives null zone and `zoneRejected`; two overlapping reads, the earlier answering last, leave the later answer in both caches | new rule | n/a | transport seam |
| T4-9 | `runCommands.test.ts` Node rows: an `unpaired` answer makes create, edit, resume and switch-on answer `unpaired` with zero state PUTs; delete, pause, switch-off, Stop and limits proceed and write; a failed status read proceeds | new rule | n/a | `createStateRig` plus status stub |
| T4-10 | `runCopy.test.ts`: `failureText({reason:'unpaired'})` is `nodeUnpairedReload`; `nodeRunnerLines` maps each kind, including the three zone lines; key functions interpolate | new rule | n/a | unit |
| T4-11 | `ScheduledRunsSection.svelte.test.ts`: gate closed shows `nodeNoRunner`, not `offAppNote`; gate open shows the lines by testid; Node switch-on confirm is `switchConfirmNode`; Tauri rows unchanged | new rule; Tauri rows compat guard | n/a | harness, note stub |
| T4-12 | Server: `status()` `holder` true on the holder, false on a contender and when unpaired; the route carries it | new rule | n/a | real lease and binding over the fixture fs (MC-329) |
| T4-13 | `scheduleModuleGraph.test.ts`: `nodeRunnerGate.ts` and `nodeStateRevision.ts` have no imports; `nodeRunnerNote.ts` statically imports only `./nodeRunnerGate`; `scheduleStateNode.ts` value imports name `./nodeRunnerGate`; NODE_RUN rows stay | rewrite of pin (compat guard) | n/a | source walk |
| T4-14..18 | as r0 (utility matrix; tool host; desktop/Android rows; release check diagnostic; `localeParity` over the 12 keys) | as r0 | as r0 | as r0 |
| T4-19 | `runCommandsRunNow.test.ts`: Node page, no active claim port, gate open: `runNow` snapshots through the Node state GET, sends, then one PUT whose entry is `done`/`by-you`; a failed `openNodeBackend` at boot does not keep it `not-ready`; gate closed: `not-ready`, zero requests, `send` not called; Tauri unchanged | new rule (gate-closed and Tauri rows compat guard) | base answers `not-ready` for the open-gate row (Run now on Node absent) | `createStateRig` |
| T4-20 | `scheduleLedger.test.ts`: `['skipped','runner-plugin-model']` offered; the list pin becomes seven reasons | new rule (pin rewrite) | base: `isRunNowOutcome` false | unit |
| T4-21 | `nodeRunNow.test.ts`: (a) a runner-owner state-file port records `skipped runner-plugin-model` with `recordOutcome` (the runner's `record` call, `scheduledRun.ts:323-324`) over the real Node state fixture; a viewer lists it, eligibility ok, `runNow` sends once and records by-you. (b) A later runner `claim` for that slot answers `resolved`. (c) Inside `send` the runner port claims the run's next slot: `runNow` answers `sent:true, reason:'not-recorded', code:'resolved'`; `runNowOutcome` is the `runNowSentSettled` note | (a), (c) new rule; (b) compat guard | n/a | `createStateRig`, real ports, producer-made entries (MC-329) |
| T4-22 | Settings: Node gate open shows `scheduled-run-now` for an eligible row; hidden before the note answers, on `not-holder` and with the gate closed; shown on a stale `unpaired`; Tauri `running`/`no-host` rows unchanged | new rule; Tauri rows compat guard | n/a | harness, note stub |
| T4-23 | `runCommands.test.ts`: `localZone` mocked `UTC`, `now` 2026-06-01T12:00Z, cache empty, default zone deps: note `Pacific/Kiritimati`, once 2026-06-01 20:00 answers `past`; note `Pacific/Pago_Pago`, once 2026-06-01 05:00 saves | regression reproducer | dev-override variant on base with the same mock: Kiritimati row saves, Pago Pago row answers `past`; host-independent | `createStateRig`, status stub |
| T4-24 | `listRuns` on Node, same mock and `now`: daily 09:00, note `Asia/Seoul`: `nextAt` = 2026-06-02T00:00Z | regression reproducer | dev-override variant on base: 2026-06-02T09:00Z | as T4-23 |
| T4-25 | `runCopy.test.ts`/`runNowAction.test.ts`: `formatRunWhen(at, zone)` equals `toLocaleString(..., { timeZone: zone })`; `nextLine`, `lastLine`, `lastRunLine` pass it; no zone keeps today's output | new rule; no-zone rows compat guard | n/a | unit, fixed locale |
| T4-26 | `ScheduleRunCard.svelte.test.ts`, `Date.now` 2026-06-01T12:00Z, `localZone` mocked: (a) note `Asia/Kathmandu`: default 18:45; (b) note `America/St_Johns`: default 10:30; (c) zone line per D3a for known, unknown and rejected zones; non-Node none; (d) a late note answer moves an untouched time and once date, not a typed time; (e) an edit's stored time never moves; (f) editing a daily run and switching to once gives the once date in the note zone | (a)+(b) regression reproducer as a pair; (c)-(f) new rule | base: (a) and (b) give the same host wall time, so at least one fails on every host | harness, note stub |
| T4-27 | `scheduleDue.test.ts`: `wallFieldsAt` at the two instants of the 2026 US fall-back repeat hour in `America/New_York` (both 01:30); `Asia/Kathmandu` minutes; a `Pacific/Kiritimati` instant on the next calendar day | new rule | n/a | unit |
| T4-28 | MC-15928: zone null gives `nodeZoneUnknown(UTC)` in card and Settings, validation in the mocked page zone, arming allowed | new rule | n/a | note stub |
| T4-29 | `nodeRunnerBoot.test.ts` transport rows: `runnerUnpair` sends `DELETE /api/schedule/runner` with the page auth; 200 `removed`/`absent` → `removed`; 423 → `not-holder`; 403, 500, malformed body, rejection → `failed` | new rule | n/a | fetch seam |
| T4-30 | `nodeScheduleRunnerRoutes.test.ts` T3-13 unchanged (runner key 403; viewer unpairs; caps false) | compat guard | n/a | real server child |
| T4-31 | Settings: Unpair shows for `paired` (also offline); hidden before the note answers and for `not-holder`, `unpaired`, `unknown`, `no-runner`, Tauri; cancel: zero DELETEs; confirm text `nodeUnpairConfirm`; confirm: one DELETE, then the reload line and no button; `not-holder` answer shows `nodeNotHolder`; `failed` shows `nodeUnpairFailed` | new rule | n/a | harness, note and transport stubs |
| T4-32 | Settings: a Node row whose `last` is `claimed` shows `scheduled-run-stop`; tap calls `stopRun` once; the button stays disabled across a refresh that still shows that claim and frees on another entry; none on a `done` row, before the note answers, on `not-holder`, gate closed, or a Tauri claimed row | new rule; Tauri row compat guard | n/a | harness, `stopRun` spy |
| T4-33 | `nodeRunStop.test.ts`: a runner-owner port claims a slot over the real Node state fixture; the viewer's `listRuns` shows it `claimed`; `stopRun` writes `cancels[id] = { slot, slotAt }`; `startRunnerPoll` holding that ticket calls its `abort` spy with `cancelled` for that id. The abort is asserted only through the poll's `abort` spy, never through the run's state, because `stopRun`'s own `abortScheduledRuns` touches the shared registry | regression reproducer for the mark; end-to-end (MC-329) | dev-override variant: `cancels` undefined, poll `abort` spy not called | `createStateRig`, real claim port, poll with spy |
| T4-34 | `scheduleNoticeViewer.test.ts`: a `changed` poll calls `noteNodeStateRevision` once; `same` and `failed` never; Settings on a Node page calls `listRuns` again on the signal | new rule | n/a | viewer deps, harness |
| T4-35 | `nodeHeldRuns.test.ts`: followed `c1` with runs r1 (c1) and r2 (c2), both `claimed`: shown `[r1]`; after a revision with r1 settled: `[]`; gate closed, hidden page or no run items: no read; an answer after the follow changed is dropped; a refused read empties | new rule | n/a | `readRunState` seam or `createStateRig` |
| T4-36 | `openViewLineNode.svelte.test.ts`: Node page with `shownIds = ['r1']` for the shown conversation shows `utility-scheduled-writing`; Stop calls `stopRun('r1')` | new rule | n/a | Utility screen harness |

Native evidence is the PC live rows; mocked results do not prove the supervisor or Chrome path.

PC live rows (CDP only, synthetic data, own port, save and profile under `%TEMP%\nodes4b\pc\`, production build of the branch, runner by `node server/node/scheduleRunner.cjs`):
- L1-L4, L7 as r0 (unpaired closed and dist search; pair and reload; switch-on start and a fired run; offline line; L7 import-park observation).
- L5 Arm a run with a slow reply 2-3 min ahead; when it starts, Settings shows its row with Stop within about 5 s; click `scheduled-run-stop` (CDP): the runner aborts it and the row leaves the running state. Repeat with the Utility screen's Stop on the writing line.
- L6 Click `scheduled-runs-node-unpair` (CDP) and confirm: the supervisor exits with status 4; the page shows the reload line and no Unpair; create answers the reload line; reload: Utility, Hybrid and arming closed.
- L8 `RISU_RUNNER_TZ=Pacific/Kiritimati` with the PC in another zone: card and Settings zone lines show it; next lines match the runner's slot; a once run past in Kiritimati is refused.
- L9 Stop the supervisor across a run's slot, restart it (the runner records `missed`), then Run now from the attended page: the row reads done by you; the runner does not fire it. With a synthetic plugin provider, repeat for `runner-plugin-model` (feasibility NOT VERIFIED; otherwise T4-21 is the only evidence for that reason).
- L10 Server restarted with the supervisor stopped: the unknown-zone line shows; after the supervisor starts, the zone line follows at the next Settings refresh.

## Mutants to kill (scratch copies only)
| Mutant | Must fail |
|---|---|
| M1-M18, M16b as r0 (gate holder, surfaces, bootstrap order, runner page, Stop, B2 start, offline boundary, `holder`, pre-check, Settings) | as r0 |
| M14b pre-check added to `deleteRun` or `setRunPaused(true)` | T4-9 |
| M19 default deps zone ignores the cache (`localZone` only) | T4-23, T4-24 |
| M20 pre-check moved after `checkFields` in `createRun` | T4-23 (empty cache before the call) |
| M21 `formatRunWhen` drops `timeZone` | T4-25 |
| M22 card shows no zone line, or default time from the page clock | T4-26 (a)+(b), (c) |
| M23 note cache accepts a zone Intl rejects | T4-8 |
| M24 `unknown` note clears the cache | T4-8 |
| M25 `runNowPort` ignores the gate | T4-19 |
| M26 `runNowPort` null on a Node viewer | T4-19, T4-21 |
| M27 `RUN_NOW_SKIP_REASONS` without `runner-plugin-model` | T4-20, T4-21 |
| M28 `canRunNow` ignores `not-holder` | T4-22 |
| M29 `canRunNow` hides Run now on a stale `unpaired` page | T4-22 |
| M30 `runNow` records before the send | existing `runCommandsRunNow.test.ts` order rows, T4-21 |
| M31 B2 drops the blocked-page check | T4-7e. Dropping only `!runnerStopped` is an equivalent mutant (`stopNodeRunner` resets `switchWatch` synchronously, read after the same await) |
| M32 B2 without its catch | T4-7c |
| M33 B2 ignores `switchWatch` | T4-7d |
| M34 note caches apply answers in arrival order | T4-8 overlap row |
| M35 rejected zone shown with `nodeZoneUnknown` | T4-26 (c), T4-10 |
| M36 an untouched default does not follow a late answer, or an edited one does | T4-26 (d) |
| M37 Settings Stop on a Tauri `claimed` row | T4-32 |
| M38 Settings Stop shown on `not-holder` | T4-32 |
| M39 `stopping` cleared before the claim leaves | T4-32 |
| M40 `nodeHeldRuns` shows another conversation's ids | T4-35 |
| M41 `nodeHeldRuns` reads with the gate closed | T4-35 |
| M42 viewer signals on `same` | T4-34 |
| M43 Settings ignores the revision signal | T4-34 |
| M44 Unpair without the confirm | T4-31 cancel row |
| M45 Unpair offered on `not-holder` or `unpaired` | T4-31 |
| M46 `runnerUnpair` reads 423 as `removed` | T4-29, T4-31 |
| M47 `runnerUnpair` uses another method or path | T4-29 |
| M48 Settings offers Run now, Stop or Unpair before a note answered | T4-22, T4-31, T4-32 |
| M49 edited non-once run's fallback once date from the page clock | T4-26 (f) |

## Risks and trade-offs
- R1-R5 as r0 (first real Node UI exposure; one caps GET before the store2 boot, P4; offline flash up to 30 s after a server restart; pre-check race lets one arm land, harmless; not-holder line during a takeover wait).
- R6 The zone cache is per page life, refreshed by reads (sequence-guarded); a supervisor restarted with another `RISU_RUNNER_TZ` shows at the next read; a card left open validates in its last-read zone until Save, where the pre-check refreshes it. `once` validation uses the page clock with the server zone; a page clock that disagrees with the server's can still misjudge `past`/`too-soon` by the skew (not corrected here).
- R8 Run now on Node: a runner claim of a newer slot between the snapshot and the record yields `resolved` and the `runNowSentSettled` note.
- R9 Run now on a non-holder process is hidden; a lock taken over between the list read and the tap ends in the record's refusal and the "sent, not marked" message.
- R10 `runner-plugin-model` in the offered set applies to any state doc carrying it; only the Node runner writes it (`scheduledRun.ts:451-456`), so Tauri and Android see no change.
- R12 Each doc revision costs one state GET per open Settings section and per visible Utility conversation with run items, plus Settings' note read. LAN only; no new timer.
- R13 A claim left by a runner that died shows as running with Stop until a runner boots and converts it; Stop then writes a mark that changes nothing (the offline line explains it).
- R14 Size well above D0's 120-220 (see estimate).

## Finding dispositions
### Gate 1 r1
| Finding | Disposition and change | Section |
|---|---|---|
| F1 Settings Unpair missing (MC-14655) | ADDRESSED: Stage G, AS16, T4-29..31, M44-M47, L6, readme (f), keys | Stage G |
| F2 no Stop surface for server-held runs | ADDRESSED per MC-15929: Stage F; AS6, L5 | Stage F |
| F3 zone tests depend on host | ADDRESSED: `localZone` mock, two-zone card pair | Required tests |
| F4 B2 after stop, rejected start | ADDRESSED: `switchWatch`, checks, boot-style catch; T4-7b..e; M31-M33 | B2 |
| F5 `busy` row unreachable | ADDRESSED: T4-21 (c) with `resolved`; guards corrected | Stage E, I12, K5 |
| E1-E6 | ADDRESSED (r0 in repo; QZ built; L2/N1 lines; D3b rule; three zone lines; T4-27 cases) | as listed |
| Non-blocking and simpler path | `viewerStateOpen` dropped; sequence guard; skew line in R6; explicit-zone threading NOT ADOPTED (ACCEPTED by Gate 1 r2) | E2, C3, R6 |

### Gate 1 r2
| Finding | Disposition and change | Section |
|---|---|---|
| S1 rows defined only by reference to a lost revision | ADDRESSED: every such row is inlined (C3-C8, D1-D5, E1-E5, I10-I14, AS2/AS7/AS14/AS15, T4-8..T4-28, L8-L10, M14b, M19-M30, R6-R10, K1-K7, P12-P19); only "as r0" references remain, to `PLAN-S4b-r0.md` | throughout |
| S2 M31 not killable | ADDRESSED: T4-7e (switch-off boot, save observer sets `blocked`, switch on, heartbeat: no runner); M31 restricted to the blocked check and mapped to T4-7e; the `!runnerStopped` half marked equivalent | B2, T4-7e, M31 |
| E1 open-question status stale | ADDRESSED: status `PLAN READY`; Summary 8 and the L2/N1 lines read "as ruled" | Summary, MC-13334 re-check |
| E2 F3 vs I15 on not-holder | ADDRESSED by narrowing I15 to Settings; F4 states the Utility line's not-holder behaviour (Stop answers the store-refused notice; MC-14857 holds). Reason: the Utility screen reads no note of its own | I15, F4 |
| E3 T4-33 abort observation | ADDRESSED: asserted through the poll's `abort` spy only | T4-33 |
| E4 record formatting in `Agents/mc/nodes4b.md` | NOT A PLAN CHANGE: owned by the ticket session | none |
| Non-blocking: hide offers before the first note | ADOPTED: C6, E5, F2, G2 require an answered note; T4-22, T4-31, T4-32; M48 | C6 |
| Non-blocking: edit's fallback once date | ADOPTED: D3(b) uses `wallFieldsAt` for it; T4-26 (f); M49 | D3 |
| Simpler path | none offered; F3-F4 stays optional as stated in Stage F | Stage F |

## Premises
- P1-P11 as r0 (caps field source; gate readers; store2 set only via `runStore2Boot`; P4 auth after `forageStorage.Init()` NOT VERIFIED; `stopRun` skip; runner starts only at boot; status route shape and in-memory holder; viewers are `no-host`; MC-13334 facts; runner path needs no `utilityAvailable`; survey facts).
- P12 Status `zone` is `lastBeat.zone`, null until the first heartbeat after a server start, set only by the heartbeat (`scheduleRunnerBinding.cjs:372-394`); the supervisor sets the browser's `TZ` (`scheduleRunner.cjs:277-283,410`). REOPENED.
- P13 Page validation and next lines take `deps.zone()` (`S/runCommands.ts:61-63,318-335,1085,1105`); `dueSlot` and `remindInstant` take any IANA zone and throw on an invalid one (`S/scheduleDue.ts:2-12,41-47`); the arm hash has no zone. REOPENED.
- P14 Instants are formatted only by `formatRunWhen` (`S/runCopy.ts:96-98`), used by `nextLine`, `lastLine`, `lastRunLine` (grep of `src`, non-test, COMPLETE for that query). REOPENED.
- P15 Run now needs only `snapshot` and `resolveByYou` (`S/runCommands.ts:951-993`); on Node both are `updateScheduleState` steps through `openNodeBackend('run')` (`S/scheduleClaimPort.ts:205-251,484-489`, `S/scheduleState.ts:452-457`); the server PUT checks auth and shape, the lease refuses a non-holder with 423 (`server.cjs:2484-2493`, `scheduleState.cjs:416-427`). REOPENED.
- P16 `runner-plugin-model` is written only by the Node runner seam (`S/scheduledRun.ts:451-456`); no other list of offered reasons exists (grep `prompt-too-long`). REOPENED.
- P17 `activeClaimPort()` callers: `runNow`, `withHostView` (native only), `scheduleNativeSync` (3 non-test, COMPLETE). REOPENED.
- P18 The runner does not re-run a slot whose newest entry is that slot's outcome (`lookSlot`, `S/scheduleClaimPort.ts:108-110`). REOPENED.
- P20 Node pages list claimed runs (`S/runCommands.ts:265-299,1083-1101`, `S/runCopy.ts:125-134`, `ScheduledRunsSection.svelte:27,46-78,281-283`). REOPENED.
- P21 The viewer polls every 5 s and acts on `changed` only (`S/scheduleNoticeViewer.ts:20,116-174`; `S/scheduleStateNode.ts:163-185`). REOPENED. A changed doc bumps `rev`: INHERITED from g1-r2's read of `scheduleState.cjs:460-542`.
- P22 Runner poll interval REOPENED (`S/nodeRunnerPoll.ts:18,101`); abort rule INHERITED from g1-r2 (`:46-52,91-94`).
- P23 `markScheduleStop` writes only while `claimed` (`S/scheduleState.ts:540-567`) REOPENED; `revoke` passes on Node (`scheduleRevoke.ts:186-198`; `schedHost.ts:43-51,331-335`) INHERITED from g1-r2.
- P24 Utility's Stop ids and the card's lack of a run list (`UtilityScreen.svelte:230-261,923-927`, `ScheduleRunCard.svelte:14-23`); `followNativeRuns` pattern (`S/scheduleNativeRunWatch.svelte.ts:197-213`). REOPENED.
- P25 Unpair route and answers (`server.cjs:2545-2561,2624-2636`; `scheduleRunnerBinding.cjs:303-316,400-433`; `scheduleState.cjs:416-427`); transport `call` supports DELETE with the page key (`S/nodeRunnerTransport.ts:62-106`); readme (`:41,58-59,62`). REOPENED.
- P26 B2 facts (`S/scheduledRunBoot.ts:123-153,281-291,366-373,409-427`); the save observer blocks without `stopNodeRunner` (`S/nodeRunnerPoll.ts:126-128`, INHERITED from g1-r2); the test mocks `runnerPage` and the save loop (`nodeRunnerBoot.test.ts:51-64`). REOPENED except as marked.
- P27 `localZone()` (`S/remindRuntime.ts:19-21`) and its import in `runCommands` (`:15,61-63`); the card's host `Date` getters (`ScheduleRunCard.svelte:33-50`). REOPENED. Host `Asia/Seoul`, no `TZ` in vitest or CI, and the zone arithmetic: INHERITED from g1-r2 (executed there).
- P28 `resolveByYouInStateFile` order (`S/scheduleClaimPort.ts:205-251`); `runNowOutcome` (`S/runNowAction.ts:70-78`). REOPENED.
- P29 `language.utility.stop` exists (`src/lang/en.ts:6482,6506`). REOPENED.

## Size estimate
Server 3-6 source / 30-50 test. Page about 560-690 source (gate, note, pre-check, Settings lines and bootstrap 260-330; zone 60-80; Run now 30-40; Stage F about 110; Stage G about 55; B2 guard 12; note sequence, rejected zone and answered-note gating 15; card touch rule and edit fallback 12; minus 56 deleted override lines). Locale: 12 keys x 8 files, about 110 lines. Readme 30-40. Tests about 1000-1250 new or rewritten, about 270 deleted. Files: 24 source, 7 locales, 1 doc, about 27 test files.

## Changed contracts and failure scenarios
- K1 Node gate (MC-14217): a Node page with no paired runner offers arming or Utility, or a paired one hides it. T4-4a..e, M1-M9.
- K2 Release scan (MC-15923): an override path survives. Deletion, module-graph rows, L1 dist search.
- K3 Runner status `holder` (additive): a missing field read as not holding. C2 `!== false`; T4-8; M16b.
- K4 Stop delivery on Node: Stop not reaching the runner. T4-5, T4-33.
- K5 Run now authority path on Node: a slot marked without a stored message, marked although the runner moved on, or offered where the write is refused after the send. Guards in Stage E; T4-19, T4-21, T4-22; M25-M30.
- K6 Offered Run now reasons: a reason the attended send cannot honour is offered, or the list drifts between ports. T4-20, M27.
- K7 Node zone source: a once run accepted although already past on the server, or lines an hour or a day off. T4-23..T4-28, M19-M24, M34-M36, M49.
- K8 Unpair from a page: an unpair without a confirm, from a surface that is not a paired Node page, or a refusal read as success. T4-29..31, M44-M48.
- K9 Stop for server-held runs: Stop offered where it cannot reach the runner, a second mark from a double tap, or a Utility Stop for another conversation's run. T4-32..36, M37-M43, M48.
- K10 Runner start lifecycle (MC-15925): a runner started after `stopNodeRunner` or on a blocked page (Stop marks and switch-off no longer watched), or an unhandled rejected start. T4-7..7e, M11, M31-M33.

## Open items
- O1 Coder confirms P4 and that `S/tests/runCommands.test.ts` holds the Node command rows for T4-9 and T4-23.
- O2 Copy in C8 is proposed; final wording through the Opus ui-copy review before the translator runs. "Replies already written are kept" rests on MC-14655 ("waiting replies stay importable").
- O3 Stage F3-F4 is optional as stated in Stage F.

Artifacts: this file only (edited in place under `%TEMP%\nodes4b\`; r0, the r2 backup and the repository copy untouched).

## Gate 1 r3 editorial dispositions (applied by the session; binding on the coder)
Gate 1: r1 [REJECT] (F1-F5), r2 [REJECT] (S1-S2), r3 [EDITORIAL] (`g1-r3.md`). These items amend the rows above; where they conflict, this section wins.
| Item | Disposition |
|---|---|
| E1 | `PLAN-S4b-r0.md` is committed with this plan in the PR (the "as r0" pointers depend on it). |
| E2 | P8 reads: Node viewers are `no-host`; Run now on Node pages is Stage E's `nodeRunNowOpen` (MC-15927c). I5 reads: the runner page never opens the attended gate; its run path is S4a's plus B2 (I16). |
| E3 | T4-7 also makes the runner mock's `trigger` a spy and asserts the second heartbeat after a start does not call `startScheduledRunsIfOn` (no extra `trigger` call and no extra `GET /api/schedule/state`), so both halves of M11 are killed. |
| E4 | B2: `switchWatch` is cleared in the first statement of `stopNodeRunner`, beside `runnerStopped = true`, before its `await started`. `resetScheduledRunBootForTests` also resets `switchWatch`. |
| E5 | C3/A1 add `resetNodeRunnerNoteForTests()` (clears the cached note, the zone and the sequence counter); T4-23 rows call it. Rule: an `unknown` answer never replaces `lastNodeRunnerNote()` or `lastNodeRunnerZone()`; the last answered note stands, and with none answered the surfaces behave as for `unknown` (session decision at Gate 1 r3; no contract depends on it, the server still refuses per MC-14857). Add a T4-8 row: `paired`, then `unknown`, keeps `paired` (Unpair still shown); `not-holder`, then `unknown`, keeps `not-holder` (Run now and Stop not re-offered). |
| E6 | O1 answered: `runCommands.test.ts` has no Node rig. T4-9, T4-23 and T4-24 go in a new file `S/tests/runCommandsNode.test.ts` using `createStateRig`, the transport seams and the status stub as in `scheduleClaimNode.test.ts`; the existing `runCommands.test.ts` keeps its mocks unchanged. Add the new file to the write list. |
| E7 | T4-26 (f) uses note zone `Pacific/Kiritimati` at 2026-06-01T13:00Z (note date 2026-06-02, page date 2026-06-01 under the pinned `TZ`). |
| E8 | The S1 disposition's ranges read P12-P18, P20-P29 and R6, R8-R10, R12-R14 (P19, R7 and R11 are not defined and nothing references them). |