[EDITORIAL]

# Gate 1, #707 stage a, round 1: retention decision (P3, spec 4.8)

## Summary
- The verdict is [EDITORIAL]. The brief offered [ACCEPT] as a token, but this role's doctrine uses [APPROVE], [EDITORIAL] and [REJECT]. Every finding is EDITORIAL, so the proposal's decision is accepted as it stands: **no cap; MAX_DONE and MAX_UNDONE stay 100 for the preset kind.** Do not use option (i) or option (ii). No history-core file changes for retention.
- The Studio path shares strings from end to end, and the proposal is right about that. I checked it on base `1f184a026` with an end-to-end probe through the real service, the real preset adapter, the real patched-Svelte `$state` DB, the real `saveCurrentPreset`, `changeToPreset` and `syncActivePresetSlot`. The probe kept a 100 x 2000-char whole-list path for 100 edits and 100 undos and retained 0.5 to 0.9 MiB. The same run with `cloneValue` mocked to a JSON round trip retained 39.3 MiB.
- One claim in the proposal is wrong, and correcting it strengthens the no-cap case. A preset switch round trip does **not** produce fresh strings. `structuredClone` throws on a Svelte proxy, and `safeStructuredClone` then falls back to rfdc, which keeps the strings. The one whole-list `structuredClone` that runs on every ordinary save pass is the slot sync of the active preset. It writes fresh strings into the **active slot**, which Studio history never reads for the active preset.
- The coder must extend T-a6 to cover the active preset with the real slot sync. Its exact definition and M-a7's are in "Required tests".

## Findings

1. **EDITORIAL. The proposal mis-states where fresh lists come from. Fix it in the PR record and the spec. (Follow-up class: fix-in-this-PR, wording only.)**
   - RETENTION.md lines 6 and 46 say "a preset switch round trip, an import or a restore, each a `structuredClone`".
   - `normalizePromptTemplate` calls `safeStructuredClone` (`database.svelte.ts:3054`). `safeStructuredClone` is `structuredClone` with an rfdc fallback on throw (`polyfill.ts:15-21`).
   - On a switch, both inputs are `$state` proxies:
     - `saveCurrentPreset`, then `savedPresetFor(db, ...)`, then `presetFromWorkingSettings` gives `normalizePromptTemplate(db.promptTemplate)` (`database.svelte.ts:2374, 2583, 2616`).
     - `setPreset` gives `normalizePromptTemplate(newPres.promptTemplate)`, where `newPres = pres[id]` (`database.svelte.ts:2636, 2669`).
   - On a Proxy, `structuredClone` throws `DataCloneError` (command result below). rfdc then copies the structure and keeps every string. Probe row `active+switch` (two `changeToPreset` calls between every pair of edits): **0.91 MiB**, against 0.49 MiB with no switch. This is V8's serializer, and the Chromium WebView uses the same one, but that part is reasoning: I did not run it on a device.
   - The save pass does produce fresh strings:
     - `syncActivePresetSlot` reads the working record as plain JSON (`presetSlotSync.svelte.ts:213`, `readRecord` uses `toPlainJson`, `:115-128`).
     - It builds through `savedPresetFor` (`:227`). There `normalizePromptTemplate` gets a plain, non-proxy array, so `structuredClone` succeeds and copies every string.
     - It writes that copy into the active slot (`:268-272`).
     - It never assigns `db.promptTemplate`, and an active preset's reader and writer use `db` (`presetTarget.ts:122-123, 154-167, 504-509`; spec section 2). So history never retains it. Probe row `active+sync`, the real `syncActivePresetSlot` after every edit (it asserts a write on each pass): **0.66 MiB**.
   - Fresh strings can therefore reach a preset owner's history only through a list that replaces the live list from outside:
     - a #148 keep restore, an import over the id, or an `.rtb` restore (decoded from bytes);
     - `changeToPreset(_, false)` making a slot the live copy right after a sync. Its callers are the delete flows (`botpreset.svelte:103`, `presetListActions.ts:113`) and `.rtb` restore (`rtbSettingsRestore.ts:121`).
   - Each such event adds at most one unshared list to the history. The 40/80 MiB per-owner ceiling therefore needs about 100 of those events, each interleaved with an edit, for one owner. This is rarer than the proposal says, and the decision does not change.
   - A side observation, not a history issue: `$state.snapshot` deep-copies strings, because primitives go through `structuredClone` (`node_modules/svelte/src/internal/shared/clone.js:130-131`, svelte 5.57.3). So `armPresetSlotEcho($state.snapshot(db.botPresets))` (`presetSlotSync.svelte.ts:298`) holds one extra copy of every preset's strings. That copy is replaced on each writing pass, so it does not accumulate. It also means a `$state.snapshot` anywhere on the template read or write path would break sharing. That is what M-a18 does, and T-a6 below would catch it.

2. **EDITORIAL. The proposed T-a6 covers only an inactive slot. It must also pin the active path under the real save pass. (fix-in-this-PR.)**
   - The decision rests on `db.promptTemplate` never being re-assigned from the fresh slot-sync copy, and on the active reader never reading the slot.
   - The proposed T-a6 (RETENTION.md lines 61-67) builds only an inactive slot.
   - The extra case costs little, and on base it already passes through the real `syncActivePresetSlot` (probe row `active+sync`).
   - The exact definition is below.

3. **EDITORIAL. T-a6's assertions and harness need tightening. (fix-in-this-PR.)**
   - (a) `done + undone <= 100` is true by construction (finding 5), so it tests nothing. Assert exact counts instead. That also shows the measured heap belongs to the full 100-step depth.
   - (b) The spec's T-a6 and the designer's own measurement use 200 commits. The proposal's T-a6 uses 100, which never exercises the drop of the oldest steps. Use 200, so dropped steps are proven released and not kept by the restore point, the label or the view.
   - (c) The designer hit a stale-register retention bug (RETENTION.md line 12). The measured span must sit in its own function frame, with the holder nulled before the second heap read, as in `retention.measure.test.ts:211-219`.
   - (d) Run one warm-up pass first (a few edits and undos on another preset owner, then dropped), so JIT code and feedback allocation do not count. My probe's first repetition read up to 1.02 MiB against a median of 0.56 MiB.
   - (e) A missing `gc` must fail, never skip. `vm.runInNewContext('gc')` throws a `ReferenceError` when the flag did not take, which fails the file loudly. Do not wrap it in `skipIf`.
   - CI viability:
     - CI runs `vitest run --shard=N/3` on Node 24 (`ci.yml:87, 96`). Vitest 4.1.12 is installed, and its default pool is forks; the repository config sets no pool (`vitest.config.ts:38-47`).
     - The `setFlagsFromString` plus `runInNewContext('gc')` recipe already runs in CI in several files (`dbWriteHook.gc.svelte.test.ts:11-12`, `storeImportRetention.svelte.test.ts:28-29`).
     - Those CI tests assert reachability with `WeakRef`. The existing heap-number bounds (`ownerHistory.journalMemory.svelte.test.ts:116`) are opt-in through `RISU_MEASURE_JOURNAL`. A CI-run heap-number bound is therefore new here.
     - A `WeakRef` cannot hold a primitive string, so a heap bound is the only general way to pin string sharing.
     - The bound is 12 MiB. The real path measures about 0.5 to 3 MiB; the M-a7 mutant measures about 39 to 40 MiB. That margin is wide enough to run in CI, not opt-in.
     - Estimated cost: well under 5 s (probe: 0.5 to 2.8 ms per edit; model-level 2.4 to 4.9 ms per commit).

4. **EDITORIAL. Amend the spec text in the stage a PR. (fix-in-this-PR; `docs/design/**` is CI-covered.)**
   - 4.8's "100 + 100 steps would be tens of MB" is wrong on two counts:
     - Done plus undone is at most 100 per owner (finding 5).
     - Steps share strings, so the real per-owner figure is about 2.5 to 3.1 MiB. "Tens of MB" applies only to the unshared ceiling.
   - 4.8 should record the decision (no cap) and the measured numbers.
   - The spec T-a6 row's "DX; becomes RR if stage a adds the cap" becomes: "CG on memory, mutant-backed by M-a7 (below)".
   - The mutant list's M-a7 ("the retention cap is ignored") becomes the definition below.
   - Premise P3 (section 11) becomes MEASURED, citing the stage's own number.
   - The page-bound sentence should read as finding 6.

5. **EDITORIAL. The spec-error claims check out (confirmation, no action beyond finding 4).**
   - `commitStep` sets `undone: []` on both the merge branch (`historyModel.ts:3568`) and the new-step branch (`:3593`).
   - `applyReplayMove` moves exactly one step between the stacks (`:3633, 3679-3696`), or drops it (`:3671-3677`).
   - A session owner never loads a record (`ownerHistory.svelte.ts:802-810`).
   - So done plus undone is at most 100 for a preset owner. The designer measured 100/0 and then 0/100, and my probe saw 0/100 after the undos.
   - The extra claims are also right:
     - Option (i) would also need the two `capped` calls in `applyReplayMove` (`:3685, 3693`), or a combined-stack budget.
     - The owner's 100 steps are one sequence across all preset paths.

6. **EDITORIAL. Known limitation: the page-level bound. (known-limitation, one line in the PR body.)**
   - Session owners are never evicted: there is no `slots.delete` in `ownerHistory.svelte.ts`. Page memory therefore grows linearly with the presets edited in one page session.
   - Real path: about 3 MiB per owner at the extreme fixture (100 items of 2000 chars; Hangul 3.1 MiB at model level), so about 16 MiB for 5 presets and about 60 MiB for 20.
   - On a Note 9 class WebView (4 to 6 GB RAM), that is acceptable. This is reasoning from PC numbers, which are a best-case lower bound; R6 covers the device.
   - The 40/80 MiB per-owner ceiling needs about 100 outside list replacements interleaved with edits on one owner (finding 1). Suggested PR line: "Preset history holds at most 100 steps per preset. Steps share item text, so a 100-item template keeps about 3 MiB per edited preset. Only about 100 outside replacements of one preset's template (keep restore, import, .rtb restore), each followed by an edit, approach 40 to 80 MiB for that preset."

## Required retention decision
- **No cap.** MAX_DONE and MAX_UNDONE stay 100 (`historyModel.ts:49-50`). No `stepCapFor`, no budget, and no change to `ownerHistory.svelte.ts` for retention.
- The fallback (option ii, count 50) is not adopted. If a later device run (R6, memory notes) shows real pressure, that is a follow-up that takes the history-core slot again.

## Required tests (exact)

**T-a6 (CG on memory, mutant-backed by M-a7; DESIGNED, NOT DEMONSTRATED).** One `*.svelte.test.ts` in jsdom (the `ownerHistory.presetLists.svelte.test.ts` setup: real service, fake clock, memory store doubles, mocked `stores.svelte` with a `$state` DB).
- Harness:
  - Top of file: `v8.setFlagsFromString('--expose-gc')` and `const gc = vm.runInNewContext('gc')`, with no skip.
  - `heap()` runs 4 `gc()` passes, then reads `process.memoryUsage().heapUsed`.
- Fixture:
  - 100 synthetic items in the item mix of `retention.measure.test.ts` (plain, persona, authornote). Each has a distinct 2000-char ASCII text built by `join`.
  - It is assigned after load, as T-a4 does.
- Warm-up: on a third preset owner, 5 edits and 5 undos with the same fixture. Then drop it.
- Measured span, in its own function frame (holder nulled before the second heap read). Two cases, each from a freshly seeded DB and a fresh service:
  - **(i) inactive.** The slot is built by `presetFromWorkingSettings` and holds the template. Edits address that preset while another preset is active.
  - **(ii) active.** The template is on `db.promptTemplate`. Call `rebaselineActivePreset()` once before the baseline, then the real `syncActivePresetSlot()` after every edit, and assert that it returns `true` at least once.
- In each case:
  - Take the baseline after the seed, the service build and the owner's first use.
  - Make **200** edits. Each one reads the live list through `readPresetField`, replaces one item's text field with a fresh 2000-char `join`-built string, and calls `editField(owner, 'presetPromptTemplate', next, { coalesceKey: null })`, with `clock.tick(COALESCE_MS + 1)` between edits.
  - Assert every edit returns `{ ok: true }`, and that `view(owner).done.length === 100` afterwards.
  - Then make 100 `undo(owner)` calls, each `{ ok: true }`, ending with `done.length === 0` and `undone.length === 100`.
  - The stored list must deep-equal the list as it stood after edit 100. It is the `before` of the oldest kept step.
- Bound: `heap()` minus the baseline is **at most 12 MiB** in each case.
- Record: the PR records:
  - the measured MiB of both cases;
  - M-a7's measured MiB;
  - the keystroke timing (the spec's end-to-end DX keystroke on a card of this fixture, PC lower bound);
  - the page bound for 5 presets.
- Class note: on the pre-stage base the first edit is refused (the path is unknown). That is a setup failure, not an RR demonstration, so the class is CG.

**M-a7 (redefined).** `cloneValue` copies each non-scalar list element with `JSON.parse(JSON.stringify(element))` instead of `toPlainJson`. Values stay equal, but every string is fresh.
- Expected: both T-a6 cases fail the 12 MiB bound (about 40 MiB; my text-list probe of the same mutant read 39.3 MiB). The value tests T-a3, T-a4 and T-a5 keep passing.
- The coder should also record T-a6's result under M-a2 (the writer normalizes) and M-a18 (`$state.snapshot` writer). Both break sharing on the writer side (expected about 20 MiB). These are records, not new mutants.

## Simpler path (advisory, MC-777)
None found. No cap is the simplest mechanism, and the measurement shows the complexity of option (i) buys nothing. The only cost is one memory guard, which pins the property the decision rests on (string sharing).

## Evidence
- Scope and snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/707-a`, `claude/707-a` at `1f184a026`. `git status --short` was empty before and after every run. Node v24.19.0, Vitest 4.1.12, svelte 5.57.3 with the repository's proxy patch (`patches/svelte-5.57.3`), Windows 11, i9 PC.
- Source read:
  - `historyModel.ts:49-50, 3474-3476, 3498-3599, 3604-3698`
  - `fieldAccess.ts:126-143`
  - `presetTarget.ts:94-195, 470-549`
  - `normalize.ts:35-119`
  - `presetSlotSync.svelte.ts` (all)
  - `database.svelte.ts:2342-2419, 2575-2674, 3050-3082`
  - `polyfill.ts:15-21`
  - `ownerHistory.svelte.ts:290-350, 400-450, 795-823`
  - `fieldWrite.ts:1-125` (the written text is `surface.value()`, a flat textarea string)
  - svelte `proxy.js:40-179`, `clone.js:57-139`
  - `ci.yml`, `vitest.config.ts`
  - spec `PRESET_TEMPLATE_SPEC.md:58-68, 105-194, 216-255`
  - the four precedent gc tests named in finding 3
- Grep enumerations:
  - `promptTemplate =` assignments in `src` (non-test): 17 raw, all reviewed; COMPLETE.
  - `structuredClone|JSON.parse|$state.snapshot` in `src/ts/studio` (non-test): 7 production hits, none on the history or preset-template path; COMPLETE.
  - `src/lib/Studio`: 0 hits.
  - `slots.delete|clear|evict` in `ownerHistory.svelte.ts`: 0 hits.
- Commands (executed):
  - `node -e` check:
    - `structuredClone(new Proxy([...],{}))` threw `DataCloneError [object Array] could not be cloned.`
    - `structuredClone` of a 10M-char primitive string grew the heap by 18.9 MiB, so it copies.
  - `node node_modules/vitest/vitest.mjs run --config <scratch>/g1/vitest.probe.config.ts` from the worktree, run twice, exit 0 both times (probe2: 19.1 s). This is the repository config (plugins, proxy patch) with only root, cache and include changed; jsdom; default pool.
  - Probe path: `presetLocalStopStrings`, an existing whole-list text-list path that `cloneValue` copies by `map`. It stands in for the template, which does not exist on base. 100 items of 2000 ASCII chars; 100 edits, then 100 undos; median of 3 (range):

    | Scenario | Retained MiB, median (range) |
    |---|---|
    | inactive | 0.56 (0.49-1.02) |
    | active+save | 0.49 (0.45-0.62) |
    | active+switch | 0.91 (0.79-1.02) |
    | active+sync | 0.66 (0.65-0.96) |
    | inactive+mutant (`cloneValue` as JSON round trip) | 39.29 (39.27-39.29) |

    All runs ended at done 0 and undone 100, and the stored list equalled the original.
- Execution versus reasoning:
  - Executed: sharing on the service, adapter, proxy and save-pass path for a list of strings; switch sharing through rfdc; that the mutant is detected.
  - Reasoning only: that object items behave the same, since `toPlainJson` returns strings as they are (`normalize.ts:44-46`) and the designer's model run covered object items; WebView behaviour (same V8 serializer); the page bound on the device.
- Designer artifacts checked: `run3.log` passed (72 s). The `retention-results.json` rows match RETENTION.md (2.55, 40.20, 3.11, 80.19 MiB; 414.2 and 1187.3 KiB per step).

## Open items
- R6 (device) still owns the Note 9 typing and memory observation. The PC figures are a lower bound.
- Stage a must demonstrate T-a6 and M-a7 at Gate 2.

## Artifacts (scratch, outside every repository; no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g1/heapprobe.svelte.test.ts`
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g1/vitest.probe.config.ts`
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g1/heapprobe-results.json`
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g1/probe1.log`, `probe2.log`
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g1/vitecache/`
- This file.
