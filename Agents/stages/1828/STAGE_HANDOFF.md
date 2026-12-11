# #1828 STAGE_HANDOFF (2026-12-11)

**Completed:** PR for #1828 (Tier 2, security enforcement: `trimMarkdown`). Stage 1: a superseded `BackgroundDom` run skips its final sanitize (`ParseMarkdown` option `isCurrent`). Stage 2: a bounded, process-local sanitize memo (`src/ts/parser/sanitizeMemo.ts`) used by settled `ChatBody` rows and the `'back'` parse. Gates: Gate 1 `[REJECT]` round 1 (test tables only), `[EDITORIAL]` round 2; Gate 2 `[EDITORIAL]` (three test/comment items, applied). Reports are in `%TEMP%\risu-b715\1828\` (plan-v2.md, gate1-r1/r2.md, gate2-r1.md, coder-s1-result.md, coder-s2.md); they are scratch, not committed.

**Decisions (MC-10760..10763, `Agents/mc/1828.md`):** memoize `<risu-style>` only when every body is CBS-free and error-free; budget 200 entries / 4,000,000 chars / 1,000,000 per entry; Stage 1 lands regardless of the device counters.

**Design in one paragraph:** the memo key is the whole input string plus the defer flag plus `hideAllImages`. A sanitize that consulted the inlay-size registry (`deferredImageHook`) or a `<risu-style>` body that `isCbsIdentityText` rejects or a CSS decode error marks a purity record impure, and an impure output is never stored. Every memo call reads `DBState.db.hideAllImages` first, so `ChatBody`'s `sanitized` keeps that dependency on a hit. Streaming tails and every other `trimMarkdown` caller do not use the memo. No persisted format changes.

**Changed files:** `src/ts/parser/parser.svelte.ts`, `src/ts/parser/sanitizeMemo.ts` (new), `src/ts/parser/sanitizeMeasure.ts`, `src/lib/ChatScreens/BackgroundDom.svelte`, `src/lib/ChatScreens/ChatBody.svelte`; new tests `sanitizeMemo*.test.ts`, `parseMarkdownSuperseded.test.ts`, `BackgroundDom.superseded.svelte.test.ts`, `ChatBody.sanitizeMemo*.svelte.test.ts`; amended `sanitizeMeasure.test.ts`, `BackgroundDom.continuity.svelte.test.ts` (args), `styleDecodeMemo.test.ts` (clear the sanitize memo so the style memo is what is measured); `Agents/mc/1828.md`.

**Tests:** targeted vitest over `src/ts/parser/tests`, `BackgroundDom*`, `ChatBody*`, `src/ts/chatShell` green (143 files, 2120 passed) before the last three editorial edits, `src/ts/parser/tests` rerun after them (49 files, 648 passed); `pnpm check` exit 0 (0 errors). Reproducers T1, T2, T3s, T4, T4b, T4c, T5 were red on the memo-off base by assertion; mutants M1-M29 each killed by a named test (coder report table), re-run by Gate 2 for the security-relevant ones.

**Unresolved:** device row DR1 (warm-open counters before/after on a leased Note 9, MEASURE build, see the PR body); the real warm-duplicate trigger for Stage 1 is an inference until DR1 reads `supersededCount`.

**Next stage:** none scheduled; starts only after the maintainer is asked.
