# #1259 Iris card hardening - stage handoff

- Branch claude/1259-iris-card from origin/main 9797de4da. Closes #1259 (Refs #1208). MC-7100..7102 in Agents/mc/1259-iris-card.md.
- Changes: `src/ts/iris/irisLinks.ts` AUTHORITY regex (backslash and mixed protocol-relative pairs, stripped characters inside the scheme); `src/ts/iris/irisListProposal.ts` regexSnapshot change branch (whole script when type or flags are set, link part for the unchanged replacement, shown-text bound counts the unchanged find/replacement/flags). `IrisListChangeRows.svelte` needed no change: an unchanged field is a setting with `before: null` and `afterFull: true`, rendered like an add row's field.
- Tests: irisLinks.test.ts (+3), irisListProposal.test.ts (+5; one T-S13 flags arithmetic updated because a flags change now counts the unchanged find). Red on base for the URL forms and the whole-script rows.
- No en keys, no locale change.
- Owed Note 9 rows: N9-1: on a character with a regex script whose replacement holds a link, ask Iris to change only its type; the card lists find, replacement, type (Before/After) and flags, the link warning names the site. N9-2: ask Iris to change only the flags; same card shape. N9-3: ask Iris to rename a script; the card shows only the name.
- Unresolved: none.
