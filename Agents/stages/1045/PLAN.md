# #1045 plan r2: native .bin import without the page walk (after Gate 1 round 1 [REJECT])

## Summary
- On a native route (Android content link, desktop path arm; MC-6452) the Rust listing replaces `indexBackupEntries`. The open, identity check and listing move up to where the walk runs today, before the scale question.
- Release keeps the identity check and adds the targeted header check of MC-6451 as read by MC-6453: first, last, every short-named entry (<= 64 bytes), every inlay part, and 16 random entries, each re-read from the page's own File. MEASURE builds also run the full walk and the entry-by-entry cross-check.
- Every JS fallback is walk-backed (F1, Orchestrator ruling 1). A disagreement before `ready` closes the job and walks as today. A plan refusal after `ready` walks and requires the walk to equal the listing index: equal goes to the JS pass; a walk refusal gives today's message; a difference refuses before any write with `backupFileUnreadable`.
- Simpler path adopted (ruling 3): the existing inner `try` starts at the native gate, so its finally stays the only post-ready close site. Source shows this is safe (see Approach 4). One consequence: a throw on the picker path now shows a message. It is listed under Open items for confirmation, not as a product question.
- Tests use a padded producer-framed fixture in which every target is interior, unsampled and away from first and last. A mocked `nativeSampleRandom` makes the sample deterministic at route level. A hoisted MEASURE box decides each test's mode (F2-F4).
- No Rust change, no new en.ts key. Reproducers are DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
- In scope:
  1. Skip the walk on every native route.
  2. Build the index from the listing.
  3. The targeted header check (MC-6451/6453).
  4. MEASURE-only full walk and cross-check.
  5. Move the open/listing to the walk's position and the inner `try` start up with it.
  6. Walk-backed fallbacks (MC-6450, ruling 1), including the plan-refusal path.
  7. MEASURE knob `risu-measure-native-check` (`header` forces a header mismatch; `nowalk` skips the MEASURE walk).
  8. Test fake fidelity: a cut file lists as `truncated`, plus an `endAfter` control.
- Out of scope:
  - Rust listing speed (a body-skip follow-up only if DV1/DV2 ask for it).
  - Routes with no native source (OS-opened desktop file, boot, server/web keep the walk, MC-6452).
  - The JS copy loop, the commit, #1154's copy speed.
  - An inlay header re-check at use (the same gap as today).
  - A file changed during the dialogs, beyond today's checks (Risks, F6).

## Approach and stages
One stage, one PR.

### 1. The listing index (unchanged from r1, Gate 1 did not refute it)
- Each row folds into `{ headerOffset: offset, nameLength, dataLength, headerLength: 8 + nameLength }`.
- `names` holds `routingName(row.name)` for each row with nameLength <= `BACKUP_INDEX_SHORT_NAME_BYTES` (64). `routingNames: string[]` holds every row.
- Streaming checks per page, with no reads:
  - ordinal continuity;
  - offset equals the previous end (the first row at 0);
  - a listed marker name (`crossCheckPage`'s marker rule).
- After the last page: status `end`, and the last end equals `file.size`. `truncated` gets its own note (`native route: listing truncated`, kept), distinct from `native route: listing ends early`. Rust refusals map as today (nativeImport.ts:449-452).
- Database presence: openNativeImport takes a dep `hasDatabase(entries, names)`, which is `hasDatabaseEntry` from storeImport.ts:327 passed in by `restoreFile`, so no import cycle. With no database it returns `fallback` through its own `leave`, which closes the job. `restoreFile` then never holds a token closed elsewhere (F7c).
- Native gate (moved up): `nativeSource` set, no boot, `store2Target` not null, pipeline not `none`, plus `assetLimit === null` as an explicit guard (the `tauri` store requirement already implies it).

### 2. Targeted header check (new `src/ts/drive/nativeListingCheck.ts`)
- Set:
  - (a) ordinal 0 and the last;
  - (b) every nameLength <= 64 (the database, cold units, and every 18/21-byte name that could be the marker);
  - (c) every row whose routing name parses as an inlay part (`parseInlayEntryName`);
  - (d) `NATIVE_HEADER_SAMPLES = 16` from the remaining ordinals ascending, by a partial Fisher-Yates: for i < k, j = i + floor(random() * (n - i)), swap, take the first k. When fewer remain, all are taken.
- `random` comes from the exported `nativeSampleRandom()` in the same module (a `crypto.getRandomValues` draw). nativeImport.ts imports it across modules, so a route test can `vi.mock('src/ts/drive/nativeListingCheck', importOriginal)` with `nativeSampleRandom: () => 0`. Then (d) is the 16 lowest-ordinal candidates. No test-only export. Unit tests call `checkListedHeaders(file, rows, { random })` directly.
- The module imports only backupContainer.ts (`parseBackupEntryHeader`, `createBlobWindowReader`) and inlayBackupCodec.ts. It receives decoded routing names, so it never imports nativeImport.ts.
- Compare for each target: an exact slice `[offset, offset + 8 + nameLength)` of the page File, with the read length equal to the request. Then `parseBackupEntryHeader` must be `ok` with the same nameLength, dataLength and headerLength, and a decoded name equal to the listed routing name and not the marker. Names over 64 bytes compare as bytes, because the parse skips them only above its own `maxNameBytesToDecode` and the check passes Infinity. A short read or a throw is a disagreement.
- Reads go in offset order through one 256 KiB window reader, so clustered short entries share reads. Cancel is honoured between reads.
- MEASURE note: `native check: <n> headers, <reads> reads, <ms> ms` (counts and times only).
- MEASURE only, after the release check: `deps.measureWalk()` (the page's walk helper with 'check' progress), then `crossCheckPage(walk.entries, rows)` plus a names-map comparison. Agreement gives the note `measure cross-check: agreed, <n> entries`, and the walk result rides on `ready`. A difference answers `fallback {walk}`, so the walk is not repeated.
- Knob: `risu-measure-native-check`, MEASURE-gated like `nativeIdentityKnob` (nativeImport.ts:106-125). `header` forces a disagreement (note `native route: header differs (forced)`). `nowalk` skips the MEASURE walk. The key joins `MEASURE_MARKERS` (util/checkReleaseDist.mjs).
- F7b: a throw from `measureWalk` while `cancelRequested()` is true maps to `canceled` before `refusalOf`, not to `fallback`.

### 3. Walk helper and the plan-refusal rule (F1, ruling 1)
- Today's walk block (backuplocal.ts:2349-2404) becomes a local `walkAndJudge()` with unchanged behaviour:
  - 'check' progress;
  - a Cancel gives `cancelExit`;
  - a throw gives `backupFileUnreadable`;
  - a marker gives `encryptedBackupRefused`;
  - a truncated tail, or entries with no database, gives `backupFileEndsEarly`;
  - an empty file gives `backupRestoreFailed`.
  It returns either an end or `{ entries, names }`. Used (i) on every route without a ready listing, reusing a MEASURE walk handed back by `fallback {walk}`, and (ii) after a plan refusal.
- Plan refusal after `ready` (`planNativeImport` answers `fallback`; it has closed the job itself, nativeImport.ts:489-495, 524-526). `restoreFile`:
  1. nulls `nativeJob`.
  2. Takes the MEASURE walk from `ready` if one exists, or calls `walkAndJudge()`. A refusal returns that end and message.
  3. Requires `sameIndex(walk, listing)`: equal length, equal `headerOffset/nameLength/dataLength/headerLength` per ordinal, and equal `names` maps.
  4. If they differ: note `native route: plan fallback walk differs, <walk n> vs <listed n> entries, first at ordinal <k>` (counts only), `alertError(language.backupFileUnreadable)`, `refused()`. If equal: proceed to the JS pass over the same arrays, which are then walk-proven.
  - No dialog is re-run. All of this precedes `lockCancel` (backuplocal.ts:2594) and `assetDeletionSettled` (2603).

### 4. Order and job lifetime (Simpler path adopted)
1. Read-only, busy, store2 mode, `checkStore2Import`, `saveFirst`: unchanged (2302-2336). Then `assetLimit` (2344).
2. Declarations hoisted: `releaseExclusiveHold`, `releaseDbWriteLock`, `restoreInstalled`, `writeLockStaysClosed`, `nativeJob`. The existing `try` (today at 2531) now opens here, and its catch and finally are unchanged.
3. Native gate. `openNativeImport({source, file, cancelRequested, note, onProgress, hasDatabase, measureWalk})`. Results:
   - `busy`: `backupLoadWorkInProgress`, `refused('busy')`.
   - `canceled`: `cancelExit`.
   - `ready {job, entries, names, routingNames, walk?}`: `nativeJob = job`.
   - `fallback {walk?}`: go to `walkAndJudge`.
4. Scan, scale question, (Node-only oversize: unreachable on native), database decode, left-out question, then the tab hold (non-Tauri only).
5. `guard.check` (hold only), held listing, `planNativeImport`, the F1 rule, `lockCancel`. The rest is unchanged.
- Why moving the `try` start is safe, from source:
  - The catch shows `backupRestoreFailed` only when `restoreInstalled` is false. `restoreInstalled` is set only after a `landed` commit (3095).
  - `bootEnd` stays `{kind:'cancelled'}` until `commitBootImport` (3037), which is after the PONR. So both branches are inert before the PONR and give `ended('failed')`.
  - In the finally, `releaseDbWriteLock` is acquired only after the PONR (3031). `releaseExclusiveHold` is null until 2504, and released if set, as today; nothing ran between its acquisition and today's `try`. `nativeJob` is closed first.
  - Every `return refused()/cancelExit()/declined()` inside the moved region keeps its value and message.
  - Single close site: openNativeImport and planNativeImport close on their own refusals as today. After `ready`, only the inner finally closes. The r1 double close (F7a) is gone. A close answering `busy` keeps the flag set (unchanged).
- Consequence: an unexpected throw between the gate and today's `try` start, for example from `scanBinForImport`, `confirmImportScale`, `confirmLeftOut` or the lock acquisition, now hits the catch.
  - Today, on the `input === null` path, the wrapper shows the same message (3149-3153). On the picker `onchange` path the handler rejects with no message (3163-3173).
  - After: one `backupRestoreFailed` on both paths, and the end carries `target` and facts instead of `unfinished`.
  - It matches the "exactly one message" contract (2519-2525). See Open items O1.
- A reload while a question is open leaves a `listed` job. `nativeImportAtBoot` closes `opened|listed|planned` with no card (nativeImport.ts:671-697). Keep-alive keys on `copying` only. The sweep keeps more while the slot holds a job (inherited P5).

## Failure and fallback behaviour
| Class | Detected by | Outcome | Message | Note (counts only) |
|---|---|---|---|---|
| open refused, unavailable | open | fallback, walk | JS route | `open refused (r)` |
| busy | open | refused('busy') | backupLoadWorkInProgress | `busy` |
| size or window mismatch | identity | fallback, walk | JS route | as today |
| ordinal gap, offset gap, first not 0 | streaming | fallback, walk | JS route | `listing differs at ordinal n (offset)` |
| marker listed | streaming | fallback, walk | encryptedBackupRefused | `marker name listed` |
| `truncated` | Rust status | fallback, walk | backupFileEndsEarly | `listing truncated` |
| overBound, sourceRead, badReply | Rust | fallback, walk | per walk | as today |
| end before file.size | after end | fallback, walk | EndsEarly or JS success | `listing ends early` |
| no database | hasDatabase dep | fallback, walk | EndsEarly or RestoreFailed | `no database listed` |
| header differs, short read, throw | header check | fallback, walk | per walk | `header differs at ordinal n (field)` |
| MEASURE cross-check differs | MEASURE | fallback, walk reused | per walk | `listing differs ...` |
| Cancel (incl. during MEASURE walk) | any | canceled, job closed | none | none |
| **plan refused after ready** | planNativeImport | walk; equal: JS pass | walk refusal: today's; equal: JS route | `plan refused (r)` / `over bound (plan)` |
| **plan refused, walk differs** | sameIndex | refused before any write | backupFileUnreadable | `plan fallback walk differs, a vs b entries, first at ordinal k` |
| decline, refusal or throw after ready | page | job closed by the inner finally | today's (a throw: backupRestoreFailed) | today's |

## Invariants and compatibility
- MC-081 chain after the change, on the native route:
  - L1: the Rust listing frames [0, size) to `end`; size and 8 windows match.
  - L2: contiguity and end == file.size.
  - L3: every listed name is decoded, and the marker falls back.
  - L4: every short header is re-read from the page File (all marker-length names, so marker detection does not rest on Rust's name bytes).
  - L5: first, last, inlays and 16 random headers.
  - L6: MEASURE full walk.
  - W3-W6 unchanged (Rust per-entry re-check and fstat, inlays at indexed offsets, `openedFileChanged`, the commit's database and cold header re-checks).
  - Every L-step and the F1 walk precede `lockCancel` and `assetDeletionSettled`.
- Every JS pass now runs over a walk-proven index (fallback before `ready`: walk; after: walk plus `sameIndex`). The JS pass's per-entry re-check then only sees in-place changes, as today.
- Residual (MC-6451 trade-off): a contiguous, compensated Rust framing error at an unsampled long-named entry on a path that reaches the native copy. Covered by the shared vectors (Rust t7_*, TS T10) and the MEASURE rows.
- Unchanged:
  - MC-5410, MC-5482;
  - busy never falls back;
  - the job-flag contract (nativeImport.ts:7-14) and the identity check;
  - MC-175/223/350: no format or storage change, and .bin bytes are only read;
  - MC-697: no rewrite.
  - No en.ts key, so MC-058 is not engaged.

## Acceptance scenarios
- A1/A2: a release build, Android link and desktop path, calls the walk 0 times and commits through the native copy.
- A3: the listing and header check precede the scale question; the slot is `listed` at the question.
- A4: each pre-ready fallback class walks once, with today's message or a JS commit and nothing written before.
- A5:
  - (i) a marker (whole, BOM, cut tail, hidden by wrong listed bytes), a cut file and a file with no database each give today's message and no write;
  - (ii) a database, cold-unit or inlay listing error gives fallback.
- A6: every pre-PONR exit after `ready` (scale decline, left-out decline, decode failure, Cancel, throw) closes the job, clears the flag and leaves the slot `none`.
- A7: a reload-left `listed` job is closed at boot.
- A8: MEASURE walks and cross-checks; a compensated error at an unsampled entry falls back with no second walk; `nowalk` gives walk 0; `header` forces a fallback; release reads no knob; a Cancel in the MEASURE walk is `canceled`.
- A9: routes with no native source still walk.
- A10: the listing index equals the walk index on the vectors and goldens.
- A11: a plan refusal after `ready` walks once. When the walk agrees, the JS route commits. When it differs, the restore is refused with backupFileUnreadable and 0 writes. When it refuses, today's message is shown.
- A12: a pre-PONR throw on the picker path shows exactly one message.

## Required tests
Classes: R = regression reproducer; G = compatibility guard (may pass before and after); N = new-rule guard (fails on the base because the base takes another order; not reproducer evidence); D = diagnostic. Pre-fix base: origin/main 2cd9cd5ef.

Harness, in `nativeImportRoute.svelte.test.ts`:
- A hoisted `measureBox = { on: true }` mocks `src/ts/process/memory/measureFlag` with `importOriginal` spread and `get MEASURE() { return measureBox.on }`. This is the existing pattern in exportReadAheadKnob.test.ts:41-42. The default stays true, so existing note assertions (T18) keep working; `beforeEach` resets it.
- Mode **REL**: `measureBox.on = false`. Assertions are on outcomes only (walk counter, fake `calls`, slot, flag, page writes, `shell.commits`, alerts), never notes.
- Mode **NW**: MEASURE true, `risu-measure-import` on (already set at line 749), knob `nowalk`. The release checks run with notes visible and no MEASURE walk to hide them (F4.2).
- Mode **MW**: MEASURE true, no knob.
- A counting wrapper over `indexBackupEntries` (`vi.mock('src/ts/drive/backupContainer', importOriginal)`, with a `throwNext` flag).
- `nativeSampleRandom` is mocked to `() => 0`.

Fixtures (MC-329):
- `vectors.bin` (13 entries).
- New **padded** `buildPaddedVectorBin()` in `nativeCopyVectors.ts`. It reuses that module's `entryHeader`, `patterned` and `databaseEntry` (`encodeRisuSaveLegacy`), so it is framed like the exporter, and `buildVectorBin` is untouched (its golden suite guards that). Layout, 28 entries:
  - 0: filler;
  - 1-20: fillers (producer-shaped `${hex64}.png`, 68 bytes, distinct bodies);
  - 21: inlay part `risu-inlay-<hash>-0.part`;
  - 22: `COLD_NAME` (53 bytes);
  - 23: an 18-byte asset `abcdefghijklmn.png`;
  - 24: `database.risudat`;
  - 25-27: fillers (27 last).
  - With random 0, (d) = ordinals 1-16. Unsampled: 17-20, 25, 26. Every target (21-24) is interior, outside (a) and (d), and stays outside (d) even when a mutant drops its rule (at least 16 lower fillers).
- Variants:
  - P-marker: 23 replaced by an `encryption.risudat` entry, as an account-sync backup carries it.
  - P-cut: cut inside entry 27, as a short download.
- For T5 the same bytes are tampered in `nativeFake.sources` and the page File (F3).

| id | scenario | class | pre-fix base and expected failure | fixture / mode |
|---|---|---|---|---|
| T1 | A1 contentUri: walk 0, native copy, commit | R, DESIGNED, NOT DEMONSTRATED | walk counter 1: `expected 1 to be 0` | vectors / REL |
| T2 | A2 desktop path (TD1 setup) | R, DESIGNED, NOT DEMONSTRATED | as T1 | vectors / REL |
| T3 | A3: `native:native_import_list` mark before the scale hook; slot `listed`, flag true at the question | R, DESIGNED, NOT DEMONSTRATED | no list mark and slot `none` at the question | vectors / REL |
| T4 | A6 scale declined after ready: close called, slot none, flag false, 0 writes | R, DESIGNED, NOT DEMONSTRATED | no `native_import_open_uri` before the decline | vectors / REL |
| T5 | A6: (a) left-out declined; (b) decode fails (database body tampered in source and page File alike); (c) Cancel at the database read; (d) throw from the held listing: each closes, slot none, flag false, 0 writes | N (base: no job is open at those exits) | open comes after them on base | padded / REL |
| T6 | A5(ii) database row listed dataLength-1, row 25 offset-1 nameLength+1 (contiguous): fallback, walk 1, JS commit, no `native_import_copy` | G (passes before: the base cross-check falls back on dataLength); mutant-killer for M6/M7 | passes before | padded / NW (note `header differs at ordinal 24 (dataLength)`) |
| T6b | A5(ii) cold unit listed under another uuid (same length): fallback, JS commit | N | base compares no names, takes the native route: no fallback, `native_import_copy` present | padded / NW |
| T7 | A5(ii) inlay name listed with another hash: fallback; the inlay stored under the file's hash | N | base routes inlays by listed names: native route, inlay under the listed hash | padded / NW |
| T8 | A5(i) hidden marker: P-marker, listing reports other 18 bytes at 23: fallback, walk, encryptedBackupRefused, 0 writes | G (the base walk refuses first) | passes before | P-marker / NW and REL |
| T9a | A5(i) cut file: note `listing truncated` and not `listing ends early`; backupFileEndsEarly; 0 writes | G | passes before for the message; the note is new | P-cut / NW |
| T9b | A5(i) no database (vectors without it): note `no database listed`, today's message | G | passes before | vectors minus db / NW |
| T11a | `endAfter` drops entry 27 (a filler) and answers `end`: fallback, walk 1, JS commit stores entry 27's bytes | G (passes before: count differs); mutant-killer for M9 | passes before | padded / REL |
| T11b | first offset not 0, an offset gap, an ordinal gap, a listed marker (T14 kept): fallback with the named note | N/G | base falls back on cross-check | vectors / NW |
| T12 | unit: set choice (a-d, fewer remain, injected random, Fisher-Yates positions), field compare, long-name byte compare, short read, throw, Cancel between reads, offset order, window sharing | N | new module | synthetic framed bytes |
| T13a | MW: walk 1, note `agreed, 28 entries`, native commit | N | base: walk before the open, no note | padded / MW |
| T13b | MW: compensated error at 17/18: fallback, walk count exactly 1, JS commit, no copy | G (passes before: the base cross-check falls back); mutant-killer for M13 | passes before | padded / MW |
| T13c | MW: Cancel during the MEASURE walk: `canceled`, job closed, walk 1, no fallback walk | N | no MEASURE walk on base | padded / MW |
| T13d | NW gives walk 0; knob `header` gives fallback with the forced note | N | no knob on base | vectors / NW |
| T14 | unit: release ignores `risu-measure-native-check` | G-style | new | none |
| T15 | A7 boot closes `listed` with no card (nativeImport.test.ts:427 kept) | G | passes before | fake slot |
| T16 | A9 OS-opened desktop file and the no-capture pick: walk 1, no native call | G | passes before | vectors / REL |
| T17 | fake fidelity: a cut file lists `truncated`; `endAfter` answers `end` | D | the fake answers `end` today | P-cut |
| T18 | existing open/plan/copy/route tests adapted (MW default) | G | pass before | as today |
| T19a | A11: `refuse.set('native_import_plan','overBound')` after ready: walk 1, no copy, JS commit | G (passes before: base walked before the open); mutant-killer for M18/M21 | passes before | padded / REL |
| T19b | A11: compensated error at 17/18 plus plan refused: backupFileUnreadable once, refused, 0 writes, slot none | N | base: cross-check falls back first, then JS commit, so it fails (`expected commits 1 to be 0`) | padded / REL |
| T19c | A11: plan refused and walk `throwNext`: backupFileUnreadable, 0 writes | N | base walk is before the open | padded / REL |
| T20 | A12: `confirmImportScale` throws on the picker (`onchange`) path: exactly one backupRestoreFailed, end `failed` | N | base: no alert (`expected 0 to be 1`) | vectors / REL |
| T10 | A10: `indexOfNativeListing(rows)` equals `indexBackupEntries` (entries, names) on vectors, padded and each binGoldens/*.bin; names of 63/64/65 bytes; BOM names | G | new function | goldens + synthetic |

Vitest files:
- `src/ts/drive/tests/nativeImportRoute.svelte.test.ts`;
- `nativeImport.test.ts`;
- new `nativeListingCheck.test.ts`;
- helpers `nativeImportFake.ts` (truncated status for a cut file, `endAfter`), `nativeCopyVectors.ts` (padded builder), `store2ShellStub.ts` (scale hook).

Run those, the native-copy vectors suite and `pnpm check`. There is no Rust change. Run `cargo test native_import` once as premise evidence for End/Truncated.

## Mutants to kill
| M | breaks | must fail |
|---|---|---|
| M1 | the walk still runs on a ready listing | T1, T2 |
| M2 | the MEASURE walk is ungated (runs in release) | T1 (REL) |
| M3 | listing placed after the scale question | T3, T4 |
| M4 | `try` start left at its old line (dialogs outside it, no close on decline) | T4, T5a, T5b |
| M5 | marker decode of listed names dropped | T11b (T14 BOM marker) |
| M6 | rule (b) removed | T8, T6, T6b |
| M7 | rule (b) skips the row listed as database | T6 |
| M7b | rule (b) keeps only 18/21-byte names | T6, T6b |
| M8 | rule (c) removed | T7 |
| M9 | end == file.size dropped | T11a |
| M10 | `truncated` treated as `end` | T9a (note) |
| M11 | name compare dropped (lengths only) | T6b, T7, T12 |
| M12 | injected random ignored | T12 |
| M13 | MEASURE cross-check skipped | T13b |
| M14 | knob read in release | T14 |
| M15 | `headerLength = 4 + nameLength`, or the names cutoff `< 64` | T10 |
| M16 | `busy` falls back | existing T17/TD3 busy |
| M17 | no database refused directly | T9b |
| M18 | plan fallback goes to the JS pass with no walk (r1 behaviour) | T19a, T19b, T19c |
| M19 | walk run but `sameIndex` dropped | T19b |
| M20 | Cancel in the MEASURE walk mapped to `fallback` | T13c |
| M21 | a MEASURE walk on `ready` not reused after a plan refusal (walks twice) | T19a variant in MW (walk count exactly 1) |

Each kill must be shown by running the named test against the mutant in scratch (MC-329 fixtures only).

## Risks and trade-offs
- Weaker identity than today (MC-6451 accepted). Residual: a contiguous compensated framing error at an unsampled long-named entry.
- Header-check cost scales with short-named entries (MC-6453). If DV1/DV2 show it above about 25 % of the walk it replaced, report that to the maintainer.
- Listing speed alone is unmeasured: `read_page` reads a 256 KiB window per header miss.
- A bad file now pays listing + check + walk, and the 'check' line restarts. A plan refusal pays one extra walk; it is rare (Rust bound or state errors).
- The job is held across dialogs: the sweep keeps more, there is no wake lock, a reload closes it at boot.
- F6: a file changed in place while a dialog is open. Today the post-dialog identity check would usually catch it before any write. After the change, the last page-side read before the PONR is the database decode. A later change is caught by Rust's fstat (every 256 entries) or by `openedFileChanged` at the commit, after some assets are written. This is the same class MC-5410 accepts for a change during the copy. Option not planned: re-run the 8-window sample before `planNativeImport` (cheap, but `native_import_sample` on a `listed` job is unverified).
- Inlay bytes are read after the copy with no header re-check (the same as today).
- Shared files and merge order (F5):
  - #1131 A edits `bootstrap.ts`, `store2/maintenance.ts`, `lib.rs`, `asset_batch.rs` and `native_import.rs` (`pub(crate)` only). #1131 B edits the URI arm, `lib.rs` and eligibility. #1131 does not edit `nativeImport.ts` and does not name `checkReleaseDist.mjs`. The only edited file the two share is `backuplocal.ts`, in different regions.
  - #1154's fix is not planned yet and may touch `nativeImport.ts` (`runNativeCopy`) and Rust.
  - Rule: whichever merges second rebases, resolves by region, re-runs the four vitest files and `pnpm check`, and **re-verifies P5** (the boot close, the `maintenance.ts` flag consumer, the `lib.rs` sweep hold), because #1131 A edits those lines.

## Device and PC rows (synthetic only; lane A queues; this session runs none)
- DV1: Note 9, MEASURE, `nowalk`, spike.bin (17,076 entries, D1). Stamps from pick to `native listed`, `native check` and the scale question; the whole import; n=3. Compare with SP3 and D1. End: assets 17,070; tmp, missing and extras 0.
- DV2: the same on the D4 file (150,070 assets).
- DV3: knob `header`: note, walk, JS copy, no `copy started`.
- DV4: MEASURE default gives `measure cross-check: agreed, 17076 entries`.
- DV5: reload during the scale question: no card, slot closed, tmp 0, the repeat pick restores.
- PC1: Windows path arm, sandbox profile: `nowalk` native commit; `header` JS fallback.

## Expected files
- `src/ts/drive/backuplocal.ts`: restoreFile pre-PONR region, the `walkAndJudge` helper, the moved `try` start, the F1 rule; about 120 lines moved or changed (E).
- `src/ts/drive/nativeImport.ts`: openNativeImport deps and result, fold, knob, Cancel mapping.
- New `src/ts/drive/nativeListingCheck.ts` (about 160 lines, E).
- `util/checkReleaseDist.mjs`: one key.
- Tests and helpers as listed.
- Not edited: Rust, en.ts and locales, storeImport.ts, backupContainer.ts.

## Finding dispositions
| F | disposition |
|---|---|
| F1 | ADDRESSED (adopted, ruling 1): walk-backed plan fallback with `sameIndex` and a refusal on difference (Approach 3, table rows, A11, T19a-c, M18/M19/M21). |
| F2 | ADDRESSED (fixed): a padded producer-framed fixture with interior unsampled targets; the route seam is the cross-module `nativeSampleRandom` mock; mutants restated (M6, M7, M7b, M8, M13). |
| F3 | ADDRESSED (fixed): T5b tampers the database body in both the fake source and the page File, so identity agrees and the decode fails page-side. |
| F4 | ADDRESSED (fixed): REL/NW/MW modes through a hoisted MEASURE getter box defaulting true; REL asserts outcomes only; release checks run NW; `endAfter` drops a non-database filler (T11a); T9a asserts `listing truncated` vs `listing ends early`. |
| F5 | ADDRESSED (applied): #1131 file list corrected; P5 re-verify on rebase. |
| F6 | ADDRESSED (applied): named in Risks; window re-sample listed as an unplanned option. |
| F7 | ADDRESSED (applied): (a) moot under the single close site, otherwise harmless; (b) Cancel during the MEASURE walk maps to `canceled` (M20/T13c); (c) the no-database check moved into openNativeImport via the `hasDatabase` dep, so no closed token is carried. |
| F8 | ADDRESSED (adopted): `crypto.getRandomValues` availability and the one-message contract recorded as reviewer reasoning; the Simpler path (Approach 4) now makes the contract hold from the gate on. |
| Simpler path | ADOPTED: source shows it safe (Approach 4); one behaviour consequence (O1). |
| Token note (`[APPROVE]` vs `[ACCEPT]`) | Not a plan finding; for the Orchestrator. |

## Premises
- P1 REOPENED (r2): walk block and consumers, backuplocal.ts:2344-2440; database decode 2467-2483; hold 2492-2517; `try`/native gate/plan 2526-2596; PONR 2594-2604; catch/finally 3105-3142; wrapper paths 3144-3174; `unfinished` 2232-2233; no post-PONR JS fallback (2950-2974).
- P2 REOPENED (r2): openNativeImport/planNativeImport refusals close their own job (nativeImport.ts:376-453, 482-528); `sampleOffsets` (295-297); knob pattern (98-125); `routingName` (300-304); `crossCheckPage` (317-337).
- P3 REOPENED (r2): `parseBackupEntryHeader` decodes with the default TextDecoder (BOM dropped) and skips names over `maxNameBytesToDecode` (backupContainer.ts:140-168); `BACKUP_INDEX_SHORT_NAME_BYTES = 64` (81); `hasDatabaseEntry` (storeImport.ts:327).
- P4 REOPENED (r2): fake `sources` keyed by uri/path; the walk lists a cut file as `end`; `truncateAfter`, `listTamper`, `before` (nativeImportFake.ts:91-254); vectors framing helpers (nativeCopyVectors.ts:87-137); route harness (`risu-measure-import` on at line 749; the `notes()` ring); the MEASURE getter mock pattern (exportReadAheadKnob.test.ts:41-42); `measureFlag.ts`.
- P5 INHERITED FROM r1 (Gate 1 round 1 re-checked from source): boot close, sweep hold, keep-alive, `maintenance.ts:92`; to be re-verified on rebase after #1131 A.
- P6 INHERITED FROM r1 (Gate 1 re-checked): `read_page` End/Truncated/overBound/sourceRead (native_import.rs:912-966); Rust header re-check and fstat; the database header re-check (binDatabaseStream.ts:852-869); cold headers at commit (binReader.ts:107-121).
- P7 E: header-check slice cost on WebView and desktop IPC; cold-unit counts in real files; whether `native_import_sample` accepts a `listed` job.
- P8 INHERITED FROM SIZING: MC-081, MC-5410, MC-5482, MC-5485..5488; SP3, D1/D4 figures; #1131 file list (via the Gate 1 report, Agents/stages/1131/PLAN.md:75-90).

## Open items
- O1 (Orchestrator confirmation, not blocking; error behaviour of unexpected throws): with the `try` start moved up, an unexpected pre-PONR throw on the picker path shows one `backupRestoreFailed`, where the base showed none, and the end carries target and facts. Recommended: accept, as the "exactly one message" contract extended to the moved region (T20 pins it). Alternative: keep the `try` at its line and add a second close site (r1), which Gate 1 advised against.
- MC-6453 stands as the session's reading; the maintainer may veto (cost measured by DV1/DV2).
- No en.ts key; `backupFileUnreadable` is reused for the F1 difference per ruling 1.

## Artifacts
This file only. No scratch scripts. Repository read-only (worktree `C:\Projects\RisuAI\.claude\worktrees\1045-plan` at 2cd9cd5ef; only untracked `Agents/mc/1045.md`).

## Amendments after Gate 1 round 2 ([EDITORIAL], `gate1/gate1-report-2.md`)

Gate 1 round 2 accepted this plan (r2) with six editorial items. They bind the implementation brief as written here; the text above is not rewritten for them.

- A1 (E1, MC-6456, maintainer ruling): when Rust refuses the plan after a ready listing and `sameIndex` finds the walk's index different from the listing's, the restore is **redone from the walk**: drop every listing-derived value (entries, names, scan, database entry, decoded database, left-out facts), rebuild them from the walk through today's JS-route steps, ask the scale and left-out questions again, then run the JS copy. Nothing has been written at that point. This replaces the refusal with `backupFileUnreadable` in section 3 step 4 and in the failure table. Preferred mechanism: re-enter today's JS-route sequence from the walk with the native source cleared, so no second code path holds the steps. Add a route test (plan refused after `ready`, padded fixture whose walk differs from the listing: the questions are asked twice, the JS commit runs, no `copy started` note) and a mutant (the differ branch proceeds without rebuilding). When the walk equals the listing, MC-6454 stands (JS copy at once, no question repeated).
- A2 (E2): do not null `nativeJob` after a plan refusal (or null it only when the close answered `closed`), so the existing `finally` retries a failed close; a second close answers `noJob`, which maps to `closed`.
- A3 (E3): mark T5(d) as a compatibility guard (G), not a reproducer; T3/T4 are order rules that fail on the base.
- A4 (E4): add T19d (padded fixture, MEASURE walk: plan refused after `ready`, walk count exactly 1, JS commit), which M21's kill rests on. `deps.measureWalk` is the raw `indexBackupEntries` call with the 'check' progress and the Cancel throw, never `walkAndJudge`; judging happens once, over the reused walk, after the native job is closed.
- A5 (E5): state in the harness text that REL mode switches off only call-time readers of `MEASURE` (nativeImport.ts, nativeListingCheck.ts, backuplocal.ts, importPhaseRing.ts); measureFlag.ts's own functions and import-time derived values are not boxed. That no knob or walk remains in a release build is proven by `checkReleaseDist` (CI release check) and T14.
- A6 (E6): the header check compares the page's decoded name with the listed routing name as strings (both through `routingName`); raw listed bytes are not kept.
