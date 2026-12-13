# Stage handoff · #1995 backup/save/restore/store2 slice · 2026-12-13

Branch `claude/langaudit-bk` (worktree `.claude/worktrees/langaudit-bk`), base origin/main `0409db340`.

**PR 1 (slice 1, repeated-wording leads).** 95 keys judged against source by native investigators (reports in the session scratch, summarized in `docs/workflow/ui-copy-coverage-backup-open.md`). 10 keys edited in all 8 locales: `backupFileEndsEarly`, `backupTaskPresetsConfirm`, `backupThemePacksConfirm`, `savingWaitingMessage`, `restoreRefusedUnsavable`, `rtbRestoreUnlockFailed`, `store2Boot.offerBody`, `cleanUnusedFilesRefused`, `store2ImportAbandoned`, `store2Boot.blockedInstall` (the last three by maintainer choice, MC-11540 to MC-11542). One pinned English test updated (`bootText.test.ts`). The module-stub codec error in `store2/codec/modules.ts` is now a full sentence, because `restoreRefusedUnsavable` shows codec messages as their own sentence (Gate 2 finding F1). Locale text came from a proposal-only translator pass applied by exact substring replacement (the translator's write guard did not cover the worktree from its cwd).

**Open (slice 1, not edited):** `savingHeldMessage` (names a plugin as cause), `store2Boot.declinedTitle`, `stoppedTitle`, `tooNewBody`, `readOnlyRefusal`. See the document's Open items.

**Slice 2** (17 open-question paths) is a separate PR; maintainer rulings MC-11543 to MC-11546 are recorded with PR #2009 (Agents/mc/langaudit-bk-q.md).proposalFailed, charMetaUnreadable bulk key, updateErrorStorage no-size key, staticsDisclaimer date removal).

**Not claimed:** native-speaker review, device or full-CI verification. Non-English locales of retained keys were not read word by word.
