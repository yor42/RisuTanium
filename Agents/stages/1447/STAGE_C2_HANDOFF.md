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
| Gate 2 re-check (D6 row fix) | fresh Sonnet adversarial-reviewer | `[APPROVE]` | the one-class layout fix after D6; class-only, no consent path; no other squeezing row in the component; WorkspaceHooks.svelte noted as a leftover |

Reject streak: two separate streaks of one each (ended by Gate 1 r2 `[EDITORIAL]`); no advisor escalation was due. The Gate 2 remediation re-check was Sonnet because the fix changed no consent code (MC-3767). The plan amendment from Gate 2 Opus F1 (a U2 token leg and mutant M-F1) was recorded by the orchestrator, not a designer round, because it only added a test row.

## Test results

- RR: P-1 (`__proto__` refusal), L-1 (run notice) and O-1 (leave-out wording) fail by assertion on ccfaf0f16 (coder run in a scratch worktree of the base; Gate 2 Opus re-ran each by module substitution).
- Mutants: S1 and S2 coders ran every must-run mutant of plan section 7 in their scope (all killed; one equivalent replaced); Gate 2 Opus ran G1-G20, the Sonnet reviewer M1-M9; survivors were closed by the remediation (Gate 2 r2). M34 and M-C17 are equivalent by design (the re-read compares the four hashed fields).
- svelte-check (8 GB heap): 0 errors after the orchestrator's narrowing fix (`ok === false`; tsconfig `strict: false` does not narrow on truthiness). Pre-push set: see the PR for post-rebase counts.
- PC and device rows: see "Device and PC rows".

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

Run 2026-12-09 by device-tester subagents on pinned builds of 05225cae5 (release APK, unsigned SHA-256 `A48C8CFF...4B36977`, re-signed with the test key; base 3bd301ad8 APK `6CC9C71D...3435C127`; Tauri desktop release exe `BC19B3EB...35D2F81`). Synthetic data only. Reports stay in the session's scratch folder.

| Row | Build | Result |
|---|---|---|
| P2 (PC) | first attempt on the Node-server production `dist`: STOPPED, Utility is offered only in the desktop and Android apps (`utilityVisible`). Second attempt on the Tauri desktop exe, desktop sandbox profile, CDP only | (a)-(g) and (i) as planned: "Not approved" after add; the panel shows the full source and caps 10/32/128 and closes on Approve; two calls give two confirms and the provider receives `ABC` twice as tool results (the step list shows name, outcome and arguments, never results; the plan's "step list shows ABC" was imprecise); Deny gives `denied`; `spin` stops at 10033 ms while a CDP evaluate answers in 1-3 ms; a description edit settles on "Not approved" in 55 ms (never "Changed since approval") and drops the tool from the next request; Revoke (unconfirmed by design, D-8) drops it; a `{` approvals file gives the notice once, the section's Reset and its confirm. (h) NOT RUN: no dialog-free `.rtb` route |
| D8 (Note 9 phone 2) | base APK, `pm clear`, data made through the UI, then `install -r` of the head APK | deny rule and hook rule kept; the Scripts section shows "This workspace has no scripts." and no approvals banner. The skill item is NOT RUN: a skill can only be imported from a `.zip` through the system file picker |
| D6 (Note 9 phone 2) | head APK from D8, Wi-Fi off, mock through `adb reverse` | add, panel (caps 10/32/128, no horizontal scroll at 411 CSS px), Approve, two confirms, Deny as on the PC. TalkBack (tbdriver): "Scripts, heading 3"; "Approve upper_text, Button"; "Revoke upper_text, Button"; the panel heading "Approve "upper_text"?, heading 4" takes focus; settings restored. Defect found: at 411 px each script row squeezed its text column (the name wrapped every few letters, the status ran under Revoke) |

The row defect was fixed in this PR (`basis-48` on the row's text column, so the buttons wrap below the text) and checked on a rebuilt desktop exe (`66F0451B...6A5B54`) with CDP emulation at 411, 360 and 1100 px: name and status on one line each, no overlap, no horizontal scroll. The phone was not re-run for the fix.

Disclosures: the D6/D8 runner sent one guard verb its brief did not list (`forward --list`; it showed another session's forward on phone 1, untouched), made a few stray taps inside the app (no other app reached), and left two extra synthetic workspaces; the P2 runner restarted its mock once to log tool results and left an extra empty workspace in the desktop sandbox profile.

Owed: the D7 device leg (SAF picker, maintainer by hand), P2(h), D8's skill item, and a phone re-check of the row layout fix.

## Instructions for the next stage

C2 is the last stage of #1447. Follow-ups, if any, are new tickets. Owed until run: whatever "Device and PC rows" lists as owed. WorkspaceHooks.svelte's rows use the same text-column classes and may squeeze the same way on a phone; not checked or changed here.
