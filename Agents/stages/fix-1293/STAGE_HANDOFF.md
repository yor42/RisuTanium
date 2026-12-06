# Stage handoff: #1293 (tool approval body name for TalkBack)

Tier 1 (contained UI/a11y, no persisted format, no critical contract). PR closing keyword: `Closes #1293`.

## Change
- `src/lib/Others/ToolApprovalPrompt.svelte`: the scrolling body region (`role="region"`, `tabindex="0"`) is now named by `aria-labelledby` pointing at an `sr-only` span inside it that holds `language.toolApprovalDetails`. Phone 13 row 3 showed the region's node had no text with `aria-label` alone; the name was spoken only in the whole-dialog re-announcement. No new locale key (the existing `toolApprovalDetails` is reused), so no locale change.
- `src/lib/Others/tests/toolApprovalDialogA11y.svelte.test.ts`: the labelled-region test asserts labelledby, label id, text and sr-only class.

## Evidence
- Regression reproducer: with the pre-fix component the updated test fails (1 failed, 5 passed); with the fix 6 pass.
- `src/lib/Others` + `src/lang`: 198 files, 2968 tests pass. `pnpm check`: 0 errors.

## Device rows owed (not run)
- Note 9, TalkBack: swipe to the approval body region; expect the name "Details of the tool call" (Korean: 도구 호출 상세 정보) spoken at that focus stop, and a node with text/description. Include the unassisted control run (no tbdriver) the issue asks for.
- Row 2 of the phone 13 findings (live-region step announcements, delayed mock) is not part of this ticket.

## Unresolved
- Whether other TalkBack builds already read the old aria-label as a named landmark is unverified; the fix is harmless there.
