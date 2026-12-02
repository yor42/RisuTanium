STATUS: MEASURED; PROPOSAL: NO CAP (keep 100), T-a6 becomes a mutant-backed heap-bound guard; fallback (ii) count 50 if Gate 1 wants the ceiling halved

## Summary
- Measured, not estimated, on base `1f184a026` (worktree clean before and after), through the real `commitStep`, `applyReplayMove` and `deriveRestoreWrites` of `historyModel.ts`.
- On the real copy path, strings are shared: one step keeps two copies of the list structure, and every item text points at the same V8 string. A 100-item, 2000-char template at today's caps (100 steps) keeps **2.55 MiB** (ASCII) and **3.11 MiB** (Hangul), the template included.
- Ceiling: no sharing at all (each step's two copies hold fresh strings) keeps **40.2 MiB** (ASCII) and **80.2 MiB** (Hangul) per owner. The Studio path never produces this. Only a whole-list reload between every pair of edits does (a preset switch round trip, an import or a restore, each a `structuredClone`).
- A JSON byte budget, option (i), overcounts shared strings 16x (ASCII) to 37x (Hangul). An 8 MiB budget would keep only 6 Hangul steps while their real cost is under 1 MiB. Option (i) is rejected.
- Spec error: done plus undone can never exceed 100 for one owner. 4.8's "100 + 100 steps" is wrong (see Spec errors).

## Method
- Scratch only: `retention.measure.test.ts` and `vitest.measure.config.mjs` (root set to the worktree, `cacheDir` in scratch, `environment: node`, forks pool). Run from the worktree as `node node_modules/vitest/vitest.mjs run --config <scratch config>`, exit 0, 72 s. Raw rows are in `retention-results.json`.
- Garbage collection: `v8.setFlagsFromString('--expose-gc')` and `vm.runInNewContext('gc')`, 4 gc passes, then `process.memoryUsage().heapUsed`. Each repetition runs in its own frame and is released before the next. The first run had a stale-register bug that kept an earlier repetition alive; the fixed run reports the median of 3 (spread within 0.1 MiB, one row 0.97 MiB).
- Template: 100 plain JSON items, cycling plain (`type2`, `text`, `role`, `name`), persona (`innerFormat`, `role2`) and authornote (`innerFormat`, `defaultText`). Each holds a distinct 2000-char text, flat (built by `join`), ASCII or Hangul. Synthetic only.
- One step:
  - The reader copy `before = cloneList(live)`. `cloneList` is stage a's `cloneValue` rule from spec 5: index by index, strings and finite numbers kept, everything else through the real `toPlainJson`.
  - The builder result `next`, then `after = cloneList(next)` (as `buildFieldEdit`) and the `sameJsonValue` unchanged check.
  - One `set` op `{had:true,value}` on both sides, `deriveRestoreWrites`, then `commitStep` with `coalesceKey: null` and `at += 2000`.
  - The adapter write `live = cloneList(after)`.
- Scenarios:
  - typing-shared: each step replaces one item's text with a fresh string, as a textarea value.
  - move-shared: each step moves one item.
  - worst-unshared: `before` and `after` are JSON round-trip copies, so every string is fresh.
- Each run makes 200 commits, then undoes until done is empty (the undone stack fills).
- **Substitutions:**
  - Path: `presetMainPrompt` stands in for `presetPromptTemplate`, which does not exist on base. `commitStep` does not check value kinds.
  - Undo: a hand-built `StepPlan` with `ops: top.ops` by reference and restore writes swapped, fed to the real `applyReplayMove`. The real `planReplay` would refuse here, because base `valuesEqual` compares objects with `===` (`fieldAccess.ts:126-134`).
  - Not covered: the service layer (`ownerHistory.svelte.ts`), Svelte proxies, the keep-store copy and the UI. `OwnerSlot.record` is `$state.raw` (`ownerHistory.svelte.ts:423`), so the record itself is not proxied. A session slot's `acked` stays the empty record (`:803-806`).
- Caps: a count cap was simulated by trimming both stacks from the bottom after each commit and move (option ii). A budget was simulated as JSON bytes per step (`utf8Length(JSON.stringify(step.ops))`, cached per step id), dropping the oldest steps (option i).
- Environment: Node v24.19.0 (V8 13.6, no pointer compression; Android WebView compresses pointers, so structure copies cost less there), Windows 11, i9-13900KF, 64 GB.

## Numbers (retained heap after gc, MiB, minus the empty-heap baseline; the template alone is 0.20 ASCII / 0.39 Hangul)
| cap | steps kept (after 200 commits / after undo-all) | typing-shared A / H | move-shared A / H | worst-unshared A / H | counted JSON A / H |
|---|---|---|---|---|---|
| today 100/100 | 100/0, then 0/100 | 2.55 / 3.11 | 2.15 / 2.34 | 40.20 / 80.19 | 40.45 / 115.95 |
| count 50 | 50/0, then 0/50 | 1.47 / 1.95 | 1.18 / 1.37 | 20.21 / 40.11 | 20.23 / 57.97 |
| count 30 | 30 | 1.05 / 1.48 | 0.80 / 0.99 | 12.21 / 24.35 | 12.14 / 34.78 |
| count 20 | 20 | 0.83 / 1.25 | 0.60 / 0.79 | 8.21 / 16.37 | 8.09 / 23.19 |
| JSON 4 MiB | A 9, H 3 | 0.60 / 0.86 | 0.39 / 0.46 | 3.81 / 2.80 | 3.64 / 3.48 |
| JSON 8 MiB | A 19, H 6 | 0.81 / 0.93 | 0.58 / 0.52 | 7.81 / 5.20 | 7.69 / 6.96 |

- One step's JSON byte count: **414.2 KiB** (ASCII) and **1187.3 KiB** (Hangul: 2000 chars are 6000 UTF-8 bytes, two copies of 100 items).
- Per step on the real path: about 24 KiB (ASCII) or 28 KiB (Hangul). Unshared: about 400 or 800 KiB (Hangul is two-byte in V8).
- Model-level time per commit (reader copy, builder, `after` copy, `sameJsonValue`, commit, adapter copy): 2.4 to 3.5 ms shared, 3.3 to 4.9 ms unshared, on the i9 only. This is not T-a6's end-to-end keystroke; that still needs the service, Svelte and the save pass.
- Page level (E10; per owner times the presets edited in one page session, 5 assumed):
  - Real path: at most 13 to 16 MiB.
  - Unshared ceiling: 200 MiB (ASCII) or 400 MiB (Hangul). This needs about 100 whole-list reloads interleaved with edits in each of 5 presets.

## Proposal: no cap
Reasons:
- On the Studio path every copy shares strings: `toPlainJson` returns strings as they are (`normalize.ts:44-46`), and the reader and writer use `cloneValue` (`presetTarget.ts:167, 509, 526`).
- 3 MiB per owner for an extreme template is small on a Note 9 class WebView. Spec 2 expects templates of tens of items.
- A count cap would cut undo depth for every preset owner, all of the preset form's paths and its regex list included. That is a product cost for a ceiling that only pathological use reaches.
- A byte budget would cost more for less:
  - It counts bytes it cannot tell are shared, so it starves heavy templates (6 Hangul steps at 8 MiB).
  - It needs a per-step cost, computed once in `ownerHistory.svelte.ts` at plan time (the bytes of each `set` op, built during the `cloneValue` walk, not recomputed over the stack) and stored on the step or in a side map keyed by id.
  - It must re-check at the coalesced merge, which skips `capped` (`historyModel.ts:3563-3571`), and in both `applyReplayMove` branches. That touches `StepCommit`, `commitStep`, `applyReplayMove` and the service, all history-core.
- The replay invariant is unaffected: nothing changes in the history core.

What the decision rests on is that strings are shared. T-a6 pins it.
- **T-a6 (CG on memory, mutant-backed; DESIGNED, NOT DEMONSTRATED).**
  - Use the real service with an inactive preset slot built by `presetFromWorkingSettings` that holds the 100-item, 2000-char ASCII template, assigned after load.
  - Make 100 `editField(owner, 'presetPromptTemplate', list, { coalesceKey: null })` calls. Each replaces one item's text with a fresh `join`-built string, with `clock.tick(COALESCE_MS + 1)` between calls. Then make 100 `undo` calls.
  - Assert every edit and undo landed (the stored list deep-equals the expected list), and that `view(owner).done.length + undone.length <= 100`.
  - Assert the retained heap after gc (same gc recipe) minus the baseline is at most **12 MiB**. The measured real path is 2.55; the unshared path is 40.2, which fails.
  - On the pre-stage base the edit is refused (unknown path), so the landed assertion fails at setup. That does not count as an RR, which is why T-a6 is a CG.
  - The PR records the stage's own measured value, the keystroke timing and the page bound for 5 presets.
  - Check that the CI vitest pool lets `v8.setFlagsFromString('--expose-gc')` take effect (forks did here).
- **M-a7 (redefined): `cloneValue` copies each non-scalar element by `JSON.parse(JSON.stringify(element))`.** Values stay equal, but strings are no longer shared. T-a6 must fail on the heap bound (about 40 MiB against 12). Every value test still passes, which is the point of this mutant.
- Files changed for retention: none. MAX_DONE and MAX_UNDONE stay 100 (`historyModel.ts:49-50`). The group kind and stored kinds are untouched.

**Fallback (if Gate 1 wants the ceiling bounded): option (ii), count 50 for the `preset` session kind.**
- Ceiling 20/40 MiB per owner; real path 1.5/2.0 MiB.
- Changes are in `historyModel.ts` only:
  - A `stepCapFor(ownerKey)` returns 50 when `parseOwnerKey(ownerKey)?.kind === 'preset'`, else `MAX_DONE`/`MAX_UNDONE`.
  - It is used in `commitStep` (the `done` cap) and in both `applyReplayMove` stack caps, from `record.ownerKey`.
  - A coalesced merge keeps the count, so it needs no check. Dropping stays bottom-only through `capped`.
- T-a6 then becomes an RR: with 51 template steps, the oldest leaves, done is 50, and 50 undos all land.
- M-a7 then becomes: `stepCapFor` ignores the kind. T-a6 fails at done = 51.
- A group owner keeps 100 (CG).

## Spec errors against `1f184a026`
- 4.8 (spec line 167) says "100 + 100 steps would be tens of MB".
  - `commitStep` empties `undone` on every commit and merge (`historyModel.ts:3568, 3593`), and `applyReplayMove` moves one step between the stacks (`:3679-3696`). So done plus undone is at most 100 for an in-memory owner; this was measured as 100/0, then 0/100.
  - The arithmetic also ignores string sharing. "Tens of MB" holds only for the unshared ceiling.
- 4.8 option (i) "checked at commit and at a coalesced merge" is right, but incomplete: `applyReplayMove`'s two `capped` calls (`:3685, 3693`) would also need the budget.
- P3: the preset owner's 100 steps are shared with its regex list and every other preset path (one sequence per owner, `sessionKinds.ts:20-258`).
- The section 1 anchors (`historyModel.ts:48-50, 3474-3476, 3548-3599`) still hold on this base.

## Artifacts (scratch, outside every repository)
`retention.measure.test.ts`, `vitest.measure.config.mjs`, `retention-results.json`, `run1.log` to `run3.log` (run1: generator collision; run2: stale-register bug; run3: valid), `vitecache/`. No repository writes.
