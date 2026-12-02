[REJECT]

# Gate 1 review, #1145 plan r3 (opus-reviewer, round 2)

## Summary

- Plan reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1145\PLAN-r3.md`. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1145-plan`, HEAD `f2133bca9` (git log), status only `?? Agents/mc/1145-plan.md` (git status). Rulings MC-6600..6609 come from that file, including both MC-6603 clarifications.
- Resolved dependency source read in the cargo registry: tauri-plugin-fs 2.6.0, libc 0.2.191, sha2 0.11.3. `@rollup/plugin-strip` was read in the main checkout's `node_modules`, because the worktree's build config imports it.
- One SUBSTANTIVE finding (G1): the MC-6605 go/no-go row and the engagement proof cannot run as written.
  - Every vite build strips `console.*`, the MEASURE APK included, so the planned console route record and timings will not exist on the device.
  - The "`pieceBytes` MEASURE knob" does not exist.
  - The `risu-measure-native-asset=off` switch that forces the page route is not in any stage's file list or tests.
  - The fix is a bounded addition to stage B. It does not change the mechanism.
- The stateless-fill seam holds against source (E1-E6). I falsified all five original failure scenarios and the six seam questions from the brief, and none produces data loss, a wrong key or a blocked restore. Every round-1 finding and every advisor change is applied (dispositions walk).
- Six EDITORIAL findings (G2-G7). The main ones: the STATUS line and P1 are stale, because the second MC-6603 clarification settled P1; and the reload-mid-fill text in A overstates what the boot walk does.
- Not executed: no build, test, mutant or device run. This is a plan gate, and the planned tests do not exist yet. Every behaviour claim below comes from reading source, apart from the version and constant greps listed under Commands.

## Findings

### G1 SUBSTANTIVE (fix-in-this-PR; plan-level: stage B and the device-row section): the MC-6605 row and the route proof rely on output the MEASURE APK does not have

Evidence:
- `vite.config.ts:31-33` runs `strip({ include: '**/*.(mjs|js|svelte|ts)' })` whenever `command === 'build'`. Its default `functions` are `['console.*', 'assert.*']` (`@rollup/plugin-strip/dist/cjs/index.js:46`).
- `src/ts/storage/store2/commitMeter.ts:11-14` states the consequence: the strip applies "in every vite build, measurement builds included", so on a measurement build "the `__risuCommitMeter` global is the only output".
- The plan nevertheless takes its device evidence from the console:
  - DB-1 records "each file's route ... from the console" (PLAN-r3:321);
  - C-1..C-4 record the "route ... in the console" (:225);
  - DB-6 is "Recorded with the fill timings (M1)", and the only place those timings exist is the fill answer (:142, :326).
- `pieceBytes` is a parameter of `saveAssetFromBlob` (`globalApi.svelte.ts:659-662`). It is not a MEASURE knob: a grep of `src` for `risu-measure|pieceBytes` finds no localStorage key for it, and `AssetInput.svelte:191` calls `saveAssetFromBlob(f, extension)` without it. PLAN-r3:21 and DB-6 call it "the `pieceBytes` MEASURE knob".
- DB-2 uses `risu-measure-native-asset=off`, and DB-6 needs the same file measured on both routes. That key exists nowhere in `src` and is in no stage's file list, test table or mutant table.

Consequence:
- The MC-6605 merge rule for B (native at most half the same-run page-route time) can only be measured with knobs and a meter that no stage plans. An implementer or device runner would have to invent a MEASURE surface that no gate has reviewed.
- Without a route record, the advisor's DO-NOT ("an MC-6605 pass is not proof of engagement") cannot be met. Silent fallback (MC-6601) makes a never-engaging route look like a pass.

Required plan change, small and confined to B:
- Add a MEASURE-only module to B's files (for example `storage/nativeAssetMeter.ts`), read only under `if (MEASURE)` as `nativeImport.ts:79-131` does:
  - a route switch `risu-measure-native-asset` = `off` | `on`;
  - a piece-size knob that makes the native branch's page-route fallback, and the plain page route, use 4 or 8 MiB;
  - a `__risuAssetSaveMeter` global (`last`/`all`/`reset`) that records per save: route (native, page), the fallback reason, size, entry-to-return wall time, and the Rust timings from the fill answer.
- Tests: the knobs are ignored when `MEASURE` is false (the normal build folds them away), `off` forces the page route, and each route writes its record. Add the matching mutants.
- Rewrite DB-1, DB-2, DB-6 and C-1..C-4 to read the global, never the console.
- DB-6 must say which ratio decides MC-6605: native against main's default page route at B's run (MC-6609). The other piece size is recorded for margin only.

### G2 EDITORIAL (fix-in-this-PR, plan text): STATUS and P1 are stale
- Line 1 says `OPEN PRODUCT QUESTIONS`, and "Open items" still offers P1 as a choice.
- The second MC-6603 clarification (`Agents/mc/1145-plan.md:17`) answers P1 with the plan's recommended option: the database save-failure dialog and the `inlayCopy.ts`/`rtbRestoreCopy.ts`/`inlayBackupImport.ts` writers go to a follow-up ticket.
- Changes needed:
  - set STATUS to plan ready;
  - delete P1;
  - change the Out-of-scope bullet "pending P1" to cite that clarification and the follow-up ticket;
  - add the dispositions row.
- This is the same pattern as round-1 F1.

### G3 EDITORIAL (plan text, A "Abort during a fill"): the boot walk usually keeps a running fill's temp
- The walk keeps every temp whose modification time is at or after `arrival − 2 s` (`app_fs.rs:102-108, 201-206`).
- A running fill appends a 1 MiB piece at a time, and each append refreshes the temp's mtime. So after a reload, the new page's walk normally classes that temp `Newer` and keeps it.
- The unlink and `still_ours` stop the fill only when the fill has stalled for more than 2 s (a slow provider open or the pre-copy window reads).
- Typical outcome: the fill runs to the end on the worker. It leaves a full-size temp, up to the 1 GiB bound, which a later page walk or the next process start removes.
- This is consistent with MC-6602 and with the failure table's "temp until the next page's walk or process start", but A's paragraph reads as if the walk normally ends the fill.
- Fix the paragraph, and have DB-3 also record whether the temp is present after the reload and before the cold start.
- No data is at risk: nobody finishes that temp.

### G4 EDITORIAL (tests): the real `still_ours` and short-read handling are not exercised by any executed test
- `still_ours` compares the device and inode of the path with those of the descriptor (unix). Host `cargo test` runs on Windows, and the RF rows inject the seam, so the real implementation runs only on the device.
- It is an optimisation: a removed temp still fails at finish, because `append` gets ENOENT. State that.
- Content-provider descriptors can return short reads. Add one RF guard with a source that returns 1-byte and odd-length reads, and assert that the digest equals the bytes written.
- The finish length check already catches most count errors. This guard pins the "hash exactly the bytes read" rule (I1) directly.

### G5 EDITORIAL (plan text, B step 4): `globalApi.svelte.ts:588` is inline code, not a shared helper
- Today the key is built inline at `:588` (`assets/${hash.digestHex()}.${assetExtensionOf(fileName)}`), and `saveAssetBytes` builds the extension separately at `:397-404`.
- B should extract one exported `assetKeyFor(digest, fileName)` and use it in `saveAssetFromPieces` and the native branch, so I1's "one shared helper" is true by construction. PB2 stays the guard.

### G6 EDITORIAL (test labels): RF14 cannot "pass before"
- RF14 exercises the new fill command, which does not exist on the base, so "compatibility guard (passes before and after)" cannot be executed before the change. Label it "guard".
- The same applies to SF4b: it fails on the base, because nothing maps there. "guard" is correct for it, but do not read it as a compatibility guard.

### G7 EDITORIAL (device rows): K-1 should repeat G0's "no import may be running"
- K-1 calls `native_import_open_uri` once per clip URI.
- `open_with` → `slot.install` replaces a listed or planned job (`native_import.rs:564-578`; advisor DO NOT). G0 states the constraint, K-1 does not, and K-1 is the row with 64 opens.

### Question (not a REJECT)
None new. MC-6601 vs MC-6603 on a native `storageFull`: the plan shows the new text with no page-route retry. Round 1 judged this not to be an invented decision, and I agree: MC-6603 says "mapped on both the native route and today's Tauri page route".

## Round-1 findings and advisor changes (applied?)

| Item | Result |
|---|---|
| F1 O1/STATUS | APPLIED for O1 (MC-6609, SF3). STATUS has gone stale again because of P1 (G2) |
| F2 errno/EDQUOT | APPLIED: per-family sets verified (`libc-0.2.191` android `mod.rs:1106` EDQUOT 122, `:2755` ENOSPC 28, `:1037` ENOTEMPTY 39, `:722` ESRMNT 69; apple `mod.rs:2584` EDQUOT 69, `:2542` ENOSPC 28). Native route uses `ErrorKind` (RF11) |
| F3 busy/concurrent resolve | APPLIED: stateless, memoised `resolve`, PB12 plus mutant |
| F4 limit order | APPLIED: PB11 plus mutant |
| F5 picker sites | APPLIED |
| F6 security text | APPLIED (K section, I7) |
| F7 a-d | APPLIED; `sampleOffsets` exported (`nativeImport.ts:302`) |
| F8 inlays | APPLIED (SF6; `inlays.ts:69-81`) |
| F9 A/K if MC-6605 fails | APPLIED (Risks, stage-B handoff text) |
| F10 rows per stage | APPLIED; G1 shows that B's rows cannot run as written |
| Advisor 1-6, strategy | APPLIED: stateless A, I5 dropped with a reason, order hint, sha2 0.11 with no `asm`, S TS-only, DB-6 at both piece sizes, no never-merge stack |

## Evidence (source reading unless stated)

E1. Seam between the page writer and the native fill. HOLDS.
- `started` is set only in `flushPending` after a successful chunk, and `removeTemp` does nothing while `!started` (`tauriByteTransport.ts:349-381`). So `fillFromNative` must set `started` itself after chunk 0, as planned. Mutants: WF2 (started false → no `abort_chunked`) and WF1 (offset 0 → finish).
- On Android `sendChunk` takes the base64 path (`:314-347`; raw only on desktop). `decode_chunk("")` is valid (`chunked_io.rs:49-60`).
- An empty chunk 0 creates the directories and the temp with `create_new`, and the append at offset 0 of zero bytes passes (`chunked_io.rs:129-160`; `durable_write.rs:171-185`).
- The writer's key `assets/incoming-<uuid>` (`globalApi.svelte.ts:582`) is non-durable (`tauriDurableWrite.ts:46-49`), so finish adds no sync (`chunked_io.rs:179-184`). This matches the plan's "no `sync_all`".

E2. Empty final chunk as the length check. HOLDS.
- `finish` sends `pending ??= new Uint8Array(0)` at `offset` (`tauriByteTransport.ts:412-427`).
- `write_chunk_final_with` skips creation when `offset > 0`, and `append` refuses a length different from `offset` (`durable_write.rs:178-183`). On that error the temp is discarded (`chunked_io.rs:157-160`).
- A fill reporting 0 would hit `create_empty` on an existing temp and fail without removing it. `removeTemp` then removes it, because `started` is true. B's `length === file.size` (≥16 MiB) check makes this unreachable anyway.

E3. Note before the decisive call, and keep-existing. HOLDS.
- Planned order: fill → key → `noteAndSettleAssetWrite` → `finish`. This is `saveAssetFromPieces`'s order (`globalApi.svelte.ts:588-593`). `noteAndSettleAssetWrite` notes synchronously and then awaits the pending deletion (`:220-223`).
- Keep-existing and the rename are today's code (`chunked_io.rs:164-188`).
- An asset sweep that deletes an unreferenced same-hash asset during the fill is settled before the existence check, which then finds no file and renames. The key is never noted after the rename. Mutant: PB3.

E4. Wrong File/URI pair (two same-size files).
- The order hint requires equal counts, and Rust then checks size plus windows.
- A swapped URI either mismatches (PB14), or its file is a picked File of equal size and equal windows. Lookalike exclusion catches the second case before any native call, because a swap only reaches another picked file (bijection: wry builds the chooser array from the same clip list K captures, round-1 E2).
- The key always comes from the digest of the bytes appended, which the finish length check binds. So a wrong pair can store other bytes only under their own true hash, never under a hash that does not match. Export integrity holds (scenario 5).

E5. Foreign or own-provider URI.
- `check_target` runs before the opener (`native_import.rs:571`, plan step 3; RF12 mutant). Kotlin captures only checked foreign `content:` URIs (inherited from round 1).
- No new read capability: the plan's F6 text matches `native_import_open_uri`/`native_import_sample` (`native_import.rs:1318-1368`).

E6. Restore job, sweep and boot walk.
- The fill never touches the import slot (RF14). The sweep hold `slot_holds_job` is unchanged (`lib.rs:394`).
- The startup walk's cutoff is process start (`app_fs.rs:276-286`). The page walk runs once per load (`bootstrap.androidBoot.test.ts:268`) with cutoff `arrival − 2 s` (`app_fs.rs:370`, `lib.rs:389`).
- The current page's fill temps are created after that, so a walk cannot reach them. A previous page's fill temp is kept or removed harmlessly (G3).
- Dropping I5 is justified: nothing finishes such a temp (MC-6602).

E7. S premises.
- plugin-fs 2.6.0 ends `write_file` failures in `{e}` (`commands.rs:1162-1167`) and serialises errors with `to_string()` (`error.rs:49-56`).
- The existing suffix matchers are `tauriByteTransport.ts:76` and `tauriAtomicWrite.ts:49, 52`. The fake's disk-full string is `tauriFsFake.ts:87` (os error 112, Windows), and its ENOTEMPTY 39 string is `:255`.
- `rethrowStorageFull` is at `globalApi.svelte.ts:492-500`. `writeInlay` maps only browser quota today (`inlays.ts:69-81`).
- The key `assetSaveStorageFull` is at `en.ts:5011`.

E8. Hash crate. sha2 0.11.3 runs the aarch64 `sha2` hwcap and x86 SHA-NI runtime dispatch in the default branch (`src/sha256.rs:57-81`, with `cpufeatures::new!` at `:63, :66`). Its MSRV is 1.88 (`Cargo.toml:14`). The plan's cite `sha256.rs:60-64` matches.

E9. Re-opened cites (20 of 20 match; COMPLETE for the ones I chose as load-bearing, not all of the plan's cites):
- `tauriByteTransport.ts:71-76, 85-98, 290-438`;
- `tauriAtomicWrite.ts:43-52, 112-126`;
- `contract.ts:83-96`;
- `tauriFilesStore.ts:253-256`;
- `chunked_io.rs:38-60, 97-253`;
- `durable_write.rs:32-40, 124-223`;
- `app_fs.rs:75-110, 276-376`;
- `lib.rs:100-127, 386-399`;
- `native_import.rs:82-106, 564-578, 1318-1368`;
- `globalApi.svelte.ts:220-223, 397-404, 492-518, 579-605, 644-688`;
- `inlays.ts:69-85`;
- `hostBridge.ts:560-617`;
- `nativeImport.ts:302`;
- `util.ts:94-108, 264-331`;
- `AssetInput.svelte:169-207`;
- `en.ts:5011`.

## Acceptance-criteria walk (gates.md, Gate 1)

| Criterion | Result |
|---|---|
| Premises re-opened | 20/20 match (E9). Inherited claims are labelled |
| Invariants | I1-I4 and I6-I12 coherent with source. I5 dropped with a valid reason |
| Acceptance scenarios | S1-S12 cover the five brief scenarios and the seam. S13 fails G1 |
| Stage coherence and serialization | S → G0 → K → A → B → C coherent. #1154 and #1174 named. F9 recorded |
| Test labels | Correct apart from G6. PB1 and SF1-SF3 and SF6 are valid reproducers by construction on `f2133bca9` (reasoning) |
| Mutants | One rule each and meaningful. Add the G1 knob/meter mutants and the G4 short-read guard |
| Device rows per stage | Listed per stage. B's and C's rows depend on console output that is stripped (G1) |
| MC-6605 placement | Before B merges: correct. Measurement path missing (G1) |
| Rulings | MC-6600..6607 and MC-6609 applied. The second MC-6603 clarification is not yet reflected (G2). No invented product decision found |

## Simpler path (MC-777, advisory)

- r3 already takes the structural simplification: the stateless fill reuses today's finish, keep-existing, abort and sweep code, and drops the slot and the hold.
- The remaining complexity (capture plus mapping) comes from the WebView chooser hiding URIs behind `File` objects. Removing it would need a native picker, which MC-5480/MC-6601 rule out (round 1).
- None found beyond r3's shape.

## Rebuttals from the previous round

None: r3 answered round 1 by applying its findings, not by rebutting them.

## Commands and artifacts

- Read-only commands:
  - `git -C <worktree> log --oneline -1` (f2133bca9);
  - `git -C <worktree> status --short` (only the mc file);
  - PowerShell `Get-Content`/`Select-String` on registry sources (`tauri-plugin-fs-2.6.0/src/{commands,error}.rs`, `libc-0.2.191/src/unix/{linux_like/android,bsd/apple}/mod.rs`, `sha2-0.11.3/src/sha256.rs`, `Cargo.toml`);
  - `Select-String` on `C:\Projects\RisuAI\node_modules\@rollup\plugin-strip\dist\cjs\index.js`;
  - Grep/Read on the worktree files in E9, plus `vite.config.ts`, `commitMeter.ts`, `measureFlag.ts`, `tauriDurableWrite.ts`, `tauriChunkFake.ts`, `tauriFsFake.ts`;
  - Grep of `src` for `risu-measure|pieceBytes` and `app_fs_sweep_write_temps`.
- No repository writes and no index operations. Artifact: this report file only.
