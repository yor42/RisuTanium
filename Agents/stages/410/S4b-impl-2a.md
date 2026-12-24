# S4b-2 part a hand-back (sync4b-coder2a)

## Files (worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, CRLF like siblings, nothing staged)
- NEW src/ts/drive/sync/pullCommit.ts (880 lines): b1-b9, W1/W2, T22 verdict map, landed-page flag, landedPhase (reusable by r1-r4), commitDepsOf, pullCommitDepsOf.
- MOD syncPull.ts: stop codes, PullStop.refs/items, PullDone, pullRun b0 restart + commit call, PullPrepared.plainLens/omittedSizes, exports (abort, stopFromError, decisionBaseOf, stopOfFinding). closesWithDiscard/session callback typed PullResult.
- MOD pullClasses.ts: OmittedPre.sizes, omittedSizeKey.
- MOD tests/syncNativeFake.ts: pullWorld harness, FakeForage clear/setItem/failClear.
- NEW tests/pullCommit.test.ts (296 lines, 23 tests).
- git diff --shortstat 302 ins/15 del + 1176 new lines: well under 3,000.

## Verification
- pullCommit.test.ts: 23 passed. `vitest run src/ts/drive/sync`: 25 files / 746 tests passed (before the last test addition; pullCommit file re-run alone after: 23 passed).
- pnpm check (NODE_OPTIONS 8192): 0 errors, 9 warnings (pre-existing svelte fixture warnings). First run found 2 errors in pullRun typing; fixed, rerun 0.
- Red-before-green: before pullCommit.ts existed pullRun ended at `prepared`; the first run of the new rows against the new code failed 21/22 only because of the landed-page flag leaking across tests (fixed with afterEach clearLandedPageForTests). A pre-fix mirror run was NOT separately captured (no pre-fix base for this stage: it is new code). Mutants below are the falsification evidence.
- Mutants (scratch mirror C:\Users\yor42\AppData\Local\Temp\sync4b\scratch2a, each fails >=1 repository test):
  omitted size -> 0 (1 failed); durable ignored (2); base-unnamed treated refused (1); unknown arms -> landed (4); markLandedPage removed after unconfirmed (5); guard.check skipped (1); changedRefs skipped (1); W1 flush skipped (2); base-moved check disabled (survived first, then peerCommit row added: 1 failed).

## Deviations
- Commit deps optional (PullDeps extends PushDeps, Partial<PullCommitDeps>); without them pullRun ends at `prepared` so S4a syncPullRows rows stay green. Parts b/c may make them required.
- Own PullHold/PullHoldAcquire structural types (no platform import).
- plainLens/omittedSizes added to PullPrepared; OmittedPre.sizes in pullClasses.ts.
- pullWorld builder lives in syncNativeFake.ts.

## NOT done (omissions)
- tests/pullCommitHold.svelte.test.ts (real dbWriteLock/acquireRestoreHold, S4-HOLD/HOLDLATE/GUARD real-platform rows, S4b-PARITY authoritativeOf vs checkAuthoritativeBase and decisionBaseOf vs baseOfRead): not written.
- Rows not written in pullCommit.test.ts: S4-OMITPULL/unit arm (MC-15730 omittedUnits), S4b-B2/stage damage rows (STAGEPLAN, STAGEPOST, LANDEDPAGE inlay skip), SIDERESULT second-side not-started, THROWS matrix, NATIVEMAP failAt codes, COMMITDURABLE (pullCommitDepsOf), COMMITMAP durable/throw arms beyond those listed. Corresponding mutants MB34/66, MB44, MB46a-g, MB47/73, MB51, MB61/77, MB89, MB27 not run.
- syncPull.test.ts untouched.
## For parts b/c
pullRecovery r1-r4 reusing landedPhase (needs plainLenOf, expectOf, countFailures:true, hold:null, G-s offer, omittedUnits from staged omittedList with omittedUnreadable per MC-15735); syncPush b0/restart; devSyncSandbox; power-loss/pullDurability rows; syncPullRows E2E/TABLE/GS; make commit deps required; the omitted rows above.
No amendment requests.
