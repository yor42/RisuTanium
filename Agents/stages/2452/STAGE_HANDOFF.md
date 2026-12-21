# Stage handoff: #2452 design stage before Node always-on S3a (part of #2395)

Branch `claude/nodes3design` off `origin/main` `441e20a1c`; docs only. Refs #2452 (stays open: S3a itself is not built here).

## Outcome
- D0 section 3 revised (r5, then r6 after Gate 1): scheduled replies on Node go through a server-only outbox under `save/`, and an open signed-in page imports them with the existing Android intake (`scheduleIntake.ts`) over a Node `IntakeHost`. The runner reads the save and never writes it (MC-14630). Design: `Agents/stages/2395/D0-DESIGN.md` r6, section 3 "Delivery" D-1..D-13, plus updates to sections 2, 4, 5, 7, 8, 9, 10 and 11.
- Maintainer rulings (AskUserQuestion, 2026-12-22): MC-14630 outbox, MC-14631 runner self-import later (scope cut), MC-14632 restore discards with a notice, MC-14633 NQ6 accepted, MC-14635 multi-page park: the store2 conversation fast-forward merge (D0 follow-up 18) is its own ticket and must merge before S4b. Session scope cut MC-14634: S3b authority source, `onException`, asker, revocation and workspace stay with S3b sizing (#2454). All in `Agents/mc/nodes3design.md`.
- S3a sizing: `Agents/stages/2452/SIZING-S3a.md`. Recommends a split: S3a-1 (server: outbox module, runner binding, routes, auth helpers), then S3a-2 (page: runner boot, delivery seam, Node intake, drain, idle reload, no-commit mode). Each is Tier 2 with `opus-reviewer`.

## Gates
- Gate 1 r1 (fresh opus-reviewer): [REJECT], F1-F4 (`g1-r1.md`). F1 showed my first delivery question overstated the outbox for two or more open pages; it was re-asked and answered as MC-14635.
- Gate 1 r2 (fresh opus-reviewer): [EDITORIAL], all round 1 findings closed; N1-N5 applied (`g1-r2.md`).

## Instructions for the next stage (S3a)
- Before the S3a-1 plan: ask the S3a session questions in SIZING section 6 (unpairing, outbox caps, replies that can never be imported, consecutive runs before import, backup warning). They are framed with "Not in this ticket, build later" apart from "Never".
- Before the S3a-2 plan: the attributed P-1 probe (runner page makes no storage write) and the location survey (P-2 no-commit seam, store2 sweep and maintenance entry points, runner-page alert entry points).
- MC-14540 stands: `nodeCommandsOpen()` stays false through S3a; S3a evidence is test seams and `nodeServerFixture`.
- S4a (#2453) dependencies are listed in D0 r6 section 9 (S4a inputs from S3a; soak must include parked-then-reloaded runner after attended imports, outbox drain, and a count of runner-key storage writes).

## Follow-ups for lane A to file
- Runner self-import when no page is open (MC-14631).
- Store2 fast-forward takes a peer's change to a Utility conversation this page has not changed (D0 follow-up 18; blocks S4b, MC-14635).
- Others listed in D0 r6 section 9 follow-ups.
