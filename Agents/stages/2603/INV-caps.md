STATUS: answered (read-only trace at 160e51bcb; no builds or tests run)

# CAPS: what an unattended tool run can do, Node today vs desktop

Path keys: S = src/ts/process/utility/schedules, M = src/ts/process/mcp, P = src/ts/process. READ = opened; INFERRED = not.

## Summary and refuted premises
1. REFUTED: "wire `loopFor` on desktop with nothing else changed" does nothing. An item marked `tools` is skipped `tools-marked` before the claim whenever `seams.nodeRunner` is absent (S/scheduledRun.ts:1342, READ). `loopFor` is only consulted at S/scheduledRun.ts:1710.
2. Also, a desktop arm cannot normally carry tool authority: `scheduleToolHost` answers false unless the store kind is `node` (S/scheduleToolHost.ts:10, READ), so the card offers no tool switches; `unattendedLoopFor` returns null without `auth.tools` (S/unattendedRun.ts:115-118).
3. REFUTED: even with those gates opened, desktop would NOT get files or HTTP MCP. Folders resolve only on a Node page (assistant server folder), and picked servers all go `unreachable` because `nodeLibraryCaps()` is null off Node (S/runServices.ts:316-328; src/ts/network/untrustedFetch.ts:169-193, READ). Result: pure tools plus `delegate_task` only.
4. REFUTED (or at least incomplete): "no web tools". The provider's own server-side web search is added to OpenAI Responses requests when the Search model tool is on, regardless of the tool gate, so also on tool-free runs today, desktop and Node (P/request/openAI/responses.ts:314-316, READ). Live provider behaviour not observed.
5. A remembered stdio yes is irrelevant to scheduled runs today: the gate answers `class` for any stdio address before admission is reached (M/unattended.ts:26-48, READ).
6. Desktop settle never stores the run's tool report: every read of `ctx.report` is on a Node path (S/scheduledRun.ts:587, 972, 1980, 2041; 2045 returns when `node === undefined`). Desktop tool runs would leave no record of what ran or was refused (INFERRED from the grep of all reads; the desktop settle body was not read).

## Gates between desktop and a Node-like tool run (facts, not a design)
| Gate | Desktop today | Cite |
|---|---|---|
| Card offers tool switches | no (`node` only) | S/scheduleToolHost.ts:10 |
| Due run of a `tools` item | skipped `tools-marked` | S/scheduledRun.ts:1342 |
| `loopFor` | set only by the Node runner boot | S/scheduledRunBoot.ts:422 |
| Files | Node server folder only | P/utility/nodeWorkspace/nodeWorkspace.ts:27-35; M/folder/folderBackendNode.ts:44-64 |
| HTTP MCP | needs Node library proxy caps | S/runServices.ts:328 |
| Pause / ask later | needs `nodeRunner.pauses` | S/scheduledRun.ts:1617-1620, 1662 |
| Run report | Node records only | see item 6 |

Edge (INFERRED): a desktop arm with `files:true` would call `readBoundWorkspaceIds()` against the app's own origin (S/unattendedRun.ts:182-187) and likely report a spurious `folder-missing`. Not reachable while the card offers no switch.

## Capability table
"Node" = today. "Desktop*" = HYPOTHETICAL: gates 1-3 opened, loop wired, nothing else. Desktop as-is = nothing (skipped).

| Class | Advertised (exact filter) | Permission, when | Call-time check | Without permission | Node worst case | Desktop* |
|---|---|---|---|---|---|---|
| Virtual workspace (`internal:workspace`) | never: `assembleRunScope({workspaceId:null, appData:false, ...})` | none | gate: `class` | refused | none | same |
| Real folder: list/read/search | assistant has a server folder AND arm `files` (S/unattendedRun.ts:128-137) | assistant folder switch (settings) + schedule "File operations" at set time | authority re-read per call; `files-off`; consent, root, floor, deny checks | refused | reads any non-floor file in that assistant's folder, no per-read ask (class has no prompt, M/toolAuthorize.ts:773) | none (no folder) |
| Folder write/edit/move | same as reads | above PLUS a saved "Always for this assistant" row honoured under the current server epoch (MC-14697); per-run limit 1..50, default 20 (M/folder/folderTier.ts:31-33) | M/toolAuthorize.ts:999, 1099; Undo copy required; runnable names/content refused | `no-row` etc.: deny/skip/notify, or `pause` (folder writes only, Node) | up to the limit of creates/modifies/moves of non-runnable files, each with an Undo copy | none |
| Folder delete | never (`folderDelete:false`, S/unattendedRun.ts:136) | n/a | gate `class` | refused | none | same |
| HTTP MCP servers | arm `services` picks `{id,hash}` whose library record is http, hash unchanged, reachable | person ticks servers on the card ("External services", MC-15072) | per call: pick still armed, `ready` (hash), audit written first, gate again (M/toolAuthorize.ts:619-649) | `services-off` / "not available" | ANY listed tool of a picked server, including destructive ones, with stored key or OAuth sign-in; no per-tool approval, no deny list, no saved-grant step | none (all `unreachable`) |
| Built-in pure + `delegate_task` | model format in OpenAI-compatible, Anthropic, Google, Vertex; device switch on; not `reverse_proxy`/`xcustom` (P/utility/pureToolsGate.ts) | arm `tools` | gate passes `free` for `internal:pure`/`delegate` only | `tools-off` | token spend up to run/day caps | same |
| Sub-task | child gets pure tools only, read-only (P/utility/subRun.ts:56) | inherits | `readOnly` + root's unattended gate | refused | token spend | same |
| Built-in web search/fetch MCP (`internal:googlesearch`, others) | not in this scope | n/a | gate `class` | refused | none | same |
| Provider-side web search | `db.modelTools` has `search` and Responses format | the global Bot setting; no schedule switch | none (runs at provider) | n/a | provider browses the web with the conversation in context; exfiltration via queries is INFERRED, not traced | same, also tool-free runs today |
| Stdio programs | never (workspace servers not listed; module MCP not loaded since `tools` is set) | n/a | gate `class`; a stdio pick reports `program` (S/runServices.ts:102) | refused | none | same |
| Plugin-supplied MCP tools | never: `getTools` runs only when `arg.tools` is unset (P/request/request.ts:336) | n/a | n/a | n/a | none | same |
| Plugin provider | Node runner refuses `runner-plugin-model` (S/scheduledRun.ts:1432) | plugin install | n/a | skipped | none | LOOSER: provider plugin runs; scope is built with `toolFree:false` (S/unattendedRun.ts:134), pure tools withheld by format, services none today |
| Plugin body interceptors | n/a | plugin install | suppressed for hybrid or assistant-bound runs (S/scheduledRun.ts:1674; utilityConversation.svelte.ts:1052) | n/a | unbound Utility run: interceptors see and can change the request | same |
| Plugin replacers / page code | n/a | plugin install | `replacerbeforeRequest` runs with no suppression check (request.ts:413); plugins load on every page incl. the runner (src/ts/bootstrap.ts:485, no runner condition) | n/a | a plugin already has page-level reach; not scheduled-run specific | same page also holds desktop Tauri commands (plugin sandbox reach NOT traced) |
| Iris / app-data | never (`appData:false`) | n/a | `class` | refused | none (MC-15073 allows later, unbuilt) | same |
| Shell-like / code / script tools | no built-in one; scripts not passed | n/a | `class` | refused | none | same |
| Reminders, checklist, skills | never (`canRemind:false`, `checklistAllowed:false`) | n/a | `class` | refused | none | same |
| Memory / character data | no tools | n/a | `class` | refused | DATA IN CONTEXT: instructions, persona, conversation turns and compaction summary (S/scheduledRun.ts:465-474) can be copied into HTTP tool arguments or files | context goes to provider only |

## Folders: what can be bound, refusals, undo
| Item | Node | Desktop (attended; not reached by the Node loop) |
|---|---|---|
| What | only the server-owned folder per assistant, `save/__workspaces/<id>`, root movable by env (MC-14283, record) | user-picked host folders: workspace binding, or assistant folder grants (not passed to the loop: `assembleRunScope` gets no `grants`) |
| Root refusals | server side (workspaceFs.cjs, not read) | drive root, profile root, app data overlap, floor directory (src-tauri/src/folder_fs/roots.rs:439-473); sync folder, overlap, share conflicts (commands.rs) |
| Path floor | shared floor, any `.git` for writes (M/folder/folderFloor.ts) | same plus native floor (floor.rs:19) |
| Undo | unattended writes require an Undo copy; report carries `undo:{ws,run}` | native undo exists; unattended desktop use not traced |

## HTTP MCP: addresses and sign-ins
- Who picks: the person, per schedule, from the server library. The hash pins the definition; a changed record drops the server.
- Admission (M/library/mcpServerRecord.ts:497-523, READ): `https:` any host; `http:` loopback always, private IP literals only with LAN allowed; public http refused.
- Private/localhost over https or loopback: on the runner the server proxy decides (`privateProxy` = `PROXY_ALLOW_PRIVATE`, server.cjs:2596). What the proxy blocks for loopback was NOT traced.
- Sign-ins: stored OAuth tokens are used and renewed by runs (`bearerFor`, S/runServices.ts:382; MC-16800, MC-16802). Stored keys come from the key vault.
- Desktop attended uses its own LAN toggle and per-server consent; the runner code path uses neither.

## Stdio on the desktop (trace)
| Question | Answer | Cite |
|---|---|---|
| Choices | Remember (stored row), This session (until reload), Once (only callers waiting on that prompt), Decline (held for the page) | M/stdioApproval.ts:187-207, 433 |
| Store | `consent/mcp-stdio-approvals.json`, device only; restore clears `ws:` rows, keeps module rows | stdioApproval.ts header, restore clear |
| `waitUnreadNotice` | `ask()` waits for any unread notice or task result, with NO signal, before the prompt | stdioApproval.ts:225 (Node: 264); src/ts/alert.ts:297-306 |
| Covers (workspace) | owner `ws:<id>` + hash of definition hash (command, args, plain env, slot names, revision) plus secret env values | M/stdioSpec.ts:88-95 |
| Covers (module) | owner module id + hash of command, args, env | stdioSpec.ts:76-80 |
| NOT covered | the bytes of the program or package (`npx pkg` can change under one yes), cwd, inherited env | INFERRED from the hash inputs |
| Programs | `node`, `npm`, `npx`, `uvx`, `docker`, any arguments | src-tauri/capabilities/desktop*.json |
| Child env | the app's WHOLE environment plus record entries: plugin-shell 2.6.0 `commands.rs:156-160` calls `envs(..)` (no clear) when `env` is given, and it always is (stdioSpawn.ts:111) | pinned by Cargo.lock 2.6.0 |
| Node, by contrast | basic variable names only, plus record entries (server/node/mcpProgramLaunch.cjs:153-173; MC-16896) | READ |
| Rights | full rights of the logged-in user; no sandbox. e.g. `node -e` is arbitrary code | capability `args: true` |
| cwd | none passed, so the app's cwd (INFERRED); Node uses the home folder | |
| Idle stop | workspace programs 30 min with nothing in flight; next use restarts under the stored yes. Module programs have no idle timer | M/workspaceStdio.ts:32, 134 |
| App exit | plugin-shell kills direct children; grandchildren (npx tree) not guaranteed (INFERRED: no process group set) | plugin-shell lib.rs:160-175 |
| Admission order | resolve, admit, THEN look for a live process; admitted per use (listing and every call) | workspaceStdio.ts:337-364 |

Unattended today, with a remembered program: not listed, not started; a model-invented call is refused `class`. Without one: identical, no prompt, nothing waits. There is no scheduled-run path to stdio on either host (no `beginMCPActivity`/`getMCPTools` call in S/, grep returned none).

If desktop ever passed workspace servers to an unattended loop (not the case now): the gate still answers `class` for stdio (unattended.ts) until changed; `decideServiceCall` also refuses a run that has a workspace (toolAuthorize.ts:625).

- G1-3 (hook spawn ask waits on an unread notice): code UNCHANGED, `ask()` still awaits with no signal (stdioApproval.ts:225). Not reachable today: the built hook asks only for tools (P/request/toolLoop.ts `LoopAsk.kind: 'tool'`). 2323/DESIGN.md:446 carried its closure to "the desktop-host ticket", which is this one.
- G1-4 (paused spawn consent never progresses; parallel listing writes several pauses): per-use admission UNCHANGED; the spawn pause kind was not built, so the failure is not reachable. Spawn part moved with that kind (DESIGN.md:447). Options recorded at DESIGN.md:276: run-scoped saved spawn answer, or deny plus needs-you.

## Records: does a remembered yes count as unattended consent?
No record found that says so for a program. (Grep of Maintainer-Context and Agents/mc for remember/always near unattended/schedule; not a full read.)

| MC | Kind | What it says |
|---|---|---|
| MC-13572 | "maintainer ruling (product behavior)", no `Kind:` line | stdio spawn and OAuth consent asks in an unattended or parked Hybrid run PARK and wait; no auto-approval. Reachability marked INFERRED there |
| MC-14855 | product ruling | on the Node runner, saved grants incl. "always for this workspace" apply to scheduled runs as on an attended page. Tool grants, not spawn yes. Current code runs have no workspace and `decideServiceCall` consults no saved grant |
| MC-14240 | product ruling | assistant-scoped grants apply to every schedule of that assistant; the schedule row only narrows |
| MC-14241 | product ruling | file tier one opt-in; delete, external transfer, EXECUTION each need their own opt-in, off by default |
| MC-14242 | product ruling | outside authority: deny, continue, report; absence of an answer never expands authority |
| MC-14693 | product ruling | two switches; delete, external transfer, execution "stay off for schedules" (external later: MC-15072) |
| MC-15072 | product ruling | third switch "External services" for HTTP MCP |
| MC-14767 | scope cut | Node stdio later "with an execution opt-in"; built by #2623 |
| MC-16890 / 16891 | product ruling | Node: server setting turns programs on; remembered yes per workspace counts on all devices. Stated for pages; 2623/PLAN keeps scheduled runs out of scope |
| MC-14723 | scope cut | runs while hidden to tray: not in #2259, follow-up #2194 |
| MC-17050 | product ruling | size this desktop host; no build approved |

Not settled (records seen): whether any execution opt-in exists for schedules, its granularity, whether a remembered spawn yes satisfies it or is only a precondition, whether listing may start a program unattended, and what an unattended spawn ask does on a desktop with no pause store (MC-13572 says park; no desktop park exists).

## Looser / stricter (Desktop* vs Node)
- Stricter: no files, no HTTP MCP, no pause, no run report.
- Looser: plugin providers run; stdio children (if ever allowed) inherit the whole environment; the host is the user's full app window with user-picked folder support and shell capability in the same page.
- Same: gate function, pure/delegate tools, refused classes, provider-side search, interceptor suppression rule.

## Load-bearing accidents (would turn on if desktop is wired)
- Services, files and pause are absent on desktop only because their backends are Node-only, not because a desktop rule refuses them.
- `unattendedGate` refuses stdio by falling through to `class`; `advertisedFor` additionally filters `services` to `wsmcp:http`.
- "No tools on desktop" currently rests on two independent checks (card host test and `tools-marked` skip).

## Not traced
workspaceFs.cjs root/path enforcement; server proxy private-address rules; desktop settle body; plugin sandbox reach to Tauri commands; rendering of the stored reply (e.g. remote images); Android; live provider behaviour.
