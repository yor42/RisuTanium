# L50, local programs on a server: rows on a running server

2026-12-29, Windows 11, code of `95ae6d61d`. `server/node/server.cjs` on 127.0.0.1 with an empty data folder of its own and `RISU_MCP_PROGRAMS=1`, the Vite dev server in front of it, one headless Chrome with two separate contexts: the user's page and a paired hidden browser. The program was a copy of the tests' `syntheticMcpServer.cjs`, which starts a child process of its own. Model: a fake on 127.0.0.1. All data is made up. The pages requested nothing outside 127.0.0.1. Schedules were created through the app's own command and ran at their time.

| Row | Result |
|---|---|
| A1, ticked program | The run started it, used two tools and replied. Program and child were gone afterwards |
| A2, program from "Own programs" (full path) | Same |
| A3, a page's program with the same command during a run | Two processes. After the run its own was gone, the page's still ran |
| A4, the hidden browser's key on the ten other program routes | All 403 |
| A5, that key: start for a module or workspace, for another or a revoked schedule, with another argument or environment value, with two owners | All refused, nothing started. `send`, `follow` and `stop` on the page's program: "gone" |
| A6, the page's key: start for a schedule, also with `runner: true` in the body | Refused |
| Yes revoked before the run | The run replied without the program, reason `program-save-again` |
| A11, secret value changed in the app | The run replied without the program, reason `changed`. The program must be ticked again (checklist item 6) |
| A8, one of two programs unticked; schedule deleted | Its yes was gone from the server's file, the other one stayed |
| Real card | List, server warning, right ticks. A second program ticked and saved: its yes was stored |
| A13, Settings, "Remembered programs" | Group "Schedule" with the message as its name, the program's lines and Revoke; no secret value in the page |
| A14, the hidden browser's page closed during a run | Program and child gone after about 2 minutes |
| A10, server restarted without the setting | Card without the programs block, the stored tick kept by a save; the run reported the program as not started; deleting the schedule removed the yes |

The first try of A3 to A6 used a wrong program hash in the script, so the page's program did not start; the repeat is the row above.

After the server was killed and started again, the hidden browser could be paired only when the old schedule lock had expired, about 2 to 3 minutes later. That is existing behaviour.

Not covered here: a restore, "Pause and ask me", the limit of 16 (all three have automated tests), the Revoke button itself (its command was called directly), a built app, a container, Linux, a real provider.
