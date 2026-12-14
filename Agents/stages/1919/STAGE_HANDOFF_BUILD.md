# #1919 build stage (addendum to STAGE_HANDOFF.md)

## Completed
- Branch `claude/hybridfolder`: removed the two `mode === 'utility'` conditions (`advertisedFor.ts`, `utilityConversation.svelte.ts`), Undo audit mode from the conversation key prefix (`folderUndo.ts`), comments corrected.

## Decisions
- MC-11920 (audit mode from the `<mode>:<id>` key, after a Gate 1 reject), MC-11921. Files: `Agents/mc/hybridfolder.md`.

## Tests
- Reproducers (fail on pre-fix base, pass now): advertisedFor F31 hybrid, utilityFolderRun M-E4h x2 and M53 hybrid, folderUndoEngine #1919 `hybrid:c1`. Guards: mcpFolderClient Hybrid write journal key, UtilityScreen Hybrid plain-text reply (fails against an `{@html}` stub, jsdom).
- pnpm check and PC rows H1 to H4: see the PR body.

## Unresolved
- None known at this stage; see the PR.
