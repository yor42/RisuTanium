# Elemental Ivory chat scroll cost, PC-first investigation (#1137)

Date 2026-12-01. Ticket #1137 (from DQ-R2 row E, `Agents/Findings-2026-11-30-device-run-dq-r2.md`). Status: INCONCLUSIVE on the PC for a single guilty rule; one structural difference found; no shipped file changed.

## Method (observed)

- Build: `origin/main` `2cd9cd5ef`, Vite dev server (not a production build) on 127.0.0.1:6297 with the Node store on 6298, scratch server dir under `%TEMP%\risu-1137`. Chrome 158 launched by `Agents/Tools/chatshell-cdp/launch-chrome.mjs` (proxy belt, CDP 9477), phone emulation 360 x 740, DPR 2.8125, touch, CPU throttle 4x.
- Fixture: one synthetic character in the page (`createBlankChar`), 200 messages, 40 percent Hangul (every fifth and sixth message), no file, no maintainer data.
- Pack applied through the app's own `selectThemePack('builtin:elemental-ivory')` (off, then on, so the colour variant paints; setting only `activeThemePack` leaves the pack in shape mode and the chat ornaments are stripped by the judge). The applied chat sheet then carries the star gradients, two `backdrop-filter: blur(6px)` bars, plate shadows, avatar rings.
- Script: 10 touch swipes of 400 px (finger down) then 10 up, 20 px steps at 16 ms, from the bottom of the transcript. Chrome trace (`devtools.timeline`, `cc`, `gpu`, `viz`) per run; sums of main-thread Paint, Layerize, PrePaint, Commit, UpdateLayoutTree, GPU-process `GPUTask`, and the layer census from `LayerTree`.
- Variants, switched in the same page by an appended `!important` override: `default` (no pack), `ivory` (as shipped), and Ivory with one rule class off: `noStars` (transcript background-image), `noBackdrop` (header and composer backdrop-filter), `noShadow` (plate and avatar box-shadow), `noHeaderBits` (header border-image, sparkle, divider lozenge), `noStarsBackdrop`, `noAllOrnaments`. Interleaved, rotated order, three reps planned. Two of the 21 planned runs per variant set were lost when the loop stopped early (ivory, noStars, noBackdrop have n = 2). Raw: `%TEMP%\risu-1137\out\m-full.json` (not committed).

## Result (observed, medians, ms of trace time over about 23 s of scrolling)

| variant | n | main Paint | Layerize | Commit | GPUTask (GPU process) | compositing layers | drawn area (Mpx) |
|---|---|---|---|---|---|---|---|
| default | 3 | 3644 | 851 | 1176 | 280 | 15 | 3.16 |
| ivory | 2 | 3784 | 798 | 1463 | 340 (317, 363) | 17 | 3.47 |
| noStars | 2 | 3442 | 779 | 1347 | 300 | 17 | 3.47 |
| noBackdrop | 2 | 4559 | 939 | 1366 | 308 | 15 | 3.44 |
| noShadow | 3 | 3027 | 747 | 1395 | 271 | 17 | 3.47 |
| noHeaderBits | 3 | 3534 | 846 | 1485 | 312 | 17 | 3.47 |
| noStarsBackdrop | 3 | 3300 | 724 | 1340 | 319 | 15 | 3.44 |
| noAllOrnaments | 3 | 3011 | 694 | 1257 | 275 | 15 | 3.44 |

Frames drawn (898 to 927) and frames with a gap above 20 ms (546 to 579) were the same for every variant, so frame counts did not separate them: the touch script, the 4x throttle and tracing set the pace, not the page.

Computed (this session): run-to-run spread inside one variant is larger than the differences between variants (default Paint 2430 to 3779 across its own three runs). Only two gaps stand out: GPU-process task time Ivory 317 to 363 against default 268 to 282 (about +15 to +30 percent), and the layer count 17 against 15. `noAllOrnaments` returns GPU time to the default level (272 to 277); no single class does so (noStars 293 to 307, noBackdrop 296 to 319, noShadow 265 to 301, noHeaderBits 269 to 342). The two extra layers disappear exactly when `backdrop-filter` is removed (noBackdrop, noStarsBackdrop, noAllOrnaments all 15; every other variant 17).

## What this does and does not show

- Observed: on the PC, throttled, the pack costs a small, noisy amount more GPU work than Default, and its only structural addition is two compositing layers, both created by the header and composer `backdrop-filter`. A backdrop filter needs its own render surface and a copy of what is behind it.
- Not shown: which rule produced the Note 9 figure (+16 to +27 MB Graphics PSS, +19 to +25 janky points). This harness has no GPU-memory read, a desktop GPU, and a dev build. The ornament cost is therefore not attributed to one rule; the backdrop layers are a hypothesis, the star background (17 radial gradients on a 9,700 px tall scroller) and the shadows are not excluded.
- The two scrolled states did not show identical content (scrollHeight 8421 for Default, 8723 with the pack's metrics), as in the device run.

## Proposed smallest cheaper form (hypothesis, not applied)

Drop `backdrop-filter: blur(6px)` from `[data-part="chat-header"]` and `[data-part="chat-composer"]` and raise `--pack-bar` alpha from 0.86 to 0.95, so the bars stay slate and look near-identical (the blur only softens a few pixels of content behind an 86 percent plate). This removes the two extra layers in the census. Before/after numbers on the PC: layers 17 to 15, GPU time within noise (see table). A look change is the maintainer's call; screenshots to compare: `%TEMP%\risu-1137\out\ivory3.png` (as shipped); an after-image has not been made because no shipped file was changed.

## Device row owed (lane A queues; this session runs none)

Note 9, same 200-message chat and script as DQ-R2 row E, A B A B A B: Default, Ivory as shipped, Ivory with the backdrop-filter removed by an installed override copy, and Ivory with `background-image` on the transcript removed; record Graphics PSS and janky frames. That row decides which rule matters; the PC cannot.
