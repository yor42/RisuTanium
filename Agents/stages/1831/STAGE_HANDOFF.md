# Stage handoff: #1831 device batch 3 B1

- Completed: one docs-only PR (`claude/1831`) with `Agents/Findings-2026-12-11-device-batch3-b1.md` and `Agents/mc/1831.md` (MC-10810..10812). Refs #1831, does not close it.
- Build: origin/main `d1daf57d2`, MEASURE release plus a debug build, both gone from the repo; the debug APK is still on phone 2.
- Results: see the findings verdict table. PASS: T27 (observation), T33 (final run), S-C, S-E small golden, D2 a/d, DV-back1, D4 bm marks. NOT RUN: S-E sealed export at real size, D2 rail rows, plain-HTTP Chrome, #1718 D-2, D4 crash-record view. D1: no baseline captured (soft bar).
- Unresolved: the "cannot read the saved key" Home dialog after the legacy-flag start (likely the MC-3874 uninstall wiping the Keystore key; not investigated).
- Next: a rerun ticket after #1634 S-A/S-D and #1709 S4 land; the rerun list is in the findings. Raw evidence is in `%TEMP%\risu-devbatch3\p` only.

## Addendum 2026-12-14 (devphone1)

A rerun batch on a MEASURE build of `8ca3aeb8b` is in `Agents/Findings-2026-12-14-devphone1.md` (PR branch `claude/devphone1`, Refs #1831, #1761, #1843): #1718 D-2 residue ran; the plain-HTTP row is NOT RUN (guard refuses Wi-Fi enable); T23/T21 have soft numbers; the 25 h leg is skipped with an on-device manual clean-up pass as substitute. No device rows are owed by this stage except the plain-HTTP row.
