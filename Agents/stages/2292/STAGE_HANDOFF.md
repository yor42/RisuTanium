# Stage handoff: D1-3b (#2292), next D1-3c (#2293)

Maintainer ruling MC-13422 split D1-3 into three stages. This file closes stage D1-3b; D1-3a's handoff is `Agents/stages/2284/STAGE_HANDOFF.md`.

## Completed

- PR for branch `claude/d13b` (closes #2292), planned on origin/main 5b6ca3dbd, fast-forwarded to d924592cf before commit (no overlapping file).
- Gate 1 by fresh `opus-reviewer`s: round 1 REJECT (grant barrier ignored the restore/import seal; deletion barrier not re-checked right before the native write; refusals in a grant run with an unresolved alias carried no `sub`), round 2 REJECT (the revision read the workspace deny view before `list`/`walk` on the root path), round 3 EDITORIAL (E1-E4, applied in implementation). Gate 2: EDITORIAL (F1-F5 applied in this PR; F6, F7 known limitations).
- Changed contract: security boundary. A folder tool call in a run holding assistant folder grants names its folder by the `folder` alias argument; it acts only on the one grant entry with that exact alias, and every native call uses that entry's handle. TS refuses a call whose grant lacks the tool's rights before any native read, preview or card (`folder_write` is checked again after the existence probe). The approval binding gains `alias` and `handle`; the client writes only when kind, alias, handle and rootKey match the live entry. A deleting assistant or a sealed grant store refuses grant calls in the gate, at the end of the preview and synchronously before the native write. Grant-run decisions are audited with `sub/gr/rt/dur` and `ws: null`. The root (workspace) path keeps today's order of calls.

## Architectural decisions

- One `FolderTarget` (root or grant) per call, resolved by a pure leaf function and passed through the existing gate, preview, binding and client.
- Grant writes go through a new unjournaled `folderGrantWrite` in `folderUndo.ts` (root lock, pre-hash check, handle address); every grant change is written `undo: 'off'` until D1-3c, because the v1 journal cannot hold grant-owned entries (MC-13423).
- The card names the folder by its alias first in the summary; no new strings (MC-13500).
- The open-runs registry and the delete step's run close go to D2-1 (MC-13501), with the acceptance row "deleting an assistant closes every open run of that assistant; a leaked run never survives a page reset".
- No native change, no locale keys, no production caller (D2-1 opens runs).

## Files

Source: `src/ts/process/mcp/folder/{folderGrants,folderApproval,folderGate,folderUndo}.ts`, `src/ts/process/mcp/{folderclient,toolAuthorize,toolAudit}.ts`, `src/ts/process/request/toolLoop.ts` (comment only). Tests: new `src/ts/process/mcp/tests/toolGateFolderGrant.test.ts`, new `src/ts/process/mcp/folder/tests/folderTarget.test.ts`; edited `folderWriteFake.ts`, `folderUndoRig.ts`, `folderApproval.test.ts`, `folderclient.test.ts` under `src/ts/process/mcp/folder/tests`. Records: `Agents/stages/2292/PLAN.md` (approved plan, revision 3), `Agents/mc/d13b.md`.

## Tests and evidence

- `pnpm check` 0 errors (run independently by the session).
- Targeted vitest over `src/ts/process/mcp/tests`, `src/ts/process/mcp/folder/tests`, the turnScope tests and `src/ts/bootstrap.folderGrants.test.ts`: 115 files, 2987 tests pass on the merged base d924592cf (run by the session).
- Red on base: the new-behaviour rows fail on assertions against a scratch copy with the base source; T22 (root path order) is a compatibility guard and passes on base, its evidence is mutant M34.
- Mutants: every planned mutant (M1-M36, M17 split in two) killed in scratch copies (implementer 34, test-warrior M22, M28, M36); the Gate 2 reviewer's own set in its report.
- Local runs used the main checkout's installed packages, which predate origin/main's lockfile; CI uses the lockfile.

## Known limitations

- Every grant change is unjournaled (`undo: 'off'`) until D1-3c; D2-1 must merge after D1-3c.
- No TS Once counter; native `once-used`/`grant-expired` is the budget.
- Mixed runs (workspace folder plus grants, or two subjects) refuse every folder call.
- Pending journal entries under a rootKey are not resolved by a grant write; a grant write with an unknown outcome leaves any temp file to the native side.
- `utility-task` grant subjects are bounded in TS by the seal only.
- The deletion barrier is checked once per read call, not before each native read of a search; preview content read after a delete starts is never shown.
- The grant seal is a boolean, not a count.
- Gate 2 F6/F7: the client's rootKey and rights binding compares, the grant write's pre-hash compare and the target check's catch path have no killing test (near-equivalent or backed by the native re-check).

## Instructions for D1-3c (#2293)

Unchanged from `Agents/stages/2284/STAGE_HANDOFF.md`, plus: use the real journal mode with the v2 owner tag for Session and Remember grant writes instead of the off-only rule, relax the client's `undo === 'off'` guard for non-Once grants only, keep the Once-off test and add a reproducer of its own; `folderGrantWrite` then journals or folds into `journaledWrite`.

## Instructions for D2-1

The run registry and delete-step close (MC-13501); `ToolLoopGrantEntry.rootKey` must be `folderRootKey(view.canon)`; aliases unique per run (duplicates are refused); grant tools come from `FOLDER_GRANT_TOOLS` filtered by `folderToolRightsAllow`; a dedicated card line naming the folder by its label (MC-13500).
