# #3045 plan: the desktop app runs schedules that use tools and ticked online servers

Date 2026-12-27, base 762e78362. Shorter process by MC-17180: this plan, one build, one Gate 2 by an `opus-reviewer`, one round of fixes. Core rule MC-17060 applies. Rulings: MC-17051, MC-17052, MC-14040, MC-14242, MC-14281, MC-14693, MC-14697, MC-15072, MC-16190 to MC-16197.

Path keys: S = `src/ts/process/utility/schedules`.

## What must stay as it is

- The Node runner: request, record bytes, retries, pause, reports.
- A schedule without tools on every host: same request, same turns, no new notice.
- Android: a schedule marked for tools is still skipped as `tools-marked`, also when the host is dormant and the page takes the state-file boot.
- The permission decision of each call (`M/unattended.ts`, `M/toolAuthorize.ts`, `unattendedLoopFor`). Nothing here decides a call a second time.
- No new saved shape. `steps`, `stepsOmitted` and `external` on an assistant turn are what an imported Node reply already stores.
- No new fixed maximum for runs (MC-17084, MC-17085 are #3058).

## Design

`nodeRunner` keeps two meanings: delivery to the outbox, and pause. The right to use tools moves to the presence of `loopFor`.

1. **Runner, S/scheduledRun.ts**
   - `staticReason`: `tools-marked` only when the page has neither `loopFor` nor `nodeRunner`.
   - New optional seam `pageReport?: (report: PageRunReport) => Promise<void>` with `{ run, id, name, conversationId, tools: ToolsMember | null, external: ExternalMember | null, replied: boolean }`. Present only on the desktop. Called once per claimed run of an item marked `tools`, before the settle, best effort: a throw is logged and never changes the verdict.
     - `tools` is null under the `skip` policy or without a refused call.
     - `external` is null when the reply was stored with it.
   - Page path (`node === undefined`), an item marked `tools`:
     - The assistant turn gets `external` (cut by the new `fitExternalMember`) and `steps`/`stepsOmitted` from `ctx.steps()`, then `fitTurnSteps`, then `settleAssistantTurn`.
     - `ctx.services` is closed when the reply is complete, before the save is awaited.
     - Usage of a sub-task request is added to the conversation with `addUsageTo`, as each main request is. It stays in `childEntries` for the attempt's tokens.
   - A plugin model (`isPluginModel(copy.model)`) builds no tool loop and opens no server; it takes the tool-free loop. `services` and the first arm read still happen, so ticked servers show as "not tried" on the reply. On Node such a run is skipped earlier, as today.
2. **Start, S/scheduledRunBoot.ts**: only the desktop branch of `bootPage` (`transportKind() !== 'android'`) sets `runnerSeams` to `loopFor` (lazy import of `unattendedRun`) and `pageReport` (lazy import of `scheduleToolReport`). `continueBoot` never does.
3. **Servers, S/runServices.ts**: one answer per run for where requests go. On a Tauri page there are no Node capabilities to ask: `reachable` is true, and a private address is allowed when the app-wide switch is on or this server has its own permission for that address (`getAllowPrivate`, `hasServerLanConsent`), read for the access check and again for every request, as in a chat. Any failure of a read means no. A Node page keeps its server's `privateProxy`. A run never asks.
4. **Reports, S/scheduleToolReport.ts**
   - The refusal toast and the one system notice of `reportRecord` move into a shared function used by it and by `reportPageRun`. It is a `warning` toast, which has no timer, so it waits in the tray.
   - `reportPageRun` holds the servers of a run without a reply in the existing staying notice (`holdServices`).
   - `reportRunServers` also works on the desktop (Tauri, not Android): after a quit or crash the notice names servers and tools from the approval log (MC-16196).
5. **A failed run without servers or refusals, S/runNotices.ts**: the outcome toast is `info` and ends after 5 s, also in the tray. On the desktop, a `failed` outcome of an item marked `tools` is posted as `warning`, so it stays. Every other outcome keeps its kind. A summary of three or more is `warning` when one of them would have stayed.
6. **Reason in Settings, S/runCopy.ts `lastReasonText`**: also for `skipped: tools-marked`, and `failed` with `rounds`, `tool errors`, `cap-tokens`, `interrupted`, `timeout`.
7. **Card**
   - S/scheduleToolHost.ts: `scheduleToolHost` and `libraryServersAvailable` answer true on the desktop app; `fileOperationsAvailable` and `pauseAvailable` stay false there. New `scheduleHostKind(): Promise<'node' | 'desktop' | null>` for the words.
   - `ScheduleRunCard.svelte`: desktop words for the tools note. A stored "Pause and ask me" shows one line that pausing is not available here and such steps are skipped and reported. A plugin model shows one line that it runs without tools.
   - `ScheduleRunServices.svelte`: on the desktop each private server is judged by its own permission, and its line says where to allow it.
8. **Texts**: `en.ts`, then 7 locales by the translator. Reuse existing strings where they are true on the desktop.

## Tests

| Id | Kind | What |
|---|---|---|
| T1 | reproducer | Desktop seams: a due tools item is claimed, the request offers tools, the reply turn holds `steps` and `external` |
| T2 | guard | Without `loopFor` and `nodeRunner` the item is still `tools-marked` (existing T3b-10 rows stay unchanged) |
| T3 | guard | Desktop boot sets the seams; Android with a dormant and an unavailable host does not |
| T4 | reproducer | Sub-task usage reaches the conversation once; main usage is not counted twice; the attempt's tokens are unchanged |
| T5 | reproducer | Plugin model: no loop, no server request, no tools in the request, the reply is stored, the server reads "not tried" |
| T6 | reproducer | Desktop servers: public address works with no Node caps; private address is refused without permission, works with the server's own permission and with the app-wide switch; a permission removed during the run refuses the next request |
| T7 | guard | Node servers: `privateProxy` alone decides, page permissions are not read |
| T8 | reproducer | Refused call with `deny`: one warning toast; `notify`: also one system notice; `skip`: neither, and the step is still on the reply |
| T9 | reproducer | Run without a reply: staying notice with the server summary; `pageReport` that throws leaves the verdict |
| T10 | reproducer | Interrupted run on the desktop: notice from the approval log; nothing on Android |
| T11 | reproducer | Failed tools run posts `warning` on the desktop; tool-free and Node outcomes stay `info` |
| T12 | reproducer | Card on the desktop: tool switches, no file switch, no pause choice, per-server private line, pause line, plugin line; Node words unchanged |
| T13 | guard | Every existing `nodeRunner*.test.ts`, `scheduledRun*.test.ts`, `runServices`, `unattendedRun*` row passes unchanged |
| T14 | guard | A policy of `pause` on the desktop refuses and reports as `deny` |

Mutants to kill: the `tools-marked` condition always false; seams set on Android; private access always allowed; plugin check removed; `addUsageTo` for sub-tasks removed; `external` or `steps` left off the turn; report called twice.

## Checks on Windows (debug build with its own identifier, synthetic data, fake model and fake MCP server)

W1 a tools run that falls due in the tray. W2 one while minimised. W3 quit in the middle of a run after a server call, then start again: the notice names the server and the tool.

## Known limits

- The staying notices live in memory, as on Node. After closing the app they are gone; the reply, the reason in Settings and the approval log stay.
- After a crash only calls to servers can be named; built-in tools and sub-tasks are not in the approval log.
- "Pause and ask me" acts as "Skip it and report" until #3046. No files (#2679), no local programs (#3047).
