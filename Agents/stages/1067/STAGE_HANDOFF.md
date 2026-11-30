# #1067 stage handoff (single stage)

- PR: the PR that closes #1067, branch `claude/1067-nai-preset-keys`. Decisions: MC-5830, MC-5831 (`Agents/mc/1067.md`).
- Change: `savedPresetFor` (src/ts/storage/database.svelte.ts) keeps a key the slot holds as absent or null in that state when the rebuilt value is only the page's constant fill (`PRESET_NULLISH_FILLS`, `PRESET_NESTED_FILLS`, conditional `proxyConnectionId`). All four slot writers (switch-away save, slot sync, fast-forward `saveInto`, `.rtb` export) go through it. No format change.
- Tests: new `src/ts/storage/tests/presetNullishKeys.svelte.test.ts` (79); additions in presetSlotSync, ffPresetLocks; helper/fixture corrections in ffPresetBinding, ffLoopT1b (page side now uses the production save), secretFields G6 and presetFileTranslate T-R15 (slots seeded with the keys the assertions expect). Storage, drive, studio and utilityFormatsCovered suites: 0 failures; 18 coder mutants plus Gate 2's MA killed; svelte-check 0 errors.
- Gates: Gate 1 opus-reviewer REJECT, REJECT, APPROVE (round 3); Gate 2 opus-reviewer REJECT (one unguarded clause), remediation re-check APPROVE.
- Owed: one device row on a Note 9 (synthetic data): switch away from a stored NovelAI preset unedited and confirm its key count stays 13; edit one NAI value, switch away, confirm the edit is stored.
- Unresolved: the residuals listed in MC-5831 (left by ruling).
