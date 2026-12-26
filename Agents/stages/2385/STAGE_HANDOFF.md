# #2385 stage handoff (in progress; paused for the PC restart of 2026-12-26)

## Done
- Rulings MC-16740 to MC-16745 in `Agents/mc/vnemotion.md`. Sizing, grilling and plan r3 in this folder. Gate 1: r1 [REJECT], r2 [EDITORIAL], dispositions at the end of `PLAN.md`.
- Checklist steps 1 to 4 (engine half) by coder dispatch `vnemotion-c1`: code and tests are on disk, uncommitted. State and evidence: `%TEMP%\risu-b715\vnemotion\impl-c1.md` (temporary, copied to `gate/` once complete).

## Next
0. Dispatch `vnemotion-c1` is finished as partial (report `gate/impl-c1.md`); sources verified by checksum, no mutant left.
1. A new coder dispatch (UI half, steps 5 and 6) first closes the engine leftovers: run the mutants late-ignores-abort, adapter-for-single-label and tail-checked-first, convert six new LF files to CRLF, add `emotionMethod: 'off'` to the AssistantView literal in `src/ts/process/mcp/folder/tests/folderGrants.test.ts` (accepted amendment; tell lane A first if folderfix owns that file), rerun the engine tests.
2. Then `sideChatEmotion.svelte.ts`, `SideChatNovel.svelte`, English keys, `assistantEmotionName.ts`, Manager components, duplicate dialog, and T7 (`src/ts/storage/tests/assistantsDirty.svelte.test.ts`).
3. Translator (7 locales), T21, screenshots with synthetic images (phone width too), Gate 2, draft PR and CI, then the one message to lane A.

## Working files
`%TEMP%\risu-b715\vnemotion\`: `RULES.md` (binding for every subagent), `reg.mjs` (registers a dispatch).

## Leftover policy (lane A relay, 2026-12-26)
File an issue only for a real bug this PR does not fix, or a left-out part the maintainer wants built when asked. Small polish is fixed here or dropped with a reason in the PR body. The tag route (MC-16744) and an emotion rename control are listed in the PR body, not filed, unless the maintainer asks for them.
