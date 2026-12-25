STATUS: BLOCKED NEEDS GRANT (one existing assertion; everything else of part 1 is done)

# #2585 commit 2a, part 1 (pure half)

## Summary

- `syncAsk.ts`, `syncCases.ts`, `syncCases.test.ts` written (95 tests pass, S5-SHOWN with 0 violations). All nine sentences of C9 are in the fake, with one test each in `syncNativePull.test.ts` (C8's `pullDrop` half was already there). Nothing committed or staged.
- Blocker: 2 rows of `tests/syncPullRows.test.ts` are now red (S4-DAMAGED "a bucket and a leaf at or below the cap" and "a leaf above the cap that the head read cannot open"). The file is outside my write list.
- Type check was not run (`pnpm check`, tsc and build are excluded by the brief). TypeScript validity of the new files is unverified.

## Amendment request

role sonnet-coder. File: `C:\Projects\RisuTanium\.claude\worktrees\sync5\src\ts\drive\sync\tests\syncPullRows.test.ts`.

- Failure: `expectNothingWritten` asserts `world.native.record` equals the record before, which is `null` on a PC that never synced. It now is `{ base: null, pending: null, verifyFailed: [] }`.
- Cause: C9 "a read that finds damage makes a record". This is what Rust does: `run_read_objects`, `leaf_head` and `stage_objects` call `persist_view_state`, which creates a fresh record when missing, and an ordinary close writes it (`session.rs` `persist_view_state`, `flush_base`). Source read, not run.
- Smallest correction: in `expectNothingWritten`, replace `expect(world.native.record).toEqual(before.record)` with

```ts
    // A read that found damage makes a record with nothing in it, which a plain close writes.
    const recordLeft = before.record ?? (world.native.bad.size > 0 && world.native.record !== null ? { base: null, pending: null, verifyFailed: [] } : null)
    expect(world.native.record).toEqual(recordLeft)
```

- Evidence: applied by load-time transform only (file untouched), `syncPullRows.test.ts` passes 156 of 156.

## Exports

`syncAsk.ts` (types and pure functions):
- `SyncCase`, `KeyedCase` (all but `empty-publish`, what `key` can hold).
- `SyncWarnings`, `OwnState`, `TipRelation`, `TipChoice`, `SyncTarget`, `StoreChoice`, `StoreAnswer`, `BrokenSync`, `UnreadableSync`: the ask's members.
- `SyncDiff` (only `{ unlisted: true }` so far; 2c widens it), `SyncCount` (C4), `SyncAsk.diff` keyed by snapId (C3), `SyncAsk.counts`.
- `SyncFingerprint`, `SyncAsk`, `SyncAnswer`, `KeyFacts`.
- `keyOf(facts)`: canonical JSON of case, base, sorted tips, pull id and phase (unfinished-pull cases only), mark, four warnings, stores.
- `SyncChoice`, `parseChoice(value: unknown)`: null unless it is a choice this build writes.

`syncCases.ts`:
- `CaseRoot` (`ViewRoot` fits), `BaseLinks` (`BaseInfoSummary` fits), `PullFacts`, `Relation`.
- `relationOf`, `ownStateOf`: tip relation and own root state.
- `tipChoices(kept, base, broken)`: every current tip as an ask lists it.
- `unreadableOf(roots, now)`: the `arriving` rule (7 days and 2 runs).
- `restoredSince(record, mark, signal)`: restore by recorded mark, else the signal over a base.
- `warningsOf(facts)`: gates `restored` and `table` on something to publish; `ownUnreadable` is added by `askOf`.
- `choiceValid(choice, kept, lineage)`: `lineage` is that of the root to be published.
- `judgeChoice(facts)`: D9, `resume` / `keep` / `drop`.
- `Loser`, `supersedingSet(losers, ownIds)`: rule (b').
- `rootSupersedes(verifyFailed, x, inherited)`: the 256 cap of a new root.
- `ChoiceFacts`, `RecordedChoice`, `choiceFor(facts, answer)`: the only place a choice, losers and X are built; null when the answer records none.
- `TableFacts`, `TableOutcome`, `tableT(facts)`: `first-push` / `unchanged` / `push` / `pull` / `ask` / `internal`.
- `overOf(read, 'push-plain' | 'push-choice' | 'pull')`: `{ over? }`, or null for a begin that must not be made.
- `phaseOf(pending)`.
- `AskFacts`, `askOf(facts)`: the whole ask with options, `target`, `own` and fingerprint.
- `emptyPublishAsk(followed, counts)`: C4; same fingerprint, `target`, `own`, `stores`.
- `answerStands(answer, ask)`: whether an answer acts on this ask.

## Test rows

Done here (all in `syncCases.test.ts`, describes named by row):
- S5-CASES (every row of Table T, warnings on T1/T4, impossible combination, own verify-failed roots through `ignoredRoots`).
- S5-TIPS(a, b, d, e, f), over links that go through `encodeRoot` and `classifyRoot`; `supersedes` computed with `rootSupersedes`.
- S5-CAP, S5-VALID, S5-ROLLBACK, S5-ROLLEDBACK, S5-UNLINKED, S5-OWN, S5-JOIN, S5-DAMAGED.
- Pure halves of S5-WARN, S5-MAYBE, S5-CHOICE, S5-CHOICE-RESTORE, S5-CHOICE-TABLE, S5-STALE; plus `overOf`, `choiceFor`, unfinished-pull ask shape.
- S5-SHOWN: the plan's dimensions, between 30,000 and 40,000 folders, over 50,000 accepted answers, all 16 cases, no random part, about 0.6 s. Case comes from `tableT`, the accepted answers from `answerStands`.

Waiting for part 2 (need `syncRun` / `publishAs`):
- S5-CASES (a) to (c) through a real failed verify and push; S5-LIN256 (writer cap); S5-SETUP2.
- Run halves of S5-CHOICE, -RESTORE, -TABLE, S5-WARN, S5-MAYBE, S5-STALE.
- S5-ANSWER, S5-BIN, S5-MARK, S5-PUBLISH-SAME, S5-REPAIR, S5-OWNTIP, S5-OVER-ONCE, S5-KEEPMINE, S5-RECFULL, S5-EXPECT, S5-MAP, S5-PLAIN.
- The `overlapped === false` assertions of C9's last sentence.

## Mutants

Load-time transform through a scratch config (`impl2a1\vitest.mut.mjs`, `mutants.json`); each applied alone, each confirmed applied, 0 setup errors, all red by failing tests:
- S5-SHOWN: MS75, MS76 (a: only offered tips; b: `own` silent about an absent root; c: `settles` empty), MS80. MS75 and MS80 also red in the `finish` unit test; MS76 a to c are red in S5-SHOWN or in the target rows (c's first four listed reds are unit rows; its total is 6 failed).
- Pure rows: MS11, MS12, MS13, MS14, MS15, MS16, MS18, MS22 (three), MS54, MS57 (three), MS58, MS59, MS70.
- DESIGN: M14, M19, M20, M22, M38, M39, M54, M55, M58, M71, M75, M90; plus one "not one id per loser in turn".
- C9: seven, one per changed behaviour, each red in exactly its own test (rerun after the last fake change).

Not run, run-level: MS17, MS19, MS20, MS21, MS23, MS24, MS40, MS42, MS55, MS56, MS60, MS62, MS63, MS64, MS66, M40, M88, M89.

## Commands and results

`node node_modules/vitest/vitest.mjs run <files> --maxWorkers=2`, one at a time, memory checked first. Final run of all 29 files in `src/ts/drive/sync/tests` (6 batches, log `impl2a1\all.log`):

| Batch | Files | Tests |
|---|---|---|
| 1 | 5 passed | 104 passed |
| 2 | 5 passed | 216 passed |
| 3 | 5 passed | 142 passed |
| 4 | 4 passed, 1 failed | 344 passed, **2 failed** (the two rows above) |
| 5 | 5 passed | 115 passed |
| 6 | 4 passed | 236 passed |

## Lines added

- Production: 771 (`syncAsk.ts` 199, `syncCases.ts` 572).
- Tests: `syncCases.test.ts` 960, `syncNativePull.test.ts` +117; fake +77 / -21.
- About 1,925 of the 6,200 for 2a. All my files are CRLF.

## Pre-existing and concurrent edits

`Agents/stages/410/S5-dispositions.md` shows one changed line (the "Rust in PR CI" bullet). It is not mine and I left it.

## Readings I took (check them; none changes what a ruling supersedes)

1. `mixed`, `use`: the plan says `use` is part of `tips` and names a current tip, but 2b item 2 finishes from the local stage also when the interrupted sync has left the folder. So `options.use` is the target when it is a tip, else empty, and `answerStands` takes `use` of the target id either way. 2b should settle how S7 learns of it.
2. X over a replaced pull takes the target's recorded `supersedes` as well as its lineage, for `use` and `mine` (rule (b'); E2's wording names only the lineage).
3. `use` over a kept Publish push choice does not add that choice's ids; only a replaced pull's choice ids are added (2b item 3).
4. Two or more tips, all older, with a readable own root (no row covers it): `competing`.
5. `supersedingSet`: in each turn a loser gives its next id not already taken.
6. `judgeChoice`: a `theirs` choice is `drop` without the notice (the 2a rule); 2b replaces that branch.
7. Exports beyond the brief's scope list: `answerStands`, `restoredSince`, `unreadableOf`, `rootSupersedes`, `emptyPublishAsk`, `phaseOf`.

## What part 2 must know

- `askOf` takes facts read after the run's last write. It wants `view.kept`; `unreadable` needs `firstSeen` from `view.reply.roots` (`ViewRoot` has none).
- `tableT`: `dirty` includes a changed held store; `plainPush` is only a push pending without a choice; `broken` is the snapId broken in this run.
- `publishAs` takes X from `choice.supersedes` and passes it through `rootSupersedes`.
- `overOf` null means stop `internal` before the call. `choiceFor` accepts `use` on any case; the 2a rule that stops `internal` outside `diverged`, `superseded`, `unlinked` is the run's.
- Fake: a republished damaged oid leaves `damaged` at once but reads stay damaged and `bad` until the next view (a verify takes one). A view or a damaged read can make a record.
- Fake leniencies seen and left, not in C9: `heldSide` removing an absent entry still saves view state; `restart()` (a crash) keeps a record only a view made.
