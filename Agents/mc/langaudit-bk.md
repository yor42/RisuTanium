### MC-11540 — UI copy: cleanUnusedFilesRefused loses its unknown-cause list, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the langaudit-bk session). Date: 2026-12-13. Related: #1995, MC-5574 to MC-5576.

**Ruling.** `cleanUnusedFilesRefused` reads "The clean-up cannot run right now. Try again later, or reload the app first." The app knows none of the three listed causes on every path, and "Nothing was deleted" is not guaranteed on the catch path. The other clean-up strings keep their own "Nothing was deleted."

### MC-11541 — UI copy: store2ImportAbandoned drops the free-space hint, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** The abandoned-import message ends "Try again." The app does not know the cause (a server write error, a lost marker or a device problem), so it names none. Unchanged-data wording stays.

### MC-11542 — UI copy: store2Boot.blockedInstall states an unconfirmed result, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1995.

**Ruling.** `store2Boot.blockedInstall` reads "Setting up the new storage was not confirmed as finished. Nothing was deleted. RisuTanium decides what to do the next time it starts." One of its four reasons is an unknown result, so the shared text may not say the install did not finish.
