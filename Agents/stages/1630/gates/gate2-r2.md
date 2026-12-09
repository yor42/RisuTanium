[APPROVE]

Gate 2 round 2, #1630. Scope: F1-F6 fixes only. Worktree 1630-t6, uncommitted diff vs origin/main 597f4c670.

## Findings
None new. Every earlier finding is closed.

- F1: CLOSED.
  - en.ts:5046 now reads "This tab has stopped saving because your saved data could not be read. Changes made since the app opened will not be kept, and your saved data was not changed."
  - It makes no claim about recovery options.
  - The post-reload screen is blockedScreen in bootText.ts:510-515. It shows the read-kind text, plus blockedNothingChanged when the failure came before any write. That matches "saved data was not changed" and the unreadable reason.
  - All 7 locales (cn, de, es, ja, ko, vi, zh-Hant) carry the same two statements, with no recovery sentence and no extra content. I read each line.
  - ui-copy questions: it says what happened, what the user's data state is, and what is lost, in plain words. It has no internal terms and no promise of anything unavailable.
  - Minor, EDITORIAL, known-limitation: it gives no next step. That is acceptable because the reload screen carries the reload action.
- F2: CLOSED. `git diff --stat -- src/lang` shows 1 insertion in each of the 8 locale files. The en.ts diff is only the new key.
- F3: CLOSED. ko.ts:4898 uses an unquoted key, like its neighbours. cn.ts and zh-Hant.ts quote it, and I did not check whether their neighbours do the same. Whether that matches their neighbours is unverified, and it is cosmetic.
- F4: CLOSED.
  - markSites in bootMarks.build.test.ts now include deferredPrevious.ts and HomeShell.svelte.
  - deferredPrevious.ts:103-126 has literal `if (MEASURE) bootMark('...')` calls.
  - The test pulls labels with /bootMark\('([^']+)'\)/ and asserts that the non-measure production bundle contains none of them. An unguarded mark would leave its label in the bundle, so the test would fail. This is reasoning from the regex. I did not run a scratch mutant.
  - The test passed.
- F5: CLOSED.
  - The test at bootDeferredPrevious.test.ts:257 sets a hint equal to the manifest key and runs a good eager boot. It asserts the hint is null afterwards and that compute ran once. That can only hold if bootDispatch.ts:370-371 (the hint.clear() after the eager build) runs.
  - The fix report says removing that block failed exactly this test. I did not re-run the mutant.
  - The T5 title was reworded and now claims only what it tests.
- F6: CLOSED. Three until() bounds are now 15_000 (lines 185, 203, 219). No assertion changed. The file has 0 LF-only line endings and 229 CRLF line endings, so CRLF is intact.

## Commands
`node node_modules\vitest\vitest.mjs run` on the 6 named files, from the worktree. Result: 6 files, 71 tests, all passed (39 s). That includes localeParity and bootMarks.build.

## Limitations
- The F4 check and the F5 mutant are reasoning and the fix report, not my own re-runs.
- The F6 edit was a shell replace. The result is verified.
- The critical contracts are unchanged since round 1.
