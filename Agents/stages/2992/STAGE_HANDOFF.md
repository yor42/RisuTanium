# #2992 stage handoff

Date: 2026-12-26. Branch `claude/toolstream`, base 02856529b. Documents only.

- **Done:** the sizing (`SIZING.md`), checked twice by fresh reviewers, and the maintainer's decision (MC-16720, MC-16721 in `Agents/mc/toolstream.md`).
- **Decision:** Hybrid replies stream with tools on OpenAI and Claude. Google, Vertex, DeepSeek, OpenRouter and Custom wait in #3001.
- **Changed files:** `Agents/stages/2992/SIZING.md`, `Agents/stages/2992/STAGE_HANDOFF.md`, `Agents/mc/toolstream.md`.
- **Tests:** twelve scratch probes passed; they are not committed. No `pnpm check`, build or CI, because no code changed.

## Next

1. #2998 (streamed Claude tool loop, normal chat) and #2999 (S1) do not depend on each other. The sizing names separate source files for them; compare the test files in both plans before running them side by side.
2. #3000 (S2) after both.
3. #3001 only when its trigger is met.

## Open points for the plans

- The signal that lets the tool loop record a stopped call before the reply is stored (S1). Whether the real engine loses that step today with a stream was not run.
- What happens when Claude refuses a follow-up request after a tool ran (#2998).
- "Simplified tool usage" removes text that early speech may have read (S1).
- A streamed tool run with the app in the background needs a Note 9 row.
- Provider documentation was read as search results, not page by page. Real provider replies were not requested.
- Claude batching loses tool calls too, by reading only (in #2998).
