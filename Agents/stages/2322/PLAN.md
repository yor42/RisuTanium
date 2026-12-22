STATUS: PLAN READY

# #2322 T1 plan: root-resolved `approve` hook on `ToolLoopState` for the tool-approval ask

Designer plan, first plan after sizing. The sizing packet for T1 is `Agents/stages/2323/DESIGN.md` r2.1, section A.

- **Snapshot:** worktree `C:/Projects/RisuAI/.claude/worktrees/approvehook`, HEAD ff732c2ff.
- **Method:** Read and Grep of the source. Nothing was executed and LSP was not used.
- **Placement:** the brief's target `Agents/stages/2322/PLAN.md` was refused by the write hook (designer has no repository grant), so this file sits in scratch. The orchestrator places it.

**Line drift.** `git log 8262c0059..HEAD` lists no commit touching `toolLoop.ts`, `toolAuthorize.ts`, `toolApproval.ts`, `subRun.ts` or `mcp.ts`. DESIGN's 8262c0059 citations therefore still hold, and every range below was reopened at ff732c2ff.

## Summary

1. **The member.** `ToolLoopState` gains an optional `approve` member.
   - Only a run owner sets it, and only on a root.
   - It is read only through a new `approverOf(loop)`, which goes through `rootOf`.
   - The ask type is a union, `LoopAsk`, with the `tool` kind only; the answer type is `LoopAnswer` (DESIGN A; unattended-design-P1).
2. **The seam.** A set hook replaces the single production `askToolApproval` call (toolAuthorize.ts:821-828). Its answer is narrowed at the seam:
   - `{once, user}` and `{deny, user}` keep their meaning.
   - Everything else becomes a **policy refusal**: a throw, a non-object, `always`/`run`/`server` (offered or not), `{once, policy}`, or an unknown value.
   - So a hook can never reach a write of a grant, a tier row, an allowance or a server grant (G1-1, MC-12894).
3. **Attribution (G1-2), per DESIGN A's table.**
   - A user answer keeps `'dialog'`.
   - A policy refusal is `refused`, with no reason and no `via`, a fixed model text, and audit `{refused, src:null, why:null, cap}`.
   - Nothing new is added: no `AuditSource`, `ToolRefusalReason`, `ToolStepVia`, en.ts key or data-part literal.
4. **E-6 and E-7 adopted.**
   - E-7: the hook's wait is raced against the run signal with the existing `raceAbort` (src/ts/process/abortRace.ts:168). A hook that never settles ends as `stoppedBefore`.
   - E-6: `ToolApprovalRequest` comes in by `import type`.
5. **Unset hook.** The code path is exactly today's, including the asker's throw path.
6. **Not the authority seam (ADVISOR C6).** `authorityCeiling` is untouched, and the PR text says so.
7. **Size.** 2 app files and 2 new test files. No open product question.

## Requirements and scope

- **R1 (MC-14703, product ruling).** Add an `approve` hook with root resolution. The default stays `askToolApproval`.
- **R2 (unattended-design-P1, scope cut).** The tool-approval ask only; nothing for the spawn kind. `LoopAsk` stays a union, so the spawn kind is an additive change later (follow-up #2603).
- **R3 (G1-1, G1-2, DESIGN A).**
  - Answers are narrowed to once/deny only.
  - A policy can only deny.
  - The hook never grants an offered `always`/`run`/`server`.
  - Hook answers carry their own attribution.
- **R4 (g1-r3 Q3 brief notes, R2-1).**
  - `ask.call.args` is the `args` value `authorizeToolCall` received, the same object: no copy, no normalisation.
  - `ask.call.url` is `info.mcpURL`.
  - `ask.call.name` is the tool name, and `ask.call.cap` is the call's classified `cap`.
- **R5. Plugin rule (maintainer ruling 2026-12-22).**
  - T1 adds no refusal of any provider, plugin or interceptor. The approval path does not depend on the provider.
  - A tool run with a plugin model still falls back tool-free with a notice (#2599). That path is untouched.
- **Out of scope / non-goals.**
  - Any production setter of `approve`. That belongs to S3b-2 and B1.
  - The cover-level ceiling, the advertised-set rule, and generalising `authorityCeiling` (C6; #2454).
  - `AuditSource 'policy'` (O10; #2454).
  - The durable pause record, the resume and the continuation (#2600-#2602).
  - The spawn kind and the desktop host (#2603).
  - OAuth (MC-13572; unreachable from Utility and Hybrid).
  - These files: `stdioApproval.ts`, `toolApproval.ts`, `toolAudit.ts`, `conversationStore.ts`, the adapters (MC-14701), en.ts and the locales, `areaParts.ts`.
  - A test that UC's attended path never sets `approve`. It belongs at S3b, where the first setter appears (g1-r2 non-blocking).

## Approach and stages

One stage, one PR. Edits are given by location and rule, not as literal patches. Both app files are CRLF in this checkout; keep their bytes as they are.

### A1. `src/ts/process/request/toolLoop.ts`

- **Import (after :8).** Add `import type { ToolApprovalRequest } from '../mcp/toolApproval'`.
  - It must be type-only (E-6). `toolApproval.ts` value-imports `src/ts/alert`, and many test graphs import `toolLoop.ts` without mocking it.
- **Types (new, between the end of `ToolLoopState` at :114 and `ToolLoopWorkspace` at :116).**
  - `LoopAsk`: `{ kind: 'tool', request: ToolApprovalRequest, call: { name: string, url: string, cap: CapabilityClass, args: unknown } }`. It is a union by doc and intent; only the `tool` member exists now.
  - `LoopAnswer`: `{ decision: 'once' | 'deny', by: 'user' } | { decision: 'deny', by: 'policy' }`.
  - The doc comments state:
    - `policy` can only deny;
    - only the user's own saved answer may carry `once`;
    - the seam reads only named fields, and anything else is a policy refusal.
- **Member (in `ToolLoopState`, after `dispatchGate` at :101-105, before `folderChanged` at :106).**
  - Signature: `approve?: (ask: LoopAsk, options: { signal: AbortSignal | null }) => Promise<LoopAnswer>`.
  - Its doc comment states:
    - it is set only by an unattended run owner, on a root; a child never sets it;
    - it is read only through `approverOf`;
    - unset, the page dialog asks;
    - it is not an authority source (C6): covers act before it, and reads never reach it.
- **`approverOf(loop: ToolLoopState | undefined)` (new export, after `dispatchGateOf` at :435-450).**
  - It returns `rootOf(loop).approve`, or `undefined` when there is no loop.
  - Its shape follows `budgetGate` (:421-433) and `dispatchGateOf`.
  - It never reads the child's own member.

### A2. `src/ts/process/mcp/toolAuthorize.ts`

- **Imports.**
  - Line 4 gains `approverOf` and `type LoopAsk`, plus `type LoopAnswer` if the narrowing helper names it.
  - A new value import brings `raceAbort` from `'../abortRace'`. That module imports nothing from the app (abortRace.ts:1-2).
- **`policyRefusal(name, cap)` (new private helper, beside `folderRefusal` at :291-298).**
  - It returns `{ content: refused(<fixed text>), outcome: 'refused', audit: { dec: 'refused', src: null, why: null, cap } }`, with no `reason` and no `target`.
  - The text is fixed English and model-facing only, like the other refusal texts in this file: `Tool ${name} was not run: it needs the user's approval, and this run cannot ask for it.` No locale key is needed.
- **`askApprover(approve, ask, signal)` (new private async helper, above `decideToolCall` at :420).** It returns `'once' | 'deny' | 'refuse'`.
  - **The race (E-7).** It calls `raceAbort(signal, () => approve(ask, { signal }), { label: <a fixed label> })`.
    - An already-aborted signal never starts the hook (abortRace.ts:126-133).
    - An abort while waiting abandons the hook. A late rejection is logged by `detach` and never left unhandled.
    - With no signal, the race is a plain await (:173-176).
  - **Failures.** Any of these gives `'refuse'`:
    - a rejection;
    - a synchronous throw, which `raceAbort` turns into a rejection;
    - `{settled:false}`.

    After an abort, the `stopped()` check that follows turns the call into `stoppedBefore`.
  - **Narrowing.** It runs inside try/catch, so a throwing getter gives `'refuse'`.
    - The settled value must be a non-null object. `decision` and `by` are each read once, by name.
    - `decision === 'once' && by === 'user'` gives `'once'`.
    - `decision === 'deny' && by === 'user'` gives `'deny'`.
    - Everything else gives `'refuse'`.
- **Call site (:814-831).**
  - The label block (:807-813) and the `onUserWait` bracket (:814-820, :824-828) stay and wrap either asker.
  - Inside the `try`, read `const approve = approverOf(info.toolLoop)`.
    - **Unset:** `decision = await askToolApproval(request, { signal })`, unchanged. Its throw still propagates to `authorizeToolCall`'s catch (:198-203).
    - **Set:** `decision = await askApprover(approve, { kind: 'tool', request, call: { name, url, cap, args } }, signal)`. Here `url` is the narrowed local equal to `info.mcpURL` (:421-424), and `args` is the parameter itself.
  - The local type of `decision` widens to admit `'refuse'`. `ToolDecision` in toolApproval.ts does **not** gain `'refuse'`.
  - `stopped()` (:829-831) stays first.
  - Immediately after it, and before `why`/`dialogAudit` (:832-833), insert `if(decision === 'refuse') return policyRefusal(name, cap)`.
  - The user deny (:834-836) and all of :837-913 stay unchanged.
    - With a hook, `decision` can only be `'once'` or `'deny'` there, so the offered-answer check (:838) and every widening write (:846-899) are unreachable.
    - A user `once` continues through `serverStale` (:842, :909), then `recordApproval`/`recordFolderApproval` (:900-907), then `goVia('dialog', dialogAudit('once'))` (:913), as DESIGN A says.
- **Doc of `authorizeToolCall` (:178-191).** Add one sentence:
  - the run owner's approver, when set on the root, answers in place of the dialog;
  - it can only approve once or deny;
  - its refusal is `refused`.

  No other doc edits.
- **Do not touch:**
  - the covers (:573-596, :638-726) and the slot (:727-737);
  - :770-779 (S3b-1b K8) and :624-639 (S3b-1b epoch read and K7);
  - :846-899 (S3b-1b's "always" stamp at :861/:865);
  - the `ceilingAllows` call sites (:654, :770).

### Carried closure conditions

| Item | Where closed |
|---|---|
| E-6 `import type` | A1 import |
| E-7 signal race | A2 `askApprover` via `raceAbort`; H15, M36 |
| R2-1 args binding (the T1 part) | R4; H2 asserts identity; M37 |
| R2-1 token disarm, R2-2 revoke window | Not T1. B1/#2600 at r3 (g1-r3 Q3: "r2.1 does not touch section A") |
| C6 | No `authorityCeiling` change. The PR text says: "`approve` carries onException and the remote asker only. The authority source needs a cover-level ceiling (root-resolved, consulted in `covered()` and the folder tier) and an advertised-set rule for reads, both owned by #2454 sizing." |
| g1-r3 N-1/N-2 | Carried by #2600; not T1 |

### Shared files with #2454 (S3b)

- **S3b-1a (#2607, may run in parallel).** Its files are all `Sch/*`, `ScheduleRunCard.svelte` and `src/lang/*` (PLAN-S3b-S4a.md:159). No overlap with T1.
- **S3b-1b.** It shares `toolAuthorize.ts`, at :624-639, :770-777, :861 and :865 (PLAN-S3b-S4a.md:128-131, :160).
  - T1's hunks are the import line, two new helpers above :420, and :814-833.
  - No hunk overlaps, so whichever merges second rebases with a textual check only.
- **S3b-2 (direction only).** It shares `toolLoop.ts` and `toolAuthorize.ts` (PLAN-S3b-S4a.md:161). It plans an `unattended` flag on `info` that makes the dialog site return an `ask-needed` refusal (item 3(b), :147).
  - See Open items O-1. This is an interface note for the S3b-2 revision, not a T1 decision.

## Expected files

| File | Change |
|---|---|
| `src/ts/process/request/toolLoop.ts` | type import; `LoopAsk`, `LoopAnswer`; `approve?` member; `approverOf` |
| `src/ts/process/mcp/toolAuthorize.ts` | imports; `policyRefusal`; `askApprover`; call-site branch; one doc sentence |
| `src/ts/process/mcp/tests/approveHook.test.ts` (new) | H1-H7, H11, H13-H16 |
| `src/ts/process/mcp/tests/approveHookFolderTier.test.ts` (new) | H5c. A separate file because its fixture (`folderUndoRig`, the real `FolderClient`) needs module-level mocks that conflict with the workspace-client fixture |

Not touched:
- `toolApproval.ts`, `stdioApproval.ts`, `toolAudit.ts`, `folderTier.ts`;
- `subRun.ts`, `conversationStore.ts`, the adapters;
- `src/lang/*`, `src/ts/themePack/areaParts.ts`.

## Invariants and compatibility

1. With `approve` unset on the root, the approval path is today's, including the asker's throw path (DESIGN Inv. 1).
2. Root resolution: only the root's `approve` is consulted. A child's own member is ignored.
3. A hook never widens. Its answer reaches the existing code only as `'once'` or `'deny'`, so it can write no grant row, folder-tier row, allowance or server grant (G1-1).
4. Only `by:'user'` carries `once`, and a policy can only deny (MC-12894). The seam cannot verify the label. This is an honest-agent bound, judged at the Gate 2 of the first setter (DESIGN Risks).
5. A policy decision is never attributed to the user: no `'dialog'`, no `denied`, no "Denied by the user" (G1-2). A user decision keeps `'dialog'`.
6. Covers (grant, allowance, server, folder tier, slot) and every refusal still act before the hook. Reads never reach it.
7. A stop wins over a policy answer: `stopped()` is checked before the policy refusal.
8. A hook that never settles cannot hold the call past the run signal (E-7).
9. Persisted formats are unchanged:
   - the audit uses existing values (`refused`, `src:null`);
   - the step `outcome` uses existing values;
   - `.bin` and `.rtb` are untouched (MC-175/223/350).
10. A policy refusal never counts toward the error cap; only `error` counts (toolLoop.ts:265-279).
11. No guard refuses a plugin provider or interceptor.

## Acceptance scenarios

- **S1.** A root hook answers a tool ask. The tool runs or not as the hook says, and the dialog is never shown.
- **S2.** A sub-task's ask goes to the root's hook. A child's own `approve` is ignored.
- **S3.** The hook throws, returns garbage, or returns `always`/`run`/`server` (offered or not). Nothing runs and nothing is granted.
- **S4.** No hook: identical to today, including an asker throw.
- **S5.** A policy deny is `refused`, with the policy text and `src:null`. A user answer keeps `'dialog'`. `{once, policy}` is a policy deny.
- **S6.** A hook that aborts the run and then answers gives `stopped`. A hook that never settles ends when the signal aborts.

## Required tests

Every reproducer is **DESIGNED, NOT DEMONSTRATED**.

**Pre-fix base: ff732c2ff.**
- Vitest strips types, so a test that sets `loop.approve` runs pre-fix, and the member is ignored.
- The tests import no new value export (no `approverOf`), only `import type` of the new types. A pre-fix run therefore fails by assertion, not by import.
- Each reproducer sets the mocked `askToolApproval` to an answer that contrasts with the hook's.
- Its first assertion is the observable of the defect: the dispatch count or the grant state.
- Demonstration: run vitest directly (not pnpm through a junction) in a scratch worktree at ff732c2ff, outside the repository.

**Fixture W (`approveHook.test.ts`).** Built like `approvalSlotDispatch.test.ts:30-112`:
- the real `callMCPTool`, the gate, `toolGrants`, `toolAllowance.svelte` and `serverChatGrants.svelte`, over `createMemoryByteStore`;
- a recording `WorkspaceClient` stand-in, which supplies the dispatch count;
- `askToolApproval` mocked, and recording;
- `toolAudit` mocked through `importOriginal`, with `appendAudit: vi.fn()`, `appendAuditAwaited: vi.fn(async () => true)` and `appendAuditOnce: vi.fn()` (as callMCPToolHooks.test.ts:66-70);
- the loop: `newToolLoop(signal)` with `workspace` and `advertised` set as in that file's `loopFor`, plus `onStep`;
- the call: `write_file` on `internal:workspace` in `ws1`. There `grantable` is true and `offerAlways`/`offerRun` are offered.

The gate-level third-party case (H5b iii) calls `authorizeToolCall` directly, with `conversation` set and `noteActiveConversation`, as `toolAllowanceGate.test.ts` does for `THIRD`.

**Fixture F (`approveHookFolderTier.test.ts`).** Built like `toolGateFolderTier.test.ts:10-120`: `folderUndoRig`, the real `FolderClient`, grants, allowance and consent. The case is an eligible `folder_write`, so the card offers `offerRun` and `offerAlways`.

| id | scenario | class | pre-fix base ff732c2ff and expected failure | fixture |
|---|---|---|---|---|
| H1 | S1: hook `{deny,user}`, mock `once` | regression reproducer | The hook is ignored and the mock `once` dispatches, so "0 dispatches, step `denied`, asker 0 calls" fails | W |
| H2 | S1: hook `{once,user}`, mock `deny`; attribution and binding | regression reproducer | The mock `deny` gives 0 dispatches, so this fails: "1 dispatch, `ran` via `dialog`, audit `{once, dialog}`, asker 0 calls; the hook got `kind:'tool'`, `call.args` **toBe** the args passed in, `call.url === 'internal:workspace'`, `call.name`, `call.cap === 'workspace-write'`, `options.signal === loop.signal`" | W |
| H3 | S2: child `{rounds:0, capped:false, signal, parent:root, workspace, advertised}`, with the subRun.ts:51 shape but not read-only (a read-only child is refused at :438, before the asker); root hook `{deny,user}`, mock `once` | regression reproducer | "Root hook 1 call, asker 0, 0 dispatches" fails | W |
| H3b | S2: the child has its own `approve` (`{deny,user}`), the root has none, mock `once` | compatibility guard (passes before and after) | n/a. Asserts asker 1 call and 1 dispatch | W |
| H4 | S3: the hook throws synchronously, or rejects (two cases); mock `once` | regression reproducer | "0 dispatches, `refused`, policy text" fails | W |
| H5 | S3: the hook returns `undefined`, `'once'`, `{decision:'yes',by:'user'}`, `{decision:'once'}`, `{decision:'once',by:'admin'}`, an object whose `decision` getter throws, or an **unoffered** `{decision:'server',by:'user'}` on a workspace call; mock `once` | regression reproducer | For each case, "0 dispatches, `refused` (not `denied`), audit `{refused, src:null}`, no grant row" fails | W |
| H5b | S3, offered answers (G1-1): (i) hook `{always,user}`, mock `always`; (ii) hook `{run,user}`, mock `run`; (iii) third-party with an active conversation, hook `{server,user}`, mock `server` | regression reproducer | (i) The mock writes the grant, so "`lookupToolGrant('ws1', WS, 'write_file', …)` is `'none'`, 0 dispatches, `refused`" fails. (ii) "`hasAllowance(loop, allowanceKey('ws1','workspace-write',WS))` is false" fails. (iii) "`hasServerConversationGrant(key, THIRD)` is false and the gate returns a refusal" fails. Each case also asserts that the hook's `ask.request.view` offered the answer | W |
| H5c | S3: the folder tier offers `always` and `run` (G1-1) | regression reproducer | The mock `always` writes the tier row, `run` writes the allowance, and the write lands. So "no tier row in the stored grants, `hasAllowance(loop, folderTierAllowanceKey('ws1'))` false, 0 `folder_write` wire calls, `refused`" fails | F |
| H6 | S4: no hook, and the asker rejects. `callMCPTool` rejects with one `error` step, and the asker was called with `(request, { signal: loop.signal })` | compatibility guard (passes before and after) | n/a | W |
| H7 | S4/S1: `onUserWait` starts and ends exactly once around the hook (hook set) and around the asker (no hook) | compatibility guard (passes before and after; pre-fix, the hook case sees the asker inside the bracket) | n/a | W |
| H11 | S5: hook `{deny,policy}`, mock `deny` | regression reproducer | The mock gives `denied`, "Denied by the user" and `{deny, dialog}`. So this fails: "`refused`, no `reason`, no `via`, the exact policy text, audit `{dec:'refused', src:null, why:null, cap:'workspace-write'}`, `root.consecutiveErrors` unchanged" | W |
| H13 | S5: hook `{once,policy}`, mock `once` | regression reproducer | The mock `once` dispatches, so "0 dispatches, `refused`" fails | W |
| H14 | S5: hook `{deny,user}`, mock `once`; user-deny attribution | regression reproducer | The mock `once` dispatches, so "`denied`, text `Denied by the user: write_file`, audit `{deny, dialog}`" fails | W |
| H15 | S6 (E-7): the hook aborts the run's controller and returns a promise that never settles; mock `once` | regression reproducer | The hook is ignored and the mock `once` dispatches. So this fails: "the call settles within a bounded race (200 ms real timer, sentinel `'hung'`), `stopped`, `Stopped before write_file ran.`, 0 dispatches" | W |
| H16 | S6: the hook aborts the controller, then returns `{deny,policy}`; mock `once` | regression reproducer | "`stopped` (not `refused`), audit `{stopped, null}`, 0 dispatches" fails | W |

**Targeted compatibility run (guards: they pass before and after).**
- The existing `askToolApproval` suites over the seam: `toolAllowanceGate`, `toolGateFolderTier`, `toolGateFolderDelete`, `approvalSlotDispatch`, `callMCPToolHooks`, `toolAuditGate`, `toolAuthorizeWorkspaceMcp`, `toolAuthorizeGrantsV2`, `turnScopeSource` and `toolApproval`.
- G1 counted 57 test files that reference `askToolApproval`; CI runs all of them.
- Then `pnpm check`.

## Mutants to kill

| id | breaks | must fail |
|---|---|---|
| M1 | `approverOf` reads `state.approve`, not the root's | H3 |
| M1b | `approverOf` reads `state.approve ?? rootOf(state).approve` | H3b |
| M2 | The hook answer is passed through without narrowing | H5 (dispatches, or gives `denied` for the unoffered `server` case), H5b |
| M3 | A hook throw or rejection is treated as `once` | H4 |
| M4 | Both the offered check and the narrowing are skipped for the hook | H5b (i) |
| M5 | The default path is wrapped in catch→deny | H6 |
| M8 | `onUserWait` is skipped when the hook is set | H7 |
| M9 | The hook is consulted only when `state.parent === undefined` | H3 |
| M24 | An offered `always` from a hook is passed through | H5b (i) |
| M24b | An offered `run` is passed through | H5b (ii) |
| M24c | `server` is passed through | H5b (iii) |
| M24d | A folder-tier `always`/`run` is passed through | H5c |
| M25 | A policy deny is reported as a user deny (`denied`, `'dialog'`) | H11 |
| M26 | `{once, policy}` is honoured (`by` ignored) | H13 |
| M27 | A user deny is reported as a policy refusal | H14 |
| M36 | The E-7 race is removed (plain `await approve(...)`) | H15 (sentinel `'hung'`) |
| M37 | The hook gets a copy of `args`, or gets `url`/`cap` from elsewhere | H2 |
| M38 | The policy refusal is reported with outcome `error`, so it counts toward the cap | H11 |
| M39 | The policy-refusal check is placed before `stopped()` | H16 |

Mutants run in a scratch copy outside the repository, never in the worktree.

## Risks and trade-offs

- **`by:'user'` cannot be verified at the seam.** Invariant 4 rests on the policy. It is reviewed at the first setter's Gate 2 (#2454 S3b-2 / #2600 B1).
- **The hook gets live objects.**
  - `request` and `args` are passed by reference, because R2-1 requires identity. A hook that mutates them is an honest-agent bound.
  - Folder and risuai writes are still held to their bindings (:804, :900-907). A workspace `write_file` is not compared again after the ask.
  - Copying would break the R2-1 identity that B1's binding check relies on.
- **`via:'dialog'` for a hook's user `once`.** The step says "dialog" for a saved user answer that was given in a dialog shown at pause time. DESIGN A settled this, and no new value is added.
- **The fixed policy text is English and model-facing.** S3b may want different texts per `onException` choice (g1-r2 non-blocking). T1's text is the default.
- **Merge order with S3b-1b** in `toolAuthorize.ts`: no hunks overlap (see "Shared files").

## Premises

| # | Premise | Status |
|---|---|---|
| 1 | The single production `askToolApproval` call is toolAuthorize.ts:823, inside the `onUserWait` bracket :814-828 | REOPENED (Grep of `src` outside tests: 1 call, plus the definition at toolApproval.ts:121) |
| 2 | `rootOf` follows one link; `budgetGate` and `dispatchGateOf` resolve through it | REOPENED toolLoop.ts:322-324, :421-450 |
| 3 | The widening writes come only from `always`/`run`/`server`, after the offered check | REOPENED toolAuthorize.ts:838-899 |
| 4 | Attribution helpers: `stoppedBefore` :280-282, `folderRefusal` :296-298, `dialogAudit` :833, user deny :834-836, `goVia('dialog')` :913 | REOPENED |
| 5 | `stopped()` is checked after the asker (:829-831); `signal` is the loop's (:530-531) | REOPENED |
| 6 | The child shape is `{rounds, capped, signal, parent: root}`. `applyTurnScope` makes it read-only, so it is refused at :438, before the asker | REOPENED subRun.ts:51-57, turnScope.ts:46-57, toolAuthorize.ts:438-440 |
| 7 | `raceAbort` never starts the work on an aborted signal, rejects when the work rejects, abandons on abort, and detaches late failures | REOPENED abortRace.ts:53-62, :68-158, :168-183 |
| 8 | Only `error` counts toward the cap | REOPENED toolLoop.ts:265-279 |
| 9 | The `callMCPTool` order is budget, then authorize, then the dispatch gate, then dispatch | REOPENED mcp.ts:423-466 |
| 10 | The fixture precedents for W and F exist | REOPENED approvalSlotDispatch.test.ts:30-112; toolGateFolderTier.test.ts:10-120; toolAllowanceGate.test.ts:14-69 |
| 11 | An unknown audit `src` shows no word, and the reader keeps unknown values | INHERITED FROM SIZING (DESIGN premise 5). T1 adds no new value |
| 12 | OAuth is unreachable from Utility and Hybrid | INHERITED FROM SIZING (DESIGN premise 19) |
| 13 | The S3b-1a/1b/2 file sets and sites | REOPENED PLAN-S3b-S4a.md:116-161 |
| 14 | No drift since 8262c0059 in the cited files | REOPENED (`git log 8262c0059..HEAD` on the five files: empty) |
| 15 | Both app files are CRLF in this checkout | REOPENED (byte count: every LF is preceded by a CR) |

## Open items

- **O-1. Interface note for the #2454 S3b-2 revision.** This is not a T1 product question. Carry it in the T1 PR text and in the #2454 handoff.
  - **The conflict.** S3b-2 item 3 (PLAN-S3b-S4a.md:147) has two parts that clash with T1:
    - It maps an unattended `deny`/`notify` to the tool-loop outcome **`denied`**. That contradicts DESIGN invariant 12 / G1-2, which T1 implements: a policy decision is `refused`, never `denied`.
    - It plans an `unattended` flag on `info` that makes the dialog site return an `ask-needed` refusal. That is a second mechanism at the seam T1 provides.
  - **The choice for the S3b-2 revision:**
    - plug in through `approve` (returning `{deny, policy}`) and keep `refused`; or
    - bring the attribution change to its own Gate 1 and to the maintainer.
  - **Recommendation:** plug in through `approve`. This is a proposed carry, not a decision. If it becomes an MC entry, it is a `Kind: product ruling` for S3b-2.
- **O-2. C6 text.** The PR text carries the C6 paragraph quoted in "Carried closure conditions". Lane A's note beside MC-14703 (DESIGN O9) is separate.
- **O-3. No new keys or values.** Nothing in T1 needs a new en.ts key, `AuditSource`, `ToolRefusalReason`, `ToolStepVia` or `areaParts.ts` literal. If the coder finds one is needed, stop and return to the orchestrator: a key would need all 7 locales (MC-058).
- **O-4. Placement.** The write hook denied `C:/Projects/RisuAI/.claude/worktrees/approvehook/Agents/stages/2322/PLAN.md` (designer, no repository grant). The orchestrator places this file there.
- **Artifacts.**
  - `C:/Users/yor42/AppData/Local/Temp/approvehook-2322/PLAN.md` (this file).
  - No repository file was written.

## Gate amendments (orchestrator, recording g1-r1 and g2-r1 closures)

- **E-1 (g1-r1), composition with PR #2631 (stopvis).** The unset-hook branch keeps the single plain `askToolApproval` call, so #2631's `stop` option rebases onto it as the whole unset branch. The hook branch shows no card, so it offers no Stop. Whichever PR merges second rebases and reruns the approval tests, #2631's `onStop` tests included.
- **E-2 (g1-r1).** M37 adds an instruction-path cap case and asserts `url` on the third-party case.
- **E-3 (g1-r1).** The M2 row is corrected above.
- **N-1 (g2-r1), read-once.** `approveHook.test.ts` pins that the answer's fields are each read once: a getter or Proxy that answers `once` first and a widening answer later grants nothing. These tests kill the double-read mutant R1.
- **Carried to S3b (#2454), not T1:** g2-r1 N-2 (the wait bracket staying open while the hook is pending) and N-3 (a hooked root with no signal), both deferred to the first setter's Gate 2.
