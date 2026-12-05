STATUS: GRILL COMPLETE, 10 ITEMS (G1..G10) + 2 notes on Q1..Q8; read from the three input files only, no source reads, no repository writes

# Grill list for #1386 (ranked by user impact). Each: question, recommended option, alternative, blocks.

## Notes on the plan's own Q1..Q8
- Q3 conflicts with R4. R4 says /compact and /skill (and the other new shortcuts) ARE reachable from trigger `command`/`v2Command` effects, with an ask for spend/destructive ones. Q3's recommendation (not reachable, falls through as today) overrides a ruling. Either re-ask the maintainer explicitly ("R4 named /compact and /skill, but a chat trigger has no Utility context: drop them from triggers?") or implement the ask-then-act alternative. As drafted it silently narrows R4.
- Q4 buries two behaviours in parentheses: "a second request while one waits is dropped" is silent loss of a trigger's /reroll; decide whether the user sees a notice. Q7 (no ask for /model, /preset) leaves /new and /chat from triggers unaddressed: a trigger can create chats or switch the user's screen with no ask (see G5).

## G1. One rule for how every new command fails (blocks S3, S4)
Plan says "notice, false" / "notice, pipe" / "notice, draft kept" per command, inconsistently. A new state-changing command is `writes: true`, so on failure the line is consumed and the typed text is gone, not re-sent.
Decide once: what the user sees for not found, ambiguous, refused (generation running, locked, no preset), no workspace, engine off, cancelled; where it shows (modal alert vs inline notice vs toast); whether the draft is kept; whether the rest of the line stops.
Recommend: a non-modal notice naming the reason and the fix, the draft is put back so nothing typed is lost, the line stops (false). Cancel at a confirm = same, silent. Alternative: modal alert for every failure, draft consumed (simpler, loses typed text on a typo).

## G2. Name matching for /chat /persona /preset /model (blocks S3)
Plan: exact case-insensitive, then unique prefix. Open: (a) what is matched for /model (display name, API id, both); (b) names with spaces work as a rest-of-line arg, but a name containing `=` is parsed as a named arg and one containing `|` splits the line, so such chats/presets cannot be addressed; (c) two items with the identical name; (d) ambiguity message: list candidates or just say "ambiguous".
Recommend: exact, then unique prefix, then unique substring; match display name first and id second for /model; ambiguous or duplicate = notice listing up to 5 candidates, nothing changes; names with `=`/`|` reachable only through autocomplete, whose accept inserts the escaped full name (the line parser still sees it correctly), plus a one-line known limitation for typing by hand. Alternative: exact-or-unique-prefix only (as drafted), no listing.

## G3. /new and /chat in the middle of a line (blocks S3)
`/new | /send hi`: the plan defers the selection switch to line end and keeps MC-126 (commands act on their own chat), so `/send hi` lands in the OLD chat while the user expects the new one. Same for `/chat other | /send x`. Also the composer draft belongs to the old chat, and /new on an already-empty chat.
Recommend: /new and /chat become the line's subject for the following segments (explicit, documented in help: "later commands act on the new chat"), switch screen at line end; /new on a chat that is still empty reuses it with a notice. Alternative: later commands keep acting on the origin chat (as drafted), and the help text says so.

## G4. Autocomplete Enter/tap/hide behaviour (blocks S2)
Plan settles Tab/Esc/arrows/IME. Still undecided and user-visible: (a) Enter on a partial token silently completes instead of sending, so a message starting with "/" that prefix-matches (e.g. typing `/re` as plain text) needs a second Enter; previously an unknown `/x` was sent as a message; (b) tap accepts a row, but does accepting a command with arguments (`/chat`) chain straight into the argument list or close; (c) when it hides: blur, caret leaving the first segment, send, zero matches, Back button, draft cleared by another action; (d) rows that cannot run now (`/speak` in a group, `/reroll` while generating, `/compact` with no preset, an unloaded module's triggers missing) are shown or hidden.
Recommend: Enter accepts only when the token is not already an exact name (as drafted); tap accepts and chains into the argument list when the command has required args; hide on blur (after tap handling), on Esc/Back, on no match, on caret leaving the segment; rows that would refuse stay visible but dimmed with a one-line reason (R1 filters by surface, not by state). Alternative: Tab/tap only, Enter never accepts (zero change to sending, a touch slower on desktop).

## G5. Trigger asks: repeat and spam control (blocks S3, S5)
Plan memoizes only DENIAL per top-level trigger run; approval is not remembered, and an every-message trigger containing `/memory rebuild` or a custom macro asks again on every send, in every chat. "Always allow" is out of scope. Also: the ask text, whether one custom-command ask covers the whole expansion (plan: yes) and whether two different spend commands in one trigger ask twice; trigger-run `/new` `/chat` create data or move the user's screen with no ask (Q7 covers only /model /preset).
Recommend: one ask per top-level trigger run per command, approval and denial both memoized for that run; the ask names the source (character or module name) and the exact resolved command line; a denied trigger stays denied for the rest of the current chat session (page lifetime) so it asks at most once per session; trigger-run /new and /chat count as `writes` and ask too (they move the user's view). Alternative: per-run memo only (as drafted) and accept one prompt per message, or refuse these commands from triggers.

## G6. Trigger ask when nobody is looking (blocks S3)
Triggers fire for a chat that may not be on screen (background/other chat, group turn, message arriving after the user left). The ask is a modal that blocks the trigger run until answered or Stop; a background chat's prompt appears over an unrelated screen, or waits forever while that chat's send is held.
Recommend: if the origin chat is not the on-screen chat or the app is not visible, auto-deny without prompting and leave one non-modal notice in that chat; a prompt on the on-screen chat has no timeout. Alternative: queue the ask until the user opens that chat.

## G7. Custom command expansion must start with `/` (blocks S5)
Plan requires `expansion` start with `/`. A user's likely first macro is a text shortcut (`/ooc` -> `(OOC: {{arg}})`) which this refuses; they would need `/send` and it posts the message directly rather than into the composer.
Recommend: allow expansions that do not start with `/`; they act like typing that text into the composer and sending (go through normal send). Alternative: keep slash-only and show the validation message "start with / (use /send to post text)".

## G8. Custom command editor UX and limits (blocks S5)
Plan lists limits (100 commands, 4 aliases, 2000 chars, description 120, lowercase `[a-z0-9_-]`) but not what the user sees: when validation fires, wording for clash with a built-in or another custom, whether a shadowed/unreadable record can be fixed or only deleted, ordering, test run, and whether typing `/Foo` matches `foo` (built-in `/Send` quirk is case-insensitive today).
Recommend: validate on blur with a per-field message and the limit shown as a counter; Save disabled while invalid; shadowed/unreadable rows show a badge with "delete or rename" only (never auto-edited); alphabetical order; no test button (autocomplete plus typing is the test); lookup case-insensitive. Alternative: add a "Run with sample arg" preview (more UI, a second execution path into settings).

## G9. Help and discovery on the Utility surface (blocks S4)
`/?` on Utility is out of scope, so a user typing `/?`, `/help`, `/skill` typos or an unknown `/x` there sends it to the model as a message and spends tokens, with no hint the surface has commands. Unknown-sends-as-message is kept on chat for upstream compatibility; Utility has no such compatibility need.
Recommend: Utility `/?` shows a short list of its 2 commands (plus enabled skill names), and other unknown `/x` lines are still sent (as the plan's T4.6) but autocomplete is the discovery path. Alternative: keep out of scope, discovery by autocomplete only.

## G10. /?, `/memory` and `/memory rebuild` wording and engine-off behaviour (blocks S1 help tail, S3)
Open: `/memory` when the active engine has no panel or memory is off; `/memory rebuild` when the engine is not ChroMemory, when no index exists, while a send is running, and cancel stop vs. continue-the-line (plan: cancel stops the line). Also `/?` generated tail: custom descriptions entered in one language show in every UI language; aliases shown or not; list length on a 360 dp phone.
Recommend: `/memory` with no panel = notice "no memory panel for this engine"; rebuild on non-ChroMemory or no index = notice, line continues with pipe (plan); rebuild while generating = refused with notice; help tail shows names and aliases with the one-line description, custom ones last, custom descriptions shown as typed (no translation). Alternative: hide /memory entries in autocomplete when the engine has no panel and ChroMemory is off.
