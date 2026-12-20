# #2396 sizing: options E (resume cursor) and F (native-owned restore loop) against D (audible page)

Refs #2396, #2111. Docs-only investigation (Tier 2 prep). No application code changed and no device touched in this session. Base `origin/main` `4a931b5f6`. The maintainer (2026-12-20) does not like D (the audible page, `Findings-2026-12-20-2396-p6-audible-page.md`) because other apps' audio stopping during a restore would read as a bug, and asked for the alternatives to be explored. Raw traces (native investigator dispatches `nativerestore-js`, `nativerestore-native`, source-only, nothing executed): [TRACE-nr-js.md](TRACE-nr-js.md), [TRACE-nr-native.md](TRACE-nr-native.md). Earlier inputs: [SIZING.md](SIZING.md) (options A..G), [TRACE-js.md](TRACE-js.md), [TRACE-native.md](TRACE-native.md), `Findings-2026-12-20-2396-restore-background-probes.md` (P1..P5), `Findings-2026-12-20-2396-p6-audible-page.md`, `Findings-2026-12-18-2111-e3-400k-fold7.md`, `Agents/stages/2111/PLAN.md` section 3 (its option C is today's F). Labels: SOURCE-READ (a trace, file:line there), MEASURED (a cited findings file), INFERRED, UNMEASURED. Nothing here is a decision; section 9 lists the questions.

## 0. Result in seven lines

1. **E does not address the stop.** The stall is a hidden-page freeze, not a kill. A freeze already resumes by itself on return with nothing lost (MEASURED, P1/P2, Fold 7). A resume cursor only pays off after a process kill, and on Android nothing can be re-offered after a kill because the picked file is a `File`/Blob that cannot be persisted (INFERRED from TRACE-nr-js section 3). Hidden speed under E is exactly today's: about 22 MiB/s for about 70 s, then 0.
2. **"Resume" mostly exists already.** Rerunning a restore skips assets already written (hash-named, equal size, no byte re-read: SOURCE-READ `rtbAssetPlan.ts:148-153`). The cost of a rerun is re-verify, one directory listing and the plan loop, not re-copying (UNMEASURED at 450k). So E collapses to UX (re-offer, a cheaper rerun), not a new durable cursor.
3. **F is the only option here that takes the long phase out of the page.** The asset copy (C1, the hours-long part) can be a native job reading the `.rtb` through a content-URI fd, as the native `.bin` import already does (SOURCE-READ). Plan, verification, clears and the commit stay in the page (`rtbRestoreInstall.ts`; the store2 commit key is gated to the page generation, `store2_gate.rs`).
4. **F is Tier 2, critical contract, four to five stages**, roughly 1,500 to 2,500 new Rust lines with tests plus JNI, Kotlin and page plumbing. Sealed (encrypted) `.rtb` and deflated entries are the open cost: Argon2id has no Rust crate in the tree, inflate has none direct (SOURCE-READ). The first F stage can leave both in the page (stored plain entries native, the rest through the existing JS loop) at the price of a second code path.
5. **F needs the wake lock for the screen-off arm** (MEASURED slice-0 run 13: suspended time 313,699 ms with no lock, 381,207 ms foreground-service only, 0 with service plus lock; native import D1: lock held every sample, on an export run), which means amending MC-5419/MC-1501 for a restore job. The Home arm does not need it.
6. **Hidden speed under F is UNMEASURED for an `.rtb`-shaped workload** (hundreds of thousands of small files). Best precedent: native export 6.04 GB in about 65 s (about 93 MB/s, screen on) against about 14 to 16 MB/s for the JS route on the same Note 9 (`Findings-2026-12-05-1131-note9-batch.md`); the wake-lock row D1 (screen off, lock held every sample) was measured on a native **export**, so the same behaviour for an import or restore job is INFERRED. My expectation, labelled INFERRED: at or above the in-front page speed (about 50 MiB/s), since no renderer is in the loop. One cheap scratch row (F0) can check it before any repo code.
7. **Recommendation (not a decision):** hold E (not worth building). If D's side effect is unacceptable, F is the way; stage it after F0, as a native copy loop with page supervision and a JS fallback. B+G (already merged, #2401) stays.

## 1. What runs in the page and what in native today

Phase table from TRACE-nr-js section 1 (SOURCE-READ). "Page" = JS in the WebView.

| Phase | Where | Persisted effect |
|---|---|---|
| E0 `beginBusy('backupLoad')`: busy token, keep-alive service (via page mirror), screen hold | page, memory | none |
| P prepare: refusals, `saveFirst`, `acquireRestoreHold` (in-memory `dbWriteLock`), `readCommit` | page + native reads | saveFirst writes; hold is memory only. A persisted marker (`openHeldBulk`) exists on the **Node** server only |
| V verify: open source, sealed password prompt, Argon2id (hash-wasm worker), `verifyRtb` reads directory and unit blocks, builds the store2 plan | page (blocks inflate in a Worker, on the main thread when hidden) | none |
| P.2 `planAssets`: `list_assets_sized` native directory walk, Map in JS; hash-named equal size = present (skip, size only); literal equal size = mode 1 (CRC compare at copy time) | page + native listing | none |
| **C1 `copyAssets`** (the long phase): per entry the page reads the slice (Blob `slice().arrayBuffer()`), inflates (fflate) and CRCs on the main thread, builds batches (8 MiB or 256 entries, 4 in flight), invokes `put_assets_batch_b64` | **page loop**, native writes (`asset_batch.rs`, temp+sync+rename, up to 4 threads, stateless per call) | assets under `assets/` |
| C2 `copyInlays` | page, per inlay under `withInlayLock` | inlay store writes |
| I0 `rereadUnits`: second read pass over all store2 blocks | page | none |
| I1..I3 re-read base, guard, `planRestore`, then clears (approvals, schedules, grants), stage connection keys | page + native writes | persisted side effects before the commit |
| **I4 commit**: unit uploads, then the commit-key flip | page (generation-gated native write) | the DB write, the only commit point |
| F finish: side stores, hold release, reload | page | side stores |

Rust keeps no restore job state. The only restore-shaped Rust job is the native `.rtb` **export** (`rtb_native.rs`) and the native `.bin` **import** (`native_import.rs`, assets only).

## 2. What the hidden page was doing when writes stopped

SOURCE-READ facts (TRACE-nr-js section 2): the copy has **no visibility handler**; the yield budget (50 ms, `yieldToEventLoop`: `scheduler.yield` or MessageChannel or `setTimeout(0)`) supports a `skip` hook (`saveYield.ts`) that the restore does not pass; slice reads are `Blob.slice().arrayBuffer()` (browser-process IPC), the write is an `invoke('put_assets_batch_b64')` whose reply is a JSON **array**; on Android hidden the staged binary path is off and the b64 path is used; the repo's own comment (`tauriByteTransport.ts` near 1252) says a frozen page still receives replies Tauri delivers by evaluated script (strings and errors) but not a JSON array reply or a Raw reply of 1 KiB or more, which go through a fetch a frozen page never answers.

INFERRED (none confirmed by a run): the loop is a chain of awaits, each of which needs a page task to run. Hypotheses that fit "about 22 MiB/s for about 70 s, then 0, CDP still answers, an audible page keeps going":

- **H1 reply path:** the b64 put reply is a JSON array, off the repo's own hidden-page-safe list; the write path has no text-reply variant (the read path has `read_range_text`). Not checked against Tauri 2.12.1 crate source.
- **H2 renderer throttle:** Chromium hidden-page behaviour (not the OS priority: P5 measured the renderer at FGS priority, never below the app).
- **H3 Blob source IPC:** the `Blob` read goes to the browser process while hidden; an audible page keeps both alive.

H1 matters for this packet: if a text-reply put variant fixes hidden-page writes, the stall may need neither E, F nor D. It is a scratch-build experiment, listed as probe F-P1 in section 7. It is also the cheapest thing to try first, and it changes how much F is worth.

## 3. Option E: resume cursor / suspend-tolerant restore

### 3.1 What exists

- Idempotent by plan (SOURCE-READ): a rerun lists existing assets, counts hash-named equal-size ones present and copies only the rest. Writes are temp+rename, so a file is whole or absent. Mode-1 literal names get a CRC compare at copy time (`targetHolds`, reads that file only).
- A rerun costs: the verify read pass over the units region, `list_assets_sized` (a JSON array of 450k name/size pairs into a JS Map, UNMEASURED, INFERRED tens of MiB), the `planAssets` loop. It does not re-read copied assets.
- Memory only: `CopyState` counts, the verified plan, the page-written asset set (protects assets from the sweep), unit frames from `rereadUnits`, the held `dbWriteLock`. Orphan assets from a killed run survive the sweep for 24 h (`SWEEP_MIN_AGE_MS`), so re-picking within a day finds them present.
- On Tauri/Android there is **no marker** and no resume state; after a kill the app restarts on the old profile with orphan assets; nothing re-offers the file (`rtbBootRestore.ts` is the first-life/recovery shell, no resume).

### 3.2 What a cursor would need

| Item | Needed |
|---|---|
| Identity of source and target | file identity (name, size, lastModified, manifest createdAt/seq, central-directory hash) **and** the target base (commit-key seq); either changing makes the cursor stale |
| What a cursor holds | an index into `plan.assets.copy` or a byte offset; valid only up to I0. After I0 everything depends on C1/C2 being complete, so there is no cursor for the clears or the commit |
| Persistence | a new durable record in the page-written store. The picked source is a Blob: not persistable. A re-offer needs a persisted content URI with a persistable grant (UNMEASURED) or a re-pick |
| Idempotent plan | already true (above); the cursor saves only the listing and plan cost, not copy work |
| Commit order | cursor must never advance the commit; it cannot sit after I0 |
| Dirty tracking / DB write | none in the copy; the single commit flips the key; no change needed |
| MC-350 | once an MVP is installed, a later build must read the record in place and keep what it cannot read; MC-011 means no recovery design for older corrupt fork state before that |
| Cancel/crash semantics | Cancel is locked from copy start. A resumable Cancel (stop between batches via `pipeline.drain`, skip clears and commit, release hold, keep copied assets) is what `stop(..., withCopiedKept)` already does for failure paths; Android has no marker to clean |

### 3.3 Verdict on E

- E's value is after a **kill** (swipe from recents stops the service via `stopWithTask`; low-memory kill), which is not the reported failure. P7 (kill/rerun cost) is unrun.
- E changes nothing about hidden speed or the stop: the page still freezes about 70 s after hide. A variant E' (cooperative pause: on hide the page drains the pipeline and says "paused", on show it continues) is a Tier 1 guard and adds nothing to speed; it is G with a cleaner internal state. It needs no durable state.
- A true E (persisted cursor plus re-offer) is **Tier 2, critical contract** (persisted read/write, durability order): `opus-reviewer`, advisor challenge, 3 to 4 stages, and its main benefit is skipping a listing plus a verify pass. I do not recommend building it. Measure P7 first if the maintainer wants to know the rerun cost at 450k.

## 4. Option F: native-owned restore loop

### 4.1 Boundary (what native could own)

Native owns **C1 only**: read each planned entry range from the `.rtb` through an fd, verify CRC-32, write through the existing durable writer. The page keeps verify, plan, confirm, clears, I0..I4, finish (the commit key is generation-gated and decisive writes must stay page-owned, `store2_gate.rs`; the Rust export precedent also keeps metadata page-built). The page hands the native job a copy list (entry offset, stored/compressed size, uncompressed size, method, CRC, target key) built by the existing `planAssets`, polls status, and runs I0 onward when the job ends.

What it reuses (SOURCE-READ, TRACE-nr-native Q1, Q3):

| Piece | Source |
|---|---|
| Content-URI fd and `RangeSource::read_at` | `native_import_open_uri` chain, `FileSource` pread (`native_import.rs`) |
| Job slot, state machine, progress atomics, polled status, panic to Failed | `native_import.rs` pattern (prod about 1,630 lines; the file is now 4,233 lines with tests) |
| Durable batched writer, key and traversal guard | `asset_batch.rs` `prepare_put`, `write_one_streamed`, `DirState` (already `pub(crate)` and imported by native_import) |
| Wake lock and foreground-service chain | `NativeImportKeepAlive` 15 s poll with a third `nativeJobBytes` term |
| AES-256-GCM, CRC-32, ZIP64 constants | `rtb_native.rs` (export only: no reader), `ring`, `crc32fast` |
| Test shapes | `native_import.rs` t6..tb10, `asset_batch.rs` fault-injecting `FileOps`, `NativeImportKeepAliveTest.kt`, `nativeImportFake.ts` |

### 4.2 What does not exist and is the real cost

| Gap | Size and risk |
|---|---|
| **`.rtb` reader in Rust**: ZIP64 local-header read for each planned entry (central directory stays with the page, which hands offsets) | small if the page supplies offsets: parse local header, bound-check, read the body range, CRC. Estimated a few hundred lines |
| **Sealed (encrypted) restore** | per-chunk AES-GCM decrypt with the content key (ring is linked), but the KEK path is Argon2id via hash-wasm: **no Rust Argon2 crate**. Cheapest design keeps the KDF and key unwrap in the page and hands the unwrapped key to the job through a command (never persisted, zeroized). This is a **security decision** (section 9, Q7) |
| **Deflated (method 8) entries** | fflate in JS; only transitive flate2/miniz_oxide in Cargo.lock, no direct crate. Share of deflated asset entries in real `.rtb` is UNMEASURED (assets are mostly images, INFERRED stored). First stage can route deflated entries through the JS loop |
| **Cancel/abort** | `native_import` has none after copy starts; restore Cancel is locked from copy start today, so parity is acceptable, but a stop on page unload/hide policy needs deciding |
| **Source access from picker/opened file** | `backupRouter.ts` already captures the picked content URI natively for `.bin` and **drops it for `.rtb`** (`loadRtb` receives only the `File`); the opened-file route's Android source was not traced. Grant lifetime for a multi-hour read after the activity is backgrounded is UNMEASURED |
| **Two paths** | desktop, Node server and web have no native job; they keep the JS loop. Android gets native with JS fallback on any refusal; both must stay equal under tests |
| **Folded-key and ordering rules** | the JS pipeline writes colliding keys in file order (`pipeline.drain` before large entries); the native job must reproduce them or refuse such lists to the JS path |
| **Mode-1 literal names** | CRC compare against an existing file; native can read the target itself |
| **Wake lock** | MC-1501 declined it; MC-5419 allows it while a native import runs. A restore job extends that: a decision |

### 4.3 Hidden behaviour (what is and is not known)

- Native threads live in the app process, which sits at `prcp F/S/FGS` while hidden (MEASURED P5) and are not in the renderer, so renderer throttling (H2/H3) does not apply (INFERRED).
- A native thread can still stall on CPU suspend with the screen off unless the wake lock is held (MEASURED slice-0 run 13); the Home arm (screen on) does not suspend. So F wants the counter-driven lock (same rule as the `.bin` import: "no page input takes the lock").
- A frozen page cannot poll; the job continues anyway. The card text and the notification freeze at the last page-mirrored value (as with D), so progress while hidden is a **notification** question (section 9, Q5), not a speed one.
- After the job ends while the page is frozen, I0..I4 must wait for the page. They are short compared with C1 but I0 re-reads all unit blocks (size UNMEASURED at 450k). A user who leaves the app for an hour returns to a finished copy and a short page tail, not a half copy.
- UNMEASURED: native copy on an `.rtb`-shaped workload hidden; Android 14+/Fold 7; Doze.

### 4.4 Persisted format and migration (MC-350)

F adds **no** persisted state: the job slot is memory, the plan is re-derived, idempotency is by the existing plan diff. A killed job leaves orphan assets exactly as today (24 h sweep protection; the page-written set is lost on restart). No `.bin`/`.rtb` format change (MC-175, MC-774, MC-223 unaffected). New JNI/Tauri commands are an in-app contract only.

### 4.5 Security

- Content-URI open reuses `check_target` (content scheme only, own authority refused). Entry names and keys keep the `asset_batch` traversal and `ungated_write_refusal` guards; a native loop must keep refusing decisive keys (store2 commit, fence).
- The job must verify each entry's CRC before it is written to its final name (the JS loop's CRC-before-key invariant, `rtbRestoreCopy.ts:49`) and treat a changed source (size/mtime) as a failure, as `native_import` does.
- Sealed: an unwrapped content key crossing the bridge must be single-use, zeroized, never logged, never persisted, and bound to one job slot token. The page already holds it in memory; the exposure is the same process.
- No new network, no new permission, no change to Keystore handling.

## 5. Option D recap (from P6)

MEASURED (one phone, Android 10, one run per arm): with the keep-alive tone playing, writes held about 21 MiB/s (Home) and about 18 MiB/s (screen off) for 220 to 240 s with no drop to 0, against about 50 MiB/s in front; the app holds permanent audio focus (`gain: GAIN`) for the whole restore. NOT MEASURED: tone without the service, Android 17, a restore started hidden (autoplay and service-start rules), the media notification, other apps playing, battery. D is Tier 1 to 2, no persisted state, and the maintainer does not want the audio side effect.

## 6. Comparison

| | D audible page | E resume cursor | F native copy loop |
|---|---|---|---|
| Fixes the hidden stop | yes at P6 (MEASURED, 1 phone) | **no** (freeze still happens; only after a kill does it help) | yes by construction (INFERRED; F0 checks) |
| Hidden speed, 450k class | about 18 to 21 MiB/s (MEASURED), about 2.5x slower than front | about 22 MiB/s for 70 s then 0 (today) | UNMEASURED; INFERRED at or above in-front page speed (about 50 MiB/s); native precedent about 93 MB/s export screen on |
| Side effects | permanent audio focus, possible media notification, autoplay and start rules | none | wake lock (needs MC-5419 amendment), a notification text decision |
| Size, tier | Tier 1 to 2, a few files | Tier 2 critical contract, 3 to 4 stages, little user value | Tier 2 critical contract, top end (MC-697, MC-777), 4 to 5 stages |
| Persisted state | none | **new durable record** (MC-350 applies after the first MVP install) | none |
| Platforms | Android only | all | Android only; JS loop stays for the rest (two paths) |
| Main risk | audio focus acceptance, one device | listing/verify cost saved only; no re-offer for a Blob source | sealed and deflated entries; grant lifetime; two-path parity; wake lock rule |
| Device rows | P6 repeat, Fold 7 check | P7 | F0, then F rows (Note 9 only through leases) |

## 7. Stages, sizes and tiers (MC-2746), device rows

All F stages are Tier 2: designer plan, independent Gate 1, `opus-reviewer` Gate 2 naming the contract (persisted write and durability order; the job writes the asset store that the later commit trusts), `senior-advisor` challenge of the plan (expensive to reverse), MC-778 grilling before Gate 1. The change touches a persistence contract, so Gate 2 runs at `xhigh` (policy).

| Stage | Content | Tier and size |
|---|---|---|
| **F-P1** (probe, first) | Scratch build, never committed: a text-reply put variant (and nothing else) restores while hidden? Separates H1 | Tier 0 device row; one scratch edit in `asset_batch.rs`/`tauriAssetBatch.ts`; Note 9 only |
| **F0** (probe) | Scratch native copy of many small files (fixture on device, no `.rtb` parse) hidden and screen off with and without a fed wake lock; reports MiB/s and files/s | Tier 0 device row, one scratch build |
| F1 | Rust `native_rtb_restore` module: open fd, ingest copy list, workers via `asset_batch` writers, CRC-before-final-name, progress atomics, abort at boundary, status, panic to Failed, tests | Tier 2 critical, about 1,200 to 1,800 lines incl. tests |
| F2 | Kotlin/JNI: third `nativeJobBytes` term, wake lock chain, restore notice text, JVM tests | Tier 2, small (3 to 4 files) |
| F3 | Page: `backupRouter` hands the URI to `loadRtb`, `rtbRestoreCopy` native route with JS fallback, supervision poll, install-facts mapping, hidden and return handling, fakes and tests | Tier 2, about 6 files plus `en.ts` and 7 locales (MC-058) |
| F4 (optional) | Sealed key handoff and deflated entries natively | Tier 2, **security-critical**; only if F-P1/F0 and file mix justify it |
| F5 | Device rows after implementation: P1 and P2 with the new build, restore past the 2 h mark, kill and rerun (P7) | Tier 0 device |

Failure scenarios to test: source changed mid-copy; picker grant lost; low-space; a failed entry mid-job (page maps to the existing halt causes); page reload mid-job (same process: reattach as native import does, MEASURED D5); page killed (job dies, rerun by plan diff); two restores at once (slot refuses busy); folded-key collisions; mode-1 CRC mismatch; wake lock released at end or failure; API 35 dataSync timeout mid-job (service stops, job continues but loses the lock); restore started hidden; sealed key never in a log.

Device rules: Note 9 only through leases and the adbg guard, synthetic data, Wi-Fi off readback; the Fold 7 is never touched by a session; the Tab S9 is asked. The maintainer-run Fold 7 repeat (observation only: dumpsys service line, build contains `4287ad685`) is the second data point for any option.

## 8. Expected effect on hidden speed (summary)

| State | Today (E) | D | F |
|---|---|---|---|
| In front | about 50 MiB/s page-driven | same | native, UNMEASURED, expected not lower |
| Home or screen off, first 70 s | about 22 MiB/s | about 18 to 21 MiB/s | unaffected by the renderer (INFERRED) |
| After 70 s hidden | 0 until return | about 18 to 21 MiB/s | continues (INFERRED); wake lock needed for screen-off |

A 450k restore (39.1 GiB): about 13 minutes in front; about 30 minutes hidden under D by the P6 rate; under F bounded by native I/O, not measured.

## 9. Product questions for lane A (recommendations; none decided)

1. **Is the audible page (D) ruled out, or only disliked?** The maintainer said they do not like it. Recommend: record it as not wanted for restore and stop building it; keep P6 as evidence. (Kind: product ruling if recorded as "never", scope cut if only "not now".)
2. **Run F-P1 first?** A text-reply put variant might fix the stall in the page with no native job. Recommend yes: it is a scratch row, one device, no repo code.
3. **Is E wanted at all?** Recommend no: it does not fix hidden stalls; ask only if P7 shows kills are a real failure.
4. **F scope:** native copy loop only (C1), page keeps the rest, JS fallback on any refusal. Recommend this and "build later" apart from "never": Offer "Not in this ticket, build later" separately.
5. **What does the user see while the app is hidden under F?** Recommend a notification line from the native counter ("Restoring: copying files" with a percent if cheap) and the card refreshing on return; the commit waits for the page to return. Wording through `ui-copy` and the maintainer's.
6. **Wake lock for a restore job:** F needs it for the screen-off arm (MC-5419 allows it only while a native import runs; MC-1501 otherwise declines). Recommend allowing it during the native restore job only, same rule ("no page input takes the lock").
7. **Sealed restores:** may the page hand the unwrapped content key to the native job (in memory, one job, zeroized), or must sealed restores stay on the page loop? Recommend page loop for sealed in F1..F3 and decide F4 later. This is a security choice, the maintainer's.
8. **Android-only native path with the JS loop kept for desktop, Node and web:** accepted? Recommend yes; it is already the shape of `.bin` import and `.rtb` export.
9. **Speed expectation:** is hidden speed at or near in-front speed required, or is "does not stop" enough (D already gives that)? This decides whether F is worth its size over D.

## 10. Tests and acceptance (for the designer, if F is staged)

- Regression reproducers: native job continues while the page is hidden (device row, plus Rust test of the slot with a stalled poller); a changed source fails the job; CRC-before-name (a corrupted entry never lands under its key).
- Compatibility guards: JS loop and native route produce identical `assets/` content and identical install facts for the same plan (fixture parity); folded-key order; `localeParity`.
- Mutants to kill: drop the CRC check; accept a decisive key; keep the lock after a failure; skip the page-vs-native fallback on refusal.
- Seams: `RtbCopyDeps` and `RtbInstallDeps.copy` already allow replacing the copy; a fake `invoke` in the style of `nativeImportFake.ts`.
- CI: F touches CI-covered files; this packet is docs-only, and `Agents/stages/**` is imported by no CI-covered file (checked below).

## 11. Unverified inputs

- Neither trace was independently re-read end to end; Tauri 2.12.1 reply delivery for JSON-array replies (H1), Android opened-file source, real share of deflated assets, 450k listing cost, content-URI grant lifetime are UNMEASURED or untraced.
- Rust line counts and file sizes are from the traces (`wc -l`); the native export file is 2,930 lines here against 2,683 in the first trace (the tree moved or the trace counted a part).
- Gate 2: fresh `doc-verifier` (see PR body for its dispatch and disposition).
