### MC-11780 — devphone2b: one device window on phone 2 for the #1842 and devbatch leftovers on the reused normal APK and one MEASURE + measure-feature APK, 2026-12-14

- Tag: session decision, no maintainer question (build choice, live-checks "Builds"; batching, live-checks "Batching device work per lease"). Date: 2026-12-14. Related: MC-11750, MC-10710, MC-7895, `Agents/Findings-2026-12-14-devphone2b.md`.

**Decision.** `git diff 8ca3aeb8b origin/main` outside `Agents` and `docs` was empty, so the previous window's normal APK (unsigned `02D74A08...1E7B`, test-signed `F732A2CB...676A`) stands for origin/main `f22212f84` and was reused (readback `match=yes`). Only DV-s5h needs the bench counters, so one `-Measure -MeasureFeature` build (unsigned `425DD19B...D006`, test-signed `2A481250...D6AB`) was made under one `android-build` lease and slot A, and the plain-HTTP rows used that build's `dist` on a scratch Node server. The phone lease (one `note9` lease on phone 2) ended with `workflow-device-reset.mjs end`, baseline `equal`, released clean.

### MC-11781 — devphone2b: a plain-HTTP origin for the Note 9 comes from `adb reverse` plus a non-localhost loopback form, not from Wi-Fi, 2026-12-14

- Tag: session decision under the maintainer's 2026-12-14 ruling (plain-HTTP rows allowed from a throwaway http server on this PC, synthetic data, no external hosts); no new maintainer question. Date: 2026-12-14. Related: #1798, #1795, `docs/workflow/live-checks.md` ("Device and PC checklist"), `Agents/Tools/device-guard/README.md` (DZ-8).

**Decision.** `svc wifi enable` stays refused (DZ-8) and was never tried. The guard-compatible route is a node server bound to 127.0.0.1 on the PC, `adb reverse tcp:<own> tcp:<own>`, and a page address that is not `127.0.0.1` or `localhost`: `http://0.0.0.0:<p>/` and `http://[::ffff:127.0.0.1]:<p>/` gave `isSecureContext false` in Samsung Internet 16.2. The app ran only in Firefox on the mapped form (Samsung Internet 16.2 left the app iframe blank, Firefox refused `0.0.0.0`). The throwaway server bound loopback only; the LAN address and port were therefore never used, and the maintainer is told so in the findings. A same-origin wrapper page in scratch (not in the repository) set the measure key and fed fixtures to the file input instead of the system picker.

### MC-11782 — devphone2b: the parked-reply "Save as .txt", the export downloads and the notification text were read through guard forms, 2026-12-14

- Tag: session decision. Date: 2026-12-14. Related: #289, #1810, #296, `docs/workflow/live-checks.md` (SAF save sheet).

**Decision.** The Android Save sheet was driven with `adbg pick --id android:id/button1` plus `tap` (no maintainer tap) and the saved files were checked by `ls`, `pull` and a byte compare; the notification text was read with `cmd statusbar expand-notifications`, a screenshot and `collapse`, and with `dumpsys notification --noredact` filtered host-side to our package (never stored raw); no uiautomator with the shade open. These forms were not in the brief template; each was accepted by the guard and is logged.

### MC-11783 — devphone2b: the PR says Refs, not Closes; the phone-1 lease slip is disclosed, 2026-12-14

- Tag: session decision. Date: 2026-12-14. Related: `Agents/Findings-2026-12-14-devphone2b.md`, MC-11752.

**Decision.** #1842 keeps open rows (D6 closure decision, #289 DV6, #296 DV5a/b/c, DV6, DV7), so the PR carries no closing keyword. My first `note9` request was granted phone 1, which belongs to another session; I took a second lease (phone 2) and released the phone-1 request without `--clean`, which left phone 1 marked `needsReset`. Nothing was sent to phone 1. Lane A is told in the handback message.
