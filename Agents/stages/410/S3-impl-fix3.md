DONE (no commit)

## Summary
Blocker A and B1 to B4 are fixed, and `discard` is passed for page-decided `newer` stops. Verification:
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync`: 18 files, 275 tests passed.
- `pnpm check`: 12281 files, 0 errors, 9 warnings, all pre-existing.
- Edited files are all still CRLF, counted with grep.

Grant note: my first Edit was denied until the parent registered the grant, then I resumed the same instance. I restored the scratch mutants with `cp` from my own saved copies of syncPush.ts, syncView.ts and syncSession.ts, once through the shell. Every restore was then checked with `cmp`, and the final state is byte-identical to the good copy.

## Files changed (all CRLF kept)
- syncPush.ts: Sealer (shared sealed map, `assets` request walk, `release`, `drain`, retry lists), the `drain()` calls after the inlay memory in `publishBuild` and `repairOwnTip`, `pushSnapshot` discard marking.
- syncNative.ts: `sessionClose(token, discard?)`; the invoke carries `discard` only when true.
- syncSession.ts: `SyncSession.discardOnClose()`; the close passes `discard: true` when it was marked.
- syncView.ts, baseRecord.ts: not changed.
- tests/syncNativeFake.ts:
  - `closes` log and an `onCall` observer;
  - a `failed` phase after a failed verify, which `pushBegin` and `repairBegin` accept, as Rust's `next_phase` does. The old fake stayed in `published`, which hid Rust's behaviour.
- tests/syncPush.test.ts, tests/syncPushRows.test.ts, tests/syncRecovery.test.ts, tests/syncSession.test.ts: new tests below.

## Blocker A
- Answers are no longer matched by position. Per request, `Sealer.assets` skips RETURNED answers whose oid is a known sealed prior and re-queues those priors. The first other RETURNED is the request's own end, and a non-RETURNED answer settles it. Leftover answers throw `internal`.
- One `sealed` map now serves `memory()` and `assets()`.
- A returned asset oid seen in the inlay `memory()` put goes to `assetRetry`, and a returned inlay in the asset put goes to `memoryRetry`. `drain()` sends them again after the inlay memory, in both publish and repair.
- Tests in syncPushRows.test.ts, describe "an abandoned pack in the asset put":
  - the Rust-faithful sequence `[OK P, OK Q, RET P, RET Q, RET A, RET B, OK C]`, asserting every key's bucket oid equals its own bytes' oid;
  - an inlay-put abandonment returning sealed assets, asserting they are sealed again.
- Red, shown by scratch mutants in the repository file and then restored:
  - positional matching: the first test fails, with B's key given C's oid;
  - memory settle that does not send assets again: the second test fails (`expected [] to have a length of 5`).

## B1 to B4 (each mutant run on the suite, then restored)
- B1, test "an ok root whose body is rts 2, or whose max is above this build, stops newer ...". Mutant MV1 (the `roots.some(status 'newer')` term dropped from `view.newer`): killed. It asserts the `newer` stop, no writes, no `recover`, the record byte-identical, and `closes == [{discard:true}]`.
- B2, syncRecovery.test.ts "S3-CRASH (recovery verify)": crash after the root of r2, a reused oid then damaged, recovery verify covers it, r2 is not adopted, and the next root supersedes it. Mutant MREC-empty-closure (`pushVerify(token, [])` in `recoverPending`): killed.
- B3, syncPushRows.test.ts "the root state covers only what the root carries ...": `root.state == localState(carried)` and differs from `pending.baseState` with a permanent omission. Mutant MST (`state: baseState`): killed.
- B4, syncPush.test.ts "the busy mark (D4.1) ...": `busyKinds()` includes `'sync'` and `isBusy()` is true inside every native call except `sessionClose`, and the mark is clear after a push and after a throw. Mutant MBUSY (`withBusy` removed): killed.

## discard
- Tests:
  - syncSession.test.ts: the close discards only when the work marked it.
  - syncPush.test.ts: a `newer` stop by `rts` or `max` closes with discard; a `PortableError('newer')` thrown in the build (the too-new local unit case) closes with discard; `base-damaged` does not.
- Mutants:
  - no discard for a thrown `newer`: killed;
  - no discard for a returned `newer`: killed.
- Rule: every page-visible `newer` stop discards, Rust-decided ones included. Rust already drops the write for those, so the extra flag is harmless.

## Omissions and notes
- Editorial findings E-1 to E-9 are not addressed (not in the brief).
- `Sealer.assets` treats the first RETURNED that is not a known sealed prior as the request's own end. A prior that Rust returns but this Sealer never recorded as sealed would be misread as the request's end. Every held object was answered ok through this Sealer, so that case does not arise.
- Rust-faithful abandonment is scripted in the tests by wrapping `putAssets` and `putObjects` and calling the fake's `abandon()`. The fake itself does not generate abandonment.
