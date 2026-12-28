# Part 3 of #2461 in the running desktop app

2026-12-29, Windows 11, debug build of `0efac2d4e` with a scratch probe that exposes page modules. Own app id and profile. Model on 127.0.0.1 was a fake, all data synthetic. `RisuTanium.exe` sha256 `34018d26ed77d3e576687f8b0c70b9ef929e18f55bedf2ec7b83bf0a14cb9531`.

Four schedules were created through the app's own command, with the switch and file changes on and "ask" as their policy. They fired at the same minute. Each suggested one change and then stopped to ask about a file. All four entries held their card, and nothing was changed. The app was then stopped and started again, so all characters were closed.

| Row | What was done | Seen | Result |
|---|---|---|---|
| 1 allow | After the restart, "allow once" in the app's own window. The run goes on, repeats its first suggestion and adds another | The second request named the earlier suggestion. Two cards, not three. Both applied once: the closed character's text and a persona | pass |
| 2 deny | "Deny" in the window. The run goes on with another suggestion | The file is unchanged. The setting from before and the persona note from after the question are applied | pass |
| 3 expired | The deadline was moved into the past in the test profile's file while the app was closed | No reply. The card waits, nothing is changed. In the chat, the line that says how the run ended stands above the card | pass |
| 4 switch off | The schedule was saved with the switch off while the question waited | The run ended without a reply. The card waits, nothing is changed | pass |
| 5 restart | Another restart after rows 1 to 4 | All card states and changed values are still there, no question is left, nothing was applied again | pass |
| 6 by hand | The kept card of row 3: "Open", then apply | "Open" loaded the character. The change was applied through the function behind the button, not by a press on it | pass |

In row 6, a press on "Apply" had no effect while the script had closed the character again. This part doesn't change the code of that button.

One start failed with "resource in use" because the script started the app right after killing it. The next start worked.

Not covered: a second and a third question in one run, an app closed while a run goes on, "Read app data" turned off during a pause, deletes and new characters, very large cards, a full chat.
