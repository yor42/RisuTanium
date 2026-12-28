# Browser push from the Node server (#2459): rulings (ticket session webpush, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28, after the plan's first draft and an independent list of its open questions. MC block 17400 to 17409. Quoted text is the option the maintainer picked.

### MC-17400 — #2459: an open tab keeps showing its own notice while push is on, 2026-12-28

Kind: product ruling

- Question: a computer has push on and the app open in a tab. Should the tab still show its own notice for a waiting question or a blocked step, in case the push can't be delivered?
- Ruling: "Yes, tab and push (Recommended)": "You never get less than today. Both use the same label, so the later one should replace the earlier one instead of adding a second. A notice you already dismissed can come back once, within about a minute."
- Effect: replaces "No double notices" in section 3 of `Agents/stages/2610/SIZING.md` (the page stops posting when push is on), which was a design choice, not a ruling.
- Correction to the question as asked: "within about a minute" fits a waiting question in a hidden tab. For a blocked step, a dismissed notice can come back when a page of the app is next looked at, which can be much later.
- Rejected: "No, push only"; "Push only, with a warning".

### MC-17401 — #2459: the push for a blocked step shows the schedule's name, without the reasons, 2026-12-28

Kind: product ruling

- Ruling: "Name only (Recommended)": ""A scheduled run was blocked from using some tools" with the schedule's name. You read the reasons after opening it. No extra code, and less text on the lock screen."
- Effect: today's notice on an open page also lists up to three reasons; the push does not. The question said that the "name" is the first line of the schedule's message.
- Rejected: "Name and reasons"; "Name now, reasons later".
- Related: MC-17383, MC-17384, MC-16785.
