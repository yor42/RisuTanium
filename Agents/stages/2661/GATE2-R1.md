[EDITORIAL]

# #2661 Gate 2, round 1 (opus-reviewer)

## Summary

- Changed critical contract: the persisted read of stored native-reply stream records. `replayStreamRecord` replays them through the chat, Gemini and Responses transforms.
- Failure scenario I tried to falsify: a stored record with no bare CR and no multi-line event replays to different text, usage, finish state or saved signatures. That includes usage when a stream ends without a blank line, line-delimited streams and line-delimited prefix records. I also checked live partitions, including a CR at a read boundary.
- Result: not falsified.
  - The frozen oracle is a verbatim copy of 1a581ccc3 apart from the renames.
  - My own independent line-level differential found 0 differences in 52,633 compared chat and Gemini records and 75,190 Responses records, at every feed.
  - The 34 reproducers fail at base on assertions about the intended defect.
  - All 25 sampled mutants that are not equivalent are killed.
  - `pnpm check` gives 0 errors.
- No SUBSTANTIVE finding. There are four EDITORIAL findings (comments and test headers, plus two test rows that are narrower than the plan). None of them affects behaviour.
- Snapshot: worktree `/home/yor42/Projects/RisuTanium/.claude/worktrees/sse2661` at HEAD 1a581ccc3, with the working-tree diff `git diff HEAD` sha256 d2854d8f2ea5ecc98553b954ff5afc3e53453cac09035b42832da6abbf583308. That equals `impl1.diff`, both at the start and at the end. Node with `NODE_OPTIONS=--no-experimental-webstorage`, vitest 4.1.12, Linux.

## Findings

**G2-E1 (EDITORIAL). `chatStreamJoin.test.ts` header names T31.** The header lists "T31 (partitions)" among this file's regression reproducers. T31 is the three new rows in `src/ts/nativeReply/tests/streamReplay.test.ts` ("T7 chunk invariance"). Either drop it from the header or point the header to that file.

**G2-E2 (EDITORIAL). T32 and T27 are narrower than the plan's rows.**
- The plan has T32 compare the emission count and the `extractJSON` count with the oracle at one write and per line. The test checks one write only, and against fixed zero deltas rather than the oracle.
- The plan has T27 compare save counts with the oracle at each partition. The test asserts 1 save at one write, plus id/token agreement at every byte. impl1.md names this deviation.
- Neither gap leaves a mutant alive: M28 is killed by T32, and M23/R-gem-flush-onSig is killed by T27.
- T24 cannot stand in for T27. T27's body ends in a CR, so it is outside T24's compared classes. impl1.md's sentence that T27's count equality is asserted "indirectly, through T24" therefore overstates the case. The direct assertion at one write is what kills the mutant.

**G2-E3 (EDITORIAL). Gemini comments and an equivalent branch.**
- The `halted` comment in `geminiStreamTransform` lists "A committed `[DONE]`, a failed join or a throw while applying". It leaves out "a blank line while a line is held" (MC-15532). The `readGeminiLine` doc does name that case.
- The `line === '\r'` half of the blank test in `readGeminiLine` is an equivalent mutant: R-gem-blank-CR survived, as expected.
  - Committed lines never carry a CR, because `LINE_END` strips it, and the flush slices it off. So a `'\r'` line occurs only as the tail carry.
  - There, a held line already suppresses the enqueue through `tailHeld.payload !== null`.
  - The branch is harmless, but it reads as if a committed `\r` line can exist.

**G2-E4 (EDITORIAL). Comment layout.**
- The `chatStreamLineSyntax.test.ts` header now has one line of about 150 columns. The rest of the block wraps at about 120.
- The rewrapped `replayGeminiStream` doc leaves one line of about 142 columns.
- Both are cosmetic.

No SUBSTANTIVE finding, so no finding classification, plan-level or follow-up class is needed beyond "known-limitation / editorial" for the four above.

## Previous-round rebuttals

None. This is Gate 2 round 1.

## Accepted limitations checked (not findings)

- MC-15534 (scope cut, #2763): the chat held text has no cap, so a broken event costs O(n²) (R2). It is reported as an accepted limitation for this ticket only. It is not a criterion.
- R4 (PLAN.md, GATE1-DISPOSITION N1): some records change by design.
  - Prefix records cut between the CR and LF of a usage line now report usage (T26).
  - Bare-CR and multi-line records replay to fuller text.
  - A held whitespace-only Gemini payload joins (N1).
  - All of these fall outside I1/I2. I checked that the parity classes exclude them: the `classify` predicates in `streamReplayJoinParity.test.ts` treat a final CR as bare.
- R5/R6 (live Gemini emits one read later and halts one line later): inside I1 the emissions are unchanged. My probe compares full emission sequences, including every-byte feeds.
- I10 narrowing (a `[DONE]` emission that throws) was already partition-dependent before this change. The docstring is narrowed to match.

## Evidence

### 1. Plan conformance (reasoning plus source reads)

- **S1** (`streamLines.ts`): `lastLineEnd` returns `end`/`termStart`. A final CR is held back unless `final`. `LINE_END` is `/\r\n|\r|\n/`. Matches.
- **S2** (`chatStreamTransform.ts`):
  - Chat decodes `[0, termStart)`. For an LF read that is the same byte range as base's `[0, lastLF)`, so `streamTransformCost` stays green.
  - The held list is a closure array, and the tail gets a copy.
  - `[DONE]` is tested before any join and clears the held list.
  - Join first, then the line alone; push when both fail; a blank line `''` clears the list.
  - `emitDone` keeps the `'done'`/`'threw'` outcomes and `pendingSnap`. Option (a) is used.
  - The flush commit is gated on `doneSnap === null` only, and it never emits.
  - I diffed this against `git show 1a581ccc3:…/chatStreamTransform.ts`: the apply body is byte-identical inside its try/catch.
- **S3** (Gemini): `classifyGeminiLine` + `applyGeminiData` + `readGeminiLine`.
  - At most one held line.
  - The stream halts on a failed join, on `[DONE]`, on a throw after a parse, and on a blank line while a line is held.
  - Nothing is enqueued while a line is held, and an empty carry is not applied.
  - Flush commits a carry that ends in CR, with no `onSignature`, and only when the stream has not halted.
  - The `applyGeminiData` body is the base body re-indented. No caller of `applyGeminiLine` exists outside the oracle: grep over `src` for `applyGeminiLine` found only the oracle.
- **S4** (`streamReplay.ts`): a write ends after an LF or after a CR not followed by LF.
- **S5** (Responses): only `processBufferedEvents` changed, and it now uses `takeSseEvents`. The inner data extraction is unchanged. The `diff` of lines 1–169 against base shows only the added import.
- **S6**: the oracle and comments are covered below.
- Deviations in impl1.md: I checked each one.
  - `applyGeminiLine` was removed as S3 describes.
  - The `Transformer` capture driver is a test-harness choice, which I accept.
  - T21c and T24 follow the plan.
  - T27: see G2-E2.
  - The T17b fixture fix is confirmed: M7 is killed by T17b (below).
- **Hand-back checklist versus diff**: the 16 files in impl1.md match `git diff HEAD --stat`. `sseEvents.ts` and `blob.ts` are unchanged (`git diff 1a581ccc3 --stat` on both is empty).

### 2. Oracle fidelity (executed)

I extracted each copied function from `git show 1a581ccc3:<path>` and diffed it against `src/ts/process/request/tests/frozenStreamReadersPre2661.ts`, with the renames undone.
- Chat (`OpenAIStreamState` through the end of `openAIChatStreamTransform`): only base doc comments differ.
- `applyGeminiLine` + `geminiStreamTransform`: the only differences are that the oracle drops `export` from the line function, plus interleaved doc and interface lines.
- `responsesStreamTransform`: identical. The only difference is the trailing `frozenGeminiLfWrites` doc.
- `frozenGeminiLfWrites` equals the base `replayGeminiStream` feed loop (read side by side).

The oracle imports these, and I checked each one:
- `extractJSON`, the usage parsers, `FINISH_REASON_KEY`, `finishReasonOf`, and the types: the diff of `src/ts/usage`, `src/ts/process/templates`, `finishReason.ts` and `chatBodyParse.ts` against base is 0 lines.
- `extractResponsesTextWith` and `extractResponsesFunctionCalls`: identical, by the Responses diff above.
- `initGeminiStreamState`: the body diff against base is empty.
- The type-only imports from the changed files (`OpenAIChatStreamIo`, `GeminiSignatureRecord`, `GeminiSignatureRule`, `GeminiStreamIo`, `ResponsesReadRule`, `ResponsesStreamIo`) carry no behaviour.
- The oracle imports no function this PR changes. R1 and E7 hold.

### 3. Tests (executed)

- **After**, in the worktree: `NODE_OPTIONS=--no-experimental-webstorage npx vitest run <26 files>` passed 26 files and 399 tests, exit 0. The 26 files are the 21 named unchanged and extended suites plus the 5 new test files; the list is in `g2r1/files.txt`. Log: `g2r1/run-after.txt`.
- **Scratch copy**: `g2r1/copy` holds `src`, the configs and the `part.bin` fixture, with `node_modules` symlinked. It runs under `vitest.scratch.config.ts`, which only adds `server.fs.strict=false` for the symlink. Same result there, 26/399 (`g2r1/run-copy-after.txt`).
- **Red**: only the four changed application files in the copy were swapped for `git show 1a581ccc3:<path>`; `streamLines.ts` was kept. Result: 6 files and 34 tests failed, 365 passed (`g2r1/run-red.txt`). This matches impl1.md's count.
  - Every failure is an `AssertionError` on text or usage, except one `TypeError` in Gemini T14. That one reads `emissions[last]['0']` when there is no emission at all, because base halts with no join. It is the intended defect, not setup.
  - There are no import errors. Every test import exists at base: only the `streamLines.test.ts` import is new, and it passes on its own module.
  - The failing tests are T1, T1b, T5, T12, T14, T15, T19 and T21c for chat; T6, T7, T7b, A9, N1, T13, T14, T15, T20 and T26 for Gemini; T17; the seven new replay rows; the five new parity rows; and the three T31 rows.
- After the red run I restored the copy and checked it with `cmp`. A later `diff -rq` of the worktree `src` against the copy `src` showed no differences apart from my probe file.
- **Reviewer differential probe** (`g2r1/copy/src/ts/process/request/g2probe.test.ts`, scratch only). It uses its own line-level generator, different from T24's event generator:
  - proxy or comment lines inside events, and stray `data`/`dat`/` ` lines
  - 0–3 blank runs, and LF/CRLF mixed per line
  - spacing of `''`, one space or two spaces
  - malformed payloads `{not json}`, `{"choices":[`, `''`, `' '`, `[1,`, `"x`, `null`, `123`
  - `[DONE]` mid-stream
  - DeepSeek, multiGen and `extractJson`+`jsonSchema` (mocked)
  - Gemini signatures on and off, plus `parts:[null]`
  - prefixes at random steps and at every byte in the last 10 bytes

  Records are classified with the plan's P1/P2 predicates. Each record is fed as one write, one write per line (the new S4 feed against the frozen LF feed), a random partition, and every byte for one body in eight.

  It compares the full emission JSON (ids normalised), the usage list and the Gemini saved signatures, and asserts 0 `extractJSON` calls during chat flush.
  - Result: 3/3 passed, exit 0.
  - Chat: 33,035 records, 24,918 compared, 1,399 P1-with-malformed, 23,519 P2, 12,307 with two or more data lines in an event (P2 only).
  - Gemini: 33,864 records, 27,715 compared, 886 P1-with-malformed, 26,829 P2, 13,500 multi.
  - Responses: 75,190 no-bare-CR records compared on the last emission and usage. Their bodies mix pretty-printed multi-data-line JSON, event lines, blank runs, `[DONE]` and `{bad` events.
  - Stats file: `g2r1/probe-stats.txt`.

  The probe is not vacuous: mutant M16 (a Gemini blank line while a line is held does not halt) makes it fail.
- **`pnpm check`** in the worktree (`NODE_OPTIONS=--max-old-space-size=8192`): `COMPLETED 12421 FILES 0 ERRORS 9 WARNINGS`, exit 0 (`g2r1/check.txt`). The warnings are pre-existing (Svelte `state_referenced_locally` and tsconfig "would overwrite input file").

### 4. Mutants (executed; my own script `g2r1/mut.py`, applied to the scratch copy only and restored in `finally`)

The test set is the 26 files. Logs are `g2r1/mut-run.out` and `g2r1/mut-run2.out`, with per-mutant `g2r1/mut-*.json`.

| mutant | result | killed by (sample) |
|---|---|---|
| M1 chat LF-only line ends (inverse of M14a, bare CR as a commit point) | KILLED | T12, T19, T21c, T7 bare-CR row, replay T12/T13, T26 |
| M2 chat no hold-back | KILLED | T1, T5, T14, T7 CRLF row |
| M3 Gemini LF-only (inverse of M14b) | KILLED | T13, T20, T26, replay T12/T13, parity bare-CR row |
| M4 Gemini no hold-back | KILLED | T7, T6, T14, T24 gemini |
| M5 replay writes at LF only | KILLED | T16 |
| M7 Responses `takeSseEvents` hold-back disabled | KILLED | T17b, T24 responses |
| M21 chat flush ignores `doneSnap` | KILLED | T21a (one write) |
| M21b flush also needs `pendingSnap === null` | KILLED | T21c |
| M28 chat flush emits a committed `[DONE]` on the real controller | KILLED | T32 |
| M16 Gemini blank while held drops the line and continues | KILLED | T10, T21b, T24, T16, T9/T10, reviewer probe |
| M15a Gemini failed join falls back to the line alone | KILLED | T8, Gemini T13(c), parity "malformed complete line" |
| M14 (Gemini no join) | KILLED | T7, T7b, A9, T6, T8 |
| M27 chat join with `''` | KILLED | T28 |
| M9 (chat blank does not clear the held list) | KILLED | T2 |
| `lastLineEnd` termStart ignores the CR of a final CRLF (M30 class) | KILLED | chat T1, T5, T14; Gemini T7, T6; T29 |
| `LINE_END` = `/\r\|\n/` (M-crlf2) | KILLED | T7 CRLF, Gemini T7, T6, T14 |
| chat tail gets the live held list, not a copy | KILLED | T1, T1b, T7 rows |
| Gemini tail shares `held` | KILLED | T7, T7b, T6 |
| Gemini flush passes `onSignature` (M23) | KILLED | T27 |
| Gemini flush ignores the halt (M24) | KILLED | T21b |
| Gemini enqueues while a line is held (M17) | KILLED | A9, T24, `streamTransformEquivalence` |
| R-gem-blank-CR (drop `line === '\r'`) | SURVIVED, equivalent | see G2-E3 |
| R-chat-alone-first (alone parse before join) | SURVIVED, equivalent | the plan's E4 argument holds: a held non-whitespace P that fails to parse but parses joined with Q means Q cannot parse alone; a whitespace-only P gives the same value |
| EQ replay cuts at the CR of a CRLF too | SURVIVED, equivalent | the plan's expected equivalent is confirmed: the transform holds that CR back |
| EQ chat tail without the trailing-CR strip | SURVIVED, equivalent | the plan's expected equivalent is confirmed: `JSON.parse` accepts a trailing CR, and a `[DONE]\r` tail emits the same snapshot through the fall-through emit |

The plan's Gate 2 open items:
- T21a (one write) does kill M21.
- The CRLF row of chat T1 kills the termStart (M30-class) mutant.
- Both expected-equivalent mutants are confirmed equivalent by survival plus reasoning.

The earlier M14a/b survivors (bare CR as a commit point) are now required behaviour, and their inverses M1 and M3 are killed.

### 5. Reasoning on the replay contract (not execution)

- **Chat and Responses replay** use one write (`streamReplay.ts`, `replayOpenAIChatStream` and `replayResponsesStream` enqueue `bytes` once). **Gemini replay** uses the S4 per-line feed.
  - T24 and my probe both compare the one-write feed, and the S4 feed against the frozen LF feed.
  - Replay output (`modelText`, `stopReason`, signatures filtered by token) is a pure function of the last emission and the collected records, through unchanged display functions.
  - So emission-sequence, usage and saved equality implies replay equality for those records.
- **Live CR at a read boundary.**
  - Chat and Gemini hold back a final CR, so a CRLF cut between CR and LF commits at the same point as base, and the tail sees the same `…\r` carry that base saw.
  - Responses holds the CR through `takeSseEvents`.
  - My probe's random and every-byte feeds and T14, T17b and T24 exercise this.
- **Flush commit** happens only for a carry that ends in a held-back CR. A final CR counts as bare under the parity definitions, so the commit is outside I1/I2 (accepted R4/T26).

### 6. AGENTS.md traps

- No lazy `any` was added in application code.
  - `unknown` appears only at real boundaries: `finishReason?: unknown`, which is passed to `finishReasonOf`, and `args?: unknown`, which is passed to `JSON.stringify`.
  - The oracle's `any` is a verbatim copy.
  - The test fixture `null as unknown as object` injects a deliberately malformed part. It is test-only.
- The comments state invariants, apart from G2-E3. The diff adds no repository line numbers in comments.
- Line endings: every changed or new file has 0 CRLF lines, as at base.
- Nothing changed in `sseEvents.ts` or `blob.ts`, and nothing changed in persisted format or storage.

## Maintainer questions

None.

## Non-blocking improvements

- Make T32 also run per line and compare with the frozen chat transform, as the plan's row says. That would also pin the E3 rule on the oracle side. Cost: a few lines of test.

## Artifacts (all scratch, outside the repository)

- `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/gate2-r1.md` (this file)
- `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/43eb4166-46fd-5d13-949e-badc4bfc5d3b/scratchpad/sse2661/g2r1/` containing:
  - `files.txt`, `run-after.txt`, `run-copy-after.txt`, `run-red.txt`, `check.txt`
  - `probe1.txt`, `probe-stats.txt`
  - `mut.py`, `mut-run.out`, `mut-run2.out`, `mut-*.json`
  - `base_*.ts`, `b_*.txt`, `o_*.txt` (oracle diffs)
  - `new/` (the copies of the four new files used for the swap)
  - `copy/` (scratch tree, including `g2probe.test.ts` and `vitest.scratch.config.ts`)
- Worktree state at the end:
  - `git status --short` is unchanged (sha256 of its output 5a28f237…).
  - `git diff HEAD` sha256 is d2854d8f2ea5ecc98553b954ff5afc3e53453cac09035b42832da6abbf583308, unchanged.
  - No git or index writes, and no stash.
  - Vitest's cache under the ignored `node_modules` is the only possible side effect.
