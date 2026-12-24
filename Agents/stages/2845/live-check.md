# #2845 PC live check, 2026-12-24

Build: working tree of `claude/luacap` on origin/main `cc5e346d6`, Vite dev server with the app's Node server (scratch data folder, throwaway password, first-run screens open). Headless Chrome, 412 x 846, Korean UI, network closed except loopback. The script was called through `runScripted` with a synthetic character "Alice": `onInput` is `while true do end`, `onOutput` counts its calls in a Lua global. Real clock, no mocks.

| Step | Observation |
|---|---|
| `onOutput` | returns 1 |
| `onInput` (endless) | stopped after 10,014 ms, no result, no stop flag |
| Notice | names Alice, "5 minutes" line, "Run again" button and close, all visible |
| Both handlers while off | skipped in 0 ms |
| 9 s later | notice still shown |
| "Run again" pressed | the toast changes to the text that the script runs when next needed |
| `onOutput` | returns 2: the engine that was not stopped kept its global |
| `onInput` again | stopped after 10,007 ms; a new notice with the "10 minutes" line |
| 21 s later | the notice is gone |

Not covered here: the timed retry after a real 5-minute wait (unit tests on a fake clock cover it), and a phone.

The first attempt used the dev server without the Node server. The app refuses to run from a plain web host, and that dialog covered the notice; the script results were the same.
