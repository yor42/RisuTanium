# Findings: bottleneck hunt at real library scale (#1463)

Date 2026-12-07. Ticket #1463 (find, rank, attribute; no fix). Session: the #1463 ticket session. Refs #1463. Cross-references: #1462 (heavy card CSS, triggers, Lua send path: not duplicated), #1457 (CBS parsing, 0.4-3 % of PC row time: not the cause), #1456, #1011, #195, #282, #301, #303, #1234, #1287. Perf bars are soft (MC-7895); safety and correctness bars stay binding.

Raw reports, scripts, heap snapshots (191-293 MB each), traces and CPU profiles stay in `%TEMP%\risu-b715\1463\` (not committed): `pcA-report.md` (send, typing, switching, boot), `pcA2-report.md` (lorebook scan calibration), `pcB-report.md` (heap, GC, idle ticks, panels, IO), `code-survey.md`, `classic-send.md`, `prior-findings.md`. Each finding below names its report and the figure it rests on.

## How to read the numbers

- **Hardware.** PC rows ran on an i9-13900KF, 63.8 GB, RTX 3090 (the maintainer's local model was resident), Windows 11 build 26300, Chrome 158, one production `dist` of `e6f97e94e` built with `VITE_RISU_MEASURE=1` (main bundle SHA-256 prefix 56A4B3FB), served by the Node server. These are **best-case hardware**: lead with ratios and memory, not absolute times. The CDP 4x CPU throttle is a rough stand-in for a Note 9; the Note 9 rows (section "Note 9") are the check on that stand-in: on these rows the phone lands at 0.4-0.9x of the 4x throttle.
- **Fixtures (synthetic, generated outside the repo).** `heavy3.bin` (600 MB, SHA-256 878A6EE6; 500+ characters, 164 modules, "Heavy Bench" with a 1,500-entry lorebook and two chats of 2,000 and 5,000 messages, "Synthetic 1" a short chat with the same 15 modules) and `lorecalib.bin` (3 MB, SHA-256 e6409dde; 11 characters that vary lorebook size, activation, recursion, depth and chat length).
- **Fixture limit.** The lorebook keys and content of both fixtures come from one small vocabulary, and the activation loop strips spaces before its substring test, so on the calibration fixture any activation cascades to every entry (A2's replay shows it; the Heavy Bench cascade is INFERRED, not replayed). Their lorebook cost is therefore the **worst case of the mechanism**, not a real card's cost. A real card's activation rate decides the real magnitude. MEASURED means measured on those fixtures; INFERRED means read from code or profile structure.
- Tag key: MEASURED (a number from a run), INFERRED (from code or profile structure, not separately measured), NOT RUN.

## Verdict in one screen

| Maintainer symptom | Verdict | Main cause (best evidence) |
|---|---|---|
| Grey spinner for seconds before a sent message appears | The user row paints 7-45 ms after the click on the PC. The spinner is the **prompt-build long task that starts right after the push**; the page paints nothing until it ends. | F1 (lorebook scan on recursive activation) before the request. F6 (HypaV3 on a 5,000-message chat) adds 1.5 s (1x) only on that character, and F7's `structuredClone` share is inside the pre-request window; F7's sanitize cost runs per streamed chunk after the request and is not the spinner. Chat length alone is not the driver. |
| FPS drops and freezes on rapid menu and character switching | Each switch is one 0.1-0.35 s task at 1x and 0.6-1.4 s medians at 4x (single switches up to 4.5 s), plus 114 MB of allocation per switch and a later 25-56 ms major GC. | F4 (switch work), F3 (lorebook panel mount), F2 (store2 verdict passes; INFERRED to land in the same window) |
| Freezes and jank while typing fast | At 1x typing is fine (p95 16 ms). At 4x p95 is 75-86 ms: 80 % native style/layout/paint plus the autosize forced layout. Occasional 0.5-1.4 s tasks were seen at 4x but not attributed (INFERRED: periodic background passes; the largest measured verdict task is 712 ms, so the 0.9-1.4 s ones exceed it). | F8; F2 is a candidate for the stalls |
| (Not asked) RAM | JS heap 72 MB on a short character, 106-117 MB with Heavy Bench open; renderer working set 190-290 MB (346 MB right after a heap snapshot, which perturbs it by about 50 MB); no growth at idle and none from panels. Residency grows about 0.8 MB per visited character, bounded only INFERRED (tested over 10 characters; the library has 500+). | F5 |
| (Not asked) IO | Small: a switch to Heavy Bench makes 21 requests and 25 KB of writes; one send makes 13 requests and 29.5 KB of writes. | Not a bottleneck on the PC server; Android native IO not measured (see "Not measured") |

## Ranked findings

Rank is by measured cost against the maintainer's symptoms, with phone-class (4x and Note 9) cost weighing more than PC cost. Every finding carries the smallest proposed fix, expected payoff and the measurement that verifies it. Fix proposals are design input, not a decision: each one goes through the size tier and gates of its own follow-up ticket.

### F1. Lorebook scan on recursive activation: one synchronous long task right after the push (#1503)

- **Where.** `loadLoreBookV3Prompt` (`src/ts/process/lorebook.svelte.ts:181`), `searchMatch` (`:270`) and the `buildPlainMList` strip lambda (`:319-321`: lowercase plus two regex replaces).
- **MEASURED (pcA, pcA2).**
  - Heavy Bench send (1,500 entries, 15 modules): push to request 114.8-178.5 s at 1x against 0.29-0.39 s on the control character (about 300x at the low end; the 178.5 s cell has a 218 s outlier that pcA attributes to host load, INFERRED); 572-713 s at 4x. 96 % of the profiled window is the lorebook (`searchMatch` self 67-70 %, strip lambda 21 %). Chat length is not the driver (chat 1 with 2,000 messages and chat 2 with 5,000 are both 112-178 s).
  - Calibration fixture (1x / 4x push to request): no activation 93-169 ms / 0.6-1.0 s for 0-3,000 entries (0.026-0.036 ms per entry); 1,000 entries all activated 1.0 s / 4.3-5.6 s; 3,000 entries all activated **6.8 s / 42 s**; same 1,000 entries with recursion off 137 ms / 0.88 s (7x and 5x less).
  - Scan depth 20 against 5 at no activation: 3.7x lorebook time (106 against 29 ms).
  - The control character (short chat, 15 modules, nothing activating) still spends 0.29-0.39 s at 1x (0.9-1.06 s under the CPU profiler, which inflates about 3x) and 1.8-3.4 s at 4x before the request; in the profile 85 % of it is the lorebook scan over the module lorebooks.
  - Allocation: 273 MB of the 541 MB one send allocates (50 %), almost all in `searchMatch` (native `replace` 147 MB, `toLocaleLowerCase` 67 MB). This is the garbage behind the sawtooth heap during a send.
- **Mechanism (INFERRED from code and the fit).** For every entry on every recursion pass, `searchMatch` rebuilds the scanned text from the scan-depth messages plus all activated entries' content, then lowercases and regex-strips all of it. Fitted cost (pcA2, 1x, 9 points dominated by the two large ones): lorebook ms ≈ 58 + 0.009·E + 2.42·S with S in **millions** of characters stripped (R² 0.999; over-predicts E0 by 64 ms; the low end has its own fit E·(0.0028 + 0.0052·depth)), S = Σ over entries and passes of (window chars + chars of everything activated so far). Run A's profile has `searchMatch` self dominating where A2's has the strip lambda, so the split between the two is not settled. This is O(entries x activated content x passes) where O(entries x keys) is enough.
- **Smallest proposed fix.** Build the normalized (lowercased, stripped) scan text once per pass and append only newly activated content between passes, and normalize each entry's keys once per send instead of per test. No behaviour change: the matching rule stays, only where the normalization runs moves. A second, independent step: yield to the frame (a real `requestAnimationFrame`/macrotask boundary, not `sleep(10)` microtasks) between passes so the user row paints and the ring can animate even when a scan is long.
- **Expected payoff (INFERRED, no fix was run).** The 96 % lorebook share of the send window should fall toward the no-activation cost (about 0.03 ms per entry, 78 ms for 3,000 entries; push to request 169 ms) plus one strip pass per recursion level; on the 3,000-entry fixture that would bring 6.8 s toward the 0.2-1 s range at 1x. A real card sits between the two cases; the payoff is proportional to its activation rate and entry count.
- **Verifying measurement.** Re-run pcA2's rows E1000 A20, E3000 A100 and E1000 A100 norec and the Heavy Bench send (push to request, `loadLoreBookV3Prompt` profile total, allocation sampling of the send) on the same fixtures, 1x and 4x, and the Note 9 rows below. Add a unit test that fixes the activation set of the fixture before and after (compatibility guard: same entries activated in the same order).
- **Critical contract?** The matching and activation order are prompt-affecting behaviour; compare activation sets, and treat a change to the scan order as a product decision, not an optimization.

### F2. The store2 idle net and save passes: a periodic 0.35-0.65 s main-thread tax that grows with the resident library (#1504)

- **Where.** Idle net verdict (`saveLoop.ts`, `saveEncoder.ts:556` `verdictSteps`), `characterSteps` (`codec/split.ts:416`), `encodeModuleSetYielding` (`:1538`), SHA-256 `block` (`assetHash.ts:42`), `crc32` (`blockFrame.ts:34`), `canonicalJson`/`plainValue`, `deriveInlayList`.
- **MEASURED (pcB B3, pcA R0).**
  - Idle on Heavy Bench chat 2, no input, no save passes: a `verdictClean` slot takes **366-372 ms** every **61.6-82 s** at 1x, split into 3 long tasks of 74-123 ms (9 long tasks and 862 ms over 180 s). At 4x: 1.4-2.4 s per slot as 5 long tasks of 118-712 ms every 50-59 s (15 long tasks, 5.6 s over 180 s).
  - Right after a send on the short character: a `tick` pass takes module scope for 650 ms (15 yields, longest segment 117 ms), then verdict slots of 352-461 ms every 33-61 s (21 long tasks, 1.9 s over 180 s, max 166 ms).
  - The rest of the net (2.05 s slots) costs nothing measurable; the periodic cost is the verdict slot.
  - Boot: after the load, this work is 20-25 % of busy time (HB 4x: 2.9 s of 14.7 s; control 4x: 6.3 s of 28.2 s); long-task sum 0.8 s at 1x against 10.2 s at 4x (13x for HB, 30x for the control).
  - The same 3 x ~100 ms pattern shows inside the lorebook scroll and the asset-panel opens, and as unattributed long tasks inside the 4x typing bursts (INFERRED: the same verdict).
- **Mechanism (INFERRED from one 60 s profile of Heavy Bench; no row varied the resident set).** In the profile the slot runs `netDecision` → `verdictOfYielding` → `verdictSteps` → `acknowledgedPlainSteps` → `characterSteps`, i.e. the encode and hash of the resident character. The code already keeps a shadow (`saveEncoder.ts:585-600`: a `hit` on the same plain tree returns clean without encoding; only a `miss` runs `acknowledgedPlainSteps`), so the profile shows the miss path and the open question is why the shadow misses every 60-80 s, not only whether a dirty generation is missing. The slot lands on whatever the user is doing.
- **Smallest proposed fix.** First find why the shadow misses (log the net shadow tag, hit or miss, per slot); then make the unchanged case a hit, or skip the verdict for a unit whose dirty generation and inputs are unchanged since its last clean verdict. Second step if a slot must stay: move SHA-256 and canonical JSON of plain snapshots to the existing hash worker pattern (`assetHash.worker`). **Critical contract:** the idle net is the durability safety net (dirty-tracking dependencies, commit order); it needs `opus-reviewer` and a named failure scenario (a mutation the dirty tracking misses must still be caught by the net).
- **Expected payoff (INFERRED).** Removes the periodic 0.35-0.46 s PC (1.4-2.4 s at 4x) verdict tasks while idle and after a send. It does not remove the 650 ms module-scope `tick` pass, which is a save pass. It may shorten boot settle (20-25 % of busy is in this family, INFERRED). Whether it causes the "random freeze" feel is untested: no measured verdict task (largest 712 ms at 4x) matches the 0.9-1.4 s tasks seen while typing at 4x.
- **Verifying measurement.** Re-run pcB B3 (180 s idle at 1x and 4x, HB and character 1 after a send; vary the resident set, e.g. 1 against 10 visited characters) and the 60 s CPU profile with the shadow tag logged; long-task count and sum must fall; add the mutation test that the net still catches a missed dirty mark. Note 9 idle row below.

### F3. Lorebook panel mount: all entries mounted, none virtualised (#1505)

- **Where.** `LoreBookList.svelte:398` unkeyed `{#each}` creating one `LoreBookData` per entry; same pattern at `CharConfigPanel.svelte:499, :737` and `PersonaSettings.svelte:78` (INFERRED same cost class; only the lorebook was measured).
- **MEASURED (pcA R3c, pcB B4).** 1,500 entries: click to painted 698 ms (636-732) at 1x, **9.6 s at 4x** (one 9.5 s long task; pcA measured 647 ms to 5.2 s per open across 10 opens); 79.6k DOM nodes from 11.6k (19,784 elements); **+40.8 MB heap**, released on close (no leak). Scrolling the list top to bottom: 57.5 fps at 1x (3 gaps over 100 ms), **22.2 fps at 4x with 163 gaps over 50 ms and 12.5 s of gaps in total**. The 4x profile: `LoreBookData` construction 5.2 s of 5.4 s in `{#each}`, native style/layout/paint 3.5 s, `before` 1.2 s. By contrast Settings > Modules (164 rows, windowed) mounts in 25.5 ms with +0.42 MB.
- **Smallest proposed fix.** Window the list as the Modules list already is (render the visible rows plus a margin), or mount only a collapsed summary row per entry and the editor body on expand.
- **Expected payoff.** From about 1,500 mounted components to about 30; mount and scroll cost fall by an order of magnitude and 40 MB of heap go away while the panel is open. The phone gain is larger than the PC one because the cost scales with throttle.
- **Verifying measurement.** pcB B4 lorebook rows (3 opens, 4x profile, wheel scroll frame gaps) on the same fixture; heap delta after open; Note 9 row below.

### F4. Character and chat switch: per-switch store2 re-encode, asset-cache rebuild and 114 MB of garbage (#1506)

- **Where.** `changeChatTo` (`globalApi.svelte.ts:3776`), `resetAssetsCache`/`rebuildSelectedAssetsCache` (`parser.svelte.ts:603-668`) and `getAssetSrc` (`:522`), store2 `encodeScopedParts` (`codec/scoped.ts:378`), `normalizeCharacter` (`split.ts:332`), `characterSteps` (`:416`), `plainValue` (`normalize.ts:39`); per-message dirty-tracking effects (`dbChangeEffects.svelte.ts:459-631`, code-survey §3.1).
- **MEASURED.** A switch is 1 long task of 0.1-0.35 s at 1x (click handler 211 ms of a 222 ms longest task) and 0.6-1.4 s medians at 4x (single switches up to 4.5 s) (click handler 1,464 ms of 1,569 ms); to Heavy Bench 244 ms against 145 ms to the short character. In the 4x profiles `changeChatTo` is 23 % of the chat-switch series and `resetAssetsCache` plus `getAssetSrc` 13 % (4.1 s of 32.1 s), 5.4 % on character switches. Ten switches allocate 1,138 MB (about 114 MB each): store2 encode 273 + 237 + 229 + 155 + 147 MB, `resetAssetsCache` 152 MB (about 15 MB per switch, rebuilding the 52,464-entry asset-path cache). The garbage is mostly not collected between switches (heap 118 to 341 MB over a 5-round-trip series at 1x; pcB's table lists one 8.9 ms MajorGC there while its prose says none) and arrives later as a MajorGC: 51.4 ms inside the 1x typing burst, and 5 majors of up to 56.4 ms in the 4x switch series. GC overall is 0.9-4.1 % of busy time, so allocation volume, not GC throughput, is the issue.
- **Smallest proposed fix.** (a) Rebuild the asset-path cache only when the referenced module set or the persona changes (a signature compare), not on every character or chat switch. (b) Do not re-encode a character on a switch that changed none of its units (use the dirty generation). Both are cheap to test in isolation; (b) touches the store2 contract and needs `opus-reviewer`.
- **Expected payoff.** Up to 152 of 1,138 MB per ten character switches from (a) alone, and part of the 13 % (chat switches) or 5.4 % (character switches) that `resetAssetsCache` plus `getAssetSrc` take; (b) targets the store2 allocators (`encodeScopedParts` 273 MB in total, which contains `normalizeCharacter` 237 and `characterSteps` 229: nested totals, not additive), the largest allocator in a switch series. (Both are INFERRED payoffs.)
- **Verifying measurement.** pcB B2 switch series trace and allocation sampling (allocation per switch, longest task, MajorGC pauses), pcA R3 switch timings; Note 9 switch row below.

### F5. Reactivity residency: every chat message and lorebook entry of the open character is a Svelte proxy with its own signals (#1507)

- **MEASURED (pcB B1 heap snapshots).** Opening Heavy Bench adds 91k Svelte sources, 12k proxies and 15 MB of strings (JS heap 72.1 to 106.2 MB). Of 7,071 chat-message proxies (39k sources) only about 30 rows are mounted; 7,051 lorebook-entry proxies carry 74k sources; 219k sources and 25.5k proxies in total; 16.3k effects of which 19 have over 1,000 dependencies (the largest 18,399, 16,502, 12,453, 11,532 and 9,130). Each visited character stays resident: +941 lorebook proxies, +15.4k sources and +7.4 MB JS heap over nine visits (about 0.8 MB per character), flat afterwards (s4 to s5 after 5 min idle). Renderer working set 189 MB (short character), 231 MB with Heavy Bench open, 346 MB at s3 (taken after heap-snapshot serialisation, which perturbs it by about 50 MB; s4 and s5 read 289 and 287 MB). The first send adds a 31.25 MB wasm buffer plus a 5.7 MB native module that are never released (identified as tiktoken by size and timing, INFERRED). The 3.0 GB renderer peak in the run came from serialising the heap snapshots, not from the app.
- **INFERRED.** The large effects are the per-module and per-character deep readers (code-survey §4.1-4.2); they walk everything proxied. Note 9 headroom, not PC headroom, makes this matter: the resident set scales with library use in a session.
- **Smallest proposed fix.** Keep long lists the UI does not iterate per item as raw (non-proxied) state or load chat messages beyond the mounted window lazily; a design question for the designer because dirty tracking depends on these proxies (critical contract: dirty-tracking dependencies; `senior-advisor` challenge before implementation).
- **Expected payoff (INFERRED).** About 20-40 MB JS heap on Heavy Bench and a proportional cut in effect/deriveds that re-run on any write. Not a freeze fix by itself.
- **Verifying measurement.** pcB B1 snapshots s1 to s5 (JS heap, proxy and source counts), the Note 9 PSS row below.

### F6. Long chats: tokenizing the whole chat on every send, and HypaV3 on top (#1508)

- **MEASURED (pcA2 row e).** 5,000-message chat, 600 chars each, no lore: push to request 269 ms (1x) and 2.1 s (4x); `tokenizeChat` 106 ms (1x). With HypaV3 (808 summaries): **1.8 s (1x) and 12.6 s (4x)**: `tokenizeChat` 1,556 ms total (tiktoken wasm), `hypaMemoryV3Main` 805 ms, `sendChatBody` 920 ms, 416 ms waiting for 3 query-embedding round trips. First ever send: 3.2 s and 19 embedding calls (793 inputs) before the request. The 5,000-message cost is not the lorebook and not the render.
- **Smallest proposed fix.** Cache token counts per message id and text hash (the tokenizer cache is bounded by count, not bytes, code-survey §8) so a send tokenizes only new messages; run the first-send summary embeddings off the send path. This is specific to long chats with HypaV3 (on Heavy Bench `tokenizeChat` is 104 ms and the memory step 0.6-1.5 s).
- **Expected payoff (INFERRED).** `tokenizeChat` is 1,556 ms of a 2,721 ms profiled window (57 %) against 1,823 ms unprofiled push to request, so the best case is about 1 s of 1.8 s at 1x.
- **Verifying measurement.** pcA2 rows "Long5000 mem/nomem", 1x and 4x, profile `tokenizeChat` total; Note 9 row below.

### F7. Send path churn after the push: DOMPurify per streamed chunk, `runScriptPass`, trigger lists, `structuredClone` (#1509)

- **MEASURED (pcB B2 allocation sampling, pcA R1).** The control send (short character, 15 modules) allocates 541 MB: lorebook 273 MB (F1), `ChatBody` derived to `sanitizeTrimmed` (`parser.svelte.ts:1093`) 119 MB (22 %; DOMPurify `clone` alone 55 MB, per streamed chunk), `runScriptPass` (`scripts.ts:437`) 60 MB, `getLabelledModuleTriggers` (`modules.ts:1009`) 36 MB, Svelte proxy `get` 60 MB. The send trace at 1x has one 259 ms long task (the prompt build) and 18 minor GCs of 19 ms in total; at 4x one 1,489 ms task and 14 long tasks over a 10.5 s window with 9.6 s busy. The profiled control send also spends 195-215 ms in the `structuredClone` of `safeStructuredClone` (`polyfill.ts:15`) attributed to the core-js polyfill (`src/main.ts:2` imports `core-js/actual`).
- **INFERRED.** Whether the global `structuredClone` is the core-js replacement or the native function in this build was not read back in the page; the profile frames name core-js. Verify with one `structuredClone.toString()` read before a fix.
- **Smallest proposed fixes.** (a) Sanitize the streaming row on a frame boundary or only the changed tail, not the whole text per chunk. (b) Hoist `getLabelledModuleTriggers` per send. (c) If confirmed, call the native `structuredClone` (captured before `core-js/actual` runs).
- **Expected payoff.** Up to about 155 MB less allocation per send from (a) and (b) (119 + 36 MB). The `structuredClone` frames are 195-215 ms in a CPU-profiled window (profiler inflation about 3x; the unprofiled control send is 0.29-0.39 s in total, and the lorecalib profiles show the clone at 0.6-24 ms self), so (c) is worth a read-back before it is counted.
- **Verifying measurement.** pcB B2 send trace and allocation sampling at 1x and 4x; Note 9 send row below. The heavy-card variant of this path (CSS, triggers, Lua) is #1462; do not duplicate.

### F8. Typing: forced layout per key on top of native style/layout cost (#1510)

- **MEASURED (pcA R2).** 1x: p95 16 ms, no key over 50 ms. 4x desktop cells: p95 56-86 ms, 15-56 of 200 keys over 50 ms (phone-emulation cells p95 45-72 ms); 79-80 % of busy time is `(program)` (native style, layout, paint) and `updateInputSize` (`DefaultChatScreen.svelte:448`, forced layout from the autosize effect at `:463`) is 12-14 % self; app JS elsewhere is under 2 %. Heavy and control characters cost the same (30 rows mounted in both). A 30-character burst at 1x also showed the deferred 51 ms MajorGC (F4) and none of its own work (378 ms busy in a 3.3 s window).
- **Smallest proposed fix.** Compute the textarea height once per frame (rAF coalesce) and read layout only when the line count can change; `contain: layout style` on the message list so a composer resize does not re-lay-out 30 rows.
- **Expected payoff.** INFERRED: takes the 12-14 % `updateInputSize` share and shrinks the layout share of the rest (the native share needs the containment test). Soft target: no key over 50 ms at 4x.
- **Verifying measurement.** pcA R2 4x rows and the Note 9 typing row below. The occasional 0.5-1.4 s tasks seen at 4x were not inside the profiled burst and are unattributed (F2 is a candidate, INFERRED).

### F9. Boot to interactive on a large library

- **MEASURED (pcA R0).** Heavy Bench chat 2 reload: first rows 939 ms (1x) and 4.4 s (4x); no spinner 1.6 s and 11.1 s; long tasks in the first 30 s: 8 (782 ms) at 1x and 53 (10.2 s) at 4x. Control (short chat): 484 ms, 955 ms at 1x; 2.9 s and 7.1 s at 4x; the tail out to 40 s in one rep. JS heap after boot 67-68 MB (control) to 102-104 MB (HB). Restoring the 600 MB fixture took 145 s on the PC (a one-off; not a freeze on the phone's normal path).
- **Attribution (INFERRED from pcA's profiled reps).** The boot long-task sum is mostly F2 (store2 verdict, module-set encode, SHA-256, crc32) plus `findScrollRoot` (`nearViewport.svelte.ts:108`, 1.1 s in one 4x profile).
- **Fix.** Covered by F2; separately, defer `nearViewport` measurement to idle. **Verifying measurement:** pcA R0 4x cells and the Note 9 boot row.

### F10. IO: not a bottleneck on the PC server

- **MEASURED (pcB B5, perturbing Network domain).** A switch to Heavy Bench: 21 requests (15 `/api/asset` GETs, 3 `write-checked` writes of 25 KB, 2 `/api/read` reads of 4.5 KB, 1 feed). One send on the short character: 13 requests (6 writes of 29.5 KB, 4 reads of 8.9 KB, the chat request 65 KB up and 74 KB down). Android's native byte store (not the Node server) is the production path; Android IO per action is NOT measured on PC.

## What the hunt ruled out (MEASURED)

- CBS parsing (#1457): 0.4-3 % of row time.
- GC throughput: 0.9-4.1 % of busy time in every action (20 % in the 378 ms typing window only because it contained the one deferred MajorGC).
- Chat length as the send driver: Heavy Bench chat 1 (2,000 messages) and chat 2 (5,000) both take 112-178 s; a 5,000-message chat without HypaV3 costs 269 ms (1x).
- Leaks at idle and in panels: the lorebook panel's 40.8 MB and 68k nodes are freed on close; idle for 5 minutes does not grow the heap; detached DOM stays at 335-2,359 nodes (at most 0.36 MB). Per-visited-character residency (F5) is not ruled out.
- The menu list: Settings > Modules (164 rows) mounts in 25.5 ms.

## Note 9 (phone 1, SM-N960N, Android 10, WebView 156.0.8078.47): the same rows on the calibration fixture

Run 1 of the phone rows, MEASURED, n as stated. Build: debug MEASURE build (briefed as `e6f97e94e` with `VITE_RISU_MEASURE=1`, debug-signed; the result file says only "debug, MEASURE build") (APK SHA-256 5E7151526476A884F2B36C73F6DE31BE65E8938FEEA4CA88EA7EE99F33FDB46B, device `base.apk` hash read back and matching). A debug build's native Rust is slower than release; the rows below are main-thread JS work, which the build type does not change, but the store2 native IO share is not release-representative. Fixture: `lorecalib-n9.bin` (about 3 MB, 11 "LC ..." characters built like the PC calibration fixture but a different file; the SHA-256 ef7084f8… is the briefed value, not recorded in the result file; mock endpoint on the PC through `adb reverse tcp:6271`), imported with `import-bin.ps1`. The 600 MB Heavy Bench fixture was not put on the phone (MC-8632), so Heavy Bench itself has no phone row. Battery 32.1-33.6 °C (never above the 34.0 °C cap), Wi-Fi off at start, before import and at end, census identical at start and end. Clicks were CDP `Input.dispatchMouseEvent` (hit-tested), not `adb input`. Raw files and the runner's result file stay in `%TEMP%\risu-b715\1463\n9\run1\` (`n9-result.md`).

### Phone against PC (push to request = click to chat request at the mock)

Only the six send rows use the same LC fixtures on both sides. The lorebook, switch, typing and boot rows compare the phone on the small LC library with the PC on the Heavy Bench library (lorebook: phone 3,000 entries, PC 1,500; switch: PC character 1 ↔ Heavy Bench in a 500-character library, phone LC E0 ↔ LC E3000 A0; typing and boot: PC Heavy Bench or character 1, phone LC E0). Those ratios are cross-fixture, not like for like.

| Row | PC 1x | PC 4x throttle | Note 9 | Phone / PC 1x | Phone / PC 4x |
|---|---|---|---|---|---|
| Send, LC E0 (no lore, short chat) | 93 ms | 585 ms | **509 ms** (484-566) | 5.5x | 0.87x |
| Send, LC E1000 A0 | 113 ms | 817 ms | 588 ms (525-608) | 5.2x | 0.72x |
| Send, LC E3000 A0 | 169 ms | 1,018 ms | 847 ms (703-886) | 5.0x | 0.83x |
| Send, LC E1000 A20 (cascades to all 1,000 on the PC fixture) | 1,077 ms | 5,560 ms | 2,705 ms (615-2,896; LBMARK 3, 3, 0: 2 of 3 reps cascaded, the 615 ms rep did not; the cascaded reps are about 2.6-2.9 s) | 2.5x (cascaded reps 2.4-2.7x) | 0.49x |
| Send, LC E3000 A100 (cascade, n=1) | 6,757 ms | 42,038 ms | **17,777 ms** (reply done at 25.6 s) | 2.6x | 0.42x |
| Send, LC Long5000 nomem | 269 ms | 2,065 ms | 982 ms (890-1,024) | 3.7x | 0.48x |
| Send, LC Long5000 mem (HypaV3, 808 summaries) | 1,823 ms | 12,622 ms | **6,369 ms** (6,207-15,123; 19, 3, 3 embedding calls) | 3.5x | 0.50x |
| Lorebook panel open (phone 3,000 entries; PC 1,500) | 698 ms | 9,563 ms | **3,982-4,265 ms**, one long task each | 5.7-6.1x (per entry 2.9-3.1x); PC 698 ms is the checkpoint value, its reps started with a lorebook DOM still mounted | 0.42-0.45x (per entry 0.21-0.22x) |
| Lorebook scroll, top to bottom | 57.5 fps, 3 gaps over 100 ms | 22.2 fps, 163 gaps over 50 ms | 34.6 fps, 227 gaps over 50 ms, 3 over 100 ms, max 150 ms; 190 long tasks (11.4 s) | - | - |
| Rail character switch (LC E0 ↔ E3000 A0, 10 switches) | HB 244 ms / control 145 ms | medians 0.63-1.37 s (range 0.42-4.5 s) | click to painted **257 ms** (177-387), one long task per switch of 174-385 ms | about 1-2x | well under |
| Typing, 100 keys at about 150 ms cycle (n=2) | p95 16 ms | p95 56-86 ms | p95 34-37 ms, max 45-52 ms; keys over 50 ms: 0 and 1 | about 2x | 0.4-0.7x |
| Boot to rows without spinner (LC E0, n=3) | 955 ms | 7,072 ms | **3,668 ms** (3,508-3,758); 7 long tasks, 1,163 ms | 3.8x | 0.52x |

Reading (MEASURED ratios, INFERRED interpretation): the Note 9 sits at about 3-5.5x the i9's 1x time on short rows and **between 0.4x and 0.9x of the 4x throttle** (the cascade rows come out at 0.4-0.5x). The 4x throttle therefore overstates the phone for these rows and is a conservative stand-in, but the phone cost is still large in absolute terms: even a send with no lorebook activation takes 0.5-1.0 s to reach the request, with the user row painted at about 100 ms (textVisible 63-159 ms in every row), so the spinner is the pre-request task and nothing paints during it (longest long task about equals push-to-request and the longest frame gap).

### What the phone adds

- **F1 confirmed on the phone.** A fixture with a recursive cascade takes 2.7-17.8 s to reach the request (with the user row visible at 81-105 ms); the same fixture without activation takes 0.5-0.85 s. The Heavy Bench send itself (112-178 s on the PC at 1x) was not run on the phone; by the ratios above it would take minutes, not seconds (INFERRED).
- **F2 appears on a tiny library.** With a 3 MB library (not Heavy Bench), a 180 s idle after a send shows long tasks of 214, 219 and 208 ms at 116.5, 49.4 and 179.3 s (and 215/106/55 ms at 15.5-15.8 s, the post-send pass), 9 in total, 1.2 s; idle on LC E3000 A0 without a send shows 4 long tasks of 51-216 ms, 0.68 s in total (216 at 31.8 s, 211 at 65.5 s, 204 at 128.4 s). The savepass meters recorded 1 save pass and 0 commits. Slot totals are comparable rather than proportional to library size: the post-send cluster on the phone (215 + 106 + 55 ms, 376 ms) is about the PC Heavy Bench slot (366-372 ms at 1x, split into 3 long tasks of 74-123 ms), although the 3 MB library is far smaller (INFERRED, weak: the idle long tasks of 204-219 ms are single tasks, a different unit). This leans toward the F2 wording "find why the shadow misses" over "grows with the resident library", without settling it.
- **F3 on the phone.** 3,000 entries: 4.0-4.3 s per open (1.35 ms per entry against 0.47 ms on the PC at 1x), +80.9 MB JS heap every open, 142k DOM nodes (+134.9k), WebView sandbox PSS 498 MB at the peak (214-292 MB otherwise) and scrolling at 34.6 fps with 227 gaps over 50 ms. A profiled open took 7.75 s. At 1,500 entries (the Heavy Bench size) the phone cost is about half of this (INFERRED, linear).
- **F6 on the phone.** A 5,000-message chat with HypaV3 takes 6.4 s to the request (embedding calls 19 on the first send, 3 afterwards), against 1.0 s without HypaV3: the HypaV3 step costs 5.4 s there.
- **Memory.** App PSS 271-319 MB, WebView sandbox PSS 214-292 MB (498 MB at the lorebook peak), JS heap after GC 26-62 MB on this 3 MB library. Against the PC's 72-117 MB on the large library, the phone's resident cost is dominated by the WebView, not by the JS heap.
- **Typing and switching are acceptable on the phone for a small library**: p95 34-37 ms with one key over 50 ms; a rail switch paints in 257 ms (median). The 4x PC numbers (p95 56-86 ms; switch medians 0.63-1.37 s) overstate the phone for small libraries. Heavy Bench-scale switching and typing were not run on the phone.

### Phone rows not run

N4 chat switches inside a character (each fixture character has one chat); Heavy Bench on the phone (fixture size, MC-8632); a release-build rerun for native IO. Deviations of the run: an `INSTALL_FAILED_UPDATE_INCOMPATIBLE` signer mismatch (uninstall and reinstall per BRIEF-TEMPLATE section 5, synthetic data only), two failed `import-bin.ps1` attempts before its menu-tap coordinates were adapted to the current setup wizard, one smoke send on LC E0 before the rows, and a first lorebook rep set interrupted on rep 3 (rerun; 3 unprofiled opens plus 1 profiled).

## Not measured (stated so nobody assumes coverage)

- Android native IO per action (PC numbers are the Node server; the phone's byte store is native). 
- The Heavy Bench send, switch and typing on a phone.
- The pre-push awaits (cold module stubs; code-survey rank 1): the user row painted 7-45 ms after the click on the PC and 63-159 ms on the phone, so this path was not a measured cost on these fixtures; it was not measured with cold stubs.
- Character Display > Additional Assets panel timing (Heavy Bench has no additional assets), `checkImg` (code-survey rank 5), `gatePending` per row, avatar decode at real avatar sizes.
- A real card's lorebook activation rate (the single largest unknown for F1's real-world magnitude).
- Release-build phone numbers (the phone run used a debug measurement build).

## Method and files

Commands, scripts, heap snapshots, traces and CPU profiles are in `%TEMP%\risu-b715\1463\` (`pc\`, `pc\out\{A,A2,B}`, `n9\run1`); the three PC reports and `n9-result.md` give each row's exact command, n, median and range. Verification of this document: an independent `doc-verifier` check of the PC part (18 of 46 claims corrected; MC-8633), and a second independent `doc-verifier` check of the Note 9 section (38 claims: 28 accepted, 7 corrected, 3 unverifiable, corrections applied; recorded in `Agents/stages/1463/STAGE_HANDOFF.md`).
