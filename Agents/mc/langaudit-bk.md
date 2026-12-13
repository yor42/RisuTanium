### MC-11540 — UI copy: cleanUnusedFilesRefused loses its unknown-cause list, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the langaudit-bk session). Date: 2026-12-13. Related: #1995, MC-5574 to MC-5576.

**Ruling.** `cleanUnusedFilesRefused` reads "The clean-up cannot run right now. Try again later, or reload the app first." The app knows none of the three listed causes on every path, and "Nothing was deleted" is not guaranteed on the catch path. The other clean-up strings keep their own "Nothing was deleted."

### MC-11541 — UI copy: store2ImportAbandoned drops the free-space hint, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** The abandoned-import message ends "Try again." The app does not know the cause (a server write error, a lost marker or a device problem), so it names none. Unchanged-data wording stays.

### MC-11542 — UI copy: store2Boot.blockedInstall states an unconfirmed result, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** `store2Boot.blockedInstall` reads "Setting up the new storage was not confirmed as finished. Nothing was deleted. RisuTanium decides what to do the next time it starts." One of its four reasons is an unknown result, so the shared text may not say the install did not finish.

### MC-11543 — UI copy: iris.proposalFailed drops the History cause, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: MC-6968, #1995.

**Ruling.** `iris.proposalFailed` reads "Not applied. Nothing was changed." The first sentence named Studio History as the cause, which is wrong for validation and target failures. The "Nothing was changed" half stays (MC-6968).

### MC-11544 — UI copy: charMetaUnreadable gets a separate bulk-duplicate key, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** Keep `charMetaUnreadable` for single-item edits. Bulk duplicate gets its own notice because the clones exist and only their memos and thumbnails were not copied; "Nothing was changed" contradicts the success line there. Plugin import is reviewed with the same split.

### MC-11545 — UI copy: updateErrorStorage gets a no-size variant, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** When Android reports a storage failure without a size (the seal step failed), the update flow uses a second string that does not claim a free-space cause or show "0 B needed". The low-space string is unchanged.

### MC-11546 — UI copy: staticsDisclaimer drops the July 2024 date, 2026-12-13

- Tag: maintainer decision (AskUserQuestion, free-text answer). Date: 2026-12-13. Related: #1995.

**Ruling.** The statistics feature is fork-only and dates from 2026, so no source supports "July 2024". The disclaimer drops the date and says the statistics may be incomplete, in all eight languages.
