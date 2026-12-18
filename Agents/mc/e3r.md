# MC entries for the e3r session (#2111 E3 50k Fold 7 findings and 450k scratch fixture; block 13070-13079)

### MC-13070 — e3r: maintainer facts about the E3 run, 2026-12-18

- Tag: maintainer fact (answer to AskUserQuestion, relayed in the session brief; not checked). Date: 2026-12-18. Related: #2111, `Agents/Findings-2026-12-18-2111-e3-50k-fold7.md` section 1.

The E3 fixture was copied to the Fold 7 with `adb push` and then chosen through the system picker (`content://` route), not a path `File`. The maintainer's first slow import was on the earlier non-measure app and was not logged, so whether it was a flake is unproven.

### MC-13071 — e3r: reading of the E3 50k result against PLAN.md 2.4, 2026-12-18

- Tag: session disposition, not a maintainer ruling. Date: 2026-12-18. Related: MC-13070, `Agents/stages/2111/PLAN.md` H1-H7 and 2.4.

Measured 37.7 s for 50,000 entries (1,326 files/s), source read 0.134 ms per slice, `flightWait` 0, rate flat over 10 windows. H1's per-slice constant (37 to 41 ms) is not supported at 50k on this phone and route; the 2.4 branch "at or below the Note 9's" applies (H1 does not explain the Fold 7 at 50k). Count dependence at 451k, offset dependence, thermal state, real-library content and the unlogged first run are untested. #2111 stays open.

### MC-13072 — e3r: 450k scratch fixture generated, 2026-12-18

- Tag: session disposition. Date: 2026-12-18. Related: MC-13071, `E3-RUNBOOK.md` section 7.

`assets-450000-45568-136704-s1337.rtb` was generated with the repo harness (same parameters as the 50k fixture, RTB_ASSETS=450000, seed 1337) under `%TEMP%\risu-b715\e3kit\fixture450`; path, size and hash are in the findings section 7. It is scratch, never committed, not copied anywhere; the maintainer pushes it to the phone.
