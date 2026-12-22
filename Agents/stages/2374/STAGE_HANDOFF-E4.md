# Stage handoff: Iris v2 E4 (#2639), one review tick for background code and scripts

Date: 2026-12-22. Branch `claude/e4`, base origin/main ad399c309. Closes #2639; refs #2150. Unblocks E3b (#2641).

## What shipped
- `src/ts/iris/irisScriptReview.svelte.ts` is now `src/ts/iris/irisReview.svelte.ts`: one review record per frozen proposal object for scripts and for every field proposal that changes `backgroundHTML`. Exports: `needsReview`, `createReview`, `setTicked`, `markFullOpened`, `takeReviewConfirmation`, and the read-only helpers renamed from `scriptReview*`.
- `src/ts/iris/irisCardClip.ts` (new, zero imports) holds `COLLAPSE_OVER` (400). The card and the review rule measure the same escaped text (`escapeForApproval(text, { singleLine: false })`).
- `irisApply.ts:applyIrisProposal` returns `failed` for a background change without a consumed confirmation, before any write; `irisScriptApply.ts` uses the renamed take.
- `IrisProposalCard.svelte`: creates the record for every `needsReview` proposal, shows the tick (`data-part="iris-background-confirm"`, hint id `iris-background-hint-${proposal.id}`), keeps Apply disabled until ready; the proposed side's "Show more" for `backgroundHTML` marks the text opened. The proposed text is still shown only as escaped interpolated text (I10).
- Locale keys `iris.backgroundConfirm` and `iris.backgroundConfirmLocked` in en.ts and all 7 non-English locales.

## Decisions
- MC-13893, MC-14193 (product rulings) are now met in the shared core. MC-15060 (irisv2-P11, scope cut) kept the disclosure list out; it is #2651.
- No new MC entry: the tick copy is a copy choice MC-13893 delegated to the designer and Gate 1.

## Gates and evidence (scratch, `%TEMP%\risu-b715\e4\`)
- Plan: `Agents/stages/2374/PLAN-E4.md` (designer; placed by the orchestrator with the maintainer's approval, Gate 1 fixes applied).
- Gate 1: opus-reviewer round 1 [EDITORIAL] (`GATE1-r1.md`); three editorial fixes applied.
- Implementation: sonnet-coder (`CODE-r1.md`); E4-T1 and E4-T14 red on base; mutants M1..M11 killed in a scratch copy.
- Gate 2: fresh opus-reviewer round 1 [APPROVE], no findings (`GATE2-r1.md`): targeted run 49 files, 985 tests passed; svelte-check 0 errors; M1 and M9 re-run and killed, four of its own mutants killed, one equivalent survivor (marking on collapse).

## Unresolved
- None. Follow-ups already filed: #2651 (background markup disclosure list), #2645 (E6 adds the module background embedding to `needsReview`).

## Next stage
- E3b (#2641) may start from origin/main once this PR merges; it reads the review module by its new name.
