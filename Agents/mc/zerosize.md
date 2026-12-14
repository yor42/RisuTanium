### MC-11930 — #2055: a pick that reads as 0 bytes shows its own message, 2026-12-14

- Tag: session decision plus maintainer wording choice (AskUserQuestion). Date: 2026-12-14. Related: #2055, #2050, MC-11873, `Agents/Findings-2026-12-14-restore-after-pm-clear.md`.

**Decision.** `backupKindOf` returns a new kind `empty` when the file's size is 0, ahead of the `.rtb` and `.bin` rules. The three router entries (picked, boot, opened) show `backupFileReadsEmpty` and replace nothing. Files of 1 to 7 bytes and every other bad file keep `backupFileNotRecognized`. No persisted-format change.

**Wording (maintainer-chosen).** "Couldn't read this file. It was reported as empty. Pick it again. Nothing was restored." Seven locales added by the translator role's drafts (applied by the session after the translator's write was denied by the ownership hook and the maintainer granted it). Korean is for the maintainer's review; the others are recorded as not native-reviewed.

**Evidence.** Reproducer `backupRouter.test.ts` (MZ1) fails on the pre-fix `backupRouter.ts` and passes after; the old "empty file is not a backup" cases were moved to it.
