# MC entries from nodes1 (Node always-on S1, #2450)

Block MC-14480..MC-14489 (lane A). Lane A folds this file into Maintainer-Context. MC-14482..MC-14489 unused.

### MC-14480 — The Docker image runs node directly; the `docker stop` measurement moves to a binding CI step, 2026-12-21

Kind: scope cut

- Tag: decisions. Session decision under D0 section 9 ("S1 changes `CMD` to run node directly if the signal does not arrive"); no maintainer question was needed (packaging, no product trade-off; Gate 1 accepted it). S0 could not measure `docker stop` (no daemon, MC-14372), so S1 does not wait for a measurement: `Dockerfile` runs `node server/node/server.cjs` (the same command `pnpm runserver` runs, `package.json`), and `.github/workflows/docker-check.yml` gains step D-1 (binding: exit status 143, stop under 10 s, own lock removed) and D-2 (diagnostic: the old `pnpm runserver` form). `docker-check` is not a required check (`docs/workflow/ci-gate.md`), so the PR hand-back carries the run link for D-1.
- Deferred part: arm64 images, Docker Desktop, podman, rootless Docker, `docker compose down` and a stop under load remain UNMEASURED; follow-up is the S4a Docker packaging ticket.

### MC-14481 — S1 error behaviour on the schedule routes and the signal handler, 2026-12-21

Kind: scope cut

- Tag: decisions. Session decisions, accepted at Gate 1 (r1 to r3, `Agents/stages/2450/g1-r*.md`); none is a product choice. A lock or state-file I/O error answers 500 (`schedule-lock-io` for the lock, `schedule-io` for the state file), never 423 ("another server") and never "unreadable", so a read error can never let `replaceUnreadable` overwrite a valid document (MC-350). A non-restore PUT on an unreadable file answers 409 `schedule-unreadable`. `GET /api/caps` reports `scheduleLock: 1` (the lease protocol version) and `scheduleRunner: false`. SIGTERM and SIGINT release the lease and exit 128+signal; SIGHUP is not handled, so a Windows console close leaves a lock that waits out the stale period (D0 L-g).
- Deferred part: SIGHUP handling and Windows console-close release; follow-up is the S4a supervisor ticket.
