# #1630 (T6 of #1619): `previousOfTree` after the first Home frame, plan v3

- Designer plan, 2026-12-09.
- Revision after Gate 1 r2 `[REJECT]` (`%TEMP%\risu-b715\1630\gate1-r2.md`).
- Base: origin/main 597f4c670 (worktree `.claude/worktrees/1630-t6`).
- Read-only design: nothing was run. Every test is DESIGNED, NOT DEMONSTRATED, and every mutant-to-test kill below is a source trace (REASONING), not an execution.
- Full replacement of v2. Written to scratch, because the designer has no repository grant.

## Summary

- **Deferral mechanism (unchanged since v1; Gate 1 r1 and r2 found it sound).**
  - A memoized, synchronous `DeferredPrevious` replaces the eager `previousOfTree(read.tree)` call (`bootDispatch.ts:342`).
  - It runs at most once, on the first of three triggers: the first-Home-frame trigger; the top of a save-loop iteration (the hidden-page fallback); or any consumer.
  - Consumers force the same pure computation and never see a provisional answer.
  - The encoder is a lazy facade over the real `createSaveEncoder`.
  - A late failure stops saving with `stored-unreadable` and one notice. The loop writes nothing, and `isSaveClean()` stays false.
  - The residency answers fail-safe (MC-9912). A device-local hint makes the reload show `assemble-failed` (MC-9911).
- **What v3 fixes: the mutant definitions, not the mechanism.**
  - The rule "the facade forces" is now one layer that covers every member, getters included. Its world-level mutant M-T6a2 disables forcing on all members at once: the encoder is built over a provisional previous holding only the manifest, and the loop-top `ensure` is removed.
  - T2 now checks ordering directly: a backend hook records the compute count at every store2 write call. Under M-T6a2 nothing forces, so T2 fails whichever member the loop reaches first.
  - T10 adds a structural, compile-time-complete guard that every non-exempt `SaveEncoder` member forces.
  - F9 and F10 are applied.
- **Open product questions:** none. The maintainer answered O1 and O2.

## Requirements and scope

In scope:
- MC-9722: the compute runs after the first Home frame, and the first save waits for it.
- MC-9910: on a late failure, stop saving, show one notice, never write over the stored tree, and show `assemble-failed` on reload.
- MC-9911: the reload flag.
- MC-9912: the residency answers after a failure.
- MC-9724: MEASURE-only marks.
- Plan 1619 rows T6, I-1, A8, A8b and R-7 (`Agents/stages/1619/PLAN.md:99,114,141-142,155,165`).

Out of scope:
- `previousOfTree` itself (including marks inside it) and the codec.
- The repair order, and MC-9842, which T6 neither regresses nor extends.
- The Android `Trace` sections.

## Approach and stages

### S1. `DeferredPrevious`

New file: `src/ts/storage/store2/deferredPrevious.ts`.

- **Construction.** `createDeferredPrevious({ tree, compute = previousOfTree, hint })` captures only `tree` (`previousOfTree.ts:23-28`) and `tree.manifestKey`.
- **`get(reason: 'frame' | 'loop' | 'demand')`:**
  - When ready, it returns the memo.
  - When failed, it throws `PreviousUnavailableError`.
  - When pending, it runs `compute(tree)` once inside try/finally, and the `finally` sets `tree = null`:
    - On success it stores the memo.
    - On any throw it records the failure and calls `hint.set(manifestKey)` inside its own try/catch, so a hint throw is logged and never replaces the outcome (F6). It then throws `PreviousUnavailableError`.
- **Other members.** `settle(reason)` is `get` that never throws. `state()` reports the current state. `pinned()` is test-only.
- **MEASURE marks.** Each is a literal call under `if (MEASURE)` (`bootMarks.ts:1-6`): `store2-previousOfTree-start`, `store2-previousOfTree-end`, and one of `store2-previous-by-frame`, `-by-loop` or `-by-demand`.

### S2. `createDeferredSaveEncoder(deferred, options)`

Same file. It implements all 20 `SaveEncoder` members (`saveEncoder.ts:143-252`).

- The inner encoder is built once, on the first forcing access: `createSaveEncoder({ ...options, previous: deferred.get('demand') })`.
- **Forcing members (16).** All members except the four exempt ones force and then forward. This includes the getters `manifestKey`, `pendingKey` and `fastForwarded`, which are forwarded as getters.
- **Exempt members (4).** While no inner encoder exists, `shadowStats`, `chunkMemoStats` and `workspaceMemoStats` answer zeros, and `pruneShadows` is a no-op.
- **After a failure,** every forcing member throws `PreviousUnavailableError`.
- **Rejected alternative:** a lazy `previous` inside `createSaveEncoder`. It would touch the commit-protocol internals at `saveEncoder.ts:532-541,578-616`.

### S3. Dispatch (`bootDispatch.ts:317-405`)

- **Eager call.** Remove the eager call at :342 and its catch arm.
- **Deferred value.** After a successful assemble, build the deferred value in a helper outside `openStored`'s scope.
- **Hint (MC-9911).**
  - If `hint.has(read.tree.manifestKey)`, compute eagerly at today's position with today's catch: a `CodecAssembleError` leads to `stop('assemble-failed', ...)` (`bootDispatch.ts:244-247`), and a success clears the hint and continues with the memo ready.
  - If the stored key differs from the current one, clear the hint and defer.
- **Context.**
  - `encoder: createDeferredSaveEncoder(deferred, { lists, env, staticsWatch })`.
  - `previous` becomes a forcing getter. Today it is read only at `saveLoop.ts:714` and by test kits.
  - New field `deferredPrevious: DeferredPreviousHandle` (`settle`, `ensure`, `state`), typed in the type-only `saveActive.ts`.
  - The registration order (:401-404) is unchanged.
- **Test seams** (dispatch deps, :121-143): `previousCompute?` and `previousHint?`.
- **Default hint.** One `localStorage` key. Every access goes through try/catch; a throw reads as "no hint" and a failed write does nothing (F6).

### S4. First-frame trigger (`bootstrap.ts:459`)

- After `loadedStore.set(true)`: `scheduleAfterFirstFrame(() => { if (MEASURE) bootMark('home-first-frame'); getActiveStore2Save()?.deferredPrevious?.settle('frame') })`.
- `scheduleAfterFirstFrame` lives in a new import-free file, `src/ts/storage/store2/afterFirstFrame.ts`, with injectable `raf` and `setTimeout`. It runs: rAF, then rAF, then `setTimeout(0)`.
- **Order** (INFERENCE from HTML event-loop order; F2): Home shell paint, then the ~97 ms compute task, then the library mounts in its `requestIdleCallback` slot (`HomeShell.svelte:123-131`).
- A MEASURE-only `home-library-mount` mark goes in `mountLibrary` (`HomeShell.svelte:115-117`).
- When rAF is absent or the page is hidden, nothing is scheduled; S5 is the fallback.

### S5. Save loop (`saveLoop.ts`)

- **Iteration top.** Every `while (true)` iteration of `loop()` (:2736) first calls `context.deferredPrevious?.ensure('loop')`, before `port.sweep()` and the `stopped` branch. If that returns `false`, it calls `stopForUnreadable()`.
- **`stopForUnreadable()`** is modelled on `stopForTooLarge` (:1742-1752) and guarded by `stopped`:
  - sets `stopped = true`;
  - calls `port.setStopped('stored-unreadable')`;
  - calls `port.notifyStoredUnreadable?.()`, exactly once.
- **`readOwnBase`** (:751) catches `PreviousUnavailableError` and answers `null`.
- **New port member** `notifyStoredUnreadable` (`globalApi.svelte.ts:1446-1613`) calls `alertToast(language.savingStoppedStoredUnreadableMessage)`, following the `notifyTooLarge` precedent (:1566-1568).

### S6. Residency (`residency.ts:102-274`; MC-9912)

Every method that reaches `encoder.*` catches `PreviousUnavailableError`. After a failure:

| Method | Answer after failure |
|---|---|
| `readCharacter` / `load` | `{ status: 'error', error }` with no `kind` |
| `readModule` | `reason: 'unreadable'` |
| `verdict` | `'unknown'` |
| `stubFor`, `entryOf`, `moduleEntryOf` | `null` |
| `hydrate*` | no-op |
| `storedPrintOf`, `moduleIsStored` | already catch (:231-242) |

Every other consumer reaches the previous encoding only through the facade or the residency: fast-forward (`fastForward/index.ts:220-305`), the loop, put-back, stub loads, the module loader, exports and plugin copies. Gate 1 r1/r2 greps of `encoder.<member>` were COMPLETE for that pattern.

### S7. Copy

- New stop reason `stored-unreadable`, mapped in `SavePopupIcon.svelte:30-47` to the new `en.ts` key `savingStoppedStoredUnreadableMessage` (near :5041-5045).
- Draft (the session applies the ui-copy rules): "This tab has stopped saving. Your saved data could not be read, so nothing more will be saved, including changes made since the app opened. Reload the app to see the recovery options."
- The translator adds the 7 other locales in the same PR, and localeParity passes.

### Stages

One PR, in this order:
1. S1 and S2, with unit tests.
2. S3 and S6, with dispatch and residency tests.
3. S5 and S7, with world tests.
4. S4 and the HomeShell mark.

## Expected files

Write ownership: one coder.

- **New:**
  - `src/ts/storage/store2/deferredPrevious.ts`
  - `src/ts/storage/store2/afterFirstFrame.ts`
- **Changed:**
  - `src/ts/storage/store2/bootDispatch.ts`
  - `src/ts/storage/store2/saveActive.ts`
  - `src/ts/storage/store2/saveLoop.ts`
  - `src/ts/storage/store2/residency.ts`
  - `src/ts/globalApi.svelte.ts`
  - `src/ts/bootstrap.ts`
  - `src/lib/UI/Home/HomeShell.svelte` (one MEASURE mark)
  - `src/lib/Others/SavePopupIcon.svelte`
  - `src/lang/en.ts`, plus the 7 locales from the translator
- **Tests:**
  - new `src/ts/storage/tests/store2/deferredPrevious.test.ts`
  - new `src/ts/storage/tests/store2/bootDeferredPrevious.test.ts`
  - new `src/ts/storage/tests/globalApi.saveStore2.deferredPrevious.svelte.test.ts`
  - changed `src/ts/storage/tests/store2SaveKit.ts`: `bootThroughDispatch` passes `previousCompute`/`previousHint` through, defaults to a fresh in-memory hint, and records `ui.blocked` reasons in `DispatchedBoot`
  - changed `src/lib/Others/SavePopupIcon.svelte.test.ts`
- **Unchanged:** `saveEncoder.ts`, `previousOfTree.ts`, the codec, `characterPutBack.ts`, `moduleLoader.ts`.

Expensive to reverse: no. Nothing persisted changes; the hint is one fork-local `localStorage` key (MC-9911).

## Invariants and compatibility

- **I-T6-1 (I-1, MC-9722).** No store2 commit starts before the previous encoding is ready. Three layers enforce this; each alone suffices, and each has its own mutant and killer:
  - **L1:** the loop-top `ensure` (S5).
  - **L2:** the facade's forcing getters. In practice these force first when L1 is absent: `judge` reads `encoder.pendingKey` under MEASURE (`saveLoop.ts:864`) and `encoder.manifestKey`/`adoptIfCurrent` (:878) after the snapshot (:1859) and before `planOf` (:1917). Fast-forward reads `encoder.manifestKey` (:1871).
  - **L3:** the facade's forcing `plan`.

  Commits outside the loop (`storeImport.ts:564`, `rtbRestoreHold.ts:187`, `legacy/importTree.ts:556`, `legacy/importStream.ts:387`) write whole replacement trees and are unchanged.
- **I-T6-2.** The first save's reuse equals today's: the same pure function on the same inputs, with no shared parse cache (Gate 1 r1 evidence).
- **I-T6-3.** There is one object: one compute, and one inner encoder built from that memo. `hydrate*` mutates `encoder.acknowledged()` in place (`previousOfTree.ts:81-89`, `residency.ts:158-160,207-209`).
- **I-T6-4 (I-1, T5).** `saveDb()` keeps its position (`bootstrap.ts:474`), and the synchronous prefix that installs the marks is unchanged (`globalApi.svelte.ts:1399-1424`). MC-9842 is untouched.
- **I-T6-5 (A8).** Forcing comes before `snapshotTaken` (`globalApi.svelte.ts:1490-1494`), and nothing waits between a snapshot and its plan.
- **I-T6-6 (MC-9910).** After a late failure the loop runs no pass, so it writes no commit-protocol key. `isSaveClean()` is false (`globalApi.svelte.ts:1012-1024`) because no iteration committed and the stop reason is set. That keeps off:
  - the cutover deletion, through the quiet trigger (`putBackQuiet.ts:101`);
  - GC (`autoGc.ts:100`);
  - the asset and inlay sweeps (`maintenance.ts:94,149`).

  The window's dirty flags remain set. The notice shows once, and the next boot shows `assemble-failed`.
- **I-T6-7.** The context is active before `assertPageMayGoLive` (`bootstrap.ts:650-656`). `getResidency() !== null` still means a store2 page, and `saveDb()` finds the context (`globalApi.svelte.ts:1629`).
- **Compatibility.** MC-175/223/774/350 are untouched; no bytes change.

## Acceptance scenarios

- **A8b.** A save requested after the boot returns, but before readiness, issues its first store2 write call only after the compute has run.
- **A8.** An edit made in the window is saved by the first pass after readiness. The first plan's reuse equals the plan an eagerly built encoder makes: `newUnits`, `written` identity and digest, `carried.units`, `encoded`, `unchanged` (`saveEncoder.ts:91-130`).
- **A-T6-defer.** The boot returns pending with zero computes. Later triggers compute exactly once in total.
- **A-T6-window.** Before readiness:
  - a stub `load` answers `ok` with the eager entry, and the next pass carries its units;
  - `verdict`, `stubFor`, `moduleEntryOf` and the module loader answer as in the eager order;
  - the compute runs once.
- **A-T6-hidden.** With rAF never firing on a hidden page, a requested save commits after the compute.
- **A-T6-fail.** The compute throws `CodecAssembleError` after the boot returns. Then:
  - stop reason `stored-unreadable`;
  - unreadable notice exactly once;
  - no store2 write call after the failure;
  - `isSaveClean()` false, which is the deleter guard (F5);
  - `hasUnsavedSaveMarks()` true after a window edit;
  - residency `load` returns an error without `damaged`, and `verdict` returns `unknown`;
  - the hint is set, and the next boot gives `assemble-failed`;
  - a throwing hint still leaves `PreviousUnavailableError` and the stop in place.
- **A-T6-memory.** After the compute, on success or on failure, no tree is held.
- **A-T6-device** (lane B, MC-9724; soft bars). p0c marks on a Note 9, n=5 before and after:
  - Before: `store2-previousOfTree-end` precedes `loadedStore-set`.
  - After: `store2-previousOfTree-start` follows `home-first-frame`, with `-by-frame`.
  - `home-library-mount` relative to the compute, and the heap detail, are reported.
  - `-by-loop` or `-by-demand` before `home-first-frame` is a finding (F3).

## Required tests

No regression reproducer exists: T6 moves work and fixes no defect, and on main no pre-fix base can produce the window. Every row is either a guard of the new rule, proven by its mutants, or a compatibility guard. All are DESIGNED, NOT DEMONSTRATED.

**Fixtures.**
- Trees come from the real writer (`seedTree`, `store2SaveKit.ts:343`).
- A profile with stubs uses `profileOf` with archiving on (`bootResidency.test.ts:87`). An all-resident profile sets `archiveCharacters: false` explicitly, so the dispatch changes no setting (`bootDispatch.ts:368-377`).
- Booting goes through `bootThroughDispatch` (`store2SaveKit.ts:535`). The real loop runs in `saveLoopWorld.ts` worlds booted through the dispatch, as `globalApi.saveStore2.viewState.svelte.test.ts:457-464` does.
- **Write spy.** The dispatch's backend is `countedBackend({ hooks })` (`store2SaveKit.ts:139-175`). Its `writes` record every store2 write call: `casCommit`, `commitOrdinary` units and commit key, `putUnit`, `removeBatch`. These are exactly the commit-protocol keys (F8). Writes the page makes elsewhere through the app byte store, such as drafts, do not pass through it. The `before` hook (`store2SaveKit.ts:66,77-80`) appends `{ name, computes, state }` for each write call, sampled from a counting `previousCompute` and `deferredPrevious.state()`. The log is cleared once `bootThroughDispatch` returns, so dispatch-time writes are excluded.
- **Injected failure.** Only the failure is injected: `previousCompute` throws a real `CodecAssembleError` over a tree whose assemble passes.

| id | scenario and assertion | class | kills |
|---|---|---|---|
| T1 | A-T6-defer: once `bootThroughDispatch` returns, `deferredPrevious.state() === 'pending'` and the compute count is 0. Then `settle('frame')` gives count 1, and later forces leave it at 1. | new-rule guard | M-T6k, M-T6m |
| T2 | A8b world. An all-resident profile is booted through the dispatch. The test edits a character, starts the loop and never calls `settle('frame')`. A commit must fire (`afterNextSaveCommit`, bounded at 5 s). The write log must be non-empty, and every entry must have `computes === 1` and `state === 'ready'`. The saved DB holds the edit (`savedDatabase`). | new-rule guard | M-T6a2 |
| T3u | A8 unit. Booted through the dispatch with no forcing. On the assembled DB, apply the edit and call `context.encoder.plan(db, req)` (page D). Build a reference encoder exactly as today: `createSaveEncoder({ previous: previousOfTree(tree), lists, env })` over the same backend's tree, as `lineFixtures.ts:93` does. Plan it with the same `req` on the same DB (page E). The plan fields must be equal. | compatibility guard while reuse is equal | M-T6a, M-T6a3 |
| T4 | A-T6-window. Stub profile, no forcing. `getResidency().load(u)` of a stub must answer `ok` with the entry the eager reference holds. `verdict`, `stubFor` and `moduleEntryOf` must match the eager answers, and the module loader must load a module stub. The following pass's `written` holds none of the loaded units, and the compute count is 1. | new-rule guard | M-T6b, M-T6a3 |
| T5 | A-T6-hidden. As T2, with `document.visibilityState` stubbed to `hidden`, an rAF stub that never runs, and the save requested through the hide path (`requestSaveNow`). Same ordering assertions. | new-rule guard | M-T6e |
| T6 | A-T6-fail world. Throwing compute, a window edit, then the loop starts. Within 5 s, `savingStoppedReason` must be `stored-unreadable`. After 1.6 s more of real time (at least three iterations even at 500 ms waits): the write log is empty; the alert mock was called with `savingStoppedStoredUnreadableMessage` exactly once (only that message is counted; F10); `isSaveClean()` is false, as the deleter guard; `hasUnsavedSaveMarks()` is true. | new-rule guard | M-T6d, M-T6f, M-T6h, M-T6n |
| T7 | A-T6-fail boot. Boot 1 uses a throwing compute and an in-memory hint H. After `settle('frame')`: H holds the manifest key; residency `load(u)` answers `error` with `kind` undefined; `verdict` is `'unknown'`. After `resetStore2SaveForTest` and `resetResidencyForTest`, boot 2 over the same backend with H and a throwing compute gives `result.kind === 'stopped'`, with `blocked` recorded as `['assemble-failed']`. | new-rule guard | M-T6i, M-T6j |
| T8 | `DeferredPrevious` unit. Two `get` calls compute once; `pinned()` is false after success and after failure; `settle` never throws. With a hint whose `set` throws, the first `get` on a throwing compute throws `PreviousUnavailableError`. | new-rule guard | M-T6c, M-T6g, M-T6o |
| T9 | `scheduleAfterFirstFrame` with queued rAF and timer stubs. `run` is not called after frame 1 plus flushed timers, nor during frame 2. It is called after frame 2 plus a timer flush. It is never called without frames. | new-rule guard | M-T6l |
| T10 | Structural facade guard over a real seeded tree. One probe per `SaveEncoder` member, in a table typed `Record<keyof SaveEncoder, Probe>`, so a new member fails the type check. Each probe uses a fresh deferred value and facade. For the 16 forcing members, the first access makes the compute count exactly 1 (errors after the force are ignored). For the 4 exempt members the count stays 0. | new-rule guard | M-T6a, M-T6a2, M-T6m, M-T6p |
| T11 | `SavePopupIcon` shows the new message for `stored-unreadable`. | new-rule guard | none |
| T12 | Existing suites: `bootResidency.test.ts` (:167, :415), `verdictTick.test.ts`, `boot*Saved.svelte.test.ts`, `bootRepairSinglePass.svelte.test.ts`, the 39 files that use `bootThroughDispatch` (`bootDispatch.test.ts:545,617` read `active.previous`, which now forces), `localeParity`. | compatibility guard (passes before and after) | none |
| T13 | A0 rerun: no new label in the production build. | compatibility guard | none |

## Mutants to kill, with traces

Each mutant breaks one rule. Runs are scratch-only (ownership.md). Traces are against the base source and the plan's design.

- **M-T6a2 (L1, L2 and L3 all off).** Models "the encoder is built without waiting" (sizing option A1 without its adopt step): the dispatch builds `createSaveEncoder({ previous: provisional })`, where `provisional` holds only the manifest unit keyed by `read.tree.manifestKey`, so no member ever forces. The loop-top `ensure` is also removed.
  - Trace in T2: nothing in T2's world forces the compute.
    - The loop has no `ensure`.
    - `judge`'s `pendingKey`, `manifestKey` and `adoptIfCurrent` (:864,878) reach the provisional encoder.
    - `context.previous` is read only at :714, which needs `context.encoder` absent; it is present.
    - The residency is reached only by `loadStub`/`loadModuleStub`, and they also see the provisional encoder.
    - T2 calls neither `settle` nor the residency, and `bootThroughDispatch` reads no `.previous` (Gate 1 r2).
  - So `judge` returns `ok` (current equals the provisional `manifestKey`), and `planOf` (:1917) plans over the provisional previous. One of two things then happens:
    - (a) The plan commits: every write-log entry has `computes === 0`, and T2's ordering assertion fails.
    - (b) The plan throws, refuses or writes nothing: no write is logged, or no commit fires within 5 s, and T2's non-empty-log or commit assertion fails.
  - The kill does not depend on which member the loop reaches first. T10 also kills it: the count stays 0 for every member.
- **M-T6a (L3 only).** While pending, the facade's `plan` delegates to a provisional encoder; the getters still force.
  - T3u: `plan` is the first member page D accesses, so it plans over the provisional previous. `written` and `carried.units` then differ from page E, or `plan` throws; either way the test fails.
  - T10: the `plan` probe's count stays 0.
  - T2 does not kill it, because L1 and L2 mask it. That is the Gate 1 r2 finding, and T2 makes no claim on it.
- **M-T6a3 (L2 and L3 bypassed, L1 kept).** The encoder is built over the provisional previous and never adopts the memo. The loop-top `ensure` still computes, but the result is unused.
  - T3u: page D's plan differs from page E.
  - T4: `entryOf` reads `encoder.acknowledged().objects?.shards`. That is undefined on the provisional previous, so it returns null, `readCharacter` answers `damaged` (`residency.ts:111-113,127-131`), and the test fails on `ok`.
- **M-T6p (L2, one member).** A single getter does not force: for example, `manifestKey` answers `deferred`'s manifest key without forcing. T10's `manifestKey` probe stays at 0.
- **M-T6n (L1 removed, facade intact; F9).** Trace in T6:
  1. The iteration runs `pass`, then `attemptRun`, which takes the snapshot (:1859) and reads the commit (:1863).
  2. `judge` hits the facade at :864 or :878, which forces and throws `PreviousUnavailableError`.
  3. The error propagates out of `attemptOf`.
  4. `pass` catches it with `!run.landed`, calls `foldBack` and `port.reportFailure` (:2319-2323), then retries.

  `stopForUnreadable` never runs, so `savingStoppedReason` never becomes `stored-unreadable`, and T6 fails at its 5 s wait. The unreadable notice count is also 0. `hasUnsavedSaveMarks()` stays true because `foldBack` calls `requestPass`, so that is not the observable.
- **M-T6f (F10).** The unreadable check is moved from the loop top into `attemptRun`, right after `takeStore2Snapshot` (:1859). On failure it calls `stopForUnreadable()` and returns `{ kind: 'saved', wrote: false }`, which is the one outcome that skips `foldBack` (:2197-2217; every other outcome and the catch arm fold back, :2233-2303,2315,2321).
  - `snapshotTaken` has already cleared `dirtySinceLastSave` (`globalApi.svelte.ts:1490-1494`).
  - The `saved` path calls `port.saved` (:2214-2216) without restoring it.
  - Every later iteration takes the `stopped` branch.
  - Result: `hasUnsavedSaveMarks()` (`globalApi.svelte.ts:892-894,1377`) is false, and T6 fails. The stop reason, the notice and `isSaveClean()` stay as expected, so that is the only observable.
- **M-T6d.** After a failure, both `ensure` and the facade answer "ready" with a provisional previous, so the loop keeps passing. No `stored-unreadable` stop is ever set, and T6 fails at its 5 s wait. If the provisional plan commits, the write log is also non-empty.
- **M-T6h.** The `stopped` guard in `stopForUnreadable` is removed. `ensure` fails on every iteration before the `stopped` branch, so the unreadable alert fires each iteration: 3 or more in T6's 1.6 s window against the expected 1.
- **M-T6e.** L1 is replaced by `await` on a promise that only `settle('frame')` resolves. T5 never calls it, so the loop blocks before any pass and nothing else forces. No commit fires within 5 s, and T5 fails.
- **M-T6b.** The residency is created over a separate provisional encoder before readiness. In T4, `load` answers `damaged` (the trace is the same as for M-T6a3), and T4 fails.
- **M-T6c.** `get` does not memoize. In T8 the compute count is 2 after two calls. T4 cannot see it (F4).
- **M-T6g.** The `finally` does not clear `tree`. In T8 `pinned()` is true.
- **M-T6o.** `hint.set` is not guarded. In T8 the first `get` throws the hint's error instead of `PreviousUnavailableError`.
- **M-T6i.** The hint is not set, or not honoured at boot. In T7, boot 2 defers and returns `store2`, not `stopped`/`assemble-failed`.
- **M-T6j.** After a failure, the residency `load` goes through `entryOf`'s null and answers `damaged` (`residency.ts:127-131`). T7 fails on `kind` undefined.
- **M-T6k.** The dispatch forces before returning, for example through `deferred.get('demand')` or a read of `context.previous`. T1 sees state `ready` and count 1. A leftover direct `previousOfTree` call whose result is unused is perf-only, and is caught by the device row (`store2-previousOfTree-end` before `loadedStore-set`).
- **M-T6l.** The trigger runs inside the second rAF callback, or after one frame. T9 fails.
- **M-T6m.** A getter's value is copied at construction. The dispatch constructs the facade, so T1's count is 1 at return; T10 also fails.

## Risks and trade-offs

- **R1 (perf only; F3).** The scheduler latch can make the first `ensure('loop')` run before the first frame:
  - `requestNow`/`wakeIdle` set `latch`/`idleLatch` (`saveScheduler.ts:105-133,145-149`), and `wait` then returns at once (:134-142).
  - The trigger is a request that lands after `requestSaveNowImpl` is installed (`globalApi.svelte.ts:1406`) but before frame N. Possible sources are the vault `afterLoad` (`bootstrap.ts:460`), the native-reply reconcile (`characterSaved.ts:60`), or a hide.
  - Correctness is kept. The device row treats an early `-by-loop` or `-by-demand` mark as a finding.
- **R2 (F2).** The library mounts about one compute later. This is accepted under MC-9722 and measured by `home-library-mount`.
- **R3.** `read.tree.source` stays pinned from the dispatch's return until the compute. INFERENCE: no surviving closure captures `read`. Slice retention by `assembleDatabase` is UNCERTAIN. The heap detail of the marks measures it.
- **R4.** On Android, a first hide before readiness pays the compute inside the hidden tick.
- **R5 (accepted by MC-9910/9912).** Edits made since Home are lost after a failure, and an export may name a stub module as missing.
- **R6.** If site data is cleared, the hint is lost, and the reload repeats the late failure.
- **R7 (INFERENCE).** The statics verify clock starts when the facade is built (`saveEncoder.ts:552`).
- **R8.** Gate 1 confirmed that `runStore2SaveLoop`'s synchronous prefix touches no encoder member.
- **Known limitation (F7).** Any late throw counts as `stored-unreadable`. A transient OOM therefore stops saving and sets the hint, and the next eager boot clears it. A recurring late OOM could alternate between saving and stopped sessions. This is accepted on MC-9910's rarity basis.
- **R9 (simpler-path advisory, not adopted).** MC-9910 to MC-9912 settle the late-failure class, and `previousOfTree` stays out of scope, so no marks go inside it.
- **R10.** M-T6a2's case (b) relies on T2's 5 s commit bound. A slow CI runner could time out under the correct design too. The implementer sizes the bound from the world's measured first commit, which takes about 150 ms in `saveLoopWorld.ts:189`, and records it.

## Finding dispositions

- **F1-r2: ADDRESSED.** The layers are stated correctly in I-T6-1 (L1/L2/L3).
  - M-T6a2 is redefined so that no member forces: the encoder is built over the provisional previous, and L1 is removed.
  - T2 now checks ordering directly with a `before`-hook write log, so its kill does not depend on member order. The trace is above.
  - New M-T6a3 (provisional without adopt, L1 kept) is killed by T3u and T4. New M-T6p (one getter not forcing) is killed by T10.
  - T10 is strengthened into a structural, compile-time-complete per-member guard.
  - T3 is now T3u only: the reference is the eager `createSaveEncoder`, the same path as today. The v2 world variant T3w is dropped; T2 covers the world path.
- **F9: ADDRESSED.** M-T6n's observable is now "no `stored-unreadable` stop; unreadable-notice count 0". The traced `foldBack` keeps `hasUnsavedSaveMarks()` true.
- **F10: ADDRESSED.**
  - M-T6f is now "the check runs after `takeStore2Snapshot` and exits through the `saved` outcome, without fold-back". The trace is above.
  - T6's alert count covers only `savingStoppedStoredUnreadableMessage`.
- **r1 findings F2 to F8:** closed in r2 per Gate 1 r2's table. The text is carried over unchanged.

## Premises

| premise | status |
|---|---|
| Eager call at `bootDispatch.ts:342`, the only production caller at boot; context at :381-404; `stop` at :244-247 | REOPENED |
| Encoder reads `previous` at construction (:532-541,598) | REOPENED |
| Residency reaches `previous` only through `encoder.*`; `entryOf` null answers `damaged` (`residency.ts:110-131`) | REOPENED |
| `attemptRun` order: snapshot (:1859), `readCommit` (:1863), `judge` (:1865) with `pendingKey`/`manifestKey`/`adoptIfCurrent` (:864,878), fast-forward `manifestKey` (:1871), `planOf` (:1917), commit (:1998) | REOPENED |
| `pass` outcomes: `saved` does not fold back; every other outcome and the catch arm do (:2196-2327) | REOPENED |
| `countedBackend` records every store2 write call, and its `before` hook runs before each call (`store2SaveKit.ts:66-175`) | REOPENED |
| `snapshotTaken`, `requestPass`, `hasUnsavedSaveMarks`, `isSaveClean` (`globalApi.svelte.ts:892-894,1012-1024,1490-1503`) | REOPENED |
| Scheduler latch (`saveScheduler.ts:105-149`); HomeShell idle mount (:115-131); `isSaveClean` gates (`putBackQuiet.ts:101`, `maintenance.ts:94,149`) | REOPENED |
| Cutover deletion has no stop of its own; maintenance arms on row 5; no shared parse cache | INHERITED FROM GATE 1 r1 |
| `bootThroughDispatch` reads no `.previous`; `bootDispatch.test.ts:545,617` read `active.previous` | INHERITED FROM GATE 1 r2 |
| `previousOfTree` is pure; it takes ~97 ms; rAF is paused when hidden; slice retention | INHERITED FROM SIZING (the last two are INFERENCE/UNCERTAIN) |

## Open items

- **O3.** The notice is a toast, shown once, plus the stop indicator (the too-large precedent). The session applies the ui-copy rules to the S7 draft.
- **O4.** No survey is needed. The implementer verifies R1, R3 and R10, and reports them in the stage handoff.

## Maintainer answers to O1 and O2 (2026-12-09)

- O2: MC-9911, the device-local `localStorage` reload flag is used.
- O1: MC-9912, after a late failure a residency load fails as a store failure ("could not read"), never `damaged`; the S6 table stands. No new strings beyond S7.

## Revision log

- **v1 (2026-12-09):** first plan.
- **v2 (2026-12-09):** after Gate 1 r1 `[REJECT]`.
  - F1: added M-T6a2 and M-T6n.
  - F2: corrected the library-mount ordering and added the `home-library-mount` mark.
  - F3: described the latch path and the device-row finding rule.
  - F4: M-T6c is killed by T8 only.
  - F5: added the `isSaveClean()` deleter gates.
  - F6: guarded the hint, and added M-T6o.
  - F7: added the known-limitation line.
  - F8: commit-protocol scoping.
  - Recorded the simpler path as not adopted.
- **v3 (2026-12-09):** after Gate 1 r2 `[REJECT]`, the second rejection.
  - Reconsidered the failing part: the mutant definitions, not the mechanism.
  - F1-r2: three enforcement layers stated. M-T6a2 redefined as "no member forces" plus L1 removed. T2 now uses a `before`-hook write log that samples the compute count, so its kill is independent of member order. Added M-T6a3 and M-T6p. T10 is a compile-time-complete per-member guard. T3 collapsed to T3u against a reference built with today's eager `createSaveEncoder`.
  - F9: corrected M-T6n's observable.
  - F10: M-T6f is specified to exit through `saved` without fold-back, and T6 counts only the unreadable message.
  - `bootThroughDispatch` now also records `ui.blocked` reasons, for T7.
  - Every mutant has a traced kill.

Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\1630\design-3\result.md`). No repository writes.

## Gate 1 round 3 editorial dispositions (orchestrator, 2026-12-09)

Gate 1 round 3 is [EDITORIAL] (`gates/gate1-r3.md`): the plan is accepted. The three notes bind the implementation as follows:
- E1: T10 does not kill M-T6a2 as defined at the dispatch; T2 is its killer. Drop M-T6a2 from T10's kill column. T10 keeps its facade-level probes.
- E2: read the M-T6f trace as "`saved` is the one outcome that neither folds back nor requests a pass" (`not-flushed` requests a pass).
- E3: T3u uses the all-resident profile (`archiveCharacters: false`) for both pages D and E, and E's encoder gets the same `staticsWatch` as the dispatch's, so the compared fields come from the same read and the same encoder options.
