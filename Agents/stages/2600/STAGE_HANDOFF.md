# Stage handoff: #2600, durable pause B1

Next stages: #2601 (B2, the page: card, list, answers, notification) and #2602 (B3, continuation). Start B2 only after asking the maintainer (MC-3622).

## What this PR delivers

A scheduled run on the user's own Node server can store one folder change that no saved permission covers, end as `failed: paused`, and run that change once after a signed-in page has approved it. **It is switched off:** `bootNodeRunner` does not supply the `pauses` seam, so no production path creates, resumes or lands a waiting call. Test G1 in `nodeRunnerBoot.test.ts` pins that.

Active from this PR on, without the seam:
- the server routes and `schedulePause: 1` in `/api/caps`;
- the outbox token `paused-call` and the consume rule that removes a waiting entry before its record;
- the page intake and the drain's restore notice;
- pausing a schedule item of kind `run` raises its `updatedAt`.

## Decisions

- Maintainer: MC-16410 to MC-16417 and MC-16419 in `Agents/mc/pauseb1.md`. The time limit (MC-16418) is in `foldertimeout.md`, the dead folder ruling (MC-16500) in `deadfolders.md`.
- Architecture: `DESIGN.md` (r3.4). `CHECKLIST.md` wins over it where they differ; `CHECKLIST-ANSWERS.md` says how each item was met.
- Core rules: an approval counts only for the question it names and only while the permissions are those the page was shown (`auth`); a claim is durable before the call is sent; a recorded call is sent at most once; each pause gives one landing record or one restore notice.

## Changed files

- Server: `server/node/schedulePauses.cjs` (new), `server.cjs`, `scheduleOutbox.cjs`.
- Gate (`src/ts/process/mcp/`): `toolAuthorize.ts`, `toolAudit.ts`, `unattended.ts`; `src/ts/process/request/toolLoop.ts`.
- Runner and page (`src/ts/process/utility/schedules/`): `pausedCall.ts` and `nodePauses.ts` (new), `scheduledRun.ts`, `unattendedRun.ts`, `nodeRunnerTransport.ts`, `scheduleRunRule.ts`, `scheduleStore.ts`, `scheduleIntake.ts`, `nodeOutboxDrain.ts`, `schedTools.ts`.
- Tests: new `unattendedPause`, `schedulePausesServer`, `pausedCall`, `nodeRunnerPause`, `nodeRunnerResume` (with `nodeRunnerPauseRig.ts`); rows in nine existing files.

## Older versions

- 0.1.4 and 0.1.5 never read, list or delete `save/__schedule-pauses/`. A stored outbox record that needs `paused-call` is held and kept; a new one gets 400.
- After a downgrade nothing runs. After the next upgrade, expired entries land as `denied`.
- The stored format may still change until B2 supplies the seam. From that release on it must stay readable (MC-350).

## Instructions for #2601

The list is a comment on #2601. The first step is `pauses: () => createNodePauseSeams(tickets)` in the seams `bootNodeRunner` builds, together with test G1. Before that, make a create under the key of a dropped, undrained record a refusal: today it answers `exists`, and the run would end as paused with nobody asked. B1 and B2 should reach users in the same release.

## Instructions for #2602

`DESIGN.md` section 13 and `p0/RESULTS.md`; the short form is a comment on #2602.

## Test results

- Ticket tests on the final code: 14 files, 514 passed before the Gate 2 remediation; after it, the four pause files 158 passed and the five outbox, drain and intake files 249 passed (`g2-r2.md`).
- Mutants: 152 of 152 killed before the remediation, 14 of 14 for the remediation.
- Gate 2: round 1 [REJECT] (`g2-r1.md`, two substantive findings), round 2 [APPROVE] (`g2-r2.md`).
- Types, build and the full suite run in the PR's CI (#3003). Its first run found seven type errors, which were fixed without a change in behaviour.
- Manual try on a local Node server, passed (2026-12-26; dev server, invented data, fake model, pause feature switched on in a scratch copy): the run paused and wrote nothing; answers naming another question or other permissions got 409; after the right answer the file was written once, without another model request; the result was imported after a reload and offers Undo. Not tried by hand: pressing Undo, a deny, an expired question, a restore, a production build.

## Unresolved

- For #2601: the imported reply has no text and shows only "Undo this reply"; the conversation does not show the step, so the user cannot see what was changed.
- Known limitations: the list in the PR text and "Risks and trade-offs" in `DESIGN.md`.
- `server.cjs` passes `landing` to the outbox release without a test row of its own.
