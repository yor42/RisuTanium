# Part 2 of #2461 in the running desktop app

2026-12-29, Windows 11, debug build of `4196e7911` with a scratch probe that exposes page modules. The build had its own app id and profile; both are deleted. Model and MCP server were fakes on 127.0.0.1, all data synthetic. `RisuTanium.exe` sha256 `d04b0f4a4da0c6ffad77ec97047a895eda6d7e7ce2e38329c2de47c9bcc4206f`.

Later commits changed texts, tests and one unused option, and merged main. The rows were not run again on the final head.

Schedules were created through the app's own command and fired at their time, except in row 7, which used the real card.

| Row | What was done | Seen | Result |
|---|---|---|---|
| 1 edit | "Open" open, "Cee" closed. A run edits Cee, a persona and the temperature, and creates a character | All four applied once. Cee was closed again and the selection stayed on Open. After a restart Cee opened with "new C", its first message and its chat | pass |
| 2 permission | A run names a character without "Always" | Reading and deleting refused, no card, notice about blocked tools | pass |
| 3 switch off | Same request with the switch off | No tools offered, no card | pass |
| 4 trash | A run deletes closed "Dee" and open "Open" | Both in the trash, nothing selected, no other character opened | pass |
| 5 edited meanwhile | The user edits "Eee" after the suggestion | The user's text stays. The card waits and says that the content changed since | pass |
| 6 Undo (also part 1) | After a restart, the Undo buttons on the persona card and the settings card of row 1 | "old persona" and temperature 100 are back, both cards say so, and the values were still back after another restart | pass |
| 7 the switch | Schedule card from the chat | Off at first. Turning it on shows the warning. Saved by hand, the switch was still on after a restart | pass |

Not covered: Undo of a preset card, Studio History's Undo of row 1's character edit, module cards, a private character, restore from a backup, a stopped run, a full chat (`cardLeftUndo`), a very large character, editing a saved schedule in the card.
