### MC-16070 — #2845, 2026-12-24: one trigger-Lua call may block the main thread for at most 10 s (amends MC-10440)

Kind: product ruling

- Tag: decision (maintainer, AskUserQuestion in the #2845 ticket session; answer "10 s (Recommended)"; other options 15 s, 30 s and "Keep 5 s"). Date: 2026-12-24. Sweep ref: none.
- Decided: the limit rises from 5 s to 10 s of continuous main-thread time. Everything else of MC-10440, MC-10442 and MC-10448 stands: always on, no setting, waiting on an await never counts.
- Basis given with the question: the Note 9 numbers of MC-16072; the heaviest real card measured earlier needed about 0.2 s (MC-10440).
- Amends: `MC-10440` (value only).
- Related: #2845, #2843, `MC-10442`, `MC-10448`, `MC-15963`, `MC-15970`.

### MC-16071 — #2845, 2026-12-24: a stopped script comes back by a button on the notice or by a timed retry (supersedes the duration of MC-10731, amends MC-10732 and MC-10733)

Kind: product ruling

- Tag: decision (maintainer, AskUserQuestion in the #2845 ticket session; answer "Both (Recommended)"; other options "Button only" and "Timed retry only"). Date: 2026-12-24. Sweep ref: none.
- The option read: "The notice gets a 'Run again' button that allows the script at its next use. If you miss it, the script is tried again by itself after 5 minutes. The wait doubles after each repeated stop (5, 10, 20, 40, then at most 60 minutes), so a stuck script freezes the screen less and less often."
- Decided: as read. Until the button is pressed or the wait ends, the exact script text is still skipped in every mode and chat (MC-10731, MC-10733), and an edited text or an app restart still brings it back at once.
- Reason: upstream has no cap, so a script stopped once (one slow first run, one large input) must not stay off until a restart; the skip in between keeps a stuck script from freezing every pass (MC-10730).
- Supersedes: the "until its text changes or the app restarts" duration of `MC-10731`. Amends: `MC-10732` (new strings and an action on the notice; still one notice per stop), `MC-10733` (same duration change), `MC-10445` (two scripts of one character can now show two notices with the same text at once, because each has its own button).
- Related: #2845, `MC-10441`, `MC-10444`, `MC-16070`.

### MC-16072 — #2845, 2026-12-24: the count hook's cost on a Note 9 (answers MC-10443 with synthetic loops)

Kind: scope cut

- Tag: session finding (measured on Note 9 phone 1, SM-N960N, Android 10, WebView 156.0.8078.47, Wi-Fi off). Date: 2026-12-24. Sweep ref: none.
- Method: the real `luaTimeCap.ts` and wasmoon, bundled and injected over CDP into the installed app's WebView; hook on and off interleaved, 7 repetitions of about 0.3 s (calls into the app about 0.15 to 0.25 s), two passes, medians. Synthetic loops, not a real card.
- Finding: tight number loop 2.16x and 2.11x; table and sort 1.07x and 1.06x; string work 1.06x and 1.07x; calls into the app 1.02x and 1.03x. A hook every 10,000 instructions instead of 1,000 costs about the same (2.04x and 2.03x on the tight loop), so the interval is not the lever. A runaway loop stopped at 5002 ms and 5001 ms.
- Finding: without the hook the same work ran 1.8 to 2.5 times slower than in headless Chrome on the maintainer's PC (tight, table and string loops).
- Finding: a page script that blocked for 30 s produced no "not responding" dialog and no `am_anr` event, with swipes (one run) or one Back press (one run). The app left the screen about 3 s after the Back press and its process ended; why it ended was not investigated.
- Deferred part and follow-up: a real heavy card with the hook on and off was not measured; none filed, since the four loops bound the cost.
- Related: `MC-10443`, `MC-16070`.

### MC-16073 — #2845, 2026-12-24: derived defaults of the way back (stop count, kept engines, notice time, record bound)

Kind: scope cut

- Tag: decision (orchestrator, derived defaults from the designer's plan; the ambiguity check and Gate 1 found no maintainer question in them). Date: 2026-12-24. Sweep ref: none.
- Decided: (1) the stop count of a script text lasts for the app run, unless its record is dropped under (4); neither a successful call nor "Run again" resets it, because a script with one looping handler can succeed in its others. (2) An engine of the same text in another mode that was not itself stopped keeps its globals and is reused after the wait; an engine whose own cap tripped is never reused. (3) The notice stays 20 s and names the wait. (4) When a new stop is recorded and there are more than 20 records, the oldest ended ones are dropped until 20 are left; a script whose record was dropped gets the 5 minute wait again at its next stop. A record still waiting is never dropped.
- Accepted limits: a call that arrived while the script was off is skipped, even if the script is allowed again before that call's turn under its mode; a call that arrived before the stop runs only if the script is no longer off at its turn, and is skipped otherwise. While a script is off, each already open engine of its text can still freeze once, without a notice, through a continuation it scheduled earlier. With three notices on screen a stop notice can push out another action's Undo, and the other way round.
- Deferred part and follow-up: none; a different default would be a new maintainer ruling. As a scope cut this binds only #2845.
- Related: `MC-16071`, `MC-16000`, `MC-10448`, `MC-10733`.
