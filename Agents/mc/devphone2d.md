### MC-11910 — devphone2d: hidden streamed reply is applied with Reply notifications OFF; #2040 window-2 symptom not reproduced, 2026-12-14

- Tag: session finding and decision, no maintainer question. Date: 2026-12-14. Related: #2040, #1867, MC-11850, `Agents/Findings-2026-12-14-devphone2d.md`, `Agents/Findings-2026-12-14-devphone2.md` P2.

**Decision.** 20 of 20 valid reps (10 OFF, 10 ON; HOME and screen off) applied the hidden reply before the return and logged the page's `savePending` while hidden; the keep-alive foreground service ran in every rep, OFF included, and only the native notice depends on the setting. Window 2's single non-applied OFF rep is not reproduced and is recorded as unexplained (hypothesis, not shown: a marker-count artifact; counter-points in the findings: window 2's count was 4 against the 7 to 8 where the fall is seen, and its notification counts fell too). The #1867 known limit stands as stated; it is not shown to depend on the notifications setting. Longer hides, deep Doze, battery saver, restricted standby bucket and renderer freeze are untested.

### MC-11911 — devphone2d: window reuses the window-2 APK; the lease controller's first grant (phone 1) was released unused; the maintainer chose to wait for phone 2, 2026-12-14

- Tag: maintainer decision (AskUserQuestion, "Wait for phone 2"), build choice. Date: 2026-12-14. Related: MC-11850, #2046, #2050.

**Decision.** `git diff 8ca3aeb8b origin/main` was empty for the Android native, `src/ts/android`, `src/ts/nativeReply` and hidden-reply save files, so the pinned window-2 APK (`f732a2cb...`) was reused with no build slot. The controller granted phone 1 (netscan's phone) first; it was released unused, and after the maintainer's answer a background poller took phone 2 only when `restorepmclear` released it clean. Lease `dp2d-n9b` held phone 2 across four dispatches and ended with `workflow-device-reset.mjs end` (baseline equal, released clean).

### MC-11912 — devphone2d: the DOM marker count is not an applied signal; later hidden-reply rows read logcat and the screenshot, 2026-12-14

- Tag: session decision (method). Date: 2026-12-14. Related: MC-11910, #2040.

**Decision.** Counting `[mock-reply]` in the chat text fell back by one after the return in 12 of 20 reps and showed a delta of 0 in one rep whose reply was on screen. A hidden-reply row uses the `KeepAliveService` `Page notice savePending` line (device logcat), the CDP answer and a read screenshot after the return as the applied signals, and keeps the marker count only as a hint.
