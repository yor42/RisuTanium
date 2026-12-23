STATUS: PLAN READY

## Summary

Ticket #2661, Tier 2, critical contract: the persisted-read replay of stored native-reply stream records (`streamReplay.ts`). Plan revision 2, after the Gate 1 round 1 `[REJECT]` (3 SUBSTANTIVE, 7 EDITORIAL). Base: `claude/sse2661` at 1a581ccc3.
- Spec, all `Kind: product ruling`: MC-15530 (mechanism), MC-15531 (Gemini holds at most one line; a failed join halts), MC-15532 (Gemini blank line while a line is held halts), MC-15533 (contiguous join; a line that parses alone drops the held lines; `[DONE]` drops them). MC-15534 is a scope cut (no cap on the chat held text; follow-up #2763). It is background, not a spec.
- Mechanism (unchanged from plan 1): a line-level join rule in chat and Gemini, bare CR is a line end, a CR that ends a read is held back, and at flush a held CR ends a line. Responses splits events through `takeSseEvents`. `replayGeminiStream` writes one line per write, cutting at LF and at bare CR.
- Changes in this revision:
  - F1: chat decodes the complete region minus its final terminator, so the one-decode-per-byte guard stays green.
  - F2: the chat flush commit is gated on `doneSnap` only.
  - F3: the P2 class now includes line-delimited prefix records cut inside their last line.
  - E3: flush never emits, including on a `[DONE]` line.
  - The answered OQs are folded in as settled rulings.
- No product question is open. No blob, Rust or storage-format change.

## Requirements and scope

In scope. MC-15530 builds the part that scope cut MC-14898 deferred to this issue (#2661).
1. Chat (`openAIChatStreamTransform` / `applyLine`) and Gemini (`applyGeminiLine` / `geminiStreamTransform`): a `data:` line is applied as soon as its payload parses, either alone or joined by newline with the earlier unparsed `data:` lines of the same event.
2. Chat: a blank line drops the leftover (MC-15530). A join is contiguous: a line that parses alone while lines are held is applied alone and the held lines are dropped (MC-15533).
3. Gemini:
   - At most one held line. If the next `data:` line joined to it still fails to parse, the stream halts (MC-15531). A Gemini event of three or more data lines therefore halts at its second line.
   - A blank line while a line is held halts (MC-15532).
4. Chat and Gemini: `[DONE]` on its own line ends the stream whatever is held, and drops the held lines (MC-15533).
5. Line ends: CRLF, LF and bare CR. A CR at the end of a read is held back (one of the two options MC-15530 allows; see R11).
6. Replay gives identical results for every stored record with no bare CR and no multi-line event (MC-15530; plan invariant I1).
7. `responsesStreamTransform` splits events on any line end. `replayGeminiStream` splits writes at bare-CR line ends too (MC-15530).
8. No cap on the chat held text (MC-15534, scope cut, follow-up #2763).

Brief-required scenarios:
- Usage is not lost when a stream ends without a blank line. This was the t1sec failure.
- Line-delimited streams are unaffected, including prefix records cut inside their last line (F3).
- The earlier M14a/b survivors (bare CR as a commit point) are addressed.

Out of scope:
- The Anthropic reader (`anthropicStreamRead.ts`, LF only). No ruling names it.
- Changes to the MCP splitter: it is reused unchanged.
- Upstream 04fe15a89's event split, which MC-15530 rejects.
- Blob kinds, `pageVersion` and the Rust journal writer.
- Any persisted-format change.

## Approach and stages

One PR, one Gate 1, one implementation, one Gate 2 (opus-reviewer; changed contract: persisted-read replay of stored stream records). S1 to S6 are the implementation order inside the PR. Reproducers are written first, and each one's red run on 1a581ccc3 is recorded before its fix.

**S1. Line-end helper (new pure module `streamLines.ts`).** For a buffer, given as bytes or as a string, it returns two indices:
- `end`: the index just after the last line end. A line end is LF, CRLF, or a CR that is not the buffer's final unit. A CR that is the final unit is held back. In the `final` variant (used at flush) it counts as a line end.
- `termStart`: where that last line end begins. That is the CR of a final CRLF, otherwise the terminator itself.

The complete text is `[0, termStart)`. It is split on `/\r\n|\r|\n/` (CRLF matched first) and no element is dropped. A `termStart` of 0 gives `['']`: one blank line, the same as today's `lastLF === 0` case.
- Chat searches the byte array, decodes only `[0, termStart)` with `Buffer` as today, and keeps the carry `combined.slice(end)`. For an LF-terminated read this decodes exactly today's bytes `[0, lastLF)`, so `streamTransformCost` "each byte is decoded once" stays at `bodyBytes - chunks.length` (F1).
- CR and LF never occur inside a multi-byte UTF-8 sequence, so a byte search never cuts a character.
- Gemini applies the same indices to its decoded string carry.

**S2. Chat (`chatStreamTransform.ts`).**
- The complete region comes from S1 instead of `lastIndexOf(0x0A)`.
- A held list: the payloads of unparsed `data:` lines since the last blank line or the last successful parse. The tail copy gets a copy of the list. `copyState` and the snapshots stay as they are; the held list is in no emitted snapshot.
- Per committed line (one trailing CR is still stripped, as today):
  - A blank line (`''`) clears the held list.
  - A `data:` line. Payload extraction is unchanged (one optional space).
    - If the payload is `[DONE]`, it is recognised on the line alone, before any join, and clears the held list (MC-15533).
    - Otherwise, if the held list is non-empty, try `JSON.parse(held.join('\n') + '\n' + payload)`. If that fails, or the list is empty, try the payload alone.
    - On the first successful parse, the list is cleared and the parsed object goes through today's apply code unchanged. That code keeps its own try/catch and partial mutation, and usage is set before a later throw.
    - If both parses fail, the payload is appended to the list.
  - Other lines (`event:`, `id:`, comments) leave the list untouched.
- Join-first order against MC-15533's "applied alone" (E4): the two orders give identical results.
  - Suppose the held text P is not whitespace-only, fails to parse, and `P\nQ` parses. Then P opens at least one array, object or string that it leaves open. A string cannot span the newline, and a number or literal cannot span the newline. So Q must close more than it opens, and Q cannot parse alone.
  - A whitespace-only P (for example the empty payload of `data: `) makes `P\nQ` parse exactly when Q parses, to the same value.
  - Both orders clear the list.
  - Gate 2 should not read the order as a breach of MC-15533.
- The tail is applied to the copy with the same rule. Emission per read is unchanged.
- `[DONE]` emission (E3): today `applyLine` emits inside its `[DONE]` branch through `control`. Flush must not emit, and it must not call `extractJSON`, which reports warnings to the run. Either of these meets I4:
  - (a) `applyLine` reports a `[DONE]` line and the callers (the committed loop and the tail) call `emit` with today's try/catch and outcomes.
  - (b) A typed flush path that skips `[DONE]`.

  A no-op controller cast through `any` is not acceptable (AGENTS.md). Option (a) is recommended. It keeps the outcomes `'done'`, `'threw'` and `'line'` and the `pendingSnap` handling exactly as today.
- Flush (F2): if the carry ends with the held-back CR and `doneSnap === null`, the carry minus that CR is committed as one complete line, without any emission, before `committed.usage` is read.
  - `pendingSnap` does not gate the commit. After a `[DONE]` whose emission threw, today's code keeps committing later lines when the retry also throws (`chatStreamTransform.ts:191-222`). So an LF line after it counts, and its CR form must count too.
  - Flush still enqueues nothing.

**S3. Gemini (`geminiStreamTransform.ts`).** `applyGeminiLine` is split into a line classifier and an apply of an already-parsed object. Grep at 1a581ccc3: it is used only in this file.
- Line syntax is unchanged (MC-14897): one optional space, the payload is trimmed, and a line that is exactly `data:` (or `data:\r`) is not a data line.
- Per committed line:
  - `[DONE]` alone halts (MC-15533).
  - With nothing held: if `JSON.parse(payload)` succeeds, apply it. If not, hold the line.
  - With a line held: if `JSON.parse(held + '\n' + payload)` succeeds, apply it and clear the held line. If not, halt (MC-15531).
  - A blank line while a line is held halts (MC-15532).
  - A throw in the apply after a successful parse halts, as today.
  - Non-data lines: no change.
- Emission rule: a read enqueues its copy only when the copy has not ended (by `[DONE]` or a halt) and holds no unparsed line after the tail is applied. A carry of `''` is not applied, so it is not a blank line.
  - Today a malformed committed line halts with no emission. Now it is held with no emission, and halts at the next data or blank line.
  - A failing tail emits nothing, as before.
- Flush: `decoder.decode()` is appended as today. If the stream has not halted and the carry ends in CR, the carry minus that CR is committed as one complete line with no `onSignature` callback. The previous read's tail copy already saved the signature whose token is in the last emission. Usage is then read from `committed` as today. Flush enqueues nothing: no Gemini apply enqueues.

**S4. `replayGeminiStream` (`streamReplay.ts`).** The source writes one chunk ending after each LF, and after each CR not followed by LF. A final CR also ends a chunk. A CRLF stays one write ending at its LF. The doc comment ("each write ends at its LF byte") is updated.

**S5. Responses (`responsesStreamTransform.ts`).** `processBufferedEvents` takes its events from `takeSseEvents(buffer, final)` (`src/ts/process/mcp/sseEvents.ts`, pure, no imports, MC-14896). This replaces `buffer.split(/\r?\n\r?\n/)` and the final push.
- `takeSseEvents` holds a final CR back and normalises CRLF and CR to LF. Its hold-back is required (E1), and it is not an equivalent mutant.
- The data-line extraction is unchanged: `/^data:\s?/`, newline join, `[DONE]`, and one JSON parse per event. After normalisation the inner `split(/\r?\n/)` sees only LF.

**S6. Oracle, parity tests and comments.**
- `src/ts/process/request/tests/frozenStreamReadersPre2661.ts` is a verbatim copy of the 1a581ccc3 source, with renames only. It is never edited to match the new code (R1, E7).
  - It carries its own copies of `openAIChatStreamTransform`, `applyGeminiLine`, `geminiStreamTransform`, `responsesStreamTransform` with its local helpers, and the `replayGeminiStream` feed loop.
  - It also copies any other function whose body this PR changes.
  - It must not import `applyGeminiLine`, a transform, or any other function this PR changes.
  - It may import helpers whose bodies this PR leaves unchanged: `extractJSON`, the usage parsers, `finishReasonOf`, `extractResponsesTextWith`, `initGeminiStreamState`, `geminiDisplayText` and the like.
  - Gate 2 diffs each copied function against `git show 1a581ccc3:<path>`, and checks in the PR diff that each imported helper's body is unchanged.
- The generated parity suite and the behaviour tests (below).
- Comments that state a now-false invariant are corrected:
  - `applyLine`: "LF stays the only line end".
  - The `chatStreamLineSyntax.test.ts` header: "LF stays the only commit point".
  - The `geminiStreamLineSyntax.test.ts` header.
  - The `replayGeminiStream` doc.
  - The `chatStreamTransform` docstring claim "any byte partition of one body ends with the same last emission", which is narrowed to I10's scope (E2).

Derived decisions, each traced to its source:
- At flush, a trailing CR is a line end (MC-15530, "bare CR is a line end"). With no next read, the CR cannot open a CRLF.
- The flush commit is gated on `doneSnap` alone (MC-15530, F2). A CR line end must count exactly where an LF line end counts.
- The join separator is newline: the SSE rule, as in `sseFields` (MC-14896) and SIZING item 1.
- Hold-back is chosen over the LF-skip mark (MC-15530 allows either; R11).

## Expected files

Application (5):
- `src/ts/process/request/streamLines.ts` (new, S1)
- `src/ts/process/request/openAI/chatStreamTransform.ts` (S2)
- `src/ts/process/request/geminiStreamTransform.ts` (S3)
- `src/ts/nativeReply/streamReplay.ts` (S4: the feed loop and its doc)
- `src/ts/process/request/openAI/responsesStreamTransform.ts` (S5)

New tests:
- `src/ts/process/request/streamLines.test.ts`
- `src/ts/process/request/openAI/chatStreamJoin.test.ts`
- `src/ts/process/request/geminiStreamJoin.test.ts`
- `src/ts/process/request/openAI/responsesStreamLineEnds.test.ts`
- `src/ts/process/request/tests/frozenStreamReadersPre2661.ts` (the oracle)
- `src/ts/process/request/streamReplayJoinParity.test.ts`

Extended tests:
- `src/ts/process/request/streamReplayLineSyntax.test.ts`: bare-CR and multi-line replay rows.
- `src/ts/process/request/streamReplayParity.test.ts`: Responses and Gemini rows with bare CR and multi-line data. Its Gemini `perLineChunks` helper also cuts at bare CR, to mirror S4.
- `src/ts/nativeReply/tests/streamReplay.test.ts`: T7 partition rows (T31).
- Header comments only: `src/ts/process/request/openAI/chatStreamLineSyntax.test.ts` and `src/ts/process/request/geminiStreamLineSyntax.test.ts`.

Unchanged suites that must stay green (21 files, located by `git ls-files` at 1a581ccc3; the set the Gate 1 prototype ran):
- `src/ts/process/request/`: `streamTransformCost` (F1), `streamTransformEquivalence`, `streamReplayParity`, `streamReplayLineSyntax`, `geminiStreamLineSyntax`, `nativeReplyProviderStreams`, `nativeReplyStreamGrant`, `google.signature`, `google.frozenReply`, `usageStreams`, `streamErrors`, `streamMultibyte`, `wholeCharacterStream`, `includeUsage`, `openAIFinishReason`
- `src/ts/process/request/openAI/`: `chatStreamLineSyntax`, `chatStreamFinishReason`
- `src/ts/nativeReply/tests/`: `streamReplay`, `streamReplayProviders`, `streamReplayPartFixture`
- `src/ts/process/mcp/tests/sseEvents`

Source that stays untouched: `src/ts/process/mcp/sseEvents.ts` and `src/ts/nativeReply/blob.ts`.

Records: the session writes its own entries in `Agents/mc/sse2661.md` (MC-15530..15534 already exist). This plan proposes no new entry.

## Invariants and compatibility

Definitions:
- A bare CR is a CR not immediately followed by LF. A CR that is the record's last byte counts as bare.
- An event is the run of lines between blank lines.
- A data line is a line that starts with `data:`. In Gemini, a bare `data:` line is not one.
- A terminated line ends in a line end. The final unterminated segment of a prefix record is a byte prefix of a line.

I1 (MC-15530 replay parity, class P1)
- Scope: records with no bare CR in which every event holds at most one data line. The final unterminated segment counts toward its event.
- Result: `replayStreamRecord` returns the same `modelText`, `stopReason`, normalised `signatures` and usage reports (count and values) as at 1a581ccc3, for all three kinds.
- For chat and Gemini, the live emission sequence (values and key order, ids normalised) also equals 1a581ccc3's at every read partition.

I2 (line-delimited, class P2, F3)
- Scope: records with no bare CR in which every terminated data line's payload parses alone as JSON or is `[DONE]`. Blank-line structure is free, and the final unterminated segment is unconstrained.
- Result: the same as I1.
- Reason: no terminated line is ever held, so the join never runs and the tail meets an empty held list, as today.

I3: CRLF is always one line end, including when a read boundary splits it. This holds in chat, Gemini and Responses, because a final CR is held back.

I4: commit points are line ends only.
- The tail copy never commits.
- Flush commits only a carry that ends in the held-back CR.
- Flush never commits after a `[DONE]` whose emission completed (chat: `doneSnap`) or after a halt (Gemini). After a `[DONE]` whose emission threw (chat: `pendingSnap`), flush commits exactly as an LF line end would (F2).
- Flush never emits and never calls `extractJSON` (E3). In Gemini, flush passes no `onSignature`.

I5: a usage line that ends in a line end is reported once without a blank line, including the last line of a multi-line usage event. An unterminated tail never reports usage, as today.

I6 (chat):
- Apply on the first successful `JSON.parse`: first the newline-joined text, then the payload alone. The result is the same as alone-first (S2 note).
- A successful parse clears the held list, and so does a blank line.
- `[DONE]` is recognised on its own line and clears the list.

I7 (Gemini):
- The stream halts on a failed join, on `[DONE]`, on a throw after a parse, and on a blank line while a line is held.
- At most one line is held, and nothing is emitted while one is.

I8 (Responses):
- Events end at two consecutive line ends of any kind, and the final non-blank rest is processed.
- Replay and live output equal 1a581ccc3's for every record with no bare CR, whatever its data-line structure. Gate 1 r1 executed this on 3,645 records: 0 differences.

I9 (`replayGeminiStream`): one write per line, where a line ends at LF or at a bare CR.

I10 (chat, narrowed per E2):
- For every body in which no `[DONE]` emission throws, the last emission and the usage report do not depend on the read partition.
- Bodies with a `[DONE]` whose emission throws (DeepSeek thinking output with no content) were already partition-dependent at 1a581ccc3 (Gate 1 r1, `g1r1/i10.test.ts`). They are excluded, and this exception predates the change.

Compatibility:
- MC-175: line-delimited and standard SSE providers, upstream-compatible proxies (space-less `data:`, CRLF) and `[DONE]` behave as today (I1, I2, I8).
- MC-223 and MC-774: no export or import path changes.
- MC-350: no storage-format change. Stored bytes and blobs are untouched, so no migration is needed and nothing is overwritten.
  - Already-stored bare-CR or multi-line records now replay to fuller text.
  - Prefix records cut between the CR and LF of a usage line now report that usage (T26; this follows from MC-15530 itself).
- MC-697: no rewrite (Gate 1 r1, "Simpler path": none found).
- MC-14897 line syntax is kept, except its "LF stays the only line end", which MC-15530 replaces.
- MC-14896's splitter is reused unchanged.

## Acceptance scenarios

- A1. Chat: a two-line `data:` event joins, with LF and CRLF, spaced and space-less, at every partition and in replay.
- A1b. Chat: a prefix record that ends in the unterminated second line of a two-line event shows the joined text (tail join).
- A2. Chat: a blank line drops the leftover, and a later line never joins across it.
- A3. Chat: a garbage `data:` line in a line-delimited stream does not block the valid lines after it.
- A3b. Chat: a line that parses alone drops the held lines (MC-15533).
- A4. Chat: `[DONE]` after held lines ends the stream as today.
- A5. A multi-line usage event that ends the stream with an LF and no blank line reports usage once, in chat and Gemini (the t1sec failure).
- A6. Gemini: a two-line join (LF and CRLF). Per-line replay equals the live request, and coarser partitions show no more than the replay. A prefix record cut in the second line shows the joined text (A6b).
- A7. Gemini: a held line that still fails when the next data line is joined halts. This includes a three-line event (MC-15531).
- A8. Gemini: a held line followed by a blank line halts, and later events are not read (MC-15532).
- A9. Gemini: nothing is emitted while a line is held.
- A10. Bare-CR line ends, in chat and Gemini, live at every partition and in replay. This includes a CRLF multi-line event cut between CR and LF.
- A11. `replayGeminiStream` splits at bare CR.
- A12. Responses splits events on CRLF, LF and bare CR, including mixed line ends and every partition. A CRLF two-data-line event cut between CR and LF is unchanged (E1). The live `requestOpenAIResponseAPI` result equals the replay.
- A13. A stream that ends without a blank line:
  - With LF, usage is reported.
  - With a trailing bare CR, usage is reported (flush commit).
  - Flush never commits after a completed `[DONE]` or a halt.
  - After a `[DONE]` whose emission threw, the CR and LF forms report the same usage (F2).
- A14. Line-delimited streams are unaffected, including prefixes cut inside their last line (F3).
- A15. Parity I1, I2 and I8, by a generated differential against the frozen oracle, with non-vacuous class counts. The `part.bin` round trip stays green.
- A16. The 21 listed suites stay green, including `streamTransformCost`, and `pnpm check` reports 0 errors.
- A17. Gemini flush saves no extra signature.
- A18. The join separator is newline.
- A19. Chat flush on a CR-terminated `[DONE]` emits nothing and calls no `extractJSON` (E3).

## Required tests

Pre-fix base for every reproducer: 1a581ccc3 (`claude/sse2661` HEAD).
- Every regression reproducer is DESIGNED, NOT DEMONSTRATED until the implementer records its red run on 1a581ccc3 through the transform or replay entry points.
  - Import, setup and missing-export failures do not count. In particular, the pre-fix red of a test that imports the new `streamLines.ts` must be shown through a transform entry point, not the new module.
  - Gate 1 r1 executed every listed reproducer on the base against a prototype (diagnostic), and this revision's probe executed T21c, T27 and T32 on the base. Those runs are not the PR's tests, so the label stays.
- "Observed" below means seen in a scratch probe on 1a581ccc3, with `extractJSON` mocked: plan 1's `probe/`, this revision's `probe2/`, or Gate 1's `g1r1/behav.test.ts`.
- Local runs on Node 26 need `NODE_OPTIONS=--no-experimental-webstorage` for suites that import `upstreamAgreement.ts`. CI (Node 24) is unaffected.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | A1 chat join | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: replays to `"Y"`, expected `"XY"` (observed, LF and CRLF without space). Same at every partition. | `data: {"choices":[{"index":0,\ndata: "delta":{"content":"X"}}]}\n\n` + a Y chunk; LF and CRLF; `data:` with and without space; partitions: one write, per line, every byte |
| T1b | A1b chat tail join | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: the last emission lacks X (no join) | prefix record that ends after `data: "delta":{"content":"X"}}]}` with no line end; replay `complete: false` and live one write |
| T2 | A2 blank drops leftover | compatibility guard (passes before and after) | 1a581ccc3: passes | held `{"choices":[{"index":0,"delta":{"content":"X"}}` + blank + `data: ]}` + Y chunk: expect `"Y"` |
| T3 | A3 alone fallback | compatibility guard | 1a581ccc3: passes | `data: {not json}\ndata: <A>\ndata: <B>\ndata: [DONE]\n`, no blank lines: expect `"AB"` |
| T3b | A3b alone success drops held | compatibility guard | 1a581ccc3: passes (`"A"`) | held prefix P as in T2, then a line A that parses alone, then `data: ]}`, no blank lines: expect `"A"` |
| T4 | A4 `[DONE]` alone | compatibility guard | 1a581ccc3: passes | `data: {not json}\ndata: [DONE]\ndata: <AFTER>\n\n`: expect the text before `[DONE]` |
| T5 | A5 chat multi-line usage at end | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: no usage report (observed `u0`), expected one | text chunk + `data: {"choices":[],\ndata: "usage":{...}}\n`, no blank line; all partitions; replay `complete` true and false |
| T6 | A5 Gemini multi-line usage at end | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: the first line halts, no usage (observed `u0`) | Gemini text event + two-line `usageMetadata` event ending `\n` |
| T7 | A6 Gemini join | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: replay `"A"` (halt), expected `"ABC"` (observed) | GenerateContentResponse split over two `data:` lines; CRLF and LF; replay, live per line, every byte (prefix property as in `streamReplayParity`) |
| T7b | A6b Gemini tail join | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: `"A"`, expected `"AB"` (observed in g1r1) | prefix record ending in the unterminated second line of a two-line event |
| T8 | A7 failed join halts | compatibility guard (existing T13(c) in `streamReplayProviders.test.ts`, plus a new live-partition row) | 1a581ccc3: passes | `data: {not json}\n` + a valid line: expect the text before |
| T9 | A7 three-line event halts (MC-15531) | compatibility guard (passes before: the first line halts) | 1a581ccc3: passes | `data: {"candidates":[\ndata: {"content":{"parts":[{"text":"B"}]}}\ndata: ]}\n\n` after an A event: expect `"A"` |
| T10 | A8 blank after held halts (MC-15532) | compatibility guard (existing frozen corpus row f, plus a new replay row) | 1a581ccc3: passes (`"A"`, observed) | `data: <A>\n\ndata: {not json}\n\ndata: <B>\n\n`: expect `"A"` |
| T11 | A9 no emission while held | compatibility guard (existing `streamTransformEquivalence` rows f and k, which compare emission sequences at every chunking) | 1a581ccc3: passes | existing corpus; the comparison stays on sequences, not on the last value |
| T12 | A10 chat bare CR | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: replay `""` with no usage (observed), expected `"AB"` + one report | chat body with `\r` as its only line end; every partition |
| T13 | A10 Gemini bare CR | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: replay `""` with no usage (observed), expected `"AB"` + usage | Gemini body with `\r` line ends |
| T14 | A10 CR at a read boundary inside a CRLF multi-line event, chat and Gemini | regression reproducer, DESIGNED, NOT DEMONSTRATED (it fails at base because there is no join; it also kills M2 and M4) | 1a581ccc3: chat `"Y"`, Gemini `""` (observed in g1r1), expected `"XY"` | two-line CRLF event cut exactly between the first line's CR and LF, plus every byte |
| T15 | A10 CRLF never counts as two line ends | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: no join | two-line CRLF event in one read (chat: an extra blank line would drop the held line; Gemini: it would halt) |
| T16 | A11 `replayGeminiStream` bare-CR split | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: `""` (one write; the tail fails), expected `"A"` (observed in g1r1) | `data: <A>\rdata: {bad}\r\rdata: <C>\r\r` |
| T17 | A12 Responses bare CR and mixed line ends | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: replay `""` (observed), expected `"AB"` | `event: response.output_text.delta\rdata: {...}\r\r` twice; mixed CR/CRLF/LF; every partition through `responsesStreamTransform`; live `requestOpenAIResponseAPI` rows in `streamReplayParity` |
| T17b | A12 Responses CRLF two-data-line event cut between CR and LF (E1) | compatibility guard (1a581ccc3 keeps the cut CR in its buffer) | 1a581ccc3: passes | a `response.output_item.done` or function-call event whose JSON spans two CRLF `data:` lines; every partition; compare the last emission with the oracle |
| T18 | A12 Responses CRLF and LF unchanged | compatibility guard | 1a581ccc3: passes | existing `streamReplayParity` Responses rows and `streamReplayProviders` |
| T19 | A13 chat trailing bare CR keeps usage | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: `""` with no usage (observed), expected `"Hi"` + one report | `data: <Hi>\r\rdata: <usage>\r` (record ends) |
| T20 | A13 Gemini trailing bare CR keeps usage | regression reproducer, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: no usage (observed in g1r1) | `data: <Hi>\r\rdata: <usageMetadata>\r` |
| T21a | A13 no chat flush commit after a completed `[DONE]` (E5) | compatibility guard | 1a581ccc3: passes (one write: 1 emission `{}`, `u0`, observed in probe2) | `data: [DONE]\rdata: <usage>\r` run as one write: the chat replay, and the transform with the whole body in one read. Every byte may be added, but it cannot kill M21 |
| T21b | A13 no Gemini flush commit after `[DONE]` or a halt | compatibility guard | 1a581ccc3: passes | `data: [DONE]\rdata: <usageMetadata>\r` and `data: {bad}\r\rdata: <usageMetadata>\r` |
| T21c | A13 DeepSeek: a `[DONE]` whose emission threw, then usage (F2) | LF row: compatibility guard (1a581ccc3 `u1`, observed). CR row: regression reproducer, DESIGNED, NOT DEMONSTRATED (1a581ccc3 `u0`, observed in probe2, expected `u1`) | see class | rule `deepSeekThinkingOutput: true`; `data: [DONE]\ndata: <usage>\n` and `data: [DONE]\rdata: <usage>\r`, as a one-write replay and as one transform read: both must report one usage |
| T22 | A13 LF end without a blank line keeps usage | compatibility guard (existing T10 in both line-syntax files, T12 in `streamReplayLineSyntax`) | 1a581ccc3: passes | existing |
| T23 | A14 line-delimited | compatibility guard (existing T11 in both line-syntax files) | 1a581ccc3: passes | existing |
| T24 | A15 generated parity I1, I2, I8 | compatibility guard (the oracle is the pre-fix code, so it passes on 1a581ccc3 by construction) | 1a581ccc3: passes | F-GEN against `frozenStreamReadersPre2661.ts` |
| T25 | A15 producer anchor | compatibility guard (existing `streamReplayPartFixture.test.ts`, whose fixture the real Rust journal writer wrote) | 1a581ccc3: passes | committed `part.bin` |
| T26 | A15 accepted divergence pinned | regression reproducer of the flush rule, DESIGNED, NOT DEMONSTRATED | 1a581ccc3: `"Hi"/u0` (observed in g1r1), expected `"Hi"/u1` | chat and Gemini prefix records cut between the CR and LF that end a usage line |
| T27 | A17 Gemini flush signature (E6) | compatibility guard | 1a581ccc3: one write 1 save, every byte 2 saves (observed in probe2) | `data: <Hi>\n\ndata: <signed text part>\r` through `geminiStreamTransform` with `saveSignatures: true` and a counting `onSignature`. Assert that the save count equals the oracle's at one write, per line and every byte, that each saved id in the last emission is the one saved for it, and that the replay keeps exactly one signature |
| T28 | A18 newline separator | compatibility guard | 1a581ccc3: passes (both lines fail) | chat `data: {"choices":[{"index":0,"delta":{"content":"X"}}],"n":1\ndata: 2}\n\n` + Y: expect `"Y"`; the Gemini analogue expects a halt |
| T29 | S1 helper unit | diagnostic, plus a guard for the new module (no pre-fix base: new export) | n/a | `end` and `termStart` for LF, CRLF, a final CR held, `\r\r`, `\n\r`, a leading LF, an empty buffer, and `final` |
| T30 | A16 existing suites, including `streamTransformCost` "each byte is decoded once" (F1) | compatibility guard | 1a581ccc3: passes (plan 1 baseline: 70 + 128 tests; the Gate 1 prototype ran the 21-file set) | existing |
| T31 | A10/I10 chat partition invariance for the new bodies | regression reproducer (new rows in `streamReplay.test.ts` T7), DESIGNED, NOT DEMONSTRATED | 1a581ccc3: the bare-CR and multi-line rows give `""` or a missing X | T7 `partitionsOf`; bodies inside I10's narrowed scope only |
| T32 | A19 chat flush on a CR-terminated `[DONE]` (E3) | compatibility guard | 1a581ccc3: passes (one write: 1 emission `{"0":"A"}`; with `extractJson` and `jsonSchema`: 1 `extractJSON` call; observed in probe2) | `data: <A>\n\ndata: [DONE]\r`; the emission count and the `extractJSON` call count (mocked) equal the oracle's at one write and per line |

Fixture F-GEN, built like the real producer (MC-329):
- The journal appends raw provider chunks (`streamed_fetch.rs` `append_part` / `Journal::append`, reopened by Gate 1 r1) and can stop at any offset. So a record is a provider-format SSE body, or a byte prefix of one at any offset.
- Per kind, with a seeded RNG:
  - Chat: `chat.completion.chunk` events:
    - A role chunk.
    - Content deltas: ASCII, Korean, emoji.
    - `reasoning_content` and `reasoning` deltas.
    - `tool_calls` start and argument fragments.
    - A `finish_reason` chunk.
    - An `include_usage` chunk (`choices: []`) and `usage: null`.
    - `[DONE]`, optionally followed by more events.
    - Proxy lines in their own events: `: keep-alive`, `event: ping`, `id: n`, `retry: 1000`.
    - For P1 only, a malformed data line in its own event: `{not json}`, truncated JSON, `data:`, `data: `.
    - A choice without a delta (partial apply, then a throw).
    - Random rule flags, including `deepSeekThinkingOutput`.
  - Gemini: GenerateContentResponse events:
    - Text, thought, `thoughtSignature` and `functionCall` parts.
    - `usageMetadata`, `modelVersion` and `finishReason`.
    - A line that parses but whose apply throws (`parts: [null]`).
    - The same proxy lines, and `[DONE]`.
  - Responses: `event: <type>\ndata: <json>\n\n` events:
    - `output_text` delta and done, reasoning delta and done.
    - Function-call argument delta and `output_item.done`.
    - `completed` with usage, `failed`, `incomplete`, `[DONE]`.
    - Events whose JSON spans two data lines (I8).
  - Each record uses one line-end style (LF or CRLF) and one `data:` spacing. Mixed CRLF and LF records are added for Responses.
  - P2 variant: line-delimited bodies (no blank lines) in which every data line parses alone.
- Records: each complete body, plus prefixes at every k-th byte and at every offset in the last 8 bytes. k is chosen so that each record gets at least 20 prefixes.
- The test computes the class predicates from the bytes with the definitions in Invariants. It counts the records it excludes (bare CR, neither class), so exclusion is visible.
- Minimum counts per kind, each asserted (at least 50 records in every class):
  - P1 with a malformed line
  - CRLF
  - prefix ending mid-line
  - P2 with no blank lines
  - P2 prefix ending inside a data line (F3; Gate 1 r1's corpus held about 2,400 per kind)
  - Responses with a two-data-line event
- Compared values:
  - Replay: `modelText`, `stopReason`, the usage report list, and signatures with ids normalised and contents compared.
  - Live, chat and Gemini: emission sequences at one write, one line per read and two random partitions, against the frozen transforms. Gemini's "one line per read" uses each side's own feed: the frozen LF feed for the oracle and S4 for the new code, which agree on records without a bare CR.
  - Live, Responses: the last emission and usage at the same partitions.
- Runtime budget: about 20 s per kind on CI. Gate 1 r1's comparable two-kind run took 41 s locally (`run-decode-parity.txt`), so the implementer may lower the prefix density as long as the minimum counts still hold.

## Mutants to kill

Each mutant breaks one new rule. The named repository test must fail.

| id | mutant | must fail |
|---|---|---|
| M1 | chat: only LF is a line end | T12, T19, T31 |
| M2 | chat: no hold-back (a final CR is a line end at once) | T14 chat every byte, T1 CRLF every byte |
| M3 | Gemini: only LF is a line end | T13 |
| M4 | Gemini: no hold-back | T14 Gemini, T7 every byte |
| M5 | `replayGeminiStream`: writes split at LF only | T16 |
| M6 | Responses: events split on `/\r?\n\r?\n/` (old) | T17 |
| M7 | Responses: `takeSseEvents` hold-back disabled (a final CR is normalised at once) (E1) | T17b |
| M8 | chat: no join | T1, T5, T14 |
| M9 | chat: a blank line does not clear the held list | T2 |
| M10 | chat: no "alone" fallback while lines are held | T3 |
| M11 | chat: an alone success does not clear the held list | T3b |
| M12 | chat: `[DONE]` tested only when the held list is empty | T4 |
| M14 | Gemini: no join | T6, T7, T7b |
| M15a | Gemini: a failed join falls back to the line alone instead of halting | T8 |
| M15b | Gemini: a failed join keeps holding | T9 |
| M16 | Gemini: a blank line drops a held line without halting | T10, T16, T21b, T24 |
| M17 | Gemini: emits while a line is held | T11 (sequence comparison), T24 |
| M18 | Gemini: the tail is not joined with the held line | T7b |
| M19 | chat: the tail is not joined with the held list | T1b |
| M20 | chat: no flush commit of a CR-terminated carry | T19, T26 |
| M21 | chat: the flush commit ignores `doneSnap` | T21a (one write; every byte cannot kill it, E5) |
| M21b | chat: the flush commit also requires `pendingSnap === null` (the plan 1 rule) (F2) | T21c CR row |
| M22 | Gemini: no flush commit | T20 |
| M23 | Gemini: the flush commit passes `onSignature` | T27 |
| M24 | Gemini: the flush commit ignores the halt | T21b |
| M27 | join with `''` instead of `'\n'` (chat and Gemini each) | T28 |
| M28 | chat: flush emits on a committed `[DONE]` (real controller, or a no-op controller that still runs `emit` and `extractJSON`) (E3) | T32 |
| M29 | chat: decodes the region including its final terminator, then drops the empty last element (F1) | `streamTransformCost` "each byte is decoded once" |
| M30 | chat: a final CRLF terminator is excluded as one byte only, so the decoded text ends in CR and splits into an extra blank line (F1) | T1 CRLF per line (the extra blank drops the held line) |
| M-crlf2 | split `/\r\|\n/` (CRLF counted as two line ends), chat and Gemini each | T15, T1 CRLF, T7 |
| M-gemthrow | Gemini: a throw after a successful parse is swallowed and the stream continues | T24 (F-GEN includes `parts: [null]`) |
| M-chatpartial | chat: apply on a scratch copy and discard it on throw | T24, existing corpus row i |

Earlier survivors M14a/b (#2632, handoff `Agents/stages/2470/STAGE_HANDOFF.md`: "bare CR as a commit point"): MC-15530 now requires this behaviour. Their inverses M1 and M3 are killed by T12 and T13, and the hold-back refinements M2 and M4 by T14 (Gate 1 r1 executed these kills against its prototype).

Expected equivalent mutants (not required; Gate 2 may confirm):
- `replayGeminiStream` cutting at the CR of a CRLF: the transform holds that CR back. Gate 1 r1 matched it with S4 on a sample.
- Removing the tail's trailing-CR strip: `JSON.parse` accepts a trailing CR, and the `[DONE]` outcome emits the same snapshot.
- Removed from this list (E1): "Responses without hold-back" is not equivalent. It is now M7.

## Risks and trade-offs

- **R1 Oracle fidelity.** The frozen copy must be the 1a581ccc3 source with renames only, and must import only helpers whose bodies the PR leaves unchanged (S6, E7). If the oracle drifts or imports a changed function, T24 passes vacuously. Gate 2 diffs it against `git show 1a581ccc3:<path>`.
- **R2 Join cost.** Chat retries the whole held text on each new data line of one event: O(n²) in the size of a broken event. MC-15534 defers a cap to #2763. Gemini holds at most one line (MC-15531).
- **R3 Gemini events of three or more lines halt** (MC-15531, by ruling). Gemini sends single-line JSON.
- **R4 Accepted divergence outside I1.** Prefix records cut between the CR and LF of a usage line now report that usage (T26). Bare-CR and multi-line records replay to more text than an older build showed. Nothing persisted changes.
- **R5 Live Gemini timing.** A read that leaves a line held emits nothing. For a multi-line event, the text appears one read later.
- **R6 Live Gemini halts one line later** (at the next data or blank line). Under I1 the content is unchanged.
- **R7 Shared splitter.** `takeSseEvents` now feeds both MCP and Responses. `sseEvents.test.ts`, T17, T17b and T18 guard both users.
- **R8 Host test environment.** Node 26 needs `NODE_OPTIONS=--no-experimental-webstorage`. This is not a code issue.
- **R9 Bare-CR server, live.** The last line of a lone-CR server waits for the next read, or for flush, to commit. It is shown through the tail copy meanwhile (known limitation, handoff 2470).
- **R10 Anthropic stays LF-only.** No ruling names it. A follow-up is the maintainer's call.
- **R11 Hold-back versus the LF-skip mark.** The mark would remove the flush rule (F2, E3, E5), but it needs state that survives empty reads and changes the commit timing of CRLF reads cut between CR and LF. Hold-back keeps today's commit points for every CRLF and LF partition. Gate 1 r1 "Simpler path" agrees.
- **R12 Restructuring the `[DONE]` emission (S2 option a).** Moving `emit` out of `applyLine` must keep the outcomes `'done'` and `'threw'`, the `pendingSnap` capture, and the tail's "return on done" exactly. Existing `chatStreamFinishReason`, `streamTransformEquivalence` and the DeepSeek rows in F-GEN guard this, and T21c and T32 pin the flush side.

## Finding dispositions

- **F1 (SUBSTANTIVE), ADDRESSED.**
  - S1 now returns `termStart`, and chat decodes `[0, termStart)` (option (a)). For an LF-terminated read these are today's exact bytes. `streamTransformCost.test.ts` joins the must-stay-green list (T30), and mutants M29 and M30 pin the decode boundary.
  - Source reopened: `streamTransformCost.test.ts:188-207` (expects `bodyBytes - chunks.length`; every chunk ends `\n\n`), and `chatStreamTransform.ts:209-212` (today decodes `[0, lastLF)`).
  - Gate 1 r1 executed option (a): 87/87 passed in the cost, equivalence and chat line-syntax suites (`g1r1/run-decode.txt`).
- **F2 (SUBSTANTIVE), ADDRESSED.**
  - The flush commit is gated on `doneSnap === null` alone (S2, I4), and M21 and M21b are restated.
  - T21c is new: a DeepSeek one-write replay and one-read transform of the LF and CR forms. Both must report one usage.
  - Source reopened: `chatStreamTransform.ts:191-222`. After a threw `[DONE]`, a failed retry falls through and commits.
  - Base executed in `probe2`: LF `u1`, CR `u0`.
- **F3 (SUBSTANTIVE), ADDRESSED.**
  - The I2 and P2 predicates constrain only terminated data lines, and the final unterminated segment is free. F-GEN asserts at least 50 "P2 prefix ending inside a data line" records per kind.
  - The reason parity holds is stated under I2.
- **E1 (EDITORIAL), ADDRESSED.** The equivalence claim is withdrawn. T17b (CRLF two-data-line Responses event at every partition) and M7 are added, and I3 now names Responses.
- **E2 (EDITORIAL), ADDRESSED.** I10 is narrowed to bodies in which no `[DONE]` emission throws, and the pre-existing exception is named. The transform docstring is narrowed in S6, and T31 rows stay within that scope.
- **E3 (EDITORIAL), ADDRESSED.** S2 specifies that flush never emits and never calls `extractJSON`. Option (a) is recommended, and an `any`-cast no-op controller is ruled out. T32 and M28 are added, with the base executed in `probe2`.
- **E4 (EDITORIAL), ADDRESSED.**
  - The status line, Summary and Open items now treat MC-15531..15534 as settled.
  - The (B) branches, the conditional on M11 and the "needs an MC-15530 amendment" text are removed.
  - S2 carries the join-order equivalence argument.
  - T1b, T3b and T7b are promoted into the test table.
- **E5 (EDITORIAL), ADDRESSED.** T21a names the one-write replay and the whole-body read, and states that every byte cannot kill M21.
- **E6 (EDITORIAL), ADDRESSED.** T27 is pinned to `data: <Hi>\n\ndata: <signed>\r` and compares save counts with the oracle per partition, not "exactly one".
  - Base executed in `probe2`: one write 1 save, every byte 2 saves.
  - The all-CR body gives 0 saves at base, as Gate 1 r1 said.
- **E7 (EDITORIAL), ADDRESSED.** S6 and R1 state what the oracle copies and what it may import, and Gate 2's check of both.

## Premises

- **REOPENED** (this revision, 1a581ccc3), `chatStreamTransform.ts`:
  - Lines 191-204: the `pendingSnap` retry, then the early return on `doneSnap`.
  - Lines 205-226: `lastIndexOf(0x0A)`, decode of `[0, lastLF)`, `carry` set before the line loop, and `'done'` setting `doneSnap`.
  - Lines 96-111: `[DONE]` emits inside `applyLine` through `control`.
  - Line 62: DeepSeek `emit` throws when `readed["0"]` is undefined.
  - Lines 240-249: flush reports `committed.usage` only.
- **REOPENED**, `streamTransformCost.test.ts`:
  - Lines 188-207: decode-count guard over `Buffer.prototype.toString`.
  - Lines 174-186: the chat parse-once guard. It counts `JSON.parse` calls with exactly the payload, and the new rule parses a line alone once when nothing is held.
  - The only `String.prototype.split` counter is in the Anthropic block (lines 297-352, counter at 336-348), which this PR does not touch.
- **REOPENED**, `geminiStreamTransform.ts`:
  - Lines 92-105: line syntax and `bare`.
  - Lines 186-241: string carry over one `TextDecoder`, the halt on a committed throw, no enqueue on a failing tail, and flush usage.
  - Function list: `initGeminiStreamState`, `geminiDisplayText` and others live in the same file (relevant to E7).
- **REOPENED**, `responsesStreamTransform.ts:267-321` and `sseEvents.ts` (whole file, 39 lines).
- **REOPENED**, `streamReplay.ts:163-207`: the Gemini feed per LF, and the last emission read.
- **REOPENED**, `Agents/mc/sse2661.md`: MC-15530..15533 are product rulings, and MC-15534 is a scope cut naming #2763.
- **REOPENED**, 21 suite paths located by `git ls-files` at 1a581ccc3.
- **REOPENED** (diagnostic execution, this revision): `probe2/base.test.ts` on 1a581ccc3, with `extractJSON` mocked and a counter. Run with `NODE_OPTIONS=--no-experimental-webstorage npx vitest run --config probe2/probe.config.mts` from the worktree: exit 0, 4 of 4 passed. Results (`probe2/obs.txt`):

  | probe | result |
  |---|---|
  | T21c LF, one read | `u1` |
  | T21c CR, one read | `u0` |
  | T21c replay | LF has usage, CR has none |
  | T21a CR, one read | 1 emission `{}`, `u0` |
  | T32, one read | 1 emission; with `extractJson`, 1 `extractJSON` call |
  | T27 | one write 1 save, every byte 2 saves, all-CR 0 saves |

  The probe proves nothing about native behaviour. The worktree status after the run is unchanged: only the session's untracked `Agents/mc/sse2661.md` and `Agents/stages/2661/`.
- **From Gate 1 r1 evidence (diagnostic, the reviewer's prototype, not reopened here):**
  - The parity counts.
  - The F3 class sizes (about 68% of line-delimited records).
  - Responses 0 differences over 3,645 records.
  - The mutant kill table.
  - The 41 s parity run time.
- **Reopened in plan 1 at the same snapshot, not reopened in this revision:**
  - `blob.ts` needs no change.
  - The live Gemini `onSignature` path in `google.ts` saves on every apply, tail copies included.
  - The old frozen oracle `tests/frozenStreamTransforms.ts` predates #2632, so a new oracle is needed.
  - `applyGeminiLine` and `takeSseEvents` usage sites.
  - Plan 1's probe outputs (`probe/obs.txt`).
- **INHERITED FROM SIZING:**
  - The Tier 2 and critical-contract classification, and the opus-reviewer gates.
  - MC block 15530..15539.
  - The t1sec failure modes.
  - The M14a/b description; the mutant diffs themselves were not reopened.
  - "No in-app provider emits multi-line data" (MC-14898, background).
- **UNCERTAIN:**
  - Gemini's production line end (LF or CRLF); both are covered.
  - The upper size of a stored stream record. This bears only on #2763.

## Open items

- No open product question. MC-15530..15533 settle OQ-1 to OQ-4, and MC-15534 (scope cut, #2763) settles OQ-5 for this ticket.
- Proposed new decisions: none.
- Survey: none needed.
- For Gate 2: confirm or refute the two expected-equivalent mutants. Check that the T21a one-write row actually kills M21, and that the T1 CRLF per-line row kills M30.
- Artifacts, all scratch outside every repository:
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/plan2.md` (this file)
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/probe2/probe.config.mts`
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/probe2/base.test.ts`
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/probe2/obs.txt`
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/probe2/out.txt`
- No repository file was written. Vitest's own cache under the worktree's ignored `node_modules` is the only possible side effect.
