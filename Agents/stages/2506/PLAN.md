STATUS: PLAN READY

# #2506 F4 plan rev 3: native `.rtb` restore of sealed files

For `Agents/stages/2506/PLAN.md` in worktree `nativerestore4` (base `441e20a1c`); replaces rev 2 whole. Tier 2, critical and security contract: Gate 1 with `senior-advisor`, Gate 2 `opus-reviewer` xhigh. Binding: MC-14580 (product ruling: page holds the raw payload key until the native job takes it; residuals accepted), MC-14581 (scope cut: native inflate deferred, #2566). Labels: SOURCE-READ (file:line at `441e20a1c`, reopened for rev 3), INHERITED (reviewer/advisor reads or F1..F3 plans).

## Summary

- A sealed `.rtb` (envelope v1) on an Android content link gets the native asset copy. The page keeps the 32-byte payload key in a `NativeKeyHandoff` (`#private` field) from unlock until one new command, `native_rtb_restore_unseal`, takes it.
- Rust sniffs the magic at open (short or other prefix: plain; only an I/O error is `open-failed`); a sealed job refuses `plan` until unsealed. Unseal reads the header from the fd, checks the page's expectations, authenticates the last chunk and wraps the source in a `SealedSource` that owns the boxed ring key (wiped on drop, as the export's `SealKey`).
- Per-chunk AES-GCM as `decryptingSource.ts`; an auth failure anywhere in an entry is `corrupt{sealed-auth}`, the final name is never written.
- The key dies with the job's source: terminal states, every refusal, close, replace. Every page exit wipes the handoff, including a cancel between the last confirm and the lock.
- Deflated assets stay on the in-page copy (MC-14581); sealed plus deflated declines before `open_uri` and wipes (NP-D1). No new strings, no dependency change.

## Requirements and scope

In: sealed `.rtb` in the native copy (MC-14290, MC-14292); key custody (MC-14292, MC-14580); routing and fallback; tests; mutants. Out: native inflate (MC-14581, #2566), boot and first-run restore (MC-14520, #2545), #2546, #2522, #2528, #2521, device rows (F5, #2507). Unchanged: F2 (MC-14291, MC-14293), F3 custody rules 1-8.

| Id | Decision | Basis |
|---|---|---|
| D1 | Hand the payload key, not the master (the master also yields the commitment key) | keys.ts:22-35 |
| D2 | Base64 argument, `Zeroizing` on arrival | rtb_native.rs:1199-1209 (precedent) |
| D3 | Rust reads the header itself; page `chunkSize`, `headerLen`, `plainSize` are expectations. `headerLen` (bytes 36..39) is outside the key-bound part 0..35, so its compare is required | format.ts:23-25, :138; keys.ts:18-19 |
| D4 | One unseal per job, in `opened`, before any plan page | MC-14292 |
| D5 | Unseal errors follow F3's plan phase: listed refusal codes close then fall back; `noJob`, `badState`, anything else close-or-hand-over then throw | nativeRtbRestore.ts:295-296, :362-380 |

Amends the F1 sketch `unseal(job, key, header, chunk_size)` (2503 PLAN, INHERITED): expectations, not header bytes.

## Approach and stages

### S1 Rust

- `Job` (:191-210) gains `envelope: Plain | SealedLocked | SealedOpen` and `unseal_tried`. `install` (:461-493) takes the envelope; its one direct test call (:2505) passes `Plain`.
- `open_with` (:627-648): after the size check (:644), `read_full_at` (:97-111) of `min(8, size)` bytes at 0: `Err` -> `open-failed`; fewer than 8 bytes or not the magic (format.ts:16) -> `Plain`; the magic -> `SealedLocked`. F1 open and busy tests stay unchanged and pass (7-byte :1978-1995; 4-byte `open_job` :1525). Hooks armed before open (`on_read`, `fail_read_from`, `interrupt_once`, :1404-1419) now also see the offset-0 sniff; the coder checks each rig that arms one before open (O3).
- `Slot::plan` (:499-537): a `SealedLocked` job is refused `unsupported` before `ingest_page`. Every refusal drops `job.source`, plain jobs too: `plan` (:511-515), `startable` `badPlan` (:1146-1150).
- `unseal_core(slot, token, key_b64, chunk, header_len, plain_size)` under `catch_unwind` (as `guarded`, rtb_native.rs:874-878):
  1. Lock: token (else `noJob`); `Opened`, `SealedLocked`, `!unseal_tried`, `plan_last == None` (else `badState`); set `unseal_tried`; clone the source; unlock.
  2. No lock: `decode_exact::<32>` (rtb_native.rs:880-883) into `Zeroizing<[u8;32]>` (else `sealBad`). Read bytes 0..76: magic, version 1 (format.ts:107), flags 0 (:117), aead 1 (:121), bytes 13..15 zero, chunk in 64..=16 MiB and equal, `headerLen` in 80..=65536 (policy.ts:25-28), equal and <= size; layout as `layoutOf` (format.ts:280-301); plaintext length equal (else `sealHeader`). `SealKey::new` (else `sealBad`); open the last chunk with the last flag in a `Zeroizing` buffer (fail `sealAuth`; I/O or short read `sourceRead`).
  3. Lock: same token, `Opened`, `SealedLocked`: `job.source = Arc::new(SealedSource{..})`, `SealedOpen`, reply `{sealed:true, size:<plaintext>}`; else drop it inside the lock, `noJob`/`badState`.
  - A step-2 refusal or panic (mapped to `internal`) takes its own lock section: if token and `Opened` still hold, job `refused`, failure `{plan, <code>}`, `source = None`. Key locals drop before the reply, also on unwind.
- Command `native_rtb_restore_unseal(job, key, chunkSize, headerLen, plainSize)`: `spawn_blocking`, `Zeroizing::new(key)` first, with a comment that Tauri's `tracing` feature records IPC bodies (tauri 2.12.7 `ipc/protocol.rs:64-70`, INHERITED) and must stay off for both key handoffs (N5). Registered beside lib.rs:1090-1095.
- `SealedSource: RestoreSource` (:74-78): `len()` plaintext; `stamp()` inner. `read_at` serves up to one chunk end. A chunk comes from the cache or is read as `chunk+16` bytes into a full-size `Zeroizing<Vec<u8>>`, opened with `open_in_place` (ring 0.17.14, INHERITED) and `chunk_nonce(i, i == n-1)` (rtb_native.rs:187-192); length must match the layout. Failure: `io::Error(InvalidData, SealedAuth)`, never cached. Cache: LRU `Mutex<Vec<(u64, Zeroizing<Vec<u8>>)>>`, `entries = clamp(32 MiB / chunk, MAX_WORKERS + 1, 8)` (N2; :723); decrypt outside the lock. Test counter `decrypts`.
- `process_entry` (:898-1001): one classifier for the local header (:915), name (:928) and body piece (:966-972) reads: `SealedAuth` -> `run.corrupt(item, "sealed-auth")` (re-stamps, :836-844), else `sourceRead`; the piece records `Why::SealedAuth` (:768).
- `start` (:1160-1234): every early return of the second lock section (:1177-1196) does `drop(source)` before the guard drops (E7).
- No `Debug`/`Display`/`Serialize`/`Clone` on key holders; errors are fixed codes.
- `rtb_native.rs` named items (E3): `pub(crate)` on `SealKey`, `SealKey::new`, `SealKey::key`, `chunk_nonce`, `decode_exact`; `#[cfg(test)] pub(crate)`: `SealKey::set_tag` (tag :131-132), `seal_for_tests(key, header, chunk, plain)` over the private `SealStream` (:194-270), and a `sealed_vectors` module holding `KEY_HEX`, `HEADER_HEX`, `EV` (moved from :1380-1387; EV plaintext is `plaintext(len)`, :1412-1414). `RunKnobs` (:318-324) gains a key tag and a forced unseal panic.

Native key lifetime: unseal step 3 until the last `Arc` drops: `publish` clears `job.source` in the lock (:1128) after `run_copy` dropped its clone (:1047-1098); spawn failure (:1228); `close` (:566); `install` (:472); refusals; `start`'s refusals in the lock.

### S3 Page

- New `src/ts/drive/rtb/sealed/nativeKeyHandoff.ts`: `NativeKeyHandoff { #bytes; readonly outerSize, headerLen, chunkSize, plainSize }`; storage `new Uint8Array(new ArrayBuffer(32))` (N1). `take()` returns that storage once and drops the reference; `wipe()` zero-fills and drops; both idempotent. No getter, no TS `private`, no `toJSON`/`toString`/`Symbol.toPrimitive`. `overrideNativeKeyAllocationForTests(fn | null)` (pattern nativeRtbRestore.ts:290-293) lets tests hold the exact storage (E6).
- `decryptingSource.ts` `openSealedRtb` (:234-318): `OpenDeps.keepNativeKey?: true` (:32-40). The payload key goes into a local, is imported (:293), copied into a handoff when asked, and the local is zero-filled in `finally` (NP-K4). Non-`open` returns after that (:303-305, :308-310, :312-314, a throw) wipe it.
- `rtbSealedOpen.ts` (:41-64): `keepNativeKey` only when `picked.native?.kind === 'contentUri'`; `open` carries the handoff.
- `rtbRestorePlan.ts`: `verifyAndConfirm` (:316-469) owns the handoff until it returns `ok`; `try/finally` wipes it on every other end (:343-357, `settings` :358-364, every `ended`, a throw). At :450-451 a sealed content-link file carries `native` plus `nativeSealed`. `prepareRtbRestore`'s `finally` `!ready` branch (:672-690) wipes `verifiedEnd`'s handoff: cancel at :659-661, `catch` at :665-671 (F1). Comments :101, :287, :450 updated (E8).
- `rtbRestoreCopy.ts`: `nativeLinkOf` (:552-571) unchanged (method 0 only; comment :547-550 stays true) and wipes on null. `copyAssetsNative` (:579-622): `expectedSize` = `nativeSealed.outerSize` when sealed (:591). `copyRtbEntriesUnlogged` (:674-736) gains a wiping `finally`.
- `nativeRtbRestore.ts`: `rtbNativeUnseal`. In `runNativeRtbAssets` (:343-382), phase `unseal` after open, before the first page: `take()`, base64, invoke, zero the storage in `finally`. `UNSEAL_FALLBACK = {sealBad, sealHeader, sealAuth, sourceRead, internal}`: `console.warn` of the code only (N3), `closeOrHandOver` (:299-310), `closed` -> `fallback` else `busy`. Others: `closeOrHandOver`, throw (D5). Header :2-3 updated.
- `rtbRestoreEntry.ts` `runRtbRestore` (:103-180): backstop wipe of `prep.plan.nativeSealed` in the outer `finally`.

Page wipes are hygiene on the live store, not zeroization (E1.3).

### Stages (one code writer at a time)

| Stage | Content | Files |
|---|---|---|
| S0 | Generator: golden 5 payload key, header length, chunk, plaintext and outer size via the real `openSealedRtb` (password `rtb-golden-pw`) with an injected recording AEAD (`OpenDeps.aead`) whose `importKey` copies its argument (E2) | new `src/ts/drive/tests/rtbNativeRestoreVectors.test.ts`, new `src/ts/drive/tests/rtbGoldens/native-rtb/restore-sealed-golden5.json` |
| S1 | Rust, NR-* | `src-tauri/src/native_rtb_restore.rs`, `rtb_native.rs`, `lib.rs` |
| S3 | Page, NP-* | `nativeKeyHandoff.ts` (new), `decryptingSource.ts`, `rtbSealedOpen.ts`, `rtbRestorePlan.ts`, `rtbRestoreCopy.ts`, `nativeRtbRestore.ts`, `rtbRestoreEntry.ts`; tests `tests/nativeRtbRestoreFake.ts` (unseal; a sealed source becomes its twin on the right key), `tests/nativeRtbRestore.test.ts`, `tests/rtbRestoreNative.svelte.test.ts`, `tests/rtb/rtbSealedRestore.test.ts`, `tests/rtbNativeLink.svelte.test.ts` (F3) |

Each stage ends with `cargo test --lib native_rtb_restore` (S1 also `rtb_native`) or its vitest files, then its mutants in scratch. Unchanged: `Cargo.toml`, `Cargo.lock`, `asset_batch.rs`, `native_import.rs`, Kotlin, locales, `format.ts`, `keys.ts`, `aead*.ts`, `kdf*.ts`, `rtbBootRestore.ts`.

## Expected files

As the stage table; CI covers all.

## Invariants and compatibility

- I1: a final asset name holds `size` bytes whose CRC matched and whose chunks authenticated, or its earlier bytes, or nothing.
- I2: natively the key exists only in one job's `SealedSource` and unseal's locals; no reply, status, error, log, panic text, JNI export, notification or file carries it.
- I3: one unseal per job before any plan; a `SealedLocked` job never plans.
- I4: reads stay inside the plaintext length and the derived layout.
- I5: no split restore (F3 rule 2); fallback only when `start` was never sent and the close answered `closed`.
- I6: a handoff exists only for a sealed content-link open; every path reaches `take()` or a wipe; the bytes are never reachable by enumeration, serialization or cloning.
- Compatibility: no persisted or format change (MC-175, MC-223, MC-774, MC-350 unaffected); envelope v1 only (format.ts:102-149); MC-3074/MC-3076 untouched; no strings (MC-058). Plain files: one extra sniff read at open.

## Acceptance scenarios

A1 golden 5 restores natively, byte-equal to its twin. A2 a native-sealed file restores natively. A3 wrong key, header mismatch, unseal panic: refused, no source, no write; page closes, falls back, finishes. A4 flipped body or tag byte in an asset or local-header chunk: `corrupt{sealed-auth}`, copied-kept text, final name absent. A5 key wiped at every terminal kind, close, replace, refused plan/unseal, `badPlan`, start `changed`. A6 no key bytes in any reply, status, error or log. A7 short/plain sources open as before; a sniff I/O error is `open-failed`. A8 sealed content link: `open_uri` with the outer size, then `unseal`; Node, boot, first-run never native. A9 handoff wiped after unseal and on every page exit incl. cancel before the lock. A10 sealed plus deflated: no native call, page copy, wiped. A11 reload mid copy: job ends and wipes at publish; AtBoot closes a keyed `opened`/`planned` job (nativeRtbRestore.ts:576-584, INHERITED).

## Required tests

Base `441e20a1c`. "guard (new rule)": the rule or command is absent on the base, so a pre-fix run proves nothing; evidence is the named mutants. All DESIGNED, NOT DEMONSTRATED.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| NR-OPEN-S | A7: 4/7-byte and `PK` sources open and plan; sniff error `open-failed`; magic -> plan `unsupported` | compat guard (short/plain, passes before and after); guard (new rule) for the rest | n/a | `Made`; golden 5 |
| NR-SEAL-GOLD | A1, 1 and 4 workers | guard (new rule) | n/a | golden 5 + S0 json |
| NR-SEAL-NATIVE | A2, chunk 4096, entries across chunks | guard (new rule) | n/a | twin via `seal_for_tests` (export `SealStream`) |
| NR-SEAL-EV | EV1..3: `seal_for_tests` SHA-256 equals the pinned JS value; `SealedSource` returns `plaintext(len)` | guard (new rule) | n/a | `sealed_vectors` |
| NR-SEAL-U1 | wrong key: `sealAuth`, `refused`, no source, no FileOps call | guard (new rule) | n/a | sealed twin |
| NR-SEAL-U2 | mismatch per field (chunk, headerLen, plainSize, version, aead, flags) `sealHeader`; bad base64/length `sealBad` | guard (new rule) | n/a | edited twin |
| NR-SEAL-U3 | plan on `SealedLocked` `unsupported` | guard (new rule) (E2) | n/a | sealed twin |
| NR-SEAL-U4 | second unseal, after a plan page, on plain: `badState` | guard (new rule) | n/a | both |
| NR-SEAL-U5 | forced unseal panic: `internal`, `refused`, zero `seal-key` record | guard (new rule) | n/a | knob |
| NR-SEAL-T1 | A4 body, tag, local-header chunk flip: asserts `corrupt` and `detail == "sealed-auth"` (E3) | guard (new rule) | n/a | sealed twin |
| NR-SEAL-T2 | failed chunk never cached; reads past plaintext return 0 | guard (new rule) | n/a | EV1 |
| NR-SEAL-LEN | extent past plaintext, inside outer: `corrupt{overlap}` | guard (new rule) | n/a | sealed twin |
| NR-SEAL-C | `entries`: 5 at 16 MiB, 8 at 1 MiB | guard (new rule) | n/a | unit |
| NR-SEAL-Z1 | done, corrupt, changed, sourceRead, write failure, panic, abort: zero `seal-key` record once the terminal status is read | guard (new rule) | n/a | F1 fault rigs |
| NR-SEAL-Z2 | close (opened, planned), replace, refused plan/unseal, `badPlan`, start `changed`: zero record before the call returns; `source` is `None` | guard (new rule) | n/a | sealed twin |
| NR-SEC1 | key as hex, base64, decimal list absent from every reply, error, status and IPC error over A1-A5 | guard (new rule) | n/a | distinctive key |
| NR-SEAL-A1 | 1 worker: decrypts <= chunks + 1 | compat guard (perf) | n/a | golden 5 |
| NR-SEAL-A2 | 4 workers decrypt count | diagnostic | n/a | golden 5 |
| NR-IPC1+ | unseal camelCase args; snake_case differs from `noJob`; bogus job `noJob` | guard (new rule) | n/a | :3478-3513 pattern |
| V-S0 | committed S0 json equals a fresh run | compat guard | n/a | S0 |
| NP-L1 | F3: rewrite of `rtbNativeLink` T2 sealed half (:162-167): golden 5 + `LINK` carries `native` and a handoff (outer 96661, header 168, chunk 4096, plain 96109); + `PATH_LINK` neither; twin `native` only. Router rows :196-215 unchanged; header :8-11 renames M1 | guard (new rule) (fails on base by design) | n/a | golden 5, twin |
| NP-R1 | A8 order: `open_uri` outer size, `unseal` before plan, copy completes | guard (new rule) (E2) | n/a | `prepareSeal` file (as rtbSealedRestore.test.ts:110), fake |
| NP-R3 | fallback codes: close, JS copy completes, one warn with the code and no key form; `noJob`/`badState`/other: close-or-hand-over, throw, no JS copy | guard (new rule) | n/a | fake |
| NP-R4 | Node, boot, first-run never native; plain unchanged | compat guard | passes before and after | F3 rows |
| NP-K1 | storage zero after unseal resolves and rejects; second `take()` null | guard (new rule) | n/a | allocator seam |
| NP-K2 | zero after a confirm decline, damaged, `settings`, a throw in `verifyAndConfirm` after open, a copy throw | guard (new rule) | n/a | golden 5, stubbed `verify`/`confirmScale` |
| NP-K2b | F1: `lockCancel` false after `ok`, and `lockCancel` throwing: zero | guard (new rule) | n/a | golden 5, cancel gate |
| NP-K3 | no allocation for plain, path link, no link | guard (new rule) | n/a | golden 5, twin |
| NP-K4 | `importKey`'s argument is zero after open | regression reproducer | base never zero-fills it (decryptingSource.ts:293); "all zero" fails | spy AEAD |
| NP-K5 | S1: `JSON.stringify(handoff)` and of `{nativeSealed}`, `structuredClone` (or its throw), `Object.entries`, `Reflect.ownKeys`, `String()` hold no key pattern (hex, base64, decimal list) | guard (new rule) | n/a | distinctive 32 bytes |
| NP-K6 | golden 5 handoff equals the S0 json key | guard (new rule) | n/a | S0 |
| NP-D1 | A10: sealed file with a method-8 asset and a link: no `open_uri`, both assets in page, storage zero | compat guard for the route (base declines every sealed file); guard (new rule) for the wipe | n/a | `repackRtb` method 8 (rtbRestoreNative.svelte.test.ts:428-435), then `prepareSeal` |

Fixtures follow MC-329: JS writer (golden 5, `prepareSeal`) and the native export sealer; hostile variants are edits of those.

## Mutants to kill

| Id | Mutation | Must fail |
|---|---|---|
| MK1 | `publish` keeps `source` on non-`done` | NR-SEAL-Z1 |
| MK2 | refused unseal keeps `source` | NR-SEAL-Z2, U1 |
| MK3 | `close` leaves the job | NR-SEAL-Z2 |
| MK4 | unseal error carries the key | NR-SEC1 |
| MK5 | tag failure ignored, buffer used | NR-SEAL-T1 (detail) |
| MK6 | no last-chunk probe | NR-SEAL-U1 |
| MK7 | last flag on chunk `n` or never | NR-SEAL-GOLD, EV |
| MK8 | auth failure -> `sourceRead` in the piece | NR-SEAL-T1 |
| MK9 | failed chunk cached | NR-SEAL-T2 |
| MK10 | cache slot `index % entries`, no index check | NR-SEAL-GOLD (4 workers) |
| MK11 | `len()` outer | NR-SEAL-LEN |
| MK12 | plan on `SealedLocked` accepted | NR-SEAL-U3 |
| MK13 | unseal twice or after a plan | NR-SEAL-U4 |
| MK14 | page expectations not compared | NR-SEAL-U2 |
| MK15 | classifier on the body piece only | NR-SEAL-T1 (header row) |
| MK16 | short prefix `open-failed` | NR-OPEN-S, `nr_open2` |
| MK17 | refused plan keeps `source` | NR-SEAL-Z2 |
| MK18 | `badPlan` keeps `source` | NR-SEAL-Z2 |
| MK19 | no `catch_unwind` in unseal | NR-SEAL-U5 |
| MK20 | start `changed` keeps `job.source` | NR-SEAL-Z2 |
| MK21 | entries ignore `MAX_WORKERS + 1` | NR-SEAL-C |
| MP1 | taken storage not zeroed | NP-K1 |
| MP2 | `verifyAndConfirm` no wipe on non-ok | NP-K2 |
| MP4 | `expectedSize` = plaintext | NP-R1 |
| MP5 | refusal falls back without `closed` | NP-R3 |
| MP6 | `keepNativeKey` for a non-content link | NP-K3, NP-L1 |
| MP7 | `#bytes` public or TS-`private` | NP-K5 |
| MP8 | `prepareRtbRestore` `finally` no wipe | NP-K2b |
| MP9 | sealed still gets no link (:451 kept) | NP-L1, NP-R1 |
| MP10 | `noJob`/`badState` falls back | NP-R3 |
| MP11 | `nativeLinkOf` null no wipe | NP-D1 |
| MP12 | warn logs args | NP-R3 |
| MP13 | `importKey` argument not zeroed | NP-K4 |

Gate 2 diff read: no `Debug`/`Serialize`/`Clone` or `format!` on key data; `Zeroizing::new(key)` first; decrypt buffers `Zeroizing` from allocation; `drop(source)` inside start's lock; storage `new Uint8Array(new ArrayBuffer(32))`.

## Changed contracts and Gate 2 failure scenarios

Asset write lifecycle (final name only after auth and CRC); key custody (I2, I3, I6); F1 open contract (sniff); route decision (I5). Scenarios: wrong key; key left on any end or page exit after `ok`; key in a reply, log or serialized plan; tag or header-chunk damage; cached failed chunk; `len()` outer; same-size change; reload or kill mid copy; lost unseal answer; plan without unseal; short sources refused; fallback after `noJob`; keyed job after a failed AtBoot close.

## Risks and trade-offs

- Page window (MC-14580): unlock through verification and every confirm, minutes and unbounded while a confirm waits; the export's handoff lasts milliseconds (sealWriter.ts:97-137, INHERITED). Same IPC residuals in kind: the base64 string, the IPC body, a `java.lang.String` in the app's ART heap (wry 0.57.4 `Ipc.kt`, INHERITED), serde's `Value`. They stay in the app's own processes (renderer and app), which already hold the password. PR text says this, not "one process" or "same as the export" (E1).
- Page wipes reach only the live store; NP-K tests prove no more.
- A keyed `opened`/`planned` job survives a failed AtBoot close until the next open or process end (memory only).
- Memory: about 12 MiB at the default 1 MiB chunk; up to about 144 MiB at 16 MiB chunks with 4 workers (INFERRED; F5 RSS row). Decrypt speed UNMEASURED (F5).
- Enabling Tauri `tracing` later would record the key (N5 comment).

## Device rows owed to F5 (#2507, not claimed)

Note 9 synthetic sealed restore: hidden past 70 s, screen off; logcat has no key (hex, base64) and shows the warn code on an induced refusal; reload mid copy completes; RSS; sealed vs plain MiB/s.

## Finding dispositions

Gate 1 r1 (`g1-rev.md`, `g1-adv.md`). None REBUTTED.

| Finding | Disposition | Where |
|---|---|---|
| Rev F1 wipe after `ok` | ADDRESSED | `prepareRtbRestore` `finally`; NP-K2b; MP8 |
| Rev F2 short source Plain | ADDRESSED | `open_with`; NR-OPEN-S; MK16; O3 |
| Rev F3 T2 rewrite, grant | ADDRESSED | S3 files; NP-L1; MP6, MP9 |
| Rev E1 stale text, untagged test | ADDRESSED | clean rev 3; NP-D1, MP11 |
| Rev E2 S0 order | ADDRESSED | recording AEAD; NP-K6 |
| Rev E3 visibility list | ADDRESSED | S1 named items |
| Rev E4 placements | ADDRESSED | `Slot::plan`; step-2 lock section |
| Rev E5 `noJob` fallback | ADDRESSED (aligned with F3) | D5; NP-R3; MP10 |
| Rev E6 gaps | ADDRESSED | MK15, MK17, MK18; NP-K2; allocator seam |
| Rev E7 start clone | ADDRESSED (drop in lock) | S1 `start`; MK20 |
| Rev E8 comments | ADDRESSED | S3 |
| Rev NB AtBoot retry / idle timeout | NOT TAKEN: changes F3 follower custody; memory-only exposure bounded by next open or process end | Risks |
| Rev NB `#private`; Adv S1 | ADDRESSED | `nativeKeyHandoff.ts`; NP-K5; MP7 |
| Adv E1 wording | ADDRESSED | Risks; O2 |
| Adv E2 classes | ADDRESSED | U3, NP-R1 guards |
| Adv E3 detail | ADDRESSED | NR-SEAL-T1 |
| Adv E4 `catch_unwind` | ADDRESSED | NR-SEAL-U5; MK19 |
| Adv N1, N2, N3, N4, N5 | ADDRESSED | storage; cache + MK21; warn + MP12; MK17-18; comment |

## Premises

- P1 REOPENED for rev 3, every file:line cited above (format.ts, policy.ts, keys.ts, decryptingSource.ts, native_rtb_restore.rs incl. its test rigs, rtb_native.rs, lib.rs, rtbRestorePlan.ts, rtbSealedOpen.ts, rtbRestoreCopy.ts, nativeRtbRestore.ts:1-130 and :280-382, rtbRestoreEntry.ts, rtbBootRestore.ts:148-156 (boot picked has no link), rtbNativeLink.svelte.test.ts, rtbRestoreNative.svelte.test.ts:405-436, rtbSealedRestore.test.ts:15-38 and :110, nativeRtbRestoreFake.ts).
- P2 INHERITED (reviewer/advisor): ring 0.17.14 `open_in_place` and zero-fill on tag failure; tauri 2.12.7 tracing-only body recording, no `tracing` feature (reviewer `cargo tree`, host); wry 0.57.4 `Ipc.kt` and console-to-logcat; zeroize 1.9.2; no `panic = "abort"`; poison-tolerant `lock()`; AtBoot close; export window; F1 custody (2503 PLAN); F2 JNI atomics; F3 rules and fakes (2505 STAGE_HANDOFF).
- P3 INHERITED FROM SIZING: hidden speed, grant lifetime UNMEASURED.

## Open items

- O1 (Orchestrator): copy this file to `Agents/stages/2506/PLAN.md`.
- O2 (session records): MC-14580's rationale says "one process"; the advisor shows renderer plus app process. The ruling stands; the PR body carries the corrected wording; any note in `Agents/mc/nativerestore4.md` is the session's call (wording only, no new Kind).
- O3 (S1 coder): report each F1 rig that arms a read hook before open and the sniff's effect; no F1 assertion weakened.
- O4: S0 runs the real Argon2id in vitest, as rtbNativeLink.svelte.test.ts:70, :104-124 already does (INHERITED, not run).
- Size: about 24.6 KB, above the ~22 KB target; the excess is the new test and mutant rows the r1 findings required (F1, F2, F3, S1, E4, N2-N4).
- Artifacts: this file only; nothing in any repository; no git or index operations.

## Gate 1 r2 editorial addendum (binding on the stage briefs)

Gate 1: r1 REJECT (3 substantive + advisor S1), advisor "proceed with named changes", r2 EDITORIAL (`g1-r2.md`). Items taken:
- E1: S3 also owns `src/ts/drive/tests/rtbPrepareCancel.test.ts` (NP-K2b cancel gate harness), a new `src/ts/drive/tests/rtb/sealed/nativeKeyHandoff.test.ts` (NP-K1, K5, K6) and `src/ts/drive/tests/rtb/sealed/decryptingSource.test.ts` (NP-K4 spy).
- E2: option (a): `openSealedRtb` builds the handoff from the payload-key local immediately before `return { kind: 'open', source }`, so the damaged, could-not-read and rethrow exits never hold one; the local's zero-fill in `finally` covers them.
- E3: the S0 recording AEAD records the LAST (second) `importKey` call, the payload key's, not the KEK's.
- E4: `take()` returning null in `runNativeRtbAssets`: close via `closeOrHandOver`, then fallback (as an unseal refusal). `verifiedEnd`/`prep` handoff variables are hoisted above their `try`. `RtbCopyPlan` and `NativeRtbPlan` gain `nativeSealed`; `runNativeRtbAssets` receives the handoff through its plan argument. Rust: no test separates an in-lock from an after-lock drop of `start`'s local source clone; Gate 2 reads that diff.
- E5: `runRtbRestore` outer `finally` is `rtbRestoreEntry.ts:182-185`.
