# STAGE_HANDOFF: #2506 F4 (native `.rtb` restore: sealed key handoff)

Next: #2507 F5 (device rows), #2546, #2545, #2566 (native inflate, cut here). Refs #2396, #2111, #2462, #2150. Base `441e20a1c`. Start the next stage only after the maintainer is asked (MC-3621, MC-3622).

## What F4 delivered

- Rust (`native_rtb_restore.rs`, `rtb_native.rs` visibility, `lib.rs`): `open_with` sniffs the 8-byte sealed magic (short or other prefix = plain); a `SealedLocked` job refuses `plan`; new command `native_rtb_restore_unseal(job, key, chunkSize, headerLen, plainSize)` (key in `Zeroizing` first, `catch_unwind`, header re-read from the fd and compared with the page's values, last chunk authenticated before any swap, single use, only in `opened`); `SealedSource` (AES-256-GCM per chunk, nonce and last flag as `decryptingSource.ts`, `Zeroizing` buffers, bounded LRU cache, failed chunks never cached); auth failure is `corrupt{sealed-auth}` and never reaches a final name; every refusal now drops `job.source`.
- Page: `NativeKeyHandoff` (ECMAScript `#private`, off-heap 32-byte store, `take()` once, `wipe()` idempotent), `openSealedRtb` builds it only for a content link (`keepNativeKey`), plan carries `nativeSealed`; `runNativeRtbAssets` unseals after open and before the first page; any unseal refusal closes the job and falls back to the in-page copy; wipes on cancel-before-lock, catch, verify ends, null link, copy end and the entry backstop.
- Out of scope: native inflate (MC-14581, #2566): a sealed file with a deflated asset still copies in the page and the handoff is wiped. No `en.ts` keys, no Cargo changes.

## Decisions, gates, evidence

- MC-14580 (key window accepted), MC-14581 (inflate scope cut) in `Agents/mc/nativerestore4.md`.
- Gate 1: r1 REJECT (3 substantive from the reviewer; advisor "proceed with named changes", S1 `#private`), plan rev 3, r2 EDITORIAL. Gate 2 `opus-reviewer`: EDITORIAL, 0 substantive; its editorials (stale comments, two test-name and vacuous-test items, `payloadKey` placement, final newlines) were fixed.
- Tests: `cargo test --lib native_rtb_restore` 79 passed, `rtb_native` 44 passed (S1 report); 23 vitest files 639 passed after the editorial fixes; `svelte-check` 0 errors (8 GB heap).
- Mutants: Rust MK1..MK21 killed 20/21; MK13 (`unseal_tried` and `plan_last` guards) survives: the envelope and `Opened` state checks already refuse the same inputs, so those two guards are defense in depth against a concurrent unseal; Gate 2 also lists race/timing guards G13, G14, G16 as untested (the page awaits every command in sequence). MK10b (duplicate check in `remember`) survives, performance only. Page mutants 12/12 after one test strengthened (MP11 equivalent to the copy `finally`).

## Device claims OWED to F5 (#2507, not run)

Synthetic sealed `.rtb` (known test password) restored by the native route on a Note 9 through leases: hidden past 70 s and screen off, commit on return; `adb logcat` dump grep for the test key in hex and base64 finds nothing (Console messages reach logcat); reload mid copy shows the reattach card and finishes; RSS during the copy (cache up to 8 chunks); MiB/s sealed against plain; a refused unseal logs only the code. F2's pending claim (logcat `Restore line shown`, `dumpsys power`) also on a sealed restore.

## Limitations

- Page wipes are hygiene on the live store, not zeroization; residual unzeroable copies (base64 string, IPC body, Java String, serde value) accepted by MC-14580. The raw key window in the page lasts from unlock through the confirms (minutes), longer than the export's.
- Tauri's `tracing` feature records IPC bodies and must stay off (comment beside the command).
- `SealKey::new` stack temporaries are not wiped (same as the export).
