# Push notices of the Node server (#2610, #2459, #2986): rulings (ticket session approvesize, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28, two rounds, during the sizing (`Agents/stages/2610/SIZING.md`). MC block 17380 to 17389; 17387 to 17389 are unused. Quoted text is the option the maintainer picked.

### MC-17380 — #2610 is done: a scheduled run asks only about file changes, 2026-12-28

Kind: product ruling

- Question: any browser signed in to the server, phones included, can answer a run that waits for permission to change a file (#2601, #2602). Everything else a run isn't allowed to do is refused and reported. Is #2610 done with that?
- Ruling: "Done (Recommended)": "No more building for #2610. The other blocked steps, such as deleting files, get their own switch on the schedule in #3058. Lane A would then ask you about closing the issue."
- Effect: ends the deferred part of MC-14692. Narrows MC-14218 (a page answers a tool approval of a run it did not start) and MC-14855 ("asks about tools exactly as an attended run does") to file changes; that any signed-in page may answer stands. The waiting time of MC-14856 (the run's own minutes) does not apply to these questions; they wait 1 hour to 7 days (MC-16786).
- Correction to the question as asked: it did not say that a run waits only when its schedule is set to "Pause and ask me". The starting setting refuses the change and reports it. Lane A says so when it asks about closing #2610.
- Rejected: "Ask for more kinds, later"; "Not needed at all".

### MC-17381 — #2459: notices reach a device by browser push, not through an ntfy address, 2026-12-28

Kind: product ruling

- Question: it stated that push works only over https with a certificate the device trusts, on an iPhone only from the Home Screen, and not over plain http in the home network.
- Ruling: "Browser push (Recommended)": "You press "Notify this device" once per browser. Google, Apple or Mozilla deliver the message but can't read it; they see only when and how large."
- Rejected: "Send to an ntfy address" (smaller, works without https, readable for whoever runs that service); "Not now".
- Related: MC-14858, whose deferred part this settles.

### MC-17382 — #2986: a reminder appears on every device with push on, 2026-12-28

Kind: product ruling

- Ruling: "All devices with push on (Recommended)": "A reminder confirmed on one device counts for the whole server and appears on every device where you turned push on. Browsers without push keep today's behavior. Existing reminders join when the browser that holds them is next opened with push on."
- Correction to the question as asked: it put the size at about 500 to 700 lines. After the independent check the estimate is 900 to 1,300, so the start of #2986 is asked again with that number.
- Rejected: "Only where confirmed"; "Leave reminders out".
- Related: MC-16672, MC-13294.

### MC-17383 — #2459, #2986: a push shows the same text as today's notices, 2026-12-28

Kind: product ruling

- Ruling: "Same as today (Recommended)": ""A scheduled run is waiting for your answer" with the schedule's name, and the reminder's own text. Never a file name or chat content."
- Rejected: "General text only"; "A setting per device".
- Related: MC-16785.

### MC-17384 — #2459: blocked steps of a schedule set to "notify" are pushed too; finished replies are not, 2026-12-28

Kind: product ruling

- Ruling: "Blocked steps only (Recommended)": "A schedule set to "notify" already posts a notice when a step was blocked, but only on an open page. It would also be pushed."
- Rejected: "Blocked steps and finished replies" (with a switch on each schedule); "None for now, build later".
- Related: MC-14281, MC-14696.

### MC-17385 — #2986: a reminder the server could not send in time is sent late, up to 24 hours, 2026-12-28

Kind: product ruling

- Ruling: "Send it late, up to 24 hours (Recommended)": "The notice says when it was due. Older ones are shown as missed in the reminder list, as today."
- Rejected: "Always send it late"; "Never late".

### MC-17386 — #2986: the assistant offers reminders on every page of the server once any device has push on, 2026-12-28

Kind: product ruling

- Ruling: "When any device has push on (Recommended)": "Then it works on every page of the server, phones and plain http pages included, because the reminder reaches at least one device. The reminder list says which devices will be notified."
- Effect: once #2986 is built, replaces for the Node server the rule of the MC-13294 amendment that the tool is offered only on a page that can notify by itself. Without any device with push on, that rule stays.
- Rejected: "Only on a device with push on".
