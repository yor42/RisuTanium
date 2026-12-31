# Release notes, RisuTanium 0.1.8, prepared 2027-01-01

Refs #3168. Source: the merges since 0.1.7 (`e1d9747aa..7a40471f6`), listed in [PRECHECKS.md](PRECHECKS.md) section 2. One independent reader compared every sentence with the code on 2027-01-01; both corrections are in. The maintainer approved the text on the same day (MC-17730).

The dispatch reads `release-notes-0.1.8.txt` in this folder, which holds this block and nothing else. Every item is a full sentence, so the text still reads when line breaks are flattened to spaces.

```text
RisuTanium 0.1.8 is a small bugfix update. The Android build is signed with the same key as before, so it installs over the earlier one. Please make a backup before you update, and use a full .rtb backup if you want to keep Utility and Hybrid conversations, assistants, their memory, schedules and workspaces, because a .bin backup leaves them out. If you come from 0.1.6 or older, please also read the notes of 0.1.7, which was a large update.

FIXED. On a self-hosted server with "Local network mode (experimental)" on, Stop now also ends the request to your local model server while a reply is being streamed. Before, the reply stopped in the app, but the model server went on writing it.

FIXED. The new Settings screen (preview) now also shows Remembered programs, the tool approvals and, where the app can start local programs, Own programs, under Advanced. Before, they were only on the normal Settings screen.

FIXED. After a reply that used a tool or showed its thoughts, the short previews on Home, in the chat list and in other places could show internal text of the tool call or the thoughts. They now show the reply itself. Bookmarks that already have such a name keep it, and you can rename them.

MISSING IN THE NOTES OF 0.1.7. On Android, the notification for a question that waits while you can't see the app comes only if "Reply notifications" is switched on in the app. You find it under Settings, Display & Audio, Others, or on the new Settings screen under Display & reading.

GOOD TO KNOW. If you run a self-hosted server, reload every open tab after updating it. 0.1.8 saves your data in the same form as 0.1.7, so 0.1.7 can still open it. RisuTanium 0.1.6 can open it too, but it does not run schedules with the repeat choices that came with 0.1.7, and it reads a limit of 0 as its lowest limit. Versions 0.1.3 to 0.1.5 can refuse the data, as before. The fix for Stop was tested with an imitation model server. If something fails, please report it.
```

## For the maintainer (not part of the dispatch input)

1. **Not proven until the draft exists:** "signed with the same key as before" (`PRECHECKS.md` section 5).
2. The fix for Stop was tried with the real server code and an imitation model server, but Stop was not yet clicked in the full app window. Row N1 does that before publishing.
3. The build writes the notes into `latest.json` and `latest-android.json`. Editing the draft body changes neither.
