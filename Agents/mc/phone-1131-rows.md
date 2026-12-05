### MC-7900 — #1131 stage B prerequisite rows D1, D5, D6 map to the #1033 stage B rows and are already recorded as passed, 2026-12-05

- Tag: session ruling (not a maintainer decision), phone-1131-rows session. Date: 2026-12-05. Related: `Agents/Findings-2026-12-05-1131-stage-b-prereq-rows.md`, `Agents/Findings-2026-12-01-dq-r15-device.md`, `Agents/Findings-2026-12-02-phone-rows-1203.md`, `Agents/stages/1131/PLAN.md`.

**Ruling.** The 1131 plan's "#1033 C rows D1, D5, D6" are the #1033 stage B plan rows of those names (hand pick in listener mode, reload mid-copy, kill mid-copy), not stage C's D4/D8/D9/D10 and not #148's D1..D5. Each passed in DQ-R15 and D1 and D6 passed again on a post-#1045 build in phone rows 1203. No record names a defect in them, so none was rerun, and no APK was built or phone leased.

### MC-7901 — D5 not re-observed on a current build; judged not owed because the reattach code is unchanged, 2026-12-05

- Tag: session judgement, phone-1131-rows session. Date: 2026-12-05. Related: `MC-7900`.

**Ruling.** D5 has only the DQ-R15 observation (build `a6f0884fa`). `followNativeImport` and `nativeImportAtBoot` are unchanged between that build and origin/main `a2e08aaba` (`git diff -U0` shows no hunk in them). The maintainer may still ask for one D5 run on current main; it was not run.
