# Release notes, RisuTanium 0.1.4, prepared 2026-12-25

Refs #2912. Source: the 364 PRs merged since v0.1.3 (`e69ebe03e..af4068244`). The maintainer approved the full notes on 2026-12-25. Separate checkers compared the first draft and then the final text with the source. The second check changed four sentences after the approval: what a `.bin` leaves out, re-importing cards with a setup screen, where reminders are only listed, and one menu name.

## 1. User notes

The dispatch reads `release-notes-0.1.4.txt` in this folder, which holds this block and nothing else (5143 bytes). Every item is a full sentence, so the text still reads when line breaks are flattened to spaces.

```text
RisuTanium 0.1.4 is a large update. It brings assistants with their own memory, scheduled messages, character onboarding, and the macro engine that RisuAI now uses. The Android build is signed with the same key as before, so it installs over the earlier one. Please make a backup before you update. Use a .rtb backup from now on if you want to keep Utility and Hybrid conversations, assistants, their memory and schedules, because a .bin backup leaves them out.

CARDS AND CHAT. Card macros (CBS) now run on RapidCBS, the engine RisuAI uses, so cards behave as they do there. If a card looks wrong, open Settings, Advanced Settings, and turn on "Use legacy CBS parser". Regex scripts now fill in macros that another macro produced. Character onboarding works: a card can greet you with a form or its own setup screen, and you can edit it in the character panel and in Studio. If you imported a card with its own setup screen in 0.1.3, import it again, because 0.1.3 did not keep its full-screen layout or custom button. Buttons in a character's first message now update that message in the new chat screen, and tapping a card button in a long message no longer jumps the chat to the top. Characters that share the same text and scripts no longer show each other's variables. Lua triggers may run for 10 seconds before they are stopped, and the notice then has a Run again button. Card state kept in Lua is no longer lost after a few idle minutes in an open chat. A reply cut off by the length limit is now marked.

TWO CHANGES THAT FOLLOW RISUAI AND CAN SURPRISE YOU. Regex scripts that move text to the top or bottom now move only the first match. In a short chat with a large lorebook scan depth, fewer lorebook entries may become active.

ASSISTANTS. You can create assistants in a new manager, from scratch or from one of your characters, and use them in Utility and Hybrid chats. An assistant can have its own persona, icon, voice and memory notes. Memory is off until you turn it on. If you allow it, an assistant can read your app data and suggest changes as cards, and nothing changes until you tap Apply. If you use Iris, it is now a built-in assistant: open it from the Hybrid Home screen, or beside the chat in the new chat screen. Your old Iris histories are copied into their own conversations. If Iris was already on, it starts with "Read app data" off, so turn that on again if you want it to read your characters.

SCHEDULED MESSAGES. You can schedule a message in a Utility or Hybrid conversation to be sent once, daily, on weekdays or weekly, and get a reply. This is off by default, under Settings, Reminders and scheduled runs. On Android they also run while the app is closed and use your API keys, though some connections cannot run that way. The desktop app runs them only while it is open. Reminders are only listed in the Android and Windows apps for now and do not notify you there.

ANDROID. Utility and Hybrid replies keep running when you leave the app, with a notification that can stop them. Restoring a backup keeps going when you leave the app or turn the screen off; if your phone limits background activity, keep the app in front. Workspaces can use a folder on your phone. Assistant replies can be read aloud with the phone's own voices.

DESKTOP. You can give an assistant access to folders you choose, with approval cards. Changes made under one-time access cannot be undone; changes under session or remembered access can. Optional settings add a Quick Chat keyboard shortcut, a tray icon and start at sign-in. Closing the app right after an edit no longer loses that edit.

PLUGINS, MODELS AND BACKUPS. Model providers added by plugins now work in Utility and Hybrid, without tools. The slow-plugin warning is off by default; turn it on in Settings, Plugin with "Warn when a plugin is slow". Custom Gemini or Vertex routes and reverse proxies no longer receive your global Google key, so a custom route that relied on it needs its own connection now. Importing a .bin backup now clears this device's saved approvals and folder links and turns schedules off, so you will be asked again. Dependencies were updated for published security advisories.

SELF-HOSTED SERVER. After updating the server, reload every open tab. With its schedule runner paired, the server offers Utility, assistant workspaces with undo, and scheduled messages without an open browser. Without a paired runner, Iris is no longer available there; its old history is kept. ${NAME} secrets are now filled in on the server, and some features no longer accept them.

GOOD TO KNOW. The first start after the update may remove older saved embeddings above 512 MB; they are computed again when needed, which can use your embedding provider. With the legacy CBS parser on, a card whose text grows extremely large can run the app out of memory, and on Android the app may then keep restarting until you clear its data and restore a backup. On the classic chat screen, a card button that rewrites its own message still moves the chat to the end. After you edit onboarding in Studio, version 0.1.3 cannot show that character's Studio history.
```

## 2. For the maintainer (not part of the dispatch input)

1. **Not proven until the draft exists:** "signed with the same key as before". The check is in `PRECHECKS.md` section 5.
2. **Not tried on a device or PC by hand:** much of the assistant, desktop folder and self-hosted server text rests on automatic tests and source reading. The Note 9 rows on a debug build of `af4068244` covered card buttons, first send in a chat with many variables, two characters with the same text, Studio onboarding edits, and import, send and export (`Agents/Findings-2026-12-24-rcbs-default-engine-rows.md`, in PR #2902 until it merges).
3. **Known limitations named in the notes:** #2901 and #2904 (legacy parser out of memory), #2905 (classic chat screen moves to the end), #2786 (Iris on a server without a runner), reminders that are only listed on Android and Windows.
4. **Known limitation not named in the notes:** #2910 (typing lag in Studio with 30 onboarding questions).
5. **The build writes the notes into `latest.json` and `latest-android.json`.** Editing the draft body changes neither; a correction means replacing both files on the draft.
