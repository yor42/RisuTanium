# Stage handoff: #1962 (and #1961 triage), 2026-12-13

- Branch `claude/chat1962`, base origin/main adcd57809 (PR #1978 and #1789 merged).
- **Done, #1962:** `src/lib/ChatScreens/assetNameIndex.ts` (new), `ChatBody.svelte` `checkImg` uses it, `assetNameIndex.test.ts` (11 tests: parity against a copy of the old per-row scan over 5 tolerances, tie/duplicate rules, cache reuse, rebuild on in-place edits). Mutants (no index reuse, no fuzzy cache, ignore own-asset edits, tie order) each fail 2-5 tests. `svelte-check`: 0 errors. 8 neighbouring ChatBody/AssetInput test files pass (66 tests). Not measured: N5 open first/second; the PC measurement is the maintainer's pass-2 harness.
- **Not done, #1961:** see MC-11471 in `Agents/mc/chat1962.md`. The classic cap and content-visibility already exist; further unmounting is Tier 2 with scroll-anchoring risk and needs measurement first. #1961 stays open.
- Gate 2: fresh native adversarial-reviewer, report path in the PR body.
- Next stage: a measurement ticket for #1961 (scrolled-back DOM peak vs end state; `SideChatList` mount cost at 200 chats), then Gate 1 for a design, asked of the maintainer.
