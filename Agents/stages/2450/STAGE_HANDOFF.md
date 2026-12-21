# Stage handoff: #2450 S1 (Node always-on, part of #2395)

Branch `claude/nodes1` off `origin/main` `61a0982e7`. Plan: `Agents/stages/2450/PLAN.md` (Gate 1: r1 and r2 [REJECT], r3 [EDITORIAL]; verdicts `g1-r1.md` to `g1-r3.md`). MC entries: `Agents/mc/nodes1.md` (MC-14480, MC-14481).

## What S1 built
- `server/node/scheduleLease.cjs`: lease lock `save/__schedule.lock` (nonce, `lockBeat`, declared periods capped at 30 min, raw-bytes staleness on the monotonic clock, link/wx acquire, takeover with read-back, refresh, self-fence at `staleMs - refreshMs`, SIGTERM/SIGINT release of an own-nonce lock then exit 128+n).
- `server/node/scheduleState.cjs`: `save/__schedule-state.json` wrapper v1 (unreadable kept, 4 MiB cap), serialised synchronous write (temp fsync, guard, rename = commit point, directory fsync), last 64 `writeId`s, error containment (an I/O error never reads as unreadable), temp sweep after acquisition.
- `server/node/server.cjs`: wiring, `scheduleRouteLimiter` (600/min), `GET` and `PUT /api/schedule/state`, caps `scheduleState:1, scheduleLock:1, scheduleRunner:false`.
- `Dockerfile` `CMD` runs node directly; `docker-check.yml` steps D-1 (binding) and D-2 (diagnostic). Readme: env vars and the systemd exit status note.
- Tests: `nodeScheduleLease`, `nodeScheduleStateFile`, `nodeScheduleRoutes`, `nodeScheduleTakeover`, `nodeScheduleSignals` (POSIX only), `scheduleTestHarness.ts`, `nodeScheduleFaults.cjs`; fixture additions in `nodeServerFixture.ts`; F-D1 preload fix; three neighbour edits.

## For S2 (the server contract it consumes)
See the "S2 server contract" section of `PLAN.md`.

## Test row mapping
D0 lists T1-1, T1-3 and T1-7 only as "unchanged rows" (`D0-DESIGN.md:377`) and defines them nowhere, so S1 drops them. T1-2 maps to R-1, T1-6 to T1-6, T1-8 to R-8.

## Gate 2
`opus-reviewer` verdict [EDITORIAL] (`g2-r1.md` in the session scratch folder; two record fixes applied). Required before merge: a `docker-check` run on the PR head with D-1 passing (link in the PR), and ubuntu CI showing the Signals file and F-D1 ran and passed.

## Unresolved
- D-1 and D-2 run only in CI (`docker-check` is not a required check): the PR hand-back must link a D-1 pass.
- UNMEASURED: arm64 image, Docker Desktop, podman, rootless Docker, `docker compose down`, a stop under load.
- POSIX-only rows (T1-10, F-D1) were skipped on the Windows host; CI ubuntu shards run them.
- `nodeLiveServer.test.ts` showed 4 `Cannot find module 'express'` failures in this worktree (extracted base build without `node_modules`); CI is the check.
- Windows: a non-holder reading the state file can make the holder's rename fail with EPERM (a transient 500); named as a risk, no retry.
