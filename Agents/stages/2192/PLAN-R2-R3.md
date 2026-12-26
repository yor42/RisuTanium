STATUS: PLAN READY

# #2192 R-2 and R-3, plan revision 8: the Android reminder alarm and its re-arm

Base fb31282d3. This file stands alone: Gate 1 and the coders read no earlier revision. It replaces sections 3.4, 3.5 (R-2, R-3) and their parts of 5 to 9 and 14 in `Agents/stages/2192/PLAN.md` ("the stage plan"); the rest of the stage plan stands. No product code was built or run; a scratch simulation of the rules was (see Simulation). "Design choice" = for Gate 1 to accept.

## Summary
- One PR for R-2 and R-3. R-3 is one registry entry plus a receiver fix; without it a reboot loses every reminder.
- One native file, one worker, one alarm at the earliest pending time. A claim is durable before the post, and a claimed reminder is never posted again.
- The boot and update passes only read the file and set the alarm. They record nothing, so a time zone change can no longer turn a waiting reminder into a final Missed.
- Only two things settle a reminder: an alarm that tries to post it, or the sync when the app is open, which uses the current time zone.
- The alarm carries one number, the earliest due time it answers for. An alarm therefore never posts a reminder that a boot pass passed over. Nothing about this is stored in the file.
- A read error, a corrupt file and a newer file are three different cases. A restore's clear moves aside any file it cannot use, so the old profile cannot post and the restore is not blocked.
- The list has one ordered table (T2), and every way a page round can end is in one table.
- MC-16475 settled the last open product question. No product question is open.

## Requirements and scope
| Need | Authority |
|---|---|
| Inexact native notification, also with the app in front; tap opens the conversation, or Settings > Reminders | MC-13201, MC-13299, MC-13294 |
| Survives reboot and app update; the shared boot receiver posts nothing | MC-13292, MC-13601 |
| Not delivered at its time (phone off, permission off, force stop) = Missed until dismissed | MC-13293 |
| App opened, due under 60 minutes ago, not yet shown: post it then. Older: Missed. Phone off at the due time: Missed | MC-16470 (amends MC-13293) |
| Due after the phone started but before the first unlock: posted a few seconds after the unlock if under 60 minutes late, otherwise Missed | MC-16475 |
| Sound and pop-up | MC-16471 |
| Own switch, default on, kept on restore; off only stops posting | MC-13290, MC-13299 |
| Permission asked at first creation; a decline still creates | MC-13290 |
| Permission asked once at launch when armed future reminders wait | MC-16474 |
| Restore disarms; a failed clear replaces nothing | MC-13291, MC-13296 |
| A WebView without the message channel: native reminders cleared, "Listed only" | MC-16473 |
| Title "Reminder", 500 characters, lock screen "Reminder" only, due time when late | MC-13299 |
| Wall time is kept; a zone change is corrected at the next open | MC-13295 |
| Reminders saved by 0.1.4 fire after the first open, no "Turn on again" | MC-350, AS-R4b |

User workflow: create a reminder, close the app, get the notification, tap it, land in the conversation. The list always tells what happened.

Out of scope: exact alarms, repeats, character chats, snooze, TIME_SET and TIMEZONE_CHANGED receivers, reminders on a WebView without the message channel, Windows desktop notifications (MC-16472, scope cut, #2934).

## Drift against the stage plan
| Stage plan says | True at the base | Consequence |
|---|---|---|
| R-3 adds RECEIVE_BOOT_COMPLETED and `ReminderBootReceiver` | Both exist, shared (`BootRearmReceiver`) | One registry entry |
| MY_PACKAGE_REPLACED not approved | Approved (MC-13601) and wired | Re-arm after an update does not depend on alarm survival |
| - | `BootRearmReceiver` builds the scheduled-run graph first and runs all entries on its worker | A graph failure would skip reminders: each entry gets its own worker (stage B) |
| Prefs keys `v1`, `delivered_v1` | `SchedStore.write` over `FileFsOps`: temp file, fsync, rename | One file; claim and record are atomic |
| One alarm and data URI per id | The while-idle limit is per app and shared with scheduled runs | One alarm |
| `syncReminders`, `takeReminderDeliveries`, `pendingReminderIds`, `clearReminders`, own settings link | `hostRequest` gives id-matched replies; `openNotificationSettings` exists | Four methods: `sync`, `ack`, `clear`, `askPermission` |
| Sync sends only future items | A late alarm plus a sync would drop a due item | The page sends past unsettled items too |
| Intake writes a record for an older version | Nothing reads such a record | Write only for the current version |
| Asks permission through `requestNotifications()` | That reads the web `Notification`; with none it answers `unsupported` and asks nothing | Android needs a native ask |
| `canNotify()` gates only reminders | `scheduleToolReport.notifyOnce` also uses it to call `new Notification` | A separate predicate for page posts |
| launchTarget: "second shape" | Reworked: phases, `launchClaimed`, startup resume | Target union through the same slot and claim (stage D) |
| Saved by "0.1.3 or 0.1.4" | Only 0.1.4 has the reminder modules, byte-identical to the base | No format change needed. That the published 0.1.3 was built before them is INFERRED |
| HostJobIds reserves 23100..23199 | No job is needed | Left reserved, unused |

## Approach and stages

### Shared contract (goes into every stage brief, with T2 and the round table)
**File** `noBackupFilesDir/remind/state-v1.json`:

`{v:1, notify, title, items:{<key>:{at, text, late, conversationId, claimedAt?}}, outcomes:{<key>:{state, reason?, at, slotAt}}}`

`key` = the page's `remindTag`: `rem:<id>:<slot>:<updatedAt>`, one per version of a reminder, opaque to native, also the notification tag. "Held" = the key is in `items`. Native edits the parsed tree, so unknown members survive.

**Bridge** `bridge:'remind'`, replies `remind.<method>` with `ok:true` or `ok:false, code`:
| Method | Argument | Reply |
|---|---|---|
| `sync` | JSON text `{v:1, notify, title, items:[{key, at, text, late, conversationId}]}` | `pending:[key]`, `outcomes:[{key, state, reason?, at, slotAt}]`, `allowed` |
| `ack` | JSON array of keys | ok |
| `clear` | none | ok, or `io` |
| `askPermission` | none, fire and forget | none |

Refusal codes:
| Code | Meaning |
|---|---|
| `malformed` | The payload is refused whole; nothing changed |
| `newer` | The file was written by a newer build; nothing changed |
| `io` | A read or write failed. The file may or may not hold the change; the next sync reports the truth |
| `alarm` | The file is saved but the alarm could not be set |
| `busy` | The worker did not accept the call. Nothing was read or changed |

Missed reasons: `reminders-off`, `notifications-off`, `not-delivered`. Native calls `window.__risuTaniumRemindChanged?.()` after a delivery and after a permission answer.

**The alarm** has two values: the time it fires, and `from`, the earliest due time it answers for. `from` travels as an extra of the alarm's intent. A pass that sets the alarm sets both. An alarm without a readable `from` answers only for what comes due from now on.

**The verdict** for a held, unclaimed item with `at <= now`. The first matching row decides:
| # | Fact | Verdict |
|---|---|---|
| V0 | The switch is off. For SYNC: off if the stored value or the payload value is off | Not delivered, `reminders-off` |
| V1 | `at < now - sinceBoot`: the phone started after the due time | Not delivered, `not-delivered` |
| V2 | ALARM pass and `at >= from` | Deliver |
| V3 | `now - at` is under 60 minutes | Deliver |
| V4 | Otherwise | Not delivered, `not-delivered` |

What each pass does with the verdict:
| Pass | Deliver | Not delivered |
|---|---|---|
| SYNC | Post now | Record Missed with the reason |
| ALARM | Post now | Leave the item as it is; no record |
| BOOT, PACKAGE_REPLACED | Set the alarm at now + 5 s with `from` = the item's due time | Leave the item as it is; no record |

- `now` is `System.currentTimeMillis()`, `sinceBoot` is `SystemClock.elapsedRealtime()`. The clock port returns both in one reading, taken once per pass.
- V2 has no limit because an alarm may be late (MC-13201) and a late delivery shows its due time (MC-13299).
- When an alarm does try to post and notifications are not allowed, or the post throws, that attempt is recorded and final.
- V0 comes first so that a reminder that came due while the switch was off always reads "Reminders were off".
- The process that armed the alarm does not matter. MC-16470 sets the 60 minutes for the open, and the same rule serves a process that stayed alive.

**Reading the file.** `RemindStore` reads the bytes itself, so that a read that throws is not mistaken for damage:
| Read | BOOT, PACKAGE_REPLACED, ALARM | SYNC | `ack` | `clear` |
|---|---|---|---|---|
| Absent | Nothing to do; cancel the alarm | Start a new file | ok | If the `remind` folder exists, sync it (`io` if that fails). ok, creates nothing |
| Good | The pass | The pass | Remove the keys | Settle claimed items (step 1), empty `items`, keep `outcomes`, write; anything but `OK` is `io` |
| Read failed (threw) | Change and post nothing. Alarm at now + 10 minutes; ALARM keeps its own `from`, the others use now | Same, answer `io` | `io` | Read once more. If it fails again: set aside |
| Corrupt | Change and post nothing; cancel the alarm | Set aside, start a new file; `io` if that fails | `io` | Set aside |
| Newer `v` | Same as corrupt | Refused `newer`, file untouched | `newer` | Set aside |

- **Set aside** = rename to a free name `state-v1.json.kept-<ms>` and sync the folder. The bytes are kept (MC-350) and nothing ever reads that name again. In a clear, a failed rename or folder sync answers `io` and the restore stops.
- `clear` cancels the alarm first, in every case.
- Why clear also sets aside a file it could not read or that is newer: otherwise a later boot pass, or the newer build, would read it well and post the replaced profile's reminders. A failing disk cannot block restores forever, because a rename does not need the content.

**The pass** (SYNC and ALARM on a good or new file). Everything runs on the one `remind-worker` thread.
1. Resolve claimed items: posted by this process, or the tag is an active notification -> `notified`; otherwise `missed: not-delivered`. Never a repost.
2. SYNC only: merge the payload.
   - A held key absent from the payload is dropped: no post, no outcome.
   - Every held key takes the payload's `at`, `text`, `late` and `conversationId`.
   - A key that is not held is added only when `at > now` and it has no outcome.
3. Judge every due item once, on the merged items.
4. Set the alarm for what comes next, before anything is written or posted: the earliest future time; when something is to be posted, at most now + 10 minutes. With the switch off, set none. A crash after this point cannot lose the rest.
5. Save steps 1 to 3 plus `claimedAt` for every item to be posted, in ONE write (the claim write). Skip it when nothing changed. Anything but `OK`: post nothing, go to 8.
6. Post each. Use `late` when more than 5 minutes late, the page timer's own threshold. A post that throws -> `missed: not-delivered`.
7. Save the outcomes and remove the items in one write (the outcome write).
8. Arm from what the file now holds (below). SYNC answers `io` after a failed write and `alarm` after a failed alarm.

**The boot and update passes** read the file and do step 8. They write nothing and post nothing. A claimed item waits for the next ALARM or SYNC.

**Arming (step 8).** Fire at the earliest of these; none, or switch off: cancel.
| Reason | Time | Item covered |
|---|---|---|
| An unclaimed item in the future | Its due time | That item |
| A write failed | now + 10 minutes | Items this pass judged "deliver" that are still unclaimed in the file |
| A claimed item remains | now + 10 minutes | - |
| BOOT or PACKAGE_REPLACED judged an item "deliver" | now + 5 s | That item |

`from` = the earliest due time among the covered items, or now when there are none.

SYNC details: a malformed item is skipped (not in `pending`); a malformed payload is refused whole and changes nothing. Without a stored file the switch is the payload's.

**What each write result does.** `IO_PRE` = failed before the rename, file unchanged. `IO_POST` = new content in place, but a power loss may bring the old one back.
| Write | `IO_PRE` | `IO_POST` |
|---|---|---|
| Claim | Nothing is posted. Retry in 10 minutes; the retry may still post at any lateness if the alarm could | Nothing is posted. The file shows a claim, so the next ALARM or SYNC records Missed. If a power loss restores the old content, V1 leaves it and the open records Missed |
| Outcome | Already posted; the file still shows the claim. The next pass records Notified (same process, or still shown), otherwise Missed. Never posted again | The outcome stands. If a power loss brings the claim back, step 1 records Missed. Never posted again |
| Ack | Outcomes stay and come again next round; the page finds them settled and acks again | Same |
| Clear | `io`, the restore stops | `io`, the restore stops |

A claim that is not known durable posts nothing. Design choice: it costs one reminder on a failing disk and rules out a second post after a power loss.

**Second-post invariants.** All four must hold:
- S1 A claimed item never reaches the verdict (step 1 settles it first), and `clear` settles it before emptying `items`.
- S2 The verdict applies to held keys only. A past key that is not held is never added, so a lost or set-aside file and 0.1.4's past reminders stay silent.
- S3 A settled key never comes back: a native outcome blocks a re-add, and after the ack the ledger settles it and the page stops sending it.
- S4 One process and one worker: no component has `android:process`, and the graph is built once per process.

**T2: what the list shows** for a reminder on Android. The rows are checked in this order and the first match is the answer. The input is the last FINISHED round; a running round changes nothing.
| # | Condition | Future instant | Past instant |
|---|---|---|---|
| 1 | Unreadable or made by a newer version | As today | As today |
| 2 | The ledger has a settling record for this version | Notified, or Missed with its reason | Same |
| 3 | The last good reply holds an outcome for the key that is not in the ledger yet | That outcome | Same |
| 4 | Not armed | Needs confirmation (Listed only when `canNotify()` is false) | Missed, "Not turned on" |
| 5 | No message channel | Listed only | Missed, "cannot notify", as today |
| 6 | Not held: the last good round covered the key and it is neither in `pending` nor in `outcomes` | Listed only | Missed, "not delivered" |
| 7 | The last finished round failed | Listed only | Listed only |
| 8 | Otherwise (held, not covered yet, or no round has finished) | Upcoming, plus "Notifications are off" or "Reminders are off" | Upcoming |

- Row 2 is above the instant, so a Missed record with a due time that moved into the future still reads Missed. The page no longer sends it and nothing would post.
- Row 6 is above row 7. A past reminder native does not hold can never post again, so it stays Missed and Dismiss works while a round runs and after one fails.
- Row 7, past: native may still post it, so it is not called Missed. Delete works.
- Row 8, past: lasts seconds; the native hook or the tick starts the round that settles it.
- Until the app is opened there is no list to see. The first round settles everything a boot pass passed over.

**The round table: how a page round ends.** This is the only place that defines done, failed and owed. The page keeps: `phase` (`none`, `starting`, `ok`, `failed`), the last good view (`covered` keys, `pending`, `outcomes`, `allowed`) and the `owed` mark. A round takes the mark when it starts, so an event during the round sets it anew.
| End | `phase` | View | Owed |
|---|---|---|---|
| Good reply, nothing to record, or recorded and acked. A failed ack does not count: the outcomes come again | `ok` | Replaced | No |
| Good reply, but the ledger write failed, or a restore's seal refused it. No ack | `ok` | Replaced; its outcomes show through row 3 | Yes |
| Refused with any code, timed out, channel lost, send failed, or the round threw | `failed` | Kept | Yes |
| The page's state could not be read this time (the read failed). Nothing is sent | Unchanged | Unchanged | Yes |
| The page's state is damaged for good (file, arms, ledger or switch member). An empty item list with `notify:false` is sent; native drops its items without posting, as the banner says. A good reply: no record, no ack | `ok` | Replaced; `covered` = the armed reminders, `pending` empty | No |
| The reminder list is unreadable (`container`). Nothing is sent | Unchanged | Unchanged | Yes |
| A restore holds the seal before the send. Nothing is sent | Unchanged | Unchanged | Yes |
| No message channel | `none` | - | No |

The start of a restore's clear also marks a round owed, whatever the restore's result. While the page is visible, the 60 s tick runs an owed round.

### Why this shape
**The simpler path holds (F1).** Boot and update passes record nothing. What then keeps a later alarm from posting what a boot pass passed over:
| Passed over because | What stops a later alarm |
|---|---|
| Due before the phone started | V1, computed from the clocks in every pass |
| Due while the switch was off | The alarm is cancelled while the stored switch is off. Turning it on goes through SYNC, which settles every due item first (V0) |
| Over 60 minutes late after an update or a long lock | `from`: the alarm was set for a later due time, so V2 does not match and V3 is over |

| Point | `from` in the alarm (chosen) | A "passed over" mark in the file | Boot pass records Missed, SYNC may replace it |
|---|---|---|---|
| Stored state | None | One member per item, with a rule to clear it | One member per outcome (claimed or not), and an exception to S3 |
| Boot pass writes | Never, so no write failure to handle | Yes | Yes |
| ALARM passes | Leave the item too | Leave the item too | Would need the same exception for their own Missed records |
| Phone boots with a clock that is far ahead | Nothing is recorded | Every item is marked | Every item is recorded Missed |

The ALARM pass had the same fault as the boot pass: an alarm for one reminder could record another as Missed at the old zone's instant. That is why it also leaves what it does not deliver.

**The start time comes from the clocks**, not from `BOOT_COUNT`: no storage, and it follows MC-16475 (the phone counts as on once it has started). `elapsedRealtime` is time since boot including deep sleep and is monotonic (SDK android-36, `SystemClock.java`).

Example: the phone started at 08:00.
| Clock change | Derived start | Effect |
|---|---|---|
| 09:00 forward to 09:30 | 08:30 | An item for 09:15 is 15 minutes late: posts |
| 09:00 forward to 12:00 (more than the hour the phone was on) | 11:00 | An item for 11:30 posts. One for 10:30 does not, even through the alarm; the open records Missed (L8) |
| Back to the true time afterwards | 08:00 | If the app was not opened in between, the 10:30 item waits again, but its alarm is set only at the next open, alarm or restart |
| 09:00 back to 06:00 | 05:00 | Items after 06:00 wait for their time |
| 09:00 back to 07:40, item for 07:30 passed over because the phone was off | 06:40 | Already recorded Missed at an open: stays. Otherwise 10 minutes late, posts once. It was never shown |
| Boot with a clock that is behind, corrected past the due time | Follows the corrected clock | Due before the start: Missed at the open |

A second post would need a post whose claim is lost. None exists, since a claim that is not durable posts nothing.

**Reminders do not share the scheduled-run host.** Shared: plain classes (`SchedStore.write`, `FileFsOps`, `SchedJson`, `SchedReceiverFlow`, `ExecutorSchedWorker`, `schedNoticeAllowed`) and the boot receiver. Separate: file, reading, worker, alarm port, receiver, notifier, channel, bridge name. No Remind file names `SchedAndroid`, `SchedGraph`, `SchedRearm`, a sender or a job, so a reminder can never start a model run. The page round starts from `startReminders`, not from the scheduled-run boot.

### Stage A: native core (Kotlin, JVM only)
Needs: the shared contract.
- `RemindStore.kt`: model, parse and encode. It writes through `SchedStore.write` and reads through the same `FsOps` itself, answering absent, good, failed, corrupt or newer. It owns "set aside". `SchedStore` gets `dirName: String = SCHED_DIR_NAME`; its reads and the scheduled runs are unchanged.
- `RemindVerdict.kt`: the verdict as one pure function over (at, now, sinceBoot, from or null, switch).
- `RemindCore.kt`: `pass(reason, from)`, `sync(json)`, `ack(json)`, `clear()`. Ports: `RemindAlarmPort { set(atMs, from); cancel() }`; `RemindClock { read(): RemindTime(now, sinceBoot) }`; `RemindPoster { prepare(); allowed(); isActive(tag); post(tag, title, body, conversationId) }`.
- `prepare()` creates the channel. The core calls it in a SYNC that holds at least one item after the merge. A throw is contained and never fails the sync.
- No android import, no API above 24, every port call contained, logs carry fixed codes only.
- Bounds: key 1..512 and conversation id 1..200 UTF-16 units, both without control characters; `at` a whole number in range; `text` at most 500 code points (up to 1,000 units); `late` at most 1,500 UTF-16 units, so 500 emoji plus the due time fit.
- Tests N1 to N12, N22, N24 to N27.

### Stage B: Android shell, boot hook, bridge, permission, tap target (Kotlin)
Needs: stage A; the contract.
- `RemindAndroid.kt`: process graph built once, no I/O at build, its own worker, the clock port, the alarm port, the notifier.
- Alarm port: `setAndAllowWhileIdle`, RTC_WAKEUP, explicit immutable intent with data `risutanium-remind:alarm` and the extra `from` (a long). The data stays the same for every alarm, so there is one PendingIntent, and `FLAG_UPDATE_CURRENT` replaces the extra. `AndroidAlarmPort` is not changed.
- `RemindAlarmReceiver.kt`: `goAsync`, `SchedReceiverFlow`, `pass(ALARM, from)`. It reads only `from`; a missing or unreadable one is now.
- Notifier: channel `reminders_v1` with IMPORTANCE_HIGH, id 7424, tag = key, CATEGORY_REMINDER, VISIBILITY_PRIVATE, public version with the title only. Below API 26: high priority and the default sound. `post` also ensures the channel (idempotent). The channel is never created at graph build.
- Android fixes importance at creation (NotificationManager.java:1219: only a lower value is applied later). A later change needs a new channel id.
- `BootRearmReceiver`: `RearmEntry` carries its own `post`; the sched entry builds its graph inside it. Every entry runs contained on its own worker, and the broadcast finishes once, after the last one. Add the `remind` entry.
- Manifest: `.RemindAlarmReceiver`, `exported="false"`, no filter.
- `BridgeScope`, new `RemindBridge.kt`, `HostMessageListener`: the four methods. A call with an id is always answered; a worker that refuses the task answers `busy`.
- Page creation without the message channel clears the native reminders beside `clearSchedForLegacy` (MC-16473).
- `askPermission`, one path for both askers (first creation and launch):
  - Decision: a pure `remindAskStep(sdk, granted, resumed, asked)`. It asks only from API 33, not granted, activity RESUMED, flag not set.
  - The flag is one boolean `permissionAsked` in its own preferences file `reminders`. It is stored with `commit()` before the system question is launched; a failed store asks nothing.
  - One flag for both askers: whichever comes first is the only question reminders ever ask. A user who declined at launch is not asked at a later creation, and the reverse.
  - Not RESUMED (still starting, or another permission question on top): nothing happens and the flag stays unset, so a later round asks.
  - It neither reads nor sets the keep-alive or reply flags. It has its own activity-result launcher; the result only calls the page hook. It calls `prepare()` first.
- `ChatTarget.kt`: a sealed `LaunchTap`, either `Chat(NoticeTarget)` or `Conversation(id)`. `ACTION_OPEN_CONVERSATION`, extra `conversationId`, same length and control-character rules. The chat encoding stays byte-identical. `MainActivity` keeps ONE pending slot; the latest tap wins; the launched-from-history rule is unchanged. Each conversation has its own data URI.
- Channel name and description in the 8 `strings.xml` files (translator for non-English).
- Tests N13 to N21, N23.

### Stage C: page sync, states, permission at launch, restore, settings (TypeScript)
Needs: the contract, with T2 and the round table. Can be built against `hostChannelFake.ts`, in parallel with B.
- `src/ts/android/remindHost.ts`: the four calls, a 15 s timeout, never rejects. Holds `phase`, the last good view and the owed mark.
- `schedules/reminderNative.ts`, one round at a time with an `again` flag:
  1. Read the list and the page's state; stop where the round table says so.
  2. Build items: `remind`, readable, unpaused, armed, not settled; past ones included. Text cut at 500 code points.
  3. Check `scheduleStateSealed()` in the same tick as the send. The channel and worker keep order, so a sync sent earlier is always followed by the clear.
  4. Write the outcomes whose key equals a current reminder's `remindTag`, armed or not, in one `updateRemindState` step through `transitionLedger`.
  5. Ack after that write succeeded; ack unmatched keys without writing. One toast for newly recorded `not-delivered`.
  6. End the round by the round table. After a good reply, the launch ask (below).
- Triggers: start, visible, `onRescanRequest`, the native hook, and a 60 s tick while visible that runs a round only when one is owed, the zone changed or a pending reminder is due.
- `remindStore.ts`: `readRemindSnapshot` marks an `unreadable` answer that came from `failed` as `passing: true`; the mode and all other callers stay as they are. On Android the round also treats mode `none` as a failed read, because `storeKind` answers `none` when the store module could not be loaded.
- **The launch ask (MC-16474)**, an isolated function `askAtLaunch`. After a good round it posts `askPermission` when all hold:
  - at least one covered reminder has `at > now` and is in `pending` (armed and in the future);
  - the reply says `allowed:false`;
  - the reminder switch is on. With it off nothing would post; the first good round after turning it on asks;
  - the page is visible, `restoreInProgress()` is false and no `import` or `backupLoad` is busy;
  - the launch has settled: `whenLaunchSettled()`, a new export of `launchTarget.ts`, resolves once the launch order has run and the tapped target or startup resume has finished opening. So a cold tap is served first and the question comes after it.
  - The round does not wait for this. The function waits in the background, then checks the other conditions again. If one fails nothing is posted, and the next good round checks again. The question can therefore also appear later in a session.
  - The page keeps no flag of its own; native's flag makes it once. When native has already asked, or the permission is granted but the channel is off, the call does nothing.
- `startReminders`: on Android, first round, then `cleanupNotified`; `startReminderTimer` is not called. `scanReminders` also returns null on Android. New predicate `pagePostsHere()` (= `canNotify().ok` and not Android) gates the timer and `scheduleToolReport.notifyOnce`.
- `canNotify()` on Android: `none` or `failed` -> `{ok:false, reason:'app'}`; `starting` -> ok; `ok` -> ok, `denied` when not allowed. Reason `later-update` and copy `listedLater` are removed.
- `deriveRemindState` gets an optional native view and then follows T2. Without it, results are unchanged.
- `subscribeRemindChanges` also fires on a change of `phase` or view, so Settings refreshes with no new wiring.
- `scheduleRestoreClear.ts`: load `remindHost` on demand at the start and mark a round owed; after the page and Node clears, run BOTH native clears, then judge. If either failed, or `remindHost` did not load, release and answer `ok:false` (`device-reminders-<code>`). The static module graph stays as light as it is.
- `defaultRemindDeps().askPermission`: on Android posts `askPermission` and does not wait.
- `RemindersSettings.svelte`: "Open notification settings" on Android, beside the notifications-off note and on items missed for that reason, through the existing `openNotificationSettings` bridge method.
- en: add `missedNotDelivered` (item note, for example "The notification wasn't delivered"), `missedNotDeliveredToast` (for example "1 reminder was missed", "3 reminders were missed") and `openNotificationSettings`; remove `listedLater`. The toast names no cause, because "while the app was closed" is not always true. `missedToast` stays for the page timer. Final words by the ui-copy skill; 7 locales by the translator. No text may say or imply that a force-stopped reminder is always missed.
- Tests P1 to P13, P17 to P20.

### Stage D: the tap in the page (TypeScript)
Needs: stage B's encoding `{"conversationId":"..."}`; comes after C, because both touch `launchTarget.ts`.
- `launchTarget.ts`: `LaunchTarget` becomes a union of a chat and a conversation. An answer with both shapes or neither is no target.
- A conversation target resolves unless a restore or import is running, and then CLAIMS the launch. So on a cold tap the last-character restore and the startup resume do not run; warm taps use the existing `openLater` path. `whenLaunchSettled()` also covers this opening.
- Opening: Utility not available on this page (`utilityVisible`) -> Reminders. Else `openHomeConversation(id)` with its normal question. True -> `openWaitingQuestions()` (`hybridEntry.ts`), which leaves an open chat, Settings or Studio. False or a throw -> Settings > Reminders. Writes no reminder state.
- `openRemindersSettings()` moves from `ReminderCard.svelte` to a shared helper (index 21), used by both.
- Loaded on demand, as the entry module already does for the engine.
- Tests P14 to P16.

### One PR or two
| Part | Production lines | Test lines |
|---|---|---|
| A | 390-470 | 680-820 |
| B, without R-3 | 350-430 | 330-420 |
| R-3 (registry change, entry, boot rules) | 40-65 | 120-160 |
| C | 480-600 | 700-880 |
| D | 90-120 | 180-240 |
| **Total** | **1,350-1,685** | **2,010-2,520** |

Sizes INFERRED. **One PR, four internal stages.** R-3 is under 5% of the code, and splitting it would ship an alarm lost at every reboot. MC-13600 is the precedent for one staged PR.

## T3: twice or not at all
| Event | User sees | Mechanism | Tests |
|---|---|---|---|
| App update, due later | Posts on time | The update pass sets the alarm from the file; an equal PendingIntent replaces an old alarm | N9, N15, DR-11 |
| App update while the reminder was due or its alarm late | Under 60 minutes late: posts within seconds. Otherwise Missed at the next open | V3, or `from` | N9, N10 |
| State file from an older build | Works; unknown members kept; newer or corrupt kept aside or untouched | Read table, tree edit | N1, N2 |
| Force stop across due, app opened | Posts if under 60 minutes late, otherwise Missed with one toast | V3 or V4. Android 15+ may also run the boot pass; same worker, same verdict | N8, N10, DR-8 |
| Reboot before due | Posts on time | BOOT pass | N9, DR-9 |
| Reboot before due, BOOT_COMPLETED never delivered | At the open: posts if under 60 minutes late, otherwise Missed | V3 or V4 | N8 |
| Due after the restart, before the first unlock | Under 60 minutes late: posts a few seconds after the unlock, app not opened. Otherwise Missed at the open (MC-16475) | BOOT pass, now + 5 s | N9, N10 |
| Phone off across due | Missed at the open; never posted by a later alarm | V1 in every pass | N8, N9, N10, DR-10 |
| Phone off or restarted across the OLD instant, zone moved west | Posts at its wall time in the new zone after the open | No pass before the sync records Missed | N25 |
| Clock forward past due | Posts when the alarm fires, or at the open if under 60 minutes late; otherwise Missed. A jump longer than the phone has been on: L8 | V1 to V4 | N6, DR-12 |
| Clock back before due | Waits for the due time | Nothing due; the pass sets the alarm again | N6, DR-12 |
| Clock back after delivery | No second post | S3 | N7, P3 |
| Zone change | Old instant until the app opens (MC-13295), then the new one. A new instant already past is judged at once | The merge gives every held key the new `at` before the verdict | N7, P4 |
| Reminder deleted or edited in the minute it came due | The old version does not post once the sync has run | Merge before verdict | N7 |
| Crash after claim, before post | Missed | Step 1 | N5 |
| Crash after post, before record | Notified if the notification is still there; otherwise Missed. Never posted again, also not after a restore's clear | Step 1, S1 | N5, N11 |
| Power loss after a claim that was not durable | Missed | Nothing was posted; V1 | N4 |
| Crash before re-arming | The rest still fires | The alarm is set before the write and the post | N5 |
| Sync racing the receiver, or the boot pass beside the first sync | One post | One worker; the loser finds nothing due | N7, N10, N23 |
| Sync after a delivery not yet taken in | No second post | S3 | N7, P3 |
| App opened while the alarm is late | Under 60 minutes: posts now with the due time. Older: Missed. A late alarm after that finds nothing due | V3, V4 | N8, P2 |
| Alarm fires first, at any lateness | Posts with the due time | V2 | N8, DR-12, DR-14 |
| One read of the state file fails | Nothing is lost; the alarm tries again in 10 minutes, a sync after at most 60 s while visible | Read table | N26, P5 |
| Restore while the state file cannot be read | The old profile never posts; the restore goes on, or stops if the file cannot be moved | Set aside | N27, P9 |
| Disk full | Not posted without a claim; tried again after 10 minutes; a sync turns the list to Listed only | Write table | N4, P5 |
| Sync fails, times out, or the alarm cannot be set | Listed only until the next tick's round succeeds. Reminders native already holds still post | Round table | P5 |

## Expected files
New: `RemindStore.kt`, `RemindVerdict.kt`, `RemindCore.kt`, `RemindAndroid.kt`, `RemindAlarmReceiver.kt`, `RemindBridge.kt`; `src/ts/android/remindHost.ts`, `schedules/reminderNative.ts`, `src/lib/Utility/remindersSettingsEntry.ts`; tests beside each.

Changed Kotlin: `SchedFiles` (the folder name parameter), `BootRearmReceiver`, `BridgeScope`, `HostMessageListener`, `ChatTarget`, `MainActivity`, the manifest, 8 `strings.xml`.

Changed TypeScript: `reminderTimer`, `pageCanNotify`, `remindDue`, `remindLedger` (one reason), `remindStore`, `remindCommands`, `remindCopy`, `scheduleToolReport`, `scheduleRestoreClear`, `launchTarget`, `RemindersSettings.svelte`, `ReminderCard.svelte`, 8 language files.

Existing tests that change on purpose: `SchedContainmentTest` (registry shape, same assertions), `SchedApiLevelTest` (also reads `Remind*` files), `FaultFsOps` in `SchedFilesTest` (gains a read failure), `scheduleModuleGraph.test.ts` (one more on-demand import), and the tests naming `later-update`.

## Invariants and compatibility
- Kept from the stage plan: I-R1 to I-R5, I-R7, I-R8, I-R10, I-R12.
- I-A1 At most one post per key, resting on S1 to S4 (one exception: L12).
- I-A2 Every past armed reminder ends Notified or Missed after the first good round.
- I-A3 Only native decides delivery on Android; no page code posts there.
- I-A4 BOOT and PACKAGE_REPLACED post nothing and write nothing.
- I-A5 A reminder is settled only by an ALARM that tries to post it or by a SYNC. BOOT and PACKAGE_REPLACED change only the alarm. So except at the exact limits, their order with SYNC never changes the result.
- I-A6 No Remind code reaches a model run (I-R2).
- I-A7 The intake writes only the ledger row of a current `remind` item and leaves every other row alone.
- I-A8 Manifest: base plus one non-exported receiver; permissions unchanged; no `android:process`.
- I-A9 Reminders ask for the notification permission at most once per install.
- I-A10 A state file that exists and could not be used is never overwritten; it is left alone or renamed with its bytes (one exception: L14).
- Upgrade: no migration. 0.1.4's list and arms are read as they are; future items go native in the first round, past ones are not held and never post. Until the first open nothing fires.
- Downgrade to 0.1.4: the ledger keeps its shape. A `not delivered` reason settles the item and shows Missed without a note. The `remind/` folder is ignored.
- `.bin`, `.rtb`, cards and requests are untouched.

## Acceptance scenarios
- AS-1 App in front, in the background or swiped away: one notification; a tap opens the conversation, cold and warm.
- AS-2 A cold tap wins over the last character and over the startup resume.
- AS-3 Conversation deleted, or the leave question declined: Settings > Reminders. The reminder's state does not change.
- AS-4 Doze delay: one notification with the due time.
- AS-5 Notifications off: Missed with that reason and a settings link. Switch off: Missed, "Reminders were off", however late the app is opened.
- AS-6 Force stop across due: opened under 60 minutes late, one notification with the due time; opened later, Missed and one toast.
- AS-7 Reboot before due posts. Phone off across due is Missed, also when the app is opened within the hour or a later reminder fires.
- AS-8 App update before due, app not opened: posts. Update while the reminder was already due: posts if under 60 minutes late.
- AS-9 0.1.4 data: a future armed reminder posts after the first open; a past one is Missed, never posts, and stays dismissible while a round runs.
- AS-10 `.rtb` restore: nothing posts; Needs confirmation; the switch stays. A failed native clear stops the restore. A state file that cannot be read does not let an old reminder post.
- AS-11 Three reminders due while the phone dozes: three notifications from one wake.
- AS-12 Lock screen hiding sensitive content: "Reminder" only.
- AS-13 First creation on Android 13+: asked once; a decline still saves, and no later launch asks.
- AS-14 Editing or deleting a reminder before it is due: the old version never posts.
- AS-15 0.1.4 data on Android 13+, permission not granted: the first open with an armed future reminder asks once, after a cold tap has opened its target. The second launch does not ask, whatever the answer was.
- AS-16 Notification settings list "Reminders" as soon as one reminder is synced, with sound and pop-up.
- AS-17 Reminder for 09:00 made in Seoul, phone off during a flight west, switched on in Paris at 05:00, app opened before 09:00: one notification at 09:00 in Paris.
- AS-18 Phone restarts at 03:00 and stays locked; reminder due 07:00. Unlocked at 07:20: one notification within seconds, with the due time. Unlocked at 08:30: Missed when the app is opened, also after a later reminder has fired.

## Required tests
All DESIGNED, NOT DEMONSTRATED. Base fb31282d3. There is no shipped defect, so there is no regression reproducer: "guard" is a guard for a new rule whose evidence is its mutant kill; it fails on the base only because the module is missing. "Compat" must pass before and after. JVM fixtures use the real codec and `SchedStore` over a temp directory, through `FaultFsOps(TempFsOps(...))`: `FileFsOps.rename` does not replace an existing file on Windows. `FaultFsOps` gains `failRead`, once or always. The fake alarm records both values and hands `from` back when it fires. Page fixtures use the real writer, hash, state file and restore clear, plus `hostChannelFake.ts`.

| Id | Scenario | Class | Fixture |
|---|---|---|---|
| N1 | Round trip; unknown members at file and item level kept; `v:2` refused with bytes unchanged | guard | temp dir |
| N2 | Corrupt file: no post; the next sync keeps it aside and works; a second corrupt file does not replace the first; a failed rename overwrites nothing | guard | temp dir, fault FS |
| N3 | Two due and one future: two posts, alarm at the future one; `late` only above 5 minutes; a `late` body of 500 emoji plus the due time accepted; switch off, not allowed and a throwing post give their reasons | guard | fake poster, alarm, clock |
| N4 | Claim write `IO_PRE`: no post, item kept, alarm in 10 minutes, next pass posts once, also when the item was 3 hours late through its own alarm. `IO_POST`: no post, next pass Missed. `IO_POST` then the old bytes restored and a fresh start after due: no post, Missed at the sync | guard | fault FS, fresh core |
| N5 | New core after each cut (before the claim, after claim, after post, before the final alarm): never a second post; active tag -> notified, otherwise missed; the next reminder still has an alarm; also with nothing to post | guard | fault FS, fresh core |
| N6 | Every row of the clock-change table | guard | clock with `now` and `sinceBoot` |
| N7 | Merge: absent due key -> no post, no outcome; held key with a new future `at` moves without a post; held key with a new past `at` is judged at the new instant; unheld past key ignored; a key with an outcome is not added; bad item skipped; bad payload changes nothing | guard | real payload text |
| N8 | Verdict grid through `pass` and `sync`: reason x lateness (0; 1 ms under 60 min; exactly 60 min; 3 h) x `from` (at the due time, later, missing) x start (before, at, after the due time) x switch, each on a fresh and a live core with equal results. ALARM never records what it does not deliver. Plus: claimed item 10 minutes late at SYNC on a fresh core -> no post; switch off in either the stored or the payload value never posts; due while off, then turned on -> `reminders-off` | guard | table |
| N9 | BOOT and PACKAGE_REPLACED: no post and the file's bytes unchanged in every case; future armed; under 60 minutes late -> alarm at now + 5 s, and that alarm posts once with no sync; over 60 minutes or due before the start -> no alarm for it | guard | fresh core |
| N10 | Every order of BOOT, PACKAGE_REPLACED, SYNC, the resulting ALARM and another reminder's ALARM, on one core and on fresh cores: same final outcome, at most one post. Cases: phone off across due, locked under and over 60 minutes, force stop under and over 60 minutes, update across due | guard | table |
| N11 | Clear: alarm cancelled, items gone, outcomes kept; `IO_PRE` and `IO_POST` -> `io`; absent file creates nothing; a claimed item becomes an outcome, and re-adding that key with a future `at` posts nothing | guard | fault FS |
| N12 | Ack removes only the named outcomes; an unwritten ack leaves them | guard | fault FS |
| N13 | Command parsing: each method, wrong arguments with and without an id, size bound; every id gets one answer, and `busy` when the worker refuses | guard | `BridgeScopeTest` pattern |
| N14 | A sched entry whose graph throws does not stop the reminders; finish exactly once with mixed workers, refusals and throws | guard; the graph case has the pre-fix behaviour "all entries skipped" | receiver flow |
| N15 | Registry holds `sched` and `remind`; still exactly two actions | guard | source plus registry |
| N16 | Channel with high importance, id 7424, private, public version without the text, immutable explicit intents, own data URIs, no `setExact`; below API 26 high priority and sound. The alarm intent carries `from` as an extra, not in the data, with `FLAG_UPDATE_CURRENT` | guard | plan object plus source |
| N17 | Conversation target: only its action, 1..200 characters, no control characters, throwing extras; mixed extras follow the action; safe literal | guard | `ChatTargetTest` pattern |
| N18 | `ChatTargetTest`, `ReplyNotifierPostTest`, the Sched suites; chat encoding byte-identical | compat | existing |
| N19 | Manifest: permissions equal the base list; new receiver not exported, no filter; no `android:process` on any component | guard | parsed manifest, `schedManifest` pattern |
| N20 | No Remind file names the scheduled-run graph, re-arm, sender or a job; the clock port reads `elapsedRealtime`, not `uptimeMillis`; no `Remind*` file uses a class above API 24 (`SchedApiLevelTest`) | guard | source scan |
| N21 | Permission: asks once from API 33. A second process over the same flag does not ask, after a grant, a decline or a dismissed question. A creation ask then a launch, and the reverse: one question. Not resumed: no question and the flag stays unset, the next call asks. Failed flag store: no question. Granted or below 33: no question, flag unset | guard | real decision, persistent fake preferences |
| N22 | Channel: `prepare` is called by a sync that holds an item, before any post; not at graph build and not by an empty sync; a throw does not fail the sync | guard | recording poster |
| N23 | The graph is built once under concurrent first use; receiver, boot entry and bridge get the same worker | guard | threads over the graph holder |
| N24 | Outcome write `IO_PRE`: no second post, alarm set at most 10 minutes ahead; Notified in the same process or with an active tag, otherwise Missed. `IO_POST` then the old bytes restored: Missed, no post | guard | fault FS, fresh core |
| N25 | **F1.** Phone off or updated across the stored instant, then SYNC with the same key at a future `at`: BOOT, SYNC; SYNC, BOOT; the same with PACKAGE_REPLACED; and with another reminder's ALARM between them. Each leaves the item pending with an alarm and posts exactly once. A posted key and a key with an unproven claim do not come back in the same orders | guard | fresh cores |
| N26 | **F2.** One failed read in each pass: file bytes unchanged, nothing posted, alarm in 10 minutes. ALARM keeps `from`, so a reminder 3 hours late through its own alarm still posts at the retry; after BOOT a reminder over 60 minutes late does not. SYNC and ack answer `io`, no kept file | guard | `failRead` once |
| N27 | **F2.** Clear with one failed read, with reads failing throughout, with a corrupt and with a newer file, then reads work again: ok, and later BOOT, PACKAGE_REPLACED and ALARM passes arm and post nothing; the unusable bytes are in the kept file. Rename or folder sync fails: `io`; a repeated clear is ok only once the folder sync succeeded | guard | `failRead`, fault FS, old bytes restored |
| P1 | On Android: no page timer, no `new Notification`, no "app wasn't open" record, with a past armed item present; desktop and Node unchanged | guard + compat (`reminderTimer*.test.ts`) | fake channel |
| P2 | Payload: armed, readable, unpaused, unsettled, past included; text cut at 500 code points without splitting a character; `late` has date and time | guard | real writer and hash |
| P3 | Order: ledger write, then ack; failed write -> no ack and no duplicate next round; repeated outcome -> one ledger entry, one toast | guard | failing byte store |
| P4 | Zone change sends the new `at` with the same key at the next tick or visible; a delivered item is not sent again | guard | injected zone |
| P5 | Every row of the round table: phase, view and owed mark after it. Refusal, timeout, lost channel -> `canNotify()` false, Listed only, tool hidden; with no other trigger the next 60 s tick runs a round, and success restores Upcoming. A mark set while a round runs survives that round's good end | guard | fake channel, fake timers |
| P6 | Every T2 row and both instants, plus inputs that meet two conditions: record and future instant; not held and failed; outcome and not armed. Without the native view all results as before | guard + compat (`remindDue.test.ts`) | pure |
| P7 | Intake: a `run` row, a `run` item's id, an edited and a deleted reminder: other ledger rows byte-equal, keys acked | guard | mixed ledger |
| P8 | List `container`: no sync sent. State file, arms, ledger or switch damaged: empty item list, no ack, armed reminders not Upcoming | guard | real readers |
| P9 | Restore: both native clears run even when the first fails; either failure stops it; a sync racing the seal is not sent after the clear. After a refused restore, with no other trigger, the next tick sends the page's current arms, also when a round was in flight as the restore began | guard | real clear, ordered channel |
| P10 | State file and list written as 0.1.4 writes them: future item sent, past not posted and Missed, no arm write | guard | 0.1.4 writer output (same code) |
| P11 | First creation asks through the host and does not wait; decline saves; desktop and Node still use the web ask | guard + compat | fake channel |
| P12 | Settings link shows on Android only, for the note and for `notifications off` misses | guard | component |
| P13 | `scheduleToolReport` creates no `Notification` on Android; `localeParity`; the native toast does not name a cause | guard + compat | stub |
| P14 | Cold conversation tap claims the launch: no character pick, no resume; a restore in progress drops it | guard | `launchTarget.test.ts` world |
| P15 | Opened -> leaves chat and Settings; false, throw or Utility unavailable -> Reminders; no ledger or list write | guard | entry stubs |
| P16 | Existing `launchTarget*.test.ts` pass unchanged | compat | existing |
| P17 | Launch ask is posted when all conditions hold. It is not posted when allowed, with no armed future reminder, only past or disarmed ones, the switch off, a failed round, a hidden page, or a restore or import running; after that condition ends, the next good round posts it | guard | fake channel, real arms |
| P18 | Launch ask with a cold tap: not posted until the target has opened, then posted once; a restore that starts meanwhile blocks it; `whenLaunchSettled` resolves with no target, with a refused target and after a failed open | guard | `launchTarget.test.ts` world |
| P19 | **F3.** Two old reminders judged by a good round; the next round hangs: both read Missed, and Dismiss of one, then the other, and Dismiss all work. A retry after a failed round (a host that always answers `newer`) never shows Upcoming, before, during or after it. A Missed record with a future instant reads Missed | guard | fake channel with a held reply, real commands |
| P20 | **F4.** Reply `notified`, ledger write fails or meets the seal: the list reads Notified, no ack; the next tick records and acks it, with no toast for it. One failed state read, then good ones, no other trigger: nothing was sent, the native copy is unchanged, and a round runs within one tick; an item 10 minutes late is still in the next payload | guard | byte store failing once |

Device rows (Note 9, API 29, synthetic data):
| Row | Check |
|---|---|
| DR-1, DR-2 | In front; swiped away; cold and warm tap. Pop-up and sound |
| DR-3 | Forced Doze: late, with the due time; three at once |
| DR-4, DR-5 | Notifications off; switch off, then on |
| DR-6, DR-7 | `.rtb` restore; lock screen |
| DR-8 | Force stop across due, twice: opened about 10 minutes late (posts) and over 60 minutes late (Missed). Record whether `dumpsys alarm` still lists the alarm |
| DR-11 | Install over, app not opened: posts. Record the alarm list before and after |
| DR-12 | Through system settings, app closed. (a) Clock forward 30 minutes and back. (b) Clock forward 2 hours with a reminder due in 10 minutes: it posts from the alarm although it is over 60 minutes late, which shows that `from` reaches the receiver. Record the uptime first; it must exceed the jump. Record also if the alarm does not fire on the jump |
| DR-13 | Armed reminder made by a 0.1.4 build, then this build over it (same signing key needed). "Reminders" is in the notification settings after the first open |
| DR-14 | **Lateness, measured, no pass mark.** A reminder set at least 2 hours ahead, screen off, on battery, no forced Doze, app not touched. Record due time, post time, lateness and standby bucket. At least three runs. The numbers go to the maintainer (open item 1) |
| DR-9, DR-10 | Reboot before and across due: prepared for the maintainer, not run by the session |

Open without hardware: API 31+, the permission question (33+: AS-13, AS-15), Android 15 force-stop behaviour. N10, N21, P17 and P18 cover only the logic.

## Mutants to kill
| Id | Break | Must fail |
|---|---|---|
| M1 | Post before the claim write | N5 |
| M2 | An unproven claim is posted again | N5 |
| M3 | A failed claim write is ignored; separately, `IO_POST` counts as durable | N4 |
| M4 | Alarm set only at the end | N5 |
| M5 | V1 removed | N8, N10 |
| M6 | BOOT or PACKAGE_REPLACED posts; separately, records Missed | N9, N25 |
| M7 | 60 minutes becomes inclusive, or the limit is removed | N8 |
| M8 | V2 removed, so the 60-minute limit also binds the alarm's own reminder | N8 |
| M9 | Sync adds a key that has an outcome (S3) | N7 |
| M10 | Sync adds an unheld past key (S2) | N7 |
| M11 | The verdict reads claimed items (S1) | N8 |
| M12 | SYNC judges before it merges | N7 |
| M13 | A held key keeps its stored `at` when the new one is past | N7 |
| M14 | V0 is judged after V1 to V4, or uses only the payload's switch | N8 |
| M15 | BOOT sets no alarm for an item it may still deliver | N9 |
| M16 | A failed outcome write cancels the retry alarm, or posts again | N24 |
| M17 | The start time is taken once and stored instead of derived from the current clock | N6 |
| M18 | Clear keeps items, or answers ok on `IO_PRE` or `IO_POST` | N11 |
| M19 | A newer or corrupt file is overwritten | N1, N2 |
| M20 | `late` always or never | N3 |
| M21 | Public version carries the text; separately, default importance | N16 |
| M22 | Channel created at graph build, or only at the first post | N22 |
| M23 | Reminders posted to the sched worker, or its graph built before the entries | N14 |
| M24 | A second worker per entry point (S4) | N23 |
| M25 | Receiver exported, a permission added, or `android:process` set (S4) | N19 |
| M26 | Conversation target accepts 201 characters or a control character | N17 |
| M27 | The ask flag is not stored, not read, or stored when not resumed | N21 |
| M28 | Creation and launch use separate flags | N21 |
| M29 | The launch ask ignores the allowed, future, switch or restore condition (one mutant each) | P17 |
| M30 | The launch ask does not wait for the tap | P18 |
| M31 | Page timer runs on Android | P1 |
| M32 | Payload sends only future items | P2 |
| M33 | Ack before the ledger write | P3 |
| M34 | A failed sync still reads ok; separately, it does not mark a round owed | P5 |
| M35 | Intake writes without matching the version | P7 |
| M36 | Unreadable list sends an empty sync | P8 |
| M37 | The second native clear is skipped when the first fails | P9 |
| M38 | No seal check at send | P9 |
| M39 | Conversation tap does not claim the launch | P14 |
| M40 | A failed open does nothing | P15 |
| M41 | A tap writes reminder state | P15 |
| M42 | T2 rows 2 and 8 swapped for a future instant; separately, rows 6 and 7 swapped; separately, row 3 only for armed reminders | P6 |
| M43 | Creation waits for the permission answer | P11 |
| M44 | ALARM records Missed for what it does not deliver | N8, N25 |
| M45 | ALARM ignores `from` and delivers everything due | N8, N10 |
| M46 | A read that throws counts as corrupt | N26 |
| M47 | The retry after a failed read in ALARM drops `from` | N26 |
| M48 | Clear answers ok for a file it could not use and leaves it in place | N27 |
| M49 | Clear on an absent file does not sync the folder | N27 |
| M50 | Clear drops a claimed item without an outcome | N11 |
| M51 | A running round changes the list (row 8 while one runs) | P19 |
| M52 | A good reply whose ledger write failed is not owed; separately, its outcomes are not shown | P20 |
| M53 | A failed page state read sends an empty list | P20 |
| M54 | The owed mark is cleared at the end of a round instead of taken at its start; separately, a restore does not set it | P5, P9 |
| M55 | `late` limited to 1,000 units | N3 |

## Simulation
A Node model of the pass, the read table, the page round and T2, in `design\scratch-r8` (`model.mjs`, `run.mjs`). It is not product code.

| Part | What it does | Result |
|---|---|---|
| Orders | 30,888 no-fault sequences: every order of BOOT, PACKAGE_REPLACED, SYNC, the +5 s alarm and another reminder's alarm, over lateness, phone start, switch, permission, zone shift of 7 hours each way, fresh or live process. Results compared with the rulings | No violation |
| Directed | 36 checks with one fault each: read, claim write, outcome write, every crash point, seven clear faults, F1, F3, F4 | No violation |
| Random | 400,000 runs of 16 steps: passes, restarts with and without power loss, kills, force stops, clock and zone changes, switch, permission, restores, deletions, failed reads and writes, lost replies. 502,167 posts, 78,694 crashes | No second post, nothing that never settles or never fires, no old-profile post |
| Random with a corrupt file | 300,000 runs | 111 with a second post and 61 where a delivery reads Missed, only after a corrupt file. Limitation L12 |

**Sensitivity:** 26 broken rules, each run on its own; all 26 were detected. In the first version of the search several of them were not detected (for example a boot pass that records, an alarm that records, no alarm before the claim). I added the directed cases and corrected the checks; later the mutant that adds an unheld past key also needed its own case.

**Faults found and fixed in the plan:**
- A delivery the page was told about but could not record read "Missed, not turned on" when a restore had disarmed the reminder. T2 row 3 now stands above row 4.
- Clear dropped a claimed item. After a refused restore, a zone change and "Turn on again", it could post a second time. Clear now settles claims first.
- Found while writing the model: a repeated clear after a rename whose folder sync failed answered ok although a power loss could bring the file back. Clear now syncs the folder for an absent file. And a crash in a pass with nothing to post left no alarm; step 4 now always sets it.

Left out of the order comparison: times within 10 s of a limit, a zone change after the alarm has already acted at the old instant (L4), and a switch turned off after the post. Not modelled: real threads, the codec, a throwing post or alarm, a newer file, page records damaged for good, the owed mark set during a round, toasts, the permission question.

## Risks and trade-offs
- **One alarm** saves quota and covers every due item, but one lost alarm affects all. Covered by arming before writing and at every pass.
- **`from` depends on an intent extra.** If it were lost, a reminder more than 60 minutes late through Doze would read Missed instead of posting. Android documents that `FLAG_UPDATE_CURRENT` replaces the extras; DR-12 (b) checks it on the phone.
- **An unproven delivery reads Missed.** A crash in the milliseconds between claim and record can show Missed for something the user saw. The other choice is a possible second notification. Design choice.
- **Alarm and open differ beyond 60 minutes.** If a very late alarm fires first the reminder posts; if the user opens the app first it is Missed. This follows from MC-16470 and MC-13299 together.
- **Changing `BootRearmReceiver`** touches scheduled runs. N14 and the existing suites cover it.

Android facts relied on:
| Fact | Confidence | If wrong |
|---|---|---|
| `elapsedRealtime` counts from boot, includes deep sleep, is monotonic | High (SDK source comment) | V1 misjudges; DR-10 shows it |
| `FLAG_UPDATE_CURRENT` keeps the PendingIntent and replaces its extras, also with `FLAG_IMMUTABLE` | High (PendingIntent.java:238-253, reopened) | The 60-minute rule applies to alarms too |
| `setAndAllowWhileIdle` is inexact, always allows batching, needs no exact-alarm permission and never fires early | High (AlarmManager.java:441-447, 1194-1241; docs summary) | An early wake posts nothing and re-arms |
| Alarms set far ahead may be deferred longer than near ones; up to one hour on Android 12+, no documented limit below | High (AlarmManager.java:441-447; docs summary) | DR-14 measures it |
| A past trigger time fires at once | High (AlarmManager.java:421-422) | The + 5 s and 10-minute alarms come later; the next open does the work |
| Setting an equal PendingIntent replaces the alarm | High (AlarmManager.java:418-425) | An extra wake, no second post |
| Alarms are cleared on reboot | High (docs summary) | An extra wake; V1 still applies |
| BOOT_COMPLETED comes after the user unlocks; it and MY_PACKAGE_REPLACED reach a manifest receiver | High (Intent.java:2661-2681; docs summary; receiver in use) | Fires only after the next open |
| `goAsync` keeps the broadcast alive for the pass | Medium-high; scheduled runs rely on it | The claim and the 10-minute alarm cover a cut |
| `getActiveNotifications` lists our own posts | High (NotificationManager.java:3260-3278) | Notified becomes Missed |
| Channel importance cannot be raised by the app later | High (NotificationManager.java:1219) | - |
| Android 15+: BOOT_COMPLETED after a force stop is cleared | Docs summary; no device | The first SYNC reaches the same verdict |
| A second permission question can still appear after one earlier decline (keep-alive), and none after two | From memory, not checked | The question does not appear; the settings link remains |
| Alarm survival across an update or a force stop below 15; when an alarm fires after a clock change | NOT FOUND | No guarantee uses them; DR-8, DR-11, DR-12 record what happens |

Known limitations:
- L1 On battery, standby limits can delay a reminder (restricted bucket: one alarm a day). The quota is shared with scheduled runs, so a burst of their alarms can delay one too.
- L2 After an update from 0.1.4, nothing fires until the app is opened once.
- L3 A process killed between saving a reminder and its sync (milliseconds): fires only after the next open.
- L4 Zone change while closed (MC-13295): until the app opens, an alarm acts at the old instant. If it posts then, or finds notifications off, that is final.
- L5 A WebView without the message channel lists only.
- L6 The stage plan's L-R10 stands: a crash before the profile is saved can leave one alarm for a reminder that was never stored.
- L7 **Listed only after one failed round.** Native still holds its last good copy and may post while the list, the card and the note to the model say "listed only". While the app is visible this lasts until the next tick, at most 60 seconds. The same holds for the banner "No reminders are posted" while a passing read error of the page's records lasts.
- L8 **Clock moved forward by more than the time since the phone started:** a reminder due inside that jump and before the shifted start time reads Missed instead of posting late. If the phone starts with a clock that is ahead and corrects it, or the user moves the clock forward and back, a reminder passed over meanwhile has no alarm until the next open, alarm or restart.
- L9 **Android limits how many notifications one app may show at once** (about 50, from memory, not checked). A post beyond that is dropped without an error and is recorded Notified.
- L10 On a failing disk, a deletion, an edit or the switch turned off reaches native only when its sync can be written. Until then the old version may post once. While reads or writes keep failing, the alarm tries again every 10 minutes.
- L11 The permission flag is an ordinary preference. If Android's own backup moves it to a new phone, reminders do not ask there; Settings shows the note and the link.
- L12 **A corrupt state file loses the outcomes the page had not taken in.** Such a delivery then reads Missed. If its due time also moves into the future (zone or clock), it posts a second time.
- L13 **Android may hibernate an app that is not used for months** (from memory, not checked): it stops the app and can take back the notification permission. A reminder set months ahead may then not fire.
- L14 `File.exists` answers false when Android cannot check the path. The app then treats the file as absent, as the scheduled runs do, and the next sync writes a new one over it.

## Finding dispositions
| Finding | Disposition |
|---|---|
| F1 Boot pass settles on a stale instant | ADDRESSED through the "Simpler path". BOOT and PACKAGE_REPLACED write nothing. ALARM had the same fault and also leaves what it does not deliver. `from` in the alarm answers the items over 60 minutes late, with no stored state. N25, N10, M6, M44, M45, AS-17 |
| F2 Clear answers ok for a file it could not read | ADDRESSED. Failed, corrupt and newer are separate in every use of the file. Clear reads twice, then renames what it cannot use; the bytes stay and nothing can post them. A newer file is included, because the newer build would post it later. N26, N27, M46 to M49 |
| F3 T2 rows overlap | ADDRESSED. T2 is one ordered table on the last finished round; a running round is no input. P6, P19, M42, M51, AS-9 |
| F4 Failed round ends count as done | ADDRESSED. One round table covers every end. A reply that could not be recorded is shown and owed; a failed page read sends nothing. No loss to name as a limitation. P5, P20, M52 to M54 |
| E1 `late` bound | ADDRESSED. Units stated, bound 1,500. N3, M55 |
| E2 V0 wording | ADDRESSED. Off if either value is off |
| E3 M16 | ADDRESSED. N24 checks the retry alarm |
| Owed round after a refused restore | ADOPTED. The start of the clear marks it. P9, M54 |
| Parent-directory sync | DROPPED. `SchedStore.write` is the scheduled runs' write path and `SchedFilesTest` fixes its order of calls. The worst case is a lost `remind` folder after a power loss: the next sync writes it again and no second post follows |
| `SchedApiLevelTest`, fixture notes | ADOPTED. N20 and the fixture text |
| Hibernation | ADOPTED as L13 |
| Missed toast | ADOPTED. A separate text without a cause. P13 |
| T2 in stage C's brief, meaning of `busy` | ADOPTED. Both are in the shared contract |
| Readings confirmed with notes | The 5-minute threshold for "late" and the two readings on the launch question go into the PR text (For the orchestrator) |
| PQ1 | SETTLED by MC-16475 with the plan's default |

## Premises
REOPENED at fb31282d3 for this revision: `SchedFiles`, `SchedPlatform`, `SchedRearm`, `BootRearmReceiver` (whole); `SchedDue` (read, sync, clear); `clearSchedForLegacy`; `SchedApiLevelTest`; the fixtures in `SchedFilesTest`; `remindDue`, `remindLedger`, `remindStore`, `remindCommands`, `reminderTimer`, `pageCanNotify`, `remindCopy`, `remindRuntime`, `scheduleRestoreClear`, `scheduleNativeSync`, `schedHost`, `reminderCardView`, `reminderNote`, `RemindersSettings.svelte` (whole); `scheduleState` (patch step, clear, seal); the first part of `launchTarget`; the reminder strings in `en.ts`; MC-13201, 13204, 13290 to 13296, 13299, 13530, 13532, 13600 to 13602, 16470 to 16475; `PendingIntent.java` (android-36).

Source facts the fixes rest on:
- `SchedStore.readFile` returns `Unreadable` both for a read that throws and for damaged content, so `RemindStore` reads by itself.
- `patchScheduleState` answers `failed` when a step throws and `unreadable` for damaged bytes; `readRemindSnapshot` merges the two.
- `deriveRemindState` checks a future instant before a Missed record. T2 changes that only with the native view.
- `dismissRemind` and `dismissAllMissed` act only on what `listRemind` derives as Missed, and every command calls `requestRescan`.

INHERITED from revision 7 and the sizing, not reopened: `SchedAlarmReceiver`, `SchedNotifier`, `ChatTarget`, `MainActivity`, the manifest, minSdk 24 and targetSdk 36, `HostMessageListener` and `BridgeScope`; `notificationPermission`, `hostChannelFake`, `scheduleToolReport.notifyOnce`; `openHomeConversation` and its callers; the other SDK citations; the 0.1.3 and 0.1.4 comparison; the stage plan's premises on lists, cards, `.bin` and `.rtb`; android-docs.md (search summaries, not page reads); the sizes. The order of messages through the channel and worker was checked by Gate 1.

## Open items
**1. Maintainer, only if DR-14 shows poor punctuality:** a second alarm through `setWindow` beside the current one (no permission; at least a 10-minute window on Android 12+; not delivered in Doze). Costs one more alarm against the shared quota. Not part of this PR.

**For Gate 1**
- MC-13601 says the boot receiver posts nothing. It sets an alarm 5 seconds ahead for a reminder that may still be posted; the alarm receiver posts it without the app being opened. MC-16475 now describes this result. The earlier reading that the boot hook may record Missed is no longer needed.
- MC-16470 speaks of opening the app "in a new process". The plan applies the same 60 minutes to a process that stayed alive.

**For the orchestrator**
- Gate 2 by opus-reviewer: new on-device format, restore clear, native bridge.
- Name in the PR: the due time is shown from 5 minutes late; no permission question while the reminder switch is off; the launch question can also appear later in a session; a user who declined at launch is not asked at a later creation.
- MC-13532's leftover (Android settings link) closes with stage C.
- Outside this ticket: on desktop and Node, a reminder with a Missed record whose instant moves into the future reads Upcoming but is never posted (`deriveRemindState`, `scanReminders`). Existing behaviour, left unchanged here; a follow-up issue would cover it.

## Changed sections against revision 7
1. Summary, Requirements (MC-16475 row).
2. Shared contract: refusal codes, the alarm's `from`, the verdict and what each pass does with it, the read table and "set aside", steps 4 and 8, the boot passes, the write table, S1.
3. T2 (rewritten, now in the contract) and the round table (new).
4. "Why this shape": the comparison for F1, the clock-change table.
5. Stage A (own reading, alarm port, bounds, tests), stage B (alarm port, receiver, `busy`), stage C (round, snapshot, restore clear, copy). Stage D is unchanged.
6. T3: update, unlock, phone off, zone, failed read and restore rows. Expected files: `SchedPlatform` is no longer changed.
7. I-A1, I-A2, I-A4, I-A5, I-A10; AS-9, AS-10, AS-17, AS-18.
8. Tests N3 to N6, N8 to N11, N13, N16, N20, N24 to N27, P5, P6, P8, P9, P13, P19, P20, DR-12. Mutants M6, M8, M10, M15, M16, M42, M44 to M55.
9. Simulation (new); limitations L4, L7, L8, L10, L12 to L14; dispositions, premises, open items.
