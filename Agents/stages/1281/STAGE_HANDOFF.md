# Stage handoff, #1281 (Tier 1, one stage)

Changes: `ShellMessage.svelte` (data-top-row on idx <= 0 and a margin-inline-end gutter on its actions cluster), `IrisModal.svelte` (frame pt-14 replaces py-5), test `src/lib/ChatShell/layout.irisTopOverlap.test.ts` (source scan; no layout engine in jsdom), `Agents/mc/1281.md`.
Tests: 62 files / 785 tests (ChatShell message, Scrubber, IrisModal) pass; areaParts, provider, localeParity, fieldRegistry 410 pass; svelte-check 0 errors.
Owed Note 9 rows: N1 scrubber visible at scroll top, 360 and 411: More actions of the first message has no intersection with the thumb, elementFromPoint at its centre returns the button; N2 tap More actions with the scrubber visible opens the sheet; N3 #1250 first-message controls L1/L2/L3 repeat (handle, thumb, controls still reachable); N4 light novel view: dialogue text starts below Log with no overlap, dark too; N5 first-message row with pinned plugin buttons still fits one row at 360.
