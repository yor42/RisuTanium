DONE

F1: added test.each (3 rows) in v3ColdCharacters.svelte.test.ts (describe 'plugin setters and incoming stubs', before the V2 setChar row): V3 setChatToIndex / setCharacterToIndex / setChar with malformed payload on archived target; asserts rejects, readColdStorageItemMock not called, coldstorage kept.
Red proof (scratch copy under %TEMP%\store2b\fix1scratch, script fix1mut.ps1; v3.svelte.ts in worktree untouched, scratch copy restored and hash-equal):
- MX1 wrapper refuseMalformedChat removed: setChatToIndex row fails (1 failed/41 passed)
- MX2 setCharacterToIndex check nulled: setCharacterToIndex row fails
- MX3 setGatedChar check nulled: setChar row fails
- restored: 42/42 pass.
E1: space restored in prepare.ts sendingSet. E2: trailing CRLF added to characterWriteCheck.test.ts.
Final run (worktree): v3ColdCharacters, characterWriteCheck, conversationFastForward* = 4 files, 226/226 passed. git diff --check exit 0. New test lines CRLF (0 lone LF).
Not done: E3/E4 (not in brief). Scratch dir fix1scratch left (contains node_modules junction; remove link first).
