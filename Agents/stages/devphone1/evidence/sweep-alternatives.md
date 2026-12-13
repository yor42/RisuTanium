STATUS: COMPLETE (read-only source read; nothing executed; no device, network or build)

# Alternatives to the 25 h Note 9 leg for the startup asset sweep

Snapshot: worktree C:\Projects\RisuAI\.claude\worktrees\devphone1 (origin/main 8ca3aeb8b). Files read: sweep/run.ts, ageRecord.ts, params.ts, dryRunMeasure.ts, index.ts, maintenance.ts (lines 95-132, 198-284, 340-380), sweepRun.test.ts (C1-C3 and describe list), rtbRestoreSweepNode.svelte.test.ts and sweepRunNode.test.ts (grep only), Findings-2026-12-07-phone-storage-349.md R1, Findings-2026-12-07-orphan-sweep-plan.md (grep only). Not read: sweep/dryRun.ts, record.ts, keepSet.ts internals, UI of the manual clean-up, any Rust code.

## Summary

- REFUTED premise: "the sweep needs a 25 h wait to be exercised". The wait exists only for the automatic pass. The manual "clean up unused files" entry (maintenance.ts runManualCleanUp, run.ts `manual`) skips the age wait on a Tauri page: "The person's confirmation replaces the age wait: every fresh candidate is deletable and no record is written" (run.ts ~407). It runs the same gate, listing, keep-set, fences, per-batch casCommit freshness probe, hold and `store.delete` on the real store2 Android I/O. Only the age rule is skipped.
- The age rule is pure (ageRecord.ts decideAge/ageOf, no I/O) and takes the clock as input. `AssetSweepEnv.now` and `minAgeMs` are already seams in run.ts, but production passes neither (maintenance.ts line 130 spreads only `live` facts plus session/store/pace/sampleClock/scanBudget; `now` and `minAgeMs` stay default). No settable clock or age-record API exists in the MEASURE build: the only globals installed under `if (MEASURE)` are `__risuSweepDryRun` (run/orphans/sizeProbe, all read-only), the gc measure, import bench and script measure. `__risuSweepDryRun.run()` takes `now` only via deps (tests), not from the console.
- INFERENCE: no supported API writes `store2-sweep`; doing it on the device by hand (CDP write of the record key) is "hand-editing app state" and is ruled out.
- The assets20k fixture gives 0 candidates (R1: candidates 0, ageRecord items 0), so even a 25 h wait would have deleted nothing. Any on-device sweep proof needs a fixture with real orphans first.

## What the sweep refuses to delete (run.ts, read)

Deletes nothing and writes nothing when: kind is not tauri/node or no backend (skipped); gate refused (staging, etc.); listing failed; auto pass and count over limit 50,000 or unknown; keep-set incomplete; fences (commit key, fence, legacy files, tauri flush pending); record too new or unreadable I/O; Node: other tab / no Web Locks (auto), no server time. Per asset it keeps: anything named by the closure keep-set over current + retained restore points + pins; anything this page wrote (writtenThisPage); anything the resident database refers to; names nested under `assets/` (not assets); on Node anything whose revision moved (third-sighting rule). Stops (no further delete, no record): shouldStop (busy, parked save loop, unsaved changes, restore, native import/export job), idle session, moved fence, stale page, failed probe. Moved commit key rebuilds the keep-set, max 2 rounds then `commit-conflict`.

## Ranked options

### 1. Existing Vitest suites (run now; logic of the age rule and the deletion path)
- Run: `node node_modules/vitest/vitest.mjs run src/ts/storage/tests/store2/sweepRun.test.ts src/ts/storage/tests/store2/sweepAgeRecord.test.ts src/ts/storage/tests/store2/gcPassAged.test.ts src/ts/storage/tests/store2/sweepDryRunMeasure.test.ts` (in a worktree with node_modules; not pnpm through a junction per memory). sweepRun C1 literally is "first pass records, pass 24 h later deletes, referenced kept" using `world.now += DAY + 1000` (injected clock), C3 young, C13 skew, C2 retained/pinned kept. Orphans are built as `libraryWorld(['orphan.png'])`.
- Proves: the full two-pass decision and every keep/refuse rule above against an in-memory store with an injected clock. Does not prove: Android store2 I/O, native gate/casCommit, real clock, real restore-point retention.
- Cost: seconds, no device. Rules: none. Clock seam: yes (`world.now`, env.now). I did not execute them; PASS status of the current tree unknown (CI covers them).

### 2. Node server leg (real server.cjs, real file store; includes true clock sampling)
- sweepRunNode.test.ts runs `runAssetSweep` against the real `server/node/server.cjs`; planted records use `Date.now() - DAY - HOUR` (lines 162, 432, 619) with real revisions, so the third-sighting and revision binding are exercised over HTTP guarded routes. rtbRestoreSweepNode.svelte.test.ts races the sweep against a restore marker. Run: `node node_modules/vitest/vitest.mjs run src/ts/storage/tests/store2/sweepRunNode.test.ts src/ts/drive/tests/rtbRestoreSweepNode.svelte.test.ts`.
- Proves: aged delete on a real server file store with guarded removeChecked. Does not prove: Android Tauri files store, Tauri gate/casCommit, WebView. Planted record is written by the test through the store (test scratch server, not app state). Cost: seconds to a minute, port use. Seam: planted `at` in the past plus env.minAgeMs.

### 3. Manual clean-up on the Note 9 with a fixture that has real orphans (on-device I/O, no age wait)
- Steps (INFERENCE for the UI path, not read): lease Note 9, pm clear, push a synthetic fixture whose store holds unreferenced assets (see option 7), import, then use the Settings "clean up unused files" button (runManualCleanUp). `plan` step returns planned/candidates/deletable; confirm; `delete` removes the approved names; console line `store2 asset sweep: status=done phase=swept ... deleted=N`. `__risuSweepDryRun.orphans()` beforehand and after gives the same count/bytes read-only.
- Proves on device: listing, keep-set, fences, native casCommit probe, `store.delete` of `assets/<name>` on the Tauri files store, release of object URLs, and that referenced assets survive. Does NOT prove: the 24 h age rule, the automatic startup trigger (30 s idle) or the age record being written (manual on Tauri writes no record; run.ts "writes no record").
- Cost: one lease session, normal fixture push; all through the app UI, so no hand-edited state. This is the closest on-device substitute and removes the "25 h" need for the delete path.

### 4. Automatic pass on the Note 9 with a shortened minimum age (needs a test build; decision for the maintainer)
- Seam gap: `minAgeMs` and `now` exist in the env but nothing connects them to a build flag. INFERENCE: a MEASURE-only override (e.g. read `risu-measure-sweep-min-age` like `risu-measure-import`) in maintenance.ts line 130 would let boot 1 record and boot 2 delete minutes later. It is an application-code change (production-path adjacent, folds away when MEASURE is false like the dry-run install), so it needs the gates; build forbidden in this dispatch.
- Proves: the actual startup trigger, age record write on Android, record-then-sweep across two real boots, with real orphans. Does not prove the real 24 h constant (still 24 h * 1000 by params; unit-tested). Cost: small code change, APK build, one lease (two boots, minutes). Rule fit: no hand-editing; synthetic fixture.

### 5. Tauri desktop leg (same store2 tauri code, PC sandbox profile)
- INFERENCE: runAssetSweep treats `kind: 'tauri'` identically on desktop; the desktop profile is synthetic-only (memory). Manual clean-up (option 3) can run there with CDP-only PC rows per live-checks; the automatic 24 h rule has the same problem as on the phone. The file store differs from Android's (transportKind 'other' vs ranged reads, dryRunMeasure sizeProbeFor), so it proves the Tauri gate and delete path but not the Android transport. Cost: PC run, no lease. Not read: desktop profile procedures.

### 6. Real clock leg by starting early on a non-Note-9 / long-held host
- Run the Node server (option 2's server) or a desktop profile for 25 h without a device lease: boot once, wait >24 h, boot again. Proves the real clock path (Node uses server `sampleClock`; also needs a third sighting, so 2 x 24 h+ on Node). Cost: wall time, not agent time. Rules: no device. INFERENCE on third-sighting: from ageRecord.ts decideSightings, a Node orphan needs record1 (first sighting unmarked), record2 >= 24 h (marked), record3 >= 24 h (delete). So a Node real-clock leg needs about 48 h, not 25 h.

### 7. Building real orphan candidates (needed for options 3, 4, 5)
- A. Fixture with unreferenced assets: a synthetic `.bin` whose `assets/` has entries no character names (asset-gc-cold-read-repro.svelte.harness.ts and c806-library.mjs under Agents/Tools/save-gen and node-scale generate synthetic libraries; whether they can emit unreferenced assets: not read, UNCERTAIN). Cleanest, repeatable.
- B. Interrupted import: Findings orphan-sweep-plan line 20 and 25 say orphans of a never-committed import are named by none and are swept later. R1 import copy took about 16 s on the phone and was not interrupted. Kill the app (am force-stop is not a hand edit of app state) during the native copy window (about 16 s after "native route: copy started"); `__risuSweepDryRun.orphans()` then should report candidates. INFERENCE; a partial retry that commits makes them referenced again.
- C. Import then delete a character: INFERENCE that this does not yield orphans quickly: run.ts keep-set is {current} + retained restore points + pins, so a deleted character's assets stay kept while a retained manifest names them; also the cold-collector (gc/) may be what removes them. Only works once retention has rolled off. Not recommended as a fast route.

## Recommendation (labelled opinion)
Cover the age rule with options 1 and 2 (no device), and the Android delete I/O with option 3 on a fixture built per 7A or 7B. Option 4 is the only way to see the automatic startup path and record write on Android before 24 h, at the cost of a gated code change.

## Open items / observations that would settle things
- Does the manual clean-up button exist and reach Android in this build (maintenance.ts runManualCleanUp exported; UI caller not located)? Grep callers.
- Do the save-gen/node-scale harnesses emit unreferenced assets (read c806-library.mjs).
- Run the four Vitest files to confirm green on this tree.
- Scratch artifacts created: none besides this file.
