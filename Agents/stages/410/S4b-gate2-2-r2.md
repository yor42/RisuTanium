[REJECT]

# Gate 2 r2: S4b-2 (TS sync steps plus the Rust stage-length request), #2584 / #410 stage S4b

Reviewer: opus-reviewer, fresh instance, read-only on the repository. Dispatch `sync4b-g2-2r2`. Round 2 of the S4b-2 Gate 2
(round 1: `gate2-2-r1.md`, [REJECT] with F1-F4 SUBSTANTIVE, E1-E4 EDITORIAL).

## Summary

F1, F2 and F4 are closed and E1 is applied. I re-ran every named mutant in a scratch mirror, and each row the hand-back names
fails as claimed. The only production change is the `lengthsOf` try/catch in pullRecovery.ts (plus an import and a comment).
pullCommit.ts and syncPull.ts are byte-identical to the round-1 snapshot. The change adds no crash window, does not change the
commit order and cannot overwrite data.

F3 is closed only in part, so it stays open as one SUBSTANTIVE verification-gap (fix-in-this-PR, not plan-level). The new
S4-SIDES/S4-GRANTS row catches a planted clear of `side.plugin-permissions` or `side.connection-keys`. It does not catch the two
mutants round 1's closure condition named:
- a planted b7 write to `side.ui-prefs`: the fake local storage has no `setItem`/`removeItem`, so the write throws inside
  `applySideAction` and the snapshot cannot change;
- a planted approval clear call: none of the five approval stores is modelled or spied on.

The row's title says "every device-local store and approval store byte-identical", which the row does not check. The fix is
test-only and small (see F3-r2). The code itself is structurally safe: no drive/sync module imports any approval-clear module.

## Findings

### F3-r2 SUBSTANTIVE (verification-gap; fix-in-this-PR; plan-level: no) - S4-GRANTS post-commit row: the ui-prefs and approval halves cannot fail

- **Governing contract:** PLAN-S4b Required tests row "S4-SIDES / S4-GRANTS | ... device-local ids never applied; approvals
  byte-identical" (PLAN-S4b.md:418). DESIGN S4-GRANTS: "after a pull, the five approval stores and `ui-prefs`,
  `plugin-permissions`, `connection-keys` are byte-identical" (DESIGN.md:620). Related: M12 "a pull calls any approval clear"
  (DESIGN.md:701), X13 security class (DESIGN.md:808), I8. Round-1 F3 closure condition: "the row passes, and fails under a
  planted b7 write to a device-local store (for example an extra `applySideAction` restore for `side.ui-prefs`) and under a
  planted approval clear call".
- **What the row checks:** pullCommit.test.ts:327-349 snapshots `sides.forage(PLUGIN_PERMISSIONS_STORE)`,
  `sides.forage(RESTORED_KEYS_STORE)` and `sides.storage.data` before and after a whole pull.
- **Why the ui-prefs half cannot fail:** `FakeStorage` (syncNativeFake.ts:1533-1544) has only `length`, `key` and `getItem`, but
  the ui-prefs ops write through `backends.local().setItem/removeItem` (sideStores.ts:470-486). Any planted b7 write to ui-prefs
  throws inside `applySideAction`, becomes a `write-failed` result and leaves `storage.data` unchanged. In production the real
  `localStorage` has these methods, so the same mutant would clear or overwrite this PC's UI preferences after a pull.
- **Why the approval half cannot fail:** the five stores of `DEFAULT_IMPORT_CLEARS` (deviceConsentClear.ts:36-42) are not
  modelled by the pull world, and the row neither snapshots nor spies on them. `clearScriptApprovalsForRestore` writes through
  `getAppStore()`, not the pull world's store, and catches its own failure, so a planted call is invisible.
- **Executed (scratch mirror, each mutant alone, 8 test files):**
  - P1 `applySideAction({ kind: 'clear', id: 'side.ui-prefs', status: 'absent' }, ...)` after the b7 restore in `writeSide`:
    SURVIVED, 396 of 396 pass.
  - P4 `clearScriptApprovalsForRestore()` at the same place: SURVIVED, 396 of 396.
  - P6 (P4 inside a try/catch): SURVIVED, 396 of 396.
  - P5 `clearWorkspaceStdioApprovalsForRestore()`: "killed" (8), but only because that call throws in the test environment and
    turns every side write into a failed item. The kill comes from a crash, not from an observation of the store; a non-throwing
    clear would survive like P4.
  - Controls: P2 (clear `side.plugin-permissions`) and P3 (clear `side.connection-keys`) are killed by this row, 1 failing each.
- **Structural safety (traced, not a defect):** b7 restores only `SYNCED_SIDE_IDS` entries (`writeSide` returns false for a
  non-synced id), and no file under src/ts/drive/sync imports `deviceConsentClear` or any of the five clear modules (Grep for
  `ForRestore` and for `mcp/(scriptApprovals|stdioApproval|toolGrants|folder)|deviceConsentClear` under drive/sync: 0 matches).
  The gap is a missing guard: a later change could add such a call silently.
- **Smallest correction (test-only):**
  1. Give `FakeStorage` `setItem` and `removeItem` over `data`, so the ui-prefs snapshot can see a write. Re-run the S4a rows
     that restore ui-prefs or plugin-safe-ls through the fake, if any.
  2. In the S4-GRANTS post-commit row (or a sibling row in the same file), mock the five approval-clear exports with `vi.mock`
     spies: `clearToolGrantsForRestore`, `clearWorkspaceStdioApprovalsForRestore`, `clearFolderConsentForRestore`,
     `clearGrantHistoryForRestore`, `clearScriptApprovalsForRestore`. Assert none is called across a whole pull that lands a
     side, and across a landed recovery (r4).
  3. Alternatively for (2), add a static import guard that fails when a drive/sync module imports any of those five modules or
     `deviceConsentClear`. Or reword the row's title so it does not claim approval stores, and record the approval half as a
     guarded-by-import limitation; that last choice is the orchestrator's to make.
- **Closure condition:** the row(s) pass, and P1, P4 (exact mutants above, script `mut.ps1`) each fail at least one row by
  observation, not by a throw.

### Closed in this round

- F1 CLOSED.
  - Code (pullRecovery.ts:179-189): `lengthsOf` turns a `SyncNativeError` with code `io` from `stageLen` into "no entry".
    `plainLenOf` then answers null, `stagePieces` throws `StageReadFailure`, and `landedPhase` records a failed item with cause
    `io`, counted by N20 (`countFailures: true`). Session codes such as `busy` still propagate. This matches the chunk-read
    mapping in `stagePieces` (pullCommit.ts:188-195) and PLAN T20b.
  - MC-15731 (G-s): row "a stage file whose length cannot be read is an `io` stop that counts, and offers at two"
    (pullRecovery.test.ts:489-503). First recovery: `io`, item failed/io, `failed=1`, no offer. Second: `keep-mine`, `failed=2`.
    The base never advances while failing, and after a heal the pull finishes with the target bytes.
  - MC-15735: row "(k2) ... length cannot be read finishes the same way" (pullRecovery.test.ts:367-375). Result:
    `omittedUnits: null, omittedUnreadable: true`, base at the snapshot, pending cleared.
  - Session-code guard row (pullRecovery.test.ts:505-511).
  - Red on round-1 code: mutant F1R restores the round-1 `lengthsOf` exactly. Killed, 2 failing: the k2 row and the G-s length
    row. Mutant F1S swallows every `stageLen` error: killed by the session-code row (1).
  - Safety of the new path: with the `io` swallowed, recovery now writes the other judged items and stops `io` with the failed
    one, where round 1 stopped before any write. This is the same shape the plan accepts for a chunk-read `io`. Each written item
    was judged `now === preOid` under a landed commit. An asset whose length is null aborts its writer before any `write`. A side
    with no readable stage fails restore pass 1 before `clear` (sideStores.ts:569-606) and stays exempt through `sideStarted` on
    the next recovery. The base advances only at b8/b9 after every item is done.
- F2 CLOSED. Each mutant fails at least one row:
  - R10 (both arms): killed (2). Split: R10a asset arm only, killed (1); R10i inlay arm only, killed (1).
  - R02: killed (1), by the new `(f2) a durability check that throws` row.
  - R29: killed (1), by `a replaced side leaves this PC digesting to the recorded base state` (pullCommit.test.ts:317-324).
  - R35 / MB37 (pull flushes, then checks the landed page): killed (1), by the b0 row's `flushes === 0` (pullCommit.test.ts:282-286).
- F4 CLOSED.
  - The pull world's writer `finish(finalKey)` now keeps an existing value at `finalKey`: it aborts the writer and resolves
    (syncNativeFake.ts:1906-1913). It logs `store:finish:<key>` and `store:finish-to:<finalKey>` apart. That is the
    `PieceWriter` contract (contract.ts:86-92) and the Tauri chunk fake's behaviour (tauriChunkFake.ts:13-21, 295-300).
  - R15 (`finish(item.ref)`): killed (13). R15 with the round-1 fake restored (R15old): survives, 396 of 396. So the kill comes
    from the fake change, not from something incidental.
  - No row relied on the old behaviour. The new fake passes the whole sync suite (909 of 909), and the round-1 fake with the new
    tests (OLDFAKE) also passes 396 of 396.
  - The only `store:finish:` assertion over the pull world is the S4-LITERAL row (pullCommit.test.ts:306, no-key form). The
    other `store:finish` assertions in syncPullRows.test.ts (lines 1169, 1298, 1496, 1532) use that file's own `worlds()` writer,
    which this round did not change.
  - Side effect, a fidelity gain: the additive `finish(key)` in syncPull.ts:904 now meets keep-existing semantics in the pull
    world, which matches the race comment at syncPull.ts:913.
- E1 CLOSED: pullRecovery.ts:57 now reads "a crash or a programming error ends as an `internal` stop".

## Fresh review of the remediation's production changes

- **Changed production code:** pullRecovery.ts only, three hunks: the import of `SyncNativeError` as a value, the comment at :57,
  and the `lengthsOf` try/catch at :179-189.
- **Method:** byte comparison of every file under src/ts/drive/sync against the round-1 mirror. DIFF: pullRecovery.ts,
  tests/pullCommit.test.ts, tests/pullRecovery.test.ts, tests/syncNativeFake.ts. All other files are identical, including
  pullCommit.ts and syncPull.ts.
- **Tracked-file stat:** `git diff --stat` now reads +1204/-50 over the same 19 files. Round 1 read +1199/-50; the +5 lines are
  the fake.
- **Commit order:** unchanged. `lengthsOf` runs in r4 after the mixed check and before `landedPhase`. It reads only and writes
  nothing, and no N16-N21 call moved.
- **Crash window:** none new. A crash inside the loop leaves the record as it was, as before.
- **Lost or overwritten data (MC-350):** none. The analysis is under F1 above.
- **Import cycle:** none. syncNative.ts is already imported as a value by pullCommit.ts.
- **Line endings and encoding:** pullRecovery.ts LF (new file, as in round 1); pullCommit.test.ts CRLF (998 CRLF, 0 bare LF), no
  BOM, 0 non-ASCII characters (the shell-written replace left no mojibake); pullRecovery.test.ts LF; syncNativeFake.ts CRLF as at
  HEAD.

## Editorial

- E-r2-1 EDITORIAL: the S4-GRANTS row's title (pullCommit.test.ts:327-328) claims approval stores. Fixed with F3-r2, or by a
  rewording if the orchestrator picks that branch.
- The round-1 E2 (S4-INTERRUPT(l) wording), E3 (syncPull.ts working copy LF; still 1039 LF / 0 CRLF) and E4 (hand-back
  checklist wording) are record or bookkeeping items. The remediation left them as such (fix2 "Not done"), which is acceptable
  for EDITORIAL.

## Rebuttals from the previous round

None: fix2.md disputes no round-1 finding.

## Maintainer questions

None.

## Non-blocking improvements (advisory, carried from round 1, unchanged)

- Log the swallowed error where `pullCommitRun` and `pullRecover` turn a non-stop throw into `internal`.
- An in-run row landing a replacing item with a null `preOid` (kills R34).
- `LandedContext.expectOf` is still never passed.

## Evidence (executed)

**Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b`, HEAD 387fcc2e6, with the uncommitted S4b-2 diff:
- 19 tracked files, +1204/-50;
- untracked: devSyncSandbox.ts, pullCommit.ts, pullRecovery.ts, tests pullCommit.test.ts, pullCommitHold.svelte.test.ts,
  pullDurability.test.ts, pullRecovery.test.ts;
- `git status --short` at 2026-12-24 ~13:55, identical after my runs.

**Platform:** Node 24, vitest 4.1.12, Windows 11, `node_modules` junction to `C:\Projects\RisuAI\node_modules`.

**Commands:**

| command | result |
|---|---|
| `node node_modules/vitest/vitest.mjs run src/ts/drive/sync --maxWorkers=2` (worktree root) | 28 files, 909 passed, 0 failed, exit 0 |
| `pnpm check` with `NODE_OPTIONS=--max-old-space-size=8192` (worktree) | COMPLETED 12997 FILES 0 ERRORS 9 WARNINGS (the known tsconfig "would overwrite input file" and existing Svelte warnings), exit 0 |
| byte diff worktree vs round-1 mirror `g2-2scratch\m` (src/ts/drive/sync) | 4 files differ (listed above), no other |

Rust: not re-run. No Rust file changed since round 1 (`git diff --stat` lines for src-tauri are identical), so round 1's cargo
result stands.

**Mutants:** scratch mirror `g2-2r2scratch\m`, a fresh copy of the worktree. Runner `g2-2r2scratch\mut.ps1`; each mutant is
applied alone to the current sources. Tests run: pullCommit, pullRecovery, pullCommitHold.svelte, pullDurability, syncPullRows,
syncPull, syncPush, syncPushRows (396 tests). Logs are in `g2-2r2scratch\logs\<tag>.txt`; the summary is in
`g2-2r2scratch\mresults.txt`.

| mutant | result |
|---|---|
| R10 b3 item check skipped under the hold | killed (2) |
| R10a asset arm only | killed (1) |
| R10i inlay arm only | killed (1) |
| R02 r3 `commitDurable` throw taken as durable | killed (1) |
| R29 baseStateAfter ignores the target sides | killed (1) |
| R15 `finish(item.ref)` (MB27) | killed (13) |
| R15old R15 with the round-1 fake | SURVIVED, 396 of 396 (expected: shows the fake change is the cause) |
| OLDFAKE round-1 fake, no mutant | 396 of 396 pass (the new rows do not depend on the new fake) |
| R35 pull flushes before the landed-page check (MB37) | killed (1) |
| F1R round-1 `lengthsOf` (stageLen `io` rethrown) | killed (2): k2 length row, G-s length row (red on round-1 code) |
| F1S every stageLen error swallowed | killed (1): session-code row |
| P1 b7 clears `side.ui-prefs` | SURVIVED, 396 of 396 (F3-r2) |
| P2 b7 clears `side.plugin-permissions` | killed (1): S4-GRANTS row |
| P3 b7 clears `side.connection-keys` | killed (1): S4-GRANTS row |
| P4 b7 calls `clearScriptApprovalsForRestore()` | SURVIVED, 396 of 396 (F3-r2) |
| P5 b7 calls `clearWorkspaceStdioApprovalsForRestore()` | killed (8), by a throw in the test environment, not by observation |
| P6 P4 inside try/catch | SURVIVED, 396 of 396 (F3-r2) |

The mirror's sources were restored after the last mutant (`Sync-Mirror`).

## Artifacts (outside the repository; no repository, git or index writes)

- `C:\Users\yor42\AppData\Local\Temp\sync4b\gate2-2-r2.md`: this report.
- Under `C:\Users\yor42\AppData\Local\Temp\sync4b\g2-2r2scratch\`:
  - `m\`: scratch mirror copied from the worktree (src, docs, patches, public, server, util, root config files), with a
    `node_modules` junction to `C:\Projects\RisuAI\node_modules`;
  - `mut.ps1`, `mut.log`, `mresults.txt`, `logs\*.txt`;
  - `vitest-all.txt`, `check.txt`;
  - `rec.diff`, `com.diff`: remediation diffs against the round-1 mirror.
- Read, not modified: `C:\Users\yor42\AppData\Local\Temp\sync4b\g2-2scratch\m\` (round-1 mirror, used as the round-1 baseline).
