[EDITORIAL]

# R1 re-check, #2649 Iris v2 E8 (adversarial-reviewer)

## Summary
- Scope: HEAD `0c15609a0` (merge of `5848d8d17` with `7dfc6d03f`) plus the uncommitted 5-file fix diff (+8/-19). Read-only; scratch only under `runs\R1` (run.txt, fix.diff, mainfiles.txt).
- F1-F6: F2-F6 closed. F1 closed in structure but the replacement text contains one false sentence (new EDITORIAL finding N1).
- Merge: clean, no reintroduced reference, main's keys in all 8 locales.
- Tests: all green; 5 timeout-only failures under load passed alone.

## Findings

### N1 EDITORIAL (fix-in-this-PR): `docs/wiki/Iris.md:33` "That switch is off when Iris is added." is false for the toggle path
- `reconcileBuiltinIris(source)` seeds with `seedBuiltinIris({ readsAppData: source === 'toggle' })` (`builtinIrisReconcile.ts:70`; `assistantStore.ts:521` sets it). Turning on the **Iris assistant** setting (`irisToggled(true)`, `:106`) therefore adds Iris with Read app data ON. Only the boot seeding (`builtinIrisAtBoot`) adds it off, with the seeded notice.
- So F1's closure text ("off when Iris is added") misstates the path the wiki's own `:9` describes ("Turning it on ... also adds Iris to your assistants"). Reading is on right after the toggle; it is off after a boot seed or after toggling Iris off (`setAssistantReadsAppData(..., false)`).
- Closure: say it starts on when you turn on the Iris setting, off when it is added at start-up (the notice says so), and that turning the setting off turns it off. (Also minor: `:33` "and your settings" versus the help text "a few settings"; wording only.)
- Not a code or data defect; wiki only.

## F1-F6 disposition (against g2-r1 text)
- F1: `:3`, `:33`, `:39` now state the Read app data condition and the wider reach (characters, chats, modules, presets, personas); the unreachable creator-notes refusal sentence is gone. The added Modules/presets bullet is true: `IRIS_PROPOSE_MODULE_*`, `IRIS_PROPOSE_PRESET_*` are in `HYBRID_TOOL_NAMES` and `ownedStudioToolDefs()` (`irisclient.ts:74,110`); en `assistantReadsAppDataHelp` lists module and preset suggestions. Closed except N1.
- F2: `:63` now "in the side chat header, or, when a side chat is full, in the row that says so". Closed.
- F3: `builtinIris.ts` comment drops the voice-setting clause. Closed.
- F4: `database.svelte.ts` doc now "full `.rtb`, excluded from a settings-only one, deleted from a `.bin`". Matches g2-r1 closure. Closed.
- F5: `CREATOR_NOTES_TOOL` constant removed (12 lines); `IRIS_CREATOR_NOTES_TOOL` and its readers remain (`irisclient.ts:23,94,259` at HEAD). No other reader of the const (grep over HEAD src: only its own declaration was the hit). Closed.
- F6: import line `capIrisLines, irisBucketKey,` spaced. Closed.

## Merge check (2)
- `git diff 5848d8d17 HEAD` versus `git diff 80d9e0dca 7dfc6d03f` for `src/ts/bootstrap.ts`, `src/ts/process/mcp/irisclient.ts`, `src/ts/process/mcp/tests/toolCapability.test.ts`: changed-line sets are identical both ways (7/7, 13/13, 3/3, no line only on one side). Each lang file: +22/-2 on both diffs (identical numstat for all 8). So the merge added exactly main's delta and nothing else.
- Deleted-name grep over HEAD `src docs/design scripts` for `IrisModal|IrisSheet|irisSession|irisStore|irisPersonaOf|irisToolList|boundCopy|clearIrisStore|CREATOR_NOTES_TOOL|modal-iris|irisPersonaBlock`: main's added lines (`git diff 80d9e0dca 7dfc6d03f -U0`) contain none. HEAD hits are only the known ones: the research note `gestures-actions-streaming.md:117`, the history comment in `overlayVocabulary.test.ts`, and (before this fix) the dead constant. `areaParts.ts` from main adds only manager-node-workspace/orphan parts; `modal-iris` not present.
- Main's new locale keys (moduleCardTitle, presetCardTitle, moduleOpenToApply, modulePrivateToApply, moduleLoadToApply, assistantDeleteWorkspaceLine, nodeWorkspace*, orphanWorkspace*, restoreFolderClearFailed, reworded assistantReadsAppDataHelp): per-file numstat identical across 8 locales and `src/lang` parity test passes (below), so present in all 8. I did not diff each key by name beyond the parity test.

## Tests (3)
Command: `node node_modules/vitest/vitest.mjs run src/lang src/ts/process/mcp/tests src/ts/iris src/ts/process/utility/assistants/tests src/lib/SideChat src/ts/themePack` in the worktree, no pnpm.
- Run 1: 286 files, 281 passed, 5 failed; 9840 tests passed, 7 failed, 1 skipped (9848). Failures were all 20 s/120 s timeouts (machine loaded, 49 node processes): `irisScriptGraph` T25, `mcpWriterInventory` (2), `gateBypassInventory` (2), `storesMockFidelity` (1), `themePack/settingsParts` (1).
- Rerun each of the 5 files alone with `--testTimeout=300000`: irisScriptGraph 1/1, mcpWriterInventory 16/16, gateBypassInventory 21/21, storesMockFidelity 2/2, settingsParts 13/13, all pass. Timeout-only, not real. (A second broader rerun with themePack included also timed out in other full-repo scanners under load; not repeated individually since run 1's complete set shows only the five above as failing and those now pass.)
- `pnpm check` not rerun (not asked); the fix is comments, a deleted unused const, a test import whitespace and docs, so no type surface changed (reasoning, not execution).

## Maintainer questions
None.

## Non-blocking improvements
None beyond N1.

## Limitations
Execution under heavy machine load; counts above are from run 1, timeout failures cleared by isolated reruns. No repository files, index or stash touched. Scratch files: `runs\R1\run.txt`, `run.txt.err`, `fix.diff`, `mainfiles.txt`.
