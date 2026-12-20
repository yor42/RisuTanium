# #2358 stage handoff: manager layout follow-ups

Ticket #2358 (refs #2150), branch `claude/mgrlayout`, one PR (`Closes #2358`). Single stage, size tier 1: layout only, with no persisted-format change, no new `en.ts` keys and no new theme parts. It closes leftover E2 of #2338, leftover 1 of #2268 (b1cui) and E6 of #2318.

## What was done

1. **Preset editor rows.** In `ManagerPresetEditor`, Temperature and Max response tokens now take the sampler row shape from `ManagerPresetSamplers`:
   - the label and a "Use global" switch (44 px) share one head;
   - the left accent rule shows while the row overrides the global value;
   - the number input sits under the head.

   The rows reuse the existing `manager-sampler`, `manager-sampler-head` and `manager-sampler-label` parts. The switches keep their accessible names (`useGlobalTemperature`, `useGlobalMaxTokens`); only the visible text is now the shared `samplers.useGlobal`. A `manager-preset-generation` test id groups the two rows.
2. **Weekly toggles.** The `WeekStrip` picker is a seven-column grid (`grid-cols-7`, at most `20.75rem` wide), so the week always reads as one line.
   - Each toggle keeps its 44 px height.
   - Each takes its share of the row width: 39 px in the Utility card, 35.3 px in the Settings edit card, and a 44 px square on wide cards.
   - Trade-off: the width is now below 44 px on 360 px phones. The WCAG 2.2 AA 24 px minimum still holds. The old layout's 332 px could not fit in either card.
3. **Blank band above the keyboard.** The three `ManagerScreen` scrolling panes (assistants, list, editor) are now `relative`.
   - **Cause, measured on a Note 9:** the visually hidden `sr-only` note excerpts were positioned against `<body>`. That gave the page a scroll height of 2343 px against a 773 px viewport, so the page itself could scroll.
   - **Effect:** a page scroll of 97 px reproduces the band exactly (pane 16 to 388, keyboard top 485).
   - **After the fix:** the page height equals the viewport and the page cannot scroll.

## Evidence

- PC before/after (Chrome via CDP, 360×773 at DPR 2, Vite dev server on the worktree, synthetic data):
  - `%TEMP%\mgrlayout-pc\before\result.md` and `%TEMP%\mgrlayout-pc\after\result.md`;
  - screenshots `r1-*`, `r2a`, `r2b`, `r2c` (after only, at 800 px) and `r3-*`.
  - R2 used the real `ScheduleRunCard` mounted into stand-in containers, because scheduled runs need the Tauri store. That is a substitute, not the real parents.
  - The PC run did not reproduce R3: a Chrome viewport shrink keeps the page unscrolled.
- Note 9 phone 1 (29f3cde9193f7ece), debug APK of 4f1a57de6 (SHA-256 602E47DA…F887DB1), Wi-Fi off, lease `mgrlayout-d2`, released clean (end census equals baseline):
  - `%TEMP%\mgrlayout-dev\d1\result.md` (K1–K3);
  - `%TEMP%\mgrlayout-dev\d2\result.md` (M1–M3): M2 `m2.png` shows the band; M3 `m3.png` shows the same steps with `position:relative` injected on the pane, and no band can be produced.
  - The "after" device shot is that CSS injection, not an APK of this branch.
- Tests: three new regression reproducers. Each fails with the source files reverted to origin/main and passes with the fix; the files were restored byte-identical.
  - `ManagerPresetEditor.svelte.test.ts`: row shape.
  - `ScheduleRunCard.svelte.test.ts`: seven-column row.
  - `ManagerCover.svelte.test.ts`: panes are `relative`.

  The second and third pin classes, because jsdom has no layout; the geometry is in the live-check evidence above.
- Targeted run: `src/lib/Manager`, `fieldNames.misc`, `managerParts`, `areaParts`, `ScheduleRunCard`, `ScheduledRunsSection`, `UtilityScreen.schedule` and `RemindersSettings` give 12 files, 205 tests passed (before the new tests were added; see the PR for the final run).
- svelte-check (8 GB heap): 0 errors, 9 warnings, none in changed files.

## Leftovers

- No APK of this branch was built. The device "after" for R3 is the injected style (the same declaration as the class); R1 and R2 were not looked at on a phone.
- W1 (weekly toggles on the phone) was NOT RUN. The Utility screen shows no Schedule entry without a conversation, and the Settings list needs saved runs.
- The `sr-only` pattern can stretch the page anywhere a scroll container is not positioned. Only the manager panes are fixed here; other screens were not surveyed (follow-up candidate).
- During the device work a first lease (`mgrlayout-d1`, phone 2) lost its token to a shell mistake. It was recovered and the lease released without a census, so phone 2 shows `needsReset` with no rows run on it.

## Next stage

None.
