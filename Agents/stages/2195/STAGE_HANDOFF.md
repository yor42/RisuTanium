# #2195 S0 stage handoff: plan (2026-12-18)

Stage 1 of 2 for #2195 (Hybrid v2 #2150, slice S0): the plan, docs only. MC block 12830..12839 (`Agents/mc/s0.md`, MC-12830..12837 used).

## Completed
- Plan `PLAN.md` (designer r1, revised r2 after Gate 1 r1 [REJECT] F1-F3; Gate 1 r2 [EDITORIAL], N1-N4 folded by the session). Verdicts: `GATE1-R1.md`, `GATE1-R2.md` (fresh opus-reviewers, contract: settle-save durability/commit order and the `dataSync` keep-alive lifecycle).
- Maintainer rulings: MC-12830..12836; plan approved for implementation, MC-12837.

## Architectural decisions
- New in-flight kind `utility`; a per-run keep-alive handle (`src/ts/process/utility/runKeepAlive.ts`, injected deps) started while visible after the stale check, held through the settle save.
- Hidden user waits release synchronously; the native 10 s linger is the bound; no page timer while hidden; needs-you posted at release through the reply-notification plumbing; no Kotlin.
- Notification Stop aborts Utility/Hybrid runs only when a `utility` token is live (I5).

## Unresolved / carried to stage 2
- N5 (closing-card copy "Reply failed" / "{count} replies stopped" for Utility outcomes) goes to the Gate 2 ui-copy review.
- Follow-ups named by the plan: Hybrid Home run card (MC-12834), Iris keep-alive, a Utility completion notice, the page `running` desync.

## Next stage
Implementation on a fresh branch from main after this PR merges (or on `claude/s0` rebased): sonnet-coder per PLAN.md stages 1-3, test-warrior tests T-series red-before-green on the pre-fix base, mutants M-series, translator for the 7 locales, Gate 2 opus-reviewer (critical) plus ui-copy review, Note 9 device rows DV-2195-* via one device-runner subagent under the `note9` and `android-build` leases. The implementation PR closes #2195.