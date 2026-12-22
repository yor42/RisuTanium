STATUS: PLAN READY

# #2528 Native restore: notification line when the copy stalls (Tier 2 plan)

Intended path: Agents/stages/2528/PLAN.md in worktree C:\Projects\RisuAI\.claude\worktrees\nrstall. The direct-tool hook DENIED that Write (role=designer, no grant; this role never receives a repository grant), so the plan is here; the Orchestrator copies it into the worktree.

Base: origin/main 07c2ba6c5, branch claude/nrstall. Designer plan; not reviewed. All paths below are relative to `src-tauri/gen/android/app/src/` unless they start with `src-tauri/` or `src/`. Line numbers are as read on 07c2ba6c5.

## Summary

- "Stalled" = the native restore's copied-bytes counter (with its planned bytes) unchanged for RESTORE_STALL_MS = 5 min on SystemClock.elapsedRealtime. It is a presentation state only; the copy, the wake lock and the deferred stop are untouched.
- A pure Kotlin `RestoreStallTracker` (injected clock, no android imports) lives in KeepAliveNotice.kt next to RestoreLine. `restoreLineOf` takes the tracker as a required argument and feeds it at every read, so each build and each 2 s check use the same tracker and a build cannot show "stalled" unless the tracker says so.
- `RestoreLine` gains `stalled: Boolean` (no default), so entering and leaving the stall changes the line identity and the existing repost rule reposts. Timers, chain and delay are unchanged.
- Stalled card: title stays "Restoring backup: 42%" (MC-14443), content text is the new line, the bar stays determinate at the frozen percent, no action (MC-14442/MC-14444), and the public version's title is the stall line.
- One new resource key `keepalive_restore_stalled`, English "Waiting for the backup file to respond", in all 8 values folders (translator writes 7). No en.ts change: the page has no stall text and does not read `idleMs`.
- Not a critical contract (no persisted data, no copy/commit, lock or stop lifecycle change). Routine Gate 2 plus the ui-copy review questions.

## Requirements and scope

In scope (issue #2528; MC-14445 scope cut deferred it here; MC-15223 names #2528 as follow-up; maintainer product ruling 2026-12-22 "Plain and calm"):
1. While a native .rtb restore copies and its counter does not move for a bounded interval, the keep-alive card shows a calm line that the restore is still going and waiting on the file. No blame, no action, no Stop.
2. The line leaves when bytes move again, when the copy ends (copied = -1), and when a new job starts (count restarts, lower or equal).
3. Deep-sleep safe clock; in-memory state only; one notification chain; no new timer.
4. Strings in all 8 Android values folders following ui-copy.

Out of scope: any way out of a stalled copy (#2522, bounded detach), the page reattach card and its busy refusal (MC-15223), #2566, #2523 part A, the Rust job and its counters, NativeImportKeepAlive policy, the page's in-app progress alert (`rtbRestoreCopying`).

## Approach and stages

One stage, one coder, then the translator.

### Step 1: stall definition (decision with code evidence)

Counter behaviour (REOPENED, `src-tauri/src/native_rtb_restore.rs`):
- `copied_bytes()` returns `progress.bytes` only while `copying`, else -1 (726-733); `planned_bytes()` likewise (735-742). `planned_bytes` is added during planning (823), before `copying` is set in `start` (1518-1523), so it is constant while copying.
- `progress.bytes` advances per piece of at most PIECE_BYTES = 1 MiB (41) after the piece is read, hashed and CRC-checked, before it is written (1265-1291); up to MAX_WORKERS = 4 workers run in parallel (1019, 1478), so any worker's piece moves the sum.
- Present-target entries (mode 1) add `item.size` only after `target_holds` has read the whole existing target file (1167-1192, 1256-1260): the longest legitimate no-advance window for one worker on a large file in app storage.
- After the last piece, `flush_directories` and the final `source.stamp()` run with `copying` still true and bytes == planned (1402-1407); `copying` clears in `publish` (1441).
- Zero-size entries advance `written`, not `bytes` (1298); the Rust `idle_ms` (`touch`, 562-569) counts those too, but it is exposed only in the status JSON and the page does not read it (grep `idleMs` in `src/`: only `src/ts/drive/tests/nativeRtbRestoreFake.ts:194`).

Legitimate gaps are therefore: one 1 MiB piece read from the source (only long on a provider whose reads block, e.g. a proxy fd backed by network; INFERRED, provider-dependent), a whole-file CRC read of one present target (seconds to about a minute for multi-GB files), directory flush (seconds). A 5 min gap needs every worker blocked at once, i.e. aggregate source throughput under about 3.5 KB/s, which a person would call stalled anyway, and the line's wording ("waiting for the backup file") is then true.

Bound: `RESTORE_STALL_MS = 300_000L` (technical choice, commented like COUNT_STALE_MS). Why not the lock's 1 h (`NATIVE_IMPORT_LOCK_TIMEOUT_MS`, NativeImportKeepAlive.kt:13-14)? The lock bound answers a different question (when holding the CPU awake stops being worth it), and the defect in #2528 is exactly the hour of a frozen percent. Relation to the lock, kept as a tested invariant: `RESTORE_LINE_MS * 30 <= RESTORE_STALL_MS < NATIVE_IMPORT_LOCK_TIMEOUT_MS`. The line is therefore already showing when the lock lets go; the release changes nothing visible (no copy narrates it), and the line stays while the device may sleep. Both rules react to a change of the count: the change that re-takes the lock (`poll`, NativeImportKeepAlive.kt:81-85) is the same change that clears the line. The lock watches the summed import/export/restore count (`nativeJobBytes`), the line only the restore count; the restore line is about the restore, so that is the right signal.

Clock: `SystemClock.elapsedRealtime()`, injected, same as the policy (KeepAliveService.kt:643-650). The 2 s chain uses Handler (uptime) and pauses in deep sleep, but the tracker compares timestamps taken at each feed, so the first feed after waking sees the real elapsed time.

Reset key: (copied, planned). Any change of either restarts the window; copied < 0 clears the remembered pair. Planned is in the key so a new job whose count equals the old one (both 0, no -1 seen between two feeds) still restarts. Residual: a new job with the same copied and planned and no -1 observed between two feeds (needs a whole close/pick/plan/start inside about 2 s) would carry the old window; harm is one early stall line that clears at the first piece. Accepted, documented in the tracker comment.

### Step 2: tracker and line (KeepAliveNotice.kt, restore block 636-708)

- Add `const val RESTORE_STALL_MS = 300_000L` with the rationale and the lock relation.
- Add `class RestoreStallTracker(private val now: () -> Long)` with one method `observe(copied: Long, planned: Long): Boolean`: copied < 0 forgets the pair and answers false; a pair different from the remembered one is remembered with `since = now()` and answers false; the same pair answers `now() - since >= RESTORE_STALL_MS`. No other state; main thread only; nothing persisted.
- `data class RestoreLine(val percent: Int?, val stalled: Boolean)`: no default value, so every construction chooses, and `stalled` is part of equality.
- `restoreLineOf(copied, planned, stall: RestoreStallTracker): RestoreLine?`: always calls `stall.observe(copied, planned)` first (so the end resets it), then null for copied < 0, else `RestoreLine(restorePercent(copied, planned), stalled)`. The two-argument form is removed, so the service cannot read a line without the tracker.
- `restoreNoticePlan(line, title, stalledText: String, sdk)`: unchanged when not stalled. When stalled: `text = stalledText`, `bigText = null`, `actionLabel = null`, chronometer off, progress exactly as today (determinate at the frozen percent; indeterminate when percent is null), public version `PublicPlan(stalledText, false, 0L, null, authRequired)`.
- `shownNoticePlan` gains `stalledText: () -> String`, called only for a stalled line.
- `restoreLineRepostWanted` and `restoreLineDelayMs` keep their code; their comments note that a stall change is a line change and that the check keeps running at RESTORE_LINE_MS while stalled.
- Update the file header comment ("two Android resources" becomes three) and the restore block comment (stall rule, ruling reference, bound rationale). No line numbers in comments.

### Step 3: service wiring (KeepAliveService.kt)

- Field next to `shownRestore` (69-70): `private val restoreStall = RestoreStallTracker { SystemClock.elapsedRealtime() }`. Per instance: a new service instance during a copy restarts the window (at most one extra bound before the line shows). Nothing persisted; process death forgets it.
- `readRestoreLine()` (145-149) passes `restoreStall` to `restoreLineOf`. It stays the only reader, used by `repostIfRestoreLineChanged` (138-142; fed every 2 s and from the 15 s poll at 117-119) and `buildNotification` (546).
- `buildNotification` (547) passes `{ getString(R.string.keepalive_restore_stalled) }`. Add one diagnostic log when the shown line's `stalled` flips (no content): "Restore line stalled" / "Restore line moving", beside the existing shown/ended log (554-556), for device evidence.
- No new Runnable, Handler post or poll interval.

### Step 4: strings

- New key `keepalive_restore_stalled`, no placeholder. English (values/strings.xml, after `keepalive_restore` at 17): `Waiting for the backup file to respond`.
- Rationale against ui-copy: states the current outcome only; no blame, no remedy because none exists (MC-14442), no narration of the lock, no reassurance sentence. The title above it still says "Restoring backup: 42%", so the title carries that the restore is still in progress. The maintainer's example second sentence ("It continues when the file responds") is left out: "waiting" already implies it, and one short line fits a collapsed notification without BigTextStyle (which would need a device check that the bar survives the expanded template).
- `keepalive_restore` and `keepalive_restore_percent` are unchanged; the percent stays in the title.
- Translator writes the 7 non-English folders from that English. Keep each file's bytes: working tree CRLF (index LF); `values` and `values-ko` end without a final newline, the other six end with one (measured). Korean: add the one line only; existing maintainer edits untouched.
- Page: en.ts has `rtbRestoreCopying` (5851) and the reattach keys (886-887) but no stall text, and nothing in `src/` reads `idleMs`. No en.ts or localeParity change.

## Expected files

| File | Owner | Change |
|---|---|---|
| main/java/io/github/yor42/risutanium/KeepAliveNotice.kt | sonnet-coder | tracker, constant, RestoreLine field, restoreLineOf/restoreNoticePlan/shownNoticePlan signatures, comments |
| main/java/io/github/yor42/risutanium/KeepAliveService.kt | sonnet-coder | tracker field, readRestoreLine, stalled-text lambda, flip log |
| test/java/io/github/yor42/risutanium/NativeRestoreLineTest.kt | sonnet-coder | update existing calls; add T1-T11 |
| main/res/values/strings.xml | sonnet-coder | English key |
| main/res/values-{de,es,ja,ko,vi,zh-rCN,zh-rTW}/strings.xml | translator (after coder) | one line each |
| Agents/stages/2528/PLAN.md | Orchestrator (copy of this file) | plan record |

Not touched: NativeImportKeepAlive.kt, NativeStreams.kt, Rust, src/lang, KeepAliveNoticeTest.kt, NativeImportKeepAliveTest.kt (T10 builds its own fake lock), anything of #2566, #2523 part A, #2522. Serialize coder then translator (one app writer per checkout).

## Invariants and compatibility

- I1: a stalled line requires the same (copied, planned) for at least RESTORE_STALL_MS on the injected clock.
- I2: any change of the pair, an end (-1) or a new job clears it at the next feed; feeds happen at every build and every check.
- I3: no action while a restore line shows, stalled or not (MC-14442, MC-14444).
- I4: wake lock, deferred stop, Rust job and counters unchanged; the tracker affects only the card.
- I5: no new timer; one chain pending exactly when `restoreLineDelayMs` wants one.
- I6: nothing persisted; no storage, `.bin`/`.rtb` or upstream compatibility surface (MC-175/MC-223/MC-350 not engaged).
- I7: RESTORE_LINE_MS * 30 <= RESTORE_STALL_MS < NATIVE_IMPORT_LOCK_TIMEOUT_MS.

## Acceptance scenarios

- S1 slow but moving: bytes change at intervals just under the bound for a long run: never stalled.
- S2 enter: unchanged pair for exactly the bound: stalled; one ms less: not.
- S3 exit on bytes: stalled, then bytes move: not stalled; re-entry needs a new full bound.
- S4 exit on end: copied -1: no line; a later job starting at the old pair is not stalled until a full bound.
- S5 new job, lower count (no -1 between feeds): not stalled, window restarts. S5b same copied, other planned: same.
- S6 deep-sleep jump: feeds 2 h apart with the same pair: stalled at the later feed; with a changed pair: not.
- S7 repost on enter and exit; delay unchanged while stalled.
- S8 stalled plan: percent title, stall text, frozen determinate bar, no action, public title = stall text; non-stalled plan unchanged.
- S9 end-to-end through restoreLineOf with a fake clock.
- S10 lock interplay: line stalled while the lock is still held; lock released at 1 h with the line still stalled; one byte change re-takes the lock and clears the line in the same step.
- S11 key present and non-empty in all 8 folders; old keys kept.

## Required tests

All in NativeRestoreLineTest.kt (Kotlin JVM). Command from `src-tauri/gen/android`: `./gradlew --no-daemon :app:testUniversalDebugUnitTest --tests io.github.yor42.risutanium.NativeRestoreLineTest` (CI task `:app:testUniversalDebugUnitTest`, ci.yml:248; JBR 25 is known not to build, use the project JDK). "Seam base" = 07c2ba6c5 plus the new signatures with base-equivalent behaviour (observe always false; restoreNoticePlan ignores `stalled`); the coder demonstrates each reproducer there before writing the real rules. All reproducers below: DESIGNED, NOT DEMONSTRATED.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 slow_but_moving_copy_never_stalls | S1 | compatibility guard (passes on seam base and after) | n/a; protects against a too-short bound or a window not restarted on change | fake clock; 20 steps of (bound - 1) with bytes +1 MiB, plus 2 s feeds in between |
| T2 stall_enters_at_the_bound_not_before | S2 | regression reproducer | seam base: assertTrue(stalled) at exactly the bound fails | fake clock, fixed pair |
| T3 moving_bytes_clear_the_stall_and_restart_the_window | S3 | regression reproducer | seam base: the stalled-true precondition fails | fake clock |
| T4 copy_end_clears_and_forgets_the_pair | S4 | regression reproducer | seam base: stalled precondition fails | fake clock; -1 then the old pair |
| T5 new_job_with_a_lower_count_restarts_the_window, T5b same_copied_other_planned_restarts | S5, S5b | regression reproducer | seam base: stalled precondition fails | fake clock |
| T6 deep_sleep_time_counts_toward_the_stall | S6 | regression reproducer | seam base: assertTrue after a 2 h jump fails | fake clock jumped by 7_200_000 |
| T7 stall_change_is_a_line_change_and_keeps_the_2s_check | S7 | compatibility guard | passes on seam base (data class equality); kills M11 | literal RestoreLine values |
| T8 stalled_plan_keeps_the_title_and_bar_and_shows_the_line | S8 | regression reproducer | seam base: assertEquals(stalledText, plan.text) fails ("" found) | literal strings as the service would format them |
| T9 restore_line_of_feeds_the_tracker_at_every_read | S9 | regression reproducer | seam base: RestoreLine(50, true) expected, (50, false) found | fake clock, sequence incl. -1 |
| T10 stall_line_precedes_the_lock_release_and_clears_with_reacquire | S10, I7 | compatibility guard plus invariant | lock part passes before and after; the stall assertions fail on seam base | NativeImportKeepAlive with a local non-counted fake lock, shared fake clock and byte source; poll every 15 s, line every 2 s |
| T11 stalled_key_is_in_every_values_folder | S11 | regression reproducer (resource) | 07c2ba6c5 as is: assertion "keepalive_restore_stalled missing in values" fails (pure file read, no compile dependency on new code) | reads `src/main/res/values*/strings.xml` relative to the module dir, as SchedNotifierPolicyTest does; asserts the 8 folders exist and each has non-empty `keepalive_restore_stalled`, `keepalive_restore`, `keepalive_restore_percent` |

Existing tests in the file are updated mechanically (`RestoreLine(x)` -> `RestoreLine(x, false)`, `restoreLineOf` with a tracker, `restoreNoticePlan` with a stalled text); they remain compatibility guards and keep their assertions.

## Mutants to kill

Run each on a scratch copy outside the repository, one at a time.

| id | mutant | must fail |
|---|---|---|
| M1 | `>=` -> `>` in observe | T2 |
| M2 | RESTORE_STALL_MS = NATIVE_IMPORT_LOCK_TIMEOUT_MS | T10 (I7) |
| M3 | `since` set only on first sight, not on change | T1, T3 |
| M4 | reset key compares copied only | T5b |
| M5 | copied < 0 does not forget the pair | T4 |
| M6 | restoreLineOf skips observe when copied < 0 | T9 |
| M7 | restoreLineOf builds the line with `stalled = false` | T9 |
| M8 | restoreNoticePlan leaves text "" when stalled | T8 |
| M9 | public title not switched when stalled | T8 |
| M10 | stalled bar made indeterminate or dropped | T8 |
| M11 | `stalled` moved out of the data class constructor (not in equality) | T7 |
| M12 | observe reads System.nanoTime/currentTimeMillis instead of `now` | T2, T6 |
| M13 | key removed from one non-English folder | T11 |
| M14 | stalled plan gains the page's Stop label | T8 |

Not killable by JVM tests (reviewer inspection plus device rows): the service creating a fresh tracker per read, or using `SystemClock.uptimeMillis`. The required-argument signature makes the first visible in the diff.

## Risks and trade-offs

- R1 false stall on a pathologically slow source: accepted; the line is then true and clears by itself. Flapping near the bound gives silent reposts only (onlyAlertOnce, silent).
- R2 a stuck target write (not source) shows "waiting for the backup file": the counter cannot tell them apart; app-storage hangs are far rarer than blocking provider reads. Accepted.
- R3 the bound is a technical choice the maintainer did not fix; a reviewer may argue another value. I7 bounds the range.
- R4 per-instance tracker restarts on a new service instance. Accepted (in-memory by requirement).
- R5 the public version title becomes the stall line while stalled (no percent on a hidden-content lock screen). Chosen so the lock screen does not show the frozen number the issue is about.
- R6 translation length: one notification line; device row D7 checks the longest locales.

## Rewrite alternative

Not required (no Gate 1 verdict; brief does not ask).

## Finding dispositions

Not a revision.

## Premises

- P1 REOPENED: restore line read, repost and chain code (KeepAliveService.kt 104-165, 439-447, 542-557; KeepAliveNotice.kt 636-708).
- P2 REOPENED: lock policy, its 1 h bound, 15 s poll, elapsedRealtime clock (NativeImportKeepAlive.kt 10-14, 72-90; KeepAliveService.kt 643-662).
- P3 REOPENED: Rust counter semantics, piece size, workers, present-target read, flush window (native_rtb_restore.rs lines cited in Step 1).
- P4 REOPENED: no page use of `idleMs`; en.ts has no stall text.
- P5 REOPENED: 8 values folders with the two restore keys; line endings measured by byte count; `git ls-files --eol` shows i/lf w/crlf.
- P6 REOPENED: MC-14440..14445 (Maintainer-Context.md 58155-58177), MC-15223 (Agents/mc/nrb.md), MC-15040..15046 (Agents/mc/nra.md; none bears on the card), issue #2528 body (`gh issue view 2528`).
- P7 INFERRED: proxy-fd providers can block reads for long periods; provider-dependent, not verified on device.
- No sizing packet was named in the brief; nothing is INHERITED FROM SIZING.

## Gate guidance

Critical contract: no. No persisted read/write/GC, no copy or commit order, no dirty tracking, no migration, no security enforcement; the wake lock and deferred stop are untouched (NativeImportKeepAlive.kt unchanged). Gate 2: fresh native Sonnet reviewer with the ui-copy review questions for the one new string. The string states a temporary wait, not a loss/partial distinction, so Opus is not required by ui-copy.md step 4; the orchestrator may still choose it. No senior-advisor (cheap to reverse).

Device rows owed on a Note 9 (list only, not run). Stall method needed: a scratch DocumentsProvider test app (separate package, synthetic .rtb, proxy fd whose reads block or throttle until an adb broadcast) outside the repository; a network provider with Wi-Fi off is an alternative whose behaviour is UNCERTAIN.
- D1 block reads for over 5 min: title "Restoring backup: N%", text = stall line, frozen determinate bar, no Stop; logcat "Restore line stalled".
- D2 release the block: stall text gone within about 2 s, percent moves; logcat "Restore line moving".
- D3 make reads fail while stalled: the restore card ends and the page's card returns; no stall text left.
- D4 secure lock screen with hidden content while stalled: public card shows the stall line.
- D5 throttled reads (1 MiB per 60 s) for 15 min: no stall line.
- D6 (long, optional) stall past 1 h with the screen off, then wake: line still stalled; release: lock taken again (`dumpsys power` shows risutanium:nativeImport) and the line clears.
- D7 device language ko and de: the line fits or ellipsizes acceptably in the collapsed card.

## Proposed decisions

- The stall line ruling of 2026-12-22 ("Plain and calm", no action): Kind: product ruling (record in this session's Agents/mc file).
- Bound 5 min and the public-title choice are technical/presentation choices made in this plan; no MC unless the maintainer overrides.

## Open items

- O1 (non-blocking): if the maintainer wants the example's second sentence, it needs BigTextStyle and a device check that the bar shows in the expanded template.
- O2 (non-blocking, not this ticket): the in-app `rtbRestoreCopying` progress alert has no stall state although Rust exposes `idleMs`; candidate follow-up beside #2522.
- O3: a device stall tool (scratch DocumentsProvider) is owed for D1-D6; Orchestrator decides whether to build it or accept JVM evidence plus D7 only.
- O4: copy this file to Agents/stages/2528/PLAN.md in the worktree (designer Write was denied there).

## Artifacts

C:\Users\yor42\AppData\Local\Temp\nrstall-design2\result.md (this file). No repository writes.
