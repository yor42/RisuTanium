# Stage handoff: #2763 (cap the chat parser's held unparsed `data:` text)

One Tier 1 PR, branch `claude/strcap2763`, off origin/main 88eba0c0d. Decision: MC-15840 (maintainer chose drop at 1 MiB, keep streaming).

## What changed
- `src/ts/process/request/openAI/chatStreamTransform.ts`: held lines are `{lines, size}`; `MAX_HELD_DATA_CHARS` = 1 MiB. A held line taking the joined size past it drops all held text. The tail copy for an incomplete last line copies both fields.
- New `chatStreamHeldCap.test.ts` (C1a..C6): boundary at and one past the cap, newline counting across many lines, a 2 MiB single event unchanged, fresh join after a drop, normal multi-line event, live partitions vs `replayOpenAIChatStream`.
- `Agents/mc/strcap2763.md`.

## Evidence
- Scratch-worktree mutants all killed: cap off (C1b, C2, C4), `>=` (C1a, C2), newline not counted (C2).
- `src/ts/process/request` and `src/ts/nativeReply` suites: 100 files, 2112 tests pass.
- Plugin providers: no guard refuses them; a single large event parses alone and is never held.

## Unresolved
- The carry (incomplete last line) is uncapped; not part of this ticket.
