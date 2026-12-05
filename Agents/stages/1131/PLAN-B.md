STATUS: PLAN READY r2 (stage B amendment to PLAN.md r3; revises r1 after Gate 1 round 1, `gate1/gate1-b-r1.md`)

# #1131 stage B: native `.bin` export, Android URI arm (plan amendment)

Date 2026-12-05. Base: origin/main `326f11d62` (stage A merged as `cc8ff11fc`, PR #1341; prerequisite rows D1, D5, D6 on record in `Agents/Findings-2026-12-05-1131-stage-b-prereq-rows.md`, PR #1348). `PLAN.md` r3 (Gate 1 round 2 accepted) binds; this file only details stage B and adds what r3 left open for it. Labels: V = read in source this session, I = inferred.

## Scope

In (r3 stage table, row B): `native_export_open_uri`, Android eligibility, fences (a) and (c) on the URI arm, keep-alive as r2, device-row knobs, tests, mutant MB1 and the new MB rows below. Android keeps the JS route until N1-N7 pass (MC-6338), so a shipped (non-measure) build never takes the native route on Android.

Out: stage C (JNI `nativeExportActiveBytes`, wake lock extension), Kotlin files, `tauriByteTransport.ts`, `chunked_io.rs`, `export_append.rs` (only its existing `check_target` is called), `native_import.rs`, en.ts and locales (no new string: the URI arm reuses every text stage A added), any persisted format.

## Rust: `native_export_open_uri(uri)` (native_export.rs)

- Testable core `open_uri_with(slot, uri, own, context, opener, fs)`; `opener: FnOnce(url::Url) -> io::Result<Box<dyn OutFile>>`. The command builds it from `app.fs().open(FilePath::Url(target), OpenOptions{read:false, write:true, truncate:true})` (plugin mode `wt`, the same options `export_append_b64` uses for `create`, export_append.rs:131-141, V) inside `spawn_blocking`, like `native_export_open_path` (native_export.rs:1291-1307, V). The opener is wrapped in `catch_unwind` (a null descriptor panics in the plugin; export_append.rs reopen note, V) and a panic is an open failure.
- Order (each refusal before step 5 answers `touched: none`): 1. `export_append::check_target(uri, own)` (export_append.rs:22-46, V) refused as `target`; 2. `exportBusy` (a job `writing`), then `busy` (import slot held), exactly as `open_path_with` steps 2 (native_export.rs:959-966, V); 3. a stale `open` job is aborted (its own arm decides removal) and the progress reset (967-973); 4. staging dir created and cleared, else `staging`; 5. the opener: an error or panic answers `open-failed` with `touched: kept` (the document always exists, and the truncating `wt` open may have emptied it; MC-7910); 6. the handle's `stat` must be a regular file (some providers hand a pipe for `wt`): otherwise `notFile` with `touched: kept`, and the handle is dropped before the refusal returns; 7. job with `arm: Arm::Uri`, `out_path` empty (never read on this arm), `fs: RealFs` for asset reads.
- Non-mobile builds answer `refused_open("platform", "none")` before step 1 (mirror of `open_path` on mobile). The `#[allow(dead_code)]` on `Arm::Uri` goes.
- Everything after the open is stage A's arm-independent code: `seal`, `keys`, `take`, `start`, `status`, `boot`, `abort`, `close`, framing, size check after sync (`run_export` checks size only for a regular file, 1191-1196, V). Removal: `removes_on_failure(Arm::Uri) == false`. **Outcome (MC-7910, Gate 1 F1):** once the opener ran, every URI-arm failure or abort reports `kept`, with or without output bytes (`dispose_output` and `run_export` drop the `bytes > 0` split for `Arm::Uri`; 615-622, 1206-1212, V): the `wt` open may have emptied an existing document, so "nothing was written" would be false (same reasoning as MC-7742 on the path arm). This revises r2's "URI arm `untouched` with zero output bytes" (PLAN-r2.md:61). I7 holds.
- **Lock and drop order (Gate 1 F5).** The slot guard is held from step 2 through the job insert, across the opener, as in `open_path_with` (959-1044, V), so a `boot` after a rejected open invoke waits and sees the `open` job, never `none`. A `notFile` or panicked handle is dropped before the refusal returns; `close` drops the job and its descriptor under the lock before it answers `released` (844-846, V), so no descriptor outlives the hand-over to the JS route.
- `lib.rs`: `native_export::native_export_open_uri` added to the handler list beside `native_export_open_path` (lib.rs:758, V).

## Page (nativeExport.ts, backuplocal.ts)

- `nativeExportOpenUri(uri)`: same reply parsing as `nativeExportOpenPath` (nativeExport.ts:185-201, V), sharing one parser; an empty reply is `unavailable`/`none` (MC-7740).
- `writeNativeBackup` (backuplocal.ts:1425-1576, V) picks the arm from the writer: `tauriWriter.documentExists` (a `content://` document on the Android transport, exportWriters.ts:267, 285, V) calls `nativeExportOpenUri(tauriWriter.path)`, otherwise `nativeExportOpenPath`. Nothing else in the route changes: refusal handling, `exportBusy`, `settleRejectedNativeOpen` (boot `none` gives the JS route; boot `open` goes through close/`released`), the in-window rule, stub restore, card swap.
- Fence (a) on the URI arm: unchanged code; the JS route runs only after `native_export_close` answers `released`. MB1 kills a URI-arm variant that skips it.
- Fence (c) on the URI arm: after a released in-window fallback, or a refusal with `touched: kept`, the page calls `tauriWriter.claimTouched()` as on the path arm. The document was truncated by `wt`; `firstWrite` stays true, so the JS route's first `export_append_b64` call uses `create: true` (truncate) (exportWriters.ts:303-314, V). A JS failure then reports what today's Android JS route reports after its first write (`discardFailedExportFile` tries `remove(path)`, exportShell.ts:294-304, V).
- Fence (b) is moot (the URI arm never removes).
- **Eligibility.** `nativeExportEligible` stays true on `desktop`; on `android` it is true only when `MEASURE` and the knob below names `android`. A normal build answers false on Android whatever localStorage holds, so the shipped default is the JS route (MC-6338). After N1-N7 pass, a later PR flips the Android default (out of scope here).
- **Knobs (measure builds only, read once per export, localStorage `risu-measure-native-export`, comma list, anything else is no knob):** `android` enables the Android route; `refuse-open` (with `android`) makes the page take the refusal branch (`unavailable`, `touched: none`) without calling the open (N6: JS route, valid file); `reject-staging` (with `android`) makes the database staging writer reject its first write with a `NativeStagingError` after a real open (N7: close `released`, `claimTouched`, JS route writes the truncated document). Parsing is a pure exported function with tests. Pattern as `parseReadAheadKnob` (exportInline.ts:106-121, V).

## Keep-alive (as r2)

No new code. The exporting page runs inside `withBusy('backupSave')` (backuplocal.ts:1594, V) and the reload follow begins its own `backupSave` busy entry (nativeExport.ts:713, V); a busy entry feeds the in-flight `busy` kind the Android keep-alive service reads (busyActions.ts:124, V), with a 2 h token age (busyActions.ts:68, V). A test asserts that the Android native route's commands run while a `backupSave` busy entry is live. A copy longer than 2 h loses the keep-alive token (I); stage C's native guard addresses the asleep case.

## Required tests (stage B)

| id | scenario | class | fixture / expectation |
|---|---|---|---|
| R12 | URI refusals | compatibility guard | every refuse row of the shared `picker-result-v1/uris.txt` fixture (via `uri_rows()`, fs_boundary_tests.rs:46, 93), the localhost forms (fs_boundary_tests.rs:421-435) and the export_append.rs refusal list, run through `open_uri_with` with the real `OWN`: `{refused: target, touched: none}`, opener never called; the fixture's accept rows reach the opener. The `platform` refusal on non-mobile is command-level only |
| R17 | open order on the URI arm | compatibility guard | `exportBusy` and `busy` before the opener; a stale `open` path-arm job is aborted (its file removed under fence (b)) and staging cleared; staging failure → `staging`/`none`, opener not called; opener error and opener panic → `open-failed`/`kept`; a non-regular handle → `notFile`/`kept` with no `remove_file` call and the handle dropped before the reply (drop-tracking fake `OutFile`); success → `{ok, job}` with `Arm::Uri`; `close` of an empty URI job drops the handle before it answers `released` |
| R18 | URI arm never removes | compatibility guard | a URI job through abort-while-open, failure terminal after bytes (`changed`), failure with zero bytes: the fake fs records no `remove_file`; every outcome `kept`, with or without bytes; a full URI job reaches `done` with the same bytes as a path job over the same staging and assets (pieces, assets, db last) |
| T1-B | S1 on Android | regression reproducer | real `SaveLocalBackup` on a faked Android transport with `MEASURE` and knob `android`: call order `native_export_open_uri`, `write_chunk*` on `<job>-db.bin`, `native_export_seal`, `native_export_keys`, piece staging, `native_export_take`, `native_export_start`; no asset bytes cross any invoke and no `export_append_b64` call. Folds r3 T12 (Gate 1 F4, PLAN-r2.md:142): page bytes reach staging only via `write_chunk*`, each decoded chunk at most `WRITE_CHUNK_BYTES` (8 MiB on Android since #1140), and no other command carries page bytes. Must fail on base `326f11d62` on the call-log assertion (the base runs the Android JS route: no `native_export_open_uri`, asset batches and `export_append_b64` present), with the fake able to answer the JS route's commands; the failing assertion text is recorded |
| T2-B | shipped default | compatibility guard (passes before and after) | Android transport with `MEASURE` false (`vi.mock` of `measureFlag`, pattern of exportReadAheadKnob.test.ts) and each of `android`, `android,refuse-open`, `android,reject-staging` stored; and `MEASURE` true with no or a wrong knob: no `native_export_*` call at all; the JS route writes through `export_append_b64` as today. Release fold: `risu-measure-native-export` is added to `MEASURE_MARKERS` in `util/checkReleaseDist.mjs`, so CI's `pnpm check:dist` fails if the knob reader survives in release output |
| T11-B | fences on the URI arm | compatibility guard, new contract | (a) knob `reject-staging`: close `released`, `claimTouched`, JS writes with `create: true` on its first `export_append_b64` call, valid file, no notice; (e) MB1: close answers `busy`/`notEmpty`/rejects after an in-window trigger: abort called, failure text, no `export_append_b64` call; (f) JS write fails right after a fallback: the outcome is the touched JS outcome (remove attempted and refused, as the Android fs guard refuses `remove`), reported `kept`, not `untouched`; (r) refusal with `touched: kept` calls `claimTouched`, with `none` does not |
| T19 | knob parse | compatibility guard | `parseNativeExportKnob`: absent, empty, unknown, `android`, `android,refuse-open`, `android,reject-staging`, `refuse-open` without `android` (not enabled), whitespace/case variants (refused); non-`MEASURE` ignores the stored value |
| T20 | keep-alive | compatibility guard | during the Android native route, `busyState()` (or the in-flight kinds) shows a live `backupSave` busy entry from the open to the close |
| T21 | arm pick | compatibility guard | desktop path writer still calls `native_export_open_path` only (stage A tests unchanged and green) |

## Mutants (scratch only)

| id | mutant | killing test |
|---|---|---|
| MB1 | URI arm runs the JS route without `released` | T11-B (e) |
| MB2 | Android eligible without the knob or without `MEASURE` | T2-B |
| MB3 | `open_uri_with` skips `check_target` | R12 |
| MB4 | URI arm removes on failure (`removes_on_failure` true for `Uri`) | R18 |
| MB5 | no `claimTouched` after a URI-arm fallback | T11-B (a)/(f) |
| MB6 | non-regular handle accepted | R17 |
| MB7 | open-uri picks `open_path` for a `content://` writer | T1-B |
| MB8 | `refuse-open` still calls the open | T11-B / knob test |
| MB9 | wrong `own` passed to `check_target` | R12 (own-provider rows) |
| MB10 | URI arm reports `untouched` with zero bytes after the opener ran | R17, R18 |
| MT11 (Android) | staging with a non-default `chunkBytes` or a local base64 loop | T1-B (folded T12) |

## Device and PC rows

N1-N7 as r1/r2 (Note 9 only; Fold 7 never; Tab S9 only if asked), run on a MEASURE build with knob `android` by a later device session; owed in the PR body. N5 (second provider) stays not runnable on the current Note 9 picker (M1 findings); N6 uses `refuse-open`, N7 `reject-staging`. No PC row is new in B (the desktop route is unchanged); the desktop stage A tests stay green.

## Stage A leftovers: disposition

| item | disposition |
|---|---|
| E3/N2 stuck job after a rejected status poll | not in B: needs a page/boot-follow design of its own; recorded as a follow-up candidate in STAGE_B_HANDOFF |
| E4 shared path helpers | not in B (`native_import.rs` out of scope); recorded |
| `assets/**` key with basename `database.risudat` | traced (I): the `.rtb` restore builds `assets/${name}` from the entry name (rtbRestoreCopy.ts:342-348, rtbAssetPlan.ts:121-126, V) after `creatableViolation`; whether that rule refuses the name is not traced. Both routes, not #1131; recorded for a follow-up check |

## Invariants

r3 I1-I11 unchanged. Added: IB1 a normal build never opens a native export job on Android; IB2 the URI arm never removes and, once the opener ran, reports `kept` for every failure or abort; IB3 every URI refusal before the opener runs answers `touched: none`.

## Expected files

`src-tauri/src/native_export.rs`, `src-tauri/src/lib.rs`, `src/ts/drive/nativeExport.ts`, `src/ts/drive/backuplocal.ts`, `util/checkReleaseDist.mjs`, tests (`src/ts/drive/tests/nativeExport.test.ts`, a new `backuplocalExportNativeAndroid.test.ts`, `nativeExportFake.ts` as needed).

## Gate 1 round 1 dispositions

| finding | disposition |
|---|---|
| F1 SUBSTANTIVE | adopted: URI arm `kept` after the opener ran, opener error `kept`; MC-7910; R17, R18, IB2, MB10 |
| F2 SUBSTANTIVE | adopted: R12 over `uri_rows()` and localhost forms; MB9 |
| F3 SUBSTANTIVE | adopted: T2-B `MEASURE` false cases; `MEASURE_MARKERS` entry |
| F4 SUBSTANTIVE | adopted: T12 folded into T1-B; MT11 (Android) listed |
| F5 EDITORIAL | adopted: lock/drop order stated, drop-tracking fake in R17; stage C note carried to STAGE_B_HANDOFF (JNI reads atomics without the slot mutex) |
| F6 EDITORIAL | adopted in T11-B (f) |
| F7 EDITORIAL | adopted in T1-B |
