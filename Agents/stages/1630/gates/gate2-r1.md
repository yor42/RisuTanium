[REJECT]

# #1630 (T6 of #1619) Gate 2 round 1, opus-reviewer

## Summary

- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1630-t6`, HEAD 597f4c670 (= base origin/main), change = uncommitted diff (18 modified files) plus untracked `deferredPrevious.ts`, `afterFirstFrame.ts`, 3 new test files, `Agents/mc/1619-t6.md`, `Agents/stages/1630/`. Locale files for the 7 non-English languages are present in this snapshot (they were absent during part of mut-1).
- The mechanism matches plan v3 and the critical contracts hold by source trace: every store2 commit path is behind the loop-top `ensure` and the forcing facade; the failure path writes nothing; residency answers fail-safe; the hint path reproduces today's `assemble-failed` mapping. The 60 tests pass (the world file only once the host was unloaded, see Evidence E1).
- One SUBSTANTIVE finding, user-facing copy: the new notice tells the person to "Reload the app to see the recovery options", but the screen that reload leads to (`assemble-failed`, through the hint) is a terminal screen whose one button is Reload. There are no recovery options. The false premise is also in MC-9911's ruling text. The fix is small: the English string, the 7 locales, and a note to the maintainer. It is not plan-level.
- EDITORIAL items: a stray whitespace edit in an unrelated `en.ts` string; a quoted key in `ko.ts`; the A0 build guard does not scan the new mark sites; T5 and T4 are weaker than the plan text; there is no test for the hint clear after a good eager boot.

## Findings

### F1 (SUBSTANTIVE, fix-in-this-PR, plan-level: no; PLAN S7 is a draft the session words under ui-copy)

`savingStoppedStoredUnreadableMessage` (`src/lang/en.ts:5046`, and the same promise in all 7 locales) ends with "Reload the app to see the recovery options." Traced:
- After a late failure the hint holds the manifest key (`deferredPrevious.ts:141-145`).
- The next boot computes eagerly and calls `stop('assemble-failed', ...)` (`bootDispatch.ts:360-368`).
- `stop` calls `ui.blocked` (`bootDispatch.ts:251-254`), and in production that is `terminal(blockedScreen(blocked))` (`ui/productionBootUi.ts:81-84`).
- `blockedScreen` builds `terminal(...)` (`ui/bootText.ts:510-514`), and `terminal` has exactly one button, `reloadButton()` (`ui/bootText.ts:420-423`). For `assemble-failed` (`kind: 'read'`, `bootText.ts:474`) the screen says "RisuTanium could not read your saved data." and "Nothing was changed." (`en.ts:6698-6699`).

No recovery path is offered. A person following the notice reloads, loses the window's edits as the notice says, and reaches a dead end that the notice described as recovery. That fails the ui-copy rule "Recoverable errors should state the problem and actionable remedy" (`.claude/skills/ui-copy/SKILL.md`, Risk proportionality); here the remedy is false.

The same premise is in MC-9911 ("so the existing `assemble-failed` screen and its recovery options appear", `Agents/mc/1619-t6.md`). That premise was likely carried into the maintainer's question. INFERENCE: it does not change the flag decision, since the flag still turns a repeated late failure into a clear refusal before Home. The maintainer should still be told the premise was wrong.

Fix:
- Reword the last sentence to say what reload actually does, for example that the app will show that the saved data cannot be opened. Do not promise options.
- The translator updates the 7 locales.
- Add a correcting note (not an edit to the ruling) to the session's MC record.
- If the maintainer wants actual recovery options on that screen, that is new scope.

### F2 (EDITORIAL, known-limitation or trivial fix)

`en.ts` `savingStoppedInvalidDataMessage` has a stray, unrelated edit: `${what ? \`` became `${what ?\`` (diff hunk at `en.ts:5047-5048`). It is semantically identical (the space is inside the expression, not the string), but it is noise in an unrelated maintainer string. Revert it.

### F3 (EDITORIAL)

`ko.ts` adds `"savingStoppedStoredUnreadableMessage":` quoted, while its neighbours (`ko.ts:4896-4897`) are unquoted. `cn`, `de` and `zh-Hant` quote all their neighbours, so the quoting is right there. Style only. Korean wording is the maintainer's; no wording change is proposed.

### F4 (EDITORIAL, known-limitation; optional small test fix)

The A0 guard `src/ts/bootMarks.build.test.ts` scans only `markSites = [main.ts, bootstrap.ts, database.svelte.ts, store2/bootDispatch.ts]`. So:
- The new labels (`store2-previousOfTree-start`, `-by-frame`, `-by-loop`, `-by-demand`, `home-library-mount`) are not covered.
- `store2-previousOfTree-end` moved out of `bootDispatch.ts` into `deferredPrevious.ts`, so it also dropped out of A0.

PLAN T13 ("A0 rerun: no new label") is therefore vacuous for T6's labels.

Separately, `markReason` (`deferredPrevious.ts:101-116`) uses `if (!MEASURE) return` followed by `bootMark(...)` in a switch. That is not the literal `if (MEASURE) bootMark('...')` form that `bootMarks.ts` prescribes. My fixture build shows that Vite 8.3.5 folds this form, so no label leaks (E3, executed in a fixture, not the app bundle).

Recommended:
- Add `src/ts/storage/store2/deferredPrevious.ts` and `src/lib/UI/Home/HomeShell.svelte` to `markSites`; its regex already matches both files' call forms.
- Optionally write `markReason` as three literal guarded calls.

### F5 (EDITORIAL, known-limitation)

Test-strength notes. None of these is a defect in the code under test.
- **T5** stubs `document.visibilityState` but installs no never-firing rAF, contrary to PLAN T5. The world never runs `bootstrap.loadData`, so `scheduleAfterFirstFrame` is not in play in T2 or T5 either way, and T5 is essentially T2 plus `requestSaveNow`. The hidden-page property it guards (the loop builds without any frame trigger) is real. The test name "frames never run" is accurate only in that sense.
- **T4** (declared deviation 2) does not load a module stub through the module loader. Its `moduleEntryOf('absent#0')` comparison is null against null, which a provisional encoding would also give. The module half of A-T6-window is therefore covered only by the shared `acknowledgedOrNull()` mechanism that the character half exercises (REASONING).
- **No test kills "the hint is not cleared after a good eager boot"** (`bootDispatch.ts:370-374` removed). T7's second boot fails its compute, and the other-tree case covers only the `flagged !== manifestKey` branch (REASONING, from reading every hint assertion in the 3 test files). The consequence would be perf-only and self-healing: the next committed save changes the manifest key, and the stale branch then clears the hint.

### F6 (EDITORIAL, observation for R10)

The world tests' 5 s bounds and the 40 s file timeout failed under heavy host load: 3 of 3 failed in run 1, where vitest reported transform 2064 s for the 4-file run. The file passed 3/3 alone in 9.3 s right after. These are environmental timeouts, not a defect. They support R10's warning: a loaded CI shard could flake. The implementer kept 5 s without measurement on CI.

## Checks against the brief (all PASS unless stated)

- **Facade coverage.** `SaveEncoder` has 20 members, none optional (`saveEncoder.ts:143-252`). The facade's object literal implements all 20 (`deferredPrevious.ts:187-214`):
  - Forcing (16): plan, adoptIfCurrent, fastForward, fastForwarded (getter), pendingKey (getter), carriesModules, manifestKey (getter), acknowledged, hasStubs, the four verdict members, stubsNeedFullPass, unheldChaIds, netScan.
  - Exempt (4): pruneShadows, shadowStats, chunkMemoStats, workspaceMemoStats. They answer zeros or no-op until `inner` exists.
  - T10's `Record<keyof SaveEncoder, ...>` makes a new member a type error. `force()` builds once over `deferred.get('demand')`, and a failed build rethrows `PreviousUnavailableError` on every forcing access.
- **Commit paths behind the loop-top ensure.** The only content commit is `committer.commit`/`saveMine` in `attemptRun` (`saveLoop.ts:2029`). It is reached only from `pass` (`:2216`), which is called only inside `loop()` (`:2822,2834`) and `netSlot` (`:2746,2748`, itself called only from `loop()` at `:2845,2848`). Each `while` iteration first runs `context.deferredPrevious?.ensure('loop')` (`:2770-2772`), before `port.sweep()` and the `stopped` branch. Other `encoder.` consumers outside the loop (`fastForward/index.ts:220-392`, residency) go through the forcing facade. Full-tree commits outside the loop are unchanged, as planned. A git grep of `context.encoder|active.encoder|{ encoder }` in non-test source found only `bootDispatch.ts:413`, `fastForward/index.ts:215`, `residency.ts:105` and `saveLoop.ts:721` (COMPLETE for that pattern).
- **Failure path.** `stopForUnreadable` (`saveLoop.ts:1775-1783`):
  - is guarded by `stopped`, and calls `clearPeerWaiting()`, `setStopped('stored-unreadable')` and the notice once;
  - leaves `markerPending` false, because no pass ran, so the stopped branch writes nothing;
  - is followed in T6 by no write calls, `isSaveClean()` false and `hasUnsavedSaveMarks()` true.
- **Residency (MC-9912).** The failed-build answers are:
  - `readCharacter`: `{status:'error', error}` with no kind (`residency.ts:154-158`);
  - `readModule`: `reason:'unreadable'` (`:213-217`);
  - `verdict`: `'unknown'` (`:306-315`);
  - `stubFor`, `entryOf`, `moduleEntryOf`: null;
  - `hydrate` and `hydrateModule`: no-ops;
  - `storedPrintOf`: already catches.

  No path answers `damaged` from the failure. `readCharacter` forces synchronously before its first await, so no interleave splits the check from `entryOf`.
- **Hint path.**
  - A flagged key equal to the tree's key gives an eager `deferred.get` at the old position. A `CodecAssembleError` cause gives `stop('assemble-failed', cause.message)`, and any other cause is rethrown, which is today's mapping for `previousOfTree` throws.
  - A good eager build clears the hint; a stale key is cleared (`bootDispatch.ts:357-381`).
  - The localStorage hint try/catches every access (`deferredPrevious.ts:51-75`), and a throwing `hint.set` cannot replace the outcome (`:141-146`).
- **Trigger placement.** The trigger sits right after `loadedStore.set(true)` (`bootstrap.ts:460-466`). `saveDb()` keeps its position (`:481`). `scheduleAfterFirstFrame` runs rAF, then rAF, then `setTimeout(0)`, and schedules nothing when hidden or without rAF (`afterFirstFrame.ts:14-26`). The loop's top `ensure` is the hidden-page fallback.
- **MEASURE.** Literal `if (MEASURE) bootMark(...)` at `deferredPrevious.ts:129,133`, `bootstrap.ts:464` and `HomeShell.svelte` `mountLibrary`. `markReason` is the exception (see F4; it folds in the fixture).
- **MC-9842.** Untouched: no repair code is in the diff.
- **Project rules.**
  - No lazy `any`/`unknown`. `failure: unknown` holds a caught value and is passed to `Error({cause})`.
  - The comments state invariants, with no repository line numbers.
  - Every changed and new file is CRLF-only (counted: LF=0 in all 16 checked).
- **Retention (R3, INFERENCE).** `deferred` is built inline in `openStored`, not in a helper as S3 suggested. No closure in `openStored` references `read`, so the context getter capturing `deferred` does not pin `read`. `deferred` drops `tree` in `finally`.

## Evidence

- **E1.** `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run <the 4 files>` from the worktree took 1154 s under host load (other sessions' node processes). Result: 3 files and 57 tests passed. The world file failed 3/3: T2 and T5 hit the 40 s test timeout, T6 timed out at its 5 s wait, and there were 2 teardown errors. Log: `...\1630\g2scratch\run1.txt`.
- **E2.** The world file rerun alone, `node ...vitest.mjs run src/ts/storage/tests/globalApi.saveStore2.deferredPrevious.svelte.test.ts`, passed 3/3 in 9.30 s, exit 0. Log: `...\g2scratch\run2.txt`. Combined, all 60 tests pass on this snapshot (execution).
- **E3.** Fixture build, executed: Vite 8.3.5 `build()` in lib mode, `minify: true`, production, with `VITE_RISU_MEASURE` unset, over `measure.ts` (the same `MEASURE` expression as `measureFlag.ts`) and a `main.ts` that has both the `markReason` early-return form and a literal form. The output contained neither the `LEAKCHECK` nor the `LITERALCHECK` labels. Files: `...\g2scratch\fold\{src\measure.ts, src\main.ts, build.mjs, out\bundle.mjs}`. This is a fixture, not the app bundle.
- **E4.** `pnpm check` (NODE_OPTIONS 8 GB) in the worktree: `COMPLETED 11038 FILES 0 ERRORS 6 WARNINGS 4 FILES_WITH_PROBLEMS`, exit 0. The warnings are the pre-existing tsconfig "would overwrite input file" warnings and harness `state_referenced_locally` warnings. Log: `...\g2scratch\check.txt`.
- **E5.** The source traces cited in the findings and checks were read directly in the worktree (REASONING, not execution). I ran no mutants of my own. mut-1's 17/17 kills are accepted as input, not re-executed. My F5 hint-clear gap is REASONING.

## Open items

- pnpm check: done, 0 errors (E4).
- R1/R3/R10 and A-T6-device remain on lane B's device row, as planned.

## Artifacts (outside the repository)

`C:\Users\yor42\AppData\Local\Temp\risu-b715\1630\g2scratch\`: `run1.txt`, `run2.txt`, `check.txt`, `fold\` (fixture sources, build script, `out\`). No repository writes and no git or index operations.
