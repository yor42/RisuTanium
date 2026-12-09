# #1660 narrow, bounded host API for plugins: design plan (draft 3, Gate 1 r2 [EDITORIAL] applied)

Ticket yor42/RisuTanium#1660 (design stage; this PR is docs only and says `Refs #1660`). Base: origin/main `af5302748`. Tier 2 for the design (it touches the host bridge and changes the timing of two existing plugin methods). Implementation tickets come only after the maintainer accepts this design.

Labels: MEASURED (Note 9 run, evidence named), SOURCE (file read at `af5302748`), INFERENCE (reasoned, not observed). Perf bars are soft (MC-7895); compatibility (MC-175), safety and data-integrity bars bind.

Authority: [Findings 1583 plugin inventory](../../Findings-2026-12-09-1583-plugin-inventory.md) (sections 4, 6.2, 7), [Findings 1583 plugin offload](../../Findings-2026-12-09-1583-plugin-offload.md) (sections 2, 4), [mc/1583.md](../../mc/1583.md) (MC-9890 to MC-9893), [mc/1583-inv.md](../../mc/1583-inv.md) (MC-9940 to MC-9944), the 2026-12-09 plugin-direction ruling (Worker host dropped; narrow host API #1660; built-in management #1661) and [mc/1660.md](../../mc/1660.md) (MC-9950 to MC-9959, this ticket's rulings).

Evidence (scratch, outside the repository, `%TEMP%\risu-b715\1660\`): `sizing.md` (source sizing packet, SHA-256 `77DBB364…124B`), `replay-spec.md` (static call pattern of two of the maintainer's plugins, `6040BD5A…4BD5`), `dev1\dev1-result.md` (Note 9 run, `00A08CC7…D845`) with raw JSON per row, `grill.md` (grilling, `C528D3CB…C623`), `gate1-r1.md` (Gate 1 round 1, `6D961B6A…E245`), `gate1-r2.md` (Gate 1 round 2, [EDITORIAL], `BE1D82A9…EB4B`), `gate2.md` (Gate 2, [EDITORIAL], `FFFE7E62…`), `advisor.md` (senior-advisor challenge, `A61E8A33…6501`) and the fixture `fixture\v3replay.js`.

Changes from draft 2: the unload rule is now "the cap lifts when unload begins" (MC-9957), which answers Gate 1 F1 without a new rejection; the frame attribution is corrected (MC-9958; Gate 1 F5, advisor); H2 is specified, not built (MC-9956), and I2 is dropped; tests T2, T4 to T7 reworded (F4); known limitations added (F2, F7, advisor); the device row reads the burst window on its own and adds a `saveAsset` burst; the piece-wise delivery lever moves to #1664 (MC-9959).

## 1. Answer up front

1. The cost is measured. On the Note 9 with a 500-character synthetic library (13.0 MB of character JSON; 500 avatars and 400 gallery assets of about 246 KB each):
   - An unbounded burst of 500 `readImage` calls pushes 123 MB through the bridge and, on its own, runs at about 10 to 11 frames per second with frames of 100 to 217 ms for 3 to 5 s (D2; a 60-read burst, D4, gives 100 to 117 ms frames over about 0.5 s).
   - One whole `getDatabase()` freezes the page for 0.75 to 1.2 s in two back-to-back long tasks: the host copy plus clone (about 0.4 to 0.5 s) and the plugin iframe receiving the 13 MB message (314 to 640 ms). The 384 to 619 ms worst frames of rows D1, D5 and D6, and the read part of D7 (up to 873 ms with the write in D7-whole), come from this read, not from the burst after it (advisor, from the recorder's longtask lists).
   - A whole-list `setDatabase` costs 320 to 370 ms of host time.
2. Two of the inventory's candidate levers already exist. `getLightCharacters` (fork-only) is about 9 times cheaper on the host and 88 times smaller than a whole read; `getCharacterFromIndex` with `setCharacterToIndex` is an element-scoped round trip at 12 to 45 ms of host time per call. The plugins do not use them, and the maintainer leaves their plugins as they are (MC-9954).
3. Built scope, as ruled: (H1) a per-plugin host concurrency cap of 6 `readImage` and 4 `saveAsset` calls in flight, for every plugin, with an unbounded arrival-order queue (MC-9952, MC-9958), which lifts when the plugin starts unloading (MC-9957). No new method or property names (MC-9953).
4. Specified, not built: (H2) count fields on the light entries, until a plugin will call them (MC-9956); (H3) the byte counter for the T-A heavy-call notice.
5. Out of scope, tracked separately: delivering large host-to-plugin results in pieces, the only lever found that could shorten the whole-read freeze for unmodified plugins (#1664, MC-9959).
6. H1 is the one change that helps every plugin, the maintainer's and upstream ones, without a plugin edit. It changes only when calls complete, never what they return, and it does not shorten the whole-read freeze.

## 2. Measured baseline (Note 9, MEASURED)

Run: Note 9 phone 2 (SM-N960N, serial 2ac80128013f7ece), Android System WebView 156.0.8078.47, MEASURE build `stageA-measure.apk` (SHA-256 `D041C3A3…5FB5`). The build is a side-branch build from `c98342a5` (the #1447 Stage A branch, not an ancestor of `af5302748`; merge-base `2afae710e`). `git diff --stat c98342a5 af5302748 -- src/ts/plugins` is empty; `src/ts/storage` differs in `bootRepair.ts`, `database.svelte.ts` (12 lines), `trashPurge.ts` (2 lines) and tests. The numbers are a close proxy for `af5302748`, not an exact build of it.

App state: `pm clear`, first-run skipped, then 500 synthetic characters seeded through the plugin API by the synthetic replay fixture (MC-9950), installed by the in-page File route (MC-9951). Wi-Fi off. Host times come from the MEASURE build's plugin meter (`bridge` records: `fnMs` is the handler, `postMessageMs` holds the structured clone of the result); "plugin sees" is the round trip measured inside the fixture; main-thread totals are CDP `Performance.getMetrics` `TaskDuration` deltas; frames and longtasks come from a page rAF and longtask recorder. Three runs per row unless noted; ranges are min to max across runs. One phone and one library shape; the Note 9 is the fork's floor device, so these are not general constants.

| Row | Call shape | Host handler ms | Clone ms | Plugin sees ms | Payload | Main thread (TaskDuration) | Worst frame / longtasks |
|---|---|---|---|---|---|---|---|
| D6-db, D7 | `getDatabase()` or `getDatabase(['characters'])`, 500 chars | 385 to 508 (copy of `characters` 382 to 506) | 29 to 55 | 753 to 1193 | 13.0 MB JSON | D6-db 0.87 to 1.18 s per read-and-snapshot row; D7-index 1.11 to 1.28 s | D6-db 418 to 602 ms, D7 501 to 873 ms / two tasks per read: host 425 to 539, then guest 314 to 881 |
| D4, D6-light | `getLightCharacters()` | 42 to 49 | 5 to 7 | 54 to 154 | 148 KB | 0.21 to 0.25 s per tick-shaped row | 84 to 100 ms / 71 to 93 ms |
| D1 | `getDatabase()` then 500 `readImage` at once | readImage 1600 to 2080 per call under the burst (queueing) | 0.1 | burst 3.0 to 3.5 s | 123 MB | 4.1 to 4.6 s | 535 to 619 ms, from the whole read (longtasks 451, 614, then 86 to 141) |
| D2 | `getLightCharacters()` then 500 `readImage` at once | same | 0.1 | burst 3.2 to 4.8 s | 123 MB | 3.3 to 5.0 s | 150 to 217 ms; 34 to 51 frames, 27 to 42 over 100 ms; longtasks at most 149 ms |
| D3 | same, plugin-side waves of 6 | readImage 69 (p50) | 0.2 | burst 6.5 s | 123 MB | 4.5 s | 50 ms; 390 frames, 1 over 50 ms (one run) |
| D3 | same, waves of 16 | readImage 84 (p50) | 0.1 | burst 5.8 s | 123 MB | 4.5 s | 100 ms; 285 frames, 13 over 50 ms (one run) |
| D4 | 60 `readImage` at once | 300 to 393 (p50) | 0.1 | 0.48 to 0.56 s | 14.8 MB | 0.54 to 0.65 s | 100 to 117 ms |
| D5 | gallery: 20 / 100 / 400 `readImage` at once, twice, after one whole read | 143 / 373 / 1394 (p50 under burst) | 0.1 | 0.2 / 0.7 to 0.9 / 2.7 s per pass | 4.9 / 24.6 / 98.5 MB per pass | 1.25 / 2.19 / 6.03 s | 451 / 418 / 384 ms, from the whole read (longtasks 465 and 453; 420 and 338; 399 and 347, then 52 to 97) |
| D7-whole | `setDatabase({characters})`, 500 chars, 1 edited | 319 to 368 (reconcile 214 to 242) | 0.1 | 883 to 1030 | 13.0 MB in | 2.0 to 2.4 s with the read before it | 602 to 873 ms |
| D7-index | `setCharacterToIndex(i, char)` | 22 to 44 | 0 to 0.8 | 31 to 85 | 26 KB in | (row includes a whole read) | — |
| D8 | `getCharacterFromIndex(i)` | 12 to 35 | 0.9 to 3.8 | 41 to 106 | 26 to 63 KB | 0.06 to 0.18 s | 17 to 50 ms |
| D6 | `pluginStorage.setItem`, 100 KB | 15 to 22 | 0.1 to 0.3 | 27 to 82 | 102 KB in | — | — |
| D9 | idle 30 s after the rows, plugin loaded | — | — | — | — | — | 67 ms, 0 longtasks |

Readings (INFERENCE from the rows unless labelled):

- On this placement the plugin's side of a call runs on the same thread as the host (offload findings section 1). A whole read is two adjacent long tasks: the host task equals the meter's bridge wall to within 2 ms (copy through the live Svelte proxies plus the clone), and the guest task (314 to 640 ms) is the iframe receiving the message; the fixture's own work there is 1 to 3 ms. That the guest task is deserialisation is inferred from timing alignment; #1664 measures it.
- The total main-thread work of a `readImage` burst does not shrink with a cap (D1 to D3: 3.3 to 5.0 s against 4.5 s); the cap spreads it so frames keep drawing (D3 cap 6: 390 frames in 6.5 s, worst 50 ms, against 34 to 51 frames in 3 to 5 s). The price is a longer burst: 1.36 to 2.02 times D2 (the same light reader), 1.85 to 2.19 times D1. The handler time per call under the unbounded burst (1600 to 2080 ms) is mostly queueing behind the other 499 calls; with waves of 6 it is 69 ms.
- The D3 cap ran inside the plugin as barrier waves: the fixture waits for a whole wave, including its own per-result work and a round trip, before the next (`v3replay.js` `burst`). A host limiter is a sliding pool that refills a slot as each call settles, so it keeps 6 reads active all the time and its per-frame load may be higher than D3 showed. The margin is narrow: waves of 16 already gave a 100 ms worst frame. The cap ticket's device row decides, under the rule in section 6 (MC-9958).
- Renderer RSS rose by 110 to 250 MB per unbounded burst and fell back afterwards (D1, D2, D5); D9 settled at 280 MB after GC. A cap also bounds how many full-size results exist at once on the host side.
- Whole-list writes are cheap in the save pass here (`marksRaised` 1, `keptEqual` 499); the write cost is the 320 to 370 ms reconcile and the 13 MB transfer.

Not measured: a host-side cap (only the plugin-side proxy), a library with large chats (2 chats of 20 messages per synthetic character), `saveAsset` bursts (seeding ran `saveAsset` one at a time: 24 to 275 ms each over 10 seed runs, p50 78 to 89 ms; so the limit of 4 has no measurement yet), any device other than this Note 9.

## 3. Ranking

| Rank | Lever | What it removes | In scope |
|---|---|---|---|
| 1 | Host cap on `readImage`/`saveAsset` (H1) | a burst's 3 to 5 s at about 10 to 11 fps (frames of 100 to 217 ms, D2; D4 is the same at 0.5 s) becomes frames of about 50 ms (D3), at 1.4 to 2 times the burst time; for every plugin, unmodified. The whole-read freeze before a burst stays. | yes (MC-9952, MC-9958) |
| 2 | Piece-wise host-to-guest result delivery | could split the guest half of the whole-read freeze (314 to 640 ms) without a plugin edit; the host copy (about 0.4 to 0.5 s) stays | no: #1664, measure first (MC-9959) |
| 3 | Light entries instead of whole reads | about 0.8 s of main thread and 13 MB per read (D6, D7 against D4, D6-light) | exists already; plugins are left as they are (MC-9954); counts specified, not built (H2, MC-9956) |
| 4 | Bounded thumbnail read | 246 KB per thumbnail becomes a few KB (INFERENCE) | rejected (MC-9953) |
| 5 | Element-scoped writes | `setCharacterToIndex` is 8 to 15 times cheaper on the host than a whole-list write (D7) | exists already; a chat-free field write is rejected (MC-9953) |
| 6 | Bytes in the heavy-call notice | names the heavy plugin | specified for T-A (H3) |

## 4. Design

### H1 per-plugin host concurrency cap on `readImage` and `saveAsset` (built, ticket I1)

Shape (unchanged): `readImage(path?: string)` and `saveAsset(data)` keep their declared signatures (`risuai.d.ts`), arguments, results, errors and permission (none today; SOURCE, `v3.svelte.ts` passes `oldApis.readImage` and `oldApis.saveAsset` through).

Mechanism:

- Where: in `makeRisuaiAPIV3` (`src/ts/plugins/apiV3/v3.svelte.ts`), whose closure exists once per plugin instance. The V3 object's `readImage` and `saveAsset` become wrappers that acquire a slot of a per-instance limiter, call `oldApis.readImage`/`oldApis.saveAsset`, and release the slot in `finally`. The call into `oldApis` is made inside the async wrapper so a synchronous throw (the V2 `readImage` throws for a refused or `undefined` path; SOURCE, `plugins.svelte.ts`) also releases the slot. `getV2PluginAPIs` and its keys are untouched (`_getOldKeys` copies those keys into V2 globals).
- Limits: 6 for `readImage`, 4 for `saveAsset`, two independent limiters (MC-9952). Constants, not settings.
- Order: waiters are served first in, first out; the queue has no length limit and no time-out (MC-9952, and in line with MC-9893's "no hard time budget").
- Gate: the bridge's `pluginCallGate` wait happens in `SandboxHost.handleCall` before the handler is called (SOURCE, `factory.ts`), so a slot is taken only after that wait; a call held behind its plugin's open database write holds no slot.
- Unload (MC-9957): the cap lifts when the plugin starts unloading, and from then on the plugin's calls behave exactly as today. The instance's existing unload hook (`addPluginUnloadCallback(unloadScope, …)`, which already sets `pluginUnloaded`) also lifts both limiters: every queued waiter is released at once and runs its handler as it would have without a cap, and any later acquire (a call that was held at the gate, or one that arrives during `unloadV3Plugin`'s wait of up to 1 s) returns at once without counting. A call releases only a slot it actually counted: the acquire returns whether it counted, and the release is a no-op for a call that bypassed, so releases that straddle the lift can never drive the count negative or over-admit. The acquire also checks `pluginUnloaded || unloadScope.closed`; this is defensive and mirrors `addProvider`, since `unloadV3Plugin` closes the scope and runs the callbacks in one synchronous step, so no call can reach the limiter in between. No new error is added. A reloaded instance gets a new closure and new limiters, so no slot carries over.
- No change to `factory.ts`, the message types, `CHUNK_METHODS`, `RPC_PAYLOAD_LIMIT`, the heartbeat or the guest wrapper.

Why lift instead of reject (Gate 1 F1, advisor, MC-9957): rejecting calls that had not started would add a new error for an upstream plugin that saves while stopping (MC-175), and a reject rule must also cover gate-held calls and calls in the unload window to be true. Lifting needs no such coverage: whatever path a call takes after unload begins, it runs as it does today. What runs after unload today (a call in flight, a gate-held call after its write lands, a call in the unload window) still runs; this ticket neither adds nor removes any of it.

Behaviour:

- Results: identical for every call. A plugin that fires N calls at once still gets N results; completion order among concurrent calls was never specified and is already nondeterministic.
- Timing: a burst finishes later (MEASURED proxy: 1.36 to 2.02 times D2). A plugin with its own time-out around a large burst could see it fire where it did not before (INFERENCE; no such time-out was found in the inventory's two traced plugins, and the maintainer accepted the timing change, MC-9952).
- Visibility: silent. No toast, no counter, no setting (MC-9952). T-A's notice is separate (H3).
- Payload bound: unchanged. Arguments are under the existing 64 MiB check; `saveAsset` bytes are transferred buffers that the estimate skips, as today. Bytes of queued `saveAsset` calls are already in host memory when they wait; the cap bounds concurrent store writes and concurrent full-size `readImage` results, not queued argument bytes.
- Structured-clone cost per call: unchanged.
- V2-style calls inside a V3 plugin are capped too: inside the V3 iframe the V2 globals are the V3 proxies (`window[key] = risuai[key]`, SOURCE, `factory.ts`), so they reach the same wrappers.

Interaction with existing containment:

- #1587 watchdog (MC-9530): the heartbeat is its own message, answered by the plugin, which a queued host call does not block. No change.
- #1587 payload cap (MC-9531): unchanged.
- #1588 boot guard (MC-9540 to MC-9543): unchanged. A plugin that awaits a large burst during load stays "loading" longer, within the existing 60 s cap; the record is per plugin, not per call.
- Write order (`pluginWriteTurns.ts`): unchanged; the limiter sits inside the handler, after the gate.
- `pluginBridge` choke point: queued and gate-held calls already count as in flight, because `beginChokePoint` runs before the gate (SOURCE, `factory.ts`). That is correct (a queued `saveAsset` would still write after a backup load), but while a capped burst drains, which takes 1.4 to 2 times longer, the backup load is refused (`backupWorkGuard.ts`), character put-back defers (`characterPutBack.ts`) and store2 fast-forward reads busy for that longer time. The lift on unload lets every queued call settle, so the choke point returns to 0 as today.
- Permissions, consent prompts, network containment (iframe CSP, URL block list): untouched.
- T-A "Stop for this session" (MC-9892, not yet built): it unloads the instance, so the cap lifts and that plugin's queued calls run as they would today. If T-A wants a stop that prevents queued writes, that is its own decision (it would change upstream-visible behaviour, MC-175).

### H2 counts on light entries (`getLightCharacters`, fork-only): specified, not built (MC-9956)

No ticket until a plugin will call it. The reasons: no caller (the maintainer's plugins stay unchanged, MC-9954; upstream plugins cannot call a fork-only method; built-in features do not use the plugin API), and a cost on every light read that other callers would pay. If reopened, the ticket follows this specification and first measures the light-read cost on a chat-heavy library, before and after.

- Shape: an entry for a live, non-archived character gains `messageCount` (sum of `message.length` over its `chats`), `additionalAssetCount` (`additionalAssets.length`) and `emotionImageCount` (`emotionImages.length`), each a number. A field is set only when its whole source is arrays: `messageCount` is left out when `chats` is not an array or any chat's `message` is not an array (no partial sum). Archived entries (`archived: true`) gain none of them: their chats are not loaded, and reading the unit would cost what the light read exists to avoid. A missing field means "unknown", never 0; the `risuai.d.ts` JSDoc says so.
- Detection: a plugin checks `'messageCount' in entry`. No new name (MC-9953).
- Permission: `db`, unchanged. Denial: `null`, unchanged.
- Cost: no message content is read, but the sum is not free. `DBState` is a deep `$state`, and Svelte 5.57.3's proxy `get` trap creates a source and a child proxy on the first read of each property (SOURCE, `svelte/src/internal/client/proxy.js`; Gate 1 F3 probe: 2 more proxies per chat). The first light read after boot can therefore materialise two proxies per chat across the library (tens of thousands at the maintainer's scale), with a `dbWriteHook` record per proxy, unless a whole `getDatabase` has already walked them. The existing `chatCount` reads only `chats.length`. About 60 bytes more per entry in the result (INFERENCE).
- Write-back: light entries are still swapped for their live holder by `setDatabase`/`setDatabaseLite` (`swapLightEntries`); `lightEntryRefusal` checks only `chaId` and a `chats` key, and `setChar` refuses light entries (SOURCE, `lightCharacters.ts`, `v3.svelte.ts`), so the new fields can never be written to a character through a light entry.
- MC-175: `getLightCharacters` does not exist upstream, so no upstream plugin calls it. Additive.
- Tests if reopened: T8 and T9 in section 6, plus a cold first-call light-read row on a Note 9 with a chat-heavy synthetic library.

### H3 bytes in the heavy-call notice (specification for the T-A ticket; nothing built here)

T-A (MC-9892) is not ticketed or implemented (SOURCE, sizing Q7). When it is, its per-plugin counter should count, per call: the argument estimate the host already computes for the payload cap (`estimatePayloadBytes(data.args, RPC_PAYLOAD_LIMIT)` in `handleCall`, reused, no second walk); for results, exact `byteLength` for typed arrays and `ArrayBuffer`, `length` for strings, and `estimatePayloadBytes(result, 1 MiB)` otherwise, which stops at 1 MiB, so the counter's own cost stays bounded and a whole-database result counts as "1 MiB or more". The guest's duplicate estimate (`factory.ts` `payloadSize`) is not touched. A call waiting in H1's queue counts once, when it runs.

## 5. Additivity proof (MC-175)

| Surface | Change | Upstream plugin effect |
|---|---|---|
| Bridge messages, guest wrapper, CSP, sandbox flags, payload cap, heartbeat | none | none |
| Method and property names (V3 object, V2 globals, cached properties) | none (MC-9953) | none |
| `readImage`, `saveAsset`: arguments, results, errors, permission | none | none |
| `readImage`, `saveAsset`: completion timing under concurrency | bursts above 6 reads or 4 saves complete later | same results; longer bursts |
| `readImage`, `saveAsset` once unload begins | none: the cap lifts (MC-9957) | as today |
| `getLightCharacters` entries | none built (H2 specified only, MC-9956) | none |
| Persisted data, `.bin`, `.rtb`, store2, thumbnail cache | none | none |
| User-facing strings, settings, locales | none | none |

The one behaviour a plugin can observe is completion timing while it is running, which the maintainer accepted (MC-9952). V2-style calls from inside a V3 plugin go through the same wrappers and see the same timing.

## 6. Required tests and mutants (ticket I1)

Reproducers fail on `af5302748` for the intended reason; guards may pass before and after. Tests drive the V3 API object of one instance from `makeRisuaiAPIV3`, with the store read and write stubbed so each call blocks until the test releases it; T4, T6 and T7 go through the real `SandboxHost.handleCall` (the gate and the choke point live there); `v3.lifecycle.svelte.test.ts` already drives unload through `executePluginV3` and `loadV3Plugins([])`.

| Id | Kind | Test | Mutant it must kill |
|---|---|---|---|
| T1 | regression reproducer | 20 concurrent `readImage` calls: at most 6 handler bodies run at once; all 20 resolve with their own bytes | limiter removed; limit off by one; slot taken after the body starts |
| T2 | regression reproducer | with 6 bodies running, call 7 has not started (this assertion is what fails before the change); as slots free, calls 7 to 20 start in arrival order | LIFO or unordered wake-up |
| T3 | regression reproducer | 10 concurrent `saveAsset` calls: at most 4 run at once; the limits are independent (6 reads running do not block a save, 4 saves do not block a read) | one shared limiter |
| T4 | guard (passes on `af5302748`, where nothing is capped; under MC-9957 its evidence is the mutant kills against the new code) | unload with 6 `readImage` holders blocked and 10 `readImage` waiters queued, and 4 `saveAsset` holders blocked and 3 `saveAsset` waiters queued: (a) on unload all 13 waiters start without waiting for a slot and settle with their own results; (b) a `readImage` and a `saveAsset` arriving after unload began start at once although the holders are still blocked; (c) a `saveAsset` held at the gate behind an open `setDatabase` when unload runs, runs after the write lands, as today, without waiting for a slot; (d) once every call settles, `chokePointInFlight('pluginBridge')` is 0; (e) a new instance of the same plugin gets 6 free read slots and 4 free save slots while the old holders are still blocked | lift skipped (killed by (a); (d) alone does not kill it, since releasing the holders drains the queue anyway); lift of only one limiter ((a), (b)); acquire not bypassed after the lift ((b)); limiter shared across instances ((e)). A release after the lift is not observable by design (nothing reads the count after the lift), so no mutant is claimed for it |
| T5 | guard | a failing call releases its slot: 20 `readImage` calls that fail (a rejected store read, a synchronous throw from a refused path, an `undefined` path and a non-string argument) followed by 6 good ones all settle, and the 6 run at once | release only on success; release skipped on a synchronous throw |
| T6 | guard | through `handleCall`: 6 calls of the plugin held by `pluginCallGate` behind its open `setDatabase` all run after the write lands; another plugin's calls are unaffected throughout. Ordering note only: no mutant claim, since a slot taken before the gate is not observable from outside (Gate 1 F4) | — |
| T7 | guard | `Object.keys` of the V3 API object and the `_getOldKeys` list are unchanged against `af5302748`; the settled outcomes of `readImage`/`saveAsset` through `handleCall` (success, missing key, refused path, `undefined` path) equal those of `oldApis` for the same inputs | a new name added; a wrapper that changes a result or error |
| T10 | guard | `pnpm check`; `v3DeclarationDocs` parses the declarations | — |

If H2 is reopened: T8 (regression reproducer) light entries of live characters carry the three counts with the right values (fixtures built like real characters: several chats, empty chats, no `emotionImages`, one chat whose `message` is not an array, which leaves `messageCount` out); archived entries carry none; no message text in any entry. Mutants: counts from the wrong array; counts set on archived stubs; 0 or a partial sum written for a non-array source. T9 (guard) `setDatabase` with light entries carrying the new fields writes the live holders unchanged and leaves no count field on any character.

Mutants run in scratch through a load hook or in-memory substitution, never by editing repository files (gates, Implementation briefs).

Device row owed by I1 before merge (MC-9955), Note 9, same fixture and library tier, host cap in place and no plugin-side waves; frames, longtasks, wall time and RSS; bars are soft (MC-7895):

- Readers: repeat D1, D2 and D5. The recorder stores aggregates only, with no timestamps, so the burst window is isolated by row shape: D2-shaped `rp.s1({reader:'light'})` rows are directly comparable with D3 (same composition), and `rp.s2` after a kept `reader:'db'` read reuses `rp.keep[0].characters` without its own read (do not call `freeUrls` before it; a `keep` from a light read has no `.characters`, so `s2` would then run its own whole read). D1 serves wall time and RSS only, unless the I1 session adds burst start and end marks to the recorder. Expected: D2- and D4-shaped bursts approach D3 cap 6 (worst frame near 50 ms); D1 and D5 keep a 400 to 600 ms worst frame from their whole read, which this ticket does not change. A whole-row worst frame of D1 or D5 is not an acceptance reading.
- Saves: a `saveAsset` burst of 50 and of 128 calls at once (the inventory's shapes), with distinct bytes per call (the asset key is the content hash, and on Tauri an existing key returns before any write, so identical bytes would measure `store.has`, not writes), baseline on the current build first, then with the cap. Reported against soft bars (MC-7895), with no pre-agreed threshold.
- Rule (MC-9958, stated for the `readImage` burst): if the burst window with the host cap looks nearer the waves-of-16 run (100 ms worst frame, 13 frames over 50 ms) than the waves-of-6 run, the numbers go back to the maintainer before merge.

## 7. Implementation ticket split

| Ticket | Scope | Tier and route | Device | Depends on |
|---|---|---|---|---|
| I1 "Plugins: per-plugin host cap on readImage and saveAsset" | H1, tests T1 to T7, T10 | Tier 1 (contained to one handler pair in one file; no persisted, permission or bridge-protocol change); Sonnet session and coder, a fresh `adversarial-reviewer` at Gate 2; the unload lift and the slot release on every failure path are what the reviewer must break | Note 9 row before merge (MC-9955, MC-9958) | none |
| T-A (MC-9892) | H3 paragraph added to its scope | as already planned | as planned | none |
| #1664 | piece-wise host-to-guest result delivery: fixture-only Note 9 measurement first, then a maintainer decision | not sized; a protocol change would be Tier 2 critical | fixture row | none |

H2 has no ticket (MC-9956). If the orchestrator of I1 finds the unload lift needs a change outside `v3.svelte.ts` (for example in `SandboxHost.terminate`), that is scope drift to raise, not fold in.

## 8. Decisions recorded and known limitations

- Decided by the maintainer: MC-9950 to MC-9959 (synthetic replay; install route for this run; cap for all plugins at 6 and 4 with an unbounded queue; no fork-only names; plugins left as they are; device row before the cap's merge; counts specified, not built; the cap lifts on unload; the cap stands on its corrected basis, with a pool result near waves of 16 going back; piece-wise delivery in #1664).
- Settled by the session (no maintainer question needed): a missing count field means unknown; I1 is Tier 1 (MC-2746: contained logic, no critical contract).
- Known limitations of H1:
  - The whole-read freeze (0.75 to 1.2 s at the start of a list or gallery open in the maintainer's plugins) stays; only #1664 or plugin changes could reach it.
  - A plugin's own time-out around a large burst may fire where it did not before.
  - Bytes of queued `saveAsset` calls stay in host memory while they wait.
  - The `pluginBridge` choke point stays held while a capped burst drains, so a backup load is refused and character put-back defers for longer than today.
  - No time-out (MC-9952, MC-9893): if 6 `readImage` calls of a plugin never settle, every later `readImage` of that plugin waits until it unloads, silently; today only the stuck calls suffer. Neither store file sets a time limit on a read (advisor token search of `nodeHttpStore.ts` and `tauriFilesStore.ts`; `readRanged` not traced). The I1 session traces the read path; if a read can hang without bound, it raises with the maintainer whether a slot may be handed on after a long wait (a change to MC-9952).
  - First in, first out with no cancel: a read the user wants now (for example a host-awaited replacer or provider hook calling `readImage`) waits behind a stale gallery backlog of the same plugin, about 1.4 to 2 times longer than today. Latency, not deadlock: slot holders run host-only store I/O that awaits no guest, gate, prompt or hook (Gate 1, SOURCE).
  - During unload the cap is gone, so a plugin that floods calls while stopping gets today's unbounded behaviour for that window.
- Existing, out of scope: `setCharacterToIndex` and `setChatToIndex` bypass the write FIFO; the maintainer's plugins keep their whole reads and writes (MC-9954).
- Rejected: rejecting calls on unload (MC-9957); a plugin thumbnail read, a chat-free field read and write, a `hostFeatures` list (MC-9953); native Rust downscale (MC-9720, and the read is rejected); counting bytes on the guest side (duplicate estimate); changing `readImage`/`saveAsset` permissions (upstream surface, MC-175).
- Do not (advisor): cache plain copies of characters between reads (a stale copy written back by a whole-array `setDatabase` loses newer data); read raw proxy targets to speed the copy (stale after writes); yield inside the host copy on its own (the worst frame does not move and the one-step snapshot invariant breaks); cache or diff results in the guest bridge; switch results to JSON text (not identical to structured clone); fold a transport change, a time-out or a changed limit into I1.
