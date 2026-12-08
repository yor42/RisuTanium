STATUS: PLAN READY

# #1447 plan v2: utility scripts as tools (pure Lua in a killable module Worker)

Provenance: designer, revision after Gate 1 round 1 [REJECT] ([workflow-dispatch:1447r-designer-2]). Inputs: plan1b.md (v1), gate1r1.md (Gate 1 round 1), advisor1.md (senior-advisor), sizing.md, Agents/mc/1447-replan.md (MC-9730..9739 with the 2026-12-09 amendments). Source: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-replan`, HEAD 8ababbf11fbdbb94d4134efde9d203b30171552b, `git status --short` = `?? Agents/mc/1447-replan.md` (read: it is the MC input). Repo paths below are relative to that worktree. "v1 section N" means plan1b.md section N; text kept by reference is unchanged unless this file says otherwise. Read-only design; scratch probes under `%TEMP%/risu-b715/1447r/v2scratch` (Commands run). Every reproducer below is DESIGNED, NOT DEMONSTRATED.

This is the second plan; the mechanism was reconsidered and simplified rather than patched: the allocator tap, the `mem-trip` message, the heartbeat and count hook, the `ready` message, the "tap captured once" check and test A5 are gone. The sandbox drives the Lua C API through wasmoon's typed `LuaWasm` wrapper for load, call and read, and uses wasmoon's own traced allocator with `setMemoryMax` as the hard cap.

## Summary
1. A workspace holds typed or pasted Lua scripts in a new top-level config key `scripts` (MC-9734). A script is offered as a tool only when it reads `ok`, its name is not a built-in tool name, and this device's approval file, read now, holds its current hash (MC-8522, MC-9736, MC-9739).
2. Each call: `callMCPTool` -> `authorizeToolCall` (class `code-run`, asks every call, MC-9735) -> `dispatchToClient` -> script branch: fresh consent re-read (MC-9733), argument check, a fresh module Worker per call, always terminated, never reused.
3. Caps: 10 s from call start, enforced only by `Worker.terminate()` (MC-9730). 32 MiB Lua heap, hard, by wasmoon's traced allocator (`setMemoryMax`); a caught memory error keeps running, an uncaught one ends the call as `memory-cap` (MC-9731 amended). Result and error text are read from the wasm heap by length, cut inside the Worker; results are strings or numbers, numbers formatted by Lua.
4. Lua environment: standard libraries stripped in place to an allowlist, `_G` equal to it; text chunks only (mode `t`). The allowlist is a compatibility surface (add, never remove).
5. Consent: `consent/script-approvals.json`, device-local, re-read every lookup, cleared as the fourth restore clear on both `.rtb` paths. Newer file kept and approves nothing ("update the app"); corrupt file approves nothing and can be reset behind a confirm (MC-9738).
6. Names: a reserved built-in name is a listing-time `rename to use` state, never corrupt; a script beats a server tool of the same name via the server `taken` set (MC-9739). Corrupt is structural only.
7. Stages: A sandbox, host, Worker, a MEASURE-only entry and its release-check marker; device rows D1-D5 and D9 run on a MEASURE APK of the A branch before C1 starts. B persisted `scripts`, hash, consent store, reset, restore clears. C1 gate, dispatch, listing, CI asset check. C2 UI, locales, end-to-end device rows.
8. All Gate 1 round 1 findings and all 12 advisor flags are dispositioned in two tables; no open product question remains (F10 is a derived rule the orchestrator confirms, Open items).

## Requirements and scope
- MC-8520..8523, MC-9730, MC-9732..9734, MC-9736, MC-9737: as in v1 "Requirements and scope", unchanged.
- MC-9731 (amended 2026-12-09): the 32 MiB cap is hard; a script that catches its own out-of-memory error keeps running under the same memory and 10 s caps; only an uncaught memory error ends the call; a recovered refusal does not end it.
- MC-9735 (amended): ask every call; the audit row of a script call names the tool as for any tool, entry shape unchanged, no hash.
- MC-9738: unreadable approvals file approves nothing; newer kept, Approve says "update the app"; corrupt can be reset ("Reset script approvals", confirm, empty file).
- MC-9739 (amended): script wins over a workspace server tool of the same name (server tool skipped and counted in "skipped tools"); built-in name (including one a later build adds) wins over a script, which stays readable and editable, is never offered and is marked "rename to use", never corrupt; settings "revoke all" leaves script approvals; removing a script confirms; Hybrid runs with a workspace get scripts.
- MC-349/504, MC-175/223/774, MC-350: as v1 (no plugin execution, no `.bin` change, additive key and file, no migration).
- Binding constraints from the 1270 plan and the spike: as v1, except the count hook (the spike's early-error idea) is not used at all (advisor DO NOT, flag 6).
- In scope: as v1 plus the MEASURE entry, the release-check marker, the approvals reset, the clash and reserved-name handling, the thread-level regression test and the CI asset check.
- Out of scope: as v1 (file/zip import, library entries, reads, auto-approve #1272, "always"/run allowance for scripts, native host, trigger Lua off-thread, `.bin` copy changes, ending a script when the app is backgrounded unless N-3 fails, see D9).

## Approach and stages

### 1. Persisted shape: `config.scripts` (Stage B)
Shape and input-schema subset: as v1 section 1, with these changes.
- Character rule (advisor flag 4), one rule for every string that is shown or sent: name, description, each parameter key, each parameter description, source. Forbidden: general categories Cc except TAB, LF, CR (covers C0, DEL, C1); Cf (covers U+00AD, U+061C, U+200B-U+200F, U+202A-U+202E, U+2060-U+2064, U+2066-U+2069, U+FEFF, tag characters U+E0000-U+E007F); Zl and Zp (U+2028, U+2029); lone surrogates (Cs). One exported predicate `forbiddenCharIn(text)` with `/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/u` minus TAB/LF/CR, used by the mutators, the reader and the dialog renderer.
- Parameter description: 1..512 code points (write cap), 4096 read ceiling.
- Name: `^[A-Za-z0-9_-]{1,64}$` (serverToolText.ts:18). The mutators refuse a built-in name (WORKSPACE_TOOLS, READ_SKILL_TOOL, FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS) at write. The reader does not judge names against the built-in set (MC-9739, Gate 1 F4); listing and UI do.

Format rules (written into the scriptRecords.ts module comment and `Agents/mc/1447-b.md`): S-a, S-b, S-c as v1. Changed and added:
- S-d Changing the type or meaning of an existing key, or widening the values an existing key accepts (name alphabet, schema types, characters), requires raising `scripts.v`; changing the type of `scripts` itself requires raising config `v`. Narrowing (a longer built-in list, more forbidden characters) needs no version: it only makes entries `held` (below), which keeps and shows them.
- S-e (advisor flag 8) An entry runs with exactly the authority its hash tag covers (`risu-script/1`: pure Lua with the v1 allowlist, arguments in, text out). Any wider authority (reads, APIs) is opt-in per entry through a new entry key that a new hash tag covers; a build never adds ambient globals to entries hashed under an older tag. The v1 Lua environment is a compatibility surface: members may be added, never removed. Note for #1272: any future grant or auto-approval for a script binds the content hash, never workspace, URL and name alone.

Reader `readScripts(config: unknown): ScriptsRead` (pure, never throws; a throw gives state `config`). Block table, first match wins (Gate 1 F5: the newer config row moved before the unreadable row so it is reachable):

| # | Stored data | Result |
|---|---|---|
| S1 | config `undefined` | absent |
| S2 | config a plain object whose `v` is an integer > 1 | newer |
| S3 | config not a plain object, or `classifyConfig` (workspacePolicy.ts) unreadable | config: nothing advertised |
| S4 | plain object without `scripts` | absent |
| S5 | `scripts` not a plain object | corrupt |
| S6 | `scripts.v` an integer > 1 | newer (before any shape check on `entries`) |
| S7 | `scripts.v` anything but 1 | corrupt |
| S8 | `entries` present and not an array | corrupt |
| S9 | more than 64 entries (read ceiling; write cap 16) | newer |
| S10 | per entry, below | entries with states |

Per entry, in order: (1) newer elements first, exactly as v1 (unknown entry key, unknown schema keyword, over 64 properties, source over 64 KiB, description over 4096 code points, parameter description over 4096, schema JSON over 16 KiB): `newer`. (2) structure: non-object entry, bad or duplicated id, name not a string or not matching the name pattern, name duplicated in the block (every holder), non-string description or source, malformed schema: `corrupt`. (3) policy of this build: any forbidden character in a shown or sent string: `held` with reason `characters`. (4) otherwise `ok`. `at` and `meta` malformed are ignored. A name equal to a built-in is decided at listing and in the UI (reason `reserved-name`, "rename to use"), not stored in the read state, so a later build's longer list changes only listing.

Corrupt is therefore structural only: no build writes a duplicate id, a duplicate name or a mistyped key. `held` entries are kept, shown (with forbidden characters as visible `\u{...}` tokens), editable and removable like `ok` entries, never advertised and never approvable.

Mutators: as v1 section 1 (`addScript`, `updateScript`, `removeScript`, `removeUnreadableScripts`; refusals `scripts-newer`, `scripts-too-large` plus `duplicate`, `too-many`, `bad-entry`, `changed`; 24 KiB growth sub-budget; 64 KiB config cap on growth). Changes: `updateScript` and `removeScript` accept `ok` and `held` entries; `removeUnreadableScripts` removes `corrupt` entries only; `scripts-too-large` carries `{usedBytes, limitBytes}` so the UI can say how much to remove (advisor flag 11). Hash: as v1 (`k:'risu-script/1'`, name, description, input, source; `id`, `at`, `meta` not hashed).

### 2. Consent store (Stage B)
`src/ts/process/mcp/scriptApprovals.ts`: key, file v1 shape, `lookupScriptApproval` (one fresh `store.read` per call, never from memory, sealed false), `approveScript`, `revokeScriptApproval`, `removeWorkspaceScriptApprovals`, write chain, `clearScriptApprovalsForRestore`, workspace-delete call and both restore paths: as v1 section 2, unchanged.

File states, decided on each read: `absent`; `ok`; `newer` (`v` an integer > 1); `corrupt` (not JSON, not a plain object, `v` missing or not an integer >= 1, or `v` 1 with `approvals` not a plain object). Inside an `ok` file, a workspace map or entry that is not a plain object, has a non-string `hash`, or has a key outside `hash, at` is not honoured and is kept byte-equal by later writes.

Added (Gate 1 F1, MC-9738):
- `readScriptApprovalsStatus(): Promise<'absent'|'ok'|'newer'|'corrupt'|'sealed'>` (one fresh read), for the Scripts section banner.
- `resetCorruptScriptApprovals(): Promise<{ok:true}|{ok:false, reason:'sealed'|'newer'|'not-corrupt'|'write-failed'}>`: on the write chain, re-reads the key and writes the empty v1 file only when that read decodes as `corrupt`; `absent`, `ok` and `newer` are refused with the bytes unchanged; refused while sealed. Never rejects. The UI calls it only after `alertConfirm`.
- `approveScript` on a `newer` file refuses `newer` (UI: "update the app"); on a `corrupt` file refuses `unreadable` (UI: offers the reset). Nothing else writes over a newer or corrupt file except the restore clear.

Restore clear over a newer file (Gate 1 F10): the clear writes the empty v1 file over any file, newer included, as the grants and folder clears do (toolGrants.ts:421-440; folder clear). Derived rule: MC-8522 requires every restored script to be inert until approved on the device; a kept newer file would let a later update honour pre-restore approvals of restored scripts whose hash matches. MC-9738 governs reading and Approve, MC-8522/MC-3415 govern the restore. Recorded in `Agents/mc/1447-b.md`; the orchestrator confirms this reading (Open items).

"Revoke all" (MC-9739): `revokeAllToolGrants` (toolGrants.ts:379, called by WorkspaceToolGrants.svelte:44) is not changed and never touches `consent/script-approvals.json`; B14 pins it. The Scripts section says approvals are managed there.

### 3. Sandbox (Stage A)
Modules: `scriptPrelude.ts` (allowlist constants, prelude and runner Lua text) and `scriptSandbox.ts` (`runSandbox(glueLocation, req) -> WorkerReply`, no DOM, no `?url` import, imports only `wasmoon`, `./scriptPrelude` and `../serverToolText`, all value-free except `wasmoon` and the cut helper). Allowlist and the removed list with reasons: as v1 section 3, unchanged (the advisor's DO NOT: no widening).

Engine: `new LuaFactory(glueLocation)`, `createEngine({openStandardLibs:true, injectObjects:false, enableProxy:false, traceAllocations:true})`. Everything after creation uses the raw typed API (`getLuaModule()` -> `LuaWasm`, luawasm.d.ts:44, 70, 81, 83, 96-117, 125), never `doString`, `loadString`, `runSync` or wasmoon's error conversion:
1. Prelude (v1 steps 1-4: clear `package.loaded` for removed libraries, strip `string`, `table`, `math`, `utf8` in place, nil every non-allowlisted global, `_G._G = _G`), loaded with `luaL_loadbufferx(L, buf, n, '=prelude', 't')` and run with `lua_pcallk`.
2. Runner chunk (fixed Lua, loaded and run before user code, so its upvalues are the original functions): `local type, tostring, huge = type, tostring, math.huge; return function(f, args) local r = f(args); local t = type(r); if t == 'string' then return 's', r end; if t == 'number' then if r ~= r or r == huge or r == -huge then return 'b', 'number' end; return 's', tostring(r) end; return 'b', t end`. Numbers therefore become text by Lua's own rule inside the protected call and under the cap (advisor flag 5 claim 2).
3. Arguments are pushed with the raw API into a fresh table (`lua_createtable`, `lua_pushlstring` of UTF-8 bytes, `lua_pushinteger` for schema `integer` (BigInt of a safe integer), `lua_pushnumber` for schema `number` (always a float, also when integral), `lua_pushboolean`, `lua_setfield`). No JavaScript value, function or wasmoon proxy enters the Lua state (advisor missed insight; pinned by A13).
4. `setMemoryMax(heapBytes)` (32 MiB) after steps 1-3, so the cap counts the whole heap since state creation (about 17 KiB used after the libraries, v1.out `used0=17854`) and every allocation of user code.
5. User source: UTF-8 bytes into `_malloc`, `luaL_loadbufferx(L, ptr, n, '=script', 't')`. Mode `t` refuses binary chunks in the sandbox itself (Gate 1 F6, advisor flag 5 claim 1); the fixed chunk name keeps the source out of error messages. A load failure (status 3 syntax, 4 memory) gives `lua-error` or `memory`.
6. `lua_pcallk(L, 2, 2, 0, 0, null)` on runner, user function, args.
7. Status 0: tag `s` -> bounded read of the text (below) -> `done`; tag `b` -> `fail bad-result` naming the Lua type. Status 4 (`LUA_ERRMEM`) -> `fail memory`. Any other status -> `fail lua-error` with the bounded error text. The Lua state is not closed; the Worker is terminated.

Bounded reads (Gate 1 F7): `module._lua_tolstring(L, idx, lenPtr)` (raw export, index.js:1366) only when `lua_type` is string, so no conversion allocates; read `min(len, limit)` bytes from `HEAPU8`; decode with a non-fatal `TextDecoder`. Results: limit 64 KiB + 4 bytes, then the `capResult` clip rule (serverToolText.ts:114-133; UTF-8 clip to 64 KiB including the closing note), so at most 64 KiB crosses `postMessage`; `cut` is true when `len` exceeded 64 KiB. Embedded NUL bytes are kept; invalid UTF-8 becomes U+FFFD before the clip. Errors: limit 4 KiB, then clipped to 1000 code points with forbidden characters removed; a non-string error value gives the fixed detail "error value is not text". `lenPtr` is allocated before user code.

Memory (MC-9731 amended), all executed (v1.out, v2.out; Node V8, wasmoon 1.16.0, cap 32 MiB):
- uncaught `string.rep('x', 40 MiB)`, uncaught table growth, uncaught `..` doubling: status 4 -> `memory-cap`.
- `pcall(string.rep, 'x', 40 MiB)` then return: runs on, returns `survived:false:not enough memory` (1 refusal).
- churn, one 8 MiB string replaced 60 times: finishes, `finished:8388608`, 58 recovered refusals; 6 MiB: 14 refusals, finishes; 12 MiB built by `..` (192 x 64 KiB): finishes, 35 refusals (Gate 1 F11 case now ends normally).
- largest single `string.rep` result: 15 MiB ok, 16 MiB fails (peak about 2x, Gate 1 F2).
- Lua 5.4 `lua_error` raises `LUA_ERRMEM` when the error value is the memory message, so `error('not enough memory', 0)` also reports `memory-cap` (observed: status 4). Accepted: a script can only mislabel its own ending.
- Memory errors inside `__gc` finalizers are swallowed by Lua 5.4 (v1 P-11); the script runs on and the 10 s cap bounds it, consistent with "only an uncaught memory error ends the call".

No own allocator (advisor flag 2(a) declined, see dispositions): with no need to observe refusals, wasmoon's traced allocator (index.js:399-428, typed `setMemoryMax`, :522-524) is the whole mechanism; it counts from state creation, while a `lua_setallocf` swap after creation would start its count at zero with about 17 KiB already live.

String and pattern hazards, C-stack overflow mapping: as v1. Number result examples (v1.out): `10/2` -> `5.0`, `0.1+0.2` -> `0.3`, `math.maxinteger` -> `9223372036854775807`, `9007199254740993` -> `9007199254740993`; NaN and infinities -> `bad-result`.

### 4. Worker and host (Stage A)
- `script.worker.ts`: browser shell only: imports `wasmoon/dist/glue.wasm?url`, sets `self.onmessage` to call `runSandbox(glueUrl, data)` and posts the one reply. Never calls `close()`. Protocol in: `{type:'run', source, args, schema, caps:{heapBytes, resultBytes}}`; out: exactly one of `{type:'done', text, cut}` or `{type:'fail', kind:'memory'|'lua-error'|'bad-result'|'unavailable', detail}`. No `ready`, `hb` or `mem-trip` message, no count hook (advisor flag 6, Gate 1 F3).
- `scriptHost.ts`: `ScriptHost`, `ScriptRunRequest = {source, args, schema, caps:{timeMs, heapBytes, resultBytes}}`, `ScriptRunResult` (reasons `time-cap|memory-cap|lua-error|bad-result|unavailable|stopped`), `SCRIPT_CAPS`, the `ScriptWorkerPort {post, listen, terminate}` seam and `createScriptWorkerPort()` (built asset URL, null without `Worker`): as v1 section 4. `createScriptHost({portFactory?})` defaults to `createScriptWorkerPort`.
- The contract in Lua terms is stated in the scriptHost.ts module comment (advisor flag 5): text chunks only; the prelude text in scriptPrelude.ts is the environment any later host runs; arguments map `string` -> Lua string, `integer` -> Lua integer, `number` -> Lua float, `boolean` -> boolean; the result is the first return value, a string as its bytes cut by length or a finite number formatted by Lua `tostring`; the heap cap is hard and only an uncaught memory error ends the call.
- `run`: start time, spawn (start-up counts, MC-9730), one timer of `timeMs` from the spawn; `done` -> terminate -> ok; `fail` -> terminate -> mapped refusal; timer -> terminate -> `time-cap`; abort -> terminate -> `stopped`; `onerror`/`onmessageerror` -> terminate -> `unavailable`; port null -> `unavailable`, no fallback. Exactly one `terminate()` per Worker; later messages ignored. One running Worker per page, FIFO; a queued call's timer starts at its own spawn; abort while queued -> `stopped` with no spawn (Gate 1 F8c).
- `scriptMeasure.ts` (advisor flag 1, Gate 1 F3): `installScriptMeasure(target = globalThis)` sets `__risuScriptMeasure = { run(source, args?, schema?, caps?) }`, which calls the real `createScriptHost().run` (real built Worker asset, real glue) with `SCRIPT_CAPS` unless caps are given, and returns `{result, wallMs, t0, t1}` where `t0`/`t1` are `performance.timeOrigin + performance.now()` at call and at terminate. It is installed only from the existing `if (MEASURE && session !== null)` block in `src/ts/storage/store2/maintenance.ts` (beside `installImportBench`, :260-266), so a normal build folds the call and drops the module (precedent importBench.ts:1-4). `__risuScriptMeasure` joins `MEASURE_MARKERS` in util/checkReleaseDist.mjs (CI step `pnpm check:dist`, ci.yml:137). This is the only path to the host besides scriptTool.ts; it adds no authority (page JavaScript can already do more than pure Lua).

### 5. Tool registration and the gate (Stage C1)
As v1 section 5 (URL row `internal:script` -> `code-run`, `auditRequired: true` latent, gate refusals `unadvertised`/`no-workspace`, no elevate or `offerServer` prerequisite, `describeServer` label, dispatch branch first in `dispatchToClient`, Playground finds nothing), with these changes:
- Outcome tagging (Gate 1 F9): every script-branch result is tagged in mcp.ts: ok -> `tagged(capResult([{type:'text', text}]), 'ran')`; consent or lookup refusal -> `'refused'`; caps, Lua errors, bad result, could not start, bad arguments -> `'error'`; stop -> `stoppedBeforeText` with `'stopped'`. `dispatchOutcome` reads the tag first (mcp.ts:488-492), so script-controlled text never decides the outcome.
- `runScriptCall` passes `SCRIPT_CAPS` and the entry's schema; the measure entry is the only other host caller (C9).
- Audit (Gate 1 F12, MC-9735 amended): no change. Script calls log the tool name with server `internal:script` and `ws: null`, as workspace-server calls do (derivedWs covers only `internal:workspace` and `internal:folder`, toolAudit.ts:239; the gate passes `ws` only with a hook, toolAuthorize.ts:253).
- Listing (`runScriptTools.ts`): `listWorkspaceScriptTools(workspaceId)` returns `{tools, names}` for entries that read `ok`, whose name is not a built-in name, and whose approval holds now (one fresh consent read per run start); at most 16. A `held` or reserved-name entry is skipped silently in the run (the Scripts section shows why). It is called in `runSend` when `workspaceId !== null`, Utility and Hybrid alike (MC-9739, utilityConversation.svelte.ts:1297-1308), before `listWorkspaceServerTools`.
- Clash with server tools (MC-9739): `listWorkspaceServerTools` gains an optional `reservedNames` input that is added to its `taken` set (runServerTools.ts:423); a server tool with a script's name is skipped and counted by the existing `skippedTools` notice (:427-429). `advertisedFor` gains `scripts`, appended after folder tools and before servers.
- C11 in CI (advisor flag 7, O-6): `util/checkScriptWorkerDist.mjs` after the build in the "Check, build and release check" job (ci.yml, next to `pnpm check:dist`): the script worker chunk exists, references a `glue-*.wasm` whose SHA-256 equals node_modules/wasmoon/dist/glue.wasm, and contains no `unpkg` and no `createObjectURL`.

### 6. UI (Stage C2)
As v1 section 6, with these changes:
- Statuses per entry: approved on this device; not approved; changed since approval; rename to use (built-in name, MC-9739); needs edit (forbidden characters, shown as visible tokens); needs a newer version (no edit, no remove); can't be read (remove behind `alertConfirm`).
- Removing any readable script (`ok` or `held`) asks `alertConfirm`; cancel writes nothing (MC-9739).
- Approvals-file banner from `readScriptApprovalsStatus`: `newer` -> "update the app", Approve shows the same and writes nothing; `corrupt` -> "Reset script approvals" behind `alertConfirm` (cancel writes nothing) calling `resetCorruptScriptApprovals`; no reset control for `newer`, `ok` or `absent` (MC-9738).
- A line says approvals are managed here and the settings "revoke all" does not touch them (MC-9739).
- Space used and left of the 24 KiB budget; the too-large refusal names the bytes to remove (advisor flag 11).
- Approval dialog: as v1 (full source, snapshot hash, live re-check), plus parameter descriptions shown with the same visible-token rendering; Approve is absent for `held` and reserved-name entries.
- Copy per docs/workflow/ui-copy.md; about 30 new keys (v1's 20-25 plus banner, reset, rename, needs-edit, space) in en.ts and the 7 locales by the translator (MC-058).

### 7. Stage table
| Stage | Content | Tier, coder | Review | Device/PC rows | Depends on |
|---|---|---|---|---|---|
| A | scriptPrelude.ts, scriptSandbox.ts, script.worker.ts, scriptHost.ts, scriptMeasure.ts, tests incl. tests/nodeScriptWorker.mjs; one MEASURE line in store2/maintenance.ts; `__risuScriptMeasure` in checkReleaseDist.mjs; `Agents/Tools/lua-worker/` harness (Gate 1 F12) | 2, Opus coder | opus-reviewer, Gates 1 and 2 | P1 (PC), then D1-D5 and D9 on a MEASURE release APK of the A branch; C1 starts only after they pass | none |
| B | scriptRecords.ts, workspaceConfig.ts mutators, scriptApprovals.ts (incl. status and reset), both restore paths, workspace delete, `restoreScriptsClearFailed` in 8 locale files, `Agents/mc/1447-b.md` (S-a..S-e, F10 rule) | 2, Opus coder | opus-reviewer | none | none (parallel with A) |
| C1 | toolCapability.ts, toolAuthorize.ts, toolApproval.ts, mcp.ts, scriptTool.ts, runScriptTools.ts, advertisedFor.ts, utilityConversation.svelte.ts, runServerTools.ts `reservedNames`, gateBypassInventory additions, util/checkScriptWorkerDist.mjs and its ci.yml step | 2, Opus coder | opus-reviewer | none on device (C11 in CI) | A rows passed, B |
| C2 | WorkspaceScripts.svelte, ScriptApprovalDialog.svelte, WorkspaceManager.svelte mount, locales | 2, Opus for the dialog and approve/reset paths, Sonnet acceptable for the list | opus-reviewer for dialog, approve and reset; native Sonnet for the rest | P2 (PC end to end), D6-D8 | C1 |

Each stage: own session, worktree, `claude/1447-<stage>` branch, PR (`Refs #1447`; C2 `Closes #1447`), stage handoff and `Agents/mc/1447-<stage>.md`, as v1.

## Expected files
- New: `src/ts/process/mcp/script/{scriptPrelude.ts, scriptSandbox.ts, script.worker.ts, scriptHost.ts, scriptMeasure.ts, scriptTool.ts}` and `src/ts/process/mcp/script/tests/` (incl. `nodeScriptWorker.mjs`); `src/ts/process/utility/workspace/scriptRecords.ts`; `src/ts/process/mcp/scriptApprovals.ts`; `src/ts/process/utility/runScriptTools.ts`; `src/ts/drive/tests/restoreClearsScriptApprovals.test.ts`; `src/lib/Utility/WorkspaceScripts.svelte`, `src/lib/Utility/ScriptApprovalDialog.svelte`; `util/checkScriptWorkerDist.mjs`; `Agents/Tools/lua-worker/` (A).
- Changed: `src/ts/storage/store2/maintenance.ts` (A, one MEASURE call), `util/checkReleaseDist.mjs` (A, one marker), workspaceConfig.ts, workspaceModel.svelte.ts, rtbRestoreInstall.ts, rtbBootRestore.ts (B), `src/ts/drive/tests/grantsNotExported.test.ts` (B, new leg), en.ts and 7 locales (B, C2), toolCapability.ts and its test, toolAuthorize.ts, toolApproval.ts, mcp.ts, advertisedFor.ts, utilityConversation.svelte.ts, runServerTools.ts, gateBypassInventory.test.ts, `.github/workflows/ci.yml` (C1), WorkspaceManager.svelte (C2).
- Not changed: as v1, plus toolGrants.ts and WorkspaceToolGrants.svelte (Revoke all), toolAudit.ts.

## Invariants and compatibility
- I1 to I5, I7 to I9 as v1. I5 adds: the sandbox loads text chunks only, and no JavaScript value, function or proxy enters the Lua state.
- I6 (replaced) Bounds: one Worker per call, terminated exactly once, never closed or reused; 10 s from call start by terminate; Lua heap hard-capped at 32 MiB from state creation by the allocator; only an uncaught memory error (status `LUA_ERRMEM`) ends a call as `memory-cap`, a caught or recovered one does not; at most 64 KiB of result and 4 KiB of error text are read from the heap and cross `postMessage`; only strings or finite numbers become results; no main-thread fallback.
- I10 Names: a script name equal to a built-in tool name is never advertised, in any build; a script name equal to a server tool name is advertised and the server tool is skipped.
- I11 Corrupt is structural: no state produced by a later build's narrower policy (built-in names, character rule) reads as corrupt; such entries stay editable and removable.
- I12 Approvals file: a newer file is never overwritten except by the restore clear; a corrupt file is overwritten only by the confirmed reset or the restore clear; Revoke all never touches it.
- I13 MEASURE: `__risuScriptMeasure` exists only in a MEASURE build; a release build fails `pnpm check:dist` if it holds the marker.
- Compatibility: as v1. MC-350: D8 is now the real direction (older data read by the new build).

## Acceptance scenarios
AC1 to AC6, AC8 to AC13 as v1. Changed and added:
- AC7 (replaced) A script that allocates past 32 MiB without catching the error ends with the memory message; one that catches it keeps running under the same caps; a script whose live data stays under the cap finishes even when the collector had to recover refused allocations.
- AC14 A script named like a workspace server's tool is offered and the server tool is skipped with the "skipped tools" notice.
- AC15 A script named like a built-in tool (including one a later build adds) is not offered, shows "rename to use", keeps its source and can be edited or removed.
- AC16 A newer approvals file approves nothing, is kept byte-equal and Approve says "update the app"; a corrupt one approves nothing and "Reset script approvals" after a confirm writes an empty file (cancel writes nothing); no reset for a newer file.
- AC17 The settings "revoke all" leaves script approvals unchanged.
- AC18 Removing a readable script asks first; cancel keeps it.
- AC19 Hybrid runs with a workspace are offered approved scripts; runs without a workspace are offered none.
- AC20 A stored entry with a forbidden character (any shown or sent string) is shown as needs edit, never offered or approvable, and is editable.
- AC21 The 10 s cap, memory cap and kill hold in a MEASURE release APK on the Note 9 before C1 starts.

## Required tests
Classes, bases and fixtures rule (MC-329): as v1. Sandbox tests run in-process with the glue path from `import.meta.resolve('wasmoon/dist/glue.wasm')` and never run a hang shape in-process; hang shapes run in a real thread (T1) or a real Worker (P1, D2). Rows not listed here are as v1 with the same id.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| A1-A3 | AC9, I5 | NM | n/a | as v1 |
| A2 add | I5 | NM | n/a | source `"\27LuaT\0..."` gives lua-error whose detail contains `binary chunk` (mode `t` message) |
| A4 | AC7, I6 | NM | n/a | uncaught 40 MiB `string.rep`, uncaught table growth, uncaught `..` doubling -> memory-cap; `pcall(string.rep,'x',40 MiB)` then return -> ok `survived:false:not enough memory`; pcall'd table growth then return -> ok; 12 MiB `string.rep` -> ok (comment: peak about 2x; 16 MiB fails); churn, one 8 MiB string replaced 60 times -> ok `finished:8388608` (comment: about 58 recovered refusals, MC-9731 amended); 12 MiB by `..` -> ok; `error('not enough memory', 0)` -> memory-cap (documented) |
| A5 | I6 | NM | n/a | (replaced) engine built without `traceAllocations` -> `unavailable` before user code (setMemoryMax throws, index.js:526-528) and a user global side effect is absent; `getMemoryMax()` equals `heapBytes` before the user chunk loads |
| A6 | AC8 | NM | n/a | v1 legs plus: `10/2` -> `5.0`; `math.maxinteger` -> `9223372036854775807`; `0.1+0.2` -> `0.3`; `9007199254740993` exact |
| A7 | AC8, I6 | NM | n/a | `runSandbox` reply: 70 000 `a` -> text of at most 65 536 UTF-8 bytes ending with the note, `cut:true`; 40 000 x U+20AC never splits a code point; 12 MiB result -> reply at most 64 KiB; result with embedded NUL keeps it; 4 invalid bytes then text -> U+FFFD then text |
| A8 | AC2 | NM | n/a | `local a = ... return a.x .. a.n` with schema x string, n integer, `{x:'p', n:2}` -> `p2`; schema n number -> `math.type(a.n)` is `float`; integer -> `integer`; boolean passes |
| A9 | AC2 | NM | n/a | v1 legs plus: `error(string.rep('e', 15 MiB))` -> detail at most 1000 code points and the reply object at most 8 KiB; `error({})` -> fixed detail |
| A10 | AC6, AC10, I6 | NM | n/a | v1 legs minus `ready`, `mem-trip` and heartbeat; plus abort while queued -> `stopped`, port factory not called for it |
| A11 | I6 | NM | n/a | v1 scan plus: no `addFunction`, `lua_setallocf`, `lua_sethook`, `loadString(`, `doString` or `runSync(` in the script folder; `luaL_loadbufferx` calls pass `'t'` |
| A12 | I13 | NM | n/a | `installScriptMeasure({})` sets `__risuScriptMeasure`; source scan: the only non-test caller is store2/maintenance.ts inside `if (MEASURE`; checkReleaseDist.mjs `MEASURE_MARKERS` contains `__risuScriptMeasure` (pattern of saveRequestProbe.test.ts) |
| A13 | I5 | NM | n/a | after a run, every global and the args table hold only Lua types `nil boolean number string table function` with no userdata; `getmetatable(args)` is nil |
| T1 | AC6, AC7, AC8, I6 | NM | n/a | real host over a `node:worker_threads` port (tests/nodeScriptWorker.mjs: `module.registerHooks` maps extensionless relative specifiers to `.ts`, then imports scriptSandbox.ts and wires `parentPort`): control `return 2+2` -> `4`; shapes A-D at `timeMs: 1500` -> `time-cap`, `terminate` called once, the thread's exit resolves; 40 MiB uncaught -> memory-cap; 70 000-byte result crosses the thread at most 64 KiB. Feasibility of the thread itself executed (n1.out); running it inside Vitest's fork pool is DESIGNED (Open items) |
| P1 | AC6, I6 | acceptance (PC) | n/a | as v1 minus heartbeat: scratch production build importing the real scriptHost, loopback server, Chrome over CDP; four shapes at 10 s -> `time-cap`; taps answered during each hang; Chrome tree CPU back near zero after terminate (spike windows); A1/A2 in the real Worker |
| B1 | AC13, AC15, AC20, I4, I7, I11 | NM | n/a | v1 legs except "reserved name corrupt" and "bidi corrupt", plus: rows S1-S10 in the new order (config `v:2` -> newer, Gate 1 F5); a built-in name (for example `list_files`) reads `ok`; U+202E, U+2028, U+E0041, U+00AD or a lone surrogate in source, description, parameter key or parameter description -> `held`; duplicate id and duplicate name -> corrupt; parameter description over 4096 -> newer |
| B2 | I7 | NM | n/a | v1 legs plus: every forbidden class refused at write in each string, parameter descriptions included; built-in name refused; `updateScript` and `removeScript` accept a `held` entry; `scripts-too-large` carries used and limit bytes |
| B3-B5, B7, B10-B12 | as v1 | as v1 | as v1 | as v1 |
| B6 | AC5, AC16, I3 | NM | n/a | v1 legs plus: `readScriptApprovalsStatus` for absent, ok, newer (`v:2`), corrupt (`{`, `[]`, `{"v":"1"}`, `{"v":1,"approvals":[]}`) and sealed; `approveScript` refuses `newer` and `unreadable` with bytes unchanged |
| B8 | AC4, I8 | RR | 8ababbf11: new restoreClearsScriptApprovals.test.ts on the restoreClearsFolderConsent.test.ts harness (default clear deps, `getAppStore` mocked to an in-memory store), install path: seeded `consent/script-approvals.json` bytes are unchanged after a landed restore; expected the exact empty v1 bytes pinned by B6. No new import needed | bytes from B6 |
| B9 | AC4, I8 | RR | 8ababbf11: same file, boot path (`beforeFirstWrite`) | as B8 |
| B13 | AC16, I12 | NM | n/a | `resetCorruptScriptApprovals`: corrupt -> empty v1 bytes; newer, ok and absent -> refused, bytes unchanged (absent stays absent); sealed -> refused; a file that turns ok between the UI read and the call -> `not-corrupt` |
| B14 | AC17, I12 | CG | passes on 8ababbf11 (raw seeded bytes) and after | `revokeAllToolGrants()` leaves `consent/script-approvals.json` byte-equal |
| B15 | I8 | CG | passes before and after (no `consent/` key travels) | grantsNotExported.test.ts new leg: a seeded `consent/script-approvals.json` with a synthetic workspace id appears in no `.rtb` entry and no `.bin` byte (Gate 1 F8b) |
| C1-C5, C7, C10 | as v1 | as v1 | as v1 | as v1 |
| C6 | AC2, AC5, I1, I3 | NM | n/a | v1 legs plus outcome tags: a script returning `Stopped before x ran.` or `{"error":1}` -> step outcome `ran`; refusals -> `refused`; caps and Lua errors -> `error` (Gate 1 F9) |
| C8 | AC2-AC4, AC13, AC15, AC19, I4, I10 | NM | n/a | v1 legs plus: an approved entry with a built-in name or `held` state is not listed; Hybrid with a workspace lists it; a run without a workspace lists none |
| C9 | I1 | CG | passes after C1 | gateBypassInventory additions with distinctive identifiers (Gate 1 F8e): `runScriptCall(` only in mcp.ts and scriptTool.ts; `createScriptHost(` only in scriptTool.ts and scriptMeasure.ts; the script branch is the first statement of `dispatchToClient`; scriptTool.ts passes `SCRIPT_CAPS` |
| C11 | I6 | NM (build, CI) | n/a | util/checkScriptWorkerDist.mjs in ci.yml after the build (advisor flag 7, O-6 settled as CI) |
| C12 | AC14, I10 | NM | n/a | `listWorkspaceServerTools` with `reservedNames` holding `fetch_x` and a fake server listing `fetch_x` and `y`: `fetch_x` skipped, `skippedTools` notice count 1, `y` admitted; the script stays in `advertisedFor` |
| C13 | AC1 | CG + NM | CG leg passes on 8ababbf11 and after | a fixture workspace without `scripts`: `advertisedFor` tools JSON equals a literal captured at 8ababbf11 (CG); after C1 the run start makes no consent-store read (NM, spy) (Gate 1 F8a) |
| U1 | AC13, AC15, AC16, AC18, AC20, MC-9736 | NM | n/a | v1 legs plus: readable removal asks `alertConfirm`, cancel writes nothing; rename-to-use and needs-edit statuses, both editable; newer approvals file shows "update the app" and no reset; corrupt shows reset, confirm cancel writes nothing, confirm writes empty v1; space used and left shown |
| U2 | AC2, MC-9736 | NM | n/a | v1 legs plus: parameter descriptions shown with visible tokens; no Approve for held or reserved-name entries; Approve with a newer file writes nothing and says update |
| U3, U4 | as v1 | as v1 | as v1 | as v1 (U4 covers the new keys) |
| P2 | AC2, AC6 | acceptance (PC) | n/a | C2 build on the PC (Tauri desktop or Node server page): type, approve and call a script twice through the real UI with a mock provider; one hang shape ends at 10 s |

Removed from v1: A5 as written (tap capture), the heartbeat legs of A10, P1 and D3, P2 at C1.

## Mutants to kill
v1 mutants M1-M3, M6-M9, M12-M35 stand with their killers, except where changed below. Removed: M4 (tap reports nothing), M5 (tap capture unchecked), M10 (timer at `ready`), M11 (`done` after `mem-trip`): their mechanisms no longer exist.

| id | stage | breaks | killed by |
|---|---|---|---|
| M4' | A | `setMemoryMax` not called, or called after the user chunk ran | A4 uncaught legs, A5 `getMemoryMax` leg |
| M5' | A | any refused allocation ends the call (a tap that ends on first refusal) | A4 churn and `..` legs |
| M10' | A | user chunk loaded with mode null | A2 binary leg (message differs: `bad binary format`, Gate 1 F6) |
| M11' | A | number result via JavaScript `String(n)` | A6 `5.0` and `maxinteger` legs |
| M36 | A | arguments pushed through wasmoon value conversion (integral numbers become integers) | A8 `float` leg |
| M37 | A | error text read through wasmoon's full conversion and clipped after | A11 scan (no typed `lua_tolstring` cwrap call); A9 reply-size leg is a guard only |
| M38 | A | memory status mapped to lua-error | A4, T1 |
| M39 | A | measure entry installed outside the MEASURE block or marker missing | A12 |
| M40 | A | abort while queued still spawns | A10 |
| M41 | B | reserved (built-in) name read as corrupt | B1 |
| M42 | B | forbidden character read as corrupt, or parameter descriptions not checked | B1, B2 |
| M43 | B | reset writes over a newer file | B13 |
| M44 | B | reset writes over an ok or absent file | B13 |
| M45 | B | `revokeAllToolGrants` also clears script approvals | B14 |
| M46 | B | config `v:2` read as `config` (S2 after S3) | B1 |
| M47 | C1 | server tool kept on a clash (`reservedNames` ignored) | C12 |
| M48 | C1 | reserved-name or held entry advertised | C8 |
| M49 | C1 | ok result left untagged | C6 tag legs |
| M50 | C1 | Hybrid gets no scripts | C8 |
| M51 | C2 | readable removal without confirm | U1 |
| M52 | C2 | reset offered for a newer file, or Approve writes with a newer file | U1, U2 |

Accepted as not observable from Lua: clearing `package.loaded` (as v1). M37 is weakly observable (the reply is clipped either way); the scan is its killer.

## Device and PC rows owed
Note 9 phone, leased device-runner, synthetic data, release-profile APK built from the stage branch, renderer measured by pid, metrics sanity-checked against a busy window (spike rule, as v1). Stage A rows run on a MEASURE release APK (`VITE_RISU_MEASURE=1`) of the A branch through `__risuScriptMeasure.run` over CDP; no consent file or `scripts` block is hand-seeded.
- D1 (A): with Wi-Fi off, `return 2+2` returns `4` through the built Worker asset; its glue loads from the app (`tauri.localhost/assets/glue-*.wasm`, SHA-256 equal to the host copy); `wallMs` recorded (soft, MC-7895).
- D2 (A): the four hang shapes at the real 10 s cap: `time-cap`; a CDP touch answered during each; renderer CPU about one core during the hang, idle after (spike windows).
- D3 (A, N-2): kill run-on from outside: a device-side loop reads `/proc/<renderer pid>/task/*/stat` every 100 ms during shape A and D; the Worker thread is the task whose utime advances about one core; record the time from `t1` (terminate, clock aligned by an `adb shell date` offset) to its utime stopping or the task leaving. If no task can be identified, D3 records the spike's window method and the plan drops the kill-latency claim; UI copy never promises a faster stop than the bound measured.
- D4 (A): 20 kill cycles, each a fresh Worker with a 12 MiB ballast string (under the cap with the 2x peak, Gate 1 F2) then `while true do end`, killed 400 ms in: renderer RSS by the same pid at baseline, peak and end; peak must move (sensitivity check).
- D5 (A): uncaught 40 MiB `string.rep` -> `memory-cap` within 1 s; the `pcall` variant returns `survived...`; the 8 MiB churn returns `finished:8388608`; renderer RSS back near baseline.
- D9 (A, advisor flag 9, N-3): start shape D, send the app to the background for 30 s, return; record whether `time-cap` fired at about 10 s (`t1 - t0`) and whether renderer CPU fell while backgrounded. If the timer was late and the core stayed busy, the session asks the maintainer whether a running script ends when the app goes to the background (the advisor's question 3); no in-Worker timer is added.
- D6, D7 (C2): as v1.
- D8 (C2, MC-350, advisor flag 10): a build of current main holding a workspace with skills, deny rules and hooks, updated in place to the C2 build: the workspace is intact, Scripts is empty, no consent file is needed. (B3/B4 cover the other direction.)
- Minimum repeat set when WebView, Tauri or the build pipeline changes: D1, shape D of D2, one D5 case (advisor strategy 4).
- If any hang shape survives `terminate()` on the device, stop the ticket; never fall back to main-thread Lua.

## Risks and trade-offs
- Per-call start-up, one Worker at a time, shared 64 KiB config, `.rtb` carrying inert source, latent `auditRequired`, hot shared files: as v1.
- Largest single string is about 15 MiB: `string.rep` and buffer growth peak at about 2x the result (executed). The approval text says "up to 32 MiB of memory", which is the heap figure.
- Scripts that hold close to 32 MiB may still fail where an unbounded Lua would not; scripts under the cap finish even with many recovered refusals (58 at 8 MiB churn).
- A script can label its own error as memory-cap with `error('not enough memory', 0)`; only the message changes.
- The sandbox depends on wasmoon's typed `LuaWasm` API and the raw `_lua_tolstring` export, both pinned by the lockfile; A4-A9 and T1 fail on a behaviour change.
- wasmoon's limit check compares a new block's size with Lua's type tag in `oldSize` (index.js:413); a fresh block no larger than that tag (about 10 bytes) is never refused. No Lua object is that small (INFERRED from Lua 5.4 object sizes, not executed); the cap stays hard in practice.
- MEASURE: a normal build may still emit the worker chunk if Vite emits worker assets at transform time; no shipped code references it, and A12 plus `pnpm check:dist` pin that the marker is gone. Stage A records which happens (diagnostic).
- Character rule by class refuses some legitimate text (a ZWJ emoji sequence in a description); the refusal names the character.
- The per-call prompt for a script is the plain confirm with name and JSON arguments cut at 800 code points (toolApproval.ts:99, :121-124; toolAuthorize.ts:58-59), not the approval card; on hosted pages "device-local" means that server's store (inferred). Both shown to the maintainer at D6 (advisor flag 12).
- Heartbeat removed: kill latency is a sampled bound (D3), not a message timestamp.
- T1 running inside Vitest's fork pool is not demonstrated; fallback is the same test as a Node script in the C1 CI step.

## Note: trigger Lua off the main thread
As v1 (not scope; #1619 or a new ticket).

## Finding dispositions

### Gate 1 round 1 (gate1r1.md)
| finding | disposition | where |
|---|---|---|
| F1 settled O-1..O-4 not in body | ADDRESSED: `readScriptApprovalsStatus`, `resetCorruptScriptApprovals` (corrupt only), Approve refusals, banner; clash via `reservedNames` into `taken`; Revoke all untouched; readable-removal confirm; Hybrid. Tests B6, B13, B14, C8, C12, U1, U2; mutants M43-M45, M47, M50-M52 | sections 2, 5, 6 |
| F2 memory fixtures wrong under the cap | ADDRESSED and re-executed (v1.out, v2.out): ok leg 12 MiB with the 2x comment; 15 MiB ok, 16 MiB fails; D4 ballast 12 MiB; Risks line. The amended MC-9731 also changes the `pcall` leg to ok | section 3, A4, D4, D5 |
| F3 heartbeat cannot reach the harness | ADDRESSED by removal (advisor flag 6): no heartbeat, hook or `ready`; device and PC rows reach the real host through `__risuScriptMeasure` (MEASURE build) or the scratch build; kill run-on measured from outside by per-thread stat (D3), with a stated fallback | sections 4, D3 |
| F4 reserved name read as corrupt | ADDRESSED per MC-9739 amended: reader never judges built-in names; listing and UI give "rename to use"; corrupt is structural only (I11); B1 leg; M41 | section 1 |
| F5 S3 unreachable | ADDRESSED: config `v` > 1 row moved before the unreadable row (S2); M46 | section 1 |
| F6 binary chunks via mode null | ADDRESSED and executed: raw `luaL_loadbufferx(..., '=script', 't')`; status 3 `attempt to load a binary chunk (mode is 't')` for dumped bytes and a header-shaped text; A2 leg; M10' | section 3 |
| F7 unbounded error read | ADDRESSED and executed: raw `_lua_tolstring` with length, 4 KiB read (15 MiB error read bounded in v1.out); wasmoon error conversion never used; A9, A11; M37 | section 3 |
| F8a AC1 has no test | ADDRESSED: C13 | tests |
| F8b no export guard | ADDRESSED: B15 in grantsNotExported.test.ts | tests |
| F8c abort while queued | ADDRESSED: A10 leg; M40 | section 4 |
| F8d use the direct restore precedent | ADDRESSED: B8/B9 in new restoreClearsScriptApprovals.test.ts on that harness | tests |
| F8e C9 regex too broad | ADDRESSED: `runScriptCall(` and `createScriptHost(` | C9 |
| F9 untagged ok result | ADDRESSED: every script result tagged; C6 legs; M49 | section 5 |
| F10 restore clear over newer file | ADDRESSED as a recorded derived rule with source (MC-8522, MC-3415, toolGrants.ts:421-440); orchestrator confirms the reading (Open items) | section 2 |
| F11 tap trips on recovered refusals | ADDRESSED: moot, tap removed; MC-9731 amended; the F11 case now finishes (A4 `..` leg, 35 refusals) | section 3 |
| F12a audit `ws: null` | REBUTTED with source: workspace-server calls also log `ws: null` (toolAudit.ts:239; toolAuthorize.ts:253 passes `ws` only with a hook); MC-9735 amended says "as for any tool", entry shape unchanged. No change | section 5 |
| F12b harness not in Stage A list | ADDRESSED: `Agents/Tools/lua-worker/` in Stage A | stage table |

### Senior-advisor (advisor1.md)
| flag | disposition | where |
|---|---|---|
| 1 device evidence two stages late | ACCEPTED: `scriptMeasure.ts`, installed in the store2/maintenance.ts MEASURE block, marker `__risuScriptMeasure` in checkReleaseDist.mjs (CI `pnpm check:dist`); D1-D5 and D9 on a MEASURE APK of the A branch before C1; C1 has no device row; C2 keeps D6-D8 through the real UI | sections 4, 7, D rows |
| 2(a) own allocator via `lua_setallocf` | DECLINED with source: after MC-9731's amendment nothing needs to observe refusals, so no allocator code is needed; wasmoon's traced allocator with the typed `setMemoryMax` (index.js:399-428, :522-524) is hard and counts from state creation, while an allocator swapped in after `createEngine` starts its count at zero with about 17 KiB live (v1.out `used0=17854`). No `addFunction` interception remains either (A11 scans for it) | section 3 |
| 2(b) ask the trip question | DONE by the orchestrator (MC-9731 amended) | requirements |
| 2(c) pin the churn case | ACCEPTED and executed: 8 MiB x 60 finishes with 58 refusals (v2.out); A4 leg; M5' | A4 |
| 2(d) collector pause 100 | DECLINED: moot under the amended rule (refusals do not end calls); `collectgarbage` stays removed | section 3 |
| 3 policy violations read as corrupt | ACCEPTED: `held` state for characters; built-in names judged at listing; corrupt structural only; S-d narrowing rule | section 1 |
| 4 character rule holes | ACCEPTED: one class-based rule over every shown or sent string, parameter descriptions capped; B1, B2, U2 | section 1 |
| 5 contract in Lua terms | ACCEPTED and executed: mode `t`; Lua-side number text (`5.0`, exact `maxinteger`); stated argument mapping, raw pushes; bytes cut by length, NUL kept, invalid UTF-8 replaced; prelude is the environment of any host | sections 3, 4 |
| 6 cut the heartbeat | ACCEPTED: removed with the hook and `ready` | section 4 |
| 7 CI regression over a real thread | ACCEPTED: core and shell split, T1 over `node:worker_threads`, C11 in CI. N-1 executed at Node level (n1.out: TS core with an extensionless relative import and `wasmoon` loads in a thread on Node 24.19 via `module.registerHooks`; shapes A-D die on `terminate()` in 7-11 ms, CPU 0 in the next 400 ms; CI runs Node 24, ci.yml:87/120/155); inside Vitest DESIGNED | T1, C11 |
| 8 S-e and #1272 note | ACCEPTED | section 1 |
| 9 background row | ACCEPTED as D9 at Stage A, conditional question exactly as the advisor wrote it | D9 |
| 10 D8 vacuous | ACCEPTED: redefined | D8 |
| 11 budget fits about two full scripts | ACCEPTED: space used and left, refusal names bytes; numbers unchanged (MC-9734) | sections 1, 6 |
| 12 facts for D6 | ACCEPTED: in Risks and D6 notes; audit hash settled by MC-9735 amended (no hash) | Risks |
| Missed insight (no JS value enters Lua) | ACCEPTED: I5 addition, A13 | section 3 |
| N-1 | EXECUTED at Node level (above); Vitest leg owed by the A session | Open items |
| N-2 | ADOPTED as D3 with its two branches | D3 |
| N-3 | ADOPTED as D9 | D9 |
| N-4 | EXECUTED here for the chosen outcome (v1.out, v2.out); the A session re-runs inside its sandbox | A4 |

## Side-effect check of the v2 changes
- Tap, `mem-trip`, heartbeat, `ready` removed: the host's message set shrinks to `done`/`fail`; v1 A5, M4, M5, M10, M11 lose their targets and are replaced (A5, M4', M5'); the measure entry gives timing (`t0`/`t1`) that `ready` used to give for D1. No reader of `ready` remains.
- Raw C API instead of `doString`: wasmoon's traceback and error conversion are no longer used, so error details carry no traceback (model text is shorter); `LUA_MULTRET` is not used, first result only, as v1.
- Lua-side number formatting: results change from v1's `String(n)` (`5` -> `5.0`); this is model-facing text only and is now host-independent.
- Argument mapping: schema `number` arguments arrive as floats, so `tostring(a.n)` reads `2.0`; scripts that need integers declare `integer`. This becomes part of the Lua contract (S-e surface).
- Cap set after prelude, runner and arguments: those bytes count against 32 MiB (at most about 90 KiB with a 64 KiB argument object), never exceeded because arguments are capped at 64 KiB.
- `held` state: the reader output type gains a state; the UI, listing and mutators handle it; `removeUnreadableScripts` no longer removes those entries, which is the point (no source loss).
- Built-in names judged at listing: a later build's new built-in only hides a script; the reader and stored bytes are unaffected.
- `reservedNames` in `listWorkspaceServerTools`: optional input, existing callers and tests unchanged; the skipped-count notice now also counts names taken by scripts.
- MEASURE entry: Stage A now touches one app file (store2/maintenance.ts) inside a folded block; a normal build drops it (A12, `pnpm check:dist`). A MEASURE APK exposes a pure-Lua runner to page JavaScript, no new authority.
- C11 in ci.yml: one more step in the existing job; it fails CI if a build drops the worker chunk or loads glue remotely.
- Restore clear over newer files: unchanged from v1 behaviour, now recorded as a derived rule.
- Character rule widened: B2 refuses more input; stored entries with those characters become `held`, never removed.
- None of these touches `hooks`, F-a..F-d, the `.bin` path, toolGrants.ts or the audit entry shape.

## Premises
- P-1 to P-16: as v1 (REOPENED or INHERITED there, re-confirmed by Gate 1's spot-checks of P-2, P-3, P-4, P-7, P-10 to P-13, P-15). P-11 is superseded in its tap part by P-17.
- P-17 REOPENED by execution (v2scratch/v1.mjs, v1.out): traced allocator plus `setMemoryMax(32 MiB)`, raw `luaL_loadbufferx` mode `t` and raw `lua_pcallk`: statuses, sizes, number texts and bounded reads as quoted in section 3.
- P-18 REOPENED by execution (v2scratch/v2.mjs, v2.out, diagnostic counter around wasmoon's own allocator): recovered refusals 58 (8 MiB churn), 14 (6 MiB), 35 (`..` to 12 MiB), 0 (12 MiB `rep`), 1 (`pcall` 40 MiB).
- P-19 REOPENED by execution (v2scratch/n1, n1.out): Node 24.19 runs a TS module with `import type`, a bare `wasmoon` import and an extensionless relative import in `worker_threads` through `module.registerHooks`; tsconfig.json:12 `verbatimModuleSyntax: true` keeps type imports erasable; CI Node 24 (ci.yml:87, :120, :155).
- P-20 REOPENED: wasmoon allocator and limit (index.js:399-428, :519-529), `loadString` mode null and chunk name (:101-112), error conversion (:362-392), typed API (luawasm.d.ts:44-151), raw `_lua_tolstring` export (index.js:1366).
- P-21 REOPENED: MEASURE pattern (measureFlag.ts:9; store2/maintenance.ts:260-266; importBench.ts:1-4), release markers (util/checkReleaseDist.mjs:14), CI step (ci.yml:137), marker tests exist (saveRequestProbe.test.ts among 10 files naming checkReleaseDist).
- P-22 REOPENED: server `taken` set and notice (runServerTools.ts:72, :423-429); listing call for both modes (utilityConversation.svelte.ts:1297-1308); `advertisedFor` (advertisedFor.ts:30-40); Revoke all (toolGrants.ts:379; WorkspaceToolGrants.svelte:44).
- P-23 REOPENED: audit `derivedWs` (toolAudit.ts:239) and gate `ws` only with a hook (toolAuthorize.ts:253).
- P-24 REOPENED: outcome tagging (mcp.ts:488-500, :559-568; ToolStepOutcome toolLoop.ts:83).
- P-25 INHERITED FROM GATE 1 (executed by the reviewer, not re-run): under mode null a header-shaped JavaScript string gives `bad binary format` (gate1r1 F6), which M10' relies on.
- Derived rules (for Gate 1, not product choices): the restore clear over a newer approvals file (section 2); forbidden characters make `held`, not corrupt; `memory-cap` is status `LUA_ERRMEM`; schema `number` is a Lua float; the Worker cut uses the `capResult` rule.

## Open items
- Orchestrator: confirm the F10 reading (restore clear writes over a newer approvals file under MC-8522/MC-3415; MC-9738 governs reading and Approve). If read otherwise, it becomes a maintainer question before Stage B.
- Stage A session owes: T1 inside Vitest's fork pool (if it cannot load, the same test runs as a Node script in the C1 CI step, next to C11); whether a normal build still emits the worker chunk (diagnostic); that the maintenance.ts MEASURE block runs on the Android MEASURE APK (else any MEASURE-gated boot site with the same marker).
- Device lease for the Stage A rows (D1-D5, D9) on the Note 9 phone; a MEASURE release APK build of the A branch (local full build allowed for APK builds).
- Conditional maintainer question only if D9 fails: end a running script when the app goes to the background (advisor question 3).
- Low-priority copy leftover: as v1.

## Commands run
- PowerShell: listing of `%TEMP%/risu-b715/1447r` and its scratch folders; `git -C <worktree> rev-parse HEAD` (8ababbf11fbdbb94d4134efde9d203b30171552b); `git status --short` (`?? Agents/mc/1447-replan.md`); junction `v2scratch/n1/node_modules` -> worktree node_modules (scratch only).
- Read: plan1b.md (whole), gate1r1.md (whole), advisor1.md (whole), Agents/mc/1447-replan.md (whole), advscratch/a1.mjs and a3.mjs; spike findings :100-130.
- Bash (read only, worktree): every source range cited in P-17 to P-24 and section 3 (wasmoon index.js and luawasm.d.ts, vitest config and setup, tsconfig, measureFlag.ts, importPhaseRing.ts, checkReleaseDist.mjs, maintenance.ts, importBench.ts, runServerTools.ts, advertisedFor.ts, utilityConversation.svelte.ts, toolAudit.ts, toolAuthorize.ts greps, mcp.ts, toolLoop.ts, grantsNotExported.test.ts head, serverToolText.ts exports), plus node version, ci.yml node-version lines, package.json versions, MC-3415 and MC-8522 text.
- Execution (scratch, outside the repository; Node v24.19.0 on Windows, wasmoon 1.16.0 from the worktree's node_modules; Node V8, not a WebView):
  - `node v2scratch/v1.mjs <worktree>` -> v2scratch/v1.out (26 cases plus the dumped-bytes case, all listed in section 3 or the tests).
  - `node v2scratch/v2.mjs <worktree>` -> v2scratch/v2.out (5 cases, all listed in P-18).
  - `node v2scratch/n1/drive.mjs` -> v2scratch/n1.out (6 cases: control `4`, memory error, shapes A-D killed in 7.1-11.0 ms with 0 ms CPU after).
- Not run: Vitest, `pnpm`, any browser, any device, any repository write.

Artifacts: this file; `%TEMP%/risu-b715/1447r/v2scratch/{v1.mjs, v1.out, v2.mjs, v2.out, n1.out}` and `v2scratch/n1/{core.ts, prelude.ts, shell.mjs, drive.mjs, node_modules (junction)}` (scratch, mine; remove the junction as a link only).
