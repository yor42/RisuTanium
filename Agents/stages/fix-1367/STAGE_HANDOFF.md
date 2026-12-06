# STAGE_HANDOFF: fix-1367 (Closes #1367)

Tier 1 (contained logic). Branch claude/fix-1367.

## Change
- `src/ts/process/mcp/toolAudit.ts`: `contentBytesOf` now reads the argument each write tool really carries: workspace `write_file` -> `text`, `internal:fs` `fs_write_file` -> `content`; folder `write_file` -> `text` (`writtenTextKey`). `edit_file` stays null (its `new_text` is a replacement, not the written size). Only the UTF-8 length is stored; no argument text is persisted.
- Tests: new `size n reads the argument each write tool really carries` in `toolAudit.test.ts`; existing write_file fixtures in `toolAudit.test.ts` and `toolAuditGate.test.ts` now pass `text` (they passed `content`, which hid the bug).
- Red on base: 3 tests fail without the source change; green with it.

## Evidence
- `src/ts/process/mcp` + localeParity, fieldRegistry, areaParts, StudioPresetAdvancedForm.provider: 68 files, 1606 tests pass.
- svelte-check: 0 errors.
- No en.ts keys, no MC decisions (no Agents/mc file).

## Device rows owed
None (audit log bookkeeping only).
