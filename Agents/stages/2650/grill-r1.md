GRILLING #2650, round 1 (MC-778). Not Gate 1: no verdict.

## Summary
- Source and plan reading only, at base d1de8a63f plus the untracked stage files. No tests, builds or pnpm.
- One finding to ask the maintainer (F1, private characters).
- One finding where the plan contradicts a settled ruling unless changed (F2, MC-14243).
- Two false-text findings (F3 help text, F4 "can't be read").
- The rest are for the PR body.
- "No open product question" in PLAN.md is not correct (F1).

## Findings

### F1. "Always allow" is offered for a private character, then the app asks again in every reply (ASK)
- Plan now: `rememberable: true` on any `character` question when the file is readable. The private question is separate and per run.
- Verified: `appDataClient.ts:admitGiven` asks the `character` question for any listable character, private or not. `sourceOf` then gets `private` from `appDataAdmit.ts:loadAdmitted` and calls `confirmPrivate`. A remembered entry removes only the first question.
- Steps: the assistant asks for private Bob, the person taps "Always allow", then immediately gets the private question, and gets it again in each later reply. The list shows Bob under "Always allowed characters".
- Likelihood: occasional (needs a private card and a reply that reads it).
- Settled: MC-14364, MC-14367 and MC-15056 settle that a private card asks every reply. Not settled: whether "Always allow" is offered or saved for such a card.
- Options:
  1. (Recommended) Do not offer "Always allow" when the app already knows the card is private (a loaded slot with `license === 'private'`). The button then never promises something it cannot deliver. A cold stub carries no licence, so it would still be offered there; say so in the PR body.
  2. Offer and save it as planned; the private question still comes each reply. Say so in the PR body.
  3. Offer it, and mark the list row as private ("still asks in every reply"). Needs one more string.
- Ask.

### F2. Remove does not stop everything the running reply already holds (state, but fix A2 and check MC-14243)
- Plan now: A2 says after Remove "the next call asks again, also in a reply that is running, and also in the reply that saved it". The limitations name only the separate conversation permission.
- Verified: `appDataClient.ts:open` registers the opened character as the run's current target. `appDataRun.ts:targetChaIdsOf` puts the current target into `scopeOf`. So a reply that ran `app_open_character` on a remembered Bob keeps reading Bob after Remove. The same holds for the open character (initial target), which is read without any permission.
- Steps: (a) a reply opens Bob under the remembered permission, and the person removes Bob while it runs. (b) "Allow for this conversation" for Bob in conversation 1, "Always allow" in conversation 2, then Remove: conversation 1 still reads Bob until reload. (c) Remove Bob while Bob is the open character: still read.
- Likelihood: (a) rare, (b) occasional to rare, (c) occasional.
- Settled: (c) is the documented behaviour of "Read app data" (help text). For (a), MC-14243 (product ruling) says a revocation is rechecked on the running task's next call and live "this reply" allowances end. Read plainly, it covers (a). (b) is not settled.
- Options:
  1. (Recommended) Remove also ends this page's conversation permission for that assistant and character, and a running reply no longer counts an opened target that only the removed permission admitted. Then A2 is true. Cases on another page stay as limitations.
  2. Keep the plan, name (a), (b) and (c) in the PR body, and narrow the A2 wording. (a) then departs from MC-14243, which the plan must say.
- State in the PR body; no ask (MC-14243 gives the direction, and the remainder is rare).

### F3. The help text above the new list becomes inaccurate (state; reword in this PR)
- Plan now: 8 new keys; `utility.manager.assistantReadsAppDataHelp` unchanged.
- Verified in `en.ts`: "It asks before reading any other character or a private one." It sits directly above the new "Always allowed characters" list in `ManagerAssistantDetail.svelte`.
- Steps: allow Bob, open the assistant's settings. Normal use.
- Problem: it does not ask before reading Bob any more.
- Settled: not settled.
- Options:
  1. (Recommended) Reword, e.g. "It asks before reading any other character you haven't always allowed, and before reading a private one." Adds 1 changed key in 8 files.
  2. Leave it: it did ask once, and the list below explains the rest.
- State in the PR body (wording, not a trade-off).

### F4. "Can't be read, so it's kept as it is" is false for a temporary read failure, and has no retry
- Plan now: `readGrantsOf` returns `unreadable` for a sealed store, a newer file, a corrupt file and a failed read. The list shows one string. It reads only on mount, epoch change and removal.
- Steps: on a self-hosted server, open the assistant's settings during a short connection fault. The line says the saved list can't be read and isn't used; the next tool call may read and use it.
- Likelihood: rare to occasional (Node only, in practice).
- Settled: not settled. The ui-copy skill asks to keep "temporary unavailability" apart from a lasting fault. A newer file also has a different remedy (update the app); `en.ts` script approvals already split `newer` and `corrupt`.
- Options:
  1. (Recommended) Split the state: a failed read shows "Couldn't load the allowed characters." (reads again on next open); newer or damaged keeps the planned string. One more key.
  2. One neutral string for all: "Couldn't load the allowed characters, so none are used right now."
  3. Keep as planned.
- State in the PR body.

### F5. A damaged or newer file has no remedy in the app
- Plan now: never overwritten except by a `.bin` import or `.rtb` restore. Turning the switch off does not clear it. No "Reset" button, and the question silently has four buttons (no "Always allow").
- Steps: file damaged, or written by a future version and then downgraded. Likelihood: rare.
- Settled: MC-350 settles keeping the file. A remedy is not settled (script approvals offer "Reset script approvals").
- Options: 1. (Recommended) Leave it; name it in the PR body. 2. Add a reset for a damaged file only (new UI and strings).
- State in the PR body. This also covers the derived choice "no fifth button while the file can't be read": it is consistent with MC-350.

### F6. Entries stay after a character is trashed or permanently deleted
- Plan now: kept. A trashed one shows its name, a deleted one "Unknown character"; both removable. Restoring from trash brings the permission back.
- Steps: always allow Bob, delete Bob, open the settings. Occasional. Several deleted characters give identical rows.
- Settled: not settled.
- Options:
  1. (Recommended) Keep them. Pruning on a database that is stale or partly loaded could delete a live permission, and a deleted id is never reused (new cards get a new UUID in `characterCards.ts`).
  2. Remove the entries when a character is permanently deleted on this page.
  3. Hide unknown rows and keep the entries.
- State in the PR body.

### F7. On a self-hosted server the permission is server-wide
- Plan now: invariant I1 "this device or this Node server". An "Always allow" tapped on the phone applies on the PC, and every browser of that server sees and can remove it.
- Likelihood: normal for server users with two devices.
- Settled: not settled by an MC for read permissions. The same byte store holds tool approvals, so it follows precedent.
- Options: 1. (Recommended) Keep, name in the PR body. 2. Per-browser storage (there is no page storage for this; large change).
- State in the PR body.

### F8. While a peer's "off" waits, a new reply silently has no app data, with the switch still on
- Plan now: `readsAppDataFor` answers false; no notice. No read tools and no suggestion cards in that reply. A question already on screen stays; tapping "Always allow" or "Yes" then does nothing visible (the post-answer `stillAllowed` check refuses).
- Steps: Node server, two devices; this page is waiting on a running reply or a conflict question while the other turned reading off. Likelihood: rare (needs a second reply or a question-time send during the wait).
- Settled: MC-15872 is a scope cut and settles nothing; #2832 asks for grants and `allowed()` to stop counting, which implies this.
- Options: 1. (Recommended) Keep, silent: the person just turned reading off on the other device. 2. Add a notice line (new string). 3. Refuse the send until the wait ends.
- State in the PR body (plan already lists it).

### F9. "Keep mine" does not bring back old permissions
- Plan now: conversation and remembered permissions stay gone; a running reply stays refused; the switch stays on.
- Settled: not settled by an MC; consistent with MC-16792 and MC-14243. Likelihood: rare (conflict on the assistant list).
- Caveat on the wording of the open item: it holds only if the peer is a new build (its switch write deleted the shared entries). With a 0.1.4/0.1.5 peer the remembered entries count again, which the plan's limitations say. Make the PR body say both together.
- Options: 1. (Recommended) Keep. 2. Restore them (not possible for remembered ones once the file entries are deleted).
- State in the PR body.

### F10. A failed save gives this reply only, with a toast
- Plan now: `grantOnce`, audit `once`, toast "Couldn't save the permission, so it applies to this reply only."
- Settled: MC-7195 settles the same for tool approvals ("runs ... once with a one-line 'not saved, will ask again'"). Cite it; this is not a new choice.
- Text note: if the reply was stopped or the switch turned off during the failed save, the toast says it applies to this reply while the call is refused. Very rare; show the toast after the post-save check, or leave it.
- State in the PR body.

### F11. What clears on import, restore and sync
- `.bin` import and `.rtb` restore clear: settled in substance by MC-12979 item 4 ("Restore from .rtb or .bin keeps clearing them"), MC-12544 and MC-3415.
- A sync pull keeps them (MC-12979 item 4), and restoring this device's own earlier version keeps them (MC-12544). PLAN.md does not mention either, and "no import, sync or merge can create a permission" can be read as "sync clears". After a pull, a kept permission applies to the pulled version of the same character.
- State in the PR body.

### F12. A remembered permission silently picks one of two characters with the same name
- Verified: `appDataResolve.ts:resolveCharacter` returns `in-scope` when exactly one of several name matches is in scope. With a remembered Bob, a request for "Bob" by name reads that one in every conversation, with no "several characters" answer. The list shows name only, so two allowed Bobs are indistinguishable.
- Likelihood: occasional for users with duplicate cards. Settled: not settled (conversation permissions already do this per conversation).
- Options: 1. (Recommended) Keep and state. 2. Treat duplicate names as ambiguous.
- State in the PR body.

### F13. Turning reading off deletes the entries at once, even if the switch write is never saved
- The removal does not wait for the database save. If this page then parks or takes "theirs", the switch shows on again and the permissions are gone. Rare; fails toward asking.
- State in the PR body. No option needed beyond this.

### Derived choice with nothing to report
- "Every switch write clears, 'on' included": no difference a person can see, because the new epoch already voids older entries. Consistent with MC-16792.

## Strings checked
- `appDataAskAlways`, `removeFailed`, `empty`, `readPermissions`: no false claim found.
- `appDataAskNotSaved`: see F10.
- `readGrants.heading`: true for the permission, misleading for a private card (F1).
- `readGrants.unreadable`: F4.
- `restoreReadGrantsClearFailed`: its list of already-cleared stores matches the order in the plan and the existing `restoreScriptsClearFailed` text; no false claim found.
- Not in the plan's table but affected: `assistantReadsAppDataHelp` (F3).

## Evidence
- Read: SIZING.md, PLAN.md, Agents/mc/irisgrants.md, REVIEW-RULE.md, ui-copy SKILL.md.
- Source: `appDataRun.ts`, `appDataClient.ts` (admitGiven, ask, confirmPrivate, sourceOf, open), `appDataAsker.ts`, `appDataSessionGrants.ts`, `appDataResolve.ts`, `appDataAdmit.ts`, `appDataOwner.ts:deletableLookup`, `assistantStore.ts`, `assistantRead.ts`, `builtinIrisReconcile.ts:irisToggled`, `deviceConsentClear.ts`, `utilityConversation.svelte.ts` (run input), `fastForward/index.ts:run` and `saveLoop.ts` (checkPeer, seedBaseline) in part, `ManagerAssistantDetail.svelte`, `en.ts`.
- Decisions: MC-14103, MC-14243, MC-14364..14367, MC-15055, MC-15056, MC-15872, MC-7195, MC-12544, MC-12979; design `Agents/stages/2374/DESIGN.md` section 10 (binds nothing about the remembered list beyond deferring it); issues #2650 and #2832 read with `gh issue view`.
- Not verified: the deferral behaviour of stage 3 beyond the lines above; 360 px layout; older-version table.
