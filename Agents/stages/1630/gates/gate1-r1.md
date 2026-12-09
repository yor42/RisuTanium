[REJECT]

# Gate 1 r1: #1630 (T6 of #1619), plan v1 (`Agents/stages/1630/PLAN.md`)

## Summary

The mechanism holds up against the source. The memoized synchronous `DeferredPrevious`, the full `SaveEncoder` facade, the forcing at the top of each loop iteration and the fail-safe residency answers keep I-1, A8 and A8b. No commit path outside `loop()` plans over `previous`, and nothing that runs before the first paint forces the compute in the normal path.

The plan has one SUBSTANTIVE defect, in its test design. T2, the world-level A8b guard, is not killed by any mutant it names. M-T6a is masked by the forcing at the top of the loop iteration, so the main acceptance row of MC-9722 would ship with a guard nothing has shown can fail. The fix is small: plan-level edits to the mutant table.

The EDITORIAL findings correct the S4/R2 frame-ordering inference (the library mounts through `requestIdleCallback`, so the compute runs before it), add to R1 a loop path that can wake early, fix one mutant attribution, and name the gates that actually stop the cutover deletion after a late failure.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1630-t6` at 597f4c670. The only changes are the untracked `Agents/mc/1619-t6.md` and `Agents/stages/1630/`. Everything below is source reading (REASONING). No test, mutant or `pnpm check` was run, because Gate 1 has no implementation.

## Findings

### F1 (SUBSTANTIVE, fix-in-this-PR, plan-level: yes, "Required tests" T2/T3 and "Mutants to kill" M-T6a): T2 does not kill M-T6a, so the world guard for A8b is unproven

- Two layers enforce the A8b rule: S2 (the facade forces before it delegates) and S5 (`ensure('loop')` at the top of every iteration, before any pass). M-T6a breaks only the facade layer.
- In T2's world, `loop()` (`saveLoop.ts:2734-2740`) runs `ensure('loop')` before `pass` reaches `encoder.plan` (`saveLoop.ts:1612,1633`). The deferred value is therefore ready before the facade is asked, and the facade's "while pending" branch never runs. T2 passes under M-T6a. The world variant of T3 has the same problem.
- T3's unit variant (page D plans through the facade with nothing forced first) does kill M-T6a, so the facade rule has a killer. No named mutant proves that the world-level guard (T2) can fail.
- The reverse holds too. Deleting the loop-top `ensure` alone is not caught by T2 or T5, because the facade forces on the first member access. That deletion is caught only through the failure ordering (T6: the throw lands inside `pass`, after `snapshotTaken`, and no `stored-unreadable` stop is set). The plan does not name it as a mutant.
- Required:
  - Add M-T6a2: M-T6a plus the loop-top `ensure` removed. T2 must fail on it, with a store write before compute-end.
  - Add M-T6n: the loop-top `ensure` removed, the facade unchanged. T6 must fail on it.
  - Restate T2's "kills" column, and limit T3's M-T6a kill to its unit variant.

### F2 (EDITORIAL, known-limitation or plan text): S4's ordering inference is wrong. The compute runs before the library mount, not after it.

- `HomeShell.svelte:123-131` does not mount the library in frame 2. Its second rAF calls `requestIdleCallback(mountLibrary, { timeout: 2000 })`, and only falls back to `setTimeout(0)` where that API is missing.
- Bootstrap's rAF1 is registered synchronously after `loadedStore.set(true)`, before the Svelte flush microtask mounts HomeShell. So bootstrap's rAF2, and with it the `setTimeout(0)` that runs the compute, are queued ahead of HomeShell's idle callback. The resulting order is: Home shell paints (frame N), the ~97 ms compute task runs, then the library mounts in an idle slot (INFERENCE from HTML event-loop ordering; the device row should confirm it).
- MC-9722 is still met: the compute runs after the first Home frame. However, the library appears about one compute later than S4 claims, and R2 should say so plainly.
- Suggest the device row also records a library-mount mark, so that n=5 shows the trade.
- The double rAF followed by `setTimeout` does run after Home's first paint: rAF1 runs in the rendering step of the frame that paints Home, and rAF2 runs in the next frame.

### F3 (EDITORIAL, plan text R1): a second path can pull the compute back before the paint

- `runStore2SaveLoop`'s synchronous prefix touches no encoder member. Only `readOwnBase` is a closure (`saveLoop.ts:714,751`), so R8 is confirmed.
- `startCharacterPutBack` (`characterPutBack.ts:340-354`) only collects candidates and arms `afterNextSaveCommit`, and `collectStore2Candidates` (`characterPutBack.ts:304-324`) makes no residency call. The boot repairs (`bootRepair.ts` imports) and plugin storage (`getResidency() !== null` tests only) do not force either.
- However, the loop's first `port.wait(1000)` returns at once when the scheduler latch is set (`saveScheduler.ts:154-163`). The latch is set by a `requestNow` or `wakeIdle` that lands after `saveDbStore2` installs `requestSaveNowImpl` (`globalApi.svelte.ts:1405`) and before the loop's first wait.
- It can also be woken by a request in a task that lands before frame N renders. Candidate sources: the vault's `afterLoad` wrap (`keyVaultStore.svelte.ts:461`, started just before `saveDb` at `bootstrap.ts:461`), the native-reply reconcile (`startNativeReply`, `characterSaved.ts:60`), and a hide.
- In that case the first iteration's `ensure('loop')` runs before the first paint. Correctness is unaffected; only the perf goal fails silently.
- The planned `-by-loop` mark makes this visible. R1 should name this path, and the device row should treat `-by-loop` or `-by-demand` before `home-first-frame` as a finding.

### F4 (EDITORIAL, plan text): M-T6c's attribution to T4 is wrong

- The facade builds its inner encoder once, from the first `get`. `hydrate` reaches that inner encoder's `previous` through `encoder.acknowledged()` (`residency.ts:159,208`), whether or not `get` memoizes.
- T4's "loaded units are rewritten" therefore cannot detect M-T6c. Only T8 (the compute count) kills it. Fix the table.

### F5 (EDITORIAL, plan text I-T6-6): name the gates that actually keep the deleters off after a late failure

- After a late failure the page stays in `store2` mode with a row-5 session, so `startStore2Maintenance` arms (`maintenance.ts:255-281`). The old-data cutover deletion has no stop fact of its own (`oldData/delete.ts:147-156`). It is kept off only by the quiet trigger's `isSaveClean()` check (`putBackQuiet.ts:101-103`).
- `isSaveClean()` is false here because no iteration committed and `savingStoppedReason` is set (`globalApi.svelte.ts:1013-1023`). The dirty flags the plan cites do not matter for this: they are absent when the person made no edit. GC, the asset sweep and the inlay sweep also stop on `!isSaveClean()` (`autoGc.ts:100`, `maintenance.ts:94,149`).
- I-T6-6 should cite these. T6's `isSaveClean() false` row is then the guard that keeps the cutover deletion from removing the old-format copy when the tree has failed (MC-9910: never write over an unreadable tree). Say so in T6's scenario text.

### F6 (EDITORIAL, plan text S3): the default hint should guard every `localStorage` access with try/catch

A `typeof localStorage` check is not enough: access can throw `SecurityError` or a quota error. A throw in `hint.set` inside `DeferredPrevious`'s failure arm must not replace the `PreviousUnavailableError`.

### F7 (EDITORIAL, known-limitation line): non-codec late throws

S1 treats any throw as `stored-unreadable`.

- A programming error or a transient OOM late in the session therefore shows the copy "Your saved data could not be read" and sets the hint.
- The next boot computes eagerly, succeeds and clears the hint.
- A recurring late OOM could then alternate between a saving session and a stopped one.

This is acceptable under MC-9910's rarity basis. Record it as one known-limitation line.

### F8 (EDITORIAL, test text T6): scope "zero store writes" to store2 commit-protocol keys

Unrelated writers keep running on a stopped page: draft persistence, asset uploads, vector sweeps and the preset-keep purge. Scope the "zero store writes" assertion to units, the manifest, the commit key and markers. As written, the assertion is either flaky or narrowed silently.

## Answers to the brief's specific checks

- **Facade completeness.** `SaveEncoder` (`saveEncoder.ts:143-245`) has exactly 20 members, matching the real object (`saveEncoder.ts:746-940`). The exact-zero exceptions are correct: `shadowStats`, `chunkMemoStats` and `workspaceMemoStats` return fresh-state values, and `pruneShadows` iterates an empty map. The getters (`fastForwarded`, `pendingKey`, `manifestKey`) are real getters on the inner encoder, so the facade must forward them as getters too. M-T6m covers this.
  - Hydrate happens only on the acknowledged object: the inner encoder is built once from the memo, and `residency.hydrate*` reaches it through `encoder.acknowledged()` (`residency.ts:159,208`).
  - `context.previous` as a forcing getter returns the same memo. It is read only at `saveLoop.ts:714`, where `context.encoder` is never absent on this path. Production code has no spread of the context (grep).
- **The loop-top `ensure` precedes every commit path.** The only reuse-plan commit is `saveLoop.ts:1998`, reached through `pass` (`saveLoop.ts:2185`). `pass` is called only from `loop()` (`saveLoop.ts:2786,2798`) and from `netSlot` (`saveLoop.ts:2715,2717`), and `netSlot` runs inside `loop()`. Park handling, the peer check and fast-forward (`fastForward/index.ts:220-392`) all run within the iteration.
  - Other `withWriteLock` uses read the commit or release a marker (`saveLoop.ts:1167,1724-1731,2342,2403,2741,2777`).
  - Commits outside the loop (`storeImport.ts:564`, `legacy/importTree.ts:556`, `legacy/importStream.ts:387`, `rtbRestoreHold.ts:187`) write whole replacement trees. Production code outside the loop reaches `encoder.*` only in `residency.ts` and `fastForward/index.ts` (grep of `encoder.<member>` in non-test `src`, COMPLETE for that pattern).
- **Synchronous consumers in the first Home frame.** None found in the normal path (F3 covers the woken-loop exception). `characterPutBack` at `bootstrap.ts:467` makes no synchronous residency call.
- **Double rAF, then a task.** It runs after Home's first paint (see F2 on the library mount).
- **A8b reproducer.** No pre-change base can produce the window, so classing A8b as a guard proved by mutants is correct. The 1619 plan row A8b deferred the classification to this designer. The world guard, however, has no killer mutant (F1).
- **Flag lifecycle.** The lifecycle matches MC-9911: set on a late failure, honoured after a successful assemble, cleared on an eager success or on a different stored key. The hint changes only when the compute runs, never what the boot opens, so it cannot cause a wrong boot.
  - A stale hint for a manifest key that never recurs is inert.
  - After a recovery writes a new tree, the next boot clears the hint.
  - F6 covers access that throws.
- **Error classes.** F7.
- **Memory.** R3 is accurate.
  - `read` is captured by no closure that survives `openStored` (`bootDispatch.ts:274-405`). The assemble callbacks capture `resident`, `assembleWhole` and `residentModules`, not `read` (INFERENCE about V8 context allocation).
  - The memo stays pinned for the page's life, as `context.previous` already pins it today.
- **Durability and dirty tracking.** The compute is synchronous and memoized. It is forced before `port.sweep()` and before any snapshot (`snapshotTaken`, `globalApi.svelte.ts:1490-1494`), so the code never waits between a snapshot and its plan, and once the state is decided it cannot change inside an iteration.
  - `previousOfTree` parses its own copies with `readUnit` and has no parse cache (`format/schema.ts:931`). `assembleDatabase` parses separately (`codec/assemble.ts:348-410`), so no DB edit can reach `previous`. This supports I-T6-2.
- **Hidden page.** No wait in the success path. The compute is synchronous inside the first iteration or the woken one.

## Rebuttals from the previous round

None (round 1).

## Simpler path (advisory, MC-777)

Most of the plan's complexity comes from the late-failure class: the stop, the notice, the localStorage hint, the O1 residency answers and their locale strings. That class exists only because `previousOfTree` can throw `CodecAssembleError` while it parses and checks the required bodies (`previousOfTree.ts:199-210`).

The share of the ~97 ms spent hashing digests (`unitDigest` over every unit read) versus parsing was not measured (the sizing does not say). If hashing dominates, an eager validate-and-parse step with only the digests deferred would remove the failure class:

- digests cannot throw;
- a unit without a digest is already "carried and never compared".

The cost of that alternative is touching `previousOfTree`, which this plan keeps out of scope. It is worth one MEASURE split before implementation. It never blocks.

## Evidence

All of the following is source reading at the snapshot above. Nothing was executed.

- Files read: `PLAN.md` (1630), `Agents/stages/1619/PLAN.md` (rows T6, I-1, A8, A8b, R-7), `Agents/mc/1619-t6.md`, `Agents/mc/1619-t5.md` (MC-9842), `Agents/mc/1619.md` (MC-9722), and these source files:
  - `bootDispatch.ts:110-160,274-405`
  - `saveEncoder.ts:85-260,500-640,746-942`
  - `saveLoop.ts:690-765,2700-2821`
  - `residency.ts:1-274`
  - `previousOfTree.ts:15-100,170-230`
  - `saveActive.ts:40-147`
  - `bootstrap.ts:400-560,595-670`
  - `globalApi.svelte.ts:860-890,1000-1030,1321-1660`
  - `saveScheduler.ts:1-200`
  - `characterPutBack.ts:120-380`
  - `putBackQuiet.ts:38-130`
  - `maintenance.ts:20-60,80-160,200-290`
  - `oldData/delete.ts:1-40,140-200`
  - `autoGc.ts:80-130`
  - `HomeShell.svelte:110-155`
  - `SavePopupIcon.svelte:25-50`
  - `moduleLoader.ts:190-275`
- Greps (non-test `src`):
  - `encoder.<member>` / `.encoder`: COMPLETE for that pattern. The production hits are in residency, fastForward and saveLoop, plus an unrelated hit in zip64Writer.
  - `getResidency()`: 24 hits, all listed.
  - Commit callers (`committer.commit|saveMine`): 5 production sites, all listed.
  - `requestSaveNow` callers: 30 hits read.
  - `isSaveLoopStopped|savingStoppedReason`: complete.

## Artifacts

This file only. No repository writes and no scratch probes.
