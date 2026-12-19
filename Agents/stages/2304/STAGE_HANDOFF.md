# #2304 B-2b1 stage handoff (native sender, dormant)

Session 2026-12-19..20, worktree `b2b`, branch `claude/b2b`, base origin/main `2c71d8c8e`. Code commit `a71a2863f`; this handoff and the device result are in the commit after it. PR: see the PR on `claude/b2b` (`Closes #2304`, refs #2194 and #2150, which stay open).

## Completed

B-2b1 is the native Kotlin half of B-2b (MC-13651): the E1 sender for Android scheduled runs (route K, MC-13542 key at send). It ships **dormant**: `SCHED_SYNC_OPEN` (`SchedBridge.kt`) is `false`, so due intake refuses every entry, no claim is granted and nothing is sent, armed, written or notified until B-2b2 flips it.

- **Verdicts and resolver**: `SchedVerdict.kt` (V1-V12 attempt verdict table, resolver over attempts 1..n), `SchedAttemptEnd.kt`.
- **Stop table**: `SchedStop.kt`, one table with a pure end decision E1-E10 including the named self-stop result; completeness is decided by framing (advisor direction, `ADVISOR-2.md`).
- **Transport**: `SchedTransport.kt`, HttpURLConnection behind the `SchedTransport` seam, HTTPS only, no redirects, fixed-length streaming, `Connection: close`; fixed error codes, no key, URL, header or body text in logs, reasons or notices.
- **Sender**: `SchedSender.kt`, Keystore unwrap at send (`VaultService.shared.policy.unwrap`), fail-closed on every non-Value result; key failure is recorded as `key (invalidated)` with no notice (MC-13654).
- **Outbox**: `SchedOutbox.kt`, `OutboxFs.kt`, `ReplyJson.kt`. Records under `noBackupFilesDir/sched/outbox/native-reply/r/<key>/` (`ticket.json`, `body.bin`, `end.json`) in the reply_store v1 shape (MC-13652). Byte parity with Rust is pinned by Rust-produced fixtures (`src-tauri/src/reply_store.rs` test module only). Unreadable or newer records are kept (MC-350).
- **Placement**: `SchedPlacement.kt`.
- **Notifier**: `SchedNotice.kt`, `SchedNotifier.kt`, channel `scheduled_runs_v1`, created at the first post only. It posts a private notice with a public version on V1, for hidden runs only, and is not gated on the reply-notification opt-in (MC-13657). The channel name and description are in all 8 locales (MC-13656).
- **Bridge ops** (`SchedBridge.kt`, `BridgeScope.kt`): claim (owner built natively), noteAttempt, claimState, settle, recordOutcome, snapshot, listOutcomes, ack, resolveAbandoned, outboxList, outboxRead, outboxConsume. State and claims changes: `SchedState.kt`, `SchedClaims.kt`, `SchedExecutor.kt`, `SchedPlatform.kt`.
- `.gitattributes`: the outbox-v1 fixtures are binary.

Not touched: MainActivity, the manifest, the network security config, TypeScript, `en.ts`. http:// is refused at setup in B-2b2; the native send fails closed and the network config is unchanged (MC-13655).

## Decisions

The maintainer's rulings are MC-13541, MC-13542 and MC-13650..13657, all in `Agents/mc/b2b.md`. The orchestrator records are MC-13658 (escalation direction; stalled-body abort pinned by source, gates B-2c) and MC-13659 (Sonnet coders under Opus review; translator draft applied by the orchestrator).

## Gates

- Sizing: `SIZING.md`. Advisor: `ADVISOR.md` (plan challenge), `ADVISOR-2.md` (three-reject escalation).
- Plan: designer, revision 6 (`PLAN.md`), plus the Gate 2 F5 wording fix.
- Gate 1 (opus-reviewer): r1-r4 `[REJECT]` (`g1-r1.md`..`g1-r4.md`), r5 `[EDITORIAL]` (`g1-r5.md`).
- Implementation: four Sonnet coder stages, S1-S4 (`impl1.md`..`impl4.md`). Translation: `tr1.md`.
- Gate 2 (opus-reviewer) r1 `[EDITORIAL]` (`g2-r1.md`), 23 reviewer mutants, all killed. Dispositions:
  - F1 (consume can race classify after close): carried to B-2b2 (settle-gated consume).
  - F2 (Absent and IoFailure both become `record (io)`): accepted limitation.
  - F3 (a malformed header or URL becomes V4 and is retried): carried to B-2b2 (refuse header control characters at intake).
  - F4 (a throw from openBody or open is over-charged): accepted limitation.
  - F5 (plan wording): fixed in `PLAN.md`.
  - F6 (the notifier builder is pinned only by a source guard): accepted; its device proof is in B-2c.

## Tests

- JVM: `:app:testUniversalDebugUnitTest`, 1116 tests, 0 failures (S4 run, confirmed UP-TO-DATE by the orchestrator's final run). Stage mutants killed: S1 21, S2 62, S3 19, S4 21.
- Rust: `cargo test --lib`, 1309 passed, 0 failed, 4 ignored (the fixture producer is `#[ignore]`).
- `pnpm check` was not run: no TS or Svelte file changed (the Gate 2 reviewer agreed).
- **Device row DV-B2b1-1 (MC-13653), PASS** (`dv1-result.md`). It ran on Note 9 phone 2 (`2ac80128013f7ece`), synthetic data, lease `b2b-dv1`; phone 1 was skipped by the pool because it still owed a reset.
  - APKs built from `a71a2863f`. The release APK was signed with the persistent test key (`DB99DBBC…8D63`); the debug APK is `184EDE15…D8A6`.
  - Each half updated B-2a's head APKs in place (release `A340FDC6…`, debug `C95FAADE…`), then rebooted, opened, hid, reopened and hid the app.
  - At all six CHECK tags there was no sched alarm, no job 23031, no `SchedJobService`, no app crash lines, no `no_backup/sched` and no `scheduled_runs_v1` channel. `BootRearmReceiver` holds both actions and ran after each update. I verified the result against the raw dumps.
  - The build used a `node_modules` junction to the main checkout, which is stale against the lockfile (vite 8.3.5 against `~8.3.7`, plus semver and rolldown patch versions). No TS changed and the B-2a base was built the same way. The `android-build` lease was taken after the build started (process slip, recorded here).

## Leftovers

1. **B-2b2 page ticket, for lane A to file** (MC-13651):
   - nativeClaimPort;
   - pageScheduleOwner (OI-3a);
   - boot selection;
   - the preparer, with too-large mapping (OI-4);
   - intake and importScheduledPair;
   - the switch, caps and cancel writers;
   - the `.bin` export leave-out with its en.ts keys and 7 locales (MC-13650);
   - http:// refusal at setup (MC-13655);
   - the convAllowance owner (OI-B);
   - Gate 2 F1 (settle-gated consume) and F3 (refuse header control characters at intake);
   - flipping `SCHED_SYNC_OPEN`.
2. **B-2c device rows**: end-to-end send, notifier and channel, and the stalled-body abort, which gates B-2c acceptance (MC-13658).
3. **Rust desktop incarnation**: OI-3b, deferred.
4. **R-3/#2192**: `RearmRegistry` room kept (reminder job ids 23100-23199).
5. **2194 PLAN amendments A-1..A-8**: fold back into `Agents/stages/2194/PLAN.md` (OI-C).
6. **Governance**: the translator write scope does not cover Android `res/values-*` (MC-13659).
7. **Lane A**: fold `Agents/mc/b2b.md`.
8. **Shared node_modules**: stale against the lockfile (carried from B-2a).

## Next stage

B-2b2 starts from merged main after this PR. Read this file, `PLAN.md` (sections on the page side and the OI list), `Agents/mc/b2b.md` and the B-2a handoff (`Agents/stages/2303/STAGE_HANDOFF.md`). Native ops are ready behind the bridge; flipping `SCHED_SYNC_OPEN` is the last step and needs the page writers and the export leave-out in the same PR.
