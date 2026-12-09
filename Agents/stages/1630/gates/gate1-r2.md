[REJECT]

# Gate 1 r2: #1630 (T6 of #1619), plan v2 (`Agents/stages/1630/PLAN.md`)

## Summary

The mechanism still holds up against the source, and v2 closes F2 to F8. **F1 is not closed.** The new mutant M-T6a2 survives T2, so the world-level A8b guard (MC-9722's main acceptance row) still has no mutant that has been shown to kill it.

The reason is in the source. Every pass that can commit reads `encoder.manifestKey` inside `judge`, and it does so before it reaches `encoder.plan`. Under S2 that getter is a forcing member of the facade. So with the loop-top `ensure` removed and only the facade's `plan` mutated, the deferred value is already ready by the time `plan` runs. The mutated branch is never reached, and T2 passes.

The round 1 remedy had the same blind spot. It is a third enforcement layer, the facade forcing on members other than `plan`, that masks the mutant. The fix is small: plan-level wording in the mutant table, sketched under F1-r2.

Two EDITORIAL points:
- The stated observable for M-T6n is wrong, although the kill itself holds through another T6 assertion.
- M-T6f is underspecified.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1630-t6` at 597f4c670. The only changes are the untracked `Agents/mc/1619-t6.md` and `Agents/stages/1630/`. Everything below is source reading (REASONING). No test, mutant or `pnpm check` was run, because no implementation exists at Gate 1.

## Findings

### F1-r2 (SUBSTANTIVE, fix-in-this-PR, plan-level: yes, "Required tests" T2 and "Mutants to kill" M-T6a2): M-T6a2 is masked by the facade's forcing `manifestKey` getter, so T2 still has no killer

**Path to the first commit.**
- `pass` calls `attemptRun`.
- `attemptRun` takes the snapshot (`saveLoop.ts:1859`) and reads the commit (`:1863`). It then calls `judge(read)` (`:1865`), and only later `planOf`, which reaches `encoder.plan` (`:1917`, `:1612/:1633`).
- `judge` evaluates `current === encoder.manifestKey || encoder.adoptIfCurrent(current)` (`saveLoop.ts:878`) on every read that parses with a current key. A measurement build also reads `encoder.pendingKey` first (`:864`).
- Every commit needs `judged.kind === 'ok'`, or a consented `stop`, and both are decided after `:878`. The unparsed and no-current arms return `stop: replaced` (`:867-869`) and park (`:1899-1901`), so they never plan. Fast-forward also reads `encoder.manifestKey` before any plan (`:1871`). So no commit path reaches `plan` without first touching a facade getter.

**What the plan specifies.**
- S2 builds the inner encoder "on the first forcing access".
- Only `shadowStats`, `chunkMemoStats`, `workspaceMemoStats` and `pruneShadows` answer without the inner encoder.
- So `manifestKey` forces `deferred.get('demand')`.

**Under M-T6a2** (only `plan` takes the provisional encoder, and only "while pending"; loop-top `ensure` removed):
- `judge`'s `manifestKey` read forces the compute.
- The value is ready before `plan`, so `plan` delegates to the real inner encoder.
- Compute-end comes before the first commit-protocol write, and the first plan equals the eager plan.
- Both T2 assertions pass. **M-T6a2 survives T2** (REASONING from source, high confidence; not executed).

**Impact.** This is the same defect round 1 rejected: the world guard for "no commit before ready" (I-T6-1, A8b) would ship without a mutant that has been shown to make it fail. The unit row T3u still kills plain M-T6a, because there `plan` is the first member accessed, so the facade's `plan` rule keeps its killer.

**Required fix (one of the following).**
- (a) Redefine M-T6a2: while pending, **every** forcing facade member delegates to an encoder over a provisional previous (manifest only), getters and `adoptIfCurrent` included, so the facade never forces; and the loop-top `ensure` is removed. In T2's world nothing else forces: the residency reaches the value only through `encoder.*` (S6), and `context.previous` is read only at `saveLoop.ts:714`, which this path never reaches. So the first commit-protocol write lands with no compute-end before it, and the plan differs from the eager plan. T2 fails, and the mutant is killed.
- (b) Keep M-T6a2 as written but describe the layers correctly. There are three layers: the loop-top `ensure`, the facade's forcing getters (reached through `judge`), and the facade's forcing `plan`. Then add the mutant from (a) as the T2 killer.

Either way, state in I-T6-1 that the facade layer includes its getters, because `judge`'s `manifestKey` read is what forces in practice when the loop-top `ensure` is absent.

### F9 (EDITORIAL, plan text, M-T6n row): the stated observable "`hasUnsavedSaveMarks()` false" is wrong; the kill holds through the stop reason

Under M-T6n the first forcing access is `judge`'s `manifestKey` read, which comes after `takeStore2Snapshot` (`saveLoop.ts:1859,1865`). The throw then propagates out of `attemptOf` into `pass`'s catch. With `!run.landed`, that catch calls `foldBack(run.snapshot)` and `port.reportFailure` (`saveLoop.ts:2319-2323`).

`foldBack` calls `port.requestPass` (`saveLoop.ts:2087`), which sets `dirtySinceLastSave = true` (`globalApi.svelte.ts:1497-1503`). `hasUnsavedSaveMarks()` reads exactly that value (`globalApi.svelte.ts:892-894,1377`), so it is **true** under M-T6n, not false.

T6 still kills M-T6n:
- no `stored-unreadable` stop is ever set, because `reportFailure` sets only `saveFailureStore` (`:1569-1573`);
- the unreadable toast count is 0.

Correct the parenthetical to "no `stored-unreadable` stop; unreadable-notice count 0".

### F10 (EDITORIAL, plan text, M-T6f and T6 toast spy)

- **M-T6f.** "The failure stop runs after `snapshotTaken`" is killed by `hasUnsavedSaveMarks()` false only when the mutant's exit skips `foldBack`. Every non-`saved` outcome folds back: `retry`, `park`, `stop`, `deferred`, `cut` and the catch arm (`saveLoop.ts:2233-2303,2315,2321`). A mutant that stops after the snapshot through one of those outcomes keeps the marks. It is then not a real loss, and T6 cannot see it. Specify M-T6f as "the unreadable check after `takeStore2Snapshot`, exiting without fold-back, for example through the `saved` outcome".
- **T6 toast spy.** Under the failure, `showSaveFailure` can toast too (`globalApi.svelte.ts:1429-1433`). The T6 toast count, and through it M-T6h, should therefore count `savingStoppedStoredUnreadableMessage` only, not every `alertToast` call.

## Round 1 findings: closure in v2

| R1 finding | v2 status | check |
|---|---|---|
| F1 (SUBSTANTIVE) | **NOT CLOSED** | M-T6a2 survives T2 (F1-r2). M-T6n is added and killed by T6 through the stop reason, with a wrong observable named (F9). T3u/T3w split: correct. T3w claims no kill: correct. |
| F2 | closed | S4/R2 now state: shell paint, then the compute task, then the idle library mount. The `home-library-mount` mark was added. Consistent with `HomeShell.svelte:123-131` as cited in r1 (not reopened). |
| F3 | closed | R1 names the latch path and its sources. The device row treats early `-by-loop` or `-by-demand` as a finding. |
| F4 | closed | M-T6c is killed by T8 only. T4 claims only M-T6b. |
| F5 | closed | I-T6-6 cites `isSaveClean()`. Reopened: `globalApi.svelte.ts:1012-1024` returns false when `!lastIterationCommitted` or `savingStoppedReason` is set. T6 names it as the deleter guard. |
| F6 | closed | The hint is try/catch-guarded on every access. M-T6o is killed by T7 with a throwing hint. |
| F7 | closed | The known-limitation line is present. |
| F8 | closed | T2 and T6 write assertions are scoped to commit-protocol keys. |

## Rebuttals from the previous round

None. v2 adopted every round 1 finding and rebutted none, so there is nothing to mark ACCEPTED or NOT ACCEPTED. The round 1 F1 remedy itself was incomplete (F1-r2).

## Independent pass over the failure scenarios

- **First save committing before ready.** Not possible in the design (REASONING). The loop-top `ensure` runs before `port.sweep()` and before any pass (S5; `saveLoop.ts:2734-2737`). The facade forces even without it (`judge`, `:878`). The only reuse-plan commit is at `:1998`, inside `attemptRun`. The guard proof is F1-r2.
- **First-save reuse differing from the eager order.** No source found (I-T6-2 stands). The compute is the same pure function, and `bootThroughDispatch` reads no `.previous` (`store2SaveKit.ts:535-574`), so T1's zero-compute claim and T3u's unforced page D are achievable. Note: `bootDispatch.test.ts:545,617` read `active.previous`, which becomes a forcing getter. Those tests keep passing, because they force through `demand`. They are not T1's subject.
- **Wrong residency answer or hydrate on a provisional object.** No source found. Before readiness the residency forces through the facade and gets the real memo. Hydrate mutates the inner encoder's `acknowledged()`, which is built once from the memo (I-T6-3). After a failure the answers are fail-safe per MC-9912 (the `Agents/mc/1619-t6.md` text matches the S6 table).
- **A hidden page waiting forever.** No source found. The compute is synchronous and forced at the loop top after `port.wait(1000)`. A hide's `requestNow` makes the wait return at once (`saveScheduler.ts`, r1 evidence, not reopened). M-T6e is killed by T5.
- **The failure path writing.**
  - The loop stops before any pass, so no commit-protocol key is written.
  - `isSaveClean()` stays false, so the cutover deletion, GC and the sweeps stay off (F5).
  - `acknowledgedManifestKey()`'s only production caller is `autoGc.ts:81`, behind `isSaveClean()`. `readOwnBase` returning `null` on the error is correct, and it cannot pull the compute before the paint.
  - Whole-tree replacements (imports and restores) remain user-initiated, as they are today. That is not a loop write.
- **The MC-9911 flag never clearing.**
  - It is set only on a late failure.
  - At boot, after a successful assemble, it is cleared when the eager compute succeeds or when the stored key differs.
  - An eager `CodecAssembleError` keeps it set and stops with `assemble-failed` (`bootDispatch.ts:344-347`). Recovery writes a new tree, and the next boot clears the flag because the key differs.
  - A boot that never reaches store2 `ok` leaves it inert. This matches MC-9911 ("cleared after a good boot or when the stored manifest key differs").
- **MC-9842.** Not regressed: the position of `saveDb()` and the repair order are unchanged (I-T6-4).

## Simpler path (advisory, MC-777)

This is the second consecutive SUBSTANTIVE rejection, and both have the same cause: the mutant specification, not the mechanism. The masking follows from a sound design property: every facade member forces, and the loop reaches the facade through `judge` before `plan`. No rewrite is indicated.

The simplest durable framing is to treat "the facade forces" as one layer whose mutant disables forcing on all members (F1-r2 option a), and to pair it with the removal of `ensure`. That single change makes T2 killable and keeps T3u's narrower M-T6a. Nothing else found.

## Evidence

All source reading at the snapshot above. Nothing was executed.

- **Plan and gate files read:**
  - `Agents/stages/1630/PLAN.md` (v2, whole)
  - `Agents/stages/1630/gates/gate1-r1.md` (whole)
  - `Agents/mc/1619-t6.md` (MC-9910 to 9912)
- **`saveLoop.ts`:**
  - `:690-890`: `readOwnBase`, the encoder at `:714`, `judge` at `:863-884`
  - `:1831-2090`: `attemptOf`, `attemptRun`, `foldBack`
  - `:2185-2345`: `pass` and its catch
  - `:2700-2821`: `loop()`
- **`globalApi.svelte.ts`:**
  - `:880-894`: `hasUnsavedSaveMarks`
  - `:1005-1024`: `isSaveClean`
  - `:1377-1619`: the port, `snapshotTaken`, `requestPass`, `setStopped`, `notifyTooLarge`, `reportFailure`, `showSaveFailure`
- **`bootDispatch.ts:300-406`.**
- **`store2SaveKit.ts:495-574`:** `store2Boot`, `bootThroughDispatch`.
- **Greps:**
  - `encoder\.|context\.previous|readOwnBase` in `saveLoop.ts`: 26 hits, all read in context. COMPLETE for the pattern.
  - `acknowledgedManifestKey\(` in non-test `src`: 2 hits, the definition and `autoGc.ts:81`. COMPLETE.
  - `\.previous\b` under `src/ts/storage/tests`: 258 hits in 46 files, by count. Only `store2SaveKit.ts` and `bootDispatch.test.ts` were opened; the rest were not inspected (PARTIAL; not decision-critical).

## Artifacts

This file only. No repository writes and no scratch probes.
