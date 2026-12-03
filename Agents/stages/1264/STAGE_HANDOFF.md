# STAGE_HANDOFF #1264 Utility hardening (T1, Tier 1)

Branch claude/1264-utility-hardening. Closes #1264, Refs #202. Decisions: MC-7170 (Agents/mc/1264-utility-hardening.md).

## Done
- Tool-loop consecutive-error cap (5), Utility workspace runs only, via `reportToolStep` and the existing `capped` gate; no provider call site changed.
- Continue action after the round cap or the error cap (`continueUtility`).
- Sr-only polite live region in UtilityScreen (start, each tool step, final text).
- Approval dialog: wrapping at 360 px, labelled keyboard-focusable scroll region, `aria-controls` on expand, duplicate `data-tool-approval-server` attribute on the button renamed.
- 5 en keys plus 7 locales (Korean provisional).

## Evidence
Targeted tests, source-scan tests and `svelte-check` (0 errors) run locally; Gate 2 `[EDITORIAL]`, items carried. See the PR body.

## Owed Note 9 rows (no phone used)
1. Approval dialog at 360 px with a long unbroken path and a long edit replacement: no horizontal scroll, buttons visible, Allow once reachable.
2. TalkBack: Utility run announces "Reply in progress", each tool step, then the final reply once; a failure is announced once.
3. TalkBack: approval body focusable and named "Details of the tool call"; expand button reports expanded state.
4. Error cap: a workspace run with a failing tool stops after 5 errors with the new text; Continue starts a fresh run.
5. Round cap: Continue after 25 rounds starts a fresh run.

## Next stage
T2 (security policy) and later tickets start only after the maintainer is asked.
