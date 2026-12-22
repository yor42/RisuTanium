STATUS: S2+S3 IMPLEMENTED, tests green, mutants killed, svelte-check 0 errors (not reviewed)

## Summary
Worktree C:\Projects\RisuAI\.claude\worktrees\store2b, base 26b1065e2, S1 files untouched. No git writes. All edits keep CRLF (checked: 0 lone LF in the 8 touched files; the Edit tool preserved CRLF).

## Diff summary (source)
- conversationMerge.ts: new result `{kind:'wait', ids}`; `waitIds` at the three busy sites (changed entry, peer removal, peer add; tombstone/mine-present parks still win over busy at the add site); the placement loop skips waited ids; after placement a non-empty `waitIds` returns the wait (no takes/drops/guard; every park, including placement assembly parks, wins). New `matchingUnitBytesOf` (offers mine's unit i under base[i].key only when digest equal, bounded `position < base.length`, E2), `withoutMember`, `sameContent` (turn ids equal in order, each turn equal apart from `at`, records equal apart from `updatedAt`, via sameJsonValue, not JSON.stringify). Converge branch: not digest-equal -> assemble theirs from target.source + offered bytes (CodecAssembleError -> park) -> sameContent else park -> ordinary take (taken, unchanged map = offered bytes, same Guard B base-digest entries).
- prepare.ts: `WaitOn.conversations: string[]` (both literals), `conversationWaits` local filled from the merge wait, included in `waitsOrNull`; wait contributes no step/guard. Host doc comment updated (wait, N3 invariant).
- index.ts: `waitBlocked` also true while `waits.conversations.some(id => host.conversations?.busy(id) === true)`. Reuses existing 30 s line, no cap.
- conversationHost.ts, utilityConversation.svelte.ts (`conversationBusyHere`): comments only (wait + N3 no-await-commit invariant).

## Diff summary (tests)
- ffFixtures.ts: `ScheduledImport`, `scheduledImporter()` (real `importScheduledPair` + real `addUsage`/`writeRecordField` against the mocked DBState, restores DBState.db), `conversationWaitsOf`.
- conversationFastForward.test.ts: rewrote R7 (parked part), G9, G14 to the wait outcome; added W block (C-R1, C-R3 x2, C-G1, C-G2, C-G3; C-G4 = the G9 idle half) and B block (B-R1, B-R2, B-R3 spill into a new chunk on both pages with prefix chunk absent from the lean source, B-R4, B-G1, B-G2, B-G3, B-G6, plus B-G7 other record field differs, B-G8 busy converge waits).
- conversationFastForwardLoop.test.ts: L3 and L4 rewritten to defer-then-take; added C-R5 (waiting line after 31 s via Date.now offset, cleared by the take), B-L1 (second committer takes first's copy, commit key unchanged, saved 0), D1.
- peerConversationDrop.svelte.test.ts: unchanged (H4/H4b/H4c test `conversationBusyHere` only; no park flip).

## Red before green (unmodified source, same test files)
Command: `node node_modules/vitest/vitest.mjs run <conversationFastForward.test.ts> <conversationFastForwardLoop.test.ts>` (NODE_OPTIONS 8 GB). Red run: 18 failed / 41 passed (59). Failed: R7, G9, G14, C-R1, C-R3 x2, C-G2, C-G1, B-R1, B-R2, B-R3, B-R4, B-G8, L3, C-R5, B-L1, D1 (timed out: park), and L4 (cascade: L3's live run was left running; its own redefined wait row fails for the same cause). Pass-before-and-after guards: B-G1, B-G2, B-G3, B-G6, B-G7, C-G3 (park wins; was passing as a park). Green run after the change: both files pass; wider run (74 ff*/conversation*/workspaceFast*/deferredPrevious/autoGcPeer/chatDrafts files + peerConversationDrop) 938 passed, 2 failed, both in ffPresetInUse.test.ts (U0/U1, "timed out waiting for the page to take the peer tree"). I reran that file alone with my three fast-forward source files temporarily reverted to HEAD (byte-restored, hashes verified): U0 still fails, so it is pre-existing/unrelated (no conversations in it). Final: both target files + all of src/ts/process/utility: 249 files, 5595 tests passed.

## Mutants (live tree, byte-exact restore, hash verified each time; killers = failing rows)
- M-C1 waitBlocked ignores conversations: C-R5, B-L1, D1, L4
- M-C2 prepare drops the wait: R7, G9, G14, C-R1, C-R3, C-G2, C-G1, B-G8, L3, C-R5, B-L1, D1, L4
- M-C3 busy check removed (site 1): R7, G9, C-R1, C-G2, C-G1, B-G8, L3, C-R5, L4
- M-C5 wait returns at once (overrides a later park): C-G2, C-G3
- M-B1a remove the id equality only: SURVIVED (equivalent: turn compare includes `id`). M-B1b ids ignored entirely (drop id check and exclude id from the compare): B-G6
- M-B2 turn fields ignored: G1, C-G1, C-G3, B-G1 (also kills existing take rows)
- M-B3 record ignored: B-G2, B-G7
- M-B4 keep mine, no take: B-R1, B-R2, B-R3, B-R4, B-L1, D1
- M-B5 offered bytes from the wrong index: B-R3; M-B5b no bound by base length (E2): B-R3
- M-B7 restore "at least one pair differs": B-R4
- M-B6 (converge while busy) is B-G8 (= M-C3). M-C4 (wait carries takes) not run as a separate mutant: the wait result type has no steps; C-G2 asserts zero steps and an untouched list while an idle id also changed.

## svelte-check
`node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` (8 GB heap): first run 1 error (my ffFixtures narrowing, fixed), final run 0 errors, 9 warnings (pre-existing tsconfig overwrite warnings; not in touched files).

## D1 diagnostic
Test D1 (loop world, real fast-forward, test port): the peer committed the import first, this page held its own un-committed import and a dirty+due non-tick pass; the pass took the peer's copy as a converge (applied), then the plan was unchanged and the loop ended `saved` with `wrote:false`, which is the path that calls `port.saved` (`!tick || wrote`). Result: `state.saved >= 1`, commit key unchanged, no commit. In the real page `port.saved` is `fireNextCommitCallbacks`, which sets `committedMarkCount` to the snapshot mark count, so an intake `saveAndWait` mark made before the pass is covered (code reading of globalApi.svelte `saved`/`snapshotTaken`; not executed against the real globalApi). A tick pass would not call `saved` (not a marked pass). Conclusion: no hand-off to S3a-2 needed unless its mark is raised only for tick passes.

## Deviations / notes
- B-L1 in the loop world asserts `saved` 0 for the unmarked page, like L1.
- Red evidence for C-R2 is L3 (rewritten); C-R5 uses a Date.now offset, not fake timers.
- G12 both-added stays a park (unchanged, passes).
- An earlier PowerShell helper with relative .NET paths read the main checkout (cwd C:\Projects\RisuAI) for two normalisation calls; they wrote nothing (no lone LFs) and main `git status` for those paths was clean. Mutants then ran with absolute paths.
- The 74-file run is not the full suite (CI is).
