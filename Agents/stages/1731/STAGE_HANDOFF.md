# #1731 stage handoff: cold start A (docs-only PR, Refs #1731)

Date 2026-12-11. Base origin/main 359b9b399, branch `claude/1731`. No application code changed; no MC entries (no decision).

- Result: `Agents/Findings-2026-12-11-1731-idb-task.md`. The 360-430 ms "IDBRequest.onsuccess" task is not a localforage read: it is the Home first mount (Svelte flush) running in the task of the vault-wait IDB cursor callback, starting 2-3 ms after `loadedStore-set`. The read itself (empty `keys()`) is 1-2 ms.
- Device: phone 2, lease `r1731-a` released by the end helper; 3 profiled starts. Raw files in `%TEMP%\risu-1731\run`.
- Next: F1-F3 in the findings (Tier 1-2 UI mount order); none filed. The maintainer is asked before any of them starts.
