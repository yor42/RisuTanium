# Stage handoff: #2282 bounded-extraction comparison of the agent execution boundary (xcomp)

Status: design stage done, docs only, evidence only. Branch `claude/xcomp`, base `origin/main` 24e49c2d1. The PR closes #2282. No application code or test changed; no test was committed.

## What this stage produced

- `SIZING.md`: Part 1, source sizing of one Hybrid turn's run boundary (control flow, the six ports' touch points and seams, re-measured import closures, blast radius of A and of B). Part 2, the scratch Vitest experiment (E-B: the real `sendUtility` turn with a deterministic provider and an in-memory sink; E-A: a scratch port-shaped engine, including park, serialize, resume and a credential lease). Node/jsdom only; no native or Android claim.
- `REPORT.md` revision 2: the A-vs-B comparison, a side-by-side table, the recommendation, flip conditions F1 to F4, follow-ups and the maintainer rulings.
- Gate records: `g1-r1.md` [REJECT], `g1-r2.md` [REJECT], `g1-r3.md` [APPROVE] (fresh opus-reviewer each round); `dv-r0.md`, the doc-verifier check of revision 0 (15 of 18 claims verified, 3 count corrections, applied in revision 1 and confirmed resolved by round 2).
- `dv-records.md`: doc-verifier check of the MC entries, this handoff and REPORT.md's rulings section (20 of 22 verified; both corrections applied).
- `Agents/mc/xcomp.md`: MC-13570 to MC-13573 (MC-13574 to MC-13579 unused).

## Decisions

- Direction B now, A's port names as the seam vocabulary, no engine extraction (MC-13570).
- Durable pause (MC-13541): M-resume spike through the existing tool-call marker first; adapter loop changes only by Gate 1 with the maintainer (MC-13571).
- Unattended consent asks park like tool approvals; OAuth code entry stays page-only (MC-13572).

## Key evidence (details and citations in SIZING.md and REPORT.md)

- The tool loop is not in `toolLoop.ts`; it recurses inside 4 provider adapters (7 `beginToolRound`, 6 `callTool` sites). The same loop is the roleplay main send's MCP tool loop and is upstream code.
- The value-static import closure from `utilityConversation.svelte.ts` is 607 files at 24e49c2d1 (the independent review's 592 was at an older commit); `toolLoop.ts` is 18 by value.
- E-B needed jsdom and a matchMedia shim, with 4 `vi.mock`s for the tool-free turn (685 transformed modules) and 2 for the tool-call turn through the real provider loop (741); E-A ran in Node with 0 mocks and 87 modules.
- An existing neutral channel already carries completed tool turns: the `<tool_call>` marker plus the `side.mcp-tool-calls` side store, re-expanded by all 4 adapters. An `.rtb` restore clears that store, and a marker whose entry is missing is dropped silently.

## Scratch artifacts (not in the repository)

Under `%TEMP%\risu-b715\xcomp\`: `closure.mjs` and its outputs, `exp\` (vitest config, `*.xtest.ts`, outputs, module logs), briefs, dispatch files, designer drafts. The run form is in SIZING.md Part 2. They are evidence pointers only and may be deleted.

## Unresolved and leftovers (candidate tickets, not commitments; REPORT.md section 8)

1. B-S1, the `approve` hook on `ToolLoopState`, when the first unattended tool-approval design opens.
2. Test-harness fidelity: a stores mock shape makes a real tool call fail silently while the turn ends `done` (locate the `selectedCharID` read; audit tests).
3. Diagnostic: the unhandled module `$effect` error in `parser.svelte.ts` with real stores in jsdom.
4. M-resume spike (F1 (a) to (d)) at the MC-13541 design.
5. Runtime module trace of one Hybrid turn, only if F2 arises.
6. The MC-13207 record-shape guard, if #2194's tickets do not already include it.
- MC-13541 and MC-13542 are not yet in the repository; this stage used their wording from the session brief.

## Next stage

None for #2282. The comparison is input to the later tool/live-context host decision; re-run it when a flip condition F1 to F4 is observed. Lane A dispositions leftovers 1 to 6 (file as issues or fold into existing tickets) when it folds MC-13570 to MC-13573.
