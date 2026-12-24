STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# PLAN S4b (#2455): open the Node gate on a paired runner

Base: worktree `C:\Projects\RisuAI\.claude\worktrees\nodes4b`, origin/main `e296a13aa` (untracked: `Agents/mc/nodes4b.md`, `Agents/stages/2455/`). Paths below: `S/` = `src/ts/process/utility/schedules/`. Tier 2, `opus-reviewer` (security boundary: the gate; release scan; one server status field). Read-only planning; nothing executed.

## Summary
1. One gate holder, `S/nodeRunnerGate.ts` (no imports), is settled once per page life from `nodeCaps().scheduleRunner === true` in the Node branch of `bootstrap.ts`, before the store2 boot can set page mode `store2`. The runner page never settles it (stays as soaked).
2. All four surfaces read it: `utilityAvailable`, `utilityVisible` (gets the missing Node clause by delegating to one shared predicate), `runsSupported`, `nodeCommandsOpen` (so `scheduleToolHost` and every command). The dev override, its markers and its tests go (MC-15923).
3. Two latent defects the opened gate makes reachable are fixed: Stop on a Node page skips the server Stop mark (`stopRun` keys on `runsSupported`), and a runner booted with the switch off never starts (S3a-2/S4a-1 limitation).
4. Settings "Scheduled runs" gets Node reason lines from one status read of `GET /api/schedule/runner`: no runner, unpaired since load (reload), not the lock holder, runner offline (heartbeat over 120 s or none), time zone, `${NAME}` note; a Node switch confirm.
5. Server: one field, `holder`, in the runner status. No server gate (none exists; MC-15922 fail-safe is a page pre-check).
6. Open: Q1 which commands refuse after unpairing; Q2 include the runner switch fix; Q3 L1/L3/L4 acceptance on Node; Q4-Q6 scope items.

## Requirements and scope
- MC-14217 (product): Utility and Hybrid show on Node pages of a server whose `/api/caps` reports a paired runner; closed on every other Node server. MC-14540 (scope cut): S4b replaces `nodeCommandsOpen()` (T4-4).
- MC-15920: gate follows pairing, not liveness; Settings shows an offline line when the runner has not checked in recently; arming stays allowed.
- MC-15921: `${NAME}` effect told in console (exists, `server/node/readme.md:58`), readme, and a Settings line on a paired server.
- MC-15922: caps read once per page life; Utility, Hybrid and arming follow pairing at next load; a command to a no-longer-paired server fails safely with a reload line.
- MC-15923: remove `nodeDevGate`/`nodeDevOverride`, the release-dist markers and their tests.
- D0 §9 S4b obligations: MC-13334 re-check (L1, L4, L-l with FF-conv); readme names the manual path for `unreadable` outbox records; "Times use the server's time zone (X)"; C7. MC-14542 deferred "S4b non-holder reason lines" (scope cut, background; planned here as permitted).
- Out of scope: Run now on Node (Settings offers it only when `runner !== 'no-host'`, `ScheduledRunsSection.svelte:121`; Node viewers are `no-host`, `S/scheduledRunBoot.ts:209`), plugin models on the runner (MC-14956), page-vs-server zone math (Q5), wiki pages.

## Approach and stages
Stage A, gate (page):
- A1 New `S/nodeRunnerGate.ts`, no value or dynamic imports: `nodeRunnerGateOpen(): boolean` (test override ?? settled value, default false); `loadNodeRunnerGate(read: () => Promise<{ scheduleRunner: boolean }>): Promise<void>` memoized, first settle wins, a rejecting reader settles closed, never rejects; `setNodeRunnerGateForTests(open | null)`, `resetNodeRunnerGateForTests()`.
- A2 `src/ts/storage/nodeStorage.ts` `NodeCaps` (`:470-477`, `NO_CAPS` `:486`, `readNodeCaps` `:497-524`): add `scheduleRunner: boolean` = `fields.scheduleRunner === true`.
- A3 `src/ts/bootstrap.ts` Node branch (`:307-310`): after `await getAppStore()` and before `runStore2Boot()`, `if (!isRunnerPage()) await loadNodeRunnerGate(async () => (await import('./storage/nodeStorage')).nodeCaps())`. Invariant: the gate is settled before `bootDispatch.ts:457` can set `store2`, so every reader that also requires store2 reads the settled value synchronously, and Svelte surfaces that follow `pageStorageModeStore` recompute after it.
- A4 One shared predicate: in `src/ts/process/utility/utilityAvailable.ts` add `utilityAllowedIn(mode)` = `mode.kind === 'store2' && (desktop || android || (onNodeServer() && nodeRunnerGateOpen()))`; `utilityAvailable()` = `utilityAllowedIn(getPageStorageMode())`; `src/lib/Utility/utilityGate.ts:12-14` `utilityVisible(mode)` returns `utilityAllowedIn(mode)`. Keep the `__NODE__` read (no `platform.ts`).
- A5 `S/runCommands.ts:149-161` `runsSupported`: Tauri true; else `nodeRunnerGateOpen() && store2`. Drop `loadNodeDevGate`.
- A6 `S/scheduleStateNode.ts:83-85` `nodeCommandsOpen()` = `commandsOpenOverride ?? nodeRunnerGateOpen()`; drop `loadNodeDevGate` at `:309`. Keep `setNodeCommandsOpenForTests` (narrow command seam, many existing users). `S/scheduleToolHost.ts` unchanged (reads `nodeCommandsOpen`).
- A7 Delete `S/nodeDevGate.ts`, `S/nodeDevOverride.ts`; `src/main.ts:26,60` drop import and call; `util/checkReleaseDist.mjs:9,17-20,74` drop `OVERRIDE_MARKERS` and its comments.

Stage B, defects the open gate exposes:
- B1 `S/runCommands.ts:903-910` `stopRun`: call `markScheduleStop(id)` when the page store kind is not `tauri` (replaces `!runsSupported()`); Tauri unchanged (no seal refusal added). Fix comment.
- B2 Q2: `S/scheduledRunBoot.ts:409-416` runner `beat()`: after a non-`replaced` heartbeat, when no runner has started this page life (`started === null`), `await startScheduledRunsIfOn()` (one state read per 30 s while the switch is off; switch-off is already honoured at claim, `S/scheduleClaimPort.ts:268-269`).

Stage C, unpaired-since-load fail-safe and status read:
- C1 Server `server/node/scheduleRunnerBinding.cjs:384-395` `status()`: paired answers also `holder: lease.isHolder()`; unpaired keeps its shape (add `holder: false`). Route `server.cjs:2596-2612` unchanged.
- C2 `S/nodeRunnerTransport.ts:25,113-125` `RunnerStatus` gains `paired: boolean` (`body.paired === true`) and `holder: boolean` (`body.holder !== false`: only an explicit `false` reads as not holding, so an answer without the field never shows the not-holder line).
- C3 New `S/nodeRunnerNote.ts`: `readNodeRunnerNote(): Promise<NodeRunnerNote>` with kinds `not-node` (store kind not node) | `no-runner` (gate closed) | `unknown` (status read failed) | `unpaired` (gate open, `paired:false`) | `not-holder` | `paired {offline, zone}`. `offline` = `heartbeatAgeMs === null || heartbeatAgeMs > RUNNER_OFFLINE_MS`, `RUNNER_OFFLINE_MS = 120_000` (four `RUNNER_HEARTBEAT_MS` periods, `S/scheduledRunBoot.ts:252`; a supervisor hang is declared at 180 s, readme `:61`). Precedence: unpaired > not-holder > offline. Dynamic-imports the transport and `appStore`.
- C4 `S/runCommands.ts`: `RunFailureReason` (`:82-86`) gains `'unpaired'`; helper `nodeUnpairedNow()` returns true only for an answered `unpaired` note (a failed read proceeds to the write, whose own failure handling applies). Called at the start of the commands Q1 settles (recommended: `createRun`, `editRun`, `setRunPaused(false)`, `setScheduleSwitch(true)`); refusal is `fail('unpaired')` with no write.
- C5 `S/runCopy.ts:17-42` `FAILURE_TEXT.unpaired`; pure `nodeRunnerLines(note): { key, text, tone }[]` for the section.
- C6 `src/lib/Setting/Pages/ScheduledRunsSection.svelte`: on mount and every `TICK_MS` refresh read the note on Node pages; `offApp` (`:83,:212-213`) shows `nodeNoRunner` instead of `offAppNote` when the note is `no-runner`; under the switch (`:215-221`) render the lines (testids `scheduled-runs-node-unpaired|not-holder|offline|zone|key-ref`); `onSwitch` (`:182`) uses `switchConfirmNode` on Node pages.
- C7 Docs `server/node/readme.md`: "Schedule runner pairing" gains (a) the gate rule (Utility, Hybrid and schedule arming appear on pages loaded while a runner is paired; a pairing change shows at the next page load), (b) the `${NAME}` effect and that unpairing ends it, (c) outbox `unreadable` records hold cap slots until an upgrade: stop the server, then move or delete the named files under `save/__schedule-outbox/` (D0 §9 S4b obligation), (d) the Settings time zone line follows `RISU_RUNNER_TZ`/`TZ` (`:53`).
- C8 `en.ts` keys under `scheduledRuns` (proposed English; ui-copy review; translator adds 7 locales, MC-058; `localeParity`):
  - `nodeNoRunner`: "This server has no schedule runner. Set one up on the server, then reload this page."
  - `nodeUnpairedReload`: "This server no longer has a schedule runner. Reload the page." (Settings line and `FAILURE_TEXT.unpaired`)
  - `nodeRunnerOffline`: "The server's schedule runner hasn't checked in recently. Runs wait until it's back."
  - `nodeNotHolder`: "Another server process is handling scheduled runs for this save folder. Changes here can't be saved until it stops."
  - `nodeTimeZone(zone)`: `` `Times use the server's time zone (${zone}).` ``
  - `nodeKeyRefNote`: "Scheduled runs skip connections that use a ${NAME} key from the server's environment. Give those connections a key of their own." (double-quoted literal, as `apiKeyEnvRefNote` `en.ts:1313`)
  - `switchConfirmNode`: "Turn on scheduled runs? The server will send messages with your API keys at their set times, even when this page is closed."
  The offline and not-holder lines state unavailability, so the copy review is an Opus reviewer (ui-copy.md, step 4).

Order: A then B (B1 needs A5), C1-C2, C3-C6, C8, C7. One coder, one PR.

## Expected files
Write list for the coder (exact):
- New: `S/nodeRunnerGate.ts`, `S/nodeRunnerNote.ts`, `S/tests/nodeRunnerGate.test.ts`, `S/tests/nodeRunnerNote.test.ts`, `src/ts/bootstrap.runnerGate.svelte.test.ts`.
- Delete: `S/nodeDevGate.ts`, `S/nodeDevOverride.ts`, `S/tests/nodeDevOverride.test.ts`.
- Edit source: `src/main.ts`, `src/ts/bootstrap.ts`, `src/ts/storage/nodeStorage.ts`, `src/ts/process/utility/utilityAvailable.ts`, `src/lib/Utility/utilityGate.ts`, `S/runCommands.ts`, `S/scheduleStateNode.ts`, `S/scheduledRunBoot.ts`, `S/nodeRunnerTransport.ts`, `S/runCopy.ts`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte`, `util/checkReleaseDist.mjs`, `server/node/scheduleRunnerBinding.cjs`, `server/node/readme.md`, `src/lang/en.ts` (translator: `src/lang/{cn,de,es,ja,ko,vi,zh-Hant}.ts`, exact filenames per `src/lang/index.ts`).
- Edit tests: `S/tests/scheduleModuleGraph.test.ts`, `S/tests/scheduleStateNode.test.ts`, `S/tests/scheduleToolHost.test.ts`, `S/tests/scheduleClaimNode.test.ts`, `S/tests/nodeRunnerBoot.test.ts`, `S/tests/runCommands*.test.ts` (the file holding the Node command rows), `S/tests/runCopy.test.ts`, `src/ts/process/utility/tests/utilityConversation.test.ts`, `src/lib/Utility/tests/utilityGate.test.ts`, `src/lib/Setting/Pages/ScheduledRunsSection.svelte.test.ts`, `src/ts/storage/tests/nodeCaps.test.ts`, `src/ts/storage/tests/nodeScheduleRunnerBinding.test.ts`, `src/ts/storage/tests/nodeScheduleRunnerRoutes.test.ts`.
- Never touch: `src/styles.css`, `.github/workflows/ci.yml`, `.claude/settings.json`, `docs/branding/**`, `src/lib/Others/Legal.svelte`. No static `platform.ts` import in node-run code (`scheduleModuleGraph.test.ts:239-241` must stay green).

## Invariants and compatibility
- I1 One source: every Node gate reader calls `nodeRunnerGateOpen()`; no reader reads caps itself for the gate.
- I2 Once per page life: the first settle wins; a later caps answer never reopens or closes it (MC-15922).
- I3 Fail closed: caps unreadable, `scheduleRunner` absent, `1`, `"true"` or false all mean closed; an old server stays closed.
- I4 Ordering: settled before page mode can become `store2` (A3).
- I5 The runner page never opens the attended gate; its run path stays as S4a soaked it (it used no override, `Agents/stages/2605/STAGE_HANDOFF.md:82`).
- I6 Desktop and Android behaviour unchanged (compat guards).
- I7 No dev-override key or module in any build; `check:dist` keeps the measure and fault markers.
- I8 Plugin-added providers are never refused by anything here (MC-14640); the gate looks only at pairing.
- I9 No persisted format change: caps and runner status are transient responses; `holder` is additive JSON in a route answer; MC-350/MC-175 unaffected; `.bin` untouched.
- Server: honest-agent, private LAN/VPN; no new authorization, no new refusals.

## Acceptance scenarios
- AS1 Node page loaded with a paired runner: Utility, Hybrid, Schedule entry, arming, tool card all open; loaded without: all closed, Settings shows `nodeNoRunner`.
- AS2 Pairing changes after load: the page does not change; an arming command answers `unpaired` with the reload line and writes nothing; Settings shows the reload line at its next refresh.
- AS3 Paired runner silent over 120 s or no heartbeat since server start: offline line; arming still works.
- AS4 Paired server: time zone line when a zone is known, `${NAME}` line.
- AS5 Page on a process not holding the schedule lock: not-holder line, no offline line.
- AS6 Stop on a Node page writes the Stop mark the runner honours.
- AS7 A runner booted with the switch off starts within one heartbeat after the switch turns on.
- AS8 A production build holds no override marker; the release check script no longer lists them.
- AS9 Desktop and Android: unchanged.

## Required tests
Every row DESIGNED, NOT DEMONSTRATED. Pre-fix base `e296a13aa`. "Dev-override variant": a scratch copy of the test that opens the base gate the base's way (`vi.stubEnv('VITE_RISU_NODE_SCHEDULE_OVERRIDE','1')`, the `risu-dev-node-schedules` key, `__NODE__`), as `nodeDevOverride.test.ts:113-124` does; the committed form uses `setNodeRunnerGateForTests(true)`.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T4-4a | `nodeRunnerGate.test.ts`: closed before settle; `scheduleRunner:true` opens; `false`, `1`, `"true"`, absent, rejecting reader stay closed; second settle ignored; seam wins and `null` restores | new rule | n/a (module absent) | unit, reader stubs |
| T4-4b | Same file: on a Node store2 page the four surfaces (`utilityAvailable`, `utilityVisible`, `runsSupported`, `nodeCommandsOpen`/`scheduleToolHost`) are all true with the gate open and all false closed; non-store2 false; no `__NODE__` false | new rule | n/a | `__NODE__`, `setPageStorageMode`, appStore kind mock |
| T4-4c | `utilityGate.test.ts` new rows: Node store2 visible only with the gate open | regression reproducer | Dev-override variant on base: `utilityAvailable()` true but `utilityVisible(store2)` false (no Node clause, `utilityGate.ts:12-14`) | as file today plus `__NODE__` |
| T4-4d | `bootstrap.runnerGate.svelte.test.ts` (harness modelled on `bootstrap.liveGate.svelte.test.ts`): at the moment the store2 boot runs, `nodeRunnerGateOpen()` already equals the caps answer; on a runner page (`#risu-runner`) it stays closed with caps `true` | new rule | n/a | mocked `nodeCaps`, registered store2 boot spy |
| T4-4e | `nodeCaps.test.ts`: `scheduleRunner` true only for JSON `true`; failed read false | new rule | base has no field: assertion fails on `undefined` (type-level, not a defect) | `setNodeCapsSourceForTests` |
| T4-5 | `scheduleClaimNode.test.ts:309-315` rewritten: with the real gate open, `stopRun('r1')` marks `cancels.r1` | regression reproducer | Dev-override variant on base: `runsSupported()` true so `stopRun` skips `markScheduleStop`; `cancels` undefined | `nodeServerFixture` as file today |
| T4-6 | `scheduleClaimNode.test.ts:298-307` and `scheduleStateNode.test.ts:273-292` rewritten: gate closed means commands `unsupported`, zero requests, zero caps calls; Stop ok-without-effect | rewrite of closed-gate pin (compat guard: passes before and after with the seam replaced) | n/a | as today |
| T4-7 | `nodeRunnerBoot.test.ts`: runner boots with switch off, then the fixture turns it on; after one heartbeat interval the runner is started once; a second beat does not start a second | regression reproducer | Base: runner never starts (`startScheduledRunsIfOn` called only at `scheduledRunBoot.ts:419`); expected `createPageScheduledRunner` call count 0 vs 1 | fake timers, runner seams as file today |
| T4-8 | `nodeRunnerNote.test.ts`: precedence and boundaries: `heartbeatAgeMs` 120000 not offline, 120001 offline, null offline; `holder:false` hides offline and zone; `paired:false` with gate open is `unpaired`; gate closed is `no-runner` without a status request; failed read `unknown` | new rule | n/a | transport seam |
| T4-9 | `runCommands` Node rows: an `unpaired` answer makes `createRun`, `editRun`, resume and switch-on answer `unpaired` with zero state PUTs; a failed status read proceeds; removals per Q1 | new rule | n/a | `nodeServerFixture` plus status stub |
| T4-10 | `runCopy.test.ts`: `failureText({reason:'unpaired'})` is `nodeUnpairedReload`; `nodeRunnerLines` maps each kind; `nodeTimeZone` interpolates the zone | new rule | n/a | unit |
| T4-11 | `ScheduledRunsSection.svelte.test.ts`: Node gate closed shows `nodeNoRunner`, not `offAppNote`; gate open shows the note lines by testid; Node switch-on confirm text is `switchConfirmNode`; Tauri rows unchanged | new rule plus compat guard (Tauri rows pass before and after) | n/a | existing harness, note stub |
| T4-12 | Server `nodeScheduleRunnerBinding.test.ts`: `status()` `holder` true on the holder, false on a contender and when unpaired; `nodeScheduleRunnerRoutes.test.ts`: the route carries it | new rule | n/a | real lease and binding over the fixture fs (MC-329) |
| T4-13 | `scheduleModuleGraph.test.ts:72,76-79` rewritten: `nodeRunnerGate.ts` has no value or dynamic imports; `scheduleStateNode.ts` value imports name `./nodeRunnerGate`; NODE_RUN rows stay | rewrite of pin (compat guard) | n/a | source walk |
| T4-14 | `utilityConversation.test.ts:379-392` matrix: Node row true with the gate open, false closed | rewrite of closed-gate pin | n/a | as file |
| T4-15 | `scheduleToolHost.test.ts:65-66` rewritten: false while the real gate is closed, true when open | rewrite of closed-gate pin | n/a | as file |
| T4-16 | Desktop/Android rows across `utilityGate`, `HomeModeSwitcher*`, `trayNavigation`, `runCommandsNative`, `runCommandsStateFile` | compat guard (passes before and after) | n/a | existing |
| T4-17 | `checkReleaseDist`: a scratch dist holding `risu-dev-node-schedules` now passes; measure and fault markers still fail (existing `moduleFaultFlag.test.ts` etc.) | diagnostic (removal is intended) | n/a | scratch dir under %TEMP% |
| T4-18 | `localeParity` and `pluralCounts` over the 7 new keys | compat guard | n/a | existing |

Native evidence is the PC live row below; mocked results above do not prove the supervisor or Chrome path.

PC live row (CDP only, synthetic data, own port, save and profile under `%TEMP%\nodes4b\pc\`, production build of the branch; runner by `node server/node/scheduleRunner.cjs` or the `runner` image):
- L1 unpaired: no Utility/Hybrid, `nodeNoRunner`; `pnpm check:dist` on the build passes and a search of `dist` finds no `risu-dev-node-schedules`.
- L2 pair, reload: Utility, Hybrid, switch, zone line equal to `RISU_RUNNER_TZ`, `${NAME}` line.
- L3 runner booted with the switch off; turn it on: runner starts within ~30 s; arm a run 2-3 min ahead from the Utility card; it fires and imports.
- L4 stop the supervisor: offline line within about 150 s, arming still allowed; restart clears it.
- L5 Stop a live run from the attended page: the runner aborts it.
- L6 `DELETE /api/schedule/runner` (Runtime.evaluate with the page's own auth): supervisor exits 4; un-reloaded page: create answers the reload line, Settings shows it; reload: closed.
- L7 observation for Q3: two attended pages plus a runner import into one conversation while one page is mid-send; record park, merge or wait and any held write.

## Mutants to kill (scratch copies only)
| Mutant | Must fail |
|---|---|
| M1 settle on truthy `scheduleRunner` (`1`/`"true"` opens) | T4-4a |
| M2 later settle overrides the first | T4-4a |
| M3 rejecting reader leaves the memo pending or opens | T4-4a |
| M4 `utilityVisible` without the Node clause | T4-4c |
| M5 Node clause ignores the gate | T4-4b, T4-4c |
| M6 `runsSupported` drops the store2 check on Node | T4-4b |
| M7 `nodeCommandsOpen` returns true unconditionally | T4-4b, T4-6 |
| M8 bootstrap settles after `runStore2Boot` | T4-4d |
| M9 `isRunnerPage` check removed | T4-4d |
| M10 `stopRun` back to `!runsSupported()` | T4-5 |
| M11 beat never calls `startScheduledRunsIfOn` / calls it when started | T4-7 |
| M12 `>=` for `>` at 120000, or null read as online | T4-8 |
| M13 offline shown when `holder:false` | T4-8 |
| M14 pre-check skipped in `createRun` | T4-9 |
| M15 failed status read refuses | T4-9 |
| M16 `status()` `holder` always true | T4-12 |
| M16b page reads `holder` as `=== true` | T4-8 |
| M17 `offAppNote` kept on Node gate-closed | T4-11 |
| M18 desktop confirm text on Node | T4-11 |

## Risks and trade-offs
- R1 First real Node UI exposure: the override never opened `utilityVisible` (survey Q1), so Utility/Hybrid UI on Node is first exercised here; L2-L5 cover the main paths only.
- R2 One extra caps GET before the store2 boot (LAN; memoized `nodeCaps` serves later readers). Premise P4: auth is usable after `forageStorage.Init()`; on failure the gate stays closed (fail-closed, visible as `nodeNoRunner`).
- R3 Offline flashes up to one heartbeat (30 s) after a server restart (`heartbeatAgeMs` null until the first beat, `scheduleRunnerBinding.cjs:392`). Accepted: null also covers the important "runner never started" case.
- R4 Pre-check race: an unpair between the status read and the write lets one arm land; honest-agent, harmless (nothing fires it).
- R5 Not-holder line also shows during a takeover wait (up to the stale period, `scheduleLease.cjs:18`) after a crash restart; copy is neutral about cause.
- R6 Page zone vs server zone: validation (`runCommands.ts:503`) and "next" lines use the page zone while the runner fires in the server zone (MC-14219); only the line is shipped (Q5).
- R7 Size above D0's 120-220 because of B1, B2, C1-C4 (see estimate).

## Premises
- P1 Caps `scheduleRunner` = binding state ok (`server.cjs:2466`, `scheduleRunnerBinding.cjs:218-225`). REOPENED.
- P2 No page code reads `caps.scheduleRunner` today; gate readers `nodeCommandsOpen`, `runsSupported`, `utilityAvailable`, `utilityVisible` as listed (`scheduleStateNode.ts:83`, `runCommands.ts:149-161`, `utilityAvailable.ts:10-12`, `utilityGate.ts:12-14`). REOPENED.
- P3 Store2 mode is set only at `bootDispatch.ts:457` via `runStore2Boot` (`bootstrap.ts:310`). REOPENED (grep of non-test `setPageStorageMode`).
- P4 `nodeServerAuthHeader` resolves after `forageStorage.Init()`. NOT VERIFIED; coder confirms.
- P5 `stopRun` skips the mark when `runsSupported()` (`runCommands.ts:905-909`); existing T2-C test passes only because the seam opens `nodeCommandsOpen` but not `runsSupported`. REOPENED.
- P6 Runner starts only at boot (`scheduledRunBoot.ts:419`); claim honours switch-off (`scheduleClaimPort.ts:268`). REOPENED.
- P7 Status route answers any signed-in key with `paired`, `heartbeatAgeMs`, `zone` (`server.cjs:2596-2612`, `scheduleRunnerBinding.cjs:384-395`); `lease.isHolder()` is in-memory (`scheduleLease.cjs:453-462`). REOPENED.
- P8 Node viewers are `no-host` (`scheduledRunBoot.ts:209`), so the page runner status line and Run now stay off. REOPENED.
- P9 MC-13334 re-check: `utilityCannotSave` refuses sends on a parked page (`utilityConversation.svelte.ts:803-814`); FF-conv takes a peer change to an unchanged conversation, parks only on both-changed or other classes, waits while a reply runs (`fastForward/conversationMerge.ts:16-30`); the import's usage goes on the conversation record (`addUsageTo`, `utilityConversation.svelte.ts:928-941`), so an import touches only that conversation. REOPENED. Hence: an attended page now parks on an import only when it also changed that conversation or another record class moved. L1 (drafts outside the composer), L3 (held writes lost on Reload) and L4 (`.bin` rescue omits Utility/Hybrid, its confirm names them, MC-13102) are unchanged and become reachable on paired Node servers; their frequency under real imports is the L7 live observation, not proven by source. INHERITED (L text): `Agents/stages/2235/STAGE_HANDOFF.md:31-36`.
- P10 The runner's run path needs no `utilityAvailable` (S4a soak ran without the override on the runner). INHERITED FROM `Agents/stages/2605/STAGE_HANDOFF.md:82`.
- P11 Survey facts on test pins (Q8) and locale presence. INHERITED FROM SIZING.

## Size estimate
Server 3-6 source / 30-50 test. Page 260-330 source (gate 40, note 60, runCommands 40, Settings 50, copy 25, bootstrap/caps/utility/boot/transport 45; minus 56 deleted override lines). Locale 7 keys x 8 files, about 60 lines. Docs readme 20-30. Tests 400-550 new or rewritten, about 270 deleted (`nodeDevOverride.test.ts`). Files: 13 source, 7 locales, 1 doc, about 17 test files.

## Changed contracts and failure scenarios
- K1 Node gate (security boundary, MC-14217): failure = a Node page with no paired runner offers arming (misleading arms) or Utility; or a paired one hides it. Guarded by I1-I4, T4-4a..e, M1-M9.
- K2 Release scan (MC-15923): failure = an override path survives in source; guarded by deletion plus `scheduleModuleGraph` rows and L1 dist search.
- K3 Runner status answer (additive `holder`): failure = page reads a missing field as holder; C2 reads only an explicit `false` as not holding (T4-8 row: an answer without `holder` is not `not-holder`; mutant M16b `=== true` must fail it).
- K4 Stop delivery on Node: failure = Stop not reaching the runner (T4-5).

## Open items
- Q1 (error behaviour, Kind: product ruling) Which commands refuse after unpairing? A: arming or enabling ones only (create, edit, resume, switch on); removals, pause, switch off, Stop, limits and disarm proceed (Recommended: removals only reduce what runs; refusing delete would strand schedules after reload closes the list). B: every command. C: Not in this ticket, build later.
- Q2 (scope, Kind: product ruling) Runner reacts to the switch turning on (B2): Include in this PR (Recommended; the opened gate otherwise lets a page arm runs a switch-off runner never fires) / Not in this ticket, build later / Never.
- Q3 (MC-13334, Kind: product ruling) Accept L1, L3, L4 as known limitations of Utility on paired Node servers, named in the PR body (Recommended) / fix first / Not in this ticket.
- Q4 (scope, Kind: scope cut) Time zone line also on the Utility schedule card: Not in this ticket, build later (Recommended) / include.
- Q5 (scope, Kind: scope cut) Page-zone validation and "next" lines on Node (R6): Not in this ticket, build later (Recommended, follow-up issue) / include / never.
- Q6 (scope, Kind: scope cut) Run now on Node pages (incl. `runner-plugin-model` in `RUN_NOW_SKIP_REASONS`, S3a-2 handoff): Not in this ticket, build later (Recommended) / include.
- O1 Coder confirms P4 and the exact test file holding Node command rows for T4-9 (location survey not needed beyond `S/tests/runCommands*.test.ts`).
- O2 Copy text is proposed; final wording through ui-copy review before the translator runs.

Artifacts: this file only.
