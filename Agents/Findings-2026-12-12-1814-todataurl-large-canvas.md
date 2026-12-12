# Findings 2026-12-12: `toDataURL` on large canvases on the Android WebView does not stall enough to fix (#1814)

Measurement only, no application code changed. Authority: #1814, `Agents/Findings-2026-12-11-1771-toblob-survey.md` (section B, T3), `Agents/Findings-2026-12-12-1800-webp-encode-measure.md`, `Agents/Findings-2026-12-12-1814-toblob-todataurl-resurvey.md` (PR #1948). Perf bars are soft (MC-7895). Base: `origin/main` 31ac360fb.

## Result

**No `toDataURL` caller blocks the page for more than ~0.5 s at the sizes its own code allows, except the export image compressor, which blocks 0.75 to 1.8 s per asset (3000 px cap), and a 50 MP PNG, which no caller path reaches in practice.** `toDataURL` is synchronous, so its wall time is its main-thread block. Nothing hit a canvas-size failure, an exception, or an empty (`data:,`) result. No follow-up ticket is filed (see Recommendations).

## Method

Device: Note 9 phone 2 (`SM-N960N`, Android 10, WebView Chrome/156.0.8078.47), lease `t1814-note9`, synthetic canvases only, Wi-Fi off read back by `net-status` at start and end, no reverse, helper start/end baseline equal, lease released clean. The installed RisuTanium app was only a WebView host over CDP (no APK installed or pinned; the dispatch artifact hash is the script bundle). Commands: `node Agents/Tools/device/cdp.mjs 6311 --timeout 400000 -f <script>` for each script in `Agents/stages/1814/evidence/` (`bench-A-chat.js`, `bench-B-pdf.js`, `bench-C-camera.js`, `bench-D-small.js`, shared `common.js`); raw output `A.json`..`D.json`, run record `result.md` and the guard log are in the same folder.

Each cell is one `toDataURL(type, quality)` call timed with `performance.now()`, repeated 3 to 6 times (the first call is a warm-up, 1.3 to 3x slower in several cells). `post` (the callers' `split(',')` plus base64 decode, measured with `atob`) is listed only where it matters. "smooth" is the #1800 gradient plus 400 circles; "noisy" is smooth plus uniform +/-12 per-channel noise, a stand-in for a camera photo that PNG and WebP cannot compress well. "chat" is a dark background with bubbles and text, "page" is white with text lines.

## Numbers (steady-state reps; ms of main-thread block per call)

| Caller (source) | Canvas the code can build | Encode | Measured |
|---|---|---|---|
| Chat screenshot, `DefaultChatScreen.svelte` `screenShot`, `PlusSheet.svelte` `screenshot` | width = row width (1080 at dpr 2.625), height = sum of row canvases | png | 1080x4000: 125-198 ms, 1.2 MB. 1080x8000: 121-143 ms, 2.6 MB. 1080x16000: 247-277 ms, 5.3 MB. 1080x30000: 466-480 ms, 10.0 MB (post 26-42 ms) |
| PDF page loop, `pdf.ts` `convertPdfToImages` (real call: scale 1.5, jpeg 0.8) | 918x1188 per A4 page | jpeg 0.8 | 29-30 ms per page (20-page loop with a timer tick between pages: 1.6 s total including the page fill, worst page 170 ms warm-up) |
| same, other options | A4 scale 3, 1836x2376 | jpeg 0.8 / png | 69 ms / 110-115 ms per page |
| same, extreme | 3000x4000 | jpeg 0.8 | 275-288 ms per page |
| `lossyCompression.ts` (export, imageCompression on) | clamped to 3000 on the long side | webp (quality `75`, outside 0..1, so Chrome's default applies; the 0.8 control is identical in time and size) | 3000x2250 smooth 755-1009 ms (94 KB), noisy 1251-1345 ms (1.2 MB). 3000x3000 smooth 989-1113 ms, noisy 1789-1793 ms (1.6 MB) |
| `PlaygroundImageTrans.svelte` (canvas = image natural size), `inlays.ts` `reencodeImage` (non-PNG input, full size) | 4000x3000 (12 MP phone camera) | png | smooth 378 ms (10 MB), noisy 737-744 ms (24 MB; post 63-87 ms) |
| same | 8160x6120 (50 MP) | png | smooth 1221-1245 ms (33 MB), noisy 3155-3381 ms (100 MB; post 265-306 ms) |
| `characters.ts` `makeGroupImage`; `persona.ts` placeholder | 256x256 | png | 15-22 ms |
| `avatarThumb.ts` thumbnails | 512x512 (stand-in, thumbs are smaller) | webp 0.85 | 37-63 ms |
| `chatCardImage.ts` (maxSide 160); `presetIcon.ts` | 160x160 / 48x48 | jpeg | 1-2 ms / 0-3 ms |

Output sizes were identical across reps. The timer ran again immediately after every cell (`tick` 0 to 23 ms), so none left the page wedged.

## Reading

- Cost scales with pixel count and content entropy, with no cliff: PNG about 15 ms per megapixel for the chat-like canvas, 25 for the page-like one and the smooth art, 60 to 66 for noisy 12 and 50 MP photos; webp about 115 ms per megapixel for smooth and 190 to 200 for noisy content (the lossy compressor rows).
- Chat screenshots: even a 30000 px tall, 10 MB PNG encodes in under half a second, and the canvas was created without hitting a limit. What the test did not cover is the capture itself (`html2canvas`/`html-to-image` per row), which runs before the merge and is not `toDataURL`.
- PDF: the encode is 30 ms per A4 page at the real settings, negligible against `pdfjs` rendering, which this run did not measure. The caller is MCP filesystem, a desktop or server path more likely than Android.
- The Note 9 is the slow device here (a 2018 phone); the maintainer's daily phone is faster, so these are upper bounds for that phone (a soft claim; not measured on it).
- The `toBlob` jpeg/png stall of ~4.1 s does not appear on the `toDataURL` route at any size, which confirms the #1767/#1800 routing.

## Recommendations per caller

| Caller | Recommendation |
|---|---|
| Chat screenshots (2) | No change. |
| PDF page loop | No change; measuring `pdfjs` page render, if ever wanted, is a separate question. |
| Group image, persona, thumbs, card avatar, preset icon | No change; sub-100 ms at their own fixed sizes. |
| `PlaygroundImageTrans`, `reencodeImage` | No change at camera sizes (0.4 to 0.75 s for 12 MP). A 50 MP image costs 1.2 to 3.4 s and a 33 to 100 MB data URL, but only for a user who picks such a file by hand; no ticket. |
| `lossyCompression.ts` | Largest realistic block: 0.75 to 1.8 s per asset, synchronous, once per asset during an export with image compression enabled. It is user-initiated, bounded by the 3000 px cap and shows export progress, so it is not filed. If the export UI ever shows a frozen spinner during this step, the lever is `toBlob` webp (asynchronous, measured at 0.5 s for 1440x2160 in #1800, and its main-thread lag stays near 0.1 s); that is an observation, not a ticket. |

No deduplicated follow-up issues are filed: no caller is a measured stall under the soft bar (MC-7895).

## Limits

One phone, one WebView, synthetic content; real photos and real chat rows may encode somewhat slower or faster (noisy content approximates the high-entropy end). Encode time only: not canvas allocation memory (no `meminfo` form in the guard), not the capture, decode or `pdfjs` render, and not the network send of a 24 to 100 MB data URL. Chat canvases above 30000 px tall were not tried. No Fold 7, no Tab S9.
