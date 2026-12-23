# nodes4a1 (#2605) decisions

Block MC-15520..15529, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-15520 — The runner supervisor stops when its runner is unpaired or replaced; only a waiting page is enrolled, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2605 implementation plan finding F-1. As merged, the lock holder mints a code for any request file and an enrol replaces the binding, so a supervisor that enrolled on `unpaired` would undo an unpair (`DELETE /api/schedule/runner`) within about a minute, and two supervisors would keep replacing each other. Offered "Stop with a message", "Idle until restart" and "Re-pair automatically", the maintainer chose "Stop with a message": when the runner page reports `unpaired`, the supervisor stops Chromium, prints one line and exits with code 4 (`unpaired`); pairing again needs a supervisor start. The supervisor enrols only while the page is `enrolling` (waiting for a first code). Amends plan r4 S4a-1 step 5, A1 and T4a-7.

### MC-15521 — The runner supervisor gives up after 10 restarts with no 10-minute stretch of normal running between them, 2026-12-23
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2605 implementation plan finding F-2. Plan r4's rule (over 10 restarts in 10 minutes exits 1) can never fire under its own backoff of 1, 5, 30, then 300 s, so a crash loop would retry forever. Offered "10 without a 10-min good run", "10 restarts in 1 hour" and "Never give up", the maintainer chose the first: a restart counts toward giving up until the page has stayed `running` for 10 minutes; at that point the count and the backoff start over; the 11th counted restart exits 1. Amends plan r4 S4a-1 step 7, A4 and T4a-3.
