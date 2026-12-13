# Device batch devbatch-1212, round 3 (2026-12-13): at-scale .rtb/.bin rows

Session devbatch-1212, branch `claude/devbatch-1212-r3`. Records only; no application code changed. Follows [round 1](Findings-2026-12-12-devbatch-rows.md) and [round 2](Findings-2026-12-13-devbatch-round2.md).

## Setup

- Build: MEASURE APK of main `8acea431a`, sha256 `05DB88C8A88DB187655E895F01D56C7E4B415ED109BA38D195723CFA3048006A` (test-key signed; the MC-3874 uninstall on signer mismatch ran, profile wiped, synthetic only).
- Device: Note 9 phone 1 (SM-N960N, serial read back by the guard) under lease `db1212r3-n9`, ports 6270 only. Wi-Fi off at start and end of every run; package census identical at the end of every run. The Fold 7 was never touched. Lease ended clean (`released`, `needsReset false`).
- Fixtures (synthetic, regenerated on the host, hashes in `evidence-r3/manifest.json`, recipe in `fx.md`): `f2like.rtb` 250,907,524 B (500 characters, 514 assets, 220 MB inlay), `lib485.bin`, `lib505.bin`, `assets20k.bin`, `big-unit.rtb` (18,350,204 B unit entry, 20,972,060 B `side.iris` entry, 24 MiB chat text), `big-settings.rtb` (customCSS 18,350,086 B).
- Runs: C1, C2, C3, C4 (no maintainer), M1, M2 (maintainer tapped Save in the Android dialogs). Each result file is under `Agents/stages/devbatch-1212/evidence-r3/<run>/result.md`; files over 50 KB (raw logs, large screenshots, pulled exports) stay in scratch.
- Perf figures are soft (MC-7895). Correctness and data-equality rows bind.

## Verdicts

| Issue / row | Verdict | Evidence |
|---|---|---|
| #1634 S-A/S-C restore of a 250 MB `.rtb` (500 chars, 514 assets) | PASS, arms W, M, W2 | C1: each arm reached Home with 500 characters, pids unchanged, no OOM. Ring `worker=38 main=13` (W, W2) vs `worker=0 main=35 reason=disabled` (M). Memory-YES to Home 28.4 / 21.9 / 21.7 s. |
| #1634 S-A plain `.rtb` export at real size | PASS | M1: 250,907,621 B, ~37 s after the Save tap. |
| #1634 S-E sealed export and restore | PASS | M1: sealed export 250,911,628 B; wrong password rejected in ~1.3 s; right password restored 500 characters in ~21.3 s, `worker=38 main=13`; no `aead worker` note because the page has `crypto.subtle`. |
| #1634 S-D `.bin` gunzip worker, knob arms | PASS | C3: `worker=410 main=0` vs `worker=0 main=1 reason=disabled`, 485 characters either way, no CSP violation or exception. |
| #1634 S-D `save gunzip` note | NOT OBSERVED | The import flow never reached it; no row result claimed. |
| #1740 D1 re-measure (long task at `loadedStore-set`) | RAN, soft | C2: unprofiled 390/385/389 ms, profiled 442/438/442 ms (B1 baseline 443/453/450 and 532/509/512). Above the PR's ~310-370 expectation, below lane A's 418 ms for unprofiled. Top profiled self-time function `_e@index` ~58 ms (names unmapped). |
| #1740 D2 (a) first frame | PASS with caveat | C2: 14 frames, splash then full Home, none empty or partial. A ~0.7 s main-thread block held no sample, so that gap holds no frame. |
| #1740 D2 (b) rail, (c) remembered rail scroll, (d) Hybrid remembered | PASS | C2: `wm size 2220x1080` gave the rail (restored the 1080x2220 override after); rail scrollTop 1571.43 survived a cold relaunch; Hybrid mode survived a cold relaunch. |
| #1964 library sort, 505 characters | PASS | C3: 8 sorts remount 32-36 of the 32 mounted cards, not all 505; last DOM mutation 108-243 ms; list resets to top as designed. |
| #1956 windowed Additional Assets, 20,000 assets | PASS | C3: first row mounted 583 / 750 ms (old figure 12.6 s); ~1.6k nodes, max 1,965 during a full scroll; no gap over 24 px, last row `aria-posinset` 20000 reached; edit survived a character switch and a cold restart. Typing costs 314-428 ms per key (the PR names this as not addressed). |
| #276 S12 DV11 partial-copy state | PASS (observation) | C4 (debug build): killed during the asset copy in 2 of 2 attempts. Attempt 1 left 4 `risu-write-*.tmp`; after relaunch they were gone, old profile intact, second restore reached 567 assets and 500 characters. Attempt 2 listing already showed 0 tmp (copy continued during the ~0.3 s kill). |
| #276 `rtbRestoreCopiedKept` notice | NOT SEEN | Not shown in either attempt; no Home dialog or recovery text. Open question, not a failure: whether the notice only appears in a state this kill did not reach. |
| #1786 D1 worker and main export of an 18.35 MB unit entry | PASS | M2: worker ring `blocks worker=7 main=28 streams worker=2 main=0`, `written=reopened=12,862,215`, host sha256 = device sha256; main arm `worker=0 main=35 reason=disabled`, files 12,862,661-12,862,726 B. The 17.5 MiB message restored equal (length 18,350,080, sha256 `df248641...61c6`) from both arms, classify ok. |
| #1786 D1 memory/longest task | soft | Worker-arm tasks max 222-258 ms vs main-arm 664-1,091 ms. Renderer PSS peaks 400-728 MB worker vs 443-658 MB main (fresh-process arms); 4.5 s sampling, no clear memory difference. |
| #1786 D2 `side.iris` > 16 MiB | PASS export; restore partial | `s/iris/data.jsonl` 20,972,060 B, sha identical to the fixture in every export. The in-app read of the restored iris data was not possible (no UI route found), so restore equality of that entry is not shown. |
| #1786 D3 bulk chats export | PASS | `Small 1_all_chats.json` 25,173,418 B in the zip, streamed (`streams worker=1`), `written=5,006,750`. |
| #1786 D4 HOME during the stream entry | PASS | HOME sent 1.8 s after the page turned visible, back after ~12 s: ring `blocks ... reason=hidden`, `written=reopened=12,862,495`, pid unchanged, message sha equal. |
| #1786 D5 settings-only export > 16 MiB | PASS | `settings/data.jsonl` 18,370,485 B; restore merged the settings; customCSS length 18,350,086 equal after reload. |

## Not run in round 3 (still owed)

- Plain-HTTP rows (#1798, #1795 D3): need Wi-Fi on and a maintainer ruling on a LAN origin (never run so far).
- R25 (25 h asset sweep), R10 (#1718 D-2; fixtures `runaway1718.bin` / `risu1715.bin` not found), R30 (#1932), R57 (theme pack), R22/#296 DV2b notice text, DV-s5h UI-save half, #1843 B3 rows, #1810 export download, the #1812 module row.
- #1634 S-D `save gunzip` note and the #276 `rtbRestoreCopiedKept` notice (above).

## Disclosures

- M1's first attempt (S-A and S-E) ended NOT RUN-no-tap: the Save dialogs stayed open ~4 min each with nobody tapping. A retry with an explicit "holding the phone" handshake ran both rows.
- C1 renderer PSS: arm W2 1.07-1.31 GB against 0.19-0.37 GB in arm M, with no renderer figure for arm W (the sampler read the app process only until before arm M). The renderer was not restarted between arms, so the figures are not independent and I do not claim an effect. Reported as an unexplained observation for lane A.
- M2 incidents (all synthetic, none touched the other phone): `KEYCODE_BACK` from the chat view killed the app process (relaunched). The runner stopped three host PIDs (68788, 36004, 52112) by guess; none were in its `pids.txt`, probably its own short-lived processes, unverified. A mis-tap in the Characters grid grouped "Small 1" into a folder and Undo did not restore the order. The Android picker names a second save `local-20261213.rtb (1)`. One export's Back press was sent after the file had already landed.
- M2's dispatch was marked `failed` in the controller by an early `finish` call without `--status`; a second `finish --status completed` was refused (no live dispatch). The run itself completed; the result file is the record.
- C1 setup retries: one chooser attempt failed (`DOM.resolveNode`), app relaunched, superseded files kept as `superseded-a0-*`. A first display-off made CDP touch hang until one `KEYCODE_WAKEUP`.
- Every run removed its own exports and forwards by exact name; census 23 = 23 at each run end.
