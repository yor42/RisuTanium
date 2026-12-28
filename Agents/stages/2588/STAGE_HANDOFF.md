# #2588 handoff after stage 1 (#3095), 2026-12-28

Read this, `SIZING.md`, the last section of `PLAN-S1.md`, and the rulings MC-17280 to MC-17282 (`Agents/mc/syncandroid.md`) and MC-17320, MC-17321 (`Agents/mc/syncsaf.md`). No earlier transcript is needed.

**Done:** sizing; stage 1 in PR #3103 (`Closes #3095`). Nothing is visible, every sync folder command still refuses on Android, and a phone cannot upload. The folder format and the sync record are unchanged.

## What stage 1 built (`src-tauri/src/`)

- `saf_tree/`: strict calls beside the old ones: `list_strict`, `query_by_id`, `open_read_by_id`, `create_exact_in`, `cut`. Assistant folders keep their own calls and answers.
- `sync_folder/sink_saf.rs`: `SafSink`, the sync sink over Android's folder access. An answer that it cannot prove is `io`, and nothing further is changed. It deletes only own temps and key files.
- `sync_folder/folder_sink.rs`: `FolderSink`, the one sink type of session, slots and push. `open_bound` is the only opener of the app and builds only `Desktop`.
- `gc.rs`, `clean.rs`: the sweep and the clean-up's apply answer the stop `phone` when the sink leaves old files to PCs. Listing the clean-up still works.
- `sync_folder/selftest_saf.rs`: device self-test, measurement builds on Android only.

Tests: `tests_strict.rs`, `tests_sink_saf.rs`, `tests_folder_sink.rs`, `tests_selftest_saf.rs`, over `FakeProvider` with real files. The existing desktop tests are unedited.

**Device run, 2026-12-28:** Note 9 (Android 10), measurement build of `4d6db84df` (APK SHA-256 `96de9b4f…8128`), made-up files, Wi-Fi off. Every row passed.

| Row | Result |
|---|---|
| G1 to G6 | 30 of 30 steps as expected; names, sizes and bytes exact |
| G7, 10 force-stops while publishing | all 259 files under final names complete; left in `tmp/`: 5 own temps and 5 files with a final name |
| G8, access withdrawn | `root-missing` for open, list and create; folder unchanged |
| G9, times | one listing with 256 shards 2.7 s; a 32 MB pack 0.5 s; 64 reads of 4 KiB 0.3 s; 256 small publishes 67 s, about 0.26 s each |
| G10, record only | opening a folder's descriptor works on this phone |

Not shown by it: Android 11 or later, an SD card, a real sync app, a power cut, a large library, the sync commands themselves on a phone.

**Gate 2:** `[APPROVE]` for `4d6db84df`, no findings (`S1-gate2-r1.md`). Its reviewer could not run own mutants, because the PC was short of memory; the coders' mutant logs show every planned mutant failing. It names three missing test cases, none with a wrong source: a rival file of the same length after a lost move reply, removal of a half-written own file that already holds bytes, and the flush before a publish. Add them when `tests_sink_saf.rs` is next changed.

## Next: #3096 (stage 2)

Designer plan, then Gate 1, before any code. It has to open or settle:

1. **The key step first (MC-17281).** A phone must not upload before it. A key that the phone cannot unlock must not blank a working key on a PC. Writing it empty under MC-3074 and MC-3076 does that, unless the pull keeps the PC's key. Ask the maintainer if it is a product choice.
2. **The record.** A bound phone folder needs `kind: "saf"` with the tree. The record format is fixed from the next release on (MC-350).
3. **The opener.** `open_bound` gets a second branch that builds `FolderSink::Saf`: check the grant and the provider, then `SafSink::open`. The test `only_test_files_build_the_saf_variant_and_the_opener_builds_the_desktop_one` fails on purpose and must be changed with it.
4. **The gates.** Each command that a phone may use loses `platform_gate(cfg!(desktop))` one by one. The test `every_sync_folder_command_is_gated_before_it_reaches_the_record_or_the_sink` covers them all.
5. **The page.** The stop `phone` needs its text and its place in the TypeScript types of the sweep and the clean-up. A key change that says "not flushed" needs a wording for phones, because every publish there says so.
6. **The device tag** must not travel in an Android backup: two phones with one tag would delete each other's temps.
7. **Android 11 and later:** run the self-test on an emulator or a newer phone. Stage 1 ran on Android 10 only.
8. **An asset wrongly seen as absent.** When a shard wrongly looks empty, the phone uploads its assets again. An asset that the phone itself cannot read is then left out of the new sync and listed as left out (`syncPush.ts`, the final entries), although the folder holds it. The plan has to settle what a phone does there before it may upload, and check what a PC does with such a sync.

## Known limits of stage 1

- A sub folder that Android cannot open looks empty, and a listing may be short or show size 0. Effects: repeated uploads, a good sync recorded as failed, or an asset left out of a new sync (point 8 above). A phone deletes no packs or syncs because of it.
- A stop between the two steps of a publish leaves `tmp/<final name>`. A PC's clean-up offers it.
- The provider checks a name and then renames, so another app could take the name in between.
- A call that timed out may still finish later, so a file can appear after a reported failure.
- A lost reply while the marker or a key file is created can leave an empty one. A leftover second marker after a lost set-up race stops PCs with `set-up-twice`.
- Stray empty folders such as `packs/ab (1)` are possible.
- No folder flush: a power cut can lose the newest files.
- Each publish lists `tmp/` and its shard, which costs time in a large folder. Many small assets in new shards took about 0.26 s each on the Note 9.
