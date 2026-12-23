# S4a-2 part d4 implementation report

Status: DONE (with the deviations below). Worktree RisuTanium-sync4a, HEAD 3efe3952e, S4a-2 uncommitted. No git writes.

## Files
Production: new `src/ts/drive/sync/pullTree.ts` (344 lines); edits `src/ts/storage/store2/format/frame.ts` (`frameHeaderStatus`, `FrameHeaderResult`; `decodeFrame` calls it), `src/ts/drive/sync/inlayPlain.ts` (`decodeInlayHead`, `InlayHead`; `decodeInlayPlain` calls it), `src/ts/drive/sync/syncPush.ts` (`buildAll` renamed and exported as `buildLocal`; new exports `localOidOf`, `LocalRun`, `LocalRef`, `LocalOid`; private `hashLiteral` shared by `buildLocal` and `localOidOf`; `pushInSession` calls `buildLocal`).
Tests: new `tests/pullTree.test.ts` (286), new `tests/syncPull.test.ts` (219), edited `tests/inlayPlain.test.ts`.
`git diff --numstat` (tracked): inlayPlain.ts 32/17, syncPush.ts 57/15, tests/inlayPlain.test.ts 42/1, frame.ts 26/9. Pre-existing edits: none in these files (tree was clean at start). LF everywhere (file(1) checked, ASCII).

## API built (pullTree.ts)
- `walkTarget({native, token, root}) -> {status:'ok', tree: TargetTree} | {status:'stopped', stop: PullTreeStop}`.
- `TargetTree`: `tree` (read tree objects, role parent|bucket|omitted-list), `leaves` (leaf-position oids, never a tree object), `assets`/`inlays` (`{ref: key|id, oid, size}` per bucket item), `sides` (`{ref: id, oid, size:null}`), `omitted` (the list's items).
- `PullTreeStop {code: newer|missing|damaged|internal, detail?: unreadable|invalid, discard, oid, reason}`; `newer` has `discard: true`. Caller adds device fields.
- `frameStop(bytes, oid, {head?})`: maps `decodeFrame` / `frameHeaderStatus` to the stop (too-new -> newer+discard; damaged -> damaged/invalid), for the leaf arms (T7/T8) the later part wires.
- `decodeInlayHead(prefix) -> {ok, meta, bodyAt} | {short, need} | {invalid}`.
- `localOidOf(run, {kind:'asset', key, size} | {kind:'inlay', id}) -> {ok, oid, size, literal} | {unreadable|too-large}`.

## Red evidence (before production change)
Command: `node node_modules/vitest/vitest.mjs run syncPull.test.ts pullTree.test.ts inlayPlain.test.ts` -> pullTree.test.ts and syncPull.test.ts: `Cannot find module '../pullTree'` (suite compile failure, behaviour absent); inlayPlain.test.ts: 4 failed, `TypeError: decodeInlayHead is not a function` (7 old tests passed). Full output kept in the session scratchpad (red.txt).
## Green evidence
- the three files: 3 files, 44 passed (then 78 passed with the formatFrame test in the mutant run set; pullTree.test.ts 22 tests after the added rows).
- `vitest run src/ts/drive/sync src/ts/storage/tests/store2/formatFrame.test.ts formatGoldenVectors.test.ts formatRefCodec.test.ts`: 24 files passed, 698 passed, 9 skipped (S3 and S4a-1 suites unchanged; S4a-FRAMEHEAD guard).
- `NODE_OPTIONS=--max-old-space-size=8192 pnpm check`: exit 0, 0 errors, 9 warnings (all pre-existing: svelte state_referenced_locally in fixtures, tsconfig overwrite notes).
- No Rust touched; no cargo run.

## Mutants (scratch, applied to the file, run, restored; sources diffed back identical)
Test set: syncPull, pullTree, inlayPlain, formatFrame. All KILLED except two listed.
MA47 (too-new parent -> damaged) killed; MA47b (newer without discard) killed; MA75 (parent damaged -> ok) killed; MA75b (-> newer) killed; MA92 (non-parsing parent as empty) killed; MA41 (bucket parsed once per oid) killed after adding the inlays-slot copy row (first version survived: the test only had the invalid slot first); MA21 (oid mismatch ignored) killed; MA21b (count mismatch ignored) killed after changing the test to drop the last reply (first version survived: slice(1) hit the oid check); newer-not-preferred killed; deferred dropped killed; batch cap ignored killed after adding the 600-shard row (first version survived); leaf-at-parent-position and tooLarge-as-leaf killed; MA33/MA74 (frameHeaderStatus too-new -> ok; header CRC skipped) killed; frameStop head/whole swaps killed; MA73 (frame damaged -> null) killed; MA34 (inlay head canonical check skipped) killed; decodeFrame length check dropped killed.
SURVIVED, equivalent: MA34b (`v !== 1` check removed in `decodeInlayHead`): the canonical re-encode writes `v:1`, so `v:2` still fails there; the same redundancy exists in the original `decodeInlayPlain`, kept as is.

## MC-329 table per row
| Row | Arm built here | Met |
|---|---|---|
| S4-TOONEW | parent arm (shard header fmt+1, codec, reserved byte, unknown unit type, too-new manifest): newer + discard; precedence over a damaged tree object (MA47, newer-first) | met |
| S4-TOONEW | leaf <= cap and leaf > cap arms: the pure mapping (`frameStop` plain and `head`) met; the end-to-end `pullPrepare` arm (locate, read, close assertion on the fake, no `pullBegin`) | NOT met here: needs syncPull.ts (later part) |
| S4a-FRAME (c),(d) | parent bad payload CRC, bad magic, ok frame with non-JSON body, non-canonical child oid: damaged/invalid, discard false | met at `walkTarget` level; the `pullPrepare` close/no-pullBegin assertions go with syncPull |
| S4a-FRAME (a),(b) | leaf bad payload CRC, bad magic; head: bad header CRC, bad magic, fmt 0: damaged/invalid via `frameStop` | met at mapping level; end-to-end not met (syncPull) |
| S4a-FRAMEHEAD | existing frame, golden and ref-codec tests green after the extraction; head-status table tests added | met |
| T3 missing / damaged-unreadable / reply mismatch (S4-MISS, S4-DAMAGED, S4a-REPLY walk arms) | gone object, damaged object, wrong oid, short reply: missing / damaged-unreadable / internal | met at walk level |
| T9 head (S4a-BIG decode arm) | `decodeInlayHead` ok, short, invalid, body ignored | met (MA34 killed) |
| buildLocal/localOidOf | exported, no behaviour change | met: all S3 push suites green, no new test |
Walk extras covered: per-ref bucket check (MA41), deferred requeue, PULL_OID_BATCH batching, omitted list read/invalid/missing, leaf at a parent position and `tooLarge` at one are leaves, plan items equal the real push's `build.assets/inlays/sides` (real producer via `plainWorld`).

## Deviations and assumptions
1. Leaf frame judging (steps 1.7/1.8, `locate`, `read_objects`, `leaf_head`) is not in the write list, so only its pure mapping (`frameStop`) is built; `syncPull.ts` must call it with `{head: true}` for leaves above the cap and add device fields and the discard close.
2. `buildLocal` is `buildAll` exported under a new name; the push's table rule and `RebuildSignal` loop stay in `pushInSession` (the class is private and thrown only by sealing, never by the build). The pull's caller reimplements the table rule; it cannot catch `RebuildSignal` from `buildLocal`, which does not throw it.
3. `localOidOf` takes the listed size for an asset (hash-named assets have no read; the oid carries it). The literal path is one `hashAssets` request per call; `buildLocal` still batches by 64.
4. `tooLarge` at a parent position is treated as a leaf at a parent position (nothing to walk); `tooLarge` for a bucket/list is `damaged/invalid`. Plan text silent; flag for Gate 2.
5. Several stops in one walk: a `newer` one wins, else the first met; the walk reads on after a failure. A reply count or oid mismatch ends the walk at once as `internal`; a batch that is wholly `deferred` is `internal` (guard against an endless loop).
6. `decodeInlayPlain` no longer re-encodes the whole plaintext; head canonical check plus verbatim body is equivalent (existing inlay tests green).
