# Changing characters unattended, the approval log, plugin models on the server (#2461, #2458, #2715): rulings (ticket session schedsize, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28, two rounds, during the sizing (`Agents/stages/2461/SIZING.md`). MC block 17390 to 17399; 17396 to 17399 are unused. Quoted text is from the option the maintainer picked.

### MC-17390 — #2461: a schedule applies its changes right away, also to a character that isn't open, 2026-12-28

Kind: product ruling

- Question: it said that this is a switch on each schedule, off by default; that the schedule's tools must be on and the assistant must be allowed to read app data and to always read that character; that chat messages can't be changed; and that Android is left out, because schedules have no tools there.
- Ruling: "Apply right away (Recommended)": "The change is made when the reply is finished, also for a character that isn't open. If you edited the same part meanwhile, it isn't overwritten and stays a card. Every reply lists what changed."
- Fills in MC-15073. MC-13890 Q17 and MC-13892 Q5 stand until the switch ships, and afterwards for schedules without it.
- Rejected: "Only suggest" (cards that wait for a press); "Not wanted".

### MC-17391 — #2461: the switch covers everything that suggestion cards can change, 2026-12-28

Kind: product ruling

- Question: it said that the one warning names hidden instructions in a web page or file that could make the schedule change or delete these unseen, and that the build adds an Undo for personas and settings, which have none today.
- Ruling: "Everything cards can (Recommended)": "The same as "Auto-approve everything" in a chat: texts, lorebooks, scripts, new characters, moving a character to the trash, personas, modules, presets and settings."
- Rejected: "Everything except deleting"; "Texts and lorebooks only".
- Related: MC-17073.

### MC-17392 — #2461 on the server: changes are made on the next visit, 2026-12-28

Kind: product ruling

- Question: the server's hidden browser may not save characters or settings, so a schedule there can only prepare changes. A page makes them as it fetches the reply. A part edited in the meantime, or a character that was changed and should be deleted, stays a card.
- Ruling: "Yes, on the next visit (Recommended)": "Built after the desktop part. For you it looks as if the changes had been made overnight, but a backup or another program reading the server's data before your visit doesn't have them."
- Rejected: "Desktop only for now, build later"; "Desktop only, not wanted on the server".

### MC-17393 — #2458: only Deny and timeouts are added to the approval log, 2026-12-28

Kind: product ruling

- Ruling: "Only log Deny and timeouts (Recommended)": "About 40 to 80 lines, added to the next PR that changes these files. No tidying and no browser names. After that #2458 is done."
- Effect: the run list is not pruned, and the log doesn't say which browser answered. Both are not wanted, not postponed.
- Rejected: "Drop all of it"; "Also log which browser answered".
- Related: MC-7194.

### MC-17394 — #2715: a plugin is allowed once for the server, for all schedules there, 2026-12-28

Kind: product ruling

- Ruling: "Allow per plugin (Recommended)": "You allow a plugin once for the server, with one warning; it then has the permissions you gave it in your browser, for all schedules there. After a plugin update you confirm again. Such replies have no tools. Doesn't work for plugins that keep their key in the browser's storage; one that renews its login may have to log in again."
- Effect: ends the deferral of MC-14956 when it ships. It also makes plugins that edit requests work for scheduled replies on the server; the question named that they have no effect there today.
- Rejected: "Not in this round, build later"; "Not wanted".
- Related: MC-14640, MC-14641.

### MC-17395 — Order: plugin models with the log fix, then characters on the desktop, then on the server, 2026-12-28

Kind: product ruling

- Ruling: "Plugin models first (Recommended)": "#2715 with the small #2458 log fix (about 400 to 700 lines), then #2461 for the desktop app, then #2461 for the server if you want it."
- The question said that they come one at a time after part 1 of #3058, and that lane A places them among push notices (#2459) and parts 2 and 3 of #3058.
- Rejected: "Characters first".
