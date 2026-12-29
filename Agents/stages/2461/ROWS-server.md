# #2461 part 4, server: rows in the running app

2026-12-29, Windows 11, code of `c0808d47f`. `server/node/server.cjs` on 127.0.0.1 with an empty data folder of its own, the Vite dev server in front of it, headless Chrome with separate contexts: the user's page, a second window and a paired hidden browser. Model: a fake on 127.0.0.1. All data is made up, and the pages asked no other host. Schedules were created through the app's own command and ran at their time. Three characters were set to "Always allow".

| Row | Result |
|---|---|
| L1, a run while no page is open, then a visit | Two records waited (reply, cards) and nothing had changed. After the visit the description and the persona had the new text, both cards said "Applied", and the outbox was empty |
| L2, two windows with the reply shown, both held busy by an open text editor, then freed together | Each change was made once, both windows showed the same, no "both changed" question |
| L3, the description edited by hand between run and visit | The hand-written text stayed, the card said "this was changed in the meantime", the persona was changed |
| L4, Undo | Persona: Undo on the card put the old text back. Character: Undo in the Studio history put the hand-edited text back |
| L5, the switch turned off between run and visit | The card stayed: "the permission for this is off, or the schedule was changed". Applying it afterwards by hand worked |
| L6, page reloaded right after the first of three changes | The reload came before the save, so change and mark were gone together. The record stayed; about a minute later (the other page load's take had to run out) all three were made, the new character once |
| L7, two runs change the same description and persona, then a visit | The second run's texts were in place. The first run's cards said "a later run changed this too", showed the current text as "Before", and Apply on the persona card put its text in |
| L8, page over plain http (no secure context, no Web Locks) | Both changes made. The Studio history said that it can't be saved on this page; Undo worked. The red http warning stood at the switch there and not on 127.0.0.1 |
| Switch | Off by default on an existing schedule, with the server's texts |

How some steps were done: the text editor was marked open through the app's state instead of a tap, the card of L5 and the Studio undo were run through the commands behind their buttons, and L8 used an address that Chrome mapped to 127.0.0.1. In L4 a first try showed an empty old persona text; the made-up profile had been set up wrongly (the active persona's live copy was empty), and the repeat is the row above.

Not covered here: a restore, a lost connection, a run that pauses, lists, modules and presets (automated tests cover them), a built app, a container, Linux, a real provider, a second real device.
