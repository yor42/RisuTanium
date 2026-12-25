# #2949 rulings (ticket session deadfolders, 2026-12-25)

MC block: 16530 to 16539. MC-16500 below is a verbatim copy from the #2600 session (`Agents/mc/pauseb1.md`), which keeps its own copy.

### MC-16500 — dead folders that stop the whole server are fixed in the same release as the scheduler's time limit, 2026-12-25

Kind: product ruling

- Question: the folders of four assistants that stop answering at once can stop the whole Node server (0.1.4 has this fault); after #2940 schedules can cause it too.
- Ruling: "Fix it in the same release": "I file a separate issue for the server and ask lane A to schedule it, so that #2940 is not released without it."
- Filed as #2949.
- Rejected: fixing it later; holding #2940 for it; no issue.

Source of the entries below: maintainer answers through AskUserQuestion in the deadfolders session, 2026-12-25, before Gate 1. Quoted text is the option the maintainer picked.

### MC-16530 — #2949: the Node server gets 8 worker threads unless the operator sets their own number, 2026-12-25

Kind: product ruling

- Question: with folders limited to 2 of 4 threads, two dead folders plus two hanging name lookups still stop signed-in requests until a lookup gives up. One line at the start of `server.cjs` raises the threads to 8.
- Ruling: "Include in this PR": "The server then always keeps at least 2 threads free. #2600 is also changing server.cjs, so I agree the exact line with lane A first."
- Stated with the question: it works on Windows; the PR's CI has to prove it on Linux.
- Rejected: a follow-up; leaving the gap as a known limitation.

### MC-16531 — #2949: two hung folder calls refuse the folder work of all assistants until one returns, 2026-12-25

Kind: product ruling

- Ruling: "Two": "Simplest, and leaves the most threads for the rest of the server. All folders normally sit on one drive, so if two hang, the others usually hang too."
- Accepted with it (named in the question): healthy folders are refused too, and an assistant deleted meanwhile is removed but its files stay on the server, without a message.
- Rejected: three.

### MC-16532 — #2949: the texts that call a folder that does not answer missing are corrected in this PR, 2026-12-25

Kind: product ruling

- Question: a refused folder reaches the assistant as "this workspace's folder can't be found on this computer", a schedule report as "the workspace folder can't be found" and Undo as "The folder can't be found. Choose it again.", while the files are intact.
- Ruling: "Include in this PR": "Changes page code and 8 languages here. Touches files next to #2940 and #2600, so this PR gets larger and must be coordinated with them."
- The new wording is asked separately.
- Rejected: a follow-up issue (the recommended option); keeping the texts.

### MC-16533 — #2949: three server log lines name a folder that does not answer, 2026-12-25

Kind: product ruling

- Ruling: "All three lines": "The operator sees which folder hangs, when it recovers, and when all folders are affected. Only the workspace id is named, no file names."
  1. `[Workspace] A file call in workspace <id> has not answered for 15 s; further work there is refused until it does.`
  2. `[Workspace] Workspace <id> answered again.`
  3. `[Workspace] Folder work is refused for every workspace until a file call returns.`
- Rejected: only lines 1 and 2; no lines.

### MC-16534 — #2949: one text for a missing and a not answering folder where the reason is saved, 2026-12-25

Kind: product ruling

- Question: the schedule report, the step list and the approval log choose their text by a saved reason that covers both cases.
- Ruling: "One text for both": "Schedule report: "the workspace folder isn't available". Step list and approval log: "folder unavailable". True in both cases, on every platform, and saved data does not change. These three places no longer say that a deleted folder is gone."
- Rejected: separate texts, which need a new saved reason that a page still open on 0.1.4 cannot read.

### MC-16535 — #2949: Undo and the assistant get their own text for a folder that can't be opened right now, 2026-12-25

Kind: product ruling

- Ruling: "Use both texts". A folder that is really gone keeps its text. Otherwise:
  - Undo: `The folder can't be opened right now. Try again later.`
  - To the assistant: `Tool <name> was not run: this workspace's folder can't be opened right now.`
- Rejected: "isn't answering", which is wrong for a disk error or a refused request.

### MC-16536 — #2949: a scheduled run whose folder can't be opened at its start reports it, 2026-12-25

Kind: product ruling

- Question: such a run goes on without its folder tools and no report mentions it (also before this ticket).
- Ruling: "Include in this PR": "The run's report would say that the workspace folder isn't available. Adds a change to the schedule runner, which #2600 is also working on."
- Rejected: a follow-up issue (the recommended option); staying silent.

### MC-16537 — #2949: a scheduled run that cannot find out whether its assistant has a folder reports it, 2026-12-25

Kind: product ruling

- Question: when the server does not answer that question either, the run goes on without folder tools and says nothing. The page cannot tell whether the assistant has a folder.
- Ruling: "Yes, report it": "A run that lost its folder this way is not missed. In rare cases a line also appears for an assistant that has no folder, but only if the schedule may use files and that read failed."
- Rejected: staying silent.

### MC-16538 — #2949: a scheduled run also reports a workspace location the server could not use at its start, 2026-12-25

Kind: product ruling

- Question: a server whose workspace location is unusable when it starts offers no folders until it is restarted, and schedules say nothing.
- Ruling: "Include in this PR" (the option named a further change in server.cjs as its cost).
- Rejected: a follow-up issue (the recommended option); staying silent.

### MC-16539 — #2949: the assistant hears "can't be opened right now" for a folder whose access was removed, 2026-12-25

Kind: product ruling

- Question: on Android a person can take away the app's access to a folder. The files are intact, but the assistant is told that the folder can't be found on this computer.
- Ruling: "Use the new text": "This is true, because the files still exist. Needs a small extra change so that a call that loses access while it runs says the same."
- Undo keeps its own text for removed access.
- Rejected: keeping the text.
