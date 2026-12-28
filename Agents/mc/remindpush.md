# Reminders by browser push from the Node server (#2986): rulings (ticket session remindpush, 2026-12-28)

Source: maintainer answers through AskUserQuestion in lane A's session, 2026-12-28 after 16:33, passed on in the staging prompt of this ticket. MC block 17440 to 17449. Quoted text is the option the maintainer picked, as far as the staging prompt quotes it.

### MC-17440 — #2986 is built in full, with confirming on plain http pages, 2026-12-28

Kind: product ruling

- Question: the start of #2986 was asked again with the corrected size of 900 to 1,300 lines and full review (MC-17382 had been answered with 500 to 700).
- Ruling: "Build all of it": reminders by push for https pages, and confirming a reminder from a page on plain http.
- Effect: MC-17386 stays as it is. The smaller option of `Agents/stages/2610/SIZING.md` section 5, without plain http pages, is not taken.
- Related: MC-17382, MC-17385, MC-17386.

### MC-17441 — #2986: the switch "Reminder notifications on this device" silences only that device, 2026-12-28

Kind: product ruling

- Question: the switch is per device today. With reminders sent to every device with push on, does it silence only this device or all of them?
- Ruling: "Only this device": the server stops sending reminders to that device, and the other devices still get them.
- Related: MC-17382.

### MC-17442 — #2986: a reminder that is due while no device has push on waits up to 24 hours, 2026-12-28

Kind: product ruling

- Question: a reminder is due, but no device has push on, for example because the only phone's subscription ended. Should it wait? The question also said that the plan now expects about 1,450 to 1,700 lines instead of 900 to 1,300.
- Ruling: "Wait up to 24 hours (Recommended)": "If you turn push on again within 24 hours, that device gets the reminder with the time it was due. After that it shows as missed. If an open page already showed it, you can see it a second time. If devices have push on but their reminder switch is off, it is missed at once, as today."
- Rejected: "Missed at once".
- Related: MC-17385.

### MC-17443 — #2986: the assistant offers reminders only when at least one device would get them, 2026-12-28

Kind: product ruling

- Question: what if every device with push on has its reminder switch off?
- Ruling: "Don't offer them then (Recommended)": "Reminders are offered only if at least one device would really get them. A computer page that can show notices by itself still offers them, as today."
- Effect: narrows MC-17386 ("once any device has push on") to devices whose reminder switch is on.
- Rejected: "Offer them anyway".
- Related: MC-17386, MC-17441.

### MC-17444 — #2986: deleting a reminder while the server can't take the change asks first, then deletes, 2026-12-28

Kind: product ruling

- Question: a reminder is deleted or dismissed, but the server can't be reached, or was killed within the last 3 minutes or so. What should the app do?
- Ruling: "Ask: delete anyway? (Recommended)": "The app warns that the server may still send this reminder. If you confirm, it is deleted from the list, and the app tells the server at the next chance. Editing is refused with a message until the server answers."
- Rejected: "Refuse, try again later".
- Correction to the question as asked: it named a second cause, about 3 minutes after the server was killed. The plan (r2) no longer needs the schedule lock to store a change, so only a server that doesn't answer or can't write leads to this question.
