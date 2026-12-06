[REJECT]

# Slash S5 (#1403) Gate 2, round 1: independent opus-reviewer report

Dispatch: [workflow-dispatch:s5-gate2-1]. Reviewer: native opus-reviewer. This is a first Gate 2 round, so there are no rebuttals from an earlier round to rule on.

## Summary

The verdict is [REJECT] because of one SUBSTANTIVE finding (S1). The editor's add path calls `crypto.randomUUID()`. A plain-HTTP origin does not have that function, so a page served by the Node server store over a LAN address cannot create any custom command. Pressing Save throws in the click handler, and the person sees no message. The project reference names this exact API (`docs/workflow/project-reference.md:27`), and four earlier fixes (U1 to U4) moved other id sites to the `uuid` package for the same reason. The fix is small and local. It is not plan-level.

The critical contracts hold on the reviewed snapshot:
- **Persistence.** The config-root field persists, is marked dirty, is deleted from the `.bin`, and is named on both consent paths before the writer opens. The import overlay works on both arms. The settings-only `.rtb` exclusion is in place.
- **MC-350.** Records and containers that cannot be read are kept, and the editor never writes `[]`.
- **Trigger asks.** Inner trigger commands still ask, including a text custom on a trigger line.
- **Budget.** The expansion budget lives on `RunShared`.
- **Put-back records** are in place.

My extra mutants back the tests for these invariants: G2M1 to G2M9, G2M11, G2M13 to G2M17 were killed. Two survived: G2M12 is equivalent, and G2M10 is an untested defensive branch (E7). The other findings are EDITORIAL: mislabelled or weak test classes, inaccurate comments, file line endings, a write-only `id` field and a dead locale key.

## Findings

### S1 SUBSTANTIVE: the add path needs `crypto.randomUUID`, which a plain-HTTP self-hosted page lacks

- **Evidence.**
  - `src/ts/process/customCommands.ts:283-285` (`newId` returns `globalThis.crypto.randomUUID()`) and `:300` (`addCustom` builds the record with `id: newId()`).
  - The editor calls `addCustom` from the Save handler (`src/lib/Setting/Pages/SlashCommandsSettings.svelte:178`) with no try/catch.
  - Rule: `docs/workflow/project-reference.md:27` ("Secure-context APIs must be checked for plain-HTTP self-hosting (`crypto.randomUUID`, ...)").
  - Precedent fixes and their reproducers:
    - `src/ts/loadout.apply.svelte.test.ts:184-198` (U1)
    - `src/lib/Utility/TaskPresetEditor.svelte.test.ts:118-130` (U2)
    - `src/lib/Others/CustomSidebarConfig.ids.svelte.test.ts:5-76` (U3)
    - `src/ts/plugins/apiV3/factory.bridge.test.ts:129-144` (U4)
    - `src/ts/localDrafts.ts:21` and `src/ts/globalApi.svelte.ts:2598` record the same rule.
  - `uuid` is a direct dependency (`package.json:90`, `"uuid": "^11.1.1"`).
  - **Execution.** Diagnostic `g2-scratch/cur/src/ts/process/tests/g2diag.test.ts`, run in the scratch copy of the current snapshot, passed 2 of 2. With `randomUUID` defined, `addCustom` returns a list. With `randomUUID` undefined, `addCustom` throws `TypeError`.
- **Failure scenario.**
  1. The Node server build is self-hosted and opened at `http://192.168.x.x:port`. That is not a secure context, so `crypto.randomUUID` is undefined.
  2. The person opens Settings > Shortcuts > Slash commands, fills in a valid command and presses Save.
  3. `addCustom` throws `TypeError: globalThis.crypto.randomUUID is not a function`. Nothing is written and the form shows no message. The error reaches only the console, so a loud failure has become a silent one.
  4. On that platform no custom command can ever be created. Edit, rename and delete do not call `newId`, so they still work on records that came from a `.rtb` import.
  - Tauri (Android and desktop) runs on a secure origin and is not affected.
- **Smallest correction.**
  - In `customCommands.ts`, use `import { v4 as uuidv4 } from 'uuid'` and have `newId()` return `uuidv4()`, exactly as U1 to U4 do.
  - Add a regression reproducer modelled on U1. Set `crypto.randomUUID` to undefined (`Object.defineProperty`, restored in `finally`/`afterEach`), then check that `addCustom` (or the editor's Save) appends a record with a v4-shaped id.
  - That row must fail on the current code with the TypeError, and the report must say so. The U1 caveat applies: `uuid` captures the native function when it is first evaluated, so the row proves that the call site no longer uses `crypto.randomUUID`. It does not prove the library's own fallback.
  - Alternative, which is a format choice and so the orchestrator's: nothing reads the record `id` (see E5), so `addCustom` could leave it out. The v1 format already makes it optional (`id?`). I recommend the `uuid` route, because it keeps the planned shape.
- **Follow-up class:** fix-in-this-PR (blocks merge until fixed).
- **plan-level:** no. The plan does not name an id generator. The defect is an implementation choice.

### E1 EDITORIAL: the T5.20 comment's reason for using a source-text guard is false

- **Evidence.**
  - `src/ts/drive/tests/rtb/settingsExcludesSlashCommands.test.ts:4-6` says the plugin module "cannot load without the whole application".
  - Several existing tests import `allowedDbKeys` from `src/ts/plugins/plugins.svelte` directly (with mocks) and assert on it:
    - `src/ts/plugins/tests/taskPresetsHidden.svelte.test.ts:115,141`
    - `src/ts/plugins/tests/homeModesHidden.svelte.test.ts:116,142`
    - `src/ts/plugins/tests/upstreamKvHidden.svelte.test.ts:118,148`
    - `src/ts/themePack/install.svelte.test.ts:155,887`
  - The accepted deviation "T5.20 is a source-text guard" therefore rests on a premise that is not true.
- **Failure scenario.** A later reader trusts the comment and keeps a regex over source text where a behavioural import is possible. Today's guard is still correct: the regex pins the current literal (`plugins.svelte.ts:421`).
- **Smallest correction.** Assert on the imported `allowedDbKeys`, as `taskPresetsHidden` does (that file also checks the V2 `getDatabase` path). Or, at minimum, correct the comment.
- **Follow-up class:** fix-in-this-PR (cheap). It does not block on its own.

### E2 EDITORIAL: a row labelled "guard" is in fact a row that fails on base

- **Evidence.** `src/ts/process/tests/slashS5.composer.svelte.test.ts:920`, "guard T5.13: a command custom is a slash command, so the source is never asked". It FAILS on base (`g2-scratch/base-run.txt`). On base, `/c` does not post `a`, so `contents()` differs. Under `.claude/rules/tests.md` a guard may pass before and after and must say so, so this label misclassifies the row.
- **Smallest correction.** Rename it to "reproducer T5.13: ...". The refuse-not-called half is a guard, and it can stay in a separate row if wanted.
- **Follow-up class:** fix-in-this-PR (rename only).

### E3 EDITORIAL: T5.27 and T5.27b fail on base by a 20 s timeout, and T5.27 alone does not pin the loop's abort check

- **Evidence.**
  - On base, `stopDuringInput` waits at `await gate.reached` (`slashS5.composer.svelte.test.ts:1146`). On base `/c` never reaches `/input`, so both rows end by the test timeout (`base-run.txt`), not by the assertion the plan names ("posted verbatim"). A failure that comes from setup is not proof on the intended defect.
  - On the current code, mutant G2M15 (the abort check at `command.ts:634-636` removed) is KILLED only by T5.27b. T5.27 passes under it, because `runCommand`'s own abort check (`command.ts:274-276`) already stops `/send b`.
  - A reports M5.57 (E13 check before the abort check) killed by T5.27b, which matches.
  - The abort-check behaviour is therefore pinned, by T5.27b under G2M15 and M5.57.
- **Smallest correction.**
  - Classify T5.27 and T5.27b as Gn rows backed by G2M15 and M5.57 in their names or header.
  - Optionally, bound the gate wait (`Promise.race` with a short timer that fails with a message), so that a base run fails by assertion.
- **Follow-up class:** fix-in-this-PR (labels). The wait change is optional.

### E4 EDITORIAL: two new test files do not use CRLF, contrary to coder A's claim

- **Evidence.**
  - Line-ending counts, current snapshot:
    - `src/ts/process/tests/slashS5.engine.test.ts`: CRLF=7, LF=344 (mixed)
    - `src/ts/process/tests/slashS5.model.test.ts`: CRLF=0, LF=297
  - All 10 other new files are pure CRLF, including `customCommands.ts` (388) and `slashS5.composer.svelte.test.ts` (1353).
  - `code-a-report.md` says "all CRLF".
- **Failure scenario.** No runtime effect (`core.autocrlf=true` normalises the index), but the coder's claim is false and the engine file has mixed line endings.
- **Smallest correction.** Convert both files to pure CRLF, to match their siblings. Change line endings only.
- **Follow-up class:** fix-in-this-PR.

### E5 EDITORIAL: the format note says `id` is the editor's row key; nothing reads it

- **Evidence.**
  - `src/ts/process/customCommands.ts:12` says "`id`: only the editor's row key".
  - The editor keys rows by index: `SlashCommandsSettings.svelte:307`, `{#each rows as view (view.index)}`.
  - A search of `customCommands.ts`, `SlashCommandsSettings.svelte`, `slashSuggest.ts`, `SlashSuggest.svelte` and `commandRegistry.ts` finds no read of a record's `id`. The only `id:` matches are registry entry ids and the write at `customCommands.ts:300`.
  - The advisor's OP4 said to keep `id` "only if something reads it ... say what".
  - Keying by index is the safer choice: two imported records with the same id would make a keyed `{#each}` throw `each_key_duplicate`.
- **Smallest correction.**
  - Correct the format note: "`id`: written on add and kept as stored; nothing in v1 reads it, and the editor keys rows by position."
  - Or settle it together with S1's alternative.
  - Record the decision in the stage handoff.
- **Follow-up class:** fix-in-this-PR (one comment line).

### E6 EDITORIAL: the new `slashCommands` leave-out doc comment mislabels what is shown by position

- **Evidence.**
  - `src/ts/drive/binLeaveOut.ts:38` says "unreadable ones labelled by position".
  - The builder is `src/ts/drive/backuplocal.ts:1183-1186`. It labels by position any record that lacks a non-empty string `name`. An unreadable record that does have a string name (for example a `v: 2` record) is labelled by its stored name.
  - The MCP comment at `binLeaveOut.ts:36` states the equivalent rule correctly.
- **Smallest correction.** Change it to "(one name per record; records without a name labelled by position)". Line 34 (skill library) is older text and out of scope.
- **Follow-up class:** fix-in-this-PR.

### E7 EDITORIAL: no test covers R22's "chat gone during the trigger ask" branch (mutant G2M10 survives)

- **Evidence.**
  - `src/ts/process/command.ts:678-682`: after `askTrigger` (an await on a trigger line), `subject.resolve()` is checked again.
  - Mutant G2M10 replaced it with `subject.resolve()!` and dropped the null branch. It SURVIVED all four process S5 files (139 passed, `mut-results.txt`).
  - The branch is reachable. A trigger line's text custom awaits the ask prompt, and the chat can be deleted while the prompt is open. Without the branch, `resolved.chat` would throw.
- **Smallest correction.** Add one Gn row to `slashS5.trigger.svelte.test.ts`:
  1. a trigger line runs `/ooc x`;
  2. the chat is deleted while the ask is open;
  3. the ask is confirmed;
  4. the expected result is no message, no throw and a return of `false`.
- **Follow-up class:** fix-in-this-PR (recommended). It is acceptable as a recorded known-limitation if the orchestrator prefers.

### E8 EDITORIAL (known-limitation): `slashDescCustom` is never shown

- **Evidence.**
  - `src/lang/en.ts:1116`; the key is set only by `customCommandEntry` (`commandRegistry.ts:299`).
  - `askTrigger` does not read `descKey` (`src/ts/process/triggerAsk.ts` reads only `askEach` and the memo key).
  - Custom suggest rows set `descKey: null` (`slashSuggest.ts:181,248`).
  - Help uses `generatedCustomHelp`, not `descKey`.
  - The key exists only because `CommandEntry` requires a `descKey`. The translator has already filled all 7 locales.
- **Smallest correction.** None needed. Optionally, add a comment at `commandRegistry.ts:299` saying that the field is required by the type and never displayed.
- **Follow-up class:** known-limitation.

### E9 EDITORIAL (process): the supplied diff artifact was taken against the wrong base

- **Evidence.** `s5-gate2.diff` was taken against a moved `origin/main` (b9f3da867), so it contains unrelated hunks applied in reverse. I reviewed `git diff HEAD` (HEAD 1eb44fbd0, the worktree base) plus the 13 untracked files in `s5-untracked.txt`.
- **Smallest correction.** Build the remediation round's diff with `git diff 1eb44fbd0` (or `merge-base`), so that the Gate 2 re-check and the PR diff match. This matters for the merge-time check that "the diff matches the reviewed one".
- **Follow-up class:** fix-in-this-PR (process only).

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s5`, HEAD `1eb44fbd0`, with every uncommitted change present at review time on 2026-12-06. The tracked modifications and untracked files are as listed in `s5-untracked.txt` and in `git status`. The 7 non-en locale files were being written concurrently by the translator and were not reviewed.

Runtime: Node v24.19.0, vitest 4.1.12, svelte 5.57.3, svelte-check 4.7.8, Windows 11. `node_modules` is the main checkout's (a junction in scratch).

### Executed

| # | Command or source | Snapshot | Result |
|---|---|---|---|
| 1 | `node node_modules/vitest/vitest.mjs run` over the S5 files plus `binLeaveOut`, `dataLeaveOutSheet`, `settingsPages`, `schemeHostCensus` and `slashS3a`/`slashS3b` composer (17 files) | worktree | 17 files, 914 tests passed (`run-s5-all.txt`) |
| 2 | Targeted regression: slash, command, commandLine, MCP `.bin` export/import, rtb, mcpServersKind (105 files) | worktree | 2884 passed, 1 skipped (`run-regress.txt`) |
| 3 | Base run: composer, trigger, binExport and binImport S5 files against the 18 app files restored from `1eb44fbd0` (hashes checked) | scratch `base` | 59 failed, 8 passed of 67 (`base-run.txt`). The failure reasons match the intended defects (posted verbatim, refuse not called, draft '', field present in the `.bin`, no prompt, page value lost). The 8 passing rows are the T5.7 `/Send` and `/compact` guards, the T5.17 composer and trigger guards, the binExport no-field guard, the T5.10 no-key guards and arm agreement. Exceptions: E2 (a "guard" fails) and E3 (T5.27 and T5.27b fail by timeout). |
| 4 | `svelte-check --tsconfig ./tsconfig.json` (the `pnpm check` command, run directly), NODE_OPTIONS 8 GB | worktree | `COMPLETED 10786 FILES 0 ERRORS 5 WARNINGS 3 FILES_WITH_PROBLEMS`. The warnings are older ones in `StudioToggleRow`, `WindowedSegment.harness` and two tsconfig notices; none is in an S5 file (`check-wt.txt`). |
| 5 | S1 diagnostic `g2diag.test.ts` | scratch `cur` | 2 of 2 passed: `addCustom` throws `TypeError` when `randomUUID` is undefined |
| 6 | Mutants `mut.ps1` (G2M1 to G2M14) and `mut2.ps1` (G2M15 to G2M17), each applied alone, with a SHA-256 restore check | scratch `cur` | See the mutant table. Every file was restored (`restored=True`), and scratch `command.ts` equals the worktree file afterwards. |
| 7 | `M5.26` alone with `-t '216 lines'` | scratch `cur` | KILLED by T5.31, which matches A's kill-set claim for G3 on this spot check |

Mutant table (mine; A's and C's tables were not re-run except M5.26):

| Mutant | Result | Killing rows |
|---|---|---|
| G2M1: inner customs record themselves too (`innerCustom` guard dropped) | KILLED | T5.22f, engine (2) |
| G2M2: M5.7, inner commands run with source `user` | KILLED | T5.6 x4 |
| G2M3: M5.15, rename rebuilds the record | KILLED | 2 |
| G2M4: M5.16, edit drops unknown keys | KILLED | 2 |
| G2M5: M5.13, writers drop unreadable entries | KILLED | 6 |
| G2M6: M5.20, slash rule dropped in lookup | KILLED | 5 |
| G2M7: M5.22, description read without a string check | KILLED | 4 |
| G2M8: a non-array container is named nothing in the leave-out | KILLED | 1 |
| G2M9: lost-inside notice with `<=` startAt | KILLED | T5.31 |
| G2M10: R22 resolve check removed | SURVIVED | E7 |
| G2M11: composer expansion ignores the one-segment rule | KILLED | T5.19 plus 1 |
| G2M12: R22 ask reads `ctx.source` | SURVIVED, equivalent. Every trigger ctx sets `source: 'trigger'` (`triggers.ts:1242`). | n/a |
| G2M13: case-sensitive lookup | KILLED | 4 |
| G2M14: import overlay keeps the file key | KILLED | 3 |
| G2M15: abort check removed from the custom loop | KILLED | T5.27b only (E3) |
| G2M16: expansions never counted | KILLED | T5.5 plus 3 |
| G2M17: depth never released | KILLED | 6, including T5.31 |

### Reasoned from source (not executed beyond the rows above)

- **I1: built-in lines unchanged.**
  - The custom branch runs only when `!entry` (`command.ts:299-305`), before `readsName` and the CBS parse. A built-in always matches first.
  - The T5.7 `/compact` shadow guard passes before and after.
  - `splitCommandLine` moved verbatim to `commandRegistry.ts` and is re-exported. I compared it by reading.
- **I2: `noteWrite` before the first await.**
  - `command.ts:300-303` calls `ctx.noteWrite?.()` before `runCustom`. `runCommand` has no await before that point.
  - `processCommand` reads `custom` at `:238`, before its await.
- **I6/I6a: trigger reach.**
  - Inner commands run through `runCommand` with the same `ctx`, `line` and `recursion` (`command.ts:644`), so every inner command keeps its own trigger ask. G2M2 confirms this.
  - On a trigger line, a text custom asks through `askTrigger(customCommandEntry(...))` before it posts (`command.ts:666-676`). A reports M5.32 and M5.32b killed.
  - A custom gives no command a trigger cannot already run directly.
  - Plugin `allowedDbKeys` is unchanged (`plugins.svelte.ts:421-446`).
- **Budget.**
  - `runShared.ts` gains `expansions` and `depth`, both starting at 0.
  - `command.ts:621-658` checks the budget before counting and releases depth in a `finally`.
  - `/trigger`, runtrigger and v2RunTrigger carry `shared` (`triggers.ts:1248,1610,2032`). T5.5 shows the budget spanning trigger runs. G2M16 and G2M17 are killed.
- **I7/I9: put-back records and notices.**
  - `command.ts:254-266` derives the record: `/name` when something ran inside, `/setinput` when only the draft was written, and `pending` for setinput or deferred.
  - `composerActions.svelte.ts:420-459` excludes ran indices and the pending `/setinput` marker, and shows the LostInside notice when `pending.segment < startAt`.
  - T5.31 (216 enumerated lines, independent oracle) kills G2M9, G2M17 and M5.26.
- **R16.** The composer computes the text-custom expansion at peek time, before `refuseGeneration` (`composerActions.svelte.ts:309-327,378,387`). The slash branch runs only when there is no expansion.
- **Persistence end to end.**
  - Config root: `split.ts:63-73` passes unknown keys through, and they are encoded on every pass.
  - Dirty: the top-level `$effect` in `dbChangeEffects.svelte.ts:264-275` deep-reads every DB key. The editor assigns a new array to `DBState.db.slashCommands` (`SlashCommandsSettings.svelte` `apply()`), so the change is tracked.
  - `.bin` export:
    - `delete plain.slashCommands` (`backuplocal.ts:349`).
    - Per-kind confirm, step 15 (`:1305`), with declining writing nothing (`:1192-1206`).
    - The sheet summary input (`:1310`), with `binLeaveOut.ts:127-129` and both `dataLeaveOutSheet.ts` switches.
    - A non-array container is named `#1` (G2M8).
    - No other `.bin` writer bypasses `exportCopyOf`: the only other `encodeRisuSave*` call is `bootstrap.ts:245` on `{}`.
  - `.bin` import: `importTree.ts:322-326` deletes the file key and sets the page carry, with the precedent cast and comment at `:310`. Both arms pass `pageSlashCommands` (`storeImport.ts:818-819,904,953,993`). G2M14 is killed.
  - Settings-only `.rtb`: `'slashCommands'` is in `EXCLUDED_BY_NAME` (`settingsFields.ts:216`). The full `.rtb` carries it (`rtbExportSlashCommands.test.ts`).
- **MC-350.**
  - `liveList` returns null for a non-array, and the writers answer `'container'` (`customCommands.ts:276-281`).
  - The editor shows a non-array container read-only.
  - A record it cannot read can only be renamed (name-only) or deleted.
  - G2M3, G2M4 and G2M5 are killed. No path writes `[]` over a stored value.
- **Accepted deviations.**
  - All are sound: `splitCommandLine` moved and re-exported; `composerTextExpansion` in `customCommands.ts`; `line.pending` instead of `line.mixed` (G1); T5.24 in its own file; the legacy button before Hotkey (pinned by `Settings.statistics`); the two extra en keys.
  - The exception is T5.20's stated rationale (E1).
- **Code-quality checks.**
  - No lazy `any`. `unknown` appears only at the stored-value boundary, with narrowing; `editEntry: unknown` holds an arbitrary stored element, and identity is its only use.
  - The editor uses theme tokens only.
  - Comments state invariants, with the exceptions in E1, E5 and E6.
  - The new en copy reads plainly, but I did not run a full `ui-copy` audit.
- **Claims in the coders' hand-backs.**
  - A's "all CRLF" is false (E4).
  - A's base-run classification is accurate, apart from the E2 label.
  - A's reasoning for not running M5.18 is acceptable: T5.14 pins the behaviour.
  - C's `pnpm check` claim matches my run (row 4).
  - C's M5.38b equivalence is plausible from source; I did not re-run it.

## Open items

1. `localeParity` and the 7 non-en locale files were not reviewed: the translator was editing them during this review. The re-check must run `localeParity` after the translator hands back.
2. The bug-report settings export (`src/lib/Setting/Pages/Advanced/SettingsExportButtons.svelte:50-66`) will include `slashCommands`, which holds user-written expansion text, because `keyToRemove` does not name it. Other fork-only user content follows the same precedent, and the person chooses to export. This is outside S5's contract and is recorded for the orchestrator only.
3. The editor has no live 360 px visual check (C's leftover). It is not a Gate 2 blocker.
4. Remediation re-check: S1 touches `customCommands.ts` only (plus a test). Under the storage rule, a fix that does not change the persisted contract can go to the routine independent re-check. If the orchestrator chooses S1's "omit id" alternative, the persisted shape of new records changes, so opus-reviewer should re-check it.

## Artifacts (all outside the repository)

All under `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s5\g2-scratch\`:
- `cur\`: a copy of the worktree `src`, patches and root configs, with `node_modules` as a junction to `C:\Projects\RisuAI\node_modules`.
- `base\`: the same copy with the 18 changed app files at `1eb44fbd0` and the two new source files removed.
- `cur\src\ts\process\tests\g2diag.test.ts`: the S1 diagnostic.
- `mut.ps1`, `mut-results.txt`: mutants G2M1 to G2M14.
- `mut2.ps1`, `mut2-results.txt`: mutants G2M15 to G2M17.
- `base-run.txt`, `run-s5-all.txt`, `run-regress.txt`.
- `check-wt.txt`: the worktree svelte-check output.
- `check.txt`: a scratch svelte-check run. It is invalid as evidence (479 environmental errors, because the scratch copy lacks `util/`, `src-tauri/` and `Agents/Tools/save-gen`) and is superseded by `check-wt.txt`.

No repository file was edited. No git or index write was made, and nothing was stashed, reset or checked out.
