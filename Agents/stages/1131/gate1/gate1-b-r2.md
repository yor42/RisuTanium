[EDITORIAL]

# Gate 1 round 2: #1131 stage B plan amendment (PLAN-B.md r2)

## Summary

Reviewer: opus-reviewer, fresh, read-only. Plan: `Agents/stages/1131/PLAN-B.md` r2 (97 lines) in worktree `C:\Projects\RisuAI\.claude\worktrees\1131-b-rust` at HEAD `326f11d62`. `git status --short` there shows `?? Agents/mc/1131-b.md` and `?? Agents/stages/1131/PLAN-B.md` only.

I diffed r2 against the r1 copy `C:\Users\yor42\AppData\Local\Temp\risu-b715\1131b\PLAN-B-r1.md` (`git diff --no-index --stat`: 30 insertions, 10 deletions). Reading only; no build, test or mutant run.

- All seven round 1 findings are met in the plan text, not only in the dispositions table.
- MC-7910 (F1) and MC-7911 (eligibility and knob) exist in `Agents/mc/1131-b.md` and match the plan.
- The revision breaks no r3 invariant or failure scenario.
- One EDITORIAL item: the R12 fixture access path is missing from Expected files. It does not block.

## Round 1 findings: disposition check

| finding | verdict | where it is met (V) |
|---|---|---|
| F1 SUBSTANTIVE (URI outcome after `wt` open) | ACCEPTED | Step 5: opener error or panic gives `open-failed`/`kept` (PLAN-B.md:16). The outcome paragraph drops the `bytes > 0` split in `dispose_output` and `run_export` for `Arm::Uri` and revises PLAN-r2.md:61 (line 18). IB2 (line 80). R17 opener error and panic `kept` (line 41). R18 "every outcome `kept`, with or without bytes" (line 42). MB10 (line 63). MC-7910 states the same rule, including refusals before the open staying `none`. The existing stage A test `r9_the_uri_arm_never_removes` (native_export.rs:2411-2421) asserts `kept` with bytes, so it stays valid. |
| F2 SUBSTANTIVE (R12 coverage) | ACCEPTED | R12 now runs the `uri_rows()` refuse rows (which include the 7 own-provider forms), the localhost forms and the export_append list through `open_uri_with` with the real `OWN`. The accept rows reach the opener (line 40). MB9, wrong `own`, is killed by the own-provider rows (line 62). See E1 for where the test reads the fixture. |
| F3 SUBSTANTIVE (`MEASURE` gate, release fold) | ACCEPTED | T2-B now has `MEASURE` false through the `vi.mock` pattern, with each of `android`, `android,refuse-open` and `android,reject-staging` stored, which kills MB2's "without `MEASURE`" half. It adds `risu-measure-native-export` to `MEASURE_MARKERS` (line 44). `util/checkReleaseDist.mjs` is in Expected files (line 84). MC-7911 records the same. |
| F4 SUBSTANTIVE (r3 T12) | ACCEPTED | T1-B now carries T12's three assertions: staging only via `write_chunk*`, decoded chunk ≤ `WRITE_CHUNK_BYTES` (8 MiB), no other command carries page bytes (line 43). MT11 (Android) is listed against it (line 64). |
| F5 EDITORIAL (lock and drop order) | ACCEPTED | Line 19 states the guard is held across the opener, the handle drops before a refusal returns, and `close` drops it before `released`. Both checked against native_export.rs:959-1044 and 844-846. R17 carries a drop-tracking fake for `notFile` and for `close` (line 41). The stage C note is promised for STAGE_B_HANDOFF (line 94); check it when the handoff is written. |
| F6 EDITORIAL (Android `remove` refused) | ACCEPTED | T11-B (f): "remove attempted and refused ... reported `kept`" (line 45). |
| F7 EDITORIAL (T1-B red for the right reason) | ACCEPTED | T1-B: fails on the call-log assertion, the fake answers the JS route's commands, and the failing text is recorded (line 43). |

## New findings

### E1 EDITORIAL (fix-in-this-PR): R12's fixture access is not in Expected files

- `uri_rows()` is a private function of the `fs_boundary_tests` test module. It reads the fixture through `include_str!("../gen/android/app/src/test/resources/picker-result-v1/uris.txt")` (fs_boundary_tests.rs:46, 93, V), and the localhost list is an inline array in a test there (421-435, V).
- R12 therefore has to do one of two things:
  - live in `src-tauri/src/fs_boundary_tests.rs`, which then belongs in Expected files; or
  - read the same fixture with its own `include_str!` from `native_export.rs` tests, and copy the localhost forms.
- Expected files (line 84) names neither. The plan should name the choice so the implementer does not widen `uri_rows()` visibility ad hoc.
- It does not change any contract.

## Regression check of the revision against r3 and the failure scenarios

- **(1) Two writers.** Unchanged and now stated:
  - The JS route runs only after `released`, on a refusal (with no job, or with the handle already dropped), or after boot `none` with the guard held across the opener (lines 19, 25-26).
  - The `kept` refusals added for opener error and `notFile` lead to `claimTouched` plus the JS route (backuplocal.ts:1447-1452, V). No descriptor is live at that point.
- **(2) Outcome text.** Fixed by F1. Refusals before the opener remain `none` (IB3). `refuse-open` answers `none` without any open, which is correct because nothing was touched.
- **(3) Shipped build.** Eligibility needs `MEASURE` and the knob (line 29). T2-B now kills both halves of MB2.
- **(4) Own provider or non-canonical URI.** Covered by R12 plus MB9 (E1 is only about where the test sits).
- **(5) Pipe descriptor.** Unchanged: `notFile`/`kept`, handle dropped, R17 and MB6.
- **(6) Knob leak.** `MEASURE_MARKERS` entry plus CI `pnpm check:dist` (ci.yml:135-137, V, read in round 1). The reader follows the `parseReadAheadKnob` pattern, whose key already passes that check.
- **(7) Test adequacy.** The mutant table now has MB1-MB10 plus MT11 (Android), each with a killing test that can see it. T1-B's red on `326f11d62` stays demonstrable: `nativeExportEligible` is false on Android at base, nativeExport.ts:76-77, V.
- **r3 invariants and MC decisions.**
  - The I5 and I7 wording ("the URI arm never removes") holds.
  - The r2 outcome mapping is explicitly superseded under MC-7910, with MC-7742 cited.
  - I10 on Android now has its guard (T12 folded).
  - MC-6338 and MC-7744 are untouched.
  - The stage A test asserting `nativeExportEligible()` false on Android (nativeExport.test.ts:299-300) stays true under B: vitest `MEASURE` is true but no knob is stored.

## Simpler path (advisory, MC-777)

None found beyond round 1: the F1 simplification (`kept` once the opener ran) is adopted.

## Evidence

- **Read (V):**
  - PLAN-B.md r2 (whole file).
  - The r1 to r2 word diff (`git diff --no-index --word-diff=plain`, exit 1 = differences found).
  - `Agents/mc/1131-b.md` (MC-7910, MC-7911).
  - native_export.rs 2405-2444.
  - Round 1 reads reused for the cited lines of native_export.rs, backuplocal.ts, fs_boundary_tests.rs, checkReleaseDist.mjs and nativeExport.ts. The snapshot is the same HEAD, and no tracked file has changed since.
- **Not run:** cargo, vitest, svelte-check, mutants.

## Artifacts

- This report only. No repository writes and no scratch probes.
