# Windows rows #2679 (2026-12-27)

- **Build:** debug build of b75810256, sha256 `e5f00f1c863724aa568a18831a292253bfdec019a59a71f9a94b3fd976c18b5a`, identifier `io.github.yor42.schedfolders`. The profile did not exist before the first start. The build carried measurement patches: a script door, the answer to the native folder picker, and hidden RisuAI and Realm hosts.
- **Fakes:** a model and an MCP server on 127.0.0.1. Made-up folders `docs` (`plan.txt`) and `sessiononly` (`secret.txt` with a canary word).
- **Setup:** the script door made the assistant, the chats, the permissions and the schedules through the app's own functions, not through the screens. `docs`: remembered, changes always allowed, allowance of 2 new files. `sessiononly`: allowed until the app closes. "Keep running in the tray" was turned on through the app's own command.

| Row | What was done | Result |
|---|---|---|
| W1 | Schedule due at 23:21 with the window hidden in the tray (window state read before and after the run) | PASS. `plan.txt` was read and changed from "first line" to "second line", `made.txt` was made. Steps: read ran, edit ran via the grant, write ran via the allowance |
| W2 | Second schedule at the same minute asks for `secret.txt`, while `sessiononly` is allowed until the app closes | PASS. The step is `denied`, the model got "Not allowed in this scheduled run: folder_read", the canary never reached the fakes' log. The app showed the notice "some tool uses were blocked" with the reason that the assistant has no remembered access to this folder |
| W3 | Window opened with a click on the tray icon, chat opened from the list, real Undo button pressed | PASS. "2 of 2 files restored": `plan.txt` had its first text again, `made.txt` was gone |

**Also seen:** in the first attempt "Keep running in the tray" was off, so closing the window ended the app before the runs were due. After the restart both runs were caught up. The remembered access to `docs` still worked; the access to `sessiononly` had ended with the app and was refused.

**Not covered here:** the permission and schedule screens by hand, several folders in one run, a run that fails after changes (its notice and Undo dialog), an unreachable folder. Unit tests cover these.
