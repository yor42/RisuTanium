### MC-10450 — device batch 2026-12-11: the #1677 T6c ZIP import may use the CDP file-chooser intercept for this run only, 2026-12-11

- Tag: maintainer device decision (AskUserQuestion in the device-batch session; answer "Yes, CDP chooser (Recommended)"). Date: 2026-12-11. Related: MC-10320, MC-2776, `docs/workflow/live-checks.md` (Device-session rules, MC-5413).

**Ruling.** Asked: may the 200-file ZIP be fed to the app's file input over the CDP file-chooser intercept on a Note 9 (synthetic data), as MC-10320 did for #1715? Option text chosen: "Ruling for this run only: the page's file chooser is answered over CDP with the synthetic ZIP; no native picker tap." Applies to this batch run only and to the T6c ZIP import row. It is not a standing policy and not a ruling for any other picker.

### MC-10451 — device batch 2026-12-11: export rows that end in the Android save dialog ask the maintainer to tap Save mid-run, 2026-12-11

- Tag: maintainer device decision (AskUserQuestion in the device-batch session; answer "Ask me to tap Save mid-run"). Date: 2026-12-11. Related: MC-10450, MC-5413.

**Ruling.** The #1672 T4-D1 bulk export and the #1677 Export ZIP end in the Android system save dialog, which the guard and the CDP chooser cannot answer. For this batch the session starts the export, pauses and asks the maintainer to tap Save on the phone while the lease is held. The row stays maintainer-assisted: no `adb input` to the dialog.

### MC-10452 — device batch 2026-12-11: the CDP file-chooser ruling extends to the synthetic fixture restores and the #1703 thumbnail pick, 2026-12-11

- Tag: maintainer device decision (AskUserQuestion in the device-batch session; answer "Yes, all synthetic picks (Recommended)"). Date: 2026-12-11. Related: MC-10450, MC-10320.

**Ruling.** Asked: may the same CDP file-chooser intercept (synthetic files only, Note 9 playground phones, this batch run only) answer the Restore a backup picks of the three synthetic `.bin` fixtures and the 20 MB library-thumbnail pick? Option text chosen: "Extends MC-10450 to the fixture restores and the thumbnail pick; still no adb input to any native picker." Still this batch only; the Android save dialog stays the maintainer's by hand (MC-10451).

### MC-10453 — device batch 2026-12-11: two builds, one MEASURE release and one debug, instead of per-row builds, 2026-12-11

- Tag: session decision, no maintainer question (build choice under live-checks "Builds"). Date: 2026-12-11. Related: `docs/workflow/live-checks.md` (Builds, Batching device work per lease).

**Decision.** All rows except the #1720 rows ran on one MEASURE release APK (origin/main `7e0535e23`, `VITE_RISU_MEASURE=1`, test-signed; the rows read marks only where the row names them, and #282 showed MEASURE and NORMAL starts agree within the spread). The #1720 rows need `run-as`, so they ran on one debug APK of the same revision. No NORMAL release build was made: the #1733 A6 start comparison is MEASURE against the MEASURE baseline of #1734.
