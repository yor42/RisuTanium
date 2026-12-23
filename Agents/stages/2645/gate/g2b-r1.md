[REJECT]

# Gate 2 r1, E6-2 (#2645 module and preset cards): independent opus-reviewer verdict

## Summary
Snapshot: worktree C:/Projects/RisuAI/.claude/worktrees/irise6, branch claude/irise6-2, HEAD 06895d2e7 (8007654f3 plus a clean merge of origin/main f4871b072, which is also the merge base). `git status --short` in the worktree was empty before and after my runs. I reviewed `git diff origin/main HEAD` (37 files, +2870/-93). Every file keeps its own line endings: none has mixed endings, and `--ignore-cr-at-eol` gives the same stat.

The critical contracts hold. I checked them in source, with targeted tests, with 16 reviewer mutants and with one scratch guard:
- Module cards cannot name `lowLevelAccess`, `namespace`, `hideIcon` or `mcp`. Apply's synchronous block re-checks the frozen proposal's paths.
- A module card on an MCP module that a character attaches by namespace keeps the row's id, namespace, lowLevelAccess and mcp (scratch test, executed; a mutant that drops `mcp` makes it fail).
- The open rule (MC-15540), the private exclusion, the background tick (MC-14193, I10) and the preset secret-path refusals are each killed by the committed tests under mutation.
- `pnpm check` reports 0 errors.

Two small defects need a fix in this PR, which is why the verdict is REJECT:
1. Five of the six new model-facing tool definitions lost their string interpolations, and two of them their name limit. The model is never told that nothing changes until Apply, nor the list-edit contract. Confirmed by execution.
2. The prompt template card shows raw argument identifiers (`type`, `type2`, `role`, `role2`, `defaultText`, `depth`) as row labels in every locale, although `language.type`, `language.role` and `language.depth` exist.

Neither finding touches the plan. No new-risk holds. No Maintainer questions.

## Findings

### F1. SUBSTANTIVE: model-facing tool texts lost their interpolations
- Class: defect. Follow-up: fix-in-this-PR. Plan-level: no (PLAN "E6-2: modules"/"E6-2: presets" tool definitions; the tool text is implementation).
- Governing contract: the tools tell the model how proposals behave. The shared `SUGGEST_COMMON` says nothing changes until the user taps Apply and the outcome comes back as a [Note]. `LIST_COMMON` gives the list rules: at most 10 changes, indexes as read whatever earlier changes do, each entry the target of one change only, one all-or-nothing step per change. The E6-1 settings and persona tools carry these texts.
- Evidence: `src/ts/iris/irisOwnedTools.ts`, in `MODULE_TOOL`, `MODULE_LORE_TOOL`, `MODULE_REGEX_TOOL`, `PRESET_TOOL` and `PRESET_REGEX_TOOL`:
  - The descriptions end in `"... is open. "` or have a double space where `${SUGGEST_COMMON}` or `${LIST_COMMON}` stood.
  - `LIST_COMMON` is declared and never used.
  - Both `name` properties read `"The new name, on one line of at most  characters."`, where `${IRIS_PERSONA_NAME_MAX}` stood.
  - Executed diagnostic (scratch g2bScratch test, `DIAG` case): `{"iris-propose-module-edit":false,"iris-propose-module-lorebook-edit":false,"iris-propose-module-regex-edit":false,"iris-propose-preset-edit":false,"iris-propose-preset-regex-edit":false}` for `description.includes('Nothing changes until the user taps Apply')`. The name description reads `"The new name, on one line of at most  characters."`.
  - `PRESET_TEMPLATE_TOOL` is intact (it was written later, in E6-2b).
- Likely cause, an inference: the same expansion damaged a comment in `irisOwnedKind.ts` (see E1). That points to a PowerShell double-quoted write, which turns `` `n `` into a newline and `${...}` into empty text. Every file written the same way should be rescanned.
- Reachable state and failure:
  - On every Hybrid app-data run with propose, the model gets these definitions.
  - Without the Apply text, it can tell the user a module or preset "has been changed" when only a card exists.
  - Without `LIST_COMMON`, it does not know the index rule ("as read, whatever earlier changes do") or the 10-change cap. Lorebook and regex suggestions are then refused, or aim at a different entry than the model meant. The card shows the real target, so the tap still approves what is shown; the loss is a broken model contract, not a silent write.
- Affected scope: 5 tool definitions in `irisOwnedTools.ts`.
- Closure condition:
  - Restore `${SUGGEST_COMMON}` in `MODULE_TOOL` and `PRESET_TOOL`, `${LIST_COMMON}` in the three list tools, and `${IRIS_PERSONA_NAME_MAX}` in both `name` descriptions.
  - Add a test that asserts each of the six module and preset tool descriptions holds the apply text, that each list tool holds the list text, and that the name description holds `String(IRIS_PERSONA_NAME_MAX)`. The test must fail against the current HEAD.

### F2. SUBSTANTIVE: the prompt template card shows raw identifiers as labels
- Class: defect. Follow-up: fix-in-this-PR. Plan-level: no.
- Governing contract: docs/workflow/ui-copy.md; user-facing labels are localized (MC-058). The coder's e62b report says these settings have no existing label ("Deviations"). That is partly false: `language.type` ("Type"), `language.role` ("Role") and `language.depth` ("Depth") exist at the top level of `src/lang/en.ts`.
- Evidence: `src/ts/iris/irisPresetProposal.ts:templateTitle` maps only `name`, `text`, `innerFormat`, `rangeStart` and `rangeEnd`. `default: return key` passes `type`, `type2`, `role`, `role2`, `defaultText` and `depth` through as is. `IrisOwnedCard.svelte` renders `setting.title` as the row label. Every add row carries a `type` setting through `templateSetting('type', null, type)`, so every add card shows the bare word "type" in all 8 locales.
- Closure condition: every template setting key maps to a language label. Use existing keys where they exist (`type`, `role`, `depth`, plus whatever labels the Studio prompt-template item editor already shows for `type2`, `role2` and `defaultText`). Any new key comes with all 7 translated locales. A card test asserts that no row title equals a bare argument identifier.

### EDITORIAL
- E1. In `src/ts/iris/irisOwnedKind.ts`, the comment on `IRIS_MODULE_FIELDS` is broken: `"lowLevelAccess,\n * \namespace, ..."` became a line with `" * "` and a next line `"amespace, hideIcon and mcp ..."` with no `*`. The bytes show `2C 0A 20 2A 20 0A 61 6D 65`. It is syntactically harmless; fix it with F1.
- E2. In `src/ts/iris/irisModuleProposal.ts`, the doc on `isListTool` says "Whether `module` is one of the two list tools' modules". It should describe `tool`.
- E3. A stub module card shows `hybridCardNotResident` ("Open the character to see this suggestion") next to the "Load module" chip, in `IrisTurnCards.svelte` `stateText`. The line names a character, while the remedy offered is loading the module. Suggest a module-specific state line, or none beside the chip.
- E4. The commit message says "id/namespace edits keep the single-row MCP rule". A module card makes no id or namespace edits at all. Suggested wording: "Module cards never write the id, namespace, lowLevelAccess or MCP configuration, so the single-row toggle rule of E6-1 still holds."
- E5. Test gaps against the plan's Required tests. None is a safety gap, because the guarded behaviour is covered elsewhere (see Evidence), but folding them into the F1/F2 round is cheap:
  - M-T2b: the apply path is not tested end to end with another non-private character attaching the module by namespace. Only `moduleOpenState` is tested at predicate level.
  - M-T2d: no component test hides the Open chip when `cha` is gone or private.
  - M-T9: no test covers the Load chip calling `requestStudioModuleLoad(id)` and the row re-reading `live-owned`.
  - R-T1: `IRIS_PRESET_FIELDS` is pinned as a literal, but not compared with the preset `info` read keys minus `id` in `appDataText.ts`. I checked by hand that they match today.
  - The committed M-T2 `toBeUndefined` checks on `lowLevelAccess` and `mcp` are vacuous: the fixture row has neither field. My scratch test is the meaningful version (an MCP module with a namespace and lowLevelAccess on, attached by namespace, name and lorebook cards applied, all four fields unchanged). Suggest adding it.
  - Survivors G10, G13 and G14 (Evidence) are defence-in-depth branches without forged-proposal tests.
  - M-C1 and R-C1 run `JSON.parse(JSON.stringify(...))` before encoding. That hides any non-plain value a write could leave, and these rows use the legacy block encoder instead of the real `.bin` exporter (`encodeRisuSaveParts`/`binDatabaseStream`; pattern in `src/ts/drive/tests/*BinRoundTrip*`).

## Coder deviations judged
| deviation (e62/e62b) | ruling |
|---|---|
| Prompt template left out in the first pass, then built in E6-2b | Resolved by MC-15544 (product ruling); the template is present and tested (R-P, 7 tests). |
| A gated preset reads `changed` and is `ignored` in Apply | Acceptable: the card stays pending and nothing is decided (R-T4). The read shows "changed" while a restore holds the gate, which is transient. Non-blocking. |
| Module list proposals reuse `snapshotListOnReader` with an empty `key`/`chaId` | Acceptable: the owned Apply passes `owner`, `service` and `reader` itself. The applier never reads the proposal's `key`/`chaId` (`irisListApply.ts:applyListProposal`, `applyRegex`). |
| Open chip hidden when `cha` is gone or a resident private character | Matches PLAN "Case mapping". |
| M-T5 in jsdom with no identity-sanitizer proof | Acceptable: there is no sanitizer. The text goes out through Svelte text interpolation and `escapeForApproval`, not `{@html}`, so MC-239's identity-sanitizer rule does not apply. The jsdom test asserts there is no `iframe` and no `script`. |
| Oracle `irisModuleToggleOracle.test.ts` not modified | Correct. The oracle covers settings toggles, not module-card edits. Module cards write only `moduleName`, `moduleDescription`, `backgroundEmbedding`, `customModuleToggle` and the module's lorebook/regex lists, and `matchesModuleRef`, the dedup and `getModuleMcpEntries` read none of them. I checked that `moduleRefs.ts` matches by id/namespace only, and that no module selection in `modules.ts` matches by name. The scratch guard shows the row-level preservation by execution. The brief's question "does the oracle cover module-card edits": no, and it does not need to. |
| M-C1/R-C1 use the block codec, not the full `.bin` export | Adequate as a compatibility guard: the card writes only plain upstream fields of existing rows, through the same Studio write path as hand edits, and adds no root key. Improvement noted in E5. |
| Equivalent survivor: `presetWriteGated` dropped from the block (e62 and e62b G01) | ACCEPTED as equivalent. `presetAdapter.resolve` (`studio/edit/presetTarget.ts`) returns `not-selected` when `presetWriteGated(id)`, so `resolveOwnerTarget` fails in the same synchronous block and Apply returns `ignored` before any write. `presetAdapter.write` also refuses a gated id. |
| Equivalent survivor: T13 survived first | Was a test-fixture issue, fixed (11 adds). Not an equivalence claim. |
| Template labels "show the argument name as-is" | NOT ACCEPTED, see F2. |

No rebuttals from a previous round (this is r1).

## Critical contracts checked
1. **Security boundary**
   - The module allow-list is a literal (`irisOwnedKind.ts:IRIS_MODULE_FIELDS`). Parse refuses every other key (`parseModuleFieldArgs`). Block (a) re-checks the tool/kind pairing and the path per argument (`irisModuleProposal.ts:moduleRefused`, called in `irisOwnedApply.ts:applyStudioOwned` before any write).
   - Scope at propose: `moduleScopeDetail` covers the run targets' attached modules, and private ones only after a confirm. `holders` picks the last non-private target (G15 killed).
   - Apply re-checks `moduleOpenState` on the selected slot: listable (no group, trashed or twin), not cold, attached by id or namespace through `moduleRefsOf` plus `matchesModuleRef`, not private.
   - Module writes run inside `withModuleWriteGrant`, which is cleared in `finally`. `published`, `withdrawn` and the token are untouched (M-T8 tests).
   - The background change needs the tick. `needsReview`/`reviewReady` gate Apply before the stale check, and `takeReviewConfirmation` consumes it after. The text is escaped and the long-text lock is consistent with the card's collapse (both use `escapeForApproval(..., {singleLine:false})` against `IRIS_CARD_COLLAPSE_OVER`).
   - The preset allow-list is a literal with no key, URL, model, provider, plugin, proxy or integration path. Parse refuses every other key. `presetRefused` re-checks the path identity, `isPresetPath` and `presetValueAllowed` in the block. Template and regex changes are tied to their tools.
   - The template tool can write only `presetPromptTemplate`. Item settings go through `templateFieldAllowed`.
   - Plugin providers are not refused (R-C2 test).
   - Everything after the loads in `applyStudioOwned` is synchronous: `isLive`, the checks, the grant, the writes and `decide`.
2. **Persisted read/write/GC**
   - The new targets are `{k:'module', id, cha}` and `{k:'preset', id}`. `readTarget` requires non-empty strings and `copyTarget` copies by kind (G-T2 test; coder mutants for dropped `cha`/`id` killed).
   - Older readers have no such tool names in `IRIS_CARD_TOOLS`, so they read these items as `unknown` and carry them (E6-1 generic path, reasoning only; no E6-2 tool test).
   - No new root key.
3. **Dirty dependencies**
   - Writes go through the Studio History service (`editField`/`objWrite` → `writeLiveModule`/session adapter → marked write → save request), with owners `moduleOwnerKey(id)`/`presetOwnerKey(id)`.
   - The template is one `editField` step on `presetPromptTemplate`. Undo restores it for an inactive and for the active preset (R-P tests).
   - A module lore card undoes inside a grant (M-T7).
   - Field cards are one step per field, rolled back as a whole by `runIrisTransaction`.

## Evidence (executed unless marked)
- Targeted tests, worktree, Node via `node node_modules/vitest/vitest.mjs run src/ts/iris/tests/irisOwnedModule.svelte.test.ts src/ts/iris/tests/irisOwnedPreset.svelte.test.ts src/lib/Utility/IrisOwnedCard.svelte.test.ts src/ts/studio/assets/openModuleForm.svelte.test.ts src/ts/iris/tests/irisModuleToggleOracle.test.ts src/lang`: **22 files, 428 passed**. localeParity passes, so all 7 locales are present. Output: C:/Users/yor42/AppData/Local/Temp/irise6-g2b-scratch/t1.txt.
- `pnpm check` (svelte-check, worktree, NODE_OPTIONS 8192): **COMPLETED 12981 FILES 0 ERRORS 9 WARNINGS**. Output: C:/Users/yor42/AppData/Local/Temp/irise6-g2b-scratch/check.txt.
- Reviewer mutants, run on a scratch copy of the worktree's src (node_modules junction to the worktree's). Runner: C:/Users/yor42/AppData/Local/Temp/irise6-g2b-scratch/mutrun.mjs. Results: mut-results.txt.

  | mutant | result |
  |---|---|
  | G01 `lowLevelAccess` added to `IRIS_MODULE_FIELDS` | KILLED (literal-table test) |
  | G02 `namespace` added | KILLED |
  | G03 module block path compare dropped | KILLED (forged-path test) |
  | G04 Apply never checks the review | KILLED |
  | G05 `needsReview` ignores owned proposals | KILLED (5) |
  | G06 Show more does not unlock | KILLED (2) |
  | G07 attachment not checked | KILLED (3) |
  | G08 private counts as open | KILLED |
  | G09 Apply skips `moduleOpenState` | KILLED (2) |
  | G10 cold-storage selected slot counts | SURVIVED (untested branch; non-blocking) |
  | G11 `presetRefused` path check dropped | KILLED |
  | G12 `proxyKey` row added to `IRIS_PRESET_FIELDS` | KILLED (2) |
  | G13 field change allowed under the preset regex tool | SURVIVED (forged-only branch; non-blocking) |
  | G14 module list kind not tied to tool | SURVIVED (forged-only branch; non-blocking) |
  | G15 first target wins for `cha` | KILLED |
  | G16 the module write drops `mcp` | KILLED by the scratch preservation test; this shows the scratch guard is sensitive |

- Scratch guard (not committed; file under the scratch copy): src/ts/iris/tests/g2bScratch.svelte.test.ts. Fixture: an MCP module `{namespace:'ns1', lowLevelAccess:true, mcp:{url:'https://mcp.invalid/a'}}` attached to character A by namespace. A name/description card and a lorebook card are both applied. Afterwards id, namespace, lowLevelAccess and mcp are unchanged, the row count is unchanged, and `moduleWriteTargetId()` is null. **Passed.** The `DIAG` case is the F1 evidence.
- Source reading (reasoning, not executed):
  - `studioSetters.ts:resolveModuleTarget`/`writeLiveModule`: the first holder only, which is the only holder, because `moduleHolderOf` requires a listable id.
  - `StudioDetail.svelte`: publishes only when not restricted, not a stub and not a later copy.
  - `ownerHistory.svelte.ts:applyStudioWrite`: resolves `openModuleId` per call.
  - `presetTarget.ts:presetAdapter`: the gate equivalence.
  - `appDataAdmit.ts:listable`.
  - `moduleRefs.ts`/`moduleListOps.ts`: `moduleIntergration` matches by id or namespace, never by name.
- Copy (structural): all 5 new keys and the reworded help are present in all 8 locales with `{name}` kept. Terms match each locale's existing ones (de "Voreinstellung", vi "cài đặt trước", zh-Hant "預設集"). The en strings follow the existing card-state style (no final period).
- Untouched files: `moduleRefs.ts`, `moduleRefList.ts`, `modules.ts`, `UtilityScreen.svelte`, `settingsFields.ts`, `studioScreen.svelte.ts` and the import/backup writers are not in the diff.
- Not run: the full suite (PR CI is the full run).

## Open items
None besides F1 and F2. No new-risk holds; no Maintainer questions.

## Artifacts (all outside the repository)
- C:/Users/yor42/AppData/Local/Temp/irise6/g2b-r1.md (this file)
- C:/Users/yor42/AppData/Local/Temp/irise6-g2b-scratch/: core.diff, proc.diff, ui.diff, t1.txt, diag.txt, check.txt, mutrun.mjs, mut-results.txt, and mut/ (a copy of the worktree's src, docs/design, patches, public and root config files, plus a node_modules junction to the worktree's node_modules; the scratch test is mut/src/ts/iris/tests/g2bScratch.svelte.test.ts). The vitest runs may have written a cache under the worktree's untracked node_modules/.vite.
