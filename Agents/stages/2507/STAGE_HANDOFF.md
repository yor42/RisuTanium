# STAGE_HANDOFF: #2507 F5 (native `.rtb` restore: device rows)

Last stage of the F series (F1 #2525, F2 #2529, F3 #2558, F4 #2594). Base `8fe47ab8f`. Docs and one fixture tool only; no application code. Refs #2396, #2111, #2462, #2150, #2595 (E1 depends on the P7 numbers).

## What F5 delivered

- `Agents/Findings-2026-12-22-native-restore-f5-rows.md`: verdict per row with evidence; raw per-run result files in `Agents/stages/nativerestore5/`.
- `Agents/Tools/save-gen/sealRtbFixture.harness.ts`: seals an existing plain `.rtb` with the real v1 writer for device rows; writes a needles sidecar (synthetic keys) for log greps.
- No MC entries (nothing ruled; no product decision taken).

## Result in one paragraph

On a Note 9, the F build's native restore keeps copying with the app hidden over 70 s and the screen off over 60 s, plain and sealed; the restore line, the `nativeImport` wake lock and the percent behave as F2 claims; sealed 2 GB restores at about 96 % of the plain rate (release, one run each); no key or password hex/base64 reaches logcat or the notification. A page reload mid copy leaves the copy running, shows the reattach card and ends with "restore interrupted, restore the same file again". After a kill the app shows no trace, 97,215 orphan assets remain, and a rerun re-plans by diff and copies only the rest.

## Owed (not run)

F3 Settings-picker route; a real >2 h restore (simulated by shortened caps) and the Android 15 `dataSync` cap; F3-a driver line (the WebView's invoke cannot be wrapped); refused-unseal log row; plain-restore RSS; D12 cold `.rtb` counts.

## Next

Nothing in F is left to build. #2595 (E1) can read the P7 section. Start no stage without asking the maintainer (MC-3621, MC-3622).
