### MC-11543 — UI copy: iris.proposalFailed drops the History cause, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: MC-6968, #1995.

**Ruling.** `iris.proposalFailed` reads "Not applied. Nothing was changed." The first sentence named Studio History as the cause, which is wrong for validation and target failures. The "Nothing was changed" half stays (MC-6968).

### MC-11544 — UI copy: charMetaUnreadable gets a separate bulk-duplicate key, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** Keep `charMetaUnreadable` for single-item edits. Bulk duplicate gets its own notice because the clones exist and only their memos and thumbnails were not copied; "Nothing was changed" contradicts the success line there. Plugin import keeps the old key for now and is recorded as open.

### MC-11545 — UI copy: updateErrorStorage gets a no-size variant, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** When Android reports a storage failure without a size (the seal step failed), the update flow uses a second string that does not claim a free-space cause or show "0 B needed". The low-space string is unchanged.

### MC-11546 — UI copy: staticsDisclaimer drops the July 2024 date, 2026-12-13

- Tag: maintainer decision (AskUserQuestion, free-text answer). Date: 2026-12-13. Related: #1995.

**Ruling.** The maintainer believed the statistics feature is fork-only and dates from 2026 and asked that the date go if no source states it. No source does; git history adds a factual note: the `db.statics` counters and the disclaimer come from upstream (a8782dbe7, December 2024) and travel in `.bin`. The date is dropped either way. The disclaimer drops the date and says the statistics may be incomplete, in all eight languages.
