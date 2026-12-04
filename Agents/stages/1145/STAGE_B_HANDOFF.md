# #1145 stage B handoff: page wiring, `assetKeyFor`, MEASURE meter, `AssetInput` opt-in

Date: 2026-12-04. Branch `claude/1145-b`, based on origin/main `215978d8f` and rebased on the latest main before the push. PR: `Refs #1145` only. Stage C and the MC-6605 go/no-go are still open, so the issue stays open. Plan: `PLAN.md` "Stage B" with amendments A1-A5. The plan was not redesigned, so no Gate 1 re-check was needed.

## Completed

- `storage/store/contract.ts`: optional `PieceWriter.fillFromNative`, with the request, window, timings and result types.
- `storage/tauriByteTransport.ts`: `fillFromNative` on the Tauri chunk writer, Android only.
  - Sequence: empty non-last chunk 0, then `native_asset_fill`. On `ok` the offset becomes `length`, and `finish(key)` sends the empty last chunk at that offset.
  - It returns `{kind:'ok', length, digest, timings}` or `{kind:'failed', status}`; `invoke` and `malformed` cover rejections and bad answers. On failure it removes the temp, sends `abort_chunked`, and marks the writer failed, so a later `write` or `finish` throws.
  - It throws, before any invoke and without touching the temp, in these cases: desktop kind; a closed or failed writer; a pending piece; a nonzero offset; a fill already begun. The begun flag is set before the first await, which is stage A's Gate 2 F4.
  - `write` after a fill throws.
- `globalApi.svelte.ts`:
  - Exported `assetKeyFor(digestHex, fileName)`, now used by `saveAssetBytes`, `saveAssetFromPieces` and the native branch. The two old rules were identical: last dot segment, `/^[A-Za-z0-9]{1,16}$/`, `png` default.
  - `saveAssetFromBlob` is split into an entry (limit check, meter record) and `saveBlobByRoute`.
  - The native branch runs after the limit check and the openWriter/threshold gate, for `isTauri && isAndroidTransport() && isPickedFile(blob)`, unless the MEASURE route switch is `off` (reason `forcedOff`).
  - Piece size: `options.pieceBytes ?? (MEASURE ? assetPieceBytesKnob() : null) ?? BLOB_PIECE_BYTES`.
- New `storage/pickedNativeSource.ts`:
  - Arm and register the pick in a `WeakMap<File, PickedSet>`. The registered list is the unfiltered chooser list, which matches the host's link count and order.
  - One memoised `importPickTakeAll` per set. A count mismatch sends the whole pick to the page route.
  - Lookalike exclusion: files of at least 16 MiB with equal size and equal bytes at every `sampleOffsets` window are excluded, both members of the pair.
  - `disabled` after the first native failure; a fill already running is not stopped.
- New `storage/nativeAssetSave.ts`: `attemptNativeSave` follows PLAN steps 1-7.
  - It sends the 8 `sampleOffsets` windows.
  - The `asset` choke point is held around the writer part, and note runs before finish.
  - `storageFull` throws the stage S device-storage text with no page retry.
  - Every other failure disables the set and falls back to the page route.
- New `storage/nativeAssetMeter.ts` (MEASURE only):
  - Knobs `risu-measure-native-asset` (`off`) and `risu-measure-asset-piece` (`4`/`8`, returned in bytes).
  - Global `__risuAssetSaveMeter` with `last()/all()/reset()` and a ring of 1000.
  - One record per call that reaches route selection: `{route, reason, size, pieceBytes, key, outcome, ms, rust}`.
- `util.ts`: `selectSingleFileObject` and `selectMultipleFileObjects` take `{ nativeSource: true }`. The picker is armed only for opted-in callers on Android.
- `ChatScreens/AssetInput.svelte` is opted in. No other picker is (stage C).
- `storage/tests/tauriChunkFake.ts`: `native_asset_fill` emulation (size and window checks, temp state, node:crypto digest, fixed timings, injected faults, hold gate).

## Deviations from PLAN.md stage B (named; accepted at Gate 2)

- `attemptNativeSave` takes a `storageFullError` dependency, which avoids an import cycle with `globalApi`. The text is identical to `rethrowStorageFull`.
- `attemptNativeSave` itself refuses a file below 16 MiB (`belowThreshold`), as defence in depth.
- `forcedOff` is recorded only for a save that was eligible for the native route; an ineligible save records `reason: null`.
- Native records carry `pieceBytes: null`.
- The writer makes the invoke itself instead of taking a `fill` callback, which is an equivalent seam.
- PB10 has no router test. `backupRouter.ts` and `hostBridge.ts` are unchanged.

## Tests

- New: `tauriByteTransport.nativeFill.test.ts` (WF1-WF4, F4 re-entrancy after `started` and in the same turn), `nativeAssetMeter.test.ts` (AM1, ring), `pickedNativeSave.test.ts` (PB1-PB15, AM2-AM6, unfiltered-list guard, equal-size swapped-link window guard). `assetPieceSave.test.ts` gains the PB2 page-route key cases.
- Targeted set (pickedNativeSave, nativeFill, nativeAssetMeter, assetPieceSave, tauriByteTransport): 204 passed.
- Source-scan set before the push: 177 files (every test calling `readFileSync`, areaParts, StudioPresetAdvancedForm provider, localeParity, fieldRegistry, the new tests); 6017 passed, 3 skipped.
- svelte-check (8 GB heap): 0 errors, 5 pre-existing warnings in 3 files, none in a changed file.
- Classes: PB1 is a regression reproducer, shown failing with the native branch disabled (not run on the base, where the test cannot compile). PB2, PB7, PB8 and PB10 are compatibility guards. Everything else is a guard.
- Mutants: B2 killed 24 of 26 (2 equivalent: the double MEASURE gate at the call site). After Gate 2, the window and same-turn re-entrancy mutants (R1, R6, R7) and the page-side length check (R4) are killed. Known survivors are listed in the Gate 2 round 1 report (F3: equivalent or defence in depth).

## Gate 2

Contracts: asset-lifecycle, persisted-read-write-gc, security-boundary; a fresh opus-reviewer each round.
- Round 1: [REJECT]. F1: no test pinned the 8 windows sent to the fill; with zero windows, equal-size swapped links would store the wrong bytes (reproduced in scratch). F2: the begun refusal during chunk 0 was untested. Both were fixed with tests only; the reviewer found no code defect.
- Round 2: [APPROVE], no findings.
- Reports are outside the tree: `%TEMP%\risu-b715\b1145\g2\gate2-report-1.md` and `gate2-report-2.md`.

## Device rows (MC-6605, MC-6609): run on 2026-12-04

Findings: `Agents/Findings-2026-12-04-1145-b-db-rows.md`. Build: the release MEASURE APK of `84953a042` (unsigned sha256 `C3981670...BA12D`; installed signed with the test key, sha256 `AB5B8F67...6BD8`) on Note 9 phone 2, with a synthetic profile. Every value was read from `__risuAssetSaveMeter` over CDP by value. Maintainer rulings for the runs: MC-7320 (adb taps on the picker) and MC-7321 (the two in-app toggles).

- **DB-6, the go/no-go: PASS.** Median native time was 359 ms against 10945 ms for main's default page route (4 MiB pieces), a ratio of **0.033** (the limit is 0.5). The 8 MiB page route took 7352 ms (ratio 0.049, recorded for margin).
- **DB-1: PASS.** Single and 3-file picks on Documents, and a single file on the media provider, all took the native route with `reason` null.
- **DB-7: PASS.** Order, size and key match each picked file.
- **DB-4: PASS.** Three 64 MiB files, all native.
- **DB-2: PASS.** A forced page-route save and the native save gave the same key.
- **DB-3: PARTIAL.** A 256 MiB native fill finishes in about 1.2 s, and the page-side reload hook did not intercept it, so no reload mid-fill was achieved. No `risu-write-*` temp was left after the save or after a cold start.
- **DB-5: RAN.** A 256 MiB native save completed with the screen sent to sleep; no wake lock was held. The overlap with the fill is not established.

The F9 text from the plan still governs a failure, but the rows passed. If DB-6 had failed, B would be parked, and A and K would stay merged but unreachable until the maintainer ruled on a revert.

## Unresolved

- DB-3 never observed a temp file mid-fill. The reload-loses-the-save outcome is accepted under MC-6602, and the fill window is about 1.2 s for 256 MiB.
- D1 (no knob or global names in a non-MEASURE bundle) was not run; it is optional.

## Next stage

C: opt in `ModuleMenu.svelte`, `CharConfigPanel.svelte` (two sites) and `studio/assets/filePicker.ts`. Tier 1, native Sonnet gate, rows C-1..C-4. It starts only after B merges and after the maintainer is asked (MC-3621, MC-3622).

Notes for C's device rows, from B's runs:
- The profile on phone 2 now has "Use Chat Sticker" and "Show Unrecommended Settings" on.
- The picker's multi-select needs a long-press (`input swipe x y x y 800`) and then the "Select" text at the right of the "N selected" bar.
- Patching `window.__TAURI_INTERNALS__.invoke` from CDP does not intercept the app's calls.
