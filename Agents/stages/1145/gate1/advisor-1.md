PROCEED WITH CHANGES: keep option D and the multi-URI capture, but run K's grant rows before stage A's shape is fixed, re-plan A as a stateless "native fill of the chunk writer's temp" unless those rows fail, take a hardware-capable hash crate from the start, and do not build a never-merge S+A+K+B stack.

# Senior-advisor challenge: #1145 plan r2 (advisor-1, 2026-12-02)

## Summary

- Trigger: standing use (attack an expensive-to-reverse Tier 2 plan before implementation). Applies; not declined.
- The choice of option D is sound on the numbers. No simpler alternative reaches most of the gain without its own critical-contract change (table in MISSED INSIGHT 1).
- The expensive part of r2 is not option D. It is the stateful "pick set" job with its own slot, held descriptors, close, busy and sweep hold. All of that exists to hedge one unknown (U1, grant lifetime) that a cheap device row can settle first. If the row passes, about half of stage A is unnecessary, because the existing chunk commands already implement finish, keep-existing, abort and temp cleanup.
- MC-6605 is close to a foregone pass on today's baseline (ESTIMATED 7 to 16 times). It is not the real kill risk. The real kill risks are U1, U2 and whether the route engages at all on real picks, which silent fallback (MC-6601) hides.
- Two items are for the maintainer, not decided here: (a) MC-6608 was ruled on a premise that source contradicts (F5); (b) the MC-6605 outcome depends on whether #1174 lands first (F6).
- Blocking caveat: `src-tauri/Cargo.lock` is untracked and outside my read scope, so crate versions are INHERITED from the sizing packet and the findings; I read crate source in the cargo registry for the versions they name.

## ROOT CAUSE (of the plan's cost, not of a defect)

r2 states its own reason for the set design: "one job per pick ... preferred over one job per file because every descriptor is opened while the grant is fresh (U1)" (PLAN-r2 line 87). Every stateful piece follows from that one hedge: `open_set`, 64 held descriptors, `busy`, `close`, the replace rule, `holds_temp`, `sweep_holds_assets`, and tests RA6, RA11, RA13, RA16, RA18, RA19. U1 is labelled UNKNOWN and is scheduled to be measured in DB-4, after A, K and B are written. The plan pays for the hedge before measuring whether it is needed.

## MISSED INSIGHT

### 1. Numbers for the alternatives (question 1)

64 MiB, Note 9, foreground. MEASURED inputs: R2 serial `write_chunk` 6.44 / 7.29 MiB/s at 4 MiB and 10.07 / 10.59 at 8 MiB; 4 in flight 34.7 to 41.8 MiB/s at 8 MiB (`Agents/Findings-2026-12-01-phone-measure-run.md:63-70`); JS `Sha256` 78 to 88 MiB/s and `crypto.subtle` 615 to 760 MiB/s on the same phone (`Agents/stages/1132/PLAN.md:38,40`); native copy with `sync_all` 120.5 to 122.8 MB/s (`Agents/Findings-2026-11-30-rust-slice0-device-rows.md:18-23`, n=1 per arm). Everything below is ESTIMATED arithmetic and excludes the page's `Blob.slice` read, which is unmeasured.

| Route | 64 MiB wall | vs today | What it costs |
|---|---|---|---|
| Today: 4 MiB pieces, serial, JS hash | 9.5 to 10.7 s | 1x | nothing |
| 8 MiB pieces, serial (one TS constant; `saveAssetFromBlob` already takes `pieceBytes`, `globalApi.svelte.ts:659-662`) | 6.8 to 7.2 s | 1.4 to 1.5x | about +100 MB peak PSS (346 vs 249 MB serial, run B). Helps every caller, importers included |
| 8 MiB plus read and hash overlapped with the in-flight write (TS only) | 6.0 to 6.4 s | about 1.6x | writer change in `tauriByteTransport.ts` |
| Same-file chunks 4 in flight (#1174 proper) | 1.5 to 2.6 s | 4 to 7x | Rust change: `RealOps::append` refuses any offset that is not the temp length (`durable_write.rs:175-185`). That rule sits on the path every durable store2 write uses. The 4-in-flight figures are bursts of 4 calls on 4 keys, not one sustained file (`phone-measure-run.md:152`) |
| Option B, binary WebMessage | UNKNOWN (R3a/R3b not run). At its own go floor (3x best serial, about 32 MiB/s, MC-6441): about 2.8 s. At copy-like rates the serial JS hash becomes the floor: about 1.4 s | 3.5 to 7x if it works | new transport for persisted writes, spike-only approval (MC-6441) |
| Option D native, software hash at the JS rate (sizing assumption A) | about 1.4 s | 7x | this plan |
| Option D native, hardware hash | about 0.65 to 0.8 s | 12 to 16x | this plan plus F4 |

Reading:
- The TS-only levers stop at about 1.6x. "Most of the gain at a fraction of the risk" is false for them.
- The only page-route variant that gets near D changes the append contract of the shared write path. Its blast radius is larger than D's, which lives in a new module behind a silent fallback. It is not a cheaper substitute.
- D is the narrowest lever: Android, UI pickers, files of 16 MiB or more (sizing section 1: sites 1, 3, 4, 5, 8). The piece-size constant and option B help every page-born write. That is an argument about ordering inside the program (F6), not against D's mechanism.
- A second native entry is right; sharing the `.bin` slot is wrong (`native_import.rs:357-364`: an open replaces a listed or planned job, and answers `busy` during a copy). Whether it needs to be a slot at all is insight 2.

### 2. The finish half of stage A already exists (extends r2, decision-critical)

Traced in source:
- The page writer's `finish(finalKey)` sends one last chunk, empty if nothing is pending, at the writer's current offset, with `finalKey` (`tauriByteTransport.ts:412-426`).
- Rust `write_chunk_key` checks `ungated_write_refusal` and `resolve_key` on the final key, then `write_chunk_final_with` appends, and on the last chunk keeps an existing file (discard, answer `false`) or renames (`chunked_io.rs:217-246, 157-188`).
- `RealOps::append` accepts the call only when `offset` equals the temp file's length, and an empty append is a plain no-op write (`durable_write.rs:175-185`). So a last call with `offset = file.size` and no bytes is also a length check on whatever filled the temp.
- `abort_chunked` removes the temp by key and id (`chunked_io.rs:249-253`); the boot sweep already owns `risu-write-<16 hex>.tmp` (`chunked_io.rs:38-47`).

Consequence: if a native command fills the temp that a page chunk writer already names (same directory, same id), then finish, key rules, keep-existing, abort and sweep are today's reviewed code, untouched. The new Rust surface shrinks to one stateless command: check the URI (`check_target`), open it, check `fstat` size and the page-supplied sample windows, copy and hash into that temp, return the digest and timings. No slot, no job state, no held descriptors, no `close`, no `sweep_holds_assets`. The page order stays exactly `saveAssetFromPieces`: digest, `noteAndSettleAssetWrite`, `writer.finish(key)` (`globalApi.svelte.ts:588-593`), so I2 and I3 hold by construction rather than by a re-implementation with its own mutants.

What the stateless shape gives up, stated honestly:
- Descriptors are opened per file at that file's save, so file k depends on the grant still being valid then. This is exactly U1, and it fails soft into the page route (MC-6601).
- Rust no longer binds key to digest. The page route has never had that binding (the page names the key today), so this is parity, not a regression.
- No `busy` exclusivity. Callers already await each save (`AssetInput.svelte:184-200`), and separate temp ids make parallel fills independent.

I5 also looks unnecessary in either shape: after a reload nobody finishes the temp (MC-6602), so the boot sweep removing it is the wanted outcome, not a hazard. Holding the sweep only delays that cleanup. The designer should say what I5 protects; if the answer is nothing a user can observe, drop it.

### 3. Order correspondence is known from source, not UNKNOWN

wry's `RustWebChromeClient.showFilePicker` hands the chooser callback the ClipData items in index order whenever `clipData` is not null, else `FileChooserParams.parseResult` (the data URI). Identical text in wry 0.57.1 and 0.57.4 (`wry-0.57.4/src/android/kotlin/RustWebChromeClient.kt`, `showFilePicker`). The fork's `onActivityResult` passes the same checked intent on (`MainActivity.kt:293-315`). So `input.files` is built from the list K captures, in that order; r2's `takeAll` rule (clip when not empty, else data) matches wry's rule except for an empty non-null clip, which the count rule turns into a safe page-route fall-through. Still INFERRED: Chromium keeps the order and drops nothing; DB-7 confirms that.

Use of this: order may serve as a hint for which URI belongs to file i, with size plus windows remaining the proof. That removes the need to open every URI of a pick to learn sizes. r2 opens all N sources even when one file is large; one SAF open measured 23 ms (Slice 0 N5-SAF, n=1), so a 64-file pick with one video pays about 1.5 s (ESTIMATED) and holds 64 descriptors for one file's benefit. Byte-identical lookalikes can be detected page-side among the picked `File`s of equal size before any native call.

### 4. Hash crate (question 3)

VERIFIED in registry source:
- `sha2 0.10.9`: the aarch64 hardware path compiles only with feature `asm` (`src/sha256.rs:19-22`); that feature is defined as `["sha2-asm"]` (`Cargo.toml:50`), and on x86 it swaps the software fallback for `sha2_asm` (`src/sha256.rs:11-16`). `sha2-asm` is not in the local registry, so it has never been built on this host. With `asm`, the aarch64 code itself is intrinsics with runtime detection (`src/sha256/aarch64.rs:11-20`).
- `sha2 0.11.3`: the default branch detects ARMv8 SHA2 at run time on aarch64 and SHA-NI on x86, no feature, no C or assembler build (`src/sha256.rs`, default branch); `cpufeatures 0.3.1` reads `getauxval` on Android (`src/aarch64.rs:24-37`). MSRV 1.88; host `rustc 1.98.1`.
- `ring 0.17.14`: aarch64 dispatches to `sha256_block_data_order_hw` (`src/digest/sha2/sha2_32.rs:30-33`).

Can the single pass hit the claim? Yes with any of them on today's baseline: copy 0.55 s plus hash 0.05 to 0.1 s (hardware, using the phone's own `subtle` rate as a stand-in) or up to 0.8 s (software, using the JS rate as a pessimistic stand-in) gives 0.65 to 1.4 s against 9.5 to 10.7 s. The crate decides nothing for MC-6605 today. It decides the outcome only if same-file overlap (#1174) or option B lands: against a 1.5 to 2.6 s page route, software hash is 1.1 to 1.9x and hardware 2 to 4x.

r2's rule ("`sha2 0.10`, then `asm` or `ring` only if M1 shows hash above 30 %") makes the slow path the default and names the worst upgrade. Take the hardware-capable crate from the first commit: `sha2 0.11` is the cleanest (one crate, all targets, host tests compile, no build-toolchain risk). `ring` is the fallback, gated to Android, since desktop uses the native TLS backend (`src-tauri/Cargo.toml:46-52`) and may not build ring at all. Keep the hasher behind one private seam so the vectors test (TV1/RA1) is crate-agnostic and a swap is a few lines.

One divergence to name in the plan: r2's native copy syncs the file, while the page route does not sync a non-durable asset (`chunked_io.rs:179-184` is `durable` only; PLAN-r2 line 154 cites the sync as an asset failure site). The Slice 0 rate already includes `sync_all`, so the estimate stands; the plan should say whether the extra sync is intended.

### 5. Stage S and MC-6608 (maintainer flag)

r2's O1, and the MC-6608 ruling made from it, rest on "the plugin-fs error carries no code Rust owns; recognizing it would need matching the OS message text". Source says otherwise:
- `tauri-plugin-fs` formats write failures as text ending in the `std::io::Error` display, which ends in `(os error N)` (2.7.1 `src/commands.rs:1102, 1205`; 2.6.0 `:1062, 1165`; `src/error.rs` serializes `to_string()`).
- The repository already reads that numeric suffix and ignores the localized text, as a stated convention, in three places: `MISSING_FILE_ERROR` (`tauriByteTransport.ts:72-76`), `RETRYABLE_RENAME_ERROR` and `TEMP_ALREADY_EXISTS_ERROR` (`tauriAtomicWrite.ts:42-52`). The fs fake even ships a disk-full string in that shape (`storage/tests/tauriFsFake.ts:87`).
- Every `chunked_io` failure string also ends in the io error display (`chunked_io.rs:155, 159, 182, 187`).

So a page-side match on the number suffix, by OS family, would cover Android, desktop chunked writes and the desktop small-write gap that MC-6608 left unmapped, with no Rust change in S and no prefix added to every chunked-write failure string (durable writes included). The native route still classifies by `raw_os_error` inside its own module. This makes S TS-only and removes the "A depends on S's classifier" link.

MC-6608 is binding as written ("no OS message-text matching", gap stays unmapped). Whether reading the number suffix counts as text matching, and whether to reopen the ruling, is the maintainer's call. I recommend asking, because the ruling's stated premise was incomplete. Either S shape is cheap to undo; the prefix shape is the more invasive of the two.

### 6. MC-6605 depends on what lands first (maintainer flag)

MC-6605 compares against "the same-run page-route time", and r2 line 194 takes "whatever main holds then". Today that is a 7 to 16x pass. After a same-file overlap (#1174) the same code could be a marginal pass or a fail. The gate result is therefore a function of merge order, not only of the native route. Record native against both a 4 MiB and an 8 MiB page route in DB-6 (the `pieceBytes` option makes that a MEASURE knob, not a code change), so the maintainer sees the margin that survives the cheap lever. Do not fold the constant change into #1145.

## RECOMMENDED STRATEGY

Question 2, one order:

1. **S first**, alone. Ask the maintainer F5 before S's Gate 1 so S is planned once.
2. **Row G0, no new code, existing MEASURE APK:** single pick with `importPickArm` and `importPickTake` over CDP, then `native_import_open_uri` on the URI at once, after 30 s and after about 5 min, with one sample read each. This measures grant lifetime for a data URI today.
3. **K next** (the cheapest stage, about 60 Kotlin lines, and the one carrying the riskiest unknowns). From K's branch MEASURE build, before K merges: a 3-file and a 64-file pick, `importPickTakeAll`, then the existing `native_import_open_uri` and `native_import_sample` per clip URI at once and after the same delays; `input.files.length` against the URI count (DB-7); wall time per open. Providers: Documents, Downloads, media documents. No throwaway Rust.
4. **Decide A's shape from G0 and K's rows** (branches below), one designer revision of stages A and B only. K, S and C are unaffected.
5. **A**, then **B** with the formal MC-6605 rows on B's branch APK before B merges, then **C**.

Do not run a never-merge S+A+K+B stack. By the time that stack exists the whole cost is spent; the only thing it saves is deleting one module, five handlers and `takeAll` from main, which is cheap. It also holds four branches open against #1154's `lib.rs` and `Cargo.toml` edits. What must come before A is the cheap evidence, not the full build.

Question 4, cost to undo:
- Command names and the `takeAll` message: page, Kotlin and Rust ship in one APK, and custom commands have no capability entries (sizing section 4). Renaming is free as long as nothing outside the app page depends on them; keep them out of the plugin API and its documents.
- Persisted state: none, and temps use the existing `risu-write-*.tmp` name, so older and newer builds clean each other's leftovers (MC-350 safe). Keep both properties: no new temp pattern, no record of a pick.
- The `storage-full: ` prefix is the one cross-cutting string contract in r2 (F5). No existing matcher is start-anchored on these strings (grep of `src/ts` non-test files for `startsWith(` on error text: only `NOT_RAW_PREFIX`), so it would not break today's code, but it changes text users see on durable-write failures.
- The stateful slot is the costly item to carry, not to undo: a second process-wide job state machine and a sweep hold to maintain. Insight 2 avoids buying it.
- Hash crate: cheap either way behind a private seam (F4).

## NEXT INVESTIGATION (decidable branches)

- **G0 and K rows: do clip and data URIs still open, and read, after 30 s and 5 min?**
  - Yes on Documents, Downloads and media documents: plan A as the stateless fill (insight 2). Drop `open_set`, the slot, `close`, I5, and the tests that exist only for them.
  - Opens fail after a delay but succeed at once: keep r2's open-early set, since the hedge is then justified. Still apply F3 (order hint, open only candidates) and F4.
  - Clip URIs do not open even at once: stop. K must hold descriptors at result time or the multi-file route does not exist; return to the maintainer with MC-6600.
- **DB-7: does `input.files.length` equal the captured count, in order, for each provider?**
  - Yes: order may be used as the hint.
  - No: keep order-free mapping and record which provider differs.
- **Open cost at N=64:** under about 300 ms total, r2's open-all is tolerable; above it, the order hint is required.
- **Hash crate, host only:** `cargo tree` on a scratch copy for `sha2` and `ring` on `aarch64-linux-android`, and one Android target build with `sha2 0.11`. Builds: use it. Fails: `ring` gated to Android.
- **DB-6 with M1 timings:** native against the page route at 4 and at 8 MiB pieces. Report both ratios with MC-6605.

## DO NOT

- Do not share the `.bin` import slot: an asset open would close a listed or planned restore job (`native_import.rs:357-364`).
- Do not enable `sha2`'s `asm` feature: it pulls `sha2-asm` (never built here, NDK build unproven) and changes the x86 desktop path too (`sha2-0.10.9/src/sha256.rs:11-16`).
- Do not treat same-file chunk overlap as the cheap alternative: it changes the append rule of the shared durable write path.
- Do not build the full never-merge stack as the kill test; the evidence that can kill the route is available from G0 and K alone.
- Do not read an MC-6605 pass as proof the route engages. Fallback is silent (MC-6601), so a route that never maps a file looks identical to the user. DB-1's per-file route record, per provider, is the proof.
- Do not change `BLOB_PIECE_BYTES` inside #1145: it is #1174's scope and it moves the go/no-go baseline mid-ticket.
- Do not add a persisted record of a pick or a new temp name pattern (MC-5482, MC-350).
- Do not reopen MC-6608 without the maintainer; raise F5 as a question.

## UNCERTAINTY

- Grant lifetime for activity-result URIs is INFERRED from Android behaviour (valid while the receiving activity lives), not read in source. G0 and K's rows settle it. Insight 2 depends on it.
- The software `sha2` rate on the Note 9 is unmeasured; 80 MiB/s is the JS rate used as a pessimistic stand-in, and the hardware figure borrows the phone's `subtle` rate. Neither is a Rust measurement.
- The 4-in-flight figures are bursts on four keys; sustained same-file throughput is unmeasured, so the #1174 row of the table is the weakest.
- I did not read `Cargo.lock` (untracked, in the main checkout, outside my scope). `sha2 0.10.9`, `ring 0.17.14` and the plugin-fs and wry versions are INHERITED. `sha2 0.11.x` is in the registry, but whether this project's lock already resolves it is UNKNOWN.
- Insight 2 is a direction, not a design: I traced the finish, abort and append rules, but not how a native fill and the page writer's `started`/`offset` state should meet, nor the page-side change to `PieceWriter`. The designer must check that seam, and that a fill writing by path stops when `abort_chunked` removes the temp.
- Whether `sha2-asm` builds for MSVC or the NDK is UNVERIFIED (crate source not present); the recommendation avoids needing to know.
- Chromium preserving the order and count of the chooser callback array is INFERRED.

## Evidence

Scope: worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, branch `claude/1145-plan`, HEAD `f2133bca9`, status: only untracked `Agents/mc/1145-plan.md`. Read-only; no build, test or device run. Crate source read in `~/.cargo/registry/src/index.crates.io-*/` for `sha2-0.10.9`, `sha2-0.11.3`, `cpufeatures-0.2.17` and `-0.3.1`, `ring-0.17.14`, `wry-0.57.1` and `-0.57.4`, `tauri-plugin-fs-2.6.0` and `-2.7.1`.

Reopened by me: PLAN-r2 (whole), sizing (whole), `Agents/mc/1145-plan.md`, `Agents/mc/1171.md`, `Agents/mc/records-1202.md:1-31`, MC-6340 text, the two findings files named in the brief, `stages/1132/PLAN.md` (grep), `stages/1171/STAGE_HANDOFF.md`, Slice 0 rows (grep); `globalApi.svelte.ts:535-688`; `tauriByteTransport.ts:25-133, 285-438`; `tauriAtomicWrite.ts:40-53`; `chunked_io.rs:1-253`; `durable_write.rs:131-193` (grep with context); `lib.rs:370-399`; `native_import.rs` (grep: `:82, 88, 292, 302, 357-363`); `ImportPickCapture.kt` (whole); `MainActivity.kt:270-349`; `util.ts:264-331`; `AssetInput.svelte:165-206`; `src-tauri/Cargo.toml` (grep).

Not reopened (taken from r2 or sizing): `asset_batch.rs`, `hostBridge.ts`, `BridgeScope.kt`, `HostMessageListener.kt`, `PickerResultPolicy.kt`, `nativeImport.ts`, `export_append.rs`, `maintenance.ts`, the locale files.

Execution versus reasoning: every gain figure is arithmetic on recorded device numbers. Nothing here was run.
