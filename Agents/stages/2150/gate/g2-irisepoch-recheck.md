[ACCEPT]

## Summary
The delta between impl.diff and final.diff is exactly E1, E2, N1 and N2. No code behavior changed.

## Evidence
- Delta: `git diff --no-index --ignore-cr-at-eol` of impl.diff against final.diff. Apart from index-hash and hunk-offset lines, it contains only:
  - E1: readsEpoch.ts header now reads "node-run modules such as the `.bin` import flip" and no longer names the fast-forward.
  - E2: appDataSessionGrants.ts, assistantStore.ts and builtinIrisImport.ts are doc-comment re-wraps with the same words.
    - The one wording addition is in builtinIrisImport.ts: "the `uuid`-only epoch producer". readsEpoch.ts imports only `uuid` (`mintReadsEpoch` returns `uuidv4()`), so it is true.
  - N1: a new test in hybridAppDataRun.svelte.test.ts under T-RUN2, 'a stored reads epoch that is not a string starts no app-data run (MC-15871)'.
  - N2: `setAssistantPersona` and `setAssistantMemory` are added to the import and called in G2 of assistantStore.svelte.test.ts (2 added lines).
  - The other test-file diff lines (h.confirm tail, `conversationGrantsOf(..., '')`) are the same lines as in impl.diff. Only the hunk alignment moved.
- The current `git diff` (tracked files only, 82449 bytes) differs from final.diff only by the untracked readsEpoch.ts (+21 lines, new file). The difference is whitespace-insensitive for CR.
- Line endings, from `git ls-files --eol` and a node byte count:

  | File | CRLF count | LF count | Lone CR |
  |---|---|---|---|
  | appDataSessionGrants.ts | 61 | 61 | 0 |
  | assistantStore.ts | 530 | 530 | 0 |
  | builtinIrisImport.ts | 25 | 25 | 0 |
  | readsEpoch.ts | 15 | 15 | 0 |
  | hybridAppDataRun.svelte.test.ts | 947 | 947 | 0 |
  | assistantStore.svelte.test.ts | 373 | 373 | 0 |

  Tracked files are `i/lf w/crlf`, the repo norm. So CRLF is preserved and every working-tree line ends in CRLF.
- N1 mutant (executed, scratch copy under rc):
  - I copied src, patches and the root configs into rc and junctioned node_modules.
  - I removed `readsEpochAtStart !== null &&` from the appDataInput condition in utilityConversation.svelte.ts.
  - `node node_modules/vitest/vitest.mjs run src/ts/process/utility/tests/hybridAppDataRun.svelte.test.ts` then gave 1 failed and 44 passed. The failing test is the N1 test (`expect(seen.run).toBe(false)` received true), so the mutant is killed.
  - The junction was removed with a non-recursive `cmd /c rmdir`. The real node_modules is intact (vitest.mjs still present).
- On the worktree, hybridAppDataRun.svelte.test.ts and assistantStore.svelte.test.ts both pass: 2 files, 77 tests.
- Worktree unchanged by me: the `git diff` md5 is 533b4608525147ba42d334b9df404f85 both before and after my run. `git status --porcelain` has 33 entries (25 M and 8 untracked) before and after. No repository files were written.

## Findings
None.

## Scratch written (outside the repository)
- C:/Users/yor42/AppData/Local/Temp/irisepoch/rc/ (copy of src and configs; the junction is removed)
- C:/Users/yor42/AppData/Local/Temp/irisepoch/rc_cur.diff
- This report.
