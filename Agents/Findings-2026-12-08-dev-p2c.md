# Findings 2026-12-08, device batch P2c (Note 9 phone 2): #1543 mid-list shift and cold first-send cost

Ticket session `dev-p2c-1208`, branch `claude/dev-p2c-1208`, MC block 9550..9559. Docs-only; Refs #1543 only, closes nothing. No repository code was edited. Raw hand-backs: [Findings-2026-12-08-dev-p2c-raw.md](Findings-2026-12-08-dev-p2c-raw.md). Runner output is observation; the verdicts below are the orchestrator's. Perf bars are soft (MC-7895); correctness rows are binding. Previous batch on this phone: [Findings-2026-12-08-dev-p2b.md](Findings-2026-12-08-dev-p2b.md).

## Setup

- Device: Note 9 phone 2 (SM-N960N, `2ac80128013f7ece`) only. Wi-Fi off (`wifi_enabled=off associated=no validated=no`) at the start of every run and at the end of the batch. Lease request `devp2c-note9b` (ports 6311 CDP, 6312 mock). Fold 7 and Tab S9 not used. Phone 1: see Incidents, item 1.
- Build: MEASURE release APK of origin/main `c5107bead` (`build-apk.ps1 -Kind release -Measure`) from a detached worktree with the `node_modules` junction and only the gitignored generated Android files copied. `git diff --ignore-cr-at-eol` empty (manifest and `gradlew` line-ending churn only). Unsigned sha256 `41ac78bd...b304d208`; test-key signed by `sign-install.ps1` (test key sha256 `69c387cd...a29aaf`), installed in place over the P2b build, app data kept (the profile held the P2b fixtures). `android-build` lease released and the apk worktree removed (jniLibs link deleted first).
- Data: synthetic fixture `lorecalib-n9` (LC characters) plus the P2b leftovers (a second chat on LC E3000 A0, character "P2B Small Lore"). Persisted embedding cache for LC Long5000 mem already filled (the warm-up send made 3 calls, not 19).
- Mock: `mock-1463-lb.mjs` on 6312 (PC, reversed), `--reply-bytes 2000 --chunk-bytes 4 --chunk-delay-ms 2`; the chat model URL and the embedding custom URL were redirected through the Settings UI and restored the same way (read back).
- Measurement: long tasks by `PerformanceObserver`, click time by a capture-phase listener on Send, chat-phase ring (`__risuChatPhases`), resource entries, CDP CPU profile (1 ms), mock arrival log aligned by the measured phone/PC clock skew. Thermal gate 34.0 C never reached (31.3 to 32.5 C).
- Dispatches (each registered, one run per dispatch): `p2c-d1` setup, `p2c-d2` lore drops, `p2c-d3` cold/warm stages, `p2c-d4` profile and A/B arm, `p2c-d5` teardown; read-only investigators `p2c-inv-lore` and `p2c-inv-cold` (source only).

## Verdicts

| # | Row | Verdict | Evidence |
|---|---|---|---|
| 1 | #1543 mid-list shift: cause | **EXPLAINED, a real viewport jump from the list re-key** (not scroll anchoring, not expected) | d2 rows C, E, F; `inv-lore.md` |
| 2 | #1543 mid-list shift: would the user see it | **YES at depth**: at scrollTop 20,000 the top row goes LB-495 to LB-417 (78 rows) and the dragged entry leaves the viewport; at 5,000 it is 19 rows; none at the top or the bottom | d2 B, C, D |
| 3 | Cold first-send cost: what the extra seconds are | **EXPLAINED to two components, with inference stated below**: about 2.1 to 2.6 s of in-process token counting (tiktoken wasm) over the whole chat with an empty count cache, plus about 0.5 s of one-time tokenizer chunk load and init; no extra persisted-store wait shows up (supported, not proven) | d3, d4, `inv-cold.md` |

### 1. #1543 mid-list shift (d2, `inv-lore.md`)

Scroller is `.setting-area` (clientHeight 774); list `LC E3000 A0`, 3,000 entries. Per row: one touch drop through the CDP driver, samples before, mid-drag, and 0, 50, 150, 350, 700, 1,500 and 3,000 ms after touch end (the 0 ms sample read 254 to 348 ms real). "Top row" is the first wrapper whose bottom is below the scroller's top edge.

| Row | scrollTop before to after | Top row before | Top row at 0 to 350 ms | Top row from 700 ms | Mounted keys before / at 700+ ms | Spacers before / at 700+ ms (px) |
|---|---|---|---|---|---|---|
| A top | 0 to 0 | LB-0 | LB-0 | LB-0 | 0..36 / 0..36 | 142,224 / 142,224 |
| B 5,000 | 5,000 to 5,000 | LB-123 | LB-99 | LB-104 | 101..168 / 82..149 | 3,936 and 135,888 / 3,936 and 136,800 |
| C 20,000 | 20,000 to 20,000 | LB-495 | LB-411 | LB-417 | 472..540 / 394..462 | 18,913 and 118,032 / 18,912 and 121,776 |
| F (second drop after C) | 20,000 to 20,000 | LB-417 | LB-411 (through 150 ms; LB-417 at 350 ms) | LB-417 | 394..462 / 394..462 | 18,912 and 121,776 / same |
| E control, no order change | 20,000 to 20,000 | LB-417 | LB-411 (0 ms sample only) | LB-417 | 394..462 / 394..462 | same |
| D bottom | 119,584 to 142,978 | LB-2979 | LB-2979 | LB-2979 | 2956..2999 (44) / same | one spacer 118,493 to 141,888 |

- **What the numbers say.** After the settle the top row is close to `scrollTop / 48` (a consequence of the window being derived from the unchanged scroll position against the estimate, not a layout identity): 20,000 / 48 = 416.7 (observed top row 417, with the offset of about -10 px), 5,000 / 48 = 104.2 (observed 104). Before the drop the rows above had been measured at a pitch near 40 px (DERIVED: 20,000 px over about 495 rows above; offsetHeight read 34 px per wrapper, the rest is not measured), not the 48 px estimate. `scrollHeight` goes 139,670 to about 143,950 to 143,412 (C) and 142,514 to about 143,970 to 143,426 (B): the document is re-sized to the 48 px estimate, then rows are measured again as they mount, while `scrollTop` is untouched. Computed `overflow-anchor` of every spacer was `none` in every sample, and `scrollTop` did not move in rows A to C, E and F.
- **Control E.** A touch down, move and release on the original position (no order change) produced the same 30 to 66 to 68 to 69 wrapper pattern and the same top-row dip (LB-417 to LB-411 to LB-417). The re-mount does not need a data change; it is the drop path itself.
- **Row F.** A second drop right after C started from heights already at the estimate: no lasting shift (LB-417 stays LB-417), but the same transient dip to LB-411 that lasts through the 150 ms sample, about 6 rows or 270 px visible as a flicker.
- **Row D.** The top row did not change, but `scrollTop` moved from 119,584 to 142,978 because the document grew from 120,358 to 143,752 px: the viewport stays on the last rows (the scroller is clamped to the bottom), so the user sees no jump.
- **Mechanism from source (`inv-lore.md`, VERIFIED by reading, consistent with the device numbers):** `recreateStb()` bumps `sorted` and awaits `tick()` (`LoreBookList.svelte:48-50`, called at the end of `onEnd`, line 201, and on the cancel and error paths); `{#key sorted}` (line 345) destroys and recreates the container and the `WindowedSegment` (line 351); that call passes `height={{ fallback: LORE_ROW_FALLBACK_PX }}` (48, line 35) and no `heights` map, so `WindowedSegment.svelte:51,54-59` creates an empty per-instance `Map`; `segmentLayout` (`WindowedSegment.svelte:70-73`, `src/ts/windowing/listWindow.ts:42-56`) then lays every row out at 48 px and the window is derived from the unchanged scroller position. The first render is a pins-only window (nothing mounted, one spacer), then a narrow window of 22 to 30 rows, then, after the 150 ms widen timer, about 69 rows (`windowHost.svelte.ts`), which matches the 17-then-37 and 29-30-then-69 wrapper counts seen in this and the earlier batch. Scroll anchoring cannot act (spacers carry `overflow-anchor: none`, `WindowedSegment.svelte:122`, and the old anchor nodes are destroyed).
- **Verdict, user-visible?** Yes at depth: row C moves the viewport from entries around LB-495 to LB-417 (78 rows, about 3,100 px of content) and the dragged entry LB-505 is no longer in the viewport 3,000 ms after the drop; row B moves 19 rows but the dragged entry stays in view; rows A and D show nothing. The earlier P2b observation (506 to 412, about 94 rows) was the same effect; the difference to 78 rows is probably that the P2b reading took the first mounted wrapper (LB-506 before, LB-412 after) where this batch takes the first row in view (INFERRED, not checked against P2b's raw samples).
- **This is a defect, not the #1543 symptom.** The list is never empty and the order is right (the order after every drop equalled the mid-drag order in the rows read). It makes a drop at depth throw the viewport away from the dragged entry. A real-finger drop was not repeated here: the DOM path is the same (CDP touch drives the same Sortable handlers), but the maintainer's P2b finger drop was near the top of the list, where this effect is zero.
- **Smallest candidate cause (no edit made):** `LoreBookList.svelte:351` hands the segment no persistent `heights` map while `{#key sorted}` (line 345) rebuilds it on every drop, cancel and error. Candidate fixes, labelled opinion: (1) keep a component-level `Map<string, number>` and pass it as `heights`, pruning (not clearing) the entries between the dragged and the dropped index, because keys are data indexes and rows moved relative to their keys; (2) skip the `{#key sorted}` rebuild for the windowed kind (its DOM is Svelte-owned; the key exists to re-sync Sortable), plus the same stale-height rule; (3) capture the first visible key and offset before the bump and restore after (heavier and wrong when heights shift). Risk: the drag/commit sequence (Sortable DOM revert, `LoreBookList.svelte:110-116`) and the index-keyed invariant; a stale height costs a small spacer drift, not an empty list. A fix needs a ticket and the gates; none is started here.

### 2. Cold first-send cost (d3, d4, `inv-cold.md`)

Character LC Long5000 mem (HypaV3, 808 summaries, about 5,000 messages), mock provider, embedding cache already filled (3 query calls in every send). All times ms since the click (page clock; mock arrivals aligned by the measured skew). "LT" is a long task start/duration.

| Send | First embedding | Chat request | Reply done | Longest long task (start / ms) | Tokenizer chunks fetched in the send | Heap MB before to after |
|---|---|---|---|---|---|---|
| B1 cold (after force-stop) | 5,434 | 6,127 | 14,145 | 401 / 3,507 | yes (tiktoken js 170, wasm 208 to 312, o200k js 322 to 363) | 48.8 to 47.6 |
| B2 cold | 5,684 | 6,591 | 14,612 | 414 / 3,570 | yes | 51.0 to 68.3 |
| B3 cold | 5,693 | 6,646 | 14,631 | 482 / 3,555 | yes | 49.6 to 68.5 |
| W1 warm (same page) | 2,628 | 3,156 | 11,152 | 84 / 954 | no | 45.8 to 71.9 |
| W2 warm | 2,065 | 2,565 | 10,444 | 82 / 926 | no | 52.1 to 72.1 |
| W3 warm | 2,997 | 3,420 | 11,418 | 74 / 932 | no | 81.3 to 74.7 |
| W0a first send of a fresh page, no restart before it | 3,755 | 4,810 | 12,800 | 96 / 3,042 | no | 50.9 to 80.3 |
| P1 cold, CPU profile on | 5,710 | 6,664 | 14,667 | 482 / 3,854 | yes | 51.5 to 74.2 |
| P2 warm, CPU profile on | 2,120 | 2,429 | 10,452 | 88 / 1,072 | no | 46.5 to 72.4 |
| C1a LC E0 first send after a cold start | none | 1,060 | 8,978 | 343 / 668 | yes | 40.1 to 53.5 |
| C1 LC Long5000 mem, after C1a, no restart | 4,899 | 5,704 | 13,743 | 90 / 3,077 | no (earlier, -35 s) | 45.7 to 59.6 |
| C2 (same arm, second repeat) | 5,095 | 5,836 | 13,829 | 94 / 3,201 | no | 45.5 to 58.0 |

(Click to first embedding is 5.4 to 5.7 s cold against 2.1 to 3.0 s warm; click to chat request is 6.1 to 6.6 s cold against 2.6 to 3.4 s warm. P2b read "request" 6.8 to 7.8 s cold against 2.6 s warm on the same measure; the cold figure is 0.7 to 1.2 s lower here and the difference is not reconciled (different build revision, a longer chat in P2b, thermal state: all possible, none checked). The cold-minus-warm gap is the same size in both batches, about 3.5 to 5 s.)

- **Where the cold excess sits.** Click to first embedding is 2.8 to 3.6 s longer cold than warm (cold mean 5.60 s, warm mean 2.56 s). The long-task difference is 2.6 s (3.5 s against 0.93 s) and the cold long task starts about 0.4 s after the click instead of 0.08 s. The span from the end of that long task to the first embedding request is about 1.5 s in both (B1 3,908 to 5,434; W1 1,038 to 2,628), so nothing extra sits between the token counting and the embedding request. Embedding request to chat request is 0.6 to 0.7 s cold against 0.28 to 0.29 s warm (one more 550 to 620 ms long task cold, 180 to 230 ms warm), and the chat reply itself (chat request to reply done, about 8 s) is the same.
- **Tokenizer init.** On a cold start the send fetches `tiktoken-*.js`, `tiktoken_bg-*.wasm` and `o200k_base-*.js` at 130 to 450 ms after the click. A send in a character with an empty small chat (C1a, C2a: LC E0, first send after a cold start) has a 0.67 s longest long task and loads the same three chunks, so the one-time init is about 0.5 to 0.7 s at most. The A/B arm confirms it: with the tokenizer already loaded and a different character's chat sent first (C1, C2), the first Long5000 send still has the 3.1 to 3.2 s long task (89 to 94 ms after the click) and a first embedding at 4.9 to 5.1 s, 0.5 to 0.7 s earlier than the cold sends and 2.3 to 2.5 s later than the warm sends.
- **Token counting.** The cold CPU profile (1 ms interval; inflates times, so read ratios) attributes 2,630 ms of self time to the `tiktoken_bg` wasm (2,729 ms under the tiktoken URLs, 0 ms under the `o200k_base` chunk) against 29 ms in the warm profile. The wasm run is encode work, not init (the whole-init send C1a is 0.67 s). That fits the source: `tokenizer.tokenizeChat` runs per message in the prompt loop (HypaV3 on, so every message is tokenized, `process/index.svelte.ts` around line 2256) through `countTokens` and its in-process cache (`tokenCountCache.ts`; `inv-cold.md`), so an empty in-process count cache after a process start (or a character whose chat has not been counted in this process) pays about 5,000 encodes once; the warm sends hit the cache (the earlier `W1` to `W3` long tasks are 0.93 s). The second half of that evidence is circumstantial: no probe splits `countTokens` hit and miss counts; "5,000 encodes" is INFERRED from the wasm self time, the A/B arm and the source path, not counted.
- **Persisted-store reads.** Self time under `localforage`/IDB names in the cold profile is 3.7 ms (6.1 ms inclusive). The wait for 790 sequential `forage.getItem` reads would not show as self time, so this does not exclude a wait; but the end-of-long-task to first-embedding span is the same cold and warm (about 1.5 s), so no extra cold wait shows up there.
- **Not explained.** The cold profile also carries 1,202 ms in `get innerText` and 871 ms in `querySelectorAll` (the warm profile 227 ms of `querySelectorAll`, no `innerText`): the page-side poll of the measurement driver, a page probe or app code could each be the source; not attributed here, flagged as possibly instrumentation. The 550 to 620 ms long task at the first embedding arrival (cold) against 180 to 230 ms (warm) is not decomposed. The wasm function names are mangled and the build's minified bundle was not mapped to source symbols.

Candidate mitigations (from `inv-cold.md` and the device split; no edit; costs are estimates):

| Mitigation | Removes | Cost and risk |
|---|---|---|
| Idle-time prewarm of the tokenizer module after boot (`tikJS` for the current model's encoder) | the 0.5 to 0.7 s chunk load and init from the first send | small code; spends that CPU at launch (boot, heat on a Note 9) |
| Idle-time prefill of the in-process count cache for the open character's chat, in small slices | the 2.1 to 2.6 s of encodes from the first send | medium; idle CPU and battery, resident memory (cache cap 8,000,000 characters); must not collide with the first send |
| Persist per-message token counts keyed by text hash and tokenizer config (or store counts on the message) | the encodes on every cold start, also for characters not yet opened in this process | large benefit, high cost: a persisted-format decision (MC-350 territory) and a cache invalidation rule |
| Bulk read of the `hypaVector` cache (one transaction) instead of 790 sequential `getItem` | nothing measured as cold cost here; may help the warm send | medium; touches the memory subsystem; not justified by this batch |
| Do nothing | nothing | one slow first send per process, about 3 s extra; soft bar (MC-7895) |

Verdict on the numbers: the extra 3 s is largely explained (token counting about 2.1 to 2.6 s, tokenizer init about 0.5 s; the A/B arm gap is an upper bound because the arm differs from a warm send in other ways, and the store-read exclusion rests on mean spans); which mitigation, if any, is the maintainer's call.

## Incidents and disclosures

1. **Phone 1 lease.** The first `lease-acquire` for the `note9` pool granted phone 1 (`29f3cde9193f7ece`), the pool gives no choice of phone. No adb call, no input and no file touched phone 1. A second request (`devp2c-note9b`) was granted phone 2; the unused phone 1 grant (`devp2c-note9`) was then released with no census, so the lease records phone 1 as `needsReset` (reason `released-unchecked`). By the end of the batch phone 1 was granted to another session (`dev-p1c-1208`), whose grant carries the reset.
2. d1: the reset-helper call carried a stray trailing `.` from the brief (exit 1, no effect), redone. One hit-tested click in the Chat Bot panel landed on a non-target element and changed nothing (the URL value was re-read unchanged). d4: the first cold profile attempt produced no files (the profile child was gone after the send script exited); redone with its own cold start, the failed attempt's send data is kept. No guard refusals (exit 89, 92, 93, 95, 97), no PICK-LOCK, no key typed or printed, no stray input in another app.
3. d3 and d4 ring cap: the chat-phase ring keeps 2,000 records and each send produced more, so "first script start" is valid only for cold sends B1 to B3; the warm and profile values with a star are the oldest retained record.
4. The Chat Bot panel showed "Could not download model data" below the Refresh area (d1, screenshot); not pressed, not investigated.
5. The LC E3000 A0 lore order is changed (leftover of drops in rows B, C, D and F, intentionally not restored): LB-129 moved up three places (idx 126), LB-505 down two (idx 507), LB-2987 up three (idx 2984), LB-427 down two (idx 429). First 15 entries read LB-0, 1, 9, 6, 3, 4, 5, 7, 8, 2, 10 to 14 (the P2b finger move plus row A). Extra synthetic messages remain in LC Long5000 mem, LC E0 and the second chat of LC E3000 A0.

## Leftovers

- **#1543 mid-list jump (new, a defect):** candidate ticket for the maintainer: pass a persistent heights map (or skip the re-key) in `LoreBookList.svelte:345-351`. Not filed here; the maintainer decides, and a fix needs the gates (size tier to be set by the ticket session; the candidate fixes touch the list component and its drag/commit sequence, not the stored format).
- **Cold first-send cost:** no ticket proposed by this batch; mitigations above wait for a maintainer decision. A counted probe (`countTokens` hit/miss and encode ms) would make the 5,000-encode figure a count instead of an inference.
- **#1389 rows 1 and 4, #1506 PC comparison:** unchanged from P2b, not part of this batch.

## End state

Both renewer and mock stopped (mock PID 45072 killed by its exact PID). Endpoints restored through the Settings UI and read back (chat `http://127.0.0.1:6271/v1/chat/completions`, embedding `http://127.0.0.1:6271/v1`); `risu-measure-savepass` read null. `reverse --list` empty, forward 6311 removed (phone 1's own 6272 entry untouched). Final `net-status` `wifi_enabled=off associated=no validated=no`. The reset helper `end` reported `released`, `needsReset` false, census clean, removed helpers none. `android-build` lease released after the build. Phone 2 holds the MEASURE `c5107bead` build.

## Independent verification

`doc-verifier` (dispatch `p2c-dv1`, report `%TEMP%\risu-b715\p2c\dv1.md`): 38 claims checked, 33 verified at first reading, 5 corrected in this file (leftover-order drop distances, the row F dip duration, the pitch figure marked derived, the `scrollTop / 48` wording, the strength of the cold-start verdict). Tables, cold/warm numbers, profile sums and source citations matched. The phone 1 serial has 0 hits in the guard log; the lease grant and release and the mock kill are not visible in the supplied files (taken from the controller output of this session).
