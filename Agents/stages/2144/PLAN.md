
# #2144 plan, revision 3: read-ahead for the .rtb restore copy from a picked File (T3). Designer ra2144-design-3, 2026-12-17

Inputs:
- revision 2 (`%TEMP%\ra2144-design-2\PLAN.md`)
- Gate 1 round 2 `[REJECT]` (`%TEMP%\risu-b715\ra2144\gate1-r2-report.md`)
- the sources cited under Premises

No repository writes. The orchestrator places this file at `Agents/stages/2144/PLAN.md`. The mechanism is unchanged from revision 2, which round 2 found sound. This revision changes the test specification and one contract sentence.

## Summary

- **Defect (performance).** The asset copy pays one `File.slice().arrayBuffer()` per `RangeSource.read`. That is 3 reads per entry, about 36-39 ms each, on the Note 9 picker route (Findings-2026-12-17 sections 4.1 and 4.2).
- **Approach.** `RangeSource` gets an optional `windowed(ranges)` member. It is present only on the plain restore source built from an ImportSource that carries `windowBytes`.
  - `copyAssets` builds one windowed source per call: `rangeSourceFrom({ size, read: (s, e) => batch.read(s, e) })` over a `RangeBatchReader` of the copy entries' extents, sorted by pair.
  - It passes that local source to `writeSmall` and `writeLarge`. No other reader or source changes.
- **Critical contract.** The bytes served to `readEntry`/`readLocal`; CRC-before-key; the copy's stop and skip behaviour (writer abort, short-read stop, present/equal skip on a resumed restore). Gate 2 is by `opus-reviewer`.
- **Revision 3 changes:**
  - R2-F1: new fixture T2-cut, in which a read of at most W bytes crosses a window cut. Two layouts, both checked by arithmetic below. M3 is remapped to it, and A2 is reworded.
  - R2-F2: T9b now uses an exact segment-count bound on ranges whose length divides W.
  - R2-F3: T5(ii) is reworded to "every read covering byte X is short".
  - R2-F4: the T5(i) part is chosen as a written entry's extent, and the S1 lifetime sentence is added.
  - One self-correction: assets are stored only, so "deflated" is dropped from A2 and T4.
- No product question is open.

## Requirements and scope

In scope (issue #2144; Findings section 8 T3 row; 2111 PLAN T3 row):
- **R1.** On the real picker route on a Note 9: files/s >= 47 and >= 58. These are soft bars (MC-7895). The device row is the evidence, and the orchestrator writes it.
- **R2.** For every asset entry, `readEntry` receives exactly the file's bytes. CRC-before-key, the writer abort and the stop classification stay as they are.
- **R3.** Every existing CRC, abort and resume test stays green.
- **R4.** Repository tests kill the stale-window and shifted-part mutants (M3, M12, M13 and the others in the table).

Out of scope:
- the inlay copy (`readWhole` and the inlay body keep `plan.source`)
- the verify, classify, finish and install readers
- sealed files (see Open items)
- plan order (not sorted; P2)
- restore dialogs and progress UI (#2145)
- the native reader (T4 option C)

## Approach and stages

**S1. Contract on `RangeSource`** (`src/ts/drive/rtb/rangeSource.ts`). Add the optional member `windowed?(ranges: Float64Array): RangeSource`. Its doc says:
- `ranges` is flat [start, end, ...], in any order.
- The result serves exactly the bytes `read` would serve, under the same exact-or-`RtbCouldNotReadError` contract.
- Views stay valid; the underlying parts are fresh and never reused (R2-F4).
- A caller creates one per pass and never keeps it beyond that pass.

`rangeSourceFrom` does not change. Every other `RangeSource` and every other caller is untouched, because the member is optional.

**S2. New module `src/ts/drive/rtb/readAheadSource.ts`.**
- `restoreRangeSourceOf(source: ImportSource): RangeSource` returns `rangeSourceFrom(source)`, and adds `windowed` only when `source.windowBytes !== undefined`. `windowed(ranges)`:
  - copies `ranges` and sorts the (start, end) pairs by start, never the elements on their own. This is the only sort.
  - builds `new RangeBatchReader(source, source.size, sorted, source.windowBytes, source.windowGapBytes ?? 0)`.
  - returns `rangeSourceFrom({ size: source.size, read: (start, end) => batch.read(start, end) })`.
- `copyRanges(index: ZipIndex, copy: Uint32Array): Float64Array` gives `[entry.offset, index.nextOffset(i))` for each copy entry, in plan order. Mode-1 entries are included.

**S3. Wiring.**
- In `src/ts/drive/rtbSealedOpen.ts`, `openRestoreSource` uses `outer = restoreRangeSourceOf(picked.source)`.
  - A plain file's `outer` travels unchanged into the plan (rtbRestorePlan.ts:318, 322, 447; Gate 1 round 2).
  - A sealed file gets `DecryptingRangeSource`, which has no `windowed`.
- In `src/ts/drive/rtbRestoreCopy.ts`, `copyAssets` does `const source = plan.source.windowed?.(copyRanges(plan.index, plan.assets.copy)) ?? plan.source`.
  - This runs inside the try, before the loop, and `source` is only a local.
  - `writeSmall` and `writeLarge` take `source` as a parameter.
  - `targetHolds` does not change.

**S4.** Tests and scratch mutants (below), then the device row (orchestrator).

### Settled design questions (unchanged from revision 2 except where noted)

1. **Lifetime.** One reader per `copyAssets` call, dropped on every exit. The copy has no cancel today (rtbRestoreCopy.ts:356-382).
2. **Enablement.** The `ImportSource.windowBytes` flag turns it on (importSource.ts:17-22).
   - The flag is set by `importSourceOfFile` and forwarded by wrappers such as `sourceWithProgress` (importProgress.ts:254-255).
   - On the `.rtb` route, only `importSourceOfFile` sets it, through `pickedRtbOf` (rtbRestoreEntry.ts:33-35).
   - The opened and desktop routes use `openDesktopImportSource`, which has no window (backupRouter.ts:408-409; backuplocal.ts:2746).
   - Arm A also gets read-ahead; the device row measures it.
3. **Ranges.**
   - Ranges are full extents.
   - A skipped mode-1 entry costs at most W bytes.
   - Present hash assets are not in `copy` (rtbAssetPlan.ts:148-153). Their gaps split the segments, so batches with several segments go through `readRanges`.
4. **Exactness.**
   - A part of the wrong length is never served. The batch is dropped and the exact re-read decides (importSource.ts:457-461).
   - A short exact read, or a rejection, becomes `RtbCouldNotReadError` through `rangeSourceFrom` (rangeSource.ts:46-53). The copy then stops with `could-not-read` (rtbRestoreCopy.ts:232-235).
5. **Views.**
   - Parts are fresh buffers that are never written (importSource.ts:148, 165, 183, 456, 462).
   - `readLocal` takes its lengths before reading `rest` (zip64Reader.ts:742-748).
   - The sinks copy (rtbRestoreCopy.ts:282, 329), and fflate copies the tail (browser.js:1170-1183).
   - S1 now states the promise.
6. **MEASURE.** `timedRead` times each windowed read, so `sourceRead` keeps its meaning. A normal build notes nothing new.
7. **#2145.** See Open items.

## Expected files

- `src/ts/drive/rtb/rangeSource.ts`: the optional member and its doc.
- `src/ts/drive/rtb/readAheadSource.ts` (new): `restoreRangeSourceOf` and `copyRanges`.
- `src/ts/drive/rtbSealedOpen.ts`: one call.
- `src/ts/drive/rtbRestoreCopy.ts`: `copyAssets`, `writeSmall`, `writeLarge`, and one invariant line in the header comment.
- `src/ts/drive/tests/rtb/readAheadSource.test.ts` (new).
- `src/ts/drive/tests/rtbRestoreReadAhead.test.ts` (new).
- Not touched: `importSource.ts`, `zip64Reader.ts`, `rtbCopyTimers.ts`, any `.svelte` file, locales.

## Invariants and compatibility

- **I1.** A byte served at offset o is a byte the source returned for o during this copy call.
- **I2.** A reader never outlives one `copyAssets` call. It is never reachable from a source, the plan, the module or another call.
- **I3.** The served length equals the requested length, or the read fails with `RtbCouldNotReadError`.
- **I4.** CRC-before-key does not change (rtbRestoreCopy.ts:39-40).
- **I5.** Sources without `windowBytes`, sealed sources and the non-copy readers issue the same `read` calls as before.

If the file changes during the copy, up to one more window of verified entries may be written before the stop. No format or durability rule changes. MC-175, MC-223 and MC-350 are unaffected.

**Error stance for the PR body (F5):** "A rejection from the read-ahead reader, a programming error inside it included, is reported as could-not-read (`backupFileChangedWhileReading`, nothing-replaced) with its cause attached and logged, the same stance `rangeSourceFrom` already takes for `source.read`; before this change a reader TypeError in the copy ended `failed`/`write-failed`."

## Acceptance scenarios

- **A1.** On the picker route, a Note 9 with the MEASURE build reaches files/s >= 47 and >= 58, and `sourceRead` per file is far below 108 ms.
  - The device row is a pointer only; the orchestrator writes it.
  - Its conditions: system picker, Downloads root, a synthetic 20k fixture like E1, `__risuRtbCopyTimers`, n stated, location stated, and arm A run as well.
- **A2.** With a picked-File source, every copied key holds exactly its asset's bytes. This holds for:
  - contiguous small entries at W smaller than an extent, a window holding several extents and larger than the file;
  - a body longer than W (read exactly);
  - **a read of at most W bytes that crosses a window cut (T2-cut, layouts (a) and (b))**;
  - the plan in reverse order;
  - the gap layout, in which `readRanges` is called.

  The writer stores assets uncompressed (method 0, rtbWriter.ts:469), so every asset body read is a stored read.
- **A3.** Mode-1 equal entries are skipped without a write, and the next copied entry is exact.
- **A4.** On a CRC mismatch, the small path writes no key, the large path aborts its writer, and the copy stops with `corrupt-entry`.
- **A5.** A short window part is never served. The batch is dropped, later reads are exact, and the entry copies correctly when the exact read is whole. A short exact read, or a rejecting read, gives `could-not-read`/`backupFileChangedWhileReading`, and nothing is stored under that key.
- **A6.** Two copies or two readers never serve one source's bytes to the other.
- **A7.** Bytes, desktop-like and sealed sources have no `windowed`, and their read log does not change.
- **A8.** Under MEASURE there is one `sourceRead` note per windowed read; a normal build notes nothing.
- **A9.** Underlying calls drop from 3 per entry to about one per window.

## Fixture arithmetic (checked against importSource.ts:330-360 `rangeSegments`, 392-425 `#find`, 427-467 `read`)

Producer facts:
- Assets are written method 0, in local-header form, at or below `DEFAULT_BUFFER_LIMIT` = 16 MiB (rtbWriter.ts:469; zip64Writer.ts:57, 342-343, 358-359).
- An extent is `30 + nameLength + body`, with no extra field (zip64Writer.ts:232-234).
- A hash key (64 lowercase hex characters + `.png`) keeps every byte under `esc` (assetName.ts:5-6), so its name `a/<key>` is 70 bytes.
- `readEntry` reads the header [o, o+30), then [o+30, o+100), then body blocks of min(1 MiB, rest) (zip64Reader.ts:89, 737, 748, 818-819).
- A request longer than W is read exactly, before `#find` (importSource.ts:432-434).

**T2-cut layout (a).** Four hash-name assets of 450 B, contiguous; `importSourceOfFile(file, 512, 1024)`; no pipeline (so `writeSmall`).
- Each extent is 550 B, at offsets o, o+550, and so on.
- `rangeSegments`: the first range opens s=o, e=min(o+550, o+512)=o+512. The next range starts at from=o+550: from-e=38 (within the gap), but b-s=1100 > 512, so a new segment opens. Each entry j therefore has segment [o_j, o_j+512), and [o_j+512, o_j+550) is in no segment.
- Reads of entry j:
  - The header and the name read (to = o_j+100 <= o_j+512) are served from segment j. Each batch is that one segment: 512 + 512 > W.
  - The body [o_j+100, o_j+550) is 450 B, so it is not longer than W.
  - `#find` takes the forward branch: the next segment starts at o_j+550 > start, so found=j. Then to=o_j+550 > segEnd=o_j+512, so it returns -1, and the body is an exact read.
- Correct code: copied.
- Under M3 (`return found`): the reader serves `parts[0].subarray(100, 550)` of a 512 B part, which is 412 B. `rangeSourceFrom` refuses it: 412 != 450 gives `RtbCouldNotReadError`, so the copy ends **could-not-read, not copied: killed**.
- This matches Gate 1 round 2 `sim.mts` probe (a), body 450 B, extent 550 B, W 512: M3 could-not-read, original copied.

**T2-cut layout (b).** Assets S0 (1024 B), B (1 MiB + 1000 B) and S2 (1024 B), contiguous and with hash names; W 16 KiB, gap 1 KiB; `chunkMax` lowered to 64 KiB, so B goes through `writeLarge`.
- Extents: S0 at [o0, o0+1124), and B from o1=o0+1124 for 100 + 1,048,576 + 1,000 = 1,049,676 B.
- `rangeSegments`:
  - S0: segment [o0, o0+1124).
  - B: gap 0, but b-s > W, so a new segment opens, cut to [o1, o1+16384).
  - S2 at o2=o1+1,049,676: from-e = 1,049,676 - 16,384 > 1024, so a new segment [o2, o2+1124) opens.
- Reads of B:
  - The header and the name are served from segment 1. Its batch is one segment: 16384 + 1124 > W.
  - The first body block is 1 MiB > W, so it is exact.
  - The last block [o1+1,048,676, o1+1,049,676) is 1000 B and so goes to `#find`. With the cursor at 1, the forward branch sees that segment 2 starts at o2 > start, so found=1. Then to > o1+16384, so it returns -1, and the block is exact.
- Correct code: copied.
- Under M3: the reader serves `parts[0].subarray(1,048,676, 1,049,676)` of a 16,384 B part, which is 0 B. 0 != 1000 gives could-not-read: **killed**.
- This matches round-2 probe (b), body 1 MiB + 1000 B at W 16 KiB: M3 could-not-read.

**T2-gap / T5(i) layout.** Assets in file order (`Object.entries` insertion order):

C0, P0, C1, P1, Leq0, P2, C2, P3, Lne0, P4, C3, P5, and so on, up to 16 copy items.
- C: hash names, 1024 B, not listed, so mode 0.
- P: hash names, 4096 B, listed with equal size, so not in `copy`.
- Leq and Lne: literal names such as `lit-00.png`, 1024 B, listed with equal size, so mode 1. Leq has equal content, so it is skipped; Lne has different content, so it is written.

W 16 KiB, gap 1 KiB.
- Each P extent is 30 + 70 + 4096 = 4196 B, more than the gap. So every copy extent (1124 B for C; 1066 B for a 12-byte literal name) is its own segment.
- A batch fills segments from k while the total stays <= 16384, that is 14 segments of about 1.1 KiB. Every batch with at least 2 segments goes through `readRanges` (importSource.ts:445-455). Round 3 measured 2 readRanges calls with 14 items in the first on the 16-item layout.
- The first demanded read is C0's header: C0 is the first copy entry, and its segment is segment 0. So **part 0 of the first `readRanges` call is exactly C0's extent**, and C0 is a written mode-0 entry whose last byte is its body's last byte (R2-F4).
- T5(i) truncates that part by one byte.
  - Correct code: the length mismatch drops the batch, sets `#exact`, and every later read is exact. The verdict is copied, with no `readRanges` call after the first.
  - Under M13 the short part is kept. C0's body read gets `subarray(100, 1124)` of 1123 B, which is 1023 B != 1024. The verdict is could-not-read: **killed**.
  - Under M12 (`parts[0]` served for every k): the second copy entry's header read is served from C0's bytes, which fails `local-name` or CRC. The verdict is corrupt-entry: **killed** (round 2 executed this).

**T9b (R2-F2).**
- Setup: 200 contiguous ranges of 100 B over a 20,000 B source; W 1000, gap 0. The ranges are passed to `windowed` in reverse order, then read forward, one whole range per read.
- Sorted by pair: the ranges merge while b-s <= 1000, which gives 10 ranges per segment and 20 segments. Each batch is one segment (1000 + 1000 > W), so the walk makes **20 calls**.
- The assertion is `calls === rangeSegments(sortedByPair, 1000, 0).length / 2` (= 20), together with `calls < reads / 2` (100).
- Under M10b (no sort): the first range [19900, 20000) opens a segment. Every later range has b <= max(a, e)=20000 and is skipped, so there is a single segment. Reads 0..198 find no segment (binary search below the first start), so they are exact, and the last read makes one fetch: 200 calls. **Fails.** Round 2's table row is 100/1000: sorted 20, unsorted 200.

## Required tests

- Fixtures use the real writer (`writeRtbFile`, MC-329) and `new File([bytes])`.
- The counting source wraps `importSourceOfFile(file, W, gap)`. It replaces both `read` and `readRanges` and counts calls and items.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A9 | regression reproducer, DESIGNED, NOT DEMONSTRATED | Base: main 860e8d30f. Uses existing exports only. On base the copy makes 3 x 60 = 180 calls, so `expect(calls).toBeLessThanOrEqual(12)` fails. Round 2 simulated 5 calls after the change | 60 hash assets of about 1 KiB; W 16 KiB, gap 1 KiB; counter reset after planning |
| T2 | A2 (contiguous) | compatibility guard (passes before and after) | n/a | W of 512 B (bodies > W read exactly), 16 KiB, and larger than the file; reversed `plan.assets.copy` |
| T2-cut | A2 (cut) | compatibility guard (passes before and after) | n/a | Layouts (a) and (b) above. Each key is checked exact and the end is `copied` |
| T2-gap | A2, A3 | compatibility guard; its `readRanges >= 1` assertion fails on base (a side effect, not the defect) | n/a | Gap layout above. Asserts `readRanges` was called >= 1 time with >= 2 items, every written key is exact, and the P and Leq keys are untouched |
| T3 | A3 | compatibility guard | n/a | Contiguous mode-1 equal and unequal entries (`listingOf` pattern) |
| T4 | A4 | compatibility guard | n/a | `withBrokenCrc` through the picked-File source, on the small path and on the large path (`chunkMax` lowered) |
| T5(i) | A5 short part | compatibility guard | n/a | Gap layout. Part 0 of the first `readRanges` call (C0's extent, written) is returned 1 byte short. Expected: `copied`, every key exact, no `readRanges` after that call, only `read` |
| T5(ii) | A5 short exact read | compatibility guard | n/a | Contiguous 1 KiB layout. Every `read` and every `readRanges` part whose range covers byte X (inside entry 10's body) returns short, ending before X, as a shrunken file would. Expected: `could-not-read`, nothing under entry 10's key, entries before it kept |
| T5(iii) | A5 rejection | compatibility guard | n/a | `read` and `readRanges` reject. Expected: `could-not-read`, no key |
| T6 | A6 | compatibility guard (stale window) | n/a | (a) Two `copyRtbEntries` runs over two different files through `restoreRangeSourceOf`. (b) Unit: `windowed` twice on one ImportSource whose bytes are swapped after reader A's fetch; reader B serves the new bytes |
| T7 | enablement and contract | compatibility guard | n/a | Unit: `windowed` is present with `windowBytes` and absent for `importSourceOfBytes`; a read out of range and a rejection each give `RtbCouldNotReadError`; an earlier view keeps its bytes after a later fetch (guards the S1 sentence) |
| T8 | A7 | compatibility guard | n/a | The `loggedSource` copy log equals the 3-per-entry pattern; the existing sealed copy test |
| T9a | `copyRanges` | compatibility guard | n/a | Real-writer index: exactly one `[offset, nextOffset)` per copy entry, in plan order |
| T9b | sort in `windowed` | compatibility guard | n/a | As in Fixture arithmetic: `calls === segment count (20)` and `calls < reads / 2` |
| T10 | A8 | compatibility guard | n/a | The existing `rtbCopyTimers.test.ts` case "readEntry times its source reads", plus one windowed case under the MEASURE mock |

Existing tests that must stay green:
- `drive/tests/rtbRestoreCopy.svelte.test.ts` (U2 resume and skip; U3 and U4 CRC and writer abort; U5; U21)
- `drive/tests/rtbRestoreDeviceFull.test.ts`
- `drive/tests/rtb/rtbSealedRestore.test.ts`
- `drive/tests/rtb/rtbCopyTimers.test.ts`
- `drive/tests/rtb/rangeSource.test.ts`
- `drive/tests/rtb/zip64Reader.test.ts`
- `drive/tests/rtb/zip64OffMain.test.ts`
- `drive/tests/rtb/sealed/decryptingSource.test.ts`
- `drive/tests/rtbRestoreCard.svelte.test.ts`
- `drive/tests/rtbBootRestore.test.ts`
- `drive/tests/rtbBootRestore.svelte.test.ts`
- `drive/tests/rtbBlockInflateWiring.svelte.test.ts`
- `drive/tests/rtbRestoreEntry.svelte.test.ts`
- `importSource.test.ts`
- `importProgress.test.ts`
- `process/tests/charxDirectoryImport.test.ts`
- `pnpm check`

## Mutants to kill

| id | breaks | must fail |
|---|---|---|
| M1 | `copyAssets` passes `plan.source` | T1 |
| M2 | reader cached and reused by the next `windowed` call | T6b when cached on the ImportSource; T6a and T6b when cached at module level |
| M3 | `#find` returns `found` without `to <= segment end` (window served outside its segment) | **T2-cut (a) and (b)** (could-not-read instead of copied; arithmetic above; round-2 probes (a) and (b)) |
| M4 | segment offset `+ 1` | T2 (corrupt-entry) |
| M5 | refetch drops `k >= batchFrom + parts.length` | T2 (TypeError wrapped as could-not-read, instead of copied) |
| M9 | `windowed` set without `windowBytes` | T7, T8 |
| M10a | `copyRanges` end = `nextOffset - 1` | T9a |
| M10b | `windowed` sort removed | T9b |
| M12 | `#parts[0]` served for every k | T2-gap (corrupt-entry) |
| M13 | part-length check dropped | T5(i) (could-not-read instead of copied) |

- M6, M7, M8 and M11 were removed in revision 2: they have no code left to mutate.
- M3, M4, M5, M12 and M13 mutate the existing `importSource.ts`, and only in scratch.
- An element-wise sort is not killable on copy extents, which are disjoint (zip64Reader.ts:247-254). Gate 2 checks it by inspection.

How to run, scratch only:
1. Copy the worktree's `src`, `package.json`, `tsconfig*.json` and the vite/vitest configs to `%TEMP%\ra2144-mut\<id>\`.
2. Make `node_modules` a junction to the main checkout's.
3. Apply one mutant, then run `node node_modules/vitest/vitest.mjs run <named files>`. Never run pnpm through the junction.
4. Afterwards, check that Monaco `_patch__` is intact.

No repository writes.

## Risks and trade-offs

- **Serial window fetch.** The fetch costs about 36 ms plus W bytes, every 90 or so entries. The per-byte rate is INHERITED from importSource.ts:107-111. A prefetch would be a later revision, used only if A1 falls short.
- **Memory.** The transient peak is about 2 x windowBytes (16 MiB), because the previous batch stays alive during the fetch (importSource.ts:454-462).
- **Foreign `.rtb` order.** Bytes stay correct; reads may be slower.
- **Arm A** changes route too.
- **A file that changes mid-copy:** up to one more window of verified entries.
- **Error stance:** a reader programming error now ends could-not-read (F5 line).
- **Optional interface member:** only `copyAssets` calls it, and no production code spreads a `RangeSource`.

## Finding dispositions

### Round 2

| finding | disposition |
|---|---|
| R2-F1 (SUBSTANTIVE) | ADDRESSED. T2-cut adds layouts (a), a 450 B body at W 512, and (b), 1 MiB + 1000 B at W 16 KiB through `writeLarge`. Each is checked by arithmetic against `rangeSegments`/`#find` above. M3 is remapped to T2-cut, and the kill matches the round-2 `sim.mts` probes (a) and (b). A2 is reworded to "a read of at most W bytes that crosses a window cut". |
| R2-F2 (EDITORIAL) | ADDRESSED. T9b uses ranges whose length divides W (100 B, W 1000). It asserts calls equal to the sorted segment count (20) and below reads / 2. M10b gives 200 calls (arithmetic above; round-2 table). |
| R2-F3 (EDITORIAL) | ADDRESSED. T5(ii) now reads "every read covering byte X returns short", so the exact re-read is short too (round-2 `t5ii.mts` verdict (b)). |
| R2-F4.1 (EDITORIAL) | ADDRESSED. The truncated part is part 0 of the first `readRanges` call, which is exactly C0's extent, a written mode-0 entry whose last byte is read. |
| R2-F4.2 (EDITORIAL) | ADDRESSED. S1 states that views stay valid and the parts are fresh and never reused. T7 guards it. |
| M2 note | ADDRESSED. The M2 row names which T6 variant fails for each cache placement. |
| Self-correction | A2 and T4 no longer mention deflated asset bodies. The writer stores assets uncompressed (rtbWriter.ts:469). |

### Round 1

These stay ADDRESSED; round 2 accepted all of them:
- F1: A5 reworded, T2-gap, T5(i), M12, M13.
- F2: one sort.
- F3: memory about 2 x windowBytes.
- F4: wording on who sets `windowBytes`.
- F5: the error-stance line.
- Simpler path: adopted.

## Premises

- **P1.** The plan is in central order, and for this writer central order equals local order. INHERITED FROM SIZING. The loop was REOPENED at rtbAssetPlan.ts:127-160.
- **P2.** The plan is not sorted. REOPENED at rtbRestoreCopy.ts:318-319.
- **P3.** `rangeSourceFrom` is exact. REOPENED at rangeSource.ts:24-57.
- **P4.** `RangeBatchReader` and `rangeSegments` behave as the arithmetic uses them. REOPENED at importSource.ts:320-468. Fuzz correctness is INHERITED from Gate 1 rounds 1 and 2.
- **P5.** The `.rtb` route enables read-ahead only through `importSourceOfFile`. REOPENED at importSource.ts:172-176, rtbSealedOpen.ts:40-63 and rtbRestoreEntry.ts:33-35. The wrappers and desktop routes are INHERITED from Gate 1.
- **P6.** The read pattern and BODY_READ_BLOCK = 1 MiB. REOPENED at zip64Reader.ts:89, 713-873.
- **P7.** Producer layout: method 0, local form at or below 16 MiB, extent with no extra field, a 70-byte hash name. REOPENED at rtbWriter.ts:462-472, zip64Writer.ts:57, 232-236, 336-364 and assetName.ts:2-12.
- **P8.** The sinks copy, and fflate does not retain its input. REOPENED at rtbRestoreCopy.ts:270-345 and browser.js:1165-1183.
- **P9.** The sealed source keeps `outer` private. INHERITED from Gate 1.
- **P10.** Slice costs: INHERITED FROM SIZING (Findings sections 4.1, 4.2 and 7). Soft bars (MC-7895): INHERITED FROM SIZING.

## Open items

1. Orchestrator: check #2145's branch for edits to `src/ts/drive/rtbRestoreCopy.ts`. Serialize or rebase before Gate 2.
2. Sealed picked files keep their exact chunk reads, and their rate is unmeasured. A follow-up is the maintainer's choice.
3. If A1 misses the soft bar, a one-batch prefetch would come as a new plan revision.
4. Gate 2 must show T1 failing on 860e8d30f.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\ra2144-design-3\PLAN.md` (this file).
- No repository writes.
