# Saved data, server files and permissions: 0.1.6 against 0.1.7

Refs #3153. Compared `85fd31b75` (0.1.6) with `25825dd87` (main, 2026-12-31) on the diff and the merged PRs. Ticket #3155 is added in section 5. The later merges up to `20d4249b5` are in section 7. An independent check read both sides (2026-12-31): no row was false, no lost data was found, and its corrections are in. Everything here is read from source and nothing was run; the update test has its own file. "Inferred" means that the old reader was not opened for that point. The page side was read by area, not file by file: of 459 changed files, those that store, read or parse data were read, and screens and request code were searched.

## 1. Result

- **No older version newly refuses the data.** The store format, its list of feature names (`KNOWN_REQ`), `.bin` and the `.rtb` manifest are unchanged. 0.1.6 opens data of 0.1.7. 0.1.3 to 0.1.5 still refuse a store that holds the shared form of kept replies (`chat-alt-shared`, since 0.1.6).
- **No path was found where the update loses data.**
- **The sync folder is visible for the first time** (section 5). Its format is fixed from this release on.

## 2. What changes for existing data after the update

| Data | 0.1.6 | 0.1.7 |
|---|---|---|
| `utilityToolRounds`, set by the user | limits Utility and Hybrid | also limits normal chats and scheduled runs. Not set is still 25 |
| A workspace file whose whole text is a picture as a `data:` address | text | shown and read as a picture; the bytes stay |
| Schedule limits above the old maximum, or 0 (only by a hand edit) | cut to the old range | used as they are; 0 means no limit |
| `attachedImageSize` | fixed 1024 | written as 1024 when missing |

## 3. New saved data

| Data | New | What older versions do with it |
|---|---|---|
| Schedules | repeat every few hours, or monthly | 0.1.4 to 0.1.6 keep the schedule and never run it. 0.1.3 has no schedules |
| Schedule state (`consent/schedule-state.json`) | permissions `appData` and `deletes`; `lateMinutes`; limits without a maximum, 0 for none | 0.1.4 to 0.1.6 ignore the permissions, and saving the schedule there drops them. **They read 0 as the smallest limit and a large value as their old maximum.** Reading does not change the file |
| Suggestion cards | more settings; an Undo record; a stamp on "delete" suggestions | 0.1.6 shows a waiting settings card with a new setting as unusable, and a decision there drops the suggestion. It keeps the Undo record without a button, and applies a delete card without the check for later changes that a schedule makes in 0.1.7 |
| Conversations | tool steps, a checklist and a summary from scheduled runs | the same shapes that 0.1.6 has |
| Workspaces | pictures as text, the text of PDFs, sizes above the old limits | 0.1.6 keeps them, shows a picture as text (inferred), and refuses some writes above its limits |
| Voice choice of an assistant (`consent/voice-profiles.json`) | style, own style text, speaking motion | 0.1.6 keeps them; a copy made there leaves them out |
| MCP servers | `http:` addresses with a name or in the 100.64/10 range | 0.1.6 keeps the entry and does not connect |
| Memory and custom models | recall sizes, wait for the query, threshold for an own embedding model, reasoning settings | kept and ignored (custom models: inferred) |
| Lore and `maxResponse` | no upper limit | stored as before. Not checked against every old reader |
| New `consent/` files | `tool-pauses`, `auto-approve`, `loose-tools`, `mcp-limits`, `workspace-limits`, `mcp-own-programs`, `runner-plugins` | not read. In no backup |
| `localStorage` | choices of one device (push, battery question, online voices, embedding on the phone and others) | not read. In no backup |

**What a restore clears:** in 0.1.7 it clears `auto-approve`, `tool-pauses`, `runner-plugins` and the push reminders of the server. `loose-tools`, `mcp-own-programs`, `mcp-limits` and `workspace-limits` stay. A restore made in an older version clears none of these files, so auto-approve choices and plugins allowed on the runner count again after a later update.

## 4. Node server (`server/node`)

The server files changed, so the release needs its own pin in `nodeLiveServer.test.ts` (PRECHECKS section 7).

| In the `save` folder | New | An older server |
|---|---|---|
| `__push.json` | **secret:** the push key of the server and the addresses of the devices. Plain text, mode 0600 | ignores it; push stops |
| `__push-reminders.json` (and `.kept-<hex>`) | text and time of waiting reminders, plain text | ignores it |
| `__mcp-own-programs.json` | names of the user's own programs | ignores it |
| `__mcp-programs.json` | also approvals of scheduled runs (`run:`) | 0.1.6 loads it and cannot revoke those rows. 0.1.3 to 0.1.5 ignore it |
| schedule outbox | record kinds `summary`, `checklist`, `cards` | 0.1.4 to 0.1.6 keep them unread; they count toward the 256 records and 64 MiB |
| `__schedule-pauses/` | an entry can hold suggestions | 0.1.6 reads it and drops the suggestions at the end; the reply stays |

- No new environment variable, volume or dependency. The Docker files are unchanged.
- The key of the schedule runner can now also read the outbox, and start approved programs of scheduled runs.
- **After the update:** restart the runner too, and reload every open tab. Push needs `https` (or `localhost`) and internet access of the server. In-app backups do not hold the push devices; a copy of the whole `save` folder does.

Two rare cases, without data loss:
1. Server back to 0.1.6 and then updated again: a reminder that was deleted in between can still be pushed, at most 24 hours late.
2. A tab of 0.1.6 that stayed open over the update and restores a backup does not clear the waiting push reminders and the plugin permissions of the server.

## 5. The sync folder is offered now (#3074, #3131)

Section 5 of the 0.1.6 comparison no longer holds: `offered.ts` is gone, and the row "Sync folder" is in release builds for desktop and Android. No released build has written a sync folder before.

- **Format check before the freeze** (independent review, source only): nothing must change. A later build can always make 0.1.7 stop by raising a version that 0.1.7 checks before anything else.
- **Closed before the freeze (#3155, PR #3156, MC-17690):** a root with an unknown name in `manifest.req` counts as written by a newer version, on the page and in Rust, so the sync stops before it asks, writes or deletes. Before, only the pull checked this, and "Keep mine" could replace a sync of a later version. What is written did not change.
- **Rules for later builds:** raise `rts` or `max` also for a new `omitted` kind, a new inlay record or a new bucket column; start a new synced side at version 2; put new things in a new top-level folder whose name does not start with `risutanium-sync`.
- `Agents/stages/410/DESIGN.md` described another pack header and other id inputs than the code writes. It is corrected with this release; where the two differ, the code is the reference.
- On the device: `.sync-folder.json`, `sync-base-<id>.json` with its `.table` and `-damaged-<n>` files, folders under `sync-stage/`, the IndexedDB database `risutanium-sync-marks`, `risutanium.sync.receipt` in `localStorage` and, on Android, a folder permission row with `use: "sync"`.
- **What taking over another device's data replaces** outside the main store: assets, inlay pictures, Iris history, Google search data, both memory vector stores, plugin storage, plugin `localStorage` and the records of tool calls. It does not touch plugin permissions, connection keys of the device or `consent/` files.

## 6. Platform permissions and outside connections

- **Android:** no permission, receiver, service or activity was added. The app can read the battery state and open its system page.
- **Desktop:** no capability file changed. A new command allows a program at run time, only when the user listed it.
- **npm and Rust packages:** unchanged up to `25825dd87`.
- **New connections, all off by default:** push services of the browser makers (from the Node server), the maker of an online system voice (Android), and huggingface.co for embedding models on phones.
- **Changed without a switch:**
  - Schedules that already exist also send remembered notes and matching past chats to the chosen AI provider where memory is on, and the checklist and notes about suggestion cards of the conversation. A long conversation is summarized with one more request.
  - Utility and Hybrid appear on every page of a Node server. 0.1.6 needed a paired schedule runner.
  - Android asks one question about the battery setting when reminders or schedules are in use.
  - A question that waits while the app is in the background posts a system notice.

## 7. Merges after `25825dd87`, up to the freeze (`20d4249b5`)

| PR | Saved data | Older versions |
|---|---|---|
| #3156 (#3155) | none; see section 5 | - |
| #3151 | none. A toggle that is not set is read as `0` or empty text; nothing is written. A stored empty value or the text `null` counts as not set | 0.1.6 reads the same data and shows such a toggle to prompts as `null` |
| #3158 | none; `ws` 8.23.4 carries the reply streams of the Node server | - |
| RapidCBS 0.3.2 to 0.3.4 (with #3159) | none; the engine reads prompts and stores nothing | - |
| override `onnxruntime-node>tar` to `^8.1.9` | none; used when packages are installed | - |
| #3159, #3157 | none; the version suffix is `up2026.12.244` | - |
