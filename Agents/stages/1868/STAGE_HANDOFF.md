# Stage handoff, #1868 (B2 findings D3, D6)

- Branch `claude/1868`; PR opened by this session, Closes #1868. Records: `Agents/mc/1868.md` (MC-11220, MC-11221).
- Changed: `src/ts/toast/toastHost.svelte.ts` (announcement clear timer), `src/lib/ChatScreens/ResizeBox.svelte` (frame only with an image), tests `toastHost.svelte.test.ts` (LR1-LR3), new `ResizeBox.svelte.test.ts` (RB1-RB3).
- Tests: LR1, LR2, RB1, RB2 red on base `75e1f90ff`, green after; `src/ts/toast`, `src/lib/Nexus/pattern/ToastHost*`, `src/lib/ChatScreens`: 126 files, 1424 tests pass; svelte-check 0 errors.
- Owed device rows (not run): Note 9 post a toast, dismiss it, wait over 10 s, confirm the status region is empty and a new toast still announces; Note 9 character with emotion images but no neutral one: no empty framed box; with a neutral image the frame and handle show.
- Unresolved: none. No en.ts keys, no persisted shape.
