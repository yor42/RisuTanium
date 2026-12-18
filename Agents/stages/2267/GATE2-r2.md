[EDITORIAL]

# Gate 2 round 2: B1b (#2267) assistant memory recall in the Hybrid prompt (opus-reviewer, fresh)

## Summary

S1 is resolved. I re-ran round 1's mutant X1 on a scratch copy of ce6a447b4, and the three new "window after recall" cases kill it. Their positive control passes unmutated. A mutant that skips the over-window estimate makes all four cases fail loudly (`fired` false), so they cannot pass vacuously.

E3 is resolved: X8 is killed by both T-B3b cases, and two more query mutants are killed too. E5 is resolved: the new try/catch adds no await before `requestChatDataMain`, and T-B13b kills both "rethrow" and "no try". T-B13b also fails on the pre-remediation UC (c8d60e7e5) because no request is made, which is the intended defect. E2 is resolved.

No production regression appears in the whole diff against origin/main. Targeted tests: 13 files, 377/377 pass.

Three EDITORIAL findings remain, all about test wording or bytes:
- E6: the reworded `hybridMemorySend` header now overclaims. It says every test fails on a base without the feature, but 13 of its 45 tests pass on origin/main.
- E7: T-B13b is labelled GUARD but is a reproducer.
- E8: the test file lost its trailing newline.

None blocks.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b1b`, branch `claude/b1b`, HEAD `ce6a447b4`. `git status --short` was empty before and after. Remediation diff: `git diff c8d60e7e5 ce6a447b4`, 4 files, +155/-10. Whole change: `git diff origin/main...HEAD`, 12 files, +1819/-5. The merge base equals origin/main `1a57450cc` (no fetch run).

## Findings

### E6 (EDITORIAL; fix-in-this-PR or known-limitation; plan-level: no): the reworded `hybridMemorySend` header overstates which tests fail on a base without the feature

- The header (`src/ts/process/utility/tests/hybridMemorySend.svelte.test.ts`, top doc comment) now says the following about every GUARD test: "each test also carries a positive control ... or calls the new memoryScopeFor, so a base without the feature fails the test as a whole."
- I ran it on a scratch tree of origin/main `1a57450cc` with the three new or changed test files copied in (`g2r2\base-verbose.txt`, verbose reporter). Result: **13 of the 45 tests pass**:
  - the 11 T-B5 negative `test.each` cases (absent, exclude, unreadable or unknown choice, no container, era 2/'1'/true, and the three inert containers);
  - the T-B7 case "a real suppression matched on assistant, conversation and text hash removes the turn";
  - the T-B6 case.
- These tests assert only absence. Their positive controls are sibling tests: T-B5 "positive control: include carries the block", T-B3 and the T-B4 `control()`. The tests are still meaningful, because round 1 killed X9 (suppression ignored) and MB4 (absent choice treated as include). Only the header sentence is wrong.
- Suggested wording: "most tests also carry a positive control or call memoryScopeFor and fail on a base without the feature; T-B5's negative cases, the suppression case and T-B6 assert absence only, pass on such a base, and rely on the sibling positive controls."
- The other two headers are now accurate, by execution:
  - `memoryRpIsolation`: "a base without the feature fails this test as a whole". It fails on the base.
  - `memoryBoundary`: "n/a before ... most tests fail there on the missing files". 5 of 7 fail on the base.

### E7 (EDITORIAL; fix-in-this-PR; plan-level: no): T-B13b is labelled GUARD but is a regression reproducer of the E5 change

- `describe('T-B13b (GUARD): ...')`: with the pre-remediation `utilityConversation.svelte.ts` from c8d60e7e5 substituted into the scratch copy, T-B13b fails and the other 44 pass (`g2r2\prefix-uc.txt`).
- The failure is `TypeError: Cannot read properties of undefined (reading '0')` in `argOf`. No main request is made, because the `revalidate` throw failed the turn through the outer catch. That is the defect E5 described, so this is a reproducer on the intended defect, not an import or setup failure. The first check that fails is the helper's dereference rather than an assertion, which is acceptable.
- The project's test vocabulary (tests.md, AGENTS.md) makes this a REPRO. Relabelling it is a one-word change. Optionally, `expect(h.request).toHaveBeenCalledTimes(1)` inside `askAs` would make the pre-fix failure an assertion.

### E8 (EDITORIAL; fix-in-this-PR; plan-level: no): `hybridMemorySend.svelte.test.ts` lost its trailing newline

- `git diff c8d60e7e5 ce6a447b4 -- .../hybridMemorySend.svelte.test.ts` ends with `\ No newline at end of file`. The c8d60e7e5 version ended with a newline (the 1a57450cc..c8d60e7e5 diff has no such marker).
- The file stays all-LF (686 LF, 0 CRLF). The UC file stays all-CRLF (2353 CRLF, 0 lone LF). `git diff --check c8d60e7e5 ce6a447b4` exits 0.

## Brief checks

1. **S1: RESOLVED.**
   - Window-after-recall cases (i) note: the source is deleted; (ii) a note is disabled; (iii) memory is switched off. A fourth case is the positive control. Each sets `h.limit.mockReturnValue(100_000)`.
   - `armAfterRecall` wraps the real `recallMemory` through the `h.recallImpl` seam. It sets `recalled` only after the real recall resolves, then fires `act` on the first tokenizer call after that. In `runSendWith` that call is the over-window `await estimatePrompt(...)` (`utilityConversation.svelte.ts:1865-1866`). No tokenizer call lies between `recallMemory` returning and that estimate.
   - Each case asserts `fired()` is true, so an act that never fired cannot pass.
   - X1 (executed, my script `g2r2\mut2.mjs`, the same substitution as round 1's `g2\mut.mjs`): **KILLED**, 3 failed of 179, exactly window after recall (i), (ii) and (iii) (`g2r2\mutants-result.txt`).
   - The positive control passes under X1. The X1 kill of (ii) also shows the note path is really recalled, because the note was in the block under X1.
   - Non-vacuity, two ways:
     - R6 (`false &&` before the over-window condition, so no estimate runs after recall) fails all four window-after-recall cases on `fired()`.
     - MB15a (no request-step `revalidate`) fails all six window cases plus T-B13b.
2. **E3: RESOLVED.**
   - X8 (`earlier: []`): KILLED by both T-B3b cases.
   - My extra mutants are both KILLED by both cases: R3 lets replies into `earlier` (filter without `role === 'user'`), and R4 changes `.slice(-2)` to `.slice(-1)`.
   - Rebuttal: the implementer's "`.slice(-3)` in UC survives as an equivalent mutant" is **ACCEPTED**. `memoryRecall.ts:140` passes `query.earlier.slice(-2)` to `rankWithContext`, so the UC slice cannot widen the query. The second T-B3b case pins the limit end to end.
3. **E5: RESOLVED.**
   - `utilityConversation.svelte.ts:1884-1895`: `let memoryBlock = ''`, then a `try` around `renderMemoryBlock(revalidate(...))`. The `catch` holds `console.error` and `''`. Then comes `memoryVaries = ...`, then `await requestChatDataMain({ formated: assemble(memoryBlock), ... })`.
   - There is no await, and `renderMemoryBlock` and `revalidate` are synchronous (`memoryRecall.ts:170` returns `RecalledItem[]`).
   - On a throw, `memoryVaries` is false, so the lastPrompt size is kept. That is correct, because no block was sent.
   - R1 (catch rethrows) and R1b (try removed) are both KILLED by T-B13b only.
   - T-B13b's byte comparison against a memory-off send passes on HEAD, and it fails on c8d60e7e5 (E7).
   - Mocking `revalidate` through `vi.mock('../memory/memoryRecall')` does reach UC: UC imports `revalidate` from `./memory/memoryRecall` (`utilityConversation.svelte.ts:37`), and the kills show it.
4. **E1/E2 wording.**
   - E2: RESOLVED. The T-B4 title "an assistant with memory off carries no block" matches its single absence assertion. The T-B6 title matches its assertions: a literal for the Utility request, and a byte-identical comparison of memory-off and no-hit requests.
   - E1: RESOLVED for `memoryRpIsolation` and `memoryBoundary`. For `hybridMemorySend` the new sentence overclaims (E6).
5. **Regression spot-check of the whole diff** (`git diff origin/main...HEAD` for UC, `utilityPrompt.ts` and `conversationModel.ts`, re-read). Production behaviour differs from c8d60e7e5 only in the new try/catch. Round 1's contract conclusions still hold on this snapshot:
   - `memoryScopeFor` gates (`:1115-1124`).
   - Compaction sizes `assemble()` with no block (`:1807`, `:1835`).
   - `memoryVaries` blocks lastPrompt persistence (`:1727`).
   - The block enters only through `formated`, after the checklist (`utilityPrompt.ts`).
   - Recall throws are caught (`:1870-1873`).
   - The request-step `revalidate` re-reads live state.
   - Plan mutants MB15a and round 1's X-set behave as before where re-run.
   - No new request key: the T-B3 and T-B6 key checks pass.
6. **Targeted tests (worktree, executed).** `node node_modules/vitest/vitest.mjs run` on hybridMemorySend, memorySources, memoryRecall, memoryRpIsolation, memoryBoundary, advertisedForMemory, utilityPrompt, hybridSend, toolRounds, subRun, tokenCap, advertisedFor and memoryEligibility, with `--maxWorkers 6`. Exit 0: 13 files, **377 passed** (round 1 had 370, plus the 7 new tests) (`g2r2\targeted.txt`).
   - `pnpm check` was not re-run. The remediation adds no new types beyond a test-local mock signature. The implementer's `fix1-check.txt` shows `COMPLETED 11643 FILES 0 ERRORS 9 WARNINGS`, all pre-existing tsconfig notices. I read it, but it is not my own execution.

## Rulings on previous-round items

- S1: fixed as specified. ACCEPTED.
- E1: ACCEPTED for two headers. NOT ACCEPTED as complete for the `hybridMemorySend` header (E6, editorial).
- E2: ACCEPTED.
- E3: ACCEPTED, including the slice(-3) equivalence rebuttal.
- E4: the orchestrator's acceptance as a known limitation with no code change is ACCEPTED. It needs one line in the PR body, as round 1 said.
- E5: ACCEPTED.

## Evidence

| Check | Command / input | Result |
|---|---|---|
| Targeted tests | worktree HEAD ce6a447b4, 13 files (above) | exit 0, 377/377 (`targeted.txt`) |
| Scratch HEAD copy | `git archive ce6a447b4` (src, patches, configs) into `g2r2\head`, with a node_modules junction; hybridMemorySend only | 45/45 pass (`head-baseline.txt`) |
| Mutants | `node ..\mut2.mjs` in `g2r2\head`, 8 B1b-related files per mutant (179 tests); UC restored after each (hash equal to the worktree file, checked) | X1 KILLED (3); X8 KILLED (2); R1 KILLED (1); R1b KILLED (1); R2 SURVIVED (diagnostic, see Open items); R3 KILLED (2); R4 KILLED (2); MB15a KILLED (7); R6 KILLED (5) (`mutants-result.txt`) |
| Pre-remediation UC with the new tests | c8d60e7e5 UC copied into `g2r2\head`, restored in `finally` | 1 failed (T-B13b, TypeError in `argOf`: no request), 44 passed (`prefix-uc.txt`) |
| Base label check | `git archive 1a57450cc` into `g2r2\base`, plus the 3 new test files, verbose reporter | 38 failed, 15 passed of 53 across the 3 files; of the 45 hybridMemorySend tests, 13 pass (E6) (`base-verbose.txt`) |
| Line endings | .NET read of the 4 changed files; `git diff --check` | UC all CRLF; tests all LF; check exit 0; trailing newline dropped (E8) |
| Shared node_modules | after the runs | `node_modules\monaco-editor` still targets the `_patch__` copy; the worktree `git status` is empty |

Execution versus reasoning: test runs, mutants, base and pre-remediation runs were executed. Contract statements in check 5 are source reasoning on ce6a447b4. Requests, the tokenizer and the context window are mocked. No native, Android or provider path was exercised.

## Open items (not findings)

- R2 (diagnostic) inserts `await Promise.resolve()` between the request-step render and `requestChatDataMain`, and it survives. The block is already rendered before that await, so a change made in that microtask would still be sent. No test can observe a bare microtask without a hook there.
  - The present code has no such await, and the comment states the synchronous-step invariant.
  - This is a residual guard limit for future edits, not a defect.
- Round 1's open item about Quick Chat preselecting the default assistant (MC-13232 item 2) still stands for the orchestrator or maintainer. It is unchanged by this diff.

## Artifacts (outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b715\b1b\g2r2\`)

- `head\` and `base\`: scratch trees, each with a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. Delete only the junction link, never recursively. `head.tar` and `base.tar` are their archives.
- `mut2.mjs`: mutant script.
- `uc-c8d60e7e5.ts` and `uc-ce6a447b4.ts`: UC copies used for the pre-remediation run.
- Outputs: `targeted.txt`, `head-baseline.txt`, `mutants-result.txt`, `prefix-uc.txt`, `base-verbose.txt`.
