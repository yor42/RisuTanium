# Windows rows, #2806

Run on 2026-12-28, Windows 11, two test profiles A and B with made-up data and a plain local folder. No sync app, no power cut, no real profile.

- **Page:** this branch at `7c295c672`, served from the worktree. The later commit `9b4cf6f6d` changes only tests and one comment.
- **Program:** a debug build of `ecaad367d` with an identifier of its own. In `src-tauri/src/sync_folder`, only the ages of unused files and their clean-up changed between it and this branch.
- **How:** one real `syncRun` with the page's own dependencies, called over the debugging port. The plugin value was written straight to localStorage under `safe_plugin_`; no plugin was installed. The question was also opened once through Settings.

| Row | What was done | Result |
|---|---|---|
| W1 | A pulls "new" and is closed. Its `Local Storage` folder is replaced by the copy from before the pull. A starts, another key is written, Sync | Asked `held-store` for the plugin settings, nothing uploaded. A second Sync asks again |
| W1, "Synced copy" | | "new" is back on A. Next Sync on A: unchanged. B keeps "new" |
| W1, "This PC's copy" (new round) | | A uploads its old value and the other key, B receives both. Next Sync on A and on B: unchanged, no question |
| W1, dialog | Sync pressed in Settings | The dialog names the plugin settings and offers both copies; Continue is off until one is chosen. After Escape the next Sync asks again |
| W2 | A pulls "new3" and 5 MCP tool calls. Its process tree is ended about 0.4 s after the pull's result | A real loss: the old plugin value was back, the tool calls were there. Sync asked. "Synced copy" brought "new3" back, next Sync unchanged |
| W3, small | A pulls, "Restart now", a key is written, Sync. 11 ms between values and receipt | No question, B receives the key, next Sync on A unchanged |
| W3, 12,000 tool calls | Same, 3.4 s between values and receipt | Same |
| W3, 45,000 tool calls | Same, 17.6 s between values and receipt, so more than the 5 s after which the browser may save | Same |

**What the rows don't show:** a power cut, and a loss in IndexedDB. Ending a process can't produce the second one; its evidence is the engine source (`ENGINE-FACTS.md`) and the tests T4, T5 and T20.
