# #1681 (#1661 T7c) stage handoff

- Delivered: Select mode in the new shell's chat list and one bulk "Set persona" action (Tier 1, closing keyword Closes #1681). MC-10050..10053 in `Agents/mc/1681.md`.
- Code: `src/ts/chatShell/bulkPersona.ts` (plan and write), `ShellSidebar.svelte` (mode state, bar, ask), `ShellChatList.svelte` and `ShellChatRow.svelte` (rows in select mode), `en.ts` plus 7 locales (11 keys).
- Tests: `bulkPersona.svelte.test.ts`, `ShellSidebar.bulkPersona.svelte.test.ts`.
- Unresolved: none. Device rows: none named by the plan for T7c.
- Next stage: none; sibling tickets T7a and T7b are independent.
