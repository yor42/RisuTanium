[EDITORIAL]

# Gate 2 (opus-reviewer, critical contracts): #2643 Iris v2 E5, create and delete character cards

Reviewer: fresh opus-reviewer context, 2026-12-23. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\irise5`, branch `claude/irise5`, base origin/main 00b360957, uncommitted changes. The current `git diff -- src` is byte-identical to the frozen `g2-input.diff` once CR is ignored (the frozen copy was written with CRLF; `diff <(tr -d '\r' ...)` returned no differences). It has 53 files, +2548/-101. Untracked: `Agents/mc/irise5.md` and `Agents/stages/2643/`. No repository file was written. All mutants and probes ran in scratch copies outside the repository.

## Summary

- **No SUBSTANTIVE finding.** All nine contract areas in the brief hold against source, and the load-bearing ones hold by execution:
  - **Commit order:** outcome first, library write only on ok. The four F1 mutants were rerun here, and all four were killed.
  - **Read-only and repeat taps:** these cannot duplicate a character or trash one.
  - **Persisted format:** D-1 was run on the pre-E5 base. Both items are carried byte-equal and read as `unknown`.
  - **Delete refusals:** twin, trashed, group, hidden and out-of-scope are refused; private is allowed.
  - **I9 hunks:** they are additive, and the base-failure rows were confirmed red on base with assertion failures.
  - **I7 and I10:** both hold.
  - **Asset lifecycle:** asset GC parity holds, and Undo restores folder and position (scratch probe, executed).
  - **`pnpm check`:** 0 errors.
- **Seven EDITORIAL findings, each a small binding correction.** None needs a Gate 2 restart:
  - G2-E1: Risks R1 still has G1-r2 E3 open, and the D-1 base record is missing.
  - G2-E2: T1 does not assert the Undo restore.
  - G2-E3: N1 misses a static import of the parse module.
  - G2-E4: settings copy says "deletes" for a move to the trash.
  - G2-E5: a misleading test comment, and two test names say "guard" for rows that fail on base.
  - G2-E6: two stale doc comments.
  - G2-E7: the PR body owes known-limitation lines.
- **Maintainer questions:** none.

## Findings

### G2-E1. EDITORIAL: Risks R1 not updated per Gate 1 r2 E3; D-1 base run not recorded

- **Gate 1 r2 E3 was binding.** It asked R1 to drop the stale `[U]` sentence and to add one crash state: a delete trashed on disk while its card is still pending. That state reads `unusable` after reload, and Apply or Discard then settles it `unusable` (the safe direction).
- **Current text:** `Agents/stages/2643/PLAN.md:164` still says "Whether one save pass commits both under one manifest stays [U]" and does not name that state. The brief asks that R1 state what a crash leaves.
- **What the implementation leaves, checked against source:**
  - **Create:** a throw inside `createCharacterFrom` after `commit` returns true leaves a decided item with no character (`characters.ts:createCharacterFrom`; `irisCardApply.ts:applyLifecycle` catch -> `ignored`). The note then names the `scriptUnnamed` fallback.
  - **Delete:** a decided `applied` item with the character untrashed (a throw inside `trashSlotsNow` after `commit`).
  - **Delete:** trashed but pending, from a save pass that began before the tap (G1-r2 E3; scoped.ts reasoning reused, not re-derived).
  - None of these duplicates a character or loses data.
- **D-1 on the base was not recorded.** The plan's D-1 row says "run once on 00b360957, recorded". The coder's `irisLifecycleCodec.test.ts` runs D-1 on the new build only, and the hand-back records no run on the base. I ran it on the base (Evidence, X4): it passes.
- **Correction:** update R1 (PLAN.md, or STAGE_HANDOFF and the PR body) with these states, and cite the D-1 base run.
- **Follow-up class:** known-limitation line once corrected.

### G2-E2. EDITORIAL: E5-T1 does not assert that Undo restores the folder and position (A1)

- **Plan row:** E5-T1 requires "Undo restores folder and position".
- **What `irisLifecycleApply.svelte.test.ts` T1 asserts:**
  - that `postUndoToast` was called once;
  - that `trashOrigins` contains `"C"`, which does not check the folder.
  - It never runs the Undo.
- **Behavior holds by execution.** In a scratch copy, a probe applied the delete with order `['x', F('F','a','C','b'), 'y']` and ran `postUndoToast.mock.calls[0][0].action.run()`.
  - The result was `{ok:true}`.
  - `C` was untrashed.
  - The order was restored to `['x', {F: ['a','C','b']}, 'y']`.
- **Correction:** add this assertion to T1, about four lines. `probeUndo.svelte.test.ts` in scratch is the template.
- **Follow-up class:** small test addition.

### G2-E3. EDITORIAL: N1 cannot see a static import of `irisLifecycleProposal` in `irisLifecycleTools.ts`

- **Source now:** `irisLifecycleTools.ts:callLifecycleTool` loads `./irisLifecycleProposal` and `./irisListProposal` with `await import`, which is correct for I7.
- **The guard has a gap.** N1 (`irisLifecycleNodeLoad.test.ts`) mocks `stores.svelte` and `globalApi.svelte`, as G1-r2 E1 required. That cuts the only path from the parse module to `characters.ts`.
- **Mutant O survived.** It adds `import * as staticParse from './irisLifecycleProposal'` (exported) to `irisLifecycleTools.ts`, and N1 stays green. G1-r2 E6's statement that "N1 kills a static import here" is therefore refuted under the E1 mocks.
- **Mutant P is killed.** A static `../characters` import in `irisLifecycleTools.ts` is caught by N1, so the plan's named mutant is covered.
- **Correction:** add a load counter in N1 for `src/ts/iris/irisLifecycleProposal`, or for `src/ts/iris/irisListProposal`, which is what pulls the Studio graph. Assert it is 0 after loading `irisclient` and `irisLifecycleTools`.
- **Follow-up class:** small test addition.

### G2-E4. EDITORIAL: settings copy calls a move to the trash a "delete" (ui-copy Q6 and Q3; R8 deferred this here)

- **What the strings say:**
  - `settingsShellInputIrisDeleteLimit`: "Deletes waiting at once".
  - `settingsShellInputIrisLimitsHint`: "...the most suggestions, deletes and new characters...".
  - The reworded `settingsShellInputIrisHigherLimitsHint` and `help.irisHigherLimits`: "1 waiting delete or new character".
- **What the action is:** the card, its note and the tool all say "Move {name} to the trash", and the app's established term for this action is "trash" (`editTrashConfirm`, `libraryUndoTrashed`).
- **Why it matters:** "delete" suggests the permanent delete, which stays manual (MC-13894). That blurs a loss distinction the copy rules protect.
- **Correction:** use the trash wording in these four strings, for example:
  - "Trash suggestions waiting at once";
  - "...suggestions, including moves to the trash and new characters...";
  - "1 waiting move to the trash or new character".
- This needs a translator pass for the 7 locales (MC-058). The keys and interpolations are unchanged.
- **Follow-up class:** copy correction in this PR. If the maintainer keeps "delete", note it as a known-limitation line.

### G2-E5. EDITORIAL: a misleading test comment, and two test names that say "guard" for rows that fail on base

- **The comment.** In `irisLifecycleProposal.test.ts` (T19, "coupling and key texts"), the comment says "The add path of a lorebook suggestion refuses the same entry with the same text". The next assertion is `expect(added.ok).toBe(true)`, which says that `parseListArgs` accepts the entry; the refusal comes from the shared `loreAddValues`. The comment states the opposite of what the code asserts. Reword it, for example: "the list parse accepts it; the refusal comes from the add path's own `loreAddValues`".
- **The two names.** These are named "guard", but they fail on base with assertion errors (Evidence, X5), so they are reproducers (tests rule: a guard may pass before and after):
  - "E5-T8 guard: with nothing on the page, the file's pending limits create no key" (`expected true to be false`);
  - "E5-T8 guard: prepareImport sets the pending limits the request names, and the tree's own are gone".
  - Their fixtures put the keys in the file, so they also kill the "drop the `delete database.<key>` lines" mutant that the plan had argued was equivalent. That is a gain, but the label should match.
- **Follow-up class:** wording only.

### G2-E6. EDITORIAL: two stale doc comments

- The module header of `irisLimits.ts` still names only `irisToolRounds`, `irisCardLimit` and `irisHigherLimits` as the keys it reads. The two new readers sit in that module.
- The `IRIS_FIELDS` comment in `settingsFields.ts` ("the rounds and card limit numbers and the higher-limits switch") now covers five fields.
- **Correction:** one-line edits.

### G2-E7. EDITORIAL: known-limitation lines the PR body owes

Carry these as one line each:
- R2: after Undo, the decided delete still says "Moved ... to the trash".
- R3: a stub shows no counts.
- R7: Apply in a read-only conversation silently does nothing.
- R8: no busy warning.
- MC-15451 (scope cut, UI-2 #2648): no create Undo.
- G1-r2 advisory, cross-page double apply: two pages that apply the same create before fast-forward give two characters and a parked merge. This predates E5 for list-add cards.

None of these is a finding against this diff. MC-15451 is a scope cut and is not cited as a criterion.

## Contract checks (brief items 1-9)

1. **Asset lifecycle: holds.**
   - `trashCharacterBySlot` refuses before `commit` in these cases: not in the list by identity, group, trashed, not in `visibleCharacterIds()`, or not the only holder.
   - Otherwise it calls `trashSlotsNow([slot], [], report)`, which stops work, stamps `trashTime`, calls `recordTrashOrigins`, repairs the order, marks for save, deselects and runs `logChanges('trash')`.
   - There is no permanent delete path in the diff.
   - `sweepParityGuard.test.ts` is unedited and passes.
   - Undo restore was executed (G2-E2).
   - A detached copy is refused (the T4 row `{...listed('C')}`).
2. **Dirty tracking: holds.**
   - Create runs `markBootWrite`, push, `checkCharOrder` (which pushes the id at the top-level end), `markCharacterForSave` and `logChange('new')`. This is the same sequence as `duplicateCharacter`, and T5 asserts the tracker synchronously.
   - Mutant E (drop the mark) is killed by T5.
   - The setters assign the root keys and call `requestSaveNow`. The store2 carry passes in `irisLimitsPersist`.
3. **Commit order: holds.**
   - `applyLifecycle` adds the `applying` key before the first await.
   - After the load, one synchronous block runs: `isLive()` and the `fp` check, the re-parse, then the op with `commit = decide(...)`. `decide` returns `writeIrisCardOutcome(...).ok`.
   - `createCharacterFrom` draws `chaId`, calls `commit`, and pushes only on true. `trashCharacterBySlot` works the same way.
   - Read-only (T18a/b), tap-await-tap (T18c) and concurrent taps (T18d) behave as designed.
   - So do a run going live during the load and an item replaced during the load (T16).
   - All F1 mutants are killed (Evidence, X2).
   - Mutant N moves the `applying` key after the await. It survives T18(d), because the second tap's `isLive()` fails once the first tap's outcome write changed the stored JSON. Safety does not depend on the key; the key only makes the second tap `ignored` earlier. No change is needed.
   - Crash states: see G2-E1.
4. **Persisted format: holds.**
   - Create targets are `{k:'new-character'}`, copied by `copyTarget` in both `irisCardsMember` and `decidedItem`, so no `id: undefined` (G1-r2 E4). T5 and T11 assert this, and so does the codec test.
   - `readTarget(value, tool)` pairs `k` with the tool; a mismatch reads `unknown` (mutant J killed).
   - The reader and Apply dispatch on `IRIS_LIFECYCLE_TOOLS` before `holderOf` and before the private refusal (mutant F killed).
   - `decidedItem` adds `parts.created` only for create on `applied`.
   - The `[Note]` names `nameOf(parts.created)`.
   - `LIFECYCLE_FP = factsFingerprint({})`.
   - On the pre-E5 base, both items read `unknown` and are carried byte-equal through a sibling outcome write; a decided create item is carried too (X4).
5. **Lore seed: holds.**
   - The pre-filter allows only `LORE_VALUE_ARGS` (mutant H killed).
   - Then one `parseListArgs('globalLore', {changes: seed.map(add)})` call, then `loreAddValues` per entry. `loreAddValues` is the add branch's block moved verbatim; the add branch now calls it.
   - Mutant I (drop the secondkey `parseKeyProblem`) is killed by T19.
   - Mutant I2 (skip `loreAddValues`) is killed by T19 and by the forged-card row.
   - An empty `lorebook` is no seed (G1-r2 E2).
   - G1 guards pass (`irisListProposal.test.ts` and `irisListPlan.test.ts`).
6. **I9: holds.** The hunks are additive:
   - `IRIS_FIELDS` with the `num` rule;
   - the `.bin` deletes and `irisLimitsLeftOut`;
   - `pageIrisLimits`, the destructure, and the stream and whole requests;
   - `ImportRequest`, the three `Pick`s, and the overlay delete-then-set;
   - the `StreamPrepareRequest` `Pick`.
   - The T8, T8b and T8c reproducers fail on base with assertion errors (X5).
7. **Limits: hold.**
   - Default 1, range 1-10, above 1 only with the toggle. Toggle off clamps the read and keeps the stored number (MC-14191, MC-14718).
   - Both limits are read once at run start in `runSendWith`.
   - Per tool, the sink counts stored pending plus this run's items, and each lifecycle card also counts toward `irisCardLimit` (mutant L killed; T6b).
   - Delete refusals at propose (`irisClient.test.ts`) and at read and Apply are: out of scope until granted, twin, trashed, group, hidden (mutant G killed). Private is allowed on both paths (MC-15450).
   - A character that is not open gives `not-open` with the Open chip, and a stub reads `not-resident` (mutant K killed).
8. **I7, I10 and MC-14640: hold.**
   - I7: N1 and T21 pass. The static `characters` mutants P and Q are killed. See G2-E3 for the parse-module gap.
   - I10: proposed and live text renders only as Svelte text in `IrisLifecycleCard.svelte`, and T17 runs in jsdom.
   - MC-14640: no provider or plugin check was added.
9. **Tests.**
   - **Coverage:** the rows are meaningful, and every mutant sampled here except N (argued above) and O (G2-E3) was killed.
   - **The coder-added `irisLifecycleCodec.test.ts`** is sound. It covers the D-1 shape on the new build, the store2 frames for pending and decided lifecycle items, and T2 as a whole-database encode guard (C, as the plan labels it).
   - **T15 argument: confirmed by execution.** I ran the plan's mutant ("cache lifecycle reads by item content like `live` results") using the module's own `cache` map, which `evictIrisCards` clears between tests. T15 then fails for the intended reason: expected "Move Renamed to the trash", received "Move Alice ...".
     - T15 fails when run alone on the unchanged code: it shows an empty render, because 20 fixed spins are fewer than a cold dynamic import of the parse module needs.
     - It passes in file order, which is how CI runs it. See non-blocking improvements.
   - **T11 seam: acceptable against the design.**
     - `hybridAppDataRun` uses a recording `createCharacterFrom` that keeps the `commit`-before-push contract.
     - The real library write and the real `[Note]` are exercised over the real `characters.ts` in `irisLifecycleApply` T5 and T11.
     - The store2 round trip is in the codec test and the `IrisTurnCards` seed.
     - Together these cover every clause of the T11 row.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- **Order-dependent card tests.** Replace the fixed 20-spin loops in the E5 `IrisTurnCards` rows, T15 in particular, with polling until the expected text appears or a timeout passes.
  - Benefit: T15 then passes when run alone, and the rows cannot flake on a slow, cold shard.
  - Cost: a small helper. The `show()` pattern it would replace is older than this PR.
- **T18(d) does not isolate the `applying` key** (mutant N survives). This is optional: a deferred `lifecycle.load` with a spy that counts loader calls would show that the second tap never reaches the load. Safety is already proven through `isLive` and the outcome write.

## Rebuttals from the previous round

Not applicable. This is the first Gate 2 round. The G1-r2 editorials are checked as follows:
- E1, E2, E4, E5 and E6: done in code.
- E3: not carried into R1 (G2-E1).
- E7: done (`seedText`; "Lorebook entry k").

## Evidence

All commands were run in this session. Windows 11, node via `node node_modules/vitest/vitest.mjs`, vitest 4.1.12, and the worktree's own `node_modules` (a real directory, not a junction).

**X1, targeted suites on the worktree: 21 files, 510 tests, all passed (exit 0).** The files were:
- in `src/ts/iris/tests`: `irisLifecycleApply.svelte`, `irisLifecycleProposal`, `irisCardApplyLoad`, `irisCardSink`, `irisLimits`, `irisListProposal`, `irisListPlan`, `irisCardLive`, `irisCardApply.svelte`;
- in `src/ts/process/mcp/tests`: `irisLifecycleNodeLoad`, `irisClient`, `toolCapability`;
- `irisLifecycleCodec`, `advertisedForAppData` and `hybridAppDataRun.svelte`;
- `IrisTurnCards.svelte` and `IrisLimitsSetting.svelte`;
- in `src/ts/drive/tests`: `binExportIrisLimits.svelte`, `binImportIrisLimits.svelte`, `rtbSettingsIrisLimits`;
- `irisLimitsPersist.svelte`.

The localeParity path I gave first did not match. A second run covered `src/lang/localeParity.test.ts` and `sweepParityGuard.test.ts`: 2 files, 15 tests, passed.

Further runs, all passed:
- The 4 NodeLoad suites, `irisCardLive`, `irisCardsCompat`, `conversations/tests` and `characters.trashUndo.svelte`: 14 files, 144 tests.
- `themePack` `escapeCensus`, `overlayVocabulary`, `stateAttributes`, plus `irisListPlan` and `irisListProposal`: 5 files, 209 tests.

**X2, mutants** were run one at a time in the scratch copy `g2o-scratch\wt` with `mut.ps1`, which restores each file in `finally`. Results:

| mutant | change | result |
|---|---|---|
| A (M-F1a) | create pushes before `commit` | KILLED: T5, T18a, T18c, T18d |
| B (M-F1d) | the create `commit` returns true without writing | KILLED: T5, T11, T18a, T18c |
| C (M-F1c) | trash ignores `commit` | KILLED: T18b, plus the false-commit row |
| E | drop `markCharacterForSave` on create | KILLED: T5 |
| D3 | lifecycle reads cached in the module `cache` | KILLED: T15 ("Move Renamed" expected, "Move Alice" received) |
| F | private reads as gone in `deletableHolderOf` | KILLED: T20 |
| G | `deletableSlot` drops the hidden check | KILLED: irisClient T4 |
| K | Apply ignores "not selected" | KILLED: T12, T16 |
| H | seed pre-filter allows `folder` | KILLED: T19 key-text row |
| I | `loreAddValues` drops the secondkey check | KILLED: T19 |
| I2 | create parse skips `loreAddValues` | KILLED: T19, plus the forged regex-and-selective card |
| J | `readTarget` accepts `new-character` for delete | KILLED: T14 |
| L | the sink ignores this run's own count | KILLED: T6, T10 and the default-limit row |
| N | `applying` key re-added after the await | SURVIVED: equivalent for safety; see contract item 3 |
| O | static import of `irisLifecycleProposal` in `irisLifecycleTools` | SURVIVED: G2-E3 |
| P | static import of `characters` in `irisLifecycleTools` | KILLED: N1 |
| Q | static import of `characters` in `irisCardApply` | KILLED: T21 |

An earlier variant (D) of the cache mutant used a `globalThis` map that is never evicted. It is discarded as contaminated: it failed several rows through cache entries carried over from one test to the next. D2 was the same mutant run on T15 alone; it is uninformative because T15 also fails alone on the unchanged code (X3).

**X3, order dependence.** `vitest run IrisTurnCards.svelte.test.ts -t 'T15 the delete facts'` was run on the unmutated worktree and in scratch. It failed both times with `expected '' to contain 'Move Alice to the trash'`. The same test passes in a whole-file run.

**X4, base snapshot.** I built `g2o-scratch\base` from the scratch copy: each of the 45 modified `src` files was overwritten by `git show 00b360957:<path>`, and the 8 added files were removed. In that tree, the scratch probe `probeD1base.test.ts` ran on base. Results:
- Shapes read `['unknown','unknown','pending','unknown']`.
- A sibling outcome write returned `{ok:true}`.
- The create and delete items, and a decided create item, came back byte-equal under `canonicalJson`.
- Verdict: PASSED.

**X5, base reproducers.** The changed test files were copied into the base tree. All 13 rows below fail there with assertion errors; none is an import or setup failure:
- E5-T8: the whole and streamed arms and the "guard" rows;
- E5-T8b, both rows;
- E5-T8c;
- E5-T13 and the T27 count row;
- the `toolCapability` rows (`'mutating'`/`'unknown'` instead of `'free'`).

Each of those files passes on the worktree (X1).

**X6, type check.** `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` with `NODE_OPTIONS=--max-old-space-size=8192` on the worktree gave: `COMPLETED 12414 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS`, exit 0. The warnings visible in the tail are tsconfig "would overwrite input file" warnings; the coder reported all 9 as pre-existing, which I did not recheck.

**X7, Undo probe.** `probeUndo.svelte.test.ts`, run in the scratch copy, PASSED (see G2-E2).

**Source read (Read and Grep, no LSP):**
- the diffs of all 53 files;
- `irisCardApply.ts` (whole tail);
- `irisCardLive.ts` 34-133 and the new functions;
- `irisLifecycleTools.ts` and `irisLifecycleProposal.ts` (whole);
- `characters.ts` 1-135 and 1680-1800;
- `globalApi.svelte.ts` `checkCharOrder`;
- `appDataAdmit.ts` `listable`;
- `appDataRedact.ts` `buildRedactor`;
- `libraryUndo.ts` `postTrashUndo` and `trashUndoAction`;
- `bootWindow.ts` `markBootWrite`;
- `irisclient.ts` 200-320;
- `utilityConversation.svelte.ts` 2185-2215;
- `IrisTurnCards.svelte` (whole);
- `irisCards.ts` 50-170.

**Records read:**
- PLAN.md rev 2;
- `gate/g1-r2.md`;
- `Agents/mc/irise5.md` (MC-15450 product ruling, MC-15451 scope cut);
- Maintainer-Context MC-13894, MC-13895, MC-14191, MC-14640, MC-14711 and MC-14718.

Not done: the full suite, which is PR CI's job, and device checks.

## Artifacts (all outside the repository)

- This report: `C:\Users\yor42\AppData\Local\Temp\risu-irise5\g2-opus.md`.
- Scratch tree `C:\Users\yor42\AppData\Local\Temp\risu-irise5\g2o-scratch\wt`: a copy of `src`, `docs/design`, `theme-packs`, `patches` and the root configs, with a `node_modules` junction to the worktree's. It also holds the probe `src\ts\iris\tests\probeUndo.svelte.test.ts`.
- Scratch tree `...\g2o-scratch\base`: the base snapshot, with the probe `src\ts\process\utility\conversations\tests\probeD1base.test.ts`. The changed test files copied into it are listed in X5.
- `...\g2o-scratch\mut.ps1`: the mutant runner.
- Logs in `...\g2o-scratch`: `mut-*.txt`, `run1-4.txt`, `base-run.txt`, `probe1.txt`, `t15alone*.txt`, `check.txt`, `now.diff`.
- Junctions to remove when the scratch trees are deleted: `g2o-scratch\wt\node_modules` and `g2o-scratch\base\node_modules`. Remove the junction itself, never its target recursively.
