# Stage handoff: #2322 T1, root-resolved `approve` hook (approvehook)

Branch `claude/approvehook` off `origin/main` ff732c2ff. PR: `Closes #2322`. T1 of the unattended-runs design merged in #2604 (`Agents/stages/2323/`).

## Completed
- `ToolLoopState.approve` (toolLoop.ts): an optional approver for the tool-approval ask, set only by a run owner on a root and read only through `approverOf`, which goes through `rootOf`. Types `LoopAsk` (kind `tool` only, per the scope cut unattended-design-P1) and `LoopAnswer`.
- `decideToolCall` (toolAuthorize.ts): with no approver, the single `askToolApproval` call is unchanged. With an approver, `askApprover` races it against the run signal (`raceAbort`), reads `decision` and `by` once each, and narrows the answer:
  - the user's own `once` or `deny` keep their meaning, attributed to `dialog`;
  - everything else is `policyRefusal`: `refused`, `src: null`, no user wording, and no grant, tier row, allowance or server grant. That covers a policy deny, a throw or rejection, a non-object, `{once, policy}`, offered `always`/`run`/`server`, and unknown values.
  - A stop ends the call as `stoppedBefore` before the refusal check.
- Not the authority seam (ADVISOR C6): `authorityCeiling` is untouched. No new en.ts key, `AuditSource`, `ToolRefusalReason`, `ToolStepVia` or data-part literal. No refusal for plugin-added providers.

## Gates
- Plan: `PLAN.md` (designer), with its gate amendments section.
- Gate 1: `g1-r1.md` (opus-reviewer) [EDITORIAL], E-1 to E-4, all applied.
- Implementation: sonnet-coder. The controller has no Opus coder route (MC-894/895), although the staging brief asked for Opus.
- Gate 2: `g2-r1.md` (fresh opus-reviewer) [EDITORIAL].
  - ED-1 (the `policyRefusal` doc) and ED-2 (the plan record) are applied.
  - N-1 is applied: read-once tests. In scratch, 3 of them fail under the double-read mutant R1, which the orchestrator ran.

## Tests
- New files: `approveHook.test.ts` and `approveHookFolderTier.test.ts`, 31 tests, green.
- Red before green: at ff732c2ff, 24 of the original 27 fail on assertions. The 3 compatibility guards pass.
- Mutants: 19 of 19 planned killed (test-warrior, scratch). Gate 2's own mutants: R1 is now killed, R2 is listed as N-2, and R5 is equivalent.
- Neighbour suites: 62 files, 1452 tests, green (Gate 2 rerun).
- `svelte-check`: 0 errors.
- `src/ts/themePack`: 99 files pass on the second run. The first run had 1 failure while it shared the CPU with the Gate 2 test runs, and it did not recur.

## Leftovers
- **PR #2631 (stopvis).** It edits the same `askToolApproval` call and the import line. Whichever PR merges second resolves this: #2631's call becomes the whole unset branch. Gate 2 executed that composition: 6 suites, 134 tests, green.
- **For #2454 S3b sizing:**
  - PLAN O-1: S3b-2 item 3 maps an unattended deny to `denied` and adds a second `unattended` mechanism at this seam. The recommendation is to plug in through `approve` with `{deny, policy}` and keep `refused`. This is a proposal, not a ruling.
  - g2-r1 N-2: the wait bracket stays open while the hook is pending.
  - g2-r1 N-3: a hooked root with no signal.
  - The C6 cover-level ceiling and the advertised-set rule.
- **MC block MC-14780..14789:** unused. This ticket made no new maintainer decision.

## Next stage
Lane A merges after green CI. #2600 B1 starts from design r3 once the #2454 sizing results exist (see `Agents/stages/2323/STAGE_HANDOFF.md`).
