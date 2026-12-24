# #2833 stage handoff

- Commit: 74b9049dd on claude/inlayflake (base 34f043794).
- Decision: test-only. Case-insensitive matching on the last dot segment is the intended behaviour (fork, upstream and the composer all lowercase), so the property's filter now matches it. No maintainer decision, no MC entry.
- Changed: src/ts/process/files/tests/inlays.test.ts.
- Tests: seed 425352555 red before (counterexample MkV) and green after; forced examples a.MP3 and .mp3 red on the old filter; fixed property green on 8 seeds and 200000 runs; file 39/39; pnpm check 0 errors. Gate 2 (Tier 0): APPROVE.
- Unresolved: #2865 (composer attach ignores .mkv).
- Next stage: none. Lane A merges and removes the worktree.
