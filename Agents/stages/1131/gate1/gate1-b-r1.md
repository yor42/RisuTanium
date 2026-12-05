[REJECT]

# Gate 1 round 1: #1131 stage B plan amendment (PLAN-B.md)

## Summary

Reviewer: opus-reviewer, fresh, read-only. Plan: `Agents/stages/1131/PLAN-B.md` (untracked) in worktree `C:\Projects\RisuAI\.claude\worktrees\1131-b-rust` at origin/main `326f11d62`; `git status --short` there showed only `?? Agents/stages/1131/PLAN-B.md`. Reading and grep only. No build, test or mutant was run. Every claim below is labelled V (read in source this session) or I (inferred).

The mechanism is sound. The fences hold on the URI arm: `close` drops the job and its descriptor under the slot lock before it answers `released`. Gating Android on `MEASURE` plus a knob is a sound way to run N1-N7 later. T1-B can be shown red on the base.

Four SUBSTANTIVE gaps block:

- **F1.** The URI arm reports `untouched` ("The backup failed before anything was written to the file") after a `wt` open that may already have emptied the document. The plan's own step 6, r3 fence (c) and MC-7742 all reason the other way.
- **F2.** R12's refusal list misses the own-provider and localhost rows that scenario (4) is about.
- **F3.** The tests and CI cannot show that `MEASURE` gates the route (scenario 3) or that the knob code leaves normal builds (scenario 6).
- **F4.** r3's required Android test T12 is dropped without a disposition.

All four are small and stay inside the plan. None is plan-level in the sense of a mechanism change.

## Findings

### F1 SUBSTANTIVE (fix-in-this-PR): URI-arm outcome after a successful `wt` open says "nothing written" (failure scenario 2)

- **The plan, internally inconsistent.**
  - Step 6 (PLAN-B.md:16) answers `notFile` with `touched: kept`, because "the `wt` open may already have truncated".
  - Fence (c) (PLAN-B.md:26; PLAN.md:59) says "`wt` truncated the document".
  - Yet line 18 and R18 (PLAN-B.md:41) keep stage A's mapping: a URI job with zero output bytes ends `untouched`.
  - Stage A code holds that mapping (V): `dispose_output` at native_export.rs:618-619 and `run_export` at 1208-1212.
  - `outcomeOfNativeFile('untouched')` gives `untouched` (nativeExport.ts:458-459, V). That shows `backupFailedNothingWritten`: "The backup failed before anything was written to the file." (en.ts:4659-4660, V).
- **The precedent.** MC-7742 (Agents/mc/1131-a.md, V) ruled for the path arm that a zero-byte failure after a successful open is reported as touched, "Rust's open already created or truncated the file, so this matches the JS route's report after its first write".
  - The URI arm's equivalent of "the JS route after its first write" is `kept`.
  - On Android the page's `remove(target.path)` (exportShell.ts:299-305, V) is a plugin `fs|remove`. The Android fs guard has no `remove` kind (fs_guard.rs:53-59, V: only `read_dir`, `open`, `read`, `seek`, `fstat`), so it is refused and the result is `kept` (I, from the guard table).
- **When it is false.** The document is not always a fresh empty one. A picker can hand back an existing document after an overwrite confirm or from a third-party picker (I, not verified on the Note 9). `wt` then empties the person's previous file, possibly an earlier backup. A failure before the first take then tells them nothing was written.
  - Reachable paths: an encode error or take error after the open, an abort while `open`, or a failure at the first asset header with an empty page stream.
- **Same root: `touched: none` on an opener error (step 5).**
  - The path arm answers `kept` for a failed truncating open of a file that existed (`touched_on_failure = if existed { "kept" } else { "none" }`, native_export.rs:1014-1017, V).
  - A URI target always exists (`documentExists`, exportWriters.ts:284-287, V).
  - `wt` is the mode (tauri-plugin-fs 2.6.0 `android_mode` `(false, true) if truncate => "wt"`, lib.rs:378, V; Cargo.lock 4546-4547 in the main checkout, because the worktree has no Cargo.lock).
  - The Kotlin side calls `openAssetFileDescriptor(uri, mode)` and detaches the descriptor (FsPlugin.kt:63-67, V). The Rust side panics with `unimplemented!()` on a null descriptor (android.rs:73-80, V).
  - A truncating open that fails is normally atomic. Still, the conservative and consistent answer is `kept`. It costs only the `claimTouched` call the page already makes for `kept` (backuplocal.ts:1447-1451, V).
- **Fix.**
  - On `Arm::Uri`, every outcome after the opener was called is `kept`: abort while open, failure terminal with or without bytes, opener error or panic, `notFile`. This makes IB2 simpler, and the URI arm never reports `untouched` once the opener ran.
  - R18, IB3 and the scenario rows change to match: refusals before the opener stay `none`.
  - This revises r2's mapping (PLAN-r2.md:61, "URI arm `untouched` with zero output bytes"). That mapping predates MC-7742, so the orchestrator should record a ruling.
  - No new string is needed (`backupFailedFileKept`).

### F2 SUBSTANTIVE (fix-in-this-PR): R12 misses the own-provider and localhost cases of scenario (4)

- R12 (PLAN-B.md:39) runs "every `check_target` refusal case of export_append.rs tests" through `open_uri_with`.
- That list (export_append.rs:193-205, V; 11 entries) has no own-provider, sub-authority, case-variant or localhost URI. The rule that refuses those is `fs_guard::foreign_content_uri(uri, own)` (export_append.rs:42; fs_guard.rs:20-50, V), and it depends on the `own` that `open_uri_with` passes in.
- A mutant that wires the wrong `own` would survive R12 and MB3, for example a constant or another identifier instead of `app.config().identifier` as export_append.rs:125 uses. That mutant accepts `content://io.github.yor42.risutanium.fileprovider/...`.
- The shared fixture already has these rows:
  - `src-tauri/gen/android/app/src/test/resources/picker-result-v1/uris.txt`: 52 lines, including 7 `refuse content://io.github.yor42.risutanium...` rows and localhost rows (V). fs_boundary_tests.rs reads it through `uri_rows()` (lines 46, 93, V).
  - fs_boundary_tests.rs:421-435 also holds the localhost forms.
- **Fix.**
  - R12 iterates the `uri_rows()` refuse rows and the localhost list through `open_uri_with` with `OWN`: `{refused: target, touched: none}`, and the opener is never called.
  - The accept rows (for example `content://io.github.yor42.risutanium2/x`) reach the opener.
  - Add a mutant "wrong `own` passed to `check_target`", killed by the own-provider rows.

### F3 SUBSTANTIVE (fix-in-this-PR): the scenario 3 and 6 tests cannot see a dropped `MEASURE` gate or a knob left in normal builds

- **(a) T2-B (PLAN-B.md:43) does not kill MB2's "without `MEASURE`" half.**
  - T2-B tests "without `MEASURE`" and "with `MEASURE` but no or a wrong knob". It does not name the case that kills that half: `MEASURE` false with knob `android` stored.
  - Without it, a mutant `eligible = knob.android` survives every T2-B case listed. T19's "non-`MEASURE` ignores the stored value" kills it only if the `MEASURE` check sits inside the knob reader.
  - `MEASURE` is true under vitest (`import.meta.env.DEV`, measureFlag.ts:9, V), so the case needs the established `vi.mock('src/ts/process/memory/measureFlag', ...)` pattern (exportReadAheadKnob.test.ts:41, V).
  - Fix: add the explicit cases `MEASURE`=false with `android`, `android,refuse-open` and `android,reject-staging` stored: no `native_export_*` call, and the JS route writes through `export_append_b64`.
- **(b) No CI check that the knob reader and the injection points fold out of release output.**
  - Every measurement knob key is listed in `util/checkReleaseDist.mjs` `MEASURE_MARKERS`, and CI runs `pnpm check:dist` on the build (ci.yml:135-137, V). The list has `risu-measure-export-readahead`, `risu-measure-export-pack`, `risu-measure-native-workers` and others. It does not have `risu-measure-native-export`, and no existing marker is a substring of it (V).
  - The `reject-staging` injection lives in the production staging path and must be compiled out like the others.
  - Fix: the plan adds `risu-measure-native-export` (and, if the knob notes carry fixed text, that text) to `MEASURE_MARKERS`, with `util/checkReleaseDist.mjs` in the expected files.
- This is also the evidence IB1 needs on a shipped build. Vitest mocking of `MEASURE` does not exercise the build-time fold.

### F4 SUBSTANTIVE (fix-in-this-PR): r3's Android test T12 dropped without a disposition (contradicts PLAN.md r3 and the stage A handoff)

- PLAN.md r3 keeps T12 "as r2" (PLAN.md:122). It is MT11's killing test with T1 (PLAN.md:162).
- r2 defines it (PLAN-r2.md:142, V): `transportKind` `'android'` with the route forced on; staging only via `write_chunk`; decoded chunks ≤ `WRITE_CHUNK_BYTES`; no other command carries base64 page bytes.
- STAGE_A_HANDOFF.md:41 lists "T12, MB1" as stage B work, and line 42 notes Android staging is now 8 MiB.
- PLAN-B's test table has no T12 and no disposition for it. T1-B checks call order and that no asset bytes cross. It checks neither the chunk bound nor "no other command carries page bytes". I10 on Android therefore has no guard, and MT11's Android variant (non-default `chunkBytes`) is unguarded.
- Fix: restore T12, or fold its three assertions into T1-B, and list MT11 against it.

### F5 EDITORIAL: state the lock and descriptor-drop order that fence (a) relies on (failure scenario 1)

- Fence (a) on the URI arm holds today (V):
  - `close` drops the whole job, descriptor included, by `*guard = None` before it answers `released` (native_export.rs:844-846).
  - `abort` disposes `out` under the lock (652-657, 615-621).
  - `open_path_with` holds the slot guard from step 2 through the job insert (959-1044).
- PLAN-B says "exactly as `open_path_with`" only for step 2. It should say:
  - The guard is held across the opener (as `open_path_with`), so a `boot` after a rejected open invoke waits and sees the `open` job instead of `none`.
  - A `notFile` or panic handle is dropped before the refusal returns.
- Suggest a drop-tracking fake `OutFile` in R17 and R16 (URI): dropped before `close` answers `released` and before `notFile` returns.
- Rationale: providers that commit on descriptor close (a `ParcelFileDescriptor` close listener; I) would turn a lingering descriptor into a second write after the JS route.
- Carry this lock-order constraint into STAGE_B_HANDOFF for stage C. `open_uri` holds the export slot mutex while the plugin's `run_mobile_plugin` call runs (I: likely dispatched to the Android main thread). The stage C JNI `nativeExportActiveBytes` must therefore read atomics without the slot mutex, as `native_import::copied_bytes` does (native_import.rs:293-300, V).

### F6 EDITORIAL: T11-B (f) and r3 S13 name the desktop outcome

- r3 S13 says "A JS failure right after a fallback reports `deleted`" (PLAN.md:113). On Android the plugin `remove` is refused (F1 evidence), so the real outcome is `kept`.
- T11-B (f) wisely says "remove attempted, not `untouched`". Its fake should refuse `remove` on the Android transport, so the asserted text is the one a device shows.

### F7 EDITORIAL: T1-B's red must fail for the intended reason

- On base `326f11d62`, `nativeExportEligible` is false on Android (nativeExport.ts:76-77, V; the stage A test asserts it at nativeExport.test.ts:299-300, V). The base therefore runs the JS route.
- The red run must fail on the call-log assertion (no `native_export_open_uri`, asset batches and `export_append_b64` present), not on a fake that cannot answer the Android JS route's commands (`get_assets_batch` b64 mode, `export_append_b64`, the save dialog's `content://`).
- Record the failing assertion text, as rules/tests.md requires.
- The stage A test at nativeExport.test.ts:299-300 stays valid under B (vitest `MEASURE` true, no knob), and B adds the knob case beside it.

## Judgement questions from the brief

- **`MEASURE` plus a localStorage knob for N1-N7.** Sound.
  - `MEASURE` is a build constant (measureFlag.ts:9, V), and MEASURE APKs are never release-key builds (Findings-2026-12-04-phone-batch-c/-d, build lines, V).
  - localStorage persists in the Android WebView and can be set over CDP on the Note 9 playground (I).
  - The boot follow already runs on every Tauri page (bootstrap.ts:476-480, V), so the reload rows (N3) see the follow card and the job flag on Android.
  - It is acceptable only with F3: the tests must show the gate and CI must show the fold.
- **`touched: none` on an opener error.** Not right by stage A's own rule; see F1.
- **Contradictions with r3 I1-I11 and the MC decisions.**
  - F1 conflicts with MC-7742's reasoning and r3 fence (c).
  - F4 drops an r3 required test (I10 evidence on Android).
  - I5 and I7 hold on the URI arm (V: `close` and `dispose_output` as cited).
  - IB1-IB3 are consistent once F1 is applied (IB3 unchanged; IB2 strengthened).
  - MC-6338 (Android keeps the JS route) is respected.
  - MC-7744 and MC-7743 are unchanged.
- **Scenario (5), a pipe descriptor.** Refused at open by the `stat` kind check (step 6). `meta_of` maps a FIFO to `Kind::Other` (native_import.rs:589-596, V). `run_export` checks size only for `Kind::File` (native_export.rs:1192-1196, V). R17 and MB6 cover it.
- **Mutants (scenario 7).**
  - MB1, MB3, MB4, MB5, MB6, MB7 and MB8 are killable by the named tests.
  - MB2 needs F3(a).
  - Missing: the wrong-`own` mutant (F2) and MT11 on Android (F4).

## Simpler path (advisory, MC-777)

- F1's fix is itself the simplification: on the URI arm, "the opener ran" implies `kept`, and the `bytes > 0` split goes. The complexity does not come from subsystem structure.
- Nothing more to simplify: the held-descriptor mechanism is MC-6332, and the rest reuses stage A unchanged.

## Rebuttals from the previous round

None (round 1 of the stage B amendment).

## Evidence

- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\1131-b-rust`, HEAD `326f11d62`, untracked `Agents/stages/1131/PLAN-B.md` only.
- **Read (V):**
  - `PLAN-B.md` (77 lines), `PLAN.md` r3 (lines 1-193), `PLAN-r2.md` (grep), `STAGE_A_HANDOFF.md`, `Agents/mc/1131-a.md`, `1131-m1.md`, `1131-m2.md`, `gate1/gate1-report-2.md` (grep), `Findings-2026-12-05-1131-stage-b-prereq-rows.md` (head).
  - `native_export.rs` 1-170, 400-1362.
  - `export_append.rs` 1-230.
  - `fs_guard.rs` 20-60.
  - `native_import.rs` 293-305, 569-596, 1318-1340.
  - `lib.rs` 385-402, 749-766.
  - `fs_boundary_tests.rs` 34-46, 93-99, 395-514; `uris.txt` (grep).
  - `nativeExport.ts` 1-130, 160-330, 455-720.
  - `backuplocal.ts` 1330-1620, 1700-1779.
  - `exportWriters.ts` 230-409.
  - `exportShell.ts` 240-342.
  - `exportInline.ts` 95-124.
  - `busyActions.ts` 60-75, 115-126.
  - `measureFlag.ts` 9.
  - `bootstrap.ts` 476-480.
  - `en.ts` 4446-4449, 4659-4660.
  - `util/checkReleaseDist.mjs` 1-80; `ci.yml` 135-137.
  - `nativeExport.test.ts` 285-307.
- **Third-party source (V):** tauri-plugin-fs 2.6.0, pinned by Cargo.toml `~2.6.0` and main-checkout Cargo.lock 4546-4547. Files: `src/android.rs` 37-81, `src/lib.rs` 60-119 and 363-382, `android/src/main/java/FsPlugin.kt` 38-71, `src/commands.rs` 732-757.
- **Not done.** No cargo, vitest, svelte-check or mutant runs (the brief says read only). AOSP DocumentsUI overwrite behaviour, provider close-listener behaviour and the Tauri mobile plugin thread are inferred (I), not verified.

## Artifacts

- This report only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1131b\g1\gate1-b-r1.md`. No repository file was written; no scratch probes.
