# STAGE_HANDOFF: aoexp (always-on assistant, experiment (a))

- **Stage:** the single throwaway experiment from section 7 of
  `Agents/Findings-2026-12-18-always-on-assistant-review.md`. Refs #2150. No ticket was created and no decision changed;
  MC-3370 stands.
- **Branch / PR:** `claude/aoexp` from origin/main `9e03d6621f28e248cabd936fc3f4cb3da6b16f8a`. Docs-only PR (number in
  lane A's message).
- **Changed files:** `Agents/Findings-2026-12-18-always-on-experiment.md` and this handoff. No MC entries: no maintainer
  answer beyond "run it as staged" was recorded, so MC-13060..13069 stay unused.
- **Verdict:** defer. Tools, the virtual workspace, approval cards, the consent audit and shared presets work on a
  Node-hosted page across two browsers. In the PC-only re-run (r2), a tab parked by a peer's save said "Nothing in this
  tab is unsaved" while its input held text. After "Keep reading" it still ran a send against the model, then offered
  only a .bin rescue that by its own warning leaves out Utility/Hybrid conversations. Reload lost the turn and reply.
  Replies also die with the browser that started them. Run 1's step d showed the park working, not a loss (Gate 2
  correction). Details and labels are in the findings.
- **Architectural decisions:** none. The 3-file gate patch is described in the findings and kept only as
  `%TEMP%\risu-b715\aoexp\throwaway.diff` (SHA-256 `41049079AC12A09A8273F3C63F02854A4DD2D3C5FF6EC590B606E5ACF73F2589`).
  It was reverted from the worktree.
- **Tests:** none (an experiment, no code change). Evidence: one PC CDP session, one Note 9 device-tester run and a
  PC-only re-run of step d with two Chrome profiles (r2). Raw outputs are in `%TEMP%\risu-b715\aoexp\`. Gate 2 (docs):
  the first doc-verifier failed run 1's step d, which r2 replaced; a fresh doc-verifier re-checked the revision.
- **Device:** lease `aoexp-r1` released by `workflow-device-reset.mjs end` (baseline equal), reverse and forward lists
  empty, Wi-Fi off.
- **Unresolved (UNMEASURED):**
  - whether two desktop windows reach the same parked-send state;
  - whether a parked page's workspace tool calls write files;
  - whether the automatic rescue download landed;
  - the phone's first-boot "Password incorrect" / `store2-profile-unwritable` page;
  - r2's "Unknown public key" server line;
  - audit writes at the same instant.
- **Next stage, if the maintainer wants one:** a candidate ticket only. It would cover three things:
  - count the Utility input as a draft for the peer prompt;
  - stop or warn before a Utility send on a page that cannot save;
  - give Node pages a rescue that holds Utility/Hybrid turns and task presets (the .bin cannot).

  The desktop two-window case should be reproduced first. Only after that, revisit MC-3370 for Node-hosted
  Utility/Hybrid. Server-side runs are capability (b)/(c) and need their own decision.
