# STAGE_HANDOFF: #2504 F2 (native `.rtb` restore: wake lock chain, restore card)

Next stages: #2505 F3 (page route), #2506 F4 (sealed key, deflated), #2507 F5 (device rows). Refs #2396, #2111, #2462, #2150. Base `92e3b4249`. Start the next stage only after the maintainer is asked (MC-3621, MC-3622).

## What F2 delivered

- Rust (`lib.rs`, `native_rtb_restore.rs`): JNI exports `nativeRestoreCopiedBytes` and `nativeRestorePlannedBytes` (atomics only, `catch_unwind` to -1); the F1 `dead_code` allows replaced by `cfg_attr(not(android))`.
- Kotlin: `nativeJobBytes(import, export, restore)` third term (no default parameter); the existing `NativeImportKeepAlive` policy now also takes the wake lock from the restore job's own counter (MC-14291) and defers a page stop while it copies; lock tag unchanged (`risutanium:nativeImport`).
- Restore card (MC-14440..14444): title `Restoring backup: N%` with a determinate bar (`Restoring backup` plus an indeterminate bar while no percent is known), no Stop action, no chronometer or avatar, shown for the whole native copy, wins over a reply card; the page card returns when the copy ends. Reposted by a 2 s check armed from the built card.
- `NoticePostGate`: no notification before the first successful `startForeground` or after the instance's first stop request (six stop sites mark it; gate sits in `repost()`, the one notify site). Shared-cause correction under MC-091: the same stop-to-`onDestroy` window existed for the count and stopping checks.
- Strings `keepalive_restore_percent` / `keepalive_restore` in all eight `res/values*` folders (MC-14446; phone language, not app language).
- Tests: `NativeImportKeepAliveTest` (T1..T6), new `NativeRestoreLineTest` (T7..T17), new `NativeStreamsLinkageTest` (T18, JNI names vs `lib.rs`).

## Pending claim for F3's first device run (BLOCKING, O2)

On a minified `.measure` release build during a real restore copy: (1) logcat `Restore line shown` once, `Restore line ended` at the end; (2) `dumpsys power` shows `risutanium:nativeImport` held during the copy and not after; (3) the percent is low at first sight and higher later (rules out swapped exports); (4) no `Native restore progress unavailable` warning; (5) optionally `llvm-nm -D` on `libalib.so` shows both symbols. Nothing starts a job until F3, so F2 cannot run it. F5 also observes: swipe-away of the card on Android 14+, screen-off pause after the lock stall release.

## Carried rules for F3

- The page keeps its `restore` busy kind in flight while the native job copies (service not stopped mid-copy).
- A chat reply, utility or speech running during a restore loses its card and Stop until the copy ends (MC-14444); F3 decides what may run alongside a restore.

## Limitations and leftovers

- Stalled copy keeps the frozen percent with no Stop until the activity ends (MC-14445, scope cut; follow-up #2528, related #2522).
- T18 runs in CI only when the PR touches `src-tauri/gen/android/**` (`ci-relevance.sh` `is_android` lacks `src-tauri/src/*`). A later lib.rs-only rename would skip it. Leftover for lane A: add `src-tauri/src/lib.rs` to `is_android` with a row in `ci-relevance.test.sh`.
- Plan row T7 "1/3 gives 0" was wrong (floor is 33); the test asserts 33.
- The policy poll can still fire between a stop request and `onDestroy` (existing, bounded).
- The whole-suite run in the scratch copy showed one `RendererLossTest` failure (stale generated wry sources there); CI is the full run.
