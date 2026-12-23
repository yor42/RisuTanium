[APPROVE]

# Gate 2 r2, E6-2 (#2645 module and preset cards): independent opus-reviewer re-check after remediation

## Summary
Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/irise6, branch claude/irise6-2, HEAD 06895d2e7 plus the uncommitted remediation: 7 modified files and 1 intent-to-add file (`irisOwnedToolText.test.ts`), +116/-11 against HEAD. The full change against origin/main is 39 files, +2976/-94. `git status --short` showed the same 8 entries before and after my runs, so I changed nothing in the worktree.

- F1 and F2 from round 1 are closed. Each new test fails against the HEAD version of its source file on the intended defect, and passes on the remediated tree. I executed all three red runs myself.
- E1, E2 and E3 are handled. E4 is commit-message wording and stays with the orchestrator.
- The E5 items left out are reasonable as non-blocking. One sentence in the fix report is inaccurate, see Non-blocking improvements.
- The remediation creates no new security-boundary, persisted-read/write/GC or dirty-dependency defect.
- Targeted tests pass: 22 files, 443 tests. `pnpm check` reports 0 errors.

No SUBSTANTIVE or EDITORIAL findings. No new-risk holds. No Maintainer questions.

## Findings
None.

### Round 1 findings, disposition
- **F1 (model-facing tool texts lost their interpolations): CLOSED.**
  - Fixes in `irisOwnedTools.ts`:
    - `MODULE_TOOL` and `PRESET_TOOL` end in `${SUGGEST_COMMON}` again.
    - `MODULE_LORE_TOOL`, `MODULE_REGEX_TOOL` and `PRESET_REGEX_TOOL` carry `${LIST_COMMON}`. `LIST_COMMON` itself opens with the apply text, so the list tools carry both texts.
    - Both `name` descriptions use `${IRIS_PERSONA_NAME_MAX}` again.
    - `LIST_COMMON` is now used.
  - The new test `irisOwnedToolText.test.ts` checks four things:
    - All 8 owned tools contain the apply text. No string anywhere in a tool contains `${`, `at most  characters` or `undefined`.
    - The 3 module and preset list tools contain the list rules.
    - The persona, module and preset `name` arguments state `at most 200 characters`.
    - `ownedStudioToolDefs()` copies the descriptions unchanged.
  - Red run (executed): with the HEAD `irisOwnedTools.ts` swapped into a scratch copy, 3 of 4 tests fail on the intended defect ("expected ... to contain 'Nothing changes until the user taps A...'", "... 'A suggestion holds one list and at mo...'", "... 'at most 200 characters'"). This matches the fix report.
  - Rescan: round 1 asked for a rescan of everything written the same way, and the fix report does not say one was done. I rescanned every added line of the full diff against origin/main (3015 lines, Markdown excluded) for the traces a PowerShell expansion leaves:
    - a tab;
    - a double space between words;
    - a space before `.`, `,` or `;` inside a string;
    - a string that ends in a space;
    - a block-comment line with no leading `*`.

    The only hit is the intended `name: '  '` test input in `irisOwnedModule.svelte.test.ts`. I found no other damage.
- **F2 (prompt template card showed raw identifiers): CLOSED.**
  - `irisPresetProposal.ts:templateTitle` now maps:
    - `type` to `language.type`
    - `type2` to `language.specialType`
    - `role` and `role2` to `language.role`
    - `defaultText` to `language.defaultPrompt`
    - `depth` to `language.depth`
  - These are the exact labels the Studio prompt-template item editor shows. In `src/lib/Studio/StudioPromptItemCard.svelte`: `language.type` (type), `enumSelect('type2', language.specialType, ...)`, `enumSelect('role', language.role, ...)`, `enumSelect('role2', language.role, ...)`, `integerField('depth', language.depth, ...)`, and `<span>{language.defaultPrompt}</span>` above the `defaultText` input. The legacy `PromptDataItem.svelte` uses the same keys.
  - Coverage: the keys that reach `templateSetting` are `type` plus `IRIS_TEMPLATE_FIELD_ARGS`, 11 keys in all. Each now has a case, so `default: return key` is unreachable for any key the parser admits.
  - No new `en.ts` key, so the locales are unaffected.
  - `role` and `role2` sharing the label "Role" is harmless:
    - The two belong to disjoint item types (`templateFieldAllowed`).
    - The card's `{#each item.settings as setting, settingAt (settingAt)}` is keyed by index, not by title.
  - Rows are rebuilt from the stored args at read time (`rebuildPresetCard`), and the template fingerprint (`ownedBeforeFacts`, `{path, before}`) does not contain titles. So the labels touch neither persistence nor the stale check, and a locale switch cannot mark a card changed.
  - Red run (executed): with the HEAD `irisPresetProposal.ts` swapped in, the new test fails with `type: expected [ 'type', 'Prompt', 'type2', ... ] to not include 'type'`.
  - My mutant (executed): mapping `role2` back to the bare identifier is KILLED (`role2: expected [...] to not include 'role2'`). The fixture really produces a `role2` row.
- **E1: fixed.** The `IRIS_MODULE_FIELDS` comment in `irisOwnedKind.ts` is one ` * namespace, ...` line again. The file is LF in both the index and the working tree.
- **E2: fixed.** The `isListTool` doc now describes `tool`.
- **E3: fixed.** In `IrisTurnCards.svelte`, the state line is not rendered when `row.read.kind === 'not-resident' && row.moduleId !== ''`, the same condition that shows the Load module chip.
  - `moduleId` is non-empty only for `target.k === 'module'`.
  - For an owned card, `not-resident` comes only from `rebuildOwned`'s `stub` reason (`irisCardLive.ts:readOwnedCard`).
  - So character, lifecycle and preset stub rows still show the not-resident line.
  - The new component test checks the Load chip, the Discard chip, no not-resident line and no Open chip. With the HEAD `IrisTurnCards.svelte` swapped in it fails ("expected ' Open the character to see this sugge...' not to contain ..."), which I executed. This test also covers M-T9's chip presence.
- **E4:** commit-message wording, which the orchestrator fixes in the PR text. Not a code item.
- **E5:** see "E5 skips" below.

No rebuttals were raised against round 1, so there is nothing to mark ACCEPTED or NOT ACCEPTED.

### E5 skips judged
Leaving these out is reasonable. Round 1 classed each as non-safety and found the guarded behaviour covered elsewhere, and the remediation changes none of that behaviour:
- M-T2b end to end
- M-T2d hidden Open chip
- the chip click calling `requestStudioModuleLoad`
- R-T1 key comparison
- the vacuous M-T2 `toBeUndefined` checks
- G10, G13 and G14 forged tests
- the `.bin` exporter round trip

They remain non-blocking improvements below.

## Critical contracts after remediation
The remediation changes only these:
- model-facing description strings;
- display titles of template rows, rebuilt at read time and outside the fingerprint;
- one `{#if}` around a state line;
- two comments;
- tests.

It touches no parse allow-list, no Apply block, no write path, no target encoding and no save or dirty-tracking code. The round 1 results for the security boundary, persisted read/write/GC and dirty dependencies therefore still stand. They remain backed by its mutants and the scratch MCP preservation guard, and I did not reopen them.

## Non-blocking improvements
- The fix report says the M-T2b MCP attach-by-namespace fixture was "not available to copy". It was listed as a round 1 artifact: C:/Users/yor42/AppData/Local/Temp/irise6-g2b-scratch/mut/src/ts/iris/tests/g2bScratch.svelte.test.ts. Committing it, without the `DIAG` case, would replace the vacuous M-T2 `lowLevelAccess`/`mcp` `toBeUndefined` checks with a meaningful guard (round 1 G16 showed it kills a dropped-`mcp` write). Benefit: a committed regression guard for the single-row MCP rule. Cost: one test file.
- The remaining E5 items (M-T2d, the Load chip click, R-T1, G10/G13/G14, the `.bin` exporter round trip) are as in round 1.

## Evidence (executed unless marked)
- Remediation diff: `git -C <worktree> diff HEAD`, 8 files, read in full. Line endings: the 6 `.ts` files are `i/lf w/lf`, the 2 Svelte files are `i/lf w/crlf` (autocrlf checkout), and the new test is `w/lf`. None has mixed endings. The "LF will be replaced by CRLF" warnings are autocrlf notices only.
- Green run, worktree: `node node_modules/vitest/vitest.mjs run src/ts/iris/tests/irisOwnedToolText.test.ts src/ts/iris/tests/irisOwnedPreset.svelte.test.ts src/ts/iris/tests/irisOwnedModule.svelte.test.ts src/lib/Utility/IrisTurnCards.svelte.test.ts src/lib/Utility/IrisOwnedCard.svelte.test.ts src/lang` gives **22 files, 443 passed**, exit 0. localeParity is included. Output: C:/Users/yor42/AppData/Local/Temp/irise6-g2b2-scratch/green.txt.
- Red runs: on a scratch copy of the worktree (src, docs/design, patches, public and root config files, with a node_modules junction to the worktree's), each file was replaced with its `git show HEAD:<file>` content, one at a time, then restored. Script: red.ps1. Outputs: R1-tools.txt (3 of 4 fail), R2-template.txt (1 of 24 fail, the new test), R3-turncards.txt (1 of 27 fail, the new test).
- Reviewer mutant M1 (`role2` label set to `'role2'`): KILLED. Output: M1-role2.txt.
- Expansion-damage scan of the full diff against origin/main: scan.mjs plus two greps over full.diff. Raw output is scan.txt (117 heuristic hits). After filtering to the strong categories (tab, double space, comment line with no star), 1 hit remains, the intended `'  '` test input. The greps for a space before punctuation in a string and for empty interpolation found 0. COMPLETE for added lines in non-Markdown files.
- `pnpm check` in the worktree (NODE_OPTIONS 8192): **COMPLETED 12982 FILES 0 ERRORS 9 WARNINGS**, exit 0. The warnings are the known tsconfig overwrite notices. Output: check.txt.
- Not run: the full suite (PR CI is the full run).

## Open items
None. No new-risk holds; no Maintainer questions.

## Artifacts (all outside the repository)
- C:/Users/yor42/AppData/Local/Temp/irise6/g2b-r2.md (this file)
- C:/Users/yor42/AppData/Local/Temp/irise6-g2b2-scratch/: full.diff, scan.mjs, scan.txt, green.txt, red.ps1, red-summary.txt, R1-tools.txt, R2-template.txt, R3-turncards.txt, M1-role2.txt, check.txt, and mut/ (the scratch copy with its node_modules junction; all swapped files were restored). The vitest runs may have written a cache under the worktree's untracked node_modules/.vite.
