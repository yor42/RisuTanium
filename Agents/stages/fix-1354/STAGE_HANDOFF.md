# Stage handoff: #1354 deleted library skill label

- Tier 1 (contained UI). PR closes #1354 (`Closes #1354`), branch claude/fix-1354.
- Cause: the Skills row in `WorkspaceManager.svelte` fell back to `row.ref.id` (a UUID for library refs) when a library skill was missing or unreadable. A workspace ref stores only src, id and hash, so no last-known name exists; no format change was made.
- Fix: `skillRowName` shows `skills.deletedName` ("Deleted library skill") for a missing library ref and `skills.unreadableName` for an unreadable one. Bundled ids are readable names and stay.
- New en.ts keys `deletedName` and `unreadableName`, translated in all 7 locales (Korean included; maintainer reviews it).
- Tests: WorkspaceSkills.svelte.test.ts, new reproducer (fails on pre-fix code, 2 failures; passes after) and one updated bidi test; localeParity, areaParts, fieldRegistry, chatPartsStable, Utility dir pass; svelte-check 0 errors.
- Device rows owed: none required (text-only; optional Note 9 glance at Workspace Skills row with a deleted library skill).
