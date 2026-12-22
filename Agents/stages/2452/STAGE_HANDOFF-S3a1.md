# Stage handoff: S3a-1 (server half of Node always-on S3a, #2452, part of #2395)

Branch `claude/nodes3a1` off `origin/main` `16462eb4e`. Server only; no page file changed; `nodeCommandsOpen()` stays false (MC-14540). The PR refs #2452 (S3a-2, the page half, is still to build).

## What shipped
- `server/node/scheduleOutbox.cjs`: outbox record v1 under `save/__schedule-outbox/`, append in the D-2 order, both consume forms, classification `deliver`/`dropped`/`unreadable`, caps 256 / 64 MiB, ranged body read, list with `class` filter. An absent outbox directory reads as empty.
- `scheduleState.cjs`: server-owned wrapper member `outboxEpoch`, renewed at a committed `restore-clear` and on a put from an absent or unreadable doc; epoch moves only at the rename. Eight exact-text guards in `nodeScheduleStateFile.test.ts` were updated deliberately.
- `scheduleRunnerBinding.cjs`: pairing code mint (request file), enrol (keys first, then binding), heartbeat, unpair, `scheduleRunnerPaired()`; `knownKeys.cjs`: one atomic known-keys writer (also used by login, which now writes before registering the key in memory: a regression fix, R-LOGIN `nodeLoginKeyWrite.test.ts`).
- `server.cjs`: `verifyToken` split (`requireKnown:false` at the heartbeat only: 403 `replaced` for known-unbound and never-known keys), routes `GET/DELETE /api/schedule/runner`, `POST .../runner/heartbeat`, `POST .../runner/enrol` (own limiter, loopback socket), `POST/GET /api/schedule/outbox`, `GET .../outbox/:key/body`, `DELETE .../outbox/:key`; caps `scheduleOutbox:1` and live `scheduleRunner`; fail-closed 500 `schedule-runner-io`.
- Readme: pairing files, operator unpair path (also remove every occurrence of the old key hash from `__known_public_key_hashes.json`).

## Decisions
MC-14655..14660 in `Agents/mc/nodes3a1.md`. Maintainer rulings: unpair route plus operator path; fixed caps; heartbeat 403 for a replaced key; unreadable binding reads not paired; `outboxFull` at exactly the caps.

## Gates
Plan: `PLAN-S3a1.md` (r2) and `PLAN-S3a1-addendum.md`. Gate 1 r1 [REJECT] (enrol order, Q-1 design, ruling tests, login reproducer), r2 [EDITORIAL]. Gate 2 r1 [REJECT] (readme unpair wording, expiry test), r2 [REJECT] (socket-address and holder-check tests), r3 [APPROVE]. Verdicts: `g1-S3a1-r1/2.md`, `g2-S3a1-r1/2/3.md`.

## Limitations to record (PR body)
- L-p: enrol over, or unpair of, an unreadable binding cannot name the previously bound key; it stays known with viewer rights until its hash is removed from the known-keys file by hand (MC-14659). Same for a hand unpair.
- L-f (S1's accepted window) is inherited by the outbox.
- A heartbeat's second binding read can turn a transient I/O error into the generic 500 (editorial, fail-closed).

## For S3a-2 (page)
- Backstop for the runner key (decoded key name, remove batch refused whole, `/api/export/*`, upload begin/commit/abort and touch check auth in-handler) ships in S3a-2 after the P-1 probe (#2614 I-6/I-16). S3a-1 provides `isRunnerKey` / `checkRunnerKey` / `checkViewerKey` only.
- Append answers: 200 `{exists:true}`, 409 `schedule-outbox-conflict|stale|full|unreadable doc`, 409 `schedule-rev`, 423, 500 `schedule-io|lock-io|flush-failed|write-failed`; retry-the-same-bytes meaning for `schedule-rev` and `schedule-io`.
- `GET /api/schedule/runner` answers `isMe`, `heartbeatAgeMs`, `zone`, `outboxFull`; a binding I/O error answers 500 `schedule-runner-io`.
- Server append accepts only `kind:'reply'` and no `needs` tokens; S3b (#2614 I-10) needs a small server change to allow `exception-report` and `needs`.
- Questions Q3, Q4, Q5 of SIZING section 6 are still open for S3a-2.
- Follow-ups: runner self-import (#2570), conversation merge (#2571), `substituteReferences` refusal for a paired runner.
