STATUS: GRILL LIST COMPLETE (observations only; no design decided)

# Grilling list: #1145 plan r1 (native source for picked asset saves)

Sources read: PLAN-r1.md, sizing.md, Agents/Decision-Index.md (grep), Maintainer-Context.md entries MC-754, MC-755, MC-3052, MC-5419, MC-5480..5488, MC-6300, MC-6340, MC-1501, and Agents/mc/records-1202.md (MC-6440..6444); `src/lang/en.ts:5011` read. No repository write. Applies: DIRECT = the ruling covers this case as worded; ANALOGY = same shape, different feature, needs one maintainer line.

## A. The plan's own D1-D9

| # | Plan says | Verdict | Settled by |
|---|---|---|---|
| D1 failure before finish -> silent JS route | Agree. Refine: a failure AFTER bytes began moving (sourceRead/changed) also goes JS route, which then re-reads the whole file (cost doubles; user sees only a slower save). Option to add: "silent unless the JS route also fails". | ANALOGY: MC-5480 (page keeps its File; Rust checks identity; JS route on any mismatch) covers capture/identity mismatch only. "Over-bound fallback shows nothing new" is cited in sizing as 1033's call but I found no MC id text for it. |
| D2 multi-file picks: native only single pick | Agree, but the user-visible consequence is large: AssetInput, ModuleMenu, CharConfigPanel assets and Studio assets are all multi-select, so the usual "add several videos" case gets NO speedup; only a one-file pick does. State this in the question. Option to add: "build multi-URI capture first" is the real alternative, not a nice-to-have. | Not settled. MC-5480 captured one URI only; no ruling on N. |
| D3 reload/kill mid-copy: save lost silently | DISAGREE-ish: refine. The same repo already ruled the opposite shape for the same event class on the import side. Options: silent (plan), or a re-pick card. For a picked asset the user never sees a "saving" card today, so after a reload the asset simply is not in the character; silent loss of a file the user believes was added. | ANALOGY ONLY: MC-5481 (reload during native copy: card asks to pick the same file again). MC-5482 (no persisted progress record) applies directly: a card cannot rely on persisted state. So the recommended option must be non-persisted; the page that reloads has no memory of the pick. The plan's "silent" is consistent with MC-5482 but contradicts MC-5481's intent; maintainer should say so explicitly. |
| D4 screen off: no wake lock | Agree for foreground sizes, but the plan's own go/no-go is 256 MiB (about 2-5 s native). Refine: ask only if M1/M2 show copies over about 20 s (slow provider/cloud-backed file). Note that today's JS route freezes when hidden (about 7 MiB/s, page frozen after about 60 s per sizing), so native screen-off is no worse. | ANALOGY: MC-5419/MC-5483/MC-6300 (wake lock held only while a native IMPORT copy runs; permission already added). Not extended to assets by any ruling. MC-1501 (no wake lock) still the default elsewhere. |
| D5 disk full: map to existing message | PROBLEM: the existing text (`en.ts:5011`, MC-754) says "your browser storage is full". On the Android app the storage is app data, not a browser. The plan says "no new text", but the wording is wrong for this user. Options: reuse as is (plan), or new Tauri-specific text (8 locales, translator, MC-058). Also today's Tauri JS route shows raw text/unhandled rejection; mapping on native only makes the same file's failure message differ by route. | MC-754 approves the BROWSER wording; ANALOGY at best. MC-3052 (storage-full toast cadence) is a different surface. No ruling for the Tauri app. |
| D6 importers out of scope | Agree. | MC-6340 reopen clause (ii) names "native importer" most directly; but that clause only reopens #1132 (hash); it does not schedule importers. Not settled for importers. |
| D7 no desktop arm | Agree. Desktop already writes raw 4 MiB bodies (sizing section 3). One user-visible fact: desktop and Android then differ in route, so a desktop-saved asset and an Android-saved asset get the same key (I1), no visible difference. | MC-5485/5486 chose a desktop native path for IMPORT; analogy only, and the gain differs (no base64 on desktop). |
| D8 basis: MC-6442 + MC-6340 (ii) by analogy | Agree it should be asked once. Note plan's gap is real: MC-6442 text is "ticket for option D (Rust copies and hashes the picked file) is filed as #1145 and is not staged until the chunk-size slice has landed" (records-1202.md). The "not staged until chunk-size slice landed" condition: the plan's D9 baseline depends on it; the plan does not say whether the chunk-size slice (MC-6443, #1171 8 MiB) has landed, and sizing refutes that it reaches this path (BLOB_PIECE_BYTES stays 4 MiB). Maintainer should confirm that "chunk-size slice landed" is met. | MC-6442 DIRECT (names the Rust hash and copy), staging condition needs confirming; MC-6340 ANALOGY. |
| D9 go/no-go: native <= half of same-run page time | Agree on the rule; refine the denominator: the baseline must be the post-#1174 page route if #1174 lands first (plan already says so). Add: the rule is about the Documents provider only; if a media provider (Photos) is slower than JS the plan has no stated rule (see C4). | New product trade-off; not settled. MC-6340's 25 % wall-time and MC-6441 "3x" rules are precedents for numeric go rules, ANALOGY. |

## B. Ambiguities the plan lists as answered or leaves silent

B1. Duplicate pick (same bytes already stored). Plan: finish discards temp, answers kept; user sees the normal add. Ambiguity: wasted full copy for a duplicate (256 MiB copied then discarded). Silent. Recommend: accept (same as JS route, which also hashes whole file first); no new UI. DIRECT-ish: the JS route's keep-existing rule (globalApi.svelte.ts dedupe, sizing section 2); no MC ruling needed.

B2. Second pick or second save while a copy runs. Plan: second open answers busy -> JS route. Ambiguity: user adds two videos back to back (two picks, two saves): second silently takes the slow route, and the user cannot tell why one was slow. Recommend: accept silent fallback. Related: AssetInput/ModuleMenu hold `beginBusy`, so concurrent saves are mostly prevented already (sizing section 1). Not settled.

B3. Cancel during copy. Plan: none exists today; none added. Recommend: agree. DIRECT by analogy to MC-5484 (cancel stays refused after point of no return). Note: the picker cancel (before pick) is unchanged and untouched.

B4. Oversize (over 1 GiB / pickedAssetLimit). Plan: page pre-check unchanged; Rust answers overBound if fstat size > 1 GiB. Ambiguity: a provider whose fstat differs from `File.size` (media providers) is refused by size mismatch and silently goes JS, which then refuses it with the standard oversize notice or reads it. Recommend: JS route owns all user-visible oversize text. DIRECT: MC-755 (refuse oversize before reading; mixed pick saves the rest), MC-538 wording.

B5. Unreadable or revoked source (permission lost between pick and lazy take, provider offline). Plan: take/open fail -> silent JS route; if the JS route's `File` read also fails, the user gets today's raw rejection (sizing section 6: text not traced, UNKNOWN). Recommend: keep; but note the user sees NO message in the common failure and an unexplained error in the rare one. ANALOGY: MC-5480.

B6. Unsupported provider (cloud/Photos/non-seekable/sizeless). Plan: silent JS route (UNKNOWN how often). Ambiguity: the speedup is invisible to the user for exactly the files most likely to be large video from the gallery. Recommend: accept, record which providers fall back in DB-1. Not an MC question; but it is the main thing that decides D9.

B7. File changed during copy. Plan: Rust detects (short read, EOF probe, fstat, windows) -> JS route -> Chromium refuses a changed File as today. Recommend: agree. DIRECT by analogy: MC-5487 (changed mid-import caught by identity/header/size checks).

B8. Capture timeout (take answers null after 2 s bound). Plan: JS route. Ambiguity: a 2 s wait is added to every opted-in save before falling back (note the lazy take pays it at save time, not pick time). Recommend: keep bound; note worst case adds 2 s. MC-5480 (bound inherited).

B9. Stale token / pick after a later pick re-armed. Plan: take answers null -> JS route. Recommend: agree; user sees nothing. No MC.

B10. Storage full mid-copy leaves partial temp. Plan: temp removed, AssetStorageFullError. User sees a message naming a "browser" (see D5) and, on a partial multi-file pick, earlier files already saved (MC-755 "a mixed pick saves the rest" precedent applies to oversize only, not to failure). Recommend: state the multi-file partial-success outcome explicitly. Not settled.

B11. Concurrent `.bin` restore. Plan: separate slot; an asset save during a restore runs like today (concurrent). User-visible: both compete for disk/IO, copy slows, and a restore's wake-lock/keep-alive card stays tied to the import slot only. Recommend: agree. Not settled by an MC; JS route is already concurrent today.

B12. Keep-alive/progress card for a long native asset copy. Plan: none; the page shows today's busy state only (`beginBusy`), and CharConfigPanel site 5 holds none. Ambiguity: the native copy gives no progress and, on 256 MiB at a slow provider, no signal. Recommend: none new (seconds-long). MC-5483 is import-only.

B13. Reload after finish but before the DB write. Plan: unreferenced asset later swept; same as JS route. Recommend: agree; no user text. No MC needed (MC-350 governs persisted format, none changed).

B14. Desktop and web. Plan: unchanged. Web has no storage (AGENTS.md); no ambiguity. Desktop: see D7.

B15. Importers (character cards, modules, zip). Plan: out of scope, JS route. User-visible: a large video inside a .charx/.module imports at the old speed while the same video picked directly is fast. Recommend: say so in the PR body; D6 covers the choice.

B16. Telemetry/console only: "console note of the reason only" for every silent fallback. Recommend: agree; no user text. Not a product ambiguity beyond D1.

## C. Further ambiguities not in the plan

C1. What the user sees while the first save does a native step that the JS route would show as "adding" (busy chip) for both. Silent; recommend same busy state as today, no new label.

C2. One-file pick inside a multi-select chooser (the common single add in AssetInput). Plan: associate only when exactly one file picked; device row DB-1 unverified. If Android returns `ClipData` with one item but no `data`, capture still yields it (Kotlin takes `dataUri ?: single-item clip`). Ambiguity is device-only; no product choice.

C3. Same file picked twice in one multi pick (duplicates in the multi list). Not a native issue (multi-file -> JS).

C4. Provider slower than JS route (media provider whose read rate is below about 7 MiB/s or hangs). Plan: no stop rule; the native copy runs to completion because there is no mid-copy fallback. User sees a stalled add with no cancel (B3). Recommend: ask whether a slow-provider timeout is wanted (new product trade-off) or accept. Not settled.

C5. Result messaging for the 8 non-AssetInput callers when native route is partial (e.g., ModuleMenu adds 3 assets, first native, rest JS). Silent mixed route; no visible difference. Fine.

## D. Which items need the maintainer vs. are already settled

Settled DIRECTLY (cite in plan, no question): oversize pre-check and mixed-pick (MC-755, MC-538); cancel after point of no return (MC-5484); no persisted progress record (MC-5482); page keeps its File and JS route on any mismatch/refusal (MC-5480); no stored-format change (MC-175/MC-350); changed-mid-copy caught by identity/size checks (MC-5487, by analogy of mechanism).

Settled by ANALOGY only (ask one line each): D1 (MC-5480), D3 (MC-5481 reload card vs MC-5482), D4 (MC-5419/5483/6300), D7 (MC-5485/5486), D8 (MC-6442 staging condition + MC-6340 (ii)).

NOT settled, need the maintainer: D2 (multi-select coverage consequence), D5 (wording says "browser"), D9 and the C4 slow-provider rule, B10 (partial multi-file outcome on failure), D6 only as a PR-body statement.

## Notes on plan accuracy found while listing
- Plan says the storage-full text is "an existing key; no locale work". The key exists in 8 locales but its English text names the "browser" (MC-754 approved it for browser storage). Whether it is acceptable for the Android app is a product question, not locale work.
- Plan cites "MC-5480 analog; D1" for silent fallback: MC-5480 settles URI capture and identity mismatch only. I found no MC text for "over-bound fallback shows nothing new" that sizing attributes to 1033; treat as UNVERIFIED.
- MC-6442's "not staged until the chunk-size slice has landed" condition is not discussed in the plan.

Artifacts: this file only.
