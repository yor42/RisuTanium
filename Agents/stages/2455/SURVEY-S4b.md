STATUS: COMPLETE (read-only; nothing executed; worktree nodes4b at origin/main e296a13aa)

# Survey S4b (#2455): opening the Node command gate

Scope: `C:\Projects\RisuAI\.claude\worktrees\nodes4b`. Source read with Read/Grep only. Paths below are relative to that worktree. `S/` = `src/ts/process/utility/schedules/`.

## Summary (read first)

1. REFUTED / not as the brief assumes: the page gate has THREE separate predicates, not one. `nodeCommandsOpen()` (commands) is only one. Utility visibility on a Node page has TWO more: `utilityAvailable()` (dev override only) and `utilityVisible(mode)` in `src/lib/Utility/utilityGate.ts:12`, which has NO Node branch at all (desktop or Android only). So opening Utility/Hybrid for Node needs a new clause in `utilityVisible` (and everything that calls it), even with `nodeCommandsOpen()` replaced. Even the dev override does not make `utilityVisible` true on Node.
2. REFUTED: there is no server-side gate. `nodeCommandsOpen` does not appear anywhere in `server/` (grep, 0 hits). The server accepts schedule-state writes regardless of runner pairing; the closed gate is page-side only.
3. `/api/caps` carries only `scheduleRunner: <boolean paired>`. Liveness and zone are NOT in caps; they are in `GET /api/schedule/runner` (`heartbeatAgeMs`, `zone`), which the page's key can already call. `heartbeatAgeMs`/`zone` are in-memory on the lock holder and null after a server restart until the next beat.
4. FF-conv (#2571 / PR #2664 `6a2a593be`, `179e7cfec`) is merged in this base. The "peer parks the page" behaviour is now partially replaced by a merge (see Q7).
5. `Agents/mc/autonomy.md` does not exist (Glob of `Agents/mc/*` found d0design, nodes3b2, nodes4a1, nodes4ad, oauth2625 and others). MC-14240..14284 are not in a separate file; I did not locate them (TODO(evidence): grep Maintainer-Context.md for MC-14240).

## Q1. nodeCommandsOpen / setNodeCommandsOpenForTests

Definitions (all page-side; none in `server/node/*.cjs`):
- `S/scheduleStateNode.ts:66` `setNodeCommandsOpenForTests(open: boolean | null)` sets module `commandsOpenOverride` (`:55`); `:71-76` `resetNodeScheduleForTests` clears it.
- `S/scheduleStateNode.ts:83` `nodeCommandsOpen(): boolean { return commandsOpenOverride ?? nodeDevGateOn() }`.
- Dev gate state: `S/nodeDevGate.ts:12-31` (`on`, `nodeDevGateOn()`, `loadNodeDevGate()` reads `import.meta.env.VITE_RISU_NODE_SCHEDULE_OVERRIDE === '1'` then dynamic-imports `./nodeDevOverride`). `main.ts:26,60` calls `void loadNodeDevGate()` at start.

Production call sites of `nodeCommandsOpen`:
- `S/scheduleStateNode.ts:310`, inside `openNodeBackend(purpose)`: `if (purpose === 'command') { await loadNodeDevGate(); if (!nodeCommandsOpen()) return 'unsupported' }`. `openNodeBackend('command')` callers: `S/scheduleState.ts:296`, `:324`, `:560` (patch/arm/Stop commands: arm, switch, caps, Stop). `'run'`/`'clear'` purposes skip the gate (`scheduleState.ts:453`, `scheduleStateNode.ts:404,494`, `scheduledRunBoot.ts:212,314`).
- `S/scheduleToolHost.ts:17` `scheduleToolHost()` (async; true only for Node kind + store2 + `nodeCommandsOpen()`); consumed by `src/lib/Utility/ScheduleRunCard.svelte:9,88` (tool authority controls; `toolHost === false` shows `:306`).

Related but separate predicates that also read the dev gate:
- `S/runCommands.ts:149-161` `runsSupported()`: Tauri kind true; otherwise `await loadNodeDevGate(); return nodeDevGateOn() && store2`. NOTE it reads `nodeDevGateOn()` directly, NOT `nodeCommandsOpen()`, so replacing only `nodeCommandsOpen()` leaves this closed. Callers: `runCommands.ts:720,905`; `src/lib/Utility/UtilityScreen.svelte:222` (`runsAvailable`; Schedule entry shown at `:263,:943`).
- `src/ts/process/utility/utilityAvailable.ts:10-12`: `(isDesktopTransport() || isAndroidTransport() || (onNodeServer() && nodeDevGateOn())) && store2`. Callers: `utilityConversation.svelte.ts:616 (re-export), 1523, 2707, 2753`; `iris/irisImport.ts:61`; `assistants/builtinIrisReconcile.ts:39`.
- `src/lib/Utility/utilityGate.ts:12-14` `utilityVisible(mode)`: `store2 && (desktop || android)`. No Node clause. Callers (UI surfaces): App.svelte:75, ChatShell.svelte:1166, PlusSheet.svelte:328, ManagerCover.svelte:12, GridCatalog.svelte:918, AdvancedSettings.svelte:13, HomeModeSwitcher.svelte:27, HomeShell.svelte:51, homeDrawerItems.ts:50, hybridEntry.ts:36, utilityGate.ts:22 (`utilityScreenMounts`), desktopShell/trayMenu.svelte.ts:44, trayNavigation.ts:98, manager/managerOpen.ts:43,62.
- Schedule arming surface: the Settings page `src/lib/Setting/Pages/ScheduledRunsSection.svelte:83` `offApp` = read reason `'unsupported'` (read-only Settings list).

Test-only callers of `setNodeCommandsOpenForTests`: see Q8.

Page-side vs server: all of the above page-side. Server-side counterparts that exist: caps field `scheduleRunner` (server.cjs:2466), runner/outbox routes (Q3), `runnerWriteGuard`.

## Q2. Caps / heartbeat

Producer (server): `server/node/server.cjs:2461-2467` `GET /api/caps` sends `{checkOnly, retire, pieces, listPrefix, privateProxy, libraryProxy:1, scheduleState:1, scheduleLock:1, scheduleRunner: runnerBinding.scheduleRunnerPaired(), scheduleOutbox:1, ...(workspace:1), ...exportJobs.caps(), now}`.
- `scheduleRunner` is a boolean: `scheduleRunnerBinding.cjs:218-225` `readBinding().state === 'ok'`; false on absent/unreadable/IO error (never throws). It says "bound", not "alive": no liveness, no zone.
- Status route: `server.cjs:2596-2612` `GET /api/schedule/runner` -> `{paired, isMe, heartbeatAgeMs, zone, outboxFull}` (`scheduleRunnerBinding.cjs:384-395` `status()`: heartbeatAgeMs = ms since in-memory `lastBeat`, null until first beat; `zone` = last heartbeat zone). A 500 `schedule-runner-io` when the binding cannot be inspected. In-memory only: after a server restart both are null until the runner beats; and per the lease only the holder's memory has them (TODO(evidence): behaviour on a non-holder process was not traced).
- Heartbeat: `POST /api/schedule/runner/heartbeat` (server.cjs:2613; runner key only; body `{zone}`; zone pattern `^[A-Za-z0-9_+\-/]+$`, <= 64; 204; 400 `schedule-runner-zone`; 403 `replaced`). Page side: `S/nodeRunnerTransport.ts:128 runnerHeartbeat(zone)`, called by `S/scheduledRunBoot.ts:410`; zone from `Intl.DateTimeFormat().resolvedOptions().timeZone` (`scheduledRunBoot.ts:261`).

Consumers (page): 
- Caps: `S/scheduleStateNode.ts:25,314-326` reads only `scheduleState === 1` (`capsState` 'open'/'unsupported'); `S/nodeRunnerTransport.ts:45-60` `outboxCapable()` reads only `scheduleOutbox === 1`. NO page code reads `caps.scheduleRunner` (grep `scheduleRunner` in `src/` non-test: 0 hits for the caps field; only `scheduleRunnerStatus` module names).
- Status: `nodeRunnerTransport.ts:25,113-125 runnerGet()` -> `{isMe, outboxFull, zone, heartbeatAgeMs}`; its consumers are the runner page boot only (not traced for UI use).
- Existing page-side `ScheduleRunnerStatus = 'no-host'|'waiting-for-host'|'running'|'gave-up'` (`S/scheduleRunEvents.ts:19`, `scheduleRunnerStatus.ts`) is the page's OWN runner (Tauri boot), not the server-paired runner.

## Q3. Pairing, supervisor, Docker, dev override

Routes (server.cjs): `POST /api/schedule/runner/enrol` (:2618; public JSON, loopback-only check `isLoopbackSocket`, own limiter `scheduleEnrolLimiter` :838); `DELETE /api/schedule/runner` (:2624; `checkViewerKey`, i.e. any known non-runner key = "unpair"); `GET /api/schedule/runner` (:2596); heartbeat (:2613). Outbox: `POST/GET /api/schedule/outbox`, body and consume routes (:2638-2662).
Persistence: `server/node/scheduleRunnerBinding.cjs`: binding `save/__schedule-runner.json` `{v:1,keyHash,pairedAt}` (`:15,352`), code `save/__schedule-runner-code` and request `save/__schedule-runner-code.request` (`:16-17`), known keys `save/__known_public_key_hashes.json` via `knownKeys.cjs`. Created at `server.cjs:390-409` (`createRunnerBinding`, `runnerBinding.start()`; poll `RISU_SCHEDULE_RUNNER_POLL_MS` default 10000). Enrol/unpair write known keys before the binding.
Supervisor (S4a-1): `server/node/scheduleRunner.cjs` (55,863 bytes), started by the operator: `node server/node/scheduleRunner.cjs` (readme.md:43-64). Page side of the runner: `S/runnerPage.ts` (`window.__risuRunner`, enrol fetch at :237, marker `#risu-runner`).
Docker (S4a-D): `Dockerfile` target `runner` (`:58`, `ENTRYPOINT tini`, `CMD node server/node/runnerContainer.cjs` :69-70); `server/node/runnerContainer.cjs`; `docker-compose.runner.yml`; `.github/workflows/docker-check.yml`; default `docker-compose.yml` unchanged.
Dev override: env `VITE_RISU_NODE_SCHEDULE_OVERRIDE=1` at build time AND localStorage key `risu-dev-node-schedules === '1'` at run time. Defined only in `S/nodeDevOverride.ts:10-19` (imports nothing); loaded through the dynamic import in `S/nodeDevGate.ts:22-23` inside the `import.meta.env` branch, so a build without the variable folds it away. Exclusion proof: `util/checkReleaseDist.mjs:20` `OVERRIDE_MARKERS = ['risu-dev-node-schedules','nodeDevOverride.ts']` fails a scanned build holding them; tests `S/tests/nodeDevOverride.test.ts` (key-holder walk at :255-272), `S/tests/scheduleModuleGraph.test.ts:78`.
S4b obligation: the dev override must stay out of production and `checkReleaseDist` must still pass; if S4b deletes `nodeDevGate`, the 3 markers and the S4a soak path go with it (decision for the plan, not made here).

## Q4. Reason lines today

Keys under `language.scheduledRuns` in `src/lang/en.ts` (block starts :5086):
- `runnerWaiting` :5092 "Scheduled runs will start once the app has finished starting." and `runnerGaveUp` :5093 "Scheduled runs couldn't start. Restart the app to try again." Rendered via `runCopy.ts:229 runnerStatusText` in `ScheduledRunsSection.svelte:219-220` (testid `scheduled-runs-runner-status`), driven by the page's own runner status (Tauri), not the paired server runner.
- `offAppNote` :5144 "Scheduled runs only work in the app." Rendered `ScheduledRunsSection.svelte:212-213` when `offApp` (read reason `'unsupported'`, which is what a Node page gets today while the gate is closed or the server lacks caps).
- `failUnsupported` :5237 "This page can't change scheduled run settings." Used by `runCopy.ts:32` (failure word for result `unsupported`).
- Utility/Hybrid hidden on Node: NO copy; `utilityVisible` just returns false, nothing is rendered.
- No keys exist for: no paired runner, runner offline, non-holder, or time zone ("Times use the server's time zone (X)"): grep of en.ts for `pair`, `zone`/`Zone` found only unrelated `madeIn(zone)` lines :5020-5021 and unrelated studio strings; "time zone" lines in `scheduledRuns`: not found.
- All 7 locales (cn, de, es, ja, ko, vi, zh-Hant) carry runnerWaiting/runnerGaveUp/failUnsupported (grep). A new en.ts key needs all 7 plus localeParity (AGENTS.md MC-058).
- MC-14542 names "S4b non-holder reason lines" as the deferred part (Maintainer-Context.md:58491).

## Q5. C7 (`${NAME}` and pairing)

Implementation: server only. `server/node/server.cjs:1661-1697` `applySecretRefs`: `isResolvableName` returns false when `runnerWriteGuard.callerRole(req) !== 'other'` (runner key, or a key that cannot be classified because the binding is unreadable); so the RUNNER's requests never resolve `${NAME}`. Role from `runnerBinding.isRunnerKey(keyHash)` (`runnerWriteGuard.cjs:58-64`). Pages other than the runner keep resolving. So "narrowing" is per caller key: the runner page's own requests are refused; unpairing removes the binding so the key is no longer the runner (and its hash is removed from known keys by `unpair`, `scheduleRunnerBinding.cjs:400-433`). S3a-1 handoff: `Agents/stages/2452/STAGE_HANDOFF-S3a2.md:13`.
Pre-pairing copy: only the supervisor console line (`server/node/readme.md:58`, item 5: "Pairing this browser as the schedule runner. Scheduled runs skip any connection that uses a `${NAME}` key from the server's environment: give those connections a key of their own. To unpair this runner, send `DELETE /api/schedule/runner` ..."). Page copy: NONE found (en.ts `pair` grep: no schedule hits). The generic env-ref note is `en.ts:1313 apiKeyEnvRefNote`. D0 §9/§10 line 481: "Pages say what pairing does to `${NAME}` keys before pairing completes (S4b copy)". Pairing is initiated by the supervisor, not by a page UI, so "before pairing completes" has no page surface today; the readme/console line is the only pre-pairing text. Open product question below.

## Q6. Operator docs today

`server/node/readme.md` (94 lines; the section "Schedule runner pairing" :32-41, "Schedule runner supervisor" :43-64, "Docker runner" :65-122).
- Pairing: files, manual unpair (:41), supervisor pairing (:58-60), unpair stops supervisor (status 4).
- Outbox: only :39 `__schedule-outbox/` "at most 256 records and 64 MiB. They stay out of backups." Nothing on unreadable records, on the manual path (stop server, move/delete the named files under `save/__schedule-outbox/`), or that unreadable ones hold cap slots until an upgrade (D0 §9 S4b obligation, line 603; §3 unreadable-records line 368). Not found: grep `outbox` in readme returns :39 only.
- Time zone: `RISU_RUNNER_TZ` (:53) only; nothing about the page showing "Times use the server's time zone (X)". No docs on non-holder.
- Docker: compose `docker-compose.runner.yml`, seccomp profile, sandbox exit 3, private save folder, limits.
- Wiki: `docs/wiki/Utility-Mode.md` (2 hits for runner/Node/schedule terms, not read in detail; TODO(evidence)), `docs/wiki/Changes-from-upstream.md` (12 hits, not read).

## Q7. MC-13334, #2235 L1-L4, N1; park behaviour now

Rule text. MC-13334 (Maintainer-Context.md:55071-55077): "#2235 merged with limits L1-L4 and one open item N1. Does that count as resolved for MC-13206 (no added storage writers until #2235 is resolved)?" Selected "Resolved for investigation, re-check at implementation": design/spike may proceed; "any actual second store2 writer is re-checked against L1-L4 and N1 at its own Gate 1." Open: "L1-L4 and N1 are not declared fixed or accepted." Limits text from `Agents/stages/2235/STAGE_HANDOFF.md:31-36`:
- L1: other Utility forms (hooks, scripts, MCP server editor, workspace manager, library) do not register drafts.
- L2: a tool call already handed to its client completes its write; an approval answer and an "Always" grant given after the park are still recorded (device stores outside the save loop).
- L3: a run that started before the park still makes its main request and may store an automatic compaction as a held write; a Compact now already running likewise. Such held writes are lost on Reload.
- N1: a consent a client asks while it starts or signs in (module stdio admission, HTTP OAuth) is not re-gated.
- L4: the `.bin` rescue still leaves out Utility/Hybrid conversations and task presets; the export's own leave-out confirm names them (MC-13102).
(Note: the S4b D0 row says "L1 and L4" for readiness; D0 L-l says "refuse Utility starts and keep held writes only until they reload (MC-13334, #2235 L3)".)

Park code. `src/ts/storage/store2/saveLoop.ts`: `descendsStop()` :1053-1056 treats a peer commit as fast-forwardable only when `context.fastForward !== undefined`, the judged reason is `peer-commit`, `descends === true` and the epoch is not the agreed one; `parkOf()` :1058 builds the park (reason, descends, epoch, ...); `isSaveLoopParked()` :715. Fast-forward decision engine: `src/ts/storage/store2/fastForward/` (`prepare.ts`, `delta.ts` park reasons e.g. `both-changed`, `in-use`, `body-dirty`, `unsaved-view`, `resident-id`, `not-append`; result type `{kind:'park', reason}` index.ts:66). Utility conversations: `fastForward/conversationMerge.ts:16-30`: a conversation the peer changed/added/removed and this page did not change is TAKEN; both changed into the same content taken; one-deleted/other-changed -> change wins; "Every other case parks"; a change to a conversation a reply is running in "waits" and retries when idle; with no conversation seam every peer change parks. Page effect of a park on Utility: `utilityConversation.svelte.ts:803-813` `utilityCannotSave()` -> `'parked'` makes sends refuse `page-parked` ("a parked page is told to reload", `cannotSaveText`), `compactUtilityNow` refuses `'page-parked'` (:2738-2743).
Facts about a permanent runner peer + automatic imports on an attended Utility/Hybrid page (observation from the code above; not executed):
- The scheduled-reply import is an ordinary attended conversation write by one page (D0 line 383). A second attended page that has NOT changed that conversation takes it (conversationMerge) instead of parking, since FF-conv (#2571) is merged here (`179e7cfec`, PR #2664 `6a2a593be`, #2687 `5b1f623ba`). It still parks when this page also changed the same conversation to different content, when the peer commit does not descend, or for other record classes (`delta.ts` reasons). It waits (not parks) while a reply runs in that conversation.
- The runner page is itself a store2 reader that parks on the attended import (D0 line 68: "the attended import parks the runner, covered by the idle reload").
- Whether a runner peer plus periodic imports produces `both-changed` parks on an attended page mid-send was NOT traced or tested (TODO(evidence): an attended page typing into the same conversation the runner replies into; observation needed: two real pages plus a runner import on one conversation).
- L4 residual: `.bin` rescue on a parked Node page still omits Utility/Hybrid conversations (stage 2260 INVESTIGATION N-13).

## Q8. Tests that pin the closed gate (would need changing)

- `S/tests/scheduleStateNode.test.ts:273-292` describe "T2-C the command gate in production" (`:275 expect(nodeCommandsOpen()).toBe(false)`; `:284` seam-opened test); seam uses at :246, :292, :785, :797, :805, :814 (these set true; unaffected unless production rule changes the defaults).
- `S/tests/nodeDevOverride.test.ts:117-166`: asserts `nodeCommandsOpen()` false/true by dev key; `:118,:121,:142,:154,:180` `utilityAvailable()`; `:162-166` seam null restores the production rule; `:255-272` the single key-holder walk; `:216,224` source-text pins.
- `S/tests/scheduleToolHost.test.ts:65` "is false while the command gate is closed, as it is in production"; seam at :40 (true) and :66 (null).
- `S/tests/scheduleClaimNode.test.ts:224,311`, `scheduleStateNodeServer.test.ts:208` use the seam to open (would keep working if the seam stays).
- `src/ts/process/utility/tests/utilityConversation.test.ts:379-392`: `utilityAvailable()` true/true/false/false/false matrix (Node row false without override).
- `S/tests/scheduleModuleGraph.test.ts:78`: `dynamicImports('nodeDevGate.ts')` equals `['./nodeDevOverride']`.
- `S/tests/runCommands.test.ts` (8 hits for gate/unsupported terms), `ScheduledRunsSection.svelte.test.ts` (3), `HomeModeSwitcher.svelte.test.ts:300-322` (utilityVisible toggle matrix), `trayNavigation.svelte.test.ts:104-114`: not read; they exercise the `unsupported` / `utilityVisible` matrix. Tests that mock `utilityAvailable` to true (irisImport, builtinIris, binExport...) are unaffected.
- `util/checkReleaseDist.mjs` marker scan and its tests (path not listed here; TODO(evidence)) if the override is removed.
- Not searched: Playwright/CDP live rows, server-side nodeServerFixture tests (none reference `nodeCommandsOpen` since the server has none).

## Q9. Rough size (my estimate; D0 row says 120-220 source lines / 200-300 test lines)

- Server: 0-60 lines. Caps already carry `scheduleRunner`. Needed only if the page must know liveness/zone without a second call (add to caps or reuse GET `/api/schedule/runner`). No server gate exists to replace. `server.cjs`, `scheduleRunnerBinding.cjs`.
- Page: ~120-220 lines across `scheduleStateNode.ts` (replace the rule; read `scheduleRunner` from caps with the page-life memo `capsState` extended; refresh question), `runCommands.ts runsSupported`, `utilityAvailable.ts`, `utilityGate.ts` (new Node clause), `scheduleToolHost.ts`, `scheduledRunBoot.ts`/status reads, `ScheduledRunsSection.svelte` (reason lines, time zone line), `UtilityScreen`/`ScheduleRunCard` as needed; possibly removing `nodeDevGate/nodeDevOverride` and the `checkReleaseDist` markers.
- Locale: ~4-8 new en.ts keys under `scheduledRuns` (no runner paired, runner offline, non-holder, "Times use the server's time zone (X)", `${NAME}` effect) times 7 locales = ~30-60 lines.
- Docs: `server/node/readme.md` ~15-30 lines (unreadable outbox records manual path under `save/__schedule-outbox/`, time zone, gate rule); wiki `Utility-Mode.md` optional.
- Tests: ~200-300 lines: T4-4 plus rewrites of the Q8 files; PC live row (S4b scope).
- Files touched roughly 12-18 source/test files, 7 locales, 1-2 docs.

## Open product questions observed (no recommendations)

1. Gate predicate: "caps report a paired runner" (MC-14217) means a bound runner, not a live one; caps do not report liveness. Runner paired but dead: open, or show an offline line? (reason lines "runner offline" appear in the brief; D0 line 174 only requires the zone.)
2. Which surface counts as the "gate": commands only, or Utility/Hybrid visibility (`utilityVisible`, which today has no Node branch)? MC-14217 says Utility and Hybrid show on Node pages of a paired-runner server.
3. When the gate flips (runner unpaired, server restarted): what happens to a Utility screen already open and to armed schedules (D0 §9 S3a "what armed schedules show after unpairing" T3-13)? Caps are read once per page life (`capsState`).
4. C7 copy: where can a page say what pairing does to `${NAME}` keys "before pairing completes" when pairing is started by an operator command (supervisor) and not by a page?
5. Non-holder reason lines (MC-14542 follow-up): a server process not holding the schedule lock; the caps/route behaviour for it was not traced.
6. Fate of the dev override and its release-dist markers after the gate opens.
7. Time zone line source: `GET /api/schedule/runner` `zone` (null until first heartbeat) or a new caps field.

## Scratch artifacts
None besides this file.
