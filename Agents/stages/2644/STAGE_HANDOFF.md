# Stage handoff: #2644 Iris v2 E9, conversation-long read grants with the asker

Date: 2026-12-23. Branch `claude/irise9`, base origin/main 00b360957. PR: (filled at open).

## What this PR does
- New page-memory leaf `src/ts/process/mcp/appdata/appDataSessionGrants.ts` (no imports, Node-safe): `Map<conversationId, {assistantId, chaIds}>`. A grant is read only under the assistant it was made under, and a grant by another assistant replaces the entry.
- The read asker offers "Allow for this conversation" beside the one-reply Yes, only for an ordinary character question. A private-license character still asks every reply and never offers the wider choice (MC-15056).
- `appDataRun.ts`: `grantKey` comes from the run owner (`runSendWith`, from the prepared conversation and assistant ids); `scopeOf` adds the conversation set; the `stillAllowed` latch clears every grant of the run's assistant; `grantForConversation` re-checks `stillAllowed` and abort before it records and returns whether it did. Audit `session` only when recorded.
- Clears: `setAssistantReadsAppData(id, false)` (so the Iris toggle ends the built-in's grants, MC-15059, row E9-T7), `removeAssistantRecord`, `deleteConversation`, `deleteAllConversations`, `deleteOldest`, `tombstoneConversation`. A reload empties page memory.
- `alertConfirm` gains an optional `wider` button (typed overloads; callers without it are unchanged); `pattern-dialog.css` gets a `data-count="4"` rule (Yes on its own row).
- One key `utility.appDataAskConversation` in all 8 locales (translator), `localeParity` passes.

## Decisions
- Plan: `Agents/stages/2644/PLAN.md` (designer; Gate 1 round 1 opus-reviewer `[EDITORIAL]`, disposition section at its end is binding).
- Design premises corrected by the plan and confirmed at Gate 1: section 10's T4 (bind-later rebind after delete) is unreachable, so T4 tests the assistant check at module level and T4b the delete clear; a store2 fast-forward replaces `utilityAssistants` without the setter on Node sessions.
- MC-15460 (`Kind: scope cut`, `Agents/mc/irise9.md`): a peer page's switch-off on a Node session does not end this page's grants until a run here observes it. Follow-up #2755.

## Tests and evidence
- Rows E9-T1..T15 pass; mutants M1..M17 each killed by the named row (coder report, re-checked at Gate 2).
- `pnpm check` 0 errors; wide rerun of the suites touching changed modules (plan rerun list plus Gate 1 E3 additions) green apart from `localeParity` before the locales landed; `localeParity` 7/7 after.
- Dialog look at 360x740 CSS px (Note 9 class, PC Chrome through `Agents/Tools/chatshell-cdp` with the loopback-only proxy, empty profile, synthetic text): No and Stop share a row, the wider button and Yes each take a full row, no overflow with the English and German labels. The Vietnamese label was not captured (capture lag); it is 3 characters longer than German on a 324 px row.

## Gates
- Gate 1 round 1 (opus-reviewer): `[EDITORIAL]`, `gate/g1-r1.md`; disposition at the end of PLAN.md.
- Gate 2 round 1 (opus-reviewer, security-boundary): `[EDITORIAL]`, no substantive finding, `gate/g2-r1.md`. It reran the targeted suites and `pnpm check`, killed 6 mutants of its own, and found two editorial points (the `widerLabel` comment's Escape claim; final newlines lost in 9 test files), both fixed.
- Re-check of the post-Gate-2 interdiff (fresh adversarial-reviewer): `[ACCEPT]`, `gate/g2r-1.md`.
- Coder report: `gate/impl-1.md`.

## Incidents
- The coder once wrote `src/ts/process/utility/appDataAsker.ts` in the main checkout through a relative path; it moved the content to the worktree and restored the main file with `git checkout`. The file had no uncommitted change in main at session start, so nothing was lost; main `src` was clean afterwards.
- Mutant M6 temporarily edited `builtinIrisReconcile.ts` (outside the write grant) and restored it byte for byte.
- The worktree's `node_modules` junction was replaced by an offline frozen-lockfile install (main's install lags the svelte 5.61.1 pin). Remove the worktree's own `node_modules` normally with the worktree; the main checkout's `node_modules` was not touched.

## Leftovers
- #2755 (peer-page switch-off, MC-15460).
- #2650 remembered grants (MC-15055), unchanged.

## Next stage
E9 has no next stage. E5 and E7 run beside it and share `runSendWith`, `assistantStore.ts`, `conversationStore.ts` and `src/lang/*` hunks; whichever merges later rebases (lane A says which).
