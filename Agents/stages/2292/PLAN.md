# D1-3b (#2292) plan, revision 3: assistant folder grants, gate and tools (Tier 2, security enforcement)

Designer plan, revision 3, 2026-12-19. This revises `C:/Users/yor42/AppData/Local/Temp/d13b/plan-r2.md` after the Gate 1 round 2 `[REJECT]` in `C:/Users/yor42/AppData/Local/Temp/d13b/g1-2.md`. That report confirmed every round 1 finding (F1 to F8) closed.
- Base: worktree `C:/Projects/RisuAI/.claude/worktrees/d13b`, branch `claude/d13b`, HEAD `5b6ca3dbd`.
- Inputs: the previous plan, both Gate 1 reports, `Agents/mc/d13b.md` (MC-13500, MC-13501), `Agents/mc/d13.md` (MC-13420 to MC-13425), `Agents/stages/2284/STAGE_HANDOFF.md`, and the source cited under Premises.
- No repository write. The Orchestrator places this file as the stage plan.

Revision 3 changes only three things:
- **Stage 6 read handlers (N1).** The handlers take the `FolderTarget` itself and read the deny view at the same statement as today, after `list` or `walk` returns. The root path's order of calls is therefore exactly today's.
- **Stage 3 preview (N2).** A synchronous barrier check is added at the end of the grant preview, before the card.
- **Wording.** The fixes for N3, N4 and N5, plus T22, T23 and mutants M34 to M36.

Everything else is carried over from revision 2 unchanged.

## Summary

- A run that holds assistant folder grants (`toolLoop.grants`, from D1-3a) gets working folder tools.
  - Each call names its folder by an alias argument (`folder`).
  - The alias resolves to exactly one `ToolLoopGrantEntry`, and every native call uses that entry's handle, never a root string.
- TS refuses a call before any native call when its grant lacks the tool's rights. `folder_write` is checked again after the existence probe and before any content read or card.
- One synchronous rule, `folderGrantSubjectHolds(sub)`, applies the restore/import seal and the deletion barrier. It is checked:
  - at the gate, before the root check;
  - at the end of the preview, before the card (N2);
  - at the client;
  - immediately before the native write, with no await in between.
- The approval binding gains `alias` and `handle`, and the client writes only when the live target matches them.
  - Grant writes go through a new unjournaled `folderGrantWrite`.
  - Every grant change is `undo: 'off'` in this stage, and Once changes always will be (MC-12541, MC-13423).
- Every `internal:folder` decision in a grant run is audited with `sub/gr/rt/dur` and `ws: null`, including refusals whose alias did not resolve.
- Root (workspace) read handlers keep today's order of calls: the native `list` or `walk` comes first, and the deny view is read after it (N1). T22 pins this.
- Decided by the maintainer:
  - MC-13500: the card summary puts the alias first, with no new strings.
  - MC-13501: the open-runs registry and the delete-step run close go to D2-1.
- No locale keys, no native change, no PC or device rows. D2-1 must merge after D1-3c.

## Requirements and scope

In scope (issue #2292, the handoff's "Instructions for D1-3b", mode-neutral per MC-13421):
1. A tool alias argument. The folder client, the gate and `toolAuthorize` address the folder by the run's handle.
2. The approval binding gains alias and handle, and `writeTool` compares them.
3. A TS right check before the preview (D1-DESIGN section 3).
4. Single Once changes are written with `undo: 'off'` (BATCH-GRANT-DESIGN 3.5(ii) and 14; MC-12541).
5. The open-runs registry and the delete step's run close go to D2-1 (MC-13501). D1-3b adds only the TS deletion barrier, plus the seal barrier that the root path already has.
6. The grant card names the folder by putting the alias first in the summary, with no new strings (MC-13500).

Out of scope:
- D1-3c (#2293): undo journal v2, the `resolveHeld` grant branch, `folderUndoRun`, the audit and undo clears in `.bin` import and `.rtb` restore, `deviceConsentClear.ts`, and their locale keys.
- D1-4: audit display words.
- D2-1: the production caller, the `advertisedFor` wiring, the grant card's dedicated folder line (MC-13500), the open-runs registry and the delete-step close (MC-13501).
- Files other lanes are editing:
  - `src/ts/process/utility/conversations/*`, `utilityPromptHost` and `hybridEntry` (W-1 #2309);
  - `src/lib/Manager/*` (M2/M3).

`utilityConversation.svelte.ts:97` calls `folderRootCheck(folder)`, so that function keeps its signature and behaviour.

### Sizing (short)

- **Trigger:** Tier 2 critical, security enforcement: what a model-driven tool call may read or write through a grant.
- **Subsystems:**
  - the tool gate (the folder steps of `toolAuthorize.ts`);
  - the folder gate (`folderGate.ts`);
  - the approval binding (`folderApproval.ts`);
  - the folder client (`folderclient.ts`);
  - the folder write path (`folderUndo.ts`, one new unjournaled function);
  - the grant barrier (`folderGrants.ts`, one export);
  - the audit input (`toolAudit.ts`, a nullable subject);
  - one comment in `toolLoop.ts`.
- **Estimate (INFERRED):**
  - Source: 320-420 lines over 8 files.
  - Tests: 900-1250 lines over 2 new test files, plus edits to 4 existing fixture or test files.
- **Smallest coherent correction:**
  - Resolve one `FolderTarget` per call in a pure leaf function.
  - Pass it through the existing gate, preview, binding and client wherever they use `toolLoop.folder` today, without moving any existing statement of the root path.
  - Add one unjournaled grant write function and one synchronous grant barrier.
  - No new source module, and no refactor of `journaledWrite`.

## Approach and stages

One PR, implemented in this order. `pnpm check` stays green after each stage.

### Stage 1: `src/ts/process/mcp/folder/folderGrants.ts` (one export)

- `export function folderGrantSubjectHolds(subject: GrantSubject): boolean` returns `refusalOf(subject) === null`. It is synchronous and never awaits.
- It is false in two cases:
  - while `sealFolderGrants()` holds the seal: during a restore, or during a `.bin` import through `deviceConsentClear`'s keep-sealed clear;
  - for an assistant whose `assistantAcceptsWork(id)` is false. That covers a deletion from `markAssistantDeleting` on, and an assistant that no longer exists.
- Comment: this is the barrier for using a handle that has already been minted, the same rule `gatedCall` applies to minting. Callers check it synchronously right before each native call, or each card, that they guard.
- Reusing `refusalOf` keeps one rule for minting and use. A `utility-task` subject is bound by the seal only, because there is no TS registry of utility tasks.
- Why it lives here:
  - `grantsSealed` is private to this module (`folderGrants.ts:217`).
  - The module already imports `assistantAcceptsWork` statically (`folderGrants.ts:6`).
  - Importing it registers nothing: the delete step is added only by `registerFolderGrantsDeleteStep()` (`folderGrants.ts:492`).

### Stage 2: `src/ts/process/mcp/folder/folderApproval.ts` (leaf; only type imports added)

- `export const FOLDER_GRANT_ARG = 'folder'`: the key of the alias argument.
- `export type FolderTarget = { kind: 'root', folder: ToolLoopFolder } | { kind: 'grant', entry: ToolLoopGrantEntry }`.
- `export function folderRunSubjectOf(grants: ToolLoopGrants): GrantSubject | null` returns the subject every entry shares.
  - It returns null when there are no entries, or when two entries differ in `sub.kind` or `sub.id`.
  - A native run has one subject (`folder_run_open({subject, ...})`, D1-DESIGN section 2), so different subjects can only come from a producer defect.
- `export function folderTargetOf(toolLoop: ToolLoopState | undefined, args: unknown): FolderTarget | null` is synchronous and never throws:
  - No loop: null.
  - `folder` and `grants` both set: null. This fails closed (D2-BOUNDARY I4: a workspace input never takes grants).
  - `folder` only: the root target. An alias key in the arguments is ignored, so the workspace path is unchanged.
  - `grants` only:
    - null when `folderRunSubjectOf(grants)` is null;
    - otherwise read `folderArgString(args, FOLDER_GRANT_ARG)`. Exactly one entry with `entry.alias === alias` gives the grant target. The match is exact and case-sensitive, with no trimming or normalization.
    - No match, more than one match, or a missing or non-string alias gives null.
  - Neither set: null.
- `export function folderGrantAuditOf(toolLoop: ToolLoopState | undefined, target: FolderTarget | null): FolderGrantAudit | undefined` is pure:
  - No `grants` on the loop: undefined, so root runs are audited exactly as today.
  - Grant target: `{ subject: entry.sub, grant: entry.grant, rights: entry.rights, duration: entry.duration }`.
  - Any other case in a grant run (alias unresolved, both set, or mixed subjects): `{ subject: folderRunSubjectOf(grants), grant: null, rights: null, duration: null }`. The subject may be null.
  - `FolderGrantAudit` is the type of `AuditInput.folderGrant` after Stage 7.
- `export function folderAddressOf(target): string | FolderAddress`: root gives `folder.canon`, grant gives `{ handle: entry.handle }`.
- `export function folderToolRightsAllow(name: string, rights: readonly FolderRight[]): boolean`. The table mirrors the native needs (`commands.rs:329-355`, `write.rs:366,487,543`) plus the reads the preview makes:

  | Tool | Rights needed |
  |---|---|
  | `folder_list` | discover |
  | `folder_read` | read |
  | `folder_search` | discover + read |
  | `folder_write` | read + (create or modify) |
  | `folder_edit` | read + modify |
  | `folder_move` | read + move |
  | `folder_delete` | read + delete |
  | any other name | never allowed |

- `export function folderWriteRightOf(op: FolderBinding['op']): FolderRight` maps each op to its right: create to create, replace to modify, move to move, delete to delete.
- `export function folderGrantUndoMode(duration: FolderGrantDuration, journalMode: FolderUndoMode): FolderUndoMode` gives `off` for `once` and `journalMode` for anything else. Comment: a Once change is never journaled and can never be undone (MC-12541).
- `export const FOLDER_GRANT_JOURNAL_MODE: FolderUndoMode = 'off'`. Comment: the journal index cannot hold grant-owned entries before its v2 (MC-13423); the grant undo stage replaces this.
- `export function folderChangedKey(target, rel): string`: root gives `rel`, so ledger keys are unchanged; grant gives `JSON.stringify([entry.alias, rel])`.
- `FolderBinding` gains `readonly alias: string | null` and `readonly handle: string | null`. Both are null on a root binding and both are strings on a grant binding.
- `recordFolderApproval` and `takeFolderAuthority` are unchanged.

### Stage 3: `src/ts/process/mcp/folder/folderGate.ts`

- `export async function folderTargetHolds(target): Promise<boolean>` never throws; a throw counts as false.
  - Root: `folderConsentHolds(target.folder)`, unchanged. This is already false while the consent seal holds.
  - Grant: `(await import('./folderGrants')).folderGrantSubjectHolds(target.entry.sub)`.
  - The lazy import keeps the module's rule that a gate which never sees a folder call never loads the folder modules (`folderGate.ts:11-14`). `folderConsent.ts` imports `folderGrants` statically, so a folder call loads no new module.
- `export async function folderTargetCheck(target): Promise<FolderRootCheck>`:
  - Root: `folderRootCheck(target.folder)`, unchanged.
  - Grant: `checkRoot({handle})`. `not-consented`, `bad-handle` and `grant-expired` give `no-folder`. Any other failure, or a malformed reply, gives `folder-missing`.
- `previewFolderWrite(name, snapshot, args, target: FolderTarget, judgePaths, toolLoop?)`. Its only caller is `toolAuthorize.ts:519`.
  - `canon` is replaced by `at = folderAddressOf(target)` for `hash`, `readHashed` and the probe of the move target.
  - **Right check (grant target, `folder_write` or `folder_edit`).** Immediately after the first `hash` and before `readHashed`, return `codeStop('no-right')` in two cases: the op would be `replace` and the entry lacks `modify`, or the op would be `create` and the entry lacks `create`. For move and delete, the static check has already decided the right.
  - **Barrier check at the end of the preview (grant target, N2).**
    - The grant branch obtains `folderGrantSubjectHolds` with one `await import('./folderGrants')` before its first native call. The module is already loaded by `folderTargetHolds`.
    - After the preview's last native call and its last comparison, and immediately before it returns the ok preview, it checks `folderGrantSubjectHolds(entry.sub)` synchronously. When the check fails it returns `codeStop('grant-expired')`.
    - That stop takes the existing `folderStopDecision` path: refused, reason `no-folder`, `refusedToolContent`, no card and no binding (`toolAuthorize.ts:298-317`; the `grant-expired` mapping in `folderApproval.ts:177-239`).
    - From that return to `askToolApproval`, the gate awaits nothing for an `internal:folder` call: the comment at `toolAuthorize.ts:655-656` says so, and Premises confirms it.
    - Root targets are unchanged.
  - **Binding.** `alias` and `handle` come from the entry, or are null for root. `rootKey` is `folderRootKey(canon)` for root and `entry.rootKey` for a grant. `undo` follows today's rule for root, and is `folderGrantUndoMode(entry.duration, FOLDER_GRANT_JOURNAL_MODE)` for a grant.
  - The journal status is read for root targets only. `changedKey` uses `folderChangedKey(target, rel)`.
- `folderConsentHolds` and `folderRootCheck` stay exported and unchanged.

### Stage 4: `src/ts/process/mcp/toolAuthorize.ts` (`authorizeToolCall`, `decideToolCall`, `recordDecision`)

- **`authorizeToolCall`**, synchronously, before `await decideToolCall(...)`:
  - `const folderTarget = info.mcpURL === 'internal:folder' ? folderTargetOf(info.toolLoop, args) : null`.
  - `const grantAudit = info.mcpURL === 'internal:folder' ? folderGrantAuditOf(info.toolLoop, folderTarget) : undefined`.
  - `decideToolCall` receives `folderTarget` as a parameter. `authorizeToolCall` is its only caller (`toolAuthorize.ts:193`), so the target is resolved once.
  - `recordDecision(decision.audit, name, args, info, grantAudit)`.
- **`decideToolCall`:**
  - The `!info.toolLoop?.folder` refusal becomes `folderTarget === null`, with today's content and reason `no-folder`.
  - The consent step becomes `!(await folderTargetHolds(folderTarget))`, refused `no-folder`. It is still the one await at that step, so the "Check A" comment keeps its meaning.
  - **New synchronous right check,** right after the consent step and before any native call. For a grant target with `!folderToolRightsAllow(name, entry.rights)`:
    - the content is `folderWriteCodeContent(name, 'no-right')`;
    - the tag is `folderCodeTag('no-right')`;
    - the result is refused, reason `floor`, model text `FOLDER_NOT_ALLOWED_TEXT`, never counted toward the error cap.
  - The view, deny-rule and hook steps keep their code.
    - For a grant target `hookWorkspaceIdOf` is undefined (`hookEngine.ts:17-19`), so no workspace deny rule or hook applies (D1-DESIGN section 3).
    - The floor still applies to both kinds.
  - The root check uses `folderTargetCheck(folderTarget)`, and the preview receives `folderTarget`.
  - **Summary of a grant write (MC-13500):** `describeToolCall(name, aliasFirst(parsed), ...)`, where `aliasFirst` returns `{ [FOLDER_GRANT_ARG]: alias, ...rest }`. This is display only, since the binding keeps the snapshot, and the clipped summary always names the folder.
- **`recordDecision`** gains an optional `folderGrant` argument and passes it through to `appendAudit`.
  - Every decision of an `internal:folder` call in a grant run therefore carries `sub/gr/rt/dur` and `ws: null`: whether it ran or was refused, and whether or not its alias resolved.
- **The other appends in this file:**
  - `consultSlot`, `covered` and `appendAuditOnce` cannot fire for `internal:folder`. They need a bound `workspaceId`, an `internal:workspace` URL, a workspace server or a third-party server (`toolAuthorize.ts:543-626`).
  - The second `recordDecision(dialogAudit(answered), ...)` in `decideToolCall` (`toolAuthorize.ts:762-764`) is unreachable for `internal:folder` (N4). It runs only when `serverStale()` is true, and `serverStale()` is false whenever `isOffered` is null. `isOffered` is null unless the URL is a workspace server URL (`toolAuthorize.ts:440,459,493`).
  - So the one `recordDecision(decision.audit, ...)` in `authorizeToolCall` is the only append for a folder decision, and CC-8's "every decision" holds.
- Decisions on non-folder tools in a grant run are not grant entries. They name no granted folder, and MC-13420 concerns entries that name grants.

### Stage 5: `src/ts/process/mcp/folder/folderUndo.ts` (one new export; `journaledWrite` untouched)

- `export type FolderGrantWriteInput = { handle: string, rootKey: string, op: FolderJournalOp, signal: AbortSignal, holds: () => boolean }`. `holds` is synchronous; the client passes `() => folderGrantSubjectHolds(entry.sub)`.
- `export async function folderGrantWrite(input): Promise<JournaledWriteResult>` runs inside `withFolderLock(input.rootKey, ...)`:
  1. If `!holds()`, return `{ ok: false, kind: 'code', code: 'grant-expired' }` with no native call. This avoids a probe after a lock wait.
  2. Call `seeHash(backend, {handle}, rel)` and compare against `opSource(op).preHash`. A mismatch returns `changed`; a coded failure returns its code.
  3. If `signal.aborted`, return `stopped`. Then, with no await in between, return `grant-expired` as in step 1 if `!holds()`.
  4. Synchronously after step 3, make the same backend call as `journaledWriteHeld`, addressed by `{handle}`. The backend methods reach `invoke` with no await before it (`folderBackend.ts:299-318,352-361`).
  5. Results:
     - success gives `{ ok: true, entryId: null, settled: true }`;
     - an unknown outcome gives `{ ok: false, kind: 'unknown', entryId: null }`;
     - a code is returned as a code.
- `grant-expired` is answered the way the native revoke would answer it: refused, `no-folder`, `refusedToolContent` (`folderApproval.ts:189-193,221-225`). The model and the step list cannot tell the TS barrier from the native one.
- It never calls `resolveHeld`, `listFolderBindings` or `removeTemp`, and never reads or writes the index or a blob.
- `seeHash`'s first parameter widens to `string | FolderAddress`. Its only body call is `backend.hash`, which accepts both.

### Stage 6: `src/ts/process/mcp/folderclient.ts`

- **Grant tool list.** `FOLDER_GRANT_TOOLS: readonly MCPTool[]` holds the seven tools.
  - Each has a required `folder` string property, added first: "The granted folder, by the name it was given to you."
  - The descriptions say "a folder you were granted" instead of "the real folder on this computer".
  - `folder_delete` drops the sentence "A copy is kept for Undo when the file is 5 MiB or smaller" (`folderclient.ts:104`). No grant tool description mentions Undo.
  - These are English model-facing constants, not locale strings. Nothing advertises them in this stage; D2-1 wires them into `advertisedFor`.
- **Read handlers (revised for N1).** `listTool`, `readTool` and `searchTool` take `(target: FolderTarget, name, args)` instead of `(folder: ToolLoopFolder, name, args)`, and `HANDLERS` changes its type with them. The body of each handler keeps its statements in today's order. Two expressions change:
  - **Native address.** Each place that passes `folder.canon` passes `folderAddressOf(target)` instead: `list` in `listTool`, `readMany` in `readTool`, and `walk` and `readMany` in `searchTool` (`folderclient.ts:210,245,302,320`).
  - **Deny view.** A private `folderDenyViewOf(target: FolderTarget): WorkspacePolicyView | null` returns `getWorkspacePolicyView(target.folder.workspaceId)` for a root target and null for a grant target.
    - It is called at exactly the statement where `getWorkspacePolicyView(folder.workspaceId)` is called today, after `list` or `walk` has returned (`folderclient.ts:214,307`).
    - Comment: "Read after the native list or walk returns, so a deny rule added, or a workspace removed or made unreadable, during that call still hides what it names."
  - With a null view, `listTool` keeps `unfloored` without calling `filterDeniedPaths`, and `pathRulesExist` is treated as false. `searchTool` likewise skips `filterDeniedPaths` and keeps its floor, unaddressable and large filters.
    - A null-workspace view would filter everything (`workspacePolicy.ts:196-198,347-349`), so a grant target must never reach `getWorkspacePolicyView`.
  - `readTool` reads no view today and reads none after.
  - **Root order is unchanged.** For a root target, each handler makes the same native calls with the same arguments in the same order, and reads the view at the same point: after the `list` or `walk` reply and before the filter and any `readMany`. T22 pins this, and M34 is the mutant that breaks it.
  - **Why this shape (N1, second consecutive reject).** The brief asked whether the root ordering change was needed at all. It was not: it came only from building a `{at, view}` reach in `callTool` before the handler ran. Options weighed:
    - (a) Pass the existing `FolderTarget` and read the view at today's statement (chosen). It needs no new type and moves no root statement. The per-kind decision sits in one private function, and it reuses `folderAddressOf` from Stage 2.
    - (b) The reviewer's view thunk, `view: () => WorkspacePolicyView | null`. Its behaviour equals (a), but it adds a reach type that only re-packs what `FolderTarget` already holds.
    - (c) `workspaceId: string | null` in the reach, with null meaning "no filter". Its behaviour also equals (a), since `ToolLoopFolder.workspaceId` is a non-null `string` (`toolLoop.ts:114-118`). But it gives `null` two meanings next to `getWorkspacePolicyView(null)`, which denies everything, and that invites the M19 confusion.
    - (d) Leave the root handlers untouched and add separate grant handlers. This keeps the root path byte-identical, but it duplicates about 110 lines of list and search logic, including the floor, unaddressable and large filters. Two copies of a security filter can drift, so it is rejected.
- **`callTool`.**
  - `const target = folderTargetOf(ctx?.toolLoop, args)`; a null target answers `refusedToolContent`.
  - For a grant target, `const { folderGrantSubjectHolds } = await import('./folder/folderGrants')`, then synchronously:
    - `!folderGrantSubjectHolds(entry.sub)` answers `refusedToolContent`, tagged refused `no-folder`;
    - `!folderToolRightsAllow(name, rights)` answers `folderWriteCodeContent(name,'no-right')`, tagged `folderCodeTag('no-right')`.
  - The read handler then runs with `target`. A read handler may make a few native read calls (a search walks, then reads). The barrier is checked once, at the start of the handler, not before each read (Risk 6).
- **`writeTool(target, name, args, toolLoop)`**, after today's tool and `argsJson` checks:
  - Root target: requires `binding.alias === null && binding.handle === null` plus today's `rootKey` compare, then calls `journaledWrite` unchanged.
  - Grant target: requires all of the following, then calls `folderGrantWrite({ handle, rootKey, op, signal, holds: () => folderGrantSubjectHolds(entry.sub) })`:
    - `binding.alias === entry.alias`;
    - `binding.handle === entry.handle`;
    - `binding.rootKey === entry.rootKey`;
    - `binding.undo === 'off'`;
    - `entry.rights` holds `folderWriteRightOf(binding.op)`.
  - Any mismatch answers `NOT_APPROVED` with no native call.
  - Result mapping is unchanged, with no `undo` tag (`entryId` is null). `noteFolderChanged` uses `folderChangedKey(target, rel)`.

### Stage 7: `src/ts/process/mcp/toolAudit.ts` (nullable subject)

- `AuditInput.folderGrant.subject` widens to `GrantSubject | null`, exported as `FolderGrantAudit` for Stage 2.
- `subjectOf(null)` returns `'invalid'`, through an explicit branch before the id read. Today `subject.id` on null would throw inside `appendAudit`.
- `'invalid'` already marks a subject the log cannot name (handoff EA1). The entry is still a grant entry under D1-3c's predicate `typeof sub === 'string'` (`2284/STAGE_HANDOFF.md:43`).
- Nothing else in this file changes: `ws` stays forced to null, and no alias, handle, canon or label is read (`toolAudit.ts:278-308`).

### Stage 8: open-runs registry and the delete step's run close: D2-1 (MC-13501)

MC-13501 decides that D2-1 owns two things: the TS open-runs registry, and the grants delete step's `invalidate`, which closes the subject's runs. D1-3b adds only the TS deletion barrier (Stages 1, 3, 5 and 6).

Authority still ends on delete without them:
- natively, the delete step's `remove` revokes the subject's grants (`folderGrants.ts:501-515`);
- in TS, `folderGrantSubjectHolds` refuses every grant call from `markAssistantDeleting` on (`assistantLifecycle.ts:118-140`). It is checked at the gate, at the end of the preview, at the client, and immediately before a native write.

D2-1 carries MC-13501's acceptance row: "deleting an assistant closes every open run of that assistant; a leaked run never survives a page reset".

### Stage 9: `src/ts/process/request/toolLoop.ts` (comment only)

The comment on `ToolLoopGrantEntry.rootKey` changes from "the consented canonical root" to "the `folderRootKey` of the granted canon (64 lower hex); the binding and the write lock compare it". This is a shared file: one comment line, no type change.

## Expected files

Source (8 files):
- `src/ts/process/mcp/folder/folderGrants.ts` (one export)
- `src/ts/process/mcp/folder/folderApproval.ts`
- `src/ts/process/mcp/folder/folderGate.ts`
- `src/ts/process/mcp/toolAuthorize.ts`
- `src/ts/process/mcp/folder/folderUndo.ts` (new export, widened private parameter)
- `src/ts/process/mcp/folderclient.ts`
- `src/ts/process/mcp/toolAudit.ts` (nullable subject only)
- `src/ts/process/request/toolLoop.ts` (comment only)

Tests:
- new `src/ts/process/mcp/tests/toolGateFolderGrant.test.ts`
- new `src/ts/process/mcp/folder/tests/folderTarget.test.ts`
- edited `src/ts/process/mcp/folder/tests/folderWriteFake.ts`: handle support (fixture below)
- edited `src/ts/process/mcp/folder/tests/folderUndoRig.ts`: the probe interceptor resolves a handle
- edited `src/ts/process/mcp/folder/tests/folderApproval.test.ts`: the binding literal gains `alias: null, handle: null`
- edited `src/ts/process/mcp/folder/tests/folderclient.test.ts`: T22 is added. No existing test or assertion in it changes.

Not touched: `folderBackend.ts`, `folderConsent.ts`, `advertisedFor.ts`, `turnScope.ts`, `assistantLifecycle.ts`, `assistantModel.ts`, `workspacePolicy.ts`, any `src/lang/*`, any native file.

## Changed contracts (each with the failure it prevents)

- **CC-1 Alias resolution (security boundary).**
  - Rule: a folder call acts only on the one entry whose alias equals the call's `folder` argument exactly, in a run whose entries share one subject. Anything else is refused `no-folder` with no native call.
  - Prevents:
    - an invented, case-variant or duplicate alias reaching the first entry or another grant;
    - a run with both a workspace folder and grants writing to the wrong one;
    - a mixed-subject run acting under another subject.
- **CC-2 Handle addressing.**
  - Rule: every native call of a grant call carries `{handle}` and never `root`.
  - Prevents: the allow set answering a grant call, and any root string reaching the wire from a grant run (D1-DESIGN invariants 1-2).
- **CC-3 TS right check first.**
  - Rule: a call outside the entry's rights is refused before any native call. For `folder_write`, Create or Modify is checked after the probe and before the content read and the card.
  - Prevents: a card for a change native will refuse, and a content read and diff that serve no approval.
- **CC-4 Expired, revoked or barred grant.**
  - Rules:
    - `bad-handle` or `grant-expired` at the root check is refused `no-folder` before any preview.
    - A spent Once grant answers `grant-expired` at the preview's first native call, so no card appears.
    - A grant whose subject stops holding during the preview gets no card either (N2).
  - Prevents: a card for a dead grant; `grant-expired` counting toward the error cap.
- **CC-5 Approval binding replay.**
  - Rule: a binding writes only when kind, alias, handle and rootKey match the live target, and the tool and arguments JSON match.
  - Prevents:
    - an approval for alias A used under alias B;
    - an approval used after grants were swapped (same alias, new handle);
    - a root approval used on a grant target, and the reverse.
- **CC-6 Once single change unjournaled.**
  - Rule: a Once grant's change is written with `undo: 'off'`. In this stage every grant change is.
  - Prevents: Undo appearing later for a Once change (BATCH-GRANT-DESIGN 14), and a grant-owned entry in the v1 index (MC-13423).
- **CC-7 Seal and deletion barrier on use.**
  - Rule: a grant call is refused with no native call while the grant seal is held, or when its assistant does not accept work. The seal is held during a restore or a `.bin` import clear, and stays held after a failed revoke-all.
  - It is checked at the gate before the root check, at the end of the preview before the card, at the client, and synchronously immediately before the native write.
  - Prevents:
    - a write in the window between the start of a delete, or of a restore or import clear, and the native revoke;
    - a write after a failed revoke-all left only the TS seal;
    - a card for a grant that stopped holding during the preview.
- **CC-8 Audit of grant-run decisions.**
  - Rule: every `internal:folder` decision in a grant run carries `sub`, `gr`, `rt`, `dur` and `ws: null`, and no alias, handle, canon or label.
    - With a resolved target, the four fields come from the entry.
    - Otherwise `gr`, `rt` and `dur` are null, and `sub` is the run's shared subject, or `invalid` when entries disagree or there are none.
  - Prevents: grant-run history going missing from MC-13424's clear predicate, including refusals with folder-relative `tgt` paths; and folder identity appearing in the log.
- **Unchanged contract: the root (workspace) path.**
  - It keeps the same native calls in the same order, the same point of the deny-view read (after `list` or `walk`), and the same codes, texts, ledger keys, journal, binding behaviour and audit entries.
  - Its bindings carry `alias: null, handle: null`.

## Invariants and compatibility

1. A grant call never sends `root`, and a root call never sends `handle`. The backend's exactly-one rule (D1-3a C-1) still applies.
2. A grant call makes no native call until three things hold: its target is resolved, `folderGrantSubjectHolds` is true, and its static rights allow the tool.
3. A grant write's native write call follows a true `folderGrantSubjectHolds` and a false `signal.aborted`, with no await in between. A grant card follows a true `folderGrantSubjectHolds` taken after the preview's last native call. Between that check and the question, the gate awaits nothing except the preview's own return.
4. A TS `no-right` gives the model the same text as a native `no-right`. A TS barrier refusal gives the same text as a native `grant-expired`. None counts toward the error cap.
5. One approval, one call, one target: `alias`, `handle`, `rootKey`, `tool` and `argsJson` all match.
6. A Once grant change is never journaled. No grant change writes the v1 index or a blob, or calls `resolveHeld` or `listFolderBindings`.
7. Workspace deny paths and hooks never apply to grant targets; the floor always applies.
8. On a root target, the client reads the workspace deny view after the native `list` or `walk` reply and before it filters or reads anything, as it does today.
9. Audit entries never carry the alias, handle, canon or label (D1-DESIGN section 12). Every folder decision in a grant run carries `sub`.
10. Mode-neutral: no name, comment or test says Hybrid; the subject comes from the entries (MC-13421).
11. Compatibility:
    - Every existing folder, gate, audit, grants and undo suite passes with its assertions unchanged, apart from the one binding literal. T22 is added to `folderclient.test.ts`.
    - `folderRootCheck` keeps its signature and behaviour.
    - No storage, `.bin`, `.rtb` or upstream data changes; MC-175, MC-223 and MC-350 are untouched. The audit entry format is unchanged, since `sub: 'invalid'` already exists.
    - Android is unchanged: every folder command answers `folder-unsupported` off desktop.

## Acceptance scenarios

- **A1 Grant read path.** A grants-only loop lists, reads and searches through alias A. Every wire call carries A's handle and no `root`, and no deny filter hides entries.
- **A2 Rights.** For each tool, an entry lacking its right is refused (`floor`, not-allowed text) with zero `folder_*` calls, at the gate and at the client called directly. The same call with the right runs.
- **A3 Create/Modify.** Two cases are each refused after exactly one `folder_hash`, with no `folder_read_many` and no card: a create-only grant over an existing file, and a modify-only grant over a missing file.
- **A4 Alias.** Unknown, case-variant, missing and duplicate aliases are refused `no-folder` with zero calls. So is a loop with both `folder` and `grants`, and so is a grants loop whose entries name two subjects.
- **A5 Expired or revoked.** `grant-expired` or `bad-handle` at the root check is refused `no-folder` with no preview and no card. After a Once grant's one change, the next write is refused with no card.
- **A6 Binding.** Each of these answers `NOT_APPROVED` with no write call:
  - the alias changed after approval;
  - the grants were swapped after approval;
  - a root binding on a grant target;
  - a grant binding on a root target;
  - a forged grant binding with `undo: 'keep'`.
- **A7 Once and undo.** A Once grant write runs once with `undo: 'off'`. The card says no undo, the journal index is not written, and the step has no undo tag. The pure rule maps `once` to `off` and `session` to the journal mode.
- **A8 Deletion barrier.**
  - A grant call of an assistant being deleted is refused `no-folder` with zero calls, at the gate and at the client called directly.
  - An assistant marked deleting while the grant preview waits on its last native read: refused `no-folder`, and no card is shown.
  - An assistant marked deleting while an approved grant write waits on its write-path `folder_hash` reply: no `folder_write` is sent, and the call is refused `no-folder`.
- **A9 Audit.**
  - A grant decision entry has `sub`, `gr`, `rt`, `dur` and `ws: null`, and no alias, handle or canon canary.
  - A refusal with an unknown alias in a grant run has `sub: 'a:<id>'`, null `gr/rt/dur` and `ws: null`.
  - A refusal in a mixed-subject run has `sub: 'invalid'`.
- **A10 Ledger.** Three changed-file refusals on `a.txt` under alias A leave `a.txt` under alias B previewable.
- **A11 Root path.**
  - The root path is unchanged (existing suites), and a stray `folder` key on a root call is ignored.
  - A deny rule added, or the workspace removed, while a root `folder_search` or `folder_list` waits on its native `walk` or `list` reply still hides what it names. No denied file is read, and no denied name is returned.
- **A12 Seal.**
  - While `sealFolderGrants()` is held, a grant call is refused `no-folder` with zero `folder_*` calls, at the gate and at the client called directly. After release, the same call runs.
  - A seal taken while the grant preview waits on its last native read: no card.
  - A seal taken while an approved grant write waits on its write-path `folder_hash` reply: no `folder_write` is sent.

## Required tests

The pre-fix base for every row is `5b6ca3dbd`.

Classes:
- **NB:** a red-on-base new-behaviour row, DESIGNED, NOT DEMONSTRATED.
  - It compiles against base exports only and fails on base on the named assertion, because base refuses every call of a grants-only loop with `no-folder` and audits it without `sub`.
  - These rows are not regression reproducers: the feature is absent on base, and no pre-existing defect is fixed.
  - The evidence for the security rules is the mutant kills. This plan has no RR rows.
- **NR:** a new-rule guard. It imports a new export, or its base result is not evidence of the rule. Its evidence is the named mutant kills.
- **CG:** a compatibility guard, which passes before and after as stated in its row.

Every refusal test pairs with a positive control in the same test, so a build that refuses everything fails it.

**Fixture (MC-329).** `FolderWriteFake` is extended to answer handle-addressed calls in the native order of D1-DESIGN section 2 step 4, with the command needs of `commands.rs:329-355` and `write.rs:366,487,543`:
1. Shape: exactly one of `root` and `handle`, else `invalid`.
2. Writes: the token and the write record, with `handle` in the fingerprint right after `root` (the field order of `write.rs:40-91`).
3. The handle must be known, else `bad-handle`; `expire(handle)` makes it `grant-expired`.
4. The right must be held, else `no-right`.
5. Once budget: a settled `Ok` deletes the grant, and later calls by its handle answer `grant-expired`.
6. Then the root-addressed body.

Other fixture rules:
- **Parking a reply** wraps the attached `wire.reply` in the test, holding one named call on a deferred. No fixture API is added for it.
  - T21 holds the write path's `folder_hash`. It arms the deferred only after the dialog spy has answered `once`, so it holds the `seeHash` inside `folderGrantWrite`, not the preview's `folder_hash` (N3).
  - T23 holds the preview's last native read: the `folder_read_many` of a replace.
  - T22 uses `folderWire`'s held-step answer: `reply` may return a promise (`folderWire.ts:20-21`).
- **Gate rig:** the `toolGateFolderWrite.test.ts` pattern: `createRig`, the real gate, the real client and a dialog spy.
- **Barrier rows** use the real `markAssistantDeleting` with an assistant seeded in `DBState.db`, and the real `sealFolderGrants()` and its release.
- **T22** runs on the existing `folderclient.test.ts` setup: the real folder backend over `installFolderWire('windows')`, with `folder_list` and `folder_walk` answered in the native shapes that file already uses. The workspace data change is the same `utilityWorkspaces` record shape as `seed()`.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T1 `grant_read_tools_address_by_handle` | A1 | NB | Base refuses `no-folder` with zero calls. Fails on "content lists entries" and on "every call has `handle`, none has `root`". | Gate rig, handle fake, grants-only loop. |
| T2 `grant_list_applies_no_workspace_deny_filter` | A1 | NB | Base refuses. Fails on the entry names. | A grants-only loop with no `workspace` and no `folder`, the shape D2-1 produces (I4). Nothing is seeded, because the targeted mutant (M19, null-workspace view) filters every entry whatever is seeded (`workspacePolicy.ts:196-198,347-349`). |
| T3 `each_tool_without_its_right_is_refused_before_any_native_call`: 7 tools lacking their right, plus a control with the right. Gate rows call `authorizeToolCall`; client rows call `FolderClient.callTool` without the gate. | A2 | NR | Base fails on reason `floor` (base says `no-folder`). Not evidence. | Gate rig; client with the handle fake. |
| T4 `write_create_only_over_existing_file_refused_before_read_and_card` and `write_modify_only_over_missing_file_refused_before_card`. Control: the same grants succeed in the other case. Asserts exactly one `folder_hash` and no `folder_read_many`. | A3 | NR | Base fails on `floor`. Not evidence. | Gate rig. |
| T5 `unknown_case_variant_missing_duplicate_alias_and_mixed_subject_refused`. Control: the exact alias in a one-subject run runs. | A4 | NR | Base passes the refusals and fails the control. | Gate rig. |
| T6 `folder_and_grants_both_set_refuse_every_folder_call` | A4 | NR | Base uses the root, so "no call names the root" fails on base. That is the new rule, not a defect. | Gate rig, a loop with root and grants. |
| T7 `expired_or_bad_handle_at_root_check_refuses_without_card` and `once_grant_second_write_refused_without_card` | A5 | NR | Base fails the controls. | Handle fake `expire`; Once settle. |
| T8 `alias_changed_after_approval_not_written`, `grants_swapped_after_approval_not_written`, `root_binding_on_grant_target_not_written`, `grant_binding_on_root_target_not_written`, `forged_grant_binding_with_keep_not_written` | A6 | NR | Uses the new binding fields. An import or type failure on base does not qualify. | Gate rig; `recordFolderApproval` for the forged binding. |
| T9 `once_write_is_undo_off_with_no_journal_write`: card `undo: 'none'`, index bytes unchanged, no `undo` in the step tag. | A7 | NB | Base refuses `no-folder` with no card. Fails on "one card, one `folder_write` with `handle`". | Gate rig + journal store snapshot. |
| T10 `grant_undo_mode_rule`: once+keep gives off; session+keep gives keep; remembered+no-copy gives no-copy. | A7 | NR | Missing export on base. | Pure. |
| T11 `deleting_assistant_grant_call_refused_at_gate_and_client`. Gate row: `authorizeToolCall` alone is refused `no-folder` with zero `folder_*` calls, `folder_check_root` included. Client row: `callTool` alone, with no gate, after the mark gives `refusedToolContent` and zero calls. Control: the same entry before the mark runs in both. | A8 | NR | Base fails the controls. | Gate rig; client; `markAssistantDeleting`. |
| T12 `grant_decision_audit_carries_subject_fields_and_no_alias_handle_or_canon`, with canaries for the alias, handle and canon. | A9 | NB | Base's entry has no `sub`. Fails on `sub === 'a:<id>'`. | Gate rig + `listAudit`. |
| T12b `unresolved_alias_and_mixed_subject_decisions_are_grant_entries`. An unknown-alias refusal in a one-subject grants run gives `sub 'a:<id>'`, `gr/rt/dur` null and `ws` null. A mixed-subject run gives `sub 'invalid'`. Control: a root-loop folder refusal has no `sub` key. | A9 | NB | Base refuses both and writes no `sub`. Fails on `sub === 'a:<id>'`. | Gate rig + `listAudit`. |
| T13 `changed_closure_is_per_grant` | A10 | NR | Base fails the control. | Gate rig, two entries, fake `appear` or hash flip. |
| T14 unit tables: `folderTargetOf` (root only, grants only, both, neither, exact, variant, duplicate and non-string alias, mixed subjects, empty entries), `folderRunSubjectOf`, `folderGrantAuditOf` and `folderToolRightsAllow`. | A1-A4, A9 | NR | Missing export. | Pure. |
| T15 `grant_write_sends_no_root_and_no_journal_index_or_bindings_call`. The call log holds only `folder_hash` and `folder_write` with `handle`, no root-addressed `folder_check_root`, and no index write. | A7, CC-2 | NR | Base refuses. Not evidence. | Gate rig + store write log. |
| T16 `grant_write_summary_names_the_alias_even_when_clipped` | MC-13500 | NR | Base refuses. | Gate rig, 2 KiB text, with the `folder` key last in the arguments. |
| T17 existing suites: `toolGateFolder*.test.ts`, `folderclient.test.ts`, `mcpFolderClient.test.ts`, `folderUndo*.test.ts`, `folderWriteScenarios.test.ts`, `toolAudit*.test.ts`, `toolAuthorize*.test.ts`, `folderGrants*.test.ts`, `folderApproval.test.ts` (only its binding literal is updated). | A11 | CG | Pass before and after. | Existing. |
| T18 `root_call_ignores_a_stray_folder_key` | A11 | CG | Passes before and after. | Gate rig, root loop. |
| T19 `FOLDER_GRANT_TOOLS` shape: every tool requires `folder`, the names equal the root tools' names, and no description contains `Undo`. | CC-1 | NR | Missing export. | Pure. |
| T20 `sealed_grants_refuse_grant_calls_at_gate_and_client`. A gate row (zero `folder_*` calls, `no-folder`) and a client row (client alone), each while `sealFolderGrants()` is held. Control: after `release()`, the same call runs. A `utility-task` entry is refused under the seal too. | A12 | NR | Base refuses the sealed call too, but fails the control. | Gate rig; client; real seal. |
| T21 `barrier_rechecked_immediately_before_native_write`. An approved grant write is parked on its write-path `folder_hash` reply: the deferred is armed only after the dialog spy answered `once`. While it is parked, either (a) the assistant is marked deleting or (b) `sealFolderGrants()` is taken. On release there are zero `folder_write` calls and the step is refused `no-folder`. Control (c): nothing changes while parked, and exactly one `folder_write` with `handle` follows. | A8, A12 | NR | Base never reaches a grant write. Not evidence. | Gate rig, wrapped `wire.reply` deferred on the write path's `folder_hash`. |
| T22 `root_read_handlers_read_the_deny_view_after_the_native_call`, three rows each with a control. (a) `folder_search`: the `folder_walk` reply is held (it returns `secret/k.txt` and `a.txt`, both containing the query). Wait until the wire records the walk, then `seed(['secret'])`, then release. No `folder_read_many` names `secret/k.txt`, and no match has path `secret/k.txt`. (b) The same, but the change sets `utilityWorkspaces` to `[]`: zero `folder_read_many` calls and `matches: []`. (c) `folder_list`: the `folder_list` reply is held (entries `secret` dir and `a.txt`), then `seed(['secret'])` is applied and the reply released: the entries are exactly `['a.txt']`. Control for each: no change while held, so the secret file is read and matched, or listed. | A11 | CG | Passes on base, because base reads the view after the walk or list (`folderclient.ts:214,307`), and passes after. Its evidence is the M34 kill. | `folderclient.test.ts` setup: real backend over `installFolderWire('windows')`, a held-step reply, `seed()`. |
| T23 `grant_preview_rechecks_barrier_before_card`. A grant `folder_write` replace whose preview is parked on its `folder_read_many` (the preview's last native read). While it is parked, either (a) the assistant is marked deleting or (b) `sealFolderGrants()` is taken. On release the gate refuses `no-folder`, the dialog spy is never called, and no binding is recorded: a direct `callTool` with the same arguments object answers `NOT_APPROVED`. Control (c): nothing changes while parked, and the dialog spy is called once. | A8, A12 | NR | Base never reaches a grant preview. Not evidence. | Gate rig, wrapped `wire.reply` deferred on the preview's `folder_read_many`. |

The NB rows (T1, T2, T9, T12 and T12b) stay DESIGNED, NOT DEMONSTRATED until the session runs them against base source in a scratch copy and records an assertion failure, not an import or setup failure. T22's pass on base is likewise to be recorded by the session.

## Mutants to kill

Scratch copies only, never a repository file swap. Each mutant breaks one new rule, and the named repository test must fail.

1. Gate static right check removed: T3 gate row (the zero-call assertion; `folder_list` with a read-only grant reaches the wire).
2. `folder_search` needs only discover: T3 search row.
3. The `folder_write` static check accepts a read-only grant: T3 write row.
4. Post-probe Modify check removed, so a create-only grant previews an existing file: T4 first case.
5. Post-probe Create check removed: T4 second case.
6. An unknown alias falls back to the first entry: T5, T14.
7. The alias is compared case-insensitively or trimmed: T5 case row, T14.
8. A duplicate alias resolves to the first match: T5 duplicate row, T14.
9. With both set, the root target is chosen: T6, T14.
10. `writeTool` skips the handle compare: T8 swapped.
11. `writeTool` accepts a root binding on a grant target: T8 root-on-grant.
12. `writeTool` accepts a grant binding on a root target: T8 grant-on-root.
13. `writeTool` skips `binding.undo === 'off'` for grants: T8 forged keep.
14. `folderGrantUndoMode` returns `journalMode` for `once`: T10.
15. The preview applies the root journal rule (`keep`) to grant bindings: T9 (the client guard refuses the write, and the card shows `available`).
16. `folderTargetCheck` maps `grant-expired` to `folder-missing`: T7 reason assertion.
17. Deletion barrier:
    - (a) barrier removed from the gate only: T11 gate row (`folder_check_root` reaches the wire);
    - (b) barrier removed from the client only: T11 client row.
18. Client right re-check removed, so a direct client call with a discover-only grant reads the file: T3 client row.
19. Grant reads filtered through `getWorkspacePolicyView(null)`: T2.
20. `folderGrantWrite` calls `resolveHeld` or addresses by root: T15.
21. The audit omits `folderGrant` on resolved grant decisions: T12.
22. The audit's `tgt`, or another field, is built from the alias: T12 canary.
23. The changed-file ledger is keyed by `rel` only: T13.
24. `folderAddressOf` returns `{root: rootKey}` or the alias: T1.
25. `folderGrantSubjectHolds` ignores the seal (checks only `assistantAcceptsWork`): T20 gate row and client row.
26. `folderGrantWrite`'s pre-write `holds()` re-check (step 3) removed: T21 (a) and (b).
27. The client passes `holds: () => true` to `folderGrantWrite`: T21 (a) and (b).
28. The post-probe Create or Modify check moved after `readHashed`: T4 (`folder_read_many` is called).
29. Audit attribution only for resolved targets (no `folderGrant` when the alias did not resolve): T12b unknown-alias row.
30. In a mixed-subject run, `sub` is taken from the first entry: T12b mixed row (it expects `invalid`).
31. `folderTargetOf` ignores subject agreement, so a mixed-subject run resolves: T14 mixed row, T5 mixed row.
32. `subjectOf(null)` reads `subject.id`, and the throw drops the entry: T12b mixed row (no entry is found).
33. The grant `folder_delete` description keeps the Undo sentence: T19.
34. Root deny view read before the native call: `folderDenyViewOf(target)` hoisted above `list` in `listTool` and above `walk` in `searchTool` (the revision 2 shape): T22 (a) and (c).
35. The preview's end-of-preview barrier check (Stage 3, N2) removed: T23 (a) and (b) (the dialog spy is called).
36. The preview's barrier check moved before the preview's last native read (`readHashed`): T23 (a) and (b).

Equivalent mutant, not counted: removing `binding.alias === entry.alias` while the `argsJson` compare stays. The alias is inside the arguments JSON, so that compare already catches a changed alias.

Not separately killable (stated limitations):
- Moving step 3's `holds()` check one microtask earlier. No test can observe a delete that lands between two synchronous statements. Invariant 3 is held by code review at Gate 2.
- Moving the Stage 3 end-of-preview check from the preview's last statement into `toolAuthorize` just after the preview returns. The two places are equivalent, because nothing awaits between them for a folder call.

## PC/device rows

None in D1-3b:
- Nothing reaches this code until D2-1: no caller sets `toolLoop.grants` outside tests, and `advertisedFor` offers no grant tools.
- The native handle path is covered by D1-1a's Rust suites and D1-3a's wire tests.
- Model-driven rows run with D2-1 at D1-5, with synthetic data only.

## Locale

- No new `en.ts` keys (MC-13500: no new strings in D1-3b).
- The model-facing texts reuse `FOLDER_NOT_ALLOWED_TEXT`, `refusedToolContent`, `folderMissingToolContent` and `NOT_APPROVED`.
- Tool descriptions are English model constants.
- D2-1 adds the grant card's dedicated folder line with its keys.

## Risks and trade-offs

1. **Every grant change is `undo: 'off'` in this stage, non-Once included.** D1-3c must switch Session and Remember to journal modes (O-1), and D2-1 must merge after D1-3c (O-3). Otherwise Session and Remember changes would ship without the Undo that D-04 promises, though the card would say "no undo".
2. **There is no TS Once counter.** Native `once-used` and `grant-expired` are the only budget.
   - Each provider loop awaits `callTool` in sequence. This is INFERRED from the awaits at `anthropic.ts:1188`, `openAI/requests.ts:846,1142`, `openAI/responses.ts:384` and `google.ts:856,1105`; Gate 1 found no production `Promise.all` over tool calls.
   - A concurrent provider would at worst show a second Once card, whose write answers `once-used`.
3. **Mixed runs refuse all folder calls.** A run with both a workspace folder and grants, or with grants of two subjects, refuses every folder call. This fails closed. A future single-record Utility run (MC-13372) will need a routing rule.
4. **Pending journal entries stay inert.** Entries that a former workspace binding left under a rootKey are not resolved on a grant write (no `resolveHeld`). D1-3c's grant branch resolves them.
5. **`utility-task` subjects are bound in TS by the seal only.** Native revocation and the page reset bound them otherwise.
6. **Barrier windows during reads (extended for N2).**
   - Read handlers check the barrier once per call, not before each native read. A read already past its check when a delete or seal starts may return data to a run that is being stopped.
   - Likewise, the gate's barrier step comes before the root check and the preview reads. A delete or seal that lands during those awaits still lets the preview read the target file into memory for the card's diff.
   - That preview content is never shown and never returned to the model: the end-of-preview check (Stage 3) refuses before the card.
   - Nothing is written in either case: the client and `folderGrantWrite` re-check. The native revoke ends the handle for the next call.
   - `stopAssistantRun` stops only the open conversation's run (`utilityConversation.svelte.ts:426-430`), so an abort signal is not relied on for a grant run until D2-1's registry closes runs (MC-13501).
7. **The TS bound for a write ends at the backend call.** `@tauri-apps/api` 2.12.1's `invoke` hands the message to `window.__TAURI_INTERNALS__.invoke` synchronously; Gate 1 round 2 READ this. A write sent before the mark is a call the delete did not yet cover; native ordering decides it.
8. **Shared files are touched minimally:**
   - one comment line in `toolLoop.ts`;
   - one export in `folderGrants.ts`;
   - a nullable subject in `toolAudit.ts`;
   - one export and a widened private parameter in `folderUndo.ts`.

   D1-3c edits `folderUndo.ts`, `toolAudit.ts` and possibly `folderGrants.ts` next, so the two stages are serialized.
9. **The grant seal is a boolean, not a count (N5, known limitation).**
   - `sealFolderGrants()` sets one flag, and any release clears it (`folderGrants.ts:217-231`), so two overlapping seal holders would unseal at the first release.
   - This is pre-existing D1-2 behaviour. D1-3b now relies on the seal for use as well as for minting (CC-7).
   - No path is known that runs a `.rtb` restore and a `.bin` import concurrently, so no change is made here.

## Rewrite alternative

Not required.
- Gate 1 round 2's "Simpler path" reconsidered the mechanism at the second rejection and found no structural cause: N1 is local to how the client's read handlers are parameterized.
- This revision fixes N1 by removing the change that caused it. The root handlers keep today's statement order, so the fix also shrinks the root-path diff.

## Finding dispositions

### Round 1 dispositions (unchanged; Gate 1 round 2 confirmed each CLOSED)

| Finding | Disposition | Change |
|---|---|---|
| F1 the grant barrier ignores the seal | ADDRESSED | Stage 1 `folderGrantSubjectHolds` = `refusalOf(subject) === null`; used at the gate, the client and the write. CC-7, A12, T20, T21(b), M25. |
| F2 no deletion re-check right before the native write | ADDRESSED | Stage 5 `holds()` at lock entry and synchronously right before the backend call; Invariant 3; T21, M26, M27. |
| F3 unresolved-alias decisions not attributed | ADDRESSED, option (a) | Stage 2 `folderRunSubjectOf` and `folderGrantAuditOf`; Stage 4; Stage 7. CC-8, A9, T12b, T14, M29-M32. |
| F4 open questions answered | ADDRESSED | `PLAN READY`; MC-13500 and MC-13501 applied. |
| F5 D2-1 after D1-3c | ADDRESSED | Risk 1, O-3. |
| F6 test and mutant wording | ADDRESSED | T3 and T11 client rows; M17a and M17b; M28; T2 shape; NB class. |
| F7 grant `folder_delete` description | ADDRESSED | Stage 6, T19, M33. |
| F8 CC-3 wording | ADDRESSED | CC-3. |

### Round 2 dispositions

| Finding | Disposition | Change |
|---|---|---|
| N1 SUBSTANTIVE: the root read path reads the deny view earlier than today | ADDRESSED, by a smaller shape than the suggested thunk (option (a) under Stage 6). | **Root cause:** revision 2 built a `{at, view}` reach in `callTool` before the handler ran. The ordering change was not needed for any grant rule, so it is removed rather than compensated. **Change:** handlers take `FolderTarget` and call the private `folderDenyViewOf(target)` at today's statement, after `list` or `walk` (`folderclient.ts:214,307`), so the root path keeps today's order of calls. The thunk (b), the nullable workspace id (c) and separate grant handlers (d) were weighed and not chosen; the reasons are under Stage 6. **Evidence:** Invariant 8, the Unchanged contract, A11, T22 (CG with three rows and controls; it passes on base), M34. **Source verified:** `folderclient.ts:205-233,290-352,460-477`; `workspacePolicy.ts:189-242,340-354`; `toolLoop.ts:114-118`. |
| N2 EDITORIAL: the gate checks the barrier once, before the root check, the preview reads and the card | ADDRESSED, with the re-check option. Risk 6 is also extended, so both of the reviewer's alternatives are covered. | **Change:** Stage 3 adds a synchronous `folderGrantSubjectHolds` check as the grant preview's last step, after its last native call. It returns `codeStop('grant-expired')`, which is refused `no-folder` with no card and no binding. **Why the re-check rather than only the risk line:** the run's abort signal is not a barrier for a grant run before D2-1 (`stopAssistantRun` stops only the open conversation, `utilityConversation.svelte.ts:426-430`), and CC-4 promises no card for a dead grant. **Placement:** it sits in the preview rather than in `toolAuthorize` because the gate awaits nothing between the preview's return and `askToolApproval` for `internal:folder` (`toolAuthorize.ts:533-656`, read), and `folderGate.ts` already owns the lazy `folderGrants` import. **Evidence:** CC-4, CC-7, Invariant 3, A8, A12, T23, M35, M36. |
| N3 EDITORIAL: T21 must park the write-path `folder_hash` | ADDRESSED | The fixture rules and T21 now say that the deferred is armed only after the dialog spy answered `once`, so it holds `seeHash` inside `folderGrantWrite`. T23 separately parks the preview's last read. |
| N4 EDITORIAL: one more in-file `recordDecision` call | ADDRESSED | Stage 4 states why the second `recordDecision(dialogAudit(answered), ...)` (`toolAuthorize.ts:762-764`) is unreachable for `internal:folder`: `serverStale()` is false while `isOffered` is null (`toolAuthorize.ts:440,459,493`). |
| N5 EDITORIAL: the grant seal is a boolean, not a count | ADDRESSED as a known limitation | Risk 9. No change. |

No finding is REBUTTED, and none is an OPEN PRODUCT QUESTION.

## Premises

| Premise | Source | Status |
|---|---|---|
| `listTool` reads the view after `list` returns; `searchTool` reads it after `walk` and before `readMany`; `readTool` reads no view; `callTool` takes `toolLoop.folder`; the handlers take `ToolLoopFolder` | `folderclient.ts:205-233,235-288,290-352,354-358,460-477` | REOPENED (round 3) |
| `getWorkspacePolicyView` is a fresh synchronous read; a null id gives `no-workspace`; a missing record gives `missing`; `filterDeniedPaths` keeps nothing unless the state is `ok` | `workspacePolicy.ts:189-242,340-354` | REOPENED (round 3) |
| `ToolLoopFolder.workspaceId` is a non-null `string` | `toolLoop.ts:114-118` | REOPENED (round 3) |
| The folder wire fake accepts a held (promise) reply; `folderclient.test.ts` seeds deny paths with `seed([...])` over `utilityWorkspaces`, and answers `folder_list` and `folder_walk` in native shapes | `folderWire.ts:20-31,55-73`; `folderclient.test.ts:18-68,118-201` | REOPENED (round 3) |
| `previewFolderWrite`'s native calls are `hash`, `readHashed` and the move-target `hash`; `codeStop` carries a code; `folderStopDecision` maps a refused code tag to its reason | `folderGate.ts:63-65,77-80,104,191-257`; `toolAuthorize.ts:298-317` | REOPENED (round 3) |
| Between the preview's return and `askToolApproval`, nothing awaits for `internal:folder`: the risuai planner, grant lookup, allowance, server cover and slot are all skipped for this URL | `toolAuthorize.ts:518-537,543-626,655-656,704` | REOPENED (round 3) |
| The second `recordDecision` runs only when `serverStale()` is true, which needs a workspace server URL | `toolAuthorize.ts:440,459,493,757-766` | REOPENED (round 3) |
| `stopAssistantRun` stops only the open conversation's run | `utilityConversation.svelte.ts:426-430`; `assistantLifecycle.ts:118-140` | REOPENED (round 3) |
| `grantsSealed` is private; `refusalOf` checks the seal, then `assistantAcceptsWork`; `gatedCall` guards minting only; `folderGrants.ts` imports `assistantModel` statically; importing it registers nothing; the seal is one boolean | `folderGrants.ts:6,217-231,259-290,492-517` | REOPENED (round 2); seal-boolean confirmed by Gate 1 r2 |
| The restore and import clear seals the grants; with keep-sealed a failed revoke-all keeps the seal; the import uses keep-sealed | `folderConsent.ts:7,523-572`; `deviceConsentClear.ts:38` | REOPENED (round 2) |
| The root consent check is false while sealed | `folderGate.ts:27-31`; `folderConsent.ts:456-467,496` | REOPENED (round 2; `folderGate.ts:27-31` re-read in round 3) |
| The delete marks, then stops the run, then invalidates, then awaits each `remove` | `assistantLifecycle.ts:17-32,118-157`; `assistantModel.ts:100-117` | REOPENED (round 2) |
| `withFolderLock` is FIFO per rootKey; `journaledWriteHeld` checks `signal.aborted` and then calls the backend with no await in between | `folderUndo.ts:139-150,477-554` | REOPENED (round 2) |
| Backend write, move and delete reach `invoke` with no earlier await; `invoke` hands off synchronously | `folderBackend.ts:299-318,352-361`; `@tauri-apps/api` 2.12.1 `core.js:327-329` | REOPENED (round 2) / READ by Gate 1 r2 |
| `grant-expired` maps to `refusedToolContent`, refused `no-folder`, and is never counted | `folderApproval.ts:177-239` | REOPENED (round 2) |
| The audit `folderGrant` input accepts null grant, rights and duration; `subjectOf` reads `subject.id`; `ws` is forced null | `toolAudit.ts:83-94,218-223,256-309` | REOPENED (round 2) |
| `ToolLoopGrantEntry` and `ToolLoopGrants` fields; `GrantSubject` | `toolLoop.ts:114-137`; `folderGrants.ts:25` | REOPENED (round 2) |
| Hooks and the deny view come only from `toolLoop.folder` for folder calls | `hookEngine.ts:17-19` | REOPENED (round 2) |
| D1-3c's audit predicate; MC-13424 clears "audit entries from grant runs" | `2284/STAGE_HANDOFF.md:43`; `Agents/mc/d13.md` | REOPENED (round 2) |
| MC-13500 and MC-13501 rulings | `Agents/mc/d13b.md:5-13` | REOPENED (round 2) |
| Preview internals, the binding WeakMap, the card's undo line, the native rights table, the `folderRootCheck` caller, D2-1's `advertisedFor` wiring | Round 1 Premises rows; Gate 1 r1 and r2 "Verified premises" CONFIRMED each | INHERITED FROM SIZING |
| Native Once settle, rev, handle and run semantics; D1-3a's code mapping | D1-DESIGN sections 2-4; `2284/STAGE_HANDOFF.md` | INHERITED FROM SIZING |
| Provider loops dispatch tool calls one at a time | the awaits at the cited sites; Gate 1's grep for a production `Promise.all` found 0 | INFERRED |

## Open items

There are no open product questions: MC-13500 and MC-13501 settle them.

- **O-1 (D1-3c obligation):**
  - Use the real journal mode with the v2 owner tag for Session and Remember instead of `FOLDER_GRANT_JOURNAL_MODE`, and relax the client's `undo === 'off'` guard for non-Once grants only. Keep T10, and add a reproducer of D1-3c's own.
  - `folderGrantWrite` then either journals, keeping the `holds()` re-check immediately before the native call, or is folded into `journaledWrite` with that re-check.
  - D1-3c's audit clear predicate `typeof sub === 'string'` covers this stage's unresolved and `invalid` grant-run entries.
- **O-2 (D2-1 obligation, MC-13501):** the open-runs registry and the delete step closing the subject's runs, with the acceptance row MC-13501 states. D2-1 also adds the card's dedicated folder line and its locale keys (MC-13500).
- **O-3 (D2-1 interface and ordering):**
  - `ToolLoopGrantEntry.rootKey` must be `folderRootKey(view.canon)`.
  - Aliases must be unique per run, and all entries of a run share its one subject. Duplicates and mixed subjects are refused (CC-1).
  - Grant tools come from `FOLDER_GRANT_TOOLS`, filtered by `folderToolRightsAllow`.
  - D2-1 merges only after D1-3c. D2-BOUNDARY-SIZING's "D1-3 merged" (`D2-BOUNDARY-SIZING.md:135`) predates the split (MC-13422). Lane A carries this onto the D2-1 issue.
- **O-4 (routing):** Gate 1 round 2 asked for a targeted remediation review of this delta by `opus-reviewer`: Stage 6's handler signature, Stage 3's end-of-preview check, T22, T23, M34-M36, Risk 6 and Risk 9. Gate 2 also goes to `opus-reviewer`. Contract: security enforcement of grant tool calls; failure scenarios CC-1 to CC-8.
- **O-5 (streak):** this is the answer to the second consecutive substantive reject. A third would require senior-advisor escalation before a fourth revision.

Artifacts: `C:/Users/yor42/AppData/Local/Temp/d13b/plan-r3.md` (this file) only. No repository writes; no git or index writes. Execution: none; Read and Grep only, in the d13b worktree at `5b6ca3dbd`.
