# #410 S2 sync folder rulings (ticket session s2sync, 2026-12-22)

Source: maintainer answers through AskUserQuestion in the s2sync session, 2026-12-22, to the open items of `Agents/stages/410/PLAN-S2.md`. Ticket #410 stage S2. MC block 14740..14749 (14748..14749 unused so far).

### MC-14740 — #410 S2: a PC that loses the init race joins the other PC's folder, 2026-12-22

Kind: product ruling

- Ruling: when two PCs set up the same empty sync folder at once and this PC finds the marker already present (local `exists` on the exclusive create), it removes its own half-written slot, tells the user the folder was just set up by another PC, and asks for that folder's password to unlock or join. No stop is recorded, because one marker exists.
- Rejected: the G-b "set up twice" stop for this case; refusing with a plain error.

### MC-14741 — #410 S2: a damaged marker stops with two ways out, 2026-12-22

Kind: product ruling

- Ruling: a torn or unparsable marker is a G-b class stop. The card says the folder's sync data is damaged and offers "Forget this folder and pick another", and says that emptying the folder (deleting its contents) or picking an empty folder starts over. Amended by MC-14744: the first wording, "deleting the file by hand starts the folder over", did not hold, because the old encrypted files stay behind.
- Rejected: an in-app reset button that deletes the marker.

### MC-14742 — #410 S2: after a crashed password change the old password works until the new one unlocks once, 2026-12-22

Kind: product ruling

- Ruling (security choice): when a password change crashed partway and both the old and the new slot exist, the old password keeps opening the folder until the new password unlocks once; that unlock deletes the old slot. A damaged new slot therefore locks no PC out.
- Rejected: refusing at once any slot that a present slot `replaces`, which would lock every PC out if the new slot is damaged.

### MC-14743 — #410 S2: objects inside a pack carry no plaintext header; per-object type and size stay hidden, 2026-12-22

Kind: product ruling

- Ruling (security choice): the cloud host must not see each object's kind, exact size or id inside a `.rtp` pack. An envelope inside a pack carries no plaintext header. Its header fields come from the sealed `.rti` index entry and are bound into the object key. Roots and the index stay self-describing envelopes. This keeps DESIGN.md section 3 "Visible metadata" and X8 ("pack-level sizes only") true, and leaves size padding possible later.
- Rejected: keeping the plaintext per-object header and documenting type, exact size and id as visible.
- Source: senior-advisor challenge C1 of PLAN-S2 (scratch report advisor-r1.md), asked through AskUserQuestion.

### MC-14744 — #410 S2: starting over means emptying the folder; a folder with sync data and no marker stops, 2026-12-22

Kind: product ruling

- Ruling: setup still refuses a folder that holds old sync data (roots, packs, indexes or slots). The state "no marker, sync data present" is its own stop. Its advice is to delete the folder's contents or pick an empty folder, and it writes nothing. This amends MC-14741's copy.
- Rejected: a setup that adopts the leftovers, finds them unreadable under the new key and offers the confirmed cleanup (more code, more ways to lose data by mistake).
- Source: Gate 1 round 1 finding F2 of PLAN-S2, asked through AskUserQuestion.

### MC-14745 — #410 S2: one password per folder; a finished password change removes every other slot, 2026-12-22

Kind: product ruling

- Ruling (security choice): when a new password unlocks for the first time (the step that deletes the replaced slot under MC-14742), it also deletes every other slot of the same folderId. After concurrent password changes, the last change to finish wins; the other PC's new password stops working and that PC asks again. MC-14742's crash rule stands: nothing is deleted before the new slot has unlocked once.
- Rejected: several valid passwords per folder; deferring the cleanup to S6.
- Fact for S7 copy: a password change does not change the folder key, so it does not revoke a PC that already unlocked the folder.
- Source: Gate 1 round 1 maintainer question 1 of PLAN-S2, asked through AskUserQuestion.

### MC-14746 — #410 S2: a folder that may still be arriving says "wait for your sync client" before "empty the folder", 2026-12-22

Kind: product ruling

- Ruling: sync clients deliver another PC's files in any order, so a freshly set-up folder can look like "sync data, no marker" (MC-14744) or "marker, slot not here yet". Both cards first say "If another PC set up this folder, wait for your sync client to finish, then try again". Emptying the folder or picking an empty one stays the second way out. A missing slot blocks only the current run; it is permanent only if the slot is lost or damaged. This amends MC-14744's copy.
- Rejected: MC-14744's copy alone, which could lead a user to wipe another PC's folder through the sync client.
- Source: PLAN-S2 r2 open item Q1, asked through AskUserQuestion. Copy lands in S7.

### MC-14747 — #410 S2: in a password-change race the newest change wins; a prune never deletes a newer slot, 2026-12-22

Kind: product ruling

- Ruling (security choice; refines MC-14745): a first unlock with slot S deletes another slot T only when S names T as replaced, or when S's change is newer than T's by its recorded order (`created`, then slotId). The older of two concurrent new slots still unlocks, but its first unlock never deletes the newer one. Every PC reaches the same winner, and the folder never ends with no slot. MC-14742 stands: a slot that names another as replaced always wins over it.
- Rejected: dropping MC-14745's extra cleanup so that concurrent changes leave several passwords.
- Source: Gate 1 round 2 finding N1 of PLAN-S2 (two concurrent prunes could delete each other's slot and leave zero slots), asked through AskUserQuestion.
