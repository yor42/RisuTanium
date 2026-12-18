# #2211 checklist tool: design stage handoff (2026-12-18)

Campaign #2150 (Hybrid v2), source item TOOLS-RESEARCH C10. Session plan2211, branch `claude/plan2211`, base origin/main c2dab6258 (PT-1 #2217 merged). MC block 12980-12989 in `Agents/mc/plan2211.md` (MC-12980 to MC-12986 used). This stage is design only: no application code.

## Completed
- Sizing packet: `p2211-size.md` (native investigator). It refuted two brief premises: that a tool registered next to PT-1's pure tools would reach workspace runs (pure tools are offered only in workspace-free runs), and that PureClient could host a writer (it is documented as reading and writing nothing). It also found that BG-2's "plan" is the run-scoped folder batch approval, not a checklist.
- Maintainer answers (AskUserQuestion, 2026-12-18): MC-12980 available in every run that allows tools, with or without a workspace; MC-12981 a short capped copy goes into each request; MC-12982 the panel is view only; MC-12983 20 items, 200 characters, statuses to do / in progress / done / skipped, one in progress, names "Checklist" and `update_checklist`; MC-12984 an unreadable checklist shows one neutral line; MC-12985 limits are writer rules, and version, shape, status and unknown item members are read rules.
- Plan: `DESIGN.md` (revision r3; r3 cites unchanged r1 sections, so `DESIGN-r1.md` is kept; `DESIGN-r2.md` is the r2 snapshot).
- Gate 1: round 1 [REJECT] (`g1-r1.md`), round 2 [REJECT] (`g1-r2.md`), round 3 [EDITORIAL] (`g1-r3.md`, E1 wording applied). Every round used a fresh opus-reviewer. Senior-advisor challenge: `sa-r1.md` (PROCEED WITH CHANGES, folded into r2). Disposition: MC-12986.

## Architectural decisions
- Free-class tool `update_checklist` on its own client URL `internal:checklist` (PureClient's read/write-nothing invariant and `PURE_TOOLS` stay unchanged). Whole-list replace. The executor builds stored items from text and status only.
- Stored as `record.checklist = {v:1, items:[{text,status}], ...unknown top-level members}` on the utilityConversations record. No codec, schema, .rtb, .bin or import change: record extras already travel, and the .bin already leaves out all conversations behind its existing named warning (MC-774, MC-223).
- One store writer, `writeChecklist`, which decides never-overwrite from the stored value (MC-350). The UC mirror is the display cache and the unsaved conversation's holder, carried over by `persistGathered`.
- The prompt block (system message after the summary) and the panel bound and sanitise their own output. Worst case about 4.65k code points per request (about 12.6 KB UTF-8 for a full Hangul list). This is above the "roughly 1-4 KB" quoted in the MC-12981 question for non-ASCII text and follows from the MC-12983 caps.
- Separate from BG-2: this feature uses "checklist" wording only, never "plan"; BG-2 must not use `*_checklist`.
- Never a memory source (memoryEligibility reads turn content only); guard test T19.

## Changed files (this PR)
`Agents/mc/plan2211.md`, `Agents/stages/2211/{DESIGN.md, DESIGN-r1.md, DESIGN-r2.md, g1-r1.md, g1-r2.md, g1-r3.md, sa-r1.md, answers.md, p2211-size.md, STAGE_HANDOFF.md}`. Docs only; CI skips `Agents/**`, and no CI-covered file imports these.

## Test results
None run: no application code. Every planned reproducer is designed, not demonstrated.

## Unresolved
- S0 (#2220) merged on 2026-12-18 as 11b27bac6, after the plan was written against its head ab07c1c14 (the snapshot every Gate 1 round read). Implementation edits S0's `runSendWith` and the 8 locale files on post-S0 main.
- K9 (one deep snapshot per checklist call) is unmeasured: soft target.
- Accepted limitation L1 for the implementation PR: with a view-only panel and no Clear, a wrong or injected item can be removed only by the model or by deleting the conversation.

## Next stage instructions
1. Ask the maintainer before starting (MC-3621/3622). Start from origin/main at or after 11b27bac6 (S0 merged); re-check that UC's `runSendWith` still matches the S0 hunks DESIGN.md cites.
2. One implementation PR per DESIGN.md "Stages": a sonnet-coder in the ticket's worktree; tests through test-warrior; red-before-green on the stated base; mutants M1 to M23 in `%TEMP%` scratch copies with `node vitest.mjs`; `pnpm check`.
3. Copy: en.ts keys and English text from DESIGN.md UI section, reviewed with the ui-copy skill; the translator writes all 7 non-English locales in the same PR (MC-058); localeParity must pass.
4. Gate 2 with a fresh opus-reviewer (persisted read/write of `record.checklist`). The PR body carries K1, K8, K10 and L1. Close #2211 with its own keyword in that PR.
