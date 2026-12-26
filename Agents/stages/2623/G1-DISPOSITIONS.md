# #2623 Gate 1 dispositions

Gate 1 round 1 (`g1-r1.md`, opus-reviewer, plan r2 sha256 2c392d30ab9ee138): **[EDITORIAL]**, no substantive finding, no new-risk hold, no maintainer question. The plan is not rewritten; the items below are binding for the implementation and override the plan's text where they differ. No senior-advisor challenge: nothing is expensive to reverse (no database or `.bin` change, one server-owned file, off by default).

| # | Item | Step |
|---|---|---|
| C1 (F1) | A `send` number counts as repeated only when that very number was written before. The link sends one message at a time per program, and the server remembers the numbers themselves in a bounded window (a late 1 after 2 is written once). P11 row: 2 arrives before 1, both are written once | 1, 2 |
| C2 (F2) | N1 lives in the new `workspaceStdioNode` test file with the real `workspaceStdio` and a stubbed global `fetch`; `runServerToolsNode` keeps its M2-T3b row as the guard | 2 |
| C3 (F3) | A19 reads "while both devices use it". Known limitation: disabling a server on a page that never used it does not end the program another page uses | 2, PR |
| C4 (F4) | Only a page's message and the answer to one count as use for the 30 minutes. P13 row: a program that sends a notification every minute still ends at 30 minutes | 1 |
| C5 (F5) | A module program that exits at once gives the desktop's text "MCP did not respond": the module's `onClose` aborts its start. A `send` after `gone` rejects | 3 |
| C6 (F6) | Changed rows of C5 and D1 are NR, untouched rows CG | 1 |
| C7 (F7) | The hard-kill row of L5 runs the fixture without its stdin-ignoring child | 2 |
| C8 (1) | No `await` between the grant check, the use of Once and `spawn`; `restoreClear` also ends programs in `starting` | 1 |
| C9 (2) | `/api/caps` answers `mcpPrograms: 0` when the runner binding cannot be read, never a 500; one test row | 1 |
| C10 (3) | A follower the server does not know gets 404 `gone` on `send` and `follow` | 1 |
| C11 (4) | Program output is decoded as a UTF-8 stream; P16 row with a character split across two chunks | 1 |
| C12 (5) | `ensureMCP` reads `MCPs[url]` and `creations` again after its new `await` | 3 |
| C13 (6) | A declined module on a Node page yields no client, as on the desktop; N8 asserts a finished listing | 3 |
| C14 (7) | Live tests use `RISU_MCP_PROGRAMS_GONE_MS` of about 5000 | 2, 3 |
| C15 (8) | `approved` and `start` have a short time limit of their own | 2 |
| C16 (9) | Readme "what may break" names `DISPLAY` and `WAYLAND_DISPLAY` | 4 |
| C17 (10) | Known limitation: ending `docker run` ends the client; the container ends when it reacts to its closed stdin | PR |

"Simpler path": the id-keyed single route is not taken, because it changes the reviewed transport and would reopen Gate 1; C1 closes F1. The refusal instead of ending the longest-unused program is not taken either (the plan's choice is the weaker restriction). Left out as unneeded: keeping unknown members of the approvals file, which only this server writes.
