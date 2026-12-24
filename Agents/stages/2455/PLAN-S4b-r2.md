STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# PLAN S4b (#2455), revision 2: open the Node gate on a paired runner; server-zone times, Run now, Stop for server-held runs and Unpair on Node pages

Base: worktree `C:\Projects\RisuAI\.claude\worktrees\nodes4b`, origin/main `e296a13aa` (untracked: `Agents/mc/nodes4b.md`, `Agents/stages/2455/`). `S/` = `src/ts/process/utility/schedules/`. Tier 2, `opus-reviewer` (security boundary: the gate; release scan; one server status field; a page authority path for Run now; Node zone source; a page caller of the unpair route; runner start lifecycle). Read-only planning; nothing executed. r0 is `Agents/stages/2455/PLAN-S4b-r0.md` (in the repository since Gate 1 r1); "as r0" rows below are defined there. Inputs: r1 plan, `g1-r1.md`, `Agents/mc/nodes4b.md` (MC-15920..15929), MC-14655, MC-13334, MC-14219, `Agents/stages/2235/STAGE_HANDOFF.md:29-35`.

## Summary
1. Gate (Stage A, unchanged): one holder `S/nodeRunnerGate.ts`, settled once per page life from `nodeCaps().scheduleRunner === true` before the store2 boot; four readers; override removed (MC-15923).
2. Exposed defects (Stage B): Stop on Node writes the server mark; a runner booted switch-off starts on a later heartbeat (MC-15925), now only after the boot's own start finished, never after `stopNodeRunner` or on a blocked page, and a rejected start is handled as the boot handles it (F4).
3. Settings reason lines and the MC-15924 pre-check (Stage C, as r1) plus a note-read sequence guard.
4. Server zone on Node pages (Stage D, MC-15927a/b, MC-15928 built): rejected-zone line split from the unknown-zone line (E5); untouched card defaults follow a late answer (E4).
5. Run now on Node (Stage E, MC-15927c): `viewerStateOpen` dropped; guards named correctly (`resolved`, snapshot checks; F5).
6. New Stage F (MC-15929, F2): Settings rows show Stop for a run the server's runner has claimed (the ledger entry the page already lists); the Utility screen's existing "Scheduled reply being written" line with Stop also covers server-held runs of the shown conversation. Both refresh on the viewer's existing 5 s revision poll. Stop goes through `stopRun` → `markScheduleStop` (B1).
7. New Stage G (MC-14655, F1): Settings Unpair button on a paired Node page, confirm, existing `DELETE /api/schedule/runner` with the page's own key; after it the page shows the MC-15922 reload line.
8. Open: QL (extend MC-15926's acceptance to #2235 L2 and N1) and QR (a server zone this page's Intl rejects). Both have a recommended option; the plan builds the recommendation; no other stage waits on them.

## Requirements and scope
- MC-14217 (product), MC-14540 (scope cut, background): Utility and Hybrid on Node pages of a server with a paired runner; S4b replaces `nodeCommandsOpen()`.
- MC-15920..15923 as r1. MC-15924: after unpairing, create, edit, resume and switch-on refuse with the reload line and write nothing; delete, pause, switch-off, Stop, limits, disarm and Run now proceed. MC-15925: B2. MC-15926: L1, L3, L4 in the PR body; live row L7 stays.
- MC-15927 (a) card zone line, (b) server-zone validation and next lines (MC-14219), (c) Run now on Node (`runner-plugin-model` joins `RUN_NOW_SKIP_REASONS`, `Agents/stages/2452/STAGE_HANDOFF-S3a2.md:29`). MC-15928: unknown zone uses the device zone with a note; arming stays allowed.
- MC-15929 (product ruling): Settings "Scheduled runs", and the Utility surface where it costs little, show each run the server's runner has claimed, with Stop through the existing Stop mark.
- MC-14655 (product ruling): the Settings unpair button arrives with S4b; it uses `DELETE /api/schedule/runner` for signed-in pages, never the runner key.
- MC-14857: a non-holder process refuses every schedule write; Run now, Stop and Unpair are not offered on a page whose note is `not-holder`.
- D0 §9 S4b obligations as r0 (MC-13334 re-check below, readme `unreadable` outbox path, zone line, C7).
- Out of scope: reminders' zones, plugin models on the runner (MC-14956, scope cut; its follow-up stands), wiki pages, times inside outcome notices, the supervisor's console wording (it still names the DELETE route, which stays true).

### MC-13334 re-check (L1-L4, N1; MC-15926 accepted L1, L3 and L4 only)
Source of the L/N text: `Agents/stages/2235/STAGE_HANDOFF.md:31-35`. Trigger on paired Node servers: an attended page parks on a runner import only when it also changed that conversation or another record class moved (P9, as r0).
- L1, L3, L4: accepted by MC-15926; named in the PR body.
- L2 (a tool call already handed to its client completes its write; an approval answer or "Always" grant given after the park is still recorded, device stores outside the save loop): reachable under the same trigger; S4b adds no new path to it and changes nothing about it; the consequence is the same as on desktop (no store2 record lost; a grant made on a parked page persists). Not covered by MC-15926: QL.
- N1 (consent a client asks while it starts or signs in, module stdio admission and HTTP OAuth, is not re-gated): reachability on Node pages NOT VERIFIED (stdio admission is expected to need the Tauri host; HTTP OAuth may run on a Node page). S4b changes nothing about it. Not covered by MC-15926: QL.

## Approach and stages
Stage A, gate (page), unchanged from r0 (A1-A7).

Stage B, defects the open gate exposes:
- B1 `stopRun` (`S/runCommands.ts:895-915`): mark when the store kind is not `tauri` (replaces `!runsSupported()`).
- B2 (MC-15925, F4) runner `beat()` (`S/scheduledRunBoot.ts:409-427`). A module flag `switchWatch`, false at boot, set true only after the boot's own `await startScheduledRunsIfOn()` returned without throwing and `runnerStopped` is false; reset by `stopNodeRunner`. After a heartbeat that is not `replaced`, `beat` starts only when `switchWatch && started === null && !runnerStopped && page.runnerState() !== 'blocked'`, all checked after the heartbeat await. Then `try { await startScheduledRunsIfOn(); if (runnerStopped) await stopNodeRunner() } catch (error) { console.error(...); await stopNodeRunner(); block('runner-start') }`, the boot's own handling (`:418-427`). The flag keeps B2 out of the window where the boot's start is still pending, so a rejected boot start is handled once, by the boot.

Stage C, status read, fail-safe, Settings lines (r1 C1-C8, amended):
- C1 server `status()` adds `holder`; C2 `RunnerStatus` gains `paired` (`=== true`) and `holder` (`!== false`); the existing `runnerGet` test row that pins the four-field shape (`nodeRunnerBoot.test.ts`, "runnerGet reads isMe and outboxFull") is updated.
- C3 `S/nodeRunnerNote.ts` as r1 (kinds, offline boundary, precedence, Intl zone check, zone cache, `unknown` keeps the cache). Amended (non-blocking note adopted): every read takes a sequence number at start; an answer updates the cache only when no read that started later has already updated it, so a slow earlier answer never overwrites a newer one. The note also carries `zoneRejected: string | null` (the runner's zone string when Intl rejected it), for QR's line.
- C4 pre-check, C5 copy helpers, C6 Settings lines, C7 readme, C8 keys as r1, plus the keys listed under Stage G and D3, and `nodeZoneUnknown` reworded (E5).
- C7 readme gains (f): "Settings > Scheduled runs on a page of this server offers Unpair runner, which sends the same `DELETE /api/schedule/runner` with that page's key."

Stage D, server zone on Node pages (MC-15927a/b, MC-15928):
- D1, D2, D4, D5 as r1.
- D3 `ScheduleRunCard.svelte`: (a) on open, read the note; on a Node page show one line under the time field, testid `schedule-run-zone`, chosen in this order: Intl rejected the runner's zone: `nodeZoneUnsupported(zone, localZone())` (QR); zone known: `nodeTimeZone(zone)`; otherwise (no heartbeat since server start, `unknown` note with an empty cache): `nodeZoneUnknown(localZone())`. Settings uses the same choice (C6). Non-Node pages show none. (b) New-run defaults (`startValues()`, `:37-50`): the time and the once date come from `wallFieldsAt(now + 1 h, lastNodeRunnerZone() ?? localZone())`. Rule (E4): while the person has not touched the time field, its default follows a later note answer, and the same holds for the once date; a field the person edited is never rewritten; an edit of an existing run starts from its stored fields and never follows the note.

Stage E, Run now on Node (MC-15927c), r1 trace stands; amended:
- E2 `runNowPort()` = `activeClaimPort()?.port ?? (nodeRunnerGateOpen() ? { snapshot: snapshotInStateFile, resolveByYou: (a) => resolveByYouInStateFile(a, Date.now) } : null)`. `viewerStateOpen` is dropped (non-blocking note adopted): the gate is settled only in the Node attended branch, never on Tauri, Android or the runner page, and `updateScheduleState` opens the Node backend on each call (`S/scheduleState.ts:452-457`), so a transient boot failure no longer strands Run now for the page life.
- E1, E3, E4, E5 as r1.
- Guards, corrected (F5): the runner cannot claim a slot whose newest entry is `skipped`/`missed` for that slot (`lookSlot` answers `resolved`, `S/scheduleClaimPort.ts:108-110`); a claim of a newer slot makes `resolveByYou` answer `resolved` (`:228-230`), shown as `runNowSentSettled` (`S/runNowAction.ts:74-77`); `runNow`'s fresh snapshot refuses a changed, resolved or already-done entry before sending (`S/runCommands.ts:961-980`). The `busy` branch (`:237-239`) needs a `claimed` entry for that exact slot after its outcome, which no producer writes; it stays as defensive code and is not a planned guard.

Stage F, Stop for server-held runs (MC-15929, F2).
- Trace. Node pages already learn claimed runs: Settings `refresh()` calls `listRuns()` (`ScheduledRunsSection.svelte:46-60`), which reads each run's ledger entry from the server doc through `readRunState` (`S/runCommands.ts:265-299,1083,1101`); a `claimed` entry is `entry.last` and already renders as `lastRunning(when)` (`S/runCopy.ts:132`; Settings `:281-283`). Cadence today: the 30 s tick (`:27,69`), rescans and DB changes. The Node viewer polls the doc revision every 5 s while visible (`S/scheduleNoticeViewer.ts:20,138-159`); a claim, a settle and a Stop mark are doc writes, so each moves the revision (INHERITED: every successful state PUT bumps `rev`, `server/node/scheduleState.cjs:460-467` read in part). The runner polls the doc every 2 s while it holds a ticket and aborts a run whose `cancels[id]` names its slot and instant (`S/nodeRunnerPoll.ts:18`; abort rule at `:46-52,91-94`, INHERITED from g1-r1 K4). No UI reaches `stopRun` for a server run today: its only caller stops `nativeRunWatch.shownIds` plus `pageRunIdsFor` (`src/lib/Utility/UtilityScreen.svelte:230-261`). `ScheduleRunCard` is a create/edit form with no run list (`ScheduleRunCard.svelte:14-23`), so the Utility surface for MC-15929 is the screen's existing writing line (`UtilityScreen.svelte:923-927`).
- F1 New leaf `S/nodeStateRevision.ts` (no imports): `onNodeStateRevision(cb): () => void`, `noteNodeStateRevision()`. `startNoticeViewer`'s tick calls `noteNodeStateRevision()` on every `changed` answer it acts on (beside `onRevision`), never on `same` or `failed`.
- F2 Settings: on Node pages the section also refreshes on `onNodeStateRevision` (subscribed in `onMount`, removed on destroy). A row whose `entry.last?.state === 'claimed'` shows a Stop button (label `language.utility.stop`, testid `scheduled-run-stop`) when the page is a Node page with the gate open, not read-only, and the latest note is not `not-holder`. Tap: `stopRun(id)` through the section's `run()`; the id goes into a local `stopping` set; the button stays disabled while the row still shows a `claimed` entry for that same slot and instant, and the id leaves the set once a refresh shows another entry. A refusal shows `failureText(result)` and frees the id. Tauri and Android rows never show it (their Stop stays the Utility screen's). No confirm (the Utility screen's Stop has none). No new copy key.
- F3 New `S/nodeHeldRuns.svelte.ts`: `nodeHeldRuns = $state({ shownIds: [] as string[] })`; `followNodeHeldRuns(conversationId | null)`. While a conversation is followed, the page is a Node page with the gate open, visible, and that conversation has `run` items: on follow, on each `onNodeStateRevision` and on becoming visible it calls `readRunState(ids)` for that conversation's run ids and shows the ids whose entry is `claimed`. A generation counter drops an answer that returns after the follow changed; a refused read empties the view. Static imports: `./nodeStateRevision`, `./nodeRunnerGate`, `./scheduleList`, `./runCommands` (type and `readRunState`); the module graph row confirms no `platform.ts`.
- F4 `UtilityScreen.svelte`: `writingIds` also takes `nodeHeldRuns.shownIds`; an effect follows the shown saved conversation as `followNativeRuns` does. The existing Stop calls `stopRun(id)` per id, which B1 routes to the mark.
- Designer's reading of "where it costs little" (MC-15929): F3-F4 cost about 60 source lines and one state GET per doc revision while a Utility conversation with run items is visible; no new timer. If the orchestrator reads the ruling otherwise, F3-F4 drop with T4-35, T4-36, M40, M41; nothing else depends on them.

Stage G, Settings Unpair (MC-14655, F1).
- G1 `S/nodeRunnerTransport.ts`: `runnerUnpair(): Promise<'removed' | 'not-holder' | 'failed'>` = `call('DELETE', RUNNER_PATH)` with the page's own key (the transport's `nodeRequestAuth`, `:66-69`). 200 with `result` `removed` or `absent` → `removed`; 423 → `not-holder`; any other answer or a rejection → `failed`. Server answers traced: `server.cjs:2624-2636` (`checkViewerKey` refuses the runner key with 403), `scheduleRunnerBinding.cjs:303-316,400-433` (423 `schedule-lock` from a non-holder, 500 on lock or write failure, 200 `removed`/`absent`).
- G2 Settings: under the Node reason lines, when the latest note is `paired` (offline included), an outlined button `nodeUnpair` (testid `scheduled-runs-node-unpair`, disabled while busy). Tap: `alertConfirm(nodeUnpairConfirm)`; cancel sends nothing. Confirm: `runnerUnpair()`, then `refresh()`. `removed`: the note now answers `unpaired`, so the section shows the MC-15922 reload line (`nodeUnpairedReload`) and the button is gone; Utility, Hybrid and the list stay until the next load (MC-15922); arming refuses per MC-15924. This page offers no reload control: MC-15922 rules a line that tells the person to reload, and the stale-command path already uses that line. `not-holder`: action error `nodeNotHolder`. `failed`: action error `nodeUnpairFailed`.
- Never the runner key: the runner page never settles the gate (I5), so its note is `no-runner` and no button shows; the server refuses the runner key regardless (existing route test T3-13).

Order: A, B, C1-C2, C3-C6, D, E, F1-F2, G, F3-F4, C8, C7. One coder, one PR.

## Expected files
- New: `S/nodeRunnerGate.ts`, `S/nodeRunnerNote.ts`, `S/nodeStateRevision.ts`, `S/nodeHeldRuns.svelte.ts`; tests `S/tests/nodeRunnerGate.test.ts`, `S/tests/nodeRunnerNote.test.ts`, `S/tests/nodeRunNow.test.ts`, `S/tests/nodeRunStop.test.ts`, `S/tests/nodeHeldRuns.test.ts`, `src/ts/bootstrap.runnerGate.svelte.test.ts`, `src/lib/Utility/tests/openViewLineNode.svelte.test.ts` (coder may fold it into `openViewLine.svelte.test.ts`).
- Delete: `S/nodeDevGate.ts`, `S/nodeDevOverride.ts`, `S/tests/nodeDevOverride.test.ts`.
- Edit source: `src/main.ts`, `src/ts/bootstrap.ts`, `src/ts/storage/nodeStorage.ts`, `src/ts/process/utility/utilityAvailable.ts`, `src/lib/Utility/utilityGate.ts`, `S/runCommands.ts`, `S/scheduleStateNode.ts`, `S/scheduledRunBoot.ts`, `S/nodeRunnerTransport.ts`, `S/runCopy.ts`, `S/runNowAction.ts`, `S/scheduleLedger.ts`, `S/scheduleClaimPort.ts`, `S/scheduleDue.ts`, `S/scheduleNoticeViewer.ts`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `src/lib/Utility/ScheduleRunCard.svelte`, `src/lib/Utility/UtilityScreen.svelte`, `util/checkReleaseDist.mjs`, `server/node/scheduleRunnerBinding.cjs`, `server/node/readme.md`, `src/lang/en.ts` (translator: the 7 locale files per `src/lang/index.ts`).
- Edit tests: r1's list (`scheduleModuleGraph`, `scheduleStateNode`, `scheduleToolHost`, `scheduleClaimNode`, `nodeRunnerBoot`, `runCommands`, `runCommandsRunNow`, `runCopy`, `runNowAction`, `scheduleLedger`, `scheduleDue`, `utilityConversation`, `utilityGate`, `ScheduleRunCard.svelte`, `ScheduledRunsSection.svelte`, `nodeCaps`, `nodeScheduleRunnerBinding`, `nodeScheduleRunnerRoutes`) plus `S/tests/scheduleNoticeViewer.test.ts`.
- Never touch: `src/styles.css`, `.github/workflows/ci.yml`, `.claude/settings.json`, `docs/branding/**`, `src/lib/Others/Legal.svelte`, `server/node/server.cjs`, `server/node/scheduleRunner.cjs`. No static `platform.ts` import in node-run code.

## Invariants and compatibility
- I1-I9 as r0. I10, I11, I14 as r1.
- I12 (corrected) Run now on Node claims nothing and writes only the `by-you` entry, after the stored send, through the existing CAS PUT. Double-send guards: the fresh snapshot before the send refuses a changed, newer or already-done entry; the record answers `resolved` when the runner has moved to a newer slot; a stale `rev` reruns the step on a fresh read (`scheduleStateNode.ts:378-379`).
- I13 (amended) `runNowPort()` answers a Node viewer port only while the gate is open; Tauri, Android and the runner page keep `activeClaimPort()` exactly.
- I15 Stop for a server-held run writes only `cancels[id]` through `markScheduleStop`, which writes only while the ledger entry is `claimed` (`S/scheduleState.ts:542-567`). Offered only on Node pages with the gate open and a note other than `not-holder`.
- I16 B2 never starts a runner before the boot's own start finished, after `stopNodeRunner`, or on a blocked page; a rejected start ends as the boot's does (stopped, blocked `runner-start`, retry reload).
- I17 Unpair goes only through the existing route with the attended page's key, only after a confirm, and is offered only on a `paired` note. The page's gate does not change until the next load (MC-15922).
- I18 The revision signal adds no timer and no request of its own; it only relays the viewer's existing `changed` answers.
- Server: honest-agent, private LAN/VPN; one additive status field; no new route, authorization or refusal. No persisted format change (MC-175, MC-350).

## Acceptance scenarios
- AS1-AS5, AS7-AS9 as r0; AS2 names MC-15924's split (as r1).
- AS6 (rewritten, F2) On a Node page, while the server's runner holds a run: Settings shows that row's "started" line with Stop within one revision poll (about 5 s) of the claim; the Utility screen of that conversation shows "Scheduled reply being written" with Stop. Either Stop writes the mark; the runner aborts within its 2 s poll; the row leaves the running state at the next revision. Tauri and Android rows show no Settings Stop.
- AS7b The runner never starts after `stopNodeRunner` or on a blocked page; a start that rejects on a heartbeat blocks the page with `runner-start` and no unhandled rejection.
- AS10 (amended) Card on a Node page shows the zone line; the rejected-zone and unknown-zone cases show their own lines (D3a); non-Node pages show none.
- AS11 Server zone ahead of the page: a once run already past in the server zone is refused `past`. Server zone behind the page: a once run past on the page clock but future in the server zone is saved.
- AS12 (amended) Settings next and last lines use the server zone; the card's untouched default time and once date follow the server's wall clock, including after a late note answer; an edited field is kept.
- AS13 (as built, MC-15928) Zone not yet known: device zone, `nodeZoneUnknown` line, arming allowed.
- AS14, AS15 as r1.
- AS16 (F1) On a paired Node page, Settings offers Unpair runner; cancel changes nothing; confirm unpairs (supervisor exits with status 4), the section shows the reload line and no Unpair; a create then answers the reload line; after a reload Utility and Hybrid are closed. A non-holder process shows no Unpair; a refused or failed call shows its error and leaves the runner paired.

## Required tests
Every row DESIGNED, NOT DEMONSTRATED. Pre-fix base `e296a13aa`. "Dev-override variant" as r1. Zone rule (F3): no row reads the host's zone. Rows that need the page zone mock `localZone` with `vi.mock('../remindRuntime', async (orig) => ({ ...await orig(), localZone: () => 'UTC' }))` (runCommands imports it from `./remindRuntime`, `S/runCommands.ts:15,62`), and assert in `beforeAll` that `localZone()` answers `UTC` and that the note zones differ from it. `process.env.TZ` is not used: it is process-wide, and whether Node's Date and Intl re-read it inside vitest's worker pool is NOT VERIFIED. Where the base reads the host clock directly (the card's `getHours()`), the reproducer is a pair of rows with two zones whose wall clocks differ at the fixed instant: the base answers both from the one host zone, so at least one row fails on every host.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T4-4a..e | as r0 | as r0 | as r0 | as r0 |
| T4-5 | `stopRun` marks `cancels.r1` on Node | regression reproducer | dev-override variant: `cancels` undefined | `createStateRig` |
| T4-6 | as r0 | compat guard | n/a | as today |
| T4-7 | Runner booted switch-off starts once after switch-on | regression reproducer | base: `createPageScheduledRunner` called 0 times, expected 1 | fake timers, file seams |
| T4-7b | `nodeRunnerBoot.test.ts`: boot with switch on, `runner.start` rejects (page blocked `runner-start`); switch stays on; advance one heartbeat with 204: `createPageScheduledRunner` still called once, `requestRunnerReload('retry')` once | compat guard for B2's guard (base never starts on a beat, so passes before and after) | n/a | fake timers, `runner.start` rejecting |
| T4-7c | Same file: boot switch-off; switch on; next beat's `runner.start` rejects: page `blocked` with `runner-start`, runner stopped, no unhandled rejection | new rule | n/a (base never starts on a beat) | as T4-7 |
| T4-7d | Same file: the boot's state read held (deferred) while the first heartbeat answers 204; release it with switch on and `runner.start` rejecting: reload requested once, runner created once | new rule | n/a | deferred fetch for the state GET |
| T4-8 | as r1, plus: two overlapping reads, the earlier answering last, leave the later zone in the cache; a rejected zone sets `zoneRejected` and a null zone | new rule | n/a | transport seam |
| T4-9 | as r1 | new rule | n/a | `createStateRig` plus status stub |
| T4-10..18 | as r0 (T4-12 also: route carries `holder`; T4-18 counts the r2 keys) | as r0 | as r0 | as r0 |
| T4-19 | as r1; plus: a transient `openNodeBackend` failure at boot does not keep `runNow` at `not-ready` | new rule (gate-closed and Tauri rows compat guard) | n/a | `createStateRig` |
| T4-20 | as r1 | new rule (pin rewrite) | base: `isRunNowOutcome` false | unit |
| T4-21 (F5) | `nodeRunNow.test.ts`: (a) a runner-owner state-file port records `skipped runner-plugin-model` with `recordOutcome` over the real Node state fixture; a viewer lists it, eligibility ok, `runNow` sends once and records by-you. (b) A later runner `claim` for that slot answers `resolved`. (c) Inside `send` the runner port claims the run's next slot (its `now` at that slot): `runNow` answers `sent:true, reason:'not-recorded', code:'resolved'`, and `runNowOutcome` is the `runNowSentSettled` note | (a), (c) new rule; (b) compat guard (the skipped entry already answers `resolved` on base) | n/a | `createStateRig`, real ports, entries by the producers (MC-329) |
| T4-22 | as r1 | new rule plus compat guard | n/a | harness, note stub |
| T4-23 | `runCommands.test.ts`: `localZone` mocked `UTC`, `now` fixed 2026-06-01T12:00Z, cache empty, default zone deps: note zone `Pacific/Kiritimati`, once 2026-06-01 20:00 answers `past`; note zone `Pacific/Pago_Pago`, once 2026-06-01 05:00 saves | regression reproducer | dev-override variant on base with the same mock: the Kiritimati row saves (validated in mocked `UTC`), the Pago Pago row answers `past`; host-independent | `createStateRig`, status stub |
| T4-24 | `listRuns` on Node, same mock and `now`: daily 09:00, note `Asia/Seoul`: `nextAt` = 2026-06-02T00:00Z | regression reproducer | dev-override variant on base: 2026-06-02T09:00Z; host-independent | as T4-23 |
| T4-25 | as r1 | new rule plus compat guard | n/a | unit, fixed locale |
| T4-26 | `ScheduleRunCard.svelte.test.ts`, `Date.now` fixed 2026-06-01T12:00Z: (a) note `Asia/Kathmandu`: default time 18:45; (b) note `America/St_Johns`: default 10:30; (c) zone line text per D3a for known, unknown and rejected zones; non-Node none; (d) the stub answers after mount: an untouched time and once date move to the server values, a time the test typed first stays; (e) an edit never moves | (a)+(b) regression reproducer as a pair; (c)-(e) new rule | base: (a) and (b) answer the same host wall time (base `getHours()`), so at least one fails on every host | harness, note stub, mocked `localZone` |
| T4-27 (E6) | `scheduleDue.test.ts`: `wallFieldsAt` at the two instants of the 2026 US fall-back repeat hour in `America/New_York` (both 01:30, different instants); in `Asia/Kathmandu` (+05:45) minutes; in `Pacific/Kiritimati` an instant whose wall date is the next calendar day | new rule | n/a | unit |
| T4-28 | as r1 (MC-15928 as built), with `localZone` mocked | new rule | n/a | note stub |
| T4-29 | `nodeRunnerBoot.test.ts` transport rows: `runnerUnpair` sends `DELETE /api/schedule/runner` with the page auth; 200 `removed`/`absent` → `removed`; 423 → `not-holder`; 403, 500, malformed body, rejection → `failed` | new rule | n/a (function absent) | fetch seam |
| T4-30 | `nodeScheduleRunnerRoutes.test.ts` T3-13 unchanged: runner key 403, viewer unpairs, caps false | compat guard (passes before and after) | n/a | real server child process |
| T4-31 | `ScheduledRunsSection.svelte.test.ts`: Unpair shows for `paired` (also offline); hidden for `not-holder`, `unpaired`, `unknown`, `no-runner`, Tauri; cancel: zero DELETEs; confirm text is `nodeUnpairConfirm`; confirm: one DELETE, then the reload line and no button; `not-holder` answer shows `nodeNotHolder`; `failed` shows `nodeUnpairFailed` | new rule | n/a | harness, note and transport stubs |
| T4-32 | `ScheduledRunsSection.svelte.test.ts`: a Node row whose `last` is `claimed` shows `scheduled-run-stop`; tap calls `stopRun` once and the button stays disabled across a refresh that still shows that claim; a refresh showing another entry frees it; a `done` row has none; `not-holder` hides it; gate closed hides it; Tauri claimed row has none | new rule; Tauri row compat guard | n/a | harness, `stopRun` spy |
| T4-33 | `nodeRunStop.test.ts`: a runner-owner port claims a slot over the real Node state fixture; the viewer's `listRuns` shows it `claimed`; `stopRun` writes `cancels[id] = { slot, slotAt }`; `startRunnerPoll` with that ticket held aborts it `cancelled` | regression reproducer for the mark; end-to-end MC-329 | dev-override variant: `cancels` undefined, no abort | `createStateRig`, real claim port and poll |
| T4-34 | `scheduleNoticeViewer.test.ts`: a `changed` poll calls `noteNodeStateRevision` once; `same` and `failed` never; Settings on a Node page refreshes (`listRuns` called again) on the signal | new rule | n/a | viewer deps, harness |
| T4-35 | `nodeHeldRuns.test.ts`: followed `c1` with runs r1 (c1) and r2 (c2), both `claimed`: shown `[r1]`; after a revision with r1 settled: `[]`; gate closed, hidden page or a conversation without run items: no read; an answer after the follow changed is dropped; a refused read empties | new rule | n/a | `readRunState` seam or `createStateRig` |
| T4-36 | `openViewLineNode.svelte.test.ts`: Node page with `nodeHeldRuns.shownIds = ['r1']` for the shown conversation shows `utility-scheduled-writing`; its Stop calls `stopRun('r1')` | new rule | n/a | Utility screen harness |

Native evidence is the PC live rows; mocked results above do not prove the supervisor or Chrome path.

PC live rows (CDP only, synthetic data, own port, save and profile under `%TEMP%\nodes4b\pc\`, production build of the branch, runner by `node server/node/scheduleRunner.cjs`):
- L1-L4, L7 as r0. L8-L10 as r1.
- L5 (rewritten) Arm a run with a slow reply 2-3 min ahead; when it starts, Settings shows its row with Stop within about 5 s; click Stop (CDP click on `scheduled-run-stop`): the runner aborts it, the row leaves the running state. Repeat with the Utility screen's Stop on the conversation's writing line.
- L6 (rewritten) Click `scheduled-runs-node-unpair` (CDP) and confirm: the supervisor exits with status 4; the un-reloaded page shows the reload line and no Unpair; create answers the reload line; reload: Utility, Hybrid and arming closed.

## Mutants to kill (scratch copies only)
| Mutant | Must fail |
|---|---|
| M1-M18, M16b as r0; M14b, M19-M30 as r1 | as r0/r1 |
| M19 default deps zone ignores the cache | T4-23, T4-24 (host-independent under the `localZone` mock) |
| M22 card default time from the page clock | T4-26 (a)+(b) |
| M26 `runNowPort` null on a Node viewer | T4-19, T4-21 |
| M31 B2 guard drops `!runnerStopped`/blocked check | T4-7b |
| M32 B2 without its catch | T4-7c (state not `blocked`; vitest also reports the unhandled rejection) |
| M33 B2 ignores `switchWatch` | T4-7d (reload requested twice) |
| M34 note cache applies answers in arrival order | T4-8 overlap row |
| M35 rejected zone shown with `nodeZoneUnknown` | T4-26 (c), T4-8 |
| M36 untouched card default does not follow a late answer, or an edited one does | T4-26 (d) |
| M37 Settings Stop on any page with a `claimed` row (Tauri) | T4-32 |
| M38 Settings Stop shown on `not-holder` | T4-32 |
| M39 `stopping` cleared before the claim leaves | T4-32 |
| M40 `nodeHeldRuns` shows ids of another conversation | T4-35 |
| M41 `nodeHeldRuns` reads while the gate is closed | T4-35 |
| M42 viewer signals on `same` | T4-34 |
| M43 Settings ignores the revision signal | T4-34 |
| M44 Unpair without the confirm | T4-31 cancel row |
| M45 Unpair offered on `not-holder` or `unpaired` | T4-31 |
| M46 `runnerUnpair` reads 423 as `removed` | T4-29, T4-31 |
| M47 `runnerUnpair` uses another method or path | T4-29 |

## Risks and trade-offs
- R1-R5 as r0. R8-R11 as r1, with R8 corrected: a runner claim of a newer slot between the snapshot and the record yields `resolved` and the `runNowSentSettled` note, not "sent, not marked".
- R6 (amended) The cache is per page life, refreshed by reads (sequence-guarded). Validation of `once` uses the page clock (`deps.now()`) with the server zone; a page clock that disagrees with the server's (caps carry `serverClockOffset`) can still misjudge `past`/`too-soon` by the skew. Not in MC-15927's wording; not corrected here.
- R12 Each doc revision now also costs one state GET per open Settings section and per visible Utility conversation with run items, plus Settings' note read. LAN only; no new timer. Revisions follow claims, settles, notices and commands, not a clock.
- R13 A claim left by a runner that died shows as running with Stop until a runner boots and converts it; Stop then writes a mark that changes nothing (the offline line explains the state).
- R14 Size well above D0's 120-220 (see estimate).

## Finding dispositions (Gate 1 r1)
| Finding | Disposition and change | Section |
|---|---|---|
| F1 Settings Unpair missing (MC-14655) | ADDRESSED: Stage G (transport, button on `paired`, confirm, after-state = reload line, no reload control), AS16, T4-29..31, M44-M47, L6 rewritten, readme (f), keys | Stage G, AS16, tests, mutants |
| F2 no Stop surface for server-held runs | ADDRESSED per MC-15929: Stage F (Settings Stop from the listed `claimed` entry; Utility writing line via `nodeHeldRuns`; revision signal for cadence; Stop → `stopRun` → B1 mark). AS6 and L5 rewritten to that UI | Stage F, AS6, L5, T4-32..36, M37-M43 |
| F3 zone tests depend on host | ADDRESSED: `localZone` mock with a `beforeAll` check; T4-23/T4-24 reproducers under the mock on base; card reproducer as a two-zone pair; TZ pinning not used (reason given) | Required tests preamble, T4-23, T4-24, T4-26 |
| F4 B2 after stop, rejected start | ADDRESSED: `switchWatch`, post-await `runnerStopped`/blocked checks, boot-style catch; T4-7b..d; M31-M33; I16 | B2, I16, tests, mutants |
| F5 T4-21 `busy` row unreachable; wrong guard | ADDRESSED: T4-21 (c) uses the reachable newer-slot claim (`resolved`, `runNowSentSettled`); (b) marked compat guard; I12, R8, K5 name `resolved` and the snapshot checks | E guards, I12, R8, K5, T4-21 |
| E1 r0 not in repo | ADDRESSED: r0 is now `Agents/stages/2455/PLAN-S4b-r0.md`; header points there | Header |
| E2 QZ still shown open | ADDRESSED: QZ built per MC-15928 everywhere (C8, AS13, T4-28); status line now reflects QL and QR only | Summary, AS13 |
| E3 L2, N1 dispositions | ADDRESSED: MC-13334 re-check lines; extension of the acceptance raised as QL | Requirements, Open items |
| E4 D3(b) rewrite rule | ADDRESSED: untouched time and once date follow a late answer; edits never; T4-26 (d) | D3 |
| E5 zone-line copy for rejected/unknown | ADDRESSED: three-way line choice; `nodeZoneUnknown` reworded generic; `nodeZoneUnsupported` for a rejected zone (QR) | D3a, C8, Open items |
| E6 T4-27 DST gap | ADDRESSED: fall-back overlap, 45-minute zone, next-day case | T4-27 |
| Non-blocking: drop `viewerStateOpen` | ADOPTED: gate check alone (E2) | Stage E |
| Non-blocking: note cache ordering | ADOPTED: sequence guard (C3), T4-8, M34 | C3 |
| Non-blocking: clock skew line | ADOPTED as a line in R6; not corrected | R6 |
| Simpler path: drop `viewerStateOpen` | ADOPTED (same as above) | Stage E |
| Simpler path: pass zone explicitly instead of a cache | NOT ADOPTED: the card default and Settings formatting also need the zone outside the commands, so a cache or an equal shared value remains; with the sequence guard the ordering concern is gone, and threading a zone through `createRun`, `editRun` and `listRuns` would touch every existing call and test | D1, C3 |

## Premises
- P1-P19 as r1 (P19 no longer load-bearing: E2 reads the gate at call time and no viewer flag remains).
- P20 Node pages list claimed runs: `listRuns` → `readRunState` reads each run's ledger entry from the doc; a `claimed` entry is `entry.last`, rendered by `lastLine` as `lastRunning` (`S/runCommands.ts:265-299,1083-1101`, `S/runCopy.ts:125-134`, `ScheduledRunsSection.svelte:27,46-78,281-283`). REOPENED.
- P21 The Node viewer polls the doc revision every 5 s while visible and acts on `changed` only (`S/scheduleNoticeViewer.ts:20,116-174`; `pollNodeState`, `S/scheduleStateNode.ts:163-185`). REOPENED. That every claim, settle and mark moves `rev`: INHERITED (`scheduleState.cjs:460-467` read for the CAS and `nextRev`; the write path past `:478` not reopened).
- P22 The runner reads the doc every 2 s while a ticket is held and aborts a marked run: interval REOPENED (`S/nodeRunnerPoll.ts:18,101`); abort rule INHERITED from g1-r1 K4 (`:46-52,91-94`).
- P23 `markScheduleStop` writes only while `claimed`, refuses Tauri and a closed command gate (`S/scheduleState.ts:540-567`). REOPENED. On Node, `stopRun`'s `revoke` passes without a call when the native sync state is `dormant`/`unavailable` (`S/scheduleRevoke.ts:186-198`); that a Node page reads `unavailable` is INHERITED (the base's seam-opened Stop test passes through it, `scheduleClaimNode.test.ts:309-315`).
- P24 Utility's Stop covers only native and page-own ids; `ScheduleRunCard` has no run list (`UtilityScreen.svelte:230-261,923-927`, `ScheduleRunCard.svelte:14-23`); `followNativeRuns` pattern (`S/scheduleNativeRunWatch.svelte.ts:197-213`). REOPENED.
- P25 Unpair route and answers (`server.cjs:2545-2561,2624-2636`; `scheduleRunnerBinding.cjs:303-316,400-433`; `scheduleState.cjs:416-427`); transport `call` supports DELETE with the page key (`S/nodeRunnerTransport.ts:62-106`); readme unpair and exit status 4 (`server/node/readme.md:41,58-59,62`). REOPENED.
- P26 B2 facts: `startScheduledRunsIfOn` re-checks `started` after its own snapshot and resets it on a rejection (`S/scheduledRunBoot.ts:123-153`); `stopNodeRunner` sets `runnerStopped` first and clears timers (`:281-291`); the boot's first beat runs beside its start, and the boot catches, stops and blocks (`:409-427`). REOPENED. vitest failing a run on an unhandled rejection: INHERITED (default `dangerouslyIgnoreUnhandledErrors` off), not reopened; M32 is killed by the state assertion regardless.
- P27 `localZone()` is `Intl.DateTimeFormat().resolvedOptions().timeZone` (`S/remindRuntime.ts:19-21`), imported by `runCommands` from `./remindRuntime` (`S/runCommands.ts:15,61-63`); the card's defaults use host `Date` getters (`ScheduleRunCard.svelte:33-50`). REOPENED. Host zone `Asia/Seoul` and no `TZ` in vitest or CI config: INHERITED from g1-r1 (executed there).
- P28 `resolveByYouInStateFile` check order and `lookSlot`'s `resolved` (`S/scheduleClaimPort.ts:95-123,205-251`); `runNowOutcome` maps `resolved` to `runNowSentSettled` (`S/runNowAction.ts:70-78`); `runNow`'s snapshot checks (`S/runCommands.ts:942-997`). REOPENED.
- P29 `language.utility.stop` exists (`src/lang/en.ts:6482,6506`). REOPENED.

## Size estimate
Server 3-6 source / 30-50 test. Page about 560-680 source (r1 390-480; Stage F about 110: hub 15, viewer 3, Settings Stop and signal 30, `nodeHeldRuns` 55, Utility 7; Stage G about 55: transport 15, Settings 40; B2 guard 12; note sequence and rejected zone 12; card touch rule 10; minus 3 for the viewer flag). Locale: 12 keys (r1's 8 plus `nodeUnpair`, `nodeUnpairConfirm`, `nodeUnpairFailed`, `nodeZoneUnsupported`) x 8 files, about 110 lines. Readme 30-40. Tests about 950-1200 new or rewritten, about 270 deleted. Files: 24 source, 7 locales, 1 doc, about 27 test files.

## Changed contracts and failure scenarios
- K1-K4, K6, K7 as r1.
- K5 (corrected) Run now authority path on Node: failure = a slot marked without a stored message, marked although the runner moved on, or offered where the write is refused after the send. Guards: the unchanged `runNow` order, the snapshot's `changed`/`resolved`/`already-done` refusals before the send, `resolved` on the record after a newer claim, CAS `rev`, the gate check at call time, the not-holder hide. T4-19, T4-21, T4-22, M25-M30.
- K8 Unpair from a page (existing route, new caller): failure = an unpair without a confirm, from a surface that is not a paired Node page, or a refusal read as success (the page says unpaired while the runner still runs). T4-29..31, M44-M47.
- K9 Stop for server-held runs: failure = Stop offered where it cannot reach the runner (Tauri, not-holder, gate closed), a second mark from a double tap, or a Utility Stop for another conversation's run. T4-32..36, M37-M43.
- K10 Runner start lifecycle (MC-15925): failure = a runner started after `stopNodeRunner` or on a blocked page (Stop marks and switch-off no longer watched), or an unhandled rejected start. T4-7..7d, M11, M31-M33.

## Open items
- QL resolved: amendment to MC-15926 (Accept, name in PR).
- QR resolved: amendment to MC-15928 (device zone plus `nodeZoneUnsupported` line, arming allowed).
- O1 Coder confirms P4 and that `S/tests/runCommands.test.ts` holds the Node command rows for T4-9 and T4-23.
- O2 Copy is proposed; final wording through the Opus ui-copy review (unavailability and destructive strings) before the translator runs. Proposed r2 strings: `nodeUnpair` "Unpair runner"; `nodeUnpairConfirm` "Unpair the server's schedule runner? Scheduled runs stop and the runner program on the server quits. After a reload, this server's pages hide Utility and Hybrid until a runner is paired again on the server. Schedules, conversations and replies already written are kept."; `nodeUnpairFailed` "Couldn't unpair the schedule runner. Try again."; `nodeZoneUnknown(zone)` "The server's time zone isn't known yet. Times here use this device's time zone (${zone})."; `nodeZoneUnsupported(zone, local)` "This device can't use the server's time zone (${zone}). Times here use this device's time zone (${local})." The claim "replies already written are kept" is INHERITED from MC-14655 ("waiting replies stay importable").
- O3 Stage F3-F4 rests on the designer's reading of MC-15929's "where it costs little" (Stage F); the orchestrator may drop it as stated there.

Artifacts: this file only (edited in place under `%TEMP%\nodes4b\`; r0 and the repository copy untouched).
