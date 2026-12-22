STATUS: SLICE 1 DONE (not reviewed)

## Summary
Read side of #2571 implemented inside the grant. Advance still throws (Slice 2).

## Files changed (worktree store2merge, all CRLF preserved)
- src/ts/storage/store2/codec/conversations.ts: exported IDENTITY_CONVERSATION_KEPT; new body helpers conversationRecordBody, conversationChunkBody, conversationPageBody, conversationEntryOf; emitConversations now builds its record/chunk/page/entry through them (same bytes, conversationCodec/Gc green).
- src/ts/storage/store2/codec/assemble.ts: new exported assembleConversationEntry(source, entry, where) extracted from assembleUtilityConversations (same errors/messages); storedEntryOf now exported.
- src/ts/storage/store2/fastForward/read.ts: loadConversationUnits (called in readPeerTree before the commit re-read): only when page key list differs from old.objects manifest; loads and checkUnits every page, then each first-holder record/chunk except old uc:/uct: same key or old uck:<key>; park mapping as existing (parkOfCheck helper, existing code untouched).
- src/ts/storage/tests/store2/ffRead.test.ts: R5 block (66 conversations, two pages, peer edits c65; builds its own world, not ffWorld) with 4 tests: all pages + changed units read and unchanged ones never; uck-held not fetched; unchanged page list reads no conversation unit (guard, passes before and after); missing record / damaged chunk park `structure`.

## Red (before source change, HEAD base)
ffRead: 2 failed / 7 passed: R5 main test (page key not requested) and R5 park test (peer tree read ok instead of structure park). The uck test and the unchanged-list test passed pre-fix (the uck one is killed by mutant below).

## Green
`node node_modules/vitest/vitest.mjs run ffRead conversationCodec conversationGc`: 3 files, 44 tests passed.
svelte-check via `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json` (8 GB heap): 0 ERRORS, 9 warnings (pre-existing, unrelated). One error found and fixed on the way (ReadonlyMap.set in my test).

## Mutants (scratch, restored)
- Skip the conversation read always (`if (true)`): 2 ffRead tests fail.
- Invert the uck skip (`!old.units.has` -> `old.units.has`): 3 ffRead tests fail.

## Deviations / notes
- No existing test asserted read-side park reasons for conversations; none updated.
- Body helper names/signatures and assembleConversationEntry's signature are my reading of the plan (it names them only by section); Slice 2 may rely on: conversationRecordBody(record), conversationChunkBody(turns), conversationPageBody(entries), conversationEntryOf(id, recordRef, [{ref, turns}]), assembleConversationEntry(source, entry, where) returning {id, record, turns}.
- The plan's re-emit check compares raw page bytes via encodeUnit (r5 E2); the page body helper returns the body to pass to encodeUnit.
- No git writes. Full-suite not run.
