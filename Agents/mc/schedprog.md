# Local programs in desktop schedules (#3047): rulings (ticket session schedprog, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28, a round of two questions before the plan (MC-17330, 17331) and a round of three after it (MC-17332 to 17334, from `Agents/stages/3047/GRILL.md`). MC block 17330 to 17339; 17335 to 17339 are unused so far. They fill in what MC-17054 left open.

### MC-17330 — #3047: a program started by a desktop schedule gets the same environment as in chats, 2026-12-28

Kind: product ruling

- Question: which environment variables such a program receives; it stated that they sometimes include keys such as OPENAI_API_KEY.
- Ruling ("Same as in chats", recommended option): "The program gets everything the app itself has, plus what you entered for the server." The option stated that any key or proxy password stored as a Windows variable is visible to the program, and that the card's warning says so.
- Not chosen: basics only, as on a Node server (MC-16896, which stays for Node servers); basics with a switch on the card.

### MC-17331 — #3047: the file warning on the card also counts local programs, 2026-12-28

Kind: product ruling

- Ruling ("Yes, warn there too", recommended option): "With File operations on, the warning also appears when only a local program is ticked, and its text names programs. It is only a warning and blocks nothing." It extends the warning of MC-17053.
- Not chosen: online servers only.

### MC-17332 — #3047: the full warning for local programs on the schedule's card, 2026-12-28

Kind: product ruling

- Ruling ("Full text", recommended option), shown once "Local programs" is on: "A ticked program starts at each run, while nobody is present, and the run can use all its tools without asking you. Hidden instructions in a message, a web page or a program's reply can make the run misuse them. The program has all your rights on this PC: it can read, change and delete your files and use the internet. Folder access and Undo in this app don't apply to it. It gets this app's environment variables, which may hold API keys or passwords. Programs started with npx, uvx or docker may download a newer version."
- Not chosen: a short text without Undo, the folder rules and newer versions.

### MC-17333 — #3047: a call to a local program in a scheduled run has no time limit of its own, 2026-12-28

Kind: product ruling

- Question: it stated that an online server is dropped after 2 minutes and the model can still reply.
- Ruling ("No own limit", recommended option): "As in chats. Long jobs such as builds work. If a program hangs, the run waits until its minutes are over (5 by default) and then ends without a reply, with a notice. Stop also ends it."
- Not chosen: 2 minutes, like servers.

### MC-17334 — #3047: the server report of a scheduled run is headed "MCP servers", 2026-12-28

Kind: product ruling

- Ruling ("MCP servers", recommended option): "One heading that fits both kinds. Older replies show the new heading as well." It replaces the heading "External services" of MC-16198 on the reports only; the switch on the card keeps its name.
- Not chosen: keeping "External services".
