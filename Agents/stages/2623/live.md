# #2623 live check in a browser (ticket session, 2026-12-26)

Commit eaea20e03, Windows 11, own Chrome, the project's dev server page in front of the real `server/node/server.cjs`, synthetic program and profile. `RISU_MCP_PROGRAMS_GONE_MS=40000`. The library, the consent question and "Remembered programs" are the real components; the library and the list were mounted alone, not opened through the menus.

| Row | Result |
|---|---|
| Setting on: library shows the program row and the Filesystem starter with the host wording, no "Desktop app only", no setting line | pass |
| The same at 360 px: no sideways scroll | pass |
| A module's program: the question names the module, the command, each argument and the value, the server's rights, and when "This session" ends | pass |
| Remember starts it, and a tool answers from a real process | pass |
| Page reload: no question, the same process is joined | pass |
| "Remembered programs" names the module and says the list is kept on the host | pass |
| Page closed: the program and its child ended after 39 s (limit 40 s) | pass |
| Setting unset: one line names it, programs hidden | pass |
| Setting unset, module: no question, the error names the module and the setting | pass |
| The server log holds no argument and no value | pass |

Earlier runs of the script stopped on its own faults: an open first-run notice, a missed login click, the unanswered tool permission, and a "gone" limit of 8 s below the 30 s beat of an idle page. None was a fault of the app. The last run left no process. One of the failed runs had left the program's detached child (pid 34268), because the script ended its server with a hard kill; Gate 2 found it and the ticket session stopped it.

Not looked at: a phone browser, the editor, the sheet and the workspace section (component tests only), a program of a Utility workspace in the browser (live vitest L1 only), Decline and Once in the browser (tests only).
