# #1145 stage S handoff: device-storage-full text (TypeScript only)

Base: origin/main `e7029c078`. Branch `claude/1145-s`. PR: `Refs #1145` only (the issue stays open; #1185 is a separate follow-up, not closed, no surfaces built here).

## Completed

- `src/ts/storage/appStorageFull.ts`: `isDiskFullFor(family, error)` (pure) and `isAppStorageFull(error)` (reads `osType()` in a try/catch). End-anchored `/\(os error (\d+)\)\s*$/`, localized text never read, the error or its direct `cause` one level down. Sets per family (MC-6609): android/linux {28, 122}; macos/ios {28, 69}; windows {112, 39, 1295}; any other family none.
- `rethrowStorageFull` (`globalApi.svelte.ts`) gains one arm after the browser-quota arm: `AssetStorageFullError(language.assetSaveDeviceStorageFull(displayName), { cause })`. It reaches `saveAssetBytes` (small writes) and `saveAssetFromPieces` (chunked writes). `AssetStorageFullError` and `AssetSourceChangedError` still pass first; other errors unchanged.
- `writeInlay` (`inlays.ts`) gains the same arm (plain `Error` with the raw error as `cause`, like its quota arm).
- `en.ts` key `assetSaveDeviceStorageFull(fileName)`; the translator wrote the 7 locales (localeParity passes).

## Tests

- `appStorageFull.test.ts`: table of family x number (33 cases), cause depth, suffix anchoring, unknown/prototype family names, missing OS plugin.
- `assetPieceSave.test.ts`: Android piece-writer disk-full, Windows wrapped cause plus small-write `saveAsset`, other-family numbers and browser quota unchanged, mid-asset chunk failure (changed from the raw text to the new text) plus an `os error 5` guard.
- `inlays.test.ts`: `postInlayAsset` disk-full (Android 28, Windows 112), Linux 39 stays raw, browser quota keeps its text.
- Reproducers are red on the base: with the two source files reverted, 5 tests fail.
- Source-scan set (readFileSync files, areaParts, StudioPresetAdvancedForm provider, localeParity, fieldRegistry) plus the three files above: 170 files, 5994 passed, 3 skipped. svelte-check: 0 errors.

## Gaps and notes for #1185 and later stages

- A real ENOSPC is not demonstrated on a device; the tests use the producers' exact string shapes. Device rows: none.
- #1185 needs: `isAppStorageFull(error)` / `isDiskFullFor(family, error)` from `src/ts/storage/appStorageFull.ts` and the key `language.assetSaveDeviceStorageFull(name)`. The DB save dialog and restore/copy inlay writers (`inlayCopy.ts`, `rtbRestoreCopy.ts`, `inlayBackupImport.ts`) are untouched.
- Stage B's native `storageFull` should build the same `AssetStorageFullError(language.assetSaveDeviceStorageFull(name), { cause })`.
- Korean proposal (maintainer's to edit): 기기 저장 공간이 가득 차서 "${fileName}" 파일을 저장하지 못했습니다. 아무것도 저장되지 않았으며 기존 데이터는 그대로입니다. 이 기기에서 공간을 확보한 뒤(예: 오래된 채팅, 캐릭터 또는 백업이나 다른 파일 삭제) 다시 시도하세요.
- Next stage: G0 (device row, no code).
