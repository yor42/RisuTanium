[REJECT]

# Gate 2 r1: S4b-2 (TS sync steps plus the Rust stage-length request), #2584 / #410 stage S4b

Reviewer: opus-reviewer, fresh instance, read-only on the repository. Dispatch `sync4b-g2-2r1`.

## Summary

The commit phase (b1-b9, W1, W2) and recovery (r1-r4) follow PLAN-S4b r3a closely, the durable order is right at every crash
point I traced (K20-K36), no store2/.bin/.rtb file is touched, and the full sync suite, `pnpm check` and the Rust sync rows pass.
Four SUBSTANTIVE findings, all small and local, none plan-level:

1. (defect) The new stage-length request that replaced `locate` in recovery (deviation A1) turns a stage `io` into an
   uncounted `io` stop: the replacing item is never counted by N20, so G-s never offers Keep mine, and an `io` on the left-out
   list's length blocks the MC-15735 finish. Executed probe: three recoveries, `failed` stays undefined, no offer.
2. (verification-gap) Four branches survive mutation, one of them the plan-required MB37: the b3 re-hash of replacing
   assets/inlays under the hold (R10), the r3 `commitDurable` throw arm (R02), the target side values in `baseStateAfter`
   (R29), and the landed-page refusal of a pull before its flush (R35 = MB37).
3. (verification-gap) The required row S4-SIDES/S4-GRANTS (post-commit half: device-local ids never applied, approvals and
   device-local stores byte-identical after a whole pull, AS7) is not written; the hand-back checklist says it is.
4. (verification-gap) The plan-required MB27 survives in its harmful form (`finish(item.ref)`): the pull world's fake writer
   overwrites where the `PieceWriter` contract keeps the existing value, so S4-LITERAL cannot see a silent non-replacement.

Orchestrator questions (a)-(c) are answered in "Judgements on the named deviations". Editorial notes follow the findings.

## Findings

### F1 SUBSTANTIVE (defect; fix-in-this-PR; plan-level: no) - a stage-length `io` in r4 is never counted and blocks the finish

- Governing contract: PLAN-S4b T20b ("`stage_read` after b5 (b7, r4): `missing`/`damaged`/`io` -> failed item, cause `io`
  (MC-15732), counted by N20 in recovery"); G-s / MC-15731 (offer Keep mine at two); MC-15735 (an unreadable left-out list:
  finish anyway, `omittedUnreadable: true`). The length request is a `stage_read` (chunk `u32::MAX`, pull.rs `STAGE_LEN_CHUNK`).
- Input / reachable state: a landed pending pull (K24-K28) whose stage file for a replacing item (or for the `omittedList`)
  answers an open error other than NotFound (Rust `stage_plain_len` -> `io_err` -> `StageReadErr::Io` ->
  `SessionCode::Io`, stage.rs:265-271 and pull.rs `run_stage_read` length branch), e.g. a permission or sharing error.
- Observed: pullRecovery.ts:172-185 `lengthsOf` calls `session.native.stageLen` with no handling, so the `SyncNativeError('io')`
  escapes `landed()` and `pullRecover` turns it into a plain `io` stop (pullRecovery.ts:58-66). No N20 is written and the G-s
  check (pullRecovery.ts:238-244) is never reached. The same file read through a chunk (`stagePieces`, pullCommit.ts:186-195)
  maps `io` to `StageReadFailure`, a counted failed item. For the left-out list, the length `io` stops before `landedPhase`, so
  MC-15735's "finish anyway" does not hold for that cause.
- Executed (scratch mirror, probe `zzReviewProbe.test.ts`): kill after `pullLanded`, `failAt('stageLen', 'io')`, three
  recoveries -> `[{"code":"io"},{"code":"io"},{"code":"io"}]`, `failed` undefined, no `offer`. Control: the same with
  `failAt('stageRead', 'io')` -> first recovery `io` with the item `failed`/`io`, second recovery `offer: 'keep-mine'`, `failed=2`.
- Expected: the same outcome as a chunk-read `io`: a failed item (cause `io`) counted by N20, offer at two; for the list, the
  finish with `omittedUnits: null, omittedUnreadable: true`.
- Affected scope: recovery only (in-run b1/b7 take lengths from `prepared.plainLens`). Severity: a persistently unreadable stage
  file leaves the landed pull in an `io` loop with no Keep mine way-out; push stays `pull-pending`. Nothing is overwritten.
- Origin: introduced by c1's A1 change (the earlier `locate` path had the same shape, impl-2c1 "Observation"); not covered by
  any row: the A1 row and the k2 row exercise `missing`, not `io`.
- Smallest correction: in `lengthsOf`, treat a `SyncNativeError` with code `io` like `missing`/`damaged` (leave no entry), so
  `plainLenOf` answers null and the item becomes a counted `StageReadFailure`; session codes (`busy`, `session-gone`) still
  propagate. Add rows: r4 with `failAt('stageLen','io')` counts one and offers at two; k2 arm with the list's length `io`
  finishes with `omittedUnreadable: true`.
- Closure condition: both rows pass and fail against a mutant that re-throws the `io` from `stageLen`.

### F2 SUBSTANTIVE (verification-gap; fix-in-this-PR; plan-level: no) - four safety branches survive mutation (one is MB37)

- Governing contracts: b3.2 (PLAN-S4b: "re-hash ... every replacing asset/inlay (`localOidOf`) against its `preOid`. Any other
  value: stop `changed`"), T27, AS2/AS3 ("never a silent overwrite"); I23 (`landed` only after the commit key is known
  flushed, r3); b1.5 / AS1 (`base.state == baseStateAfter == local digest`; sides: "the target's map for synced ids"); b0 / AS6 /
  MB37 ("landed page: pull flushes -> S4b-LANDEDPAGE").
- All four executed in the scratch mirror against the eight S4b-2 test files (388 tests); each survived with 388 of 388 passing.
  - R10: pullCommit.ts:503 `if (now !== item.preOid)` -> `if (false)`. Under the mutant a literal replacing asset saved between
    the decision and the hold no longer stops `changed`; an asset save does not move the store2 commit key, so `saved` does not
    catch it, and b7 writes the target over it (R7 accepts that window only between b3 and b7). MB36 pins only the side arm.
  - R02: pullRecovery.ts:133-135 `catch { durable = false }` -> `durable = true`. Under the mutant a throwing re-flush in r3
    writes N18 for a commit not known flushed (the in-run twin R01 is killed).
  - R29: pullCommit.ts:299 `const text = target !== undefined ? target : prepared.pre.sides[id]` -> `prepared.pre.sides[id]`.
    Under the mutant a pull that replaces a synced side records `base.state` with this PC's old side value, so after the pull
    `base.state` differs from the local digest: the next Sync sees "this PC changed" (a spurious publish, or an ask instead of
    a fast-forward on the next pull). No row compares `base.state` with the local digest after a side was replaced (the
    S4-EQ/E2E digest checks use targets whose sides equal this PC's).
  - R35 (MB37 as the plan words it): syncPull.ts `runPull` checks `pageHoldsLandedPull()` after `await input.deps.flush()`
    instead of before `withBusy`. In a landed page the real flush (`saveFirst`, storeRestore.ts:72-94) then waits up to its
    bound behind the closed write lock with the "saving" wait dialog before answering `restart` (AS6: "without waiting"). The
    pull-side LANDEDPAGE rows (pullCommit.test.ts:255-265, 462-470; syncPullRows.test.ts:1901-1911) assert no native call,
    not "no flush"; the push arm does assert `push.flushes === 0` (R20 killed). MB37 is not in any hand-back mutant table.
- The code itself is right in all four places; the branches are unpinned, so a later change can drop them silently.
- Smallest correction: an S4-HOLDLATE/S4-AUTHBASE arm where a replacing literal asset (and one replacing inlay) is rewritten
  between the decision and the hold (stop `changed` naming `asset:<ref>` / `inlay:<ref>`, nothing committed, lock released);
  an S4-INTERRUPT(f2) arm with `commitDurable` throwing in r3 (`unconfirmed`, N18 not written); a side-landing row asserting
  `localState` of this PC after the pull equals the recorded `base.state`; a pull-side LANDEDPAGE arm counting `deps.flush`
  calls (0) next to the "no native call" assertion.
- Closure condition: R10, R02, R29 and R35 (exact mutants above) each fail at least one row.

### F3 SUBSTANTIVE (verification-gap; fix-in-this-PR; plan-level: no) - S4-SIDES / S4-GRANTS post-commit half not written

- Governing contract: PLAN-S4b Required tests row "S4-SIDES / S4-GRANTS | sides after commit, base after sides; device-local
  ids never applied; approvals byte-identical | G | recording `applySideAction`", assigned to S4b-2 by the Commit map ("every
  other row of Required tests: S4-*"); AS7; DESIGN I8 and S4-GRANTS ("the five approval stores and `ui-prefs`,
  `plugin-permissions`, `connection-keys` are byte-identical"), X13 (security class).
- Observed: no S4b-2 test asserts device-local or approval stores after a pull that lands. Grep over the new and changed tests
  for `approval`, `GRANTS`, `S4-SIDES`, `device-local`, `ui-prefs`, `plugin-permissions`, `connection-keys` finds only the S4a
  pre-commit row (syncPullRows.test.ts:1594, which runs `pullPrepareRun` and so never reaches b7) and the S4a classification
  rows (syncPullRows.test.ts:1079). "sides after commit" is pinned (pullCommit.test.ts:285-291); "base after sides" only
  indirectly. impl-2c2 "Checklist" states "S4-SIDES/-GRANTS: written+passing (parts a/b/c1)", which the tree does not bear out.
- Behaviour: structurally safe as written (b7 applies only `SYNCED_SIDE_IDS` entries of the replacing list, `writeSide` refuses a
  non-synced id, no approval clear is imported), so this is a missing guard, not a defect.
- Smallest correction: one whole-pull row (fast-forward that lands a replacing synced side) with populated device-local sides
  (`side.ui-prefs`, `side.plugin-permissions`, `side.connection-keys` stores in the fake) and the approval stores the fake
  models, snapshot before and after: byte-identical; and `pullSideStarted` before `pullAdvance` in the log.
- Closure condition: the row passes, and fails under a planted b7 write to a device-local store (for example an extra
  `applySideAction` restore for `side.ui-prefs`) and under a planted approval clear call.

### F4 SUBSTANTIVE (verification-gap; fix-in-this-PR; plan-level: no) - MB27 in its harmful form survives: the pull world's writer ignores the keep-existing rule of `finish(finalKey)`

- Governing contract: `PieceWriter.finish(finalKey)` (contract.ts:86-92): "With `finalKey` ... the value is stored under
  `finalKey` instead, unless `finalKey` already holds a value: that value is kept, the pieces are discarded and the call still
  resolves." PLAN-S4b b7.1 (`finish()` with no final key), F5, MB27 ("replacing asset finished with a final key -> S4-LITERAL").
- Executed: mutant R15, pullCommit.ts `await writer.finish()` -> `await writer.finish(item.ref)`: survived, 388 of 388 pass.
  In production that mutant is a silent non-replacement: the replacing asset already holds this PC's value, so `finish(key)`
  keeps it and resolves; W2 and N21 then vouch the target's oid for a file holding the old bytes, and the next push would
  publish the old value as an edit (the F5 failure).
- Cause: the pull world's writer added in this diff (syncNativeFake.ts `openWriter` -> `finish`, about the `const at =
  finalKey ?? key` line) always overwrites `at`, and logs `store:finish:<at>` for both forms, so S4-LITERAL
  (pullCommit.test.ts:278-283) cannot tell `finish()` from `finish(key)`. impl-2a2 killed MB27 only with the variant
  `finish(item.ref + '.tmp')` (a different key), which is not the harmful form.
- Smallest correction: make the fake writer follow the contract (with a `finalKey` that already holds a value: keep it,
  discard the pieces, resolve) and log the two forms differently (for example `store:finish:<key>` vs
  `store:finish-to:<finalKey>`); S4-LITERAL then fails under R15 (the asset keeps `OTHER_LITERAL`). Re-run the S4a rows that use
  the additive writer's `finish(key)`; they gain fidelity, not change meaning.
- Closure condition: R15 (exact mutant above) fails S4-LITERAL or another row.
## Editorial

- E1 EDITORIAL: pullRecovery.ts:57 says "a crash or a programming error propagates", but `pullRecover` (lines 58-66) turns every
  non-stop throw into an `internal` stop. The behaviour matches T29; the comment does not. (Same shape is fine in
  `pullCommitRun`, whose comment says "Every stop is a value".)
- E2 EDITORIAL: S4-INTERRUPT(l) is written with one marker from `openHeldBulk` and an ordinary resumed commit, not the plan's
  "bulk commit (60 units)". With a still-standing marker a resumed bulk commit (newUnits > 59) is refused `marker-present`
  (commit.ts:726-728: definite `refused`, N17, nothing written; safe direction), so the row's "resume completes over the
  standing marker" holds only for an ordinary resume. Record the deviation in the stage record; no code change asked.
- E3 EDITORIAL: the working copy of syncPull.ts is LF (1039 LF, 0 CRLF) while the checkout convention here is CRLF
  (`core.autocrlf=true`; HEAD blob is LF, every other tracked file in the diff is CRLF in the working copy). Git normalises on
  add, so the committed blob is unaffected; only the working copy differs.
- E4 EDITORIAL: impl-2c2's checklist overstates coverage (F3) and impl-2c1's A1 table lists "A1 recovery length ignores the
  status" as an equivalent survivor; with F1 fixed the `io` arm becomes a distinct, killable branch.

## Judgements on the named deviations

(a) A1 stage length from the stage header - ACCEPTED as a mechanism, with F1.
- Wire compatibility: `run_stage_read` parses the same 62-byte body; only chunk `u32::MAX` changes meaning. A chunk index of
  `u32::MAX` was "past the last chunk" for every real object (it would need an object of `u32::MAX` chunks), and no S4a or
  S4b-1 caller sends it: the TS readers start at chunk 0 and stop at `plainLen` (pullCommit.ts:186, syncPull.ts:850). Every
  existing `stage_read` request/reply family in `syncVectors.json` is unchanged; the diff adds only `rust.s4a.replies.stageLen`
  (two cases) and a third `ts.s4a.bodies.stageRead` body (decoded by reading the JSON diff). The Rust consumer runs that body
  through `run_stage_read` (`s4a_vec_rust_consumes_the_ts_section_when_the_page_has_produced_it` ok). No persisted format
  changes: the length is the existing `StageHead.plain_len`. A tampered header length only makes the later chunk reads answer
  `damaged` (`s4a_stage_read_answers_missing...` "a changed plainLen"), a counted failed item.
- Regression evidence: the A1 row ("recovery finishes from the stage when the folder index no longer lists any object, and asks
  no locate") is a real reproducer of the deviation: c1's captured red (scratch2c1\red1.txt: 1 failed of 32, that test) and
  my re-run of mutant R28 (lengths from `locate` again) below.
- "No folder read after step 3" now holds for r3/r4 (`lengthsOf` and `readStagedObject` read the stage only); r2's resume is a
  fresh step 1 by design.

(b) r2 drops instead of resuming after the additive phase - ACCEPTED (safe direction, no data lost); known-limitation line.
- Mechanism confirmed: `pre.state` is `buildLocal(...).state` before the additive writes (syncPull.ts:503, 558) and r2 compares
  a fresh `buildLocal` (pullRecovery.ts:109-110). The class is wider than a dangling inlay reference: whenever the referenced
  rule falls back to `mode: 'all'` (referencedSet.ts:219-221: a module stub, an unread character, a selection error), every
  listed asset counts, so any additive asset write flips the state and r2 always drops.
- Data: the drop is `pull_drop` (N5, sets `flushOwed`); nothing is replaced (r2 is `!committing`), additive files are the
  target's bytes at refs this PC did not hold, and the next Sync re-plans from scratch, finds them `equal`, and W1 flushes them
  because `flushOwed` is set. Cost is one extra Sync and the `interrupted` notice. Suggest one PR-body known-limitation line.

(c) Non-stop failures in recovery returned as `internal` - ACCEPTED (matches T29: "b6-b9, W2 and r3-r4 outside item writes:
hold kept, `internal`, base not advanced"). Recovery holds no hold, so nothing is leaked; the base never moves on that path
(N21 is the last await before `finishLanded`). The comment mismatch is E1. Advisory: the swallowed error object is not logged
anywhere, which will make an `internal` from the field hard to diagnose (non-blocking improvement below).

(d) S4b-1/S4b-D carry-overs: not reviewed here, as instructed.

## Checks against the changed contracts (traced, no finding)

- Crash/power loss hold..base advance: K20 (b1-b3/W1 stop: pending kept, nothing held), K21 (N16 after W1 answered `flushed`),
  K21b/K22 (b6 only after `judgeCommit` -> `commitDurable`; r3 re-checks durability before N18), K24-K28 (r4 per-item judgement,
  hash-named always rewritten, `sideStarted` exempt, mixed ask writes nothing), K29-K31 (b8 after W2; b9 last), K32 (W2 over the
  whole durable `pending.replacing`, done items included), K35 (`flushOwed` read by `readBase` at W1 after any drop). No path
  writes N18 before durability (in-run and r3), N16 before W1, or N21 before W2 with a non-`flushed` answer.
- W1/W2 write sets: W1 from `prepared.items` (additive, plus `equal` when owed; items moved to replacing are in `post`); W2 from
  the record. Vector side -> the tree entry; inlays -> meta plus current body key read after the write. A W1/W2 command code
  propagates as its stop (T23); W1 holds nothing, W2 keeps the hold.
- One store2 commit through the injected committer (`guardCommitter(committer, hold.busy).commit(read, {newUnits, build, label:
  'import', force: true, carry})`); no `commitStreamed`, no approval clear, no store2 file in the diff (`git diff --stat`).
- Replacing assets: `noteAndSettle`, `openWriter(key)`, `finish()` with no key (R14 killed; R15 survives, F4). Inlays: `withInlayLock` +
  `localOidOf` against the expected oid (R11 killed). Sides: N19 before `applySideAction`; first failure ends the loop (R12, R13
  killed).
- MC-15730 `omittedUnits` in-run and r4; MC-15735 `omittedUnreadable` for a missing/damaged/unparsable list (F1 excepted).
- Landed page: `pullRun` and `pushSnapshot` check `pageHoldsLandedPull()` before `withBusy` and `flush`; r2 answers `restart`
  before any write; r3/r4 take no hold and call no `deps.flush`; `commitDurable` in r3 is `reflushTopLevel` (compare-and-write of
  the commit key and fence, session.ts:53-117), which takes no `dbWriteLock`. b7's writers take no `dbWriteLock`
  (`noteAndSettleAssetWrite` awaits only the asset-deletion settle; the kept vector hold gates only app vector persists, not the
  side-store restore). No deadlock path found.
- B5: carried leaves are named by the target's oid -> local tail with the target's length/CRC; leaf oid = `oidOf(K_id, 1, frame)`
  (portable.ts:20, 175), so equal oid means an identical frame; carried tails are never stage-read or written.
- decisionBaseOf parity: `authoritativeOf` mirrors `checkAuthoritativeBase` (rtbRestoreHold.ts:152-158); S4b-PARITY row present.
- .bin/.rtb: no file under drive/rtb, backup or store2 changed.
- devSyncSandbox.ts: no static importer (Grep over the worktree: only its own text, the DEVENTRY guard test and plan docs);
  gated on `import.meta.env.DEV` and `isTauri` (dynamic `platform` import); page modules loaded inside `pageDeps()`;
  `commitDurable`/`committer` from `pullCommitDepsOf(session)`. It acts on whatever profile is open (stated limitation; the
  D-row procedure supplies the synthetic profile).
- Static imports: no direct `platform.ts`/`rtbRestoreHold.ts` import in pullCommit.ts, pullRecovery.ts, syncPull.ts,
  syncPush.ts. Transitively `platform.ts` is reachable through `inlayStore.ts -> appStore.ts -> globalApi.svelte.ts ->
  ... -> exportNotice.ts` (script walk below); syncPull.ts already reached it this way at HEAD, syncPush.ts now does too via
  `pullCommit.ts`. No import cycle back into drive/sync from inlayStore (walk). Node-run suites load fine (901 pass).
- `any`: none in the three new modules. Comments: no repository line numbers found; history wording none beyond E1.

## Evidence (executed)

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b`, HEAD 387fcc2e6, with the uncommitted S4b-2 diff (19 tracked
files, +1199/-50; untracked devSyncSandbox.ts, pullCommit.ts, pullRecovery.ts and four new tests), as listed by
`git status --short` at 2026-12-24 13:04. Node 24, vitest 4.1.12, Windows 11 host, other sessions loading the machine.

| command | result |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/ts/drive/sync --maxWorkers=2` (worktree root) | 28 files, 901 passed, 0 failed |
| `pnpm check` with `NODE_OPTIONS=--max-old-space-size=8192` | COMPLETED 12997 FILES 0 ERRORS 9 WARNINGS (tsconfig overwrite and existing warnings) |
| `cargo test --lib --locked sync_folder` in src-tauri, `CARGO_TARGET_DIR=...\g2-2scratch\target` | 434 passed, 1 failed (`s4a_vec_the_consumer_takes_a_section_in_the_documented_shape`, panic "assets/a:b.png", the known Windows-host failure), 1 ignored. Includes `s4b_stage_read_length_request_answers_the_plain_length_from_the_stage_file`, `s4b_stage_plain_len_is_the_header_length_and_needs_no_chunk_to_open`, `s4a_vec_rust_producer_regenerates_the_committed_section_...`, `s4b_vec_rust_producer_...`, `s2_vec_rust_producer_...`, `s4a_vec_rust_consumes_the_ts_section_...`: ok |
| line endings (raw byte count per file) | all tracked Rust/TS files CRLF as their HEAD checkout; syncPull.ts LF (E3); new files: pullCommit.ts and pullCommit.test.ts CRLF, the other five new files LF (new files, no convention to break) |
| probe F1 (scratch mirror) | stageLen `io`: 3 x `io`, `failed` undefined, no offer; stageRead `io`: counted, offer at two |

Mutants (scratch mirror `g2-2scratch\m`, runner `g2-2scratch\mut.ps1`, results `g2-2scratch\mresults.txt`; each mutant applied
alone to a fresh copy, tests: pullCommit, pullRecovery, pullCommitHold.svelte, pullDurability, syncPullRows, syncPull, syncPush,
syncPushRows; "killed (n)" = n failing tests):

| mutant | result |
|---|---|
| R01 commitDurable throw taken as durable (b5) | killed (1) |
| R02 commitDurable throw taken as durable (r3) | SURVIVED (388 of 388 pass) |
| R03 W2 flush failure: some -> every | killed (3) |
| R04 W1 stop only for two or more | killed (3) |
| R05 b6 N18 failure goes on to b7 | killed (2) |
| R06 definite refusal keeps the write lock | killed (8) |
| R07 committing set before N16 (MB61 class) | killed (4) |
| R08 guard decline ignored | killed (4) |
| R09 side check skipped under hold (MB36) | killed (4) |
| R10 item check skipped under hold | SURVIVED (388 of 388 pass) |
| R11 inlay preOid recheck skipped (M95) | killed (1) |
| R12 side ok with skips is done (MB46a) | killed (1) |
| R13 side loop goes on after a failed side (MB53) | killed (4) |
| R14 noteAndSettle skipped in b7 (M26) | killed (1) |
| R15 replacing asset finished with its key (MB27) | SURVIVED (388 of 388 pass) |
| R16 W2 counts no flush failure in recovery | killed (1) |
| R17 W2 over the written items only (MB58) | killed (2) |
| R18 W1 ignores flushOwed (MB81) | killed (3) |
| R19 r2 resumes in a landed page (MB60) | killed (2) |
| R20 push not refused in a landed page (MB38) | killed (1) |
| R21 r4 done item written again (MB70a) | killed (4) |
| R22 r4 mixed item written (MB40) | killed (3) |
| R23 r4 hash-named judged by oid (MB54) | killed (2) |
| R24 r4 sideStarted not exempt (M76) | killed (2) |
| R25 unreadable list finishes as empty (MB78 inverse) | killed (2) |
| R26 r3 PortableError taken as neither (MB65) | killed (1) |
| R27 r3 writes N18 without commitDurable (MB56) | killed (1) |
| R28 A1 lengths from locate again | killed (1) |
| R29 baseStateAfter: target sides ignored | SURVIVED (388 of 388 pass) |
| R30 baseStateAfter: omitted size 0 | killed (1) |
| R31 conflict/unknown mapped definite refused | killed (7) |
| R32 carry from a wrong key | killed (96) |
| R34 in-run b7 items: moved items left out | SURVIVED (388 of 388 pass) |
| R35 landed page: pull flushes first (MB37) | SURVIVED (388 of 388 pass) |
| R36 landed page check removed in pull (MB37 b) | killed (3) |

Results file lines are "Tests N" for N failing tests (vitest's "Failed Tests N" banner) and "Tests 388 passed (388)" for a
survivor. R33 was dropped before the run (not applicable). Re-runs of claimed kills in this table: MB36 (R09), MB53 (R13), M26
(R14), MB58 (R17), MB81 (R18), MB60 (R19), MB38 (R20), MB70a (R21), MB40 (R22), MB54 (R23), M76 (R24), MB78 (R25), MB65
(R26), MB56 (R27), A1 (R28): all killed as the hand-backs say. MB27 (R15) and MB37 (R35): see F4 and F2. R34 (an artificial
filter that drops replacing items with a null `preOid` from the in-run b7 list) survives: no in-run row lands a replacing item
whose `preOid` is null (a legacy-only inlay or an unreadable local asset moved by S4a); advisory below.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- Log the swallowed error (`console.error`) where `pullCommitRun` and `pullRecover` turn a non-stop throw into `internal`; benefit:
  a field `internal` becomes diagnosable; cost: none for the person.
- Add an in-run row that lands a replacing item with a null `preOid` (a legacy-only inlay moved by S4a): it kills R34 and pins
  the `writeInlay` expected-null path; benefit: coverage of an S4a class through the commit; cost: none for the person.
- `LandedContext.expectOf` is never passed (recovery only writes inlays whose value is their `preOid`); drop it or use it.

## Rebuttals from the previous round

None (first Gate 2 round of S4b-2).

## Artifacts (outside the repository; no repository, git or index writes)

- `C:\Users\yor42\AppData\Local\Temp\sync4b\g2-2scratch\` : `vitest-all.txt`, `check.txt`, `cargo-sync.txt`, `target\` (cargo),
  `m\` (scratch mirror with a node_modules junction to `C:\Projects\RisuAI\node_modules`, the probe test
  `m\src\ts\drive\sync\tests\zzReviewProbe.test.ts`), `probe.txt`, `mut.ps1`, `mresults.txt`, `mut.log`, `walk.mjs`,
  `walk2.mjs`, `cycle.mjs`, `blob.bin`, `mut2.log`, `table.txt`, `fix-report.mjs` (edits this report only). The mirror's `src` holds the original sources again after each mutant (`Sync-Mirror`).
