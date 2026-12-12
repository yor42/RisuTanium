# #1268 (T5) STAGE_CLOSEOUT_HANDOFF: owed PC row S5-U3 and closeout

## Completed
- Docs-only PR from `claude/1268` (`Refs #1268`), base origin/main 3d3ff1211. The 2026-12-12 staging prompt asked for a fresh sizing packet. Every stage had already merged, so the maintainer chose closeout instead (MC-10960).
- PC row S5-U3 ran on a release desktop build of origin/main 3d3ff1211 and passed: `Agents/Findings-2026-12-12-1268-s5u3.md`.

## Stage record (all merged)
Plan #1372; S1 #1392; S2a (secret slots) #1406; S3h #1449; S3s #1454; S4 #1490; S2b plan #1502; S2b-1 #1552; S2b-2 #1561; S5 #1582. Device follow-ups #1455, #1602, #1603 and #1605 are closed. Device rows: #1601 (phone batch P1c) and this PR (S5-U3).

## Changed files
- New: `Agents/Findings-2026-12-12-1268-s5u3.md`, `Agents/mc/1268.md` (MC-10960), this file. No application code, tests or locales.

## Leftovers
- None open for #1268. The 2026-12-08 phone-batch leftovers for #1268 are all disposed of, in closed issues or in this PR:
  - The S5-U1 and S5-U2 partials (no clear-text confirm after the LAN accept, no "Changed" label on the secret field) went to #1603.
  - The unrendered server notices and the missing "Desktop app only" went to #1602.
  - The D8a refresh count and the missing needs-sign-in state went to #1605.
  - S5-U3 is this PR.
- Two leftovers belong to other tickets: #1587, and the #205 and #372 rows.
- The desktop sandbox profile now holds synthetic run state:
  - the workspace `S5U3-WS`, plus a stray default-named "Workspace" (the profile already had one, and "P2 scripts")
  - the library server `S5U3Srv`
  - Custom API pointing at 127.0.0.1:6451

## Next
After this PR's Gate 2, the session closes #1268 by hand with links to the stage PRs (maintainer-approved in MC-10960). Lane A merges this PR and removes the worktree. No later stage exists.
