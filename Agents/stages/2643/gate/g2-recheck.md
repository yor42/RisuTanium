[APPROVE]

# G2 incremental re-check, #2643 irise5

Scope: delta g2-input.diff -> final.diff (delta-of-diffs.txt), worktree C:\Projects\RisuAI\.claude\worktrees\irise5 on base 00b360957.

Executed: `pnpm vitest run` on irisLifecycleApply.svelte, irisLifecycleNodeLoad, irisSettingsRows, irisLifecycleProposal, binImportIrisLimits.svelte, toolCapability: 6 files, 107 tests passed. `pnpm vitest run src/lang`: 17 files, 356 passed (includes localeParity). pnpm check not rerun (only comments, strings and tests changed; no typed code touched).

## Per item
- G2-E2 (T1 Undo): VERIFIED by reading, not by a scratch mutant. The test taps Apply, then runs the posted toast action. That action is the real `trashUndoAction` from libraryUndo.ts, which calls `restoreCharacterFromTrash`, which reads `trashOrigins`. The test asserts `trashTime` is undefined and the whole `characterOrder` equals `['x', F[a,C,b], 'y']`. Without the folder restore the character would return to the top-level end, so the order assertion fails. The trashOrigins record for C is asserted in the apply test. Reasoning only for the fail-side.
- G2-E3 (N1 mutant O): argued. Both proposal modules are mocked with a factory that increments a counter and then returns `importOriginal`. A static value import of `./irisLifecycleProposal` in irisLifecycleTools.ts (or of `./irisListProposal`) would run the factory when irisclient or irisLifecycleTools is first loaded, in test 1 and test 2. Counters then equal 1 and the `toBe(0)` assertions fail. The current file has only dynamic imports of the two modules (lines 99 and 100) plus type imports, and nothing calls the tool, so the counters stay 0. Not executed as a scratch copy.
- G2-E4 and adv finding 1: PASS. All four strings (DeleteLimit, LimitsHint, HigherLimitsHint, help.irisHigherLimits) use trash wording in en and cn, de, es, ja, ko, vi, zh-Hant (for example cn 移至回收站, de Papierkorb, es papelera, ja ゴミ箱, ko 휴지통, vi thùng rác, zh-Hant 資源回收筒). The delta shows no remaining "delete" word in them. A script comparing the HigherLimitsHint and help.irisHigherLimits values per locale returned equal for all 8. Digits 25/3/1/1 are intact, and there are no placeholders or CBS in these strings. The first-person wording and "moves to the trash" match the card outcome text. The localeParity test passes.
- G2-E5, G2-E6: PASS. The irisLimits.ts doc comment lists all five readers. The settingsFields.ts comment names the rounds, card, trash and new-character limits plus the switch. The T8 tests are renamed "guard" -> "reproducer". The proposal test comment now says the refusal comes from `loreAddValues`.
- T12 (irisSettingsRows.test.ts): the old `'25 and 3'` is replaced by three contains-checks (`25 tool rounds`, `3 waiting suggestions`, `1 waiting move to the trash`). Intent (help names the defaults) is kept and is stricter. Passes.
- G2-E1: PASS. PLAN.md R1 (Agents/stages/2643, untracked) lists the three crash states (create with no character; delete applied with the character still present; delete trashed on disk while the card is pending, reading `unusable`). It states that none duplicates a character or loses data and cites the D-1 run on base 00b360957 from g2-opus Evidence X4.
- No stray change: the delta covers only the 8 lang files, settingsFields.ts (comment), binImportIrisLimits test (rename), irisLimits.ts (comment), irisLifecycleApply test (T1), irisLifecycleProposal test (comment), irisLifecycleNodeLoad test, and irisSettingsRows test. For irisLifecycleTools.ts, toolCapability.test.ts and database.svelte.ts the diff sections are byte-identical between g2-input.diff and final.diff (Compare-Object returned 0 differences).

## Findings
None SUBSTANTIVE or EDITORIAL.

## Limitations
T1 and N1 fail-sides are reasoned, not mutant-executed. Real-device layout of the longer labels is not checked here.
