# Windows rows #3047 (2026-12-28)

- **Build:** debug build of 1dac070f8, sha256 `c34125994e2960db7cff77aa7c39857481556bf2c4105f24a0f8f12002e34a85`, identifier `io.github.yor42.schedprogwin`. The profile did not exist before the first start. The build carried measurement patches: a script door, the answer to the native folder picker, and hidden RisuAI and Realm hosts. The later commits change a test and records only.
- **Fakes:** a model on 127.0.0.1 and a made-up MCP program (Node script) that can answer, hang in a call, never read its input, or stop reading after its listing. The npx package came from a local folder, with npx offline.
- **Setup:** the script door made the servers, the assistant, the chats and the schedules through the app's own functions. The card of W7 was opened in Settings, unticked and saved with its real controls, pressed by script. A sampler listed the programs' processes about every 0.7 s. "Window" times are the longest pause of a 100 ms page timer and the answer time of a native call.

| Row | What was done | Result |
|---|---|---|
| W1 | npx program, schedule due at 11:09 with the window hidden in the tray, and again alone | PASS. In the tray run the npx server was left out as `no-tools`, because its tool had the name of the other server's. Alone it was used; its tree (cmd, node, cmd, node) was gone after the reply |
| W2 | Stop during a call that never answers | PASS. Program gone within 2 s |
| W3 | Limit of 1 minute, a program that never reads, over during its start | PASS. Program gone at the minute, the run ended without a reply |
| W4 | Tray's Quit during a run, npx tree open | PASS. Tree gone at the next sample |
| W5 | A full path to `node.exe` that is not in "Own programs", then added | PASS. `program-not-listed`, no start, the run went on; used in the next run |
| W6 | Arguments changed after the tick | PASS. `changed`, no start |
| W7 | Untick and save on the card between two calls | PASS with a daily schedule. The second call was refused, the program ended, the report says `turned-off` |
| W8 | The first step of a restore (`disarmSchedulesForRestore`) during a run, npx tree open | PASS. Tree gone within a second, all stored permissions empty |
| W9 | Program used, pause at a file change, "Allow once", go on | PASS. No program while the question waited, a new one afterwards, the file changed once |
| W10 | A chat's start (the same function, no run options) open while a run ended | PASS. It stayed and still answered |
| W11 | App killed during a run (diagnostic) | The npx tree ended by itself, because its input closed. The next start named the server and tool |
| W12 | A program that never reads its input, 120 s, in a run and through the chat's start function | PASS. Longest window pause 114 ms, native calls 8 ms or less, over the whole time. In the run it was killed at 120 s as `timed-out` and the other server worked. The chat start failed after 121 s |
| W13 | A program that stops reading after its listing, then a call of 20 KB | PASS. The call was never written, the window stayed usable (112 ms), Stop ended the program |

**Seen on the way**
- A one-time schedule can't be saved from its card once its time has passed, so a tick can't be removed there during its run. Stop works. This holds for online servers too and is not new.
- A program started by the module path of a chat is not killed when its start fails; it stays until the app closes. That is today's behaviour and is kept by a test.
- Closing the window quits the app unless the tray option is on, as before.
- No page error and no unhandled rejection in any run.
- The card was looked at once in a photo of the window (Korean): full commands, nothing cut off.

**Not covered here:** a whole restore from a file, the chat rows through a real workspace or module and its question, uvx and docker, macOS and Linux.
