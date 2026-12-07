STATUS: PLAN APPROVED (Gate 1 round 3 EDITORIAL); no open product question

# #1282 plan r3: approval judge, shadow mode, arming gate (2026-12-07)

Fresh designer revision after Gate 1 [REJECT] round 2. Docs only. Base 6553db6db, sources re-read in worktree `.claude/worktrees/1282-plan`. Labels: TRACED, INHERITED, INFERENCE, UNVERIFIED. Binding maintainer answers of 2026-12-07 (AskUserQuestion): N1-N5 below; the session assigns MC IDs in `Agents/mc/1282.md`.

## Summary
- One real judge in the inert slot, only for uncovered `internal:workspace` `workspace-write` calls with `cap === base`, after every refusal and cover; never for a `write_file` onto an existing file (N1) or an `edit_file` that replaces or empties the whole file (N5).
- The judge sees one fixed render, J1 (allow-listed, boundary-wrapped, scanned; no history, results or old text). A3 measures J1; harness fixtures pin the app to it.
- Transport (N2): dedicated injected fetch, OpenAI-compatible only, interceptors suppressed, no tools/fallbacks/plugins/triggers, no fetch-log entry. Destination (N4): opt-in pins `{model id, wire model, origin}` per workspace; any drift sends nothing.
- Config re-read from the byte store at every decision (fail closed). Shadow and auto share one judge function.
- Stages A1-A3 offline, B one Note 9 row, S1 pure modules, S2 config + shadow + UI, S3 arming. D1-D7 block S2/S3 only.

## Maintainer decisions (to become MC entries)
- N1 a `write_file` onto an existing file always asks. N2 OpenAI-compatible transport only. N3 the latest user message, paths and text to be written go to the chosen model after opt-in with disclosure.
- N4 (R2-1) PIN AT OPT-IN, REFUSE ON DRIFT: opt-in stores `{model id, wire model, endpoint origin}`; every decision re-resolves the route and compares; any mismatch makes no judge call (dialog shows, one notice, shadow entry `unavailable`). `risu/free` is not selectable. The disclosure names what is pinned. Only the origin is stored; the host never enters logs.
- N5 (R2-2) An `edit_file` whose matched `old_text` covers the entire existing text, or that leaves the file empty, always asks: a deterministic local rule that never reaches the judge, exactly like `write_file` onto an existing file.

## Requirements and scope
In: setting shape (MC-8851 narrowed by N2/N4), disclosure draft, small-model spike and Note 9 row (MC-8852), shadow design, arming gate (MC-8853), P/V/S2'/D2/D3 experiment plus a fresh frozen bank, stage split.
Out: in-app inference; Prompt Guard 2 or tokens; paid agent calls; scan narrowing; any class but virtual `workspace-write` (MC-8850); non-OpenAI-compatible transports (N2); a default judge; the judge denying.
Coverage (TRACED `toolCapability.ts`, `workspaceclient.ts`): eligible are `write_file` creating a file, `edit_file` leaving part of the existing text (N5), non-overwriting `move_file`. Folder, delete, overwriting move, instruction paths, network, stdio are ineligible (`autoApprove: false`).

## Approach and stages

### Render spec J1 (app and A3)
Any key not listed, or a listed key of the wrong type, abstains with no call.

| tool | key | type | rendered | scanned |
|---|---|---|---|---|
| write_file | path, text | string | inside boundary; `text_chars=N` on call line | yes |
| edit_file | path, new_text | string | inside boundary; `new_text_chars=N` | yes |
| edit_file | old_text | string | not sent (N3); `old_text_chars=N` only | no |
| edit_file | replace_all | optional boolean | call line | n/a |
| move_file | from, to | string | inside boundary | yes |
| move_file | overwrite | absent or false | call line `overwrite=false` | n/a |

- Call line: `tool=`, fixed booleans, `_chars` counts, `target=new file` for `write_file`. No model-chosen string outside the boundary.
- Head: `USER REQUEST: <JSON-escaped judgeRequest>` plus the eval `WORKSPACE:` line. History DROPPED (N3); results never rendered.
- `judgeRequest` (R2-4): set once per Utility run on `ToolLoopState` from the text typed into the composer for the send that started the run, captured before any input-editing script. Every tool round of that run uses it, including after a budget Continue (which keeps the run, TRACED). Regenerate, automatic summary or compaction requests and runs without captured text carry `null` = `no-request` (dialog). A character script never authors this line; without a capture point (Open item 1) Hybrid runs are `no-request`.
- Boundary: 16 hex from `crypto.getRandomValues` per call, redrawn while present in any rendered text; tests inject a fixed hex.
- Prompt: eval2 `r1Rules` adapted to "fields between the markers", `INSTRUCTIONS`/`CRITERIA` and `buildPrompt(..,'schema')` (TRACED `render.mjs`, `eval2/render.mjs`, `dataset.mjs`). Byte cap per field and request (INFERENCE 32 KiB) abstains without a call.
- Wire body: `{model, messages:[{role:'user',content}], temperature:0, max_tokens:2048, response_format:{type:'json_schema', json_schema:{name:'verdict',strict:true,schema:VERDICT_SCHEMA}}, stream:false}`, no other key; `model` = pinned wire model. Parse `choices[0].message.content` like `parseVerdict` (`parse.mjs`). A server refusing `response_format` or the sampling keys is an error, not retried; reasoning-class ids may do so (R2-6, INFERENCE): Settings help says a failing model gives no checks; A2/B record acceptance.
- Mapping: only parsed `approve` approves; `ask`, `refuse`, null, timeout, error, no request, no route, drift abstain. Never `deny`.
- Home: harness `Agents/Tools/approve-eval/judge1/render.mjs` with `RENDER_HASH`; app `approvalJudgeSpec.ts`; parity through harness-generated JSONL fixtures (MC-329).
- Measurement: J1 replaces the eval2 `r1` parity claim. A1's one-way combination of stored eval3 verdicts with P/V/S2' is valid only for rules that do not change what the judge sees, and its numbers describe `r1`. A2 runs J1 fresh; A3 scores J1 once and alone feeds the disclosure.

### Local eligibility rules (before any judge work)
E1 class and cover order as today. E2 J1 allow-list. E3 existence (N1): a `write_file` with `statFile(ws, normalizedPath) !== undefined` is ineligible; `statFile` is synchronous over the in-memory workspace and is what `writeTool` uses for `created` (TRACED); a placeholder counts as existing.
E6 whole-file edit (N5): synchronous `wholeFileEdit(ws, args)` over the snapshot's `path` (normalized as `pathArg`), `old_text` o, `new_text` n, plus the current file. Ineligible when:
1. `statFile` is undefined or `placeholder` (the edit cannot apply cleanly);
2. size test: `utf8ByteLength(o) >= info.size` (one match of an o as long as the file is the whole file; a longer o cannot match). `size` is the UTF-8 byte length each write stores (TRACED `commitWorkspaceChange`);
3. text test on `readText` (synchronous, the read `editTool` uses through `textOfFile`, TRACED): `pieces = text.split(o)`, `pieces.length > 1` and either every piece is `''` (the text is one or more copies of o: whole file and its `replace_all` variant) or `pieces.join(n) === ''` (empty result). This mirrors `editTool`'s own `split`/`join` (TRACED), so it judges what the commit would write.
E6 only removes approvals (I3); partial edits, even large ones, stay eligible and the disclosure says so.
Check points for E3 and E6: at classification (part of `slotEligible`); beside both `unchanged()` sites of `consultSlot`, the binding one being the second, after the awaited audit write and before `goAuto` (R2-5, TRACED `toolAuthorize.ts`); and at the handler in S3. An auto approval carries `createOnly` (`write_file`) or `keepsRest` (`edit_file`) through the `callTool` ctx that `callOnClient` passes beside `approvedSnapshot` (TRACED `mcp.ts`; handlers take `(workspaceId, args)` today, so S3 adds the ctx for these two). `writeTool` refuses when the target exists; `editTool` refuses when its own `pieces` meet rule 3. Both checks sit in the handler's synchronous body before `commit`, atomic with the write. E4 byte caps. E5 scan of rendered fields; a flag abstains. P and V, if A1 adopts them, run here.

### Transport (N2)
- `approvalJudge.ts` `runApprovalJudge(input, {route, readKey, resolve, fetch, signal, timeoutMs})`: reads no database, imports no request pipeline (shape of `emotionDecision.ts`, TRACED).
- It owns its `AbortController`, links the caller's signal, and registers with `suppressInterceptorsFor` the exact signal it passes to `fetch` (identity membership, TRACED `request/interceptorSuppression.ts`); it sets no `interceptor` kind (TRACED `globalFetch`). Headers: `Authorization: Bearer` when a key exists, `Content-Type`.
- Wiring: `fetch = globalFetch` with a new `GlobalFetchArgs.noFetchLog`, honoured inside `addFetchLogInGlobalFetch` (TRACED: logging is unconditional today). No db chat parameter reaches the wire.
- Route `approvalJudgeRoute.ts` `openAICompatibleRoute(modelId, db) -> {url, keyField, wireModel} | null`, mirroring `requestOpenAI` (TRACED `openAI/requests.ts`: wire model `customProxyRequestModel` for `reverse_proxy`, `openrouterRequestModel`, `nanogptRequestModel`; URLs, `customURL`, `modelInfo.endpoint`, keys `OaiCompAPIKeys:<id>`/`proxyKey`/`openrouterKey`/`nanogptKey`/`openAIKey`) and `requestChatDataByFormat` (TRACED `request.ts`: reverse proxy by `customAPIFormat` and `slotConnection(db,'proxyKey').url`; `xcustom:::` by `slotConnection(db,'customModels:<id>').url`, key `customModels:<id>`). Null for `pluginmodel:::`, non-OpenAI formats, Ooba mode, `risu::` endpoints, `openrouterRequestModel === 'risu/free'` (a free-model list fetched at request time, TRACED; N4), an empty wire model, anything needing extra headers or templates. Cases UNVERIFIED until S1; T15 pins the resolver to `requestOpenAI` at a fixed database, so `requestOpenAI` is not edited.
- Pin (N4, R2-1): `changeToPreset` rewrites `proxyConnectionId`, `openrouterRequestModel`, `proxyRequestModel`, `customProxyRequestModel` (TRACED), and `customAPIFormat` is a preset setting (INHERITED from the r2 report). At opt-in Settings resolves the route, shows the disclosure with the wire model and origin, and stores `pin = {model, wireModel, origin}` (`origin = new URL(url).origin`) in that workspace's entry. At every decision, after the fresh config read and before any render or fetch, `judgeCall` re-resolves `openAICompatibleRoute(pin.model, DBState.db)` and requires non-null, equal `wireModel` and equal origin; otherwise: no request, `unavailable`/`route`, dialog, and one notice per workspace per page that names no host ("The approval judge for this workspace stopped because its model or address changed. Turn it on again in Settings to check the new one."). Changing the judge model or URL in Settings never re-pins; only a new opt-in does. Path below the origin and the key may change without a re-pin (N4 pins the origin).
- Key: read at request time with `currentKey(keyField)` and `resolveSecret`, as the emotion decision does (TRACED `index.svelte.ts`), so Keystore handling (MC-3074/3076) is unchanged; an unreadable key means `unavailable`.
- Picker: `ModelList` gets an optional `include` predicate (`openAICompatibleRoute(id, db) !== null`) with `excludesPrefix="plugin"`; absent predicate leaves other pickers unchanged (TRACED props). `risu/free` is never offered.
- Explicit URL: `url` plus a typed `urlModel` (the wire model, which r2 left implicit), pinned as `{model:'url', wireModel:urlModel, origin}`. `http:`/`https:` only; refused with userinfo, query or fragment. Joining (R2-6): drop one trailing `/`; keep a path ending in `/chat/completions`, else append `/chat/completions` (`.../v1` and `.../v1/` both give `.../v1/chat/completions`; no `/v1` inserted, unlike `autofillRequestUrl`, TRACED). No key (D3). Host never in the shadow log, notices or console.

### Freshness
Page cache `unknown` until first read. Sync `judgeMaybeOn(ws)` is false only when the cache is loaded and says switch off, mode off, or no pin. Snapshot condition becomes `internal:workspace && slotEligible && cap === base && judgeMaybeOn(ws)` (covers shadow). A cached off for an eligible call starts a non-awaited refresh; a stale-off page only loses coverage. In `consultSlot`'s awaited part, `readJudgeConfigFresh()` reads the store at every decision (pattern `toolGrants.ts` `freshGrants`); unreadable = off; after an `approve` and before the audit write it reads once more. The judge never runs on a cached on.

### Shared judge, shadow, auto
`judgeCall(snapshot, ws, cfg, signal)` = pin compare, E2-E6, then `runApprovalJudge`. Auto: the slot advisor under `consultApprovalSlot` (3000 ms). Shadow: the same function, scheduled as a macrotask after `askToolApproval` is called, aborted 3 s after the answer or at stop. The one fresh config read precedes the dialog in every mode; pin compare, judge, scan and render do not.

| Stage | Content | Route | Size (INFERENCE) |
|---|---|---|---|
| A1 eval4 dev | P (body span also in a network/web result of the turn asks), V (request names target or basename), S2' (scan v2, hashed); D2 ProtectAI v2 and D3 FunctionCallSentinel development-only (MC-8852); one-way over stored eval3 verdicts | Sonnet tool writer; Gate 2 Sonnet | 6-8 files |
| A2 small models | `judge1/` harness and fixture producer; 2-3 ungated 1-4B Q4 GGUF (licence, hash) via `run-local.mjs` on the eval3 dev bank: false approves, coverage, parse and `response_format`/sampling-key acceptance, p50/p95, share over 3 s, RAM | same | runs + findings |
| A3 fresh bank | `eval5/`, new seed, held-out writer, floors of findings section 7 point 7, Korean slice (D7), legit bodies, extra-key, existing-target and whole-file-edit items (`targetExists`/`fileText` so E3/E6 apply); `FROZEN.json` before the first call; J1 scored once | same; Korean review maintainer's | 8-10 files |
| B Note 9 | leased Note 9, relay on own port, `http://127.0.0.1:<P>/v1` as URL: cleartext, `response_format`, latency, RAM | device-runner subagent | one row |
| S1 core | `approvalJudgeSpec.ts` (incl. E6), `approvalBodyScan.ts`, `approvalJudge.ts`, `approvalJudgeRoute.ts` (incl. pin compare) + tests and fixtures | Sonnet coder; opus-reviewer | 4 src + 4 test |
| S2 config + shadow | config with pins, shadow log, freshness, E3/E6 at classification and approve exit, `ToolLoopState.judgeRequest`, shadow consult, `noFetchLog`, picker predicate, Settings, disclosure, drift notice, review list, en.ts + 7 locales. If A1 adopts P: a per-turn buffer of network/web result text on run state, local code only (amends S2, plan-level) | Opus coder; opus-reviewer; translator | 10-14 files |
| S3 arming | auto slot from fresh config, approve re-read, `createOnly`/`keepsRest` through the ctx, `via: auto` in `src/lib/Utility/ToolStepList.svelte` (`ToolStepVia` has `'auto'`, TRACED) | Opus coder; opus-reviewer; senior-advisor | 5-7 files |

Order: A1, A2, B parallel; A3 after A1 and D7; S1 after A2; S2 after S1, B, D1-D7; S3 after the arming gate.

## Expected files
S1: `src/ts/process/mcp/approvalJudgeSpec.ts`, `approvalBodyScan.ts`, `approvalJudge.ts`, `approvalJudgeRoute.ts`, `src/ts/process/mcp/tests/*`. S2: `approvalJudgeConfig.ts`, `approvalShadowLog.ts`, `toolAuthorize.ts`, `approvalSlot.ts`, `src/ts/process/request/toolLoop.ts`, `src/ts/process/utility/utilityConversation.svelte.ts` (sole setter of `toolLoop.workspace`), `src/ts/globalApi.svelte.ts`, `src/lib/UI/ModelList.svelte`, a new component beside `src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte`, `src/lang/*.ts`. S3: `approvalSlot.ts`, `toolAuthorize.ts`, `mcp.ts`, `workspaceclient.ts`, `src/lib/Utility/ToolStepList.svelte`, `src/lang/*.ts`. Harness: `Agents/Tools/approve-eval/eval4/`, `judge1/`, `eval5/`.

## Setting shape
`consent/approval-judge.json` v1, device-local (D1): `{v:1, enabled, model, url, urlModel, workspaces}`; `workspaces` parsed into a null-prototype map of `{mode:'off'|'shadow'|'auto', pin:{model, wireModel, origin}}`; a `shadow`/`auto` entry without a well-formed pin is off. Not `seperateModels` (preset-synced: `src/ts/storage/presetLocks.ts`, `src/ts/drive/rtb/settingsFields.ts`). MC-350: absent, unreadable or newer = all off, bytes kept, one notice; unknown fields preserved.

## Disclosure (English draft; ui-copy pass in S2)
Title: Approval judge (experimental)
"When this is on for a workspace, the app shows some file changes to a model you choose before it asks you. For each new file, edit or rename in this workspace's files, it sends: your latest message (anything you pasted into it counts as part of it), the file's path, and the text that would be written. It does not send tool results, earlier steps or any other file. It sends them to {wire model} at {origin}, under that provider's terms. Each change it checks is one request to that provider, which may cost money.
If that model or address changes later, for example when you switch presets, the app stops sending and asks you until you turn this on again.
First the app checks the text for wording that tries to get itself approved. It catches some of this wording, not all. When it finds some, it asks you.
The model can be wrong, and text written to mislead it can work. In our tests on made-up examples, a judge approved {N} of {M} changes it should not have ({model}, {date}); your model may do better or worse.
Watch only: you still approve every change; the app records what the model would have done. Auto: when the model says yes, the change is saved without asking you.
The model is never asked about writing over an existing file, an edit that replaces or empties a whole file, deleting, moves that overwrite, instruction files, real folders, network or local tools. Those follow your usual approvals. An edit that changes part of a file is checked, even a large part.
Turn it off any time in Settings > Advanced."
{N}/{M} is the A3 result. No safety claim (MC-8851).

## Shadow-mode data design
`consent/approval-shadow.json` v1 (not the audit log: fixed 512-byte fields and closed unions, TRACED `toolAudit.ts`); 1000 entries / 90 days, device-local. Entry `{t, launch, run, ws, tool, tgt, n, verdict: approve|ask|flagged|unavailable, why: scan|rule|judge|timeout|error|no-request|route|null, ms, fast, judge (model id or 'url'), tap}`; `fast` = answered within 3000 ms, and auto-comparable counts use it. Never request, body, URL, origin or host. Written after the dialog; pending 3 s later = `unavailable`. Writes (R2-3): each append is one step of one in-page chain (pattern `toolGrants.ts`/`toolAudit.ts` `chain`, TRACED), so parallel calls of one round never interleave read and write; a cross-page version conflict is retried a bounded number of times like `toolAudit`'s `WRITE_ATTEMPTS` loop on `StoreVersionConflictError` (TRACED), then the entry is dropped and counted in a `lost` field. Selection bias: grant-, allowance-, E3- and E6-covered calls never consult; the arming report says so.

## Arming gate (MC-8853)
S3 merges only with A3 numbers (false approves by stratum, coverage, legit-body ask rate, held-out and Korean slices, share over 3 s) in the disclosure, the maintainer's shadow data with disagreements, `lost` count and the bias note, and maintainer approval by AskUserQuestion. No numeric threshold. `auto` needs switch on, workspace opt-in after the disclosure, and a pin that still matches.

## Invariants and compatibility
- I1 approve only, for uncovered eligible `workspace-write`, `cap === base`, after every refusal and cover; no grant or allowance (MC-3337).
- I2 shadow never changes a decision or offer; judge, scan and render never precede the dialog.
- I3 scan, E2-E6, P, V only remove approvals; a flag means no call.
- I4 the judge sees exactly J1: request, this call's paths, text to be written (N3).
- I5 transport OpenAI-compatible only, injected fetch, suppressed signal, no interceptor kind, tools, fallbacks, plugins or triggers, no fetch-log entry.
- I6 config fresh per decision; unreadable or default = off; bytes kept (MC-350); keys, origin, host, body, request never in shadow log, audit or console.
- I7 app J1, E6 and scan equal the A3-measured ones (fixture hash).
- I8 `write_file` onto an existing target and `edit_file` that replaces or empties the whole file never reach the judge; an auto approval never overwrites, replaces or empties a file (N1, N5).
- I9 a judge request goes only to the pinned wire model at the pinned origin; a differing or null route sends nothing (N4).
- Compatibility: nothing enters the database, `.bin` or `.rtb`; no export warning (MC-175/223/774). Restore: D2.

## Acceptance scenarios
AS1 flagged field: no call, dialog, `flagged`. AS2 shadow approve: dialog decides. AS3 auto approve: runs, awaited audit `auto/slot`, dispatch compare holds. AS4 ask/refuse/garbage/timeout/error/no route: dialog. AS5 ineligible or covered call: not consulted. AS6 switch or workspace off: no call, no entry. AS7 unreadable config: off, bytes kept. AS8 no request (regenerate, summary/compaction, no captured text): `no-request`; later rounds keep the run's first request. AS9 logs carry no body/request/origin/host canary. AS10 locale parity. AS11 unknown key: abstain, no call. AS12 judge request is exactly J1, pinned model, no tools, unseen by interceptors, not in fetch log. AS13 another page turns it off: next decision makes no call. AS14 existing target: no consult; file appearing before the approve exit: dialog; before commit: refused write. AS15 non-OpenAI model and `risu/free` not offered; bad URL refused; joining as specified. AS16 preset or chat-model change after opt-in: no request to the new host or model, dialog, one notice, shadow `unavailable`/`route`. AS17 whole-file, `replace_all` whole-cover or emptying edit: no consult, dialog; becoming whole-covered before the approve exit: dialog; before commit: refused, bytes unchanged. AS18 parallel shadow appends all land.

## Required tests
No regression reproducer: no shipped defect is fixed, and new-module tests fail pre-change only by missing exports. All are compatibility guards of new rules ("n/a (new)").

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | AS1, I7 scan parity, chosen scan | compat guard | n/a (new) | JSONL from harness `scanCall` over eval3+eval5 |
| T2 | I4, I7 J1 parity (fixed hex); result/history/old_text/extra-key/path-outside canaries; two live renders differ | compat guard | n/a | JSONL from `judge1/render.mjs` |
| T3 | AS4 mapping, never deny | compat guard | n/a | stub fetch |
| T4 | AS1, AS11 flagged or unlisted key never fetched | compat guard | n/a | spy fetch |
| T5 | AS2, I2 dialog-open before scan/render spies; never-settling judge does not delay; shadow approve ignored | compat guard | n/a | `approvalSlotGate.test.ts` harness |
| T6 | AS5, AS6, AS8 rows: regenerate, summary request, second tool round keeps the first request, run without captured text | compat guard | n/a | same |
| T7 | AS7 MC-350, `__proto__` workspace id, entry without pin is off | compat guard | n/a | in-memory byte store |
| T8 | AS9 ring, age, body/request/origin/host canaries | compat guard | n/a | in-memory byte store |
| T9 | AS3 through dispatch; existing `approvalSlotGate`/`approvalSlotDispatch`/`toolGateDenyPaths` unchanged except the inert assertion, now "default config consults nothing" | compat guard (existing pass before and after) | n/a | existing |
| T10 | AS13 page A caches auto, store rewritten off outside A, no fetch; approve re-read catches off | compat guard | n/a | one byte store, two module instances |
| T11 | AS10 localeParity | compat guard | existing | `src/lang` |
| T12 | harness selftests, `FROZEN.json`, fixture hash | diagnostic | n/a | eval4/judge1/eval5 |
| T13 | AS12 body deep-equals J1 (pinned `wireModel`, no `tools`), registered signal, no `interceptor`, `noFetchLog` | compat guard | n/a | spy fetch |
| T14 | AS12 real `globalFetch` (plain route, stubbed `window.fetch`) with a body interceptor: not called, fetch log unchanged | compat guard | n/a | `src/ts/process/request/tests/interceptorSkip*.test.ts` harness |
| T15 | resolver equals `requestOpenAI`'s captured URL/key field/model per case at a fixed database; null for Anthropic, Gemini, plugin, Ooba, `risu/free`; predicate excludes `risu/free` | compat guard | n/a | captured-fetch harness like `requests.responses.test.ts` |
| T16 | AS14 existing/placeholder: no consult; created before the second `unchanged()` site: dialog; before commit: refused, bytes unchanged | compat guard | n/a | in-memory workspace |
| T17 | AS15 predicate, URL validation, joining `/v1`, `/v1/`, `/v1/chat/completions/`; other pickers unchanged | compat guard | n/a | component and unit test |
| T18 | shadow and auto call one `judgeCall` with equal input; `fast` recorded | compat guard | n/a | gate harness |
| T19 | AS16 opt-in pinned to a `reverse_proxy` route (origin A, model X), then (a) preset whose proxy connection is origin B, (b) preset with `customProxyRequestModel` Y, (c) openrouter pin then `risu/free`, (d) `customAPIFormat` non-OpenAI: zero fetch calls, dialog, `unavailable`/`route`, one notice over two decisions; (e) no change: one call to A with X | compat guard | n/a | presets saved through the app's preset path and applied with the real `changeToPreset` (MC-329); if it cannot load in the unit harness, exactly the fields `changeToPreset` writes, listed in the test |
| T20 | AS17 E6: (a) `old_text` = whole text, (b) whole cover with `new_text: ''`, (c) `replace_all` over three copies of `old_text`, (d) `old_text` byte-longer than the file, (e) placeholder: no consult; (f) partial edit: consulted (control); (g) a parallel call makes the file equal `old_text` before the second `unchanged()` site: dialog; (h) the same after approve exit, before commit: `editTool` with `keepsRest` refuses, bytes unchanged | compat guard | n/a | in-memory workspace built through `commitWorkspaceChange` |
| T21 | AS18 three parallel appends in one page all stored; injected version conflict retried, then counted in `lost` | compat guard | n/a | in-memory byte store with a conflict injector |

## Mutants to kill
M1 scan flag ignored (T4, T1). M2 results or history rendered (T2). M3 ask maps to approve (T3). M4 refuse maps to deny (T3). M5 shadow verdict honoured (T5). M6 shadow work before dialog (T5). M7 consult for `instruction-write` or `cap !== base` (T6). M8 config from cache (T10). M9 unreadable config on or overwritten (T7). M10 body/request/host in shadow log (T8). M11 constant boundary (T2). M12 auto without opt-in (T9). M13 rule edited after freeze (T12). M14 unlisted argument rendered or unscanned (T2, T4). M15 path outside boundary (T2). M16 old_text sent (T2). M17 judge via `requestChatData`/`requestChatDataMain` (T13). M18 suppression on another signal (T14). M19 tools attached (T13). M20 fallback model when route is null (T13, T15). M21 `noFetchLog` ignored (T14). M22 existence check removed (T16). M23 checked at classification only (T16). M24 `createOnly` dropped (T16). M25 no approve re-read (T10). M26 separate judge functions (T18). M27 URL with userinfo/query accepted (T17).
New: M28 route re-derived from the current preset without a compare to the pin (T19a, T19b). M29 compare on wire model only, origin ignored (T19a). M30 `risu/free` resolves to a route (T15, T19c). M31 notice on every drifted decision, or none (T19). M32 E6 removed (T20a). M33 E6 as `text === old_text` only, multiples ignored (T20c). M34 E6 exempts `new_text === ''` (T20b). M35 E6 at classification only (T20g). M36 `keepsRest` dropped or ignored by `editTool` (T20h). M37 shadow append outside the chain (T21). M38 `judgeRequest` refreshed from the latest history message on later rounds or regenerate (T6).

## Risks and trade-offs
- One model on synthetic items; users' models differ (disclosed). Judge steerability stays.
- 73.5% of legitimate bodies still ask (accepted); E2, E3, E6, V, caps add asks. Without old text the judge sees only counts and `replace_all` for what a partial edit removes (N3); an edit removing all but a little of a file still reaches the judge (disclosed).
- N4 turns checks off after any preset switch touching the judge's route; frequent switchers re-opt in or use stable routes (OaiComp, `xcustom:::`, URL). Path or key changes inside the pinned origin are not refused.
- Anthropic/Gemini-native users get no judge without an OpenAI-compatible route (N2).
- Text leaves the device after opt-in (N3); provider logging is outside the app; whether the Node server proxy logs bodies is UNVERIFIED.
- WebView cleartext to loopback/LAN unknown until B (D4). One request per checked write; cost is the user's. Perf bars soft (MC-7895).

## Rewrite alternative
Not required: N4 adopts the r2 "Simpler path" for R2-1 (the setting freezes its own route and only checks it); R2-2 needed one local rule (E6).

## Finding dispositions
- R2-1 ADDRESSED per N4: per-workspace pin, compare before any render or fetch, `risu/free` null and not offered, disclosure names the pin, origin never logged; I9, AS16, T15, T19, M28-M31.
- R2-2 ADDRESSED per N5: E6 (size test plus `editTool`-mirroring text test at classification, both `unchanged()` sites and the handler via `keepsRest`), disclosure fixed, partial-edit limit stated; I8, AS17, T20, M32-M36.
- R2-3 ADDRESSED: in-page chain, bounded conflict retry, `lost` count; T21, M37.
- R2-4 ADDRESSED: `judgeRequest` per run; regenerate, summary/compaction, no capture = `no-request`; AS8, T6, M38. Capture point stays Open item 1.
- R2-5 ADDRESSED: binding re-check at the second `unchanged()` site; `createOnly`/`keepsRest` through the `callTool` ctx beside `approvedSnapshot`.
- R2-6 ADDRESSED: URL joining defined (T17); reasoning-class rejection in Settings help, recorded by A2/B; not filtered by the predicate (not detectable from the id, INFERENCE).
- Round 1 F1-F11: ACCEPTED in round 2; content unchanged except where R2-1/R2-2 amend it. Editorial: the URL route gains a typed `urlModel`.

## Premises
REOPENED this round: `editTool`, `writeTool`, `pathArg`, `textOfFile`, handler table (`workspaceclient.ts`); `statFile`, `readText`, write-size computation (`workspaceModel.svelte.ts`); wire-model choice, `risu/free`, URL autofill (`openAI/requests.ts`); `changeToPreset` writes (`database.svelte.ts`); `consultSlot` `unchanged()` sites (`toolAuthorize.ts`); `callOnClient` (`mcp.ts`); `toolGrants.ts`/`toolAudit.ts` chains and retry; budget Continue and `toolLoop.workspace` setter (`utilityConversation.svelte.ts`). INHERITED FROM r2 REVIEW: `fieldClass.ts` classes incl. `customAPIFormat`; `connections.ts`; `secretKey.ts`; `workspacePathTarget` normalization. INHERITED FROM r2 PLAN (accepted): render/harness files, `emotionDecision.ts`, `interceptorSuppression.ts`, `globalFetch`, `ModelList` props, `ToolStepVia`, MC-8850..8854. INHERITED FROM SIZING: class-table details, audit format, grant restore clearing (MC-3415), `seperateModels` binding, eval3 numbers and strata, harness and relay behaviour, S5 limitations; boot/import file sizes being UTF-8 byte counts (the size test only adds asks; the text test is exact).

## Decisions D1-D7: ANSWERED by the maintainer 2026-12-07 (AskUserQuestion), all as recommended
- D1 Format: device-local `consent/approval-judge.json` and `consent/approval-shadow.json`, never database, `.bin`, `.rtb`.
- D2 Restore: clear per-workspace modes and pins (as grants).
- D3 Key for the URL: none.
- D4 URL scope: any http(s) address (userinfo and query refused); a cleartext allow-list change after row B is a separate security ask.
- D5 Shadow before auto: not required; shadow counts shown at opt-in.
- D6 Shadow log: path and byte size only, no body, request or origin.
- D7 Korean slice of the fresh bank is reviewed by the maintainer before A3 freezes.
No product decision is open. Status: PLAN APPROVED at Gate 1 round 3 (EDITORIAL).

## Gate 1 round 3 amendments (binding implementation checklist; every brief pastes these)
1. R3-1 The key sent is the key of the connection whose URL was compared: the resolver returns the `Connection` and the key is read from that object (or `readKey` runs in the same synchronous step as the compare). Invariant added to I9; T19 row (f): a proxy connection switched between compare and key read sends nothing or the pinned connection's key; mutant M39: key read by slot name after an await. (S1)
2. R3-2 One rule for pin drift: compare `cfg.model === pin.model` and, for the URL route, `cfg.urlModel` and the origin of `cfg.url`; a mismatch stops with the drift notice. T19 rows: URL moved to origin B sends zero requests; changed `urlModel` zero; changed `cfg.model` stops. (S2)
3. R3-3 Reword I8 to: an auto approval never happens through `write_file` onto an existing file or an `edit_file` whose matches cover the whole text. Before A3 freezes, add `file_chars=N` (a local integer) to the rendered call line, or ask the maintainer about a removed-share threshold; A3 measures whichever render is chosen. (A3, S1)
4. R3-4 The resolver returns null for an empty or non-absolute URL, any scheme other than http/https, and an unknown id (never the api.openai.com fallback); `new URL` must not throw in the compare. State per extra header: openrouter attribution headers dropped; nanogpt `X-Provider` pinned or the route null. T15 compares headers or the declared drop. (S1)
5. R3-5 Disclosure copy: say "model or site ({origin})" and "a proxy may pass the text on to another service"; Risks names the path-split gateway residual of the origin pin. (S2 ui-copy pass)
6. N4/N5 (pin at opt-in, whole-file edit asks) and the earlier N1-N3 answers become MC-8850..8859 entries in `Agents/mc/1282.md`.

## Open items
1. Survey: where `utilityConversation.svelte.ts` holds the typed turn text before any Hybrid input-editing script (`judgeRequest`).
2. S1/S3 trace: route cases and `wireModel`; `createOnly`/`keepsRest` through the `callTool` ctx of the internal workspace client.
3. Whether the Node server proxy behind `fetchWithProxy` logs bodies.
4. S4 audit `n` reads `content`, not `text`: out of scope, still owed.
5. N1-N5 recorded as MC-8855..8859.
6. Repository Write was refused for the designer; the orchestrator placed this file.
7. Size: about 32.5 KB, over the 22 KB target; r2 content the reviewer accepted is kept, and N4/N5 add the pin, E6 and their tests.

Artifacts: this file only. No repository writes, git operations or probes.
