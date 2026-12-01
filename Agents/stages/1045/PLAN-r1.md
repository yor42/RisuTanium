STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #1045 plan r1: native .bin import without the page walk

## Summary
- On a native route (Android content link, desktop path arm; MC-6452) the Rust listing replaces `indexBackupEntries`. The listing runs where the walk runs today, before the scale question, so the job stays open across the encryption, end and database checks, the scale question, the database decode and the left-out question.
- The page builds `backupEntries`/`backupNames` from the listing rows (headerLength = 8 + nameLength; names through `routingName` = `decodeEntryName`). Release keeps the identity check and adds a targeted header check (MC-6451): first, last, every short-named entry (database, cold units, every name a marker could be), every inlay part, and 16 random entries, each re-read from the page's own File. MEASURE builds also run the full walk and the entry-by-entry cross-check.
- Any disagreement or refusal closes the job and runs today's JS route over the same file: full walk, then today's refusals and messages. Nothing has been written at that point (MC-6450). Fallback cost = listing + header check + walk + JS copy.
- No Rust change. No new en.ts key. One PR, mostly `backuplocal.ts` (restore region), `nativeImport.ts` and a new `nativeListingCheck.ts`.
- Open product question Q1: the targeted set goes beyond MC-6451's parenthetical (all short-named entries). Recommended: include them.
- Reproducers are DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
- In scope: (1) skip the walk on every native route; (2) build the index from the listing; (3) the targeted header check; (4) MEASURE-only full walk and `crossCheckPage`; (5) move the native open/listing to the walk's position and add one outer exit that closes the job; (6) fallback per MC-6450; (7) a MEASURE knob for forced header mismatch and for skipping the MEASURE walk; (8) make the test fake's listing behave like Rust on a truncated tail.
- Out of scope: Rust listing speed (a body-skip optimization is a follow-up only if DV1/DV2 say so), routes with no native source (OS-opened desktop file, boot import, server/web: they keep the walk, MC-6452), the JS copy loop, the commit, #1154's copy slowdown, and inlay re-check at the point of use (the same gap exists today, see Risks).

## Approach and stages
One stage, one PR.

### 1. What the listing replaces
- Today: `indexBackupEntries` (backupContainer.ts:332-429) feeds the marker refusal (backuplocal.ts:2380-2383), the truncated and no-database refusals (2389-2402), the scan (2411), the scale question (2421), the Node oversize lists (2430-2440, Node only), `openNativeImport(entries)` (2552), `planNativeImport(entries, tooLarge)` (2576-2590), the JS pass (2605+) and the commit (`databaseEntry`, 3069-3080).
- New on a ready native listing: `entries[i] = { headerOffset: row.offset, nameLength, dataLength, headerLength: 8 + nameLength }`. `names` holds `routingName(row.name)` for every row with nameLength <= `BACKUP_INDEX_SHORT_NAME_BYTES` (64), the same subset the walk keeps (backupContainer.ts:404-408). `oversizeBodyBytes` names are never needed: the native gate requires a `tauri` store (backuplocal.ts:573-588) and the Node limit is null off Node (651-657). The plan adds `assetLimit === null` to the native gate as an explicit guard. `routingNames: string[]` is the same array `nativeNames` is today. The rows are folded into these structures page by page; release keeps no raw rows.
- The streaming checks run per page, with no read: ordinal continuity (as today), `offset` equal to the previous entry's end (first row at 0), and the marker name (`crossCheckPage`'s marker rule, kept). After the last page: status `end`, and the last entry's end equals the page File size (with no rows, the size is 0). Rust `truncated`, `overBound`, `sourceRead`, `badReply` or any other refusal: fallback (today's mapping, nativeImport.ts:420-449).
- Database presence: `hasDatabaseEntry` over the listing index. If there is none, the job is closed and the walk runs (`native route: no database listed`). The JS route then gives today's `backupFileEndsEarly` or `backupRestoreFailed` (MC-6450).
- Rust: no change needed. `read_page` (native_import.rs:912-966) frames entries the way the walk does (u32 LE lengths, header_end = pos + 8 + name_len). It answers `Truncated` for a header or body past size and `End` only at position == size. A name over 64 KiB is `overBound` (fallback; the walk accepts long names, so the JS route restores the file). A short read is `sourceRead` (fallback). It does no marker check and needs none: the page decodes every listed name. It has no marker-in-truncated-tail rule: a `truncated` listing falls back, and the walk then applies that rule (backupContainer.ts:418-423).

### 2. Targeted header check (MC-6451)
- Set (new module `src/ts/drive/nativeListingCheck.ts`, pure choice plus BinFile reads):
  (a) ordinal 0 and the last ordinal;
  (b) every entry with nameLength <= 64: the database, every cold-storage unit, and every 18- or 21-byte name, the only lengths that can decode to the marker (backupContainer.ts:36-47). The page consumes these by name (`scanBinForImport`, storeImport.ts:303-320). Q1 asks to confirm this;
  (c) every entry whose routing name parses as an inlay part (`parseInlayEntryName`, inlayBackupCodec.ts:51; 82-byte names, outside (b));
  (d) `NATIVE_HEADER_SAMPLES = 16` further ordinals, uniform without replacement from the rest, through an injected `random: () => number` (default `crypto.getRandomValues`-based). When fewer remain, all are taken. Tests inject a fixed sequence.
- Compared for each: an exact slice `[offset, offset + 8 + nameLength)` of the page's File. The read length must equal the request. `parseBackupEntryHeader` must give `ok`, the same nameLength, dataLength and headerLength, and a decoded name equal to the listed routing name and not the marker. A read that throws or comes up short counts as a disagreement (the walk then reports `backupFileUnreadable`).
- Reads go in offset order through one `createBlobWindowReader` of 256 KiB, filling only when the next target lies inside the window distance, so clustered short entries share reads. Cost: one slice per target or per cluster. In D1's file (17,076 entries, 17,070 assets) that is about 2 + 6 + 16 slices (E). A large stub-form library can have thousands of cold units (E, unmeasured). A MEASURE note records `native check: <n> headers, <reads> reads, <ms> ms` (counts and times only). The Cancel is honoured between reads.
- MEASURE only, after the release check: the full walk (`indexBackupEntries`, with the same 'check' progress) and `crossCheckPage(walk.entries, rows)` over the rows the MEASURE branch keeps. A difference falls back and hands the walk result to the JS route, so it is not walked twice. Note: `measure cross-check: agreed, <n> entries`. Knob `risu-measure-native-check` (new key, MEASURE-gated like `nativeIdentityKnob`, nativeImport.ts:107-110,124-126): `header` forces the header check to disagree (note `native route: header differs (forced)`); `nowalk` skips the MEASURE walk for timing rows. The key is added to `MEASURE_MARKERS` (util/checkReleaseDist.mjs:14). The existing identity knob is unchanged.

### 3. New order on the native route (through the PONR)
1. Read-only, busy, store2 mode, `checkStore2Import`, `saveFirst`: unchanged (2302-2335).
2. Gate (moved up from 2544-2550): `nativeSource` set, no boot, `store2Target` not null, pipeline not `none`, `assetLimit === null`. `nativeOffered = true`. The 'none captured' note moves here.
3. `openNativeImport({source, file, cancelRequested, note, onProgress, random, measureWalk})`: open; `busy` refuses with `backupLoadWorkInProgress`, `refused('busy')`, never a fallback (now before any walk); the open refused gives fallback; job flag set; size and 8 windows; paged listing with streaming checks and progress `progress.bytes('check', cursor, size, language.rtbRestoreChecking(pct))` (existing key; a Cancel between pages ends `canceled`, job closed); `end`; the header check; MEASURE walk and cross-check. Result: `ready {job, entries, names, routingNames}` | `fallback {walk?}` | `busy` | `canceled`.
4. Ready: no walk; database presence (fallback if absent). Fallback: today's walk (2349-2402, or the MEASURE walk result) with all of today's refusals and messages.
5. Scan, scale question, database read (header re-check, binDatabaseStream.ts:852-869), left-out question, then (non-Tauri only) the tab hold. On the native route the job stays open (state `listed`) through all of these.
6. Inside the existing try: `guard.check` (hold only), held listing, `planNativeImport(job, routingNames, entries)`, then `lockCancel` (PONR, 2595). Unchanged.
- Job lifetime: `nativeJob` is hoisted to the outer scope and set at `ready`. An outer `try/finally` begins at step 3 and closes a still-held job on every exit (refused, declined, cancelExit, throw). The inner finally (3129-3133) keeps its close-first rule and nulls `nativeJob` after a `closed` answer, so the outer finally does nothing then. `busy` from a close (a copy still runs) leaves the flag set, as today. The flag and the startup sweep: a longer-held pre-copy job only makes the Rust temp sweep keep `assets` (lib.rs:385-397; it keeps more, never deletes more). The TS maintenance stop already holds through the `backupLoad` busy entry (maintenance.ts:92). Keep-alive keys on `copying` only (native_import.rs:288-299), so the dialogs hold no wake lock.
- Reload while a question is open: the Rust slot holds a `listed` job and the page is gone. On boot, `nativeImportAtBoot` closes `opened|listed|planned` at once with no card (nativeImport.ts:684-689). Nothing was written. Process death drops the slot.
- Progress: no new en.ts key. On a fallback the 'check' line starts again from 0 for the walk (see Risks).

## Failure and fallback behaviour
| Class | Detected by | Outcome | Message (shown by) | Note (counts only) |
|---|---|---|---|---|
| open refused, unavailable | open | fallback | none; JS route | `native route: open refused (r)` |
| busy | open | refused('busy') | backupLoadWorkInProgress | `native route: busy` |
| size or window mismatch | identity | fallback | JS route | as today |
| ordinal gap, offset not contiguous, first not 0 | streaming | fallback | JS route | `native route: listing differs at ordinal n (offset)` |
| marker name listed | streaming | fallback | walk: encryptedBackupRefused | `native route: marker name listed` |
| truncated, overBound, sourceRead, badReply | Rust | fallback | walk: EndsEarly, Unreadable or JS success | as today |
| end before the file's size | after end | fallback | walk: EndsEarly | `native route: listing ends early` |
| no database | page | fallback | walk: EndsEarly or RestoreFailed | `native route: no database listed` |
| header differs, read short or throws | header check | fallback | walk: per file | `native route: header differs at ordinal n (field)` |
| MEASURE cross-check differs | MEASURE | fallback (walk reused) | JS route | `native route: listing differs ...` |
| Cancel | any step | canceled, job closed | none | none |
| decline or refusal after ready | page | job closed by outer finally | today's | today's |

## Invariants and compatibility
- MC-081 chain, before (native route): W1, the page walk reaches the end with no marker and no truncation; W2, the listing agrees with W1 row by row (offset, lengths, marker); W3, Rust re-reads each planned header and compares lengths and name digest, with an fstat every 256 entries and at the end (native_import.rs:1102-1131,1244-1253); W4, inlays read at the indexed offsets; W5, `openedFileChanged` before inlays and commit; W6, the commit re-reads the database and cold headers (binReader.ts:107-121).
- After: L1, the Rust listing frames [0, size) to `end`, and size plus 8 windows match the page File; L2, the page checks contiguity and the end at file.size; L3, the page decodes every listed name, and the marker gives fallback; L4, re-reading every short-named header (all names a marker could have) from the page's own File catches a marker whose listed name bytes are wrong; L5, first, last, database, cold units, inlays and 16 random headers agree; L6 (MEASURE), full walk agreement; then W3 to W6 unchanged. The no-write-before rule holds: every L-step precedes `lockCancel` and `assetDeletionSettled`.
- What a listing defect could do, by step: a wrong name at a marker-length entry is caught by L4. A miscount or early end is caught by L2. A wrong length at one entry either breaks contiguity (L2) or, when it is compensated (nameLength+1 with dataLength-1), shows only if L5 or L6 samples that entry. An undetected compensated error at an asset gives a wrong asset key or body. Rust's own W3 cannot see it, because W3 compares against its own listing. Residual risk: a deterministic Rust framing bug that stays contiguous. It is covered by the shared vectors (Rust t7 native_import.rs:1826 and the TS equivalence test T10) and by the MEASURE rows. Accepted under MC-6451, which dropped the release-wide cross-check.
- The commit still reads the database from the page File at the listed offset after `openedFileChanged` (3070-3080), with a header re-check, so a wrong database offset fails before any write (L5) or at decode (2465-2483).
- Unchanged: MC-5410 (assets before the commit, no journal), MC-5482 (no resume record), the busy-never-fallback rule, the job-flag contract (nativeImport.ts:7-14), the identity check, and MC-175/223/350 (no format or storage change; .bin bytes are only read). MC-697: no rewrite.

## Acceptance scenarios
A1: a release build on Android with a native link calls the walk zero times and commits through the native copy. A2: the same for the desktop path arm. A3: the listing and header check precede the scale question; the slot is `listed` while the question is open. A4: each fallback class in the table runs the walk once and ends with today's message or a JS commit, with nothing written before. A5: marker (whole, BOM, in the truncated tail, hidden by wrong listed name bytes), a truncated file and a file with no database each end with today's message and no write. A6: every pre-PONR exit after a ready listing (scale decline, left-out decline, decode failure, Cancel, throw) closes the job, clears the flag and leaves the slot `none`. A7: a `listed` job left by a reload is closed at boot with no card. A8: MEASURE runs the walk and the cross-check, and a compensated difference falls back; `nowalk` skips the walk; `header` forces a fallback; release reads neither knob. A9: routes with no native source still walk. A10: the listing index equals the walk index on the shared vectors and binGoldens.

## Required tests
Classes: R = regression reproducer; G = compatibility guard (may pass before and after); N = new-rule guard (fails on the base because the base takes another route; not reproducer evidence); D = diagnostic. Route tests run in `nativeImportRoute.svelte.test.ts` with a hoisted `measureFlag` mock (default false) and a counting wrapper over `indexBackupEntries` (`vi.mock('src/ts/drive/backupContainer', importOriginal)`). Fixtures: `binGoldens/native-copy/vectors.bin` (built by `nativeCopyVectors.ts` with the exporter's framing, MC-329); marker and truncated variants are framed the same way. A truncated file is the vectors cut inside the last entry (as a short download); a marker entry is an `encryption.risudat` entry as an account-sync backup carries it.

| id | scenario | class | pre-fix base (origin/main 2cd9cd5ef) and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 contentUri, MEASURE false: walk calls 0, native copy, committed | R, DESIGNED, NOT DEMONSTRATED | walk counter 1, `expected 1 to be 0` | vectors |
| T2 | A2 desktop path (TD1 setup) | R, DESIGNED, NOT DEMONSTRATED | as T1 | vectors |
| T3 | A3: mark `native:native_import_list` before the scale question (scale hook), slot `listed` and flag true at the question | R, DESIGNED, NOT DEMONSTRATED | at the question the slot is `none` and no list mark exists | vectors; scale hook (optional `confirmScale` on Store2ShellBox or the alert mock) |
| T4 | A6, scale declined after ready: close called, slot none, flag false, 0 writes | R, DESIGNED, NOT DEMONSTRATED | `native_import_open_uri` absent before the decline | vectors |
| T5 | A6: left-out declined, decode throws (database body tampered in the page File only), Cancel at the database read, throw in the held listing | N (Cancel at list: G, existing T15) | before: no job open at those exits | vectors |
| T6 | A5: listing names a 16-byte non-database entry `database.risudat` and the real database another same-length name: fallback, JS commit | N | before: native copy runs (names are not cross-checked) | vectors + one hand-placed 16-byte entry |
| T7 | A5: an inlay part's listed name changed to another hash: fallback; the inlay is stored under the file's id | N | before: native route, wrong hash | arrangeVectorsWithInlay |
| T8 | A5 hidden marker: the file holds a marker entry; the listing reports other bytes of the same length: fallback, walk, encryptedBackupRefused, 0 writes | G (before: the walk refuses first) | passes before | vectors + marker |
| T9 | A5: marker in the truncated tail, plain truncation, no database: fallback then today's message | G | passes before | cut vectors; vectors without the database |
| T10 | A10: `indexOfNativeListing(rows)` equals `indexBackupEntries` (entries and names) on vectors.bin and each binGoldens/*.bin, rows built by an independent framer; names of 63/64/65 bytes; BOM names | G | n/a (new function), cannot fail before | goldens + synthetic |
| T11 | streaming checks: first offset not 0, a gap, end before size (`endEarly` fake knob), ordinal gap, marker listed (existing T14 kept) | N/G | gap and endEarly: before, the walk refuses or the cross-check differs | vectors |
| T12 | header check unit: set choice (first, last, short, inlay, 16 random, fewer remain, injected random), compare fields, short read, throw, Cancel between reads, offset order | N | new module | synthetic framed bytes |
| T13 | MEASURE: walk 1 and agreement note; compensated nameLength+1/dataLength-1 at an unsampled asset gives fallback with no second walk; `nowalk` gives walk 0; `header` forces fallback | N | before: MEASURE runs the walk before the open, no knob | vectors |
| T14 | knob parse: release ignores `risu-measure-native-check` | G-style unit | new | none |
| T15 | A7: `nativeImportAtBoot` closes `listed` with no card (nativeImport.test.ts:427 kept) | G | passes before | fake slot |
| T16 | A9: OS-opened desktop file and the no-capture pick: walk 1, no native call (TD4, S21 extended with the counter) | G | passes before | vectors |
| T17 | fake fidelity: the fake lists a cut file as `truncated` like `read_page` | D | the fake answers `end` today | cut vectors |
| T18 | existing openNativeImport, plan, copy and route tests adapted (notes may change wording for contiguity) | G | pass before | as today |

Vitest files: `src/ts/drive/tests/nativeImportRoute.svelte.test.ts`, `nativeImport.test.ts`, new `nativeListingCheck.test.ts`; helpers `nativeImportFake.ts` (truncated status, `endEarly` knob), `store2ShellStub.ts` (optional scale hook). Run them plus `pnpm check`. Cargo: no Rust change, so none is required. The implementing session should run `cargo test native_import` once as premise evidence for the End/Truncated semantics (t7_* at native_import.rs:1826-1912).

## Mutants to kill
| M | breaks | must fail |
|---|---|---|
| M1 | the walk still runs on a ready listing | T1, T2 |
| M2 | the MEASURE walk is ungated (runs in release) | T1 |
| M3 | listing placed after the scale question (old position) | T3, T4 |
| M4 | the outer finally is removed | T4, T5 |
| M5 | the marker decode on listed names is dropped | T11 (T14 BOM marker) |
| M6 | marker-length (short) entries are left out of the set | T8 |
| M7 | the database is left out of the set | T6 |
| M8 | inlay parts are left out of the set | T7 |
| M9 | the last-end == size check is dropped | T11 endEarly |
| M10 | `truncated` is treated as `end` | T9, T17-backed route case |
| M11 | the name compare is dropped (lengths only) | T6, T7, T12 |
| M12 | the injected random is ignored | T12 |
| M13 | the MEASURE cross-check is skipped | T13 |
| M14 | the knob is read in release | T14 |
| M15 | `headerLength = 4 + nameLength`, or the names cutoff is `< 64` | T10 |
| M16 | `busy` falls back | existing T17/TD3 busy |
| M17 | no database is refused directly instead of falling back | T9 |

## Risks and trade-offs
- Weaker identity than today. Release no longer proves the whole file; MC-6451 accepted this. Residual: a contiguous, compensated Rust framing error at an unsampled asset entry.
- Header-check cost scales with short-named entries (Q1). If DV1/DV2 show it above about 25 % of the walk it replaced, take that back to the maintainer.
- Listing speed is unmeasured alone. `read_page` reads a 256 KiB window at each header miss, so files of small entries are read almost whole. The gain is the walk (SP3 at most 35.8 s on 1.46 GiB, n=1), not a whole read. If DV2 shows the listing slow, a Rust body-skip follow-up is the option.
- The job is held across user dialogs (minutes). Effects found: the temp sweep keeps more, there is no wake lock, and a reload closes the job at boot. The content link stays open for longer.
- The fallback restarts the 'check' line, and a bad file pays listing + check + walk.
- The inlay bytes are read after the copy with no header re-check. The same gap exists today; L5 covers the listing-time state.
- Shared files and merge order: #1131 A edits `backuplocal.ts` (export region only) and `checkReleaseDist.mjs` likely; #1131 B none expected (E); #1154's fix is not planned yet (only findings merged at 2cd9cd5ef). It may touch `native_import.rs`, `asset_batch.rs` and `nativeImport.ts` (`runNativeCopy`), plus `checkReleaseDist.mjs`. There is no semantic dependency. Rule: whichever merges second rebases on origin/main, resolves by region (#1045 owns `restoreFile` pre-PONR and the pre-copy driver; others own export and copy), and re-runs the four vitest files and `pnpm check`. `MEASURE_MARKERS` is one line, so expect a trivial conflict. Recommended order: #1045 before #1154's fix, because the new module keeps `nativeImport.ts` edits small.

## Device and PC rows (synthetic only; lane A queues; this session runs none)
- DV1 Note 9, MEASURE build, knob `nowalk`, spike.bin (sha 9FEC7322..., 1,563,824,386 B, 17,076 entries; D1): ring stamps from pick to `native listed` to `native check` to the scale question; accept-to-question and the whole import; n=3. Compare with SP3 (walk at most 35.8 s) and D1. End: assets 17,070, tmp 0, missing 0, extras 0.
- DV2: the same on the D4 file (150,070 assets, 617.5 MiB): listing cost for many small entries.
- DV3 forced mismatch: MEASURE, knob `header` (exists after this PR; no other knob needed): note, walk, JS copy completes, no `copy started` note; counts as DV1.
- DV4 MEASURE default: `measure cross-check: agreed, 17076 entries`.
- DV5: reload (CDP `location.reload()`) while the scale question is open: no reattach card, slot closed, tmp 0, assets unchanged; the repeat pick restores.
- PC1, Windows desktop path arm, desktop sandbox profile, synthetic .bin: `nowalk`: no `walked` note, native commit, asset count; `header`: JS fallback commit.

## Expected files
`src/ts/drive/backuplocal.ts` (restoreFile pre-PONR region, about 80 lines moved or changed, E); `src/ts/drive/nativeImport.ts` (openNativeImport deps and result, streaming fold, knob); new `src/ts/drive/nativeListingCheck.ts` (about 150 lines, E); `util/checkReleaseDist.mjs` (one key); tests as listed. Not edited: Rust, en.ts and locales, storeImport.ts, backupContainer.ts.

## Premises
- P1 V REOPENED: walk position and consumers, backuplocal.ts:2337-2440; native open inside the try after the hold, 2526-2590; PONR 2595; finally close 3129-3133.
- P2 V REOPENED: tab hold and pre-copy `guard.check` are skipped on Tauri (2496, 2537, `releaseExclusiveHold &&`), so on native routes today the open follows only saveFirst and the questions. The brief's "after the hold and guard" holds only off Tauri.
- P3 V REOPENED: `read_page` rules (native_import.rs:912-966); copy header re-check and fstat (1102-1131, 1244-1253); no marker logic in Rust.
- P4 V REOPENED: walk rules, name subset, marker-length bound (backupContainer.ts:36-47, 332-429); `routingName` equals the walk decode (nativeImport.ts:300-304; backupContainer.ts:117-119,178).
- P5 V REOPENED: boot closes `opened|listed|planned` (nativeImport.ts:671-697); sweep and keep-alive keys (lib.rs:385-397; native_import.rs:288-304; maintenance.ts:92).
- P6 V REOPENED: database header re-check before any write (binDatabaseStream.ts:852-869; storeImport.ts:265-288); cold headers at the commit (binReader.ts:107-121,154-160).
- P7 V REOPENED: test fake lists a cut file as `end` (nativeImportFake.ts:91-109, 239-245); `listTamper`, `truncateAfter`, `before` hooks exist.
- P8 E: vitest runs with MEASURE true unless mocked (inferred from nativeImport.test.ts:181 needing it and importPhaseMarks.svelte.test.ts:8-14 mocking it).
- P9 E: the native gate (`tauri` store) excludes a Node asset limit; made explicit by `assetLimit === null`.
- P10 E: header-check slice cost on Android WebView, cold-unit counts in real files, listing time alone.
- P11 INHERITED FROM SIZING: MC-081, MC-5410, MC-5482, MC-5485..5488 content; SP3 and D1/D4/D5/D6 figures (spot-read at Findings-2026-11-30 lines 52-60 and Findings-2026-12-01 lines 30-83); #1131 file list (PLAN.md:75-90); #1154 merged as findings only (git log 2cd9cd5ef).

## Open items
- Q1 (product, scope of the MC-6451 check): the targeted set adds every short-named entry (database, cold units, any marker-length name) to the parenthetical's database, inlay parts, first, last and a few random. That is a real check of everything the page reads by name, and it makes the marker rule independent of Rust's name bytes, but in a large stub-form library it can mean thousands of small reads. Recommended: include them, measured in DV1/DV2 with the 25 % stop rule. Alternative: only the parenthetical plus 16 random, leaving cold-unit mismatches to fail at the commit, after the copy, with the changed-file message and no fallback.
- No en.ts key. The marker in the listing goes to the walk rather than a direct refusal, as MC-6450 says; not asked again.
- Gate 1 should check the outer-finally structure against the "exactly one message" contract (backuplocal.ts:2516-2522), and whether `crypto.getRandomValues` is available in every page context (it is used elsewhere; not checked here).
