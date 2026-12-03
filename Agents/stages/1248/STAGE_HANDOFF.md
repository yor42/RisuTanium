# Stage handoff: #1248 Android chunked write, encode look-ahead

- Change: `createChunkedWriter` (src/ts/storage/tauriByteTransport.ts) holds each base64 chunk as its encoding (raw bytes let go) and encodes chunk N+1 while chunk N's `write_chunk` call is pending. Wire order, offsets, `last`, failure cleanup (original error wins), abort, `flushed` and backpressure are unchanged; the desktop raw path (no encode) is untouched. No Rust change.
- Memory bound: per stream the old count was 2 slices + 2 encodings (37.3 MiB); now 1 slice + 3 encodings (held-back encoding, the one in flight, its bridge copy) = 40 MiB, since the held-back raw chunk is no longer kept. Gate 2 (opus-reviewer) added one global term, the encode transient (text parts plus the joined text, 10.7 MiB, one encode at a time), so `androidAssetPeakBytes` is about 243.1 MiB (was 227.1). The maintainer chose (2026-12-03, AskUserQuestion) to raise the test cap 240 to 256 MiB and keep 4 flights and 2 streams; no limit lowered.
- Tests: src/ts/storage/tests/tauriByteTransport.lookahead.test.ts (14; 4 red on origin/main).
- Mutants (scratch): send N+1 without awaiting N fails 5 tests; dropping the failure cleanup fails 1.

## Device rows owed (Note 9 only; no Tab S9, no Fold 7)
1. Single-file 256 MiB and 1 GiB write on a MEASURE build, serial before/after look-ahead, phone session 7's recipe (Agents/Findings-2026-12-03-phone-7-measure.md): expect at most about 1.18x; under 1.05x is reported plainly.
2. Peak PSS on a big import against the 227 MiB bound (now modelled 243.1, cap 256).
3. Kill mid-write leaves no partial key.
