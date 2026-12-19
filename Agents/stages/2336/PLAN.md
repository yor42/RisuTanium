STATUS: PLAN READY

# #2336 plan r2: assistant icon and status images (engine, no UI). Tier 2, critical contract: persisted asset lifecycle
Revision of `%TEMP%\avatars\PLAN.md` for the maintainer rulings of 2026-12-19 (O1, O2, O3). Intended repository path: Agents/stages/2336/PLAN.md (designer has no repository grant; the Orchestrator copies it).

## Summary
- One asset contract: `saveAsset` -> `assets/<sha256>.<ext>` stored in the record; reclaim by reachability. No delete step, prefix, token, migration or `ASSET_REF_V` bump.
- Record gains open-JSON `icon` (key) and `states` (name -> key). Lenient reads like `persona`; writers refuse, never strip.
- Both GC roots read `db.utilityAssistants` in lockstep through `collectCharMetaAssetRefs`.
- `.bin` early selection skips assistant refs by an explicit scope flag; the "select all" fallback may still write assistant-only bytes (accepted, O3).
- State keys fixed (O1): `idle`, `thinking`, `working`, `waiting-approval`, `error`, `done`, fallback `default`; no prefix.
- Animated sources kept (O2): GIF, APNG and animated WebP are stored as their original bytes within passthrough caps; still sources are fitted and re-encoded. Oversized animated WebP/APNG is refused `animated-too-large`; oversized GIF takes the still (first-frame) path.

## Requirements and scope
In: issue #2336 items 1-5 as narrowed by `%TEMP%\avatars\sizing.md` and the rulings: record fields + reader, pure resolver, sync setters, async pick (prep + save + set), `duplicateAssistant` copy, both GC roots, `.rtb` bytes, `.bin` exclusion, limits, animated passthrough, tests. Out: all UI, strings/locales, notices, model-chosen emotions, display caches (`avatarThumb` keep-set), how the UI animates (see O6).
"GC when the assistant is deleted" is met by reachability (record removed -> no root -> sweep); no delete step (shared hash keys).

## Approach and stages (one PR, two stages)
Stage 1 (model, writers, prep):
1. `assistantModel.ts`: `UtilityAssistantRecord` gains `icon?: string`, `states?: Record<string, string>`. `AssistantView` gains `icon: string | null` (`''` when absent or `''`; the key when `CHAR_META_ASSET_PATH` matches; else null) and `states: ReadonlyMap<string, string> | null` (empty when absent; null when not a plain non-array object; else only entries with a valid name and a key-form value). Unreadable view: both null.
   Exports: `ASSISTANT_STATUS_NAMES = ['idle','thinking','working','waiting-approval','error','done'] as const` (O1, final), `ASSISTANT_DEFAULT_STATE = 'default'`, `MAX_ASSISTANT_STATE_IMAGES = 16`, `isAssistantStateName(name)` (1-64 UTF-16 units, equals its trim, no C0/DEL, not `__proto__`/`constructor`/`prototype`; open-keyed for later emotion names), `isAssistantImageKey(value: unknown): value is string` (`CHAR_META_ASSET_PATH` on a string; accepts `.png/.jpg/.gif/.webp` alike), pure `resolveAssistantImage(view, state)`: `states.get(state)` -> `states.get('default')` -> non-empty `icon` -> null; null parts skipped; never throws.
2. `assistantStore.ts`: `AssistantImageRefusal = AssistantRefusal | 'bad-key' | 'bad-name' | 'state-limit'`, `AssistantImageWrite = { ok: true, id } | { ok: false, reason }`. `AssistantRefusal` not widened (exhaustive switch in `manager/assistantRefusalText.ts`, union in `memoryRefusalKey.ts`). `setAssistantIcon(id, key | null)`, `setAssistantStateImage(id, name, key | null)` follow `setAssistantPersona`: `liveList()` -> `target()` -> bad key / bad name -> stored `icon` not undefined/`''`/key -> 'unreadable'; stored `states` not a plain object -> 'unreadable'; stored entry under `name` not key-form -> 'unreadable'; a new name when >= 16 own keys -> 'state-limit' (replace/clear allowed). Spread the record, set or delete, empty `states` deletes the field; one `assign(replaceAt(...))`, no await; clearing an absent entry returns ok without assigning. `duplicateAssistant` copies a non-empty view `icon` and the readable `states` entries.
3. New `src/ts/media/imageHeader.ts` (leaf, no imports):
   - `readImageSize(head): { width, height, format: 'png'|'jpeg'|'gif'|'webp' } | null`: PNG IHDR (also the APNG canvas); JPEG marker walk to SOF0-3/5-7/9-11/13-15 (stop at SOS/EOI/overrun); GIF logical screen; WebP VP8/VP8L/VP8X canvas (bytes 24-29, +1). Else null.
   - `countAnimationFrames(bytes, format: 'png'|'gif'|'webp'): number | null` over the whole file (bounded by the passthrough byte cap; every loop step advances at least one byte): APNG = max(acTL `num_frames`, count of `fcTL`) over a chunk walk to `IEND`, lengths above 2^31 -> null; WebP = count of `ANMF` in a RIFF chunk walk (odd sizes padded, end = min(8 + RIFF size, length)), zero -> null; GIF = image descriptors in a block walk (header, LSD, global table, `0x21` extensions with sub-blocks, `0x2C` descriptor + local table + LZW byte + sub-blocks, `0x3B` ends), a frame rect past the logical screen -> null, zero -> null. Overrun or unknown introducer -> null.
4. New `src/ts/process/utility/assistants/assistantImages.ts`:
   - Still limits (unchanged): `SOURCE_MAX_BYTES = CARD_IMAGE_MAX_SOURCE_BYTES` (15 MiB), `HEADER_PROBE_BYTES = 1 MiB`, `SOURCE_MAX_PIXELS = 4096*4096`, `ICON_MAX_SIDE = 256`, `ICON_MAX_BYTES = 128 KiB`, `STATE_MAX_SIDE = 1024`, `STATE_MAX_BYTES = 1280 KiB`, `SCALE_STEPS = [1, 0.75, 0.5]`, `JPEG_QUALITIES = [0.86, 0.76, 0.66]`.
   - Passthrough limits (new): `ANIMATED_ICON_MAX_BYTES = 1 MiB`, `ANIMATED_STATE_MAX_BYTES = 4 MiB`, side caps = the still side caps (256 / 1024), `ANIMATED_ICON_MAX_FRAME_PIXELS = 4 * 1024 * 1024` and `ANIMATED_STATE_MAX_FRAME_PIXELS = 16 * 1024 * 1024` (width * height * frames).
   - `export type AssistantImageExt = 'png' | 'jpg' | 'gif' | 'webp'`. `AssistantImageDeps { decode(blob, signal): Promise<Decoded | null>; draw(source, w, h): DrawnImage | null; save(bytes: Uint8Array, ext: AssistantImageExt): Promise<string> }`, `DrawnImage { opaque; encode(type, quality?); release() }`. Page defaults: `decode` from `chatCardImage.ts`; `draw` = transparent canvas, `imageSmoothingQuality = 'high'`, alpha scan, `canvasToBytes`, release zeroes the canvas; `save` = `saveAsset(bytes, '', 'assistant.' + ext)`.
   - `prepareAssistantImage(file, slot, deps, signal): Promise<{ ok: true, bytes, ext: AssistantImageExt, animated: boolean } | { ok: false, reason: PrepRefusal }>`, `PrepRefusal = 'source-too-large' | 'unsupported' | 'too-many-pixels' | 'animated-too-large' | 'undecodable' | 'aborted'`. Order, all inside the module promise chain (one prep at a time):
     a. `file.size > SOURCE_MAX_BYTES` -> 'source-too-large' (no read).
     b. `head = file.slice(0, HEADER_PROBE_BYTES)` bytes; `readImageSize(head)` null -> 'unsupported'; `width*height > SOURCE_MAX_PIXELS` -> 'too-many-pixels'.
     c. Animation from the shared rule `classifyImage(head, head.length === file.size)` (`media/imageClass.ts`): `animated` -> d; `still` or `undecided` (an APNG whose `acTL` sits past the first MiB) -> still path. Every GIF classifies as animated (imageClass rule).
     d. Passthrough gate, before any decode: side `max(w,h) <= slot side`, `file.size <= slot animated byte cap`; then read the whole file, `frames = countAnimationFrames`, `frames !== null && w*h*frames <= slot frame-pixel cap`. Any failure: APNG/WebP -> 'animated-too-large' (downscaling needs every frame); GIF -> still path (first frame, re-encoded).
     e. Passthrough verify: `deps.decode(file)` (first frame only); null/throw -> 'undecodable'; decoded size must equal the header size or its swap, else 'undecodable'; release. Result = original bytes, `ext` = `gif` / `webp` / `png` (APNG kept as `.png`), `animated: true`. No draw, no encode.
     f. Still path (unchanged): decode -> post-decode `width*height` recheck -> target = `fitWithin(w, h, side) ?? { w, h }` (`fitWithin` returns null when no shrink is needed) -> ladder: opaque -> JPEG qualities at scale 1, then the last quality at 0.75 and 0.5; alpha -> PNG at each scale; first result <= slot byte cap wins; else 'undecodable'. Decoded/drawn images released on every path.
   - `pickAssistantIcon(id, file, deps?, signal?)`, `pickAssistantStateImage(id, name, file, deps?, signal?)` -> `AssistantImageWrite | { ok: false, reason: PrepRefusal | 'save-failed', error? }`: sync pre-check (setter refusals, nothing written), prep, `await deps.save(bytes, ext)`, then the sync setter re-reads the live list (save strictly before assign; a rejected save writes nothing; a refusal after save leaves an unreferenced key for the sweep). No notices.
Stage 2 (roots, transport):
5. `globalApi.svelte.ts` `getUncleanablesSync`: after the charMeta call, `collectCharMetaAssetRefs(db.utilityAssistants, addUncleanable)`.
6. `storage/store2/lists/assetList.ts`: `collectConfigAssets(..., scope: ConfigAssetScope = 'all')`, `ConfigAssetScope = 'all' | 'without-assistants'`; `'all'` walks `db.utilityAssistants`. `deriveConfigAssets`, `legacyList.ts` keep the default.
7. `drive/binAssetSelection.ts`: passes `'without-assistants'`; doc: a `.bin` has no assistant record, so an assistant-only key is not selected; a key another collector names stays held. The fallback paths that write every listed key are unchanged (O3 accepted).
No change: backuplocal.ts, rtb/*, importTree.ts, fastForward/*, imageClass.ts, chatCardImage.ts, canvasEncode.ts, `saveAsset`/`assetKeyFor`.

## Expected files
App: `src/ts/process/utility/assistants/{assistantModel.ts, assistantStore.ts, assistantImages.ts (new)}`, `src/ts/media/imageHeader.ts (new)`, `src/ts/globalApi.svelte.ts`, `src/ts/storage/store2/lists/assetList.ts`, `src/ts/drive/binAssetSelection.ts`. Tests below, plus a type-only fix in `src/ts/process/mcp/folder/tests/folderGrants.test.ts` (an `AssistantView` literal gains `icon`, `states`). Line endings: LF in the index, CRLF in the worktree; preserve per file.

## Invariants and compatibility
- I1 Every key-form string anywhere in `utilityAssistants` (any record, readable or not) is a root in BOTH collectors; sweepParityGuard stays green.
- I2 Setters: whole-list assign, no await between read and assign, spread keeps unknown keys, unreadable values refused never overwritten; only key-form strings stored.
- I3 Save before assign; a failed save writes nothing.
- I4 `.bin` filter mode never selects a key named only by assistants; it still selects one any other collector names.
- I5 Full `.rtb` carries the bytes (any extension); settings-only `.rtb` unchanged.
- I6 Upstream `.bin` import keeps page assistants (overlay) and their roots; upstream data untouched (MC-175); MC-223/MC-774 warning unchanged.
- I7 Peer/fast-forward: generic config field (three-way per field); no special rule.
- I8 Dirty: top-level field replaced whole; config list re-derived on that save.
- I9 MC-350: optional fields, no migration; older fork builds ignore unknown keys.
- I10 No source is decoded unless its header size passes `SOURCE_MAX_PIXELS`; no animated passthrough is decoded or read whole unless it passes the side and byte caps; a passthrough stores the file's exact bytes.
- I11 A stored key's extension matches its bytes' container: `jpg`/`png` from the encoder, `gif`/`webp`/`png` (APNG) from the source format.
- Accepted limitations: no requirement token (an older build's sweep reclaims images after a day); no image count in the left-out line; O3: the `.bin` "select all" fallback (non-store2, unread stub, module stub, selection error) may write assistant-only bytes as unreferenced assets.

## Acceptance scenarios
A1 resolver chain. A2 reader leniency. A3 setters and refusals; unknown keys survive. A4 pick ordering under races. A5 duplicate copies refs. A6 sweep keeps assistant-only images; after delete swept. A7 `.rtb` holds them. A8 `.bin` excludes assistant-only, keeps shared. A9 upstream `.bin` import keeps records and roots. A10 still prep limits. A11 dirty. A12 animated WebP/APNG/GIF within caps stored byte-identical with the right extension, never drawn. A13 oversized animated WebP/APNG refused before decode; oversized or unwalkable GIF stored as a re-encoded still. A14 frame walks bounded and refusing on malformed input.

## Required tests
Reproducer base 2c71d8c8e. Fixtures (MC-329): keys `assets/<64 hex>.<ext>` as `saveAsset` makes them (`hashed()` in sweepParityFixture.ts; ext from `assetKeyFor`); records as `createAssistant` writes them; GC/transport tests build records directly so they run on the base. Image fixtures follow the container specs as the real encoders write them: PNG chunks with real CRC-32, `acTL` before the first `IDAT`, `fcTL`/`fdAT` per frame; RIFF/WebP `VP8X` (flags at byte 20, canvas at 24-29) + `ANIM` + `ANMF` with odd-size padding; GIF89a with global table, NETSCAPE2.0 loop extension, graphic control extensions and LZW sub-blocks. Decode is faked (the native decoder is not exercised; no claim about WebView).

| id | scenario | class | pre-fix base and expected failure | file (extends) |
|---|---|---|---|---|
| T1 | A6 stored config list keeps icon + state key (one `.png`, one `.gif`); unnamed swept (two passes a day apart) | reproducer, DESIGNED NOT DEMONSTRATED | key deleted on pass 2 | new `storage/tests/store2/assistantImageKeepSet.test.ts` |
| T2 | A6 resident-only kept via `residentRefs` | reproducer, DESIGNED NOT DEMONSTRATED | key deleted | same |
| T3 | A6 after `removeAssistantRecord` swept | guard (passes before and after) | passes on base | same |
| T4 | parity: `PARITY_ASSETS.assistantIcon/assistantState/assistantUnreadable` + `parityDatabase().utilityAssistants` | reproducer, DESIGNED NOT DEMONSTRATED | G1/two-pass red | `sweepParityFixture.ts`, `sweepParityGuard.test.ts` |
| T5 | binAssetSelection G1: assistant labels asserted NOT held | guard | passes on base | `drive/tests/binAssetSelection.test.ts` |
| T6 | A8 shared key held, assistant-only not, late top-up adds neither | guard | passes on base | same |
| T7 | A8 full store2 export: no entry for the assistant-only key; shared written once | guard | passes on base | `drive/tests/backuplocalReferencedAssets.test.ts` |
| T8 | A7 `.rtb` referenced set holds icon/state keys incl. `.webp` and an unreadable record's | reproducer, DESIGNED NOT DEMONSTRATED | `holds` false | new `storage/tests/store2/assistantImageRtb.test.ts` |
| T9 | `deriveConfigAssets` names them; `'without-assistants'` does not | first half reproducer, DESIGNED NOT DEMONSTRATED | not named | `charMetaAssets.test.ts` |
| T10 | A9 upstream `.bin` import keeps an assistant with an icon; config list names it | reproducer, DESIGNED NOT DEMONSTRATED | list lacks the key | `binImportAssistants.svelte.test.ts` |
| T11 | A5 duplicate carries `icon` and readable `states` only | reproducer, DESIGNED NOT DEMONSTRATED | copy lacks both | `assistantPersona.svelte.test.ts` |
| T12 | A1 resolver table incl. each O1 name, unknown state, null states, `''` icon | new API | n/a | `assistantModel.test.ts` |
| T13 | A2 reader leniency; `.gif`/`.webp` keys read as keys | new API | n/a | same |
| T14 | A3 setters, each refusal, unknown keys survive, emptied `states` deleted, limit 16 | new API | n/a | new `assistantImages.svelte.test.ts` |
| T15 | A4 rejecting save -> unchanged; rename during save survives; delete during save refused | new API | n/a | same |
| T16 | A10 still prep: byte cap before read; header over cap -> decode not called; unknown -> 'unsupported'; opaque jpg / alpha png; byte-cap boundary; ladder; `fitWithin` null keeps size; release on every path; two preps never overlap (one still, one animated) | new API | n/a | same |
| T17 | `readImageSize`: PNG, APNG, JPEG (APP1 first, SOF2), GIF, WebP VP8/VP8L/VP8X (animated canvas), truncated, SOS before SOF | new API | n/a | new `media/imageHeader.test.ts` |
| T18 | A11 new setters mark the page dirty | new API | n/a | `storage/tests/assistantsDirty.svelte.test.ts` |
| T19 | A14 `countAnimationFrames`: APNG acTL vs fcTL (max), WebP ANMF with odd padding, GIF with extensions; truncated, overrun length, unknown introducer, GIF frame past the screen, zero frames -> null; a declared 2^32-1 length ends without hang | new API | n/a | `media/imageHeader.test.ts` |
| T20 | A12 animated WebP -> ok, bytes deep-equal the file, ext `webp`, decode called once and released, draw never called; APNG -> ext `png`; GIF -> ext `gif`; pick passes `(bytes, ext)` to save and the stored key ends in that ext and passes `isAssistantImageKey` | new API | n/a | `assistantImages.svelte.test.ts` |
| T21 | A13 animated WebP and APNG each over side cap, over byte cap, over frame-pixel cap, frame walk null -> 'animated-too-large', decode not called, nothing read whole past the head when side/byte fail; exact-cap values accepted | new API | n/a | same |
| T22 | A13 GIF over side / byte / frame-pixel cap, or past-screen frame -> still path: draw + encode called, ext `png`/`jpg` | new API | n/a | same |
| T23 | still WebP (VP8X without the flag), still PNG, APNG with `acTL` past the first MiB -> still path | new API | n/a | same |
| T24 | passthrough decode null/throw -> 'undecodable'; decoded size differs from header (not a swap) -> 'undecodable'; swapped accepted; nothing saved | new API | n/a | same |
| T25 | `assetKeyFor(hex, 'assistant.' + ext)` for every `AssistantImageExt` matches `CHAR_META_ASSET_PATH` and ends `.<ext>` | guard | passes on base | `assistantImages.svelte.test.ts` |
Also run unchanged: `binExportAssistants.svelte.test.ts`, `assistantsKind.test.ts`, `assistantStore.svelte.test.ts`, `assistantDelete.svelte.test.ts`, `characterMetaRefs.test.ts`, `media/avatarThumb.test.ts` (imageClass unchanged); `upstreamUncleanablesMirror.ts` must NOT gain assistant roots; `pnpm check`.

## Mutants to kill
| M | change | must fail |
|---|---|---|
| M1 | drop the `getUncleanablesSync` call | T2, T4 |
| M2 | drop the `collectConfigAssets` assistants walk | T1, T4, T8, T9 |
| M3 | `selectBinAssets` passes `'all'` | T5, T6, T7 |
| M4 | `'without-assistants'` also skips characters/personas | T6, T7 |
| M5 | default scope `'without-assistants'` | T1, T8, T9 |
| M6 | walk only readable records' `icon`/`states` | T4, T8 |
| M7 | duplicate omits `states` | T11 |
| M8 | setter builds a fresh record | T14 |
| M9 | setter overwrites a non-key `icon` / non-object `states` / non-key entry | T14 |
| M10 | limit `>` for `>=` | T14 |
| M11 | name rule accepts `__proto__` | T14 |
| M12 | resolver skips `default` | T12 |
| M13 | pick assigns a list read before `await save` | T15 |
| M14 | assign before save | T15 |
| M15 | source pixel guard after decode | T16 |
| M16 | JPEG for a non-opaque image | T16 |
| M17 | `<` for `<=` on the still byte cap | T16 |
| M18 | prep queue removed | T16 |
| M19 | JPEG walk ignores SOF2 | T17 |
| M20 | animation ignored (every source to the still path) | T20 |
| M21 | APNG saved with ext `apng` | T20 |
| M22 | oversized animated WebP/APNG falls to the still path | T21 |
| M23 | oversized GIF refused instead of the still path | T22 |
| M24 | frame-pixel cap check removed | T21, T22 |
| M25 | passthrough re-encodes or returns a copy that differs | T20 |
| M26 | passthrough side/byte gate after decode | T21 |
| M27 | WebP walk ignores odd padding | T19 |
| M28 | GIF walk does not skip extension sub-blocks | T19 |
| M29 | passthrough skips decode verify or the size check | T24 |
| M30 | `<` for `<=` on the animated byte or side cap | T21 |
| M31 | APNG frames from `acTL` only (no `fcTL` count) | T19 |

## Numbers (Note 9 floor; decoded frame = w*h*4)
- Source pixel cap 16.8 MP -> at most 64 MiB decode, checked from the header first (camera 12 MP passes; 50 MP refused).
- Still prep peak about 64 MiB bitmap + 4 MiB canvas + 4 MiB `getImageData` + ~3 MiB output + 1 MiB head. Passthrough prep peak: 1 MiB head + <= 4 MiB file + one first frame <= 4 MiB (1024^2).
- Display, worst case if a browser keeps every decoded frame (UNCERTAIN, not traced in Chromium/WebKit source): animated icon <= 4 MP*4 = 16 MiB (64 frames at 256^2, 256 at 128^2); animated state <= 64 MiB (16 frames at 1024^2, 64 at 512^2). Still icon 256 KiB, still state 4 MiB.
- Stored per assistant at most 1 MiB + 16 * 4 MiB = 65 MiB if all animated (typical far less). Byte and frame numbers are soft bars; the pre-decode pixel/side/byte gates and serialization are binding.

## Risks and trade-offs
- R1 Lockstep roots (T1/T2/T4). R2 too-wide `.bin` exclusion (M4). R3 over-protection of key-form text: harmless.
- R4 O3 fallback ships assistant-only bytes (accepted).
- R5 New hostile-input parsers (size header, three frame walks): bounded loops, refuse rather than guess; AVIF/HEIC/BMP/SVG 'unsupported'; AVIF sequences never pass through.
- R6 `getImageData` throw -> 'undecodable'.
- R7 Older-build sweep (no token, ruled).
- R8 `avatarThumb` keep-set does not know these keys; regenerable cache only.
- R9 Passthrough trusts the container: a GIF/WebP whose later frames are corrupt is stored (first frame verified only); the display shows what the browser can. A stored original may carry metadata (EXIF/XMP chunks) the re-encode would have dropped; it stays local except in a full `.rtb`.
- R10 A GIF within caps is stored as GIF even with one frame (imageClass calls every GIF animated); a single-frame GIF is small, so no special case.
- R11 Many animated icons on screen at once multiply the frame memory; the UI ticket decides how many animate (O6).

## Finding dispositions (revision only)
- O1 state key spelling: ADDRESSED. `ASSISTANT_STATUS_NAMES` fixed to the ruling, `default` fallback, no prefix; T12 covers each name.
- O2 animated sources: ADDRESSED. Keep animated: original-byte passthrough (step 4c-e), caps, refusal/fallback split, ext rule, widened `save` ext; T19-T25, M20-M31.
- O3 `.bin` select-all fallback: ADDRESSED as an accepted limitation (Invariants, R4).

## Premises
- P1 `.bin` early selection on the page db, late on the export tree without `utilityAssistants`: REOPENED in r1 (binAssetSelection.ts:47-86, backuplocal.ts:123-138, :417, :1928); not reopened in r2.
- P2 Root sites and walker: REOPENED in r1 (globalApi.svelte.ts:2179-2327, assetList.ts:184-249, characterMetaRefs.ts:14-44); `CHAR_META_ASSET_PATH = /^assets\/[A-Za-z0-9_-]{1,128}\.[A-Za-z0-9]{1,16}$/` accepts gif/webp: REOPENED r2 (characterMetaRefs.ts:14).
- P3 Setter pattern, duplicate allow-list; P4 reader and exhaustive refusal switch; P5 fast-forward generic; P6 import overlay: REOPENED in r1 (cited in PLAN.md); not reopened in r2.
- P7 Key extension comes from the file name: last dot segment if 1-16 ASCII alnum, else `png`: REOPENED r2 (globalApi.svelte.ts:388, :437, :517-533). So `assistant.gif|webp|png|jpg` give those extensions.
- P8 `chatCardImage.decode`: `createImageBitmap` with an Image fallback, abort-safe, returns `{source,width,height,release}`; no pixel check of its own (the 40 MP check is in `encodeAvatar` after decode): REOPENED r2 (chatCardImage.ts:29-34, :73-117, :144). First-frame-only decode of an animated source is per the HTML spec, not verified in WebView source: UNCERTAIN.
- P9 `classifyImage`/`isAnimatedImage`: GIF always animated, APNG = `acTL` before `IDAT`/`IEND`, WebP = VP8X first chunk with flag 0x02 at byte 20, prefix mode may answer `undecided`: REOPENED r2 (imageClass.ts:16-62, :126-165, :175-201).
- P10 `fitWithin` returns null when the long side already fits: REOPENED r2 (portraitDisplay.ts:56-59). `canvasToBytes` png/jpeg only and `CARD_IMAGE_MAX_SOURCE_BYTES = 15 MiB`: REOPENED r2 (canvasEncode.ts:24, chatCardReadGate.ts:17).
- P11 `.rtb` closure via `configAl`, generic dirty tracking, sweep age rule: INHERITED FROM SIZING.

## Open items
- O4 (not blocking) `icon` exists on every `utilityAssistants` record, not only Utility. INHERITED FROM SIZING.
- O5 The Orchestrator copies this file to Agents/stages/2336/PLAN.md.
- O6 (UI ticket, not this PR) how many animated images animate at once and whether `animated-too-large` gets its own copy; the engine returns the reason only.
Artifacts: `%TEMP%\avatars\PLAN-r2.md` (this file). No repository file written; no command run besides reads.
