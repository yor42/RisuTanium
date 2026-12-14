# #372 stage handoff

- Completed: Phase 1 repro on a Note 9 (phone 2, release APK of main `23bb2f597`, tbdriver, CDP file chooser by ruling MC-10490) and the Phase 2 re-plan. Docs-only PR, branch `claude/372`; `Refs #372`, not closed.
- Decisions: none new from the maintainer beyond MC-10490. Session disposition MC-10491.
- Changed files: `Agents/stages/372/REPRO.md`, `Agents/stages/372/STAGE_HANDOFF.md`, `Agents/mc/372.md`.
- Test results: no application code, nothing to run. Device evidence is in REPRO.md (3 reps: miss, hit, hit).
- Unresolved: the miss is confounded by starting with no accessibility focus; the CDP pick leaves the picker's window return untested; no candidate has been tried on the device.
- Next stage, only after the maintainer is asked: run the three steps under "Next experiment" in REPRO.md (fresh TalkBack session per rep; CDP-injected candidate; one native-picker run by the maintainer). If a web-layer nudge works, implement it as Tier 1 in `src/lib/Nexus/pattern/PatternDialog.svelte` with a jsdom guard and re-run the row (2 reps with a11y focus on Cancel, Korean build); if nothing works, ask the maintainer: announce-only, Tier 2 native bridge, or park. Device rows are owed by that stage, not this PR.

## Stage 2 (2026-12-15, session tbfocus, branch `claude/tbfocus`)

- Completed: the owed experiments, on Note 9 phone 1 with the native picker (raw taps; no picker dump) and the 2-file preflight sheet: two baselines, five web-layer interventions in six reps and one swipe rep, a11y focus never on Cancel in any reading taken. Maintainer chose to park (MC-12100). Docs only; `Closes #372`.
- Changed files: `Agents/Findings-2026-12-15-372-talkback-focus.md`, `Agents/mc/tbfocus.md`, this file.
- Unresolved: none for this ticket. A native bridge that gives the WebView node a11y focus first is the only open lever and would be a new Tier 2 ticket.
- Next stage: none.
