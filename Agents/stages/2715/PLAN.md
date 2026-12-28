# #2715 with the #2458 log fix: plan

Date 2026-12-28. Session schedplugin, branch `claude/schedplugin`, base e7ae66ded. Sizing: `Agents/stages/2461/SIZING.md` sections 2 and 3. Rulings: MC-17393, MC-17394, MC-14641. Tier 1: an opt-in with one new optional file; no format that an older version reads changes. Gate 2 by `opus-reviewer`, because the code that decides plugin permissions changes.

Path keys: S = `src/ts/process/utility/schedules`, P = `src/ts/plugins/apiV3`.

## The trial

Run on 2026-12-28 with the real Node server, the app of this base from the Vite dev server, a paired runner page in headless Chrome, a made-up plugin and a fake provider on loopback. Two temporary changes were made outside the repository: no `runner-plugin-model` skip, and every plugin permission granted on the runner page. The plugin loaded, was asked for its provider permission, reached the fake provider with the key from its settings, and its answer landed in the conversation (`done`).

It corrects the sizing in two points:

- `addRisuReplacer` never applies to Utility and Hybrid requests, on any page. The request edits a scheduled reply can get are those of `registerBodyIntercepter`.
- Hybrid requests take those edits only from plugins with the per-browser choice "may edit guarded requests" (P/pluginRequestEdits). The runner has its own browser storage, so the permission must carry that choice, too.

A plugin's `nativeFetch` goes straight from the browser on a Node page, on the runner as on the user's page, so a provider without CORS fails on both.

## The file

`consent/runner-plugins.json`, in the server's byte store: `{"v":1,"plugins":{"<script hash>":{"name","at","permissions":[...],"edits":true}}}`.

- Written only by the press of a user on a page that is not the runner. The server refuses the runner's writes (`RUNNER_TOOL_KEYS` is not extended).
- Absent: nothing is allowed. Damaged or of a later version: nothing is allowed, and a press answers "unreadable" and leaves the bytes as they are. Unknown permissions and malformed entries are ignored.
- Writes are conditional on the version read, with three tries, so two pages don't undo each other.
- A restore empties it, whatever it holds, in `disarmSchedulesForRestore`, under a seal until `release`. A failed clear stops the restore with nothing replaced, like the other steps there.

## The press

`allowPluginOnServer` reads what the plugin with this exact script holds in this browser now (the same rules as `requestPluginPermission`, without asking). Expired, denied or never given permissions are not copied. For a plugin that answers a model and lacks the provider permission, the ordinary question is asked first, from the card and from Settings alike; a "no" stores nothing, and the next press asks again. Then one warning names the plugin, the permissions and that it runs unattended for all schedules.

## The runner

1. `bootstrap.ts` loads the file before `loadPlugins()`, only on the runner page. A failed read allows nothing.
2. On the runner page `requestPluginPermission` answers from the loaded file and neither asks nor reads the browser's own grants. `mayEditGuardedRequests` does the same with `edits`. Every other page is unchanged.
3. Every heartbeat (30 s) compares the file with what was loaded; a difference asks for the `idle` reload, which waits for the run in flight.
4. Before a due slot is claimed, the file is read again. Changed: reload, and the slot waits. Plugin model not allowed: `skipped`, `runner-plugin-model`, as today. A plugin model whose file cannot be read waits. An ordinary model goes on when the read fails.
5. A plugin model gets no tools on the runner either (MC-14641).

## Screens

- The schedule's card, on a Node page with a plugin model: the plugin's name, whether it is allowed, "Allow on the server", and the limits (browser storage, renewed logins, `${NAME}` keys).
- Settings > Scheduled runs, on a Node page with a runner: the plugins allowed, each with Remove (also one whose script changed or that is gone), and the other enabled API 3.0 plugins with Allow.
- The skip text names the way out.

## The log (#2458)

- A pressed Deny: the existing value `deny`, source `dialog`. A timeout: the new value `unanswered`, without a source. Older versions show an unknown value as empty text.
- One entry per question, with the run's id and conversation, written once the server or the desktop store has taken the claim or the end of that question. A repeated try or an interrupted continuation writes no second one.

## Order

1. All but S/scheduledRun.ts: the file, permissions, boot, restore, card, Settings, log value and its text, tests, guide.
2. After schedsum is merged: point 4 and 5 of the runner and the log entries in S/scheduledRun.ts.

## Tests

- file: absent, damaged, later version (kept, nothing allowed), malformed entries, conflict between two pages, seal, restore empties an unreadable file, a failed clear stops the restore;
- permissions on the runner: allowed answers without asking; another hash, a missing permission, a removed entry refuse; other pages ask as before; the runner can't press;
- the press: an expired, denied or absent permission is not copied; "keep my answer" counts; a "no" stores nothing; the script pressed is the one stored when it changes meanwhile;
- run: allowed runs without tools; not allowed skips; changed file waits and reloads once; a read failure waits for a plugin model only;
- server: the runner's write of the file is refused with 403;
- log: one entry for a Deny (going on, ending at once, interrupted) and one for a timeout, on both hosts; the log screen shows both;
- live: the trial again without the temporary changes, then Remove, an updated script and a restore.

## Known limits

- 0.1.4 to 0.1.6 don't know the file. A restore made with one of them leaves it in place; entries still count only for exactly the same script.
- After Remove, a reply that is being written on the server is finished first.
