# #1651 / #1717 sizing, 2026-12-16 (docs only)

Refs #1651 and #1717; no closing keyword. Base: origin/main `c7b5cf164`, worktree `.claude/worktrees/size1651`, no application, Rust, Kotlin or CI change, no device or PC run in this session. This file extends the merged plan v6 (`Agents/stages/1651/PLAN.md`, PR #1713, cited as PLAN) and does not repeat its C1 design (PLAN Q1-Q7). It updates what changed since and answers the sizing questions of the brief.

Labels: MEASURED (a committed record of a run), INFERRED (from cited source), RECALLED (platform fact not re-checked here), UNMEASURED. Perf bars are soft (MC-7895, MC-10715); containment, safety, consent, data-integrity and compatibility bars bind. Hardware: every device number is a Note 9 (SM-N960N, Exynos 9810, Android 10, WebView 156, a floor-class device) unless stated; PC numbers are i9-13900KF/64 GB and are best-case lower bounds, so ratios are argued, not absolutes. Memory leads.

Method: three native investigators (post-plan developments, current code map, decision layer; reports in `%TEMP%\size1651`, not committed) read the sources; their file:line cites are quoted here and are checked by the Gate 2 doc-verifier. Line cites into `scriptings.ts` moved since plan v6 (#1716, #1718, #1808); each is re-read at the HEAD above.

## 1. What the tickets promise, and what is already decided

**#1651** (size:large, area:performance, post-0.1.1; issue body): a native out-of-process Lua host the #1447 host interface can be swapped to, "same limits, same kill semantics, same consent/audit contract"; web and Node keep the Worker host; questions listed: process model Android vs desktop, IPC cost, outside-process memory and kill enforcement, no key or consent material reachable, second-Lua-build burden, and "whether the gain over the Worker is measurable on the Note 9". It depends on #1447 Stage A and its baseline numbers "decide whether this is worth doing". Tier 2.

**#1717** (TL-3 spike, post-0.1.1; issue body): scratch spike S1-S3 (COOP/COEP on the Tauri Android protocol, WebView2, Node, a static host; 10,000 synchronous Worker-to-main round trips). "Starts only if TL-1 row L1 shows trigger Lua blocking the main thread, and the maintainer decides (OQ-E, MC-10212)". The issue and PLAN cite `Agents/mc/1651.md`; that file no longer exists on main (its entries were folded into `Agents/Maintainer-Context.md`).

Decisions that already fix the shape (quoted briefly; Maintainer-Context.md line numbers from the decision-layer report):

| MC | Fixes | Source |
|---|---|---|
| MC-9720 | Offloading uses Web Workers (run on all four hosts); Rust only where no JS twin is needed or native code owns the bytes; Rust twins with parity tests "are not adopted" | MC.md:48715-48719 |
| MC-9730/9731/9732/9737 | tool scripts: 10 s per call, Worker terminated by the page; 32 MiB Lua heap (amended: caught OOM continues; 128 MiB linear bound); always the page's own Worker, never a server process; host "can be replaced" by a native out-of-process host "explored separately"; an in-app-process native thread was set aside because it cannot be killed | MC.md:48951-48953, 48955-48957, 48959-48961, 48979-48981 |
| MC-9733/9735/9736 | consent re-checked every call, audit names the tool, one hash; a host swap changes none of them | MC.md:48963-48977 |
| MC-175, MC-349 | upstream cards keep Lua-visible behaviour; only V2.1 plugin execution is retired (data stays) | MC.md:6160-6192, 12139-12150 |
| MC-10211 | the ticket is judged on "performance and memory benefit", not only crashes | MC.md:49872-49876 |
| MC-10212 | trigger Lua: TL-1 measure, TL-2 release, TL-3 Worker spike only if TL-1 shows Lua still blocks the main thread; "Native trigger Lua is not proposed" | MC.md:49878-49882 |
| MC-10213 | tool-script isolation wanted as a property, spike first (G0, scratch AndroidX JavaScriptSandbox), G1-G4 conditional on results returned to the maintainer | MC.md:49884-49888 |
| MC-10218 | no low-memory refusal for tool-script calls | MC.md:49914-49918 |
| MC-10440..10442 | trigger Lua is capped at 5 s of main-thread time per stretch, always on, no setting, upstream-compatible cards included | MC.md:50485-50501 |
| MC-10446 | a script that replaces the hook escapes the cap; "isolation from deliberate scripts belongs to the #1447/#1651 track" | MC.md:50521-50525 |
| MC-10714 | #1651 (with #1717) deferred past the first public release | MC.md:50748-50749 |
| performance-revisit direction (untracked draft, `Agents/Handoffs/pending-mc-7895.md:36-39` in the main checkout) | "as fast as reasonably possible", where reasonable means no break of multiplatform compatibility, no excessive maintenance burden, no added persistence or security risk; move processes out of the WebView where practical | draft MC, not folded |

Binding consequence: an out-of-process native shape is the only native shape left (MC-9737), and a Rust-hosted Lua is a JS twin plus a second Lua build under MC-9720's own exclusion unless it is the only host on a platform that has no twin need (PLAN Q9 states the amendments a G1 build would need; none is made).

## 2. The problem as the repository records it, and what a native host changes

Two different Lua workloads; the ticket text blurs them.

**Tool scripts (the #1447 Worker; what #1651 would swap).** MEASURED in the Stage A record cited by PLAN (`SA:48-53`): renderer main thread answered within 60 ms during hangs, only `DedicatedWorker` busy; renderer memory +84.4-98.1 MiB on the D5(i)/(ii) staircase-to-cap stress rows, not a typical approved call (bound 136.1), back within 5 s, same pid; 10 s time-cap ended at 10.9 s in the background row. Derived (INFERRED, worst case): against the heavy-chat renderer PSS of 262-273 MiB (section below) that is roughly 31-36 % for at most 10 s per approved call; against idle renderer 139 MiB it is 61-71 %. A native host removes that transient from the renderer and adds a process baseline (A5 sandbox/V8 isolate, A1 ART per call; UNMEASURED) and a cold start (Worker 248-487 ms today, `SPIKE:114`). Net device memory does not fall (PLAN Q8 A table). The one gain is fault isolation: a Lua VM escape or host OOM cannot take the renderer down. MC-10446 names exactly that as what remains. Stage A's renderer survived every recorded row (the "0 losses" count is PLAN's wording, not re-found in `SA:44-55`); the only recorded renderer loss was a page-heap OOM class (PLAN Q9, raw:209-222), so no crash evidence ties a loss to tool scripts.

**Trigger Lua (page main thread; the maintainer's heavy-card pain).** All MEASURED on Note 9 phones, n=3 launches, one synthetic fixture (HEAVY1462: 400 messages, 4 identical 2,003-line `triggerlua` triggers), mock reply:

| Quantity | Value | Source (Findings under `Agents/`) |
|---|---|---|
| Renderer PSS home / open heavy chat / after warm sends | 139.2 / 245.9 / 272.8 MiB (open adds +100-145 MiB: DOM, CSS, lore, Lua together; "none of it is Lua memory by itself") | `Findings-2026-12-11-1715-lua-memory.md:13-46` |
| Lua linear memory on the heavy card | stays 16 MiB (glue start size), about 6 % of the 262 MiB renderer; a 64 MiB-allocating card reaches 69.2 MiB and does not shrink without release | same |
| After TL-2 release (5 min idle) | PSS falls 68.0 MiB (alloc card) and 11.5 MiB (heavy card); natural countdown first null at 297 s, 18.3 MiB less | `stages/1716/device-rows.md:9-37` |
| Lua wasm share of main-thread non-idle samples, heavy send | 40.7 % (about 8.5 s of about 20.9 s per send; 6 profiled sends, one phone). The earlier 16 % used a wrong denominator and is superseded | `Findings-2026-12-11-1715-clicktovisible-longtasks.md:30-44` |
| Single Lua call, warm / worst | 112-143 ms / 210 ms (226 ms in the follow-up) | `...1715-lua-memory.md:19-31`, clicktovisible follow-up |
| Calls per send | editOutput 1,408-1,692 calls, 7.3-8.1 s summed (about 4.5-5.4 ms each); editDisplay 1,788-2,072 calls | `Findings-2026-12-11-1774-lua-edit-chain-attribution.md:9-18` |
| Long tasks per heavy send | 38-81 over 50 ms; exactly 2 of 1.0 s or longer in 12 of 12 sends (1,127-1,519 ms) | clicktovisible follow-up |
| Who owns the 1.0-1.3 s tasks | not established: 6 of 15 long frames are a tokenizer `Worker.onmessage` continuation, 5 are the click handler with about 1.1 s unattributed script; the chain reading is INFERRED | same; #1774 reads the edit chain as unlikely |
| PC (best case, pre-#1464) | Lua 47.9 % of busy; editOutput 5,141 ms over 3,956 calls | `Findings-2026-12-07-lua-api-cost.md:12,37,45` |

What a native out-of-process host would change, by workload:

- Tool scripts: moves up to about 85-100 MiB for at most 10 s off the renderer; adds isolation; adds a cold start and a baseline. No main-thread change (already in a Worker).
- Trigger Lua: nothing, because native trigger Lua is already ruled out (MC-10212) and cannot work: the 39 card-visible synchronous APIs read and write live `DBState` on the main thread (section 3). The trigger-Lua levers that already shipped are the 5 s cap (#1718/#1824) and release after idle (#1716). What is left is main-thread CPU, which only a Worker (TL-3/TL-4) or a yield could address, not an out-of-process host, whose IPC would sit inside the same synchronous calls (`invoke` 16 B median 10.0 ms on the Note 9, `Agents/Findings-2026-11-28-async-measurements.md:15`; about 3,500 boundary crossings per send, INFERRED 35 s if each were an `invoke`).

## 3. Mechanism, options, contracts, boundaries

### 3.1 The synchronous-API contract Lua scripts rely on today (trigger Lua; HEAD source)

- 59 `declareAPI` calls in `src/ts/process/scriptings.ts`: 39 card-visible synchronous, 11 `async`, 4 promise-returning (`alertInput`, `alertSelect`, `alertConfirm`, `sleep`), 5 hidden (confirmed by command, partition unchanged from PLAN B).
- The 39 synchronous names: getChatVar, setChatVar, setChatVarChanged, getGlobalVar, stopChat, alertError, alertNormal, getChatMain, getChatData, getChatRole, getRecentChatsMain, setChat, setChatRole, cutChat, removeChat, addChat, insertChat, getChatLength, getFullChatMain, cbs, setFullChatMain, logMain, reloadDisplay, reloadChat, getName, setName, getDescription, setDescription, getCharacterFirstMessage, setCharacterFirstMessage, getPersonaName, getPersonaDescription, getAuthorsNote, getBackgroundEmbedding, setBackgroundEmbedding, getLoreBooksMain, upsertLocalLoreBook, getCharacterLastMessage, getUserLastMessage.
- All re-resolve the live chat and owner at call time (`currentChatFor`/`ownerFor`), not at engine build; setters write synchronously and several return observable values (`setChatVarChanged` returns whether it changed; `setCharacterFirstMessage`/`setBackgroundEmbedding` return booleans; `setName`/`setDescription`/`setFullChatMain` throw on bad input). `cbs` runs the whole CBS parser (`risuChatParser`) over live state; whether it has write side effects was not traced (UNCERTAIN, matters for any sync bridge).
- Per-run access ids (`accessKey`, `ScriptingSafeIds`) gate state-changing APIs and are revoked in `finally` and at a cap trip; the fast chat-reader path is conditional on `json` being the captured value (MC-8810).
- Entry is already asynchronous: `runScripted` is awaited by its three production callers (`triggers.ts:1765`, `scriptings.ts:2248`, `:2297`). INFERRED: only the Lua-to-JS direction needs a synchronous return; the call into Lua can cross a Worker boundary as a promise. This is why a blocking sync bridge (SharedArrayBuffer + `Atomics.wait`) is the only path that keeps card Lua unchanged.
- Hosting: trigger Lua runs wasmoon 1.16.0 in the page, loaded lazily since #1808 (`await import('./luaRuntime')`). Cap: `src/ts/process/luaTimeCap.ts` (`LUA_CALL_BUDGET_MS = 5000`, count hook every 1000 instructions on the global state and the single callback thread, per synchronous stretch). It depends on wasmoon internals (`callbackContext`), so a wasmoon upgrade can break it.
- There is no host-agnostic Lua conformance suite for trigger Lua. The shared corpus for the tool-script host is `src/ts/process/mcp/script/tests/luaFixtures.ts`, imported by four sandbox tests, `scriptHostThread.test.ts` and `Agents/Tools/lua-worker/`.

### 3.2 Tool-script host (what #1651 swaps)

`ScriptHost.run(req, signal)` behind `createScriptHost` (`scriptHost.ts:122`), one Worker per call, FIFO, 10 s timer ends `time-cap` by `terminate()`, end classes `ok|time-cap|memory-cap|lua-error|bad-result|unavailable|stopped`, `SCRIPT_CAPS` 10 s / 32 MiB heap / 128 MiB linear / 64 KiB result (`scriptHost.ts:31-36`), a null port ends `unavailable` with no main-thread fallback. `scriptSandbox.ts` runs a fresh `LuaFactory` and engine per call with a counted allocator, text-only chunks and an allowlisted prelude (`scriptPrelude.ts`); no JS function is bound into Lua. `scriptTool.ts` re-checks approval synchronously (`lookupScriptApproval`, `unchanged()`) immediately before `host.run`, and `scriptConsentBoundary.test.ts` proves by import-closure that the Worker module graph cannot reach the approvals store, app store or `consent/`. The seam for a native host is `scriptTool.ts:29` (`host ??= createScriptHost()`; PLAN's `st:28` predates later edits). Mutants and tests PLAN lists (RT1-RT10) stay valid for a G1.

### 3.3 Options

| Option | Fits | Isolation gain | Cost and blockers | Verdict |
|---|---|---|---|---|
| **keep wasm Worker (status quo)** | all four hosts, no twin | none beyond Worker | none | baseline; already meets Q4 by construction |
| **A5 AndroidX JavaScriptSandbox running the same `glue.wasm`** (G0) | Tauri Android only; web, Node, desktop keep the Worker | isolated process, memory outside the renderer (RECALLED) | no second Lua build; unknown: wasm support in the sandbox, start-up, baseline, heap-limit semantics vs wasm memory, kill latency, minSdk 24 vs library, API 24-28; neither `androidx.javascriptengine` nor any Lua/wasm Rust crate is present today | the only cheap route to isolation; G0 first row is "does it run WebAssembly at all" |
| **A1 isolated Service plus Rust mlua `lua54` in `alib`** | Tauri Android | separate UID, no INTERNET, no Keystore alias (RECALLED/INFERRED) | second Lua build, JNI keep rule, ART baseline per call, aarch64-vs-wasm32 byte-count parity, every wasmoon bump becomes two-host, parity tests; MC-9720 amendment; no Lua crate in `Cargo.lock` | only if A5 fails, and only if the maintainer then still wants isolation |
| **Rust-hosted Lua in Tauri desktop** (D1/D2) | desktop | none-to-small (same user; desktop keys are plaintext, INFERRED from `src/ts/connections/keyVaultStore.svelte.ts:21-22`, which only defines the vault platform as `none` outside Android) | three OS sandboxes (AppContainer, seccomp/landlock, `sandbox_init`; RECALLED) | rejected; PLAN recommends desktop keeps the Worker |
| **Worker with cross-origin isolation and a synchronous round trip for trigger Lua** (#1717 then TL-4) | trigger Lua on every host that can isolate | none (same renderer) | needs COOP/COEP on Tauri protocol, Node server, static host; absent today (`rg` finds only a telemetry read of `crossOriginIsolated` in `savePassMeter.ts`; the Node server's global middleware sets nosniff, X-Frame-Options and Referrer-Policy and no COOP/COEP); COEP can block cross-origin card assets (RECALLED, MC-175 risk); main thread must service 39 sync APIs while Lua blocks; hosts without isolation keep today's path, which becomes a JS twin under MC-9720 | spike only; see section 4 |
| **async APIs for Worker Lua** | none | none | breaks upstream cards | rejected (PLAN C3, MC-175) |
| **native trigger Lua (Rust/wasmi/JNI)** | none | none | IPC inside synchronous calls, parity breaks, `injectObjects` passes live JS functions | not proposed (MC-10212) |

### 3.4 Security boundaries and critical contracts

- Script sandbox (tool scripts): allowlist prelude, no host function except the allocator, one-way `run`/`cancel` interface, only `type, source, args, schema, caps` cross (PLAN I-N2, I-N3). Trigger Lua has no such boundary: its closures reach `DBState`, alerts, `request` and LLM calls, gated only by per-run ids and `lowLevelAccess`. Any trigger-Lua offload must carry the id model across the boundary.
- Tool gate: approval file `consent/script-approvals.json` lives in the page's byte store; the synchronous re-check right before `run` and the consent import-closure test are the contract. A native port must not import or be handed approval or key material; the closure test covers only the Worker module graph, so a native host needs its own equivalent (new test).
- Key material: on Android the Keystore vault is Kotlin-side; how it is exposed to JS was not traced (UNCERTAIN, G1 G2 would trace it). A1 and A5 isolation relies on OS process isolation (RECALLED).
- Critical contracts under PLAN's rule (opus-reviewer): consent re-check order; containment (time and both memory bounds, one kill per call); `ScriptHost` end classes; any dirty-tracking effect of a Worker trigger host (`markWriteFor` runs synchronously on writes); persisted state: none changes in this sizing, in G0 or in TL-3 (compat: no `.bin`/`.rtb` change, MC-175/223/350 not engaged, scripts stay out of `.bin`, MC-9734). V2.1 plugins are retired (MC-349) and are not a constraint.

### 3.5 Platform matrix

| Host | Tool scripts today | Trigger Lua today | #1651 native shape | #1717 Worker shape |
|---|---|---|---|---|
| Android WebView (Tauri) | module Worker | main thread, wasmoon | A5 or A1 possible | needs COOP/COEP on the Tauri protocol response (Tauri headers setting RECALLED, not checked) |
| Tauri desktop (WebView2/WKWebView) | module Worker (PC rows W1 PASS, `Findings-2026-12-11-1719-webview2-worker-rows.md`) | main thread | none; keep Worker | same, per OS WebView |
| Node server + browser | module Worker | main thread | none; Worker | add headers in `server/node/server.cjs:42-50` |
| plain web | no storage, so no scripts (MC-9732) | trigger Lua runs where the card runs (INFERRED) | none | static host must send headers |

## 4. The #1717 spike: what it must prove

Question: can trigger Lua move to a Worker and keep the 39 synchronous APIs synchronous at acceptable cost, on every host that must keep it, without breaking cards?

What it must establish (S1-S3 as PLAN Q11 defines them, restated as pass/fail with soft framing for speed and binding for compatibility):

1. **S1 isolation reachability.** With COOP `same-origin` + COEP `credentialless` (and the stricter `require-corp` as a control), on Tauri Android protocol, WebView2, Node-served build and a static host: `crossOriginIsolated === true`, `typeof SharedArrayBuffer`, `Atomics.wait` available in a Worker. Binding fail: any host cannot isolate and has no acceptable fallback (then that host keeps today's path, which is a JS twin; maintainer decision under MC-9720). Also binding: a synthetic cross-origin image and iframe (loopback; block proofs on `*.invalid`) must still load, or the failure class is named, because card assets are the MC-175 risk. No probes of RisuAI/Realm services; synthetic fixtures only.
2. **S2 round trip.** 10,000 synchronous Worker-to-main calls via `Atomics.wait`: median and p95, with the main thread idle and with a repeating 200 ms task. Soft framing: scale the result by the measured calls per send (editOutput 1,408-1,692 plus editDisplay 1,788-2,072, plus other API calls, UNMEASURED) to estimate the added wall time per send against the up-to-8.5 s of Lua wasm it would move; a round trip of tens of microseconds is irrelevant, milliseconds is disqualifying (3,500 x 1 ms is 3.5 s). Binding: a sync call must not deadlock when the main thread is itself awaiting the Worker call (the usual pipeline shape).
3. **S3** S2 on WebView2 and desktop Chrome.

Missing from the existing S1-S3 and recommended as a precondition (INFERRED): **what a sync call carries.** `editOutput`/`editDisplay` pass message text and the 59 APIs return chat state; the spike should also time a representative payload (a 4 KB string and a 1 MB `getFullChatMain` result), because structured-clone of large chat state per crossing is the cost the follow-up findings call UNMEASURED.

How to run it cheaply: scratch worktree outside the repo, no repository change. PC legs first (Node server build, a static host, desktop Chrome, WebView2 on the desktop release exe; minutes each, synthetic scripts, `Agents/Tools/lua-worker/` harness reusable). One leased Note 9 leg only for the Tauri Android protocol and Android WebView (one synthetic page, 10,000 round trips); Tab S9 not needed (a Tab S9 run is always asked, MC-2776) and never the Fold 7. A Note 9 leg is a leased MEASURE-style scratch APK; the scratch APK build takes the `android-build` lease and a heavy-job slot (`docs/workflow/live-checks.md`). Tier: spike, no review of code, a fresh reviewer reads the result file.

Pass/fail criteria (proposal): PASS = isolation reachable on Android and desktop and Node with assets intact AND round-trip cost per call, times measured calls per send, is a small fraction of the Lua time moved. FAIL on any host = that host keeps the main-thread path; if Android fails, TL-4 is closed because the Note 9 is where the pain is.

**Should it come first?** No. Evidence says the precondition is unproven in two ways:

- The start condition is split. In aggregate Lua wasm is 40.7 % of main-thread samples in a heavy send (MEASURED, one phone), but no single Lua call is long (143 ms warm) and the 1.0-1.3 s long tasks are unattributed (LoAF names a tokenizer `Worker.onmessage` continuation and the click handler, not Lua). A Worker would "shorten them substantially" only if the glue or per-message calls also move (follow-up finding), and marshalling stays on the main thread.
- The cheaper unblocking row is owed and not run: the #1803 `chatPhaseRing.timeline()` Note 9 row that attributes the 1 s tasks (stage handoff `stages/1803/STAGE_HANDOFF.md:3,6`; lane A logged it Owed). A scheduler yield between Lua passes is the cheapest candidate already named by the follow-up and needs no isolation (not a ruling).

So the order if the maintainer wants to continue: timeline row first, then decide OQ-E, then #1717 PC legs, then the Note 9 leg.

## 5. Staged plan

Tiers per MC-2746. No token costs are claimed (none measured).

| Stage | Scope | Tier / review | Costly to reverse | Depends on | Device/test needs |
|---|---|---|---|---|---|
| S0 (this PR) | sizing record | docs; fresh `doc-verifier` Gate 2 | no | none | none |
| A. attribution | run the owed #1803 `timeline()` row: one heavy send, read Lua vs non-Lua ownership of the 1 s tasks | Tier 0-1, measurement only; existing MEASURE hook | no | maintainer asks; 0.1.1 shipped | one leased Note 9, synthetic HEAVY1462 fixture |
| B. cheap lever (only if A shows chained short work) | scheduler yield between Lua passes or batching of edit passes | Tier 1-2, `editOutput`/`editDisplay` contract is card-visible (MC-175); opus-reviewer if it touches dirty-tracking or ordering | no | A, maintainer | existing send tests plus a Note 9 row |
| C. #1717 spike | S1-S3 plus payload row, PC legs then one Note 9 leg | spike, scratch, no repository change | no | A and an OQ-E "yes"; COOP/COEP question blocked until S1 | PC; one Note 9 for the Android protocol |
| D. TL-4 Worker offload design | an MC-697 bounded rewrite plan (39 sync APIs, id model, cap hook, dirty tracking, JS twin on non-isolating hosts) | Tier 2, Gate 1, designer, opus-reviewer, senior-advisor | yes | C passes on Android and desktop | none until built |
| E. G0 JavaScriptSandbox spike | PLAN Q10 rows G0-1 (wasm at all, stop condition) to G0-9 | spike; fresh reviewer reads result | no | maintainer asks (MC-3622); independent of A-D | one Note 9 plus an API 24-28 emulator; scratch APK |
| F. G1-G4 native tool-script host | per PLAN Q10 (A5 bundle and port, dark landing, selection, desktop) | Tier 2, opus-reviewer, senior-advisor | A1 yes | E and a maintainer decision; MC-9720/9730/9731/9732/9737 amendments | Note 9 MEASURE build, D1-D5, D9 |

First slice (smallest useful): A, the attribution row, because it is cheap, already instrumented and decides whether B, C or neither is the lever. Parallelism: A and E touch no shared file; both need a Note 9 lease, so they serialize on the lease only.

## 6. Decision-critical questions (AskUserQuestion options, first = recommended)

Q1. **Is #1717 (TL-3) still wanted?** (OQ-E, unanswered in the record.)
 - Defer until the #1803 timeline row attributes the 1 s tasks (recommended): costs one Note 9 row, keeps the option.
 - Run #1717 PC legs now: cheap, but answers a question whose benefit is unattributed.
 - Drop #1717 and the Worker-offload line: choose if yield or other levers are preferred.
 Blocked until answered: stages C and D.

Q2. **Does the maintainer still want G0 (tool-script isolation) now?**
 - Defer past the 0.1.1 follow-ups, keep #1651 open as the tracker (recommended): no benefit in performance or memory (MC-10211), no recorded loss tied to tool scripts, 0.1.1 shipped.
 - Run G0 as the next stage: a scratch spike, cheap relative to a build, answers whether A5 can ever carry the property.
 - Drop #1651: close by hand, which the matrix always asks (MC-2744).
 Blocked until answered: stages E and F, and every MC-9720/9732 amendment.

Q3. **If a scheduler yield or batching is the next lever instead of a Worker, open it as a new ticket?** Recommended yes, after stage A names where the 1 s tasks live; scope, tier and card-visible ordering are the maintainer's.

Q4. **COOP/COEP policy** (only if C passes): may the app send isolation headers on the Tauri protocol, Node server and static host given the COEP risk to cross-origin card assets (MC-175)? No MC covers it; do not ask before S1 shows which host can isolate. Blocked: stage D.

Q5 (records, not a maintainer decision): MC-7895 and the performance-revisit direction exist only as untracked `Agents/Handoffs/pending-mc-7895.md` in the main checkout; lane A should fold them. Also `Agents/Handoffs/` is untracked, and `Agents/mc/1651.md` no longer exists (referenced by the #1717 body and PLAN).

What stays blocked regardless: any application, Rust, Kotlin or manifest change; any build of a native host; selection at `scriptTool.ts:29`.

## 7. Recommendation

**Defer both; do not drop #1651; do not start #1717 first.**

- #1651 (native host): no performance or memory case (tool-script transient 85-100 MiB for at most 10 s, already off the main thread; device memory does not fall; trigger Lua cannot go native). The only gain is isolation (MC-10446), which MC-10213 wants only after a G0 spike. Keep #1651 open as the tracker with G0 as its optional next stage, started only when the maintainer asks (MC-3622) after the post-0.1.1 follow-ups. If asked, run G0 before any design for A1; A1 (second Lua build) needs a fresh maintainer decision under MC-9720.
- #1717: its start condition is true in aggregate and false per call, and the evidence that would decide it (the #1803 timeline row and a yield candidate) has not been run. First slice is that row, not the spike. The spike's own blocking risk is COOP/COEP on cross-origin card assets, not round-trip speed.
- Stale in PLAN v6 and superseded here: trigger-Lua memory (now measured), the never-released factory (released after 5 min idle with a glue-globals cleanup), rung 0 (shipped as an app-owned hook, wasmoon `functionTimeout` was refuted), X1 (shipped as #1720/#1727 and in 0.1.1; relay later allowed by its session), lazy wasmoon (#1808). PLAN's I-T1/I-T2/TT1-TT5 describe a TL-2 design that was not built (`Agents/stages/1716/PLAN.md` is the built one).

## 8. Caveats and open items

- All Note 9 trigger-Lua figures are n=3 launches (one launch for the post-cap row), one synthetic fixture, a mock reply, different phones across rows; the 41 % share is one phone and 6 profiled sends. No PC trigger-Lua figure is new since plan v6.
- Fold 7: build and whether it carries X1 are UNKNOWN; Live-State records a 2026-11-27 MVP and no 0.1.1 install. Agents never touch it (MC-2776).
- Not measured anywhere: Note 9 hook overhead beyond one launch (MC-10443 said later), calls per send for all APIs, structured-clone cost per crossing, A5 wasm support, sandbox start-up and baseline, WebView isolation behaviour.
- RECALLED, unchecked here: JavaScriptSandbox isolation and API-level facts, COEP effect on cross-origin assets, Tauri's header settings, wasm memory only grows.
- Not read in full by the investigators: PLAN lines 271+ dispositions were read by me; the older Findings were read for Lua/Rust statements only.
- No MC entry is written (no decision was made in this session); no `Agents/mc/size1651.md`.
