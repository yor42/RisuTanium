# Stage handoff: #2411 / #2412 / #2465 (file-tool authority batch)

- **Completed:** Gate 1 sizing (Agents/stages/2411/SIZING.md), MC-778 grilling, maintainer answers recorded as MC-14390..14394 in Agents/mc/filetools.md.
- **Decisions:** workspace folder now, grant path later (MC-14390); no card once covered, overwrite covered only with an Undo copy, shared cap 20 per reply (MC-14391); device-wide delete switch, permanent delete only with an Undo copy (MC-14392); refuse everything inside the sync folder, no override (MC-14393); extra floor classes deferred (MC-14394).
- **PR order (serial, each Tier 2):** PR-A #2412 (this branch), PR-B #2411, PR-C #2465, each from a fresh worktree after the previous merges.
- **Next:** designer plan for PR-A, independent Gate 1, sonnet-coder, tests and mutants, Gate 2 opus-reviewer.
- **Follow-ups for lane A to file:** grant-path tier (MC-14390), extra floor classes (MC-14394).

## PR-A (#2412) status
- Implemented per Agents/stages/2412/PLAN.md; Gate 1 [EDITORIAL], Gate 2 opus-reviewer [APPROVE] (4 editorial notes). Rust folder_ 340 passed, sync_folder 46, vitest touched 194, src/lang 356, svelte-check 0 errors; mutants M12-M25 killed except equivalent M18a.
- Leftovers: no test row for the grant-handle branch of folderTargetCheck (would show folder-missing text if removed); model text says "This is the folder..." also for a fenced subtree; T43 does not run the real SyncCtx::pick; up to 64 dir_ident calls per call when the sync folder is on an offline share could stall; PC rows P1-P6 owed (junction, 8.3, case, subst, \localhost, end-to-end).
- Next: PR-B #2411 from a fresh worktree after PR-A merges (lane A tells).

## PR-B (#2411) status
- Implemented per Agents/stages/2411/PLAN-B.md (Gate 1 [EDITORIAL], Gate 2 opus-reviewer [EDITORIAL], no substantive defect); report IMPL-B.md. Rulings MC-14390, MC-14391, MC-14396.
- Evidence: vitest src/ts/process/mcp + src/lib/Others + src/lang 386 files / 7090 tests passed; svelte-check 0 errors; mutants M1-M20 (M13 unreachable) killed by the implementer, reviewer re-ran 12 (two survivors: re-bind keeps the allowance, equivalent because a run is pinned to its folder; no stop check after the cover's audit write).
- Leftovers: no test for a stop during the cover's audit write; "this reply" is still offered on a card whose per-reply count is already spent with no row (covers nothing until the next reply); clearing the Settings limit field saves 1 and a failed save shows no message; the note names "Always" while a restore holds the seal; build/config files (.vscode/tasks.json, package.json, workflows) and `.app` directories are not in the runnable list (follow-up if the maintainer wants them). PC rows P1-P8 owed (chip and End, always saved/listed/revoked, Undo from the steps, revoke-all mid-reply, restore, move over 5 MiB, re-bind, limit 1).
- Next: PR-C #2465 from claude/filetools-3 after PR-B merges.
