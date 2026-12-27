# Release notes, RisuTanium 0.1.6, prepared 2026-12-27

Refs #3041. Source: the merges since 0.1.5 (`038304591..160e51bcb`). Two independent checks compared every sentence with the source, and a third read every changed sentence. They found one false sentence and eleven misleading ones; all corrections are in. The maintainer approved this text on 2026-12-27 (MC-17020); any later change needs a new approval.

## 1. User notes

The dispatch reads `release-notes-0.1.6.txt` in this folder, which holds this block and nothing else (4028 bytes). Every item is a full sentence, so the text still reads when line breaks are flattened to spaces.

```text
RisuTanium 0.1.6 is a larger update with a change to how data is saved, so please read the next part first. The Android build is signed with the same key as before, so it installs over the earlier one. Please make a backup before you update, and use a .rtb backup if you want to keep Utility and Hybrid conversations, assistants, their memory, schedules and workspaces, because a .bin backup leaves them out.

OLDER VERSIONS CANNOT OPEN THE NEW DATA. After you update, a chat with long-term memory saves its alternative replies in a new, smaller form the next time they change. From then on, versions 0.1.3 to 0.1.5 cannot open your data, or a .rtb backup made from it. They ask for an update and change nothing.

REPLIES AND TOOLS. Claude now runs its tools when the reply is streamed or batched; before, such a reply simply ended. With Claude Batching on, each tool step is a new batch and can take a long time. Translation, summaries and other background tasks now work with Claude Batching on, and are sent unbatched at the normal price. If an OpenAI-style service or Claude reports an error in the middle of a streamed chat reply, the reply now counts as failed and keeps its text. If you press Stop after a tool has run, the text written so far stays.

CHAT. If a chat did not finish opening, the app now asks before it opens it again and offers to show it as plain text, where you can read, copy, edit and delete messages. On the classic chat screen, Back now closes an open menu, list or editor before it leaves the chat. If plugins reload while a message is being sent, it now ends instead of hanging. A reply already on its way still arrives; if you get an error, send it again.

UTILITY, HYBRID AND ASSISTANTS. With response streaming on and "Simplified tool usage" off, replies from OpenAI and Anthropic models used directly now appear while they are written, also in chats that offer tools. In Hybrid, many of these replies can also be read aloud while they are written; choose "As the reply is written" under "Read replies". The "Read aloud" button no longer reads the model's thoughts. Assistants can have emotion images for the side chat's novel view. When an assistant asks to read a character, you can now choose "Always allow". "Undo this reply" now leaves a file alone if it cannot restore it correctly, and warns you when older changes are no longer kept.

ANDROID. Reminders now show a notification when they are due, also when the app is closed, if you allow notifications. Android can deliver them some minutes late. Open the app once after the update, so that reminders you already set are included.

WINDOWS. While the app is running, reminders and other notices now appear as Windows notifications. If the tray icon is on, RisuTanium now stays in the tray when it starts at sign-in.

SELF-HOSTED SERVER. After updating the server, reload every open tab and restart a schedule runner that you start yourself. Fixed: in 0.1.4 and 0.1.5, scheduled runs on a server never sent the schedule's own message to the model. A schedule can now pause and ask you before a file change, and with most models it goes on after your answer. Schedules that already had a signed-in MCP server ticked now use it. When two open pages change the same data, the question which version to keep now waits until a running Utility, Hybrid or scheduled reply has finished, and changes to different workspace files are merged without a question. New speech server connections go through the RisuTanium server; for a saved one, change "Connect through" yourself. MCP servers that are programs can run on the server, but only if you start it with RISU_MCP_PROGRAMS=1; such a program can read your chats and saved keys. If you use Docker Compose, take the new version of your compose file.

GOOD TO KNOW. On pages of a self-hosted server, assistant voices no longer offer the browser's online voices; characters' Web Speech still offers them. The icon of a module is not part of a .risum file; export the module as CharX to keep it.
```

## 2. For the maintainer (not part of the dispatch input)

1. **Not proven until the draft exists:** "signed with the same key as before" (`PRECHECKS.md` section 5).
2. **Not tried with a real provider:** every sentence on Claude, OpenAI and broken-off replies. Section 8 of the pre-checks covers Claude.
3. **Not tried on a real system:** the start in the tray at a real Windows sign-in, Windows notifications in a release build, a real MCP sign-in in a scheduled run, and an MCP program downloaded with `npx`.
4. **The first paragraph after the greeting is required** (MC-16681, MC-16684).
5. **The build writes the notes into `latest.json` and `latest-android.json`.** Editing the draft body changes neither; a correction means replacing both files on the draft.

## 3. Merges in this release

| PR | What | In the notes |
|---|---|---|
| #3011, #3018 | alternative replies share their memory summaries | yes |
| #3010, #3027, #3036 | Claude: tools when streamed or batched, background tasks with batching, Stop keeps the text | yes |
| #3033 | broken-off OpenAI-style replies fail and keep their text | yes |
| #3017 | Hybrid streams with tools on OpenAI | yes |
| #2970, #3026 | open a chat as plain text, with the character's chats beside it | yes; the chat list is not named |
| #3004 | Back closes the open layer | yes; the phone-browser half is not named |
| #2972 | plugin reload ends waiting messages; stop a slow plugin | yes; the Stop button is not named (its warning is off by default) |
| #2994 | read a reply aloud while it is written; the button no longer reads thoughts | yes |
| #3009 | emotion images for assistants | yes |
| #3016 | always allow an assistant to read a character | yes |
| #2966, #3019, #3028 | folder Undo | yes; #3028 is not named |
| #2975 | Android reminders | yes |
| #3037 | Windows notifications, start in the tray, notices on server pages | yes; the server pages are not named |
| #3003, #3015, #3034 | scheduled runs pause, ask and go on; the schedule's message is sent | yes |
| #3014 | scheduled runs use MCP sign-ins | yes |
| #2971, #3031 | changes from two pages merge, and questions wait for a reply | yes |
| #3013 | speech servers through the server, installed voices only | yes |
| #3030 | MCP programs on the server | yes |
| #2991 | module icons | yes |
| #2954, #2967 | folders that stop answering no longer block the server or its schedules | no: a fault of rare setups |
| #3020 | Android: a notification for another chat opens that chat | no: small |
| #3025 | the apps ask before a voice without a name gets a new speech server | no: small |
| #3032 | Android save screen opens in the last used folder | no: small |
| #2950, #2989, #3008 | Studio: faster onboarding fields, removed questions, safer history | no: small |
| #2968, #2977 | arrow keys in the library grid, the Playground's own embedding key | no: small |
| #2953, #2993, #3023, #3029 | shared folder sync | no: no page of the app reaches it (`DATA-COMPARISON.md` section 5) |
| #2965, #2969, #2974, #2976, #2978 to #2982, #2987, #2988, #2997, #3002, #3007, #3035, #3038 | records, wiki, tests, tools | no |

## 4. Running tickets: what the notes would gain

Only if a ticket merges before the freeze.

| Worktree | Ticket | Possible addition |
|---|---|---|
| syncui | #2587 | none: development builds only |
| speakerown | #2924, #2580 | one line on reading aloud, after reading its PR |
| schedsteps | #2611, #2570 | one line on scheduled runs, after reading its PR |
| hybgoogle | #3001 | "OpenAI and Anthropic models used directly" gains Google |
| replyclick | #3040 | a click on a finished-reply notification opens its chat |
