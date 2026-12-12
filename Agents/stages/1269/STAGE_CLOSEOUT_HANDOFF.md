# #1269 stage handoff: closeout (owed PC rows, follow-ups, rulings)

## Completed
- Docs-only PR from `claude/1269` (`Refs #1269`), base origin/main `addf9e414`. No application code, tests or locales.
- All T6 stages were already merged (plan #1373 through T6-4 #1614; table in the findings). This session closes the ticket out instead of building.
- PC rows ran on a release desktop build of origin/main `addf9e414` (exe sha256 `5728D2C0...C8B65E`), on the synthetic sandbox profile:
  - D1-D11 and D14 pass;
  - D13 is UNTESTED (no mapped drive or WSL folder).
- Details: `Agents/Findings-2026-12-12-1269-closeout.md`.

## Decisions
- MC-11170: the four T6 follow-ups are filed: #1916 (G12 retry cap), #1917 (folderclient helpers, E-a), #1918 (MC-9282 and MC-9286), #1919 (Hybrid folder tools, MC-8009(9)).
- MC-11171: Android SAF is filed as #1920, post-0.1.1 and unscheduled. MC-3377 was not asked again because MC-8000 already settles it.
- MC-11172:
  - #1269 is closed by hand after this PR's gate;
  - Note 9 N1 is added to tracker #349.
- MC-11173: #1925 (the D9 "Undo this reply" button after a no-undo-only reply) and #1926 (the desktop `.rtb` export "incomplete and could not be deleted" trace).
- Block MC-11170..11179: MC-11174..11179 are unused.

## Changed files
- New: `Agents/Findings-2026-12-12-1269-closeout.md`, this file.
- Edited: `Agents/mc/1269.md` (MC-11170..11173 appended).

## Tests and evidence
- The PC run was done by one Sonnet device-tester (dispatch `d1269-pc1`):
  - page over CDP only;
  - native dialogs through named controls only;
  - no OS input, and no user folders listed.
- Its raw result and screenshots are kept outside the repository: `%TEMP%\risu1269\pc\RESULT.md`. The session checked every table row against that file and the D9 screenshot.
- CI skips `Agents/**`, so this PR runs no CI. No CI-covered file imports these documents.

## Leftovers
- Owed device rows:
  - Note 9 N1, tracked in #349;
  - D13, UNTESTED, which needs a mapped drive or a WSL folder.
- What the run left in the sandbox profile:
  - undo-journal and tool-audit entries from the run (they expire within 30 days);
  - the profile's app data, which the `.rtb` restore replaced with a backup taken minutes earlier (synthetic).
- Known limitations carried from T6-4: X5a, T4-N1 to T4-N3, and the T6-3b list.

## Next stage
None. After the gate, the session closes #1269 by hand with links (MC-11172). Lane A merges this PR and removes the worktree.