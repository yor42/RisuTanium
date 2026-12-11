# Findings 2026-12-11: every canvas.toBlob / toDataURL caller (#1771)

Read-only survey, no code changed, no device used. Input: `origin/main` 7a22da325 (worktree `t1771`). Authority: #1771, `Agents/Findings-2026-12-11-1759-plugin-import-scan-time.md`, `src/ts/media/canvasEncode.ts`. Evidence is source reading by the `1771-inv` investigator plus my spot check of the lines marked (checked); no runtime evidence.

## Scope and commands

- `git ls-files | grep -vE "test|spec" | xargs grep -nE "toBlob|convertToBlob|toDataURL|canvasToBytes|canvasToBase64|canvasEncode"`, then the `docs/` and `Agents/` hits dropped: all tracked non-test files. The first untracked-inclusive grep over the main checkout also listed compiled bundles under `server/hono/**` (untracked build output, not source, not surveyed).
- Investigator greps over `src` (non-test): also `OffscreenCanvas`, `html-to-image`, `ImageEncoder`, `MediaRecorder`. Result: no `convertToBlob`, no `ImageEncoder`; `OffscreenCanvas` appears only as an `instanceof` check in `src/ts/plugins/apiV3/factory.ts` (not read further); `html-to-image` is used by the two screenshot sites through `toCanvas`. A brace-glob search over `server/public/src-tauri` returned nothing and is weak evidence only.
- Not covered: pdfjs and html-to-image internals, plugin JS that encodes its own canvases (V2.1 execution is retired).

**The premise of #1771 is narrower than its title:** only **two** non-test callers use `canvas.toBlob`: `src/ts/characterMetaThumb.ts:74` and `src/ts/media/portraitDisplay.ts:102` (both checked). All 12 other files use `toDataURL` (milliseconds per `canvasEncode.ts`) or already go through `canvasEncode.ts` (inlays.ts, processzip.ts, stableDiff.ts). `canvasToBase64`/`canvasToBytes` call `toDataURL(type)` with no quality argument, accept only `image/png|image/jpeg`, no webp.

## A. The two toBlob callers

| # | Site | Trigger | Android visible | Per user action | Saving | Persisted bytes |
|---|---|---|---|---|---|---|
| A1 | `characterMetaThumb.ts:74` `canvasEncodeJpeg` (exported as `pageThumbDeps.encodeJpeg`, line 85) | plugin import thumbnails (`pluginImport/run.ts:567` per CMv5 entry, `:657` per assetGod source via `importThumb`), the two import-offer UIs, library thumbnail pick (`GridCatalog.svelte:879` to `pickLibraryThumbnail`) | yes, measured | one per thumbnail (50 in the measured import); retry only if output over 200 KB | measured in #1759: 77.5 s of 83 s CMv5 phase, mean 1.55 s, max 4.9 s per call | **yes**: `thumb.jpg` via `saveAsset`; quality ladder `THUMB_QUALITIES` 0.82 to 0.42 with 200 KB cap |
| A2 | `portraitDisplay.ts:102` `browserDeps.encode`, called at `:260` as `encode(canvas, 'image/webp', WEBP_QUALITY=0.9)` | background, when a portrait variant is first displayed (`TransitionImage.svelte`, `portraitVariants.ts`); one job at a time, 15 s timeout returns the original | yes (chat portraits) | one per distinct (src, maxSide) variant shown | **unmeasured**: webp toBlob cost on the WebView is unknown (the header's about 4 s covers png and jpeg) | no: in-memory object URL, not stored; format/quality change would be visible but not a compat issue |

A1 is #1767's scope (open). Constraint for #1767, not for this ticket: `canvasToBytes` has no quality parameter, so a straight swap bypasses the 0.82 to 0.42 ladder and changes `thumb.jpg` quality and size (same JPEG format); whether the default quality keeps 480x640 thumbs under 200 KB is unmeasured. That is a compat/product question for #1767's own review.

A2 cannot use `canvasEncode.ts` as it stands (no webp, no quality). Swapping needs either an extended helper or a decision to accept jpeg/png for an in-memory variant.

Tests: A1: `characterMetaThumb.test.ts` and the pluginImport/offer/GridCatalog tests all stub `encodeJpeg`; no test runs the real `canvasEncodeJpeg` body. A2: `portraitDisplay.test.ts`, `portraitQueue.test.ts` with an injectable `deps.encode` and fake canvas.

## B. toDataURL callers (no toBlob stall; listed so the question is closed)

| Site (checked line) | Function, trigger | Android | Frequency | Format / quality | Persisted |
|---|---|---|---|---|---|
| `DefaultChatScreen.svelte:579` | `screenShot`, legacy chat screenshot button | yes | once | `toDataURL('png')`: not a valid MIME, falls back to PNG | download file only |
| `PlusSheet.svelte:241` | `screenshot`, Plus sheet | yes | once | png | download file only |
| `PlaygroundImageTrans.svelte:70,92` | `imageTranslate` button | yes | once per click | png | no (request payload) |
| `characters.ts:1301` | `makeGroupImage`, from `CharConfigPanel.svelte:558` | yes | once | default png | **yes** group avatar |
| `chatCardImage.ts:158` | `encodeAvatar`, chat card build | yes | one per avatar read | jpeg, `JPEG_QUALITY` | embedded in copied card |
| `media/avatarThumb.ts:1339,1342,1453,1456` | `encodeCanvas`, `renderThumb`; background thumbnails | yes | per avatar, queue bounded | webp 0.85, png fallback | **yes**, regenerable `avatarThumb` cache |
| `compressImage/lossyCompression.ts:65,69` (checked) | export loop when `imageCompression` is on | yes if on | per asset | webp then jpeg, quality **75** (outside 0..1, so the browser default applies) | **yes**, in the export |
| `persona.ts:108` | `exportPersona` no-icon branch | yes | once, 256x256 | png | placeholder in export |
| `presetIcon.ts:21` | `pickPresetIcon` | yes | once, 48x48 | jpeg 0.7 | **yes** preset icon |
| `process/dynamicutils/pdf.ts:38` | `convertPdfToImages`, from MCP `filesystemclient.ts:338` | uncertain (MCP filesystem likelier desktop/server) | **loop, per PDF page** | `image/${format}`, 0.8 | no (to the model) |
| `process/files/inlays.ts:683` | `reencodeImage` (returns early for PNG), from `characterCards.ts:2305`, `persona.ts` | yes | once per non-PNG image | png | **yes** asset |

Already on `canvasEncode.ts`: `inlays.ts:178` `writeInlayImage` (png), `processzip.ts:324` `charxEncode.jpeg` (jpeg), `stableDiff.ts:344` (png, NovelAI director reference). Helper test: `canvasEncode.test.ts`.

Tests for section B: present for most sites by file name (see the investigator list in the handoff); none found for `pdf.ts`; whether real `toDataURL` is exercised is unconfirmed for PlusSheet, persona and avatarThumb (those inject the render function).

## Ranking by user impact

1. **A1** (measured, 50 stalls of up to 4.9 s in one import). Already owned by #1767.
2. **A2** (unmeasured, but runs without a user action whenever portraits first show, and each stall blocks the main thread; the 15 s timeout bounds only the wait, not the stall). The only other real `toBlob` in the app.
3. Everything in B: each is a millisecond encode in principle; the open question is only whether `toDataURL` is slow on very large canvases (full-chat screenshots B1/B2, PDF pages loop). That is unmeasured, and nothing in the source says it is.

## Proposed follow-up tickets (not filed)

- **T1: portraitDisplay webp encode off `toBlob` (measure, then fix).** One PR: a Note 9 measurement of `toBlob` webp vs `toDataURL` webp on a portrait-sized canvas; if `toBlob` stalls, route A2 through `toDataURL` (extending `canvasEncode.ts` with webp and quality, or accepting jpeg), keep the object-URL contract. Saving: removes per-variant main-thread stalls on chat portraits if the stall exists. Risk: no stored bytes; visible quality/format only; the single-step job contract in `portraitDisplay.ts` must hold. Needs device rows (leased Note 9) and the maintainer's decision on format if webp stalls.
- **T2: regression guard against new `toBlob`.** One PR, no behavior change: a source test that fails on `.toBlob(`/`convertToBlob` outside an allowlist (A1/A2 until T1/#1767 land, then empty), plus a real-canvas test for the replaced encoder where jsdom allows it. Cheap; prevents the #1759 class returning. Order after #1767 and T1.
- **T3 (optional): toDataURL cost on large canvases.** Measurement-only ticket (chat screenshot canvases, PDF page loop) to confirm they are not a stall; file only if the maintainer cares, since nothing suggests a problem.
- **Hygiene, low priority, own ticket if wanted:** `lossyCompression.ts` passes quality 75 (valid range 0..1), which makes the exported encode use the browser default quality; fixing it changes **persisted export bytes** (compat question, needs a maintainer decision); `DefaultChatScreen.svelte:579` passes `'png'` instead of `'image/png'` (no behavior change today). Do not bundle with T1/T2.

## Limits

No device or runtime measurement here; the 4 s figure is the `canvasEncode.ts` header and the #1759 findings. Test coverage comes from file-name and token greps, not from reading each test. `factory.ts` `OffscreenCanvas` references were not read. #1767's current diff was not inspected.
