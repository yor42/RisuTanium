# #1185 handoff: device-storage-full text for the database save dialog and inlay restore

Base: origin/main `fea16cec3`. Branch `claude/1185-diskfull`. PR closes #1185. No new MC entry: the ruling is MC-6603 / MC-6609.

## Completed (message selection only; no class, wait, threshold, commit-order or halt change)

- `peerUi.ts` `describeSaveFailure(error, attempts, storageFull, deviceFull = false)`: on the closing fallthrough row only, `deviceFull` shows `language.saveDeviceStorageFull` (toast at attempt 1, alert when attempts > 4, no raw error), wait stays 1000 ms. Quota, edited-module, not-flushed, commit-refused and codec rows win first and are unchanged. `saveFailureClassOf` and `saveFailureStore` untouched (a disk-full failure keeps class `other`).
- `globalApi.svelte.ts` `showSaveFailure` passes `isAppStorageFull(error)` (reused from stage S, not duplicated).
- Inlay restore: new skip reason `deviceFull` in `inlayBackupImport.ts` (`writeGroup`) and `rtbRestoreCopy.ts` (`copyInlay`); `skippedNoticesOf` (`backuplocal.ts`) shows `language.restoreInlaysDeviceFull`. The restore still continues and skips the inlay as before; only the notice text differs.
- `inlayCopy.ts`: untouched, it only logs to the console (no user text to replace).
- en.ts keys `saveDeviceStorageFull`, `restoreInlaysDeviceFull`; 7 locales by the translator.

## Tests

- Extended `reportFailure.test.ts`; new `inlayBackupDeviceFull.test.ts`, `rtbRestoreDeviceFull.test.ts`, `skippedNoticesDeviceFull.test.ts`: 74 tests, 13 reproducers red on the base, 61 guards.
- Source-scan set plus touched files: 172 files, 6040 passed, 3 skipped. `pnpm check` (8 GB heap): 0 errors.

## Gaps

- A real ENOSPC is not device-demonstrated; tests use the producers' string shapes. Device rows: none.
- The `showSaveFailure` call that passes the flag is a one-line wiring not covered by a test; `describeSaveFailure` is.

## Korean proposals (maintainer's to edit; provisional strings are in ko.ts)

- saveDeviceStorageFull: 기기 저장 공간이 가득 찼습니다. 이 기기에서 공간을 확보하세요(예: 오래된 채팅, 캐릭터 또는 백업이나 다른 파일 삭제). 가장 최근 편집 내용을 아직 저장하지 못했으며 앱이 계속 다시 시도합니다.
- restoreInlaysDeviceFull: 백업을 복원했지만, 기기 저장 공간이 가득 차서 인레이(채팅 이미지, 영상, 오디오, 서명) N개는 복원되지 않았습니다. 이 인레이를 사용하는 채팅에서는 해당 항목이 누락된 것으로 표시됩니다. 이 기기에서 공간을 확보한 뒤 백업을 다시 복원하면 되살릴 수 있습니다. 건너뛴 항목:
