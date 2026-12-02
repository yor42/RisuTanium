# #1208 stage handoff: research stage (Iris side chat)

Date: 2026-12-02. Session: the #1208 research session. Base: origin/main `6fe8be669`. Branch `claude/1208-iris`. PR: the research PR (`Refs #1208`; the maintainer closes the issue by hand after accepting the findings). No application code changed.

## Completed in this stage

- Six read-only investigators: Iris UI and history; risuaccess tools; tool loop and approvals; Studio, dirty tracking, model and format; product and privacy; the community plugin the maintainer named. Three adversarial skeptics re-ran the decision-critical claims of the first five reports. Reports are in session scratch (`%TEMP%\risu-b715\1208\`, not in the repository). The findings document records what they established and how each claim was checked.
- Findings: `Agents/Findings-2026-12-02-iris-side-chat.md`. Sizing packet: `Agents/stages/1208/sizing.md`.
- Maintainer input recorded: MC-6870 (an opt-in toggle plus a small side handle that opens the chat) and MC-6871 (Utility's "no tools" is temporary), in `Agents/mc/1208-iris.md`.

## Key facts for the next stage (detail and evidence in the findings)

- Nothing opens Iris. Every Iris tool call is refused today, because its tools carry no `mcpURL`. Iris passes no abort signal and no subject.
- The 13 existing write tools assign raw values: no validation, partial applies, no undo. `set-module-info` can switch on `lowLevelAccess`, and approval lines show no content. A module that names `internal:risuai` can already reach these tools from the normal chat.
- The Studio history service can apply character edits with Studio closed. It cannot apply module edits unless Studio has that module open.
- The Iris history is in `.rtb` (`side.iris`). It is missing from the `.bin` leave-out list.

## Recommended stages

I0 hardening (independent), then I1 (read-only Iris behind the toggle and handle), then I2 (propose-then-apply over Studio history), then I3 (lorebook and regex) and I4 (scripts). I5 (modules) is optional. Tiers, contracts and device rows are in findings section 6.

## Unresolved

- D1-D11 (findings section 8) are the maintainer's.
- Not executed anywhere:
  - an Iris-shaped end-to-end reproducer of the refusal;
  - alert stacking over the modal on Android;
  - asset sweep timing after a delete;
  - restore-point retention.

## Instructions for the next stage

Start only after the maintainer has picked the stage and answered its decisions. Read the findings and the sizing packet, not this research session's transcript. I1 needs an Opus designer and an opus-reviewer Gate 1 (security contract). Its first test is a red-before-green reproducer showing that Iris tools without `mcpURL` are refused.
