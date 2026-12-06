STATUS: PLAN ACCEPTED (Gate 1 round 4 [EDITORIAL], E1-E8 applied in place)

# #1268 (T5) plan, revision 4: MCP servers for Utility (library, workspace enable, stdio owner kind, OAuth contract, secrets, network)

Base: origin/main ca0f9cd8d. Revision 4 answers the Gate 1 round 3 review ([REJECT]: S1-S4, E-a to E-g, Simpler path) under the senior-advisor's three-reject direction (REVISE UNDER DIRECTION, NO REWRITE, 13-item change list) and maintainer rulings OG and RD2. Gate 1 round 4 returned [EDITORIAL]; its E1-E8 are applied in place (see Gate record). It replaces revision 3 and is self-contained. Nothing was executed while planning; every regression reproducer is DESIGNED, NOT DEMONSTRATED. Paths are under src/ts/ unless given in full; line numbers are at ca0f9cd8d.

Scope of this Gate 1: invariants, persisted formats, stage boundaries and file ownership, interfaces, and required tests and mutants. Each stage has its own stage-brief Gate 1 and Gate 2, which settle mechanism under these invariants (precedent: the #1265 plan, Agents/stages/1265/PLAN.md:280-296, carried 11 numbered amendments into its stage briefs). A stage-internal gap that leaves no invariant, format, stage boundary or test row false belongs in "Stage amendments". The OAuth stage (S2b) gets its own plan and Gate 1 right before it (OG); this plan fixes only OAuth's contract, reserved record fields and reproducer list.

## Summary
1. Library: config-root field `utilityMcpServers` (req token `mcp-servers`); starters copied in with pinned versions. Workspaces enable entries by reference in `ws.config.enabledMcp`.
2. Routing URL `wsmcp:<http|stdio>/<entryId>/<defHash>`; defHash covers the definition plus a `rev` minted on every user edit, typed re-entry included.
3. HTTP clients are run-owned. Every library-client request leaves through one T5-owned transport (O1): it pins the record's origin, attaches slot headers itself, sets the RD flag and redaction, and has a terminal close.
4. One in-memory epoch per entry (O2): edit, remove, disable and sign-out bump it; any creation, spawn or write that settles under a changed epoch is closed, killed or refused.
5. Gate: `always:true` for MCP classes under one predicate in three places; audit-first for grant and reply covers; definition recheck; no server-for-conversation.
6. stdio stays in the shared registry behind an admission-first guard; owner `ws:<workspaceId>`; `spawnHash` carries secret env; `ws:` rows clear on restore.
7. Secrets are connection-shaped slots listed by the vault host; full `.rtb` only, never `.bin`.
8. Network: LAN by per-server consent or the global toggle; cleartext beyond loopback only to private IP literals; cross-origin redirects refused for every library server (RD, RD2).
9. OAuth: in T5 and in order (OG); run clients never refresh; one token owner per entry (O3) is the contract the OAuth plan must meet.
10. Stages S1 -> S2a -> S3h (with src-tauri) -> S3s -> S4 -> S2b (own plan) -> S5; S5 waits for S2a, S3s, S4 and S2b.

## Requirements and scope
In scope: library add/edit/remove and starter copy; one-tap enable; HTTP/SSE on every Tauri platform; stdio on desktop under the workspace consent; the R2/Q2 dialog, R8 binding and audit-first rule; OAuth for library HTTP servers (stage S2b, its own plan); secrets at rest and in travel; LAN toggle; RD; Hybrid (R7, delivered when #1271 S1 calls the helper); Q5 caps; `auditSpawnDecision` wiring (A10; module spawn entries are additive).

Out of scope: hosted Node and plain web (MC-3370); T7; T6; module and RP MCP behaviour (except the #1265 PLAN A10 audit entries and dropping module `wsmcp:` URLs); the #1265 S5 slot; the #1271 engine.

Refuted sizing rows (confirmed by Gate 1): row 13 (untrustedFetch.ts:41-52, net_policy.rs:144-147); row 12 (settingsFields.ts:191).

### Rulings (maintainer)
- R1 MC-3338 reversed for Utility. R2 once, this reply, always per tool; flags change. R3 MC-878 plus a warned per-server LAN toggle. R4 stdio off desktop is listed, marked, no tools. R5 library plus starters. R6 secrets like `connections[].key`, full `.rtb` only. R7 Hybrid with a workspace gets the same. R8 always tied to the exact definition.
- Q1 own field, token, named leave-out. Q2 no server-for-conversation. Q3 this reply covers one server. Q4 an edited entry is offered with a badge; grants and approval drop. Q5 caps: invalid or colliding names skipped with a notice; descriptions at most 1024; 64 tools per server, 128 per run; text results at most 64 KiB; non-text parts become a note. Q6 OAuth included. Q6b refresh token in a slot (the OAuth client secret follows the same slot rule, derived from R6), never `.bin` or `authRefreshes`. Q7 per-server toggle OR global. Q8 secret env masked. Q9 accepted: a pre-T5 build can export a `.bin` with the field. Q10 starters DeepWiki and the filesystem server. N1 sign-in and refresh do not drop always grants.
- QM1/QM2 grant-covered calls write audit first, else ask. QM3 code-selecting env names cannot be secret. QM4 starters pin exact versions. QM1b the filesystem starter stays.
- N2 reply-covered calls are audit-first too. N3 no sign-in during a run: refresh, else skip with the notice.
- RD cross-origin redirects refused for library servers carrying secrets, by a Rust policy flag; src-tauri joins that stage.
- RD2 widens RD: cross-origin redirects are refused for every library server; a server that redirects elsewhere fails with the named error until the user enters the final URL.
- MC IDs (Agents/mc/1268-plan.md): MC-7990 R1 R4 R7; MC-7991 R5 Q1 Q10 QM4 QM1b; MC-7992 R2 Q2 Q3; MC-7993 R8 Q4 N1; MC-7994 QM1 QM2 N2; MC-7995 R3 Q7 RD RD2; MC-7996 R6 Q9; MC-7997 Q6 Q6b N3 OG; MC-7998 Q8 QM3; MC-7999 Q5.
- OG OAuth stays in T5 and in the stage order; this plan fixes its contract, reserved record fields and reproducer list; the detailed OAuth design gets its own Gate 1 right before S2b; S5 waits for S2b.

MC-3375 amendment text (S4 MC entry): "Third-party MCP tools always prompt. Tools of a server the user enabled in a workspace prompt with allow once, allow this server for this reply, always for this tool in this workspace (tied to the exact server definition: any change of command, URL, arguments, environment or secrets drops it), and deny. A call covered without a dialog writes its approval-log entry first and asks when it cannot. Read-only hints stay untrusted (R2, R8, Q2, Q3, QM1/QM2, N2)." MC-3338 is reversed for Utility (R1).

## Approach and stages

### Mechanism decision
Rounds 1-2: workspace-server clients in the shared URL-keyed registry let an old definition be called mid-run, kept a token after sign-out, and let one run destroy another's creation: `ensureMCP` returns `MCPs[url]` before any check (mcp.ts:310-314), `creations` dedupes across activities (:315-330), the idle guard keeps clients 5 min (:59, :83-104).

| option | effect | residual class | verdict |
|---|---|---|---|
| P: patch the shared registry | guards inside a structure still shared across runs, modules and time | every registry path must remember `wsmcp:` exceptions | rejected |
| R: run-owned HTTP clients; stdio in the registry behind admission-first and invalidation | no shared HTTP client to reuse, revive or race | stdio shares (spawn cost, mcp.ts:238-251) | CHOSEN |

Round 3: same option R, plus two owners. Round 3 found that revision 3 changed who holds the client, not what it can do: `MCPClient` sends through seven direct `untrustedNativeFetch` calls (mcplib.ts:390, 592, 686, 721, 741, 781, 799; COMPLETE for the file), keeps the token itself (:182, :701, :828), builds the SSE endpoint by concatenating server text (:627-630), and its `destroy()` is a reset the client itself uses before retrying (:434-439, :944-956). Rules stated per call site kept missing a site.
- O1 library transport: the single egress for every library-client request, with a terminal close (d).
- O2 entry epoch: one per-entry in-memory counter that settles every late result (d).
- O3 token owner per entry: contract only here (g).
- Patch path weighed and rejected: closed checks after every await, re-pointing five OAuth calls and changing the concatenation are of similar size but keep the rules per site; for example the SSE fallback GET has no signal and its stream has no controller (mcplib.ts:592-601), so not even `destroy()` ends it.
- Why R holds: `ToolLoopState` is the run's identity, shared by nested requests (request/toolLoop.ts:18-43); a module-private WeakMap keyed by it is an existing pattern (toolAllowance.svelte.ts:11, 22-58); the run's `finally` runs before any await (utilityConversation.svelte.ts:1239-1248). Cost: one handshake per run per HTTP server.
- MC-697: a bounded change inside T5's own files plus two constructor options in mcplib.ts (send and `oauth`, both defaulting to today's behaviour; T63 guards the defaults); module callers keep their contract; no stored format changes. Not a rewrite.

### a. Record, hash, revision (S1)
Entity: `Database.utilityMcpServers?: McpServerRecord[]` in the config root; split.ts:62-72 keeps unknown config-root fields. Rejected: a `utilityLibrary` row (reader refuses non-skill kinds, asset mandatory, libraryRecord.ts:55-57); records inside `ws.config` (copied per workspace with secrets).

Record (`process/mcp/library/mcpServerRecord.ts`, pure reader):
`{ v:1, id: uuid, kind:'http'|'stdio', name, http?: {url}, stdio?: {command, args, env}, secrets?: Slot[], rev: 32 hex, oauth?: {url, clientId, tokenUrl, at}, starter?, createdAt, updatedAt, ...unknown }`
`Slot = { id: 'mcp:<recordId>:<slot>', name, key, keyWrapped?, slot, use, header? }`
- `id`/`name`/`key`/`keyWrapped` match the connection carrier; `name` is a display label "<server name> (<slot>)".
- `use`: `header`, `bearer`, `env`, and the reserved `oauth-refresh`, `oauth-client-secret` (app-written, http only).
- Reserved OAuth fields (OG): the reader accepts and keeps `oauth` and the two OAuth slot uses; no non-test code writes them before S2b (T51).

Reader (never throws). Unreadable, kept verbatim, shown as "needs a newer version", never offered when: not an object, `v != 1`, unknown `kind` or a bad field; an unknown key inside `http`, `stdio`, `oauth` or a slot; a slot `id` not `mcp:<record.id>:<slot>`; slot names repeating (case-insensitively for `env`); env names repeating case-insensitively across `stdio.env` and `env` slots; a secret `env` slot naming a code-selecting variable. Unknown top-level keys are kept.

`CODE_ENV_NAMES` (upper-cased before every check, every platform): PATH, PATHEXT, COMSPEC, NODE_OPTIONS, NODE_PATH, PYTHONPATH, PYTHONHOME, PYTHONSTARTUP, CLASSPATH, BASH_ENV, ENV, PROMPT_COMMAND, SHELLOPTS, JAVA_TOOL_OPTIONS, _JAVA_OPTIONS, JDK_JAVA_OPTIONS, PERL5LIB, PERL5OPT, RUBYOPT, RUBYLIB; prefixes LD_, DYLD_, NPM_CONFIG_, PIP_, UV_, DOCKER_. Windows env names are case-insensitive. Such names stay plain env, which the consent always shows. Final at S1 review.

defHash (`mcpServerHash.ts`): sha256 hex of UTF-8 JSON `['risu-mcp-def/1', kind, url | [command, args, env sorted], user slots sorted as [slot, use, header], rev]`. Content stays in, so writers that bypass the editor still change it. No secret value, OAuth field or OAuth slot (N1).

Rev matrix: `writeServerRecord(id, change, reason)` owns `rev`. Mints a fresh random 128-bit hex for `user-edit` (any change of URL, command, args, env, slot list or a typed secret value, re-entry included). Never for `wrap-swap`, `restore-apply`, `boot-wrap`, `oauth-write`, `sign-out`, `rename`.

Write order: commit the record and new `rev` (new array) first, then `setConnectionKey` on the live slot re-found by id (in-place write, keyVaultStore.svelte.ts:343-352, lands on the committed object).

Limits (soft): 64 records; name 1..64 code points, no C0/C1; url 2048; command 256; args 64 x 1024; env 64 entries, name `^[A-Za-z_][A-Za-z0-9_]{0,127}$`, value 4096; user slots 16, value 8192; header name an RFC 7230 token, refusing Host, Content-Length, Content-Type, Accept, Mcp-Session-Id, Connection, Transfer-Encoding, Cookie, Authorization.

`admitServerUrl(url, lanAllowed)` (reuses `admitHttpUrl`, mcp.ts:558-573): `https:` any host; `http:` loopback always, and with LAN on only private IP literals (10/8, 172.16/12, 192.168/16, 169.254/16, fc00::/7, fe80::/10); host names refused for `http:` beyond loopback (the resolver allows public addresses at any setting, net_policy.rs:144-147); no userinfo; fragment stripped. Checked at save, enable and every listing.

Model (`mcpServerModel.svelte.ts`, S1): liveTarget guards; remove confirms naming referencing workspaces; a URL edit clears `oauth` and the OAuth slots. The invalidation calls are added in S3h (b, Stages).

Starters: DeepWiki `https://mcp.deepwiki.com/mcp`; `npx -y @modelcontextprotocol/server-filesystem@<exact version> <folder>` (desktop-only; version fixed at S5). Copying makes an ordinary record with `starter` and a fresh `rev`.

Req token reason: a pre-T5 build keeps the field on saves (split.ts:62) but its `.bin` import replaces the database and would drop it; the token makes that build read-only, refusing the import.

### b. Workspace enable (S1; invalidation wiring S3h)
- `enabledMcp?: McpRef[]`, `McpRef = {id, hash, at, ...unknown}` (workspaceConfig.ts:29-37); `v` stays 1. `classifyConfig` (workspacePolicy.ts:37-57) adds the array check; malformed means deny-all. `enabled.mcp` in the view (:140, :157, :189).
- Mutators: `enableMcpServer`, `removeMcpServer(index, expected)`, `acceptMcpChange`.
- `resolveMcpRefs`: `ok`, `changed` (badge), `missing`, `unreadable`. Run-time: `desktop-only`, `needs-lan`, `needs-secret`, `needs-sign-in`.
- File ownership (E-b): S3h adds the `invalidateServerClients` calls to model edit and remove (`mcpServerModel.svelte.ts`) and to workspace disable (`workspaceConfig.ts`), with that part of T10. Before S3h no client exists, so nothing needs invalidating. S2b adds sign-out's call.

### c. Slots at rest and in travel (S2a)
- In-place vault writes reach a save: settle (keyVaultStore.svelte.ts:400-421), leave flush (:429-457), boot wrap and staged apply with `markBootWrite` (:519-562, :695-736) act on the live `DBState.db` (database.svelte.ts:807-812); effect 6a snapshots `utilityMcpServers` (dbChangeEffects.svelte.ts:261-275); the boot window uses `markBootWrite` (bootWindow.ts:33-60).
- `VaultHost.findConnection`/`listConnections` (keyVaultStore.svelte.ts:27-32) return `KeyCarrier = {id, name, key, keyWrapped?}`; vaultBoot.ts:43-44 lists `[...storedConnections(db), ...mcpSlotCarriers(db)]`. `mcpSlotCarriers` returns live slots of readable records, skipping repeated record ids and carrier ids already seen.
- That path covers pending write and verified swap, leave flush, boot unwrap, boot wrap of plain values, staged restore apply and wrap, export snapshot and `vaultKnownPlaintexts`.
- keyAccess carrier readers (keyAccess.ts:23-53) and their keyVaultStore counterparts take `KeyCarrier`; connection call sites type-check unchanged.
- `${NAME}`-only slot values are refused (keyVaultStore.svelte.ts:507-511).
- Connection-only: `.bin` key translation (exportKeys.ts:38-59) untouched; notifier wording splits on `mcp:`; `liveRtbExportKeys` (exportKeys.ts:115-119) passes the carrier union (one joint confirm); staging keyed by envelope (restoredKeys.ts:1-50), no `.rtb` format change.
- Known limit: slots of an unreadable record are not carriers (MC-350 forbids rewriting them; workspaceConfig.ts:15-17); a newer record's staged lines restored into an older build are dropped.
- Undecryptable slots follow MC-3074/3076; a #495 note names MCP slots.
- secretFields: `[].secrets[].key` and `[].secrets[].keyWrapped` excluded; `[].oauth.{clientId, tokenUrl, url}` notCredential. Settings-only `.rtb` (settingsFields.ts:189-213) and share export `keyToRemove` (SettingsExportButtons.svelte:50-57) drop the field.

### d. HTTP run path (S3h)
Scheme (`workspaceServerUrl.ts`, pure): entryId `^[A-Za-z0-9-]{1,64}$`, defHash 64 hex. `baseCapability` (toolCapability.ts:196-204): `wsmcp:stdio/` is `stdio-call`. `getModuleMcpEntries` (modules.ts:1048-1058) drops `wsmcp:`. `createMCPClient` (mcp.ts:117-298) refuses `wsmcp:http/`, so no registry path, Playground or `callMCPToolByUser` can build one.

O1 library transport (`process/mcp/libraryTransport.ts`), behaviour contract:
- T-1 Every network request a library client makes goes through it: MCP requests, the SSE GET, and later every OAuth request. `MCPClient` gets an injected send option; without it the class calls `untrustedNativeFetch` exactly as today (MC-175).
- T-2 The transport, not the client, attaches slot headers and any bearer value; the client never holds them.
- T-3 A server request leaves only for the pinned origin of the record's URL, with no userinfo; anything else fails the connection. The URL checked is the URL sent. This applies to every library client, slot-bearing or not, so the SSE endpoint is covered however it was built.
- T-4 Requests to any other origin (OAuth endpoints, once they exist) never carry slot headers.
- T-5 The transport sets the RD flag on every request of every library client (RD2) and on every OAuth request, and `redactHeaders` on every request of a secret-carrying server and every OAuth request; callers cannot set or clear them.
- T-6 Terminal close: after close no request starts, in-flight ones are aborted and their responses discarded, and the client can never be revived. Run end, Stop, budget expiry, invalidation and sign-in end call close.
- T-7 `MCPClient` options for library clients are exactly the transport and `oauth: 'off'`. Today the constructor takes only `{accessToken, debug}` (mcplib.ts:176-184) and a 401 in `handshake()` calls `oauthLogin`, which asks the helper consent (:647-648, :710-713); so the `oauth` option is a second constructor option, whose default keeps today's module behaviour.

O2 entry epoch (in `runServerClients.ts`): every asynchronous operation on an entry records the epoch when it starts and discards its result when the epoch differs at settle. `invalidateServerClients(entryId)` bumps the epoch and closes every live client of the entry; edit, remove, disable (S3h) and sign-out (S2b) call it.

Run-owned clients (`runServerClients.ts`): `WeakMap<ToolLoopState, Map<url, Entry>>` plus a `live` set. `createRunServerClient` (called only by the listing), `getRunServerClient` (only `dispatchToClient`, never creates), `endRunServerClients` (Utility `finally` beside `endAllowance`; closes every client of the run). A run client and its transport enter `live` at construction, before the first send; invalidation, Stop and budget expiry therefore close creations still pending, and no request starts after the event. A settling creation is closed and not stored when: its run ended; Stop fired; the listing budget expired; the entry's epoch changed.

Listing (`runServerTools.ts` `listWorkspaceServerTools({mode, workspaceId, toolLoop})`):
- Owner order (E-a): the run creates `toolLoop` and assigns the allowance owner before the listing's first await, then lists, then calls `advertisedFor`. Today `advertisedFor` runs before `newToolLoop` (utilityConversation.svelte.ts:1061-1063), so the order changes; `endRunServerClients` then runs on every exit, Stop or throw during listing included.
- Resolve refs; check admission and platform (`stdioSpawnRefusal`, mcp.ts:110-115). HTTP servers in parallel under one 20 s network budget; stdio one at a time (e). The run signal is checked after every await that waits on the user. A failure lists nothing for that server and adds one notice.
- Caps and collision skips follow the workspace's ref order, not settle order (E-e).
- Runs before workspace text is read; suppression is already registered (:1122-1135).

Server text (Q5, `serverToolText.ts`): name `^[A-Za-z0-9_-]{1,64}$`; description stripped of control and bidi characters, cut to 1024; `inputSchema` a plain object of at most 16 KiB; 64 per server, 128 per run; `annotations` ignored. Result cap `wsmcp:` only, 64 KiB text, non-text parts one note. `advertisedFor` (advertisedFor.ts:24-31) gains `servers?`, used only with a workspace.

Client construction: recompute defHash against the ref, skip on mismatch; read slots via `connectionKey(slot)` into the transport only; the client stays `oauth: 'off'` for good (no `oauthLogin`). Until S2b a 401 is a notice, with no helper consent, no helper request and no `authRefreshes` write (T41); from S2b, N3's refresh on a 401 is done by the entry's token owner through the transport (O3), never by the client. Run clients hold no token and no refresh logic.

LAN: `network/mcpServerNetworkConsent.ts`, `consent/mcp-server-network.json` `{v:1, servers:{<entryId>:{<originHash>:{at}}}}`, keep-unreadable as privateNetworkConsent.ts:20-66; never in a record, `.rtb` or `.bin`; enabling warns, cancel writes nothing; `allowPrivate = global || host === privateHost`, set by the transport.

RD (reqwest 0.12.28 strips only Authorization, Cookie, Proxy-Authorization, WWW-Authenticate on cross-host redirects and re-sends reusable bodies on 307/308): Rust `NetPolicy` (src-tauri/src/net_policy.rs:30-33, `deny_unknown_fields`) gains `#[serde(default)] same_origin_redirects: bool`, so `{allowPrivate}` still parses; `build_client`'s redirect policy (src-tauri/src/streamed_fetch.rs:822-830) refuses, when set, an attempt whose scheme, host or port differs from the previous URL's, with a named error. JS `NativeInternal.nativePolicy` (globalApi.svelte.ts:1687) gains optional `sameOriginRedirects`, set only by the transport, never read from `arg` (:3165-3166). Same path on desktop and Android (:3158-3166).

Fetch-log redaction: `NativeInternal` gains optional `redactHeaders`, set only by the transport; `addFetchLog` (globalApi.svelte.ts:3054-3062) redacts those header values whatever their length or name.

### e. stdio owner kind (S3s)
- `admitWorkspaceStdio({workspaceId, workspaceName, serverName, spec, spawnHash, signal})` in stdioApproval.ts, separate from `admitStdio` (:140-167). Owner `ws:<workspaceId>` in the v1 file (:8-17); no format change. Module and workspace rows never admit each other (tags `risu-mcp-stdio/1`, stdioSpec.ts:65, versus `risu-mcp-spawn/1`).
- `spawnHash = sha256(['risu-mcp-spawn/1', defHash, secret env sorted as [UPPERCASE name, value]])`; a changed secret value asks again. MC-883 Q3 puts env in the hash (Maintainer-Context.md:18890); Q6 is "no `.bin` warning" (:18892).
- Admission first: for `wsmcp:stdio/`, `ensureMCP` requires `wsRun` (bound workspace, URL advertised or listed), rechecks defHash and calls `admitWorkspaceStdio` for that run's workspace, all before the `MCPs[url]` lookup. A live client started for A is never handed to B without B's approval.
- The spawn uses exactly the admitted spec; a spawn that settles under a changed epoch is killed and not registered (O2).
- Signal: checked after the consent resolves and before `Command.create`; an accepted answer is stored but nothing spawns that run. A waiter whose signal fired stops waiting; nothing is destroyed for another waiter.
- Restore clear: `clearWorkspaceStdioApprovalsForRestore()` beside `clearToolGrantsForRestore` (rtbBootRestore.ts:141, rtbRestoreInstall.ts:95); an unwritable file means `ws:` rows are ignored for the page and named in the notice; module rows untouched. An imported ref is inert until approved on this device.
- Decline memory per page with "Ask again". Prompt names workspace and server, shows command, args and plain env (code names always plain), secret env as `NAME = (secret)`. `auditSpawnDecision` (toolAudit.ts:615-617) gains `ws`, written after an answered prompt (module and workspace).

### f. Gate (S4; toolAuthorize.ts:237-427)
- Predicate `mayHoldAlwaysGrant(url)` = classified internal URL or a parsed `wsmcp:` URL (pure; toolGrants.ts:24 imports no storage). Used in the binding (:276), `addToolGrant` (toolGrants.ts:332-335) and `viewEntry` (:190-207).
- Flags (toolCapability.ts:69-70): `network-mcp` and `stdio-call` get `always:true`; `autoApprove` stays false.
- Refusals for `wsmcp:` before the deny list and any cover: no `toolLoop.workspace`; `advertised` undefined (:245-246); definition recheck: record present and readable, the bound workspace's ref still enabled, current defHash equal to the URL's, else "server changed; start a new reply", no dialog, audit `why: unadvertised`.
- Dialog: `serverKey = null`; `action []`; `offerAlways = grantable && toolGrantsOffered()`; `offerRun` with `runClass = cap` (alert.ts:29 widens); button "Allow this server for this reply". Allowance key `${workspaceId}|${url}|${cap}` (toolAllowance.svelte.ts:17-19).
- Audit-first: `covered(src)` (:286-304) requires the awaited entry for `wsmcp:` when `src` is `grant` or `run`; failure means the dialog asks.
- R8: defHash in the grant URL; settings rows with an old hash or missing entry show "no longer applies". Deny lists unchanged.

### g. OAuth: contract and deferral (S2b, own plan and Gate 1; OG)
- S1 reserves `oauth` and the two OAuth slot uses (a); no non-test writer before S2b (T51).
- Run clients stay `oauth: 'off'` for good (no `oauthLogin`). Until S2b a 401 is a notice (T41, S3h); from S2b, N3's refresh on a 401 is done by the token owner through the transport (O3), never by the client. No run starts an interactive sign-in (N3).
- O3 contract the OAuth plan must meet: one token owner per entry; refresh single-flight; access token in memory only; any rotation or registration write refused when the entry's epoch changed or `oauth` is gone; the transport obtains the bearer from the owner (T-2); every OAuth request goes through the transport (T-1, T-4, T-5); `mcpOAuthStore` binds a token to `oauth.url === record.http.url` (I9); never writes `authRefreshes`; OAuth writes never mint `rev`; sign-out clears `oauth` and slots and calls `invalidateServerClients`.
- Required inputs of the OAuth plan: the OAuth tests and mutants in "OAuth plan inputs" below; device rows D8 and D9b; a disposition for each item there.

### Stages
| stage | content | reviewer (contract) | locale | device |
|---|---|---|---|---|
| S1 | record, reader, reserved OAuth fields, defHash, `rev` matrix, write order, CODE_ENV_NAMES, limits, admission, starters, db type, token, `.bin`/settings/share exclusion, secretFields, `enabledMcp`, view, mutators, resolve | opus (save-format, persisted-read-write) | leave-out label, `configured` | D1 |
| S2a | KeyCarrier host union, keyAccess widening, `mcpSlotCarriers`, notifier, `.rtb` carrier union, restore and boot wrap | opus (security-boundary, save-format) | re-entry wording | D5, D6, D6b |
| S3h | scheme, module filter, `createMCPClient` refusal, transport (O1) and mcplib send option, epoch (O2), run-owned clients, invalidation wiring, owner order, listing, caps, advertisedFor, LAN consent, RD JS and Rust with tests, `redactHeaders`, `oauth:'off'`, result cap | opus (security-boundary: network, untrusted text, native policy) | notices, LAN warning | D2, D3, D9 |
| S3s | `admitWorkspaceStdio`, spawnHash, admission-first `ensureMCP`, admitted-spec spawn, epoch kill, signal rule, restore clear, prompt, `auditSpawnDecision` | opus (security-boundary: spawn consent) | consent text | P1 |
| S4 | flags, predicate, refusals incl. definition recheck, dialog, allowance, audit-first, list rows | opus (security-boundary) | run button, chip | D4, P2 |
| S2b | OAuth: own plan and Gate 1 after S4 (advisor challenge if expensive to reverse); file list provisional | opus | sign-in notices | D8, D9b |
| S5 | library page, editor, LAN warning, sign in/out, starters, workspace section, Ask again, desktop-only marking | Sonnet + translator | UI | D7, P3 |

- Order S1 -> S2a -> S3h -> S3s -> S4 -> S2b -> S5, all tier 2. S5 merges only after S2a, S3s, S4 and S2b (OG; without S3s stdio entries would never list).
- S3 before S4: the dialog stays the stricter third-party one (toolAuthorize.ts:276-279, 324) but offers server-for-conversation until S4; the S3h handoff says so.
- T51 at every Gate 2 until S5: no non-test writer of records, refs or OAuth fields. Record v1 is provisional until S5 merges (MC-011); the OAuth plan may still reshape `oauth` and the OAuth slot uses.
- Conflicts: S4 with #1265 S5; S3h with #1271 S1/S2 (utilityConversation.svelte.ts, en.ts, locales). Each stage carries an MC file, a STAGE_HANDOFF, en.ts and 7 locales, and pastes the stage amendments it owns.

### Persisted format
| item | where | req token | migration | older build | .rtb | .bin |
|---|---|---|---|---|---|---|
| `utilityMcpServers` (incl. reserved `oauth`, OAuth slots) | config root | `mcp-servers` (raised while non-empty, never lowered) | none | read-only (refuses the dropping import); may export it (Q9) | full: carried plus envelope lines; settings-only: excluded | deleted; leave-out named before export; import keeps the page's field |
| `enabledMcp` | type 28 `ws` | none | none | kept | carried | `configured` names MCP |
| `consent/mcp-stdio-approvals.json` | v1, `ws:` rows by spawnHash | n/a | none | keeps rows | not carried; `ws:` rows cleared on restore | no |
| `consent/mcp-server-network.json` | new v1 | n/a | none | ignored | no | no |
| grants v2 / audit | `wsmcp:` rows | n/a | none | stale (predicate) | grants cleared on restore | no |
| `NetPolicy.sameOriginRedirects`, entry epoch | IPC payload / memory only | n/a | n/a | n/a | n/a | n/a |

GC none. Fast-forward: config-root merge (T-FF). Dirty tracking: new-array assigns; vault in-place writes reach effect 6a.

### Interfaces
| ticket | consumes | gives |
|---|---|---|
| #1265 | classes, gate, grants, allowance, audit, `describeServer`, `admitStdio` | `always:true`; predicate; `wsmcp:` audit/describe; definition recheck; allowance URL key; audit-first; `auditSpawnDecision(ws)`; run class |
| #1266 | `conversation`, budget, `storedStep` | result cap |
| #1267 | config, view, mutator pattern, leave-out, WorkspaceManager | typed `enabledMcp`, `enabled.mcp` |
| #1271 | `advertisedFor`, suppression | Hybrid S1 creates the loop state before listing, calls `listWorkspaceServerTools`, and `endRunServerClients` in its `finally`; acceptance row for #1271 S1's Gate 1: a Hybrid run lists, gates and closes `wsmcp:` clients as Utility does (SA4) |

## Expected files
- S1: new `process/mcp/library/{mcpServerRecord,mcpServerHash,mcpServerModel.svelte,mcpStarters}.ts`; `storage/database.svelte.ts`; `storage/store2/format/versions.ts`; `storage/store2/codec/{manifest,split}.ts`; `drive/{backuplocal,binLeaveOut,storeImport}.ts`; `setting/dataLeaveOutSheet.ts`; `storage/store2/legacy/{importTree,importStream}.ts`; `drive/rtb/settingsFields.ts`; `secretFields.ts`; `src/lib/Setting/Pages/Advanced/SettingsExportButtons.svelte`; `process/utility/workspace/{workspaceConfig,workspacePolicy}.ts`.
- S2a: `connections/{keyVaultStore.svelte,vaultBoot,keyAccess}.ts`; `drive/exportKeys.ts`; `process/mcp/library/mcpServerModel.svelte.ts`.
- S3h: new `process/mcp/{workspaceServerUrl,serverToolText,runServerClients,libraryTransport}.ts`, `process/utility/runServerTools.ts`, `network/mcpServerNetworkConsent.ts`; `process/mcp/{mcp,mcplib,toolCapability,toolAudit,toolApproval}.ts` (mcplib: the send and `oauth` constructor options only, both defaulting to today's behaviour; T63 guards the defaults); `process/modules.ts`; `network/untrustedFetch.ts`; `globalApi.svelte.ts`; `process/utility/{advertisedFor,utilityConversation.svelte}.ts`; `process/mcp/library/mcpServerModel.svelte.ts` and `process/utility/workspace/workspaceConfig.ts` (invalidation calls); `src-tauri/src/{net_policy,streamed_fetch}.rs`.
- S3s: `process/mcp/{stdioApproval,stdioSpec,mcp,toolAudit}.ts`; `drive/{rtbBootRestore,rtbRestoreInstall}.ts`.
- S4: `process/mcp/{toolAuthorize,toolCapability,toolAllowance.svelte,toolGrants}.ts`; `alert.ts`; `ToolApprovalPrompt.svelte`; the chip; `WorkspaceToolGrants.svelte`.
- S2b (provisional, its plan decides): new `process/mcp/library/mcpOAuthStore.ts`; `process/mcp/{mcplib,libraryTransport,runServerClients}.ts`; `process/mcp/library/mcpServerModel.svelte.ts`.
- S5: `src/lib/Utility/{WorkspaceManager,WorkspacePicker}.svelte`; new `McpServerLibrary.svelte`, `McpServerEditor.svelte`, `McpServerSheet.svelte`.
- Not touched: unit types, golden vectors, `.rtb` names and side ids, Kotlin, grants and approvals formats, `authRefreshes`, src-tauri outside the two files.

## Invariants and compatibility
- I1: No workspace, no HTTP client (run-owned only; `createMCPClient` refuses `wsmcp:http/`). No stdio client or slot read without `wsRun`.
- I2: Tools are fixed before workspace text is read.
- I3: Always and this reply only under the predicate; covered calls write audit first.
- I4: A user edit, re-entry included, mints `rev`. After invalidation, run end, Stop or budget expiry, no request of an affected client starts, an in-flight response is discarded, and nothing from it is stored, registered or written. A request already on the wire may complete at the server. The gate refuses a `wsmcp:` call whose definition or ref changed since listing. Restore clears grants and `ws:` approvals.
- I5: No spawn without `ws:<id>` plus spawnHash approval, after Stop, off desktop, or under a changed epoch; a live stdio client needs the current workspace's admission.
- I6: LAN only with consent; cleartext beyond loopback only to private IP literals; every request a library client builds (configured URL, SSE endpoint, any later URL) leaves only for the pinned origin; no library client follows a cross-origin redirect (RD2).
- I7: No secret or token in `.bin`, `authRefreshes`, audit, dialog, step, notice, URL, defHash, grant key, share export or fetch log.
- I8: Unreadable data is kept, never offered, never rewritten (MC-350).
- I9: A token minted for URL X is never sent to URL Y (enforced by O3 in S2b).
- I10: A library client sends only through its transport.
- Compatibility: MC-175 (module clients keep today's calls, T63), MC-223, MC-774, MC-3074/3076, MC-350, MC-697 (bounded patch path).

## Acceptance scenarios
- A1 (S1): library CRUD, starters, reader rules, `rev` matrix, reserved OAuth fields kept.
- A2 (S1): `.bin` leave-out named; no field; import keeps.
- A3 (S1, S2a): full `.rtb` carries; settings-only and share export do not.
- A4 (S1): enable; malformed `enabledMcp` is deny-all.
- A5 (S3h, S4): listing before instructions; once / this reply / always / deny; always covers after audit; unwritable log means a dialog; edit means ask; A to B to A means ask.
- A6 (S3h, S4): module MCPs unchanged; module `wsmcp:` URL gets nothing; Playground cannot reach a library server.
- A7 (S3s): stdio consent; A versus B; a secret-value restore asks; Stop during consent means no spawn; B reusing A's live client asks; after a restore every workspace stdio server asks; an edit during the spawn window leaves no registered process.
- A8 (S3s): off desktop, marked, nothing asked.
- A9 (S3h): LAN and global toggle; public or host-name `http:` refused; restore never arms LAN.
- A10 (S3h): Q5 caps in ref order; an SSE endpoint on another origin fails the connection and gets no slot header.
- A11 (S3h, S3s): Stop or budget; every run client is closed at run end, Stop or throw.
- A12 (S2a): Android wrap, cross-device restores, boot wrap, undecryptable confirm.
- A13 (S2b): defined by the OAuth plan from its inputs list.
- A14: Hybrid equals Utility. A15: the deny list refuses first.
- A16 (S3h, S4): after a mid-run edit, removal or disable following "this reply" or always, no request to the old definition starts and any in-flight response is discarded.
- A17 (S3h): a secret-carrying server redirecting to another host fails with the named error; its slot header is never sent there; a secret-less library server redirecting to another host fails with the same named error (RD2); a same-origin redirect follows.

## Required tests
Classes: RR regression reproducer (pre-fix base origin/main ca0f9cd8d, failing on the intended defect through existing exports); CG compatibility guard (passes before and after); NM new-module guard (no valid pre-fix run; mutants falsify it); DX diagnostic. All RR rows are DESIGNED, NOT DEMONSTRATED. Fixtures (MC-329): records from the S1 writer; a "newer build" record is writer output plus a labelled hand-added key; `.rtb`/`.bin` files from the real export paths (rtbExportKeys.test.ts, rtbExportSkillLibrary.test.ts, backuplocal tests); restore fixtures from a real export; transport tests use a recording transport plus a global fetch mock.

| id | scenario | class | pre-fix base and expected failure | fixture / file |
|---|---|---|---|---|
| T1 | reader rules incl. `node_options`, `Path`, `Ld_Preload` as secret (unreadable), case-insensitive env uniqueness, duplicate slot names, reserved OAuth fields kept | NM | n/a | mcpServerRecord.test.ts |
| T2 | defHash changes per field and `rev`; no secret or OAuth input changes it | NM | n/a | mcpServerHash.test.ts |
| T3 | `.bin` drops the field (canaries absent); leave-out named | RR | ca0f9cd8d: `exportCopyOf` spreads the db (backuplocal.ts:274-275) | backuplocal harness |
| T4 | `.bin` import keeps the page's field | RR | ca0f9cd8d: field lost | storeImport.svelte.test.ts |
| T5 | split raises the token, never lowers it | RR | ca0f9cd8d: token missing | split tests |
| T6 | settings-only exclusion | CG | passes before | settingsFields.test.ts |
| T7 | secretFields slot paths | CG | n/a | secretFields.test.ts |
| T8 | classifyConfig `enabledMcp:'x'` unreadable | RR | ca0f9cd8d: readable | workspacePolicy.test.ts |
| T9 | `enabled.mcp` true | RR | ca0f9cd8d: absent | workspacePolicy.test.ts |
| T10 | mutators: refusals, unknown keys, new object (S1); disable and remove invalidate (S3h part) | NM | n/a | workspaceConfig.svelte.test.ts |
| T11 | advertisedFor `servers` input | RR | ca0f9cd8d: ignored | advertisedFor.test.ts |
| T12 | baseCapability `wsmcp:stdio/` | RR | ca0f9cd8d: network-mcp | toolCapability.test.ts |
| T13 | advertised `wsmcp:stdio/` with approval spawns; without approval, workspace or advertisement `Command.create` 0; `wsmcp:http/` gets no client from any registry path | RR (stdio); CG (http part passes before) | ca0f9cd8d: "Invalid MCP URL", no spawn when approved | mcp tests, shell mock |
| T14 | `ws:A`/`ws:B`/module isolation | NM | n/a | stdioApprovalStore.test.ts |
| T14b | restored record differing only in a secret env value prompts again | NM | n/a | real restore fixture + shell mock |
| T15 | approvals file stays v1 | CG | n/a | stdioApprovalStore.test.ts |
| T16 | spawn audit with `ws`, module entries too | RR | ca0f9cd8d: no entry | toolAuditStore.test.ts |
| T17 | `wsmcp:` view offers always and run, no server, `action []`; module http with workspace bound offers neither | RR | ca0f9cd8d: no always or run | toolAuthorizeWorkspaceMcp.test.ts |
| T18 | always covers the same hash; another hash shows the dialog | RR | ca0f9cd8d: not saved (toolGrants.ts:333) | same |
| T19 | flags pin | RR | ca0f9cd8d: always false | toolCapability.test.ts |
| T20 | this reply per server; revoked audit carries the URL | RR | ca0f9cd8d: no run offer | toolAllowanceGate.test.ts |
| T21 | `wsmcp:` without workspace or with undefined `advertised` refused | RR | ca0f9cd8d: dialog | toolAuthorize tests |
| T22 | deny by class or name first | CG | n/a | toolAuthorize tests |
| T23 | auditServer/describeServer for `wsmcp:` (bidi escaped); canaries absent | RR (auditServer) | ca0f9cd8d: `invalid` | toolAudit.test.ts, toolApproval.test.ts |
| T24 | privateHost origin only; global OR; unreadable consent = off | NM | n/a | consent tests |
| T24b | public http and `nas.local`/single-label refused even with LAN; `192.168.1.2` admitted | NM | n/a | admitServerUrl tests |
| T25 | restore never arms LAN | NM | n/a | restore fixture |
| T26 | Q5 caps and collision skips in ref order (first ref's listing settles last); result cap `wsmcp:` only | NM + CG | CG: module result unchanged | serverToolText, runServerTools |
| T27 | Stop during HTTP listing: run map empty, late creation closed | NM | n/a | runServerClients, fake clock |
| T27b | Stop while consent open, accept after: `Command.create` 0, approval stored | NM | n/a | shell mock |
| T27c | consent answered after 20 s still lists | NM | n/a | fake clock |
| T28 | slot write on `vault`: pending, verified swap, leave flush | CG + NM (host union) | n/a | exportKeys.svelte.test.ts pattern |
| T29 | `.rtb` lines for MCP slot envelopes; one joint confirm; decline writes nothing | RR (export) | ca0f9cd8d: no line | rtbExportKeys.test.ts |
| T30 | fetch log redacts long slot values and a short slot header value under a non-secret name | RR | ca0f9cd8d: value logged | fetch-log tests |
| T31 | suppression and order | CG | n/a | utilityConversation test |
| T32 | Hybrid equals Utility | NM | n/a | runServerTools tests |
| T33 | the transport and its lower fetch path (the one that sets `sameOriginRedirects` and `redactHeaders`) unreachable from plugin surfaces | CG | n/a | gateBypassInventory.test.ts |
| T39 | module with a `wsmcp:` url: no client, fetch, slot read or consent | NM | n/a | mcp tests |
| T41 | library client 401: notice, no helper consent or request, no `authRefreshes` write | NM | n/a | mcplib + recording transport |
| T42 | restore `{w}`/`{p}` on `vault` wrapped, record kept; `{p}` on `none` plain | NM | n/a | restoredKeys.svelte.test.ts |
| T43 | plain slot wrapped at next boot on `vault` | NM | n/a | keyVault mock |
| T44 | `addToolGrant` refuses https and `stdio:` URLs, accepts `wsmcp:` | CG (refusals) + NM | n/a | toolGrantsV2.test.ts |
| T45 | `viewEntry`: `network-mcp` row on an https URL stale after the flip | NM | n/a | toolGrantsV2.test.ts |
| T46 | `rev`: user edit and typed re-entry mint; wrap-swap, restore-apply, boot-wrap, oauth-write, sign-out, rename do not | NM | n/a | model tests |
| T47 | code-selecting names refused as secret, case variants included; consent shows them plain | NM | n/a | model, stdioSpec tests |
| T48 | SSE endpoints `@other.host/x`, `.other.host/x`, `:8443/x` fail the connection; `//other.host/x` is sent only to `https://<origin>//other.host/x` (or fails); assertions on the URL actually sent: in every case no request to another origin and no slot header there; `/x` works | NM | n/a | mcplib + recording transport |
| T49 | share export has no `utilityMcpServers` | RR | ca0f9cd8d: key present | SettingsExportButtons logic test |
| T50 | grant- and reply-covered `wsmcp:` call with an unwritable log: dialog, `audit-unwritable` | NM | n/a | toolAuditGate.test.ts |
| T51 | no non-test writer of records, refs or OAuth fields until S5 (OAuth fields until S2b) | DX | n/a | inventory grep test |
| T52 | reqwest cross-host handling recorded (headers and 307/308 bodies follow) | DX | n/a | S3h evidence note |
| T54 | mid-run edit, removal, disable after an allowance and after a grant: gate refuses (`unadvertised`); no request to the old URL starts after the edit | NM | n/a | toolAuthorizeWorkspaceMcp.test.ts + runServerClients |
| T55 | B reusing A's live stdio client: B's consent asked; decline hands nothing out | NM | n/a | mcp tests, shell mock |
| T56 | Rust: flag refuses a cross-host attempt, follows same-origin; without it unchanged; `{allowPrivate}` alone parses | NM (Rust) | n/a | net_policy.rs / streamed_fetch.rs tests |
| T57 | the transport sets `sameOriginRedirects` on every request of every library client, secret-less included (RD2), and `redactHeaders` on every request of a secret-carrying server; never from `arg`; `untrustedNativeFetch` and plugin paths never set them | NM + CG | CG: existing payload unchanged | libraryTransport, untrustedFetch tests |
| T58 | `endRunServerClients` in the `finally` closes every client on success, error and Stop, including Stop during listing (loop state created before the listing) | NM | n/a | utilityConversation test |
| T59 | restore clears `ws:` rows, keeps module rows; unwritable file means rows ignored, notice names it | NM | n/a | restoreClearsToolGrants.test.ts pattern |
| T60 | invalidation kills the registry stdio client of the entry and removes its URL from `MCPs` and `registry`; disable then re-enable without an edit respawns under admission | NM | n/a | mcp tests, shell mock |
| T61 | close during a pending `initialize`: from the close on, zero sends (no `notifications/initialized`, no `tools/list`), nothing stored | NM | n/a | runServerClients + recording transport |
| T62 | streamable handshake, SSE fallback, tool list, call and 401 of a library client: zero direct fetch calls | NM | n/a | recording transport + global fetch mock |
| T63 | a module client without the send and `oauth` options makes the same calls as today, OAuth path included | CG (passes before and after) | n/a | mcplib tests |
| T64a-d | a creation pending at (a) run end, (b) Stop via the run signal, (c) budget expiry via the budget timer, (d) an epoch bump via `invalidateServerClients`: zero sends after the event while pending, and on settle it is closed and not stored | NM | n/a | runServerClients, fake clock |
| T65 | the transport refuses a server request to another origin or with userinfo and attaches no slot header to it | NM | n/a | libraryTransport tests |
| T66 | a stdio spawn settling after an epoch bump is killed and not registered | NM | n/a | mcp tests, shell mock |
| T-FF | config-root merge | CG | n/a | fast-forward tests |

## Mutants to kill
- Gate: M1 binding for any non-internal URL (T17); M2 grant URL without defHash (T18); M3 refusals removed (T21); M4 allowance per class (T20); M5 server answer for `wsmcp:` (T17); M21 `autoApprove:true` (T19); M29 `addToolGrant` accepts any URL (T44); M35 `viewEntry` ignores the predicate (T45); M37 audit-first skipped for a grant cover (T50); M41 skipped for a run cover (T50); M44 cover with a mismatched hash or ref (T54).
- Clients and stdio: M6 admission-first skipped, or a run client built for a non-admitted server (T13, T27); M23 an unlisted `wsmcp:` URL obtains a client (T13, T27); M7 module approval admits a workspace spawn (T14); M8 workspace key by `stdioSpecHash` (T14); M30 approval key ignores secret env (T14b); M31 module `wsmcp:` URL kept (T39); M34 no abort check between consent and spawn (T27b); M43 live stdio client returned before the check (T55, T54); M47 `createMCPClient` builds `wsmcp:http/` (T13); M48 `endRunServerClients` missing (T58); M51 restore leaves `ws:` rows (T59); M52 invalidation without killing the stdio client (T60); M53 invalidation, run end or budget use a reset instead of the terminal close (T61, T64); M58 one `MCPClient` call site bypasses the transport (T62); M59 creation settle ignores the epoch (T64d); M61 stdio spawn settle ignores the epoch (T66); M62 loop state created after the listing (T58); M63 caps in settle order (T26).
- Network: M9 privateHost on every host (T24); M10 LAN read from the record (T25); M11 non-loopback or host-name http admitted (T24b); M39 SSE origin unchecked (T48); M56 check and send use different URLs (T48); M60 transport sends to another origin or with userinfo, or attaches slot headers there (T65); M49 Rust ignores the flag (T56); M50 flags read from `arg` (T57).
- Persistence and record: M12 `.bin` keeps the field (T3); M13 import drops it (T4); M14 secret or OAuth in defHash (T2); M15 auditServer leaks (T23); M16 secretFields removed (T30, T7); M17 slots not in the export union (T29); M18 classifyConfig ignores `enabledMcp` (T8); M19 nested unknown key accepted (T1); M33 slots absent from host lists (T42, T43); M36 `rev` minted wrongly or not on edit or re-entry (T46); M38 code-selecting env accepted as secret (T47); M40 share export keeps the field (T49); M46 case-sensitive names or uniqueness (T1, T47).
- Run path: M20 listing after instructions (T31); M22 result cap on module MCP (T26); M24 library client writes `authRefreshes` (T41).

## OAuth plan inputs (OG; required tests, mutants and items for the S2b plan)
- Reproducers and guards to plan: URL edit then 401 sends no refresh POST, `needs-sign-in` (F4; M32); UI sign-in writes `oauth` and slots, `authRefreshes` unchanged, module OAuth still pushes (M24); refresh from slot, rotation saved, defHash unchanged, always still covers (M26); write refused after a definition change or removal (M25); bearer or header slot means no OAuth (M27); `.rtb` lines include OAuth slot envelopes (M28); a run whose refresh fails opens no helper consent, skips the server with a notice and lists the others (N3; M42); sign-out then the next call is refused and the next run sends no old Bearer (N3; M45); two concurrent listings make exactly one refresh POST, and Stop then resend during a pending refresh makes one (round 3 S3a; M54); sign-out while a refresh is pending leaves the slot empty, `oauth` absent and no request with the new token (S3b; M55); refresh and token exchange answered 307 to another host: the second host receives no POST (S4; M57).
- Devices: D8, D9b.
- Items needing a disposition: discovery document used unvalidated (mcplib.ts:735-737), so registration and token endpoints may be any scheme and host (:741, :799) and the token URL is stored (:825); `authorization_endpoint` handed to `openURL` (:766-775; globalApi.svelte.ts:2394-2410); `state` set (:771) and never compared, code pasted through the helper (:776-797); the helper is a third-party host (:96) and its POST (:781) path; whether restore bumps the epoch; I7 for OAuth request bodies and token responses in the fetch log: `redactHeaders` covers headers only, while `fetchNative` logs the request body (globalApi.svelte.ts:3054-3062) and the response text (:3236-3238) through a known-value redactor, and new tokens are not yet known values (one option: the transport sends OAuth requests with fetch logging off).

## Stage amendments (carried; each stage brief pastes the ones it owns and the hand-back answers met / not met / amendment requested)
1. SA1 (S3h) close mechanics: where the transport keeps its AbortControllers; ending the SSE fallback stream (mcplib.ts:592-601, no signal, no controller) and pending SSE waits (:371-387, :603-619), inside the class without changing module behaviour or by racing each operation against close; whether aborting the page signal ends the native request on desktop and Android (globalApi.svelte.ts:3196-3233 registers a listener; Rust untraced). If it does not, the transport discards the response and "the native request may run to completion" joins the I4 limit. Lead: aborting the request signal calls `abandonNative`, which invokes `cancel_streamed_fetch` (globalApi.svelte.ts:3129-3156, 3196-3202), so a native cancel path exists on Tauri; whether reqwest drops the connection is for the S3h stage Gate 1. Racing each owner operation against close, outside `MCPClient`, is the likely simpler route for pending SSE waits. Acceptance: T61, T62, T64a-d, plus a pending SSE-mode call that ends on close or is raced against it.
2. SA2 (S3h) `NetPolicy { allow_private }` literals (streamed_fetch.rs:1475, net_policy.rs tests) take the new field or a `Default` derive with struct update. Acceptance: T56 compiles and passes.
3. SA3 (S3s) `ensureMCP` passes the exact admitted spec (command, args, plain env, the secret values hashed into spawnHash) to the creation instead of parsing URL text (mcp.ts:185); defHash is rechecked immediately before `Command.create`. Invalidation removes the killed stdio URL from `MCPs` and `registry` (mcp.ts:73-76, 87-96), so a disable then re-enable without an edit (same URL) respawns under admission instead of finding a dead client. A call in flight on a killed process waits until Stop (the stdio custom-transport promise resolves only on a reply, mcplib.ts:313-331; calls are raced against Stop, mcp.ts:436-445): S3s settles it or names it as a liveness limit. Acceptance: T13 and T66 assert the spawned command, args and env equal the admitted spec and a defHash change before `Command.create` spawns nothing; T60 asserts the URL is removed and a re-enable respawns under admission.
4. SA4 (#1271 S1) Hybrid acceptance row as in Interfaces; consider a disposer returned by `listWorkspaceServerTools`, or ending on the run signal.
5. SA5 (S3h) disable invalidation may be scoped to runs bound to that workspace (the run map can hold `wsId`); otherwise the over-broad close stays a named limit. Acceptance: a T54 variant (disable in A leaves B's client open), or the Risks line.
6. SA6 (S3h) re-read reqwest at the `src-tauri/Cargo.lock` version (0.12.28) before relying on the redirect lines. Acceptance: T52.
7. SA7 (S2b) the OAuth plan inputs above, closed in its own Gate 1.

## Risks and trade-offs
- Six opus-reviewed stages; S2b gets its own plan and Gate 1, so OAuth may still reshape the reserved fields (no migration needed before S5).
- One handshake per run per HTTP server; accepted for correctness.
- A request already on the wire completes at the server; only its response is discarded (I4).
- Disable in one workspace closes the entry's clients in every run (SA5).
- The origin pin for every library client makes a legacy-SSE server whose endpoint is on another origin unusable (new feature, MC-011).
- The stdio registry stays shared, behind admission-first, epoch kill, invalidation and restore clear.
- LAN http needs an IP literal or https. Android cleartext unknown (D2, D3).
- A newer record's secrets do not restore into an older build (MC-350). Q9 residual.
- Host-union change touches connection boot paths; connection tests are the guards.
- src-tauri change in S3h, with Rust tests and desktop and Android CI builds.

## Gate record
Supplied by the orchestrator; review and advisor reports are session scratch, summarised here.
| round | reviewer | verdict | outcome |
|---|---|---|---|
| Gate 1 round 1 | opus-reviewer; senior-advisor challenge | [REJECT] (F1-F12); PROCEED WITH AMENDMENTS (A1-A8) | revision 2 |
| Gate 1 round 2 | opus-reviewer | [REJECT] (N1-N5, E1-E8, Simpler path) | mechanism reconsidered: run-owned HTTP clients; revision 3 |
| Gate 1 round 3 | opus-reviewer | [REJECT] (S1-S4, E-a to E-g) | third consecutive reject |
| three-reject escalation | senior-advisor | REVISE UNDER DIRECTION, NO REWRITE (13-item change list) | revision 4 (O1, O2, O3 contract, OAuth deferred per OG) |
| Gate 1 round 4 | opus-reviewer (fresh) | [EDITORIAL] (E1-E8), no substantive finding | E1-E8 applied in place: E1 T48 `//other.host/x` row; E2 in-creation clients in `live`, T61/T64a-d zero sends after the event; E3 two mcplib constructor options; E4 401 wording against N3; E5 OAuth fetch-log item in the OAuth plan inputs; E6 RD2 in A17 and D9; E7 acceptance tests for SA1-SA3, SA5, SA6, stdio URL removal and in-flight liveness (SA3, T60); E8 T33 wording |

Maintainer rulings: MC-7990 to MC-7999 in Agents/mc/1268-plan.md (label map under Rulings).

## Finding dispositions

Earlier rounds: Gate 1 round 3 source-checked the round 1 items (F1-F12, A1-A8, N-I1..3) and round 2 items (N1-N5, E1-E8): all CLOSED and not regressed, rebuttals E3 and E5 ACCEPTED, except F11 (reopened as S1) and the residuals of N1, N2 and N3 (S4, S2, S3), which are answered below.

### Gate 1 round 3
| item | disposition | source check | lands in |
|---|---|---|---|
| S1 SSE endpoint check uses a different URL | ADDRESSED: T-3 pins the origin at the transport for every library client; the URL checked is the URL sent; the formula is removed | mcplib.ts:627-630 REOPENED; experiment by reviewer and advisor | d; T48, T65; M56, M60 |
| S2 `destroy()` does not end a client | ADDRESSED: T-6 terminal close, O2 epoch, the four settle cases, I4 reworded; mechanics carried | mcplib.ts:352-358, 434-440, 944-956 REOPENED | d; T61, T64a-d; M53, M59; SA1 |
| S3 per-run refresh, sign-out race | CARRIED to the OAuth plan (OG) with O3 as contract; "one OAuth refresh per run" removed | mcplib.ts:686-701 REOPENED; utilityRuns.svelte.ts:24-40 REOPENED | g; OAuth plan inputs (M54, M55); SA7 |
| S4 RD misses OAuth POSTs | non-OAuth half ADDRESSED by T-5; OAuth POSTs CARRIED (reproducer, D9b) | mcplib.ts:686, 721, 741, 799 REOPENED; reqwest 0.12.28 body re-send (reviewer) | d; T57; OAuth plan inputs (M57) |
| E-a owner order | ADDRESSED | utilityConversation.svelte.ts:1061-1063, 1239-1248 REOPENED | d; T58; M62 |
| E-b file ownership, S5 precondition | ADDRESSED: invalidation calls and that part of T10 move to S3h; S5 after S2a, S3s, S4, S2b | mcp.ts:282-287 REOPENED | b, Stages, Expected files |
| E-c admitted spec, orphan spawn | ADDRESSED (one rule in e, O2 kill); spec mechanics carried | mcp.ts:183-187 REOPENED | e; T66; M61; SA3 |
| E-d disable invalidates every run | CARRIED as named limit | reviewer | Risks; SA5 |
| E-e caps in ref order | ADDRESSED | n/a | d; T26; M63 |
| E-f Rust literals | CARRIED | reviewer (streamed_fetch.rs:1475) | SA2 |
| E-g Hybrid end | CARRIED to #1271 S1 | reviewer | Interfaces; SA4 |
| Simpler path (wrapper with terminal close, per-entry broker) | ADOPTED as O1 and O2, broker as O3 contract | as S2, S3 | Mechanism decision |
| Mutants M53-M57 | M53, M56 in plan; M54, M55, M57 in OAuth plan inputs; added M58-M63 | n/a | Mutants |

Advisor change list (13 items): 1 scope and amendments, APPLIED (header, Stage amendments); 2 mechanism paragraph, APPLIED; 3 transport T-1 to T-7 with the pin for every library client, APPLIED (d); 4 epoch and settle cases, APPLIED (d); 5 owner order and ref order, APPLIED (d); 6 admitted spec and epoch kill, APPLIED (e); 7 OAuth contract and deferral, APPLIED (g, OAuth plan inputs); 8 I4, I6, I10, APPLIED; 9 invalidation calls moved to S3h, S5 precondition, S2b provisional, APPLIED; 10 tests and mutants, APPLIED (T48, T57, T58, T54, T61-T66, M53, M56, M58-M63; OAuth rows moved); 11 round-3 table, APPLIED, but the earlier-round tables are replaced by an inline summary instead of a pointer to the round 3 review file, because this plan is committed and must not cite scratch; 12 risks, APPLIED; 13 maintainer answer, APPLIED (OG in Rulings).

## Premises
REOPENED this round: mcplib.ts:350-358, 432-440, 586-602, 620-631, 733-742, 764-776, 795-828, 944-956, and the `untrustedNativeFetch` call sites (grep: 7 sends, COMPLETE for the file); mcp.ts:183-187, 280-288; utilityRuns.svelte.ts:24-40; utilityConversation.svelte.ts:1044-1067, 1236-1250; Agents/stages/1265/PLAN.md:280-296.

REOPENED in earlier rounds (unchanged code at ca0f9cd8d): toolAuthorize.ts:120-427; toolGrants.ts:24, 190-244, 325-345; toolCapability.ts:54-78, 196-215; toolAllowance.svelte.ts; alert.ts:28-52, 340-362; ToolApprovalPrompt.svelte:55-79; mcp.ts:40-620; mcplib.ts:170-190; stdioApproval.ts; stdioSpec.ts; modules.ts:1044-1061; abortRace.ts:163-172; request/toolLoop.ts:18-43; advertisedFor.ts; libraryRecord.ts; workspaceConfig.ts:10-50, 200-340; workspacePolicy.ts:1-70, 130-210; keyVaultStore.svelte.ts:20-134, 306-562, 690-744; vaultBoot.ts:14-47; bootWindow.ts:1-60; keyAccess.ts:23-53; connections.ts:23-31; dbChangeEffects.svelte.ts:258-275; database.svelte.ts:807-812; secretFields.ts; android/keyVault.ts; globalApi.svelte.ts:118-162, 1687, 3054-3062, 3158-3166; requestLogRedact.ts:18, 141-144, 240-248; exportKeys.ts; restoredKeys.ts:1-50; entryNames.ts:30-69; rtbRestoreFinish.ts:100-180; rtbExport.ts:1-160; rtbBootRestore.ts:20, 141; rtbRestoreInstall.ts:16, 95; settingsFields.ts:170-230; SettingsExportButtons.svelte:50-57; binLeaveOut.ts; versions.ts; split.ts:62, 105; untrustedFetch.ts; privateNetworkConsent.ts; net_policy.rs:7-33, 144-152, 261-280; streamed_fetch.rs:795-832.

INHERITED FROM SIZING (or reviewers, check noted): audit fields and canaries; #1265 S5 and #1271 S1/S2 unmerged at the base; `.bin` whole-db copy (Gate 1 round 1 verified backuplocal.ts:274-275); importTree replacing the db and the config-root merge (the #1267 plan pattern); MC-883 Q3/Q6 text (Gate 1 round 1); reqwest 0.12.28 redirect.rs and body.rs lines and the Cargo.lock pin (Gate 1 rounds 2-3 and the advisor; not re-read, SA6); utilityConversation.svelte.ts:170-188 early allowance end (Gate 1 round 3); globalApi.svelte.ts:3196-3233 abort listener (advisor, untraced, SA1); Windows env case semantics (reasoning).

## Open items
Open questions for the maintainer: none (Q-RD2 answered by RD2; see Rulings).

Device rows (synthetic data; Note 9 for Android, PC for desktop):
- D1 update in place over a main build with workspaces and a skill library.
- D2 `http://127.0.0.1` server on the phone if available; record the cleartext result.
- D3 LAN server blocked, then allowed; the global toggle.
- D4 360 px dialog (once, this reply, always, deny); always covers; edit asks again.
- D5 slot wrapped at rest (`key ''` via CDP); a synthetic server sees the header; logs clean.
- D6 Android full `.rtb` restores on PC and works; `.bin` lacks the field. D6b PC full `.rtb` on Note 9: slot wrapped after the next boot.
- D7 desktop-only marking; UI layout.
- D8 (OAuth plan) synthetic 401 server: run shows `needs-sign-in` with no dialog; UI "Sign in" shows the helper consent naming the host; decline means no helper contact.
- D9 (S3h, Note 9 and PC) a secret-carrying server redirects to another host: named error, no slot header at the second host; a secret-less library server redirecting to another host fails with the same named error (RD2); same-origin works. D9b (OAuth plan) the token endpoint answers 307 to another host: the second host receives no POST.
- P1 PC stdio consent names the workspace; secret env masked, code names plain; A approved, B asks; module separate; Stop during consent means no spawn; after a restore it asks again; B reusing A's live server asks.
- P2 PC always for a stdio tool; an arg edit asks again; deny `stdio-call`.
- P3 PC editor flow; starter copy with the pinned version.

Other: #1271 S1 carries the R7 acceptance row (SA4). A #495 note names MCP slots. No location survey needed.

Artifacts: this plan file only; no repository writes.

## Amendments after acceptance (S3s, 2026-12-06)
The S3s stage gates (two stage Gate 1 rejects, then a senior-advisor challenge and a fresh stage Gate 1 [EDITORIAL]) changed the workspace stdio mechanism. S4, S2b and S5 plan against this section where it disagrees with the text above. Rulings in Agents/mc/1268-s3s.md.
1. MC-8564: each workspace gets its own stdio process; workspace stdio leaves the shared registry. Every reference above to `ensureMCP`, `MCPs`, `registry` or `creations` for workspace stdio now means the workspace-stdio owner `process/mcp/workspaceStdio.ts` (one entry per workspace and `wsmcp:` URL, pending or live, with one end rule). This covers Summary 6, the mechanism table row R ("stdio shares"), section e bullet 3, the Stages row S3s ("admission-first `ensureMCP`"), I5 ("a live stdio client needs the current workspace's admission"), the Risks line on the shared stdio registry, SA3, A7 and P1 ("B reusing A's live client/server asks" now reads "B never uses A's process: B asks and gets its own"), T55 (same rewording), T60 ("removes its URL from `MCPs` and `registry`" now reads "ends the owner entry"), M43 and M52 (the owner's entry instead of the registry client). Module stdio keeps the shared registry (MC-175).
2. `createMCPClient` keeps refusing every `wsmcp:` URL; S3s does not replace its stdio half (the S3h handoff's "S3s replaces the stdio half of the refusal" is superseded): workspace stdio is reached only through the owner.
3. MC-8565: a still-enabled workspace stdio process ends after 30 minutes idle; the next use restarts it under the stored approval without asking.
4. A7 "after a restore every workspace stdio server asks" (MC-7996) includes: the restore seal ends every running or starting workspace stdio process. MC-8560: a failed write of a readable approvals file during the restore clear stops the restore.
5. MC-8561: a declined or sealed call returns a distinct model text and is recorded as denied or refused. MC-8562: later runs on the page show a declined-server notice. MC-8563 (shared-process limits) is superseded by MC-8564.
6. Section e's masked line `NAME = (secret)` is shown as `Environment "NAME": (secret)`, the shape of the module prompt's environment line.
7. Expected files S3s gain `process/mcp/{workspaceStdio,stdioSpawn,runServerClients}.ts`, `process/utility/runServerTools.ts`, `drive/rtbRestoreFinish.ts` and the 7 locales. `admitStdio(spec, owners, url)` takes the URL so every module caller writes its spawn audit entry; `RtbInstallCause` gains `stdio-approvals-unwritable`.
8. MC-8566, MC-8567: workspace stdio talks to its program through its own transport implementing the MCP stdio contract (newline-framed messages, notifications settled once sent, requests matched by id); module stdio keeps upstream's code, whose missing framing and notification wait are a follow-up issue.
