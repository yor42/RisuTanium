# #1455 stage handoff

- Change: `src/ts/process/mcp/stdioSpawn.ts` writes every message with a trailing newline and settles the `notifications/initialized` wait after its write, for the module branch as well as the workspace branch (MC-10220, maintainer choice (a)).
- Not changed: workspace options, consent, shell capability, persisted data. The Windows `npx.cmd` clause was solved by #1268 S5 (MC-9380).
- Tests (`src/ts/process/mcp/tests/stdioSpawn.svelte.test.ts`): T63h and T63u are regression reproducers (fail on origin/main, pass now); T63x is a compatibility guard for a program that parses each write as a whole message (it fails before only because of the notification hang). Targeted `process/mcp` + `process/tests/mcp*`: 124 files / 3044 passed.
- Unresolved: none. Device row: none owed (mocked shell; a real module `stdio:` server on the PC sandbox profile is optional).
