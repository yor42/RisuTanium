# Stage handoff: #2823 Recent folder changes on Node, scheduled runs

Branch `claude/nodeundo` reviewed on origin/main `34f043794`, committed on `d1ca486d7` (no overlapping files); one PR, closes #2823. Tier 1, page only: no server route, journal read, write or eviction change.

## Outcome
- The list and its per-run Undo came with #2831 (MC-15860). This PR adds what waited for #2609: scheduled runs carry a "Scheduled run" label and "Undo this run" (MC-16041), and an open list is read again when a failed run is reported.
- The changed-files notice and the review dialog's unlisted line point to the assistant's settings, under Recent folder changes (MC-16040). Closing the notice no longer ends Undo. Key names are unchanged (`runsChangedEnds` now holds that pointer).
- Korean button "이 실행 되돌리기" (MC-16042).

## Decisions
MC-16040, MC-16041, MC-16042 (`Agents/mc/nodeundo.md`). MC-16043..16049 unused.

## Gates and tests
- Plan `PLAN.md` (in-session). Gate 2 r1 [EDITORIAL] (`g2-r1.md`): E1 German register fixed, E3 settled by MC-16042, E2 is the limitations below; its two test suggestions were added. The independent re-check of those edits is [APPROVE] (`g2-r2.md`).
- Live PC rows N1-N5 pass (`rows.md`), with no paired runner and no real scheduled run.
- `pnpm check`: 0 errors, 9 warnings. Locally it needs the CI heap (`NODE_OPTIONS=--max-old-space-size=12288`); the default heap runs out. The Gate 2 re-check ran it on the final reviewed tree.

## Known limitations
- With the workspace switch off the list is hidden, so the pointer needs the switch on again.
- If the assistant is deleted while the notice is open, the notice still names its settings; its journal is gone.
- A run the journal has evicted (50 entries, 50 MiB, 30 days, shared by all assistants) is no longer listed. #2626 covers per-workspace caps.
- An open list is not read again when a scheduled run succeeds (unchanged from #2831).

## Record note
Dispatch `nodeundo-code-1` is marked failed in the workflow state because `finish` was called without a status. The work completed.

## Next stage
None for #2823. #2626, #2613, #2611 and #2612 may edit `server.cjs` and the Node runner files; this PR does not touch them.
