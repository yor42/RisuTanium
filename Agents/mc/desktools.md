# #2603 rulings (ticket session desktools, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27. Ticket #2603 (desktop app as a host for scheduled runs that use tools; sizing, no application code). MC block 17050..17059. Quoted text is the option the maintainer picked.

### MC-17050 — #2603: the desktop host for scheduled runs that use tools is sized now, 2026-12-27

Kind: product ruling

- Question (asked by lane A): should the desktop app itself run scheduled tasks that use tools while nobody is there?
- Ruling (as staged by lane A): "Yes, size it now": a session works out the design and the security questions and brings them to the maintainer before anything is built.
- Effect: no build is approved by this entry.

MC-17051 to MC-17057 answer the questions of `Agents/stages/2603/SIZING.md`, asked after its security part was reviewed.

### MC-17051 — #2603: the desktop app runs schedules that use tools and ticked online servers, 2026-12-27

Kind: product ruling

- Question: whether the desktop app itself runs schedules that use tools. It stated that every tool of a ticked server then runs without asking, also one that sends or deletes, as on a Node server.
- Ruling ("Build it", recommended option): "Schedules with tools run while the app is open or in the tray, with the permission rules of the Node server. The reply shows what each server was used for and what was refused."
- Not chosen: later; not building it.

### MC-17052 — #2603: such a run may start while the window is hidden in the tray, 2026-12-27

Kind: product ruling

- Ruling ("Yes, also in the tray", recommended option): "The run happens at its time while nobody is watching. The result and anything refused wait for you in the conversation."
- Effect: settles, for runs with tools, what MC-14723 left open. The question stated that schedules without tools already run in the tray on Windows.
- Not chosen: only with the window open.

### MC-17053 — #2603, #2679: desktop schedules may use the assistant's granted folders, with a warning, 2026-12-27

Kind: product ruling

- Question: it stated that these are the user's real folders, that hidden instructions could make the model read private files there and pass them to a ticked server or change files, that files are never deleted, and that Undo covers only the newest 50 changes of all folders and chats together.
- Ruling ("Build it, with a warning", recommended option): "Off by default for each schedule. The card warns when files are on together with an online server or web search." It comes after the first stage.
- Effect: builds the scheduled half of what MC-14949 deferred, on the desktop. Sub-tasks stay in #2679.
- Not chosen: read only; later; never.

### MC-17054 — #2603: a desktop schedule may start local MCP programs that are ticked on its card, off by default, 2026-12-27

Kind: product ruling

- Question: it stated that such a program can do everything the user can do on the PC, that the app's folder rules and Undo do not apply to it, and that Node servers do not allow this in schedules.
- Ruling ("Build it, off by default", over the recommended "Not now, build later"): "You tick a program on the schedule's card, which shows the exact command. That tick is the permission for this schedule." It comes after the first stage.
- Effect: the separate opt-in for execution of MC-14241, for desktop schedules. A program that is not ticked is left out and reported (MC-16192). Node schedules are unchanged.
- Not chosen: later; never.

### MC-17055 — #2603: desktop schedules can pause and ask, as a third stage after files, 2026-12-27

Kind: product ruling

- Ruling ("Build it as a third stage", over the recommended "Not now, build later"): "The run waits for your answer, with a Windows notification, and then goes on. The largest part: about 750 to 1400 lines and a new saved file. It comes after files."
- Not chosen: later; never.

### MC-17056 — #2603, #2679: only permanently allowed folders count in a desktop schedule, 2026-12-27

Kind: product ruling

- Ruling ("Permanent folders only", recommended option): "Only folders you allowed permanently, with everything saved for them, including the allowance for new files. A folder allowed until the app closes stays a chat matter."
- Not chosen: the same as in chats; permanent folders without the allowance for new files.

### MC-17057 — #2603: three stage issues are filed, 2026-12-27

Kind: product ruling

- Ruling ("Yes, file them", recommended option): one new issue each for tools and online servers, local programs, and pause and ask; files go into #2679. It is one more than the limit of MC-2745. Filed as #3045, #3047 and #3046.
- Not chosen: only the first two.
