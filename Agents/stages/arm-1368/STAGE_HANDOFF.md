# STAGE_HANDOFF #1368 (Tier 2, security boundary), 2026-12-06

Delivered: the auto-approve arming prerequisites from #1265 S5. PR from `claude/arm-1368`, `Closes #1368`. Entries: `Agents/mc/arm-1368.md` (MC-8290..8293; 8294..8299 unused). No en.ts keys, no device rows.

## Scope (maintainer, MC-8290)
Prerequisites only. The approval slot stays inert: `activeApprovalSlot()` is still a constant that abstains, and no setting, disclosure, kill switch, judge, body scan or locale key ships. What auto-approve covers is the next ticket's question: the only auto-approvable class is `workspace-write`, which conflicts with "never auto-approve a write".

## Changed
- `toolAuthorize.ts`: `SlotApproval` (`snapshot`, `cap`), `ToolCallInfo.onSlotApproval`, and `goAuto(snapshot, cap)`, the slot's only approve exit. `authorizeToolCall` forwards the approval only for `via: 'auto'` decisions built by `goAuto`.
- `mcp.ts`: `callMCPTool` captures the approval and passes its snapshot through `dispatchToClient` to `callOnClient`. The first statement of the race work, before the in-flight count, compares `snapshotArgs(args)` with the approved snapshot. On a mismatch it throws the private `SlotArgsChanged`, and `refuseSlotCall` then refuses: an awaited audit `refused`/`slot` built from the approved snapshot (the refusal does not depend on the write), a `refused` step showing the approved arguments, and an English model-facing text. A `via: 'auto'` decision with no snapshot is refused the same way (fail-closed); having no snapshot, its step shows the call's own arguments. On every non-slot path nothing changes (MC-8291, MC-8292).
- Tests: new `approvalSlotDispatch.test.ts` (11, end-to-end TS-14 through the real `callMCPTool` with an armed slot mock and a fake `WorkspaceClient`), `toolAllowance.test.ts` +1 (fail-closed), `approvalSlotGate.test.ts` +1 (the second synchronous compare, an S5 leftover).

## Not changed on purpose
Arming, settings, disclosure, the `via: auto` label in ToolStepList, locale keys, body scan, PIGuard. The dialog path and the saved-grant cover keep their own gate-to-dispatch window: T6 pins it, so a ticket that closes it updates T6 on purpose. The S4 audit `n` (`content` vs `text`) follow-up is untouched.

## For the next (arming) ticket
- Decide with the maintainer what auto-approve covers (MC-8290).
- The deterministic body scan cannot run inside the slot: its descriptor never carries argument text (MC-7981). It has to run in the gate on the snapshot, or MC-7981 changes.
- From S5: opt-in per workspace, Settings > Advanced kill switch (R8), `via: auto` label and `utility.steps.via` keys in all locales, disclosure copy (ui-copy skill).

## Verification
- Reproducers red on base 697020c64 (implementer, then independently by the Gate 2 reviewer): the changed-args, getter, unwritable-audit and in-flight sweep rows, and the toolAllowance fail-closed row. Guards (unchanged args, stop, non-slot decisions, value-equal restore, the second gate compare) pass on base.
- Mutants killed in scratch copies: compare removed, compare moved before the hop, channel set for non-slot decisions, null snapshot treated as a match, refusal conditional on the audit, no refusal entry, wrong step outcome, fail-closed rule removed, the second gate compare removed, an always-refusing compare, compare after the in-flight count, step from live args, audit from live args. Survives by design: an `await` inserted between the compare and the handler (a test cannot open that window without the await it forbids; it rests on source reading of raceAbort, callOnClient and WorkspaceClient.callTool).
- Local runs: `src/ts/process/mcp/tests` and the request-origin/tool dispatch tests green; the repo-wide sweep (process, lib Utility/Studio/Setting/Playground, lang, styles/tests, themePack, studio history, storage, drive) 46027 passed; the 5 failures were load timeouts that pass alone, and `packBase.svelte.test.ts` fails identically in the unchanged main checkout (local `@tailwindcss/oxide` missing). svelte-check 0 errors.
- Gate 1: opus-reviewer [EDITORIAL] (F1-F8 folded in). Gate 2: opus-reviewer [REJECT] (approved-vs-live args untested), remediated with one test row and doc wording; re-check by a fresh adversarial-reviewer [APPROVE].
- Device rows owed: none (the path cannot be reached in production; no UI change).

## Known limitations
- A same-realm `Proxy` over plain data can still pass `snapshotArgs` (carried from S5).
- P9: the provider loops hand over the JSON-parsed object and do not mutate it afterwards. This is partly inferred; plugin and Lua holders of that object were not searched exhaustively. The dispatch compare makes any such mutation a refusal, not a silent run.
