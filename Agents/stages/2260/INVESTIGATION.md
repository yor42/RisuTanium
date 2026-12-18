# #2260 (N5): Node always-on assistant, architecture investigation

**Status:** INVESTIGATION (docs only; read-only research and one synthetic probe). 2026-12-18, base `origin/main` `bc637622b`. Refs #2260, #2150.
**Scope limit:** this document selects no architecture, storage format, runtime, dependency or permission model (MC-13200, MC-13206). It compares candidates, sorts each limitation by kind, and recommends an order of next investigations and design tickets. Where a candidate would change a ruling (MC-3370, MC-9732, MC-8003, MC-191/MC-874, D1's "never in the database" rule), it says so and points to a ruling request (section 8); it does not assume the answer.

**Labels.** VERIFIED: read from source at `bc637622b` this session or by a cited investigator packet whose decision-critical lines the orchestrator re-read (marked "re-read"). MEASURED: observed in this session's probe (section 6). INFERRED: reasoned from source, not executed. DOCS: carried from a cited repository document. Evidence packets are in `evidence/` next to this file (inputs, not accepted reports; section 10).

**Limitation kinds (MC-13203, MC-13212).** OS/RT: an operating-system, browser-runtime or hardware fact. ARCH: the current RisuTanium architecture. CPLX: implementation complexity. POL: a product policy ruling or proposal (ID named). Each is also T (temporary: a named design or decision could lift it) or P (permanent under the current direction).

---

## 1. Short answer

| | |
|---|---|
| **What exists** | The Node server stores data (per-key temp file and rename, a revision log, a compare-and-swap check), relays model calls, wakes visible pages on a peer commit and serves the page. It runs no model turn, tool, schedule or notification of its own, holds no provider key for a run, and knows no writer identity beyond per-key mutexes (sections 2, 3). Utility and Hybrid are refused on a Node-hosted page by the transport gate that implements MC-3370. |
| **The two capabilities stay distinct** | **(b) finishing a run after the browser disconnects** needs the run (or at least its reply) to outlive the page. **(c) starting a scheduled run with no client connected** needs, in addition, a clock that fires, a claim that prevents duplicate starts across hosts, a key the runner may use without a page, and a consent level for unattended work. Every candidate below is scored on both separately. |
| **Strongest finding** | The hardest shared problem is not where the loop runs but **who may write and who may claim**. The store2 tree on the Node server has one compare-and-swap commit key; every writer that reaches that tree (browser pages, a headless page, a server-side runner) serializes on it, and a loser parks or fast-forwards. #2194's duplicate-run claim is per page instance and per device; once more than one runner can reach the same Node tree, nothing prevents each from firing the same schedule. A desktop or Android app does not reach that tree at all: a Tauri app always uses its own local store (`src/ts/storage/store/appStore.ts` 62-80), so the multi-writer and duplicate questions are specific to clients of one Node server. The Node server, being a single always-on process, is **one candidate** claim authority among others (N-5). |
| **Cheapest real progress** | (1) A claim contract for #2194's ledger that holds when several runners reach one Node tree (design), (2) a writer-free "recover the reply from the server" path for (b) on relayed streams (design), (3) a measured headless-page spike on this PC (synthetic). None needs a server-side model call; only the first may add a store2 write (if the claim goes through the CAS). |
| **Biggest open decisions** | MC-3370 for Node pages (any page or headless page runner needs it); whether a headless Chromium on the server host is "a page" or "a server process" under MC-9732; key custody for unattended runs (where a usable key may live); whether #2235, merged with limits L1-L4 and N1, counts as resolved for MC-13206; the unattended consent level beyond tool-free (MC-13207, FR-3). |

---

## 2. What the Node server does today (VERIFIED, re-read where marked)

| Area | Fact | Evidence |
|---|---|---|
| Process model | One process, plain `http`/`https` server; all coordination state (revision map, upload chains, stream jobs, feed waiters) is in memory and process-local; no cluster, worker threads or child processes | `server/node/server.cjs` 3396-3428; srv packet section 6 |
| Writes | `handleWrite` takes a per-key lock, then a global revision transaction (check, bump, append to `__revisions.log`), then writes `<key>.tmp-<rand>` and renames; the revision is durable before the content by design | `server.cjs` 2340, 2399-2412, 2419-2463 |
| Conflict check | `if-match-revision` compared inside the transaction, mismatch answers 409; without the header a write is unconditional; store2 uses only the guarded `/api/write-checked` route | `server.cjs` 2422-2430, 2495-2499, 2373-2376; `src/ts/storage/store2/backend/node.ts` 151, 264 |
| Compaction | At startup and when the log reaches `RISU_REVISION_LOG_COMPACT_AT` (default 20000); runs inside the same global transaction, so no bump overlaps it; assumes every writer goes through this process's map (a second server process on the same `save/` would be undetected) | `server.cjs` 167-171, 226, 303, 371-407; INFERRED for the second-process case |
| Writer identity | None on the server. Identity lives in the client's store2 commit key (epoch, line, seq, owner); that key is **one compare-and-swap point for the whole tree** | srv packet sections 1-2; `saveLoop.ts` 928-966; `node.ts` 184, 264 |
| Peer feed | Only a guarded write of `store2-commit` bumps the feed; long poll 25 s, max 32 waiters; the client polls **only while the page is visible** and the feed is never a correctness dependency | `server.cjs` 2475-2478, 2541-2542; `store2/nodePeerFeed.ts` 4-16 (re-read) |
| Peer commits on a Node page | A Node session gets `lineage` and `fastForward`: a peer commit that provably descends on the same line is taken into the live database; anything else parks (Reload or export first; no "save mine" on Node) | `store2/bootDispatch.ts` 439-447 (re-read); `saveLoop.ts` 963-965, 1185-1226 |
| Auth | Each page holds an ES256 key pair, enrolled once by `POST /api/login` with the password digest; known keys never expire; tokens live at most 300 s (cap 3600 s). A Node script can enrol the same way (the test fixture does) | `server.cjs` 737-816, 1698-1719; `src/ts/storage/nodeStorage.ts` 89-109, 363-374; `src/ts/storage/tests/nodeServerFixture.ts` 307-331 |
| Store selection | A Tauri app (desktop or Android) always opens its own device-local files store; only a Node-served page opens the Node HTTP store. A desktop app and a phone browser therefore never share one tree; browser pages on one Node server do | `src/ts/storage/store/appStore.ts` 62-80 (re-read); `src/ts/platform.ts` 19-20 |
| Provider keys | The page puts the key in each request's headers; the server sees it in memory for the duration of the upstream call and does not log or keep it. Separately, `POST /api/env-secret` returns the raw value of any `RISU_<NAME>_KEY`/`_TOKEN` (or `RISU_ALLOWED_ENV`-listed) environment variable to **any** authenticated page, which a connection references as `${NAME}`; names are guessable, so any enrolled key can read every such variable | `server.cjs` 1610, 1252-1258, 1640-1656, 827-834; `src/ts/secretRef.ts` 70-94 (run packet section 2) |
| Relayed stream jobs | `/proxy-stream-jobs`: loopback only by default, private ranges with `RISU_PROXY_ALLOW_PRIVATE=1`, **never public addresses**; 600 s default (3600 s max), 64 jobs, 512 events / 2 MiB pending (oldest dropped), 4 readers per job; a finished job is deleted about 30 s later (60 s GC tick). With no reader, the reply's head is lost once it exceeds the buffer and the rest is gone shortly after completion | `server.cjs` 619-635 (re-read), 888, 1200-1236 (re-read), 1572-1637, 3436-3452 |
| Timers | Housekeeping only: stream-job GC, upload reaper, WebSocket ping, feed waiter timeouts, export reaper. No scheduler, cron, push, webhook or mail | srv packet section 6 (grep) |

**What the run path needs that a Node page lacks (VERIFIED, run packet).** `utilityAvailable()` is `(isDesktopTransport() || isAndroidTransport()) && store2` (`src/ts/process/utility/utilityConversation.svelte.ts` 482-484, re-read); a Node-served page reports transport `other`. This is MC-3370's gate. Everything else in a Hybrid turn is either pure (tool loop, pure tools, capability table, keep-alive with injected ports) or page singletons (`DBState`, `getDatabase()`, alert store, save loop).

**What #2235 changed (VERIFIED).** PR #2252 made a parked or stopped page refuse to start or continue Utility/Hybrid work (`utilityCannotSave()` checks, a fail-closed tool dispatch gate) and the Utility input now registers a local draft (`src/lib/Utility/UtilityScreen.svelte` imports `localDrafts`), which closes items 1 and 2 of the always-on experiment's list. It guards **a page against its own park state**; it does not see other pages or any writer that is not a page. Remaining limits L1-L4 and N1 (`Agents/stages/2235/STAGE_HANDOFF.md`; N1: a consent a client asks while it starts or signs in is not re-gated): other Utility forms do not register drafts; a tool call already handed off and approvals recorded after the park still complete; a run started before the park may store a compaction that Reload loses; the `.bin` rescue still leaves out Utility/Hybrid conversations and task presets.

---

## 3. Constraints that any Node always-on design meets

One row per limitation. The five MC-13212 fields are: failure scenario, kind, alternatives, cost, temporary or permanent.

| # | Limitation | Concrete failure scenario | Kind | Alternative mitigations | Functionality cost | T/P |
|---|---|---|---|---|---|---|
| N-1 | Hybrid/Utility hidden on Node pages (MC-3370), enforced by the transport gate | A self-hosted user cannot run Hybrid from a phone browser, and a headless page on the server cannot run a turn either | POL (MC-3370) plus ARCH (gate keyed on Tauri/Android transport) | Revisit MC-3370 for Node pages; the experiment showed tools, workspace, approvals and audit work on a Node page when the gate is relaxed (experiment steps a-c) | Blocks candidates H1 and H4b outright; H2 does not need the page gate but still needs a ruling to show results on Node pages | T (a decision; section 8 Q1) |
| N-2 | One compare-and-swap commit key for the whole store2 tree; no server-side writer identity or lease | A runner appends a turn while a phone edits another conversation: one of them loses the CAS and must fast-forward or park; if the same page unit or record changed, the page parks and a held write can be lost on Reload (#2235 L3) | ARCH | (i) runner commits through the same store2 protocol so pages fast-forward it; (ii) runner writes only to its own conversation (MC-13142 already routes a scheduled result to a target conversation; a schedule-owned conversation lowers collisions); (iii) a server-side short writer lease that pages and runners honour; (iv) a non-store2 side channel the page settles later (section 5, H5) | Without one of these, every second writer produces parks and occasional loss | T (design; MC-13206 asks data-integrity issues first) |
| N-3 | Same-page-unit collisions are untraced: conversations are grouped up to 64 per page unit (type 31) | Runner appends to conversation A; phone renames conversation B in the same page unit; whether the phone fast-forwards or parks is unknown | ARCH (UNCERTAIN) | Run the existing fast-forward tests with a peer delta that appends a turn to a conversation in the open page unit | Unknown until checked | T |
| N-4 | Peer feed polls only while the page is visible | A laptop page left in a background tab never learns of the runner's commit until shown; a hidden page that later saves loses the CAS and parks | ARCH (deliberate: "never a correctness dependency") plus OS/RT (visibility) | Pages already re-probe on show; the CAS keeps it safe; a runner could prefer a schedule-owned conversation (N-2 ii) | Promptness only; correctness is preserved by the CAS | T: the feed could also poll while hidden, and a headless page reports visible anyway (section 6) |
| N-5 | Duplicate execution: #2194's claim is one durable claim per `(id, slot)` per device, owner is a page-instance id; schedules arm per device. The nearest data-level guard is the `sched:{id, slot}` marker on the appended user turn, and a run settles only if the stored last turn is that turn (`Agents/stages/2193/DESIGN.md` 130, 143) | Two browser pages and a server-side runner on one Node server all hold the shared schedule list; each that is armed fires the same 08:00 slot. (Two Tauri apps cannot collide this way: each has its own local tree, section 2) | ARCH (#2194 stage 1 is Tauri-only and visible-only, so not yet reachable on Node) | A claim that holds across runners of one Node tree: (i) make the `sched` marker append through the store2 CAS the claim (no new authority or endpoint; a loser that already sent its provider request has spent tokens before it sees the marker); (ii) a server claim/lease endpoint (the Node process is single); (iii) arm on exactly one runner per schedule (a runner field in the device-local arm) | Without one, MC-13210 "prevent duplicate execution" fails as soon as a second runner on the same Node server can fire | T (design; section 7 step 2) |
| N-6 | Approvals wait forever with nobody present: `askPrompt` has no timeout; only an answer or the run's abort ends it. Reads never prompt; `workspace-write` is only *eligible* for an auto-approve judge, and that slot is inert, so nothing auto-approves; an earlier "Always allow ... in this workspace" grant (MC-3371) does let a write run without a prompt on the device that holds the grant | A scheduled read-and-write run in a fresh headless profile or a server port blocks at its first write until someone opens that exact page (a runner that inherits an "Always" grant would not block on that tool) | ARCH (in-memory prompt bound to the page that started the run) plus POL (MC-12894 never auto-approve; MC-7980/MC-7197 slot inert) | Tool-free and read-only first (MC-13207); a remote approval channel so any connected client answers a run it did not start (needs persisted pending-approval state); pause-and-notify (MC-13210) | Unattended runs limited to tool-free/read-only until a channel exists | P for never auto-approve; the channel is T (design) |
| N-7 | Key custody: keys travel per request from the page; plain keys in the profile are readable by any authenticated page; Android-Keystore-wrapped keys are unreadable off that device (`VaultPlatform` 'none' means "needs re-entry"); `${NAME}` references resolve on the server through `/api/env-secret`, which returns any `RISU_*_KEY`/`_TOKEN` value to any enrolled client | A server-side runner has no key unless one is in the shared profile as plain text or in the server environment; a user whose key is Android-wrapped gets "needs re-entry" | ARCH (where keys live) plus POL (MC-3074/MC-3076: wrapped keys are never exported as ciphertext) | (i) The existing `${NAME}` env reference: explicit, outside the database, already supported; it protects against silent copying, **not** against a stolen password or enrolled key, which can read every such variable today; (ii) plain profile keys: same exposure to an enrolled client, and they travel in backups; (iii) a server-side keyed store or a narrowed env route that serves a key only to the runner (new format or new code, new consent) | A user must opt in per connection; nothing silently copies a key to the server | T (decision on which source an unattended Node run may use; section 8 Q3) |
| N-8 | Scripts never run in a server process (MC-9732); real folders are desktop-only and a Node host-folder route was rejected (MC-8003) | A server-port runner cannot offer workspace script tools or folder tools | POL (MC-9732, MC-8003) | A runner that is itself a page (H1) keeps scripts in the page Worker; whether a headless Chromium on the server host counts as "a page" is a ruling question (section 8 Q2); folders stay desktop (D1) | Server port: pure tools, virtual workspace and checklist only | P under the current rulings |
| N-9 | Private-only, barebones security (MC-191), but "remote reachability stays and the server must be safe behind its password" (MC-874) | An always-on runner with keys widens what a stolen password or enrolled key can spend | POL (MC-191, MC-874, MC-884) | Budget caps and kill switch (MC-13210); per-schedule caps; narrowing `/api/env-secret` so env-held keys are not returned to every enrolled page (today they are, N-7) | Spend exposure, not data exposure | P for the posture; mitigations T |
| N-10 | Hardware floor: Node hosting on a Raspberry Pi 3 (1 GB) (MC-003, MC-690); no Pi measurement exists in the repository | A headless Chromium plus the server is not shown to fit a Pi 3 alongside the OS: section 6's figure is a Windows commit charge of several hundred MB on a 24-core/32-thread PC (INFERRED) | POL (MC-003/MC-690 floor) plus OS/RT (hardware) | H2, H2b or H3 keep the server near its 70 MB idle; H1 only on a larger host (Pi 4 4 GB+, mini PC) as an optional deployment | H1 is not a floor-device option unless measured otherwise | T if the floor ruling changes or a Pi measurement shows it fits; the floor itself is a ruling |
| N-11 | No delivery channel to a closed browser (no app service worker, no push; web push was not chosen in MC-13201 and a cloud dependency needs its own decision, MC-13211) | A Node schedule finishes at 08:00; the user learns of it only when a page next opens | ARCH plus POL (MC-13200, MC-13211) | In-app task history and due list on next open (FR-1 fallback A); a resident desktop or Android app delivers its own native notification; a self-hosted notifier is a new dependency needing a decision | Result arrives on next open for browser-only users | T for desktop/Android delivery; push is a decision |
| N-12 | Relayed stream jobs reach only loopback/private targets and drop a finished reply after about 30 s | A cloud-model reply relayed through `/proxy2` is not a stream job at all; a local-model job's result is gone before a reconnecting page could ask | ARCH (deliberate: jobs exist for long local streams) | Keep finished job results longer, or spill them to a temp file, keyed to the conversation and turn (H5) | Limits (b) for relayed replies to local models unless the cloud path also gets jobs | T |
| N-13 | `.bin` rescue on a parked Node page omits Utility/Hybrid conversations and task presets (#2235 L4) | A parked page's unsaved Hybrid turn cannot be rescued by the automatic export | ARCH | `.rtb`-shaped rescue or saving the turn another way | Residual loss path for any multi-writer setup | T |

---

## 4. Candidate designs

None is selected. "Reuse" counts existing code a candidate runs unchanged; "complexity" is relative (S, M, L, XL) and INFERRED unless marked.

### H1. Always-open headless page on the server host (headless Chromium driven like a client)

A headless Chromium on the server machine loads the Node page, signs in with its own enrolled key, and runs Hybrid turns like any other tab. A small controller (CDP or Playwright-like) tells it when to run.

- **Reuse:** the whole page: run loop, tools, script Worker, store2 client with fast-forward, keep-alive ports. It is just another tab to the server.
- **Security:** a second enrolled client key lives on the server host; anyone with shell access on that host can drive it. The controller is a new control surface (bind to loopback only). (INFERRED)
- **Consent:** same approvals as any page, so nothing can be auto-approved; but nobody looks at its alerts (N-6), so in practice tool-free or read-only only, unless a remote approval channel exists.
- **Keys:** plain profile keys and `${NAME}` env references work; Android-wrapped keys do not (N-7).
- **Duplicate prevention:** none beyond #2194's per-page claim; needs N-5.
- **Recovery:** a crash of the headless page loses the in-flight run exactly like a closed browser (experiment step b); a supervisor can restart it; with a durable `claimed` ledger entry and #2194's "claimed with another owner at boot means failed: interrupted" rule, the restart reports instead of re-running (DOCS, `Agents/stages/2193/DESIGN.md` 120).
- **Resource cost:** MEASURED on an i9 PC (section 6): several hundred MB of private memory for an idle page before any run. Not a Pi 3 option (N-10).
- **Multi-client:** a writer of the same kind as a second browser; it inherits every park mode the experiment found, minus what #2235 fixed.
- **(b)** Not directly: a run started on the phone still dies with the phone. A headless page can only finish runs it started itself.
- **(c)** Yes, if something tells it to start (a timer in the page, or the server). Its page timers need the page to stay "visible" (section 6).
- **Rulings touched:** MC-3370 (the gate), MC-9732 (is it "a page"?); Node always-on itself is not yet a committed product requirement (FR-8 in `BACKGROUND-DIRECTION.md`, MC-13206).
- **Complexity:** M for a stopgap (gate change, controller, supervisor); L to make it reliable (claim, approvals, restart).

### H2. Server-side port of the run loop into the Node server process

The server process itself (in-process, beside the HTTP routes) runs the Hybrid turn: prompt assembly, provider call, tool loop with pure tools and the virtual workspace, then commits the settled turn to store2 directly against its own revision map.

- **Reuse:** the loop core is mostly pure (tool loop, capability table, approval slot, pure tools, keep-alive pattern). The cost is the import graph: a regex crawl of the run entry's transitive imports reaches 589 files (static) to 824 (with dynamic imports) because the engine imports app singletons (`DBState`, `getDatabase`, alerts, `modellist`, store2). `runSendWith` (about 530 lines) reads those singletons directly and would need splitting into ports: keys, fetch/stream, approval, persistence, clock (run packet section 5; counts indicative). The store2 codec runs in Node tests (INFERRED portable).
- **Security:** the server process gains keys at rest or in environment and makes outbound provider calls on its own (no longer only on behalf of a page request); MC-191/MC-874 posture holds but the spend exposure grows (N-9).
- **Consent:** no page means no approval UI at all: tool-free and read-only only, or a remote approval channel (N-6).
- **Keys:** environment (`${NAME}`) is the natural source; plain profile keys are readable by the server if it loads the profile; wrapped keys never (N-7).
- **Duplicate prevention:** the server is single, so it can be its own claim authority, but pages that also fire (desktop, Android) still need the cross-host rule (N-5).
- **Recovery:** the best of all candidates: the runner survives every client disconnect; it can checkpoint steps (no stored "streaming" state exists today; a new stored state and a resume rule would be needed).
- **Resource cost:** low (one Node process; no browser). INFERRED; the provider stream and prompt assembly dominate.
- **Multi-client:** a new kind of store2 writer that must implement the full commit protocol (units, manifest, CAS on the commit key) in the page's format, or commit through a narrow server-side API. MC-13206 applies directly.
- **(b)** Yes, fully (runs no longer depend on the client), but only for runs that start on the server; a page-started run would have to be handed to the server at send time.
- **(c)** Yes.
- **Rulings touched:** MC-9732 (no script tools; acceptable for a fixed tool set), MC-8003 (no folders), MC-3370 (to show it on Node pages), key custody (Q3).
- **Complexity:** XL as a full port. By analogy only: the backend-separation study rated its option D (an Android headless native core, which the study recommended against, citing MC-1451 and MC-175) XL and recommended not starting it, and its decision 3 has no recorded maintainer answer (`Agents/Findings-2026-11-28-backend-separation-study.md` 15, 21). It becomes L only if the core extraction is shared with another consumer (the Android native-loop option of N1 or a desktop resident runner).

### H2b. Node sidecar process running the extracted core over the HTTP protocol

A separate Node process on the server host runs the same extracted core as H2 but talks to the server as an ordinary client: an enrolled key, `/api/read`, `/api/write-checked` and the commit-key CAS, i.e. the page's own store2 client code with Node ports.

- **Differences from H2:** reuses the page's store2 client (no second commit implementation inside the server), keeps the server's single-process compaction assumption intact (it is a client, not a second process on `save/`), and keeps any runner key out of the web-serving process. Costs one more process and one more enrolled client key on the host.
- **Same as H2:** the core extraction cost, no script tools (MC-9732 reading: it is a server-side process), no folders (MC-8003), no approval UI (N-6), key source (N-7), (b) and (c) only for runs it starts.
- **Complexity:** XL with the extraction; the transport part is small because the protocol and a Node client fixture exist (`src/ts/storage/tests/nodeServerFixture.ts` 307-331).

### H3. Server schedules and wakes a client (the server never runs a turn)

The server owns the clock and the claim: it decides that slot `(id, slot)` is due, records the claim, and asks a connected or resident client to run it.

- **Reuse:** #2194's envelope, due calculator, ledger states and I-B3/I-B8 invariants are host-neutral (DOCS, `DESIGN.md` 98-143; docs packet section 1); the server adds a timer and a claim endpoint (small, single-process code).
- **Wake target:** a browser tab cannot be woken without push (N-11). The runner must also reach the Node tree, which a Tauri app cannot (section 2). So the client is either an already-open browser page on the Node server (then it is #2194 with a server clock), an always-open browser on another machine (H4b), a headless page (H1) or a sidecar (H2b). A resident desktop app (N3/N4) or an Android device (N1) runs schedules from its own local store and is not a client of this scheduler.
- **Security/consent:** the server never holds a key or answers an approval; the running client does both as today.
- **Duplicate prevention:** strongest: one authority decides who runs each slot; a client crash leaves a `claimed` entry the server can expire to `failed: interrupted`.
- **Recovery:** depends on the client; the server's ledger survives.
- **Resource cost:** near zero on the server.
- **(b)** No (the run is still in a client).
- **(c)** Only when some client can run: with every client closed, nothing runs. So by itself H3 does **not** meet MC-13202 for a browser-only user; it is the coordination half of H1 or H4.
- **Rulings touched:** none for the server part; the client part inherits its own.
- **Complexity:** S-M for the claim and clock. Its value depends on there being at least two runners on one Node tree (pages, H1, H2b); it does not serve desktop or Android apps, which each have their own tree.

### H4. Another always-on client as the runner (two variants)

A Tauri app always opens its own local store and never the Node server's tree (`appStore.ts` 62-80), so "the desktop app runs the Node user's schedules" is not possible today. Two real variants remain:

**H4a. A resident desktop or Android app on its own local store.** This is the desktop track (N3, N4; MC-13205) and the Android track (N1). It runs the user's schedules for the data on *that device*, with D1 grants, native keys and folder tools. It is independent of the Node server and does not answer #2260 for a user whose data lives on the server. It is listed only so it is not mistaken for a Node option.

**H4b. An always-open browser on another always-on machine, pointed at the Node server.** For example a browser left open on a home PC or tablet. To the server it is one more page, exactly like H1 but on a different machine.

- **Reuse:** the whole page, as H1.
- **Security/consent:** a normal enrolled browser; approvals are answerable only if someone looks at that browser (N-6).
- **Keys:** profile plain keys or `${NAME}` (N-7).
- **Duplicate prevention:** needs N-5.
- **Recovery:** the browser or its machine sleeping or closing ends the run, as in experiment step b.
- **Resource cost:** none on the server; the browser's cost lands on that machine.
- **Multi-client:** a page-class writer like any other browser on the Node tree.
- **(b)** Own runs only. **(c)** Yes while that machine is awake and the page stays open and visible.
- **Rulings touched:** MC-3370 (the page gate, N-1).
- **Complexity:** M, same as H1 minus the server-host controller; a desktop browser may throttle a background tab (OS/RT, not measured here).
### H5. Writer-free reply recovery for (b) (a narrow variant, not a full runner)

The server keeps the result of a relayed stream after the page goes away (longer grace, or spilled to a temp file keyed by job id and the conversation's pending user turn). When any page next opens that conversation and sees "No reply was received", it offers to recover the reply; the page writes the settled turn through its own save loop.

- **Reuse:** stream jobs, job ids and the page's existing settle path; the "interrupted" state is already derived (experiment step b).
- **Writers:** none added: the page stays the only store2 writer. This is the one (b) path that does not wait on MC-13206.
- **Limits:** plain replies only (tool steps are page-held); only for requests that already use stream jobs (loopback and private targets, so local models; cloud replies through `/proxy2` are not jobs, N-12); the reply must be matched to the right turn; a temp result holds conversation content on the server's disk for a bounded time.
- **Scope today:** Hybrid and Utility are hidden on Node pages (N-1), so on Node this would first serve ordinary chat replies; it applies to Hybrid replies only after Q1. It is a (b) path for replies, not for assistant runs with tools.
- **Complexity:** S-M. **(c):** no.

### Comparison

H4a is left out of the table: it is not a Node option (see H4).

| | H1 headless page | H2 server port (in-process) | H2b sidecar process | H3 schedule + wake | H4b always-open browser elsewhere | H5 reply recovery |
|---|---|---|---|---|---|---|
| (b) finish after disconnect | own runs only | own runs, survives every client | own runs, survives every client | no | own runs only | plain local-model replies |
| (c) start with no client | yes (page kept open) | yes | yes | only if a runner on the tree is up | while that machine is awake | no |
| Reuse | whole page | loop core; large import graph to cut | loop core plus page store2 client | #2194 records, ledger | whole page | stream jobs, settle path |
| New storage writer kind | no (a page) | yes (in the server) | no new protocol (a client) but a new non-page writer | no (a claim may write, N-5 i) | no (a page) | no |
| Keys | profile plain, `${NAME}` | `${NAME}` or new store | `${NAME}` or new store | runner's own | profile plain, `${NAME}` | page's own |
| Unattended approvals | blocked (N-6) | blocked (N-6) | blocked (N-6) | runner's | blocked unless watched (N-6) | n/a |
| Duplicate prevention | needs N-5 | own authority + N-5 | needs N-5 | provides N-5 | needs N-5 | n/a |
| Server-host resource | high (section 6) | low | low | negligible | none | low (temp results) |
| Rulings touched | MC-3370, MC-9732 reading | MC-9732, MC-8003, MC-3370, key custody | MC-9732, MC-8003, MC-3370, key custody | none | MC-3370 | MC-3370 for Hybrid replies |
| Relative size | M stopgap, L reliable | XL (L if core shared) | XL (L if core shared) | S-M | M | S-M |

---

## 5. What is shared across hosts and what is not

Consistent with the always-on review's observation that "the parts that could be shared are records, not runners" (`Agents/Findings-2026-12-18-always-on-assistant-review.md` section 8), and refined by this investigation:

- **Shareable as is (DOCS, docs packet section 1):** #2194's schedule envelope v1, the due calculator (injectable `now` and `zone`), ledger states, I-B3 (one durable claim per `(id, slot)`) and I-B8 (report once), and the runner's injected dependency shape `{now, zone, isVisible, storeKind, request, state, notify, sleep}` (`DESIGN.md` 125).
- **Not shareable as designed:** the device-local state file (`consent/schedule-state.json` in the Tauri store), the page-instance owner, the per-device arm hash, visibility gating, the restore seal hooks.
- **Missing for Node:** a claim that holds when several runners reach one Node tree (N-5). Today's stage 1 avoids the question by firing only on Tauri and only while visible (`DESIGN.md` 126; test B-T24 refuses Node). Tauri hosts do not need it as long as each has its own local tree; a future feature that shares one tree between devices would.
- **What "sharing" means across platforms today:** the same record *shapes* and invariants can be reused by every host, but no two Tauri devices share the records themselves; only browser pages of one Node server do.

---

## 6. Probe on this PC (MEASURED, synthetic)

**Question:** what does an always-open headless page cost and does it stay healthy unattended? Raw outputs: `evidence/probe-log.txt`, `evidence/probe.mjs`.

**Setup.** `node node_modules/vite/bin/vite.js build` of this worktree at `bc637622b` (exit 0, unmodified source). `server/node/server.cjs` with `PORT=6281`, `HOST=127.0.0.1`, working directory a scratch folder under `%TEMP%\risu-b715\node2260\probe\srv` (empty `save/`, `dist` linked to the build). Node v24.19.0 (the server warns that this version is affected by CVE-2026-111497; no proxy request was made). Chrome stable, `--headless=new`, CDP on 6282, a fresh scratch profile, all non-loopback traffic sent to a dead proxy (`127.0.0.1:9`). A synthetic scratch password was set through the page's own dialog. Hardware: i9-13900KF, Windows 11 (best-case; a lower bound for any Pi).

The page reached the password dialog, accepted the scratch password, created an empty profile ("No saved data was found...") and stopped at the first-run setup screen, where it was left idle. Three attempts were made; the first two did not submit the password (a selector and a submit fault in the probe script, not in the app) and are kept only as `probe-log-run1.txt`/`-run2.txt` in the scratch folder. Figures from the third run:

| Moment (UTC 2026-12-18) | Node server working set / private | Chrome processes | Chrome working set (sum) / private (sum) |
|---|---|---|---|
| before Chrome (09:27:08) | 68 / 69 MB | 0 | 0 |
| page loaded, password dialog (09:27:30) | 70 / 73 MB | 15 | 718 / 411 MB |
| signed in, setup screen, +20 s (09:28:02) | 71 / 72 MB | 9 | 582 / 381 MB |
| idle 60 s / 120 s / 180 s / 240 s | 71 / 71 MB each | 9 | 578 / 364, 577 / 363, 577 / 363, 578 / 363 MB |
| after Chrome closed (09:32:10) | 71 / 72 MB | 0 | 0 |

- `document.visibilityState` was `visible` (`hidden=false`) at the start and the end of the idle window, and `hasFocus()` was true at the start (the end sample did not record it), so a headless page is not treated as a background tab (MEASURED). Its peer feed would therefore stay connected (N-4) and its keep-alive and visibility-gated code would behave as in a foreground tab (INFERRED from the gates in run packet section 6).
- A 1 s `setInterval` in the page ran 243 ticks over about 4 minutes with a worst lateness of 14 ms: no background throttling in that window (MEASURED; minutes, not hours).
- The page made no request to any host other than `127.0.0.1:6281` (one further entry was a non-network URL); no page exception was reported (MEASURED).
- The server stayed at about 70 MB with one client attached and idle, consistent with the earlier 70-72 MB figure (MC-290 node list measurement).

**Reading.** On this best-case PC, an idle always-open headless page committed roughly 360-410 MB of private memory across about ten processes before it held any library or ran any turn; the server itself stayed near 70 MB. Caveats: the private figure is Windows commit charge ("Private Bytes", `PrivatePageCount`), not resident memory; Chrome on a 24-core/32-thread desktop starts more helper processes than on a 4-core ARM board; stock Chrome was used, not the smaller `chrome-headless-shell`; and the page sat on the first-run setup screen with an empty profile, so a loaded store2 session (peer feed, save loop) was not exercised. Even so, a several-hundred-MB footprint is not shown to fit a Pi 3's 1 GB beside the OS and the server, so H1 is not established as a floor-device option (N-10; Pi hardware not measured).

**What the probe does not show.** It ran no Hybrid turn (the gate refuses one on a Node page, N-1, and changing it is out of scope); no provider was called; the profile was empty, so memory with a real library is higher; no Pi was measured; Chrome's process count and shared memory make the working-set sum an over-count, so private bytes are the better figure.

---

## 7. Recommended order of next investigations and design tickets

Each item names the evidence it needs and a cheap probe where one exists. Probes run on this PC with synthetic data on scratch ports only, never the maintainer's data and never RisuAI or Realm services.

| Order | Item (proposed ticket) | Kind | Why now | Evidence it needs | Cheap probe |
|---|---|---|---|---|---|
| 1 | **N5-Q: maintainer rulings** (section 8: MC-3370 for Node pages, headless page vs MC-9732, key source for unattended Node runs, whether #2235 counts as resolved for MC-13206) | decisions | Every Node runner path needs at least Q1 and Q5; Q2 decides whether H1 may run scripts; Q3 decides H1/H2/H2b key sources | this document; the always-on experiment | none |
| 2 | **N5-a: claim for scheduled runs when several runners reach one Node tree** (extends #2194's ledger; candidates: the `sched` marker append through the store2 CAS as the claim, a Node claim endpoint, single-runner arming; cost the first one before the others, since it adds no authority or endpoint) | Tier 2 design, critical contract (`opus-reviewer`) | Every Node option with more than one possible runner (pages, H1, H2b, H4b) needs it (N-5); MC-13210 requires no duplicate execution. It is not needed by Tauri hosts, which each have their own tree | `DESIGN.md` B3, I-B3 and the `sched` marker (130, 143); srv packet (single-process server, CAS commit key); token spend of a loser that already called the provider; behaviour when the server is unreachable | Vitest-level model of two claimers against the existing Node server test fixture (`src/ts/storage/tests/nodeServerFixture.ts`) |
| 3 | **N5-b: fast-forward behaviour for a runner's commit** (settles N-3) | investigation | Decides whether a schedule-owned conversation is enough to keep pages from parking when another writer appends | `store2/fastForward/*`, `saveLoop.ts` judge | Run the existing fast-forward tests with a peer delta that appends a turn to a conversation in the open page unit |
| 4 | **N5-c: writer-free reply recovery (H5)** | Tier 1-2 design | The only (b) path that adds no storage writer; small | stream job lifecycle (`server.cjs` 1200-1236, 3436-3452); the derived "interrupted" state; how a job maps to a pending user turn | Scratch server with a mock local model on 127.0.0.2, kill the reader mid-stream, check what is retained (no page change needed) |
| 5 | **N5-d: headless page spike** (only if Q1 and Q2 allow) | spike, throwaway patch, synthetic | Measures H1 for real: run a tool-free turn in a headless page while a second page is open; record parks, memory over an hour, timer drift, restart after a crash | section 6 baseline; the experiment's harness | Extend section 6's probe with the experiment's gate patch (not committed) |
| 6 | **N5-e: run-core extraction sizing** (ports for keys, fetch, approval, persistence, clock) | investigation shared with N1 (Android native loop) and N4 | H2 is XL unless the core is shared; sizing once serves three hosts | run packet section 5 (import closure, `runSendWith` singletons) | A type-check-only experiment: compile the tool loop plus pure tools in a Node context with stub ports (scratch, outside the tree) |
| 7 | **N5-f: remote approval channel** (any connected client answers a run it did not start; persisted pending approval) | design, later, with FR-3/N6 | Unattended runs beyond tool-free/read-only depend on it (N-6); it never auto-approves | `toolAuthorize.ts`, `alertPrompts.ts`, MC-12894, MC-13207, MC-13210 | none until N6 |
| 8 | **Pi measurement** (Pi 4 idle and under load for server alone, and server plus headless page) | measurement | N-10; MC-690 floor; no Pi number exists | hardware availability (a maintainer question) | none on this PC |

Dependencies: 2 and 3 can run in parallel now (no shared files). 4 is independent. 5 waits for Q1/Q2. 6 can start any time but is only worth it if H2/H2b or an Android native loop stays in play. 7 follows N6. MC-13206: items 2 to 8 are designs, investigations or throwaway scratch builds, so none ships a storage writer; but a design that chooses N-5 (i) (a claim written through the CAS) or any runner (H1, H2, H2b, H4b) would add a writer when implemented, and that implementation waits for Q5. H5 adds none.

---

## 8. Maintainer ruling requests (AskUserQuestion-ready; not asked in this session)

No option carries a "(Recommended)" tag: each question is the maintainer's to rule (MC-3370, MC-9732, key custody, MC-13206), and this investigation selects no architecture. Q1, Q2, Q3 and Q5 are rulings; Q4 is logistics, worth asking only if a Pi measurement ticket is wanted.

**Q1 (MC-3370 for Node pages).** "Utility and Hybrid are hidden on pages served by your Node server (MC-3370). Any Node always-on design that runs in a page (a headless page on the server, or a browser left open elsewhere) needs them visible there. Should they become available on Node-hosted pages?" Options: "After a design ticket": a design ticket first checks the remaining multi-writer limits (#2235 L1-L4) and the copy that says presets are "saved on this device"; "Not yet": keep them hidden; Node always-on research continues only on paths that do not need a page (server process, sidecar, scheduler, reply recovery); "Now": relax the gate as in the always-on experiment.

**Q2 (headless page and MC-9732).** "MC-9732 says scripts run in the page's own Worker and never in a server process. Does a headless Chromium page running on the server machine count as a page for this rule?" Options: "It is a page": scripts may run there as in any tab, under the same consent; "It is a server process": no scripts there, the same as a server-side runner; "Decide after a spike": answer once a headless-page spike (N5-d) has measured it.

**Q3 (key source for unattended Node runs).** "An unattended run on the Node server needs a provider key without a page sending it. Which source may it use? Note: today any signed-in client can read every RISU_..._KEY variable in the server's environment, so environment keys are protected from silent copying but not from a stolen password." Options: "Only server environment keys": a connection that references `${RISU_<NAME>_KEY}` you set in the server's environment; nothing is copied automatically; "Plain keys saved in the profile too": any key stored unwrapped in the shared profile, which also travels in backups; "A new server key store": designed separately with its own consent, possibly with the environment route narrowed so only the runner can read a key.

**Q4 (hardware; logistics).** "Do you have a Raspberry Pi 4 (or the Pi 3 floor device) that can be used for measurements with synthetic data?" Options: "Yes, Pi 4", "Yes, Pi 3", "No; use the PC and treat Pi numbers as unknown".

**Q5 (MC-13206 and #2235).** "MC-13206 holds writers that depend on the resolution of #2235 (or similar data-integrity issues). #2235 is merged; its limits L1-L4 and N1 remain (other Utility forms register no drafts; a tool call or approval already handed off still completes after a park; a held compaction can be lost on Reload; the .bin rescue leaves out Utility/Hybrid conversations). Does #2235 count as resolved for MC-13206, so a Node runner design may plan an additional writer?" Options: "Resolved enough": runner designs may plan a writer, naming L1-L4 as known limits; "Not until L4 is fixed": a writer waits for an .rtb-shaped or other rescue that holds Utility/Hybrid turns; "Not until L1-L4 are all fixed".


**Rulings (maintainer, AskUserQuestion, 2026-12-18; `Agents/mc/n5rulings.md`).** The maintainer answered the wording and options recorded there, which differ from the requests above. Q1 MC-13330: keep Utility and Hybrid hidden on Node-hosted pages until a runner exists (MC-3370 stands). Q2 MC-13331: a headless Chromium on the server host counts as a page. Q3 MC-13332: keys only from the enrolled page's own saved settings. Q4 MC-13333: Pi 4 class later, skip now. Q5 MC-13334: #2235 resolved for investigation, re-checked against L1-L4 and N1 at any second store2 writer's own Gate 1.
---
## 9. What this investigation did not establish

- Fast-forward behaviour for a peer append inside the same page unit (N-3).
- Any Pi number; any number with a real library; any number during a run.
- Whether a headless page keeps healthy timers for hours (section 6 covers minutes).
- `exportJob.cjs` timers and any locks it takes (not read).
- The exact import-closure size (regex crawl, indicative only).
- Whether a cloud-model path should also use stream jobs (N-12) and what that would cost.

---

## 10. Evidence

Packets under `evidence/` are investigator inputs (not accepted reports); the orchestrator re-read the lines marked "re-read" in sections 2 and 3.

- `evidence/srv-report.md`: server storage, peer feed, auth, keys, stream jobs, timers (native `investigator`, dispatch `node2260-srv-1`).
- `evidence/run-report.md`: run loop dependencies, keys, approvals, persistence, port sizing, headless-page assumptions (dispatch `node2260-run-1`).
- `evidence/docs-report.md`: #2194 records and claim, BACKGROUND-DIRECTION, sync report appendices A and D, backend-separation and Rust studies, rulings (dispatch `node2260-docs-1`).
- `evidence/probe.mjs`, `evidence/probe-log.txt`: section 6.
- Inputs read directly: `Agents/Findings-2026-12-18-always-on-assistant-review.md`, `Agents/Findings-2026-12-18-always-on-experiment.md`, `Agents/mc/bgdir.md` (MC-13200..13212), `Agents/stages/hybrid-v2/BACKGROUND-DIRECTION.md`, charter v1.2 sections 5-6 (`Agents/RisuTanium-Product-Vision-and-Capability-Charter-v1.2.md`, main checkout, untracked, read-only), `Agents/stages/2235/STAGE_HANDOFF.md` L1-L4.
