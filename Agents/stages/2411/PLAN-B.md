STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# PR-B #2411: "this reply" and saved "always" for file changes, workspace-bound folder

Designer, 2026-12-21, worktree `filetools-2` at `2460c6ab0` (origin/main, PR-A merged), clean. Citations at that base. TS only: the root path is enforced by the TS gate and the client's binding check (`folderclient.ts:464-483`); no Rust needed.

## Summary
- Tier = class `folder-write` (create/modify/move, `toolCapability.ts:165-168`), root target only (MC-14390 scope cut).
- New gate block after the preview: a saved tier row or the run allowance covers an *eligible* call (Undo `keep`, not runnable, not instruction-write, root, ceiling allows) while the shared per-reply count has room; the binding is recorded on this args object after a synchronous re-compare.
- Row `grants[ws]['internal:folder']['folder-write'] = {at, cap:'folder-write', exp:null, root:<folderRootKey>}`; older builds read it stale for three independent reasons.
- Re-bind/unbind removes the row; root-key compare is the fail-closed guard.
- `authorityCeiling` seam added, unset. One open PRODUCT question (limit storage).

## Requirements and scope
In: MC-14241 tier; MC-14391 (product ruling): no card once covered; card for no Undo copy, disabled journal, runnable, instruction file, Once grant; overwrite only with an Undo copy; one shared count per reply, default 20, 1..50, reset each reply, ended by a revoke; no diff view. MC-14390 (scope cut): workspace folder only, "always" folder-scoped, ends on re-bind, card and Settings say so. MC-14243 next-call revoke. MC-3415 restore clears.
Out: deletes (PR-C; `folder-delete` stays Once/deny), grant path, schedules/Node (seam only), Rust, diff view.

## Approach and stages (one stage, one PR)
1. `toolCapability.ts`: `folder-write` → `{prompt, always:true, elevate:true, autoApprove:false, auditRequired:true}`; `folder-delete` unchanged. Generic `grantable`/`allowKey` stay unreachable for `internal:folder` (`workspaceId` undefined, `toolAuthorize.ts:561,614`).
2. New `folder/folderTier.ts`: `FOLDER_TIER_KEY='folder-write'`; limit consts 20/1/50; `folderRunnable(binding)` true when (a) a leaf of `binding.rels` (from and to), lower-folded, trailing `.`/space stripped, ends with a BG-1 listed extension (`Agents/stages/hybrid-v2/BATCH-GRANT-DESIGN.md:150`), (b) a leaf holds `:`, (c) `binding.preMode & 0o111`, (d) `afterBytes` starts `#!`; `folderTierEligible(target,cap,base,binding,toolLoop)` = root && `cap===base==='folder-write'` && `undo==='keep'` && !runnable && `ceilingAllows`; `reserveFolderCover(state,limit)` synchronous check-and-increment on a `WeakMap<ToolLoopState,number>`; `readFolderChangeLimit()` fresh read (store per Q1; bad → 20, out of range clamped); `folderTierAllowanceKey(ws)=allowanceKey(ws,'folder-write','internal:folder')`.
3. `toolGrants.ts`: `addFolderTierGrant(ws, rootKey)` (chain, validKey, 64-hex root, not sealed); `lookupFolderTierGrant(ws, rootKey)` active only when keys ⊆ `['at','cap','exp','root']`, `cap==='folder-write'`, flags `always`, exp ok, `root===rootKey` (mismatch → `stale`); `viewEntry`: under `internal:folder` only the tier slot with a 64-hex root can be active, per-tool rows there are stale; ordinary `ENTRY_KEYS` unchanged; `addToolGrant` refuses `internal:folder`; `removeFolderTierGrant(ws)`; revoking the tier slot (single or remove) calls `endAllowancesFor(folderTierAllowanceKey(ws))`; `ToolGrantRow.root` added.
4. `toolAllowance.svelte.ts`: per-key generation map; `hasAllowance` needs current epoch and gen; `endAllowancesFor(key)` bumps gen and `version`.
5. `FolderBinding.preMode?: number|null` from `hashed.mode` (`folderGate.ts`); the client ignores it.
6. `toolAuthorize.ts`, block placed after `covered`/`auditBroken` and before `if(grantable)`, for `folderPlan?.ok`:
   - not eligible → card, no offers.
   - `row = await lookupFolderTierGrant(ws, binding.rootKey)` (stale → `appendAuditOnce`); `limit = await readFolderChangeLimit()`; `src = row active ? 'grant' : hasAllowance(loop,key) ? 'run' : null`.
   - src set, synchronously: args re-compare (changed → `folderRefusal(args-changed)`), ceiling again, `reserveFolderCover` (false → `spent`, card).
   - reserved: `appendAuditAwaited({dec:'covered',src,…})` (fail → `auditBroken`, card; stop → `stoppedBefore`), then synchronously re-compare args, `recordFolderApproval(args, binding)`, `goVia(src)`. A reserved slot is never refunded.
   - Card: `offerRun = eligible && !spent`, `runClass:'folder-write'`; `offerAlways = eligible && !spent && toolGrantsOffered()`; `capReached: limit` when spent; synchronous args re-compare right before `askToolApproval` (replaces the invariant comment at `:673-674`).
   - Answer: `run` → `grantAllowance`; `always` → `await addFolderTierGrant` (fail → notice, `answered='once'`), stop check, sync re-compare; then `recordFolderApproval` for once/run/always (today once only, `:775`). Dialog approvals do not count.
7. Seam: `ToolLoopState.authorityCeiling?: (req:{cap,url,ws}) => boolean`, read only via `ceilingAllows` before each tier cover and offer; false or throw removes, never adds. Unset everywhere.
8. `folderConsent.ts`: after a successful changing `bindFolder` (`own !== canon`) and a successful `dropBinding`, dynamic-import `removeFolderTierGrant(workspaceId)`, catch and log without a path.
9. UI: `ToolApprovalRunClass += 'folder-write'`, `ToolApprovalView.capReached?`; prompt labels, scope note, limit line; chip word; Settings tier row text, scope line, "No longer applies" when `row.root !== folderRootKey(getFolderConsent(ws))`, number field 1..50.

## Expected files
`src/ts/process/mcp/{toolCapability,toolAuthorize,toolGrants,toolAllowance.svelte}.ts`; `mcp/folder/{folderTier (new),folderApproval,folderGate,folderConsent}.ts`; `request/toolLoop.ts`; `src/ts/alert.ts`; `src/lib/Others/ToolApprovalPrompt.svelte`, `src/lib/Utility/AllowanceChip.svelte`, `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte`; `src/lang/*.ts` (8); Q1=B adds `database.svelte.ts`, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `rtb/settingsFields.ts` and tests. Tests: new `mcp/tests/toolGateFolderTier.test.ts`, `mcp/tests/toolGrantsFolderTier.test.ts`, `folder/tests/folderTier.test.ts`; changed `mcp/tests/toolGateFolderClass.test.ts` (`:73-75`, `:109-117` pin the old rule; its `folder_delete` row stays); prompt and Settings component tests.

## Invariants and compatibility
- I1 the gate is the single enforcing point (MC-912); the client writes only a binding of this args object with equal JSON and root key (`folderclient.ts:467,482`).
- I2 no await between the last args re-compare and `recordFolderApproval`, nor before `askToolApproval`.
- I3 no cover without: root, `cap===base==='folder-write'`, `keep`, not runnable, ceiling, reserved count, written audit.
- I4 a row covers exactly (workspace, root key); the allowance exactly (run state, workspace, `internal:folder`, `folder-write`).
- I5 count reservation is synchronous with its check, per ToolLoopState (one user turn, `toolLoop.ts:20-23`), never refunded.
- I6 `folder-delete`, `instruction-write`, grant targets, `internal:workspace` and `wsmcp` behave as at `2460c6ab0`.
- I7 format, proved from the real decoder at `2460c6ab0`: `decodeGrants` keeps any v2 entry (`toolGrants.ts:89-98`), so the file stays readable and `cloneGrants` rewrites it unchanged (`:109-119`); `viewEntry` requires keys ⊆ `['at','cap','exp']` (`:23,208`), `cap===baseCapability(url,tool)` (`:211`; `baseCapability('internal:folder','folder-write')` is `unknown`, `toolCapability.ts:248-249`) and `always` (false, `:63`); the old gate never looks up `internal:folder` (`toolAuthorize.ts:561,564`). Stale, listed, never honoured. No migration (additive, MC-350). Restore writes an empty file (`toolGrants.ts:469`).
- I8 `.bin`/`.rtb` unchanged (rows device-local, `toolGrants.ts:8-10`); MC-175/MC-223 unaffected.

## Acceptance scenarios
- A1 root write/edit/move card offers this-reply and always with the scope note; the answered call writes the carded bytes.
- A2 after this-reply, later eligible changes run with no card, `via:'run'`, journaled with Undo, log `covered/run`; a new reply asks.
- A3 after always, the row is saved with the root; later replies covered `via:'grant'`; Settings lists it with scope and Revoke.
- A4 with a row and an allowance, still the plain card (no offers): runnables (extension, trailing dot, `:`, exec bit, shebang, move to a runnable name), instruction path, move over 5 MiB (`no-copy`), disabled journal, grant target, folder_delete.
- A5 limit N: change N+1 cards with the limit line, no offers; the next reply covers; two concurrent calls at limit 1 cover one.
- A6 single-row revoke or revoke-all mid-reply: the next call asks, the chip goes.
- A7 re-bind: row gone, new folder asks; if removal failed, the root mismatch still asks.
- A8 args mutated during lookup, limit read or audit await: args-changed refusal, nothing written.
- A9 restore clears rows. A10 older build: row stale, unused, kept.

## Required tests
Base `2460c6ab0`; all DESIGNED, NOT DEMONSTRATED. Fixtures: real gate, grants, `bindFolder`, `installFolderWire` + `FolderWriteFake` (pattern `toolGateFolderClass.test.ts:44-66`); rows only from the real `addFolderTierGrant` or the dialog (MC-329).

| id | scenario | class | pre-fix expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 `offerRun`, `runClass 'folder-write'`, `offerAlways` for write, edit, move | regression reproducer | offerRun undefined, offerAlways false (`toolAuthorize.ts:677-683`) | seeded a.txt |
| T2 | A1/A2 'run': call writes; 2nd call on b.txt no dialog, `via:'run'`, bytes land, journaled | regression reproducer | 'run' answered "Denied by the user" (`:737`) | fake + memory store |
| T3 | A3 'always': stored shape at `ws1/internal:folder/folder-write`; new loop covered `via:'grant'` | regression reproducer | denial, no row | same |
| T4 | A4 matrix, each with active row and allowance: card, no offers | compatibility guard (passes before: always carded); kills M4, M6, M12, M13, M16, M17 | passes | `.bat`, `x.ps1.`, `a:b`, perm 0o755, `#!`, AGENTS.md, 6 MiB move, disabled journal, grant loop, delete |
| T5 | A5 limit 2: covers 1-2, card 3 with `capReached`, new loop covers; mixes grant and run | regression reproducer | first call dialogs | real limit setter |
| T6 | A5 limit 1, two calls via `Promise.all`: one dialog | compatibility guard (M9), vacuous before | passes | same |
| T7 | A6 tier revoke and revoke-all with live allowance | compatibility guard (M10, M11), vacuous before | passes | Settings functions |
| T8 | A7 re-bind A→B: no tier row listed; B asks | compatibility guard (M3b); pre-fix fails only at the precondition, not a reproduction | — | `bindFolder` twice |
| T9 | A7 removal write fails: row stays, B asks (stale) | compatibility guard (M3) | precondition | store write fault on the key |
| T10 | A8 lookup/limit/audit await mutates `args.path`: args-changed text, `refused`, no write | compatibility guard (M1), vacuous before | passes | spy on store read |
| T11 | covered call: a JSON-equal clone given to the client gets NOT_APPROVED | compatibility guard (M2, F4) | passes | client path |
| T12 | `workspace-write` allowance held: folder_write asks | compatibility guard (M5) | passes | `grantAllowance` |
| T13 | ceiling false with row → card, no offers; true with nothing → card; throw → card | compatibility guard (M7) | vacuous | loop field |
| T14 | bytes from the real writer: key outside `['at','cap','exp']`, slot classifies `unknown`, old flag literal false | compatibility guard (MC-329) | n/a | real writer |
| D1 | same bytes through `listToolGrants`/`lookupToolGrant` of a scratch worktree of `2460c6ab0` in %TEMP%: `stale`; an `addToolGrant` there keeps the entry byte-equal | diagnostic (Gate 2) | — | scratch only |
| T15 | ordinary row with `root` stale; `addToolGrant(ws,'internal:folder','folder_write')` false; tier row with no/non-hex/other root not active | compatibility guard (M14, M15) | passes | real writer bytes, edited |
| T16 | A9 restore clear empties the tier row | compatibility guard | passes | real writer |
| T17 | `folderRunnable` and limit read units | diagnostic + M12 | module absent | — |
| T18 | prompt and Settings: labels, note, limit line, tier row, field bounds | regression reproducer (labels) | buttons absent | happy-dom, no sanitizer |

Targeted runs: `src/ts/process/mcp`, `.../folder`, `src/lang`, the components, `pnpm check`.

## Mutants to kill
- M1 drop the post-await args re-compare (T10)
- M2 skip `recordFolderApproval` on a cover or a run/always answer (T2, T3)
- M3 lookup ignores `root` (T9); M3b drop the re-bind removal (T8)
- M4 cover with `cap !== base` (T4)
- M5 consult the workspace allowance key (T12)
- M6 skip `undo==='keep'` (T4)
- M7 ceiling adds a cover or a throw allows (T13)
- M8 module-global count (T5)
- M9 await between count check and increment (T6)
- M10 tier revoke does not end the allowance (T7); M11 revoke-all epoch bump removed (T7)
- M12 each runnable rule a-d removed (T4, T17)
- M13 grant target covered (T4)
- M14 global `ENTRY_KEYS += 'root'` (T15); M15 `addToolGrant` accepts `internal:folder` (T15)
- M16 delete covered by the write row or allowance (T4)
- M17 offers on an ineligible or spent card (T4, T5)
- M18 grant covers not counted (T5)

## Risks and trade-offs
- F1 cover await without re-compare: I2 plus the client JSON check. F2 row survives re-bind: root keying plus removal. F3 Once grant: grant targets excluded. F4 binding for another args object: T11. F5 instruction/runnable: T4. F6 older build honours: I7, T14, D1.
- F7 cap race: I5, T6. F8 count not reset: per state, T5. F9 allowance surviving revoke: gen/epoch, T7. F10 write/delete confusion: slot key and `cap===base`, T4.
- F11 `.js`/`.py`/`.sh` always card: per MC-12923 "scripts"; cost in code-heavy folders accepted by the ruling.
- F12 a failed removal keeps the row for the same folder re-bound later; other folders blocked by root mismatch; accepted and logged.
- F13 a covered change that fails at the client still spends a slot (fail-closed).

Product-restriction fields:

| restriction | authority (kind) | asset | failure prevented | workflow affected | least restrictive alternative |
|---|---|---|---|---|---|
| runnable extensions | MC-14391, MC-12923 (product rulings); list content is the BG-1 proposal | user machine | covered script/program change run later | scripts always card | shorter list |
| exec bit, shebang | design choice; MC-8040 weighed: a card, not a refusal | same | extensionless Unix script | those files card | extension only (Windows mode null, unaffected) |
| no offers on ineligible/spent card | design choice | tier coherence | user believes "always" covers runnables | one extra tap | offer anyway |
| grant target excluded | MC-14390 (scope cut) | — | — | none reachable (SIZING.md:9) | — |

## Premises
REOPENED:
- folder card Once/deny, binding on once only (`toolAuthorize.ts:673-683,775-778`)
- client checks (`folderclient.ts:464-483`); `keep` copy failure writes nothing (`:534-537`)
- Undo mode known at the gate via `binding.undo` (`folderGate.ts:268-304`); write/edit ≤1 MiB, so `keep` unless the journal is disabled
- move onto an existing target refused by the preview (`folderGate.ts:278-285`), so "overwrite" is a replace
- instruction = class escalation (`toolCapability.ts:254-318`); no runnable classification exists (grep, TS and Rust)
- decoder, stale rule, allowance keying, revoke-all (`toolGrants.ts:63-103,199-217,379-388`; `toolAllowance.svelte.ts:29-73`)
- `rootKey` = sha256 of the folded canon (`folderUndo.ts:330-333`); re-bind callers (`WorkspaceManager.svelte:505,545`)

INHERITED FROM SIZING: only the root path is reachable; `deviceConsentClear.ts` restore order; no Android folder support.

## Open items
- **PRODUCT Q1 (persisted format; blocks the limit control only).** Where the 1..50 limit lives.
  - (A, recommended) device-local key `consent/folder-change-limit.json` `{v:1,limit}` beside the rows it limits; never in the database, `.bin` or `.rtb`; a restore leaves it (no authority; rows are cleared); older builds ignore it.
  - (B) a `DBState.db` field carried by settings and full `.rtb`, left out of `.bin` with naming (MC-13230 `utilityToolRounds` pattern, `database.svelte.ts:985-989`); more files and a format review.
  - Both keep scope. Proposed Kind: product ruling.
- en.ts keys (ui-copy skill; 7 locales by the translator plus `localeParity`):
  - `toolApprovalAllowRunFileChanges` "Allow file changes for this reply"
  - `toolApprovalAllowAlwaysFileChanges` "Always allow file changes in this folder"
  - `toolApprovalFileChangesNote(limit)` "Allowed changes run without asking, up to {limit} per reply, and each can be undone from the steps. Runnable files, instruction files and changes without an Undo copy still ask. "Always" covers this workspace's folder until you revoke it in Settings or choose another folder."
  - `toolApprovalFileChangesLimitReached(limit)` "This reply has made {limit} changes without asking, so this one asks."
  - `utility.allowance.folderChanges` "folder file changes"
  - `utility.toolGrants.classFolderChanges` "File changes in this workspace's folder"
  - `utility.toolGrants.folderScope` "Ends when this workspace gets another folder"
  - `utility.toolGrants.changeLimitLabel` "File changes per reply without asking"
  - `utility.toolGrants.changeLimitHelp` "From 1 to 50. Applies to folder file changes allowed for a reply or always."
- PC device rows (Windows 11, synthetic `%TEMP%` folders, device-runner, CDP), P1-P8:
  - P1 chip and End
  - P2 always saved, listed, revoked
  - P3 covered change's Undo from the steps (real journal)
  - P4 revoke-all mid-reply
  - P5 restore clears
  - P6 move over 5 MiB cards
  - P7 re-bind ends always
  - P8 limit 1
  The gate logic of P2 and P4-P8 is unit-covered (T3-T9); P1, P3 and rendering need the device. No Android rows.
- Gate 2: opus-reviewer (enforcing gate, persisted row shape); D1 run in %TEMP%.
- Lane A: the grant-path follow-up issue (MC-14390) is still owed.

Artifacts: this file only.

## Gate 1 record and amendments (2026-12-21)

Gate 1 (fresh adversarial-reviewer): [EDITORIAL], no substantive defect. Q1 settled: MC-14396 (device-local `consent/folder-change-limit.json`). Amendments binding on the coder:
- T10/M1 must distinguish the gate's args-changed refusal text from the client's NOT_APPROVED text, or M1 survives.
- Runnable list: BG-1 list plus `.ws .wsc .sct .vb .msh .jnlp .xll .lnk .url .scr .msi .jar .desktop .command`; the `.app` directory leaf and build/config files (Makefile, package.json, workflows) are out (follow-up if the maintainer wants them). Rule (d) tests `afterBytes` only; a move of a `#!` file is covered because the content is unchanged: state this in a comment as an invariant.
- T15 must assert that a per-tool row with `cap:'folder-write'` and no `root` under `internal:folder` is stale in the new build (load-bearing, because `folder-write` becomes `always:true`).
- Re-bind removal runs inside `bindFolder` after the state update, skipped on the `own === canon` early return; `dropBinding` likewise. A failed removal is logged without a path and the root-key compare fails closed. Card and Settings text: "ends when this workspace's folder is removed or replaced".
- Read the limit before the row lookup (narrows the revoke race). The chip's End does not reset the count; say so.
- D1: use `git archive` of the base into %TEMP%, not a git worktree. T14/D1 compare bytes from the real writer. M13 has no reachable fixture (grant path unbuilt): drop it or say so in the report.
- `folderclient.ts` is `src/ts/process/mcp/folderclient.ts`.
