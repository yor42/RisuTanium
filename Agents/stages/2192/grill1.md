STATUS: GRILL COMPLETE, 12 UNLISTED AMBIGUITIES

# #2192 grill 1: maintainer-only ambiguities in PLAN rev 1

Scope: read SIZING.md, PLAN.md, mc/remind2192.md, MC-13201 and MC-13204 (bgdir.md). MC-13233, MC-13147, MC-12891 and MC-12892 were taken from the plan's own citations and not reopened. Reading only, nothing run. The plan cites MC-13233 as settling "proposes, user confirms on a card, direct creation stays". Items are ordered by consequence. Nothing below is SETTLED, except where an item says so.

## New items (not in U2/U3/U5/U6/U8/U9)

**N1. Time zone or clock change (highest).** PLAN 3.1 stores wall time (h, m, date) in the current zone. The page recomputes the instant on start and zone change. The native alarm keeps the old instant until the next app start (RK3 / L-R1). Silently decided: "09:00" follows the phone to the new zone. A manual clock change also shifts when it fires.
- Options: (a) wall time follows the zone (plan); (b) fixed instant, shown in the creation zone; (c) wall time, and the list shows "zone changed, re-check" until the page resyncs.
- Recommend (a), with the card and list always showing the time and zone the reminder was made for. Reason: this is what a person means by "remind me at 9". Add one sentence of user copy and accept L-R1 as a named limitation.
- Not settled by any MC. DESIGN B3.4's DST rule is a design choice, not a ruling.

**N2. Confirm after the proposed time has passed, and past or near times in direct creation.** The tool refuses past times (R-T13), but a card can sit unanswered for hours. The plan does not say what Confirm or direct Save does with a past or already-due time.
- Options: refuse and ask for a new time; create it straight away as missed; fire at once.
- Recommend refuse with an inline "That time has passed. Pick a new one." Reason: a reminder created already missed is noise, and firing at once surprises the user. For direct creation, require at least 1 minute ahead.
- Not settled.

**N3. Edit on a disarmed (restored, needs-confirmation) item counts as confirming.** PLAN 3.1 "Who arms" says an Edit save arms. After a restore (MC-13291), fixing a typo would silently re-arm a reminder the user never confirmed on this device.
- Options: (a) Edit arms, and the save button says "Save and turn on"; (b) Edit never arms an item that was disarmed, only "Turn on again" does.
- Recommend (b) for items in Needs confirmation, and (a) for armed ones, which stay armed. Reason: MC-13291 says "until the user confirms re-arming". An explicit "Turn on again" is the clearest reading, and it is cheap.
- This sharpens MC-13291, which does not settle it.

**N4. What the model is told, and what the transcript keeps, after Confirm or Decline.** The tool result says "shown as a card, nothing saved until the user confirms" and the model never learns the outcome. After a Dismiss the model may still say "I've set your reminder". After a reload the card is gone (U5) but the assistant message that mentions it stays.
- Options: (a) outcome never fed back; the tool result wording is "Proposed, waiting for the user; it is not set yet" and the model is told to say "proposed"; (b) append a short system note on Confirm or Dismiss for the next turn; (c) the card outcome is saved with the message.
- Recommend (a) for v1. (b) and (c) add a persisted member and a model context change that need more design.
- Not settled. MC-13233 requires the card only. Fold the persistence part into U5's answer.

**N5. Reminder count, retention and bulk clear.** Only the 96 KiB bound and the per-run cap of 3 exist. Not decided: a maximum number of active reminders (Android limits an app's alarm count, and a flood of notifications is possible), whether Notified items ever expire, and whether there is a "Dismiss all missed". A week without the phone could leave many Missed items that each need one tap.
- Options: no cap; cap at 50 active with refusal copy; auto-remove Notified after 30 days; add "Dismiss all missed".
- Recommend a cap of 50 upcoming reminders with a plain refusal message, "Dismiss all" for Missed, and Notified items auto-removed after 30 days. MC-13293 keeps only Missed until dismissed, so removing Notified items does not contradict it.
- Not settled.

**N6. Duplicate proposals.** The same text and time proposed twice in one run, or matching an existing reminder, is not addressed.
- Options: no check; the card shows "You already have a reminder at this time" without blocking; block.
- Recommend the non-blocking note, plus collapsing identical pending cards in one conversation. Reason: blocking can hide a legitimate second reminder.
- Not settled.

**N7. Switch off and back on.** Sync carries items only while the switch is on. Not stated: whether an upcoming reminder is still due when the switch comes back on, and whether a reminder that comes due while the switch is off becomes "Missed: turned off" (the plan has this, but says nothing about reminders still in the future).
- Options: (a) switch off disarms nothing, it only stops posting; future items resume on turn-on; (b) switch off disarms every item.
- Recommend (a), with the switch screen stating "Missed while off" counts. Reason: MC-13290 gives a separate switch, not a disarm, and (b) would force re-arming every item by hand.
- Not settled. The plan's "device-local in the state file" belongs to U9. Also see the U9 note below.

**N8. Reminder text shown late, and whether the reminder shows its due time.** Doze can deliver a reminder hours late (DR-3, MC-13204). The notification body is only the text, so "at 09:00" carries no time. A reminder received at 11:30 looks current.
- Options: body only; body plus the due time when more than about 5 minutes late; always show the due time.
- Recommend the due time shown only when late. The notification is a user-visible copy choice (route it through the `ui-copy` skill).
- Not settled.

**N9. App in the foreground at the due time.** Android posts a system notification even while the app is open (DR-1). Desktop shows a web notification or a toast. Silently decided and inconsistent.
- Options: always post; in-app toast only when visible; both.
- Recommend: Android posts always (simplest, matches DR-1); desktop as planned. State it in the plan. Low consequence; skip if the maintainer would rather decide it at Gate 1.
- Not settled.

**N10. Node-hosted page.** PLAN AS-R7: creating works but never arms, no timer, no state file. The user could create a reminder that will silently never fire, and the assistant tool is advertised the same as elsewhere.
- Options: allow, with an unarmed note on the item ("This host can't notify"); refuse creation; hide the menu entry and tool on Node.
- Recommend hiding the tool and showing the note in Settings > Reminders, while the list still shows reminders from an imported profile. Reason: a card that confirms a reminder which cannot fire is a false promise.
- MC-13206 settles only that Node gets the list, creation and Settings. The user-facing copy is open.

**N11. Permission revoked or notifications blocked after creation.** Mostly SETTLED: MC-13290 and MC-13293 give "Missed with reason", and AS-R9 covers it. Open: whether the app asks again or links to system settings when the user opens a Missed item with the reason "notifications off". Recommend a single "Open notification settings" link in that item. Low consequence. Mark SETTLED for the state, open only for the link.

**N12. Tap on an already delivered or dismissed reminder, and tapping while the conversation is busy.** The plan reuses `openHomeConversation` rules (busy or draft). Not stated: whether a notification tap marks the item as seen, and what the user sees if the conversation is mid-generation. Recommend that opening via the notification does nothing to the item (it stays Notified until dismissed) and that the existing busy rules show their own message. Low consequence.

## Evaluation of the plan's own open items

- **U2** (Utility and Hybrid conversations only): sound. Hold the line that a later `target.kind` is inert in older builds.
- **U3** (no stored provenance): sound for v1. One caution: with N4 recommended as "outcome not fed back", the list cannot say "proposed by the assistant", which is acceptable.
- **U5** (pending proposal in memory only): sound but incomplete. See N4: the assistant message left behind after a reload needs wording, for example "That proposal expired, ask again".
- **U6** (keep reminder, tap opens Settings > Reminders): sound. Add that the list item reads "Conversation deleted". Do not delete a conversation's reminders with it.
- **U8** (title "Reminder", body 500 code points, lock screen shows "Reminder" only): sound. See N8 for late delivery.
- **U9** (device-local, default on): sound. One gap: PLAN 3.1 has the state-file clear on restore wipe arms. State that the clear must keep `remind.notify` (the user's switch), or a restore would silently turn a user's "off" back to "on".

## Dropped as SETTLED
Desktop closed at due time means Missed (MC-13205 and MC-13293). Missed kept until dismissed (MC-13293). Permission declined still creates the reminder (MC-13290). Restore disarms (MC-13291). Boot receiver scope (MC-13292). Delay and force-stop tolerance (MC-13204). Schedules cannot create schedules (MC-13233).
