# STAGE_S5_HANDOFF #1265 (T2), 2026-12-05

Delivered: S5 of PLAN.md section G: the inert approval slot and its contract tests. PR from `claude/1265-s5`, `Refs #1265`. Entries: `Agents/mc/1265-s5.md` (MC-7980..7982; 7983..7989 unused). No en.ts keys, no device rows.

## Changed
- New `src/ts/process/mcp/approvalSlot.ts`: `SlotVerdict`, redacted `SlotDescriptor` (cap, tool, ws, normalized path, byte size, mode, args hash), `ApprovalSlot`, `NO_APPROVAL_SLOT`, `activeApprovalSlot()` (constant; no setter), `slotEligible` (capability table `autoApprove`), `createApprovalSlot({armed, advisors})` (test factory only), `buildSlotDescriptor`, `slotArgsHash`, `consultApprovalSlot` (never throws; 3 s timeout, stop, malformed all abstain).
- `toolAuthorize.ts`: `consultSlot` between the server-grant cover and the dialog. Consulted only for `autoApprove` classes with `cap === base` in a bound `internal:workspace`, after refusals and covers. Verdict audit awaited (`auto`/`deny`, src `slot`); write failure sets `auditBroken` (dialog asks, `audit-unwritable`); args hash re-checked after the awaited write; approve returns `goVia('auto')` with no grant/allowance; deny refuses without a dialog.
- `toolLoop.ts`: `ToolStepVia` gains `'auto'` (unreachable; `ToolStepList` renders no label for it).
- Tests: `approvalSlot.test.ts` (14), `approvalSlotGate.test.ts` (25).

## Not changed on purpose
S2c folder-consent store (ships with T6, amendment C3a). No setting, kill switch, chip or `via: auto` label (the arming ticket adds them with locale keys). Hook `allow` (T7) stays unmapped.

## For the arming ticket
Keep: approve only classes with `autoApprove`; the gate-side checks above; per-call approval with the args hash; awaited audit; opt-in per workspace plus a Settings > Advanced kill switch (R8). Add the `via: auto` label to `ToolStepList` and `utility.steps.via` in all locales.

## Verification
mcp directory 1000+ tests pass; areaParts, localeParity, StudioPresetAdvancedForm.provider, fieldRegistry suites pass; svelte-check 0 errors. Scratch mutants killed: slotEligible always true, unarmed slot consulting advisors, advisor error approving, args-hash check removed, gate eligibility check removed, audit-failure check removed.

## Gate 2
Round 1 fresh opus-reviewer [REJECT] (F1 args binding did not cover the classification-to-hash window; F2 descriptor `bytes` read `content` instead of `text`; editorial F3-F7). Remediated: the verdict is void unless the class and args hash are unchanged, checked before the entry is written and after; `bytes` is keyed by tool (`write_file.text`, `edit_file.new_text`); fixtures use the real schema; stop-timing tests added; MC wording fixed. Re-check below.

## Known limitations and leftovers
- TS-14's "args hash at dispatch equals the approved hash" is not tested end to end through `callMCPTool`/`dispatchToClient`: nothing between the gate and dispatch rewrites args (A12 doctrine); the arming ticket adds that assertion.
- The saved-grant cover has the same classification-to-cover window (pre-existing, out of S5).
- S4 audit `n` (`contentBytesOf`) reads `content`, but `write_file` carries `text`, so audit `n` is null for real writes: a one-word follow-up to S4 (not fixed here).
- The export-name guard test matches only set/register/install/arm prefixes; inertness rests on `activeApprovalSlot` being a constant.

## Gate 2 round 2
Re-check (fresh opus-reviewer) [REJECT] S1: the class re-check left a deny-listed path rewritten during the grant lookup auto-approved. Remediated by hashing the arguments synchronously at classification (before any await) and voiding the approval unless the class and hash still equal it, before and after the awaited entry; tests for the deny-listed rewrite, edit_file sizing and a write with a new_text decoy added. Surviving editorial items (known limitations): the `stopped()` re-check after the awaited slot entry is untested; the unit test "a stopped run abstains ... during" does not exercise the during case (the gate test does). TS-14's end-to-end dispatch assertion is deferred to the arming ticket and needs an orchestrator amendment ruling.

## Gate 2 round 3 and advisor
Round 3 [REJECT] S2 (the approval was no longer bound to the arguments the judge was shown). Third consecutive rejection: senior-advisor route (opus-reviewer) challenged the mechanism: SOUND WITH TWO AMENDMENTS. Adopted: one snapshot of the arguments (canonical text, plain data only; getter/toJSON/hidden key/class instance gives none) taken synchronously at classification; the judge's descriptor and hash and the audit entry are built from that snapshot only; the approval is honoured only if class and snapshot are unchanged by a synchronous compare right before the audit write and right before `goVia('auto')`. Residual (with the TS-14 deferral): microtask hops between the decision and `dispatchToClient` (mcp.ts) can still see live args change; only dispatching the snapshot closes it (A12 forbids cloning here).

## Gate 2 round 4
Fresh opus-reviewer [EDITORIAL], no blockers; S2, D5, D7 and the advisor's H1 closed. Known limitations recorded: the second synchronous compare (right before `goVia('auto')`) is untested (its mutant survives); the deny audit entry records the snapshot, not the live args; a same-realm `Proxy` over plain data is not detected by the snapshot; the `argsHash` descriptor comment may be reworded. The `stopped()` re-check after the slot audit write and the unit "during" stop test remain untested.
