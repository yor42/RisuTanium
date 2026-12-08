STATUS: PLAN READY (O-1..O-5 settled 2026-12-08 by the maintainer, all recommended options)

# #1447 plan v1: utility scripts as tools (pure Lua in a killable module Worker)

Provenance: designer, first plan after sizing ([workflow-dispatch:1447r-designer-1]). Inputs: sizing.md (this folder), Agents/stages/1270/PLAN.md (structure, F-a..F-d, "Follow-up ticket: scripts"), Agents/Findings-2026-12-07-lua-worker-kill-spike.md, Agents/stages/1447/STAGE_HANDOFF.md, the maintainer decisions in the brief (MC-8520..8523, MC-349/504, MC-9730..9737). Source read in worktree `.claude/worktrees/1447-replan` at origin/main 8ababbf11 (`git rev-parse HEAD` = 8ababbf11fbdbb94d4134efde9d203b30171552b; `git status --short` = `?? Agents/mc/1447-replan.md`, not read). Repo paths below are relative to that worktree. Read-only design; one scratch probe under %TEMP% (Commands run). Every reproducer below is DESIGNED, NOT DEMONSTRATED.

## Summary
1. A workspace may hold typed or pasted Lua scripts in a new top-level config key `scripts` (MC-9734). A script is offered to the model as a tool only when this device holds an approval whose hash equals the script's canonical hash now (MC-8522, MC-9736). Restored or edited scripts are inert until approved again.
2. Each call goes through `callMCPTool` -> `authorizeToolCall` (class `code-run`, asks every call, MC-9735) -> `dispatchToClient` -> a script branch that re-reads the device approval (MC-9733), validates the arguments and runs the source in a fresh module Worker. The Worker is terminated on every ending and never reused.
3. Caps: 10 s wall clock from the call start, enforced only by `Worker.terminate()` from the page (MC-9730); 32 MiB Lua heap through wasmoon's allocator limit, with an allocator tap that reports a trip so the page terminates even when Lua `pcall` swallows the memory error (MC-9731); the result is cut to 64 KiB inside the Worker before `postMessage`; results are strings or numbers only.
4. The Lua environment is the standard libraries stripped in place to an allowlist, with `_G` equal to it; no `load`, no bytecode, no I/O, no debug, no coroutines (section 3).
5. Consent lives in `consent/script-approvals.json` (device-local, never in the database, `.bin` or `.rtb`), re-read on every lookup, sealed and cleared as the fourth clear on both `.rtb` restore paths.
6. The 1270 plan's `offerServer`/elevate prerequisite is not needed: an `internal:` script URL can never reach a grant, a run allowance, a server grant or the slot (section 5, P-3). `code-run` gets `auditRequired: true`, which is latent today because no cover path admits `code-run`.
7. Stages: A host and sandbox (dormant), B persisted source, hash, consent store and restore clears (dormant), C1 tool registration through the gate (no approval writer yet), C2 UI, locales and device rows. A, B, C1 and the C2 approval dialog go to opus-reviewer; senior-advisor challenge before A starts.
8. Product questions O-1 to O-5 (unreadable approvals file, name collisions with server tools, settings "revoke all", removal confirm, Hybrid) were settled by the maintainer on 2026-12-08 with the recommended option each (MC-9738, MC-9739; see Open items).

## Requirements and scope
- MC-8520: Lua in a Worker the page can terminate, allowlisted environment, time and memory caps; no iframe. MC-9737: v1 host is the module Worker behind a narrow `ScriptHost` interface a native host can replace later (not designed here).
- MC-8521: scripts are tools; hooks keep deny/context only; the T2 gate stays the only choke point; no auto-approve until #1272.
- MC-8522: typed or pasted in-app; `.rtb` carries scripts inert; approval is device-local, keyed to workspace plus content hash, and shows the full source. File/zip import and library entries are later.
- MC-8523: pure scripts. Arguments in, text out. No file, network, database or app API.
- MC-9730 (10 s, terminate is the bound), MC-9731 (32 MiB, allocator limit, a trip ends the call and the Worker is terminated), MC-9732 (every page with storage; the Worker always runs in the page; plain web has no storage, so no scripts), MC-9733 (re-read per call, no trusted cache, no broadcast, a running call finishes or hits its cap), MC-9734 (top-level `scripts`, 24 KiB sub-budget, about 8 KiB per script, older builds keep the key), MC-9735 (ask every call; `code-run` `auditRequired: true`), MC-9736 (Scripts section next to Hooks; one canonical hash over name, description, input schema and source; any change voids approval; unapproved shows inert with Approve and is never advertised).
- MC-349/MC-504: V2.1 plugin execution stays retired; nothing here touches plugins. MC-175/MC-223/MC-774: workspaces never travel in a `.bin` (P-9), so nothing reaches upstream. MC-350: additive key, additive consent file, no migration, newer data kept.
- Binding constraints from the 1270 plan and the spike: allowlist with `warn` removed and `_G` equal to it; always terminate, never close gracefully, never reuse; serialize and cut inside the Worker; strings or numbers only; Worker from a built asset URL (`new Worker(new URL(...), {type:'module'})`), never a Blob URL; glue.wasm from the bundled `?url` asset, never unpkg; if a hang shape survives on a device, stop and never fall back to main-thread Lua; consent clear on both restore paths with the `clearToolGrantsForRestore` stop and seal/release shape, fourth after grants, stdio and folder.
- In scope: sandbox, host, Worker entry, `scripts` reader and mutators with format rules S-a..S-d, canonical hash, consent store, restore clears, workspace-delete cleanup, capability row, gate refusal for unadvertised script calls, dispatch branch, listing/advertising, Scripts UI and approval dialog, locales, PC and device rows.
- Out of scope: file/zip import and library entries (MC-8522 later stage), read-only workspace reads (MC-8523 later), auto-approve (#1272), any "always" or "allow for this reply" for scripts, a native host (#1619 or new ticket), trigger Lua off the main thread (section 9 note), `.bin` copy changes.

## Approach and stages

### 1. Persisted shape: `config.scripts` (Stage B)
`UtilityWorkspaceConfig` (workspaceConfig.ts:49-58) already admits unknown keys and every mutator spreads the stored object (`baseOf` :374-376, header :21-30), so T4+ builds, including every hook-aware build, keep `scripts` verbatim (MC-9734). Shape:
- `scripts: { v: 1, entries?: ScriptEntry[], ...unknown }`
- `ScriptEntry: { id, name, description, input, source, at, meta? }`. `id` `^[a-z0-9]{8}$`, made by the app, unique in the block. `name` matches `^[A-Za-z0-9_-]{1,64}$` (the server tool pattern, serverToolText.ts:18) and is not a built-in tool name (WORKSPACE_TOOLS, READ_SKILL_TOOL, FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS). `description` 1..1024 code points (the server limit, serverToolText.ts:13). `input` is the schema subset below. `source` is UTF-8 Lua text. `at` is a finite number, display only. `meta`, when present, is a plain object of metadata.
- Input schema subset: `{type:'object', properties:{[key]:{type:'string'|'number'|'integer'|'boolean', description?}}, required?:string[]}`; keys `^[A-Za-z_][A-Za-z0-9_]{0,63}$`; at most 16 properties; `required` names only listed keys; no other schema keyword. Arguments are therefore a flat object of scalars.
- Characters: name, description and source never contain C0 controls other than tab, LF and CR, DEL, C1 controls, or the bidi and invisible marks U+061C, U+200B-U+200F, U+202A-U+202E, U+2066-U+2069, U+FEFF. The mutators refuse them (no silent stripping of code). This closes "Trojan source": what the approval screen shows is what Lua compiles.

Format rules that bind every later build (written into the new module comment and `Agents/mc/1447-b.md`):
- S-a `scripts.v` is never raised for an addition.
- S-b New meaning is added only as a new entry key or a new schema keyword. This build reads any entry key outside `id, name, description, input, source, at, meta` and any schema keyword outside the subset as newer: the entry is kept verbatim, never advertised, never approved here, and offers no edit or removal. Fail closed is the safe direction because a newer key may narrow what the script may do or how it is called.
- S-c `meta` is the only metadata channel: its content is ignored and kept. A later build must never put execution or consent meaning in `meta`.
- S-d Changing the type or meaning of an existing key requires raising `scripts.v`; changing the type of `scripts` itself requires raising config `v`.

Reader `readScripts(config: unknown): ScriptsRead` in a new pure module `src/ts/process/utility/workspace/scriptRecords.ts`; never throws (a throw gives state `config`). Decision table, first match wins:

| # | Stored data | Result |
|---|---|---|
| S1 | config `undefined`, or a plain object without `scripts` | absent |
| S2 | config not a plain object, or `classifyConfig` (workspacePolicy.ts) says unreadable | config: nothing advertised (fail closed; mutators already refuse there, workspaceConfig.ts:336-339) |
| S3 | `scripts` present, config `v` an integer > 1 | newer |
| S4 | `scripts` not a plain object | corrupt |
| S5 | `scripts.v` an integer > 1 | newer (before any shape check on `entries`) |
| S6 | `scripts.v` anything but 1 | corrupt |
| S7 | `entries` present and not an array | corrupt |
| S8 | more than 64 entries (read ceiling; write cap 16) | newer |
| S9 | per entry, below | ok entries plus issue entries |

Per entry: newer elements are judged first (an unknown entry key, an unknown schema keyword, more than 64 properties, source over 64 KiB, description over 4096 code points, schema JSON over 16 KiB); any newer element makes the entry newer whatever else it holds. Only then known keys are type-checked: a non-object entry, a bad or duplicated id, a bad name, a reserved name, a name duplicated in the block (every holder), a non-string description or source, a forbidden character, or a malformed schema is corrupt. `at` and `meta` malformed are ignored. Values over the write cap but under the read ceiling read normally (source 8 KiB write / 64 KiB read; 16 properties write / 64 read).

A block or entry that is not ok is never advertised, which is safe: scripts only add capability, so unlike hooks nothing locks the workspace.

Mutators in workspaceConfig.ts, sharing `liveTarget`/`commitConfig`/`baseOf` (:322-376): `addScript(ws, input)`, `updateScript(ws, index, expected, next)`, `removeScript(ws, index, expected)`, `removeUnreadableScripts(ws, expected)`. Index plus `expected` follows `removeDenyEntry` and the hook mutators (:970-1072). New refusals `scripts-newer` and `scripts-too-large` join `ConfigRefusal` (:290-307), plus the existing `duplicate`, `too-many`, `bad-entry`, `changed`. Growth of the `scripts` JSON past 24 KiB is refused, shrinking is allowed (same rule as `writeHooks` :801-812); the 64 KiB whole config cap still applies on growth (:361-372). A newer block or entry is never edited or removed; a corrupt entry or block is removed only through `removeUnreadableScripts` behind a confirm (C2). `removeScript` also revokes that script's approval (best effort; the hash key makes a stale approval harmless).

Hash (`scriptHash(entry)` in scriptRecords.ts): `sha256Hex(encodeCanonicalJson({k:'risu-script/1', name, description, input, source}))` (sha256Hex assetHash.ts:153; canonicalJson storage/store2/format/canonicalJson.ts, refuses non-plain values). `id`, `at` and `meta` are not hashed. The `k` tag versions the hash input: a later build that hashes more fields uses a new tag, which voids old approvals (fail closed).

### 2. Consent store (Stage B)
New `src/ts/process/mcp/scriptApprovals.ts`, modelled on folderConsent.ts:22-60 and :418-452 and toolGrants.ts:121-175, 290-335, 419-452:
- Key `consent/script-approvals.json` through `getAppStore()` (loaded on demand, as toolGrants.ts:26-28). The `consent/` directory is already a store directory on the desktop (src-tauri/src/app_fs.rs:76; tauriAtomicWrite.ts:185-187) and keeps the plain atomic write (tauriDurableWrite.ts:47-52).
- File v1: `{v:1, approvals:{[workspaceId]:{[scriptId]:{hash, at}}}}`, prototype-free maps. An entry with any key outside `hash, at` is not honoured and is kept as parsed.
- `lookupScriptApproval(ws, scriptId, hash): Promise<boolean>`: false while sealed; otherwise one fresh `store.read` on every call, decode, compare; sealed again after the read gives false; never throws. No in-memory state is consulted for a match (MC-9733).
- `approveScript(ws, scriptId, hash)`, `revokeScriptApproval(ws, scriptId)`, `removeWorkspaceScriptApprovals(ws)`: one write chain; each step re-reads the key, applies the delta, writes `'unconditional'`; refused while sealed.
- Unreadable file: a newer `v` (integer > 1) or a corrupt file approves nothing and is kept byte for byte; writes are refused (`newer` or `unreadable`). Recovery for a corrupt file is O-1.
- `clearScriptApprovalsForRestore(): Promise<ToolGrantsClear>`: sets `sealed = true` synchronously, writes an empty v1 file on the chain over any file (newer or corrupt included, as the folder clear does), returns `{ok:true, release}` or releases itself and returns `{ok:false, detail}`. Never rejects.
- `deleteWorkspaceNow` (workspaceModel.svelte.ts:203-218) also calls `removeWorkspaceScriptApprovals` (never rejects), next to `removeWorkspaceToolGrants`.

Restore paths (fourth clear, after the folder clear, same stop and release):
- rtbRestoreInstall.ts: dependency `clearScriptApprovals()` in `RtbInstallDeps` (:75-96) and `realInstallDeps` (:98-111); cause `'script-approvals-unwritable'` (:52-61); `scriptSeal` beside `folderSeal` (:198-200); the call right after the folder clear (:324-329) and before the installing wait and staging (:331-339); release in the `stopped` branch of the finally (:375-379). The audit entry rule (:399-406) is unchanged because it keys on `grantsSeal`.
- rtbBootRestore.ts: dependency in `RtbBootDeps` (:78-80) and its real wiring (:147-149); `scriptSeal` (:220-226); the call inside `beforeFirstWrite` after the folder clear (:345-351) and before `deps.clearGrants(plan)` (:352); its own try-release in the finally (:449-463).
- Stop text: new `language.restoreScriptsClearFailed(detail)` beside `restoreFolderClearFailed` (en.ts:5206), naming that the earlier three clears already happened, in en.ts and the 7 non-English locales (cn, de, es, ja, ko, vi, zh-Hant), written by the translator (MC-058), localeParity in the same PR.

`.rtb` carries no `consent/` key (P-8), so without the clear an approval made on this device would survive a restore and honour a restored script whose content hash matches. The clear plus the hash key make every restored script inert.

### 3. Sandbox (Stage A)
New pure module `src/ts/process/mcp/script/scriptSandbox.ts` (engine setup, prelude, run, cut) and `scriptPrelude.ts` (allowlist constants and the Lua prelude text). Engine: `new LuaFactory(luaWasmUrl)` with `luaWasmUrl` from `wasmoon/dist/glue.wasm?url` (as scriptings.ts:4-5, :1502-1505); `createEngine({openStandardLibs:true, injectObjects:false, enableProxy:false, traceAllocations:true})`. `injectObjects:false` keeps wasmoon's `Error`, `Promise` and `null` globals out (wasmoon index.js:591-598, 799-805, 899-901; engine wiring :1187-1205). `openStandardLibs` is used rather than `loadLibrary`, because wasmoon 1.16.0 `loadLibrary(UTF8)` opens the string library (index.js:475-477), which would also reset the string metatable to an unstripped table.

Allowlist (everything else is removed):
- Base: `assert error ipairs next pairs pcall xpcall select tonumber tostring type rawequal rawget rawset rawlen setmetatable getmetatable _VERSION _G`.
- `string`: `byte char find format gmatch gsub len lower match rep reverse sub upper`.
- `table`: `concat insert move pack remove sort unpack`. `math`: every member (`random` is pure for this purpose). `utf8`: every member.

Removed, with the reason:
- `load`, `loadstring` (absent in 5.4, removed anyway), `dofile`, `loadfile`, `require`, `package`: compile or fetch code; Lua 5.4 has no bytecode verifier, so `load` of crafted binary chunks can corrupt the VM.
- `string.dump`: produces bytecode (useless without `load`, removed as defence in depth). `string.pack`, `string.packsize`, `string.unpack`: binary codecs a text tool does not need; smallest surface.
- `io`, `os`: files, environment, process exit, clock; `os.exit` could abort the Worker's runtime.
- `debug`: registry, upvalues and hooks reach everything the allowlist hides.
- `collectgarbage`: GC control is not needed; finalizer abuse stays bounded by terminate anyway.
- `coroutine`: not needed for pure text tools; a later version may add it.
- `print`: writes to the console; `warn`: required removed.

Prelude (one fixed Lua chunk run before the user code, with the full libraries): (1) clear `package.loaded[name]` for every removed library (it is the registry's loaded table, so the originals become unreachable); (2) delete disallowed members from the original `string`, `table`, `math`, `utf8` tables in place, so `("x").dump`, `getmetatable("").__index.dump` and the registry copies are stripped too (scratch probe: `getmetatable('').__index == string` is true in this build); (3) collect every global key not in the allowlist and set it to nil; (4) `_G._G = _G`. The user source is then loaded through the C API (`thread.loadString`, no Lua `load`) and called with one argument, the arguments table (`local args = ...`); `args` is not a global.

String and pattern hazards: `string.rep`, `..` loops, `table.concat` and `gsub` growth are bounded by the 32 MiB heap; backtracking patterns (`.-.-.-b`, spike shape D) run inside C with no bytecode and only `terminate` stops them; deep recursion ends in a Lua `stack overflow` error; an emscripten C-stack overflow surfaces as a Worker error and maps to `unavailable`. `string.format` widths are already bounded by Lua.

Memory cap (MC-9731): `engine.global.setMemoryMax(32 MiB)` after the engine opens its libraries (about 17 KiB used at that point in the probe) and before the prelude. wasmoon's allocator returns 0 above the cap (index.js:403-421), Lua raises `not enough memory`, and `pcall` can swallow it (probe: `pcall(string.rep,'x',40 MiB)` returned `false, not enough memory` and the script continued). So the sandbox installs an allocator tap: during `createEngine` it wraps `module.addFunction` once, captures the `'iiiii'` allocator the `Global` constructor registers (index.js:403), and reports every refused growth (`result 0`, `newSize > 0`) through `onTrip`, then restores `addFunction`. The Worker posts `mem-trip` synchronously from the tap and marks the run tripped, so the page terminates even if Lua continues, and a later `done` is ignored. If the tap was not captured exactly once, the run refuses as `unavailable` before any user code (fail closed against a wasmoon change; pinned by A5). A refusal that wasmoon's emergency GC would have recovered also counts as a trip; the cap is therefore conservative (Risks).

Result: the first return value only. A string or a finite number becomes text (`String(n)` for numbers); `nil`, booleans, tables, functions, NaN and infinities give `bad-result`. The Worker reads at most 64 KiB plus 4 bytes of the Lua string from the wasm heap (`lua_tolstring` length, then a bounded copy) instead of converting the whole string, decodes without `fatal`, and applies the existing `capResult` rule (serverToolText.ts:96-133: UTF-8 clip to 64 KiB including the closing note `[Result cut: it was longer than 64 KiB.]`). serverToolText.ts is pure (imports a type only), so the Worker imports it; a page-side `capResult` repeat is defence only. Lua error messages are clipped to 1000 code points with control and bidi characters removed.

### 4. Worker and host (Stage A)
- `script.worker.ts`: thin entry. On `{type:'run', source, args, caps:{heapBytes, resultBytes}, heartbeatMs}` it runs `scriptSandbox` once and posts exactly one of `{type:'done', text, cut}`, `{type:'fail', kind:'lua-error'|'bad-result'|'unavailable', detail}`, plus `{type:'ready', at}` after the engine is up, `{type:'mem-trip'}` from the tap, and `{type:'hb', at}` heartbeats when `heartbeatMs > 0`. `at` is `performance.timeOrigin + performance.now()`, comparable with the page's clock. It never calls `close()`.
- Heartbeat: a Lua count hook (`lua_sethook`, count mask, every 10 000 instructions) posts `hb` when `heartbeatMs` has passed. A Worker timer cannot fire while Lua runs synchronously, so the hook is the only in-Worker clock; shape D (inside C `string.find`) posts none while it hangs. Production passes `heartbeatMs: 0` (no hook installed); the PC and device rows pass 50.
- `scriptHost.ts`: `interface ScriptHost { run(req: ScriptRunRequest, signal?: AbortSignal): Promise<ScriptRunResult> }` with `ScriptRunRequest = {source, args, caps:{timeMs, heapBytes, resultBytes}}` and `ScriptRunResult = {kind:'ok', text, cut} | {kind:'refused', reason:'time-cap'|'memory-cap'|'lua-error'|'bad-result'|'unavailable'|'stopped', detail?}`. This is the MC-9737 seam. `SCRIPT_CAPS = {timeMs:10_000, heapBytes:32*1024*1024, resultBytes:64*1024}`.
- Port seam as in assetHashJob.ts:58-84: `ScriptWorkerPort {post, listen, terminate}`; `createScriptWorkerPort()` returns null when `typeof Worker === 'undefined'` or construction throws, else wraps `new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })` (vite.config.ts:74-76 `worker.format 'es'`).
- `run`: take the start time, then spawn (start-up counts against the cap, MC-9730); one 10 s timer from the start; on `done` -> terminate -> ok; `fail` -> terminate -> mapped refusal; `mem-trip` -> terminate at once -> `memory-cap`; timer -> terminate -> `time-cap`; abort -> terminate -> `stopped`; `onerror`/`onmessageerror` -> terminate -> `unavailable`; port null -> `unavailable` with no fallback (no import of scriptings.ts, no main-thread engine). Exactly one `terminate()` per Worker on every ending; every message after the ending is ignored and counted (diagnostic only). One Worker per call.
- Concurrency: one running script Worker per page; later calls wait FIFO and their 10 s starts at their own spawn. Reason: each Worker holds up to 32 MiB of Lua heap plus a wasm instance, and the Note 9 is the floor. This is a derived resource rule, not a product choice.

### 5. Tool registration and the gate (Stage C1)
- URL `internal:script` (`SCRIPT_URL`). toolCapability.ts: `INTERNAL_CAPABILITIES` is per tool name (:94-188) and script names are user-chosen, so a URL-level row `INTERNAL_URL_CAPABILITIES = {'internal:script': 'code-run'}` is added; `baseCapability` (:202-213) returns it for any name, `isToolClassified` is true for it, and `classifiedInternalUrls` (:191-193) includes it. Effects: audit names the server `internal:script` instead of `internal:unknown` (toolAudit.ts:165-167); `mayHoldAlwaysGrant` becomes true for the URL but `addToolGrant` still refuses because `code-run` has `always: false` (toolGrants.ts:342-349) and `viewEntry` reads any row as stale (:209-215). The legacy oracle test (toolCapability.test.ts:176-192) gains `internal:script` deliberately (legacy class `mutating`, unchanged meaning).
- `'code-run'` flags become `{prompt:true, always:false, elevate:false, autoApprove:false, auditRequired:true}` (:68). `auditRequired` is read only inside `covered()` (toolAuthorize.ts:533-556), which `code-run` never reaches, so the change is latent and future-proofs #1272. The dialog answer is logged by the existing post-decision append, as for every class.
- Gate (toolAuthorize.ts `decideToolCall` :403-): after the `wsmcp` checks (:427-433), a script call with no advertised set or no run workspace is refused (`unadvertised` / `no-workspace`), mirroring :428-433. Every later step already applies: the deny list by name or class (`code-run` in `denyTools` refuses all scripts), the hook rules (`classes:[code-run]`), and the dialog.
- Why no elevate or `offerServer` prerequisite (MC-9735): `workspaceId` is set only for `internal:workspace` and workspace-server URLs (:523), so `grantable` (:526) is false; `allowKey` needs `elevate` and those URLs (:576); `serverKey` needs a non-`internal:` URL (:588), so `offerServer` (:606) is false; the slot needs `internal:workspace` (:598). With no view, `askToolApproval` falls back to `alertConfirm`, which returns only once or deny (toolApproval.ts:115-125), and any widening answer is a denial anyway (toolAuthorize.ts:678). Every call asks.
- `describeServer` (toolApproval.ts, default branch :60-61) labels `internal:script` as `workspace script` rather than the raw URL.
- Dispatch (mcp.ts): the first statement of `dispatchToClient` (:595) branches `mcpURL === SCRIPT_URL` to a new local `callScriptServer(methodName, args, toolLoop)`, before `activityUrlsOf`/`ensureMCP` (:599-601), so no client is ever looked up. It returns `notFound` without `toolLoop.workspace` (the Playground's `callMCPToolByUser`, :510-513, passes none). Otherwise it calls `runScriptCall` (new `src/ts/process/mcp/script/scriptTool.ts`), which: reads the live workspace config and `readScripts`; finds the ok entry by name (gone or not ok -> refused); computes the hash; `lookupScriptApproval` (fresh read, MC-9733; mismatch or sealed -> refused); validates arguments against the schema subset and caps their JSON at 64 KiB (failure -> error text, no Worker); runs the host with `toolLoop.signal`. mcp.ts maps the outcome: ok -> `capResult([{type:'text', text}])`; refusals -> `tagged(..., 'refused')` with "`<name>` was not run: this script is not approved on this device. Do not retry it."; caps and Lua errors -> `Error calling <name>: ...` texts (time, memory, result type, Lua message, could not start), which `isErrorResult` (:467-486) reads as `error`; stop -> `stoppedBeforeText`. `dispatchToClient` stays at three occurrences (gateBypassInventory.test.ts:39-46 unchanged); `resultOutcome`/`tagged` stay private to mcp.ts.
- Listing: new `listWorkspaceScriptTools(workspaceId)` (`src/ts/process/utility/runScriptTools.ts`) returns at most 16 `AdvertisedTool` entries with `mcpURL: 'internal:script'`, `description` through `cleanToolDescription` and the stored `input` as `inputSchema`, for ok entries whose approval holds now (one fresh read of the consent file per run start). It is called in `runSend` before the server listing (utilityConversation.svelte.ts:1297-1308) for Utility and Hybrid runs with a workspace (O-5), and `advertisedFor` (advertisedFor.ts:30-40) gains a `scripts` input appended after folder tools. Name collisions with server tools follow O-2.

### 6. UI (Stage C2)
`src/lib/Utility/WorkspaceScripts.svelte`, mounted in WorkspaceManager.svelte next to `<WorkspaceHooks>` (:924). List with status per entry: approved on this device; not approved (inert; restored scripts land here); changed since approval; needs a newer version (no edit, no remove); can't be read (removal behind `alertConfirm`). Add/edit form: name, description, parameter rows (name, type, description, required), source textarea (monospace, no autocorrect). Saving an approved script warns that it will need approval again. When the config cannot be read, the section shows the existing banner and no write control (the H3 rule, 1270 PLAN.md:206).

`ScriptApprovalDialog.svelte`: shows tool name, description, parameters and the full source with no truncation (scrollable, monospace), with any forbidden character rendered as a visible `\u{...}` token (defence only; the mutators already refuse them), plus a fixed line on what approval means (runs on this device, up to 10 s and 32 MiB, no files, network or app data, asks before every call). Approve hashes the snapshot the dialog showed, re-reads the live entry, and writes only if the live hash equals the shown one (otherwise "changed, review again", nothing written). Revoke per script. Copy follows docs/workflow/ui-copy.md; about 20-25 new keys in en.ts plus 7 locales by the translator (MC-058).

### 7. Stage table
| Stage | Content | Tier, coder | Review | Device/PC rows | Depends on |
|---|---|---|---|---|---|
| A | scriptPrelude.ts, scriptSandbox.ts, script.worker.ts, scriptHost.ts, tests; not imported by the app (dormant) | 2, Opus coder (security boundary) | opus-reviewer, Gates 1 and 2; senior-advisor challenge of the whole plan before A | P1 (PC, production build of a scratch entry that imports the real host with the repo vite config) | none |
| B | scriptRecords.ts (reader S1-S9, format comment, hash), workspaceConfig.ts mutators and refusals, scriptApprovals.ts, both restore paths, workspace delete, `restoreScriptsClearFailed` in 8 locale files, `Agents/mc/1447-b.md` format rules | 2, Opus coder (format, persisted consent, restore) | opus-reviewer | none (D8 later) | none (parallel with A; disjoint files) |
| C1 | toolCapability.ts row and flag, toolAuthorize.ts refusal, toolApproval.ts label, mcp.ts branch, scriptTool.ts, runScriptTools.ts, advertisedFor.ts, utilityConversation.svelte.ts listing call, runServerTools.ts reserved names (if O-2 as recommended), inventory test; no approval writer yet, so nothing is advertised on a real device | 2, Opus coder (gate) | opus-reviewer | P2 (PC on the real `pnpm build`), D1-D5 (Note 9, release-profile APK of the C1 branch; the Worker asset now ships) | A, B; O-2, O-5 |
| C2 | WorkspaceScripts.svelte, ScriptApprovalDialog.svelte, WorkspaceManager.svelte mount, locales | 2, Opus coder for the dialog, Sonnet acceptable for the list | opus-reviewer for the approval dialog and approve path (MC-9736 security UI), native Sonnet for the rest | D6-D8 | C1; O-1, O-3, O-4 |

Each stage: own session, worktree, `claude/1447-<stage>` branch, PR (`Refs #1447`; C2 `Closes #1447`), `Agents/stages/1447/STAGE_<stage>_HANDOFF.md`, `Agents/mc/1447-<stage>.md`. A and B may run in parallel (no shared file).

## Expected files
- New: `src/ts/process/mcp/script/{scriptPrelude.ts, scriptSandbox.ts, script.worker.ts, scriptHost.ts, scriptTool.ts}` and tests under `src/ts/process/mcp/script/tests/`; `src/ts/process/utility/workspace/scriptRecords.ts`; `src/ts/process/mcp/scriptApprovals.ts`; `src/ts/process/utility/runScriptTools.ts`; `src/lib/Utility/WorkspaceScripts.svelte`, `src/lib/Utility/ScriptApprovalDialog.svelte`; tests beside each; PC/device harness under `Agents/Tools/lua-worker/` (node scripts reusing `Agents/Tools/chatshell-cdp/launch-chrome.mjs` and lib.mjs).
- Changed: workspaceConfig.ts (B), workspaceModel.svelte.ts (B), rtbRestoreInstall.ts and rtbBootRestore.ts plus their tests (B), en.ts and 7 locales (B, C2), toolCapability.ts and toolCapability.test.ts (C1), toolAuthorize.ts (C1), toolApproval.ts (C1), mcp.ts (C1), advertisedFor.ts (C1), utilityConversation.svelte.ts (C1), runServerTools.ts (C1, O-2), gateBypassInventory.test.ts (C1, new tests only), WorkspaceManager.svelte (C2).
- Not changed: scriptings.ts and trigger Lua, classifyConfig, hookRules.ts, binLeaveOut.ts and backuplocal.ts (a workspace with any config is already named, backuplocal.ts:1005-1017), side stores, `.bin` code, ToolApprovalPrompt.svelte, vite.config.ts.

## Invariants and compatibility
- I1 One choke point: a model call reaches a script only through `callMCPTool` -> `authorizeToolCall` -> `dispatchToClient`; the Playground path finds nothing.
- I2 Every call asks; no grant, run allowance, server grant or slot ever covers `code-run` (MC-9735, MC-8521).
- I3 Consent: a script runs only when the consent file, read during that call, holds the script's current hash for that workspace; sealed or unreadable means no run (MC-9733).
- I4 Inert by default: a script that is new, edited, restored, newer, corrupt or in an unreadable config is never advertised and never runs.
- I5 Sandbox: `_G` equals the allowlist; no removed library or member is reachable by name, method syntax or `getmetatable`.
- I6 Bounds: one Worker per call, always terminated exactly once, never closed or reused; 10 s from call start enforced by terminate; 32 MiB heap enforced by the allocator, a trip ends the call; at most 64 KiB of result crosses `postMessage`; only strings or numbers become results; no main-thread fallback.
- I7 Format: S-a..S-d bind later builds; unknown entry keys keep their bytes; mutators never drop unknown, newer or other keys; the `hooks` block and F-a..F-d are untouched.
- I8 Device-local: approvals are never written to the database, `.bin` or `.rtb`; both restore paths clear them before anything is staged; a failed clear stops the restore with nothing replaced.
- I9 Privacy: script arguments, results and source never reach the audit (`targetOf` and `contentBytesOf` name no script field, toolAudit.ts:197-233).
- Compatibility: upstream data untouched; `.bin` unchanged both ways (workspaces are left out, binLeaveOut.ts:19-20, backuplocal.ts:1310); MC-350: older builds keep `scripts` (spread) and the consent file (unknown key); an update in place needs no migration (D8).

## Acceptance scenarios
- AC1 A workspace with no `scripts` runs exactly as on main (tools, prompts, audit bytes).
- AC2 A typed script, approved with the full source shown, is offered; each call asks; once runs it and the model gets its text; deny refuses.
- AC3 Editing any of name, description, parameters or source voids the approval: the script is not offered until approved again.
- AC4 After a `.rtb` restore (in-app or at start-up) every script is listed as not approved and is not offered; a clear failure stops the restore with the new message and nothing replaced.
- AC5 A revoke in another tab or window is honoured by this page's next call (no reload).
- AC6 Each hang shape (plain loop, `pcall` loop, `__gc` finalizer loop, slow `string.find`) ends at 10 s with the time message; the page stays responsive; CPU returns to idle.
- AC7 A script over 32 MiB ends with the memory message, also when it wraps the allocation in `pcall`.
- AC8 Results over 64 KiB arrive cut with the note; tables, booleans and nil give the result-type error.
- AC9 Every removed global and member is nil inside a script; `_G` holds exactly the allowlist.
- AC10 Without a Worker (or when it cannot start) a call ends with "could not start"; Lua never runs on the page thread.
- AC11 A deny-list entry `code-run` or a hook rule on class `code-run` refuses script calls.
- AC12 Workspace delete removes that workspace's approvals.
- AC13 A newer or corrupt `scripts` block or entry is kept, never offered, and offers no edit; corrupt can be removed after a confirm.

## Required tests
Classes: RR regression reproducer (fails by assertion on the named base, passes after); CG compatibility guard (passes before and after, said so); NM new-mechanism test (calls new exports, so no pre-fix base exists; counts as neither RR nor CG; the 1270 convention); DG diagnostic. Bases: A, B and C1 RRs at 8ababbf11 unless stated; C2 at the C1 merge. Fixtures (MC-329): `scripts` blocks are the exact output of the B mutators (pinned by B2); newer fixtures change one element of a mutator-shaped block (an unknown entry key, `scripts.v: 2`, `entries` as an object); consent file bytes are the exact output of `approveScript` (pinned by B6); on 8ababbf11 those bytes are seeded raw. Sandbox tests run the real wasmoon in-process under Vitest (vitest.setup.ts:9-12 maps the glue URL) and never run a hang shape in-process; hang shapes run only in a real Worker (P1, P2, D2). Playwright is not installed (P-12); browser rows use the CDP kit.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| A1 | AC9, I5 | NM | n/a | in-process runner: sorted `pairs(_G)` keys equal the allowlist exactly; `_G == _ENV`; `type(args)` is nil |
| A2 | AC9, I5 | NM | n/a | one assertion per removed name: `load loadstring dofile loadfile require package io os debug collectgarbage coroutine print warn` are nil; `string.dump/pack/packsize/unpack`, `("x").dump`, `getmetatable("").__index.dump` are nil |
| A3 | AC9 | NM | n/a | every allowlisted member is a function (or `_VERSION` a string) |
| A4 | AC7, I6 | NM | n/a | `string.rep('x', 40 MiB)` -> memory-cap; `local ok = pcall(string.rep,'x',40 MiB) return 'survived'` -> memory-cap (tripped, not ok); table growth loop -> memory-cap; 24 MiB string -> ok |
| A5 | I6 | NM | n/a | a module seam whose `addFunction` never sees `'iiiii'` -> `unavailable`, user chunk not run (a global side effect absent) |
| A6 | AC8 | NM | n/a | `return 'a'`, `return 2+2`, `return 1.5` ok; nil, true, {}, print-less function, `0/0`, `math.huge` -> bad-result; two returns -> first only |
| A7 | AC8, I6 | NM | n/a | via the worker handler with a loopback port (assetHashJob.test.ts:74-84 pattern): `string.rep('a',70000)` posts text of at most 65 536 UTF-8 bytes ending with the note and `cut:true`; `string.rep('\u{20ac}',40000)` never splits a code point; a 20 MiB result posts at most 64 KiB |
| A8 | AC2 | NM | n/a | `local a = ... return a.x .. a.n` with `{x:'p', n:2}` -> `p2` |
| A9 | AC2 | NM | n/a | `error('boom')` -> lua-error containing `boom`; syntax error -> lua-error; 5000-point message clipped to 1000; bidi removed |
| A10 | AC6, AC10, I6 | NM | n/a | host with a fake port and fake timers: two calls spawn two ports; each ending (done, fail, mem-trip, timer, abort, onerror) calls `terminate` exactly once and never `close`; no reply -> `time-cap` at 10 000 ms from the call start even when `ready` came at 9 999; `mem-trip` then `done` -> memory-cap; a reply after the ending is ignored; port null -> `unavailable` and the wasmoon `LuaFactory` constructor spy in the page graph stays 0; a second call waits for the first |
| A11 | I6 | NM | n/a | source scan: scriptHost.ts holds `new Worker(new URL('./script.worker.ts', import.meta.url), { type: 'module' })`; no `Blob`, `createObjectURL`, `unpkg` or `.close(` in the script folder; script.worker imports `wasmoon/dist/glue.wasm?url`; nothing in the folder imports scriptings.ts |
| P1 | AC6, I6 | DG then acceptance (PC) | n/a | Stage A: scratch Vite production build (repo vite.config.ts, entry importing the real scriptHost), loopback server, Chrome through launch-chrome.mjs over CDP: four shapes at the real 10 s cap return `time-cap`; taps answered during each hang; heartbeat at 50 ms; Chrome tree CPU at or near zero after terminate (spike method, findings lines 48-58); A1/A2 re-run inside the real Worker |
| B1 | AC13, I4, I7 | NM | n/a | `readScripts` rows S1-S9 and per-entry cases: `{v:1, scripts:{v:2, entries:{}}}` newer (S5 before S7); `scripts.v:'1'` corrupt; 65 entries newer; 17 entries ok; unknown entry key newer even with a bad id; unknown schema keyword newer; reserved name corrupt; duplicate names corrupt for both; bidi in source corrupt; malformed `at`/`meta` ok; throwing getter -> config; classifyConfig-unreadable config -> config |
| B2 | I7 | NM | n/a | mutators: add/update/remove keep `hooks`, deny lists, unknown config keys, unknown `scripts` keys and newer/corrupt entries deep-equal and in order; `scripts-newer` on a newer block or entry (config unchanged); growth over 24 KiB -> `scripts-too-large`, shrinking allowed; 17th add -> `too-many`; built-in name, duplicate name, forbidden character, 8 KiB + 1 source -> refused; `removeUnreadableScripts` removes only corrupt entries and refuses `changed` on a stale set; pins the exact bytes of one mutator-written block |
| B3 | I7, MC-9734 | CG | passes on 8ababbf11 (block seeded raw) and after | `enableSkill`, `addDenyEntry`, `addHookRule`, `setWorkspaceFolderLabel` keep a mutator-shaped `scripts` block deep-equal |
| B4 | compat | CG | passes before and after | workspaceConfigTravel harness with the real store2 codec: a config holding `scripts` round-trips byte-equal |
| B5 | AC3 | NM | n/a | `scriptHash`: changing each of name, description, input, source changes it; `id`, `at`, `meta` and key order do not; one golden hash pinned |
| B6 | AC5, I3 | NM | n/a | consent store: approve/lookup; every lookup does exactly one `store.read`; a raw write of an empty file between two lookups (another page) flips the second to false with no reload; an entry with an extra key is not honoured and survives a later approve byte-equal; `v:2` file approves nothing, approve refused, bytes unchanged; corrupt file likewise; sealed -> false; pins the exact bytes `approveScript` writes |
| B7 | I8 | NM | n/a | `clearScriptApprovalsForRestore`: seal set before the first await; empty v1 written over corrupt and `v:2` files; ok keeps the seal until `release()`; a failing write releases and returns `detail`; never rejects |
| B8 | AC4, I8 | RR | 8ababbf11: in the rtbRestoreInstall.svelte.test.ts harness, a landed restore leaves the seeded `consent/script-approvals.json` bytes unchanged; expected an empty v1 file | bytes from B6; real byte store fake as the existing harness uses |
| B9 | AC4, I8 | RR | 8ababbf11: the same with the rtbBootRestore harness (`beforeFirstWrite` path) | as B8 |
| B10 | AC4, I8 | NM | n/a | order spies: install path clears grants, stdio, folder, scripts, then the installing wait, staging and plugin grants; boot path the same before `clearGrants(plan)`; a script clear failure gives `stopped`/`nothing-replaced`/`script-approvals-unwritable`, the `restoreScriptsClearFailed` message, all four seals released, audit `restore-stopped`; a landed restore keeps the script seal |
| B11 | AC12 | NM | n/a | `deleteWorkspace` removes that workspace's approvals and keeps others' |
| B12 | MC-058 | CG | passes after B | localeParity with `restoreScriptsClearFailed` in all 8 files |
| C1 | AC2 | RR | 8ababbf11: `baseCapability('internal:script','any_name')` is `unknown`; expected `code-run`; `classifiedInternalUrls()` lacks it | toolCapability.test.ts |
| C2 | MC-9735 | RR | 8ababbf11: the audited-class test (toolCapability.test.ts:364-367), updated to expect `code-run` too, fails because the set lacks it | as is |
| C3 | I1 | RR | 8ababbf11: `authorizeToolCall` for `internal:script` with a toolLoop that has no advertised set reaches the dialog (dialog spy 1); expected refusal `unadvertised` and no dialog; second leg without a workspace -> `no-workspace` | toolAuthorize test harness (toolAuditGate.test.ts setup) |
| C4 | I9 | RR | 8ababbf11: `auditServer('internal:script')` is `internal:unknown`; expected `internal:script` | toolAudit test |
| C5 | I2 | CG | passes on 8ababbf11 (class `unknown` also asks) and after | two calls in one run -> two dialogs; the request has no view; answers `always`, `run`, `server` -> denied, `addToolGrant` and `grantAllowance` spies 0; a third call asks again |
| C6 | AC2, AC5, I1, I3 | NM | n/a | `callMCPTool` with a fake host: approved and matching -> host called once with source and args, text returned, step `ran`; two calls -> two consent reads; approval removed by a raw store write between calls -> second refused (`refused` outcome), host 0; script edited after listing -> refused; restore seal held -> refused; `callMCPToolByUser('internal:script', ...)` -> not found, host 0, `ensureMCP` 0; abort during the run -> terminate, outcome `stopped`; time/memory/Lua/type refusals -> `error` outcome with the fixed texts |
| C7 | AC2 | NM | n/a | argument validation: unknown key, wrong type, missing required, non-object, JSON over 64 KiB -> error text, host 0 |
| C8 | AC2, AC3, AC4, AC13, I4 | NM | n/a | listing and `advertisedFor`: only ok and approved-with-matching-hash entries, URL `internal:script`, cleaned description; a restored (unapproved) entry, an edited entry, newer/corrupt entries, an unreadable config, an unreadable consent file and a run without a workspace give none; at most 16; Hybrid as Utility (O-5) |
| C9 | I1 | CG | passes after C1 (existing three tests unchanged and green) | gateBypassInventory additions: `runScriptCall(` only in mcp.ts and scriptTool.ts; the host's `run(` only in scriptTool.ts; the script branch is the first statement of `dispatchToClient` |
| C10 | AC11 | RR | 8ababbf11: a deny-list entry `code-run` does not refuse an `internal:script` call (dialog spy 1, cap `unknown`); expected `deny-list` refusal, no dialog. Leg 2: hook rule `classes:[code-run]` deny, same expectation | workspace fixture built by `addDenyEntry` / `addHookRule` |
| C11 | I6 | NM (build) | n/a | after `pnpm build`: the script worker chunk exists, references a `glue-*.wasm` asset whose SHA-256 equals node_modules/wasmoon/dist/glue.wasm, and contains no `unpkg` and no `createObjectURL`; a node script run by the C1 session (CI wiring is O-6 evidence) |
| P2 | AC6, AC7 | acceptance (PC) | n/a | P1 against the real `pnpm build` output of the C1 branch; plus A4 shapes in the real Worker |
| U1 | AC13, MC-9736 | NM | n/a | WorkspaceScripts: statuses, add/edit/remove, newer entry has no edit or remove, corrupt removal asks `alertConfirm` (cancel writes nothing), unreadable config shows the banner and no write control |
| U2 | AC2, MC-9736 | NM | n/a | ScriptApprovalDialog: an 8 KiB, 200-line source appears complete in the DOM text; name, description, parameters shown; Approve writes the hash of the shown snapshot; an entry edited while the dialog is open -> nothing written and the changed note; cancel writes nothing; a hand-seeded bidi character renders as a visible token |
| U3 | AC3 | NM | n/a | saving an approved script shows the re-approval warning; afterwards status is not approved and C8 lists nothing |
| U4 | MC-058 | CG | passes after C2 | localeParity with every new key in all 8 files |

No sanitized markup is introduced (text nodes only); if C2 renders markup, jsdom plus identity-sanitizer falsification applies (MC-239).

## Mutants to kill
| id | stage | breaks | killed by |
|---|---|---|---|
| M1 | A | a removed global left in `_G` (for example `load`) | A1, A2 |
| M2 | A | string library stripped by copying instead of in place | A2 (`("x").dump`, `getmetatable("").__index.dump`) |
| M3 | A | `openStandardLibs:false` plus `loadLibrary` (utf8 opens string) | A2, A3 |
| M4 | A | tap reports nothing (trip not posted) | A4 `pcall` leg |
| M5 | A | tap capture not checked (runs uncapped) | A5 |
| M6 | A | cut applied on the page only (Worker posts the full string) | A7 posted-message legs |
| M7 | A | non-string, non-number results turned into text with `tostring` | A6 |
| M8 | A | one Worker reused for the next call | A10 (two ports) |
| M9 | A | an ending that skips `terminate` or calls `close` | A10 |
| M10 | A | the 10 s timer starts at `ready`, not at the call start | A10 start-up leg |
| M11 | A | `done` after `mem-trip` accepted | A10 |
| M12 | A | null port falls back to a page-thread engine | A10 (factory spy), A11 |
| M13 | B | hash omits one of the four fields, or includes `id`/`at` | B5 |
| M14 | B | lookup answered from memory (no fresh read) | B6 cross-page leg, C6 revoked-between-calls leg |
| M15 | B | an approval entry with an unknown key honoured | B6 |
| M16 | B | install path without the script clear | B8 |
| M17 | B | boot path without the script clear | B9 |
| M18 | B | clear failure does not stop, or its seal is not released on stop | B10 |
| M19 | B | script clear moved after staging or plugin grants | B10 order |
| M20 | B | `scripts.v > 1` checked after the `entries` shape | B1 (S5 row) |
| M21 | B | unknown entry key read as ok | B1 |
| M22 | B | a mutator rebuilds `scripts` or the config without spreading | B2, B3 |
| M23 | B | 24 KiB sub-budget not enforced, or enforced on shrink | B2 |
| M24 | B | forbidden characters accepted at write | B2 |
| M25 | B | workspace delete keeps approvals | B11 |
| M26 | C1 | unapproved or hash-mismatched entry advertised | C8 |
| M27 | C1 | dispatch skips the consent re-read | C6 |
| M28 | C1 | `code-run` `auditRequired` stays false | C2 |
| M29 | C1 | `baseCapability` keeps `unknown` for the script URL | C1, C10 |
| M30 | C1 | gate refusal for script calls without advertised set or workspace removed | C3 |
| M31 | C1 | script branch placed after `activityUrlsOf`/`ensureMCP` | C6 (`ensureMCP` 0), C9 |
| M32 | C1 | Playground reaches the host | C6 |
| M33 | C1 | argument validation skipped | C7 |
| M34 | C2 | Approve hashes the live entry instead of the shown snapshot | U2 |
| M35 | C2 | dialog truncates the source | U2 |

Accepted as not observable from Lua (defence in depth, no mutant): clearing `package.loaded` for removed libraries (no allowlisted path reaches the registry).

## Device and PC rows owed
Note 9 phone (Android, WebView), leased device-runner, synthetic data, release-profile APK built from the stage branch (the spike's APK must not be reused, findings line 128). Measurement rule from the spike: the renderer is `com.google.android.webview:sandboxed_process0:...`; filter on `sandboxed`/`webview` as well as the package, read CPU and RSS by pid, and sanity-check every metric against a window known to be busy.
- D1 (C1): the built script Worker asset loads its glue from the app (`tauri.localhost/assets/glue-*.wasm`, SHA-256 equal to the host copy) with Wi-Fi off; engine ready time recorded (soft, MC-7895).
- D2 (C1): the four hang shapes through the real Worker at the real 10 s cap: `time-cap` returned; a CDP touch answered during each hang; renderer CPU at about one core during the hang and back to idle after (four 3 s windows as in the spike); shape A residual recorded, not judged.
- D3 (C1): kill latency: heartbeat 50 ms; record the last heartbeat before `terminate`, the terminate time and any heartbeat after it (expected none; weak evidence, because a terminated Worker's queued messages are discarded by the platform), plus `top -d 1` renderer windows for 5 s after the kill. Report the run-on bound; UI copy never promises "stopped" sooner than that.
- D4 (C1): 20 kill cycles, each a fresh Worker with a 24 MiB ballast string (under the cap) then `while true do end`, killed 400 ms in: renderer RSS by the same pid at baseline, peak and end; peak must move (sensitivity check).
- D5 (C1): memory cap: 40 MiB `string.rep` and the `pcall` variant end with `memory-cap` within 1 s; renderer RSS returns near baseline.
- D6 (C2): end to end at 360 px: type a synthetic script, Approve shows the full source (scroll), a Utility run with a mock provider calls it twice and gets two dialogs, Deny refuses; TalkBack labels on the Scripts section and the dialog.
- D7 (C2): approve, export a full `.rtb`, restore it: the script shows "not approved" and the next run does not offer it.
- D8 (C2, MC-350): update in place over the C1 build holding a `scripts` block and an approval file; both intact and the approval still valid.
- If any hang shape survives `terminate()` on the device, stop the ticket; never fall back to main-thread Lua.

## Risks and trade-offs
- Per-call start-up: about 100 ms engine ready on the Note 9 and 248-487 ms with ballast (spike); a Worker per call is the price of never reusing one. Calls are already slowed by a dialog each.
- The memory cap counts allocations that an emergency GC might have satisfied, so a script near 32 MiB can trip early. Conservative by design; the probe shows about 17 KiB used before user code.
- The allocator tap depends on wasmoon 1.16.0 internals (`addFunction` with `'iiiii'` from `Global`); A5 fails closed if a version change moves it, and the lockfile pins the version.
- Lua errors inside `__gc` finalizers are swallowed by Lua 5.4 (probe), so a memory trip inside a finalizer still ends the call only through the tap, which is why the tap rather than a `pcall` wrapper is used.
- Heartbeats after `terminate` cannot be observed reliably; kill latency stays a CPU-window bound. Shape A's unexplained residual (spike) may recur.
- Scripts share the 64 KiB config with skills, deny lists and hooks (24 KiB each for hooks and scripts); a full hooks block plus a full scripts block leave about 16 KiB for the rest. The 64 KiB cap refuses growth only.
- Script source travels in a full `.rtb` (MC-8522 accepts this); it is inert there. A hostile `.rtb` can at most present a script for approval, with its full source shown.
- One script Worker at a time per page can make a second call wait up to 10 s before its own 10 s; acceptable for v1.
- `auditRequired` on `code-run` is latent today (no cover path), so it protects only a future #1272 path; the plan says so rather than implying an audit-before-run for dialog answers.
- Shared files: toolAuthorize.ts, mcp.ts and utilityConversation.svelte.ts are hot; C1 rebases on whatever T5/T6 work has merged.

## Note: trigger Lua off the main thread (#1619 direction, not scope)
The same module-Worker host could later run today's trigger Lua (scriptings.ts `runScripted` :191, mutex :224) off the WebView thread, but trigger Lua calls dozens of app APIs synchronously from Lua; moving it needs an asynchronous request bridge from the Worker to the page (or a native host) and changes timing semantics of every trigger. That is a separate design under #1619 or a new ticket. #1447's `ScriptHost` is deliberately narrow (source, arguments, caps in; text out) and does not grow an API bridge.

## Premises
- P-1 REOPENED: no Worker runs Lua today; main-thread wasmoon with the bundled glue URL (scriptings.ts:4-5, :1502-1522). Built-asset module Workers are an established pattern (assetHashJob.ts:65-84).
- P-2 REOPENED: capability table per name (toolCapability.ts:94-188), `baseCapability` (:202-213), `code-run` STRICTEST (:54, :68); the audited-class test (toolCapability.test.ts:364-367) and the legacy oracle (:176-192) pin the current sets.
- P-3 REOPENED (sizing's stale cites corrected): `decideToolCall` (toolAuthorize.ts:403): classify :409-410, unadvertised :416-419, workspace/folder/wsmcp refusals :420-433, deny list :446-454, hooks :459-470, `workspaceId` :523, `grantable` :526, `covered`/`auditRequired` :533-556 (the only read of `auditRequired`), allowance :576-584, server grant :587-594, slot :598-605, `offerServer` :606, dialog :608-668, answer check :678. With no view, `askToolApproval` uses `alertConfirm` (toolApproval.ts:110-126); the dialog buttons are once, optional run/server/always, deny (ToolApprovalPrompt.svelte:98-108).
- P-4 REOPENED: `callMCPTool` :397-435, `dispatchToClient` :595-608, `callWorkspaceServer` and `capResult` :520-557, `tagged` :563-568, `isErrorResult` :467-486, Playground path :510-513 (mcp.ts); gateBypassInventory pins three `dispatchToClient(` occurrences (gateBypassInventory.test.ts:38-47).
- P-5 REOPENED, sizing S9 REFUTED in part: a 64 KiB result cap exists, `capResult` with `SERVER_TOOL_LIMITS.resultBytes` (serverToolText.ts:8-20, 114-133), applied per client to workspace servers (mcp.ts:548, :574); no global cap. Scripts reuse it.
- P-6 REOPENED, sizing S4 INFERRED REFUTED: `lookupToolGrant` re-reads the key on every lookup in `loaded` mode (toolGrants.ts:233-249 via `freshGrants` :160-175); memory is used only in `unwritable` mode (:161-162, :316). The script store re-reads in every mode and never approves from memory.
- P-7 REOPENED: restore clears and seals: install path imports :16-18, deps :87-91 and :104-106, causes :59-61, seals :198-200, clears :304-329, release :375-379, audit :399-406 (rtbRestoreInstall.ts); boot path import :22, deps :78-80 and :147-149, seals :220-226, `beforeFirstWrite` :326-356, releases :449-463, audit :471-473 (rtbBootRestore.ts); clear shape folderConsent.ts:418-452 and toolGrants.ts:419-452.
- P-8 REOPENED, sizing UNCERTAIN settled: `.rtb` carries no `consent/` key. Side sections are exactly 10 (sideStores.ts:93-104): localforage stores, safe-plugin localStorage, UI prefs, connection-key staging and `derived/chromemory-vectors/` (sideStoreConfig.ts:32). Enumeration COMPLETE for side sections; store2 units carry database data only.
- P-9 INHERITED FROM SIZING (S6), spot-checked: workspaces travel in store2 and a full `.rtb`; `.bin` leaves them out and names every workspace with a config (backuplocal.ts:1005-1017, :1310; binLeaveOut.ts:19-20).
- P-10 REOPENED: config type, limits and mutator scaffolding (workspaceConfig.ts:21-66, 290-376), hook sub-budget pattern (:757-812), hook constants and the F-a comment (hookRules.ts:9, :29-48).
- P-11 REOPENED by execution (scratch probe, Commands run): wasmoon 1.16.0 runs Lua 5.4; `getmetatable('').__index == string`; `pcall(string.rep,'x',40 MiB)` under `setMemoryMax(32 MiB)` returns `false, not enough memory` and the script continues; an `error` inside `__gc` does not propagate; the `addFunction` tap captured the allocator once and counted the trip; about 17 KiB used after `openStandardLibs`. Node V8, not the WebView; the device rows re-check behaviour in the Worker.
- P-12 REOPENED, brief premise REFUTED: Playwright is not installed (no `playwright` in package.json or node_modules/.pnpm, no %LOCALAPPDATA%\ms-playwright); `@vitest/browser` is absent too. Browser rows use `Agents/Tools/chatshell-cdp/launch-chrome.mjs` with system Chrome, as the spike did.
- P-13 REOPENED: hooks and the deny list judge every URL with the run workspace (`hookWorkspaceIdOf`, hookEngine.ts:17-19), so they apply to script calls unchanged.
- P-14 REOPENED: server tool names are admitted against a `taken` set seeded with workspace tool names (runServerTools.ts:72, :423-438); colliding names are skipped and counted in the existing `skippedTools` notice.
- P-15 INHERITED FROM SIZING: CSP absent on all shipped targets (sizing S7), so module Workers and wasm load; vite `worker.format 'es'` (vite.config.ts:74-76, re-read).
- P-16 INHERITED FROM SPIKE: terminate stops the four shapes in a Blob-URL Worker on PC and Note 9; kill latency unmeasured; shape A residual (findings lines 5-19, 119-129).
- Derived error behaviour (for Gate 1, not product choices): scripts fail closed by not being offered (no workspace lock, since they only add capability); newer is judged before corrupt at block and entry level; forbidden characters are refused rather than stripped; the per-page single running Worker; argument cap 64 KiB; error texts are model-facing English like the existing tool texts.

## Open items
- O-1 SETTLED (MC-9738, recommended option chosen): an approvals file this build cannot read. Recommended: newer `v` -> approve nothing, keep the file, Approve shows "update the app"; corrupt -> approve nothing and offer "Reset script approvals" behind a confirm that writes an empty v1 file (only device-local consent is lost; the user re-approves). Alternative: no reset; only a restore clears it (leaves the user stuck).
- O-2 SETTLED (MC-9739, recommended option chosen): a script name equal to a workspace server's tool name. Recommended: scripts are listed first and their names join the server `taken` set, so the server tool is skipped with the existing "skipped tools" notice (the user's own script wins over third-party names). Alternative: skip the script with a new notice.
- O-3 SETTLED (MC-9739, recommended option chosen): should the settings action that revokes all "always" approvals also revoke script approvals? Recommended: no; script approvals are managed per script in the Scripts section, which says so.
- O-4 SETTLED (MC-9739, recommended option chosen): removing a readable script. Recommended: ask `alertConfirm` (the source is lost), unlike deny-list rows.
- O-5 SETTLED (MC-9739, recommended option chosen): offer scripts in Hybrid runs with a workspace. Recommended: yes, like workspace servers (MC-7880..7888 share the engine).
- O-6 Evidence owed at C1: whether to run C11 in CI after `pnpm build` (a ci.yml step) or only in the C1 session; recommended: CI, because the built-asset rule is the one a refactor would silently break.
- Owed observations: D1 (Vite 8 `?url` inside a module Worker resolves on Android), D2-D5; the senior-advisor challenge; the B session records S-a..S-d in `Agents/mc/1447-b.md`.
- Low-priority copy leftover: the `.bin` leave-out line lists "skills, MCP servers, deny rules or a preset"; it does not name hooks or scripts. Not required (the workspace is already named); a later copy pass may add them.

## Commands run
- PowerShell: listing of the 1447r folder; `git -C <worktree> log -1 --oneline`, `git status --short`, `git rev-parse HEAD`; `git ls-files` filtered for restore, consent, canonicalJson, worker and vitest files; package.json version lines; node_modules and node_modules/.pnpm listings for wasmoon, playwright and @vitest; Test-Path `%LOCALAPPDATA%\ms-playwright`.
- Read: sizing.md; 1270 PLAN.md 1-100 and 150-414; spike findings (whole); 1447 STAGE_HANDOFF.md; toolCapability.ts (whole); toolCapability.test.ts 105-194, 355-374; toolAuthorize.ts 395-727; toolAudit.ts 150-249; toolPermission.ts; mcp.ts 300-608; serverToolText.ts 1-134; advertisedFor.ts; utilityConversation.svelte.ts 1290-1339; toolGrants.ts 1-460; rtbRestoreInstall.ts 1-130, 190-409; rtbBootRestore.ts 320-359, 440-479; folderConsent.ts 1-60, 360-465; sideStores.ts 60-119; workspaceConfig.ts 1-100, 290-389, 745-814; scriptings.ts 1495-1534; workspaceModel.svelte.ts 165-224; runServerTools.ts 255-284, 405-444; toolPermission.test.ts 40-84; ToolApprovalPrompt.svelte 20-111; toolApproval.ts 55-127; gateBypassInventory.test.ts (whole); wasmoon dist index.js 395-534 and 1180-1209.
- Grep/Bash: `classifiedInternalUrls|isToolClassified|auditRequired`; `capResult`; `advertisedFor(`; toolGrants exports; `consent/` in src; side section ids; `VECTORS_KEY_PREFIX`; folderConsent exports; rtbBootRestore clear lines; workspaceConfig functions; binLeaveOut `configured`, `workspacesConfigured`, `configuredWorkspaceLabels`; locale clear keys and src/lang listing; hookRules constants and F-a; `hookWorkspaceIdOf`; `WORKSPACE_TOOL_NAMES`; WorkspaceHooks mount; tool constant exports; `advertisedToolKey`; tauriAtomicWrite and tauriDurableWrite comments; src-tauri consent references; wasmoon typings (global, types, engine, factory, thread, luawasm, index exports) and index.js greps for `setMemoryMax`, `memoryStats`, `functionTimeout`, globals and `luaopen_utf8`; vitest.config.ts, vitest.setup.ts, checkReleaseDist.mjs head, ci.yml build/check lines; chatshell-cdp README head.
- Scratch probe (execution, outside the repository): `%TEMP%\risu-b715\1447r\probe\p1.mjs`, run with `node p1.mjs <worktree>/node_modules/wasmoon`. Output: `captured 1 used after openlibs 17854`; `Lua 5.4 | true | pcall-rep:false:not enough memory | gc-error-swallowed | warn:function`; `trips 1`. Node v-current on Windows; wasmoon 1.16.0 from the worktree's node_modules junction.

Artifacts: this file; `%TEMP%\risu-b715\1447r\probe\p1.mjs` (scratch). No repository writes.
