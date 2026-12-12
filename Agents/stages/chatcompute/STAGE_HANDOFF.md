# Stage handoff: chatcompute batch (#1957, #1963, #1962)

## Completed
- #1957 on branch `claude/chatcompute` (base origin/main 4827a5f93), one PR. The lorebook scan builds each message's scanned prompt, and the speaker index over the character list, once per synchronous stretch instead of once per scanned message per searched entry. Files: `src/ts/process/lorebook.svelte.ts` (`messageItemOf`), `src/ts/process/groupMembers.ts` (`memberNameLookup`, shared `absentMemberName`), test `src/ts/process/tests/lorebookSpeakerCost.svelte.test.ts`. Merged as PR #1971.
- #1963 on branch `claude/1963` (base origin/main a6829855c), one PR. Each referenced lorebook list keeps a cached deep-frozen snapshot that Svelte reactivity rebuilds after a write, so an unchanged library is no longer cloned through the proxies on every send. Files: new `src/ts/process/loreSnapshot.svelte.ts` (`withLoreViews`), `src/ts/process/lorebook.svelte.ts` (`fullLore` through the views; copy-on-write child rewrite), `src/ts/process/modules.ts` (optional `view` parameter on `getModuleLorebooks`), `src/ts/storage/svelteStatePatch.ts` and `.d.ts` (`STATE_REF` re-export), tests `src/ts/process/tests/lorebookSnapshotCache.svelte.test.ts` and `LoreScanOutroFixture.svelte`.

## Decisions
`Agents/mc/chatcompute.md`:
- MC-11440: #1963 gets the cached per-lorebook snapshot (maintainer decision).
- MC-11441: #1962 is left to a later session.
- MC-11442: the #1957 memo design.
- MC-11443: the #1963 snapshot design and its accepted limitations.

## Test results (#1957)
- Regression reproducers fail on base with 120000 and 200000 chaId reads, against bounds of 200 and 2200, and pass with the fix.
- A mutant that drops the clearing microtask fails the new rename guard and the `lorebookScanEquivalence` T2 guard.
- `src/ts/process/tests`, `src/ts/process/memory` and `lorebookFolders`: 7330 passed, 11 failed. All 11 were 10 s boot timeouts under load in tool and MCP files; the same 7 files pass alone (215/215).
- svelte-check: 0 errors.
- PC timing (i9-13900KF, Node vitest, synthetic: 320 entries, a 20-entry chain, 50 group messages, 500 characters): 341 ms per scan on base, about 12 ms with the fix. These are lower bounds; the pass-2 R1 Heavy Bench send in a MEASURE build was not re-run.
- Gate 2: fresh Sonnet adversarial-reviewer, ACCEPT, with two editorial known limitations (see the PR).

## Test results (#1963)
- Reproducer T1 (an unchanged list is not copied again on the next send) fails on base and passes with the fix. 24 tests in the new file pass, and the `lorebookScanEquivalence` golden is unchanged.
- Mutants: 21/21 from the plan killed, plus the Gate 2 mutant X8 (a bypassed scan hands out the live proxies), killed by T11 and T12 after the Gate 2 remediation.
- `src/ts/process/tests`: 6399 passed, 5 failed; the 5 were load timeouts in tool and memory files that pass alone (41/41). svelte-check: 0 errors.
- PC timing (i9-13900KF, dev compile, synthetic 2,270 entries over 15 modules), sends 2-20: mean 46-63 ms with the fix, 152-190 ms on base. Lower bounds; no device run.
- Gate 1: `opus-reviewer` r1 REJECT, r2 REJECT, r3 EDITORIAL. Gate 2: `opus-reviewer` EDITORIAL; E-1 to E-4 fixed, E-5 was a scratch artifact.

## Unresolved
- #1963 known limitations (MC-11443) are listed in its PR.
- #1962: `checkImg` lives in `src/lib/ChatScreens/ChatBody.svelte`, which branch `claude/1789` also changes. Start it after #1789 merges.
- The pass-2 findings file `Agents/Findings-2026-12-12-1463-library-scale-bottlenecks.md` that the issues cite landed on main with PR #1976.

## Next stage
Lane A merges the #1963 PR. #1962 is a new session after #1789 merges.
