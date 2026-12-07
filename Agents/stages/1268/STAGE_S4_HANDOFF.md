# #1268 (T5) STAGE_S4_HANDOFF: the approval gate for workspace MCP server tools

## Completed
- PR from `claude/1268-s4` (`Refs #1268`), stage S4 of Agents/stages/1268/PLAN.md rev 4 (section f) and its S3s amendments, under the stage plan accepted at the stage Gate 1 (round 2 [EDITORIAL]).
- Flags (process/mcp/toolCapability.ts): `network-mcp` and `stdio-call` get `always:true`; `autoApprove` and `auditRequired` stay false, so the approval slot is never consulted for them (E3 carry-in: not extended).
- Predicate (toolGrants.ts): `mayHoldAlwaysGrant(url)` = classified internal URL or a parsed `wsmcp:` URL; used by `addToolGrant` and `viewEntry`; the binding in toolAuthorize.ts writes the same formula inline (toolAuthorize.test.ts mocks toolGrants), with a comment naming it. Module http, module stdio and plugin URLs never bind a workspace, so they keep today's dialog and server-conversation offer (MC-175).
- Gate (toolAuthorize.ts `decideToolCall`):
  - New cheap refusals for `wsmcp:`: `advertised` undefined (`unadvertised`) and no workspace (`no-workspace`).
  - One dynamic import (runServerTools.ts) before the policy view read; then view read, deny list, hook rules and `classifyTool` with nothing awaited in between (#1270 H2a unchanged).
  - A `missing` policy view for a `wsmcp:` call (workspace deleted, list not an array, empty id) gives the changed-server refusal instead of `deny-list`.
  - Synchronous recheck `stillOffered` right after `classifyTool` (MC-8683: deny rule and hook judge first): the run belongs to the bound workspace, `isServerOffered` (AR-1: workspace exists, ref ok or changed, live readable unshared record, defHash equal) and not `serverChangedInRun` (AR-2, MC-8684).
  - The recheck runs again after every await in the gate: after the audit-first write of a covered call, after the dialog (after the deny and not-offered branches, before any allowance or grant write), and before the final return (the dialog entry is logged first).
  - Changed-server refusal: model text "Tool X was not run: its server was changed or removed during this reply. Start a new reply to use it."; step reason `server-changed` (AR-3, MC-8681); audit `refused/unadvertised` (unchanged audit format).
  - Dialog for `wsmcp:`: no server-for-conversation offer or cover; `action []`, no replacement; `offerAlways = grantable && toolGrantsOffered()`; `offerRun` with `runClass = cap`.
  - Audit-first: a grant- or run-covered `wsmcp:` call waits for its audit entry; an unwritable log means the dialog asks (`audit-unwritable`).
- Allowance (toolAllowance.svelte.ts): `{key, ws, url, cap}`; key `${ws}|${url}|${cap}` for `wsmcp:` (internal key unchanged); `revoked` entries carry the stored URL; `allowanceClasses` returns the server classes.
- Run marker (runServerClients.ts, AR-2): `RunRecord.changed`, filled synchronously by `invalidateServerClients` for every run in scope; `serverChangedInRun`.
- Deletion (process/utility/workspace/workspaceModel.svelte.ts, MC-8685): `deleteWorkspace` invalidates every enabled server ref of the workspace (lenient read of `enabledMcp`) before the list drops it, so HTTP clients close and workspace stdio programs end; calls already past the gate are refused at dispatch.
- UI: "Allow this server for this reply" (ToolApprovalPrompt.svelte), chip "server tools" de-duplicated (AllowanceChip.svelte), "server changed" step wording (ToolStepList.svelte), settings rows with the server name in `<bdi>`, "Removed server", "No longer applies" for an old hash or a missing, unreadable or shared record, class labels "Server tools"/"Server program tools"; stale rows are never deleted by the app (MC-8682).
- en.ts 7 keys plus 7 locales (translator; Korean reviewed by the session against neighbouring keys; the maintainer reviews afterwards).

## Decisions (MC-8680..MC-8685, Agents/mc/1268-s4.md)
MC-8680 MC-3375 amended (PLAN text verbatim); MC-8681 own step wording for a changed server; MC-8682 stale grants stay listed; MC-8683 deny rule and hook outrank "server changed"; MC-8684 disable then re-enable refuses for the rest of the reply; MC-8685 workspace deletion ends its MCP servers (pulled from S5). Orchestrator rulings without a question: chip says "server tools"; a cover that wrote its audit entry and then fails the recheck also writes `refused/unadvertised` (append-only log).

## Gate record
- Stage plan: designer r1; MC-778 grilling list (7 open, 4 asked: MC-8681..8684); r2.
- Stage Gate 1 (opus-reviewer): r1 [REJECT] (S1: the gate-to-send interval has awaits, a deleted workspace still got its call sent; E1-E7); maintainer MC-8685; designer r3; r2 [EDITORIAL] (E1-E6, carried into the coder briefs).
- Implementation: coder step A (gate core and tests), coder step B (UI, en.ts), translator.
- Gate 2 (opus-reviewer, fresh): [EDITORIAL], no substantive finding; E1 (stale comment in toolApproval.ts), E2 (final newline), E9 (MC-8683 wording) fixed before commit; the others are below.

## Test results
- Gate 2 ran 21 test files, 534 tests green, including toolGateHooks.test.ts W3b/W6 unmodified and localeParity; `pnpm check` 0 errors.
- Reproducers: coder A, 51 failures on the pre-change source (scratch, source reverted, tests kept); coder B, 5; Gate 2 spot-checked T17, T18, T21, T54c, T67, T82, T84 failing on their intended assertions at 4b82271e3.
- Mutants: every mapped mutant killed across coders and Gate 2, except the equivalents below.
- Post-Gate-2 fix: T39 in src/ts/process/tests/mcpRegistry.svelte.test.ts expected the old dispatch wording for a module `wsmcp:` call; now the gate's refusal text (no-client/no-call assertions unchanged), test-warrior, fresh Sonnet re-check [APPROVE].
- After the rebase on origin/main 2c3d969da: `pnpm check` 0 errors; repo-wide source-scan set 184 files, 6176 passed, 3 skipped; targeted folders (process/mcp/tests, process/utility, process/tests/mcp*, lib/Others/tests, lib/Utility/tests, lib/Setting/Pages/Advanced, lang) 155 files, 2792 passed. src/ts/process/tests folder: 273 files, 6191 passed (one earlier run hit a transient child-process exit, rerun green).

## Known limits and leftovers
- M-S4k (binding includes `internal:risuai`) survives as equivalent: unreachable, because a workspace-bound run never advertises `internal:risuai` (advertisedFor), so the call is refused `unadvertised` before the binding.
- Gate 2 own mutants surviving as defence in depth or equivalent: the `runWorkspaceOf` leg of `stillOffered` (no reachable divergence today); `missing` widened to any non-ok view (reason text only; a `wsmcp:` call under an `unreadable` policy is refused either way; an optional T78 leg pinning `deny-list` is not added); `holder.shared` in the list rows and `ended` in `serverChangedInRun` (equivalent).
- Copy (maintainer's choice, not blocking): "server tools" in the chip covers both server classes while the settings labels split "Server tools" (HTTP) and "Server program tools" (stdio). Japanese `utility.steps.serverChanged` is a full sentence while its neighbours are short phrases; for the translator or the maintainer's locale review.
- The gate-level I7 canary covers the URL path; the slot-value canary is asserted in the settings list DOM; allowance keys are built only from workspace, URL and class.
- Carried: E6 (a restored record's header-slot name is checked against the token pattern but not the refused names) stays with S5 (mcpServerRecord.ts reader). AR-2 at stdio dispatch (round 1 E7) not taken: the gap between the gate and the stdio stamp holds no user-paced wait.
- T51 holds: no non-test writer of records, refs or OAuth fields was added.

## Device rows owed (synthetic data; none run in this session)
- D4 (Note 9, 360 px): the dialog shows once, this reply, always and deny without overlap; always covers the next call. Runnable through a scratch harness outside the repository that builds a full `.rtb` with a writer-shaped record and a workspace ref through the real writers (S2a/S3h/S3s precedent) against a synthetic HTTP MCP server; if the app refuses the file, D4 moves to S5.
- P2 (PC): always for a stdio tool (a node server, not npx); deny `stdio-call` from the workspace deny list.
- Deferred to S5: both "an edit asks again" halves (no UI edits a record before S5; covered in units by T18 and T54).

## Next stage
S2b (OAuth): its own plan and Gate 1 first (PLAN "OAuth plan inputs", SA7), its own session, worktree and PR, started only after the maintainer is asked. Then S5. Read PLAN.md (including "Amendments after acceptance (S3s)"), this file and the repository.
