# Stage handoff: #2715 and #2458 (plugin models on the Node runner, Deny and timeout in the log)

Date 2026-12-28. Session schedplugin, branch `claude/schedplugin`, PR #3119, base e7ae66ded with main ebbd17e7f merged in. Plan: `PLAN.md`. Rulings: MC-17393 to MC-17395 (`Agents/mc/schedsize.md`), MC-14641. No new ruling was made; 17430 to 17439 are unused.

Path keys: S = `src/ts/process/utility/schedules`, P = `src/ts/plugins/apiV3`.

## Completed

- #2715: the user allows a plugin on the server (schedule card or Settings), and the Node runner then runs schedules with its model, without tools.
- #2458: one entry in the approval log for a pressed Deny and one for a question nobody answered in time, on the Node runner and the desktop.

## Decisions in the code

- **The list** is `consent/runner-plugins.json`, handled only by P/runnerPluginConsent.svelte.ts. A new permission of the plugin API must be added to `PERMISSIONS` there, else an entry drops it.
- **The runner answers from what it loaded before the plugins started.** A change of the file never applies to a running page: it asks for the page's reload, and a due slot waits for it. Any new place that asks for a plugin permission must go through `requestPluginPermission` or `mayEditGuardedRequests`.
- **`NodeRunnerSeams.plugins`** (S/scheduledRunBoot.ts) decides before the claim: go, refused or later. A provider registers some time after the plugins were loaded, so an unknown one waits for 2 minutes after the page's boot before it counts as refused.
- **The press** stores only what the warning named and the browser still grants after the answer. For a plugin that answers a model it asks for the provider permission first.
- **A restore** empties the list in `disarmSchedulesForRestore`, under the same seal and `release` as the other steps.
- **The log** is written in `logAnswer` (S/scheduledRun.ts), once the claim or the end of the question was taken. A Deny whose claim answer was lost is logged when it lands.

## Files

New: P/runnerPluginConsent.svelte.ts, `src/lib/Utility/ScheduleRunPlugin.svelte`, `src/lib/Setting/Pages/ScheduledRunPlugins.svelte`. Changed: P/v3.svelte.ts, P/pluginRequestEdits.svelte.ts, P/pluginPermissionCache.ts, `src/ts/bootstrap.ts`, S/scheduledRun.ts, S/scheduledRunBoot.ts, S/scheduleRestoreClear.ts, S/runCommands.ts, `src/ts/process/mcp/toolAudit.ts`, the card, the Settings section, the log screen, all languages, `server/node/readme.md`.

## Tests

Targeted tests ran locally; the full suite, the type check and the build run in CI on the PR.

Live check on 2026-12-28 with the real Node server, the app from the Vite dev server, a paired runner in headless Chrome, a made-up plugin and a fake provider: not allowed: skipped, nothing sent; allowed in Settings: the reply landed; after Remove: skipped, nothing sent; updated script: shown as changed, skipped; the restore step emptied the list and refused a press meanwhile; the runner's own write of the list was refused with 403. It found that Settings did not ask for the provider permission; corrected.

Not checked live: a whole restore from a backup file, the schedule card, the log entries (tests only), a plugin that edits requests.

Gate 2 (opus-reviewer) read ba1e58125: accepted, no blocking finding, 22 mutants killed. Its two text corrections (the guide, the PR body) are made; no code changed after it.

## Unresolved

None. The known limitations are in the PR body.

## Next

#2461, see `../2461/STAGE_HANDOFF.md`.
