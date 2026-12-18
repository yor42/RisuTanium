# STAGE_HANDOFF: alwayson (always-on assistant feasibility review)

- **Stage:** idea-stage product feasibility review, docs only. Refs #2150. Branch `claude/alwayson` from origin/main `30db5f7f8`.
- **Output:** `Agents/Findings-2026-12-18-always-on-assistant-review.md` (INPUT, not a decision).
- **N0 baseline:** the repository has no N0 or N0 to N9 document. Lane A confirmed that the "N0 audit" is `Agents/Audits/RisuTanium-Constraints-Audit.md`.
- **Decisions:** none. No MC entries were written (no maintainer answer was taken), so the reserved block MC-13010..13019 is unused. No tickets were created, and no existing decision was changed.

## Recommendation, as delivered

- **Recommendation:** first check one uncertainty, browser access (a): can Hybrid and Utility run correctly on a Node-hosted page?
- **Defer:** (b) finishing after disconnect and (c) arranged tasks with every browser closed. Both need a runner outside the page, which earlier studies advised against, and the unattended consent level is undecided (MC-12892).
- **Main trade-off:** (a) delivers "start on the phone, review on the laptop", not "keeps going while closed".

## Proposed first experiment (not run)

A throwaway local build with the Utility/Hybrid platform check relaxed for a Node page. Use two browsers (PC plus a Note 9) and synthetic data. Run four steps: a turn with pure tools and the virtual workspace, a close mid-run, a reopen on the other device, and a save from both at once.

- If it is clean: pursue (a) and revisit MC-3370.
- If it breaks in storage or consent plumbing: defer.

## Evidence and gates

- **Investigator packets:** `%TEMP%\risu-b715\alwayson\node-report.md`, `run-report.md` and `docs-report.md`. They are inputs only.
- **Gate 2:** doc-verifier report at `%TEMP%\risu-b715\alwayson\gate2-report.md`.

## Open items for whoever picks this up

- **Maintainer decisions:**
  - whether to revisit MC-3370 for Node pages;
  - whether a reminder may be in-app or calendar-based instead of pushed. This should be settled before #2192 is designed.
- **Not verified:**
  - the rendered look of held modes on Node;
  - virtual-workspace tool undo;
  - D1 roots on network drives;
  - the Android foreground-service time limit;
  - idle cost on a Pi 4 (no measurement exists).
