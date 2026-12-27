# Saved data, server files and permissions: 0.1.5 against 0.1.6

Refs #3041. Compared `038304591` (0.1.5) with `160e51bcb` (main on 2026-12-27) on the diff and the merged PRs. "Ran" means that a ticket ran the released code; everything else is read from source. An independent check compared both sides (2026-12-27; it did not read the request, UI and speech playback changes in full): it found no path where data is lost, and its corrections are in.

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
- The real-app check is `ROWS-REROLL.md` (session of worktree rel016rows).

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

## 5. The sync folder is not reachable (#2587)

Holds for `160e51bcb`; repeat it on the release commit, because #3039 may merge first.

1. **No caller.** The imports of all 2,568 non-test source files were resolved. No such file outside `src/ts/drive/sync` imports a file in it, and no such file names a native `sync_folder_*` command.
2. **The one entry is for development builds.** `devSyncSandbox.ts` is loaded only by hand in a development session and refuses to install unless `import.meta.env.DEV` is set. Two tests guard this (`syncPull.test.ts`, S4b-DEVENTRY: 2 passed).
3. **One text, not reachable.** `folderRefusedSyncFolder` (also in 0.1.5) shows only when a sync folder is bound, and only the uncalled commands can bind one.
4. **What is in the build:** the native commands are compiled in and registered, but no page of the app calls them. Plugins run in a sandboxed frame without access to them. Someone who types native calls into the developer tools can reach them, as in 0.1.5.

Still to do on a production build: search the built page scripts for `sync_folder_` and expect no match (PRECHECKS section 5).
