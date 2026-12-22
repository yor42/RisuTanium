# Stage handoff: S3a-2 (page half of Node always-on S3a, #2452, part of #2395)

Branch `claude/nodes3a2` off `origin/main` `6191496ce`. The server half S3a-1 (#2652) is merged. `nodeCommandsOpen()` stays false in production (MC-14540), so nothing here is reachable until S4b.

## What shipped
- **Runner page** (`#risu-runner` on a Node server only, `S/runnerPage.ts`): `__risuRunner` hooks (`enrol`, `tick`, `bootId`, `state`, `reason`, `prompts`, `notices`), headless dialogs, enrol at the auth check (never sets a password or logs in), the page's only reload `requestRunnerReload` (30 s spacing, held-ticket deferral).
- **No-commit mode** (`saveLoop.ts`): a `withheld` pass after the park decision and before planning; no `port.saved`, marks dropped. `withCurrentTree` (locked fresh commit-key read, 30 s bounded acquire) proves a tree current for the dead-reply discard. Boot skips the server writers (`bootstrap.ts`).
- **Boot policy** (`runnerBootUi.ts`, `bootDispatch.ts` `openOnly`): only an existing store2 profile opens; every other row ends `blocked` with `runner-refused`.
- **Runner start** (`scheduledRunBoot.ts`, `nodeRunnerTransport.ts`, `nodeRunnerPoll.ts`): GET runner, `isMe` role, 30 s heartbeat (403 `replaced` stops it), 2 s cancel/restore poll while a ticket is held, save-loop observer.
- **Run path** (`scheduledRun.ts`): append-then-settle delivery to the outbox (header line fixed at first build, retried with the same bytes), tool-free, usage carried in the record; pre-claim skips `runner-plugin-model` (MC-14956), `key-reference`, `stamp-unknown`, `outbox-full`.
- **Intake** (`scheduleIntake.ts`, `nodeIntakeHost.ts`, `nodeOutboxDrain.ts`): `node-text` read rule, dead-reply discard (MC-14950), dropped drain (MC-13930), triggers at boot, visible and revision change. Android intake unchanged.
- **Export** (`exportScheduledReplies.ts`): the Node backup warning (MC-14952).
- **Server** (`server.cjs`, `runnerWriteGuard.cjs`): runner-key 403 `runner-read-only` on 12 handler sites / 14 routes, batch remove refused whole, `checkAuth` stashes the key hash, `${NAME}` substitution refused for the runner key.
- 7 new en keys with all 7 locales.

## Decisions
MC-14950..14956 in `Agents/mc/nodes3a2.md`.

## Gates
Plan: `PLAN-S3a2.md` r1, `-r2`, `-r3`. Gate 1: r1 [REJECT] (F1-F5), r2 [REJECT] (F6 plugin consent), r3 [EDITORIAL]. Gate 2: r1 [REJECT] (export undecided, reload timer drop, missing D0 rows), r2 [REJECT] (reload replay for a short hold, failed caps read read as no outbox, undecided default timed out two backup suites), r3 [EDITORIAL] (one lazy cast, fixed). Verdicts: `g1-S3a2-r1..r3.md`, `g2-S3a2-r1..r3.md`.

## Evidence
P-1 probe (scratch, outside the repo; `%TEMP%\nodes3a2\probe\P1-RESULT.md`): 30 min idle, descending chat edits, guard on, and an empty store gave zero runner write-class requests and zero 403; empty store ended `blocked/runner-refused`. Phase B2 (a parking restore) was not exercised.

## Limitations (PR body)
L-i (MC-14951), L-l, L-n, L-p, L-f, the heartbeat-500 editorial (all from S3a-1/D0); B2 not exercised (S4a soak); T3-25 is a compatibility guard on the real server and committer, not through `dispatchStore2Boot`; a replaced runner (heartbeat 403) stops starting runs but does not abort in-flight ones; the `withCurrentTree` park checks are defence in depth (one mutant survives by redundancy); a runner started with the switch off never starts its loop later (moot while commands are closed; record for S4b); an append that landed but whose answer was lost shows `not-delivered` to the viewer and the reply is imported later; the stale-account reload at boot is not routed through `requestRunnerReload`; a malformed (not I/O-failing) binding counts as not-runner for substitution (proportional guard).

## For S3b / S4a / S4b
- I-10 server widening (append `exception-report`, `needs`) and I-17/I-18 are not built (MC-14955); #2570 runner self-import stays a follow-up; `RUN_NOW_SKIP_REASONS` does not list `runner-plugin-model` (S4b when commands open).
- Real plugin-model support on the runner (MC-14956) needs a follow-up issue.
- S4a: end-to-end soak and runner-key write count; B2 restore case; headless `visible` (P-6).
- `server.cjs` hunks are in-handler only; the nodews session edits the same file.

## CI
First head `a9ef6fc6f` was red: `alertPrompts.ts` imported `STALE_ACCOUNT_NOTICE_ACK` from `alert.ts`, a cycle that dragged `characters` and `avatarThumb` into every suite that mocks `globalApi` or stores, so 14+ test files failed to load. Fixed in `a959436bc` (the constant lives in `alertPrompts.ts`, `alert.ts` re-exports it). CI on that head is green; shard 1 hit one vitest teardown error (`bootstrap.characterIds.test.ts`, "Closing rpc while onUserConsoleLog was pending") on its first attempt and passed on the automatic re-run (flake, not reproduced locally in 3 runs).
