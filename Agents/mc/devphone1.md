### MC-11740 — devphone1: the Wi-Fi window for the plain-HTTP row could not be used, 2026-12-14

- Tag: maintainer ruling, then guard fact. Date: 2026-12-14. Related: MC-10406, MC-3773.

**Ruling.** The maintainer allowed a Wi-Fi window on phone 1 for the #1798 plain-HTTP row (asked with AskUserQuestion, this run only). The guard refuses `shell svc wifi enable` (exit 89, DZ-8), so the row stayed NOT RUN; no workaround was tried. A later run needs a guard form for the window or a PC leg.

### MC-11741 — devphone1: the 25 h asset-sweep leg is skipped for now, 2026-12-14

- Tag: maintainer ruling. Date: 2026-12-14. Related: MC-350, MC-3774.

**Ruling.** The leg cannot run under the lease rules (the reset `pm clear` wipes the profile) and the 20k fixture has no candidates. The maintainer said to skip it for now and explore other ways to test the code path: host suites (156 tests passed), and a manual "Clean Up Unused Files" run on a real Android store over orphans from an interrupted import (7,011 deleted, library intact).

### MC-11742 — devphone1: the PR refs the three trackers and closes none, 2026-12-14

- Tag: ticket-session ruling. Date: 2026-12-14.

**Ruling.** The PR says "Refs #1831, #1761, #1843". The plain-HTTP row and the 25 h leg did not run, so none of the trackers is ready for lane A to close on this batch.
