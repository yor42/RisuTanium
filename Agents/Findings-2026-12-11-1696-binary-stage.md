# #1696 binary WebMessage stage path: device measurements against D3, 2026-12-11

Ticket: yor42/RisuTanium #1696 (spike; the path ships dark, MC-10151). The D3 go/no-go is the maintainer's; this file reports numbers and the plan's own reading rules, not a decision (MC-10153).

## Setup

| Item | Value |
|---|---|
| Code | branch `claude/1696` at f3887bc14 (base cf770b97f), built in a detached checkout of f3887bc14 (`build.log`; `sign-install` records the checkout it runs from, not the APK source); `src-tauri/Cargo.lock` sha256 `2739691756694A9C5EF9E8C05B841508C0BC6E0512F6A8EE58C35C577BC754E6` |
| Measure APK | `build-apk.ps1 -Kind release -Measure -MeasureFeature`, unsigned sha256 `9165B3326359B5F15862A159FF6373435BFC1ECA6737846B65FFF72008EE7C69`, re-signed with the persistent test key by `sign-install.ps1`. Not a release build. |
| Non-measure APK | `build-apk.ps1 -Kind release`, unsigned sha256 `7311B63D0CD3B96BF5B301BCE22DF2724D612F6CCD01A9CDB04A37C4674DE819`; used for N1 only |
| Device | Note 9 phone 1 (SM-N960N), one lease (r1696-n9b) for every row below; Wi-Fi off throughout; battery 27.7 to 30.7 C over 126 readings, no cooling wait |
| Data | synthetic seeded bytes; host-computed SHA-256 for every read-back |
| Scripts and raw output | `%TEMP%\risu-b715\r1696\device\scripts\` and `run1`, `run2b`, `run3`, `run4`, `run5` beside it (local evidence, not in the repository) |

Arms: A = base64 `write_chunk`, encode inside the timed window; A2 = base64 pre-encoded; B1 = binary 8 MiB frames depth 1; B2 = binary 8 MiB frames depth 2; B1x4 = binary 4 MiB frames depth 1. Rate = bytes / (start before the first encode or frame build, to the last commit answer). Medians of the non-warm-up samples.

## N1: the release-shaped APK stays inert (run1)

The non-measure APK received binary frames on the host listener: same process before and after, zero acknowledgements, the vault answered afterwards, and one "stage unavailable" log line. The release-absence scan of the non-measure build found none of the measure markers (`absence2-*.txt`; the `measure_stage_status` marker became visible only after f3887bc14, see MC-10158).

## Safety rows (run2b, run3), binding

V0 = 16 MiB written through the existing `write_chunk`; V1 = 256 MiB written as 32 staged 8 MiB chunks. A kill is `am force-stop`; its median latency to CDP disconnect was 259 ms (run1 preflight; 243.7 ms in the run2b R-S1 attempt 1 verdict), longer than a commit (about 35 to 110 ms for a non-last commit, about 180 to 195 ms for the last one).

| Row | Point | Wanted | Hits / attempts | Read-back | Result |
|---|---|---|---|---|---|
| R-S6 | stage 8 MiB, abort, no kill | 2 | 2 / 2 | stage 1 entry 8388608 bytes, then 0 | pass |
| R-S1 | kill after ack 2, before commit 2 | 3 | 3 / 3 | V0 exact, stage 0 | pass |
| R-S3 | kill after commit N answered | 3 | 3 / 3 | V1 exact | pass |
| R-S2-last | kill after commit N sent | 3 | 3 / 4 (1 miss) | hits V1, V0, V0, each exact; the miss read V1 | pass |
| R-S4 | reload at ready 2 | 3 | 3 / 3 | V0 exact, stage 0 | pass |
| R-S5 | reload after commit N sent | 3 | 3 / 3 | V1 exact | pass |
| R-S2-non-last (diagnostic) | kill after commit 2 sent | 3 | 0 / 10 | V0 exact in all 10 | incomplete, not binding |
| R-S1c, R-S2c, R-S4c, R-S5c (base64 controls) | same points on `write_chunk` | 1 each | 1 / 1 each | V0/V1 exact | pass |

Every binding row passed at its count, so no binding row is incomplete (MC-10156) and nothing withholds a D3 call. A reload at ready 2 (R-S4, and the R-S4c control alike) leaves the 8 MiB partial temp file of commit 1 on disk: that is the existing `write_chunk` temp, not the memory stage. The memory stage read 0 entries after every hit, and a late commit for the old write id was refused ("no staged chunk"). The R-S2 rows often land after the commit because the commit is shorter than the kill latency: the "kill between commit sent and commit answered" window is effectively untested by a force-stop on this phone, and the diagnostic row stays incomplete for that reason.

## Rate (run4, one lease, arms alternating)

256 MiB, P1 (non-durable, page-cache-bound) n=5 per arm, P2 (durable) n=3 per arm, all read-backs matched:

| Arm | P1 median MiB/s (min to max) | P2 median MiB/s (min to max) |
|---|---|---|
| A | 21.18 (19.55 to 21.62) | 20.77 (19.94 to 21.25) |
| A2 | 25.69 (24.95 to 27.76) | 25.66 (25.14 to 26.13) |
| B1 | 67.05 (65.01 to 75.17) | 67.12 (64.33 to 67.95) |
| B1x4 | 64.67 (63.46 to 69.79) | not run |
| B2 | 147.41 (137.97 to 166.99) | 119.40 (117.32 to 128.84) |

Ratio = binary / max(A, A2), bar 3.0; ranges are binary min / A2 max to binary max / A2 min (A2 is the faster base64 arm):

| | P1 | P2 |
|---|---|---|
| depth 2 (B2) | 5.74 (5.0 to 6.7 over min/max; no straddle) | 4.65 (4.5 to 5.1; no straddle) |
| depth 1 (B1) | 2.61 (2.34 to 3.01: straddles) | 2.62 (2.46 to 2.70: below) |

Q1 (single message, non-durable, n=5): 1 MiB 15.87 vs 3.91 MiB/s (4.06x); 4 MiB 30.58 vs 7.75 (3.95x); 8 MiB 40.8 vs 14.01 (2.91x). #1693 for context: best production-shaped serial base64 figure A2 at 256 MiB was 27.3 MiB/s.

## Main-thread hold

D3 names a 4 MiB message. Interval = [max listener `holdUs`, max page rAF gap]; gfxinfo settles a reading between them (MC-10157).

| Size | Lower bound (listener) | Upper bound (rAF gap) | gfxinfo (5 messages, 391 to 394 frames) | Reading |
|---|---|---|---|---|
| 4 MiB | at most 14.4 ms (B1x4) | 33.6 ms (Q1), 50.1 ms (B1x4 at 256 MiB) | longest frame bucket 36 ms; p99 25 ms | pass at 4 MiB (Q1 upper bound under 50 ms; gfxinfo agrees) |
| 8 MiB | at most 24.6 ms | 67 ms (Q1), 83.9 to 100.7 ms (B1/B2 at 256 MiB) | one frame in the 61 ms bucket, two at 44, one at 48; p99 44 ms | not a pass: one frame over 50 ms in the capture window, its cause not attributed |

Base64 for context: rAF gaps 218 ms (1 MiB) to 736 ms (A2, 256 MiB). The gfx script's `maxFrameMs` field (14.9 / 16.7) parses only the two framestats rows that were printed and is not used; the histogram above is.

## Memory (run4 MEM, isolated: force-stop, relaunch, 30 s idle, one 256 MiB non-durable sample each)

| Arm | App PSS peak | WebView sandbox PSS peak |
|---|---|---|
| idle start | 177 MiB | 138 MiB |
| A2 (base64) | 303 MiB | 436 MiB |
| B2 (binary depth 2) | 227 MiB | 220 MiB |

#1693 for context (base64 at 256 MiB): 350 MB app, 601 MB sandbox. Other memory is UNMEASURED.

## D3 summary (the maintainer decides)

- Safety: every binding row passed; controls passed; no new loss window observed. The diagnostic non-last commit-window kill could not be landed (kill slower than commit).
- Rate: depth 2 clears 3x in both co-headlines (5.74 page-cache-bound, 4.65 durable). Depth 1 does not (2.6x; the page-cache-bound range only touches 3.01).
- Hold: the 4 MiB message D3 names passes. 8 MiB frames show one 61 ms frame, so depth 2 at 8 MiB (the arm that clears the rate bar) is not shown to meet a 50 ms bar at its own frame size. Depth 2 at 4 MiB frames was not measured.
- Memory: the binary arm peaked lower than base64 in both processes.

## Limits

- One phone, one lease, best-case thermal state. Soft bars stay soft (perf bars are targets, safety bars bind).
- Kill rows use `am force-stop`, whose latency exceeds the commit time; a low-memory kill or power loss was not tested.
- Non-durable P1 rates are page-cache-bound.
- The measure APK is test-key signed, not a release build; N1 covers the release-shaped build's inert branch only.
