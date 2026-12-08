### MC-9700 — #1545 device row: how the batched-put measurement was run, 2026-12-08

- Tag: process (session decisions under the standing approval for the owed row; no maintainer question asked). Date: 2026-12-08. Exact times: UNKNOWN. Sweep ref: none. Related: `MC-9470`, `MC-7895`, `MC-1666`, `MC-5413`, #1545, #1489.

**Decided.** The owed Step 1 device row ran on Note 9 phone 1 with a `-Measure -MeasureFeature` APK of `origin/main` `8ababbf11`, six imports of `m2-mix18k.bin` in the order OFF, ON, OFF, ON, OFF, ON (knob `risu-measure-store2-put-batch`, page reloaded after setting it, read back), each after `pm clear` and a thermal gate (battery at most 34.0 C, CPU zone at most 36.0 C). The numbers are reported with their spread and no verdict (MC-7895). Results: `Agents/Findings-2026-12-08-1545-device.md`.

**Why this form.** The ordering alternates the arms so a warming phone does not favour one; one device-runner per import keeps each run's context small (MC-5413).

### MC-9701 — #1545 device row: the import goes through the first-run wizard's restore, 2026-12-08

- Tag: facts (observed). Date: 2026-12-08. Exact times: UNKNOWN. Sweep ref: none. Related: `MC-9700`, #1489.

After `pm clear` the current build shows a 7-step first-run wizard; the single onboarding notice of the #1489 and #166 recipes is gone. The runs used the wizard's step 1 "백업 복원" (restore backup), which runs the Settings restore flow (`restoreFromBinFileAtFirstRun`), neither choosing a language nor skipping. The pre-commit stages of these runs therefore do not compare with #1489's. Device recipes that start from "onboarding notice OK" need this step.

### MC-9702 — #1545 device row: release absence confirmed, run deviations disclosed, 2026-12-08

- Tag: facts (observed). Date: 2026-12-08. Exact times: UNKNOWN. Sweep ref: none. Related: `MC-9700`.

A normal release build of `8ababbf11` carries none of the measure strings (Rust: `put_status`, `dirSync`, `windowsClosed`, `risu-measure-tmp`; page: `put split`, `measure_put_status`, `measure_put_reset`, `risu-measure-store2-put-batch`); the measurement build carries them. Disclosed deviations: run 1 stopped at the wizard (no import, superseded by run 1b); run 1b started its poller with `Start-Process` (against the checklist, no effect on the device); run 2's first poller died with its shell and missed ring records before the commit; run 7's fixture removal was refused by the data ceiling and retried in run 8 with the ceiling flags the brief then named.
