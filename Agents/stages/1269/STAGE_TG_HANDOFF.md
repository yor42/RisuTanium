# #1269 stage T6-G handoff: virtual deny-path gate fix (MC-7472)

Stage: T6-G of plan v9 (`Agents/stages/1269/PLAN.md`, Stages table row T6-G). Branch `claude/1269-g`, base origin/main 5439d65e4. PR: Refs #1269 (no closing keyword). Tier 2, contract critical (security boundary "deny-path enforcement for internal:workspace").

## What changed
- `src/ts/process/mcp/toolAuthorize.ts`: new export `PATH_RULE_URLS` (`{internal:workspace}`); `denyListRefuses` checks path rules only for those URLs and refuses every tool in `WORKSPACE_DENY_PATH_ARGS` when the view is deny-all paths, also a path-less `list_files {}` or `search_files {query}`. Tools outside that table (`read_skill`, third-party servers) are unchanged. The three approval-slot conditions, the `workspaceId` derivation and `allowKey` are untouched.
- `src/ts/process/utility/workspace/workspacePolicy.ts`: new `filterDeniedPaths<T extends { readonly path: string }>(view, items)`: keeps items whose path is not denied; keeps none when `view.state !== 'ok'`, for a deny-all view, or on any throw.
- `src/ts/process/mcp/workspaceclient.ts`: `listTool` and `searchTool` filter the candidate files with `filterDeniedPaths(getWorkspacePolicyView(workspaceId), ...)` before sorting and before any `readText`, so a denied file is never listed, read, matched or named as damaged.
- Tests: `src/ts/process/mcp/tests/toolGateDenyPaths.test.ts` (new: V1, V2, V4, V5, read_skill guard) and a V3 block in `src/ts/process/utility/workspace/tests/workspacePolicy.test.ts`.

## Decisions
- MC-8040 (`Agents/mc/1269-g.md`): workspace security is best effort with a disclaimer; warn rather than restrict. The user's own deny rules are still enforced as written.
- `filterDeniedPaths` is generic over `{ path }` (the plan's name kept) so T6-2 can pass folder entries.

## Evidence
- Gate 1: fresh opus-reviewer, [EDITORIAL], 4 plan-text corrections applied, no substantive finding.
- Gate 2: fresh opus-reviewer, [EDITORIAL], no substantive finding; both findings fixed (the V4 deny-all guard; the `filterDeniedPaths` comment names the three not-ok states).
- Base demonstration (tests on 5439d65e4 with no source change): 10 failed | 33 passed. V1 (2 cases) failed at `not.toBeNull()`, V2 (2 cases) at `not.toContain` / `not.toHaveBeenCalledWith`, V4 set half and V3 (5 cases) on the absent exports. The V4 CG half, V5 (a)(b)(c) and the read_skill guard passed.
- After the change: the same two files pass 44/44 (43 plus the deny-all V4 guard added after Gate 2).
- Mutants (scratch copy outside the tree, unmutated copy first checked at 44/44): M15 (V1), M16 (V2 search), M-list (V2 list), M97 (V2 search), M98 and M98b (V3 not-ok case), M-PRU (V4 CG), M146 (V5(b)), X3 the deny-all edge moved above the URL check (V4 deny-all guard, added after Gate 2 finding 1): 9/9 killed. M146 is reachable at T6-G (no folder gate branch exists yet) and is killed, not recorded as equivalent.
- `svelte-check` (8 GB heap): 0 errors.
- Repo-wide source-scan tests (readFileSync scanners, areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry) plus the gate and workspace suites: 185 files, 6228 passed, 3 skipped (run before the Gate 2 fixes; the fixes touch only one comment and one test).

## Leftovers
- Instruction sources (`instructionSources.ts`) read `AGENTS.md` and `SKILL.md` from under a denied path: follow-up issue, per MC-8040 (best effort, warning rather than restriction).
- Pre-existing window: a deny rule saved while a path tool's approval dialog is open is not re-checked by the handler. Dropped: the user approved the call themselves, and MC-8040 makes workspace security best effort.

## For T6-2
- Add `internal:folder` to `PATH_RULE_URLS` and update V4's exact-set assertion in the same PR (M13).
- Reuse `filterDeniedPaths` for folder list and walk candidates before any content read.
- Weigh the floor design (MC-8002, "no record can lift") against MC-8040 before implementing it; ask the maintainer whether MC-8040 changes MC-8002.
- M146 at T6-2 is killed by F41, or recorded as EQUIVALENT BY STRUCTURE if the folder branch returns before the slot site.
