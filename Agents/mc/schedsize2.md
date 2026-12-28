# Records of the L46 and L50 sizing (#3058)

All five: maintainer answers via AskUserQuestion, 2026-12-28, in one round, each the recommended option. Sizing: `Agents/stages/3058/SIZING-L46-L50.md`.

### MC-17490 — #3058 L46: schedules repeat every few hours and monthly; short months run on the last day, 2026-12-28

Kind: product ruling

- Ruling ("Both, on the last day"): a schedule can repeat every 1, 2, 3, 4, 6, 8 or 12 hours from a start time until midnight, and monthly on a chosen day. In a month without that day it runs on the month's last day.
- The question stated that older versions keep such a schedule but don't run it.
- Not chosen: skipping short months; later; never.

### MC-17491 — #3058 L50: a switch on each schedule for deleting files, files without an Undo copy included, 2026-12-28

Kind: product ruling

- Ruling ("Delete them too"): with the switch on, a schedule deletes files in the assistant's folders without asking. Files over 5 MB are deleted too, and the warning says that they can't be brought back. Off by default.
- Effect: builds the delete part of MC-17085; amends MC-17071 where it says that a schedule never deletes. Auto-approve alone still doesn't let a schedule delete.
- Not chosen: leaving large files and reporting them; later; never.

### MC-17492 — #3058 L50: schedules on a server start local programs that are ticked on their card, 2026-12-28

Kind: product ruling

- Ruling ("Build it, off by default"): the tick on the card is the permission for this schedule only. It works only where the server's owner has switched programs on. The question stated that the program has the server's rights and can read, change and delete the app's saved data and keys.
- Effect: extends MC-17054 to servers, as MC-17085 announced. Built after MC-17491.
- Not chosen: later; never.

### MC-17493 — #3058 L50: no extra switch for scripts in schedules, 2026-12-28

Kind: product ruling

- Question: the app's Lua scripts exist only in workspace chats, where schedules can't run, and only turn text into text; scripts on the computer can be run by a ticked program that is able to; script files can be written with Auto-approve or "Pause and ask me".
- Ruling ("Yes, no extra switch"): nothing extra is built. This settles "for scripts" in MC-17085.
- Not chosen: Lua scripts in schedules as a later step.

### MC-17494 — #3058 L47: schedules with tools may change the checklist, desktop first, then server, 2026-12-28

Kind: product ruling

- Ruling ("Desktop first, then server"): two updates. On a server the change appears in the chat the next time the app is opened. If the user changed the list in the meantime, the user's version stays and the report says so.
- Effect: settles the deferred part of MC-17411.
- Not chosen: desktop only for now; later; never.
