DIRECTION: proceed with corrections (two changes to the pass contract before stage A; the rest of the mechanism stands)

# Advisor challenge, #2192 R-2 + R-3, plan revision 6

Dispatch remindalarm-advisor-2, 2026-12-25. Trigger: expensive-to-reverse plan before implementation (PLAN.md section 14, OI4). Direction only; no gate verdict. Judged under the maintainer's answers relayed by the coordinator during the run: PQ1 = (b) show it late (60 minutes, new process, held item; reboot across due stays Missed), PQ2 = high importance, PQ3 = MC-13602 rule applied to reminders.

## Summary

- The core is sound and should be built: one file, one worker, one alarm, a durable claim before the post, native as the only decider on Android.
- With PQ1 = (b) the pass table in the shared contract is no longer coherent. It decides "Missed" from which broadcast or process happened to come first. Finding 1 replaces that with one verdict computed from durable facts. This is the blocking correction, and it also makes the table smaller.
- The coordinator's two checks: (1) I found no second post from the 60-minute rule in normal operation; one narrow path exists after a power loss (Finding 3) and Finding 1 closes it. (2) Yes, the boot pass can race the first sync into a different result, in three separate states (Finding 1).
- SYNC evaluates due items before it merges the payload. That can post a reminder the page has just removed, and it leaves a held reminder on a stale instant (Finding 2). Merge first, evaluate once.
- PQ1's "affects one row, N8 and M7" is an undercount: (b) also changes the BOOT and PACKAGE_REPLACED rows, N9, N10, M5, AS-6, AS-7 and four T3 rows.
- Nothing was built or run. Evidence is source reading at the worktree (base fb31282d3, clean) and the installed SDK sources (android-36).

## Findings

Most consequential first.

### 1. The boot and update passes record Missed by arrival order, which now contradicts the 60-minute rule (blocking)

Plan text: pass table, rows "BOOT, PACKAGE_REPLACED | not yet | missed" and "SYNC | not yet" (now: post if under 60 minutes); T3 "Force stop ... either order, same result"; N10.

Three trigger states, all with a held, unclaimed reminder due less than 60 minutes ago and a new process:

| State | Boot or update pass runs first | First sync runs first |
|---|---|---|
| Real reboot across due; the user opens the app before BOOT_COMPLETED reaches the receiver, or the phone never delivers it (auto-start managers) | Missed | Posted late. Contradicts "reboot across due stays Missed" |
| Android 15+ force stop; BOOT_COMPLETED is sent when the launch clears the stopped state | Missed. The ruling "a force-stopped reminder may also post" then holds on Android 14 and below but mostly not on 15+ | Posted late |
| App update installed while the alarm is merely late (the in-app updater: install, then Open). The update always kills the process, so `armedHere` is false | Missed, for a reminder the app could have shown. This is the case the maintainer just ruled on, reached through an update instead of a plain open | Posted late |

What goes wrong: the same reminder ends Missed or Notified depending on broadcast timing and Android version. No double post in any of these: one worker, and the first pass settles the item.

Root cause: `armedHere` and the pass reason are stand-ins for two facts the code can read directly. "Was the phone off at the due time" and "how late is it" do not depend on process identity or on which entry point ran.

Smallest correction: one verdict for a held, unclaimed item with `at <= now`, the same in every pass:

1. The device started after the item's time (`at` is earlier than the wall time of boot, which is now minus the time since boot) -> Missed, not delivered. This is "phone off or restarted across due" as a fact, not as a broadcast.
2. The pass is ALARM -> deliver, any lateness (an alarm that fires proves the system kept it).
3. Less than 60 minutes late -> deliver. BOOT and PACKAGE_REPLACED do not post themselves (MC-13601): they leave the item pending and set the alarm at now + 5 s, the branch the plan already has.
4. Otherwise -> Missed, not delivered.

Consequences:
- Order no longer matters; N10 becomes true again and can be a table test over (reason, lateness, booted-after-due) on one core. No "fresh core versus live core" fixtures.
- Real reboot across due is Missed even when BOOT_COMPLETED is late or never arrives. A reboot before due whose re-arm never ran falls under the 60-minute rule at the next open, which matches the ruling's intent.
- Android 15+ force stop behaves like 14 and below.
- An update across a late alarm posts late.
- `armedHere` stops being load-bearing. Keep it only if wanted as a widening of rule 3 (a process that armed delivers at SYNC beyond 60 minutes); dropping it removes M8 and half of N8 and changes nothing else.
- The boot time comes from the same clock port; no new file member. A clock set forward by J after boot makes items due within J after boot read Missed instead of late: the safe direction. If that matters, the alternative is to store `Settings.Global.BOOT_COUNT` at each arm and treat a changed count as rule 1; it is immune to clock changes but adds a file member and a write-order rule (no future alarm before the new count is durable) and reads a reboot-before-due as Missed.

Product note for the maintainer, not decided here: rule 2 has no lateness bound and rule 3 has 60 minutes. That is the plan's own asymmetry under (b); I am not proposing to change it.

### 2. SYNC judges due items before it merges the payload

Plan text: "SYNC does step 1, then step 2 on the stored items, then merges the payload", with one exception for a key that comes back with a future `at`.

Trigger A: a held reminder is due and not yet posted; the round's payload no longer contains its key. Cases: deleted or edited in the same minute it came due; the page deliberately sends no items because arms, ledger or switch are unreadable (stage C step 1: "the banner says nothing is posted").
What goes wrong: step 2 posts the stored item (now also in a new process, for 60 minutes), then the merge drops it. A deleted reminder notifies, or a post happens under a banner that says nothing is posted. The desktop timer already refuses this: `deliver` re-reads the list and skips an edited or removed item (reminderTimer.ts:128-132).

Trigger B: a held key comes back with an `at` that is now in the past while the stored `at` is still in the future (zone moved east, app opened after the new local due time).
What goes wrong: the rule only covers a new future `at`. The stored instant stays, the post comes hours later at the old instant, and T2 shows "Past, in pending -> Upcoming" for that whole time: silence while the list says Upcoming. MC-13295 accepts the old instant only until the app next opens.

Smallest correction: SYNC is step 1, then merge, then the due rule once over the merged items, then arm. Merge: a key absent from the payload is dropped without a post and without an outcome; every held key takes the payload's `at`; an unheld key is added only when it is in the future and has no outcome. The "future `at` skips step 2" exception disappears because it is the general case. Add to N7: absent due key -> no post; held key with a new past `at` -> judged at the new instant.

### 3. Second-post audit under the 60-minute rule (the coordinator's check)

Result: no second post in normal operation. It rests on four conditions; each should be a stated invariant with a test, because (b) widens what a new process may post.

| Condition | Why it holds | Add |
|---|---|---|
| A claimed item never reaches the 60-minute rule | Step 1 settles every claimed item (Notified if posted in this process or still shown, else Missed) before any due rule | N8 case: fresh core, SYNC, claimed item 10 minutes late -> no post. Mutant: the due rule reads claimed items |
| The rule applies to held keys only | "A key native does not hold is added only when `at > now`" | Mutant: the 60-minute rule applied to an unheld payload item. This guard is all that stands between (b) and a repost after a lost or set-aside file, and it is what keeps 0.1.4's past reminders silent |
| A settled key cannot come back | Outcome blocks re-add (M9); after the ack the ledger settles it and the page stops sending it | Covered by N7, P3 |
| One process, one worker | The manifest has no `android:process` on any component (checked) | State it; N19 can assert it |

BOOT_COMPLETED beside the first sync on Android 15+: both run on the one worker; the second finds an outcome and no item. A force stop also removes the app's shown notifications, so a claimed, unproven item reads Missed, not a repost. A late alarm that survives and fires after SYNC posted finds nothing due.

One narrow path does exist in the plan as written: the claim write ends with the rename done but the directory not synced (`IO_POST`, SchedFiles.kt:13-15), the plan posts ("a write that fails before the rename posts nothing"), power is lost, and after the restart the file shows the item unclaimed. If the user opens the app before the boot pass, the item is under 60 minutes late and unclaimed: posted again. Finding 1 rule 1 closes it without further work (the device started after `at`, so Missed). Independently, say in the contract what `IO_POST` on the claim write does; "no post, 10-minute retry, then Missed by step 1" is the conservative reading.

### 4. Texts that (b) makes untrue, beyond "one row, N8 and M7"

- T2 last sentence ("After a force stop the first round answers missed") and AS-6.
- T3 rows: Force stop; App update "came due during it"; Reboot across due (mechanism); Clock forward ("at latest when the app is next visible" is false in a new process beyond 60 minutes).
- N9 and M5 (boot pass leaves or records by broadcast), N10, M7.
- Android facts table: "A force stop kills the process ... If wrong: a due item could post late instead of reading Missed" no longer guards anything.
Leave none of these for the implementer to reconcile; stage A's brief is built from this contract.

### 5. Lateness is larger than the plan's wording, and it is the main source of the PQ1 state

`setAndAllowWhileIdle` is `set` with the heuristic window plus the idle allowance: "Like set ... this call always allows batching" and the call passes `WINDOW_HEURISTIC` (SDK android-36 AlarmManager.java:1194-1241); `set` says alarms far in the future are deferred longer than near ones (:441-447). The plan's own evidence gives up to one hour on Android 12+. So a reminder made hours ahead is routinely minutes late and can be much later; below Android 12 no cap is documented. The maintainer's ruling covers the list's honesty, not punctuality.
Direction: no mechanism change now (MC-13201 accepts inexact). Make DR-3 measure it: a reminder set at least two hours ahead, screen off, not forced Doze, lateness recorded, on the Note 9. If the result is poor, the option inside current approvals is a second alarm through `setWindow` (no permission; windows under 10 minutes are stretched to 10 on Android 12+, :590-594; not delivered in Doze) under its own identity beside the while-idle one. The pass is idempotent, so whichever fires first delivers. That is a maintainer trade-off (one more alarm against the shared quota), not part of this PR unless the measurement asks for it.

### 6. Smaller points

- Channel creation. Importance is fixed at creation (PQ2 = high), and before the channel exists `schedNoticeAllowed` counts it as allowed (SchedNotifier.kt:44-47). If the channel is created at the first post, system settings show no Reminders category until a reminder has fired and "Open notification settings" lands on a page without it. Create it at the first sync that carries an item, or at `askPermission`; never at graph build.
- "Listed only" after one failed round. Native still holds the last good copy and its alarm, so those reminders post while the list, the card label and the model's outcome note (reminderNote.ts:72 reads `canNotify`) say listed only. It errs on the safe side and I would keep it, but name it as a limitation and confirm the next round is retried on the 60-second tick, so the state lasts one tick and not a session.
- Past trigger times are documented: "If the stated trigger time is in the past, the alarm will be triggered immediately" (AlarmManager.java:421-422). The facts table can move that row from NOT FOUND to found; "now + 5 s" stays harmless.
- 0.1.4 upgraders were never asked for the notification permission (the drift table says the old ask did nothing). On Android 13+ their armed reminders end "Missed, notifications off" unless they open Settings > Reminders. The plan's reading of MC-13290 (no ask at boot) is a product reading the maintainer has not been shown. See Open items.

## Simpler path

Where the plan is more complex than the need:

1. The pass table. Five rows over (reason, `armedHere`) become the four-step verdict of Finding 1 over (booted after due, reason is ALARM, lateness). Same guarantees, order-independent, no process-memory input, fewer fixtures. This is the only place where I would replace the mechanism rather than adjust it.
2. SYNC. "Step 2 on stored items, then merge, except keys that return with a future `at`" becomes "merge, then judge once". One evaluation site instead of two orders.

Not simpler, keep as designed:
- Per-entry workers in `BootRearmReceiver`. Each feature's pass must run on its own worker and the broadcast must outlive both; a counter is the least that does it. The current receiver builds the sched graph before any entry (BootRearmReceiver.kt:53), so the isolation is needed once reminders depend on it.
- `ack` as its own method. Folding it into the next sync saves a method and none of the ordering logic.
- The claim write. It costs one extra synced write per delivery and is the only thing that makes "never twice" hold across a kill. Posting first and recording after cannot give that.
- One alarm instead of one per id.

## PQ1 advice

Settled by the maintainer as (b) while this ran. I concur, for reasons the question text understated:
- Under (a), opening the app is what causes the miss: the pass records Missed and step 4 cancels an alarm that was still pending and would have posted.
- The common cause of a new process with a past, unshown reminder is ordinary process reclaim plus a late inexact alarm, not a force stop. "A few minutes" in the plan's cost line conflicts with the plan's own evidence (up to an hour on Android 12+).
- The case (b) gets "wrong", a force-stopped reminder posting within the hour, is rare and shows the user their reminder with its due time.

Does the design hold under either answer? Under (a) it is internally consistent but fails the stated outcome in a frequent state. Under (b) it holds only with Finding 1; without it the result depends on arrival order and Android version, and one power-loss path can post twice.

PQ2 (high): no design effect beyond the channel being effectively permanent under the id `reminders_v1`; a later change of importance needs a new channel id. PQ3 (MC-13602 rule): holds; the legacy clear runs on the reminder worker, so it cannot interleave with a pass.

## Keep as is

- Native alone decides on Android; the page timer and page posts are gated off (`pagePostsHere`), including `scheduleToolReport.notifyOnce` (scheduleToolReport.ts:114-125), which would otherwise call `new Notification` once `canNotify()` turns true.
- Claim durable before post; an unproven claim ends Missed.
- The alarm set before anything is posted, with the 10-minute fallback.
- Unheld past keys never added; a key with an outcome never re-added; outcome, then ledger write, then ack.
- Own file, worker, alarm identity and bridge name, apart from the scheduled-run graph; `noBackupFilesDir`; unknown members kept; newer refused; unreadable set aside, never overwritten.
- Restore: both native clears run, either failure stops the restore; the seal checked in the same tick as the send.
- R-2 and R-3 in one PR. Shipping R-2 alone would lose every reminder at each reboot.
- No new permission, no exact alarm.

## Open items

1. Maintainer (product, small): reminders made in 0.1.4 on Android 13+ with the permission never asked. Options: no ask until the next creation (the plan), or one ask at the first open that finds armed future reminders. Offer "not in this ticket" separately.
2. Maintainer, only if DR-3 measures poor punctuality: the windowed second alarm of Finding 5.
3. Gate 1 should confirm the reading of MC-13292 that the plan flags, in its new form: the boot pass may record Missed only for a reminder due before the device started (rule 1) or more than 60 minutes ago.
4. Residual limit to name, not to fix: Android caps the notifications one app may show at once (about 50, from memory, not checked here); a post beyond it is dropped without an error and would be recorded Notified.

## Evidence and uncertainty

Scope read (worktree `C:\Projects\RisuTanium\.claude\worktrees\remindalarm`, base fb31282d3, status clean at dispatch): plan-r6.md, sizing-r2.md, android-docs.md; Agents/stages/2192/PLAN.md (whole); MC-13201, MC-13204, MC-13290 to MC-13299, MC-13600 to MC-13603 in Agents/Maintainer-Context.md; Kotlin: SchedPlatform, SchedRearm, SchedFiles, BootRearmReceiver, SchedNotifier, SchedAlarmReceiver, HostMessageListener, SchedBridge, ChatTarget (whole), MainActivity (lines 188-310 and a symbol search); TypeScript: reminderTimer, remindDue, remindLedger, pageCanNotify, scheduleRestoreClear, launchTarget (whole), schedHost (lines 1-110), scheduleToolReport (95-155); AndroidManifest.xml by search. Not read: BridgeScope, SchedState, remindCommands, scheduleState, hostBridge, hostChannelFake, RemindersSettings.svelte. Enumerations here are PARTIAL by that list.

Executed: file reads and searches only. No build, pnpm, test or device run.

Verified in source:
- `setAndAllowWhileIdle` semantics, past-trigger rule, `setWindow` 10-minute note: `%USERPROFILE%\AppData\Local\Android\Sdk\sources\android-36\android\app\AlarmManager.java` lines 421-447, 590-594, 1194-1241.
- `Settings.Global.BOOT_COUNT` exists since API 24: same SDK, android/provider/Settings.java:18103-18109. minSdk 24, targetSdk 36: src-tauri/gen/android/app/build.gradle.kts:51-57.
- No `android:process` in the manifest (search, zero matches).

Inferred, not verified here (no AlarmManagerService source or device available): the update kills the process before MY_PACKAGE_REPLACED; a force stop removes the app's shown notifications; the size of the heuristic window below Android 12; the order of BOOT_COMPLETED against the first sync on Android 15+ (Finding 1 is built so that the order does not matter); the per-app notification cap. The power-loss path in Finding 3 is reasoning from SchedFiles.kt's write classes, not a reproduction.
