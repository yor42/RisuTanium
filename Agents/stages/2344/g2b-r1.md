[EDITORIAL]

# Gate 2 round 1: #2344 PR-B (export warning, F3 header backstop, SCHED_SYNC_OPEN flip)

## Summary
- Reviewer: opus-reviewer (fresh). Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b2b2`, branch `claude/b2b2`, HEAD `812861511`. The review covers the uncommitted working tree: 29 modified tracked files, 3 untracked source/test files and 4 untracked stage docs (`git status --short`, 36 entries; unchanged after every check I ran).
- Spec: PLANB2.md as amended by AMEND-B.md, plus rulings MC-13802 to MC-13805.
- All three changed critical contracts hold in source, and the executed evidence supports them:
  - (a) Export compatibility (MC-223, MC-774). Every `.bin` (full and partial) and full `.rtb` writer now asks the replies confirm before the writer opens. A decline writes nothing. The counts follow the Gate 1 definitions. The wait is bounded at 30 s and cancellable. Desktop and the server resolve `unavailable` and ask nothing.
  - (b) F3 backstop. The Kotlin predicate equals `headersAreSendable`. A refusal ends `failed("prepare (request)")` before the scheme check, gate 1, unwrap, record and transport.
  - (c) Flip. Production sync opens only with a registered sender. The full Kotlin suite is green: 1132 tests, 0 failures.
- No SUBSTANTIVE finding. Two EDITORIAL findings: an MC record heading that misattributes MC-13805, and an overclaiming Kotlin test name. Two advisory test gaps follow, each shown by a surviving reviewer mutant.
- Not covered here: device rows D1 to D6 (gating D1, D2, D5, D6) are still pending. This gate is code and test only.

## Findings

### 1. EDITORIAL: the MC record heading misattributes MC-13805
- File: `Agents/mc/b2b2b.md`. The new heading reads "PR-B rulings (2026-12-20, maintainer via AskUserQuestion)", and it covers MC-13805. The MC-13805 entry itself says "orchestrator decision, MC-091 ... Not a maintainer ruling".
- The same entry says "F3 refuses only control characters". The predicate also refuses non-token names and reserved names (`SchedSender.kt`, `SchedHeaderRules.isSendable`). That sentence is about values, but it reads as the whole rule.
- Fix:
  - Scope the heading to MC-13802..13804, or say "maintainer rulings and one orchestrator decision".
  - Say "F3 refuses values only for control characters (C0 and DEL), plus non-token and reserved names".

### 2. EDITORIAL: the K-T3 name and comment claim more than the test shows
- Where: `SchedSenderTest.kt`, `kT3OrdinaryAndNonAsciiValuesStillSend` and its comment "a non-ASCII value ... still send".
- What the test shows: against the fake transport, the predicate passes a non-ASCII value through to the transport.
- Why the name overclaims: MC-13805 keeps R-B3 as an UNVERIFIED follow-up. Android's `HttpURLConnection.setRequestProperty` may reject such a value, which then becomes `NotConnected` in `UrlConnectionCall`.
- Fix: rename it, for example `...ReachTheTransport`, so the name does not suggest device behaviour that nobody has verified.

## Maintainer questions
None.

## Non-blocking improvements (advisory)
1. **T-B1 does not guard two of the three counted `held` exits.**
   - My mutants R3 and R4 survive: 56/56 pass in `scheduleIntake.test.ts`.
     - R3 makes the stretch refusals uncounted: `hold(occurrence, stretch.reason, null)`.
     - R4 makes the first parse hold uncounted: `hold(occurrence, 'parse', null)`.
   - The code is correct by inspection: `hold` defaults `counted` to `'held'` (`scheduleIntake.ts`, `function hold`), and only the `unreadable`, `not-saved` and `consume` sites override it.
   - The plan's required rows are all present. This gap is beyond them.
   - Benefit: two rows would guard a contract (a) branch, the reply held outside the database after a refused import. Suggested rows: an unreadable body (`readBody` null gives `parse`), and an `importPair` answer `full` (a stretch reason).
   - Cost: two test rows.
2. **No sendable vector row has token punctuation in a header name.**
   - My Kotlin mutant `TOKEN_PUNCTUATION = "-"` survives SchedSenderTest, SchedDueVectorsTest and SchedPlacementTest (BUILD SUCCESSFUL).
   - In that mutant, native refuses `X_Foo` or `x.y` while the page accepts them. Invariant 8 holds only "on every row", and no row has such a name.
   - The production sets are equal today: `HEADER_NAME_TOKEN` in `scheduleTripwire.ts` versus `TOKEN_PUNCTUATION` plus ASCII letters and digits in Kotlin.
   - Fix: one producer row, for example `{ name: 'name-token-punctuation', headers: { "X!#$%&'*+.^_`|~-1": 'a' }, sendable: true }`, regenerated with `SCHED_WRITE_VECTORS=1`.
3. **Chinese pronoun for one reply (for the translator's reviewer).** In cn and zh-Hant, `backupScheduledRepliesConfirm` says 它们/它們 ("them") even when `total === 1`. This is minor. Translator output goes to the ordinary reviewer per the plan.

## Contract (a): export compatibility (MC-223, MC-774)

### Every writer path is covered
All production `.bin` and `.rtb` entry points were checked by grep over `src`, excluding tests:
- `SaveLocalBackup` and `SavePartialLocalBackup` are called from `UserSettings.svelte` and `DataBackupRow.svelte`.
- Every `.rtb` export goes through `exportRtb` → `runRtbExportGuarded(liveRtbExportDeps())`, including `rtbExportEntry`'s `run: exportRtb`.
- `liveRtbExportDeps` now carries `scheduledReplies: liveRtbExportScheduledReplies()`.
- The native `.bin` route (`writeNativeBackup`) and the native `.rtb` route (`RtbNativeExport.plan`) both run after the confirms.
- `rtbSettingsExport` stays out of scope, per the plan.

### Order and decline
- `.bin`:
  - The order in `writeLocalBackupWithModules` (`backuplocal.ts:1970-1983`) and `writePartialLocalBackupWithModules` (`:2408-2421`) is `binKeySnapshot`, then `scheduledRepliesLeftOut`, then `throwIfCancelled`, then the fork-only, key and replies confirms. A decline returns `{declined, incomplete-data-declined}` before `LocalWriter.init`.
  - After the last confirm, the only waits are the ones that already existed (`pageServerExportAvailable` and the gesture), so invariant 2 holds.
- `.rtb` (`rtbExport.ts:262-280`): `leftOut` runs before `keys.snapshot`. The confirm runs after the conversation confirm and before `prepareSeal`, `openWriterOutsideBusy` and `saveFirst`.

### Counts match the Gate 1 definitions (`scheduleIntake.ts:313-530`)
- Counted `deferred`: the row-less exit and the live-record exit (`counted: true`).
- Not counted: `ack()` deferral (`counted: false`), both `consume` holds (`null`) and `not-saved` (`null`).
- Counted `unreadable`: the `unreadable` hold, with strays seeded into `unreadable`.
- Counted `held`: every other hold through the default `'held'`. That covers the early `blockedBy` holds, the 4 parse holds and the stretch reasons.
- The counts are disjoint, one per occurrence: each occurrence produces one outcome and adds at most one to the count.
- `lastCount` is cleared at the start of each pass and set only at the end. `start()` resolves `lastCount` after the `rerun` loop.
- Interleave check: no `await` sits between the `while (rerun)` test, `return lastCount` and `finally running = null`. So a `start` during a pass always resolves with a pass that began after it, which T-B1 (l) confirms.

### Bounded, cancellable wait (`exportScheduledReplies.ts`)
- `session.cancel.race(Promise.race([check(), ceiling]))`: the ceiling (30 s) covers the probe and the pass together, and the timer is cleared in `finally`.
- `check()` never rejects:
  - `nativeSyncState` never rejects (`schedHost.ts:403-427`).
  - `runIntakeForCount` catches, logs and returns null.
- Unknown, unregistered, null and timeout all give `unchecked`, never `none`.

### Desktop, server and dormant
- With no channel, `hostRequest` returns null, so `ask` gives `none` and the probe gives `unavailable` (`schedHost.ts:43-52`, `:317-321`). The result is `{kind:'none'}` and `confirmDuringExport(asks=false)`: no prompt and no bridge send.
- A `dormant` probe also gives `none`.

### Observation (not a finding)
If Cancel arrives while the first probe is still in flight, `check()` keeps going. On an `open` answer it then starts an `'export'` pass after the export ended.
- That is the same idempotent pass a visible trigger runs, which R-B6 and AMEND-B 5 accept.
- The probe's own 15 s timeout (`SCHED_HOST_TIMEOUT_MS`) is shorter than the 30 s ceiling, so the ceiling cannot fire before the probe settles.

## Contract (b): native header backstop
- `SchedHeaderRules.isSendable` (`SchedSender.kt`) refuses:
  - an empty name, or any name character that is not an ASCII letter, ASCII digit or `!#$%&'*+.^_`|~-`;
  - a reserved name, checked on the lowercased name;
  - a value with any character `< 0x20` or `== 0x7f`.
- This equals `headersAreSendable`: `HEADER_NAME_TOKEN`, `RESERVED_HEADER_NAMES` and `hasControl` (`scheduleTripwire.ts:15-46`).
  - Kotlin `isLetterOrDigit` restricted to code points below 0x80 is exactly `[A-Za-z0-9]`.
  - Kotlin `lowercase()` is locale-invariant, so it matches JS `toLowerCase` on ASCII.
- Non-ASCII values stay allowed on both sides, per MC-13805. The vectors keep `value-non-ascii-text` sendable: true.
- `prepare()` returns null on a refusal, and `run()` answers `failed("prepare (request)")` before `isHttps`, `stop.poll`, `context.gate(1)`, `vault().unwrap`, placement, `outbox.open` and the transport (`SchedSender.kt:95-131`).
- The vectors file differs from HEAD only by the two producer rows (`name-non-ascii`, `name-with-nul`). The producer-equality test passes. `due-entry-vectors.json` has no diff.

## Contract (c): the flip
- `SCHED_SYNC_OPEN = true`. The sync handler still answers `dormant` when `current.runSender == null || !syncOpen` (`SchedBridge.kt:109`).
- A grep over `src-tauri` and `src` finds no other production reader. The only `src` hit is a comment in `scheduleTripwire.ts`.
- Tests:
  - K-T5 and K-T9 use the production construction with a sender: `{"ok":true,"gen":1}`, due copy written, one SYNC rearm.
  - K-T6 uses the production construction without a sender: `dormant`, no file.
  - K-T7 uses the production construction with a sender: `bad-patch`, nothing touched. The explicit `syncOpen = false` case gives `dormant`.
  - The construction guard checks that `newSchedBridge` passes no `syncOpen`.
- The full app unit suite is green, so no remaining test relied on the closed default.
- The comments in `SchedBridge.kt` and `SchedState.kt` are accurate. `schedHost.ts`'s "the host answers `dormant` ... until a sender is registered" is still true.

## Test honesty
- **Reproducers are red before the fix** (I re-executed them):
  - The `.bin` full and partial decline and confirm rows, and the `.rtb` T-B5 order and decline rows, against the HEAD `backuplocal.ts` and `rtbExport.ts` give 11 failed and 2 passed. The failures are assertions:
    - `expected { status: 'saved' } to deeply equal { status: 'declined' }`;
    - `expected [] to deeply equal [ 'export' ]`;
    - `expected [ 'keys:snapshot', … ] to deeply equal [ 'replies:leftOut', … ]`;
    - `expected [ 'open', 'saveFirst' ] to deeply equal [ Array(3) ]`.
  - Kotlin, against the HEAD `SchedSender.kt` plus a behaviour-free shim exposing only `SchedHeaderRules.reserved` (needed for compilation), and the HEAD `SchedBridge.kt`, gives 125 tests and 5 failed:
    - K-T1: `value-with-tab expected:<prepare (request)> but was:<done>`;
    - K-T2: `expected:<prepare (request)> but was:<network>`;
    - K-T5, K-T9: `... "ok":false,"code":"dormant"`;
    - K-T7: `bad-patch` expected, `dormant` returned.
- **Limit of the K-T1 red run:** the loop stops at its first failing row, so the pre-fix run shows only the tab class. The other classes rest on the coder's M-K1 to M-K6 kills (`bs2-mutants-out.txt`), which I did not re-run.
- **My own TS mutants (9):**
  - Killed: R1 (unreadable counted as held), R2 (early holds uncounted), R5 (total without the unreadable part), R6 (unreadable reported as 0), R7 (`.rtb` confirm only when counted), R8 (live record uncounted) and R9 (no text for the unchecked confirm).
  - Survived: R3 and R4. See advisory 1.
- **My own Kotlin mutant (1):** token punctuation limited to `-` survived. See advisory 2.
- **Test labels:** the T-B2 "guard:" rows fail pre-fix only because the feature is absent. They are new-rule guards, not compatibility guards, and none claims to be a compatibility guard.
- **Restated shell confirm:** `exportScheduledReplies.test.ts` mocks `../exportShell` with a restatement of `confirmDuringExport`. The real shell is exercised in the `.bin` and `.rtb` rows.

## Locales, line endings, stray files, types
- **Locales:**
  - Only the 2 keys were added in each of the 7 non-English locales, plus `en.ts`. Every file stays CRLF with 0 bare LF, and Korean has only the 2 added lines.
  - `localeParity` and `pluralCounts` pass.
  - The English copy follows E4: the copy is format-neutral, makes no later-import promise, and names the unreadable part separately.
- **Line endings:**
  - Every modified tracked source and test file keeps CRLF, with 0 bare LF.
  - The new TS files and the regenerated vectors are LF in the working tree. The index form is LF (`i/lf`, `autocrlf=true`), so committed bytes are unaffected.
- **Stray files:** none in `src`. The untracked stage docs (`PLANB.md`, `PLANB2.md`, `AMEND-B.md`, `g1b-r1.md`) are the session's records; `g1b-r2.md` exists only in `%TEMP%`. Whether to commit them is the session's decision.
- **Comment hygiene:** no comments with repository line numbers or history in the diff (grep over the diff and the new files).
- **Types:** no `any` and no lazy `unknown` in production code. `svelte-check` reports 0 errors.

## Accepted limitations checked (no finding)
- **MC-13805 / R-B3** (non-ASCII values reach the transport; UNVERIFIED follow-up): page and native agree on allowing them. Invariant intact, no trigger fired.
- **R-B6** (the pass keeps running after a timeout or Cancel), **R-B1** (an export pass may import into the database; `.bin` leaves Utility conversations out by name) and the AMEND-B 5 visible-trigger exposure: no change in exposure.
- **Gate 1 definition of counted `deferred`:** it includes a readable record whose row is not yet settled, which may be a failed attempt with no reply. The result is a conservative over-warning, never an under-count. This matches the accepted definition.
- **MC-13802 and MC-13803:** recorded, with no code here.

## Previous-round rebuttals
None (round 1).

## Evidence
Every command ran outside the repository, except `svelte-check`, which is read-only and ran in the worktree. Runtime: Node via `node_modules/vitest/vitest.mjs` (worktree `node_modules` reached through a junction); JDK 21 Azul (`~/.gradle/jdks/azul_systems__inc_-21-amd64-windows.2`); Gradle 8.14.3 with `--offline`.

1. **Targeted vitest** in scratch copy `g2b1\w` (worktree `src` mirrored):
   - Files: `exportScheduledReplies.test.ts`, `exportScheduledRepliesBin.svelte.test.ts`, `rtbExport.test.ts`, `rtbExportKeys.test.ts`, `rtbExportDialogBusy.test.ts`, `rtbExportTask.test.ts`, all of `src/ts/process/utility/schedules`, `localeParity`, `pluralCounts` and `exportIrisHistory.svelte.test.ts`.
   - Result: 75 files and 1695 tests passed (`g2b1\vitest-rel.txt`).
2. **Pre-fix run:** the same copy with the HEAD `backuplocal.ts` and `rtbExport.ts`, `-t "scheduled"`, gave 11 failed, 2 passed and 63 skipped (`g2b1\vitest-prefix.txt`). The files were restored afterwards.
3. **Broader runs** over `src/ts/drive`, `src/ts/setting`, `src/ts/bootstrap`, `src/ts/storage/tests/store2` and `src/ts/android` in the scratch copy:
   - The failures are copy artefacts. The copy lacks `Agents/Tools/save-gen`, `server/`, `util/`, `src-tauri` fixtures and Android res; for example "Failed to resolve import ../../../../Agents/Tools/save-gen/c806-library.mjs" and "The Node server exited with code 1".
   - None of the PR-B files or T-B7 guard files fails (`g2b1\vitest-broad.txt`, `g2b1\vitest-targeted.txt`).
   - Not evidence for the unrelated suites; PR CI is the full run.
4. **`svelte-check --tsconfig ./tsconfig.json --output machine`** in the worktree, 8 GB heap: `COMPLETED 11939 FILES 0 ERRORS 9 WARNINGS` (`g2b1\check-wt.txt`). `git status` was unchanged afterwards.
5. **Kotlin green** in scratch Gradle copy `g2b1\k`. Worktree `app/src` was mirrored; the gitignored `generated/*.kt` files came from `bs2-scratch`, and the Gradle configs are hash-equal to the worktree's. `:app:testUniversalDebugUnitTest` reported BUILD SUCCESSFUL, 1132 tests, 0 failures and 1 skipped (JUnit XML; `g2b1\gradle-green.txt`).
6. **Kotlin pre-fix:** HEAD `SchedSender.kt` plus the reserved-only shim, and HEAD `SchedBridge.kt`. Classes: SchedSenderTest, SchedBridgeTest, SchedSyncProbeTest, SchedRegistrationTest and SchedClaimsBridgeOpsTest. Result: 125 tests and 5 failed, as listed above (`g2b1\gradle-red.txt`). The files were restored, and their hashes equal the worktree's.
7. **Kotlin mutant** `TOKEN_PUNCTUATION = "-"`: SchedSenderTest, SchedDueVectorsTest and SchedPlacementTest gave BUILD SUCCESSFUL, so the mutant survived (`g2b1\gradle-mut-punct.txt`). The file was restored and its hash checked.
8. **TS mutants:** script `g2b1\mut-ts.ps1`, results `g2b1\mut-ts-out.txt`. Every mutation applied and was restored.
9. **Source reads:** `exportScheduledReplies.ts`, `scheduleIntake.ts:270-560`, `scheduleHostLifecycle.ts`, `schedHost.ts:1-180` and `:300-445`, `exportCancel.ts`, `exportShell.ts` (`confirmDuringExport`), `backuplocal.ts:1830-2004` (`.bin` sites), `rtbExport.ts:225-314`, `scheduleTripwire.ts:1-46`, `SchedSender.kt:85-145`, the full diff (`g2b1\diff.txt`), and the producer rows in `scheduleDueVectors.test.ts`.

## Artifacts (all outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b2b2\`)
- `g2b-r1.md` (this report)
- `g2b1\` holds the scratch TS copy `w\` (node_modules junction), the scratch Gradle copy `k\`, and:
  - `diff.txt`
  - `vitest-targeted.txt`, `vitest-rel.txt`, `vitest-prefix.txt`, `vitest-broad.txt`
  - `check.txt` (scratch-copy svelte-check, invalid because the copy lacks `util/`)
  - `check-wt.txt`
  - `gradle-green.txt`, `gradle-red.txt`, `gradle-mut-punct.txt`
  - `mut-ts.ps1`, `mut-ts-out.txt`
- No repository writes, and no git or index operations beyond reads (`status`, `diff`, `show`, `ls-files --eol`).

## Open items
- Device rows D1 to D6 are pending (D1, D2, D5 and D6 are gating). They are not part of this gate.
- The session decides whether the untracked stage docs (`PLANB.md`, superseded by PLANB2) are committed, and whether `g1b-r2.md` is copied into the stage folder.
