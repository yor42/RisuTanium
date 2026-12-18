# #2260 (N5) stage handoff: Node always-on architecture investigation

**Stage:** investigation, docs only. Branch `claude/node2260` from `origin/main` `bc637622b`. PR: see the PR that adds this file (`Refs #2260`, no closing keyword; lane A merges).

## Completed

- `Agents/stages/2260/INVESTIGATION.md`: facts about the Node server and the run path, thirteen limitations sorted by kind and T/P (MC-13212 fields), seven candidates (H1 headless page, H2 in-process server port, H2b sidecar, H3 schedule and wake, H4a/H4b other clients, H5 writer-free reply recovery) compared on (b) and (c) separately, a synthetic probe, a recommended order of next tickets and five AskUserQuestion-ready ruling requests. No architecture is selected.
- `Agents/stages/2260/evidence/`: three investigator packets (server, run loop, docs; inputs, not accepted reports), the probe script and log, and the gate reports (Gate 1 round 1 REJECT, round 2 EDITORIAL; Gate 2 doc-verifier EDITORIAL; all wording fixes applied).

## Architectural observations (not decisions)

- A Tauri app always uses its own local store; only browser pages of one Node server share a tree. Multi-writer and duplicate-run questions are therefore Node-client questions.
- Every writer on the Node tree serializes on one store2 commit-key CAS; the server has no writer identity or lease.
- #2194's claim is per device and page instance; the `sched` marker is the nearest data-level duplicate guard.
- A headless page reports `visible` and ran unthrottled timers for four minutes, but committed about 360-410 MB on a best-case PC before any run.

## Unresolved

- Rulings Q1-Q5 in section 8 (MC-3370 for Node pages; headless page vs MC-9732; key source; Pi hardware; #2235 vs MC-13206). Not asked in this session.
- Section 9 lists what was not established (same-page-unit fast-forward, Pi numbers, long-run headless health, `exportJob.cjs`).
- MC block MC-13310..13319 unused: no maintainer decision was taken in this stage.

## Next stage instructions

Follow section 7's order: maintainer rulings first (lane A asks or hands them to the maintainer); N5-a (claim when several runners reach one Node tree) and N5-b (fast-forward check) can start in parallel; N5-c (H5) is independent; N5-d (headless spike) waits for Q1 and Q2; no runner implementation before Q5. Probes stay on this PC, synthetic data, scratch ports, no RisuAI or Realm services.

## Rulings recorded (2026-12-18)

Q1-Q5 were answered by the maintainer; see MC-13330..MC-13334 in `Agents/mc/n5rulings.md`. Consequences for the next stage: MC-3370 stands, so N5-d (headless spike) is an investigation, not an exposure of Utility and Hybrid to browser users; a headless Chromium is a page under MC-9732; keys only from the enrolled page's saved settings; Pi measurement waits for a runner design; #2235 is resolved for investigation only, and any actual second store2 writer is re-checked against L1-L4 and N1 at its own Gate 1. The "Not asked in this session" line above is superseded by this section.
