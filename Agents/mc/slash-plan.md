# MC entries, #1386 slash command engine plan, 2026-12-05 (block 8060..8069)

Source for all entries: the #1386 slash-plan session's AskUserQuestion answers of 2026-12-05, recorded as R1..R31 in `Agents/stages/slash/RULINGS.md` (its provenance note records which answers were the recommended option and the lane A relay). Every answer below was the option the session recommended unless an entry says otherwise. The plan they settle is `Agents/stages/slash/PLAN.md`.

### MC-8060 — #1386: one shared command registry for the chat and Utility composers; built-ins win; new names need the slash, 2026-12-05

Commands work in both the chat composers and the Utility composer through one registry; each command declares its surfaces, and autocomplete shows only what the current composer can run (R1). A custom command may not take a built-in name or alias; the editor refuses it, so upstream command strings never change meaning (R8). New built-ins and custom commands match only when the segment starts with `/`, in composer and trigger lines; the 20 upstream commands stay slash-optional as upstream (R29). Quoted named values (`name="Bob Smith"`) are read by `/sendas name=` and the new commands only; the 20 upstream commands parse exactly as before (R19). Confidence: high (maintainer answers).

### MC-8061 — #1386: the shortcut set: /memory, /memory rebuild, /reroll, /continue, /new, /chat, /persona, /preset, /model; Utility /compact and /skill, 2026-12-05

`/memory` opens the active memory engine's panel; `/memory rebuild` discards the ChroMemory index after a confirm; no new "index now" engine work (R2). Lane A relayed the maintainer's addition of LTM-run and compaction shortcuts; the session found that ChroMemory has no standalone run (it runs inside each send) and that compaction exists only in the Utility screen, and asked. The maintainer also chose `/reroll`, `/continue`, `/new`, `/chat <name>`, `/persona <name>`, `/preset <name>` and `/model <name>` (R5; multi-select, all four offered pairs chosen). `/compact` and `/skill` exist only in the Utility composer; a chat trigger calling them gets unknown (`false`) as today (R11, narrowing MC-8064's reach). `/skill <name>` pins an enabled skill of the workspace for the next run; only enabled skills are listed and accepted (R6); the app reads it and adds its text to that run's instructions with a "skill read" notice, with no stored step and no change to the saved Utility conversation format (R18). Confidence: high (maintainer answers).

### MC-8062 — #1386: custom commands are a global, fork-only settings list with no version token; .bin leaves them out with the named warning, 2026-12-05

Custom commands are a global settings list of name to command line with `{{arg}}` slots, travel in store2 and full `.rtb`, are left out of `.bin` with the named leave-out warning (MC-223, MC-774), and are never imported from cards or modules; manual triggers also appear in autocomplete as `/trigger <name>` (R3). No `REQ_*` version token (R9); the question as asked stated that older fork builds keep unknown settings keys, so a token would only force them read-only. A settings-only `.rtb` excludes them (R10). A record from a newer build (unknown version) is shown as unreadable and may be renamed (name only, every other byte kept) or deleted (R30). Confidence: high (maintainer answers).

### MC-8063 — #1386: custom expansions may be plain text, which sends like typed text or like /multisend inside a line, 2026-12-05

An expansion not starting with `/` is sent as if typed into the composer; one starting with `/` runs as a command line (R16). In a multi-segment line or from a trigger, a plain-text expansion behaves as a one-segment `/multisend` (posts the text, replies when the chat is free); trigger-run asks first (R22). Confidence: high (maintainer answers).

### MC-8064 — #1386: trigger-run new commands ask first; the 20 upstream commands stay unchanged, 2026-12-05

The new commands are reachable from trigger `command`/`v2Command` effects, but token-spending or destructive ones ask the user first; the existing 20 stay unchanged for upstream compatibility (R4). The maintainer chose "Triggers too, with an ask" over the session's recommendation of user-typed only. Trigger-run `/new`, `/chat` (R12), `/model`, `/preset` and `/persona` (R27, replacing the earlier accepted no-ask default for `/model` and `/preset`) ask too; typed use never asks, except the `/memory rebuild` confirm. The ask names the character or module and the exact resolved command. A yes covers only that command (R26); a yes for `/new` covers one creation, and a repeat in the same run asks again (R31). A no silences that whole character or module for the app session, and the first no in a run denies the rest of that run (R26, amending R12's per-trigger memo). Trigger-run `/reroll` and `/continue` run once when that chat's current send ends; a second request while one waits is dropped with a notice (R17). Confidence: high (maintainer answers).

### MC-8065 — #1386: a trigger ask for a chat that is not on screen is auto-denied with one toast, and not remembered, 2026-12-05

If the chat the trigger run started from is not on screen, or the app is hidden, the ask is auto-denied without a prompt (R12). The user gets one immediate deduplicated toast naming the character and chat (R23). An auto-deny is not remembered as a no; the next on-screen run asks (R25). Confidence: high (maintainer answers).

### MC-8066 — #1386: a failed new command shows a notice, puts the unrun part of the line back and stops the line, 2026-12-05

When a new command fails (not found, ambiguous, refused, engine off, cancelled), a non-modal notice names the reason and the fix, the typed text goes back into the composer draft, and the rest of the line stops; cancel at a confirm does the same silently (R13). When earlier segments already ran, only the line from the failed segment on goes back, and the notice says what already ran (R28). A line that fails after `/new` or `/chat` succeeded does not switch the screen; the notice names the chat that was created or picked (R21). Confidence: high (maintainer answers).

### MC-8067 — #1386: /new and /chat become the subject for the rest of the line, 2026-12-05

In `/new | /send hi` or `/chat Other | /send x`, the later commands act on the new or switched chat, and the screen switches at line end; help says so. `/new` on a still-empty chat reuses it with a notice (R14). Confidence: high (maintainer answer).

### MC-8068 — #1386: autocomplete: Enter completes a partial name, tap opens the argument list, unavailable commands stay listed dimmed, 2026-12-05

Enter accepts only while the typed token is not yet a full name, otherwise it sends; tap accepts and opens the argument list when the command needs one; commands that cannot run now stay listed, dimmed, with a one-line reason; the list hides on blur (after a tap), Esc or Back, no match, or the caret leaving the segment (R15). A dimmed row can be accepted; running it then fails per MC-8066 with the same reason (R24). Confidence: high (maintainer answers).

### MC-8069 — #1386: #1376 folds into the registry stage, and the smaller defaults are accepted, 2026-12-05

The registry stage closes #1376: `/setinput` replaces the composer draft, `/sendas name=X` posts as that speaker, and group `/speak` speaks a given argument in the voice of the member who said the last reply, or speaks the last reply's text, or does nothing with no member (R7, R20). The maintainer accepted these defaults in one answer (R20): name matching exact, then unique prefix, then unique substring (display name, then id for `/model`), with an ambiguous or duplicate match listing up to 5 candidates and changing nothing; names containing `=` or `|` reachable through autocomplete only (a known limitation by hand); the custom-command editor validates on blur with per-field messages and counters, disables Save while invalid, badges shadowed or unreadable rows, sorts alphabetically, has no test button and matches case-insensitively; Utility `/?` lists its commands and enabled skill names while other unknown `/x` lines are still sent; `/memory` with no panel shows a notice; rebuild on a non-ChroMemory engine or with no index shows a notice and the line continues; rebuild while generating is refused with a notice; the help tail shows names, aliases and one-line descriptions, custom ones last, custom descriptions as typed. Confidence: high (maintainer answers).
