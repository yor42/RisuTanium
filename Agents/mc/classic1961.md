# MC entries, #1961 Note 9 measure-only session, 2026-12-13 (block 11610..11619)

Source: the classic1961 ticket session (measure only, no application code). Report: `Agents/stages/1961/REPORT.md`; raw rows `Agents/stages/1961/raw/m-out.jsonl`. These are session decisions under existing rules, not new maintainer rulings.

### MC-11610 — Signer mismatch on phone 2: uninstall and install the measure build, 2026-12-13

- Tag: session decision under MC-3874. Date: 2026-12-13. Related: MC-3874, MC-1666.

**Decision.** The reset helper's `install -r` of the test-signed MEASURE APK (SHA-256 `E7BC885B...92B4D`) on phone 2 (SM-N960N) failed with `INSTALL_FAILED_UPDATE_INCOMPATIBLE`; the lease holder ran `uninstall io.github.yor42.risutanium` and installed the same APK, synthetic data only. Confidence: high (rule text in `docs/workflow/live-checks.md`, Device and PC checklist).

### MC-11611 — A second lease request was granted phone 1 and released unused; the 30-row control was not run, 2026-12-13

- Tag: session decision. Date: 2026-12-13. Related: MC-7895.

**Decision.** After the end-of-run reset released phone 2, a request for one more control run was granted phone 1 (the pool grants the first free phone; a request cannot pick one). Phone 1 belongs to another session by the ticket brief, so the lease was released without any adb call. The control (a downward pass with the 30-row window only, scenario `ctl` in `raw/m.mjs`) is therefore unmeasured and listed as a limit. Confidence: high.

### MC-11612 — Recommendation: close #1961 with findings; no Tier 2 windowing now, 2026-12-13

- Tag: session recommendation (the maintainer decides; MC-11491 asked for this input). Date: 2026-12-13. Related: MC-11491, MC-7895, #1790.

**Recommendation.** On the Note 9 the classic list's peak mounted rows are bounded by chat length, released at the bottom (after GC 70.2k to 17.5k counter nodes, no leak), do not grow across chat switches, and the stall rate (about 39 fps, 25-27 % of the pass in gaps over 50 ms) is the same at 301 and 501 mounted rows; a 200-chat character opens with 14.6k more attached nodes and about 0.08 s later first paint than a 2-chat one (uncontrolled two-character comparison, n = 3 each). A Tier 2 windowing design is not justified by these numbers. Confidence: medium (one phone, one synthetic fixture, no 30-row control).
