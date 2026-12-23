STATUS: PLAN READY

# S4a-1 implementation plan r3 (#2605, runner supervisor), against design r4

Designer `nodes4a1-design-3`, 2026-12-23. Base `origin/main` `1a581ccc3`, worktree `nodes4a1`. Design: `Agents/stages/2454/PLAN-S3b-S4a.md` r4 ("D"), section S4a-1 (D:62-99), Invariants 1-2 (D:165-166), Acceptance A1-A7 (D:177), T4a-1..13 (D:187-205), Mutants (D:258-272). Rulings: MC-15520, MC-15521 (`Agents/mc/nodes4a1.md`, both `Kind: product ruling`). This plan replaces r2 (`%TEMP%\nodes4a1\PLAN-S4a1-r2.md`) and answers Gate 1 r1 (`%TEMP%\nodes4a1\g1-r1.md`, [REJECT], one substantive finding). Like r2, it cites D by section and keeps r1's (`%TEMP%\nodes4a1\PLAN-S4a1.md`) sections "Supervisor seams", "Native procedure" and "Readme outline" by reference where it says "as r1"; everything else is restated here.

## Summary

- Build D in one PR with two sequential fresh Sonnet coder dispatches. **Stage A**: lease SIGHUP, override gate, dist markers, a one-field runner-page signal (F-10) and the readme stop paragraph. **Stage B**: the supervisor `server/node/scheduleRunner.cjs`, its tests, the readme section and the ignore entries. About 490-580 production lines and 720-880 test lines.
- MC-15520: the supervisor enrols only a page that is waiting for a code. A page reporting `unpaired`, or a page whose key the server no longer knows after this run paired, stops Chromium, prints one line and exits 4. **r3 (G1-S1): the line is chosen by the page's `reason`, not by run history**: `replaced` (or a post-pairing `incorrect` probe) gives "start the supervisor again"; reason `''` (key known but not bound) gives "use a new, empty profile".
- MC-15521: a counted restart and the backoff index both reset only after 10 min of continuous `running`; the 11th counted restart exits 1 (step 7). The readme's systemd advice now keeps a give-up down (`RestartPreventExitStatus=1 2 4`) and states the cost (G1-E2).
- F-10 (r3, G1-E1): `awaitingCode` is cleared at one place, the top of `startBoot`, so "true only while the auth check waits for an enrol" holds structurally. T4a-15 gains an `install({ keySource: false })` rig.
- Other r3 edits: Chromium fd 2 is `'ignore'` (G1-E3); one log line when the served app lacks `awaitingCode` (G1-E4); the readme unpair sentence (G1-E5); `profile-in-save` compares real paths, case-folded on win32/darwin (adopted non-blocking item).
- One reproducer, T4a-9 (red at base, run in scratch before Stage A step 2). Every other row is NR, CG or DG and is DESIGNED, NOT DEMONSTRATED.
- Questions: none.

## Changes from r2

1. **G1-S1.** Step 5's table picks the exit-4 line by `reason` (`'replaced'` or probe `incorrect`: first line; `''`: second line). `pairedThisRun` stays, but only for the enrol/probe choice. `decideEnrol` returns `'exit-unpaired'` or `'exit-unbound'` by reason. T4a-7 rows (d) and (e) are reworded; rows (i) and (j) are new. Mutant M24 is new. The "first pairing cannot deadlock" paragraph is rewritten around the reason.
2. **G1-E1.** F-10 mechanism: the only clear is at the top of `startBoot`, before its early returns (this also covers the 200 enrol, which calls `startBoot`). T4a-15 rows and fixtures rewritten; `install()` gains a `keySource` option and `authRig` passes it through. M22 split into M22a/M22b.
3. **G1-E2.** Readme item (6): `Restart=on-failure`, `RestartPreventExitStatus=1 2 4`, `SuccessExitStatus=143 130 129`, plus one sentence on the cost of listing 1.
4. **G1-E3.** Chromium `stdio` is `['ignore','ignore','ignore','pipe','pipe']` (D had fd 2 `'pipe'`). T4a-1 asserts the array; mutant M25.
5. **G1-E4.** The snapshot passes `awaitingCode` through uncoerced. A page with hooks but no boolean `awaitingCode` logs "The served app is older than this supervisor: rebuild it (pnpm build)." once and keeps waiting. T4a-7 row (k); mutant M26.
6. **G1-E5.** The pre-pairing line's unpair sentence now reads as consistent with readme item (5b).
7. Adopted non-blocking items: F-5 real-path comparison (T4a-4 rows, mutant M27); a comment in `nodeDevGate.ts` that the sync readers' early read is harmless. Not adopted: the Linux CI Chrome smoke (S4a-D covers Linux natively), the probe-removal simpler path (needs `nodeStorage.ts`, which W2a touches; Gate 1 agrees).
8. Open items: W2a disjointness answered by Gate 1 at a named snapshot (re-check only if W2a moved); the POSIX limitation for the PR body added.

## Gate 1 r1 dispositions

| Finding | Disposition | Change | Where |
|---|---|---|---|
| G1-S1 (substantive) | ADDRESSED | Line chosen by `reason`; `pairedThisRun` kept only for enrol/probe; T4a-7 (i) `booting` then `unpaired` `''` gives the second line and exit 4; (j) first-snapshot `replaced` gives the first line; mutant M24 "line chosen by `pairedThisRun`" killed by (i) and (j) | Step 5 table and paragraph; Stage B step 3; T4a-7; M24 |
| G1-E1 | ADDRESSED | `install({ keySource: false })` and `authRig(status, { keySource })`; `startBoot` clears `awaitingCode` at its top, before the early returns; that is the only clear; M22a/M22b | F-10; Stage A step 5; T4a-15; M22a, M22b |
| G1-E2 | ADDRESSED (option: list 1) | `RestartPreventExitStatus=1 2 4`, `SuccessExitStatus=143 130 129`, one sentence: a crash of the supervisor itself also exits 1 and then also stays down. Reason: MC-15521's give-up exists to stop a crash loop; a systemd retry would continue it one level up | Readme outline (6) |
| G1-E3 | ADDRESSED (option: `'ignore'`) | fd 2 `'ignore'`: no buffer to fill, no Chromium text in the log (D Invariant 1 then needs no filter). T4a-1 exact `stdio` compare; M25 | Stage B step 1; Supervisor seams delta; T4a-1; M25 |
| G1-E4 | ADDRESSED | Uncoerced `awaitingCode`; one log line on a non-boolean; keep waiting, no exit-code change. T4a-7 (k); M26 | Step 5 table; T4a-7 (k); M26 |
| G1-E5 | ADDRESSED | Pre-pairing line: "To unpair this runner, send `DELETE /api/schedule/runner` from a logged-in browser; a running supervisor then stops." | Step 5 paragraph; readme (5) |
| Non-blocking: F-5 real paths | ADOPTED | `profileInSave` on real paths, case-folded on win32/darwin; injected `realpath`; T4a-4 rows (l), (m); M27 | F-5; T4a-4; M27 |
| Non-blocking: sync-reader race comment | ADOPTED | One comment in `nodeDevGate.ts`: the sync readers may read before `loadNodeDevGate` settles only in a dev build with the variable set, and then read "off" for that moment, which only delays a dev-only feature | Stage A step 3 |
| Non-blocking: Linux CI Chrome smoke | NOT ADOPTED (cost) | Native Linux evidence arrives with S4a-D; stated as a known limitation | Open items |
| Simpler path: drop the probe via a reason in `setRunnerKeySource` | NOT ADOPTED | Needs a `nodeStorage.ts` change, which W2a touches; the verdict itself calls the probe the smaller choice now | Risks |
| Simpler path: G1-S1 removes a `pairedThisRun` dependency | ADOPTED | as G1-S1 | Step 5 |
| Open item: T4a-9 red run, Stage B step 0 smoke, override key on the runner profile | CARRIED | unchanged pending claims | Stages, Native procedure |

## Requirements and scope

D S4a-1 as amended by F-1..F-11 below, MC-15520 and MC-15521. Out of scope: S4a-D (Docker), S3b, and any `server.cjs` or binding change (MC-14214).

| # | Correction to D | Status |
|---|---|---|
| F-1 | Enrol only a page waiting for a code; `unpaired` exits 4; the line follows the page's reason | MC-15520, step 5 (r3: G1-S1) |
| F-2 | Give-up rule reachable | MC-15521, step 7 |
| F-3 | The server serves HTTPS only when `<cwd>/server/node/ssl/certificate/server.{key,crt}` exist (`server.cjs:106`, `:3930-3950`). Default scheme `https` when that cert exists, and `RISU_RUNNER_CERT` defaults to it. An explicit URL wins | as r1 |
| F-4 | Pre-pairing line without the env-secret clause (`/api/env-secret` already 404s, `readme.md:10`; only the runner key loses `${NAME}`, `server.cjs:1676-1682`) | as r1 |
| F-5 | A profile equal to or inside `RISU_RUNNER_SAVE` exits 2 `profile-in-save` (MC-14214 Q7). r3: both sides are compared as real paths (the profile's nearest existing ancestor through `fs.realpathSync.native`, the rest appended), case-folded on win32 and darwin, as the workspace root rule in `server/node/readme.md` ("checked on resolved real paths") | adopted; r3 real paths |
| F-6 | One zero-import holder `Sch/nodeDevGate.ts`, loaded early from `main.ts` and awaited by the async readers. Readers: `nodeCommandsOpen`, `runsSupported`, `utilityAvailable` (now `src/ts/process/utility/utilityAvailable.ts`). r3: a comment on the sync readers' early read (above) | as r1, plus comment |
| F-7 | SIGHUP in the lease list, as D | INFERRED premise P-7 |
| F-8 | Validate an explicit `RISU_RUNNER_TZ` only; pass an inherited `TZ` through | as r1 |
| F-9 | `/runner-profile/` in `.gitignore`, `runner-profile` in `.dockerignore` | as r1 |
| F-10 | The page exposes `awaitingCode` (below) | mechanism; r3: G1-E1 |
| F-11 | Readme never suggests deleting the binding file | copy |
| F-12 | Chromium fd 2 is `'ignore'` | r3: G1-E3 |
| F-13 | A served app without `awaitingCode` gets one log line | r3: G1-E4 |

Paths: `S/` = `server/node/`, `Sch/` = `src/ts/process/utility/schedules/`, `T/` = `src/ts/storage/tests/`.

## Approach and stages

### F-10: what the page shows at base (REOPENED)

- `installRunnerHooks` sets `state: 'enrolling'` for every page life (`runnerPage.ts:302-314`, called at module load from `main.ts:58`). The auth check comes later (`nodeStorage.ts:390-407`). With `unset`/`incorrect` it sets the key source and waits for enrolment. Any other answer calls `markRunnerBooting`. So `enrolling` with reason `''` means "still loading" **or** "waiting for a code", and the page cannot tell them apart.
- `enrol` waits for the key source (`runnerPage.ts:209-214`), which a known-key page never sets. A supervisor that enrols during the transient therefore hangs until its 120 s `callFunctionOn` timeout, counts a failure and leaves a minted code held.
- **Change** (`Sch/runnerPage.ts`), r3:
  - `RunnerHooks` gains `awaitingCode: boolean`, backed by a module flag that `installRunnerHooks` copies in.
  - Set true only in `setRunnerKeySource` (module flag, and the hooks field when the hooks exist), so the order of hooks and key source does not matter.
  - Cleared only at the **top of `startBoot`, before its early returns** (module flag and hooks field). `markRunnerBooting` and a 200 `enrol` both reach `startBoot` (`runnerPage.ts:170-172`, `:236-237`), so a known-key page and an enrolled page both read false, including when the watchdog already blocked the page life or the state is already `booting`/`running`.
  - A refused enrol (non-200, timeout, network) does not reach `startBoot`, so it leaves the flag true.
  - JSDoc invariant: true only while the auth check is waiting for an enrol.
  - No other page file changes; `nodeStorage.ts` is untouched. The `startBoot` callers are `setRunnerState('booting')`, `markRunnerBooting` and `enrol`; production `setRunnerState` callers never pass `booting` before the boot (REOPENED grep, Premises).

### The `unpaired` and `replaced` signals at base (REOPENED)

- (S1) A boot whose key is known but not the bound key sets `unpaired` with reason `''` and does nothing more (`scheduledRunBoot.ts:333-336`). `bootNodeRunner` runs from `scheduledRunsAtBoot`, which `loadData` starts after the boot save (`bootstrap.ts:659`), so the page reads `booting` (from `markRunnerBooting`, `nodeStorage.ts:404-406`) for the whole DB load before S1 appears.
- (S2) While running, a heartbeat 403 stops the runner and sets `unpaired` with reason `replaced` (`scheduledRunBoot.ts:407-411`). The server answers 403 for any key it does not know (`scheduleRunnerBinding.cjs:365-370`). An app unpair and a second runner's enrol both remove the old key: unpair at `:410-415`, enrol at `:337-351`. Both therefore look the same on the page: `unpaired`/`replaced`.
- (S3) A **new** page life after an unpair or a replacement: the key is unknown, so `test_auth` answers `incorrect` (`server.cjs:1934-1944`, `checkAuth` `:1580-1603`). The page waits for a code: `awaitingCode` is true.
- (S4) `test_auth` answers `unset` whenever the server has no password, whatever the key. On such a server every page life waits for a code, even with a bound key.
- Only two production sites set `unpaired`: S1 with `''` and S2 with `'replaced'` (REOPENED grep). S1 occurs only for a known-but-unbound key; a key removed by another enrol or by an unpair gives S3, never S1 (INHERITED FROM Gate 1 r1, which checked it against `scheduleRunnerBinding.cjs`).

### Step 5 rewritten (MC-15520; r3 G1-S1): enrol decision per snapshot

The snapshot expression adds `awaitingCode` to r1's `{tick, bootId, state, reason, visible}`, read as is (never coerced, so a missing field stays distinguishable; F-13). `pairedThisRun` starts false. It becomes true after an enrol that answers `{ok:true}`, or after any snapshot in `booting`, `running`, `parked` or `reloading` (a key the server already knew). It survives Chromium restarts within one supervisor run. **It decides only between enrol and probe; it never chooses the exit line.**

Lines:
- **L1** "The schedule runner was unpaired, or another runner was paired in its place, so the supervisor stopped. To pair this runner again, start the supervisor again."
- **L2** "The server knows this profile's key but has not paired it, so this profile cannot be paired. Start the supervisor with a new, empty profile folder (RISU_RUNNER_PROFILE)."

| Snapshot | Action (`decideEnrol` result) |
|---|---|
| `state === 'unpaired'`, `reason === ''` (S1) | `'exit-unbound'`: stop Chromium (kill tree), print **L2**, unlink the pid file, exit 4 |
| `state === 'unpaired'`, any other reason (S2 `'replaced'`; an unknown future reason) | `'exit-unpaired'`: the same teardown, print **L1**, exit 4 |
| hooks present, `typeof awaitingCode !== 'boolean'` (old `dist`, F-13) | `'wait'`; log "The served app is older than this supervisor: rebuild it (pnpm build)." once per supervisor run. The hang monitor still applies; no exit-code change |
| `awaitingCode === true` and not `pairedThisRun` | `'enrol'` as D step 5 (at most once per 60 s, `wx` request, stale-code check, `callFunctionOn`, 3 failures wait 10 min), with D step 6's pre-pairing line and `.paired` |
| `awaitingCode === true` and `pairedThisRun` (S3/S4) | `'probe'`: evaluate `fetch('/api/test_auth').then(r => r.json()).then(b => b.status)` in the page (`awaitPromise`, no auth header, no code). `unset`: enrol again (S4; the same key is re-bound, `scheduleRunnerBinding.cjs:344-348`). Any other answer: **L1**, exit 4 (`'exit-unpaired'`). A failed probe retries on the next snapshot |
| `enrolling` with `awaitingCode === false` | `'wait'`. The hang monitor still applies |
| anything else (`booting`, `running`, `parked`, `reloading`, `blocked`) | `'wait'`; no enrol. `blocked` reloads itself (`runnerPage.ts:158-166`) |

The `unpaired` rows come first, so the reason decides whatever `awaitingCode` and `pairedThisRun` say. Why an unknown reason gets L1: L1's advice (start again) is the milder one if wrong; L2 tells the operator to abandon the profile, which only S1 justifies.

- **First pairing cannot deadlock.** On a fresh profile the key is unknown, so the page reads `awaitingCode` and is enrolled. `unpaired` is set only by `bootNodeRunner`, which runs after a 200 enrol or after a known-key auth check. A fresh profile therefore reaches `unpaired` only after its first enrol succeeded and another enrol or an unpair removed its key; that is S2 (`replaced`, L1) or, on a new page life, S3 (probe `incorrect`, L1). Exit 4 is correct for both.
- **S1 always gets L2, whenever it happens.** A key known but not bound arises after a manual deletion of the binding file or an unreadable binding (F-11), before or after this run paired. A restart would only repeat S1, so L2 names the remedy. Because the page reads `booting` for the whole DB load before S1 (above), the line cannot depend on whether a `booting` snapshot was seen; G1-S1 showed r2's `pairedThisRun` choice printed L1 there.
- A second supervisor on another profile enrols, removes the first key, and the first supervisor exits 4 through S2 or S3 with L1. Whichever supervisor started last wins, and there is no ping-pong, except on a server without a password (S4; see Risks).
- Readme pre-pairing line (F-4, F-11, r3 G1-E5): "Pairing this browser as the schedule runner. Scheduled runs skip any connection that uses a `${NAME}` key from the server's environment: give those connections a key of their own. To unpair this runner, send `DELETE /api/schedule/runner` from a logged-in browser; a running supervisor then stops."

### Step 7 rewritten (MC-15521): `createRestartPolicy({now})`

- State: `count` (counted restarts), `index` (backoff position), `streakStart` (null, or the time of the first `running` snapshot of the current streak), `streakBoot`.
- `observe(snapshot)`: with `state === 'running'`, if `streakStart` is null or the `bootId` differs from `streakBoot`, start the streak at `now()`. Otherwise, if `now() - streakStart >= 600_000`, set `count = 0` and `index = 0` (the streak stays). Any other state, a failed evaluate, a `bootId` change or a restart sets `streakStart = null`. Ticks alone never reset anything.
- `noteRestart()`: `count += 1`. With `count >= 11`, return `{giveUp: true}`: no spawn, line "The runner's browser failed 11 times without 10 minutes of normal running, so the supervisor stopped.", exit 1. Otherwise return `{delayMs: [1, 5, 30, 300][min(index, 3)] * 1000}` and `index += 1`.
- Counted: Chromium exit, `Inspector.targetCrashed`, the 180 s stall on one `bootId`, 3 failed evaluates in a row and a failed spawn. Not counted: a failed `Page.navigate` (5 s retry) and exit 4.
- The hang monitor is unchanged from r1: a new `bootId` resets the stall timer and the evaluate-failure count, so a `bootId` change is never a hang.

### Supervisor seams delta (r1 "Supervisor seams" otherwise unchanged)

- `chromiumArgs` and the spawn options: `stdio: ['ignore','ignore','ignore','pipe','pipe']` (fd 3 in, fd 4 out). Chromium's stderr is never read, so it cannot block Chromium and never reaches the log (F-12, G1-E3). D's `detached`, `kill(-pid)` and `taskkill /T /F /PID` are unchanged.
- `profileRefusal` gains the F-5 real-path step: `profileInSave(profile, save, { realpath, platform })` is pure with `realpath` injected; the CLI passes `fs.realpathSync.native`. For a profile that does not exist yet, the nearest existing ancestor is resolved and the remaining segments appended. On `win32` and `darwin` both sides are lower-cased before the prefix compare; the compare is segment-wise (`save` vs `save2` is not inside).

### Stages

**Stage A** (`allowedWrites`, unchanged from r2): `server/node/scheduleLease.cjs`, `server/node/readme.md`, `src/main.ts`, `src/ts/process/utility/schedules/nodeDevOverride.ts`, `src/ts/process/utility/schedules/nodeDevGate.ts`, `src/ts/process/utility/schedules/scheduleStateNode.ts`, `src/ts/process/utility/schedules/runCommands.ts`, `src/ts/process/utility/utilityAvailable.ts`, `src/ts/process/utility/schedules/runnerPage.ts`, `util/checkReleaseDist.mjs`, `src/ts/storage/tests/nodeScheduleLease.test.ts`, `src/ts/storage/tests/nodeScheduleSignals.test.ts`, `src/ts/process/utility/schedules/tests/nodeDevOverride.test.ts`, `src/ts/process/utility/schedules/tests/nodeRunnerPage.test.ts`.
1. Write T4a-9 and run it red against the base lease in scratch (mutant tree procedure). Record the output.
2. Add `SIGHUP` to the lease list; T4a-9 goes green. Add T4a-13 (POSIX, skipped on win32).
3. `nodeDevOverride.ts`, `nodeDevGate.ts` (with the sync-reader comment), the three readers and `main.ts` (as r1); T4a-10 and T4a-10b.
4. `checkReleaseDist.mjs` markers; T4a-8a and T4a-8b.
5. `runnerPage.ts` `awaitingCode` (F-10 as revised: set in `setRunnerKeySource`, cleared only at the top of `startBoot`); the rig's `install({ keySource })` option and `authRig` pass-through; T4a-15.
6. Readme "Stopping the server" paragraph (below).
7. Targeted tests, `pnpm check`, mutants M8-M12, M22a and M22b.

**Stage B** (`allowedWrites`, unchanged from r2): `server/node/scheduleRunner.cjs`, `server/node/readme.md`, `.gitignore`, `.dockerignore`, `src/ts/storage/tests/scheduleRunnerSettings.test.ts`, `src/ts/storage/tests/scheduleRunnerLife.test.ts`.
0. Pipe smoke in scratch before any code: Chrome Stable `--headless=new --remote-debugging-pipe` spawned from Node with fds 3/4 on Windows (fd 2 `'ignore'`), one `Browser.getVersion`. A failure stops Stage B and is reported.
1. Pure seams (`parseSettings`, `profileRefusal` with `profileInSave`, `chromiumArgs` and spawn options with the r3 `stdio`, `spkiHash`, pid file; r1 "Supervisor seams" plus the delta above); T4a-2a, 4, 5, 6.
2. CDP framing, hang monitor, restart policy (step 7) and signals; T4a-3 and T4a-14.
3. The `enrolStep` and the step-5 decision table (`decideEnrol(snapshot, {pairedThisRun})` pure, returning `'enrol' | 'probe' | 'exit-unpaired' | 'exit-unbound' | 'wait'`; the two exit results are chosen by `reason` only; the old-dist log is a separate once-flag in the loop); T4a-1 and T4a-7.
4. The loop, the CLI, the readme section and the ignore entries.
5. Targeted tests, `pnpm check`, mutants M1-M7, M13-M21 and M23-M27.
6. Native rows T4a-8c, 11, 12 and 13w (procedure below). Long jobs run with `run_in_background`, or one device-runner subagent per run.

## Expected files

| File | Stage | Change | Est. lines |
|---|---|---|---|
| `S/scheduleLease.cjs` | A | `'SIGHUP'` in `installReleaseOnSignals`; the comment names Windows console close | +2 |
| `Sch/nodeDevOverride.ts`, `Sch/nodeDevGate.ts` (new) | A | as r1; the gate carries the sync-reader comment | 15 + 28 |
| `src/main.ts`, `Sch/scheduleStateNode.ts`, `Sch/runCommands.ts`, `utilityAvailable.ts` | A | gate wiring as r1 | +18 |
| `Sch/runnerPage.ts` | A | `awaitingCode` field, module flag, set in `setRunnerKeySource`, clear at the top of `startBoot`, JSDoc | +9 |
| `util/checkReleaseDist.mjs` | A | `OVERRIDE_MARKERS` | +6 |
| `S/readme.md` | A, B | stop paragraph; supervisor section | +52-68 |
| `S/scheduleRunner.cjs` (new) | B | supervisor | 430-505 |
| `.gitignore`, `.dockerignore` | B | F-9 | +2 |
| tests: `T/nodeScheduleLease.test.ts`, `T/nodeScheduleSignals.test.ts`, `Sch/tests/nodeDevOverride.test.ts` (new), `Sch/tests/nodeRunnerPage.test.ts`, `T/scheduleRunnerSettings.test.ts` (new), `T/scheduleRunnerLife.test.ts` (new) | A/B | rows below | 720-880 |

## Invariants and compatibility

- D Invariant 1 (the code exists only as a `callFunctionOn` argument; no debugging port, no `--no-sandbox`, no blanket certificate ignore). The `test_auth` probe carries no code. Chromium's stderr is not read, so no Chromium text enters the log.
- D Invariant 2 (no release bundle holds the override; only `nodeDevOverride.ts` holds the markers).
- MC-15520: enrol only while `awaitingCode === true`; after this run paired, a lost key is never re-paired except on a server without a password (S4). `unpaired` always ends the run with 4, and Chromium never outlives the exit. The operator line depends on the page's reason only.
- MC-15521: `count` and `index` reset only after 600 s of continuous `running` on one `bootId`; the documented systemd unit does not restart after a give-up.
- F-10: `awaitingCode` is true only between `setRunnerKeySource` and the next `startBoot`.
- MC-14214 (no `server.cjs` change; the profile lies outside `save`, compared on real paths); MC-14540 (override only with the build variable).
- Data: no persisted format change. `awaitingCode` is runtime-only. `.bin`/`.rtb` are untouched and no migration is needed (MC-175, MC-223, MC-350).

## Acceptance scenarios (D:177 amended)

- **A1**: a fresh server and a fresh profile pair within 90 s. `GET /api/schedule/runner` shows `paired:true` and a heartbeat under 60 s. The supervisor enrols only a page with `awaitingCode`. An unpair from the app, or a second runner, makes the supervisor exit 4 with L1 and no Chromium left. A known-but-unbound profile exits 4 with L2, whether or not a `booting` snapshot came first. Starting the supervisor again after L1 pairs again.
- **A2**: unchanged.
- **A3**: unchanged, plus `profile-in-save`, including through a junction/symlink or a case variant of the save path on win32.
- **A4**: a 180 s stall on one `bootId` restarts; a `bootId` change never does. Backoff runs 1/5/30/300 s. The 11th counted restart exits 1. 10 min of continuous `running` resets the count and the backoff.
- **A5-A7**: unchanged (A7's soak uses T4a-11).
- **A8 (new, F-13)**: a served app older than the supervisor produces one log line naming the rebuild, and the supervisor neither enrols nor exits.

## Required tests

Classes: RR regression reproducer, NR new rule, CG compatibility guard (passes before and after), DG diagnostic. Every NR row is DESIGNED, NOT DEMONSTRATED. Fixtures: fake spawner and fake pipe recording CDP; fake fs; fake clock (`now` and timers injected). The cert comes from the real producer, `ssl/Generate Certificate.sh` (MC-329).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T4a-1 | The code appears only at `params.arguments[0].value` of one `callFunctionOn`, never in argv, env, navigate URLs, evaluate expressions (including the `test_auth` probe) or the log. Argv lacks `--remote-debugging-port` and `--no-sandbox` (exact element compare). r3: the spawn options' `stdio` equals `['ignore','ignore','ignore','pipe','pipe']` exactly | NR (security) | n/a (new file) | fake spawner, pipe |
| T4a-2a | `profileRefusal(0o40755,'linux')` gives `profile-mode`; `0o40700` passes; win32 is unchecked | NR | n/a | pure |
| T4a-2b | A real tmp dir is created 0700; an existing 0755 dir exits 2 | NR, `describe.skipIf(process.platform === 'win32')`. Reason in the comment: POSIX modes have no Windows equivalent; CI runs it on Linux (as `nodeScheduleSignals.test.ts:38`) | n/a | tmp dir |
| T4a-3 | Fake clock. (a) Same `bootId`, tick frozen 180 s: restart. (b) `bootId` changes every 170 s with the tick frozen for 20 min: no restart. (c) 3 failed evaluates restart; 2 then a success do not. (d) **Crash loop**: 11 child exits with no `running`: delays 1, 5, 30 s, then 300 s seven times; the 11th returns give-up, exits 1 and spawns nothing. (e) **Good run resets**: 3 restarts, then `running` snapshots for 600 s on one `bootId`, then a crash: delay 1 s, and 10 further crashes are needed to give up. (f) `running` for 590 s, then a crash: delay continues at 300 s and the count continues. (g) Ticks advance for 20 min in `parked`/`booting` with no `running`: no reset. (h) A `bootId` change at 300 s of `running` restarts the streak (reset only at 900 s) | NR | n/a | fake clock, pipe |
| T4a-4 | Refusals and acceptances as r1 (`url-not-secure`, loopback `http` and any `https` accepted, explicit bad TZ `tz-invalid`, inherited `TZ=:/etc/localtime` passes, `browser-missing`, `root-without-user`, `profile-in-save`, the F-3 https default). r3 rows: (l) `profileInSave` with an injected `realpath` mapping `C:\link` to `C:\srv\save` and profile `C:\link\p`: `profile-in-save`; the same with a not-yet-existing `C:\link\new\p` (ancestor resolved): `profile-in-save`. (m) platform `win32`, save `C:\srv\save`, profile `C:\SRV\SAVE\p`: `profile-in-save`; platform `linux`, save `/srv/save`, profile `/srv/SAVE/p`: accepted; profile `/srv/save2/p`: accepted | NR | n/a | pure (injected `realpath`, platform) |
| T4a-5 | The HTTPS argv carries the SPKI hash of a cert from `Generate Certificate.sh`. The PEM is a constant; the expected hash comes from the openssl pipeline (oracle independent of the implementation). Exact element compare | NR | n/a | real-producer cert |
| T4a-6 | A second supervisor gets `already-running` (exit 2); a stale pid is replaced | NR | n/a | tmp dir |
| T4a-7 | Enrol rows: (a) `wx` request, EEXIST waits, a stale code file is not used, one `callFunctionOn` per code, 3 failures wait 10 min, the pre-pairing line only without `.paired`, `.paired` only after `{ok:true}`. (b) `enrolling` with `awaitingCode` false: no request file, no `callFunctionOn`. (c) **`unpaired`**, either reason, before or after pairing: no request file and no `callFunctionOn`. (d) **`unpaired`/`replaced` after an enrol `{ok:true}`**: kill tree called, L1 printed once, pid file unlinked, exit 4, and no further spawn or evaluate. (e) `unpaired`/`''` as the first snapshot: L2, exit 4. (f) `awaitingCode` after `pairedThisRun`, probe `incorrect`: L1, exit 4, no request file. (g) The same with probe `unset`: a fresh enrol. (h) Fresh profile: `enrolling`, then `awaitingCode`, enrol `{ok:true}`, then `booting`/`running`: no exit (the first-pairing path). **(i) G1-S1**: `enrolling` (awaitingCode false), then `booting`, then `unpaired`/`''`: L2 (not L1), exit 4, kill tree called. **(j)** `unpaired`/`replaced` as the first snapshot: L1, exit 4. **(k) F-13**: three snapshots `{state:'enrolling', awaitingCode: undefined}`: the old-dist line logged exactly once, no request file, no `callFunctionOn`, no exit; a later snapshot with `awaitingCode: true` enrols | NR | n/a | fake fs, pipe |
| T4a-8a, 8b | Dist marker rows and the source walk, as r1 (the 8b walk also finds `runnerPage.ts` is marker-free) | NR (reader-map and clean rows CG) | n/a | tmp dist; repo walk |
| T4a-8c | Real vite builds: the override build fails `checkReleaseDist` on both markers; the plain build passes | DG | n/a | scratch outDirs |
| T4a-9 | `nodeScheduleLease.test` T1-10u: "SIGHUP removes the own lock and exits 129" | **RR** | Base `1a581ccc3`: no SIGHUP listener (`scheduleLease.cjs:514`). Expected failure: `expected [] to deeply equal [129]`, lock still present. Must be shown red in scratch before Stage A step 2. DESIGNED, NOT DEMONSTRATED (Gate 1 r1's scratch driver showed the defect, `{"released":0,"exits":[]}`, not this test) | injected proc |
| T4a-10, 10b | `nodeDevOverrideOn` values; gate wiring with env set and unset (MC-14540) | NR | n/a | unit |
| T4a-11 | PC end to end, soak, memory, unpair (h) | DG | n/a | scratch harness |
| T4a-12 | PC HTTPS pin; a different cert never loads | DG | n/a | scratch certs |
| T4a-13 | `nodeScheduleSignals.test`: a holder SIGHUP exits 129, lock gone | NR on CI, in the file's existing `skipIf(win32)` block. Reason: Windows has no POSIX signal delivery to a child; T4a-13w covers Windows | would fail at base on Linux (no listener; the default action gives `signal SIGHUP` and leaves the lock), not run here | real child |
| T4a-13w | Windows console close of a lock-holding server | DG | n/a | scratch |
| T4a-14 | SIGTERM/SIGINT/SIGHUP kill the tree and exit 143/130/129; POSIX `kill(-pid)`, win32 `taskkill /T /F /PID` | NR | n/a | injected proc |
| T4a-15 | `nodeRunnerPage.test`, r3 rows. (a) `install({ keySource: false })`: `awaitingCode` false. (b) Then `setRunnerKeySource(...)`: true. (c) Key source before hooks (load the module, `setRunnerKeySource`, then `installRunnerHooks`): true. (d) `install()` (key source set), enrol answered 200: false. (e) `install()`, enrol answered 400, and separately a rejected fetch: true. (f) `authRig('ok')` (default `install()`, key source set): false after `authHeader()` resolves, state `booting` (kills a missing clear in `startBoot`). (g) `authRig('ok', { keySource: false })`: false. (h) `authRig('unset' \| 'incorrect', { keySource: false })`: true after 5 s of the auth check, before any enrol (the auth check's own `setRunnerKeySource` sets it; the row does not call the key source) | NR | n/a (new field; at base the property is undefined, so rows fail, which is not a defect reproduction) | existing rig with the new `install` option `keySource` (default true, preserving existing rows) and `authRig(status, options)` passing it through |

## Mutants to kill

Applied only in the scratch tree `%TEMP%\nodes4a1\mut\tree`: a robocopy of `src`, `server`, `util` and the root config, with a `node_modules` junction. Run `node node_modules/vitest/vitest.mjs run <file>`, never pnpm through the junction. Check Monaco `_patch__` afterwards, and re-copy the mutated file after each mutant. Record the id, the diff, the command and the failing test name.

| Id | Mutant | Must fail |
|---|---|---|
| M1 | Code in an evaluate expression; in the navigate URL; logged (each separately) | T4a-1 |
| M2 | Profile mode check removed | T4a-2a (all), T4a-2b (CI) |
| M3 | A `bootId` change counted as a stall | T4a-3 (b) |
| M3b | Give-up removed (the 11th restarts) | T4a-3 (d) |
| M4 | Non-loopback `http` accepted; root check removed | T4a-4 |
| M5 | SPKI flag replaced by `--ignore-certificate-errors`; hash of the whole cert DER | T4a-5 |
| M6 | Pid liveness check removed | T4a-6 |
| M7 | Request opened `w`; pre-pairing line skipped; `.paired` before the answer | T4a-7 (a) |
| M8 | Markers not scanned in `.map`; marker shortened | T4a-8a |
| M9 | Key literal copied into `nodeDevGate.ts` | T4a-8b |
| M10 | `SIGHUP` dropped from the lease | T4a-9 (local), T4a-13 (CI) |
| M11 | Any non-empty value reads on | T4a-10 |
| M12 | `loadNodeDevGate` imports outside the env branch | T4a-10b |
| M13 | Supervisor SIGHUP handler removed | T4a-14 |
| M14 | Stale-code check removed | T4a-7 (a) |
| M15 | `--no-sandbox` or `--remote-debugging-port=0` added | T4a-1 |
| M16 | **Enrols on `unpaired`** (D's old `enrolling`/`unpaired` rule) | T4a-7 (c) |
| M17 | **Keeps running after `unpaired`** (logs only, no kill and no exit) | T4a-7 (d) |
| M18 | **Count reset on any tick** (reset when the tick advances instead of after 600 s of `running`) | T4a-3 (f), (g) |
| M19 | **Backoff not reset after a good run** (only `count` resets) | T4a-3 (e) |
| M20 | Enrols on `enrolling` without checking `awaitingCode` | T4a-7 (b) |
| M21 | Re-enrols after pairing when the probe says `incorrect` | T4a-7 (f) |
| M22a | Page `awaitingCode` initialised true at install | T4a-15 (a), (g) |
| M22b | `startBoot` does not clear `awaitingCode` (so neither a 200 enrol nor `markRunnerBooting` clears it) | T4a-15 (d), (f) |
| M23 | Exits 4 on a post-pairing `unset` instead of re-enrolling | T4a-7 (g) |
| M24 | **Exit line chosen by `pairedThisRun`** (r2's rule) instead of by `reason` | T4a-7 (i) (prints L1), (j) (prints L2) |
| M25 | Chromium fd 2 back to `'pipe'` | T4a-1 (`stdio` compare) |
| M26 | Missing `awaitingCode` coerced to false with no log (or logged every snapshot) | T4a-7 (k) |
| M27 | `profileInSave` on `path.resolve` only (no real path); and separately no case fold on win32 | T4a-4 (l); T4a-4 (m) |

Equivalent on reachable paths, not required: moving the `startBoot` clear below its early returns. The early returns fire only for a blocked page life or a page already `booting`/`running`, and in both `awaitingCode` was already cleared by the earlier `startBoot`, because the flag is set only by `setRunnerKeySource`, which the auth check calls before any boot.

## Native procedure (Windows PC)

Unchanged from r2 except the step-0 `stdio`. Scratch root `%TEMP%\nodes4a1\` (check that the variable is non-empty). Ports: 6470 server, 6471 counting proxy, 6472 mock provider, 6473 HTTPS server, 6474-6479 spare; re-check they are free before binding. Synthetic data only. Kill only recorded own pids. Long jobs run with `run_in_background`.

- Builds (T4a-8c), the server in operator form, the proxy (write-route set from the 12 `refuseRunnerWrite` handler sites; it never logs the enrol body), the mock provider and the viewer setup **before** the supervisor starts: as r1 (r1 "Native procedure"). Setup records whether the runner page needs the override key (`utilityConversation.svelte.ts:1533` gates Utility sends on `utilityAvailable()`, so likely yes on the soak bundle).
- T4a-11 rows (a)-(g) as r1: A1 pairing, A2 code search over the `chrome.exe` command lines, stdout, the proxy URLs and the profile files, A3 refusals (including `profile-in-save`), A4 kill/suspend, the A7 70-min soak, MC-14371 memory, A5 console close. Row (e) "zero supervisor restarts" also covers the fd 2 change natively.
- **(h) (MC-15520), after the soak window.**
  - (h1) The viewer sends `DELETE /api/schedule/runner`. Within 45 s (30 s heartbeat plus a 10 s snapshot) the supervisor prints L1 and exits 4, no `chrome.exe` with this profile remains, and `GET /api/schedule/runner` shows `paired:false` and stays so for 3 min.
  - (h2) Start the supervisor again: it pairs within 90 s, and the pre-pairing line is absent (`.paired` exists).
  - (h3) Start a second supervisor with profile `%TEMP%\nodes4a1\soak\profile2`: it pairs. The first exits 4 with L1 within 45 s and the second stays `running` for 3 min.
- T4a-12 (HTTPS) and T4a-13w (console close) as r1.
- POSIX-only rows: T4a-2b and T4a-13 run in PR CI on Linux and are skipped on win32 with the reason in the test. No WSL run: WSL has no Node, and installing it needs a question.

## Operator readme outline (`server/node/readme.md`)

Documentation is outside ui-copy's strict scope; the skill's rules apply anyway (plain words, consequence, then remedy).
- **Stopping the server** (Stage A): "The server ends on SIGTERM, SIGINT and SIGHUP with exit status 143, 130 and 129, after it removes its own schedule lock. SIGHUP is sent when the terminal that started the server closes. On Windows, closing the server's console window ends the server the same way. Under systemd, set `SuccessExitStatus=143 130 129`." The Windows sentence is final only after T4a-13w passes. No sentence about `nohup`.
- **Schedule runner supervisor** (Stage B), as r1 items 1-8 with these changes:
  - (5) The pre-pairing line above (F-4, F-11, G1-E5).
  - (5b) "Unpairing from the app, or pairing another runner, stops this supervisor. Start it again to pair this runner again." Plus: "If it stops because the server knows this profile's key but has not paired it, start it with a new, empty profile folder."
  - (6) Exit codes: 1 gave up after 11 failures without 10 minutes of normal running; 2 setting refused (`url-not-secure`, `tz-invalid`, `browser-missing`, `profile-mode`, `profile-in-save`, `root-without-user`, `already-running`); 3 reserved for the Docker image (S4a-D); 4 unpaired or replaced; 129/130/143 signals. Under systemd: `Restart=on-failure`, `RestartPreventExitStatus=1 2 4`, `SuccessExitStatus=143 130 129`. Then (G1-E2): "Status 1 is also what Node reports when the supervisor itself crashes, so with this setting such a crash also stays stopped until you start it again; check the log first."
  - (9), new: a note that the supervisor and the served app are built from the same checkout: after pulling, rebuild the app (`pnpm build`) as well as restarting the server (F-13).

## Risks and trade-offs

- **F-10 is a page change D did not name.** It is a necessary technical prerequisite (MC-091): without it, MC-15520's "enrol only while waiting" cannot be observed. One field, set in one place and cleared in one place; `nodeStorage.ts` is not touched. Gate 1 r1 accepted it with G1-E1.
- **The probe stays.** Passing the auth status into `setRunnerKeySource` would remove it but changes `nodeStorage.ts`, which W2a (#2617) touches. Revisit after W2a merges if wanted; not a follow-up this plan files.
- **A server without a password (S4).** Every page life waits for a code, so the supervisor re-enrols after each page reload; D already did this. Two supervisors on such a server keep replacing each other. Bounded: a usable server has a password, because viewers must log in.
- **A transient `incorrect`** (a server read fault in `verifyJwt` during the probe) exits 4 where D would have re-paired. With systemd `RestartPreventExitStatus` holding 4 the operator restarts by hand. This is accepted as MC-15520's intent: pairing again needs a start.
- **systemd and status 1.** Listing 1 keeps a give-up down but also keeps an uncaught supervisor crash down. Accepted: both are faults the operator should see; the readme says so.
- **fd 2 ignored.** Chromium's own diagnostics are lost to the supervisor log. Accepted: the page's state, reason and notices are what the supervisor logs; a Chromium fault shows as an exit or a stall, which is counted and logged.
- **The strict 10-min `running` streak.** Page-initiated reloads (peer-commit parks) break the streak, so the count resets only during a 10-min stretch without viewer edits. Overnight idle provides such stretches. A rare crash during busy use therefore accumulates across the day, but 11 of them without one idle 10-min stretch is a real fault signal.
- **No `nohup` claim (F-7, INFERRED).** If P-7 were wrong, a server under `nohup` would now end on hangup after releasing its lock. The readme makes no promise either way.
- **Exit 4 race.** Chromium crashing in the 10 s or less between S2 and the next snapshot gives a new page life with S3, which also exits 4 with L1. No path re-pairs.
- **Real-path compare.** The nearest existing ancestor always exists (the root at least). If `realpathSync.native` still throws (for example an unreadable ancestor), `profileInSave` falls back to the r2 comparison on `path.resolve` for that side, so no new refusal code is added; the profile creation that follows fails on its own in that case. No extra test row.

## Premises

REOPENED at `1a581ccc3` for this revision:
- `runnerPage.ts:124-172` (`setState`, `setRunnerState` routes `booting` to `startBoot`, `startBoot`'s early returns, `markRunnerBooting`), `:189-244` (`setRunnerKeySource`, `enrol` calls `startBoot` after a 200 and not after a refusal), `:302-325` (initial `enrolling`).
- `scheduledRunBoot.ts:303-336` (S1, reason `''`), `:406-411` (S2, `'replaced'`).
- `nodeStorage.ts:390-407` (auth branch; `markRunnerBooting` on any status other than `unset`/`incorrect`).
- `bootstrap.ts:659` (`scheduledRunsAtBoot` started from the boot path; grep).
- Grep `unpaired|'replaced'|setRunnerState|markRunner` over `src`: production `setRunnerState('unpaired' ...)` sites are exactly 2 (`scheduledRunBoot.ts:334`, `:410`); `setRunnerState` callers pass `blocked`, `unpaired`, `parked` (`runnerBootUi.ts:22`, `:32`, `:43`) or go through `startSaveObserver` after boot (`scheduledRunBoot.ts:371`). COMPLETE for production `src`; test files were listed by the grep and are not callers.
- `nodeRunnerPage.test.ts:52-62` (`install()` always calls `setRunnerKeySource`), `:336-377` (`authRig` builds on `install()`; the existing `'ok'` row asserts `booting`).
- D:77 (`stdio: ['ignore','ignore','pipe','pipe','pipe']`, the base for F-12).
- MC-15520, MC-15521 (`Agents/mc/nodes4a1.md:5-11`).

INHERITED FROM r2 (reopened there at `1a581ccc3`): `server.cjs:1580-1603`, `:1934-1945`; `scheduleRunnerBinding.cjs:321-360`, `:365-370`, `:384-395`, `:400-433`; `nodeScheduleSignals.test.ts:38`; `docs/workflow/ui-copy.md:7-10`.

INHERITED FROM Gate 1 r1 (reviewer's source checks, not re-done here): S1 occurs only for a known-but-unbound key; W2a (`origin/claude/nodew2a` 72c49af84 plus its uncommitted set) shares no file with the Stage A or B lists; `Generate Certificate.sh` writes a leaf-only cert; the base lease has no SIGHUP listener (scratch driver, Node v24.19.0 win32); `utilityConversation.svelte.ts:1533` gates Utility sends on `utilityAvailable()`; the readme's real-path rule for the workspace root.

INFERRED: P-7. Node's `ResetSignalHandlers` (`src/node.cc`, called from `PlatformInit` on POSIX) resets every signal inherited as `SIG_IGN`, except `SIGPIPE`/`SIGXFSZ`, to `SIG_DFL` at startup. So `nohup` does not protect a Node server today, and a SIGHUP listener only adds the release. Source recall, not fetched; not decision-critical because the readme makes no `nohup` claim.

INHERITED FROM r1 (reopened there at `1a581ccc3`): F-3..F-9 evidence; `scheduleLease.cjs:503-521`; the override readers and `checkReleaseDist.mjs`; `.gitignore`/`.dockerignore`/`Dockerfile`; the native PC facts (Node v24.19.0, Chrome Stable, Git's openssl, WSL without Node); the S3a-2 handoff items for the soak. INHERITED FROM D/Gate 1: vite folds the gated import.

UNVERIFIED (each with its check): `--remote-debugging-pipe` on Windows with fd 2 `'ignore'` (Stage B step 0); the SPKI flag in headless mode (T4a-12); Chrome on Windows honouring `TZ` (T4a-11); `callFunctionOn` on `__risuRunner` (T4a-11a); Windows console close giving the handler time (T4a-13w); whether the runner page needs the override key (T4a-11 setup); the enrol limiter allowing one attempt per minute; the `test_auth` probe staying within `authRouteLimiter` (one per page life); `fs.realpathSync.native` resolving a junction to its target on Windows (T4a-11 (c) can add a junction profile if the orchestrator wants native evidence; the unit rows inject `realpath`).

## Open items

- Orchestrator: Gate 1 r1 found W2a disjoint from both stage lists at `origin/claude/nodew2a` 72c49af84 plus its uncommitted set. Re-check only if W2a has moved before Stage A starts.
- Pending claims carried: T4a-9 run red in scratch before Stage A step 2; Stage B step 0 pipe smoke; the runner profile's override key (T4a-11 setup).
- For the PR body (known limitation, from Gate 1 r1): in S4a-1 the supervisor's POSIX tree kill, POSIX SIGHUP and the real Linux Chromium pipe are unit-tested only (T4a-2b and T4a-13 run on CI Linux); native Linux evidence arrives with S4a-D.
- Gate 1 r2 delta scope: step 5 table and lines (G1-S1, F-13), F-10's single clear (G1-E1), T4a-1 `stdio`, T4a-4 (l)/(m), T4a-7 (d), (e), (i)-(k), T4a-15, M22a/b and M24-M27, readme items (5), (5b), (6), (9).
- Follow-up, not this ticket. Proposed decision, Kind: scope cut, with a follow-up issue to file. Deleting `save/__schedule-runner.json` by hand, or an unreadable binding, leaves the old runner key in the known keys (`scheduleRunnerBinding.cjs:405-408`, `:416-417`). It then acts as an ordinary full-access key. This is a server matter (MC-14214 forbids a `server.cjs` change here). This plan only keeps the readme from suggesting the deletion, and L2 tells the operator to move to a new profile.
- `Agents/stages/2453/SURVEY-S4a.md` was not read (not named). It may hold S0 launcher facts for Stage B step 0.
- Questions: none.
- Artifacts: this file only. No repository writes, no git commands, no LSP use.
