# #1634 stage handoff: S-D (.bin import gunzip off the main thread)

Date 2026-12-12. Branch `claude/1634-sd`, rebased on origin/main before the push. S-D is the last #1634 stage, so its PR says "Closes #1634" (MC-10408).

## Completed in this stage
- Streamed .bin import passes (the omitted read, the P1b dry pass and the P2 commit pass): `MsgpackConsumer.pushGunzip` sends the same 64 KiB slices it inflated before to a `gunzip` session op in `rtbBlockWorker.ts`. Each request is one fflate `Gunzip.push`, so the worker's state moves exactly as the main thread's would. The worker returns facts (parts, member, final) and never a verdict.
- A worker failure mid-pass replays silently (MC-10980). Failures include an error, a timeout, a malformed reply, a hidden-page latch, `inflateError`, a member boundary, or a final flag that does not match. The replay re-reads the entry prefix from the file one read at a time and checks it against the loop's running CRC. It feeds a fresh main `Gunzip` at the recorded slice lengths and discards the output already delivered. The rest of the pass then runs on main with today's callbacks. The sink is never restarted. A prefix that changed on disk raises the existing `BinFileChangedError('content')`.
- Whole-file save decode: `decodeRisuSaveBranches` in `risuSave.ts` runs `decompressSync` in a per-call worker (`decompress` op) for inputs of 1 MiB or more. This covers both the compressed branch and the legacy fallback, for every caller including the boot load of the main save, numbered backups and the store2 legacy migration (MC-10981, MC-10982). The worker gets a copy, so the caller's bytes are never moved or changed. The inflated reply is transferred. Any worker failure redoes the inflate on main.
- Declines and verdicts are the same as before for every damaged-file shape tested (MC-10251). No string, format or `.bin` byte changes.
- Decisions: MC-10980, MC-10981 and MC-10982 in `Agents/mc/1634-sd.md`. Lane A assigned this stage the MC block 10980..10989.

## Changed files
- Edited: `src/ts/drive/rtbBlockWorker.ts`, `src/ts/drive/rtbBlockClient.ts`, `src/ts/drive/binDatabaseStream.ts`, `src/ts/storage/risuSave.ts`, `src/ts/drive/tests/fakeBlockWorker.ts`, `src/ts/drive/tests/storeImportStream.svelte.test.ts` (one describe added).
- New tests: `src/ts/drive/tests/rtbBlockGunzip.test.ts`, `src/ts/drive/tests/binDatabaseStreamOffMain.test.ts`, `src/ts/storage/tests/risuSaveOffMain.test.ts`.
- Records: `Agents/mc/1634-sd.md`, this file.

## Test results
The final counts are in the PR body. The reproducers fail on the pre-change base because the inflate still runs on the calling thread. Two Stage 2 mutants and two Stage 3 mutants (M3, M5) survive; they are recorded as equivalent, and Gate 2 checked that claim.

## Unresolved
- Device row owed, which can join the device batch: a measurement build on a Note 9. It covers the 485-character .bin import (the longest main-thread block before and after), the `bin gunzip` and `save gunzip` MEASURE notes, and the module worker loading under the app CSP (the same load row S-B and S-C owe).
- S-A's Note 9 timing row and S-E's plain-HTTP row (after #1798) are still owed from earlier stages.

## Next stage
None: S-D completes #1634.
