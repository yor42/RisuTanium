### MC-16000 — #2847, 2026-12-24: no idle Lua release while the open chat uses Lua triggers (supersedes MC-10691, amends MC-10693)

Kind: product ruling

- Tag: decision (maintainer, AskUserQuestion in the #2847 ticket session; answer "Skip while chat open (Recommended)"). Date: 2026-12-24. Sweep ref: none.
- The option read: "No release while the open chat has Lua triggers: globals persist like upstream for as long as you stay in it. The 5-minute release still runs after you leave that chat or switch to one without Lua. Note: backgrounding the app with the chat open keeps the memory held."
- Decided: the idle timer still fires 5 minutes after the last Lua call ends (MC-10693's interval). When it fires while the selected chat uses Lua triggers (its character's own triggers, every member's for a group, or the selected chat's modules), it holds and fires again 5 minutes later. The first tick that finds no Lua chat after a hold waits one more interval, so the release lands 5 to 10 minutes after leaving such a chat; without an earlier hold it lands 5 minutes after the last Lua call, as before. The release itself is unchanged and all-or-nothing: while any Lua chat is open, engines built in earlier chats are held too. The measurement build's meter still releases on request, whichever chat is open.
- Reason: upstream keeps Lua engines and their globals until the app closes, and the real user base is card-heavy (MC-15970, MC-15971); a card keeping state in Lua globals lost it silently after 5 minutes between messages.
- Consequences: backgrounding the app with a Lua chat open keeps the Lua memory (accepted). The Note 9 memory return of MC-10695 now happens after leaving the chat.
- Supersedes: `MC-10691`. Amends: `MC-10693` (interval kept; timing after leaving is 5 to 10 minutes).
- Related: #2847, #2843, `MC-10695`, `MC-15965`, `MC-7895`.

### MC-16001 — #2847, 2026-12-24: a failed Lua-chat check releases

Kind: scope cut

- Tag: decision (orchestrator, derived default to bound this ticket; the designer's OQ-1). Date: 2026-12-24. Sweep ref: none.
- Decided: if reading the selected chat's triggers throws when the idle timer fires, the tick counts as no Lua chat and the release proceeds as before MC-16000, so the timer chain never stops and memory is never held until restart.
- Deferred part and follow-up: none; a different error behaviour would be a new maintainer ruling. As a scope cut this binds only #2847.
- Related: `MC-16000`.
