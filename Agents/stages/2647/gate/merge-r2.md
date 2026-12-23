[APPROVE]

# PR #2760 (issue #2647) merge re-check, round 2: adc359147 and e2a7c08ce

## Summary

Both merges preserve the changed contract. The clear (`sideChatTargetCleared`) still turns only a character side-chat key into target `none`. An Iris-history import keeps main's new target (an `entry` import names its character), whether or not the flag is set. The selection rule is unaffected. No send-target path on main bypasses `recordTargetOf`. The first merge hand-wrote exactly the six resolved lines in `sideChat.ts`/`utilityConversation.svelte.ts` plus the test rows. The second merge is byte-for-byte main's delta (identical patch-id). I found no SUBSTANTIVE or EDITORIAL findings. Two advisories follow; neither blocks.

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/iriui1`, HEAD e2a7c08ce983d16ae86e844b943736124b7f94cd, `git status --short` empty before and after (no dirty or untracked files). Real install, Windows 11, vitest v4.1.12.

## Findings

None (SUBSTANTIVE: 0, EDITORIAL: 0).

## Falsification of the stated failure scenario

1. **A cleared side chat still sends the character's data.** REFUTED (executed). Merged `recordTargetOf` (`src/ts/process/utility/conversations/sideChat.ts:93-105`) returns `none` for a key when `targetCleared` is set. Both call sites pass the flag (`utilityConversation.svelte.ts:1899-1905`), and it is read once in the synchronous stretch. Mutants MA, ME and MF (below) are all killed by T31/T32/T35.
2. **The clear wrongly changes an import's or a selection-rule record's target.** REFUTED (executed). The import and rule branches never read `targetCleared`. Mutant MB (clear applied to the import branch) is killed by T31's new import row. Mutant MC (clear applied to the rule branch) is killed by T31 and T36.
3. **An imported record could carry a clear.** REFUTED (traced and executed).
   - The setter guard (`utilityConversation.svelte.ts:524-530`) checks the open `utilityConversation.sideChat`. `openUtilityConversation` copies that from the record's `sideChatOf` (`:3024`) and resets the flag (`:3025`). An import has no side-chat key, so the setter refuses.
   - MC-15056 rules that an import has no side-chat key. The only import writer, `irisImport.ts:170`, passes `importedFrom` and never `sideChatOf`. The only side-chat writer, `utilityConversation.svelte.ts:1948`, never passes `importedFrom`.
   - A record that is both (reachable only from a newer build or an edited backup) is decided by its key first, so the clear gives `none`, the safe direction.
   - Scratch diagnostic test 1: an open `dialogue:alice` import with Bob selected. The setter returns false, the flag stays false, and the send reads ALICE-MSG and not BOB-MSG.
   - Scratch diagnostic test 2: a record carrying both a Bob key and an Alice import. It reads Bob uncleared and gives REFUSAL after the setter clears. Both tests pass.
4. **A main-side path computes a send target without the clear.** REFUTED (traced). All production calls of `recordTargetOf`, `registerAppDataRun`, `appDataTargetOfEntry` and `registerIrisTarget` were enumerated (COMPLETE: 13 matches). `recordTargetOf` has one production caller, `runSendWith`, at its two sites. `appDataTargetOfEntry` is used only in that target stretch. `registerIrisTarget` is called from `irisSession.svelte.ts:326` (Iris v1 binding, not side chats), from `appDataRun.ts:99/169` (the run's own initial target and its drop) and from `appDataClient.ts:614` (`open`, which goes through `admitGiven`, so it asks for an out-of-scope character). Continue uses the same `runSendWith` stretch.

## Merge integrity

- `git diff-tree --cc` shows that adc359147 differs from both parents in the 8 locales, `sideChat.ts`, `sideChat.test.ts`, `sideChatTarget.svelte.test.ts`, `utilityConversation.svelte.ts` and `areaParts.ts`.
- Lines that are new against both parents (`++`) exist only in `sideChat.ts` (the doc tail and signature) and `utilityConversation.svelte.ts` (the two call sites), plus the hand-resolved test rows. The locales, `areaParts.ts` and `sideChatTarget.svelte.test.ts` are pure unions with no `++` lines.
- The files changed by adc359147 relative to 54a61f716 are a subset of main's changed files: no stray file.
- e2a7c08ce: `git diff adc359147 e2a7c08ce | git patch-id --stable` equals the same for `1a581ccc3..df95629ab` (98eed4852ee8...), so the merge adds main's E5 delta exactly. `IrisTurnCards.svelte`/`.test.ts` and the locales are unions with no `++` lines.
- The resolved doc comment says "every other branch ignores it, so imports and the selection rule are never affected". That is accurate: for a key-plus-import record the key branch decides before the import branch. The merge commit message claims match the resolved code.

## Semantic interplay checked (auto-merged)

- **IrisTurnCards.** The branch changed only the `IrisCard` type import (to the `irisCardView` leaf). Main added `IrisLifecycleCard` (imports: `lang`, `fill`, a type, `trashPurge`), so the branch's eager-graph assertions are unaffected. Tests pass.
- **areaParts.** Main's manager folder parts and the branch's `SIDE_CHAT_PARTS` are disjoint and both present.
- **Locales.** The branch adds 10 `utility.sideChat*` keys. Main adds `iris.*`, `toolApproval*`, `settingsShellInputIris*` and `utility.appDataAskConversation`/`irisHistory*` keys. No name collides. `pnpm check` reports 0 errors, so there are no duplicate literal keys. The `src/lang` tests (parity included) pass.
- **conversationStore.** Main's `clearConversationGrants` on its delete paths and `markRemovedImports` do not touch the side-chat key or the flag. The branch's delete paths still go through `clearOpenConversation`, which resets the flag.
- **History and Home.** Imports are not side chats (`isSideChatRecord` is key-based), so the branch's History side-chat marks and Home's side-chat skip leave imports as ordinary Hybrid rows. Main's `irisHistoryClassOf` has no production caller yet, and its doc reference to the `sideChatSubjectOf` rule still holds after the branch's `sideChatSubjectOfKey` refactor.

## Non-blocking improvements (advisory)

- **A1. Test gap for a record that is both.** Mutant MD2 survives all 65 repository tests in `sideChat.test.ts` and `sideChatTarget.svelte.test.ts`; the scratch diagnostic kills it. MD2 lets a cleared character key fall through to the import branch only when the record also carries an import marker. No production writer makes such a record (MC-15056; the writers listed above), so the code is correct today. Benefit: one row in T31, `recordTargetOf({kind:'key',key:{k:'character',id:'a'}}, {kind:'entry',id:'x'}, true) -> none`, would pin key-first under the clear. Cost: one line.
- **A2. E9 conversation-long grants and the clear.** Main now passes `grantKey`/`offerConversation: true` (`utilityConversation.svelte.ts:2206-2208`). Suppose the user clears a character side chat of X and then answers "Allow for this conversation" to a question about X. Later sends in the same conversation then read X without asking, while the chip still shows "Not reading X", because `scopeOf` adds `conversationGrantsOf` (`appDataRun.ts:192-206`). The clear does not end those grants, and the ruling's own wording is satisfied: MC-15485 says the clear "drops that target", and a grant is not the target. The plan's A14 parenthetical "(X's chat asks)" now holds only until such a grant is given. This mirrors the Utility screen's own reading clear, which also leaves conversation grants. Before the clear, X is the target and is never asked, so a grant of X can arise only from the user's explicit answer after a clear. Benefit of a follow-up: either make the clear call `clearConversationGrants`, or note A2 as a known limitation in the PR body. Cost: a small product choice for the maintainer, not required by any ruling.

## Maintainer questions

None required. A2 can be raised if the owning session wants the clear to end conversation grants as well.

## Evidence

Everything below was executed on e2a7c08ce with a clean tree.

1. **Targeted tests.** Command: `pnpm vitest run src/ts/process/utility/conversations/tests/sideChat.test.ts src/ts/process/utility/tests/sideChatTarget.svelte.test.ts src/lib/SideChat/tests src/lib/Utility/IrisTurnCards.svelte.test.ts src/ts/process/utility/tests/sideChatSend.svelte.test.ts src/ts/process/utility/tests/hybridAppDataRun.svelte.test.ts src/ts/process/mcp/appdata/tests/appDataRun.test.ts src/ts/process/mcp/appdata/tests/appDataSessionGrants.test.ts src/lang`. Result: exit 0, 27 files, 577/577 passed.
2. **Mutants.** Applied in memory only, through a scratch `transform` hook (`vitest.mut.config.mjs`); no repository file was written. Each run covered `sideChat.test.ts` and `sideChatTarget.svelte.test.ts` (65 tests). Each log confirms the mutant was applied.

   | Mutant | Change | Result |
   |---|---|---|
   | MA | key branch ignores the clear | killed (6 failed: T31, T32 a-d, T35a) |
   | MB | clear applied to the import `entry` branch | killed (T31) |
   | MC | clear applied to the rule branch | killed (T31, T36 x2) |
   | MD | a cleared character key falls through to import/rule | killed (6 failed) |
   | MD2 | as MD, only when an import marker is present | survived (65/65 passed); killed by the scratch diagnostic |
   | ME | saved call site passes `false` | killed (T32 a-c) |
   | MF | unsaved call site passes `false` | killed (T32a, T32d, T35a) |
   | MG | saved call site reverts to the pre-E5 shape (import names none) | killed (T10, main's row) |

3. **Scratch diagnostic** (`importClear.scratch.test.ts`, outside the repository, run against the worktree's sources): 2/2 pass unmutated, and 1/2 fail under MD2.
4. **`pnpm check`** (NODE_OPTIONS=--max-old-space-size=8192): exit 0, 12434 files, 0 errors, 9 warnings (pre-existing tsconfig "would overwrite input file" warnings).
5. **Git inspection:** `diff-tree --cc`, `show --cc` searched for `++` lines, patch-id equality, and the commit messages of adc359147 and e2a7c08ce.
6. **Final state:** `git -C <worktree> status --short` is empty and HEAD is unchanged (e2a7c08ce).

Not run: the full suite (PR CI is the full run). The orchestrator's full-run result and its single presetOpenrouter flake were not re-verified.

## Artifacts (scratch, outside the repository)

All under `C:/Users/yor42/AppData/Local/Temp/risu-b715/iriui1/mr2/`:
- `vitest.mut.config.mjs`, `vitest.scratch.config.mjs`, `importClear.scratch.test.ts`
- `base.log`, `MA.log` .. `MG.log`, `MD2.log`, `scratch.log`, `scratch-MD2.log`, `check.log`
- `branch.txt`, `main.txt` (changed-path lists)
