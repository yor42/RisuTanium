# #1154 stage handoff: measure-only knobs for device rows R2a, R3, R4, R5

Branch `claude/1154-measure`, closing keyword `Refs #1154`. MC entries: `Agents/mc/1154-measure.md` (MC-7300 to MC-7304). Maintainer ruling 2026-12-04: measure first; no layout change, no fsync change, nothing changes in a release build. Row definitions and accept criteria: `Agents/Findings-2026-12-02-1154-copy-growth.md` section 4.

## What this stage delivers

1. **Rust, only with the Cargo feature `measure`** (`src-tauri/src/native_measure.rs`, `src-tauri/src/native_import.rs`):
   - `Knobs { noFileSync, tempSubdir }` (camelCase, unknown fields refused, both default false) and `MeasuredOps::new(knobs)`.
   - `noFileSync`: the copy skips the per-file `sync_all` (and `sync_file` for multi-piece entries). The Sync stage then reads 0.
   - `tempSubdir`: every temp path (create, append, sync, remove, rename source) moves to `<target dir>/risu-measure-tmp/`; the rename lands in the target directory. The directory is left in place after a run. It is not flushed at the end and a crash can leave temps in it (the startup sweep walks `assets/**` and removes them).
   - The feature build's `native_import_copy` takes `(job, workers, knobs)`. The release build keeps `(job, workers)`: two `cfg`-exclusive items (the MC-7302 fallback was not needed). `RealOps`, `write_one`, `write_one_streamed`, `DirState` and `flush_directories` are not changed.
   - With default knobs the feature build copies exactly as N1 did: one `sync_all` per file, temp beside the target, sync then rename.
2. **Page, only when `MEASURE` is true** (`src/ts/drive/nativeImport.ts`): localStorage knobs `risu-measure-native-layout` (`zz` or `shard32`), `risu-measure-native-sync` (`off`) and `risu-measure-native-temp` (`subdir`). Absent or empty means the default. When the restore offers the native route, any other value refuses the import before the source is opened, with the note `native measure knob invalid <key>`: the restore ends failed, nothing is written, the JS route does not run (MC-7301). The effective knobs are always noted at the plan: `native measure knobs layout=<zz|shard32|none> sync=<off|none> temp=<subdir|none>`. Layout `zz` sends every asset key as `assets/zz/<name>`; `shard32` sends `assets/<hh>/<name>`, where `hh` is the first hex byte of the name mod 32 as two lowercase hex digits. Plan order is unchanged. The knobs are read only when the restore offers the native route; when it does not, they are not read and the JS route imports as usual (the missing echo note is a stop below). The shared planner (`nativeImportPlan.ts`) and so the JS route never change a key.
3. **Release guard**: `util/checkReleaseDist.mjs` gains the markers `risu-measure-native-layout`, `risu-measure-native-sync`, `risu-measure-native-temp`, `native measure knobs`, `native measure knob invalid`, `noFileSync` and `tempSubdir`.
4. **Tooling** (MC-7300): `Agents/Tools/device/build-apk.ps1 -MeasureFeature`, accepted only with `-Measure`, adds `--features measure` to the Tauri build. The release-key refusal, the fresh-unsigned check and the `--fault-only` dist check are unchanged. On a pass the `label=` line carries ` feature=measure`.

## Device-row run instructions (R1, R4, R2a, R3; R5 only after R3 or R4 point at the directory)

**Build.**
- Build in a worktree of the merged commit that already has the generated Android files (`src-tauri/gen/android/app/src/main/**/generated` and `proguard-tauri.pro`). They are gitignored, and `build-apk.ps1` refuses a tree without them and names what is missing. Provide them as that refusal says: copy them from a checkout where an Android build has run, or run `pnpm tauri android init` in the tree.
- Command, in the background: `pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -Kind release -Measure -MeasureFeature -OutDir <scratch under %TEMP%> -RepoRoot <that worktree>`. Accept only a passing result whose `label=` line carries `feature=measure`. Sign with the test key (`sign-install.ps1`), never the release key.
- Build check before any row: a `native measure knobs` note comes before the copy, and the copy yields `native stage w0` notes by 1,000 files. If either is missing, stop: the measure page or the Rust feature is not in the APK.

**Common setup.**
- A Note 9 under the playground rules (MC-1666), leased per `docs/workflow/live-checks.md`; plugged in, screen on, Wi-Fi off. One device-runner subagent per device run.
- CPU thermal zone at or below 36.0 C before each arm.
- localStorage: `risu-measure-import=on`; remove `risu-measure-native-identity`, `risu-measure-native-workers` and `risu-measure-native-check` (one worker).
- Set the arm's knob keys before the import and remove them after it. Never change a knob key while an import runs.
- Save the import-phase ring through CDP (`__risuImportPhases.snapshot()`), polled and unioned: the ring holds 200 entries.

**Fixtures** (outside the repository, synthetic): `node Agents/Tools/save-gen/synth-bin-gen.mjs --out <%TEMP% path> --scale assets-only --assets N --asset-bytes 2048-6144 --seed S`. Every arm has its own seed, because a name already in the store is judged present and is not written (MC-7304).
- R1a 4242, R1b 4243, R1c 4244, R4 4245, R2a 4246, each with N = 5000.
- R3 and R5: seed 1337 with `--assets 150000`. This is run G's fixture: it holds 150,026 asset entries (the 150,000 plus 26 small avatars and icons of the scale), the count D4 and G report. Compare at equal entry counts on that basis.

**Order and knobs.**

| order | row | arm | knob keys | store |
|---|---|---|---|---|
| 1-3 | R1 | a: at once; b: after a reboot plus the thermal gate; c: after 30 min idle on the charger | none (echo `layout=none sync=none temp=none`) | shared store, E about 221,756 flat |
| 4 | R4 | a | `risu-measure-native-sync=off` | same shared store |
| 5 | R2a | a, LAST on the shared store (it adds `assets/zz/`) | `risu-measure-native-layout=zz` | same shared store; control is R1a |
| 6 | R3 | 1 run, up to 3 if borderline | `risu-measure-native-layout=shard32` | `pm clear` first (empty store) |
| 7 | R5 | a | `risu-measure-native-temp=subdir` | `pm clear` first; flat layout; compare with D4 at E = 150k |

**Record at every arm.**
- E: the `held listing, N keys` note before the arm (MC-7303). A drifted store is not restored; restate E.
- The `native measure knobs ...` echo. It must match the table; a mismatch is a stop.
- Every `native stage w` note and the `native stage totals` note (per window: create, write, sync, rename, other and window ms).
- `copy ended done, written W present P invalid I`.
- Thermal zone and battery temperature at the start and at the peak; wall time; any `store2 asset sweep:` console line.

**Stop conditions** (record and park per the stop-and-carry-forward rule):
- no `native stage` notes or no echo note;
- `native measure knob invalid <key>`: fix the value and re-run the same arm with the same seed (nothing was written);
- `present > 0` or `invalid > 0` (seed reuse or a refused key);
- `native route: ... fallback`, `over bound` or `plan refused` (the JS route ran);
- R4: the totals show `sync` above 0.00 ms (the knob did not reach Rust; no host test can see this, see Leftovers);
- any arm other than R4 whose totals show `sync` at 0.00 ms or a sync count of 0 (the default knobs are wrong, so the control arms are void);
- thermal zone above 42 C; the copy ends `failed` (record the text); any device other than the leased Note 9 in adb.

**Accept criteria:** findings section 4, rows R1, R4, R2a, R3 and R5. A nested-key arm (R2a, R3) leaves a store whose database references flat keys that are absent, so the characters' images show missing afterwards; this is expected on a disposable store and not a finding.

## Tests (session runs; Gate 2 results are in the PR)

- Rust: `cargo test --lib native_` without the feature 85 pass; with `--features measure` 92 pass (two existing tests, `rf14_a_fill_leaves_the_import_slot_as_it_was` and `the_copied_bytes_read_is_minus_one_unless_a_job_copies`, fail intermittently in parallel in the feature build, the same on an unmodified base; they pass with `--test-threads=1`). `cargo check --lib --target aarch64-linux-android` with and without the feature finish. A host release library without the feature contains none of `risu-measure-tmp`, `noFileSync`, `tempSubdir`.
- Page: see the PR body for the vitest, source-scan and `pnpm check` counts.
- Device Test-Runner: all passed (514 pass, 1 existing skip).

## Leftovers

- No host test can see that the feature command passes its `knobs` to the copy, or that absent knobs default to sync on (mutants M12, RM5). The Sync-column stop conditions (R4 above 0, every other arm at 0) catch both on the device.
- The host tests count the flush decision (`file_syncs`), not the `fsync` itself: a mutant that drops the `sync_all` call but keeps the counter passes (RM3). The flush call follows the counter in `MeasuredOps::create_synced` by reading; no host test can observe an fsync.
- CI runs no cargo: the Rust release-inertness proofs (the arity check of the release command, the string check, the unchanged `RealOps`) run only in sessions.
- Device rows R1, R4, R2a, R3 (and R5) are owed; lane A queues them.
