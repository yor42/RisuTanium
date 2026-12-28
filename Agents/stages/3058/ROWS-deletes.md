# L50, deleting files: rows in the running apps

2026-12-29, Windows 11, code of `441b3e87b`. Model: a fake on 127.0.0.1 that asks for fixed `folder_delete` calls. All files and data are made up. Schedules were created through the app's own command with `onException: deny` and ran at their time.

- **Desktop:** a debug build with its own app id and profile and a scratch probe that exposes page modules; the profile is deleted. `RisuTanium.exe` sha256 `cad9b0cd45951c4e6d3caee035f9aec09f18350c3be82258246ddbe0959e115a`.
- **Server:** `server/node/server.cjs` with an empty data folder, the Vite dev server in front of it, and one headless Chrome with two separate contexts: the user's page and a paired runner page. The pages requested nothing outside 127.0.0.1.

| Row | Desktop | Server |
|---|---|---|
| Switch on, small file | Deleted, step marked as automatic | Same |
| Switch on, file of 6 MB | Deleted, Undo list says "no copy" | Same |
| Switch on, a folder | "No file with exactly that name"; folder stays | "Not allowed in this scheduled run"; folder stays |
| Undo of the small file | Content is back | Content is back, also for a whole reply |
| Undo of the 6 MB file | Can't be restored, as the warning says | Same |
| `AGENTS.md` and `.env`, switch on | Both refused, both stay; a normal file in the same run is deleted | Same |
| Switch turned off by a save during a run | First delete ran, the next one was refused, its file stays | Same |
| Switch off | `folder_delete` isn't offered, a call for it finds no tool, file stays | Same |
| Folder without the right "Delete", switch on | `folder_delete` isn't offered, file stays | Not applicable |
| Real card | Prefilled as on; warning, Undo line and 5 MB line shown; the line about the missing right only for that folder | Off until ticked; "Files are never deleted." disappears; saved and still on when opened again |

The approval log has an entry for every delete and every refused call that reached the gate, on both. On the desktop it also shows the Undo.

The first server try of "turned off during a run" didn't count: the script's own save failed, so the switch stayed on and the second file was deleted. The repeat with a working save is the row above.

On the desktop, skipping the welcome setup after the runs changed the default model, so the older schedules asked for a new confirmation. That is the existing rule. The card row used new schedules.

Not covered: "Pause and ask me", a sub-task, a restore, the Undo buttons (Undo was called through the app's own functions), a real provider, a phone.
