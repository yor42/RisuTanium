# Stage handoff, #2718 (guard `pick --name` exit 4 on the Open picker list)

Branch `claude/pickname` off `origin/main` 3da5aff8c. Tier 1 (one function in a test-covered dev tool, no product or storage contract).

**Cause.** The Note 9 Open-document picker's uiautomator dump lists `com.android.documentsui:id/container_save` with bounds `[0,0][0,0]` (measured through the guard on phone 1, scratch dump removed; probe output: `pb` status 1, `pc` status 0 with one `[0,0][0,0]` line, `pp` status 1). `pnrRects` in `Agents/Tools/device-guard/adbg.mjs` required every protected rect to have positive area and returned null otherwise, so `pick --name` exited 4 "protected-node answer malformed". Ruled out: dump size or truncation (dump 48 KB, device command and rm ok), characters in row text (the PNR patterns never read row text), encoding, the other large files. The finding's `pick --id android:id/button1` success was the save sheet, whose `container_save` has real bounds.

**Fix.** `pnrRects` drops empty rects (`l == r` or `t == b`, not inverted) and keeps the rest; inverted rects, bad status and more than 64 real rects stay null. The gesture-time `wellFormed` check on stored rects is unchanged (stored rects are always positive). No PICK-LOCK, overlap or `pick --id` zero-area-target logic touched (ID-13 still holds).

**Tests.** `test/pick-saf-folder.test.ps1` N15 to N17 (synthetic dumps; red before the fix: N15 and N17 failed with rc 4, N16 passes both sides as the limit guard). Live: same Open-picker screen, `pick --name` exit 4 on the unfixed guard, no exit 4 on the fixed one (no-match for an absent name, scratch log and state only). Full command: `pwsh -NoProfile -File Agents/Tools/device-guard/test/pick-saf-folder.test.ps1 -GuardPath <adbg.mjs>`.

**Device.** Phone 1 leased (request pickname-2718), Back pressed, picker closed, no files left on the phone. Released without `--clean`, so the next grant carries `resetRequired`.

**Next.** Owed device rows (DV1/DV2 native legs of #2595/#2597, DV3/DV4 of #2545) can resume once this merges; their sessions pick up the guard from main.
