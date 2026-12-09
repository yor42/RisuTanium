# #1447 stage handoff: Stage B (`scripts` records, hash, script approvals store, fourth restore clear), 2026-12-09

## What this stage was

Stage B of the accepted re-plan (`PLAN.md`, `STAGE_REPLAN_HANDOFF.md`): the persisted side of scripts, dormant. A workspace config may now hold a `scripts` block that this build reads, writes and hashes, and the device holds a script approvals file that both `.rtb` restore paths clear. Nothing lists, advertises, approves from the UI or runs a script yet; that is C1 and C2. The PR uses `Refs #1447`.

## Completed in this stage

- Branch `claude/1447-stage-b`, cut from `origin/main` 597f4c670 and rebased before the push. Files:
  - New `src/ts/process/utility/workspace/scriptRecords.ts`: limits, name and key patterns, `forbiddenCharIn`, `BUILT_IN_TOOL_NAMES`, `readScripts` (states newer, corrupt, held, ok), `cleanScriptDraft`, `scriptHash` (tag `risu-script/1`). The module comment carries S-a to S-e.
  - New `src/ts/process/mcp/scriptApprovals.ts`: `consent/script-approvals.json` v1, `lookupScriptApproval` (one fresh read per call), the guarded `writeApprovals` step, approve, revoke, workspace removal, `readScriptApprovalsStatus`, `resetCorruptScriptApprovals`, `clearScriptApprovalsForRestore`.
  - `workspaceConfig.ts`: `addScript`, `updateScript` (revokes the old approval when a hashed field changes, MC-9907), `removeScript`, `removeUnreadableScripts`, with their own `ScriptRefusal` result type (the shared `ConfigRefusal` map in en.ts is untouched).
  - `workspaceModel.svelte.ts`: workspace delete also removes that workspace's script approvals, best effort.
  - `rtbRestoreInstall.ts`, `rtbBootRestore.ts`: the fourth clear after the folder clear, cause `script-approvals-unwritable`, seal kept on a landed or unconfirmed page restore and across the start-up first-life reload (released before `reload` there, checklist R3-E1).
  - `restoreScriptsClearFailed` in en.ts and the 7 other locales (translator; Korean written by the translator, for the maintainer's later review).
  - Tests: 11 new files and legs in grantsNotExported, workspaceConfigTravel, rtbBootRestore, rtbRestoreSweepNode and workspaceDeleteFolder (the Android leg now asserts the folder consent key is never read, because delete now reads the script approvals file).
  - `Agents/mc/1447-b.md`: MC-9900 to MC-9907. `Agents/stages/1447/stageB/`: the accepted plan (v3), the checklist, Gate 1 rounds 1-3 and Gate 2.
- Not touched: every Stage A file, the T6 (#1630) boot files, database.svelte.ts, any `.svelte` component, toolGrants.ts, folderConsent.ts, stdioApproval.ts.

## Gates

| Gate | Reviewer | Verdict | Notes |
|---|---|---|---|
| Plan | Opus designer | v1, v2, v3 | v1 listed 12 conflicts with current code (C-1 to C-12) and resolved each |
| Gate 1 r1 | fresh opus-reviewer | `[REJECT]` | S1 RR file could not run on the base (shared with an NM import); S2 M70's killer did not kill it; S3 reader's corrupt list incomplete |
| Gate 1 r2 | fresh opus-reviewer | `[REJECT]` | N1 revoke-on-update legs flushed with an off-chain lookup. Second consecutive reject: mechanism reconsidered (Simpler path: none); the maintainer was offered dropping revoke-on-update and kept it (MC-9907) |
| Gate 1 r3 | fresh opus-reviewer | `[EDITORIAL]` | R3-E1 (M78 first-life definition) carried as the checklist |
| Gate 2 r1 | fresh opus-reviewer, xhigh | `[EDITORIAL]` | no SUBSTANTIVE; E1-E7 applied (titles, a refused update revokes nothing, `__proto__` key kept, `v` below 1 corrupt, indentation, MC-9903 `read-failed`) |

Reject streak ended at two; no advisor escalation was due.

## Test results

- RR: B8/B9 (`restoreClearsScriptApprovals.test.ts`) fail on 597f4c670 by the byte assertion, 4 of 4 (coder run and Gate 2 re-run on the base).
- Mutants: the coder ran the plan's 21 must-run mutants against the real tests, all killed and restored; Gate 2 ran 26 of its own on a scratch copy, 22 killed, 2 equivalent, 2 gaps that the editorial pass closed (R-X14, R-X37, now killed).
- Pre-push set (every `readFileSync` test file, areaParts, localeParity, fieldRegistry, StudioPresetAdvancedForm.provider, the script folder, drive, workspace, mcp and folder tests): see the PR for the post-rebase counts. svelte-check (8 GB heap): 0 errors.

## Unresolved and leftovers

- R-5: the restore stop message can appear before any Scripts UI exists and names script approvals the user has not seen. Acceptable while dormant.
- R-6 (MC-9906): when a revoke cannot write, content changed back to an approved version is approved again.
- Korean wording of `restoreScriptsClearFailed` awaits the maintainer's review.
- Device rows: none for Stage B.

## Instructions for the next stage (C1, C2)

- C1 needs Stage A and Stage B merged. Read this file, `stageB/stageB-plan.md` (sections 3, 5 and 15) and `STAGE_A_HANDOFF.md`, not this session's transcript.
- C1: list and advertise only entries that read `ok`, whose name is not in `BUILT_IN_TOOL_NAMES` (reason `reserved-name`, "rename to use"), and whose current `scriptHash` matches `lookupScriptApproval` read during the call.
- C2 notes (plan section 15): approve with the hash of the stored entry as `readScripts` returns it, never a UI draft, and approve only if a re-read after hashing still has that hash (Gate 1 r2 E-d); the `ScriptRefusal` texts and the confirms for remove, reset and removing unreadable entries are C2's; consider naming scripts (and hooks) in the `.bin` leave-out line `settingsShellDataLeaveOutWorkspacesConfigured`.
