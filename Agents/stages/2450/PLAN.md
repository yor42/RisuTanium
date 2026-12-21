STATUS: PLAN READY

# #2450 S1 final plan: server-owned schedule file and lease lock (Node always-on, stage S1 of #2395)

Designer, 2026-12-21. This is the merged plan after Gate 1:
- r1 `[REJECT]`;
- r2 `[REJECT]`;
- r3 `[EDITORIAL]`, with R1-R3 applied here.

Self-contained. Worktree `C:\Projects\RisuAI\.claude\worktrees\nodes1`, branch `claude/nodes1`, base `61a0982e7`.

Labels: VERIFIED = the line was opened or the probe was run; INFERRED = reasoning. Every test row is **DESIGNED, NOT DEMONSTRATED**.

## Summary

- Two new server modules with an injected **synchronous** fs, clock, random source and timers:
  - `server/node/scheduleLease.cjs`: the lease lock `save/__schedule.lock`.
  - `server/node/scheduleState.cjs`: the state file `save/__schedule-state.json`.
- About 75 lines of wiring in `server.cjs`. New routes: `GET`/`PUT /api/schedule/state`. Caps gain `scheduleState:1`, `scheduleLock:1`, `scheduleRunner:false`.
- SIGTERM/SIGINT and `exit` release the lock.
- Dockerfile `CMD` changes to direct node. `docker-check.yml` gains a binding `docker stop` check, D-1. It is the only Docker evidence, and the job is non-required.
- All schedule I/O is synchronous. A `put` or `read` is one JS turn, atomic against other requests, lease ticks and the signal handler. A `loaded` flag marks holder memory valid.
- Every fs error is contained: startup is never refused (MC-14213). An I/O error is never "unreadable" (MC-350).
- Lease transitions X1-X17 each arm exactly one timer, or none, and each has a test row.
- No product questions. No regression reproducers exist: D0 section 9 says no defect is reachable at the base. New rules are proven by the mutants listed.

## Product questions

None. These were checked and found settled or not to be product choices:
- Replacing an unreadable file: D0 section 4, MC-350.
- Docker `CMD`: packaging only. D0 section 9; MC-14372 is a scope cut, so background only.
- `scheduleRunner:false` vs absent: MC-14217 opens the gate only on a reported paired runner.
- The lock's `host`/`pid` fields are diagnostics in a `__` file that is never exported.
- Four error-behaviour choices: accepted at Gate 1 r1, r2 and r3 (Open items).

## Requirements and scope

In scope: the S1 row and S1 obligations of D0 section 9.
- D0 section 5 lease rules, including C3, C4, C5, F23, F24 (own-nonce rule and fence) and A9.
- The state file format v1 (D0 section 4).
- The sweep after acquisition.
- GET/PUT with `writeId`, `ifRev`, 409, 413, 423 for every write class, and 500.
- Caps.
- Docker `CMD` and its measurement.

Out of scope:
- S2: page seam, CAS loop, notices, `ID_KEYED_MEMBERS`, the page's restore-clear logic.
- S3a: runner, enrol, heartbeat routes and `__schedule-runner-code`.
- S3b: approvals and the authority model (MC-14240..14243).
- S4a: the supervisor.

S1 adds no route and no doc member for any of them. `__schedule-runner.json` is only checked as a start trigger (C3).

## Approach

### Module `server/node/scheduleLease.cjs` (about 230 lines)

**Exports.**
- Constants:
  - `LOCK_NAME = '__schedule.lock'`
  - `LOCK_TEMP_PATTERN = /^__schedule\.lock\.tmp-[0-9a-f]{16}$/`
  - `DEFAULT_PERIODS = {refreshMs: 60000, staleMs: 180000, pollMs: 30000}`
  - `DECLARED_STALE_CAP_MS = 1800000`
- `encodeLock({nonce, lockBeat, refreshMs, staleMs, pid, host, startedAt})` returns a JSON string `{v:1, nonce, lockBeat, refreshMs, staleMs, pid, host, startedAt}`. `pid`, `host` and `startedAt` are diagnostics only and never judged.
- `parseDeclaredStaleMs(buffer)` returns a number, or null when the buffer is empty, unparseable, `v !== 1`, or `staleMs` is not a positive safe integer.
- `resolvePeriods({refreshMs, staleMs, pollMs}, log)`: when `staleMs < 2*refreshMs`, it returns the defaults and logs a warning.
- `createScheduleLease(options)` returns `lease`. Options:
  - `fs`: the sync node fs subset `openSync`, `writeSync`, `fsyncSync`, `closeSync`, `readFileSync`, `renameSync`, `linkSync`, `unlinkSync`, `existsSync`;
  - `saveDir`, `monoNow`, `wallNow`, `randomBytes`, `hostname`, `pid`, `periods`;
  - `timers` (`{setTimeout, clearTimeout}`), `autoTimers` (default true), `log`;
  - `triggerNames` (default `['__schedule-state.json', '__schedule-runner.json']`).
- `installReleaseOnSignals({proc, lease, exit})`.

**Lease methods.**
- `setCallbacks({onAcquired, onRegained, onLost})`.
- `startIfTriggered()`.
- `ensure()`, which returns `{state, ioError}`.
- `tick()`.
- `writeCheck()`, which returns `'own'|'foreign'|'fenced'|'io-error'`.
- `isHolder()`.
- `state()`, which returns `'idle'|'contender'|'holder'`.
- `releaseSync()`.
- `stop()` (clears the timer; for tests).

**Lease internals.**
- Fields: `nonce` (32 hex, own), `lockBeat`, `lastConfirmed` (monotonic), `fencePassed`, `lastBytes` (Buffer or null), `firstSeen`.
- `fenceMs = staleMs - refreshMs`.

**Acquire on an absent lock**, `acquireAbsent()`:
1. Create a fresh `nonce` from `randomBytes(16)`. The temp is `__schedule.lock.tmp-<16hex>`. Its content is `encodeLock`, with `lockBeat:1` and the own periods.
2. `openSync(tmp, 'wx', 0o600)`, `writeSync`, `fsyncSync`, then `closeSync` in `finally`. On error: unlink the temp (contained), return `io-error`.
3. `linkSync(tmp, lock)`:
   - Success: `unlinkSync(tmp)`, contained and logged, so a leftover temp is swept later. Return `holder`.
   - EEXIST: `unlinkSync(tmp)` (contained). Return `contender`.
   - Any other error (link unsupported): unlink the temp (contained). Then `openSync(lock, 'wx', 0o600)`, write, fsync, close. Success returns `holder`, EEXIST returns `contender`, anything else returns `io-error`.
4. On `holder`: `lockBeat = 1`, `lastConfirmed = monoNow()`, `fencePassed = false`.

**Refresh** (holder `tick()`):
1. Temp with `lockBeat+1`, own nonce: open wx, write, fsync, close. Error goes to X13.
2. `readFileSync(lock)`: ENOENT goes to X14. Another error goes to X13. A parsed nonce that is not own goes to X14. The temp is unlinked on every non-success path.
3. `renameSync(tmp, lock)`. Error goes to X13.
4. **Before `lastConfirmed` is overwritten** (R2): if `monoNow() - lastConfirmed >= fenceMs`, set `fencePassed = true`.
5. Then `lockBeat++` and `lastConfirmed = monoNow()`. If `fencePassed`: clear it and call `onRegained` (X12).

**Poll** (contender `tick()`):
1. `readFileSync(lock)`:
   - ENOENT: `acquireAbsent()`. `holder` is X9; `contender` or `io-error` is X11.
   - Another error: X11.
2. If the bytes differ from `lastBytes` (`Buffer.equals`): store a copy and set `firstSeen = monoNow()` (X11).
3. `staleFor = max(own staleMs, min(parseDeclaredStaleMs(bytes) ?? own staleMs, DECLARED_STALE_CAP_MS))`. An empty, unparseable or v>1 lock therefore uses the own periods (C5, F27). Host, pid, `startedAt` and mtime are never read (F23).
4. If `monoNow() - firstSeen >= staleFor`, take over:
   1. Temp with a new nonce and `lockBeat:1`: open wx, write, fsync, close.
   2. `renameSync(tmp, lock)`.
   3. `readFileSync(lock)`. If the nonce reads back as own: holder, `lastConfirmed = monoNow()` (X10). Otherwise contender, with `lastBytes`/`firstSeen` reset to the read bytes and now (X11).
   
   Errors: unlink the temp (contained), X11.

**Entering contender** (X3, X6, X14, X15): `nonce = null`. Do an immediate contained read of the lock to set `lastBytes` and `firstSeen` (first sight = entry).

**`writeCheck()`** (only called on a holder):
1. `readFileSync(lock)`. ENOENT or a foreign nonce performs X15 and returns `'foreign'`. Another error returns `'io-error'`.
2. Then, if `monoNow() - lastConfirmed >= fenceMs`: set `fencePassed = true` and return `'fenced'`.
3. Otherwise return `'own'`.

**`isHolder()`**: `state === 'holder'` and not past the fence. Observing the fence also sets `fencePassed`.

**`releaseSync()`**: if the on-disk lock parses with the own nonce, `unlinkSync(lock)`. Everything is in try/catch (logged). It also clears the timer.

**`installReleaseOnSignals`**:
- `proc.on('SIGTERM', ...)` and `proc.on('SIGINT', ...)`: `lease.releaseSync()`, then `exit(128 + os.constants.signals[name])`, which is 143 / 130. It always exits.
- `proc.on('exit', () => lease.releaseSync())`.
  - This also covers the startup failures after acquisition. EADDRINUSE arrives as an unhandled server `'error'` event, an uncaught exception, and Node 24.19.0 still emits `exit` with code 1 (g1-r3 probe P1).
  - A synchronous throw from `getHttpsOptions()` reaches the catch at `server.cjs:3480-3482` and `process.exit(1)` (R3b, corrected citation).
  - A second run after a signal is harmless.

**Timers.**
- `arm()` **always clears the pending timer first**. Then:
  - holder: `timers.setTimeout(cb, refreshMs)`;
  - contender: `timers.setTimeout(cb, pollMs)`;
  - idle: nothing.
- `.unref()` when present.
- With `autoTimers:false`, `arm()` records nothing (unit tests).
- `cb = tick`, where `tick()` = `try { body() } catch (e) { log } finally { arm() }`.
- Every state change calls `arm()`. A transition inside `tick()` therefore arms, then `finally` re-arms, and clear-first keeps exactly one pending timer.

### Module `server/node/scheduleState.cjs` (about 225 lines)

**Exports.**
- Constants:
  - `STATE_NAME = '__schedule-state.json'`
  - `STATE_LIMIT_BYTES = 4 * 1024 * 1024`
  - `SWEEP_PATTERN = /^__schedule(?:-state\.json|\.lock)\.tmp-[0-9a-f]{16}$/`
- `class StateIoError extends Error { code }`.
- `encodeStateFile({rev, doc, extra})` returns a string whose members are `v`, `rev`, `doc`, then the `extra` members in their order. This is the format `{"v":1,"rev":n,"doc":{...},...unknown}`.
- `decodeStateFile(fs, filePath, limitBytes)` returns `{mode, rev, doc, extra}` or throws `StateIoError` (E1).
- `parsePutBody(body)` returns `{ok:true, value}` or `{status:400, body}`.
- `parseReadQuery(query)` returns the same shape.
- `createScheduleState({fs, saveDir, lease, limitBytes, log})` returns `{read(query), put(value), loadSync(), sweepTemps(), isLoaded()}`. It calls `lease.setCallbacks`.
- `read` and `put` are **plain synchronous functions** returning `{status, body}`, never a thenable.

**Memory.** `{loaded, mode, rev, doc, extra, maxSeenRev, writeIds: Map (insertion order, cap 64), warnedNoDirSync}`.
- `loaded` is set only by a successful `loadSync()`. It is cleared:
  - by `onAcquired` (before its load);
  - by `onLost`;
  - by any 423 for the fence (step 4 or guard);
  - by a guard 423.
- In `absent` and `unreadable` modes, memory `rev = maxSeenRev` (0 when fresh). Within one process, rev never repeats, so `?since` stays sound.

**Callbacks.**
- `onAcquired` = `loaded = false`; `loadSync()`; `sweepTemps()`.
- `onRegained` = `loadSync()`.
- `onLost` = `loaded = false`.

**`loadSync()`**: decode, then set memory and `loaded = true`, and `maxSeenRev = max(maxSeenRev, rev)`. A `StateIoError` is caught: `loaded` stays false, and one log line per error code per process.

**`sweepTemps()`**:
- `readdirSync(saveDir)` is in try/catch: log and return. This is stricter than `server.cjs:318`, which does not wrap `readdirSync` (R3a).
- Each name matching `SWEEP_PATTERN` gets `unlinkSync` in its own try/catch: log and continue. That is the per-file model of `server.cjs:320-324` (VERIFIED).
- The sweep runs **only after acquisition**, so a non-holder never deletes a live holder's temp (D0 section 4).

**`parsePutBody`**, all of:
- `kind` is one of `'change' | 'notice' | 'restore-clear'`;
- `ifRev` is a safe integer of at least 0;
- `writeId` matches `/^[0-9a-f]{32}$/`;
- `doc` is a plain object (not null, not an array);
- `replaceUnreadable` is absent, or `true` only with `kind: 'restore-clear'`.

Unknown members are ignored. Any failure gives 400 `{error, code:'schedule-bad-request'}`.

**`parseReadQuery`**: `since`, when present, matches `/^\d+$/` and is a safe integer. `writeId`, when present, is 32 hex. Otherwise 400.

**`read({since, writeId})`**:
- The source is memory if `lease.isHolder() && loaded`, otherwise `decodeStateFile` from disk. A non-holder disk read reports `rev = 0` for absent/unreadable. A `StateIoError` gives 500 `{code:'schedule-io'}`.
- `writeId` present: `{applied: writeIds.has(id), rev: applied ? writeIds.get(id) : currentRev, holder}`. The writeIds come from this process's memory, kept across a lock loss, because an applied write stays applied.
- Else, `since === currentRev`: `{same:true}`.
- Else: `{mode, rev, doc (null unless ok), holder}`, where `holder = lease.isHolder()`.

**`put(value)`**: one synchronous turn.
1. Validation already done by `parsePutBody`.
2. **Absent rule** (F28, C3). For `restore-clear` only:
   - Doc absent per memory, if `isHolder() && loaded`; otherwise per a disk decode (`StateIoError` gives 500 `schedule-io`). If absent: 200 `{rev, written:false}`. No `ensure()`, no lock.
   - An unreadable file counts as present.
3. `lease.ensure()`. An `ioError` from idle gives 500 `{code:'schedule-lock-io'}`. An acquisition inside `ensure()` has already run `onAcquired` synchronously.
4. Not `lease.isHolder()`: if this is the fence, set `loaded = false`. Answer 423 `{error:'schedule-lock', code:'schedule-lock', kind, reason:'fenced'|'not-holder'}`. Every kind is refused (P3).
5. If not `loaded`: `loadSync()`. Still not loaded gives 500 `schedule-io`.
6. `ifRev !== rev`: 409 `{code:'schedule-rev', rev, mode}`.
7. `mode === 'unreadable'` without `replaceUnreadable`: 409 `{code:'schedule-unreadable'}`.
8. Build the wrapper: `encodeStateFile({rev: rev+1, doc, extra: mode === 'ok' ? extra : {}})`. Over `limitBytes` UTF-8 bytes: 413 `{code:'schedule-too-large'}`. The read cap equals the write cap, so a file this build writes is always readable.
9. **Equal doc** (`mode === 'ok'` and `JSON.stringify(doc) === JSON.stringify(memory.doc)`):
   1. guard (step 11; no temp);
   2. record the writeId at the current rev (N5);
   3. directory sync (step 14);
   4. answer 200 `{rev, flushed:<this sync's outcome>, unchanged:true}`, or 500 `{code:'schedule-flush-failed', rev, applied:true}`.
   
   No temp, no rename.
10. **Temp**: `__schedule-state.json.tmp-<16hex>`. `openSync(tmp, 'wx', 0o600)`, `writeSync`, `fsyncSync`, then `closeSync` in `finally`. Error: unlink the temp (contained), 500 `{code:'schedule-write-failed'}`. Memory unchanged.
11. **Guard**, in this order. The temp is unlinked on every refusal.
    1. Disk decode. `StateIoError` gives 500 `schedule-io`.
    2. `lease.writeCheck()`:
       - `'foreign'`: the lease has already done X15, so `loaded = false`. 423 `reason:'lost'`.
       - `'fenced'`: `loaded = false`, 423 `reason:'fenced'`.
       - `'io-error'`: 500 `schedule-lock-io`.
    3. `'own'`, but the disk (mode, rev) differs from memory (two `unreadable` compare equal): `loadSync()`, then 409 `schedule-rev` with the reloaded rev. This is the own-nonce rule, L-f.
12. `renameSync(tmp, file)` in the same turn. Error: unlink the temp, 500 `schedule-write-failed`. Memory unchanged.
13. **Commit point A9.** Memory takes `{mode:'ok', rev+1, doc, extra}`. Record the writeId (evict the oldest beyond 64). Update `maxSeenRev`.
14. **Directory sync**: `openSync(saveDir, 'r')`, `fsyncSync`, then `closeSync` in `finally`.
    - EISDIR, EPERM or EINVAL on open or sync gives `flushed:false`, with one warning per process. Windows NTFS on Node 24.19.0 gives EPERM on the fsync (VERIFIED by probe).
    - Any other error: 500 `{code:'schedule-flush-failed', rev, applied:true}`. Memory stays advanced.
15. 200 `{rev, flushed}`.

### E. Error containment

- **E1. State-file classification** (`decodeStateFile`):

  | Observation | Result |
  |---|---|
  | `statSync` ENOENT | `absent` |
  | `statSync` other error | `StateIoError` |
  | Not a regular file | `StateIoError('ENOTFILE')` |
  | `size > cap` | `unreadable` (kept) |
  | `readFileSync` error | `StateIoError` |
  | Bytes read whole, then fail parse or the v1 shape (`v === 1`, `rev` a safe integer of at least 1, `doc` a plain object), or `v > 1` | `unreadable` |
  | Bytes read whole and pass | `ok`; other members go to `extra` |

  Only the size and content rows yield `unreadable`, so `replaceUnreadable` can only replace what D0 section 4 allows (MC-350).
- **E2.** `StateIoError` surfaces as 500 `schedule-io`:
  - in `read()`;
  - in the `put` step-2 absent rule;
  - in the step-5 load;
  - in the guard decode (11.1), where the temp is unlinked and the rename is never reached.
  
  `loadSync` contains it.
- **E3. The lease never throws.**
  - The bodies of `startIfTriggered`, `ensure`, `tick`, `writeCheck` and `releaseSync` are in try/catch.
  - Each callback call is in its own try/catch.
  - Holdership is decided by the link or wx result or the read-back, and set before any callback runs.
- **E4. State callbacks contain their own errors**: `loadSync` (E2) and `sweepTemps` (per-file, and around `readdirSync`). Inside `onAcquired`, the order is load, then sweep.
- **E5. Acquire I/O error** (anything but EEXIST):
  - in `startIfTriggered`: stay idle, no timer, startup continues;
  - in `ensure()`: stay idle, the PUT answers 500 `schedule-lock-io`, and the next PUT retries;
  - in a contender tick: X11.
- **E6. Release** is contained (E3). The signal handler always calls `exit`.
- The C3 start trigger uses `existsSync`, which returns false instead of throwing (INFERRED from the API contract).

### F. Lease transitions and timers (complete; Gate 1 r3: COMPLETE)

Invariant I12: at most one pending timer. `idle` has none, `contender` has one at `pollMs`, `holder` has one at `refreshMs`.

| # | From | Event | To | Timer | Callback | Row |
|---|---|---|---|---|---|---|
| X1 | idle | `startIfTriggered`, no trigger file | idle | none | none | T1-9u |
| X2 | idle | `startIfTriggered`, acquire | holder | arm refresh | onAcquired | T1-5k.X2 |
| X3 | idle | `startIfTriggered`, EEXIST | contender | arm poll | none | T1-5k.X3 |
| X4 | idle | `startIfTriggered`, acquire I/O error | idle | none | none | T1-13.v |
| X5 | idle | `ensure()`, acquire | holder | arm refresh | onAcquired | T1-5k.X5 |
| X6 | idle | `ensure()`, EEXIST | contender | arm poll | none | T1-5k.X6 |
| X7 | idle | `ensure()`, acquire I/O error | idle | none | none | T1-13.v |
| X8 | contender, holder | `ensure()` | unchanged | unchanged | none | T1-5k.X8 |
| X9 | contender | poll: ENOENT, then acquire | holder | poll cleared, arm refresh | onAcquired | T1-5k.X9 |
| X10 | contender | poll: stale takeover, read-back own | holder | poll cleared, arm refresh | onAcquired | T1-5k.X10, T1-4 |
| X11 | contender | poll: fresh/changed bytes; takeover read-back foreign; ENOENT-acquire EEXIST; any I/O error | contender | re-arm poll | none | T1-5k.X11 |
| X12 | holder | refresh: own nonce, rename succeeds | holder | re-arm refresh | onRegained if `fencePassed` (set by `writeCheck`/`isHolder`, or by this tick before `lastConfirmed` is overwritten) | T1-5k.X12, T1-5h |
| X13 | holder | refresh I/O error at any step | holder | re-arm refresh | none | T1-5k.X13 |
| X14 | holder | refresh: foreign nonce or ENOENT | contender | refresh cleared, arm poll | onLost | T1-5k.X14 |
| X15 | holder | `writeCheck()`: foreign or ENOENT | contender | refresh cleared, arm poll | onLost | T1-5k.X15 |
| X16 | holder | a callback throws inside X2/X5/X9/X10/X12 | holder (per bytes) | as the success row | contained | T1-13.iii, T1-13.vii |
| X17 | any | SIGTERM / SIGINT / `exit` | process ends | none armed | releaseSync | T1-10u, T1-10 |

No-transition events need no row: `writeCheck` returning own, fenced or io-error; `isHolder` observing the fence.

### `server.cjs` wiring (+75 lines; anchors VERIFIED at 61a0982e7)

- `:1-24` imports: add `const os = require('os')` and the two module requires. The sync fs functions are already imported at `:13`, but the modules receive the `fs` module object (`require('fs')`), so test preloads can patch its methods.
- After `createExportJobs` (`:334-342`), synchronously:
  1. `resolvePeriods` from `positiveIntegerFromEnv('RISU_SCHEDULE_LOCK_REFRESH_MS', 60000)`, `RISU_SCHEDULE_LOCK_STALE_MS` (180000) and `RISU_SCHEDULE_LOCK_POLL_MS` (30000) (`:28`).
  2. `scheduleLease = createScheduleLease({fs: require('fs'), saveDir: savePath, monoNow: () => performance.now(), wallNow: Date.now, randomBytes: crypto.randomBytes, hostname: os.hostname(), pid: process.pid, periods, timers: {setTimeout, clearTimeout}, log})`.
  3. `scheduleState = createScheduleState({fs: require('fs'), saveDir: savePath, lease: scheduleLease, limitBytes: STATE_LIMIT_BYTES, log})`.
  4. `scheduleLease.startIfTriggered()`.
  5. `installReleaseOnSignals({proc: process, lease: scheduleLease, exit: (code) => process.exit(code)})` (late-bound exit).
  
  All of this runs before `startServer()` (`:3447`). No `process.on` exists in `server/node` today (VERIFIED grep), and the server spawns no child (VERIFIED).
- After the limiters (`:638-710`): `scheduleRouteLimiter` (`windowMs` 60000, `max` 600, the same options object shape as its neighbours).
- After `/api/caps` (`:2258-2264`), before the `keyFileNamePattern` comment:
  - `app.get('/api/schedule/state', scheduleRouteLimiter, asyncRoute(async (req, res) => { if (!await checkAuth(req, res)) return; ... parseReadQuery, then scheduleState.read ... }))`;
  - `app.put('/api/schedule/state', scheduleRouteLimiter, authBeforeBody(checkAuth), express.json({limit: STATE_LIMIT_BYTES}), asyncRoute(...parsePutBody, then scheduleState.put...))`.
  
  Both set `Cache-Control: no-store` and send `status` and `body` as returned. They never `await` the module. Routes are registered before the final error handler (`:3274`); over-limit bodies reach its generic 413 branch (`:3311-3316`).
- Caps (`:2263`): add `scheduleState: 1, scheduleLock: 1, scheduleRunner: false`.

### Docker

- `Dockerfile:52`: `CMD ["node", "server/node/server.cjs"]`. Reasons:
  - node as PID 1 handles SIGTERM only because of the new handler: the kernel ignores default-action signals for PID 1 (INFERRED; D-1 proves it).
  - pnpm's forwarding is unverified.
  - `runserver` is exactly `node server/node/server.cjs` (`package.json:20`); `WORKDIR` is `/app`.
  - There is no HEALTHCHECK, no compose command override, and no child process.
  - Bare-host `server.sh`, `server.bat` and the README keep `pnpm runserver`.
- `.github/workflows/docker-check.yml`. In the Build image step, add `load: true` and `tags: risutanium:check`. Then:
  - **D-1 (binding)**, with `set -euo pipefail`:
    1. `docker volume create rt-save`.
    2. Seed through the real producer: `docker run --rm -v rt-save:/app/save --entrypoint node risutanium:check -e` with a script that writes `/app/save/__schedule-state.json` from `require('/app/server/node/scheduleState.cjs').encodeStateFile({rev:1, doc:{}, extra:{}})`.
    3. `docker run -d --name rt -v rt-save:/app/save risutanium:check`.
    4. Loop up to 60 s until `docker exec rt test -f /app/save/__schedule.lock`; fail if it never appears.
    5. Time `docker stop -t 20 rt` (`date +%s%N` before and after).
    6. `docker inspect -f '{{.State.ExitCode}}' rt`.
    7. `docker run --rm -v rt-save:/app/save --entrypoint sh risutanium:check -c 'test ! -e /app/save/__schedule.lock'`.
    8. Assert ExitCode = 143 and stop time under 10000 ms. Echo both values to `$GITHUB_STEP_SUMMARY`.
  - **D-2 (diagnostic, `continue-on-error: true`)**: the same steps with a fresh volume and `pnpm runserver` as the run command. Record ExitCode and time in the summary only.
- `docker-check` is **non-required** (`docs/workflow/ci-gate.md:31`, VERIFIED). **Hand-back checklist row:** "docker-check on the PR head SHA: D-1 passed (run link); D-2 values recorded". This is also a Gate 2 evidence item, and the only evidence for the MC-14372 deferral.

### `server/node/readme.md`

Add three env-var lines:
- `RISU_SCHEDULE_LOCK_REFRESH_MS`, `RISU_SCHEDULE_LOCK_STALE_MS`, `RISU_SCHEDULE_LOCK_POLL_MS`. These exist for tests. Shortening this server's stale period never shortens another process's wait, which uses the larger of its own and the declared value, capped at 30 min.

Add one systemd note:
- The server ends on SIGTERM/SIGINT with exit status 143/130. Set `SuccessExitStatus=143 130` in the unit, or a stop is reported as failed.

## Expected files and coder split

Coders run **sequentially**: one application writer per checkout. File sets are disjoint.

| Coder | File | Change | Lines |
|---|---|---|---|
| C1 | server/node/scheduleLease.cjs | new | ~230 |
| C1 | server/node/scheduleState.cjs | new | ~225 |
| C1 | server/node/server.cjs | wiring, limiter, routes, caps | +75 |
| C1 | Dockerfile | CMD (:52) | 1 |
| C1 | .github/workflows/docker-check.yml | load/tags, D-1, D-2 | +45 |
| C1 | server/node/readme.md | env vars, systemd note | +5 |
| C2 | src/ts/storage/tests/scheduleTestHarness.ts | new: recording/fault sync-fs wrapper (one ordered log; per-op, per-name fault hooks with once/persistent), fake timers (pending list, delays, `fire()` advancing the fake mono clock), real tmp dir helpers | ~140 |
| C2 | src/ts/storage/tests/nodeScheduleLease.test.ts | new unit | ~380 |
| C2 | src/ts/storage/tests/nodeScheduleStateFile.test.ts | new unit | ~380 |
| C3 | src/ts/storage/tests/nodeServerFixture.ts | `workDir?` option (used as given, never removed by `stop`); `exitStatus()` returning `{code, signal}` of the last run; `halt()` also accepts a signal name | +25 |
| C3 | src/ts/storage/tests/nodeServerFixture.test.ts:239-261 | F-D1 preload: register its no-op SIGTERM listener, then wrap `process.on`, `addListener`, `once`, `prependListener` and `prependOnceListener` to drop later `'SIGTERM'` registrations. New step: `process.kill(pid, 'SIGTERM')`, wait 1 s, assert alive; then `stop()` ends it | +12 |
| C3 | src/ts/storage/tests/nodeScheduleFaults.cjs | new preload: markers `inject-schedule-temp-write-fail` and `inject-schedule-rename-fail` in the cwd, wrapping **sync** `writeSync`/`renameSync` for `__schedule-state.json.tmp-*` | ~40 |
| C3 | src/ts/storage/tests/nodeScheduleRoutes.test.ts | new fixture | ~260 |
| C3 | src/ts/storage/tests/nodeScheduleTakeover.test.ts | new, two processes on one `workDir` | ~180 |
| C3 | src/ts/storage/tests/nodeScheduleSignals.test.ts | new, POSIX child process | ~90 |
| C3 | nodeGuardedRoutes.test.ts:152, nodeListPrefix.test.ts:139 | exact caps `toEqual` gains the three members | 2 |
| C3 | nodeBodyBeforeAuth.test.ts:135-141 | new row `S1 PUT /api/schedule/state` (JSON content type) | 1 |

After C3:
- run `pnpm check` and the targeted vitest files;
- run the mutants in a scratch copy under `%TEMP%`, never in the worktree.

Totals: production about 580 lines; tests about 1,510 lines. D0 estimated 330-450 and 600-800. The difference is error containment, the transition rows and the two-process fixture.

Unit tests are `// @vitest-environment node`. They load the `.cjs` modules with `createRequire`, as `exportJob.test.ts` does. Fixtures come from the real producer (MC-329): docs via `encodeStateFile` or a real PUT, locks via `encodeLock` or a real lease. Deliberately torn, empty or garbage bytes appear only where a row says so.

## Invariants and compatibility

- I1. `__schedule*` files are invisible to key routes, list, GC, export and restore: the `isHex` gate (`:1866`, `:2031`, `:2406`, `:2701`) and `keyFileNamePattern` (`:2273`), VERIFIED. `.bin` and `.rtb` are untouched (MC-14213, MC-175, MC-223, MC-774). An upstream server ignores `__` files (D0 section 8).
- I2. With no trigger file at start and no PUT: no lock, no timer, no fs write (C3).
- I3. Startup is never refused (MC-14213, P6).
- I4. The existing startup sweep patterns are unchanged (`:316-326`). Schedule temps start with `__` and never match them.
- I5. The read cap equals the write cap. Unreadable content is kept (MC-350).
- I6. Memory advances only at the rename (A9). A 200 follows the file and directory syncs, or reports `flushed:false`.
- I7. Every signal exits 128+n. Only an own-nonce lock is unlinked (C4).
- I8. Holder memory is read only when `loaded`.
- I9. No schedule I/O is asynchronous. `put` and `read` are atomic per JS turn.
- I10. No fs error throws out of module top level, a timer callback or a lease entry point.
- I11. `unreadable` is decided only from bytes read whole, or a regular file's size.
- I12. At most one lease timer.
- Fencing safety does not depend on the state machine: every write runs `writeCheck()` and the disk rev compare immediately before `renameSync`, and step 4 refuses non-holders (g1-r3).
- No page, Tauri or Android code changes.

## Acceptance scenarios

- A1. Write order and commit point.
- A2. Lease acquire, refresh, takeover, fence, own-nonce rule.
- A3. C3 triggers.
- A4. Signal and exit release.
- A5. Routes: auth, 409, 413, 423 per kind, `writeId`, `since`, unreadable, newer v, absent-doc restore-clear.
- A6. Caps.
- A7. Restart durability and sweep after acquisition.
- A8. `docker stop` on the image.
- A9. Memory validity across acquisition, drop and regain.
- A10. The real timer chain keeps a live holder.
- A11. Fs faults are contained.
- A12. Each transition arms exactly its target's timer.

## Required tests

Classes:
- **new rule**: proven by its mutant; there is no pre-fix reproducer, because base `61a0982e7` has no schedule routes, and a missing route does not qualify;
- **diagnostic**;
- **compatibility guard**: passes before and after.

Unit file: L = `nodeScheduleLease.test.ts`, S = `nodeScheduleStateFile.test.ts`.

Harness for the T1-5k rows: fake timers plus a fake monotonic clock. After **every** step it asserts the pending timer count (0 for idle, 1 otherwise) and the armed delay.

| Id | Scenario and assertions | Class | File |
|---|---|---|---|
| T1-4b | One shared recording sync fs. The exact log is: tmp open(wx, 0o600), write, fsync, close, state stat, state read, lock read, rename, dir open, dir fsync, dir close. Dir-sync EPERM, EISDIR or EINVAL: 200 `flushed:false`, one warning over two writes. EIO: 500 `schedule-flush-failed` `applied:true`, the file renamed, memory rev advanced, `?writeId` `applied:true`. Every opened fd closed on every path. Temp mode 0o600 on POSIX only. Equal-doc: (1) after a flush-failed commit, on a now-passing fs, it logs dir open/fsync/close and answers `flushed:true`; (2) on EPERM, `flushed:false`; (3) on EIO, 500 `applied:true`, and `?writeId` gives `applied:true`. | new rule | S |
| T1-6 | Temp write ENOSPC; rename EPERM. 500 `schedule-write-failed`, temp removed, file and memory unchanged, writeId not applied. Route: the same through the `nodeScheduleFaults.cjs` markers. | new rule | S; Routes |
| T1-5a | Lock mtime set 1 h back (`utimesSync`), `startedAt` old, foreign pid and host. Not taken at 179 s, taken at 180 s of fake monotonic time after first sight. Wall clock +1 h with monotonic +10 s: not taken. A whitespace-only byte change keeping nonce and `lockBeat` resets the count. | new rule | L |
| T1-5b | Holder refreshing for 10 min; a second lease contending every 30 s never takes over; writes pass throughout | new rule | L |
| T1-5c | Absent lock acquired at once. A lock created between the existence read and the link (hook) leaves it contender, with **no** `__schedule.lock.tmp-*` left. | new rule | L |
| T1-5j | Two contenders take over one stale lock, interleaved after the first rename: exactly one holder | new rule | L |
| T1-5d | Foreign nonce written: the next PUT gives 423 `lost`, no rename. A foreign nonce, then a refresh tick: the lock bytes stay foreign and the next PUT gives 423. | new rule | S, L |
| T1-5e | Own nonce, disk rev made ahead via `encodeStateFile`: 409, `renameSync` never called, GET shows the disk rev | new rule | S |
| T1-5g | Zero-byte lock and truncated JSON: not taken at 179 s, taken at 180 s | new rule | L |
| T1-5h | The clock starts at acquisition and no refresh succeeds: a write passes at 119 s and gives 423 `fenced` at 120 s. During the fence the disk doc is rewritten at rev+1 under its own nonce (`encodeStateFile`). (h1) No request during the fence. (h2) One PUT refused at step 4 during the fence. After the lift refresh (X12): GET returns rev+1 with **no** state `stat`/read in the log during that GET, and a restore-clear clears it. | new rule | S |
| T1-5i | Declared 600 s: not taken at 599 s, taken at 600 s. Declared 10 h: taken at 1800 s, not at 1799 s. Declared 60 s: own 180 s. A `v:2` lock declaring 600 s: taken at 180 s. | new rule | L |
| T1-5k.X2/X3/X5/X6/X8 | Each start or `ensure()` into its target arms 60000 (holder), 30000 (contender) or nothing. `ensure()` on contender or holder adds no timer. | new rule | L |
| T1-5k.X9 | Contender; the lock is unlinked; the poll fires. Holder, poll cleared, next timer at 60000. Then 10 refreshes over 10 min (`lockBeat` +10) and a write passes at 10 min. | new rule | L |
| T1-5k.X10 | Contender; bytes unchanged for 180 s; takeover. The same assertions as X9. | new rule | L |
| T1-5k.X11 | Fresh bytes, changed bytes, takeover read-back foreign, ENOENT-acquire losing to EEXIST, read EIO: each leaves one poll at 30000 | new rule | L |
| T1-5k.X12/X13/X14/X15 | Refresh success re-arms 60000. A refresh I/O failure re-arms 60000 and the next succeeds. A foreign nonce at refresh, or at the guard: refresh cleared, poll at 30000, `onLost` ran (the next GET reads disk). | new rule | L, S |
| T1-5f | Real processes. Env: refresh 200 ms, stale 3000 ms, poll 100 ms. A holds; B starts on A's `workDir` (ready: startup never refused). Run 10 s. A's nonce is unchanged, `lockBeat` grew by at least 25, a PUT to A gives 200, B gives GET `holder:false` and PUT 423. Per-test timeout 60 s. | new rule | Takeover |
| T1-4 | Env: refresh 200 ms, stale 1000 ms, poll 100 ms. The holder writes rev 3; hard halt; seed a stray `__schedule-state.json.tmp-0123456789abcdef`; restart. Before stale: GET `mode ok` rev 3, PUT 423, stray still present. After the takeover: PUT 200 and the stray is gone. Keep running 3 s (more than 3 fence periods): a second PUT gives 200 and `lockBeat` grew by at least 5. A contender started beside a live holder never removes a seeded temp. Per-test timeout 60 s. | new rule | Takeover |
| T1-9u / T1-9 | Unit: no trigger and no PUT over 10 min of fake time: no fs write in the log, 0 timers; GET reads only. Fixture (short periods, 2 s of GETs): no lock file. The first PUT creates the lock. With a doc present at start and the lock removed between runs, a fresh-nonce lock exists before the first request. | new rule | L; Routes |
| T1-10u | Fake `proc` (EventEmitter) and a real tmp lock. (a) SIGTERM: own lock unlinked, `exit(143)`. (b) SIGINT: `exit(130)`. (c) Foreign lock: byte-identical, `exit(143)`. (d) Idle: `exit(143)`, no fs write. (e) `exit` event: own lock unlinked, foreign kept. (f) `unlinkSync` throws: `exit(143)` still called. | new rule | L |
| T1-10 | POSIX only (`describe.skipIf(win32)`; on Windows `kill` is TerminateProcess). Real server child. Holder SIGTERM: exit code 143, lock gone. SIGINT: 130. Foreign lock: 143, lock kept. Idle: 143. | new rule | Signals |
| T1-11 | A doc at rev 3 with a non-empty member is on disk at start. The first request GET gives `mode ok`, rev 3. On a fresh start, the first request is a restore-clear: 200 rev 4, not `written:false`. | new rule | S; Routes |
| T1-12 | A contender takes over inside `tick()` with the disk at rev 5. The following GET and restore-clear see rev 5 and clear it. `put()` and `read()` return values with no callable `then`, for every status class. | new rule | S |
| T1-13.i | Unit: `statSync` EIO on the state path, plus a seeded stray `__schedule-state.json.tmp-0123456789abcdef`. `startIfTriggered` does not throw; state holder, `loaded:false`, the stray is **gone** (the sweep ran); `read()` gives 500 `schedule-io`. Fixture: a directory named `__schedule-state.json`; the server becomes ready; GET 500 `schedule-io`; a lock exists. | new rule | S; Routes |
| T1-13.ii | `readFileSync` EIO on the state path over a valid `encodeStateFile` doc. A `restore-clear` with `replaceUnreadable` gives 500 `schedule-io`, the bytes are identical, `renameSync` is never called. Fixture directory case: 500, support only. | new rule | S |
| T1-13.iii | Contender tick takeover with `readFileSync` EIO on the state path. `tick()` returns, state holder, one timer at 60000, `loaded:false`. With the hook removed, the next PUT loads at step 5 and answers against the true rev. | new rule | S |
| T1-13.iv | `unlinkSync` EPERM on one of two stray temps during the sweep: the other is removed; acquisition and startup stand | new rule | S |
| T1-13.v | `linkSync` and `openSync` wx on the lock throw EACCES: `startIfTriggered` returns, idle, 0 timers; the PUT gives 500 `schedule-lock-io`. With the hook removed, the next PUT acquires (X5) and writes. | new rule | S |
| T1-13.vi | `readdirSync` throws in the sweep: logged; acquisition and load stand | new rule | S |
| T1-13.vii | A lease with a throwing `onAcquired` stub: X9 and X10 return normally, state holder, one timer at 60000 | new rule | L |
| T1-13.viii | Link succeeds, then the temp `unlinkSync` throws EPERM once: holder, timer at 60000, and the leftover temp is gone after the `onAcquired` sweep | new rule | S |
| R-1 | Stale `ifRev`: 409 with the current rev; file unchanged | new rule | Routes |
| R-2 | GET without auth: 400. PUT without auth with a large declared body: refused before the body (the new `nodeBodyBeforeAuth` row). Before S1 the path answers 404, so the row fails before the change. | new rule | Routes, BodyBeforeAuth |
| R-3 | A body of 4 MiB + 1: 413 JSON. A wrapper over the cap (large `extra` seeded via `encodeStateFile`): 413 `schedule-too-large` | new rule | Routes, S |
| R-4 | Non-holder B: `change`, `notice` and `restore-clear` (doc present) each give 423 naming the kind. `restore-clear` with the doc absent on a fresh `workDir` gives 200 `written:false` and creates no lock file. | new rule | Takeover |
| R-5 | `?writeId` of an applied write gives `{applied:true, rev}`; an unknown id gives `applied:false`; the 65th write evicts the first; `?since=rev` gives `{same:true}` | new rule | Routes, S |
| R-6 | Garbage bytes, a `v:2` file and an oversize regular file: GET `mode unreadable`, bytes kept. PUT `change`: 409 `schedule-unreadable`, unchanged. `restore-clear` + `replaceUnreadable`: v1 written at rev `maxSeenRev+1`. `replaceUnreadable` with `change`: 400. | new rule | Routes |
| R-7 | Unknown wrapper members survive two writes, ordered after `doc` | new rule | S |
| R-8 | Caps carry `scheduleState:1`, `scheduleLock:1`, `scheduleRunner:false` | new rule | Routes |
| R-9 | Equal doc: 200 `unchanged:true`, rename never called; the guard still runs (a foreign nonce gives 423) | new rule | S |
| D-1 | `docker stop` on the image: ExitCode 143, under 10 s, lock gone | new rule (native, CI) | docker-check |
| D-2 | The same under `pnpm runserver` | diagnostic | docker-check |
| F-D1 | The child survives a bare SIGTERM for 1 s; `stop()` still ends it; `workDir` removed | diagnostic (now non-vacuous) | nodeServerFixture.test.ts |

### Neighbour tests that must stay green (compatibility guards, pass before and after)

- Caps pins, edited: `nodeGuardedRoutes.test.ts:152`, `nodeListPrefix.test.ts:139`.
- Caps readers (`toMatchObject`), unedited: `nodeExportRoutes.test.ts:725,733`, `nodeProxyPolicy.test.ts:242-247`, `nodeUploadRoutes.test.ts:777-780`, `nodeServerRoutes.test.ts:143+`.
- Startup sweep: `nodeUploadRoutes.test.ts:783-819`.
- `nodeRoutesUnchanged.test.ts`.
- `nodeServerFixture.test.ts`, edited per F-D1.
- `nodeLiveServer*.test.ts`: `extractServer` copies every `.cjs` (`nodeLiveServerFixture.ts:1002-1012`).
- `nodeBodyBeforeAuth.test.ts`.
- `nodeWriteFaults.cjs` users: its writeFile hook would match `.tmp-` names but is async-only. Its rename predicate excludes `__` names (`:52`). The schedule code is sync and no schedule test loads it.
- No test pins the full route list (grep, VERIFIED).

## Mutants to kill

Each mutant breaks one rule. Compound mutants remove every containment layer on their path (R1).

| Mutant | Must fail |
|---|---|
| Directory sync removed; moved before the rename; file fsync removed; lock check before the temp fsync | T1-4b |
| Dir-sync EPERM gives 500; memory advanced after the dir sync; warning every write; equal-doc answers `flushed:true` without a sync; equal-doc writeId recorded after the sync | T1-4b |
| Temp/rename failure advances memory or records the writeId | T1-6 |
| Staleness at first read (mtime or `startedAt`); by wall clock; by parsed fields; `>` instead of `>=` | T1-5a, T1-5g |
| No refresh | T1-5b |
| Plain `writeFileSync` instead of link/wx; contender keeps its temp on EEXIST | T1-5c |
| Takeover without read-back | T1-5j |
| No nonce check in the guard; refresh renames without its nonce re-read | T1-5d |
| No on-disk rev compare; rename on mismatch | T1-5e |
| No self-fence; fence at `staleMs`; `lastConfirmed` set only on refresh | T1-5h |
| `onRegained` not fired; `fencePassed` not set by the tick before the overwrite | T1-5h (h1) |
| Step-4 fenced refusal keeps `loaded`, **and** `onRegained` not fired | T1-5h (h2) |
| Declared periods ignored; uncapped; honoured for `v:2` | T1-5i |
| Holder timer not re-armed; armed with `staleMs`; failed refresh stops the chain | T1-5k.X12/X13, T1-5f |
| Takeover or ENOENT-acquire in `tick()` keeps the poll or arms nothing | T1-5k.X9/X10, T1-4 |
| `arm()` does not clear first, or `ensure()` arms a second timer | T1-5k (pending-count invariant) |
| Lock taken at start with no trigger; first PUT does not acquire | T1-9u, T1-9 |
| No release on a signal; foreign lock released; no `exit` listener; a `releaseSync` throw skips `exit` | T1-10u, T1-10 |
| Sweep at startup without acquisition; sweep never | T1-4 |
| Compound: `onAcquired` skips the load **and** `read()` ignores `loaded` | T1-11, T1-12 |
| Compound: `onAcquired` skips the load **and** the absent rule ignores `loaded` | T1-11 |
| `put` made `async` | T1-12 |
| `loadSync` catch removed (sweep skipped) | T1-13.i (stray assertion) |
| Compound: `loadSync` catch removed **and** the lease callback wrapper removed | T1-13.i (throws; fixture never ready) |
| I/O error decoded as `unreadable` | T1-13.ii |
| Compound: the callback wrapper **and** the `tick()` body catch removed | T1-13.vii |
| Sweep aborts at the first unlink error | T1-13.iv |
| `readdirSync` unwrapped | T1-13.vi |
| Acquire I/O error throws, or leaves a contender with a timer | T1-13.v |
| Every acquire exception mapped to idle | T1-13.viii |
| `ifRev` not compared | R-1 |
| A non-holder accepts `notice` or `restore-clear`; an absent-doc restore-clear acquires the lock | R-4 |
| writeId not recorded; cap not 64 | R-5 |
| Unreadable overwritten by `change`; `v:2` read as ok; size cap not checked on read | R-6 |
| Extra members dropped | R-7 |
| Wrapper cap removed | R-3 |
| Equal doc renames; equal doc skips the guard | R-9 |
| Caps member missing | R-8 |
| `CMD` left on pnpm (only if D-2 shows 137) | D-1 |

Equivalent and not claimed: "`onAcquired` defers the load (`setImmediate`)", and single-layer containment removals other than those listed.

## Risks and trade-offs

Gate 2 `opus-reviewer` examines these changed critical contracts:
- **C-1. Durability and commit order.**
  - Order: temp fsync, guard, rename, directory fsync.
  - A9 memory advance.
  - writeId truth on every failure class.
  - No `fs.promises` in either module, and no `await` around `put`/`read`.
  - Failure scenarios: F3 (power loss after a 200), F9 (disk full or fsync stall), a crash between the rename and the directory sync.
- **C-2. Lock fencing.**
  - The nonce re-check and the rev compare in the same turn as `renameSync`.
  - The fence and `fencePassed`.
  - Raw-bytes staleness on the monotonic clock.
  - The link/wx acquire.
  - The takeover read-back.
  - Failure scenarios: F16, F27, F4, L-f(c), L-e.
- **C-3. Persisted format v1**: unknown members kept, unreadable kept, symmetric cap, rev uniqueness through `maxSeenRev`.
- **C-4. Process lifecycle**: the handler always exits; the `exit` listener; node as PID 1.
- **C-5. Error containment**: E1-E6, the transition table, I10-I12.

Trade-offs and limitations:
- **Synchronous I/O stall.**
  - On the PC (best case), a 4 MiB write costs 76-134 ms (Gate 1 r2 rerun); a typical doc of a few KB costs 3-5 ms.
  - On SD media it is INFERRED at about 1 s at the cap.
  - An fsync stall (F9) freezes every route, proxy streams included, for its duration.
  - Accepted, because writes are rare and the maintainer's perf bars are soft (2026-12-05). The bounded fallback, "prepare async, commit sync", is not planned.
- **Windows rename over a target another process holds open** fails with EPERM (g1-r1 probe). There is no retry, because a synchronous retry would block the event loop. The effect is a retryable 500 or one failed refresh, and only with a second server process present.
- **Own nonce on disk while not holder.** This happens when the takeover read-back throws, or the wx-fallback fsync fails. The process then waits its own bytes out to stale (about 3 min, liveness only). Remembering its last written nonce is declined for S1 and is a follow-up candidate.
- **Non-holder GET** parses the disk doc on every poll, during the F4 window only. A memo is an S2 candidate.
- systemd needs `SuccessExitStatus=143 130` (readme).
- Accepted limitations carried: L-e, L-f (worst case one lost 200), L-g (an unclean stop waits about 3 min; Windows console close, `docker kill` and OOM included).

## S2 server contract

- **Caps**: `scheduleState:1` (S1+ server), `scheduleLock:1` (lease protocol version), `scheduleRunner:false`.
- **GET** answers:
  - `{mode:'ok'|'absent'|'unreadable', rev, doc|null, holder}`;
  - `{same:true}`;
  - `{applied, rev, holder}`;
  - 400;
  - 500 `schedule-io`.
- **PUT** body: `{kind:'change'|'notice'|'restore-clear', ifRev, writeId, doc, replaceUnreadable?}`.
- **PUT** answers:
  - 200 `{rev, flushed}`, `{rev, flushed, unchanged:true}` or `{rev, written:false}`;
  - 400 `schedule-bad-request`;
  - 409 `schedule-rev` (`{rev, mode}`) or `schedule-unreadable`;
  - 413;
  - 423 `{code:'schedule-lock', kind, reason:'not-holder'|'fenced'|'lost'}`;
  - 500 `schedule-io`, `schedule-lock-io`, `schedule-write-failed`, or `schedule-flush-failed` (`{rev, applied:true}`).
- The page keeps `restoreGen`, the clear's contents and `decode`.

## Premises

| Premise | Status |
|---|---|
| Write order, guard, A9, dir-sync codes, writeId set of 64 | INHERITED FROM SIZING (D0 sections 3-4); Windows EPERM REOPENED (probe) |
| Lease rules C3-C5, F23, F24, own-nonce, release, startup never refused | INHERITED FROM SIZING (D0 section 5; P3, P6, MC-14213) |
| `__` names invisible to key routes | REOPENED, VERIFIED (`server.cjs` anchors above) |
| No `process.on`, no child process in `server/node` | REOPENED, VERIFIED |
| Dockerfile, compose, `runserver`, no HEALTHCHECK | REOPENED, VERIFIED |
| docker-check non-required; CI on ubuntu | REOPENED, VERIFIED (`ci-gate.md:31`, `ci.yml:66-71`, `docker-check.yml:32-35`) |
| EADDRINUSE emits `exit`; a timer throw is fatal | INHERITED from g1-r3 probes P1, P2 |
| Sync write cost | INHERITED from g1-r2 E1 and my own scratch probe |
| `existsSync` never throws | INFERRED (API contract) |

## Open items

1. Error behaviour, accepted at Gate 1 r1, r2 and r3:
   - (a) a lock or state I/O error answers 500 (`schedule-lock-io` / `schedule-io`), not 423;
   - (b) a non-restore PUT on an unreadable file answers 409 `schedule-unreadable`;
   - (c) caps report `scheduleLock:1` as the protocol version;
   - (d) SIGHUP is not handled (L-g).
2. T1-1, T1-3 and T1-7 are listed in D0 only as "unchanged rows" (`D0-DESIGN.md:377`) and are defined nowhere, so they are dropped. T1-2 maps to R-1, T1-6 to T1-6, T1-8 to R-8. The PR session writes this record line in `Agents/stages/2450/STAGE_HANDOFF.md`.
3. Docker remains UNMEASURED after S1 on:
   - arm64 (multi-arch publish);
   - Docker Desktop, podman and rootless;
   - `docker compose down` (INFERRED to be the same SIGTERM);
   - Pi;
   - `docker stop` under load near the grace period.
   
   The child-process test T1-10 is not Docker evidence.
4. The hand-back checklist row for D-1 (see Docker) is mandatory, because docker-check is non-required.

Artifacts: this file only. Nothing was written in any repository.
