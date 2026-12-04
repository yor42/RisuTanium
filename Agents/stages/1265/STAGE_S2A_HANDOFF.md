# STAGE_S2A_HANDOFF #1265 (T2), 2026-12-04

Delivered: S2a of PLAN.md (gate order, refusals, un-offered-answer rule, class-driven offerAlways, instruction banner from the class, `advertisedFor` + always-set `advertised`, `describeServer`). PR from `claude/1265-s2a`, `Refs #1265` (the issue closes with the last stage). Entries: `Agents/mc/1265-s2a.md` (MC-7470..7474).

## Changed
- `src/ts/process/mcp/toolAuthorize.ts`: `decideToolCall` follows PLAN A steps 1-9 (no-server; classify; unadvertised, no-workspace, no-folder, deny-list; read/free/folder-read GO; stop check and risuai plan; v1 grant lookup only for an always-class call that did not escalate; dialog; un-offered always/server answers deny). `touchesInstructionFile` removed (banner = `cap === 'instruction-write'`).
- `src/ts/process/mcp/toolApproval.ts`: `describeServer(url)` on both dialog paths.
- `src/ts/process/request/toolLoop.ts`: `ToolLoopFolder`, `ToolLoopState.folder?`, `ToolRefusalReason`, `ToolStep.reason?`, `denyListedToolContent`.
- New `src/ts/process/utility/advertisedFor.ts`; `utilityConversation.svelte.ts` always creates the loop state and sets `advertised` (empty without a workspace; interceptor suppression only in the workspace branch).
- `src/lib/Utility/ToolStepList.svelte`: deny-list refused rows show `utility.steps.blockedByRule` (en + 7 locales; ko ruled by the maintainer).
- Tests: new `mcp/tests/toolGateClasses.test.ts`, `toolGateFolderClass.test.ts`, `utility/tests/advertisedFor.test.ts`; TS-28 block in `toolApproval.test.ts`; existing fixtures gained workspace records (the gate now reads the workspace policy; a missing record refuses).

## Not changed on purpose
toolGrants.ts (v2 is S2b), MC-3413 server-for-chat grants (conversation key is S2b), folder consent store (S2c/T6), 'run' answer (S3), audit (S4), slot (S5), real-folder floor (T6), toolCapability.ts.

## Notes for later stages
- S2b: the v1 grant lookup sits at gate step 6 behind `cap === base && capabilityFlags(cap).always`; replace it with the v2 validity check there. Amendments E3, C2, C4 apply.
- S2c/T6 (Gate 2 F5): `ToolLoopFolder` is `{ workspaceId }`; PLAN "Names others must use" lists `folder{canon}|null`. Add `canon` or record the deviation. Nothing sets `folder` yet, so every `internal:folder` call is refused `no-folder`.
- Known limitation (MC-7472, Gate 2 F6): list_files/search_files results are not filtered by deny paths; with `denyAllPaths` (an unparsable denyPaths entry) a root `list_files {}` or a `search_files` without `path_prefix` still runs, so a denied file's text is reachable through an unprefixed search. A later T2/T4 stage owns result filtering.
- `denyPathMatches` now runs on every gated workspace call (twice for a move); T4's stated 1.2 s worst case for 1,024 adversarial entries applies per call.
- `dir: '.'` is matched as given, so a workspace with path rules may refuse a `list_files {dir:'.'}` (fails closed, cosmetic).

## Gate 2
Round 1 (fresh opus-reviewer): [REJECT] F1 (no test pinned deny-before-grant order; test-only), F2-F7 editorial. Remediation (Sonnet): grant-then-deny rows and the missing-path row (kill G1' and G5), two test names, an import space; F4 MC wording fixed; F5/F6 recorded above. Re-check (fresh adversarial-reviewer): [APPROVE].

## Tests
Source-scan set plus mcp, utility, Utility UI, Others dialog tests and locales: 250 files, 7,338 passed, 3 skipped (one load timeout in the untouched toolPermission.test.ts, 8/8 when rerun alone). Reviewer run: 394 files, 7,981 passed. svelte-check: 0 errors, 5 existing warnings. Mutants killed: M1, M2, M3, M17, M20, M21, M22, M27, M28, M32, M35, M36, M39, M44, M46, M50 (coder); G2, G4, G6, G8-G19, G1', G5 (reviewer); G3, G7 equivalent.

## Device rows
None owed by S2a (gate logic; dialog server line covered by unit tests). PLAN acceptance 22 (stdio dialog line on device) waits for T5, which brings stdio tools into Utility.

## Next stage
S2b (grants v2, validity/status, save-failure notice, revoke-all + class column, conversation server grant) reads this file; it starts only after the maintainer is asked (MC-3621/3622).
