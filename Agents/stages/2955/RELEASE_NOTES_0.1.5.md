# Release notes, RisuTanium 0.1.5, prepared 2026-12-25

Refs #2955. Source: the merges since 0.1.4 (`5c72b686f..ef78691fc`, then #2963 and #2948). Two independent checks compared every sentence with the source; their corrections are in. The first found one wrong sentence, four misleading ones and three omissions, the second two misleading ones.

## 1. User notes

The dispatch reads `release-notes-0.1.5.txt` in this folder, which holds this block and nothing else (3151 bytes). Every item is a full sentence, so the text still reads when line breaks are flattened to spaces.

```text
RisuTanium 0.1.5 is a small update that fixes problems found in 0.1.4. The Android build is signed with the same key as before, so it installs over the earlier one. Please make a backup before you update, and use a .rtb backup if you want to keep Utility and Hybrid conversations, assistants, their memory, schedules and workspaces, because a .bin backup leaves them out.

PRIVACY OF BUG REPORTS. "Export settings for bug report" no longer includes your Utility conversations, workspace files, assistant memory, prompts or other text you wrote. Text fields now show at most whether they are filled, and lists only how many entries they have. If you shared a report made with 0.1.4 or earlier, check what it contains.

CHAT. If a chat is too large to open and crashes the app, the app now returns to Home instead of opening that chat again and again. Opening that chat again can still crash the app, but the app will not keep restarting. If 0.1.4 keeps restarting after you open a large chat, do not clear the app data. Install this update: it may crash once more and then opens on Home. On the classic chat screen, a card button that rewrites its message no longer sends the chat to its end.

IRIS. Old Iris histories that were copied into their own conversations now show the name of their character, so you can tell them apart. Histories that 0.1.4 already copied are named too.

ANDROID. Restoring a backup normally no longer takes over the phone's sound with a silent tone, which could stop music from other apps. In return, if you turn off the screen during a restore, it may not finish until you open the app again. If the app was closed before it finished, restore the same file again.

DESKTOP. The apps now use Tauri 2.13. It contains a fix for a Windows crash that was reported to Tauri for typing with an input method (IME) and for screen readers; we have not seen that crash ourselves. Files exported to Downloads on a desktop now have characters such as : and ? replaced with _, because Windows cannot store them in a file name. If an export on Windows gave you an empty file, export it again. Two exports whose names differ only in those characters now use the same file name, so the second replaces the first.

SELF-HOSTED SERVER. After updating the server, reload every open tab. When two open pages change the same Utility or Hybrid conversation, the page that saves second now asks whether to keep its version, the other one or both, instead of asking you to reload. If only the other page changed a workspace, this page now takes the change. If both pages changed workspaces, even different ones, it still asks you to reload.

GOOD TO KNOW. New in this version: on Linux .deb and .rpm installs, a character card can make the app play any audio or video file your user account can read. The AppImage is not affected. One change of 0.1.4 was missing from its notes: a note written in a card as {{// text}} now stays in the text, so it can be seen in the chat and is sent to the model. To hide such notes again, open Settings, Advanced Settings, and turn on "Use legacy CBS parser"; this also runs all other card macros the older way.
```

## 2. For the maintainer (not part of the dispatch input)

1. **Not proven until the draft exists:** "signed with the same key as before". The check is in `PRECHECKS.md` section 5.
2. **Not reproduced:** the Windows crash that Tauri 2.13 fixes. The notes say so.
3. **Not tried by hand:** the Linux app with the new Tauri version (CI builds it, nobody started it), a Korean input method on Windows, the server dialog on a production build (it was tried on the dev server), and a restore next to a real music player (#2943; the notes say "could stop music").
4. **Known limitation not named in the notes:** a scheduled reply's notification still says "Iris history" without the character (#2917).
5. **The build writes the notes into `latest.json` and `latest-android.json`.** Editing the draft body changes neither; a correction means replacing both files on the draft.

## 3. Merges in this release

| PR | What | In the notes |
|---|---|---|
| #2926 | Iris histories named after their character | yes |
| #2927 | back to Home after a chat runs the app out of memory | yes |
| #2929 | Tauri 2.13.1, safe desktop export names | yes |
| #2933 | classic chat screen keeps its place after a card button | yes |
| #2941 | two pages changed the same conversation: ask per conversation | yes |
| #2943 | silent restore tone only for the in-page copy | yes |
| #2952 | bug-report export without written text | yes |
| #2907 | shared folder sync, first half | no: nothing in the app uses it yet |
| #2915 | the older opt-in macro engine removed | no: 0.1.4 already used the new one |
| #2947 | server image built once, natively | no: the image contents do not change |
| #2948, #2963 | upstream record 2026.12.242 (version suffix), a test fix | no |
| #2902, #2916, #2921, #2931, #2932, #2937, #2946 | records, scripts, wiki | no |
