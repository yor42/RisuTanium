# Saved data, server files and permissions: 0.1.5 against 0.1.6

Refs #3041. Compared `038304591` (0.1.5) with `160e51bcb` on the diff and the merged PRs, then the merges up to the freeze commit `79674e57a` (2026-12-27); those change no saved format. "Ran" means that a ticket ran the released code; everything else is read from source. An independent check compared both sides (2026-12-27; it did not read the request, UI and speech playback changes in full): it found no path where data is lost, and its corrections are in.

## 1. One change that older versions refuse

**Alternative replies with long-term memory (#3011, #3018, MC-16680 to MC-16686).** Each memory summary is stored once per chat instead of once per kept reply. A store that holds this form carries the new feature name `chat-alt-shared` in `req`.

| Version | What it does with a converted store or `.rtb` |
|---|---|
| 0.1.5 | refuses it and changes no byte (its own code ran against converted data, #3018) |
| 0.1.3, 0.1.4 | the same by source: `chat-alt-shared` is not in their list of known names. Not run |
| 0.1.6 with older data | reads it in place; a chat converts when its kept replies change, normally at the next reroll, swipe or branch |

- `.bin` is unchanged, so a `.bin` made by 0.1.6 is the way back, with losses that the app names before the export, among them: kept replies the chat did not continue from, Utility and Hybrid conversations, assistants and their memory, workspaces, task presets, schedules and reminders, custom slash commands, MCP servers, the skill library, Iris conversations and theme packs. A kept reply that was continued becomes an extra chat.
- Other ways to the new form: copying such a chat, deleting messages that re-attaches kept replies, keeping this page's version after a conflict between two pages, and an import.
- On a Node server the refusal also meets a tab that still runs 0.1.5 after the server was updated.
- The real-app check passed on a Node server, Windows and a Note 9 with synthetic data (`ROWS-REROLL.md`). 0.1.5 refused the converted data and changed no data file. Not tried: images, and restoring a `.rtb` of 0.1.6 in 0.1.5.
- **Size:** the current data shrank to less than a quarter, but the whole save folder grew at first (Node 19.8 to 26.7 MB, Windows 20.2 to 23.0 MB, phone 20.3 to 32.1 MB), because up to 20 earlier states are kept as restore points and some still hold the old form.

## 2. Other saved data

No other change makes an older version refuse the data.

| Data | New in 0.1.6 | What 0.1.3 to 0.1.5 do with it |
|---|---|---|
| Schedules | `onException: "pause"` and `pauseHours` (#3015) | 0.1.4 and 0.1.5 run it as "Skip it and report"; saving an edit there sets that choice |
| Schedule state | a run that broke off is stored as failed (#3033) | an older build can show it as done. New reasons (`paused`, `not delivered`) show the general text |
| Assistants | optional `emotionMethod` (#3009) | 0.1.4 and 0.1.5 keep it; their Duplicate leaves it out |
| `consent/voice-profiles.json` | level `streaming` (#2994), `route: "server"` on a speech connection (#3013) | 0.1.4 and 0.1.5 keep both. They read after the reply, and call the speech server from the browser (route: ran) |
| `consent/appdata-read-grants.json` | new file (#3016) | not read. A restore made by them does not clear it, so its entries count again after an update |
| Folder Undo history | longer entry ids (#2966), more entries and copies (#3028) | read it and trim it to their own limits. Only Undo history is lost (ids: ran on 0.1.3 and 0.1.4). As before, 0.1.3 offers no Undo where an assistant's folder grant owns an entry |
| Saved Utility and Hybrid conversations | a turn from a paused run: steps with an outcome, optional `reason` and `noReply`, sometimes no text (#3015, #3034) | 0.1.4 and 0.1.5 open and keep it. A run without a reply shows as an empty message |
| Studio History | same format, smaller steps (#2989, #3008) | 0.1.4 and 0.1.5 read it (ran). 0.1.3 already could not read a history with onboarding edits |
| Android `noBackupFilesDir/remind/state-v1.json` | new file (#2975), with set-aside copies `state-v1.json.kept-<n>` and the `SharedPreferences` file `reminders` | not read |
| Browser or web view `localStorage` | `risutanium.chat.opening` (#2970), the browser's own voice (#3013), `risu-pause-notified` (#3015) | not read. In no backup |
| Record of the sync folder on this PC | optional `name`, this PC's name (#3039). Only a set-up of the sync folder writes it, which no release build offers (section 5) | a folder entry may hold members they do not know |
| Module icon | shown and editable; the field existed (#2991). A `.risum` file no longer carries its path | unchanged |

## 3. Node server (`server/node`)

`server.cjs`, `scheduleOutbox.cjs`, `workspaceFs.cjs` and `readme.md` changed; `mcpPrograms.cjs`, `mcpProgramLaunch.cjs`, `mcpTokens.cjs` and `schedulePauses.cjs` are new. The release therefore needs its own pin in `nodeLiveServer.test.ts` (PRECHECKS section 7).

| In the `save` folder | New | An older server |
|---|---|---|
| `__schedule-pauses/` (#3003, #3034) | waiting questions, with the file content to be written in plain text until the question ends | ignores the folder |
| schedule outbox | records that need `paused-call` or `paused-run` | keeps them and does not import them |
| `__mcp-tokens.json` (#3014) | newest refresh token of each MCP sign-in, plain text | ignores it. After a rollback a new sign-in can be needed |
| `__mcp-programs.json` (#3030) | remembered answers for programs | ignores it |

A damaged token or program file is renamed to `<name>.unreadable`; the token copy can hold tokens.

- New settings: `RISU_MCP_PROGRAMS` (off unless `1`). `UV_THREADPOOL_SIZE` is set to 8 when it is not set (#2967).
- `docker-compose.runner.yml` has a new volume, `risutanium-npm-cache`. Both compose files pass `RISU_MCP_PROGRAMS`.
- An older page on the new server: reload is needed, as in every release.

## 4. Platform permissions

- **Android:** no new permission. One new receiver, `RemindAlarmReceiver`, not exported (#2975). No exact alarm.
- **Windows:** the app allows notifications for its own page without a question (MC-16820).
- **Tauri:** no capability or permission file changed. Two crates became direct dependencies at the versions already in the lock file (`webview2-com`, `windows`).
- **npm packages:** `pnpm-lock.yaml` and the package list are unchanged.

## 5. The sync folder is not offered (#2587)

Since #3039 the app has pages for the sync folder. Checked on `79674e57a`, merged into this branch.

1. **One switch.** `syncFolderOffered()` (`src/ts/syncFolder/offered.ts`) is `import.meta.env.DEV`, which is false in every production build. It decides the section, the row and the search entry of the Data page (`dataShellSettingsData.ts`).
2. **One way in.** Only that row loads the code that starts a Sync. `src/ts/syncFolder/tests/callers.test.ts` checks the imports of all source files for this and that no other file names a `sync_folder_` command.
3. **Production build:** `vite build` as the release makes it, from `3e1509bd8` (application code as on main `79674e57a`, version 0.1.6). In the built scripts the switch is `return!1`. Served by the Node server and opened in Chrome with the new Settings screen on: Backup & Files has no "Sync folder" section, and a search for "sync folder" lists no such entry. Control: with only that switch turned to true in a copy of the same build, both appeared. Not run in the desktop or Android app; both pack the same scripts.
4. **The other entry is for development builds.** `devSyncSandbox.ts` refuses to install unless `import.meta.env.DEV` is set (`syncPull.test.ts`, S4b-DEVENTRY).
5. **What is in the build:** the native commands and the page code of the sync folder are packed, but nothing on screen starts them. Plugins run in a sandboxed frame without access to them. Someone who types native calls into the developer tools can reach them, as the older commands could in 0.1.5; 0.1.6 adds six, among them the folder clean-up.
6. **Shared code that #3039 touched:** writes of plugins to their own storage pass a gate that only taking over another PC's data closes, so it stays open in a release build.
