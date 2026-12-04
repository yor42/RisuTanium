# #1240 stage handoff (2026-12-04): module 배경 HTML link removed, hint aria-describedby (items 1 and 2)

**Completed:** PR "Refs #1240" on `claude/1240-studio-scripts` (Tier 1, not history-core). Item 1: parity confirmed (MC-7260), `classicDestinationOf('module','html')` null, test pinned. Item 2: `LongTextField` `describedby` prop (MC-7261) wired for Lua, CharacterJS and the two 배경 HTML hints. No en keys, no locale change.

**Changed files:** LongTextField.svelte, StudioScriptsForm.svelte, StudioCharacterHtmlForm.svelte, StudioModuleAdvancedForm.svelte, classicLinks.svelte.ts and their tests.

**Unresolved:** item 3, the device rows below. The issue stays open.

**Device rows owed (one Note 9 session, synthetic data, none run):**
SC-12: (1) V1 and V2 scripts form at 360 px: no horizontal overflow, controls reachable, no classic link on character and module scripts kinds; (2) a stored effect of unknown type (synthetic `{type:'v2FutureVersionType'}`) shows its unknown row, readable at 360 px, can be moved and deleted; (3) the character 배경 HTML field shows no chip or insert button.
New with #1240: (4) the module 배경 HTML kind shows no classic link at 360 px; (5) TalkBack reads the hint after the field on the Lua, CharacterJS and 배경 HTML fields.
SC-11 (SC11_HANDOFF.md): (1) V1 list and open row at phone width, no overflow; (2) tap sizes of row actions, type selects, condition/effect add and delete (at least 44 px); (3) IME composition in a condition value and a comment; (4) Move up/down on a row and an effect; (5) mouse/pen drag handles absent or inert under touch; (6) delete toast Undo and the D16 refusal line on a mixed list.
