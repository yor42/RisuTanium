# Stage handoff · #1995 open-question paths (slice 2) · 2026-12-13

Branch `claude/langaudit-bk-q` from origin/main `8c911a377`. Slice 1 is PR #2007 (`claude/langaudit-bk`).

**Done.** 17 open-question paths read against source (dispositions in `docs/workflow/ui-copy-coverage-backup-open-questions.md`). Edited: `rtbRestoreDamaged`, `iris.proposalFailed`, `staticsDisclaimer`, new `charMetaBulkUnreadable` (used by `bulkDuplicateNotice` only) and `updateErrorStorageNoSize` (used by `installErrorMessage` when Android sends no size, with a test row), cn and es `chatModulesInfo`, de `help.oaiapikey`, es `help.urllora`, vi `errors.hypaV2NoSummaryModel` (label order now matches the vi UI). Maintainer rulings MC-11543 to MC-11546.

**Open.** Plugin import still shows `charMetaUnreadable`; the number-formatting question in JumpSheet is a code question; cn `help.comfyWorkflow` menu label; `iris.proposalPartial` confirmed versus unknown list; `chatModulesInfo` mode-specific wording and the device long-press check.

**Not claimed.** Native-speaker review, device checks, full CI.
