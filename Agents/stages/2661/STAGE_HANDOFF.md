# Stage handoff: #2661 (chat, Gemini and Responses stream line ends and multi-line `data:` join)

The ticket went through one Gate 1, one implementation and one Gate 2. Branch `claude/sse2661` was taken off origin/main 1a581ccc3.

## What changed
- New `src/ts/process/request/streamLines.ts`: the line-end helpers. CRLF, LF and bare CR all end a line, and a CR at the end of a read is held back.
- `openAI/chatStreamTransform.ts`, the chat parser:
  - A `data:` line is applied as soon as its payload parses, either alone or joined with the earlier `data:` lines that did not parse. A join is contiguous, so a line that parses alone drops the held lines.
  - A blank line drops the held lines, and so does `[DONE]`.
  - The flush step never emits.
- `geminiStreamTransform.ts`, the Gemini parser, which replaces `applyGeminiLine`:
  - It holds at most one unparsed line.
  - A failed join halts the stream, and so does a blank line while a line is held.
- `nativeReply/streamReplay.ts`: `replayGeminiStream` feeds one line per write, and a bare CR also ends a line.
- `openAI/responsesStreamTransform.ts`: the Responses parser splits events on any line end through the MCP `takeSseEvents`.
- Tests:
  - A frozen copy of the 1a581ccc3 readers serves as the oracle (`tests/frozenStreamReadersPre2661.ts`).
  - New tests: `streamLines`, `chatStreamJoin`, `geminiStreamJoin`, `responsesStreamLineEnds`, `streamReplayJoinParity`.
  - Extended tests: the `streamReplayParity`, `streamReplayLineSyntax` and `streamReplay` rows.
- `sseEvents.ts`, `blob.ts`, Rust and the storage format are unchanged.

## Decisions
These are in `Agents/mc/sse2661.md`:
- MC-15530 (product ruling): the mechanism, from the maintainer's brief.
- MC-15531 to MC-15533 (product rulings): the maintainer's answers to OQ-1 to OQ-4.
- MC-15534 (scope cut): no cap on the held text; follow-up #2763.
- MC block 15530..15539: 15535 to 15539 are unused.

## Evidence
All in this folder.
- Gate 1:
  - Round 1, `GATE1-R1.md`: REJECT on F1 to F3. F1: the decode region failed the `streamTransformCost` guard. F2: the chat flush missed a held CR's usage. F3: the parity class left out line-delimited prefix records.
  - The plan was revised (`PLAN.md`).
  - Round 2, `GATE1-R2.md`: EDITORIAL. The amendments are in `GATE1-DISPOSITION.md`.
- Implementation (`IMPL1.md`):
  - 34 regression reproducers fail on 1a581ccc3 for the intended defect and pass after the change.
  - Every listed mutant is killed.
  - `pnpm check` gives 0 errors. On this host it needs `--max-old-space-size=8192`.
- Gate 2:
  - Round 1, `GATE2-R1.md`, by `opus-reviewer` on the persisted-read replay contract: EDITORIAL, with no substantive finding. Its own differential found 0 differences over 52,633 chat and Gemini records and 75,190 Responses records at every feed. 25 of the sampled mutants were killed; 2 that survived are equivalent.
  - The editorial remediation (G2-E1 to G2-E4, T27 and T32 widened against the oracle) was checked incrementally in `GATE2-R2.md`.

## Known limitations (accepted)
- The chat held text has no cap, so a broken event costs O(n²). The follow-up is #2763 (MC-15534).
- Some records change by design, and all of them fall outside the parity classes (R4):
  - Bare-CR and multi-line records replay to fuller text.
  - A prefix cut between the CR and LF of a usage line now reports that usage.
  - A whitespace-only held Gemini line joins the next line (N1).
- Live Gemini emits one read later and halts one line later (R5/R6). Inside the parity classes the emissions are unchanged.
- A lone-CR server's last line waits for the next byte or the flush.

## Next
Lane A merges with a merge commit after CI is green, then removes the worktree.

Leftovers for lane A:
- The upstream `-s ours` PR names 04fe15a89 as fully ported now. Update the `Agents/Upstream-Merges.md` row.
- On this laptop, the main checkout's live `Agents/Workflow-State.json` was adopted forward from 2026-11-03.1 to 2026-12-11.1 (generation 179, uncommitted by design). The maintainer approved this on 2026-12-23.
- The guard ran natively under pwsh 7.7.1: the #2733 laptop row.
