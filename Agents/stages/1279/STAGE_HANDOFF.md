# #1279 stage handoff (single stage, Tier 1)

- Branch `claude/1279-history-heading`; PR opened from it with `Refs #1279`.
- Decision: MC-7820 in `Agents/mc/1279.md`. The deleted-items section lists first messages and script rows together, so its heading and empty line are now neutral ("Deleted items" / "No deleted items.") in en and the 7 locales. Same two keys, no new keys.
- Changed: `src/lang/{en,cn,de,es,ja,ko,vi,zh-Hant}.ts` (2 lines each), `src/lib/Studio/StudioHistoryPanel.svelte.test.ts` (pinned en strings; failed on the old heading before the change).
- Tests: StudioHistoryPanel.svelte.test.ts, localeParity, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry: 8 files / 471 passed. svelte-check: 0 errors.
- Owed: the maintainer's Korean wording review (삭제한 항목). Device row: look at Studio History on a character with a deleted trigger row and a deleted first message; the section reads "Deleted items".
- Unresolved: none.
