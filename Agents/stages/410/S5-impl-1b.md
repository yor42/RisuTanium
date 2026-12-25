STATUS: PARTIAL

## Summary

Identity: session=71be89b1-4d27-55cd-b8d8-2dda581ee364, agent=a7580545f6d88785d, role=sonnet-coder, dispatch sync5-impl1b.

The TypeScript wrappers, classifiers, record parser, fake, `ts.s5` producer and `rust.s5` consumers are written. Nothing is staged or committed.

Blockers:
1. `impl1a\vectors-ready` never appeared (waited about 60 minutes, last checked 2026-12-25 00:13). `impl1a` has no `test.log`, only `run1.log`. So `syncVectors.json` and `src-tauri` are untouched by me.
2. BLOCKED NEEDS GRANT: 9 tests fail in three files outside my scope (`syncPushRows.test.ts`, `syncPullRows.test.ts`, `syncSession.test.ts`).

## Changes per seam row

Files under `C:\Projects\RisuTanium\.claude\worktrees\sync5\src\ts\drive\sync\`.

| Row | Production | Fake |
|---|---|---|
| N25 push_begin over/mark | `syncNative.ts`: `pushBegin(token, snapId, choice?, over?, held?, mark?)`, `encodePushBegin`, raw body with `x-risu-token`. `baseRecord.ts`: `pushBeginRefusal` | `pushBegin` uses the shared classifier; aside copy, stage delete, `flushOwed`, `mark`, `held` |
| N26 pull_begin | `PullBeginBody.choice/over/held`, `pullBeginRefusal(read, view, over?)` | `pullBegin` |
| N27 | `choiceDrop`, COMMANDS in `syncSession.ts` | `choiceDrop` |
| N28 | `pullLanded(token, mark?)`, `encodePullLanded`, raw body | `pullLanded` |
| N29 | none | `pullAdvance` |
| N30 | `heldSide`, `encodeHeldSide`, `HeldSide`/`HeldSides`, COMMANDS | `heldSide` |
| N31 | `over: 'damaged'` | aside copy kept as a list |
| N32 | `PullCommitting.supersedes`; `BaseInfoSummary.supersedes` | committing, uncommit, `pushAdvance` |
| N33 | `firstSeen` on root/problem replies, `ViewReply.markerCopies` (required members) | sightings, damaged indexes, `markerCopies` |
| N34 | none | `pullFlush` |
| N35 | none | `hashAssets` phase check |
| publish root / push_begin preconditions | none | `pushPublishRoot` body checks; `pushBegin` not-fast-forward and needs-choice |
| record parsing | `baseRecord.ts`: `heldSides`, `mark`, `supersedes`, pending `mark`, with Rust's bounds; a pull pending with `mark` or a push pending with `supersedes` is damaged | `readOfRecord` |
| C6 | none | `stopStale` refuses `order` without a run view, before its other checks |

## Tests per row

- `baseRecord.test.ts`: the S5 record members (empty values, bounds, malformed forms) and the `over`/push classifiers (N25, N26).
- `syncNativePull.test.ts`: token-only bodies (N27), raw bodies (N25, N28, N30), optional members (N26, N32), view reply members (N33).
- `syncVectors.test.ts`: `ts.s5` producer (`bodies.pushBegin/pullBegin/pullLanded/heldSide/pullCommitting`, each `{body, value}`), and consumers for `rust.s5.decisions` (DS24 to DS48, DS32m, DS48b) and `rust.s5.replies` view, flush and base_read (N25 to N35).
- **The consumers have never passed or run against real data**: `rust.s5` is absent.

## Verification

Command form, from the worktree root: `node node_modules/vitest/vitest.mjs run <up to 5 files> --maxWorkers=2`.

Last results per batch:

| Batch | Files | Result | When |
|---|---|---|---|
| 1 | baseRecord, buckets, inlayPlain, localState, portable | 104/104 pass | before the S5 additions |
| 2 | pullClasses, pullCommit, pullCommitHold.svelte, pullDurability, pullRecovery | 216/216 pass | before the S5 additions |
| 3 | pullTree, pullWriteSet, snapshotRoot, stateDigest, syncDet | 62/62 pass | before the S5 additions |
| 4 | syncKeys, syncNativePull, syncPull, syncPullRows, syncPush | 300 pass, 3 fail (syncPullRows) | before the S5 additions |
| 5 | syncPushRows, syncRecovery, syncSession, syncSides, syncTable | 111 pass, 6 fail (4 syncPushRows, 2 syncSession) | before the S5 additions |
| 6 | syncView, tips | passed | before the S5 additions |
| final | baseRecord, syncNativePull, syncVectors | 233 pass, 61 fail | after all edits |

All 61 failures of the final run are in `syncVectors.test.ts`: 60 are S5-VEC consumers (no `rust.s5`), and 1 is `S2-VEC producer (ts section) > the ts section regenerates equal to the committed one` (no committed `ts.s5`). Both are expected, but that is not proof the consumers are right. `baseRecord.test.ts` and `syncNativePull.test.ts` pass in that run. Log: `...\sync5\impl1b\final.log`.

Line endings: all 7 edited files are CRLF on every line. No added `any` type.

Not run: cargo, `pnpm check` (so TypeScript types are unchecked), build, mutants.

## Remaining work

1. After `vectors-ready`: read `impl1a\test.log`.
2. Write `ts.s5` (`SYNC_VECTORS_WRITE=1`, `syncVectors.test.ts` alone), then convert `syncVectors.json` back to CRLF.
3. Run the S5 consumers and fix fake or classifier mismatches.
4. Add to `src-tauri\src\sync_folder\tests_vectors.rs`, after `s5n_bodies_the_consumer_takes_the_documented_shape`:

```rust
#[test]
fn s5n_bodies_rust_parses_the_committed_page_bodies() {
    let committed = read_file().expect("syncVectors.json exists and parses");
    consume_ts_s5(&committed["ts"]["s5"]);
}
```

5. Show the old vector sections are identical against `impl1a\syncVectors.before.json`. So far I have not written the file at all.
6. Apply the grant below, then re-run all batches, `pnpm check` and the mutants.

## Amendment request (grant)

Cause: the C6 view check in the fake, and the fake's push_begin refusals, now match Rust; these tests relied on their absence.

- `tests\syncPushRows.test.ts` (4 failures): in the S4a-PUSHSTOP `beginPull` helper add `await native.view(token)` before `pullBegin`; in S4b-PUSHGATE add a view after each `sessionOpen`, before `pullCommitting`, `pullLanded`, `pullSideStarted`.
- `tests\syncPullRows.test.ts` (3): the two "a push pending whose root is (not) in the view" tests call `pushBegin` without a choice over a folder that now answers `not-fast-forward`; plant the push pending on `world.native.record` instead. In the "K6: a crash after the first asset" test add `await world.native.view(token)` before `pullDrop`.
- `tests\syncSession.test.ts` (2): "S4b-1: the six commit commands" and "S4b-D: pullFlush has a session wrapper" need `await native.view(1)` after `sessionOpen`.

Tests that relied on the missing view check (C6): the ones above; and, already fixed in scope, the `pulling()` describes (N16-N21 and S4b-D), the N16 empty session and the "pullFlush is order" test in `syncNativePull.test.ts`, `opened()` in `baseRecord.test.ts` and `syncVectors.test.ts`, and `pullWorld.recover` in the fake (used by `pullRecovery` and `pullDurability`).

## Deviations and notes

- The fake's `pushBegin` requires a run view only on the `over` branch. Rust requires it for every push_begin and repair_begin; C6 named `stop_stale` only, so this is left as before.
- `rootLinksOf` in the fake mirrors Rust `parse_root_body`; the shared classifier takes parsed links.
- The fake's `pushPublishRoot` with a wrong snapId is now `order` (was `bad-request`), as in Rust.
- The S4a vector reader expectation now includes `supersedes: []`; the S4b not-fast-forward special case in the vector test is removed because the fake models it.
- `pullRecovery.test.ts`, `pullRecovery.ts`, `pullCommit.ts`, `syncPull.ts`, `syncPush.ts` are unchanged.

## Line counts

Added lines in TypeScript: production 260, tests 778 (1,038). With 1a's 2,150: 3,188 of the 5,490 limit. The pending vector writes and Rust test add a few lines.
