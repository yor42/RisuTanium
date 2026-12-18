[REJECT]

# Gate 2 round 1: B1b (#2267) assistant memory recall in the Hybrid prompt (opus-reviewer)

## Summary

One SUBSTANTIVE finding (S1). The production code is correct on every contract I checked: the block never reaches a Utility, memory-off, workspace, unbound or unreadable-binding request; it is kept out of the compaction trigger, the summary request and `lastPrompt`; a recall throw sends without memory; and `revalidate` plus render run in the same synchronous step as `requestChatDataMain`. The defect is in the tests. The T-B7 window cases leave the model window unknown, although the plan's fixture says to mock a known one. As a result the one await between recall and request, the over-window estimate, is never exercised. A mutant that moves `revalidate` back across that await survives the whole suite (X1). A scratch probe with a known window kills it, so the fix is small. Five EDITORIAL findings follow (test labels and names, two untested wiring details, and the tokenizer-failure limitation the brief asked me to judge).

Snapshot reviewed: worktree `C:\Projects\RisuAI\.claude\worktrees\b1b`, branch `claude/b1b`, HEAD `c8d60e7e5` (merge of origin/main `1a57450cc` into WIP `09aaccc47`), `git status --short` empty before and after the review. Diff: `git diff origin/main...HEAD`, 12 files, +1674/-5. The merge base equals origin/main `1a57450cc`.

## Findings

### S1 (SUBSTANTIVE; fix-in-this-PR; plan-level: no, plan section "Required tests" T-B7 row): the recall-to-request window test does not cover the only await inside the window

- Plan T-B7 (`Agents/stages/2257/PLAN.md` T-B7 row, and R2-E2) requires "`getModelContextLimit` mocked to a known window". In `src/ts/process/utility/tests/hybridMemorySend.svelte.test.ts`, `beforeEach` sets `h.limit.mockReturnValue(undefined)`, and the window cases (i), (ii) and (iii) never override it.
- With an unknown window, `runSendWith` (`utilityConversation.svelte.ts:1865-1866`) short-circuits the over-window check, so no await separates the end of `recallMemory` from `revalidate`. With a known window, which is the normal production case, `await estimatePrompt(...)` (a dynamic import plus an async `tokenizeNum`) runs between the recall and the request. I14 and AS-6 ("inside the recall-to-request window") depend on `revalidate` staying after that await.
- Executed evidence:
  - Mutant X1 moves `revalidate` to right after `recallMemory` returns, before the over-window await, and renders the request block from the unrevalidated list. It SURVIVED all 8 files (172/172 pass; `g2\mutants-result.txt`).
  - Scratch probe `g2\windowProbe.svelte.test.ts` sets a known window (`h.limit` 100,000). It wraps `recallMemory` to set a flag on return, and deletes the source conversation from the tokenizer mock on the first call after recall that holds the source text, which is the over-window estimate.
  - On the unmutated snapshot the probe passes 2/2 (`g2\probe-head.txt`). Under X1 it fails: `AssertionError: expected '[{"role":"system",...' not to contain 'pirate speech'` (`g2\probeX1.mjs` output). The positive control passes in both.
- Why the in-file arm cannot simply be given a known window: the query `QUERY` contains `FACT`, so with a known window the first tokenizer call holding the canary is the compaction sizing, before recall. The deletion would then land before recall and test nothing. The window cases need to arm only after recall returns. The file already has the `h.recallImpl` seam, so `h.recallImpl = async (input, real) => { const r = await real(input); armed = true; return r }` works. Alternatively they can arm on text absent from the query (as the probe does with 'pirate speech').
- Fix: in T-B7 window cases (i) to (iii), mock a known window and arm the mutation after `recallMemory` returns, so it fires during the over-window estimate. Keep the current recall-time arm as an extra case if wanted. X1 must then be killed.

### E1 (EDITORIAL; known-limitation or one-line fix): GUARD labels claim "passes before" where the positive controls make the tests fail on the pre-change base

Executed on a scratch copy of origin/main `1a57450cc` with the new test files copied in (`g2\base-tb3.txt`, `g2\base-guards.txt`):
- `memoryRpIsolation.svelte.test.ts`: the header says "GUARD (passes before and after)", but the file fails on the base. Its positive control `expect(block?.content).toContain('pirate speech')` fails there.
- `memoryBoundary.test.ts`: the header says it "passes before and after the memory modules exist", but on the base 5 of its 7 tests fail with ENOENT, because the scanned modules do not exist. The plan row says "n/a before", which is accurate.
- `hybridMemorySend.svelte.test.ts`: the T-B4, T-B5, T-B7, T-B8 and T-B13 describes are titled GUARD, and 25 of the file's 38 tests fail on the base. Each fails on its positive-control leg or its call of the new `memoryScopeFor` export. This follows from the plan's own R2-E1 positive-control design. The canary legs alone pass before, but the tests as written do not.
- Suggested wording: "GUARD: the canary assertions hold before and after; the positive control needs the feature", or "NEW-UNIT".
- `advertisedForMemory.test.ts` passes on the base, as its header claims. The T-B9 blank leg also passes on the base, as claimed.

### E2 (EDITORIAL; fix wording): two test names claim more than they assert

- `hybridMemorySend.svelte.test.ts` T-B4: the test "an assistant with memory off gets a request byte-identical to the same send with memory on and no hit" only asserts that the block is absent. It makes no byte comparison. T-B6 does make that comparison.
- T-B6: the test "a Utility send, a memory-off send and a memory-on send with no hit have the same request" compares the Utility request to its own literal only. That request differs from the Hybrid ones, which carry the `VOICE` persona. Only the memory-off and no-hit requests are byte-compared, and they are identical.

### E3 (EDITORIAL; known-limitation, or a one-assertion addition): UC's earlier-turn query is not pinned

Mutant X8 replaces `query: { newest: text, earlier }` with `earlier: []` in `runSendWith`, and it SURVIVED (172/172). The ranking unit test covers `recallMemory`'s use of `earlier`. What UC selects is untested: the last two non-empty user turns, taken from `priorShown`. A send-level case whose only match sits in an earlier user turn would pin it.

### E4 (EDITORIAL; known-limitation; brief deviation 5): when the tokenizer fails, the token caps and the over-window drop do not bind

- `estimatePrompt` returns 0 on any tokenizer failure (`utilityConversation.svelte.ts:869-881`, pre-existing). In that case `fitToBudget` keeps whole units, the block budget check sees 0 and the over-window check sees 0 + 0.
- The block is then bounded only by the recall count times `UNIT_CHARS` (1,200, `chroMemory/units.ts`): about 9.6k characters at the default count of 8, and about 38k at the maximum of 32. That can push a request over a small window.
- The rest of the prompt has the same blindness already, because compaction and the over-window flag also see 0. The resulting failure is a loud provider error, not data loss. The feature is dormant until B1c (MC-13264).
- Acceptable as a one-line known limitation. A code-point fallback in `countTokens` would remove it if wanted.

### E5 (EDITORIAL; advisory): `revalidate` and `renderMemoryBlock` run outside the recall try/catch

- MC-13268 covers "an unexpected error while building the memory block". At `utilityConversation.svelte.ts:1883`, a throw from `revalidate` would fail the turn through the outer catch instead of sending without memory.
- I found no input that throws there. It uses the same defensive readers as the recall (`readMemory`, `readableConversations`, `readAssistantBinding`, `retrievalSources`), and with an empty item list it reads only the assistant and the container. So this is advisory: wrapping the line in the same catch, with `''` as the fallback, keeps it synchronous and costs nothing.

## Implementer deviations (brief items 1 to 6)

1. T-B6 in `hybridMemorySend.svelte.test.ts` and T-B12 in the sibling `advertisedForMemory.test.ts`: ACCEPTED. `hybridSend.svelte.test.ts` (unchanged, including its T3 key check) passes in my targeted run. T-B12 has a positive control and passes on the base, as a guard should.
2. Live `workspaceId === null` re-check in `runSendWith`: ACCEPTED. It only narrows. Both reads come from `getUtilityWorkspace()`. Mutant X2 removes both workspace terms and is killed by the request-level workspace test and the unit case.
3. Items are index units and `rawHash` hashes the whole stored text: ACCEPTED.
   - Revalidation is stricter: any change to the whole text drops every unit of it.
   - Units of one record share one owner key (`recordKeysOf` is unique per D0, with a duplicate suffix), so the owner lookup is sound.
   - The count cap counts units, not turns. That is consistent with the plan's "items" wording.
4. An absent container is usable for era-known turns with an absent choice: ACCEPTED. This matches plan section 2 B1b item 2: era `known`, or the choice reads `include`. An absent container is not inert, and legacy chats still fail closed (T-B1 "no container"; T-B5 "no container").
5. `countTokens` returns 0 when the tokenizer fails: ACCEPTED as a known limitation. See E4: it can push a request over the window only under a tokenizer failure, bounded by count × 1,200 characters, and the failure is loud.
6. The fixture deletes the asking chat after each ask: ACCEPTED. The asking chat is a saved, bound, era-less Hybrid chat under `include`, so later asks would legitimately recall it. Deleting it isolates the fixtures without hiding any behaviour.

No previous round, so there are no rebuttals to rule on.

## Contract checks from source (reasoning, with file:line on the reviewed snapshot)

- **No writes by recall.** `memorySources.ts`, `memoryRecall.ts` and `revalidate` only read `DBState.db.utilityMemory`, `utilityConversations` and the assistants: `readMemory`, `readableConversations`, `findAssistant` and `assistantAcceptsWork`, all readers. The only conversation write on this path is the existing `clearStoredLastPrompt` from `applyUsage` when `memoryVaries` (`utilityConversation.svelte.ts:1727-1734`). That is the plan's AS-9 mechanism and the same one `hookVaries` uses; it stores no recall data (MC-13362 holds). T-B10 asserts that the RP stores stay byte-identical across a send.
- **Gates.** `memoryScopeFor` (`:1115-1124`) requires `mode === 'hybrid'`, a non-null bound id, no workspace, `assistantAcceptsWork`, and `memory === true`. This is the only Hybrid gate in the new code. The source-side `mode === 'hybrid'` test in `memoryEligibility.ts` is pre-existing and unchanged. Neither memory module imports `defaultAssistant` (T-B11 scan, and my read).
- **Revalidate in the request's synchronous step.** `:1883-1886` run `revalidate`, then `renderMemoryBlock`, then `assemble(memoryBlock)` and the `requestChatDataMain(...)` call, with no await between them. `revalidate` re-reads the live flag, the deleting set, the container, the binding, the tombstones, the suppressions and the turn hash. The step itself is correct; S1 is only about test coverage of the await before it.
- **Compaction.** `promptSize` and `shouldAutoCompact` use `assemble()` with no block (`:1802-1811`). The summary request is `assembleCompactionPrompt` (`:910`), which the change does not touch. Over-window drop: `:1865-1868`.
- **No new request key.** The block enters only through `formated`. The T-B6 and T-B3 key checks pass. MB23 was not re-run by me; the implementer's mutants.txt lists it as killed.
- **SR-1 delegate sub-task.** `subRun.ts` builds its own `formated` from `SUB_TASK_FRAME`, the persona and the instructions (`subRun.ts:59-63`). The parent's memory block is not passed, so memory reaches a child only as text the model itself writes into `context`. No test asserts this. It is inherent to delegation and out of scope.
- **Tool rounds.** The block rides every tool round of the run without per-round revalidation. Plan section 6 accepts this (a run-start snapshot, with MC-12898(k) to recompute at its boundary).
- **Delimiter.** `oneLine` collapses whitespace and disarms `<\s*/?\s*assistant_memory` case-insensitively. The T-B2 delimiter test passes, and MB20 is killed (implementer set).
- **Comment hygiene.** Added comments carry no line numbers and no history wording. "no longer" in the `revalidate` doc describes a runtime state change. The test header cites `(#2267)`, which the repository already does elsewhere (`(#1265)` in UC).

## Evidence

| Check | Command / input | Result |
|---|---|---|
| Targeted tests (worktree HEAD c8d60e7e5) | `node node_modules/vitest/vitest.mjs run <13 files> --maxWorkers 6`: hybridMemorySend, memorySources, memoryRecall, memoryRpIsolation, memoryBoundary, advertisedForMemory, utilityPrompt, hybridSend, toolRounds, subRun, tokenCap, advertisedFor, memoryEligibility | exit 0, 13 files, 370 tests passed (`g2\targeted.txt`) |
| T-B3 REPRO red on the real pre-change base | scratch `g2\base` = `git archive origin/main` (1a57450cc) of src, patches, configs and version.json, plus a node_modules junction; the new `hybridMemorySend.svelte.test.ts` copied in | T-B3 "the request carries the block..." fails with `AssertionError: expected undefined to be defined` (an assertion, not an import failure); the note case fails with a TypeError on `.content` of the missing block (`g2\base-tb3.txt`) |
| Guard labels on base | memoryRpIsolation, advertisedForMemory, memoryBoundary, utilityPrompt on `g2\base` | memoryRpIsolation fails (positive control); memoryBoundary 5/7 fail with ENOENT; advertisedForMemory passes; utilityPrompt fails only the NEW-UNIT placement test (`g2\base-guards.txt`) |
| Scratch baseline (HEAD copy) | `g2\head` = `git archive HEAD`, 8 test files | 172/172 pass (`g2\head-baseline.txt`) |
| Mutants (my own) | `g2\mut.mjs` (exact unique-substring substitution in the scratch copy, file restored after each run) | X1 SURVIVED (S1); X2 KILLED; X3 KILLED; X4 SURVIVED (block budget `break` changed to `continue`: equal-size fixtures cannot tell them apart, and the plan's "dropping the lowest rank first" allows either, so this is not a finding); X5 SURVIVED (equivalent: `AssistantView.memory` is always boolean, `assistantModel.ts:74`); X6 KILLED; X7 KILLED; X8 SURVIVED (E3); X9 KILLED; X10 SURVIVED (equivalent, same reason as X5); X11 KILLED |
| Plan mutants re-run independently | same script | MB15a, MB25, MB26, MB27, MB10, MB13 and MB4 all KILLED (`g2\mutants-result.txt`) |
| S1 probe | `g2\windowProbe.svelte.test.ts` copied into `g2\head`; `g2\probeX1.mjs` | unmutated: 2/2 pass; X1: the probe fails, positive control passes; the UC file was restored (hash equals the worktree file) |
| pnpm check | slot `%TEMP%\risu-b715\fullrun-slot` taken with owner.txt (free RAM 21.9 GB) and released in `finally` (gone afterwards); `NODE_OPTIONS=--max-old-space-size=8192 pnpm check` in the worktree | exit 0, `COMPLETED 11643 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`; the warnings are pre-existing tsconfig and harness notices (`g2\check.txt`) |
| Shared node_modules | after the runs | `node_modules\monaco-editor` still targets the `_patch__` copy; `.pnpm\lock.yaml` still has `patchedDependencies`; worktree `git status` empty |

Execution versus reasoning: the test runs, base runs, mutants and the probe were executed. The contract checks above are source reasoning on the reviewed snapshot. None of this exercises a native or Android path or a real provider; the requests and the tokenizer are mocked.

## Open items (not findings)

- Quick Chat preselects the default assistant: `enterQuickChatConversation` (`src/lib/Utility/hybridEntry.ts`, pre-existing, #2239 R1 binding rule) binds an empty Hybrid chat to the default assistant on entry. Once memory is on (B1c), such chats read and feed the default assistant's memory as ordinary bound chats. B1b behaves correctly, because the chat is genuinely bound. Whether this preselection squares with MC-13232 item 2 ("never assigned to the default assistant implicitly") is a product question for the orchestrator or maintainer, outside this diff.
- AS-6 "import replace" and "note edit/delete inside the window" are covered at unit level by the `revalidate` tests (T-B2) and the tombstone test (T-B1), not at request level. This is adequate given that `revalidate` reads the live list.

## Artifacts (all outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b715\b1b\g2\`)

- `base\`: scratch tree from origin/main with a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. To clean up, delete the junction link only, never recursively. `base.tar` and `base2.tar` are its archives.
- `head\`: scratch tree from HEAD, with the same junction caveat. It also holds a copy of `windowProbe.svelte.test.ts` in its tests folder. `head.tar` is its archive.
- Scripts: `mut.mjs`, `probeX1.mjs`, `windowProbe.svelte.test.ts`.
- Outputs: `mutants-result.txt` (X1 appears twice; the second entry is an extra re-run with the same result), `targeted.txt`, `base-tb3.txt`, `base-guards.txt`, `head-baseline.txt`, `probe-head.txt` and `check.txt`.
