DONE (Rust not compiled; TS type check not run)

## Summary
All three corrections are made and left uncommitted. The Rust change needs a compile and a test run by the caller.

## Changes (worktree C:\Projects\RisuTanium\.claude\worktrees\sync5)
1. C12, src/ts/drive/sync/syncAsk.ts: new `idText` (typeof string, then `isId26`); `idOrNull` and `ids` use it. +6 / -2 lines.
   src/ts/drive/sync/tests/syncCases.test.ts: a `test.each` table of 28 malformed rows in the S5-WARN describe block. +25 lines.
2. C8, src-tauri/src/sync_folder/tests_vectors.rs: the `pullLanded` arm of `consume_ts_s5` reads `LandedBody` and asserts `mark` with `is_token` (imported from `super::base`). New `#[should_panic]` test `s5n_bodies_the_consumer_refuses_a_pull_landed_mark_that_is_no_token`. +12 / -2 lines. No production Rust change.
   `run_pull_landed` has no separate parser function: its rule is the serde read of `LandedBody` followed by `is_token` on `mark`. Both are reachable from the test module, and the consumer applies exactly those two.
3. syncRunAnswers.test.ts and syncRunMarks.test.ts: LF to CRLF. With CR removed, each is byte-identical (cmp) to the copy taken before.

syncVectors.json was not touched. Its two committed `pullLanded` bodies are `{}` and `{"mark":"m-1"}`, which both satisfy the rule.

## Red before the fix (rows written first, syncAsk.ts unchanged)
`node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncCases.test.ts --maxWorkers=2`: 4 failed, 119 passed (123). All four red by a throw:
- `kept missing`: TypeError: Cannot read properties of undefined (reading 'length')
- `snapId missing`: same, undefined
- `supersedes holds null`: TypeError: Cannot read properties of null (reading 'length')
- `tipsAtChoice holds null`: same, null

The other 24 rows passed before the fix (guards): a number, object or array has a `length` that is not 26 or text that fails the pattern, `null` for kept/snapId is handled by `=== null` and the kind rule, and a missing list fails `Array.isArray`.

## Reader survey (syncAsk, syncCases, syncRun, syncPush)
No other instance of the fault found.
- syncAsk `parseChoice`: the only reader of raw members. `kind` and `noted` are compared by `===`; the object is checked for null and array first. Only `idOrNull`/`ids` were at fault.
- syncCases `judgeChoice` (`value: unknown`): goes only through `parseChoice`.
- syncRun: `pending.choice` is read only via `parseChoice` (`targetStands`, `recoveryQuestion`) and `judgeChoice` (answered push in `tables`); other uses are `=== null` tests. `syncStopOf(error: unknown)` narrows by `instanceof`.
- syncPush `markOfKey`: `JSON.parse` result is `unknown` and narrowed (object, not null, `'seq' in`, number, finite); its input is `canonicalJson` output from `replacedStamp`. `stopOf` and `isVerifyFailed` narrow by `instanceof`.
- Method: grep over the four files for `unknown`, casts, `JSON.parse`, `.choice`, `pending.*` members, plus reading the matched functions. syncRun and syncPush were not read whole. The raw pending-record reader in baseRecord.ts is outside the four named files and was not surveyed.

## Verification
- Before each vitest start: free 16.5 GB or more physical, 14.2 GB or more virtual.
- Final: `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncCases.test.ts src/ts/drive/sync/tests/syncRun.test.ts src/ts/drive/sync/tests/syncRunAnswers.test.ts src/ts/drive/sync/tests/syncRunMarks.test.ts --maxWorkers=2`: exit 0, 4 files passed, 319 tests passed.
- Line endings: 15 files checked (every changed or added file under src/ts/drive/sync, plus tests_vectors.rs); in each the CR count equals the LF count and the file ends in a newline.

## Rust test to run
`cargo test --lib sync_folder::tests_vectors::s5n_bodies` in src-tauri. It selects the new refusal test, the documented-shape and committed-bodies consumers and the other `s5n_bodies` rows.
Suggested scratch mutant (not run, I cannot compile): delete the new `assert!` in the `pullLanded` arm; `s5n_bodies_the_consumer_refuses_a_pull_landed_mark_that_is_no_token` should then fail.

## Deviations and omissions
- Added the Rust refusal test beyond the literal item, so the new check has a test that fails without it.
- Not run: cargo, `pnpm check` (so the removal of the `idOrNull` type error is by reading only: the argument is now narrowed to string), build.
- The C12 mutant evidence is the red-before run; no separate mutant.
- Scratch copies and logs: %TEMP%\risu-b715\sync5\impl2a3
