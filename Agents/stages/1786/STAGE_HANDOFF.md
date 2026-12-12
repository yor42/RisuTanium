# #1786 stage handoff: .rtb bodies over 16 MiB deflate in the block worker

Date 2026-12-12. Base origin/main 8bb854a26, rebased before the push. Branch `claude/1786`, one PR, "Closes #1786". This is the only stage. #1795 shipped separately as PR #1933.

## Completed
- Descriptor-form (streaming) method-8 .rtb entries now deflate in the block worker through a new `deflateStream` session op. Before this change they ran on the main thread. They are the entries over the writer's 16 MiB buffer limit, in four cases:
  - a store2 block made of one unit over 16 MiB;
  - a character bulk export chats payload over 16 MiB;
  - a side-data section that spills past the limit (MC-11210);
  - the settings-only writer's spill (MC-11215).
- Byte identity: the worker calls `Deflate.push` once per piece in the page's order, then `push(empty, true)`, at the writer's level, so the bytes equal today's main-thread stream. Transport batches pieces up to about 1 MiB per message but never merges pushes. The CRC, sizes, descriptor and central record are computed on the page as before, and emits stay serialized.
- Failure: the page keeps every piece of the entry until the entry ends (MC-11210). On any worker failure, a fresh main `Deflate` replays the pieces the worker already answered and discards that output, checking its length and CRC against what was already emitted. It then continues on main for the rest of the entry, with no message (MC-10251, MC-10980). A replay mismatch fails the export through its existing error path (MC-11213). Held bodies have no size cap (MC-11214).
- Cancel: the same checks as `createBlockDeflater`, and a cancelled export never deflates on main afterwards.

## Architectural decisions
- `src/ts/drive/rtbStreamDeflate.ts` (new) is the per-entry stream driver: worker mode, the switch to main, replay and the prefix check.
- `Zip64Writer` gains a `streamDeflate` option used only by `writeDescriptorForm`. `mainStreamDeflater` reproduces the old in-line loop.
- `rtbBlockClient.ts` gains the stream core and the session handling. It now imports `rtbStreamDeflate` and `zip64Writer` statically.
- Wiring: `rtbWriter.ts` (store2 blocks and the side spill), `rtbExport.ts`, `characterBulk.ts` and `rtbSettingsExport.ts`, each terminating in its `finally`.

## Changed files
- Source: `src/ts/drive/rtb/zip64Writer.ts`, `src/ts/drive/rtbBlockWorker.ts`, `src/ts/drive/rtbBlockClient.ts`, `src/ts/drive/rtbStreamDeflate.ts` (new), `src/ts/drive/rtb/rtbWriter.ts`, `src/ts/drive/rtbExport.ts`, `src/ts/characterBulk.ts`, `src/ts/drive/rtbSettingsExport.ts`.
- Tests: `src/ts/drive/tests/fakeBlockWorker.ts`, `src/ts/drive/tests/rtbBlockStream.test.ts` (new), `src/ts/drive/tests/rtb/rtbWriter.test.ts`, `src/ts/drive/tests/rtb/rtbExport.test.ts`, `src/ts/drive/tests/rtb/rtbSettingsRoundTrip.test.ts`, `src/ts/characterBulk.export.svelte.test.ts`.
- Records: `Agents/mc/1786.md` (MC-11210, MC-11213 to MC-11215), this file.

## Gates and tests
- Gate 1, opus-reviewer:
  - Round 1 [REJECT], one substantive finding (F1): after the switch to main, a piece could be added to a dead batch and never deflated.
  - Round 2 [EDITORIAL], after the rev3 plan. The reviewer checked F1 in an executable model.
- Gate 2, opus-reviewer: [EDITORIAL].
  - The reviewer's own differential test ran the real handler, driver and writer and matched the base writer byte for byte in 353 of 353 checks.
  - The session fixed E2 (fake doc) and E3 (whitespace and a backtick). E1, E4, E5 and E6 are known limitations listed in the PR.
- Implementer's run: 96 targeted files with 2085 passing and 1 skipped; svelte-check 0 errors; 10 reproducers red on a base extracted with git archive; 28 of 28 mutants killed. After the editorial fixes, the session re-ran the stream, writer and gunzip suites: 163 passed.

## Owed device rows (not run)
- D1: Note 9 .rtb export with a synthetic unit over 16 MiB. Run it first with the knob `risu-measure-rtb-block=main`, then with the worker. Record the longest main-thread task, renderer peak memory and the MEASURE note. Restore on the Note 9 and confirm classify is ok and the data is equal. The peak memory reading is the evidence MC-11214 asks for.
- D2: a side-section spill over 16 MiB, exported and restored.
- D3: a bulk chats export over 16 MiB; open the zip.
- D4: the page goes hidden during a stream entry.
- D5: a settings-only export with a section over 16 MiB, then restored.
- The module worker loading under the app CSP is the same row S-B, S-C and S-D still owe.

## Next stage
None.
