# MC entries, owed Note 9 rows batch, 2026-12-08 (block 9130..9139)

### MC-9130 — #1234: S12-B passed on phone 2, 2026-12-08

Release NORMAL build of origin/main `8288ec0e6` (contains PR B #1331), N = 5 once (MC-7671), 112 plain cards, 411 px. Largest rAF gap 74.3 / 76.7 / 94.9 / 92.2 / 76.7 ms, second 72.0 / 76.5 / 74.6 / 81.9 / 69.3 ms, wave-phase maximum 53.0 ms, no gap over 100 ms. Rule R (MC-7590) holds with zero body/colour misses. Collapse all gaps (record only) 122.7-151.1 ms. S12-B itself passed; the stage row's 411 px label no-wrap leg has no recorded verdict, so lane A decides whether to close #1234 by hand. Confidence: high for the numbers, medium that one phone and one thermal state generalise. Details: `Agents/Findings-2026-12-08-owed-rows.md`.

### MC-9131 — #1389: rows 2 and 3 observed on device, rows 1 and 4 still owed, 2026-12-08

The custom-URL model shows `loreStatusCustomModel` and the hosted model without a key shows `loreStatusNoKey`, in classic and Studio lore settings; the WebView-level network capture over one send each shows no embeddings, own-port or external request. The capture has no positive control and cannot see native or `ipc.localhost` fetches, so the "no request" leg is INCONCLUSIVE and the code gates remain the evidence for it. Row 1 (hosted key, provider network) was NOT RUN: it needs a real key and Wi-Fi, outside the playground rules. Row 4 is PC-only. Confidence: high for the status lines, none for the absence of requests from this capture.

### MC-9132 — #1480: Update all / Undo all windows after #1495 on phone 2, 2026-12-08

Longest-task medians over 5 runs: Update all 148.5 ms (baseline 190.4), Undo all 163.5 ms (baseline 197.3); one of five Update all windows (r1) held two tasks over 200 ms (244.4 and 282.5 ms, both RunMicrotasks) against three windows over 200 ms in the baseline. Different phone from the baseline; not a like-for-like pair. Confidence: medium.

### MC-9133 — #1484: leftover rows ran, 2026-12-08

With a synthetic plugin registering a display handler, line height rebuilt rows in 6 of 6 visits and zoom stayed live in 6 of 6; after disabling the plugin, line height was live again in 6 of 6. `reasoningEffort` (control rendered after selecting OpenAI > GPT 5.2) did not rebuild rows in 12 of 12 visits. Confidence: high (element-identity tags, as in MC-8913).

### MC-9134 — #1523: windowed lorebook opens fast; reorder leaves an empty list under CDP touch, 2026-12-08

3,000 entries on phone 2: 37 rows mounted, first row painted 78-101 ms, heap after GC +1.5 to +1.7 MB per open. After a CDP-touch drag-drop (4 of 4 drops: 3 in d5, 1 in d7) the list showed zero rows and one 144,000 px spacer, with the data order correct and rows restored by reopening the panel; rAF fires and the scroller is the wheel-targeted element. A real-touch gesture started no drag, so the real-finger case is unobserved. Source trace is UNCERTAIN (three candidates). Unexplained failure under synthetic touch, not shown to be a real-finger defect nor a CDP artifact; needs the maintainer's finger or a ticket; not a closure of #1523's owed row. Confidence: high for the observation, low for the cause.

### MC-9135 — #1531 and #1535: phone send rows, and the build-kind confound, 2026-12-08

Phone 2, release build: E3000 A100 2,065 ms (baseline 17,777), E1000 A20 median 801 ms (baseline 2,705), Long5000 mem median 3,208 ms (baseline 6,369), Long5000 nomem 506 ms (baseline 982). Controls ran about 2x faster than their phone-1 debug MEASURE baselines, so only ratios to same-run controls support a claim: #1535 is indicated (A20 n=3 4.6x to 3.0x, A100 n=1 21x to 5.2x of the A0 controls), while #1531 shows no visible effect on the phone (mem/nomem ratio 6.5x then, 6.3x now; PC 6.3x to 2.2x) with build and phone confounded. Confidence: low to medium for #1535, low for any #1531 phone claim.

### MC-9136 — #1471: optional phone row not run, 2026-12-08

Needs a `-Measure` build and a pre-#1487 base for a phone before/after; perf bars are soft (MC-7895); PC numbers in PR #1487 stand. Confidence: high that it was not run.

### MC-9137 — Process: the lease and build facts of this batch, 2026-12-08

The build slot needs a held `android-build` lease, free RAM of at least 14 GB and a heavy-job slot; the release build took about 6 minutes after waiting for free RAM. A registration JSON must not live in `.claude/scratch/dispatches` (that folder is the receipt directory and makes the id "already used"). The dispatch timeout cap is 30 minutes. Acquiring a lease prefers the clean phone: to reset the flagged phone, hold the clean one with a second request first. Phone 2 was `needsReset` after a redundant grant was released without the helper `end`; always run the helper `end` on every grant. Confidence: medium (from the orchestrator's own run output, not runner files).
