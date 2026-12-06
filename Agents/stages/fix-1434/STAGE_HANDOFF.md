# #1434 stage handoff: plugin API v3 refuses stale-index chat writes (single stage), 2026-12-06

## Completed
- PR: from branch `claude/fix-1434` (single stage; this file is written at that stage boundary). Closing keyword: `Closes #1434`.
- Decision: MC-8450 (`Agents/mc/fix-1434.md`), amending MC-8370.

## Architectural decisions
- `setChatToIndexImpl` (src/ts/plugins/apiV3/v3.svelte.ts) refuses a write whose chat id is present, differs from the target slot's current id, and is held by another chat slot of the same character. The refusal runs first, before alt capture, id fill, alt transfer, the write, the SupaMemory clear and the save mark. It warns and throws the same text, which names the plugin and the plugin's own `(characterIndex, chatIndex)`.
- The predicate is `chatSlotIdHolderElsewhere` (src/ts/process/chatIds.ts), a pure function with the exact condition of the removed `warnIfChatSlotIdDuplicated`. Character-level and database-level install warnings are unchanged.
- Archived characters: the restore that precedes the write is kept after a refusal. The predicate needs the full chat list, the restore is lossless, it is already the outcome of an out-of-range index, and re-archiving would add a storage write.

## Changed files
src/ts/process/chatIds.ts, src/ts/plugins/apiV3/v3.svelte.ts, src/ts/plugins/apiV3/risuai.d.ts (JSDoc), tests v3IdentityFill / v3SaveMarks / v3ColdCharacters (.svelte.test.ts), chatOrigin.ambiguous.svelte.test.ts (header comment), plugins.md, docs/wiki/Plugin-API-Reference.md, docs/wiki/Plugin-Docs.md, Agents/mc/fix-1434.md, this file.

## Tests
- Red before green: 12 failures on the unchanged production code with the new tests (R1-R7 and the rewritten swap/sort/rotation tests). Green: 11 files, 283 tests (the edited files plus the other setChatToIndex suites). Mutants M1-M12 from the plan were all killed. Gate records and the logs are in the session scratch folder; the PR body carries the counts and verdicts.

## Unresolved / known limitations
- A per-slot reorder that writes a chat with its id stripped before its first colliding call can still overwrite a chat, because an id-less write is never refused (MC-8450 keeps missing ids unchanged). Live chats always carry ids, and plugins.md tells plugins to keep `chat.id` when replacing the same chat.
- Upstream plugins that swap or sort chats with one `setChatToIndex` call per chat now get a rejection at the first colliding call (the accepted cost of MC-8450); `setCharacterToIndex`/`setCharacter` still reorder.
- `warnDuplicateId`'s 'chat id' text still mentions a two-call per-slot swap, which now applies to character installs only.
- The listener arguments and `getCurrentChatIndex` still hand out numeric indices (upstream contract, unchanged).

## Device rows owed
None. The change is in plugin API host logic that unit tests cover. No UI, storage format or native surface changes.

## Next
No further stage. Lane A merges the PR and removes the worktree.
