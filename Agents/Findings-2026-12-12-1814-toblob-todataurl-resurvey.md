# Findings 2026-12-12: toBlob / convertToBlob re-survey on current main, and the guard that closes it (#1801, #1814)

Source survey only, no device, no runtime measurement. Base: `origin/main` 4a832c993. Authority: `Agents/Findings-2026-12-11-1771-toblob-survey.md` (#1771), `Agents/Findings-2026-12-12-1800-webp-encode-measure.md` (#1800, merged #1937).

## Command and result

`git grep -nE "toBlob|convertToBlob" -- . ':!docs' ':!Agents' ':!*.test.ts'` (tracked non-test files; untracked `server/hono/**` build output is not source).

- `src/ts/media/portraitDisplay.ts:102`: the only live `canvas.toBlob` call, `image/webp` 0.9. Measured in #1800 at 0.11 to 0.6 s and asynchronous, so it stays.
- `src/ts/characterMetaThumb.ts`: no longer calls `toBlob` (the #1767 fix; only a comment names it).
- `src/ts/media/canvasEncode.ts`: comment only.
- No `convertToBlob` anywhere.

So the survey's A1 is gone and A2 is cleared; the 14-caller table's `toDataURL` rows (section B of the #1771 survey) are unchanged on this base: every line listed there still calls `toDataURL`, with the same formats.

## The guard

`src/ts/media/canvasToBlobGuard.test.ts` scans every non-test `.ts`, `.svelte` and `.js` file under `src` (comments stripped) and fails on any `toBlob` or `convertToBlob` outside `ts/media/portraitDisplay.ts`. It also fails if any `deps.encode(canvas, <type>, ...)` call in that file asks for a type other than `'image/webp'`, so the allowlist cannot silently turn into the jpeg/png stall (4.1 s on the Note 9 WebView).

Red-before-green (mutants run in the worktree, restored afterwards):

1. Appending a `c.toBlob(() => {}, 'image/jpeg', 0.8)` export to `src/ts/presetIcon.ts` fails the scan test with `['ts/presetIcon.ts']`.
2. Changing the portrait encode call to `'image/jpeg'` fails the webp-only test.

The guard's own matcher is also tested against optional-call, bracket-access, `convertToBlob` and Svelte shapes, and against comments.

## Not done

#1814 asks for a measurement of `toDataURL` on very large canvases (chat screenshots, the PDF page loop). Nothing in source suggests a stall and perf bars are soft (MC-7895), so no device run was made; that question stays open on #1814.

## Limits

A source scan cannot see a `toBlob` reached through an alias (`const f = canvas['to' + 'Blob']`) or a library's internals (pdfjs, html-to-image); it guards the written call shapes.
