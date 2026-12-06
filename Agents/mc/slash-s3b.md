# MC entries, #1402 slash stage S3b, 2026-12-06 (block 8370..8379)

Source: the #1402 S3b ticket session's AskUserQuestion answers of 2026-12-06, asked at stage start on the A4 survey's findings (`Agents/stages/slash/A4-survey.md`). Every answer was the option the session recommended.

### MC-8370 — #1402: the plugin API v3 chat-index contract stays unchanged; a follow-up issue records the risk, 2026-12-06

Plugins (API v3) read and write chats by numeric index (`getCurrentChatIndex`, `setChatToIndex`, `setChatOfArchivedCharacter`, listener arguments). After `/new` adds a chat at the top of the list, a plugin that writes at an index it read earlier replaces a different chat. S3b leaves this upstream contract as it is: plugins already have to hold their index across a chat the user creates by hand. The risk is recorded as follow-up issue #1434, not fixed in S3b. Chosen over warning on an id mismatch (log only) and over refusing the write on a mismatch (could break upstream plugins, MC-175). Confidence: high (maintainer answer).

### MC-8371 — #1402: S3b fixes the five A4 chat-index sites by holding the chat object, 2026-12-06

The five sites the A4 survey found holding a numeric chat index across a dialog, file picker or send (duplicate chat in `SideChatList.svelte`, `exportChat`, `importLoreBook`, the dev-tool autopilot `runAutopilot`, `addGroupChar`) are fixed in S3b by holding the chat object (or the chat's origin) instead of the number, each with its own test. Chosen over leaving the autopilot as a leftover and over a separate ticket that would ship `/new` and `/chat` with the hazard. Confidence: high (maintainer answer).

### MC-8372 — #1402: /chat to a chat still in cold storage fails with a toast, 2026-12-06

When `/chat <name>` matches a chat that is still in cold storage (not loaded), the command fails (MC-8066 failure rule: the line stops, the draft goes back) with a toast telling the user to open that chat from the chat list. Commands never write to a chat that is still loading (CHORE-07 7b). Chosen over allowing `/chat` to a cold chat only as the line's last command so that the switch at line end loads it. Confidence: high (maintainer answer, the session's recommended option).

### MC-8373 — #1402: a nested line's /new or /chat does not switch the screen; a notice names the chat, 2026-12-06

A `/new` or `/chat` in a line that another line started (for example the line of a `/trigger` run started from a typed line) still creates or picks the chat, and the later commands of that nested line act on it, but the shown chat does not switch: a notice names the created or picked chat. This keeps I8 (the shown chat never moves mid-line). Chosen over carrying the switch up to the outermost line's end, which needs extra shared state. Confidence: high (maintainer answer, the session's recommended option).

### MC-8374 — #1402: a trigger run switches the screen once, after the whole run succeeds, 2026-12-06

A trigger run whose effects run `/new` or `/chat` keeps the last created or picked chat as its switch target and switches the screen once, after the whole run (all its effect lines) finishes successfully, not at the end of each effect line. Every effect line therefore still sees the run's origin chat on screen, so a later `/new` in the same run asks again (R31) and other asking commands are not auto-denied because of the run's own switch. A typed line keeps switching at its own end (R14). The switch happens only when no other command line is open on the page (MC-8373). Chosen over switching after each effect line and amending R31 (Gate 1 round 1 finding F1). Confidence: high (maintainer answer, the session's recommended option).

### MC-8375 — #1402: a follow-up stays tied to the chat it was asked for; dropped with a notice when that chat is not shown, 2026-12-06

A `/reroll` or `/continue` follow-up is queued for the chat that was the line's subject at that command, not for the chat the line ends on. In `/reroll | /new` the reroll belongs to the original chat; after the switch that chat is no longer shown, so the follow-up is dropped with a notice (the existing rule for a follow-up whose chat is not selected). It never rerolls or continues the new chat. Recorded as a known limitation. Chosen over running the follow-up in the background on the chat that is not shown, which needs a new generation path (Gate 1 round 1 finding F2). Confidence: high (maintainer answer, the session's recommended option).
