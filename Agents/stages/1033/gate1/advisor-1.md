VERDICT: AGREE WITH CHANGES - the thin-task direction and the up-front plan are right; restage the PRs, make the header listing Rust-driven, run one cheap device spike before the engine PR, and cut the Windows share lock and the unused path command from PR A.

# #1033 Slice 1 plan r1: senior-advisor challenge (advisor-1)

## Summary

- Trigger: standing use (expensive-to-reverse plan before implementation: new native write path, a permission, a picker change, critical contracts). Accepted.
- The split "page keeps the rules, Rust copies ranges from a full plan uploaded before the point of no return" is the right one. It is also the only shape that survives the page freeze, so do not weaken it.
- Blocking caveat 1: the stage order is not safe as written. PR B alone leaves an unclosed job after any reload (every later import is refused `busy` until the process dies), and PR D's own row P3 needs PR C's reattach although the plan calls C and D independent.
- Blocking caveat 2: three premises that decide the design are unmeasured: the chooser capture (n=0), the copy rate at the real file shape (Slice 0 used files about 85 times larger), and the page's pass-1 walk, which still reads the whole `.bin` through the page on the native route.
- Not blocking: the list/plan bridge work. It is small against the copy (estimate below).
- No maintainer decision MC-5480..5486 is contradicted here. Six items need the maintainer; they are listed apart from the plan corrections.

## Scope and evidence

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1033-slice1-plan` at `6e4ca5df1` (untracked: `Agents/mc/1033.md`, `Agents/stages/1033/`). Read-only. Nothing built or run except the greps and one `diff` named below.
- Read in full: `Agents/stages/1033/PLAN.md` (42,297 bytes), `Agents/mc/1033.md`, `%TEMP%\risu-1033\sizing.md`, `Agents/Findings-2026-11-30-rust-slice0-device-rows.md`, MC-326/327/328 (`Agents/Maintainer-Context.md:10627-10707`), MC-5410 (`:43077-43088`), `Agents/mc/1011-slice0.md`.
- Read in part: `Agents/Findings-2026-11-29-rust-migration-feasibility.md` (lines 1-60, 82-146), `%TEMP%\risu-1011\slice0-u-result.md` (lines 1-80).
- Source reopened by me (V below): `MainActivity.kt:290-350`, `PickerResultPolicy.kt` (whole), `backupRouter.ts:240-328`, `backupContainer.ts:50-106, 215-434`, `binAssetHeld.ts:1-70, 160-252`, `backuplocal.ts:2290-2429, 2486-2575`, `asset_batch.rs` (grep: `MAX_WORKERS`, `write_one`, `write_entries`), `durable_write.rs:226-240`, `capabilities/desktop.json` and `android.json` (grep), `.github/workflows/ci.yml` (grep), wry 0.57.1 `RustWebChromeClient.kt:400-445` and `WryActivity.kt` (grep), in the local cargo registry.
- NOT rechecked (the plan's own V labels stand unverified by me): the tauri ACL skip, plugin-dialog and plugin-fs scope lines, std Windows sources, `probe.rs`, `store2_gate.rs`, `keepAliveService.ts` beyond one grep, the Kotlin keep-alive files.
- Labels: V = read in source by me, E = estimate with the stated basis, I = inferred.

## MISSED INSIGHT

1. **The native route still pulls the whole `.bin` through the page once.** The plan keeps the page walk unchanged (PLAN.md:95). That walk reads the file in contiguous 4 MiB windows: a miss reads a new window at the current position (`backupContainer.ts:289-291`, V), and only a body larger than the window is skipped (`:302-304`, V). Its own comment says the slice count "follows the file size over the window" (`:52-54`). With a mean asset of about 89.5 KB (32 GiB over 383,742 assets, E), a window holds about 47 entries, so pass 1 reads essentially every byte: about 8,192 window reads for 32 GiB (E).
   - Consequence A: I1 (PLAN.md:203, "never cross the bridge") is true but narrower than MC-328 item 1 ("Asset bytes then never pass through the page", `Maintainer-Context.md:10693`). On the picked route these are WebView Blob reads, not invokes; on the opened route (S2) they are plugin-fs reads through `openDesktopImportSource` (`importSource.ts:269-278`, V), which do cross the bridge.
   - Consequence B: pass 1 runs before the point of no return and is page-driven, so it stops when the page freezes (hidden +60 to 79 s, feasibility findings :84). Its duration at 32 GiB on the Note 9 is UNMEASURED in every file I was given.
   - Consequence C: Rust then re-reads the same 383k headers at offsets the page uploads (PLAN.md:96). The work is done twice and the first copy of it is the slow one.
2. **MC-328 item 2 already says the thin task "lists headers"** (`Maintainer-Context.md:10694`). The plan's Rust side already parses the header, bounds it and knows the marker (PLAN.md:96, 110). A Rust-driven listing (start at offset 0, hop header to header, return offset, lengths and raw name bytes in pages) needs no more parser than the plan already ships, and it needs no `entries[]` upload.
3. **Slice 0's 121 MB/s says nothing about the real file shape.** Its fixture was 144 ranges of 1,100,021,776 bytes per loop, about 7.6 MB each (slice0 findings :9, V). The real library is about 85 times smaller per file (E), so per-file cost (temp create, `sync_all`, rename, header re-read, compare open) dominates. The plan copies on one thread (PLAN.md:108) while the path it replaces writes with 4 workers (`asset_batch.rs:39, 300, 428`, V) and 4 flights. The only real-shape figure on record is MC-328's "about 43 MiB/s", measured another way with raw output not retained (`Maintainer-Context.md:10705`).

## Findings (numbered, with the recommended change)

### F1. Mechanism: right split, keep the up-front plan
- The page freezes while hidden and the copy must need nothing from it after `native_import_copy` (feasibility findings :84-87; variant U: only the wake-lock arm ran without gaps, sizing.md:9). A streamed list-route-copy loop per page would stall at the first freeze. The full plan before the PONR (PLAN.md:104-105) is therefore load-bearing, not overhead.
- Change: none to the split. State in the plan that everything before the PONR (walk, decode, listing, plan upload) is foreground work and say what the card tells the person.

### F2. Listing protocol: make it Rust-driven; the bridge cost itself is small
- Bridge estimate (E): 383,742 entries in pages of 4096 is 94 list calls plus 94 plan calls. A list page is about 0.2 MB up and 0.45 MB down (names are 66 bytes and up, `backupContainer.ts:229`, base64); a plan page about 0.6 MB up. The two Android data points are 10 ms for a 16-byte round trip and a median 192 ms for 1 MiB (feasibility findings :16, :136). Linear between them gives about 0.1 to 0.2 s per call, so roughly 20 to 40 s in total. The copy of 32 GiB is at best 4.7 min at 121 MB/s and about 12.7 min at 43 MiB/s (E). So list plus plan is under about 10 % of the best case. It does not "double" anything that matters.
- The real double work is F-MISSED 1: page pass 1 plus the Rust header re-read.
- Change (plan correction, protocol shape only): `native_import_list` walks the headers itself from a cursor and returns offset, name length, data length and raw name bytes; it takes no entry list. In this slice the page keeps its own walk and compares Rust's listing to its index entry by entry. That is a stronger identity check than "size plus 8 samples plus header lengths" (PLAN.md:87-91) and costs less upload. A later step can then drop page pass 1 on the native route as a page-only change, with no Rust protocol change. Dropping it is not proposed for this slice (see Maintainer decisions M3).
- Change (cut): `native_import_plan` sends only ordinal, key and compare. Rust already holds offset and lengths per ordinal from the listing (PLAN.md:104 re-sends them).
- Keep: keys built on the page. It avoids a second implementation of `decodeEntryName` (BOM drop, lossy decode).

### F3. The plan cap is set against today's census, not a ceiling
- 500,000 entries (PLAN.md:104) is 1.3 times the 2026-10-13 census of 383,742 (`Maintainer-Context.md:10696`). Above it the import silently takes the JS route, for exactly the largest libraries.
- Change: bound the plan by measured memory (bytes), not by a count near the known library, and make an over-cap fallback visible in the import's phase log and to the person. If a count cap stays, what the person sees above it is a product choice (M5).

### F4. Copy rate at the real shape is unproven; do not freeze "one thread" as a contract
- Evidence: MISSED INSIGHT 3.
- Change: D3 (PLAN.md:336) must use a real-shape fixture (tens of thousands of entries near 90 KB plus a few large ones) and report milliseconds per file, not only MB/s on the vectors. Keep PR A sequential, but do not let tests pin "sequential in plan order" beyond what parity needs (the skip report is merged by ordinal on the page anyway). Decide workers from the number (branch in NEXT INVESTIGATION).
- Smaller point: read each entry's header with its first body piece in one positioned read; a separate header read per entry is 383k extra reads for nothing.

### F5. Kotlin chooser capture (MC-5480): sound in principle, under-specified, and silent when it breaks
- Verified path: wry 0.57.1 `showFilePicker` builds the intent with `fileChooserParams.createIntent()` and launches it through `activity.launchActivityForResult` (`RustWebChromeClient.kt:407, 419`, V); `WryActivity` registers that launcher with `registerForActivityResult(StartActivityForResult)` (`WryActivity.kt:124-125`, V). `MainActivity.onActivityResult` already overrides the delivery point and filters every result with `checkedActivityResult` before `super` (`MainActivity.kt:290-303`, V). So the hook point exists and an existing security rule already depends on it. The capture adds no new dependency on wry; it shares one.
- Wry drift: `RustWebChromeClient.kt` is byte-identical between wry 0.57.1 and 0.57.4 (`diff`, exit 0, V). But `Cargo.lock` is untracked: the main checkout resolves tauri 2.12.1 and wry 0.57.1, while the Slice 0 APK resolved tauri 2.12.7 and tauri-runtime-wry 2.12.5 (slice0 findings :11). Which wry an APK carries is decided at build time.
- Failure mode if wry changes the chooser path: nothing is captured, the page finds no URI, the JS route runs. Safe, but silent: K1 is a pure-policy JVM test (PLAN.md:270) and cannot see it. The largest imports would quietly return to the base64 route.
- Weakness in "the next result" (PLAN.md:43): the arm is bound to whatever result arrives next, not to this chooser. If `input.click()` opens no chooser (no user activation, a WebView refusal), the arm stays up and the next unrelated pick (a card import, a save dialog) is captured.
- Activity recreation and process death (I, from the code read): the page's `File` and input die with the WebView, so no import follows; the risk is only a stale captured URI in process state. A superseded WebView is retired after a recreation (`MainActivity.kt:305-344`, V), so the capture must not outlive its page.
- The 10 min expiry (PLAN.md:43) is a second silent fallback: a person who browses longer for a 32 GiB file loses the native route.
- Changes (plan corrections, direction only):
  1. Pair the arm with the outgoing chooser launch, not with the next result: the activity sees the intent and request code when the registry starts the chooser, and the capture takes only the result carrying that request code (I: androidx routes `StartActivityForResult` through the activity's own start call; confirm in the spike).
  2. The arm returns a one-time token; only that token takes the URI. A new page (`onWebViewCreate`) clears arm and capture, as `AppUpdateService.shared.newPage()` does today (`MainActivity.kt:317`).
  3. Accept a result whose single URI arrives as one clip item; wry itself prefers clip data when present (`RustWebChromeClient.kt:422-427`, V). "More than one item captures nothing" stays.
  4. Drop the wall-clock expiry; token, new page and the paired result already end the arm.
  5. Make the fallback loud in evidence, not in UI: a phase note "native source: none captured" and a standing release-check row (a hand pick showing the native route mark). The APK recipe records the resolved wry version.
- Opened-file route (S2) needs no capture. It is the cheapest first consumer of the engine (see F6).

### F6. Stage order: three defects, one restaging
- Defect 1 (V in the plan text): an open is refused `busy` while any job exists, "running or finished but unclosed", and the page never falls back (PLAN.md:92). The only code that closes a job after a reload is the boot reattach, which is PR C (PLAN.md:157-161, 187-189). So with PR B merged and C not, any reload or renderer loss mid-copy (`installRendererLossClient` exists for a reason, `MainActivity.kt:347-354`) blocks every later import until the process dies. The sweep flag's "boot read" (PLAN.md:165, assigned to PR B) also does not exist until C.
- Defect 2 (V in the plan text): "C and D are independent of each other" (PLAN.md:199), yet the reattach is gated on any Tauri app and lives in C (PLAN.md:157), and PR D's row P3 expects the card (PLAN.md:346). A desktop reload (F5, devtools) is likelier than an Android one.
- Defect 3: PR A is three things at once: a Rust engine nothing calls, eight commands registered for any main-frame script including `native_import_open_path` (PLAN.md:177), and a refactor of the live JS copy loop for every platform (PLAN.md:178). CI runs no cargo step (`ci.yml`: five jobs, zero `cargo` matches, V), so "green CI" covers only the TypeScript third. `cfg(unix)` code is compiled on no host the session uses, but Android is unix: a compile error there breaks the next APK build for every lane.
- Recommended order (each stage useful or cleanly revertible alone):
  - **A0 (TypeScript only, CI-covered):** the shared vectors, `nativeImportPlan.ts`, the inline loop calling it, T3 and T4. Useful alone (routing single-sourced and tested), revertible alone, and it proves parity inputs before any Rust.
  - **Spike (diagnostic branch, never merges):** see NEXT INVESTIGATION.
  - **A (Rust engine):** pure core over `RangeSource`, the file-backed source, the URI open, list, plan, copy, status, close. No path command. Evidence beyond host tests: a `cargo check` for the Android target (the host already did a crate proof in Slice 0, `Agents/mc/1011-slice0.md:13`).
  - **B (Android page wiring plus the platform-neutral reattach):** opened route first (S2), then the capture (S1), the sweep guard, and the boot read, busy entry, close-at-end and card. Moving the page-only reattach here removes defects 1 and 2.
  - **C (Android keep-alive only):** service stop rule, wake lock, JNI, manifest. Kotlin and manifest only; small and independently revertible.
  - **D (desktop, its own stage with its own Rust):** `open_path_source`, the scope check, the command, the dialog branch, `routePickedSource`, PC rows.
- If the card and its 7 locales are too much for B, the minimum that must move is the boot read, the busy entry, the sweep flag and close-at-end; the interim behaviour then needs the maintainer (M6).

### F7. Desktop arm: not cheap enough to ride in PR A
- It adds a second security surface (runtime-scope check, app-data exclusion, link and identity rules, PLAN.md:64-79) to the heaviest critical-contract review, months of dead reach for a path-opening command, and tests that only a Windows host runs. Nothing uses it until the last stage.
- The engine does not need it: tests can build the file-backed source from a temp file directly.
- Partial comfort for MC-5486: the unix open pattern (stat, open, dev/ino compare) already ran on a device in Slice 0's N5-path row (slice0 findings :18; sizing.md:53), and the Android-target `cargo check` compiles the `cfg(unix)` arm. Record both next to the accepted limitation; a WSL run of the unix tests would be cheap extra evidence if the host has it (not checked).
- Change: move the path arm, TW1-TW4, MW1-MW4 and the `open_path` handler into PR D.

### F8. Windows deny-write sharing is a product trade-off the plan made on its own
- PLAN.md:74 and :354 lock the person's `.bin` against writers, renames and deletes for the whole job ("That is intended"), and send the import to JS when any writer already holds the file. Android, macOS and Linux get no such lock. With an unclosed job (F6 defect 1) the file stays locked after the copy.
- It is not needed for identity: an open that does not follow links plus after-open checks on the handle pins the document, as on unix; content change is already caught by the header re-read, the size re-check every 256 entries and the short-read stop (PLAN.md:110, 121). The JS route has no lock either, so the lock is beyond parity.
- Change: cut it (S16, TW1, MW1, P2 go with it), or put it to the maintainer (M1). Either way it is not the designer's call (AGENTS.md, MC-091).

### F9. What is most likely to go wrong in the build
1. The capture premise fails or behaves differently per provider (F5). Mitigation: spike first; S2 as the fallback consumer.
2. The stuck `busy` job (F6 defect 1).
3. Real-shape copy rate disappoints against the 4-worker batch path (F4).
4. A `cfg(unix)` compile error reaches main unseen and breaks APK builds (F6 defect 3).
5. Pass 1 dominates the foreground time at 32 GiB, so the slice delivers less of #190 and MC-326 item 4 than expected (MISSED INSIGHT 1). The plan's risk list names the page tail (PLAN.md:357) but not this head.
6. MC-5481's re-pick is a full second pass: walk, listing, plan, then a byte compare that reads source and target in full for every asset. It is correct, but not quick; the card must not promise speed.
7. D7's record (MC-5415..5419) is still only in the lane A handoff (`Agents/Handoffs/laneA-2026-11-29.md:164-183`, main checkout, V), not in the repository. PR C must not merge before it is folded (the plan says so, PLAN.md:409).

## RECOMMENDED STRATEGY

1. Keep: thin task, page rules, full plan before the PONR, polled status, JS fallback, D5 without a journal, MC-5480..5486 as decided.
2. Restage as in F6: A0, spike, A, B (with reattach), C (keep-alive), D (desktop with its Rust).
3. Make the listing Rust-driven with a page cross-check (F2); trim the plan message; replace the count cap (F3).
4. Harden the capture as in F5 and add the release-check row.
5. Cut the Windows share lock unless the maintainer wants it (F8).
6. Add to every Rust-touching PR's evidence: host `cargo test` output and an Android-target `cargo check`.

## NEXT INVESTIGATION (decidable branches)

One diagnostic build on the Note 9, synthetic data, on a branch that never merges (the MC-5430 pattern; the Slice 0 probe at `91644f3bc` already opens a `content://` URI and copies ranges). It needs the maintainer's hand for the pick (MC-5413) and a ruling to reuse the pattern (M4). Three questions in one device session:

- **Q-A, capture.** Arm, hand pick in Load Backup, give the captured URI to the probe's URI start. Record the result intent's shape (data or clip item), whether the request-code pairing sees the chooser launch, whether the Rust open and a 4 KiB read match the page `File`, and whether the open still works after `location.reload()`. Repeat for the Downloads provider and for internal storage (MC-328 item 3 puts the large `.bin` there).
  - Open succeeds and bytes match on both providers: build the capture as hardened in F5.
  - Fails on any: PR B ships the opened route only (S2), and MC-5480 goes back to the maintainer (native picker, or opened route only).
- **Q-B, real-shape rate.** A fixture of about 4,000 ranges near 90 KB (the probe's range cap is 4096, sizing.md:55), sync per file. Record milliseconds per file, screen on.
  - At or above about 3 times the page route's rate on the same fixture: keep one thread.
  - Below: add case-routed workers to the engine before PR B's device rows (the grouping rule exists, `asset_batch.rs:291`), and re-measure.
- **Q-C, pass-1 cost.** Run today's JS import of the 1.6 GB synthetic fixture and read the phase marks (`walked, N entries`, `backuplocal.ts:2324`): walk seconds for the picked route and for the opened route. Scale linearly to 32 GiB (E).
  - Walk under about 10 % of the projected native-route wall time on both routes: keep the page walk; the Rust-driven listing stays a cross-check.
  - Above: schedule the removal of page pass 1 on the native route as the next stage after B (a page-only change under F2), and ask M3.

No PC measurement substitutes for these: PC numbers are best-case hardware and the three questions are about Android I/O and the WebView.

## Maintainer decisions (not plan corrections)

- **M1 (product).** Windows deny-write, deny-delete lock on the picked `.bin` during a desktop import (PLAN.md:74, 354). Recommendation: no lock; same checks as the other OSes.
- **M2 (scope, MC-091 amendment).** MC-5485's consequence is not in its text: desktop Load Backup moves from the web chooser to the OS dialog, and the desktop `.rtb` restore and the JS fallback read through plugin-fs instead of a WebView `File` (PLAN.md:63, 353), unmeasured until P4. Confirm, and record the causal link.
- **M3 (scope, reading of MC-328 items 1 and 2).** After this slice the page still reads the whole `.bin` once in pass 1. Accept that for Slice 1 with pass-1 removal as a follow-up decided by Q-C, or widen the slice. If removed later, the page's marker and truncation rules would run over headers read natively; the rules stay in page code.
- **M4 (device, scope).** A diagnostic build on the Note 9 before PR A, never merged, with one hand pick.
- **M5 (product, only if a count cap stays).** What the person sees when a library is over the cap and the import takes the slow route.
- **M6 (product, only if the card stays in PR C).** PR B's interim reload behaviour: the copy finishes unseen and imports are refused until it ends.

## Plan corrections (no maintainer decision needed)

1. Restage per F6; fix PLAN.md:199 (C and D are not independent as written; D's P3 needs the reattach).
2. Boot read, busy entry, sweep flag and close-at-end belong with the first PR that can start a job.
3. `native_import_list` Rust-driven from a cursor; page compares to its index; `native_import_plan` carries ordinal, key, compare only.
4. Replace the 500,000-entry cap with a memory bound; log an over-cap fallback.
5. Capture: pair with the chooser launch, token, clear on new page, single clip item accepted, no wall-clock expiry, phase note and release-check row.
6. Move the path arm and its command, tests and mutants to PR D.
7. D3 on a real-shape fixture with milliseconds per file; do not pin sequential order in tests beyond parity.
8. Evidence rule for Rust PRs: host test output plus an Android-target `cargo check`; record the Slice 0 N5-path run and that check beside the MC-5486 limitation.
9. Risk list: add pass 1 as page-bound foreground work, and the cost of the MC-5481 re-pick.
10. I1's wording: say "never cross the invoke bridge during the copy", and name pass 1 as the remaining page read.

## DO NOT

- Do not merge a PR that can start a native job without the code that closes one after a reload: an unclosed job refuses every later import (PLAN.md:92).
- Do not register `native_import_open_path` before its caller exists: it is unused reach for any main-frame script, and its tests run on one host only.
- Do not quote 121 MB/s as the expected rate for the real library: the fixture's files were about 85 times larger than the library's mean.
- Do not bind the capture to "the next activity result": a chooser that never opened leaves the arm to catch an unrelated pick.
- Do not let a count cap near today's census choose the route: the largest library is the one the native route exists for.
- Do not drop page pass 1 in this slice: it is unmeasured and it moves where the refusal rules get their input; cross-check now, decide after Q-C.
- Do not accept PR A on green CI: CI compiles no Rust.
- Do not reopen MC-5480..5486 in Gate 1: they are decided; only M1 to M6 are new.

## UNCERTAINTY

- Every number marked E is arithmetic on two or three recorded data points (n=1 device rows, one phone, mostly USB-attached). The bridge estimate assumes linear cost between 16 bytes and 1 MiB.
- The mean asset size assumes the 32 GiB `.bin` is almost all assets.
- The WebView Blob read rate for a picked content document, and the plugin-fs read rate on Android, are not in the evidence I read. Q-C exists because of that.
- That androidx routes the chooser launch through an overridable activity start call is inferred from wry's use of `registerForActivityResult`; the androidx source was not opened. Q-A checks it.
- That a URI grant from the web chooser covers a later native open is inferred; Slice 0 proved it only for the dialog plugin's picker and the Downloads provider (slice0 findings :19).
- Which wry version an APK build resolves is unknown; only 0.57.1 against 0.57.4 was compared.
- I did not verify the plan's desktop premises (P11, P12) or the ACL skip (P6). F7 and F8 argue from the plan's own text and would stand either way.

## Correction, 2026-12-01 (records PR; the report above is left as written)

Lines 72 and 157 say CI runs no cargo step and compiles no Rust. That holds for `ci.yml` (no `cargo` match) but not for the repository: `.github/workflows/rust-check.yml` runs `cargo check --all-targets`, `cargo test --lib` and the avatar allocation test on Linux when `src-tauri/**` changes (pull requests, pushes to main, weekly). It is not a required check and does not build the Android target, so the advice stands for Android-only code: a green PR does not prove it compiles; run `cargo check --target aarch64-linux-android` locally.
