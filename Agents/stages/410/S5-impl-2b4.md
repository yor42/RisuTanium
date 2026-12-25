DONE

## Summary
A sync error of `repairOwnTip` before a later run's S now ends the run `done`, `unchanged`, `superseding: 'pending'`. 442 tests in the 7 named files pass. Nothing committed. `pnpm check`, cargo and build not run (per brief), so types are unchecked by tsc.

## Change (src/ts/drive/sync/syncRun.ts)
- `Run.stillOwed` and `Run.publishOwed` are merged into one `Run.settleOwed(standing, choice)`, answering `'published'`, the standing to go on with at the tables (choice dropped), or the result that ends the run. `tables` calls it.
- One `try`/`catch` covers the repair, the re-read and `publishSuperseding`: no sync error propagates; `newer` is returned as the stop (discard is done by `syncRun` as before); any other sync error is `pending` with no table row and the record untouched.
- `choiceDrop` stays outside that `catch` (a drop is not a step of S), as before.

## Point 2: what follows the repair
It did not hold. The record was re-read for the table bytes on the publish path only; record, view and build were otherwise the pre-repair ones.
- Publish path: `publishSuperseding` reads record and view itself, so it was already right, except when the base table was unreadable at the start: the fallback encoded the pre-repair build's table, which could write rotted tails back.
- Drop path (`gone > 0`): the tables ran over the pre-repair standing. Case showing the difference: the repair drops a leaf's tail as rotted and the choice is dropped. The old build still trusts the old hash, so this run would judge the unit as unchanged, and a push in the same run would carry the old table; a new build reads the unit.
- Now: when anything was missing (`repaired + gone > 0`), `look` and `standing` run again before the publish or the drop. A run with nothing missing does no extra read.

## Rows
tests/syncRun2b.test.ts, S5-MAP2 (the red row is unchanged and green):
- `a repair that meets a newer version stops newer, discards, and leaves the superseding root pending`
- `a repair that throws something that is no sync error propagates it`
- `the Sync after a failed repair publishes the superseding root and leaves one tip`
tests/syncSupersede.test.ts, S5-S-REPAIR:
- `a repair that stops trusting a leaf: the sync and this PC are read again before anything is dropped or asked`. This is a call-order guard (`baseRead` and `view` between `repairEnd` and `choiceDrop`). The fake's `mismatch` does not change the stored value, so the judged result itself is the same either way.

## Falsification (syncRun2b + syncSupersede, 94 tests; each mutant alone, source restored)
| Variant | Red |
|---|---|
| pre-change `syncRun.ts` | 3: the red row (`stopped` instead of `done`), the next-Sync row, the read-again row |
| no `newer` arm | 1: the newer row |
| non-sync error swallowed | 1: the propagates row |
| no re-read | 1: the read-again row |
The newer and propagates rows also pass before the change (compatibility guards).

## Commands
All `node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, one at a time, after the memory check.
- syncRun, syncRun2b, syncRunAnswers, syncRunMarks, syncSupersede: exit 0, 5 files, 313 tests passed.
- syncUnfinished, syncHeld: exit 0, 2 files, 129 tests passed.
- Scratch logs and mutant script: %TEMP%\risu-b715\sync5\impl2b4

## Deviations and notes
- The re-read condition is "anything was missing", a little wider than the plan's "the repair wrote something": a repair can seal a pack under another oid and report only `gone`.
- A `sed -i` of mine stripped the CRs from tests/syncSupersede.test.ts; restored before any test run. All three files are CRLF on every line.
- A first pre-change comparison used a backup taken after my first edit and was invalid (24 red). The table above is from the rebuilt pre-change source.
- Any note that names `stillOwed` or `publishOwed` now means `settleOwed`.
