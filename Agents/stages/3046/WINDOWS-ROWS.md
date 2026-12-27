# Windows rows #3046 (2026-12-28)

- **Build:** debug build of 4c687d7cd (the head the second review approved), sha256 `ee1982de47dde2f114f0868945a099325576590f3bfb01830559f684bb8f64d0`, identifier `io.github.yor42.schedpausewin`. The profile did not exist before the first start. The build carried measurement patches: a script door, the answer to the native folder picker, and hidden RisuAI and Realm hosts.
- **Fakes:** a model and an MCP server on 127.0.0.1. Made-up folder `docs` with `plan1.txt` to `plan8.txt`, each "first line". The model reads the file and then asks to change "first" to "second".
- **Setup:** the script door made the assistant, the chats, the remembered folder and the schedules ("Pause and ask me", 1 hour) through the app's own functions, not through the screens. A temporary Start menu entry carried the test ID, because Windows shows a toast only for an app it knows. The app ran in Korean; its texts are quoted here in English. Questions were answered with the app's real buttons, pressed by script.

| Row | What was done | Result |
|---|---|---|
| W1 | Schedule due at 07:29 with the window hidden in the tray | PASS. One Windows toast with "A scheduled run is waiting for your answer" and the schedule's name, no path. The file and the conversation were unchanged. The toast's link, started as Windows starts it on a click, brought the window to the front with the question open, and the toast was gone |
| W2 | "Decide later", a chat message in the same conversation, then the notice's Answer button and Allow once | PASS at the second try (see below). `plan2.txt` changed once. Message and reply came once, after the chat messages, with "Change made after you allowed it". The real Undo button restored the file |
| W3 | Deny | PASS. `plan3.txt` unchanged, message and reply came. The model asked for the same change again in the continued run and was refused without a second question |
| W4 | App ended with the question waiting, started again, Allow once | PASS. The question was still there, `plan4.txt` changed once, message and reply came once |
| W5 | A second question waiting at the same restart, its stored time shortened to the past while the app was closed | PASS. `plan5.txt` unchanged, the conversation has the message and the step "expired", no pop-up in the app |
| W6 | "Always" | PASS. `plan6.txt` changed. The assistant's folder settings show the saved approval for file changes. The next schedule changed `plan7.txt` without asking |

**The first try of W2** ended with "Not changed. The schedule ... or its ... model ... changed" and an unchanged file. That was the test's own doing: closing the first-run setup screen between the question and the answer set the profile's custom model name back, so the schedule's model had really changed. The refusal is the intended behaviour. With the setup screen closed beforehand the row passed.

**Also seen**
- While a message such as the one for a new profile is open, the staying notice waits behind it. The toast's click shows the question on top of it.
- Toasts of questions from before a restart stay in Windows' notification list, also after the question has expired. All notices except those of waiting chats do this today.
- No page error and no unhandled rejection in either run.

**Not covered here:** a mouse click on the toast itself, the schedule card by hand, two folders of the same name, a restore with a question waiting. Unit tests cover the last two.
