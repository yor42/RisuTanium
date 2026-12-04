# STAGE_S2B_HANDOFF #1265 (T2), 2026-12-04

Delivered: S2b of PLAN.md (grants v2 with `url`, `cap`, `exp`; validity and status; save-failure notice; revoke-all with a class line; conversation server grant). PR from `claude/1265-s2b`, `Refs #1265` (the issue closes with the last stage). Entries: `Agents/mc/1265-s2b.md` (MC-7510..7515; 7516..7519 unused).

## Changed
- `src/ts/process/mcp/toolGrants.ts`: v1 and v2 reader, v2 writer (`{v:2, grants:{ws:{url:{tool:{at,cap,exp}}}}}`), v1 entries mapped to `internal:workspace` and stamped at the first rewrite, stale-but-kept entries written back as parsed, `hasToolGrant(ws, url, tool, cap)` with the validity rule, `addToolGrant(ws, url, tool)` refusing non-known-internal urls (C4), url-aware revoke, `revokeAllToolGrants`, `listToolGrants` with `url`, `cap`, `exp`, `status`; restore clear writes an empty v2 file.
- `toolAuthorize.ts` (step 6 and answer handling only): v2 lookup with the per-call class; a false `addToolGrant` runs the call once and queues `alerts.workspaceToolGrantNotSaved`; `stopped()` re-checked after the save (E3); conversation server grant when `toolLoop.conversation` is set, MC-3413 chat grant otherwise.
- `serverChatGrants.svelte.ts`: `noteActiveConversation`, `isActiveConversation`, `hasServerConversationGrant`, `addServerConversationGrant` (memory only).
- `request/toolLoop.ts`: `ToolLoopConversation {key, mode}`, `ToolLoopState.conversation?`.
- `utilityConversation.svelte.ts`: New calls `noteActiveConversation(null)`.
- `WorkspaceToolGrants.svelte`: class line, "Needs approval again", "Expires <date>", "Revoke all" behind one confirm.
- `en.ts` + 7 locales: 7 keys (Korean provisional, in the PR body).
- Tests: new `toolGrantsV2.test.ts`, `toolAuthorizeGrantsV2.test.ts`, `toolAuthorizeNotSaved.test.ts`; existing grants, gate, restore and Settings tests moved to the url-aware API.

## Not changed on purpose
Allowance and its end on revoke-all (S3, TS-24), audit and audit `dec: once` (S4), folder consent (S2c), any producer of `toolLoop.conversation` (#1266 X6).

## Notes for later stages
- T3 (#1266): set `toolLoop.conversation = {key, mode}` in the run owner and call `noteActiveConversation(key)` when a conversation becomes active (and `null` when none is). Until then the conversation server grant is never offered.
- S3: revoke-all must also end live allowances (`revokeAllToolGrants` is the hook point; the Settings button calls it).
- S2c/T6: a future `internal:folder` grant needs its url in `classifiedInternalUrls()` and a base class with `always` (folder-write has none until undo, MC-7191).
- Known limitation (MC-7511): an overflowing `exp` literal in a hand-edited file turns active after a rewrite.
- Leftovers (Gate 2 optional, not done): E4 the "revoke names the url" row would be stronger with a second url first in its fixture (a first-url mutant survives; equivalent in production, where only `internal:workspace` can be stored); E6 a row with `exp <= 0` shows "Expires " with no date (the row is stale anyway).
- The plan's "workspace exists" validity condition is enforced at the gate by the missing-record refusal, not in toolGrants.ts; an orphan row lists as active under "Deleted workspace".

## Gate 2
Round 1 (fresh opus-reviewer): [EDITORIAL], no substantive finding. E1 recorded as a known limitation (MC-7511), E2 doc comment, E3 test label and E5 indentation fixed, E4/E6 left as optional leftovers. TS-23 reproducers fail by assertion on base d9a68803f (4 R rows), guards pass on base. Reviewer mutants 12/13 killed (Mk survived, equivalent in production).
Process incidents (disclosed): the implementer wrote toolGrants.ts and WorkspaceToolGrants.svelte once each through a PowerShell script instead of the Edit tool (in scope; reviewer checked both diffs, encoding and line endings).

## Tests
Implementer: 755 files, 12,966 passed, 1 skipped. Reviewer: 36 files, 643 passed; localeParity 7/7; svelte-check 0 errors, 5 existing warnings. Mutants killed: M4, M5, M15, M23, M24, M29, M42, M43a/b, M51, C2 mutant, result-ignored, E3 re-check; M49 lookup form equivalent.

## Device rows
None run by S2b. PLAN device row "Settings list with needs approval again and revoke-all confirm" and the "not saved, will ask again" notice ride S6.

## Next stage
S2c (folder-consent store, `resolveFolderBinding`, restore clear) or S3, per lane A; starts only after the maintainer is asked (MC-3621/3622).
