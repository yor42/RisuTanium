STATUS: DONE

# impl-2a4: tests proposed by the 2a mutant run (#2585, #410 S5)

## Summary

- 9 test cases added (7 tests or `test.each` blocks; MS24 and X4 have two cases each) and the C12 row sharpened. All 8 named mutants and C12 are red. No production defect found. Production code was not touched. Nothing committed or staged.
- All 32 test files of `src/ts/drive/sync/tests` pass after the merge of main: 1394 passed, 0 failed.
- Not type-checked: the brief forbids `pnpm check`. Imports and helper names were checked by reading; vitest does not check types.

## Tests

All files are in `C:\Projects\RisuTanium\.claude\worktrees\sync5\src\ts\drive\sync\tests`. The test bodies are the report's, unchanged. Red evidence is from the scratch copy with the report's edit (`mutants.json`), each with the mutant applied once and 0 setup errors.

| Mutant | File, title (describe / test) | Placement | Red evidence |
|---|---|---|---|
| MS24-commit-absent | syncRun: "S5-MAP: a commit key that goes bad between the build and the begin stops the push (guard; mutant MS24)" / "absent at the comparison before the begin: store-damaged, no begin" | after the S5-MAP describe | 1 failed, 79 passed: `AssertionError: expected 'moved' to be 'store-damaged'` |
| MS24-commit-damaged | same describe / "damaged at ..." | same | 1 failed, 79 passed: `AssertionError: expected 'moved' to be 'store-damaged'` |
| MS60b | syncRun: "S5-CASES: an own verify-failed root does not hide a sync it names (guard; mutant MS60)" / "a push whose verify failed names the base, which stays a tip: ..." | after the S5-CASES describe | 1 failed, 79 passed: thrown by `didOf`, `Expected a completed run, got {"kind":"ask", "case":"own-unreadable", ...}` |
| X3 | syncRunAnswers: "S5-MAP: when the tables ask nothing after a broken pull, the run stops moved (guard)" | before the S5-STALE section | 1 failed, 62 passed: `AssertionError: expected { kind: 'done', ... } to match object { kind: 'stopped', ... }` |
| X4 | syncRunAnswers: "S5-MAP: until the unfinished pulls of 2b, Use on join or competing stops internal (guard)" / join, competing | same | 2 failed, 61 passed: the same `AssertionError` for both |
| X5 | syncRunAnswers: "S5-ANSWER: an answer is acted on once (guard)" | same | 1 failed, 62 passed: thrown by `askOfResult`, `Expected a question, got {"kind":"done","did":{"action":"pulled", ...}}` |
| X10 | syncRunAnswers: "S5-ANSWER: an answered pull records its decision (guard)" | same | 1 failed, 62 passed: `AssertionError: expected undefined to deeply equal { kind: 'theirs', ... }` |
| X11 | syncRunMarks: "S5-CHOICE: a resumed Mine publishes under a new id (guard)" | after the S5-CHOICE describe | 1 failed, 61 passed: thrown by `didOf`, `Expected a completed run, got {"kind":"stopped","stop":{"code":"verify-failed"}}` |
| C12 | syncCases: "the choice reader answers null, without a throw: %s" (added `expect(() => parseChoice(value)).not.toThrow()`) | existing row | 4 failed, 119 passed: `AssertionError: expected [Function] to not throw an error but 'TypeError: ...'` |

The reds of MS60b, X5 and X11 are errors thrown by the file's result readers (`didOf`, `askOfResult`), which are the assertions on the result kind; they are not import or setup errors.

## Corrections to the proposals

None to any test body, title or assertion. Only placement was chosen (above): in syncRunAnswers, X3 and X4 (S5-MAP) and X5 and X10 (S5-ANSWER) sit together after the S5-ANSWER (h)/(i) describe, the two S5-ANSWER blocks first. The X4 title names commit "2b"; that row has to change when 2b lands.

## Describe title changes (all in syncRun.test.ts)

Checked against the mutant table of `PLAN-S5.md`.

| Describe | Was | Now |
|---|---|---|
| S5-KEEPMINE | mutants MS58-MS60 | mutants M88, M89, MS63 (M88 and M89 are DESIGN's numbers, given to S5-KEEPMINE by the plan; MS63 is in the table) |
| S5-EXPECT | MS63 | MS21 |
| S5-OVER-ONCE | MS64 | MS20 |
| S5-MAP | MS66, MS70 | MS24 |
| S5-SETUP2 | MS54 | MS40 |
| S5-PUBLISH-SAME | MS11 | MS19 |

## Commands and results

- Mutants: `python -I ...\sync5\impl2a4\drive.py`. Per mutant, from `mut2a\copy`: `S5_MUT=<name> node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/<file>.test.ts --config .../mut2a/copy/vitest.mut.mjs --maxWorkers=2`. Logs `impl2a4\<name>.log` and `.json`. Results in the table.
- Before the run, the copy's `src/ts/drive/sync` matched the worktree except three test files; the four edited test files were then copied from the worktree.
- Junction: `New-Item -ItemType Junction` at `mut2a\copy\node_modules` to `C:\Projects\RisuTanium\node_modules`; removed with plain `cmd /c rmdir`. `Test-Path` then False; the target still lists 83 entries.
- Full sync tests in the worktree: `python -I ...\sync5\impl2a4\all.py` (`vitest run <5 files> --maxWorkers=2`, memory gate 5/6 GB, one run at a time). Logs `impl2a4\batch1.log` to `batch7.log`. Batches: 104, 216, 170, 348, 236, 300, 20 passed; every exit 0.

## Added lines

syncRun.test.ts +34 net (755 to 789) and 6 title lines changed; syncRunAnswers.test.ts +64; syncRunMarks.test.ts +12; syncCases.test.ts +1. All four stay CRLF only.

## Deviations

None from the brief. Files written: the four test files, this report, and scratch files under `sync5\impl2a4` and `sync5\mut2a` (including the refreshed test files in its copy).
