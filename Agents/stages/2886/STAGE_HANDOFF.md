# #2886 stage handoff: slow-plugin notice is opt-in

- **PR:** #2890 (branch `claude/slownotice`), one stage.
- **Decisions:** MC-16210 to MC-16213 in `Agents/mc/slownotice.md`.
- **Architecture:** `createHeartbeat` takes an optional `isOn`, read on every tick and pong; `v3.svelte.ts` passes a getter on `DBState.db.pluginSlowNotice === true`. No ping is sent while off; `onResume` runs before the first ping after turning on. The field is deleted from a `.bin` in `exportCopyOf`.
- **Changed files:** the PR diff (app: database type, `pluginWatchdog.ts`, `factory.ts`, `v3.svelte.ts`, `backuplocal.ts`, both Plugins settings pages, 8 language files; tests beside them).
- **Test results:** targeted vitest files passed locally; `pnpm check`, build and the full suite are left to PR CI. Gate reports in `gate/`.
- **Unresolved:** #2891 (Stop action, MC-9892). No device run.
- **Next stage:** none. Lane A merges once CI is green; release note is in the PR body.
