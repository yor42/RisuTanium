# #1033 stage handoff: stage A0 (TypeScript only)

Date: 2026-11-30. Base: origin/main `9f740d463`. Branch `claude/1033-a0`. PR `Refs #1033` (the issue stays open for the build). Next stage: the Note 9 spike (never merges, MC-5489), then A.

## Completed (A0)
- `src/ts/drive/nativeImportPlan.ts` (new, pure): `classify`, `planAsset`, `route`; per-asset `{key, observed, compare, group}`; `group` is the dense fold-group id from `foldAssetKey`, only with `withGroups`.
- `src/ts/drive/backuplocal.ts`: the inline import loop routes through the planner (`classify` where it routed, `planAsset` where it noted and observed); outcomes unchanged.
- `src/ts/drive/binAssetHeld.ts`: read-only `listedSize(key)` on the judge.
- Vectors: `src/ts/drive/tests/binGoldens/native-copy/{vectors.bin, vectors.json, README.md}`, builder `src/ts/drive/tests/nativeCopyVectors.ts`, test `src/ts/drive/tests/nativeImportPlan.test.ts` (generator guard, T3, T4 x5).
- MC-5580, MC-5581 in `Agents/mc/1033-a0.md` (block 5580..5589).

## Decisions and deviations
- Vector producer part uses the exporter's header layout plus `encodeRisuSaveLegacy`, not a full `SaveLocalBackup` run (MC-5581). T3 proves the framing through the real importer. A later stage that wants a real-export part can add it beside the hand-placed section.
- Routing names are `decodeEntryName` output: the BOM vector entry's routing name is `bom.png` (the JS route drops a leading BOM). `vectors.json` carries `name` (file bytes) and `routingName`. Rust must decode the listing's raw name bytes the same way (the plan says so; this is the concrete case for T5/T7).
- The JS-route result for the leading-dot name is `invalidName` (store refuses); the case pair and NFC/NFD pair are stored separately on the in-memory file model.

## Tests and evidence
- `node node_modules/vitest/vitest.mjs run` on `src/ts/drive/tests/{backuplocal*,assetBatch*,binAssetHeld,binGoldens,rtbRestore*,backupRouter*,nativeImportPlan}`: 41 files, 975 tests passed (T21 compatibility; no existing test edited).
- T3 (compatibility guard) also passes with `origin/main`'s `backuplocal.ts` swapped in (before = after). T4 is a guard over a new module (cannot run pre-fix).
- Mutants in scratch `%TEMP%\risu-1033a0\scratch` (copy of `src`, junctioned `node_modules`), all KILLED: M20 (observe skipped, and a variant), M21, M22, M32, M34a (no NFC), M34b (no case fold), plus note-skipped, group-by-raw-key, `listedSize` on the wrong key. Script: `%TEMP%\risu-1033a0\mutants.cjs`.
- `svelte-check` (NODE_OPTIONS=--max-old-space-size=8192): 0 errors, 5 warnings (pre-existing; the load-config `ERR_INVALID_ARG_VALUE` line is printed by the tool before it completes).

## Gate 1 round 3 editorials 1-7
- Absorbed in A0: the vector side of 2 (the vectors hold a non-ASCII NFC/NFD pair and a Case/case pair, each with different bytes, so A's T5 can probe per group member). No other editorial touches TypeScript A0 code.
- Go to A (Rust): 2 (T5 probes with each group's own member keys: the vectors' non-ASCII pair `café`/`café` and the `Case`/`case` pair are in the vectors), 3 (TG1 workers-branch rename hook), 4 (FileOps has no read method: name the compare read), 7 (parity limitation text).
- Go to B: 5 (T1c: hold the arm reply pending, assert `click()` precedes its resolution; reverse on SP1-inverted (i)), 6 (S21/Security wording for the SP1-inverted (ii) look-back; fix the citation to the copy-time name line).
- Plan-text only (known limitation, no stage): 1 (risk 13 and I13: fold "no wider than `foldAssetKey`"; ß/ẞ may merge on APFS, unordered on the JS route as well).

## Instructions for the next stage
1. Spike (device): independent of A0 merging; A0's vectors are available to it.
2. A (Rust): read `vectors.json` through `CARGO_MANIFEST_DIR` (`src/ts/drive/tests/binGoldens/native-copy/`); `plan`/`planNoJudge` rows give the exact `{key, compare, group}` the page sends; `expected.stored` gives the bytes per key (hash by SHA-256) on a case-sensitive store. T5 must probe the host per group's own member keys.
3. B: the page's native plan calls `createNativeImportPlanner({judge, noteWritten, withGroups: true}).route(routingName, dataLength, tooLarge)` over the Rust listing's names through `decodeEntryName`; judge built before `lockCancel`.

---

# History: plan stage

## Plan stage (docs-only PR #1037)

(original heading: #1033 stage handoff: plan stage) (docs-only PR)

Date: 2026-11-30. Base: origin/main `6e4ca5df1`. Branch `claude/1033-slice1-plan`. Issue #1033 stays open for the build.

### Completed
- Plan r3: `Agents/stages/1033/PLAN.md` (designer, Opus; r0 -> r3).
- Gate 1: round 1 [REJECT] (5 substantive), round 2 [REJECT] (1 substantive; round 1 all closed), round 3 [EDITORIAL] (passed; 7 editorial findings, none blocking). Reports in `Agents/stages/1033/gate1/` (`gate1-report-1..3.md`).
- Senior-advisor challenge: AGREE WITH CHANGES (`gate1/advisor-1.md`); its plan corrections are applied in r2 (see the plan's "r2 changes" and "Finding dispositions").
- Sizing packet (AI-authored input, not an accepted report): `gate1/sizing.md`.
- Maintainer decisions: `Agents/mc/1033.md`, MC-5480..5489 plus one entry "MC-pending" (Q-R2-1, over-bound fallback shows nothing new) that needs an ID from lane A (block 5480..5489 is used up).

### Architectural decisions (summary; the plan is authoritative)
- Thin native task (MC-328 2): Rust holds the descriptor, lists headers from a cursor (cross-checked against the page index), copies the planned asset ranges into `assets/` through the existing key rules and temp+sync+rename write. The page keeps the container rules, routing (one pure `nativeImportPlan.ts` shared with the JS loop), the held judge, inlays and the commit. No Rust journal; no persisted progress record (MC-5482).
- Android URI: Kotlin capture of the WebView chooser result, paired with the launch, token-bound, cleared on a new page (MC-5480). Desktop: OS open dialog and a path arm (MC-5485..5487), all three desktop OSes (MC-5486), no sharing lock.
- Reload: the copy finishes, a card asks for a re-pick (MC-5481). Cancel stays refused after the point of no return (MC-5484). Wake lock only while Rust reports copying, non-reference-counted (MC-5483, D7).
- Stages: A0 (TS only) -> Spike (Note 9, never merges, MC-5489) -> A (Rust engine) -> B (Android wiring + reattach) -> C (Android keep-alive) -> D (desktop). See the plan's "Stages" table.

### Changed files (this PR)
`Agents/stages/1033/PLAN.md`, `Agents/stages/1033/STAGE_HANDOFF.md`, `Agents/stages/1033/gate1/*`, `Agents/mc/1033.md`. Docs only; CI skips `Agents/**`; nothing in `src` imports these.

### Tests
None run (plan stage). The plan's "Required tests" and "Mutants to kill" are the build's obligations.

### Unresolved, owed to the build
- Gate 1 round 3 editorial findings 1-7 (`gate1/gate1-report-3.md`): absorb in the stage that touches them (T5 non-ASCII probe, TG1 deterministic wiring, TG1 fake compare read, T1c kill condition for MA1, wording, two known limitations).
- D7 / MC-5415..5419 are not yet in the repository; PR C must not merge until lane A folds them.
- Release-check row R1 lives in PR B's device rows and in that stage's handoff.
- Third-party line citations come from an untracked `Cargo.lock`; re-check against the shipping build's lock (SP1 records wry/tauri versions).

### Next stage instructions
1. Lane A asks the maintainer to approve the plan.
2. First build session: stage A0 (TypeScript only, Sonnet coder per routing, Tier 2 Gate 2 by a fresh reviewer). The spike can be staged in parallel: device session, Note 9 only, adb touch on the picker allowed (MC-5489), synthetic data, branch never merges.
3. A waits for SP2's outcome, B for SP1's (plan "Spike" branches). Rust PRs carry host `cargo test` output and `cargo check --target aarch64-linux-android`.
