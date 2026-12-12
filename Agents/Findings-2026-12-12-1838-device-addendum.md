# #1838 addendum: DV-1838-1 and DV-1838-2 on a Note 9 (2026-12-12)

Addendum to `Findings-2026-12-12-1838-scroll-jumps.md` (PR #1882). Raw frames and events: `%TEMP%\risu-1838\runA\` (`a1-n600-t1..t3`, `a2-trial1..2`, `result.md`, screenshots); not committed (about 0.7 MB of JSON). Sampler and driver: `Agents/Tools/chatshell-cdp/scroll-sampler-1838/`.

## Setup (VERIFIED from the run files)

- Build: release APK of origin/main `d5d523069` (contains #1874), `build-apk.ps1 -Kind release`, unsigned SHA-256 `EDE755BD64D0B3E1EA1B777D52638B7F900F3E7860D9B43184617C803DF28C27`, source tree clean (`git diff --ignore-cr-at-eol` empty), test-signed by `sign-install.ps1`; device `base.apk` SHA-256 `81b08cace5648041694a7215cc44e0e74924b10915cc199bb8ff0021411b62df` (`apk-readback match=yes`). No source change and no measure build: the sampler is injected over CDP, so the artifact is the plain release build.
- Phone: Note 9 phone 1 (`29f3cde9193f7ece`) under lease `r1838-n9`, Wi-Fi off before and after, battery at most 29.7 C, start and end census equal, lease released clean. Fixture `c1838-scene.bin` (`make-chat-scene-fixture.mjs`, synthetic), chat "C664 N600" (600 heavy and light messages). The chat shell was enabled through `localStorage` `risuChatShell.enabled=1` (the app's own preview switch key); without it the page renders the legacy DOM and has no `chat-message-list`.
- Method limits: CDP `Input.dispatchTouchEvent` (page pointer logic, not an OS finger). The driver's nominal 300, 400 and 3000 px/s gestures ran in 38 s, 39 s and 3.5 to 4.6 s of wall time (each CDP round trip is slow), about 95 px/s, 95 px/s and 800 to 1000 px/s derived from the nominal distances. The gestures moved the content by about 11.4 kpx per trial (summed non-event `scrollTop` change); the net `scrollTop` fell from 9086 to a minimum of about 4530 because the +9 kpx of height events were compensated into it. No older-page load was triggered: the mounted container count stayed 31 and the topmost visible row index went from 598 to 584 (the oldest mounted row index was not recorded). Per-frame sampling by `requestAnimationFrame` with frame gaps up to 137 ms (about 40 gaps over 50 ms per scroll trial), not the 3 to 50 ms CDP round-trip sampling of 2026-12-07.

## Observations (VERIFIED by the doc-verifier's recomputation from the frame and event files)

Fresh open (N600 trials 1 to 3, plus one N300 trial; the sampler armed before the list existed):
- t = 0.4 to 0.6 ms: one script write `scrollTop = 6341` or `7771` from `ShellMessageList` (initial position).
- A second script write, `scrollTop = 9086` (the maximum), from `bottomAnchor` (the ResizeObserver path), at 47 to 222 ms.
- One frame in each trial where `scrollHeight` goes 8544 to 9775 (+1231; N300 8564 to 9775, +1211), the summed container heights 8451.6 to 9682.9, and `scrollTop` grows by 1259 to 1285 px. The frame is at 77 to 278 ms. Mounted containers stay 31 and the topmost visible row keeps its index (598; N300 298); its offset moves by -53 px (N600 trial 1 and N300) or -28 px (N600 trials 2 and 3). Nothing else moves in the 10 s of idle after.
- `contentvisibilityautostatechange` batch at 70 to 228 ms: row 596 rendered (N300: 296) and the 27 rows 595 to 569 skipped (N300 295 to 269). The batch comes before the height frame in trials 2 and 3 and after it in trial 1 and N300, so the order of the height change and the skip batch is not established.

Slow upward scroll (2 trials):
- Only those two writes occur in the whole trial: no script write during any later event, and no `scrollIntoView`, `scrollTo` or `scrollBy` on the scroller at any time.
- Fourteen large events per trial after open, alternating: seven of +1231, +1231, +1211, +1231, +1252, +1231, +1252 px (both trials) and seven of -122 or -123 px (t about 19.2, 36.6, 52.1, 65.1, 78.1, 83.7 and 86.0 s in trial 1). Each is one frame with the mounted count unchanged, and `scrollTop` changes by the same amount (dT within 0.7 px of dH). Each coincides, within 6 ms, with one row going from skipped to rendered: the even rows 594, 592, 590, 588, 586, 584, 582 with the +1231 type, the odd rows 595, 593, 591, 589, 587, 585, 583 with the -123 type (for example `595R` at 19.19 s with the -123 event at 19.20 s; `594R` at 20.68 s with the +1231 event at 20.68 s).
- The anchor row's offset changes by at most 0.3 px at 19 of the 20 later events counted by the verifier, and by 47.8 px at one frame of trial 2 (t = 84072.6 ms, dH -123); that frame also holds a 48 px finger-gesture step (the surrounding frames show the same 48 px steps), so it is the gesture and not a displacement.

## Reading (INFERENCE where marked)

1. **The jumps are the content-visibility estimate being replaced (confirmed in kind).** A row going from its `contain-intrinsic-size: auto 240px` estimate to its rendered height changes `scrollHeight` by (real - 240). With the fixture's alternating heavy and light rows this gives about +1231 for one heavy row (INFERENCE: rendered height about 1450 to 1490 px, assuming one row changed and it had no remembered size; no row height was read) and about -123 for one light row (about 117 px). The 41 px spread between +1211 and +1252 is not explained. The fresh-open +1231 is consistent with row 596 rendering in the same batch; the 27 skipped rows contribute no measurable growth, because in the scroll phase rows flipping to skipped change nothing (`auto` keeps the last rendered size). Which of the open flips caused the +1231 cannot be split by row from the summed heights.
2. **The 1440 to 1460 px of 2026-12-07 is consistent with one heavy row** (about 240 + 1200 to 1250) and the earlier "6 x 240" arithmetic in the first findings is withdrawn as the more likely reading; the fixture and the sampling method of 2026-12-07 differ, so the identification is not demonstrated.
3. **No pull-back in these paths.** In the scroll phase the browser's scroll anchoring alone holds the anchor row, in both directions (growth and shrink): no script write, dT equals dH, anchor offset unchanged. On open, `bottomAnchor` writes the new bottom (`following` is true there). Whether that write is what absorbs the +1231 cannot be ordered from the frames (the write precedes the height frame in all four open trials and may respond to a layout the sampler had not yet shown), and the anchor row still ends at most 53 px from where it was. The reader-visible displacement seen is at most 53 px (open) and about 0.3 px (scroll), not 770 to 1050 px.
4. **The 2026-12-07 displacement is not reproduced.** Not run: setting `scrollTop` by script on a freshly opened chat (the 2026-12-07 trials did, "not held"), a real OS finger, a chat whose newest rows are not at the bottom when it opens, an older-page load in the same frame as a flip. Any of those could still produce larger anchor moves.
5. **What is still real:** `scrollHeight` is volatile by about 1.2 kpx per heavy row while reading older rows (scroll bar and scrubber position estimates shift), and the 240 px estimate is far from a heavy row's rendered height. No correctness symptom was seen from it.

## Recommended tier and decision

- Mechanism: confirmed in kind (estimate replacement; native anchoring holds the anchor in scroll; the open case is held by the final bottom position); not a critical contract.
- Fix tier: **none required for correctness on the tested paths.** Option B (a closer estimate token, Tier 1, no behaviour change) only calms scrollbar volatility. Options A and C (Tier 2) are not justified by these observations and should wait for a failing reproducer.
- Suggested disposition for the maintainer: close #1838 as explained and not reproduced, or keep it open for one more device row (DV-1838-3: script `scrollTop` set on a freshly opened chat, and an OS-finger slow scroll by the maintainer) before deciding on B.

## Leftovers

- DV-1838-3 (not run): repeat with the 2026-12-07 method (`cdp1838.mjs settop` on a fresh open) and, if the maintainer wants it, a real finger.
- `checkVisibility({contentVisibilityAuto:true})` never reported a skipped row while the events showed 27 skipped; the `cvSkipped` frame column is unreliable (noted in the tool README).
