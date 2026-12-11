### MC-10600 — device batch 2 (2026-12-11): the CDP file chooser may answer the synthetic imports of this batch, 2026-12-11

- Tag: maintainer device decision (AskUserQuestion in the devbatch-1211 session; answer "Yes, all synthetic picks (Recommended)"). Date: 2026-12-11. Related: MC-10450, MC-10452, MC-10320, MC-2776.

**Ruling.** Asked: may the page's file chooser be answered over CDP with synthetic host files (heavy-chat .bin, runaway-card .bin, 50x20 plugin .bin, the synthetic library .bin, and later the .rtb the export wrote) on Note 9 phone 2, with no native picker tap and no adb input to any system dialog? Answer: yes, for this batch run only. Not a standing policy.

### MC-10601 — device batch 2 (2026-12-11): the .rtb export rows may pause for the maintainer to tap Save, 2026-12-11

- Tag: maintainer device decision (AskUserQuestion, answer "Ask me to tap Save mid-run (Recommended)"). Date: 2026-12-11. Related: MC-10451, MC-10600.

**Ruling.** If the S-C .rtb export ends in the Android save dialog, the session pauses and the maintainer taps Save by hand on phone 2; no `adb input` to the dialog. This batch only.

### MC-10602 — device batch 2 (2026-12-11): one MEASURE build; the S-C before/after uses the stored knob, not a baseline build, 2026-12-11

- Tag: session decision, no maintainer question (build choice, live-checks "Builds"). Date: 2026-12-11. Related: `Agents/stages/1634/STAGE_SC_HANDOFF.md`.

**Decision.** One MEASURE release APK of origin/main `09c0e6e0f` (contains #1782, #1783, #1784, #1785, #1787) serves every row. The S-C comparison uses the build's own `risu-measure-rtb-block=main` knob (every block on the main thread, the pre-S-C behaviour of deflate and inflate) instead of a second build of `7e0535e23`; other S-C changes are not part of that comparison. The library is the 965-character synthetic shelf (about 45 MB), not the 485-character 1.27 GiB mix: the mix would not pass the CDP in-page File route on the phone in reasonable time, and the shelf has an S-B baseline from the same family.
