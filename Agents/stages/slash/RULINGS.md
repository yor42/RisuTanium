# #1386 maintainer rulings, 2026-12-05 (asked by the slash-plan session with AskUserQuestion)

R1 Surfaces: both composers, one shared registry. Each command declares its surface(s). Chat composer: the existing 20 commands plus chat shortcuts. Utility composer: /skill and /compact (and whatever else fits). Autocomplete shows only what the current composer can run.
R2 /memory: `/memory` opens the memory panel of the active memory engine; `/memory rebuild` discards the ChroMemory index after a confirm. No new engine "index now" work.
R3 Custom commands: a global settings list of name -> command line with {{arg}} slots, stored globally, fork-only (travels in store2/.rtb; left out of .bin with the named leave-out warning, MC-223/MC-774). Manual triggers also appear in autocomplete as /trigger <name>. Custom commands are NOT imported from cards or modules.
R4 Triggers: the new commands (/compact, /memory rebuild, custom macros, /skill, and the other new shortcuts) ARE reachable from trigger `command`/`v2Command` effects, but token-spending or destructive ones ask the user first. The existing 20 commands stay unchanged for upstream compatibility.
R5 Additional shortcuts wanted: /reroll and /continue; /new and /chat <name>; /persona <name> and /preset <name>; /model <name>.
R6 /skill <name> (Utility composer): pins the skill for the next run so the model reads it first (forced read_skill); autocomplete lists only the workspace's enabled skills; only enabled skills are accepted.
R7 #1376 folds into the registry stage: /setinput replaces the composer draft; /sendas name=X posts as that speaker; group /speak reads the last reply. That stage closes #1376.
R8 Name clash: built-ins (names and aliases) win; the custom-command editor refuses a built-in name or alias, so existing upstream command strings never change meaning.

Earlier relevant decisions: MC-639 (composer commands and manual triggers wait for module load; failure shows moduleLoadFailed), MC-126 (commands act on their own chat; cancel stops a pipe at its next command), MC-106 (||| survives the command line), MC-175 (two-way .bin round trip; upstream content keeps working), MC-774 (.bin translates to upstream shape where an equivalent exists, else fork-only data stays in store2/.rtb), MC-058 (translator writes all 7 non-English locales; localeParity), MC-350 (storage-format change ships a forward migration; unreadable data kept).
Lane A note: a separate session (#1383 Lore Plus) runs in parallel and does not touch commands. Up to 10 sessions run; en.ts and locale files may be touched by siblings.

## Grilling answers, 2026-12-05 (second round; designer questions Q1..Q8 and grill items G1..G10)
R9 (Q1) No REQ_* version token for slashCommands.
R10 (Q2) Settings-only .rtb excludes custom commands; full .rtb carries them.
R11 (Q3, narrows R4) /compact and /skill exist only in the Utility composer; a chat trigger calling them gets unknown (false) as today. All chat shortcuts stay trigger-reachable with the ask.
R12 (G5/G6) Trigger asks: the ask names the character/module and the exact resolved line; yes and no are remembered per trigger for that top-level run; a no is remembered for the app session (page lifetime). If the origin chat is not on screen or the app is hidden: auto-deny without prompting plus one non-modal notice in that chat. Trigger-run /new and /chat ask too.
R13 (G1) Failure of a new command (not found, ambiguous, refused, engine off, cancelled): non-modal notice naming reason and fix; the typed line goes back into the composer draft; the rest of the line stops (false). Cancel at a confirm: same, silent.
R14 (G3) /new and /chat become the subject for the rest of the line; the screen switches at line end; help says so. /new on a still-empty chat reuses it with a notice.
R15 (G4) Autocomplete: Enter accepts only when the typed token is not yet a full name, otherwise sends; tap accepts and opens the argument list when the command needs an argument; commands that cannot run now stay listed, dimmed, with a one-line reason. Hide on blur (after tap), Esc/Back, no match, caret leaving the segment.
R16 (G7) A custom expansion not starting with / is sent as if typed into the composer (normal send); one starting with / runs as a command line.
R17 (Q4) Trigger-run /reroll and /continue (after the ask) run once when that chat's current send ends; a second request while one waits is dropped with a notice.
R18 (Q5) The pinned skill's text is added to that run's instructions with a "skill read" notice; no stored step, no Utility conversation format change.
R19 (Q6) Quoted named values (name="Bob Smith") for /sendas name= and the new commands only; the 20 upstream commands parse exactly as before.
R20 (defaults accepted) Name matching exact > unique prefix > unique substring, display name then id for /model, ambiguous/duplicate lists up to 5 candidates and changes nothing; names with = or | reachable via autocomplete insertion (known limitation by hand); no ask for trigger /model and /preset (Q7); custom editor validates on blur with per-field messages and counters, Save disabled while invalid, shadowed/unreadable rows get a badge with delete or rename only, alphabetical, no test button, lookup case-insensitive (G8); Utility /? lists its commands and enabled skill names, other unknown /x still sent (G9); /memory with no panel -> notice; rebuild on non-ChroMemory or no index -> notice and the line continues with pipe; rebuild while generating -> refused with notice; help tail shows names, aliases and one-line descriptions, customs last, custom descriptions as typed (G10); group /speak: arg given -> speak it in the voice of the member who said the last reply; empty -> speak the last reply's text; no member -> no-op (Q8).
Location survey (O1..O3): %TEMP%\risu-b715\slash\locate-result.md (O1 per-chat model switch caller not pinned: S3 coder locates; O2 ShellSidebar.svelte newChat + ChatList/SideChatList createNewChat+changeChatTo; O3 Settings.svelte index-driven pages).

## Third round, 2026-12-05 (designer v2 questions N1..N5; all recommended options chosen)
R21 (N1) A line that fails after /new or /chat succeeded does not switch the screen; the typed line goes back into the origin chat's draft, which stays on screen; the notice names the chat that was created or picked.
R22 (N2) A plain-text custom expansion in a multi-segment line or from a trigger behaves as a one-segment /multisend (posts the text, replies when the chat is free); trigger-run asks first.
R23 (N3) Off-screen auto-deny is told by one immediate deduplicated toast naming the character and chat.
R24 (N4) A dimmed autocomplete row can be accepted (inserts the text); running it then fails per R13 with the same reason.
R25 (N5) An off-screen auto-deny is not remembered as a no; the next on-screen run asks.

## Fourth round, 2026-12-05 (senior-advisor challenge questions Q-A, Q-B, Q-C and PB4; recommended options chosen)
R26 (Q-A, amends R12) A trigger-ask yes covers only the command (resolved line) the prompt named; a no silences the whole source (that character or module) for the app session, and the first no in a run denies the rest of that run.
R27 (Q-B, amends R20/Q7) Trigger-run /model, /preset and /persona ask first, like /new and /chat; typed use never asks.
R28 (Q-C, amends R13) When earlier segments already ran, the draft gets back only the line from the failed segment on; the notice says what already ran.
R29 (PB4) New built-ins and custom commands match only when the segment starts with /, in composer and trigger lines; the 20 upstream commands stay slash-optional as upstream.

## Fifth round, 2026-12-05 (plan v3 questions NQ1, NQ2; recommended options chosen)
R30 (NQ1) An unreadable custom-command record (v > 1) may be renamed: name only, every other byte kept.
R31 (NQ2, refines R26) A trigger-ask yes for /new covers one creation; a repeated /new in the same run asks again. (Plan v3 defaults to literal R26 if unanswered; R31 replaces that default and is carried as a numbered amendment into the S3b implementation checklist.)

## Provenance note (session record)
Every answer in all five rounds was the option the session marked as recommended, except R4, where the maintainer chose "Triggers too, with an ask" over the recommended "User-typed only". R5 was a multi-select of four offered command pairs; all four were chosen. The LTM-run and compaction shortcut request reached this session as a lane A message relaying the maintainer's addition on 2026-12-05.
