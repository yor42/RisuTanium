# #1851 stage handoff: a full `.bin` export carries only referenced assets

- Date: 2026-12-12. Branch `claude/1851`, based on origin/main `746033085`. Single stage; the PR closes #1851.
- Origin: smoke finding F1 (`Agents/Findings-2026-12-11-desktop-smoke.md`, PR #1849): after a restore over a profile that already held assets, the next `.bin` export carried 2,042 assets the restored data does not reference.

## Cause (traced, then reproduced)

- A `.bin` or `.rtb` restore replaces the data and only adds or overwrites asset files; it never deletes, the same as upstream. The replaced profile becomes a restore point, and the sweep keeps every file a restore point names (MC-2214), so the old profile's files stay.
- The full `.bin` export wrote every key under `assets/`, referenced or not. `.rtb` already wrote only referenced assets (MC-327 item 3, MC-687 item 7). Upstream also exports every `.png`, but deletes unreferenced assets at every boot, so its files stay clean.
- Reproduced on the web build of base `64028e6d5` through CDP with two synthetic fixtures (MC-10831): restoring A then B (299 assets each, no shared names) left 598 assets in the store, and the export carried all 598.

## Decisions

- MC-10830: a full `.bin` exports only the assets the current data references, falling back to every asset when it cannot vouch for a list; nothing is deleted on the device.
- MC-10831: reproduction by web CDP only.
- MC-10832: no notice for the files left out (plugin-data-only and chat-text-only files included).
- MC-10833: the two stray synthetic exports in the maintainer's Downloads were deleted.
- Records: `Agents/mc/1851.md` (MC-10830..10833; block 10830..10839, 10834..10839 unused).

## What changed

- New pure seam `src/ts/drive/binAssetSelection.ts`: the early selection from the live database, the store2 stub bodies the export reads and the module snapshot, using the store2 collectors and `AssetKeySet` (the `.rtb` and sweep comparison). Every case it cannot vouch for (a page that is not store2, an unread or legacy stub, a module stub, a throw) selects every asset.
- `src/ts/drive/exportInline.ts`: records each read stub body's asset list.
- `src/ts/drive/backuplocal.ts`: filters the one listing that feeds the JS, Node and native routes and both oversize prompts. An encode-time top-up recomputes references from the tree actually encoded and adds any listed key the early selection dropped, which closes the window between selection and encode.
- `src/ts/globalApi.svelte.ts`: `getUncleanablesSync` keeps loadout icons (it only widens the sweep's in-memory keep set).
- Comment-only: `src/ts/drive/nativeExport.ts`, `src-tauri/src/native_export.rs`.
- Tests: new reproducers and guards (`binAssetSelection.test.ts`, `backuplocalReferencedAssets*.test.ts`, `referencedAssetFixtures.ts`, `upstreamUncleanablesMirror.ts`). Existing tests that planted unreferenced files now give their data producer-shaped references. The native-export goldens `page-db.bin` and `expected.bin` were regenerated because the test database now references its files. `page-out.bin`, `assets.json` and `vectors.json` are byte-identical, and `cargo test --lib native_export` passed (89).

## Gates and evidence (scratch under `%TEMP%\risu-b715\1851`)

- Trace `trace.md`; plan `plan-v1.md` to `plan-v3.md`; Gate 1 (opus-reviewer) `gate1-r1.md` [REJECT], `gate1-r2.md` [REJECT] (test coverage; the mechanism was accepted), `gate1-r3.md` [EDITORIAL], with P1 to P6 applied in implementation.
- Implementation `impl/result.md`: the reproducers were recorded red on base. On the rebased tree (`rebased/`), `src/ts/drive` and `src/ts/storage` ran as whole directories (905 files, 20,573 tests passed) and `pnpm check` reported 0 errors.
- Mutants `mut/mutants.md`: 30 runs, all killed.
- Gate 2 (opus-reviewer) `gate2-r1.md` [EDITORIAL]: E1 to E3 (titles and a comment) were applied by test-warrior (`ed1/edits.md`, 170 tests passed). E4 was a wrong sentence in the implementer's report: the late selection runs on every full export and returns nothing unless the early mode is filter. No code change.
- Web runs (production `dist`, local Node server, own Chrome, CDP only, synthetic fixtures A and B with 299 assets each and no shared names):
  - Base `w1/out/result.md`: after restoring A then B, the store held 598 assets and the export carried all 598 (151,336,884 bytes).
  - After fix `w2/out/result.md`: the build is the working tree's diff applied to `64028e6d5`, the same diff as the PR (diff SHA-256 `7FB6D0A1…`). The store again held 598 assets, but the export carried 299, all of them B's and none of A's (74,983,111 bytes). Verified against B's manifest: 299 of 299 assets matched, none missing and none extra. The one remaining difference is the known `botPresets` addition (#1833 F2).
- Run slip: in the after-fix run, two early export attempts landed in the maintainer's Downloads. They were deleted on the maintainer's yes (MC-10833).

## Known limitations (stated in the PR)

1. Files referenced only from V3 plugin data or chat text are left out of the `.bin` with no notice (MC-10832). They stay on the device until the sweep removes them.
2. A key the early selection left out that the encode-time top-up writes is not named by the upstream-oversize prompt when it is over 100 MiB. This covers every left-out key when the late set is `all`, and otherwise only re-referenced ones.
3. A re-referenced unused file at or over the 4 GiB entry limit is left out and named only in the finished report, not in a pre-export confirm (MC-223). This needs a file of 4 GiB or more to be re-referenced while an export runs.

## Next

- Lane A merges the PR (merge commit) after green CI and removes the worktree. No further stage.
