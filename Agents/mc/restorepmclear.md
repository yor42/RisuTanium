### MC-11870 — restorepmclear: the "not a backup" alert after pm clear was a 0-byte File from the WebView, not a bad file, 2026-12-14

- Tag: session finding from one device run, no maintainer question yet. Date: 2026-12-14. Related: #2050, `Agents/Findings-2026-12-14-restore-after-pm-clear.md`, `Agents/Findings-2026-12-14-devphone2c.md` P8.

**Decision.** `backupFileNotRecognized` is shown for any picked File of size 0 because `backupKindOf` tests `size < 8`. In the failing order the page's File had size 0 while the device file was intact; retries a few minutes later and after a force-stop worked. The cause of the stat failure is not established; the route is a CDP path pick, not the system picker.

### MC-11871 — restorepmclear: one lease, one dispatch, phone 2; phone 1 granted first and released unused, 2026-12-14

- Tag: session decision (procedure). Date: 2026-12-14. Related: MC-3773, MC-5413.

**Decision.** `lease-acquire` granted phone 1; a second request took phone 2 and the first was released without use (phone 1 now owes a reset to its next holder). The run used `measure-signed.apk` as installed, no reinstall. The first `finish` of dispatch `rpc-run1` omitted `--status` and recorded `failed`.

### MC-11872 — restorepmclear: proposed Tier 1 fix is a distinct zero-size message; wording is the maintainer's, 2026-12-14

- Tag: proposal pending maintainer decision (UI copy, `ui-copy`). Date: 2026-12-14. Related: #2050, MC-058.

**Decision.** Pending: add a message for a zero-size picked file in the three router entries (non-English locales by the translator), and whether to run a timing experiment. See the findings, "Maintainer decisions".

### MC-11873 — restorepmclear: the maintainer chose a zero-size message ticket and closing #2050 as a test-route artifact, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, two questions). Date: 2026-12-14. Related: #2050, MC-11872.

**Decision.** Yes to filing a Tier 1 ticket for a distinct zero-size pick message (wording is the maintainer's, `ui-copy`); no further device run, #2050 closes as a test-route artifact with the findings as its record (lane A closes it; the PR carries only "Refs").
