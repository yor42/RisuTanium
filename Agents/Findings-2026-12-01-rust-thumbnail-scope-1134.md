# #1134 Rust candidate 6 (thumbnail downscale and encode): scope check

Date: 2026-12-01. Base: origin/main 84305ee89, clean worktree `claude/1134-rust-thumb`, no device run. Refs #1011, #255, #221.
Source: reading only. Confidence is per row; nothing here was executed.

## Answer first

**Recommendation: (c) first.** Measure the png/jpeg ~4 s cost on the production encode path (a Note 9 row for lane A), then decide on one bounded stage. #255 does not cover encode, so (b) is wrong; (a) is premature because the one number that justifies native *encode* was taken on a path the app does not use for thumbnails.

## What already exists (source-verified)

| Piece of candidate 6 | State | Where |
|---|---|---|
| Native decode + downscale by key, no JS read of the file | Built, merged, registered | `src-tauri/src/avatar_preview/mod.rs` (`preview_key`, `decode_source`), command `avatar_preview` in `src-tauri/src/lib.rs`, page bridge `src/ts/media/avatarPreviewNative.ts` |
| Reply shape | RGBA only: `status u8 | w u32 | h u32 | rgba` (`encode_outcome`, mod.rs) | no encoded output exists |
| Formats | PNG and JPEG only; WebP dropped from D2 (MC-2178); animated -> `Reason::Animated` (persisted skip) | `Reason`, `sniff` in mod.rs |
| Budget / limits | 128 MiB predicted peak, 32 MiB single buffer on 32-bit (MC-2178, MC-2179); 10 s running-time deadline = persisted skip (MC-2178, MC-2222); JPEG kept (MC-2205); two-guard stop design (MC-2220) | `peak.rs`, `stop.rs`, `reader.rs`, `slot.rs` |
| Concurrency | one native job at a time (global slot); no batching | `slot.rs`, `generateNative` doc in `avatarThumb.ts` |
| Persistent thumbnail cache | Exists, page-side: localforage records `{v: THUMB_VERSION(3), src}` or `{v, skip}`, swept by keep set | `avatarThumb.ts` (`THUMB_VERSION`, `schedulePersist`, `sweepAvatarThumbs`) |
| Encode | JS canvas `toDataURL('image/webp', 0.85)`, PNG fallback only when WebP is unsupported | `encodeCanvas` / `renderPixels` / the whole-image render in `avatarThumb.ts` |

#255 / CHORE-375: issue text says the first two parts merged and the native image shrinker (D2 = `avatar_preview`) is "planned and being built"; the code shows it merged. Remaining listed work is the native-code test sweep, release timing, review and phone checks. It never planned encoded output, a Rust thumbnail cache, or batching. #221 (NEW-asset-thumbs) is closed and is about viewport-gated requests, not encode.

## Remaining gap, with locations

1. **Native is the exception path, not the thumbnail path.** It runs only for files over the 64 MiB Android whole-read limit (`BOUNDED_THUMB_ABOVE_BYTES`, `generateBounded`) that have no usable Exif thumbnail, on Tauri. Every normal avatar still decodes in the page (`realGenerate`, `renderThumb` in `avatarThumb.ts`). Widening native to all sizes is a policy change (it moves `THUMB_VERSION` and the skip semantics), not a port.
2. **Encode stays in JS.** Native returns up to 2048x2048 RGBA (`MAX_PREVIEW_SIDE`); at the 168 short side that is ~164 KB for a 168x245 thumbnail, then `putImageData` + `toDataURL` on the main thread. Moving encode native changes the IPC payload from ~164 KB to 10-30 KB (webp) or larger (png); the IPC cost is the minor part (async-measurements row 2: ~190 ms per MiB, so ~30 ms per thumbnail RGBA).
3. **No lossy WebP encoder in `src-tauri/Cargo.toml`** (pins seen: `png =0.18.1`, `jpeg-decoder =0.3.2`, `jpeg-encoder =0.7.1`; no webp crate). Pure-Rust `image-webp` is lossless only; lossy WebP means libwebp (C, Android cross-build). So "encode to webp natively" is a new dependency decision, while PNG/JPEG encode needs no new crate. The Cargo.lock in the main checkout is untracked (CHORE-825) and older than the pins, so it cannot confirm resolved versions; check the actual build's lock before citing.
4. **Other JS encoders in the candidate row:** `chatCardImage.ts` `encodeAvatar` (`toDataURL('image/jpeg')`, chat-card avatar, main-thread canvas) and `lossyCompression.ts:65` (`toDataURL('image/webp')`, jpeg fallback, import/export recompression). Neither goes through `avatar_preview`.
5. **Batching and a Rust-side cache** do not exist, and the page cache already satisfies persistence. A Rust cache would duplicate it unless the page cache is retired (a persisted-format decision).

## The unexplained 4 s: why it blocks (a)

`Agents/Findings-2026-11-28-async-measurements.md` row 5 measured `OffscreenCanvas.convertToBlob` at 64x64 (the row lists worker probes just before it but does not say whether this call ran in the worker or on the main thread; the thread is UNKNOWN): webp 34.7 ms, png 4013.8 ms, jpeg 4022.6 ms (n=2, reproduced). The file itself says the png/jpeg cross-check against `canvas.toBlob` was not run. Production thumbnails use **main-thread `canvas.toDataURL('image/webp')`, a different API from `OffscreenCanvas.convertToBlob`**, and PNG only when WebP is missing (not the case on that WebView). So:

- thumbnails today likely pay the ~35 ms webp class, not 4 s (INFERRED, unmeasured on the production call);
- `encodeAvatar` (jpeg) is the call that could hit the 4 s class if it is a property of the WebView's PNG/JPEG encoders and not of the OffscreenCanvas/worker path (UNKNOWN);
- if the 4 s is worker-specific, candidate 6 loses most of its motivation: there is no encode cost to remove, and only the all-sizes native decode (gap 1) remains, with no measured win.

## Proposed device row (lane A, one Note 9 run, synthetic data)

On the same WebView, 64x64 and 168x245 canvases, n>=5 each, report cold and warm: `canvas.toDataURL` and `canvas.toBlob` for webp/png/jpeg on the main thread, plus `OffscreenCanvas.convertToBlob` main thread and worker. Decision it drives: native encode is worth a stage only if main-thread `toDataURL` png/jpeg also costs seconds.

## Branches after the measurement

- **Main-thread png/jpeg also slow:** stage "native encode for `encodeAvatar` (and fallback paths)": new native command taking a key and max side, returning JPEG bytes via the already pinned `jpeg-encoder`; reuses `avatar_preview` decode/downscale/guards. Tier 2 (new IPC contract, shared lane with #1033 C/D and #1131 in `lib.rs`: rebase and serialize). Thumbnails stay on WebP unless a lossy WebP encoder is accepted.
- **Only OffscreenCanvas/worker slow, main-thread canvas fine:** close #1134 as no-gap (or fold into #1011); optionally note "do not move image encode into a worker on Android".
- **Maintainer decisions (only if the first branch is taken):** (1) accept a libwebp C dependency for lossy WebP thumbnails, or keep WebP in JS and use PNG/JPEG natively; (2) whether native should serve all avatar sizes (bumps `THUMB_VERSION`, persisted skips change meaning).

## Not decided here

No plan, no Gate 1, nothing built. No product or scope choice was needed to reach (c).

Gate 2 (doc-verifier, 2026-12-01): 12 of 16 claims verified; the thread wording above was corrected; WebP support on that WebView, the `image-webp` lossless-only statement and the #255/#221/#1033 lane claims are not source-checkable here and are marked as such (the `image-webp` point is from general crate knowledge, check before relying on it).
