# STAGE_HANDOFF fix-1369 (#1369, S4 known limitations a to e)

Branch `claude/fix-1369`, worktree `.claude/worktrees/fix-1369`. Tier 1.

## Dispositions (details in Agents/mc/fix-1369.md, MC-8470..8473)
- (a) auditRequired dormant: accepted (maintainer, 2026-12-06).
- (b) restore audit entry await: fixed. `auditRestore` waits at most 5 s (`RESTORE_AUDIT_WAIT_MS`), then drops the entry (maintainer chose this over keep-trying and over unbounded).
- (c) boot reclassify logged as restore: accepted, known limitation.
- (d) Settings rows at 360 px: accepted by reading markup; NOT measured. Device row owed.
- (e) unconditional merge without conditional writes: accepted, already ruled in MC-7921.

## Changed files
- src/ts/process/mcp/toolAudit.ts (`appendAuditAwaited` option `dropOnAbort`, `dropped` set, bounded `auditRestore`)
- src/ts/process/mcp/tests/toolAuditStore.test.ts (two tests)
- Agents/mc/fix-1369.md, this file

## Device rows
- DV-1369-1, the Tool approvals log and saved approvals panels in Settings at 360 px: PASS on 2026-12-07 in two legs, Note 9 empty and PC filled (MC-8750, Agents/mc/1369.md). Two cosmetic findings went to #1476 (MC-8751).

## Next stage
None.
