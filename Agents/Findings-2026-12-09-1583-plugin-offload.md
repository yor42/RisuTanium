# #1583 V3 plugin offload: where plugin code runs and what to do about it, 2026-12-09

Ticket yor42/RisuTanium#1583. Source snapshot: origin/main `a6037ffb2` (worktree `1583-plugin-offload`, branch `claude/1583-plugin-offload`). Perf numbers are soft targets (MC-7895); containment and safety bars bind. Labels: MEASURED (with hardware and evidence), SOURCE (file:line read in this worktree), INFERENCE (reasoned, not observed). Nothing here is a product decision except section 9, which records the maintainer's answers.

Evidence files (scratch, outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b715\1583\`):

- E1 `src-report.md`: static source read of `a6037ffb2`. No execution.
- E2 `pc-report.md`: PC runs. Chrome 158.0.8127.108 stable, i9-13900KF, 63.8 GB RAM, RTX 3090, Windows 11 10.0.26300. Best-case hardware.
- E3 `dev1\dev1-result.md`: Note 9 phone 1 (Samsung SM-N960N, serial 29f3cde9193f7ece), Android 10, System WebView 156.0.8078.47. MEASURE build `stageA-measure.apk`, SHA-256 `D041C3A37FD1E2046984044723DAB85E162C603BD82386D025E7CDC8AD675FB5`, built from `c98342a5`, whose `src/ts/plugins` and bootstrap match `a6037ffb2` (orchestrator statement, not re-checked here). Synthetic data, Wi-Fi off.
- E4 [Findings-2026-12-08-dev-p1c.md](Findings-2026-12-08-dev-p1c.md), section "B (#1583) plugin rows" (B1 to B4) and row C1. Earlier phone batch on main at `bbe09474b`, same phone and WebView.
- MC context: [mc/1587.md](mc/1587.md) (MC-9530, MC-9531), [mc/1588.md](mc/1588.md) (MC-9540 to MC-9543), [stages/1619/PLAN.md](stages/1619/PLAN.md) and [mc/1619.md](mc/1619.md) (MC-9720).

## 1. Answer up front

Yes, on Android. V3 plugins run on the WebView main thread and count toward its memory ceiling; desktop Chrome isolates them by default. Moving plugin work off that thread is worth doing on Android, and the reason is placement.

- Every V3 plugin is a hidden sandboxed `srcdoc` iframe in the app document (SOURCE: `src/ts/plugins/apiV3/v3.svelte.ts:2150` creates it, `src/ts/plugins/apiV3/factory.ts:1524-1526` sets `allow-scripts allow-modals allow-downloads` only, `factory.ts:1633` assigns `srcdoc`). There is no Worker for plugins anywhere in the tree (SOURCE, E1 Q1).
- Note 9, Android System WebView 156: all plugin iframes run in the app's single WebView renderer, on its main thread, in the same V8 heap as the page. MEASURED: E3 R1 and R2 (one target, one renderer pid 17613 before and after 3 plugins; page `getHeapUsage` rises with plugin allocation), E4 B1 (same process set with 0 and 1 plugin).
- Desktop Chrome 158: by default each plugin iframe is its own CDP target in one shared separate renderer, so plugin CPU and heap do not touch the app page. MEASURED: E2 4a (3 plugins gave 1 extra renderer, not 3). The default behaving like `IsolateSandboxedIframes` being on is an INFERENCE from behaviour; `chrome://version` did not expose the flag state.
- Only with that feature off (`--disable-features=IsolateSandboxedIframes`) does desktop Chrome put the iframe in the app renderer. MEASURED: E2 4a, rows iso-off and nosite.
- WebView2 (Tauri desktop): NOT RUN (E2 4e). No WebView2 evidence is claimed here.

So the Android phone, the platform this fork is for, behaves like the worst desktop case: a plugin busy loop stalls the UI, and plugin memory counts toward the WebView ceiling.

## 2. Where code runs

SOURCE unless marked. Detail in E1 Q1.

| Item | Where it runs | Note |
|---|---|---|
| Plugin script, its DOM and CSS, every callback it registers (providers, replacers, script handlers, chat listeners, button and setting callbacks, onUnload) | In the plugin iframe | Callbacks cross as ids and the host awaits the answer. |
| Every `risuai.*` host handler: database get/set, chat and character access, `sendChat`, `runLLMModel`, plugin storage, `risuFetch`/`nativeFetch` (after a URL allow check), DOMPurify on panels, `getRootDocument` (the `SafeDocument` wrapper over the real DOM, `mainDom` permission) | On the page main thread, in every placement | `factory.ts:1306` calls `this.apiFactory[data.method]` in the page. |
| Arguments and results of every call | Structured clone through `postMessage`, cost paid on both sides | E1 Q1. |
| Hooks the chat pipeline awaits (replacers, providers, script handlers, interceptors) | Run in the iframe, but the host awaits them with no timeout | No `setTimeout` around the call or the callback wait (E1 Summary, grep of `factory.ts`). |
| Loading | All enabled V3 plugins start at boot, in parallel (`v3.svelte.ts:2139` `Promise.all`); `bootstrap.ts:398` awaits `loadPlugins()` | Re-run on import, toggle and settings change: every instance is torn down and reloaded (E1 Q1). |

CSP (SOURCE, `factory.ts:929`): `connect-src 'none'`, `frame-src 'none'`, `object-src 'none'`, `default-src 'none'`, `base-uri 'none'`, script only with a nonce plus `wasm-unsafe-eval`. A plugin cannot fetch, open a WebSocket or nest an iframe. Images, fonts and media from any URL are allowed (`img-src * data: blob:` and the same for font and media), so a plugin can still cause network GETs through images. The iframe has an opaque origin (no `allow-same-origin`), so `localStorage` and cookies are already unavailable to it.

## 3. Measurements

All numbers are single runs per cell. Perf figures are soft (MC-7895).

### 3.1 Note 9, System WebView 156 (E3, MEASURED)

Page `getHeapUsage` and renderer RSS of pid 17613 while plugins allocate (half ArrayBuffer, half JS objects; E3 R2):

| Allocating plugins | Nominal MB each | Page heap MB, base to after | Renderer RSS MB, base to after |
|---|---|---|---|
| 1 | 0 | 18.9 to 19.0 | 215.8 to 219.0 |
| 1 | 50 | 18.9 to 31.8 | 216.2 to 261.6 |
| 1 | 150 | 19.0 to 61.4 | 216.2 to 346.9 |
| 3 | 50 | 19.0 to 60.5 | 217.2 to 352.7 |
| 3 | 150 | 19.1 to 132.6 | 217.6 to 581.3 |

After `free()` and GC the heap returned to 19.1 MB and RSS to 217.7 MB. RSS grew roughly 0.8 to 1.0 MB per nominal MB.

Main-thread blocking, synthetic 4000-message scroller scrolled by CDP touch gestures for 10 s (E3 R3; not a real chat):

| Plugins busy | Busy ms per 500 ms tick | Frames in 10 s | Frame max ms | Frames over 100 ms | Timer drift max ms |
|---|---|---|---|---|---|
| 1 | 0 | 475 | 66.9 | 0 | 60.5 |
| 1 | 200 | 402 | 334.3 | 9 | 392.8 |
| 3 | 50 | 444 | 100.3 | 2 | 194.1 |
| 3 | 200 | 268 | 217.2 | 28 | 607.8 |

A single 1.5 s busy loop in a plugin moved the page's frame max to 1491 ms and timer drift to 1500.8 ms, the same as a busy loop in the page itself (E3 R1 CPU control). E4 B2 saw the same on the earlier batch: host frame gap 3011 to 3015 ms for a 3000 ms loop, 5005 ms for 5000 ms.

RPC storm (the plugin calls `risuai.getArgument` in a loop; E3 R3): 1 plugin at 1000 calls per tick gave 446 frames, max 100.4 ms, 4 frames over 100 ms; 3 plugins at 1000 per tick gave 399 frames, max 133.7 ms, 10 frames over 100 ms, drift 361.7 ms. The 20 ms tick was throttled by the bridge (about 8 to 10 ticks per window, so about 10000 calls, not the nominal rate).

Ceiling (E3 R4): one plugin allocated in 50 MB steps to 2500 MB nominal, the cap the brief set. Every step succeeded. At the last step page heap was 608 MB and renderer RSS 2075 MB (2125084 KB). No `Inspector.detached`, no crash, the app pid stayed 17554 and the renderer 17613. `performance.memory.jsHeapSizeLimit` read 1459 MB and `deviceMemory` 4. R5 (load-time OOM) was NOT RUN because R4 did not crash.

A faster, unbounded allocation did kill the renderer on the earlier batch (E4 B3). `__p1c.until()` took the sandbox renderer to about 1.65 GB PSS in 10 s and it died 57 s after the call. The app's `RendererLoss` handler logged `action=RELAUNCH`, the app restarted itself to Home, and all plugins loaded again. No notice or error page showed in the screenshots viewed (not every screenshot was viewed). The library was empty on that phone, so "no data change" is shown only for an empty library. Reading both runs together (INFERENCE): the ceiling is not a fixed number. A slow allocation reached 2.07 GB RSS without a crash, a fast one died near 1.65 GB PSS.

Cold start (E4 B4): time to ready was flat across 0, 3, 10 and 11 plugins (medians about 2.0 to 2.4 s, settled PSS about 339 to 349 MB). The "Loading plugins" screen showed for about 45 ms (3 plugins) and 90 ms (10 plugins). Plugin count does not drive cold start at these sizes, so lazy start would buy nothing measurable.

### 3.2 PC, Chrome 158 (E2, MEASURED, best-case hardware, lower bounds only)

Placement (E2 4a): default and `iso-on`: 3 iframe CDP targets, 1 shared plugin renderer. `iso-off` and `nosite`: 0 iframe targets, plugin contexts on the page session, same pid as the page.

Heap, 3 plugins at 200 MB nominal each (E2 4b): default, app heap 15.1 MB flat and the shared plugin renderer private memory 22 to 533 MB; `iso-off`, app heap 15.1 to 168.7 MB. Total machine memory was about the same either way. No per-plugin cap exists in either arm.

Jank (E2 4c): default, plugin busy loops did not change host frames (frame max 16.9 ms, 0 frames over 100 ms at 3 plugins x 200 ms). `iso-off`, 3 plugins x 200 ms busy left 150 frames in 10 s against a baseline of about 640, with frames at 200+ ms.

RPC storm (E2 4c, 1000 calls per tick): default 3 plugins gave 263 frames and 85 frames over 50 ms; `iso-off` 3 plugins gave 117 frames and 96 over 50 ms. The host handler runs on the page main thread in both placements, so an RPC storm hurts the host even when the plugin is out of process. A page-side long-task observer saw nothing in the out-of-process case (INFERENCE from the cross-origin task not being attributed to the page).

Ceiling (E2 4d). The lowered V8 limit (`--max-old-space-size=512`) is a stand-in, not a phone figure.

- Default arm: the plugin iframe died at about 2200 MB nominal. The page stayed alive, saved data hash unchanged, no notice.
- `iso-off` arm: the whole app renderer died near 2100 MB nominal and stayed a sad tab.
- Boot-loop probe: a plugin that allocates 2400 MB at load, relaunched in `iso-off`, left the app unable to finish booting (page dead after 44 s) on every launch. In default the app booted in 14 s with a dead plugin frame and no notice.
- Consequence for hosting: a hosted Node-server app on a placement with the iframe in process can become unbootable until the plugin is removed from outside the app. #1588 leaves the hosted server out (MC-9542).
- One plugin out of memory in the shared plugin renderer would kill all plugins at once (INFERENCE from 4a plus 4d; not run with 3 plugins).

## 4. Containment that already exists

SOURCE, E1 Q3, spot-checked in the worktree.

- #1587 heartbeat and toast (MC-9530: warns and never stops). Host ping every 5 s, slow after 3 s with no answer, toast at most once per plugin per 60 s (`src/ts/plugins/apiV3/pluginWatchdog.ts:6-10`). The guest also reports a timer stall over 1 s. Skipped while the page is hidden. It never disables or kills.
  - Phone behaviour (E4 C1, MEASURED): loops of 3.0 s (6 of 6 tries) and 3.5 s showed no toast; 4.0 s and 5.0 s loops did. Whether a 3 s loop should be warned about is a design question the earlier report left open.
  - While a plugin blocks the shared thread, the toast cannot appear until the plugin yields (INFERENCE from same-thread placement; E4 B2 showed the host stalled for the whole loop). A loop that never ends freezes the host and cannot be warned about at all (MC-9530 text).
- #1587 payload cap (MC-9531): 64 MiB estimated per non-chunked call, checked in the guest and on the host (`factory.ts:702-703`, `factory.ts:1287`). Database writes have their own piece limits.
- #1588 boot guard (MC-9540 to MC-9543): a record of plugins that were still loading, written before the iframe exists, cleared 3 s after startup settles or at 60 s (`src/ts/plugins/pluginBootGuard.ts:29,31`); the next start asks "Turn off" or "Keep on" before loading (`bootstrap.ts:393`). Covers a crash during loading only (MC-9541). Android and desktop only, not the hosted server (MC-9542).
- Per-plugin permissions with consent prompts, a URL block list, DOMPurify on panels (E1 Q3).

Not present (SOURCE, E1 Q3): per-call RPC or hook timeouts, heap caps, forced termination, load ordering. Plugin unload waits at most 1 s for unload callbacks (`v3.svelte.ts:669`), then removes the iframe.

## 5. Options

| Option | What it moves off the WebView main thread or out of its memory | MC-175 risk | Maintenance | Verdict |
|---|---|---|---|---|
| Opt-in per-plugin Worker host | Plugin JS leaves the UI thread and gets its own V8 isolate. On Android a Worker is still in the same renderer process (INFERENCE, PLAN.md and E1 Q4), so memory is reclaimed only by terminating the Worker. Host handlers stay on the main thread. | None for plugins not opted in (off by default). A plugin that touches the DOM cannot run in a Worker, so it must fail safe (MC-9891). | High: a second guest bridge over a transport abstraction in `SandboxHost` (transport points at `factory.ts:978`, `1080`, `1099`, `1349`, `1358`, `1370`, `1646`, per E1 Q4), a Worker CSP, heartbeat reimplementation. | ADOPT (MC-9891) |
| "Stop for this session" on the slow-plugin toast | Unloads that plugin's sandbox, which frees its memory and thread time until the next start. | None: user-initiated, session-only, nothing persisted. | Low | ADOPT (MC-9892, amends MC-9530) |
| RPC rate counter feeding the slow or heavy notice (warn only) | Nothing moves. It names the plugin when its call rate or payload totals look heavy. Host handler cost hurts in every placement (E2 4c, E3 R3). | None: warn only. | Low | ADOPT, as part of the Stop ticket |
| Hard time budget on hooks the chat awaits | Would stop an unresponsive hook from blocking chat. | High: breaks slow but working hooks (LLM-backed replacers, hooks that wait on a user dialog). | Medium | REJECTED (MC-9893) |
| Per-plugin heap cap | Nothing. No per-iframe heap limit exists, and `performance.measureUserAgentSpecificMemory` needs cross-origin isolation (INFERENCE, E1 Q5.2). Per-plugin memory attribution is not possible in process. | n/a | n/a | NOT FEASIBLE |
| Lazy load or deferred start | Would delay plugin memory. | High: breaks startup registrations of handlers, buttons, settings and CSS (E1 Q5.3). Boot order is also maintainer-ruled (#826 "keep order", PLAN.md). | Medium | REJECTED. Cold start is already flat from 0 to 10 plugins (E4 B4), so there is little to gain. |
| Out-of-process iframe | Would isolate thread and heap. | n/a | n/a | NOT AVAILABLE on Android WebView (MEASURED placement, E3 R1). Desktop Chrome already gets it. No code change. |
| Renderer-loss relaunch loop guard | Would stop a plugin that exhausts memory after loading, or at load faster than the boot guard window, from relaunching the app again and again. | Would need a persisted or session state decision. | Medium | RECOMMEND an owed device row first (R5 and repeated post-load OOM on the Note 9; dev1 did not reach a crash). Open a ticket only if a relaunch loop is observed. |
| Hosted server (the MC-9542 exclusion) | Nothing now. | n/a | n/a | Recorded only: E2 measured an in-process boot loop. No ticket proposed. Hosted is private-only and desktop Chrome isolates by default; the maintainer may revisit. |

The idle-terminating tokenizer Worker (`src/ts/tokenizerWorkerClient.ts`, `TOKENIZER_IDLE_MS` at line 25) is not a fit as a plugin host. It suits stateless request and response compute. A plugin keeps registered handlers, timers and in-memory state, so idle termination would drop them (INFERENCE, E1 Q4). PR #1655 (open, #1447 Stage A: killable Lua Worker host, `src/ts/process/mcp/script/scriptHost.ts`, `script.worker.ts`) is not on main at this snapshot (SOURCE: the directory `src/ts/process/mcp/script/` does not exist in the worktree). The Worker host ticket should reuse its killable-host pattern once merged. Its code was not read for this report. MC-9720 sets "workers first, Rust only where no JS twin is needed".

## 6. Compatibility (MC-175, MC-349)

- Worker host: opt-in per plugin, off by default, so upstream plugins keep running in the iframe unchanged. A plugin that touches `document` or `window`, or reads `window.risuai`, would see a different global in a Worker (INFERENCE, E1 Q2 and Q5.4), so the Worker path must fail safe and the toggle goes back off (MC-9891). Static detection of DOM use is not reliable (INFERENCE, E1 Q2). Retrying in the iframe after a failed Worker start can run side-effecting startup code twice, which the design has to account for (E1 Q2).
- Stop for this session: user-initiated and session-only. Nothing is persisted and the enabled flag is untouched. The watchdog itself still never stops a plugin on its own (MC-9892).
- RPC counter: warn only, nothing stops or persists.
- V2.1 plugin execution stays retired (MC-349).
- Persisted format: the Worker toggle is a new per-plugin setting field. It is persisted-format and needs the Opus review route named in section 7.

## 7. Recommended ticket split

These are recommendations for the maintainer and orchestrator, not yet opened tickets.

| Ticket | Scope | Tier and route | Notes |
|---|---|---|---|
| T-A "Plugins: Stop for this session on the slow-plugin toast, plus RPC-rate heavy notice" | Add the Stop action to the #1587 toast and an RPC-rate and payload counter that raises the same notice. Warn only. | Tier 1 or small Tier 2. Sonnet orchestrator, Sonnet designer if Tier 2, adversarial-reviewer at Gate 2. | New `en.ts` strings, so the translator adds all 7 locales and `localeParity` passes (MC-058). No persisted change. |
| T-B "Plugins: opt-in Worker host for DOM-free plugins" | Per-plugin "run in background thread" toggle, Worker guest bridge over a transport abstraction in `SandboxHost`, Worker CSP with network containment equivalent to `connect-src 'none'`, fail-safe for DOM use. | Tier 2. Opus orchestrator and Opus designer (open design, security enforcement). `opus-reviewer` at Gate 1 and Gate 2: changed contracts are plugin network containment and CSP, and the plugin bridge protocol; the persisted per-plugin toggle is a persisted-format change. `senior-advisor` challenge before implementation (expensive to reverse). | Depends on PR #1655 for the killable-host pattern (reuse, not copy). Whether a Worker created inside the sandbox inherits `connect-src 'none'` was not tested (E1 UNCERTAIN) and must be proven by test, since a Worker created by the host page is governed by the page's CSP, not the iframe's. Device rows: Note 9 jank and kill and reclaim. |
| T-C (conditional) "Plugins: renderer-loss relaunch loop guard" | Stop a relaunch loop after repeated renderer loss. | Opened only if the owed device row shows a loop. | Owed under #1583: R5 load-time OOM and repeated post-load OOM on the Note 9. |

## 8. Owed and not run

- WebView2 placement: NOT RUN. The only desktop build on this PC was a debug build dated 2026-10-07 with an unverified profile (E2 4e).
- R5 (load-time OOM on the Note 9): NOT RUN, because R4 reached its cap with no crash (E3).
- Hosted server on Android Chrome placement: NOT RUN.
- Not measured: real chat render cost (both devices used an injected scroller), single runs per cell, payload size in the RPC storm (E2, E3).
- Incident note (E3): after dev1, `forward --list` on phone 1 showed `tcp:6280` to `localabstract:webview_devtools_remote_30856`, a forward this run did not create. It was left untouched and reported to lane A.
- The 512 MB V8 limit used in E2 4d is a stand-in and not a phone figure.

## 9. Maintainer decisions recorded

MC-9890 to MC-9893 in [mc/1583.md](mc/1583.md), all dated 2026-12-09, answered through AskUserQuestion in the #1583 session.

- MC-9890: the dev1 device run may install its synthetic plugin by an in-page File over CDP (this run only).
- MC-9891: opt-in per-plugin Worker host.
- MC-9892: "Stop for this session" on the slow-plugin toast, amending MC-9530.
- MC-9893: no hard time budget on awaited plugin hooks.
