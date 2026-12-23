[REJECT]

# Gate 1 round 1: #2661 plan1 (opus-reviewer, persisted-read replay contract)

## Summary

The mechanism follows the rulings. I wrote a scratch prototype that follows S1 to S5 literally and executed it. On 1a581ccc3 it showed:
- I1 and I2 hold: 0 differences against the base transforms over about 7,000 records per kind, at five partitions each.
- The Responses split through `takeSseEvents` gives identical output for every record without a bare CR.
- Every listed reproducer fails on the base for its intended defect.
- The listed mutants are killed by the rows the plan assigns to them.

Three SUBSTANTIVE findings block the plan. Each one is a small fix:
1. S1/S2 decodes the region including its terminator. That fails an existing guard the plan does not list (`streamTransformCost.test.ts`).
2. Chat flush skips its commit when `pendingSnap` is set. A replayed CR record then reports different usage than the same record with LF line ends.
3. The P2 class leaves out line-delimited prefix records that end inside a data line. These are the most common stored shape for line-delimited streams.

No open new-risk hold. No maintainer question.

## Findings

### F1. SUBSTANTIVE: the decode region fails the existing one-decode-per-byte guard
- Classification: defect. Follow-up class: fix-in-this-PR.
- Governing contract: A16 says existing suites stay green. `src/ts/process/request/streamTransformCost.test.ts`, test "each byte is decoded once, not once per read", expects `decoded === bodyBytes - chunks.length`: each read leaves out its final LF.
- Input: S1 says "up to and including the last LF", decoded "with `Buffer` as today", then split with the empty element after the last terminator dropped.
- Expected: the guard passes. Observed (execution, prototype that decodes `[0, end)`): `AssertionError: node Buffer: expected 7324 to be 7283`. 41 is one byte per read (40 events plus `[DONE]`).
- Scope: the "must stay green" list (plan lines 124-131) does not name the suite at all, so the implementer would have to either redesign the decode boundary or edit a performance guard without guidance.
- Closure condition: the plan does one of these and adds `streamTransformCost.test.ts` to the must-stay-green list:
  - (a) Specify that chat decodes the complete region minus its final terminator (1 byte for LF or bare CR, 2 for CRLF) and splits that text on `\r\n|\r|\n` without dropping an element.
  - (b) State an amendment of that guard's expected count and give its reason.
- Option (a) is feasible. Executed with that decode: the cost, equivalence and chat line-syntax suites pass (87/87), and the differential still shows 0 differences for chat and Gemini.

### F2. SUBSTANTIVE: the chat flush rule's `pendingSnap` exclusion makes a CR line end differ from LF
- Classification: defect. Follow-up class: fix-in-this-PR.
- Governing contract: MC-15530, "Bare CR is a line end". Plan I4 and S2 say flush commits only when `doneSnap` and `pendingSnap` are both null, and M21 pins that.
- Reachable state (base `chatStreamTransform.ts:191-222`): after a `[DONE]` whose emission threw, a later read retries `emit(pendingSnap)`. When the retry throws, the read falls through and commits its lines. So with LF line ends, lines after a threw `[DONE]` are committed and their usage counts.
- Input: rule `deepSeekThinkingOutput: true`, record `data: [DONE]\rdata: <usage>\r`. The same record with LF is `data: [DONE]\ndata: <usage>\n`.
- Expected: both forms replay with one usage report. Observed (execution, prototype with the plan's rule):
  - LF form, base and prototype: `u1`.
  - CR form, prototype: `u0`.
  - With the flush gated on `doneSnap` only: `u1`.
- Scope: chat replay of stored records (one write) and live streams, in a narrow corner (DeepSeek thinking output, no content before `[DONE]`, data after it, record ending in a bare CR). Usage is under-reported. No text changes.
- Closure condition:
  - The flush commit is gated on `doneSnap === null` alone.
  - I4, S2 and M21 are restated to match.
  - T21 gains a DeepSeek row with a `[DONE]` whose emission threw, asserting one report for both the CR and the LF replay.
- I1 is unaffected, because an I1 record never ends in a CR.

### F3. SUBSTANTIVE: the P2 class excludes line-delimited prefix records cut inside a data line
- Classification: verification-gap. Follow-up class: fix-in-this-PR.
- Governing contract: the brief's named failure ("line-delimited streams breaking"), and MC-329 fixtures built like the real producer.
- How stored records are produced: the Rust journal appends raw chunks (`streamed_fetch.rs` `append_part` / `Journal::append`) and can stop at any offset.
- What the plan's predicates do:
  - I2 and the F-GEN predicate require "every data line's payload parses alone".
  - A line-delimited prefix that ends inside a data line has an unterminated last data line that does not parse, so it is not P2.
  - It has several data lines in one blank-free "event", so it is not P1 either.
  - Such records are therefore outside both invariants and the T24 differential.
- Observed (execution, my F-GEN-like corpus): these records are 2,388 of 3,538 line-delimited chat records and 2,416 of 3,477 Gemini records (about 68%). The prototype is at parity on all of them (0 differences), so the code is fine and the proof is what is missing.
- Closure condition:
  - The I2 and F-GEN P2 predicate exempts the unterminated final line (any byte prefix of a line).
  - F-GEN asserts at least 50 records per kind of "P2 prefix ending inside a data line".

### E1. EDITORIAL: the expected-equivalent mutant "Responses without hold-back" is not equivalent
- What breaks it: without hold-back, a final CR is normalised to LF in `rest`. The next read's LF then makes `\n\n`, which ends the event.
- Observed (execution, `protoResp.ts` with the hold-back off): 114 partition runs out of 3,645 records times 5 partitions differ in the last emission. In each, a CRLF event with two data lines is cut between CR and LF and its tool-call delta is lost.
- Fix: drop the equivalence claim, and add a T17 row with a CRLF two-data-line event at every partition, so I3 is pinned for Responses too. The hold-back is otherwise pinned only by `sseEvents.test.ts`. The planned reuse of `takeSseEvents` is correct.

### E2. EDITORIAL: I10 claims more than the base delivers
- "The last emission and the usage report do not depend on the read partition, for every body. This keeps the transform's docstring true" is already false at 1a581ccc3.
- Execution, DeepSeek, body `data: [DONE]\n\n` + reasoning event + usage event:
  - One read: last `{"0":"<Thoughts>\nR\n</Thoughts>\n"}`, usage 1.
  - Cut before the usage line: last `{}`, usage 0.
- Fix: restrict I10 to bodies with no `[DONE]` whose emission throws, or name this exception that predates the change.

### E3. EDITORIAL: say how a `[DONE]` line committed at chat flush avoids enqueueing
`applyLine` emits on `[DONE]` through its `control` argument. Specify that flush passes a no-op controller, or skips `[DONE]`, so that I4's "flush enqueues nothing" holds.

### E4. EDITORIAL: update the plan for the answered questions
- The status line, the Summary caveat and Open items still read as open. Cite MC-15531..15534.
- Remove the "(B)" branches (S3, T9), the "only if OQ-3 is answered as recommended" condition on M11, and the "needs an MC-15530 amendment" text.
- Note on S2's join-first order against MC-15533's "applied alone": the two give identical results.
  - Reason: if a held prefix P that is not whitespace fails to parse and `P\nQ` parses, then Q has unbalanced closers, so Q cannot parse alone. A whitespace-only P gives the same value either way.
  - State this so Gate 2 does not read it as a breach.

### E5. EDITORIAL: T21 needs a single-write run to kill M21
After `doneSnap`, chat returns before updating `carry`, so the carry stays frozen. Under per-byte partitions the flush carry no longer ends in CR, and M21 survives. Executed: M21 gives one write `u1`, every byte `u0`. The replay (one write) kills it, so name the replay or the whole-body partition in T21.

### E6. EDITORIAL: pin the T27 fixture
"1a581ccc3: passes (one save)" holds only when the earlier lines end in LF. A body with bare CR throughout replays at base to `""` with zero saves (executed). Specify the fixture, for example `data: <Hi>\n\ndata: <signed>\r`.

### E7. EDITORIAL: what the oracle may import
`frozenStreamReadersPre2661.ts` must carry its own copy of `applyGeminiLine`, because S3 restructures it. It must not import that function from the changed module. Imports of helpers this ticket does not touch (`extractJSON`, usage parsers, `finishReasonOf`, `extractResponsesTextWith`, `geminiDisplayText`) are fine. Say so next to R1.

## Accepted limitations checked (no finding)
- MC-15534 (Kind: scope cut, follow-up #2763): no cap on held text. This is not a rejection criterion. R2's O(n²) note is consistent with it.
- T26 divergence: a prefix cut between the CR and LF of a usage line now reports that usage. This comes from MC-15530 itself, since both of its options (hold-back with a flush commit, or the LF-skip mark) treat a final CR as a line end. It is outside I1 by the plan's byte definition, and the text is unchanged (executed: base `"Hi"/u0`, prototype `"Hi"/u1`). Not a maintainer question.
- Handoff 2470 limitation (a lone-CR server's last line waits): R9 carries it.

## Rulings check
- MC-15530: S1 to S5 implement it.
- MC-15531: a failed join halts, with at most one held line (S3; T9 and M15b).
- MC-15532: in Gemini, a blank line while a line is held halts (S3; T10 and M16).
- MC-15533: contiguous join, a line that parses alone drops the held lines, and `[DONE]` drops them in chat and Gemini (S2 and S3; T3, T3b, T4, M10, M11, M12).
- The equivalence of the join order is covered under E4.

## Evidence

All execution was against `claude/sse2661` at 1a581ccc3. The worktree was clean except the session's untracked `Agents/mc/sse2661.md` and `Agents/stages/2661/`, and is unchanged after this review (`git status --short`). Runtime: Node 26 with `NODE_OPTIONS=--no-experimental-webstorage`, and vitest 4.1.12 from the worktree. `extractJSON` was mocked in the scratch differential tests. The prototype is my reading of the plan, not the implementation. This is diagnostic execution: it says nothing about native behaviour.

1. **Differential, base against prototype** (`g1r1/parity.test.ts`).
   - Corpus: chat and Gemini, 240 generated bodies per kind (P1-style and line-delimited), plus byte prefixes (every k-th byte and the last 8 offsets). Rule flags were random.
   - Partitions: every byte (bodies under 900 bytes), whole, per LF, and two random.
   - Compared: emission sequences with ids normalised, usage report lists, and for Gemini the replay text, stop reason and kept signature contents. Gemini replay was base `feedLF` against prototype `feedS4`.
   - Counts, chat: 7,094 records, 206 with a bare CR (skipped), 4,100 P1 (1,128 with a malformed line), 1,150 P2, 2,388 in neither class (F3), 2,949 CRLF, 6,197 mid-line. 0 differences.
   - Counts, Gemini: 7,073 records, 203 with a bare CR, 4,070 P1 (1,052 malformed), 1,061 P2, 2,416 in neither class. 0 differences.
2. **Existing suites against the prototype**, run through a vitest alias config (`g1r1/proto.config.mts`). The alias was confirmed to reach the prototypes: forcing mutants M16 and RBREAK failed the equivalence rows f and k and the Responses parity rows. Result: 21 files, 339 of 340 passed. The one failure is the `streamTransformCost` decode count (F1).
   - Suites: `streamTransformEquivalence`, `streamReplayParity`, `streamReplayLineSyntax`, `geminiStreamLineSyntax`, `chatStreamLineSyntax`, `chatStreamFinishReason`, `nativeReplyProviderStreams`, `nativeReplyStreamGrant`, `streamReplay`, `streamReplayProviders`, `streamReplayPartFixture`, `google.signature`, `usageStreams`, `streamErrors`, `streamMultibyte`, `wholeCharacterStream`, `includeUsage`, `streamTransformCost`, `google.frozenReply`, `openAIFinishReason`, `sseEvents`.
   - With the F1(a) decode: cost, equivalence and chat line syntax pass (87/87), and the differential still shows 0 differences.
3. **Responses** (`g1r1/resp.test.ts`): 3,645 records without a bare CR, including two-data-line events and mixed CRLF/LF, at five partitions (whole, per LF, per CR, random, every byte). 0 differences between the base and `takeSseEvents`. A bare-CR record replays as `""` at base and `"AB"` in the prototype (T17). Hold-back off: 114 differences (E1).
4. **Reproducers on base and prototype** (`g1r1/behav.test.ts`; base ⇒ prototype):

   | Row | Base | Prototype |
   |---|---|---|
   | T1 (LF; CRLF without space) | `"Y"` | `"XY"` |
   | T5 | `u0` | `u1` |
   | T6 | `u0` | `u1` |
   | T7 | `"A"` | `"ABC"` |
   | T7b | `"A"` | `"AB"` |
   | T12 | `""/u0` | `"AB"/u1` |
   | T13 | replay `""` | `"AB"/u1` |
   | T14 chat | `"Y"` | `"XY"` |
   | T14 Gemini | `""` | `"XY"` |
   | T16 | `""` | `"A"` |
   | T19 | `""/u0` | `"Hi"/u1` |
   | T20 | `u0` | `u1` |
   | T26 | `u0` | `u1` |

   - Every reproducer fails on base for its stated defect. T14 fails there for "no join", which the plan labels honestly.
   - Guards that pass on both: T2, T3, T3b, T4, T8, T9, T10, T21 (both kinds), T28 (both kinds).
5. **Mutant kills** (prototype flags; executed):

   | Mutant | Killed by |
   |---|---|
   | M1 | T12, T19 |
   | M2, M4 | T14 and T1-CRLF every byte, T7 every byte |
   | M3 | T13, T27 |
   | M5 | T16 (`""`) |
   | M8 | T1, T5, T14 |
   | M9 | T2 |
   | M10 | T3 |
   | M11 | T3b (`"AX"`) |
   | M12 | T4 |
   | M14 | T6, T7, T7b |
   | M15a | T8 |
   | M15b | T9 |
   | M16 | T10, T16, T21; differential 4,168 differences |
   | M17 | differential 26,609 differences (emission sequence only; the last text is unchanged, so T11 must compare sequences, as the corpus does) |
   | M18 | T7b; differential |
   | M20 | T19, T26 |
   | M21 | T21 single write only (E5) |
   | M22 | T20 |
   | M23 | T27 (2 saves) |
   | M24 | T21 Gemini `[DONE]` |
   | M27 | T28 (both kinds) |
   | M-crlf2 | T1-CRLF, T7, T14 |
   | M-gemthrow | differential 7,213 differences |

   - Chat M9 to M12 and M19 survive the differential, as expected for P1 and P2. They are killed by their targeted rows.
   - The CRLF-cut feed for `replayGeminiStream` matched `feedS4` on a sample, consistent with the plan's equivalence claim.
   - M14a/b, the earlier #2632 survivors (bare CR as a commit point), are now required behaviour. Their inverses M1 and M3, and the hold-back refinements M2 and M4, are killed as shown.
6. **I10 at base** (`g1r1/i10.test.ts`): see E2.
7. **Source reopened:**
   - `chatStreamTransform.ts:99-249`, `geminiStreamTransform.ts:92-241`, `responsesStreamTransform.ts:267-321`, `streamReplay.ts:163-207`, `sseEvents.ts:5-21`.
   - `streamTransformEquivalence.test.ts` rows f, i, k and its chunkings.
   - `streamTransformCost.test.ts:187-207`.
   - `streamed_fetch.rs`: the journal appends raw bytes.
   - Grep: `applyGeminiLine` and `takeSseEvents` are used only where the plan says.

## Simpler path (advisory, MC-777)
None found. The held list, the CR hold-back and the flush commit follow directly from MC-15530's mechanism. The LF-skip mark the ruling allows would remove the flush rule (F2, E3, E5), but it needs state that survives across reads and changes the commit timing of CRLF reads, as R11 says. No bounded rewrite removes this failure class more simply.

## Maintainer questions
None.

## Rebuttals from the previous round
None (round 1).

## Artifacts
All are scratch files under `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/g1r1/`. No repository file was written. The only possible side effect is vitest's own cache under the worktree's ignored `node_modules`.
- Prototypes: `protoChat.ts`, `protoGemini.ts`, `protoResp.ts`, `lines.ts`, plus `editChat.py` and `editGem.py`.
- Harness and tests: `harness.ts`, `gen.ts`, `parity.test.ts`, `behav.test.ts`, `resp.test.ts`, `i10.test.ts`, `m5.test.ts`.
- Configs: `vit.config.mts`, `proto.config.mts`.
- Outputs: `parity-out.txt` (last written by the F1(a) run), `behav-out.txt`, `resp-out.txt`, `i10-out.txt`, `m5-out.txt`, and the `run*.txt` and `run-mut-*.txt` logs.
- Report: `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/gate1-r1.md`.
