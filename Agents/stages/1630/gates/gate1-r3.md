[EDITORIAL]

# Gate 1 r3: #1630 (T6 of #1619), plan v3 (`Agents/stages/1630/PLAN.md`)

## Summary

F1-r2, F9 and F10 are closed. The world-level killer for "no store2 commit before ready" (A8b, I-T6-1) now holds against the source, whichever encoder member the loop reaches first.

M-T6a2 now has the encoder built over a provisional previous, and the loop-top `ensure` is removed. Under that mutant nothing in T2's world calls the compute:
- `context.previous` is read in production only at `saveLoop.ts:714`, and only when `context.encoder` is absent.
- The residency and the fast-forward reach the encoder only through `context.encoder`.
- The world never runs `bootstrap.ts`.

Every write call T2 logs therefore samples `computes === 0`. If the plan never commits instead, T2's commit wait fails. Both outcomes fail T2.

Round 1's F1 to F8 stay closed. I found no new defect in the mechanism or the failure path.

Three EDITORIAL wording points remain (E1 to E3). None of them changes a kill that the plan depends on.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1630-t6` at 597f4c670. The only changes are the untracked `Agents/mc/1619-t6.md` and `Agents/stages/1630/`. Everything below is source reading (REASONING). Nothing was executed, because no implementation exists at Gate 1.

## Findings

### E1 (EDITORIAL, known-limitation or plan text; T10 row and the M-T6a2 trace): T10 does not kill M-T6a2 as v3 defines it

- v3 defines M-T6a2 at the dispatch: "the dispatch builds `createSaveEncoder({ previous: provisional })`" (PLAN.md:233). That bypasses the facade entirely.
- T10 builds "a fresh deferred value and facade" directly (PLAN.md:224), so it never sees the dispatch substitution, and its probes pass.
- So the T10 entry for M-T6a2, and the sentence "T10 also kills it" (PLAN.md:243), are wrong.
- T2 alone is a sufficient killer (traced below), so no kill the plan relies on is lost.
- Fix either way:
  - drop M-T6a2 from T10's kill column; or
  - name a separate facade-level variant ("while pending, every facade member forwards to an encoder over the provisional previous", r2 option a). T10 kills that variant through every forcing probe.

### E2 (EDITORIAL, plan text; M-T6f trace): `saved` is not the only outcome without fold-back

- PLAN.md:259 says `saved` is "the one outcome that skips `foldBack`". `not-flushed` skips it too (`saveLoop.ts:2283-2299`).
- `not-flushed` calls `port.requestPass()` instead, which sets `dirtySinceLastSave = true` again (`globalApi.svelte.ts:1497-1503`). So it is not a mark-losing exit.
- Suggested wording: "`saved` is the one outcome that neither folds back nor requests a pass".
- The kill itself holds. Under M-T6f, `takeStore2Snapshot` has called `port.snapshotTaken()` (`saveLoop.ts:447`; `globalApi.svelte.ts:1490-1494`). The `saved` arm then calls `port.saved` (`saveLoop.ts:2214-2216`). So `hasUnsavedSaveMarks()` (`globalApi.svelte.ts:892-894,1377`) reads false, and T6 fails.

### E3 (EDITORIAL, test text; T3u): name what makes page D and page E plan over the same previous

- T3u names no profile. The dispatch reads stub characters without their units, so their units carry no digest (the same effect `store2SaveKit.ts:424-432` reproduces). The reference "over the same backend's tree, as `lineFixtures.ts:93`" may instead be read whole.
- Two ways to make the reads equal:
  - state the all-resident profile (`archiveCharacters: false`; the fixture note at PLAN.md:208); or
  - build E from a read with the same residency.
- The dispatch's encoder also carries a `staticsWatch` (`bootDispatch.ts:386`), and E as written does not.
  - INFERENCE: on a first plan the statics memo has no `last`, so both encoders read statics in full (`saveEncoder.ts:551-575`; `split.ts:1684-1686`). The fields T3u compares should therefore be equal.
  - The implementer either confirms this, or passes the same `staticsWatch` to E.
- If the fields are not equal under the correct design, T3u fails falsely, and its kills of M-T6a and M-T6a3 are lost. This is a wording fix within the test design.

## Closure of F1-r2, F9 and F10 (per-mutant kill traces)

I traced each named mutant against the source. In every row the kill does not depend on which encoder member is reached first.

| mutant | killer | trace (source) | holds |
|---|---|---|---|
| M-T6a2 | T2 | `judge` compares the current manifest key with the encoder's (`saveLoop.ts:878`). The provisional previous `{ units: {manifest}, entities: ∅, objects: undefined }` passes `manifestKeyOf` (`saveEncoder.ts:285-291`), and its key equals current, so `judge` answers `ok`. `planOf` (:1917) then plans over the provisional previous. No production forcer remains: `.previous` is read only at :714 (grep below); the encoder is reached only through `saveLoop.ts:714`, `residency.ts:104` and `fastForward/index.ts:215` (grep below); `saveLoopWorld.ts` has no `bootstrap`, `loadedStore` or `requestAnimationFrame`. So any logged write call has `computes === 0`, and a run with no commit fails the 5 s wait. The kill does not depend on member order. T10: see E1. | yes |
| M-T6a | T3u, T10 | In T3u, `plan` is the first facade access after a boot that forces nothing. T1's premise holds: `activateStore2Save` stores the object without copying it (`saveActive.ts:90-95`), and `createResidency` calls no encoder member at construction (grep below). So D plans over the provisional previous, every character is unheld (`saveEncoder.ts:506-512`), and D differs from E. T10's `plan` probe count stays 0. | yes (with E3) |
| M-T6a3 | T3u, T4 | T3u as above. In T4, `entryOf` finds `acknowledged().objects?.shards` undefined, returns `null`, and `readCharacter` answers `damaged` (`residency.ts:110-131`). | yes |
| M-T6p | T10 | The `manifestKey` probe's count stays 0. | yes |
| M-T6n | T6 | `judge` throws at the forcing getter (:878). `attemptOf` has only a `finally` (:1831-1841), and the throw reaches the `pass` catch through `!run.landed`, which calls `foldBack` and `reportFailure` (:2319-2323). `reportFailure` sets only `saveFailureStore` (`globalApi.svelte.ts:1569-1573`). So the stop reason never becomes `stored-unreadable`, and the unreadable count is 0. An idle-net slot that forces first does not change this. | yes (F9 closed) |
| M-T6f | T6 | See E2. Only `hasUnsavedSaveMarks()` observes it; the stop reason and `isSaveClean()` stay false through `savingStoppedReason` (`globalApi.svelte.ts:1022`). | yes (F10 closed) |
| M-T6h | T6 | With `ensure` before the `stopped` branch, the stopped branch waits 500 ms and continues (`saveLoop.ts:2738-2746`). Without the guard there are about 3 more alerts in 1.6 s. Even a second alert breaks "exactly once". | yes |
| M-T6d | T6 | No `stored-unreadable` stop is set. | yes |
| M-T6e | T5 | The loop blocks before any pass, and no commit comes. | yes |
| M-T6b | T4 | Same trace as M-T6a3's T4 trace. | yes |
| M-T6c, M-T6g, M-T6o | T8 | Direct unit assertions. M-T6o: the unguarded hint error replaces `PreviousUnavailableError`. | yes |
| M-T6i, M-T6j | T7 | Boot 2 takes the eager catch and stops with `assemble-failed` (`bootDispatch.ts:244-247,344-347`). `ui.blocked` is recorded by the planned kit change. M-T6j gives `kind: 'damaged'` (`residency.ts:129-131`). | yes |
| M-T6k | T1 | Count 1 and state `ready` at return. | yes |
| M-T6l | T9 | Scheduler stubs. | yes |
| M-T6m | T1, T10 | It forces at construction. In T10 the exempt probes see count 1, not 0. | yes |

**T6 toast count (F10, second half).** It counts only `savingStoppedStoredUnreadableMessage`. That excludes `showSaveFailure` toasts (`globalApi.svelte.ts:1429-1433`).

## Round 1 findings F1 to F8: still closed in v3

| finding | v3 |
|---|---|
| F1 | Closed. T2 no longer claims M-T6a. M-T6a is killed by T3u and T10, and M-T6a2 by T2 (above). |
| F2 | Closed. S4/R2 give the order: shell paint, then the compute, then the idle mount. The `home-library-mount` mark is present (PLAN.md:85-86, 283). |
| F3 | Closed. R1 describes the latch path and treats an early `-by-loop`/`-by-demand` as a device finding (PLAN.md:279-282, 200). |
| F4 | Closed. M-T6c is killed by T8 only. |
| F5 | Closed. I-T6-6 names the `isSaveClean()` gates. Re-read: `globalApi.svelte.ts:1012-1024`. |
| F6 | Closed. The hint is guarded on every access (S1, S3), and T8 kills M-T6o. |
| F7 | Closed. The known-limitation line is present (PLAN.md:290). |
| F8 | Closed. The write log covers the four commit-protocol write calls (PLAN.md:210). |

## New-defect pass over v3

- **Mechanism.** Unchanged since v1. I found no new path that commits before ready. Every write in the loop comes after the loop-top `ensure` (`saveLoop.ts:2734-2737`). Writes outside the loop are whole-tree imports and restores, plus maintenance and put-back behind `isSaveClean()`. `lastIterationCommitted` (`globalApi.svelte.ts:1013,1485,1535`) also keeps `acknowledgedManifestKey()`, and so `readOwnBase`, away from the compute before the first commit.
- **Write log.** The kit's `before` hook fires for read calls too (`readCommit`, `readUnits` and others; `store2SaveKit.ts:93-102`). The plan logs write calls only (PLAN.md:210), so the implementer filters on the four names. `casFence` is not in that set. That does not matter for T2: no pre-ready fence write exists on its path, and under the correct design every entry is post-`ensure` anyway.
- **Failure path.**
  - The loop stops before any pass, and `readOwnBase` answers `null`.
  - The residency fails safe (MC-9912): S6 places the catch for `entryOf`, which sits outside `readCharacter`'s try (`residency.ts:128`).
  - No encoder consumer exists outside the loop, the residency and the fast-forward (grep below), so no unexpected `PreviousUnavailableError` reaches a destructive branch.
- **MC-9842.** Untouched: the position of `saveDb()` and the repair order are unchanged.

## Rebuttals from the previous round

None. v3 adopted F1-r2, F9 and F10 and rebutted nothing.

## Simpler path (advisory, MC-777)

None found. Both earlier rejections came from mutant wording, not from the mechanism. v3's "one forcing layer plus a write-ordering log" framing is the simple durable form.

## Evidence

All of it is source reading at the snapshot above. Nothing was run: no test, mutant or `pnpm check`.

- **Read:**
  - `Agents/stages/1630/PLAN.md` v3 (whole)
  - `gates/gate1-r2.md` (whole)
  - `gates/gate1-r1.md` (headings)
- **`saveLoop.ts`:**
  - `:700-889`: `acknowledgedManifestKey`, `runStore2SaveLoop` setup, `readOwnBase`, `judge`
  - `:1825-1934`: `attemptOf`, `attemptRun`
  - `:2180-2337`: `pass`
  - `:2690-2821`: `loop`
  - grep hits: `:432-459` (`takeStore2Snapshot`), `:1742-1752` (`stopForTooLarge`), `:2078-2088` (`foldBack`)
- **`globalApi.svelte.ts`:** `:880-896`, `:1005-1026`, `:1370-1619`.
- **`saveEncoder.ts`:** `:143-252`, where I counted 20 members (16 forcing and 4 exempt, matching S2); `:285-291`; `:505-624`.
- **Other source:**
  - `residency.ts:100-180`
  - `bootDispatch.ts:236-252,315-406`
  - `saveActive.ts:90-99`
  - `codec/reuse.ts:407-416` and `codec/types.ts:221-227`
- **Test kit:**
  - `store2SaveKit.ts:55-179,330-574`
  - `globalApi.saveStore2.viewState.svelte.test.ts:440-500`
- **Greps (each COMPLETE for its pattern):**
  - `\.previous\b` in non-test `src`: one store2 context read, at `saveLoop.ts:714`. The remaining hits are codec-internal `encoder.previous`/`this.previous` or unrelated.
  - `\.encoder\b` in non-test `src`: one store2 context read, at `saveLoop.ts:714`.
  - Destructured `{ ... encoder ... } =` in non-test `src/ts`: `bootDispatch.ts:381`, `fastForward/index.ts:215`, `residency.ts:104`.
  - `^    \S.*encoder\.` in `residency.ts`: 0 hits, so there is no construction-time encoder call.
  - `bootstrap|loadedStore|requestAnimationFrame` in `saveLoopWorld.ts`: 0 hits.
  - `\.previous\b|previousOfTree` in `saveLoopWorld.ts`, `store2SaveKit.ts` and `lineFixtures.ts`: only `store2SaveKit.ts:17,432` and `lineFixtures.ts:14,93`. None of them is in `bootThroughDispatch`.

## Artifacts

This file only. No repository writes and no scratch probes.
