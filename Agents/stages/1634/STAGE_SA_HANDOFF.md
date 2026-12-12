# #1634 stage handoff: S-A (CRC-32 slicing-by-8)

Date 2026-12-12. Base origin/main ce59f1d97, rebased before the push. Branch `claude/1634-sa`. The PR says "Refs #1634": the issue stays open for S-D, the last stage (MC-10408).

## Completed in this stage
- `src/ts/storage/blockFrame.ts` gains slicing-by-8 tables, derived from the unchanged `crc32Table`, and `crc32UpdateRaw(state, data)`. It folds 8 bytes per step using single-byte reads, so the result does not depend on alignment, endianness or `byteOffset`, and nothing is allocated. A byte-at-a-time tail follows.
- `crc32` and `crc32Running.crc32Update` both use it. Every stored CRC is unchanged: store2 frames, `.bin` blocks, `.rtb` zip entries and the Studio asset zip. `crc32Combine`, `crc32OfFill`, `crc32UpdateFill` and all callers are unchanged.
- Decisions: MC-10408 in `Agents/mc/1634-sa.md`.

## Changed files
- Edited: `src/ts/storage/blockFrame.ts`, `src/ts/drive/rtb/crc32Running.ts`.
- New: `src/ts/storage/tests/crc32Slicing.test.ts`. It runs differential tests against a bytewise reference and the `crc` package, covering every length 0..80 at byteOffsets 0..9, random chunk splits and non-initial states, plus known vectors.
- Records: `Agents/mc/1634-sa.md` and this file.

## Test results
The final counts are in the PR body.

Speed (soft bar, best case on an i9-13900KF PC with Node 24):
- About 1.5x on 4 KiB calls, which is the shape most callers use.
- About 1.2x on one 64 MiB call.
- The gain is smaller than the "several-x" first expected, because the byte-at-a-time loop is already about 570 MiB/s there.
- The Note 9 ARM ratio is not measured.

## Unresolved
- Device row owed, which can join the device batch: a measurement build on a Note 9, with the .rtb export and restore time and the longest main-thread block, before and after.

## Next stage
S-D, the .bin import gunzip worker, is last and carries "Closes #1634". The newest worker/client/fake models are `src/ts/drive/rtb/sealed/aeadClient.ts` with `fakeAeadWorker.ts`, and `rtbBlockClient.ts` with `fakeBlockWorker.ts`.
