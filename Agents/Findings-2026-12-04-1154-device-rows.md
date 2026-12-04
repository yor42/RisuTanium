# Findings: #1154 device rows R1, R4, R2a, R3, R5 on the measure build (2026-12-04)

Refs #1154. Documents only. Maintainer ruling 2026-12-04: measure first; no layout or fsync change; nothing ships in release behaviour. Row definitions: `Agents/Findings-2026-12-02-1154-copy-growth.md` section 4. Knobs and build: `Agents/stages/1154/STAGE_MEASURE_HANDOFF.md` (PR #1297). Raw per-run files (ring unions, progress, battery series, adb command logs, result files, picker crops) stay in `%TEMP%\risu-b715\1154rows\` and are not committed. Lines marked JUDGEMENT are this session's; everything else is an observation from the ring notes or the runners' result files, which this session re-read (the stage numbers below were recomputed from `ring-union.jsonl`, not copied from hand-backs).

## Verdict

1. **The slow state did not reproduce.** On Note 9 phone 1, from a store emptied by `pm clear`, the native copy cost about 4.4 ms per file from the first window to 150,026 files, then on to 221,756 and 241,860 files in `assets/`: create 0.23 to 0.33 ms, rename 0.17 to 0.26 ms per window, no growth at all. Runs D4 and G reached create 19.5 ms and rename 51.9 ms per file at the same entry counts (findings 1202 section 2.1). Entries in one flat directory are therefore not sufficient to cause the slowdown (READ, n = 1 per arm, one phone).
2. **The rows could not answer their questions as written.** R1 (state or time) assumed a store that is slow at E = 221,756; on this phone that store is fast in all three arms, so the H2 time-only hypothesis is neither confirmed nor rejected by R1 (the control arm had no slow baseline). R3 (per directory or global) compares against a flat control that is itself fast, so the per-directory hypothesis is untestable on this phone.
3. **Fsync is the cost on this phone, and create and rename depend on it too.** With per-file `sync_all` skipped (R4) the 5,026-file copy took 1.5 s against 23.3 s with it (R1a): 0.30 ms per file against 4.64 ms. Create fell from 0.30 to 0.08 ms and rename from 0.23 to 0.06 ms with sync off, so some of their cost is coupled to the per-file commit (journal), consistent with the H-J reading in findings 1202 but at tenths of a millisecond, not tens.
4. **What differs between this phone and the D4/G phone is the open question** (phone 2, long history, 85 GB free then; phone 1 here, freshly cleared, 100 GB free). Not measured: ext4 and journal state, directory age and fragmentation, deleted-file history, kernel counters. Mechanism of the original slowdown is still not established (INFERRED from absence).

## Phone, build, state

| item | value |
|---|---|
| Phone | Note 9 phone 1, SM-N960N, serial `29f3cde9193f7ece`, Android 10, viewport 411x773, USB powered, Wi-Fi off (`wifi_enabled=off associated=no validated=no` at start and end of every run) |
| Build | origin/main `834171100e9eb15a4f07e58371feb5e979709893` (contains #1297), release kind, `-Measure -MeasureFeature` (`feature=measure`), unsigned as built sha256 `4F238A14CE8CAC8446BCE93B5872C30DB344AA52AAE8BD9F79D2688FDA92526F`, test-key signed and installed sha256 `5315B70F38413E7BC492BF9127222498B9111C415781DF4B4E9CB3E3F27ADA2A` (`apk-readback match=yes` at start and end of every run); test key SHA-256 `69c387cd...29aaf`; never the release key |
| Build tree | detached worktree of that commit; `node_modules` junction; gitignored generated Android files copied from the main checkout (the preflight's recipe); `git status` showed only `AndroidManifest.xml` and `gradlew` (eol churn), `git diff --ignore-cr-at-eol --stat` empty |
| Build check | passed on the first import: a `native measure knobs ...` note before the copy and `native stage w0` by 1,000 files (every run) |
| Lease | `android-build` `req-1154rows-build` (released after the build); `note9` `req-1154rows-phone`, phone 1; released after the last run through `workflow-device-reset.mjs end`, which stopped for "no start baseline" (the grant owed no reset, so `start` was never run) and released without `--clean`: phone 1 is now marked `needsReset: true` |
| Store at start | 18,000 files in `assets/`, 485 characters (a profile from earlier sessions), not the ~221,756 store the rows were specified for (MC-7421) |
| Store reset | `pm clear` before b0, R3 and R5 (playground rules, synthetic data) |

Fixtures (outside the repository, `synth-bin-gen.mjs --scale assets-only --asset-bytes 2048-6144`; the manifests were checked for name overlap across all seven files: none): `g150k` seed 1337, 150,026 assets (634,038,257 B, sha256 `74b13129...4749`); `top` seed 1338, 71,730 assets (`b71f3e0a...c8c8`); `r1a` 4242, `r1b` 4243, `r1c` 4244, `r4` 4245, `r2a` 4246, each 5,026 assets (`f3260720...`, `1b0c0215...`, `656ca7f6...`, `f02ded14...`, `d72b7de4...`). 150,026 plus 71,730 is exactly 221,756.

## Runs (ring notes; per-file ms means from `native stage totals`; E = `held listing` note or the `assets/` count)

| run | purpose | knobs echo | E at start | copy | total ms | create | write | sync | rename | other | written / present / invalid |
|---|---|---|---|---|---|---|---|---|---|---|---|
| b0 | store build: flat 150k after `pm clear` | none none none | 0 | 150,026 | 662,083 | 0.28 | 0.08 | 3.66 | 0.21 | 0.13 | 150026 / 0 / 0 |
| b1 | store build: flat top-up to E 221,756 | none none none | 150,026 | 71,730 | 327,022 | 0.29 | 0.09 | 3.78 | 0.23 | 0.13 | 71730 / 0 / 0 |
| R1a | at once | none none none | 221,756 | 5,026 | 23,321 | 0.30 | 0.09 | 3.77 | 0.23 | 0.13 | 5026 / 0 / 0 |
| R1b | after `reboot` (guard accepted; boot completed 40 s later; 3 min settle; thermal gate passed) | none none none | 226,782 | 5,026 | 24,220 | 0.30 | 0.09 | 3.94 | 0.23 | 0.13 | 5026 / 0 / 0 |
| R1c | after about 31 min idle on the charger, no reboot | none none none | 231,808 | 5,026 | 23,628 | 0.30 | 0.10 | 3.87 | 0.23 | 0.14 | 5026 / 0 / 0 |
| R4 | per-file sync skipped | none **off** none | 236,834 | 5,026 | 1,520 | 0.08 | 0.02 | **0.00** | 0.06 | 0.02 | 5026 / 0 / 0 |
| R2a | keys `assets/zz/<name>` into a new directory | **zz** none none | 241,860 | 5,026 | 27,007 | 0.32 | 0.11 | 4.46 | 0.25 | 0.16 | 5026 / 0 / 0 |
| R3 | `pm clear`; 150k fanned into 32 directories `assets/<hh>/` | **shard32** none none | 0 | 150,026 | 637,656 | 0.27 | 0.08 | 3.55 | 0.19 | 0.12 | 150026 / 0 / 0 |
| R5 | `pm clear`; flat 150k, temps in `assets/risu-measure-tmp/` | none none **subdir** | 0 | 150,026 | 768,219 | 0.29 | 0.11 | 4.27 | 0.25 | 0.16 | 150026 / 0 / 0 |

`sourceRead` was 0.01 to 0.03 ms in every run. Every echo matched its table row. No run had a stop condition: no `knob invalid`, no fallback, `over bound` or `plan refused`, `present` and `invalid` 0 everywhere, R4 `sync` 0.00 ms and every other arm above 0 (the default-knob and knob-reach mutants M12 and RM5 are thereby observed on the device). Each run's own result file is `%TEMP%\risu-b715\1154rows\pr1154-<run>-result.md`.

### Per-window curves (per-file ms in the 1,000-file window ending at the mark)

| files | b0 wall / create / sync / rename | R3 (shard32) wall / create / sync / rename | R5 (temp subdir) wall / create / sync / rename |
|---|---|---|---|
| 1,000 | 4408 / 0.23 / 3.77 / 0.17 | 4682 / 0.26 / 3.97 / 0.17 | 5246 / 0.27 / 4.42 / 0.24 |
| 10,000 | 4626 / 0.27 / 3.89 / 0.20 | 4298 / 0.25 / 3.62 / 0.19 | 5068 / 0.29 / 4.22 / 0.25 |
| 50,000 | 4352 / 0.28 / 3.63 / 0.21 | 4017 / 0.25 / 3.36 / 0.19 | 4866 / 0.29 / 4.05 / 0.23 |
| 100,000 | 4280 / 0.29 / 3.53 / 0.21 | 4123 / 0.27 / 3.43 / 0.19 | 5305 / 0.29 / 4.41 / 0.26 |
| 150,000 | 4203 / 0.29 / 3.46 / 0.21 | 4155 / 0.26 / 3.48 / 0.19 | 4694 / 0.27 / 3.97 / 0.20 |
| window wall min / median / max (ms) | 3756 / 4447 / 4753 | 3927 / 4199 / 4808 | 4661 / 5130 / 5374 |
| largest single-window create / rename | 0.33 / 0.26 | 0.30 / 0.24 | 0.33 / 0.28 |

All 150 windows were captured in each of the three 150k runs (the ring holds 200 entries; the saver unioned it at 1 Hz; in R3 the first saver launch died and was relaunched before the first note, and the union still holds windows w0 to w149). b1 has 71 windows.

Thermal (battery tenths of a degree, from the saver's 30 s series): b0 30.3 to 33.0 C, R3 29.4 to 32.2 C, R5 31.4 to 33.6 C; thermalservice CPU zone read at the end 36.3 C (b0), 38.2 C (R3), 41.6 C (R5, below the 42 C stop); at the start of every arm the CPU zone was at or below 34.1 C (gate 36.0 C), battery at or below 32.5 C.

## What each row established

- **R1 (state or time).** Arm a first window: create 0.29 ms, rename 0.23 ms. Neither of the findings' two predictions applies: G's tail was create 19.5 and rename 51.9 ms; G's start was create 3.6 and rename 11.8 ms (or about 12 ms rename). All three arms (a at E 221,756; b after a reboot; c after 31 minutes idle) are within 4 percent of each other on window wall time (4,556, 4,726, 4,667 ms mean per 1,000 files), so on this phone neither a reboot nor an idle period changes anything, because there is nothing to change. JUDGEMENT: R1 says nothing about whether the time-only hypothesis holds on the phone that produced D4 and G.
- **R4 (journal coupling).** Sync skipped: sync 0.00 ms, whole copy 15 times faster (0.30 against 4.64 ms per file); create and rename also drop to about a quarter. Accept criteria of section 4 ("rename and create fall to at most about 15 and 5 ms at E = 222k") are met trivially, because they were already below that with sync on. The informative part is the ratio: on this phone the sync stage is about 81 percent of the copy time (skipping it removes about 94 percent, including the coupled create and rename drop), and part of create and rename waits on it (0.30 to 0.08 ms, 0.23 to 0.06 ms). That supports "the commit is the cost" but at a scale where nothing was slow, so it does not establish that the commit drives the original growth (JUDGEMENT).
- **R2a (per directory or global).** A new subdirectory at E about 241,860 behaved like the flat directory (create 0.32, rename 0.25 ms against 0.30 and 0.23 for R1a). No directory-size effect is visible at this scale; the flat control was not slow either, so this does not separate a per-directory cost from a global one.
- **R3 (decisive row for sharding).** 150k keys fanned into 32 directories (4,461 to 4,811 files per directory, 150,026 in total) cost create 0.27, rename 0.19 ms per file, flat for the whole run, and finished in 637.7 s against 662.1 s flat (b0). The accept test ("stay near the E = 20k values, or rise to 30 ms or more") reads "stays low" and would, taken alone, say sharding helps; JUDGEMENT: it does not, because the flat arm on the same phone, same build and same state (b0) stayed low as well. The 4 percent difference between the two is inside the run-to-run spread seen between R5, b0 and R3 and has no stated cause. A layout change must not be proposed on this evidence.
- **R5 (temp directory).** Temps in `assets/risu-measure-tmp/` (`temp=subdir`): create 0.29, rename 0.25 ms, total 768.2 s, 16 percent slower than the flat default (b0, 662.1 s) and 20 percent slower than R3. It is not below the default. The slower wall time comes mostly with a higher sync cost (4.27 against 3.66 ms) and a warmer phone (R5 battery 31.4 to 33.6 C against 30.3 to 33.0 C for b0; CPU zone at the end 41.6 C against 36.3 C), not with create or rename (INFERRED; no thermal A/B was run). The accept criterion ("the 150k curve falls clearly below D4's 37.8 ms") is met in the trivial sense that every run on this phone was far below it, and not met in the sense that matters: R5 is no faster than the default on the same phone.

## Not run, or not as specified

- **The slow store itself.** The ~221,756-entry store from run G did not exist on any leased phone. It was rebuilt from empty on phone 1 by two imports (b0, b1) with default knobs; the result was a fast store at exactly 221,756 entries (the `held listing` note of R1a reads `221756 keys`). A store reached by one 150k import from empty on phone 2 (D4) was slow; the two builds differ by phone and history, so the phone or its history, not the build or the count, is the candidate variable. This session did not run phone 2.
- **Confirm 3 never appeared** for the 5,027-entry fixtures (R1a to R4 and R2a), so T0 (accept time) is undefined for them; the pick tap time is in each result file. It appeared for b0 (T0 1796354351563 ms), b1 (1796356112474), R3 (1796360597452) and R5 (1796361707214). The native copy of the 5,026 files took 23.3 to 27.0 s in the sync-on arms (R4 1.5 s). Not investigated; the count notice appears only above some entry or byte threshold (findings 1204 C2 saw none at 19,999 entries).
- `/proc/meminfo`, `/proc/fs/jbd2/*` and kernel counters: not read (the app sandbox has no route and the guard allows no such read); `Slab`, `Dirty`, `Writeback` per 10,000 marks (section 4 optional): not collected.
- n = 1 per arm; the section 4 repeat for R3 (n = 3 if borderline) was not triggered because R3 was not borderline.
- `store2 asset sweep:` console lines: not collected.
- A nested-key arm leaves database references to flat keys that are absent (expected; R2a and R3 left disposable stores; phone 1 now holds the R5 store: 150,026 flat files, 20 characters).

## Deviations and incidents (named)

1. Store rebuilt, not restated (MC-7421); `pm clear` three times (b0, R3, R5).
2. After `pm clear` the app opened its first-run wizard; the maintainer-side ruling for run b0 was to tap its own OK on a notice and then "설정 건너뛰기" (skip setup) once (MC-7422).
3. The native picker: the first runner's guard screencap was denied by the permission system; this session asked the maintainer (AskUserQuestion) and was told to allow picker screencaps with crops only (MC-7420). The b0 runner's screencap before that ruling (`s5-picker.png`) exposed other file names in the Downloads list; it was never opened or quoted, and no file name other than the fixtures is in any result file. Every later picker crop was limited to the title, the search field and the fixture row.
4. Phone 1's Korean keyboard mangled `input text`; one `shell input keyevent 204` (language switch), a field clear and one retype fixed it in every run (MC-7423).
5. Out-of-list `dumpsys window` calls: one by the b1 runner (`dumpsys window windows`, output discarded unread), one at the end of the R1a run (output discarded), one R3 attempt denied by the classifier before it ran, and one unneeded `dumpsys activity activities` (R5, output discarded). None was read or recorded.
6. A foreign forward `2ac80128013f7ece tcp:6311` (another session's phone 2) appeared in `forward --list` and disappeared during R1a; it was never touched.
7. `input text` once without a crop of that step (b1), and blind clear-field taps cropped only after the tap (R1a): no input left the picker or the app.
8. The first dispatch of R1c-R5 briefs used the Sonnet `sonnet-coder` as the device runner, not the Haiku `device-runner`, because the rows need judgement at each step (MC-7424). The phone lease was kept alive by a background renewal loop that hit its two-hour limit once; the session renewed by hand and restarted it with no lapse.
9. Lease end: the helper `end` reported "no start baseline" (the grant owed no reset, so `start` was not run); it released without `--clean`, leaving phone 1 `needsReset`. The runners recorded the packages seen; no census was taken by this session at the end.

## Recommendation (JUDGEMENT, for the maintainer and lane A)

- **Do not plan a layout change, a temp directory or a durability change from these rows.** On a phone in the state of phone 1 the copy has no per-entry growth, a shard changes nothing (R3 against b0), a temp directory is not faster (R5), and the only large lever, skipping the per-file fsync (R4, about 15 times), is the durability contract (findings 1202 option C), which needs its own maintainer decision and is not justified by a slowdown that did not appear.
- **The original slowdown is a property of the phone's state, not of the entry count.** The cheapest next discriminator: run R1a (5,000 new entries, one worker, default knobs) on phone 2, the phone that produced D4 and G, before any `pm clear`, and record E from the `held listing` note and `assets/` count; if it is slow there (create at or above 15 ms, rename at or above 40 ms) and fast on phone 1, the cause is device or store history; then compare `/proc/fs/jbd2` and `df` of the two phones through whatever read the guard allows, and test whether a `pm clear` on phone 2 restores a fast store. If phone 2 is fast too, D4 and G were affected by something outside the copy (a concurrent job, thermal state, build difference), and #1154 can close with the finding that the slowdown does not recur on a fresh store.
- A user-visible check is owed by nobody: the measure build is not released and no release behaviour changed.

## Leftovers

- #1154 stays open. Device rows owed, if lane A wants them: R1a on phone 2 as above (needs the maintainer's phone 2 availability; the lease said phone 2 was free at 2026-12-04 10:55 local, then busy).
- Phone 1 holds the R5 store and `needsReset: true` in the lease records; the next holder resets it.
- The two scratch worktrees (`.claude/worktrees/1154-rows-apk` with the node_modules junction and the jniLibs symlink; the session's own `.claude/worktrees/1154-rows`) are for lane A to remove; the APK worktree must have its junction removed non-recursively and the `libalib.so` link deleted before `worktree remove`.
- The fixtures and run folders remain under `%TEMP%\risu-b715\1154rows\` (about 0.9 GB) for lane A's disposal.
