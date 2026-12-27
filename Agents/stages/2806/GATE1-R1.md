[REJECT]

# Gate 1 round 1, plan-r1 for #2806

Read: worktree `syncrevert` at `eb553ba2647822e92cfc148023772261c9be85cd` (clean), the plan, the issue, ENGINE-FACTS, SIZING, the engine copies in scratch/engines, localforage 1.10.0 `dist/localforage.js`. Source reading only. Nothing was built or run, as the brief orders.

## Summary

- The mechanism is right, and better than the issue's option. Strict transaction plus receipt closes the window that a pre-pull record leaves open once a plugin has written after the start.
- One blocking finding, S1. When the new durability step fails for good, "Keep this PC's data" does not get out, although the plan says it does. That is a dead end which main does not have today. The fix is a few lines and makes the plan smaller.
- Four editorial findings, E1 to E4. No maintainer question.

## Findings

### S1. SUBSTANTIVE (defect, blocks-merge): a store that is whole but cannot be settled leaves the pull with no way out

- **Governing contract:** requirement "the question can be answered"; the plan's own rule in Stage 1, caller 3 ("a store that cannot be written must not block the only way out of a worn pull"); risk 3 ("after two tries 'Keep this PC's data' is offered. Rare; nothing is lost").
- **Source:**
  - `landedPhase` / `flushFailures` (pullCommit.ts): a W2 failure is `replace-failed`, counted by N20 in recovery.
  - `finishFromStage` (pullRecovery.ts): at `failed >= 2` it offers `keep-mine`.
  - `Run.recoveryQuestion`, then `keepMineOverPull` (syncRun.ts), phase `landed`: the plan settles every replacing side whose value now equals `targetOid`, and `false` stops with `flush-failed`.
- **Steps:**
  1. A pull writes the store. It is now at its target.
  2. `settleSide` answers `false`, and does so every time.
  3. Two more Syncs fail at W2, then the `worn` question comes.
  4. The user picks "Keep this PC's data". `keepMineOverPull` settles the same store again, gets the same `false` and stops.
  5. Every later Sync repeats this. "Forget this folder" does not help: `forget` (record.rs) clears the root and `folders` only, and I found no code there that removes the `sync-base-<id>.json` holding the landed pull.
- **What makes it permanent (single causes):**
  - localStorage has no room for the first receipt (about 55 characters). This is the plan's own risk 3: the store is at its target, so its exit is closed.
  - The IndexedDB of the profile cannot be opened. localforage then falls back to its next driver, in the end localStorage (`driverPromiseLoop`), so the restore and the read-back succeed. The raw open in `flushForageDb`, or the flush of the marks store, always rejects.
- **On main:** both states finish the pull today, because W2 flushes files only.
- **T17 does not see it:** it covers only the half-written store, which the plan already leaves out.
- **Likelihood and loss:** rare. No data is lost, but Sync with this folder can never finish again. I block on it because the change creates the dead end, the plan states the opposite, and the fix is small.
- **Smallest correction, both parts together:**
  1. In `keepMineOverPull`, settle the sides as a best effort: a `false` from `settleSide` does not stop the answer. The file flush keeps its stop. What stays open is a refused flush plus a power cut before the upload ends, which is two failures (risk 4).
  2. `findReverted` step 6 **removes the expected receipt** from the marks store instead of writing the receipt into localStorage again. `armReceipt` also removes the expected receipt when its last write throws.
- **Why part 2 is needed.** With part 1 alone, a full localStorage leaves "expected present, receipt absent" beside a moved base. The next plugin write then looks like a revert, and the answer "This PC's copy" can never end it:
  - `settleStores` drops the entry and calls `tables()` again.
  - `findReverted` finds the receipt still missing, because the step 6 throw is ignored, writes the entry again and asks again.
  - The plan as written already has this loop, but there it needs a power cut and a full localStorage.
- **Why removing is safe.** Once the entry is durable, or the store is found at its target, that receipt has nothing left to say: the values just read came back from the disk. A write-back or the next pull arms a new one. If the removal itself is lost, the check runs once more.
- **Closure condition:** the plan states both rules and adds two tests.
  - (a) `flushForage` always rejects for a replaced IndexedDB store that is at its target, and separately for the marks store. Two recoveries, `worn`, "Keep mine" ends `pushed`, and the next Sync asks nothing after a plugin write.
  - (b) `setItem` of the receipt key always throws, same path and same end.
  - Rows R6, R9, R10 and R11, tests T9, T11 and T18b and mutant M10 change to "expected receipt gone". M13 and T17 lose their point and can go.

### E1. EDITORIAL (fix-in-this-PR): row W3 can pass although the receipt was lost

- W3 says it decides whether normal use can meet the question. It expects "new, no question" after "Restart now".
- If the restart kept the values and lost the receipt, step 5 finds `now === target` and stays silent, so the row passes. A plugin that writes at start, which is normal use, would then raise a wrong question.
- Correction: let the plugin write one key before the Sync. Run it once with enough search vectors that more than 5 seconds pass between the plugin store and the end of the pull. `SYNCED_SIDE_IDS` writes `mcp-tool-calls` and `chromemory-vectors` after `plugin-safe-ls`, and W2 follows, so the values and the receipt can fall into two localStorage batches.

### E2. EDITORIAL (fix-in-this-PR): "after 5 s or more" understates the localStorage window

- `ComputeCommitDelay` (sai.cc) takes the largest of 5 seconds, a commit-rate delay and a data-rate delay. The limits in lsi.cc are 60 commits and one storage quota per hour, measured against the time since the area started.
- Shortly after the app starts, or after a large plugin store, the delay can be minutes.
- The mechanism does not depend on the number, but the PR body and comments must not say "seconds" for this store.
- For the same reason, a forced end between the two batches, followed by a plugin write, gives one unneeded question. It is rare and answerable: one line in the PR body.

### E3. EDITORIAL (known-limitation): "IndexedDB fully" is too strong

- ENGINE-FACTS 7: a strict commit syncs the current LevelDB log. If a large restore has just started a new log file, the tail of the previous one is safe only when its background compaction ends.
- A power cut in that short time could still leave a store with a gap.
- My judgement: no more than a one-line limitation. The page cannot see or flush it, a receipt inside the database would not detect it either (it would sit in the newer log), and main is exposed for far longer.
- LevelDB's log switch is not in the scratch copies, so this is INFERRED. Add it to risk 2, and change "IndexedDB fully" in the comparison table.

### E4. EDITORIAL (fix-in-this-PR): the vectors would be flushed twice at W2

- `flushFailures` already sends `VECTORS_KEY_PREFIX` through `pullWriteSet.post`. "Each `side` entry goes through `settleSide`" would flush the same tree again.
- Say that W2 and `keepMineOverPull` settle only the browser-side stores. `settleSide` for vectors is needed only in `writeBackOne`.

## Answers to the brief

**Is the simpler mechanism good enough?** Yes, after S1.
- IndexedDB: nothing is left to detect except E3.
- localStorage: the receipt also catches a store written since and a half store, which "back at exactly the old value" misses. It never asks a user who really set a value back.

**1. Is N21 the only place that trusts restored stores?** The plan's three callers are the right ones.
- Recovery, `pullUseNamed`, "Finish" on a plain landed pull and the superseding push all pass `landedPhase`.
- `resume` runs before any side is written.
- An answered or resumed push starts from `tables()`, after the check.
- Two runs in one page are stopped by `pageHoldsLandedPull` and `withBusy`.
- One path is not covered. A landed pull is cut before W2, the user restores a backup that leaves the side stores alone, then answers `restored-pull` with "Finish" or another sync. `pullPrepare` classes a store already at the target as `equal`, so it is not in `replacing` and W2 does not settle it. It needs an interrupted pull and a later power cut: one line in the PR body.

**2. The receipt.**
- *Present although the restore was lost:* I found no order of events. Expected goes first, durably; the receipt is the last write; a localStorage commit is one batch in write order.
- *Absent in normal use:*
  - No app code clears all of localStorage outside tests. The plugin clear touches only `safe_plugin_*`.
  - Closing the window commits (`LocalStorageImpl::ShutDown`).
  - The desktop restart is `relaunch()` (restoreReload.ts); Android reloads the page.
  - Whether the webview shuts down in order after `relaunch()` stays open. W3 decides it, once corrected by E1.
- *Quota:* S1.

**3. `findReverted` before `standing()`.** Sound.
- *Target.* `tipsOf` returns only readable roots, so for relation `own` the base's root is readable and the target exists. Every other relation asks when `dirty`, and a changed held store makes it dirty.
- *Pending plain push.* `recoverPending` runs first, `tables()` looks again, and N30 is refused only over a pending pull (`set_held`).
- *Pending choice push.* The resumed push publishes the store at its synced copy, not the reverted one, and the question follows. Nothing unchosen goes up.
- *Damaged or absent base root.* No entry is written, and the tables ask.
- *Existing entry.* It is kept. A value that differs from both `at` and `target` is already `changed`.
- *Older build.* `at: null` is valid there, and the GC keeps the held target (gc.rs).
- *Loop.* The only one I found is the one in S1.

**4. Strict transaction refused for good.** The user gets stuck. See S1.

**5. The raw open beside localforage.**
- An open without a version fires no `versionchange` and is not blocked by open connections.
- An empty restore is fine: `buildSide` and `clear()` both make localforage create the database and its object store first. The marks store exists after its `setItem`.
- An array key is legal in localforage's stores, which have no key path. The put and delete are one transaction, so no reader sees the key.
- The put and delete do reach a synced commit: `LevelDBScope::Commit` skips only an empty batch, SQLite sets `synchronous=FULL` before Begin, and WebKit runs a full checkpoint. Open item 1 can be closed.
- A hang would need another connection's upgrade that never ends. localforage itself would hang on that too.

**6. Order, cost, database lists.** The order is right. The cost is one small read per Sync. I found no app code outside tests that lists databases, and `.rtb` sections and synced sides are fixed lists, so the marks database appears in none of them.

**7. Tests.**
- The power model can prove the claims about the page's logic, because on the base nothing calls `flushForage` and a cut takes the restore back. It cannot prove the engines, and the plan says so.
- The reproducers T1 to T8 fail for the intended reason by reading. The coder still has to show it.
- M1 to M9, M11, M12, M14 and M15 each die by the named test, by reading. M10 changes and M13 goes with S1.
- Missing: the two tests of S1.
- More than needed: T16 repeats T9 with a cut, and the malformed-receipt part of T19 can be dropped.
- Existing tests that inject `sideBackends` need the new member, or their pulls stop at W2. pullCommit.test.ts builds its own backends in two places, so name that file for this reason too.

**8. Wording.** The change is needed: for a store that went back whole, "Only part of ... was synced" is untrue. The proposed titles are true in both causes. The present `heldTitleMany` is "Some data was only partly synced and has changed since.", not the wording the plan quotes for both.

## Maintainer questions

None.

## Non-blocking improvements

- The answers do not say that "This PC's copy" may be the older one, which it is after a power cut. A half sentence would help the choice. Cost: one string in 8 locales. For the copy role to decide.

## Simpler path

- Remove the expected receipt instead of renewing it (S1). This drops one write path, its ignored error, the question loop, M13 and T17, and "asked once more" in R10.
- Settle only browser-side stores (E4).
- Beyond that: none found. B alone would be smaller but leaves localStorage open, the store that is lost most easily.

## Not checked

- No test, build, app or power cut was run. All claims about engines come from the scratch copies of main branches, not from the shipped WebView2 or Android WebView.
- LevelDB's own log rotation, and the shutdown behaviour of WebView2 after `relaunch()`.
- The seven translations, and the Rust code beyond `set_held`, `advance_pull`, `run_held_side`, `drop_choice` and `forget`.

## Artifacts

This file only.
