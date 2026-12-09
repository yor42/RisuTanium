# #1447 stage handoff: Stage C2 (Scripts section, approval panel, approve/revoke/reset, locales), 2026-12-09

## What this stage was

Stage C2, the last stage of the accepted re-plan (`PLAN.md`, `STAGE_REPLAN_HANDOFF.md`): the workspace Scripts section and the approval panel. With it, a user can write a Lua script for a workspace, approve it on this device after reading its full source, and have Utility and Hybrid runs offer it as a tool (C1). C2 is the first writer of script approvals. Stage A/B/C1 formats and the Worker protocol do not change. The PR uses `Closes #1447`.

## Completed in this stage

- Branch `claude/1447-c2`, cut from `origin/main` ccfaf0f16 and rebased before the push. Files:
  - New `src/lib/Utility/WorkspaceScripts.svelte` (the section: statuses, add/edit form, confirms, space and caps lines, approvals banner and reset) mounted in `WorkspaceManager.svelte` after the hooks inside `{#key selected.id}`, with a leave guard for a changed form.
  - New `src/lib/Utility/ScriptApprovalDialog.svelte` (inline approval panel: renders only the stored copy it was given, full source as per-line blocks, hidden characters, lone CR, Default_Ignorable and U+2800 as visible tokens).
  - New `src/ts/process/utility/workspace/scriptActions.ts` (`approveShownScript`, `revokeScript`, `resetScriptApprovals`, the row table, space) and `src/lib/Utility/scriptForm.ts` (draft helpers, BOM strip, hidden-character strip, line-break conversion by Lua's rule, `visibleText`).
  - `scriptApprovals.ts`: read-only view `readScriptApprovalsForWorkspace`, ordered after queued writes, re-checking the restore seal. `scriptRecords.ts`: `__proto__` parameter key refused at write; shared `sameHashedFields`, now also used by `scriptTool.ts` (behaviour identical). `runScriptTools.ts` + one line in `utilityConversation.svelte.ts`: run notice for a newer or corrupt approvals file.
  - en.ts `utility.scripts` block (about 114 strings) plus the reworded `.bin` leave-out line (now names hooks and scripts); the 7 locales by the translator, Korean included (for the maintainer's later review).
  - Tests: 7 new files and legs in scriptRecords, scriptTool (A-1 fixture), gateBypassInventory (leg g), runScriptTools, utilityScriptListing, dataLeaveOutSheet.
  - `Agents/mc/1447-c2.md`: MC-10070 to MC-10079.
  - Working papers (plan v1-v3, grilling, Gate 1 and Gate 2 verdicts, checklist, coder reports) stay in the session scratch folder `%TEMP%\risu-b715\1447c2\`; their findings and dispositions are in this file.
- Not touched: `src/ts/process/mcp/script/**`, `mcp.ts`, toolAuthorize/toolCapability/toolApproval, `workspaceConfig.ts`, toolGrants.ts, restore files, `.bin`/`.rtb` code, the Stage B reader rules.

## Decisions

Maintainer (AskUserQuestion, 2026-12-09): `__proto__` refused at save (MC-10070); run notice only for newer or corrupt approvals (MC-10071); Approve, Revoke and Reset disabled on a read-only page and refused in the seam (MC-10072); "Remove hidden characters" strips the draft only (MC-10073); device and PC rows run before the lane A message. Derived: MC-10074 to MC-10079 (approve ordering, disabled Approve with reason, panel outcomes, discard confirm, remove confirm names the approval, live field problems). D-13 (a field with a stored CR is read-only until "Use standard line breaks") is folded into MC-10073 because the session's MC block was used up.

## Gates

| Gate | Reviewer | Verdict | Notes |
|---|---|---|---|
| Plan | Opus designer | v1, v2, v3 | v1 open questions answered by the maintainer; grilling (Sonnet) gave 8 items, 4 asked, 4 ruled |
| Gate 1 r1 | fresh opus-reviewer | `[REJECT]` | S-1 a lone CR showed as a space in the panel while Lua runs code after it (executed with wasmoon); S-2 the approvals view could read before a queued revoke wrote |
| Gate 1 r2 | fresh opus-reviewer | `[EDITORIAL]` | E2-1 line-break conversion by Lua's own rule (executed), E2-2 copy, E2-3 hanging-indent source lines, E2-4..E2-7 carried as checklist items |
| Gate 2 r1 | fresh opus-reviewer (consent) and fresh Sonnet adversarial-reviewer (UI) | `[REJECT]` both | no behaviour defect found; test gaps: the panel's description/parameter tokens unguarded (Opus F1), the edit-form problem-timing test could not fail (Sonnet F1); editorial F2-F7 / F2-F4 |
| Gate 2 r2 | fresh Sonnet adversarial-reviewer | `[APPROVE]` | all 9 remediation items checked; G1, G2, G5, G6, G8, G9, G12, M7, M4 killed |

Reject streak: two separate streaks of one each (ended by Gate 1 r2 `[EDITORIAL]`); no advisor escalation was due. The Gate 2 remediation re-check was Sonnet because the fix changed no consent code (MC-3767). The plan amendment from Gate 2 Opus F1 (a U2 token leg and mutant M-F1) was recorded by the orchestrator, not a designer round, because it only added a test row.

## Test results

- RR: P-1 (`__proto__` refusal), L-1 (run notice) and O-1 (leave-out wording) fail by assertion on ccfaf0f16 (coder run in a scratch worktree of the base; Gate 2 Opus re-ran each by module substitution).
- Mutants: S1 and S2 coders ran every must-run mutant of plan section 7 in their scope (all killed; one equivalent replaced); Gate 2 Opus ran G1-G20, the Sonnet reviewer M1-M9; survivors were closed by the remediation (Gate 2 r2). M34 and M-C17 are equivalent by design (the re-read compares the four hashed fields).
- svelte-check (8 GB heap): 0 errors after the orchestrator's narrowing fix (`ok === false`; tsconfig `strict: false` does not narrow on truthiness). Pre-push set: see the PR for post-rebase counts.
- PC and device rows: see "Device and PC rows" (filled in after the runs).

## Known limitations and leftovers

- E5 (C1 Gate 2): the script call queue is page-wide; a queued call sees Stop only at its turn, and an approvals read that never settles holds later calls (and keeps the Scripts rows at "Checking approval"). Kept as is.
- E2-3: a soft-wrapped comment line could still be misread as a line end on a narrow screen; mitigated by per-line blocks with a hanging indent.
- E2-6: a literal `\u{XXXX}` typed in source looks like a token; Lua's line structure is the same in both cases.
- Gate 1 E-9 data-only: invisible characters inside strings or comments are shown as tokens in the panel but can only carry data, not control flow.
- The settings "Revoke all" leaves script approvals alone (MC-9739); the section says so.
- R-6 (MC-9906) unchanged: content changed back to an approved version after a revoke that could not write is approved again.
- Korean wording of every new `utility.scripts` key and the reworded leave-out line awaits the maintainer's review.
- Process notes: the remediation coder made one early in-scope edit (two escape literals in scriptForm.ts) through a shell script before its write grant was registered, verified by the orchestrator; the same coder ran svelte-check without taking a heavy-job slot. The staging prompt asked for an Opus coder on the consent paths; the controller has no Opus coder route, so S1 ran on Sonnet and the Opus reviewers carried the consent contract.

## Device and PC rows

Pending at the time of the first push; this section is updated by the session after P2, D6 and D8 run. D7's device leg is not run in this stage (the SAF picker is the maintainer's by hand); P2(h) on the PC and B8/B9 (CI) are its evidence.

## Instructions for the next stage

C2 is the last stage of #1447. Follow-ups, if any, are new tickets. Owed until run: whatever "Device and PC rows" lists as NOT RUN, and the D7 device leg.
