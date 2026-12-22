STATUS: SLICE 3 DONE (not reviewed)

## Summary
Host wiring, shared open-view derivation, tombstone/forget hooks and consent across an await are in, inside the grant. No git writes. Slice 1/2 files untouched.

## Files changed (all CRLF)
- process/utility/conversations/conversationStore.ts: `tombstoneConversation(id)` export; `deleteAllConversations(only?)` removes only readable conversations in `only` (all when omitted).
- process/utility/utilityConversation.svelte.ts: `showRecordOf(target)` (shared by `openUtilityConversation` and `reloadOpenConversation`: createdAt, turns, turnMeta, usage, cap, checklist, compaction, lastPrompt, readOnly; clears steps and queuedHookContext); `conversationBusyHere` (= `utilityRunLive`); `forgetConversationDeletedElsewhere` (tombstone, abort runs, clear open view if open); delete-all captures counted ids before the confirm and deletes only those; `GoSend.deleteIds` -> `deleteSeen: Conversation[]`, apply deletes ids whose `getSavedConversation(id) === seen`. Single delete untouched.
- process/utility/tests/conversationStore.svelte.test.ts: only `'tombstoneConversation'` added to the T13 list.
- storage/store2/fastForward/conversationHost.ts (new): `conversationHostOf(load)` maps busy/tombstoned/taken(reload)/dropped(forget); rejected load -> undefined.
- storage/store2/fastForward/index.ts: `loadRealHost` sets `conversations` after the `Promise.all` via `conversationHostOf` (own import of utilityConversation.svelte and conversationStore).
- Tests (new): process/utility/tests/peerConversationDrop.svelte.test.ts (H1, H2, H4, H5, H6, H7, H8 x2, H9 x2, H10 x2), storage/tests/store2/conversationHost.test.ts (H3 + mapping), storage/tests/store2/conversationFastForwardLoop.test.ts (L1-L4: real save loop with the engine's own seam, and the real host built by `index.ts`).

## Red / green
Deviation: I edited the source before running any new test, so there is no run on an unmodified tree. Red is shown instead by scratch mutants that restore the HEAD/pre-fix behaviour of each rule (M33/M33b = HEAD delete-all, M34 = HEAD delete-oldest, M40/M41/M42 = HEAD reload, M44 = real host without the seam). On the final tree the new tests are green (14 tests in the first two files, 4 in the loop file).

Mutants (scratch script rewrote the grant files byte-for-byte and restored them; SHA-256 of the four touched source files equal before and after), each run over the three new test files:
- M20 forget without tombstone: killed (H1, L2). M20b tombstone after abort: killed (H1). M21 forget keeps the open view: killed (H1, L2). M45 `tombstoneConversation` no-op: killed (H1, L2).
- M23 loader rejection not caught: killed (H3). M43 `taken` does nothing: killed (host mapping, L1, L4). M44 real host without `conversations`: killed (L4). M24 busy always false: killed (H4, H5 as side effect, L3, L4).
- M33 delete-all re-reads the list: killed (H5). M33b store ignores `only`: killed (H5). M34 delete-oldest ignores changed objects: killed (H6).
- M40 reload without checklist/lastPrompt: killed (H8 x2, H10). M41 reload without readOnly: killed (H9 x2, H10). M42 take keeps queuedHookContext: killed (H10 queued-context test).
- Surviving: none. Not run: M22 (G11, Slice 2 file already covers), M14/M26 diagnostics.

## Green runs
- `node node_modules/vitest/vitest.mjs run src/ts/process/utility/tests src/ts/process/utility/schedules src/ts/storage/tests/store2/ff src/ts/storage/tests/store2/conversation`: 223 files passed, 4292 passed, 5 skipped (pre-existing), 0 failed. This covers the plan's Run list (new tests, conversationPipeline, hybridSend, utilityConversation, compaction, tokenCap, utilityRunActivity, utilityBusyEntry, conversationStore, hooks, all schedule suites, all ff*, conversationGc/Codec/FastForward/AdvanceDifferential).
- `svelte-check --tsconfig ./tsconfig.json` (NODE_OPTIONS 8 GB): 0 ERRORS, 9 warnings, all pre-existing and outside my files.

## Deviations and notes
1. H10 view-equality test compares the record-derived view after `reloadOpenConversation` with a fresh open of the merged record, minus the plan's exclusion list; M42 is a separate H10 test that observes the next request (after-reply hook context), with the workspace-hook setup of `conversationHooks.svelte.test.ts` (needs the same module mocks).
2. `conversationBusyHere` copies `utilityRunLive` as the plan says; a view that is only `preparing` (no live run yet) is not reported busy. Matches `busyOn` in the schedule paths, no extra rule added.
3. R14/R17 stay in Slice 2's file (r6 E4); the Slice 3 loop file is the engine-seam loop test (L1-L4), not a codec-level convergence test.
4. `loadRealHost` itself is exercised only by L4 (real host, mocked page stores); no source-text guard.
5. Reload now also clears `queuedHookContext` (r7 E1), so scheduled delivery drops queued context too.

## Amendment requests
None. Anything else needed: none.
