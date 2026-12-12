# Findings: library-scale bottlenecks, pass 2 (#1463)

Date 2026-12-12. Ticket #1463 (find, rank, attribute; no fix). Refs #1463. Pass 1 is `Agents/Findings-2026-12-07-bottleneck-hunt.md` (F1-F10); its eight follow-ups #1503-#1510 are all closed. Since pass 1, the eager-graph hygiene tickets (#1805-#1812), #1634 (import/export workers), #1709 (Android binary write path), #1845 and #1874 have also merged. This pass (a) re-measures pass 1's rows on current main to show what the fixes changed and what is now the largest residual, and (b) hunts the shapes pass 1's fixture never had. Perf bars are soft (MC-7895); safety and correctness bars stay binding.

Raw reports, scripts, profiles and heap snapshots stay in `%TEMP%\risu-b715\1463\p2\` (not committed): `survey2.md` (code survey, candidates C1-C12), `delta-report.md` (pass-1 rows on current main), `new-report.md` (C1-C12 on the wide fixture), `fixture-report.md`. Each finding below names the report and row it rests on.

## How to read the numbers

- **Hardware.** PC rows: i9-13900KF, 63.8 GB, RTX 3090, Windows 11 build 26300, Chrome 158.0.8127.108 (headful, driven only over CDP), Node 24.19.0. One production `dist` of origin/main `ca78ab809` built with `VITE_RISU_MEASURE=1` and source maps (main bundle `index-BpJIYtvX.js`, SHA-256 prefix 70FA4992), served by the Node server. These are **best-case hardware**: lead with ratios and memory. The CDP 4x CPU throttle is a rough stand-in for a Note 9; in pass 1 the phone landed at 0.4-0.9x of the 4x throttle on comparable rows.
- **Fixtures (synthetic, generated outside the repo, fixed seed 1463).**
  - `heavy3.bin` (600,249,701 B, SHA-256 878A6EE6…): pass 1's fixture, unchanged. 500 characters plus "Heavy Bench" (two chats of 2,000 and 5,000 messages, 1,500-entry lorebook, HypaV3), 164 modules with 190,005 asset tuples.
  - `wide.bin` (200,036,377 B, SHA-256 e7e96af1…a737): the same library-wide parts (500 characters plus Heavy Bench, 164 modules, 190,005 tuples, small asset bytes) plus **Wide Chats A** (200 chats × 200 messages), **Wide Chats B** (50 × 1,000), **Asset Bench** (20,000 `additionalAssets` tuples, one chat naming some of them), **Bare Img** (one 500-message chat, 63 messages ending in `<img src="name">`: 50 bare names present as module tuples, 13 absent; 100 module refs), and characters 2-101 with 20 chats × 30 messages each. 505 characters, 2,829 chats, 159,777 messages. Counts read back from the file by a separate parser.
- **Fixture limit (as in pass 1).** The lorebook keys and content come from one small vocabulary, so activation cascades to nearly every entry. Lorebook costs are the **worst case of the mechanism**, not a real card's cost. A real card's activation rate remains the largest unknown for item 2.
- Tags: MEASURED (a number from a run), INFERRED (from code or profile structure), NOT RUN.

## Verdict in one screen

| Area | Pass 1 → pass 2 (same rows, same fixture) | What is left |
|---|---|---|
| Send (spinner) | Heavy Bench 1x 115-179 s → **25.8 s**; 4x 590 s → 154 s. Control 1x 387 → 149 ms; 4x 3.4 s → 649 ms. | Lorebook scan is still about 94 % of the Heavy Bench send (`loadLoreBookV3Prompt` total; `searchMatch` 92.6 %) (item 2). On the control, the lorebook clone is 40 % of `sendChatBody` (item 9). |
| Typing | 4x p95 86 ms → **20 ms**, 0 keys over 50 ms | Fixed. 90 % native layout/paint; app JS under 2 %. |
| Lorebook panel | open 4x 9.6 s → **0.09-0.28 s**; +40.8 MB → +1.9 MB | Fixed. |
| Switching | chat switch 1x 235-250 → 98-106 ms; character switch 1x 145-244 → 121-155 ms; 4x character switch not clearly changed (pass 1 0.9-1.4 s, pass 2 0.7-1.1 s, wide spread) | At 4x the store2 verdict family and `findScrollRoot` (item 8). On characters with many chats, first visit is the cost (item 3). |
| Idle | periodic verdict slots 0.35-0.65 s → single 52-220 ms tasks, roughly once a minute (period INFERRED from three events) | Small now. |
| Residency | about 0.8 → **0.32 MB per visited character** (60 visited) | Small now. |
| Boot | not better: same-time A/B against the pass-1 build, Heavy Bench 1x time to no-spinner **1.20x slower**, long-task sum 1.72x (n=6, noisy) | Spread over the store2 verdict path; not isolated (item 8). |
| New shapes (wide fixture) | not covered by pass 1 | Items 1, 3, 4, 5, 6, 7. |

## Ranked findings

Rank is by measured cost against the maintainer's symptoms (spinner before send, freezes on switching, typing jank, RAM), with phone-class cost (4x) weighing more than PC cost and memory weighing heavily (Note 9 is the floor). Fix proposals are design input for each follow-up's own tier and gates, not decisions. The maintainer accepted items 1-7, 9 and 10 as follow-up issues #1956-#1964 and item 8 as comments (MC-11240).

### 1. Legacy Additional Assets table: every tuple mounted, no window (C1, #1956)

- **MEASURED (`new-report.md` N1, Asset Bench, 20,001 rows).** Opening the Character Display > Additional Assets table (classic UI, reached from the sidebar's character settings): **12.6 s at 1x** (12.5-13.0, n=3), **55.9 s at 4x** (55.4-83.0, n=3; a first batch of open reps measured an already-mounted table and was redone, its typing results kept); DOM 8.1k → **768k nodes**; JS heap 70 → 418 MB; renderer private memory about 220 MB → **1.6-1.7 GB**. With the `useAdditionalAssetsPreview` setting on: 53.5 s at 1x with single long tasks up to 19.7 s, 499 s at 4x (n=1, one long task of 112 s), DOM 1.55M nodes, renderer 4.0-5.9 GB (seen up to 8.3 GB working set). Typing one character into an asset name: 0.42-0.45 s per key at 1x and 1.8-4.4 s at 4x (preview off); 0.7-1.05 s and 3.2-4.1 s with preview on.
- **Cause (MEASURED profile, INFERRED mechanism).** `src/lib/SideBars/CharConfigPanel.svelte` renders `{#each … additionalAssets}` with a `<tr>` and a `TextInput` per tuple and no window; with preview on, an `$effect.pre` loops every tuple and calls `getFileSrc` for each image-like one and re-runs on any tuple edit. Open profile: 62 % native `(program)` (layout/style), the three `each` blocks about a third of total. Per-key typing cost: store2 `characterSteps` plus `deriveInlayList` and `deriveCharacterAssets` over all tuples (about 370 ms per mark at 1x). The Studio asset list imports `WindowedSegment` (read from source; Studio was not measured), so this table is the outlier.
- **Blast radius.** Any character with a large `additionalAssets` list (asset-pack cards). `CharConfig` is mounted from both the classic sidebar and the shell's more menu, so both screens reach the table. The preview-on case is unlikely to survive on a phone (INFERRED from a 4-6 GB renderer on the PC; phone RAM was not part of the PC run); preview-off is a minute-class freeze (INFERRED from 4x).
- **Smallest fix (proposal).** Window the table (reuse the Studio list's windowing) and make the preview effect per visible row. **Verifying measurement:** N1 open, DOM count and per-key typing on Asset Bench.
- **Suggested ticket:** Tier 2 (UI list plus a preview effect; no persisted format), high priority.

### 2. Lorebook scan residual: per-entry rebuild plus a library-wide speaker lookup (follow-up of #1503; #1957)

- **MEASURED (`delta-report.md` R1; `new-report.md` N4, N5).** Heavy Bench send: 25.8 s (22.1-28.6) at 1x and 153.5 s at 4x from click to request, 9 long tasks before the request, the longest 13-18 s (1x). Profile (1x, 25.6 s window, 25.0 s busy): `searchMatch` (`src/ts/process/lorebook.svelte.ts`) 60.7 % self; **`liveMember` (`src/ts/process/groupMembers.ts`) 13.5 % self, about 25 % total including its proxy reads** (6.3 s, reached through `memberName`, 6.4 s total); Svelte proxy `get` 10 %. Wide Chats A send: 11-13.6 s wall at 1x, `liveMember`/`searchMatch` 20.9 % of busy. Bare Img send (100 module refs): 4x `liveMember` 11.8 s self, chain 53.8 %.
- **Cause (read from source).** For every scanned message of every entry on every recursion pass, the scan item is rebuilt; its speaker prefix calls `memberName(DBState.db.characters, char, msg.saying)`, and `liveMember` walks the whole character array through the reactive proxy. Cost is O(entries × scanned messages × characters), so it grows with **library size** as well as lorebook size. #1503 memoized the normalization; this part was not covered.
- **Blast radius.** Every send on a character with a lorebook whose messages carry `saying`; the fixture's near-total cascade makes the magnitude a worst case.
- **Smallest fix (proposal).** Build the scan item list (with resolved speaker names) once per `loadLoreBookV3Prompt` call or recursion pass; resolve `saying` through a `Map` built once. **Verifying measurement:** R1 Heavy Bench and control, N5 Bare Img send, with the `liveMember` share.
- **Suggested ticket:** Tier 1 (one module, no persisted state), high priority.

### 3. First visit to a character with many chats: whole-character restore, digest hydration and per-message dirty effects (C2, #1958)

- **MEASURED (`new-report.md` N2).** Character switch, first visit: Wide Chats A (40,000 messages) **2.6 s at 1x, 21.0 s at 4x**; Wide Chats B (50,000) 3.0 s and 21.5 s; Heavy Bench 0.93 s and 14.4 s; a 20 × 30 character 0.27 s and 1.5 s. Second visit: 0.55-0.58 s at 1x, 2.6-3.0 s at 4x. Sampled allocation 700-890 MB on the first visit; leaving a wide character allocates 560-680 MB more (save/verdict pass), with no retention after GC.
- **Cause (MEASURED profile, INFERRED mechanism).** At 4x, Wide Chats A first visit: restore 1.87 s, the per-message dirty-tracking effect setup at `src/ts/storage/dbChangeEffects.svelte.ts` 1.85 s, `hydrateEntityDigests` → `unitDigest` (SHA-256) 1.86 s. The character is restored and tracked whole, all chats together, although only one chat is open.
- **Blast radius.** Characters with many chats or very long histories; a heavy user's main characters. The SHA-256 share overlaps #1928 (measure `unitDigest`), which this item does not duplicate.
- **Smallest fix (proposal).** Design question first: keep per-message dirty effects only for the open chat (other chats tracked coarsely), or defer digest hydration of non-open chats. **Verifying measurement:** N2 first/second visit and allocation.
- **Suggested ticket:** Tier 2, critical contract (dirty-tracking dependencies and persisted read path: `opus-reviewer`).

### 4. Save pass per edit on a large character: the whole character is re-encoded (C4, C9, #1959)

- **MEASURED (`new-report.md` N4; savepass meter and Network domain on, which perturb timing).** Editing one message in Wide Chats A: two save passes of 0.7-1.5 s at 1x and 4.2-4.6 s at 4x, longest long task 0.63 s (1x) and 2.6 s (4x). A send in Wide Chats A: 3-4 save passes of 0.4-2.0 s at 1x; `characterSteps` 3.4 s (23 % of busy). Each edit or send writes one 116,410 B unit of constant size (shard rewrite, INFERRED) plus a few small units; a first send on Wide Chats B committed 950 KB across 27 units.
- **Cause (INFERRED from profile and source).** A marked character's save pass re-reads the live character to plain JSON, re-splits every chat and re-derives the asset list (`src/ts/storage/store2/codec/split.ts`, `codec/normalize.ts`, `lists/assetList.ts`), proportional to the character's total size, not to the edit.
- **Blast radius.** Every mutation on a large character: sends, edits, rerolls. The save pass yields between stages, so it shows as repeated 0.5-2.6 s tasks after each action on a phone (INFERRED from 4x).
- **Smallest fix (proposal).** Re-encode only the chats whose dirty marks changed; keep the other chats' encoded units. **Verifying measurement:** N4 edit and send save passes and bytes written.
- **Suggested ticket:** Tier 2, critical contract (persisted write and dirty-tracking breadth: `opus-reviewer`).

### 5. Adding, deleting or duplicating a chat rebuilds the character's whole dirty-effect tree (C3, #1960)

- **MEASURED (`new-report.md` N3, Wide Chats A).** New chat 0.58 s at 1x and 3.6 s at 4x; delete 0.60 s and 2.5 s; duplicate 0.55 s and 2.4 s. The `dbChangeEffects.svelte.ts` leaf effect is 14-20 % of the window; `characterSteps` (save pass) 0.46-0.82 s at 1x and 1.3-4.8 s at 4x. 4x long-task sum 5.9-9.7 s per action.
- **Cause (INFERRED from profile and source).** Any change of `chats.length` re-runs the parent effect, which tears down and recreates one leaf effect per message of every chat (each first run deep-snapshots its message), then item 4's save pass runs.
- **Smallest fix (proposal).** Key the per-chat effects so a length change creates or destroys only the affected chat's effects. Likely shares a design with item 3. **Verifying measurement:** N3.
- **Suggested ticket:** Tier 2, critical contract (dirty tracking: `opus-reviewer`). May be one design with item 3; filed separately because the trigger and the measurement differ.

### 6. Classic chat screen: message rows and the side chat list are never windowed (NEW, #1961)

- **MEASURED (`new-report.md` N5, N8; NEW 1-2).** Scrolling top to bottom on the classic screen grows the DOM from 1.4k to 83k nodes (the 500-message Bare Img chat) or to 51k (the 300-message Asset Bench chat); 4x scroll 41-45 fps with gaps up to 1.2 s (Bare Img); profiled rep 27 fps, 152 gaps, 10.6 s of long tasks, 88.5 % native layout/paint. Chat switches inside one character grow the node count by about 6.5k per switch (28k → 47-80k over 10 switches; detached nodes not checked, so a leak is not established). The classic `SideChatList` mounts all 200 chat rows of Wide Chats A, four icon controls each (row count measured, its cost not attributed).
- **Blast radius.** The maintainer's screen (classic). Long chats that are scrolled back; characters with many chats. Pass 1's typing and lorebook fixes do not touch this.
- **Smallest fix (proposal).** Unmount rows far outside the viewport (or cap mounted rows) on the classic chat list; window `SideChatList` like the shell's chat list. Trace first where the classic row cap comes from (not traced in this run). **Verifying measurement:** N5 scroll DOM count and fps; N8 node growth with a detached-node check.
- **Suggested ticket:** Tier 2 (two UI lists, scroll anchoring risk).

### 7. Bare-name images: `checkImg` lowercases and fuzzy-matches against every module tuple (C5, #1962)

- **MEASURED (`new-report.md` N5, Bare Img, 100 module refs).** Opening the chat: first 1.5 s at 1x and 10.4 s at 4x; second 0.31 s and 1.5 s. `checkImg` (`src/lib/ChatScreens/ChatBody.svelte`) is 162-205 ms at 1x (51 % of the second-visit window); at 4x `getDistance` (Levenshtein) is 48 % self. During a streamed reply ending in a bare name, `checkImg` was small (2.8 %); the send was dominated by item 2.
- **Cause (INFERRED from source).** Per row, `checkImg` builds a lowercase copy and a map of the module and character tuples, then runs a Levenshtein scan when a name has no dot.
- **Smallest fix (proposal).** Build the lowercase name map once per asset-set identity (module set plus character tuples) and cache the fuzzy result per name. **Verifying measurement:** N5 open first/second.
- **Suggested ticket:** Tier 1, normal priority.

### 8. Boot and switch at 4x: store2 verdict work; boot is 1.2x slower than the pass-1 build (existing tickets)

- **MEASURED (`delta-report.md` R0, R3).** Same-time A/B on the same restored data: Heavy Bench reload at 1x, time to no-spinner 1,695 ms (this build) vs 1,413 ms (pass-1 build), long-task sum 724 vs 421 ms (n=6); at 4x 13.3-15.3 s vs 8.9-9.1 s (n=2). The A/B shows a small slowdown (about 20 % in time to interactive at 1x, long-task sum 1.72x), noisy; a profiled 4x pair came out equal (busy 17.7 vs 17.1 s), so it is INFERRED that no single new function explains it. Boot attribution: SHA-256 `block` via `unitDigest` 13 %, `crc32`, a UUID lookahead regex, `plainValue`. Character switch at 4x: `findScrollRoot` (`nearViewport.svelte.ts`) 2.1 s and the store2 string scan (`scan.ts`) 2.1 s of 23.7 s busy; chat switch at 4x: store2 `attemptRun` 18.6 %, `plainValue` 11.4 %, the UUID regex 10.4 %, SHA-256 7 %.
- **Existing tickets.** #1619 (boot design and sizing; already names pass-1 F9 `findScrollRoot`) and #1928 (measure `unitDigest`). Not filed as a new issue (maintainer ruling, MC-11240): the A/B and the switch-time share were added as comments on #1619 and #1928.

### 9. Control send: the lorebook is deep-cloned on every send (#1963)

- **MEASURED (`delta-report.md` R1 control).** On a short character with 15 modules, `safeStructuredClone` (`src/ts/polyfill.ts`, rfdc `clone`) of the combined character, chat and module lorebook entries (`fullLore`; on the control character that is the 15 modules' entries) is 138 ms of the 345 ms `sendChatBody` at 1x (40 %), 170 ms at 4x (25 % of the profiled window).
- **Smallest fix (proposal).** Clone only the entries the scan mutates, or skip the clone for unchanged module lorebooks. **Verifying measurement:** R1 control split.
- **Suggested ticket:** Tier 1, low priority.

### 10. Library sort: tile remount plus a forced layout (C11, #1964; the survey's sort mechanism was wrong)

- **MEASURED (`new-report.md` N7, 505 characters).** Switching the library sort to name and back: 110 / 100 ms at 1x, **684 / 1,041 ms at 4x** with 283 / 410 ms long tasks. The sort itself is 1.2 %; the cost is the keyed remount of grid tiles and an effect in `src/lib/Others/CharacterWindow.svelte` that reads `scroller.scrollTop` after every grid change, forcing a synchronous layout (300-330 ms self at 4x).
- **Smallest fix (proposal).** Move the scroll read out of the post-change effect (or read it before the DOM write); keep tiles keyed by stable id. **Verifying measurement:** N7 sort at 4x.
- **Suggested ticket:** Tier 1, low priority.

## Note 9 (MEASURED, n=1 unless stated)

- **Setup.** One Note 9 (SM-N960N, Android 10, Android System WebView 156.0.8078.47, viewport 411×773 CSS px), Wi-Fi off at start, before import and at end; battery 31.8-34.0 °C during the timed rows (29.3 °C before install). Debug APK of `ca78ab809` built with `VITE_RISU_MEASURE=1` (SHA-256 73D7061D…A77A, read back from the device); a debug build runs native Rust slower than release, while the PC rows used a production `dist`. The rows are main-thread JS bound. Fixture `wide-n9.bin` (200,036,378 B, SHA-256 a79a1608…882f): `wide.bin` with only the model and memory endpoints pointed at a local mock and plain fetch off. Imported through the app's own restore in 288.8 s. All input over CDP. Memory is `dumpsys meminfo` total PSS (KiB, shown in GiB); the PC figures are renderer private bytes, so the two are not like for like. Rows, raw data and deviations are in `p2\n9\run1\n9-result.md`. No phone profiles were taken, so the phone numbers show that each symptom reproduces at the same order of magnitude; they neither confirm nor change the PC attribution.
- **Ratio to the 4x throttle.** About 0.04-2.3x of the PC 4x numbers (most rows 0.2-0.8x). Bare Img's first open is the largest overshoot (2.3x); its second open (1.2x), the new-chat long-task sum on rep 2 (20.6 s against 5.9-9.7 s) and scroll fps (37 against 41-45) are also past the 4x numbers. Treat 4x as the order of magnitude, not as a phone model.

| Item | Row on the phone | Note 9 | PC 1x / 4x |
|---|---|---|---|
| 1 | Open the Additional Assets table, Asset Bench, preview off | **44.9 s** to the end of the last long task (longest single task 37.2 s); 769,792 nodes; JS heap after GC 223 → 571 MB; WebView renderer PSS 0.65 → **2.07 GiB**, 2.33 GiB after typing; no renderer death | 12.6 s / 55.9 s |
| 1 | Typing into an asset name (3 keys) | 0.72-0.75 s per key to the next frame | 0.42-0.45 s / 1.8-4.4 s |
| 3 | Character switch, first visit (sidebar rail; painted = newest row shows text) | Wide Chats A **4.3 s**, Wide Chats B **5.1 s**, a 20 × 30 character 0.72 s; second visits 1.6-2.0 s, 1.5 s and 0.35-0.48 s (n=2) | 2.6 / 21.0 s; 3.0 / 21.5 s; 0.27 / 1.5 s |
| 3 | Memory after the first visits | WebView renderer PSS 0.28 → 0.76-0.85 GiB; JS heap after GC 28 → 181-268 MB | — |
| 4 | Save pass per action (savepass meter on) | 0.8-2.8 s per pass (kind edit 1.9-2.8 s); editing one message: 2 passes of 2.25 and 2.49 s | 0.7-1.5 s / 4.2-4.6 s (edit) |
| 5 | New chat / delete chat, Wide Chats A | painted 1.03-1.10 s (n=2) / 1.16 s; then 5.0-20.6 s of long tasks in the next 30 s (save passes, INFERRED from the meter: 12 passes on rep 2) | 0.58 / 3.6 s; 0.60 / 2.5 s |
| 6 | Classic chat scroll, Bare Img, 500 messages (n=2) | DOM 1.4k → **88.9k** nodes; 37 fps, longest gap 351-368 ms | 1.4k → 83k nodes; 41-45 fps at 4x |
| 7 | Open the Bare Img chat (first / second) | **24.0 s** (104 long tasks, sum 11.0 s; about 13 s outside long tasks) / 1.8 s | 1.5 / 10.4 s; 0.31 / 1.5 s |
| 2, 9 | Send to request: control (n=3) / Wide Chats A (n=2) | 0.52-0.63 s / 4.4 and 12.0 s | control 0.15 / 0.65 s; Wide Chats A send wall 11-13.6 s / 98.9 s (n=1; the PC figure is the whole send, the phone figure is click to request) |

- **What the phone changes.** The phone rows do not contradict the order of items 1-2 on top; items 3 and 4 were smaller than at 4x and items 5 and 7 relatively larger. Re-ranking is left to the follow-ups' own measurements. Item 1 is the clearest phone problem: a 45 s freeze and a 2.1-2.3 GiB renderer with the preview off; the page target kept answering and no renderer death occurred, with no other app driven during the run. Item 7's first open was 2.3x slower than 4x; the cause on the phone is not profiled (item 6's row mounting in the same open is INFERRED). Item 3 is smaller on the phone than at 4x (0.2x for the wide characters, 0.48x for the 20 × 30 one) but still 4-5 s per first visit, with about 0.5 GiB more renderer memory.
- **Deviations.** The fixture's mock port could not be reversed under the device guard, so the send rows (P3) ran against a mock on another local port after an in-app edit of the endpoint URL. The URL was restored afterwards and no key field was read. Which chat of Wide Chats A the sends ran in was not verified; the two sends differ 2.7x. The first-visit groups ran in one page session, so each group's heap carries into the next. The phone was reset (`pm clear`) and released clean at the end.

## Sized small or ruled out (MEASURED unless marked)

- C6, the character asset layer at 20,000 tuples: Asset Bench chat open 0.16 s at 1x and 0.8-1.0 s at 4x; `resetAssetsCache` 40 ms.
- C8, settings writes: no long task at 1x except one of up to 74 ms in the preset typing cell; 126-171 ms at 4x, of which the dirty reader is 7-8 ms and the root save pass (`encodeScopedParts`) 105-113 ms.
- C12, library search typing at 505 characters: 16-40 ms per key, no long task.
- Chat switch inside one character with 200 chats: 106 ms at 1x, the same as a 20-chat character (no scale penalty from chat count at 1x; at 4x spaced 1,142 ms against 826 ms, max 6.4 s).
- Typing (pass-1 F8), lorebook panel (F3), idle verdict slots (F2), per-visit residency (F5): fixed; see the verdict table.
- Leaks: leaving a wide character allocates 560-680 MB but retains nothing after GC (heap 109.8 MB against about 100 MB baseline).
- Library-wide lists read as bounded (code reading, `survey2.md` "Ruled out"): avatar thumbs (LRU), the shell's chat list (windowed), character search index, module getters (memoized), story shelf, keyed caches.

## Not measured (stated so nobody assumes coverage)

- C7 (Studio asset list filter): no Studio entry appeared in the shell for Asset Bench; eligibility not traced. C10 (document-wide MutationObserver): the classic Home has no Ctrl+K and the shell search was not measured.
- Android native IO per action and release-build phone numbers (as in pass 1).
- "Close settings" step: 98 ms at 1x and 429 ms at 4x, unchanged from pass 1, not attributed (the probe dominated the profile).
- Restore duration: heavy3.bin 194-204 s (pass 1: 145 s, with different host load) and wide.bin 545 s (68 long tasks, 11.2 s sum, max 1.3 s). Large-library restore rows belong to #1831; not ranked here.
- Item 3's PC profile includes Node-server request signing (`createAuth`/`sign`, 303 ms at 1x), which a phone does not run.

## Method and files

Commands, scripts, profiles and heap snapshots are in `%TEMP%\risu-b715\1463\p2\` (`pc\`, `pcN\`, `fixture\`); `delta-report.md` and `new-report.md` give each row's command, n, median and range. Network: every run used the launcher's resolver rules and proxy belt; the proxy refusal logs show only Chrome's own background hosts and the app's first-run fetches (`openrouter.ai`, `raw.githubusercontent.com`); no request reached RisuAI, Realm, Discord, huggingface.co or api.openai.com. The new-candidate run did no explicit netlog preflight; its proxy refusal log was grouped by host afterwards by the session and again by the independent verification (only the proxy belt log was checked for that run).
