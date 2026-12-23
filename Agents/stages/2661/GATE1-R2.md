[EDITORIAL]

# Gate 1 round 2: #2661 plan2 (opus-reviewer, persisted-read replay contract)

## Summary

The three round-1 SUBSTANTIVE findings (F1, F2, F3) are resolved in source terms, and so are E1 to E7. I updated the round-1 prototype to plan 2's rules (decode `[0, termStart)`, flush gated on `doneSnap` alone, flush never emits) and ran it on 1a581ccc3:
- I1/I2 parity holds over the widened P2 class, including line-delimited prefix records cut inside their last data line. The differential found 0 differences over about 14,000 records, including about 2,400 F3 records per kind.
- The 21 existing suites pass: 340 of 340.
- Every new mutant is killed by the row the plan assigns to it, and T21c's CR row fails on base for the intended defect.

I found two EDITORIAL findings and no SUBSTANTIVE one. There is no open new-risk hold and no maintainer question. This is round 2; an EDITORIAL round neither counts toward the reject streak nor breaks it.

## Findings

### N1. EDITORIAL: name the Gemini whitespace-only held line that no longer halts
- The changed behaviour, consistent with the rulings: in a Gemini event, a line `data: ` (its payload trims to `''`) followed by a valid `data:` line now applies the valid line. At 1a581ccc3 the stream halts at `data: `.
  - Reason: `JSON.parse('' + '\n' + Q)` parses exactly when Q does, and Gemini has no "alone" fallback.
  - This follows MC-15530 and MC-15531 literally: the held line no longer fails once it is joined.
  - The record is outside I1 and I2: the event has two data lines, and the payload of `data: ` does not parse.
- Executed (`g1r2/ws.test.ts`), record `data: <A>\n\ndata: \ndata: <B>\n\n`:
  - Gemini replay: base `"A"`, prototype `"AB"`.
  - Chat: `"AB"` on both, as the S2 whitespace note predicts.
- The gap: the S2 equivalence note covers chat only. R4 ("multi-line records replay to more text") covers this case only generically.
- Fix: one line in R4 or Compatibility naming this Gemini case. Optionally, add a pin row next to T8 or T9, so that Gate 2 does not read it as a breach of "a malformed line halts".

### N2. EDITORIAL: the "Unchanged suites that must stay green" list includes edited files
- That list names `streamReplayParity`, `streamReplayLineSyntax` and `streamReplay`, which "Extended tests" also extends.
  - `streamReplayParity` also gets its `perLineChunks` helper changed.
- It also names `chatStreamLineSyntax` and `geminiStreamLineSyntax`, whose headers change.
- Fix: say "existing rows unchanged" for those five files, or move them out of the "unchanged" heading.
- The helper change is safe for rows without a bare CR (its LF cuts are identical). M5 is still killed through the replay entry point by T16, so this is wording only.

## Round-1 findings: resolution check (in source terms)

| Finding | Closure condition | Plan 2 | Checked |
|---|---|---|---|
| F1 | Decode the region minus its final terminator, split without dropping an element, and list `streamTransformCost` as must-stay-green | S1 `termStart` and S2 decode `[0, termStart)`. Cost suite listed (T30). M29 and M30 added | Executed. Plan-2 prototype: 21 suites, 340/340. M29 fails the cost guard (`expected 7324 to be 7283`). M30 is killed by T1 CRLF per line (`"Y"` vs `"XY"`). One write does not kill it, as plan Open items says. Source: `chatStreamTransform.ts:209-212` decodes `[0, lastLF)` today, and `streamTransformCost.test.ts:188` is the guard. RESOLVED |
| F2 | Flush gated on `doneSnap === null` alone, with I4, S2 and M21 restated and a DeepSeek threw-`[DONE]` row for CR and LF | S2, I4 and the derived decisions say "doneSnap alone". M21b added. T21c added | Executed. T21c LF: base and plan2 both `u1`. T21c CR: base `u0`, plan2 `u1`, M21b `u0`. Over all two-chunk cuts, plan2 CR and LF usage differ 0 times, and M21b differs 100 times. Source: `chatStreamTransform.ts:191-222`. The retry runs at the same read in both forms, and `doneSnap` stops the flush commit in both, so the flush commit equals the LF commit. RESOLVED |
| F3 | P2 exempts the unterminated final segment, and F-GEN asserts at least 50 P2 prefixes ending inside a data line per kind | I2 and the definitions constrain only terminated data lines. The minimum count is in F-GEN | Executed (see I1/I2 below). RESOLVED |
| E1 | Withdraw the equivalence claim, and add a Responses CRLF two-data-line row | M7 and T17b added. I3 names Responses | Executed. T17b `output_item.done`: plan2 matches base at all 216 partitions (all two-chunk cuts, one write, every byte), and M7 differs in 2. The `function_call_arguments.delta` variant: 179 partitions, 0 against base, and M7 differs in 2. RESOLVED |
| E2 | Narrow I10 | I10 narrowed, and the docstring narrowing is in S6 | RESOLVED |
| E3 | Flush must not emit | S2 option (a) or (b). An `any` no-op controller is ruled out. T32 and M28 added | Executed. T32 with `extractJson`: base and plan2 give 1 emission and 1 `extractJSON` call at one write, and 3 and 3 per line. M28 (no-op controller that still runs `emit`) gives 2 and 4 calls, so it is killed. Without `extractJson`, the no-op variant changes no count, so the kill depends on the `extractJson`/`jsonSchema` rule that T32 names. RESOLVED |
| E4 | Fold in the answered questions and state the join-order equivalence | Done. The leftover mentions at plan lines 412 and 477 only describe the removal | RESOLVED |
| E5 | T21 single write | T21a names the one-write row | Executed. T21a: base and plan2 give 1 emission `{}` and `u0`. M21 one write gives `u1` (killed). M21 every byte gives `u0` (survives, as stated). RESOLVED |
| E6 | Pin the T27 fixture | `data: <Hi>\n\ndata: <signed>\r`, save counts compared with the oracle per partition | Executed. Saves, base and plan2: one write 1 and 1, per line 1 and 1, every byte 2 and 2. M23: 2, 2 and 3 (killed at every partition). RESOLVED |
| E7 | Oracle import rule | S6 and R1 | RESOLVED. `initGeminiStreamState` and `geminiDisplayText` live in the changed module, and S6 makes Gate 2 check that their bodies are unchanged |

## Rebuttals from the previous round

None. Plan 2 marks all 10 dispositions ADDRESSED and rebuts none. The table above checks each one.

## I1/I2 over the widened P2 class (item 3)

Execution: `g1r2/parity.test.ts` with `g1r2/gen.ts`. The generator was extended with P1 events that hold a malformed data line together with an `event:`, `id:` or comment line in the same event, plus F3 counters. Base 1a581ccc3 was compared with the plan-2 prototype.

| Kind | Records | Excluded (bare CR) | P1 | P1 with a malformed line | P2 | Terminated lines parse, tail does not (F3) | Tail is a data line (all) | No blank line | Differences |
|---|---|---|---|---|---|---|---|---|---|
| Chat | 7,093 | 211 | 4,094 | 1,500 | 1,015 | 2,388 | 2,519 | 3,396 | 0 |
| Gemini | 7,073 | 196 | 4,077 | 1,355 | 995 | 2,416 | 2,538 | 3,312 | 0 |

- No records fell outside both classes after the bare-CR exclusion.
- Partitions:
  - Chat: every byte (bodies under 900 bytes), whole, per LF and two random. The comparison is the full emission sequence with ids normalised, plus usage.
  - Gemini: the replay feeds (base LF feed against S4) and the same partitions. The comparison covers emissions, usage, text, stop reason, the kept signatures and the save count.
- Why parity holds, checked against source:
  - In P2 no terminated line is ever held, so the join never runs, and the tail meets an empty held list (chat) or no held line (Gemini) exactly as today.
  - In P1 a held line is cleared at the next blank line (chat) or halts there (Gemini). Today's Gemini halts at the line itself, with the same committed state and the same emissions.
  - No P1 or P2 record ends in a CR, so the flush commit never fires.
- A prefix cut between the CR and LF of a usage line is bare by the plan's definition, so it is excluded (T26, an accepted divergence that comes from MC-15530).
- Responses I8: not rerun. Round 1 found 0 differences over 3,645 records, and plan 2 does not change S5 beyond naming M7 and T17b.

## Tests and mutants (item 4)

These results come from the plan-2 prototype. Base means the actual 1a581ccc3 transforms.

| Row or mutant | Result |
|---|---|
| T1b (reproducer) | Base: live `{}`, replay `""` (no X), so it fails on the intended defect (no tail join). Plan2: `{"0":"X"}`. M19: `{}`, killed |
| T21c CR (reproducer) | Base `u0`, plan2 `u1`. Fails on the intended defect |
| T21a, T17b, T27, T32 (guards) | Pass on base, and plan2 matches base. Kills: M21 (one write), M7, M23 and M28 |
| M29 | Killed by `streamTransformCost` |
| M30 | Killed by T1 CRLF per line |
| M21b | Killed by T21c CR |

The kills from round 1 are not repeated (M1 to M5, M8 to M12, M14 to M20, M22, M24, M27, M-crlf2 and M-gemthrow, from `g1r1/behav.test.ts` and the `run-mut-*` logs). Plan 2 changes none of those rules.

## New defects looked for (item 5)

- **Flush gated on `doneSnap` alone.** Checked for a case where, in the LF form, the `pendingSnap` retry succeeds at the final read but the CR form still commits at flush. There is none: the retry runs first in the same read in both forms. Executed: 0 mismatches across cuts.
- **Option (a) restructure** (emission moved out of `applyLine`). Today's tail `'threw'` path calls `emit` twice: inside `applyLine`, then `emit(current)`. Option (a) keeps that. No change in `extractJSON` calls under the guard (T32 per line: 3 and 3).
- **S1 edge cases**, checked by reasoning:
  - `\r\r`, `\n\r`, a leading CRLF and an empty buffer give the same lines as today's `lastLF` for LF input.
  - `end === 0` (no line end) must stay distinct from `termStart === 0` with `end > 0` (one blank line). T29 lists both.
- **Gemini tail of `\r`** (a read cut inside a blank CRLF). Whether the tail is treated as blank or as a non-data line, the copy enqueues exactly when base does.
- The only new divergence found is N1, which is outside the parity classes and consistent with the rulings.

## Accepted limitations checked (no finding)
- MC-15534 (scope cut, follow-up #2763): the held text has no cap. Not a criterion. R2 is consistent with it.
- T26: a prefix cut between the CR and LF of a usage line now reports that usage. This comes from MC-15530, and the plan's bare-CR definition keeps it outside I1. Unchanged since round 1.
- Handoff 2470: on a lone-CR server the last line waits to commit (R9).
- I10 exception for a `[DONE]` whose emission throws: pre-existing (round-1 `g1r1/i10.test.ts`).

## Rulings check
- MC-15530 to MC-15533: unchanged since the round-1 check.
- F2's gate follows MC-15530 ("bare CR is a line end"): a CR line end now counts exactly where an LF line end does.
- N1 follows MC-15531 literally.

## Simpler path (advisory, MC-777)
None found. Plan 2 keeps round 1's mechanism. The revisions are local: a decode boundary, one gate condition and a no-emission flush. The LF-skip mark is still the only alternative, and R11's reasons against it stand.

## Maintainer questions
None.

## Non-blocking improvements
- T32 could also run with a recording controller passed to `flush`, so that the "real controller" variant of M28 is killed by the emission count, independent of the `extractJson` rule.

## Evidence
- Snapshot: worktree `claude/sse2661` at 1a581ccc3. `git status --short` before and after showed only the session's untracked `Agents/mc/sse2661.md` and `Agents/stages/2661/`, so it is unchanged.
- Runtime: Node 26 with `NODE_OPTIONS=--no-experimental-webstorage`, and vitest 4.1.12 from the worktree, run with `npx vitest run --config <scratch config>`. `extractJSON` was mocked (identity, with a call counter).
- The prototype is my reading of plan 2, not the implementation. All of this is diagnostic execution and says nothing about native behaviour.
- `pnpm check` was not run: there is no implementation diff at Gate 1.
- Runs and results:
  - `run-r2-{plan2,M21,M21b,M28,M30,RNOHOLD,M23}.txt`: each 6 of 6 tests passed (the tests log values and assert nothing). Values are in `r2-out.txt`.
  - `run-suites-plan2.txt`: 21 files, 340 of 340.
  - `run-suites-M29.txt`: 1 failed, the cost guard.
  - `run-parity-plan2.txt`: 2 of 2 passed (asserting 0 differences) in 40.6 s. Counts are in `parity-out.txt`.
  - `run-t1b-*.txt` with `t1b-out.txt`, and `run-ws.txt` with `ws-out.txt`.
- Source reopened:
  - `chatStreamTransform.ts:1-251`
  - `geminiStreamTransform.ts:80-242`
  - `responsesStreamTransform.ts` `processBufferedEvents` and the transform
  - `sseEvents.ts:1-40`
  - `streamReplay.ts` `replayGeminiStream`
  - `streamTransformCost.test.ts` "each byte is decoded once"
  - `Agents/mc/sse2661.md`
- Grep: `takeSseEvents` is used only by `mcplib.ts` (non-test).

## Artifacts
All are scratch files under `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/g1r2/`. No repository file was written. The only possible side effect is vitest's own cache under the worktree's ignored `node_modules`.
- Prototypes: `protoChat.ts` (edited to plan 2, with flags M21, M21b, M28, M29, M30), `protoGemini.ts`, `protoResp.ts` and `lines.ts`.
- Harness and tests: `harness.ts`, `gen.ts` (extended), `parity.test.ts` (F3 counters), `r2.test.ts`, `t1b.test.ts` and `ws.test.ts`.
- Configs: `vit.config.mts` and `proto.config.mts`.
- Outputs: `r2-out.txt`, `parity-out.txt`, `t1b-out.txt`, `ws-out.txt` and the `run-*.txt` logs.
- Report: `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/gate1-r2.md`.
