# Stage handoff: #2268 B1c screens (session b1cui), 2026-12-20

Branch `claude/b1cui` (worktree `.claude/worktrees/b1cui`), base 2c71d8c8e, then `origin/main` fc39ed19f merged in. Refs #2150. The engine slice is PR #2325 (merged). This stage adds UI only, with no engine, format or behaviour change.

## Completed

- Commits:
  - 50124b193: the screens.
  - 4f1a57de6: Gate 2 r1 and Note 9 fixes.
  - 4e554a0e0: Gate 2 r2/r3 remediation.
  - f7b2dbfb0: merge of `origin/main`.
- Screens, all under `src/lib/Utility/memory/` and mounted by the Manager's Assistants tab:
  - the assistant memory switch, with the older-chats consent sheet (`AssistantMemoryControls`);
  - the "Memory for all assistants" profile section (`ProfileMemorySettings`);
  - the notes manager and its editor (`AssistantNotesManager`, `AssistantNoteEditor`);
  - the left-out list (`AssistantExcluded`);
  - the shared sheet host (`MemoryDialogHost`, at the Manager root);
  - refusal and notice text (`memoryNotice.ts`).
- Navigation: `src/ts/manager/assistantNav.svelte.ts` gains `editing`, `drafts`, `profileFocus`, `notesReturnFor` and `openProfile`. `back()` closes, in order: the sheet, then the editor, then the notes view, then the view.
- Theme parts:
  - a separate `manager-memory-*` block in `areaParts.ts`;
  - `MANAGER_MEMORY_REACH` in `registries/manager.ts`;
  - `managerParts.test.ts` recomputes the list.
- Strings: 75 `language.utility.memory` leaves in `en.ts` plus the 7 locales (translator). localeParity and pluralCounts pass.

## Decisions

- MC-13680 (maintainer ruling, `Agents/mc/b1cui.md`): a note draft survives a Presets-tab round trip. The drafts map lives on AssistantNav.
- Applied: MC-13540 (Quick Chat uses the default assistant's memory) and MGR-R9 (no persona leaves Quick Chat unbound). Nothing in this stage changes either.
- A confirmed Delete all closes an open Edit editor without the stale-note refusal. Cancel and a failed delete keep the editor and its draft (Gate 2 r2 G1).

## Gates

- Gate 1:
  - r1 [REJECT]: header Back dropped the draft.
  - r2 [EDITORIAL]: E1-E4 applied.
- Gate 2:
  - r1 [EDITORIAL]: F1-F5, all addressed except F2, which is kept as an assumption.
  - r2 [EDITORIAL]: G1-G4, all addressed.
  - r3 [EDITORIAL]: a test gap for Cancel with an editor open; the test was added.
- Records: `GATE1-UI-r*.md` and `GATE2-UI-r*.md` in this folder.

## Device (Note 9 phone 1, synthetic data)

- `DEVICE-UI-dev1.md` ran S1-S6, S8, S10, S11, DV-2, DV-2b, DV-4 and MC-13680 on 50124b193. Two findings came out of it:
  - DV-4: the soft keyboard hid the editor.
  - S4: "No notes" appeared twice.
- `DEVICE-UI-dev2.md` re-ran S4 and DV-4 on 4f1a57de6, with debug APK sha256 602E47DA9F7A370D068CF0D2FCDC697F2A5768F57C382A9DCBAC2B364F887DB1. Results:
  - "No notes" appears once.
  - The field and Save are fully above the keyboard, both for Add and for an Edit on the last row of a long list.
  - The first BACK closes only the keyboard.

## Tests

- 116 test files pass after the merge: 6067 tests, 1 skipped. They cover themePack, the Manager, memory UI, localeParity and pluralCounts.
- svelte-check: 0 errors, 9 warnings, none in changed files.
- Red before green:
  - the G1 test fails without the fix;
  - the earlier rows are recorded in the Gate 2 reports.
- The Cancel-with-editor test is a compatibility guard: it passes before and after the fix.

## Leftovers

1. A blank band of about 97 px between the pane and the keyboard. It comes from ManagerScreen's `manager-assistants-pane` layout and predates this ticket. Candidate follow-up.
2. Not run on a device:
   - S7 (500-note cap);
   - S9 (left-out list, which has no production writer yet);
   - S12;
   - DV-3 and DV-5 (TalkBack).
3. F2 assumption: a blank note cannot be saved (Save is disabled). Stated in the PR body.
4. The editor's `scrollIntoView({block:'nearest'})` aligns the top edge when the scrollport is shorter than the editor, for example in landscape with the keyboard open. Save can then sit below the fold. This is a known limitation, not seen on the Note 9 portrait geometry.
5. Process disclosures:
   - one svelte-check run before Gate 2 r1 was made without a heavy slot (the post-merge run took slot A);
   - a coder made one in-scope shell write to `en.ts` before its grant existed, and its pass 2 made one PowerShell string edit; both are kept;
   - the M59 remount test uses a `{#key}` harness (`MemoryDialogHostRemount.harness.svelte`);
   - the lockfile's vite patch version differs from the installed one; noted, not changed.

## Next stage

- Lane A merges the PR and removes the worktree.
- Follow-ups worth a ticket:
  - leftover 1;
  - the device rows in leftover 2, once a production writer for the left-out list exists.
