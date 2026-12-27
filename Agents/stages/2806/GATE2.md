[EDITORIAL]

# Gate 2 round 1, #2806

Commit read: `7c295c672cb5ee2f80c34135291557ea36326b1e` (worktree clean before and after), diff against `origin/main` = `087d125c8`. PR 3092 has the same head.

## Summary

- The behavior is accepted. I found no single failure in normal or occasional use that uploads old values, loses data or leaves Sync unable to finish.
- Four EDITORIAL findings: three tests that do not hold the rule they are read as proving (E1 to E3), and one PR sentence that claims more than its tests show (E4). The code is right in all of them; E1 is checked by my own probe.
- No Maintainer question, no new-risk hold.
- Open on purpose: PR CI, and the Windows rows W1 to W3. Row W3 still has to show that "Restart now" gives no false question.

## Findings

### E1. EDITORIAL, fix-in-this-PR: T10 does not test the arming in the write-back

- Rule: before a written-back store is released, its loss must be visible (plan R13, scenario S8, mutant M11 "killed by T8, T10").
- `syncReverted.test.ts`, T10 cuts all stores after the write-back. The removal of the *first* expected receipt was never put on disk in the fake, so the cut brings that receipt back, and the check finds it again. The question then comes without any new arming.
- Executed: mutant X1 (`heldSides.ts`, `durable` answers true for `side.plugin-safe-ls` without arming) leaves **every shipped test green** (syncReverted and syncHeld). The coder's own M11 run also shows "1 failed, 1 passed": T10 passed, and only T8 (Iris) failed.
- The code is correct. My probe P1 is T10 with one more line, `world.a.sides.settle()` directly after the first `asksAbout(world)`. It passes on this commit and fails under X1 with `pushed` instead of a question.
- Correction: add that line to T10.

### E2. EDITORIAL, fix-in-this-PR: no test holds "a transaction that writes nothing syncs nothing"

- `forageFlush.ts` puts and deletes a spare key because the engines sync only a commit that writes (ENGINE-FACTS 4 and 6). All protection of the five IndexedDB stores rests on this.
- Executed: mutant X2 (put and delete removed, strict option kept) passes all 5 tests of `forageFlush.test.ts`. A later cleanup of the two "useless" lines would switch the protection off unseen.
- Correction: in the strict test, also expect one `put` and one `delete` on the object store of that transaction.

### E3. EDITORIAL, fix-in-this-PR (smallest of the four): a backend without `flushForage` is untested

- Checklist item 2 says that a missing member counts as a failure. `impl.md` says openly that this has no test.
- Executed: mutant X4 (`flushStore` returns instead of throwing) passes all 105 tests of syncReverted and syncHeld.
- The page always has the member (`defaultSideBackends`), so nothing reaches this today. One test that deletes the member and expects `replace-failed` is enough; leaving it out would not hold the PR.

### E4. EDITORIAL, fix-in-this-PR: one sentence of the PR body

- "the ones for the reported defect show the old values being uploaded" is true for the plugin settings tests (T1, T2, T3, T6: `pushed`). The IndexedDB tests (T4, T5, T7, T8) stop at an earlier assertion: they show the old or half values back in this PC's store, not the upload.
- The upload does happen on the old code (my probe P9: `pushed`), but no test in the PR shows it.
- Suggested: "the ones for the reported defect show old values being uploaded (plugin settings) or back in the store after the cut (the database stores)".

## Answers

**1. Code against the plan, all callers: matches.**

- `flushFailures` (`pullCommit.ts:802`): files first, then every browser side of the record's `replacing`, the receipt side last, and only then `pullAdvance`. A failure is a failed item with cause `flush` and is counted in recovery.
- `keepMineOverPull` (`syncRun.ts:589`): the file flush keeps its stop; the answers of the browser sides are ignored.
- Write-back (`heldSides.ts:242-300`): a `false` answer keeps the entry, for a store found whole and for one just restored.
- `findReverted` (`sideDurable.ts:95`, called at `syncRun.ts:626-631`): once per run, after the damaged check, before `standing()`. Entry first, removal after. An entry that is there is never touched. Rust `set_held` (`base.rs:904`) refuses only beside a pending pull, which step 1 excludes.
- Failure paths looked at:
  - A throw of `heldSide` ends the run with the expected receipt still there (E1 tests, M20).
  - An unreadable store, a missing or damaged base root, and no base: nothing is judged and nothing is removed.
  - A second Sync in one page: refused after a landed pull. Otherwise a new `Run` checks again, and the receipt in the page's memory is equal.
  - Restored by a backup: neither path writes the receipt key.
- Executed probes, none of them covered by a shipped test:

| Probe | Result |
|---|---|
| Plugin settings lost while another sync waits | `diverged`, with the store named and its choice offered. "Mine" with this PC's, the synced or no store choice, and "Use": each ends, and the root holds what was chosen |
| Second pull ended before its commit, then the cut | dropped, then `diverged` naming the store; nothing uploaded |
| Second pull ended after landing (it does not replace this store), then the cut | pull finished, next Sync asks `held-store` |

**2. `flushForageDb`: correct.**

- Opening without a version starts no upgrade of an existing database and so blocks nobody. An upgrade by localforage waits only until this short transaction ends and `finally` closes the connection.
- A restore into an empty or never existing database cannot fail W2 for ever. `clear()` of the restore goes through localforage, which creates the database and its object store first; reading the side for the state does so earlier still. localforage's store takes out-of-line keys, so the array key is valid.
- Executed over real localforage 1.10.0 and fake-indexeddb with the real `applySideAction` and `defaultSideBackends`: for all five sides, an empty body restored into a database that did not exist, then settled twice, answers true, and the store reads as empty. The receipt side works with a marks database that did not exist. Flushes running beside a localforage version upgrade of the same database all finish, with every record intact.
- If IndexedDB cannot be opened at all, localforage falls back to another driver and the flush fails each time. That is known limit 3, and "Keep this PC's data" is the way out (T23).
- Not shown by execution: real browser engines.

**3. A single failure that still uploads old values, loses data or blocks Sync: none found.** The remaining cases need two failures or are limit 1. One more two-step case for limit 4, no action needed: "Keep this PC's data" on a question about a second, unfinished pull does not run the check first (`recoveryQuestion`). It needs a lost first restore *and* an interrupted second pull that a backup or an unclear commit turned into a question.

**4. `reload`: no loop.**

- It is set only directly after a restore that replaced the store. The next run finds the store whole, tries only the release, and answers a plain `broken`.
- Probe P7, with the marks flush failing for good: `reload` in the first run, not in the second and third; released once the flush works; and a later cut is asked about.
- Its only reader is `withWriteBack`. `finishLanded` is the page's `keepLandedPage`, which locks the page and shows the restart screen, so nothing restarts by itself.
- In that case the result line says "... is still incomplete on this PC. Sync again.", although the store is whole and only not yet safe. Acceptable; see below.

**5. Tests.**

- Reproducers rerun in my own copy, new tests over the `origin/main` sources: 32 of 43 in syncReverted fail. With the one in syncHeld (read in `base-repro.txt`, not rerun) that is the claimed 33. T1, T2, T3 and T6 fail with `pushed` instead of a question; T4, T5, T7 and T8 with old or half contents. These are the stated reasons.
- The fake's power model is honest: one ordered batch for localStorage, one operation list per database, and `flushForage` makes only that database durable, which is stricter than the engines. It is also why T10 passes for the wrong reason (E1).
- Mutants rerun against whole test files, not only the named test:

| Mutant | Result |
|---|---|
| M2 settle after the advance | killed: T14 (3 writes not on disk), T13, T23, T24 |
| M5 receipt before the values | killed: T3 with 1 to 3 writes (`pushed`), the T3 guard, T14 (last key), T13, T23, T24 |
| M11 write-back releases without settling | killed by T8 and the new syncHeld test; **not** by T10 |
| M20 removal before the entry | killed: both E1 tests, expected receipt gone |
| X1, X2, X4 (mine) | survive: E1, E2, E3 |

**6. Titles.** True for a half-written, a changed and a lost store: the question comes only when the store differs from the synced copy, and "may be older or incomplete" claims no more than that. They use the same two terms as the choices below ("This PC's copy", "Synced copy") in all 8 files, and they do not contradict "The synced copy is no longer available." I read the 7 locales against the English and against their own `storeMine` and `storeSynced`; the meaning and `${store}` are kept. This is my reading, not a native speaker's check.

**7. PR body.** Apart from E4, no false claim found. The six limits match the plan and Gate 1.

## Non-blocking improvements

- Limit 3 could add: a store waiting for its repair is reported as incomplete at each Sync until it can be saved safely. The plan's risk 3 says it, the body does not.
- The head comment of `syncRun.ts` has one line of about 150 characters (the "is held" paragraph).

## Simpler path

None found. The receipt is needed only because localStorage cannot be flushed. Moving the plugins' localStorage values into IndexedDB would remove it, but it changes a store that plugins and upstream use, which is a larger risk than this check.

## Not checked

- `pnpm check`, build and the full suite (CI). The type check with 0 errors is the coder's claim.
- Rows W1 to W3, a real WebView2, a power cut, LevelDB's log switch, Android.
- M1, M3, M4, M6 to M10, M12, M14 to M19 and M21 were not rerun. Of the saved outputs I read those of M2, M5, M11 and M20.
- The engine sources behind ENGINE-FACTS were taken as Gate 1 accepted them.

## Artifacts

All under `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncrevert/scratch/gate2`:

- `copy/`: source copy with my probes `src/ts/drive/sync/tests/gate2.test.ts` and `src/ts/drive/tests/rtb/gate2real.test.ts`. Its `node_modules` junction was removed with `rmdir`; the real folder is intact.
- `run.mjs` (mutants), `out-*.txt` (outputs), `save/`.
