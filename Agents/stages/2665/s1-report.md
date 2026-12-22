STATUS: S1 IMPLEMENTED (A, #2538); verification below

## Diff summary (worktree store2b; all files keep pure CRLF, counts checked)
- characterWriteCheck.ts: added exported chatShapeProblem(chat, where) and characterChatsProblem(character, where). Index iteration. Refuses a non-list non-null chats/message (functions and symbols too, E3), and a chat slot or message slot that is not a non-null non-list object (holes, null, primitives, lists). The message names the index path, never content. characterListProblem and singleCharacterProblem call characterChatsProblem right after the isCharacterEntry check and before the missing/usable id exits.
- v3.svelte.ts: import of the two helpers and of isCharacterEntry; new refuseMalformedChat (warn plus throw, "setChatToIndex(i, j) was refused and wrote nothing. <path problem>"). It is called in setChatToIndexImpl at the start of the write branch (before chatSlotIdHolderElsewhere), and in the setChatToIndex wrapper in the archived-target branch before setChatOfArchivedCharacter (E1 option b). setCharacterToIndex and setGatedChar (V3 setChar) run characterChatsProblem right after the light-entry check, before the overwritesPlaceholder restore.
- plugins.svelte.ts: not touched. setChar, the proxy assignment, setDatabase and setDatabaseLite already go through singleCharacterProblem and databaseWriteProblem.
- Tests: characterWriteCheck.test.ts (13 malformed and 7 well-formed characters, applied through characterListProblem, singleCharacterProblem and databaseWriteProblem; codec guards via normalizeCharacter; function-valued row; stubFromEntry stub row; no-content message row). pluginCharacterIdSetters (setDatabase, setDatabaseLite, wrapper assignment and setChar: reject, DBState unchanged; valid shapes accepted). v3CharacterIdSetters (setCharacterToIndex). v3IdentityFill (setChatToIndexImpl and V3 setChatToIndex: message {}, chat null, message hole, message slot string, message function; valid shapes written).

## Red before green (runs against the unmodified source, test files only changed)
Command: `node node_modules/vitest/vitest.mjs run <4 files>` from the worktree. Output file: s1-red-full.txt.
- characterWriteCheck.test.ts: 67 failed of 125 (the 58 passing are the (G) guards).
- pluginCharacterIdSetters: 16 failed. v3CharacterIdSetters: 4 failed. v3IdentityFill: 10 failed.
- Total: 97 failed, all in the new (R) rows.
Green after implementation: 4 files, 290 passed (s1-green-full.txt). The whole src/ts/plugins directory: 2029 passed, 2 failed. Both are G8 oracle timeouts (21 s and 26 s) in v3SetDatabaseReconcile under parallel load. That file alone passes, 74 of 74.

## Mutants
Run in place on the worktree with a byte-exact restore. The hash after the runs equals the hash before. A scratch copy was not used, because the worktree has no node_modules of its own. Results are failing tests over 290:
- M-A1 drop chats list rule: 16. M-A2 drop chat-slot rule: 24. M-A3 drop message list rule: 19. M-A4 drop message-slot rule: 25.
- M-A6 refuse chats:null: 3 (A-G1 guard). M-A8 forEach in place of index loop: 5 (hole rows).
- M-A5 remove the singleCharacterProblem check: 31. M-A9 drop the setChatToIndexImpl call: 10.
- M-A7 (check after the id exits): NOT RUN. The missing-id and unusable-id rows exist but were not mutant-verified.
- Mutant output files: mut-*.txt and mut2-*.txt.

## Other verification
- svelte-check: `node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`. Result: 0 errors, 9 warnings; none in the touched files (s1-check.txt). `pnpm check` itself was not run, because pnpm through a junction is avoided.

## Deviations and notes
- I created a node_modules junction in the worktree to the main checkout's node_modules (the worktree had none). It is untracked and ignored by git status.
- Not done: archived-target rows (restore then refuse) in the tests. The behaviour is implemented (checks run before the restore) but has no executed test. V3 setChar shape refusal has no dedicated V3 test; the V2 setChar path is covered.
- setChatToIndex refusal for a chat that targets a nonexistent slot stays a silent no-op as before (the check sits in the write branch); only the archived branch checks in the wrapper.
- characterListProblem's `where` is `characters[i]`; singleCharacterProblem uses `character` (no index known there).
- Pre-existing edits: none touched. git status shows only the 6 intended files modified, plus the pre-existing untracked Agents/mc/store2b.md and Agents/stages/2665/.
