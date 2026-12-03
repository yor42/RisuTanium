# Phone 10 measurements: the encode look-ahead of #1248 (merged as #1251) on a Note 9

Date: 2026-12-03. Docs only: no application, Rust or rule change. Refs #1174 (no closing keyword; #1248 is closed and gets none). Rows owed by `Agents/stages/1248/STAGE_HANDOFF.md`: single-file write timing before and after, peak PSS on a big import, kill mid-write.

Raw results sit outside the repository in `%TEMP%\risu-phone-10\` (`p10-d1p`, `p10-d1r1` to `p10-d1r3`, `p10-d2`, `p10-d3`, `p10-d3b` result files, ring snapshots `*-ring.json`, PSS log, censuses, `brief-common.md`). Each device run was done by one native Sonnet runner that recorded observations only; the judgement is the orchestrator's. The span numbers below were recomputed by the orchestrator from the saved ring snapshots (`span.mjs`), not copied from the runners' prose.

## 1. Builds and device

| Item | Value |
|---|---|
| Build A (before) | source `08a2f3cb34c0e3deae861b47aa33877caddbd143` (main just before #1251, `fc668e1af^1`); unsigned sha256 `FF58EF12...47C623`; signed `e2c54bc797734a27af93c78a7b3fcb0898cca935fab86054a8710551e278f46f` |
| Build B (after) | source `fc668e1af1b98bfcb1158678556dbf8b11e7d65c` (the #1251 merge); unsigned `FDE2807E...839A9`; signed `1f44f6f895bfbe9b06bc6bb8bbe82be3643f2c864e5434a40d867bf10266e5fe` |
| Difference | `git diff --stat fc668e1af^1 fc668e1af`: 6 files, all #1251's (`backuplocal.ts`, `tauriByteTransport.ts`, the lookahead test, `androidAssetLimits1171.test.ts`, `Agents/mc/1248.md`, the stage handoff) |
| Build recipe | `build-apk.ps1 -Kind release -Measure` in two scratch worktrees (detached, `dirty=false` in both `result.json`; afterwards the build touched `AndroidManifest.xml` and `gradlew` in both, line endings only: `git diff --ignore-cr-at-eol` empty), signed with the test key `69c387cd...a29aaf` through `sign-install.ps1`; MEASUREMENT builds, never the release key. Installed `base.apk` hash read back after every install (matched the pinned signed APK each time) |
| Device | Phone 2, Galaxy Note 9 SM-N960N, serial `2ac80128013f7ece`, Android 10; lease request `p10-phone` (build lease `p10-build` taken first and released before the phone lease) |
| Network | `net-status` at start and end: `wifi_enabled=off associated=no validated=no` |
| Thermal | highest battery reading 37.6 C (row 2, right after the reload); the 38 C wait and 40 C stop were never reached |

## 2. How the real writer was driven (no code change)

On Android a picked `.bin` is restored by a native Rust copy (`openNativeImport`), which never calls `createChunkedWriter`. Phone session 7's harness also could not show the look-ahead. Here the app's own restore was used with two measurement-build `localStorage` knobs: `risu-measure-import=on` (turns the import phase ring on) and `risu-measure-native-identity=mismatch` (the native route refuses its identity check, "native route: sample mismatch", and the restore falls back to the JS route, where every asset above the batch size goes through `openAssetStream` to `createChunkedWriter(key, {durable:true})`). Every counted arm's ring snapshot contains "native route: sample mismatch" and no "native stage" note.

Fixtures: one synthetic `.bin` per run from a scratch copy of `Agents/Tools/save-gen/synth-bin-gen.mjs` (the `--asset-bytes` cap raised from 64 MiB to 1280 MiB, and the repo-root path pinned; kept in `%TEMP%`, not committed): `--scale assets-only --assets 1 --asset-bytes 268435456` or `1073741824`, so the file holds ONE big asset plus about 26 tiny ones. Each fixture was used once, because a restore skips an asset the store already holds byte for byte. Fixture sha256 values are in `%TEMP%\risu-phone-10\fix\sha256.txt` and the runners compared them after the push.

Timed span: from the ring note "held listing, N keys" (the last note before the first copy) to "assets copied", on the page clock. It covers reading slices of the picked file, the chunk writes and the durable commit of the one big asset (plus about 26 tiny assets, 4 KB to 348 KB each; their time was not measured separately and is assumed small); it does not cover the confirms, the base index or the database commit. The same span is used for A and B.

## 3. Row 1: single-file write, 256 MiB and 1 GiB, A against B

Order: round 1 A then B, round 2 B then A, round 3 A then B; one 256 MiB and one 1 GiB arm per build per round; install of the other build between (about 27 s). No PSS sampler was running. Pilot (not counted): A 256 MiB 22,075 ms.

| Arm | Round 1 | Round 2 | Round 3 | Median ms | s per GiB | MiB/s |
|---|---|---|---|---|---|---|
| A 256 MiB | 23,223 | 22,557 | 22,551 | 22,557 | 90.2 | 11.3 |
| B 256 MiB | 18,894 | 17,208 | 19,596 | 18,894 | 75.6 | 13.5 |
| A 1 GiB | 85,562 | 92,428 | 84,108 | 85,562 | 85.6 | 12.0 |
| B 1 GiB | 76,080 | 81,502 | 71,508 | 76,080 | 76.1 | 13.5 |

- Median ratio A/B: **1.19x at 256 MiB, 1.12x at 1 GiB**. Per-round pair ratios: 256 MiB 1.23, 1.31, 1.15; 1 GiB 1.12, 1.13, 1.18. B was faster in all six pairs and in both orders.
- Expected "at most about 1.18x" (phone session 7 estimate from the encode share): the 1 GiB ratio sits inside it; the 256 MiB median (1.19x) is at its edge and the per-pair spread (1.15 to 1.31) is wide for n=3, so it is not evidence that the look-ahead beats the estimate. It is nowhere under 1.05x.
- Phone session 7's serial baseline (15 to 16.6 MiB/s, about 64 s per GiB) is not comparable: that harness timed `write_chunk` calls only, this span also includes the page reading the picked file in slices and the durable commit. Only the A/B ratio of the same span is a finding.

Row 1 judgement: **ran, judged against its acceptance (before/after on the app's real writer, n=3 per size per build): the look-ahead gives about 1.12x to 1.19x on a single large file, consistent with the expected ceiling of about 1.18x.**

## 4. Row 2: peak PSS on a big import, build B

Fixture `mix.bin` (957,379,005 bytes, from the same scratch generator with two scratch-only env knobs: 24,000 assets of 4 to 8 KiB and every 1000th asset 32 MiB, so 24 entries go to chunked streams and the small ones go through batch flights). It stresses the shape the 243.1 MiB model counts (2 streams and 4 flights at once). It is not phone session 7's `a200k.bin` (all tiny, no streams) and not a 64k-asset file. Sampler: `pss-sampler.ps1`, 370 samples, 0 dropped, achieved cycle about 2.5 s on average (1.7 to 5.0 s); each cycle runs `dumpsys meminfo` through the guard, so sampling adds adb load and a peak shorter than 2.5 s can be missed. The import ran on the JS route (ring check passed), a third confirm said "This backup holds 24027 files ... about 1.6 GB of free space".

| Item | App | Sandbox | App + sandbox |
|---|---|---|---|
| Idle baseline (60 s on Home, median, n=24) | 214,942 KiB (209.9 MiB) | 192,653 KiB (188.1 MiB) | 398.0 MiB |
| Peak during the import (n=207 samples) | 397,647 KiB (388.3 MiB) at +224 s | 379,394 KiB (370.5 MiB) at +427 s | 709,483 KiB (692.9 MiB) at +180 s (single sample) |
| Rise over idle | +178 MiB | +182 MiB | +295 MiB (peak sample against idle sum) |
| After the import (idle, median, n=30) | 207,470 KiB | 215,657 KiB | |

Timed span "held listing, 387 keys" to "assets copied": 502,168 ms; YES to page reload about 514.7 s. No crash, kill or error; Home idle afterwards.

Row 2 judgement: **ran. PSS cannot confirm or refute the 243.1 MiB model.** The model bounds the bytes the restore itself holds (entry bytes, base64 text, bridge copies, the encode transient). PSS also contains the app's own steady footprint, WebView and Rust heaps, the key index of a 24k-key store and allocator slack. The rise over idle (app +178 MiB, sandbox +182 MiB, +295 MiB for the sum at the peak sample) is the same order as the model, and the sum exceeds it by about 52 MiB; since the rise includes things the model does not count and the two peaks fall at different times, this is not a violation I can show, and it is not a margin I can show either. What the row does show: on the worst stream-plus-flight shape this fixture makes, with the look-ahead, the Note 9 stays at an app PSS peak of 388 MiB and a sandbox peak of 371 MiB, with no memory kill. A test-side model check (`androidAssetPeakBytes`) is the only place the 256 MiB cap is enforced. Owed, if the maintainer wants the model tested: a build A run of the same fixture for a before/after PSS difference (not done; the row asked for build B only).

## 5. Row 3: kill mid-write, build B

Two runs; the first (`p10-d3`) killed 35 s after the copy started and saw no temp name afterwards, but never saw a temp file exist before the kill, so the second (`p10-d3b`) was run to close that.

- `p10-d3b`: a temp `risu-write-d9622fc6ba001611.tmp` was visible in the app's own `./assets` directory (read through the app's Tauri `plugin:fs|read_dir`, a name filter on the app store, not a user folder) from the first poll after the YES tap to the poll 0.1 s after the `am force-stop` call began; during that time free space on `/data` fell by 192 MiB and the app's progress counter read 225.5 of 1025.5 MiB at its last reading. `shell pidof` after the kill: exit 1. After relaunch the first census (page about 4.5 s old, within about 4 s of the socket appearing) and the two later ones (idle, 3 min) showed no `risu-write-*.tmp` name, no new key at all (no partial or complete 1 GiB key, no key above 1 MB), the 24,439-key census unchanged, Home "Characters (20)" as before, no popup or recovery question.
- `p10-d3`: same outcome with a different timing (35 s after the held-listing note; 26 tiny assets of the fixture present, which had been copied before the kill; no 1 GiB key; no temp name at three censuses; Home normal).
- The store's own `list` and the native `list_assets_sized` hide temp names by design, so the temp view used `read_dir`. `plugin:fs|stat` was refused by the ACL, so the temp file's size was proxied by free space and the progress counter.

Row 3 judgement: **ran and passed on what was observable:** the writer's temp file existed during the write, the kill left no final-named key (rename happens only after the last chunk), and the temp file was gone at the first reading after relaunch. Limit: the first reading came about 4.5 s after launch, so "removed by the boot sweep" is the explanation consistent with the code (`is_temp_name` boot sweep) but is not distinguished from any other removal before that reading.

## 6. Does the look-ahead measurably help, and what it means for #1174

Yes, on the real writer and a single large file it measurably helps: about 12 percent (1 GiB) and 19 percent (256 MiB) higher throughput, i.e. the timed span is 11 and 16 percent shorter, in all six A/B pairs and both orders, matching what the encode share predicted (about 1.18x for hiding encode behind the call in flight).

For #1174 (same-file chunk overlap, maintainer-parked): phone session 7 measured the cross-file ceiling at about 3.9x per GiB (62 MiB/s against 16). The look-ahead took the single-file JS write from about 12.0 to 13.5 MiB/s on this span, so some headroom may remain (an inference: the 3.9x is a cross-file figure and phone session 7 calls it an upper bound, not a prediction); its same-file cost (positional writes, crash behaviour) is still unmeasured, so this evidence neither supports nor refutes the Rust change. It does mean the cheap no-Rust step has been taken and is worth about 1.12x to 1.19x, so what #1174 would add is the remaining gap, not the first gain. The decision is the maintainer's. One scope caveat: the look-ahead only affects the JS chunked writer; the default Android restore of a picked `.bin` uses the native Rust copy and never reaches it. It matters where the JS route runs (fallback after a refused native route, picked-asset saves through `writeBlob`).

## 7. Deviations, incidents, leftovers

- The JS route was forced with the measurement knob above; a normal Android restore takes the native copy. The numbers are the JS writer's.
- The span includes source reads and the durable commit; absolute MiB/s is lower than phone session 7's writer-only figures and is not comparable to them.
- `held listing, N keys` differs between arms (36 to 387 keys, the store grows across runs); the note marks the copy start, not the store size, and the arm's one big asset dominates the span.
- n=3 per arm; the 256 MiB spread is large (A 22.6 to 23.2 s, B 17.2 to 19.6 s).
- Incident: in the pilot dispatch the runner ran `shell dumpsys window` once through the guard (accepted, exit 0, output discarded unread); the ticket forbids it. No later dispatch ran it. In `p10-d3b` the runner started its poller with `Start-Process node` against the brief; it ran as intended and stopped by its stop file. No stray input, no other app touched.
- `fixture-push.ps1 -Remove` of a fixture above 600 MiB needs `-AllowLarge` (refused once with no adb call, repeated correctly), noted twice.
- Owed: a build A run of `mix.bin` for a PSS before/after; an observation of the boot sweep itself (a poll before the first page action) would need a sooner reading than 4 s after launch.
- Fold 7 and Tab S9 were not touched; phone 1 was not touched.

## 8. State left on the phone

Signed MEASURE build B (`fc668e1af`, signed sha256 `1f44f6f8...66e5fe`, read back from the device) installed on Phone 2; profile is the synthetic fixture profile (20 characters) plus the imported synthetic assets (about 24,400 small keys and the earlier 256 MiB and 1 GiB single assets, none referenced by a profile now; no sweep was run); the two measurement knobs remain set in the page's `localStorage`. All pushed fixtures were removed by exact name; `forward --list` and `reverse --list` empty; `net-status` Wi-Fi off; helper `end` with the same run folder as `start` returned `needsReset: false`. Both scratch APK worktrees were removed (junction first).
