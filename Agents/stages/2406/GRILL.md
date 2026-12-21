[GRILL] hybridmem, 2026-12-21. Read-only; inputs: SIZING.md, PLAN.md, mc/hybridmem.md; spot check: conversationModel.ts turnBudget/boundAssistantTurn (user-set `turnBytesLimit`, line ~319-409).

Ranked by impact. Q = question; Rec = recommended.

1. Bind changes the chat's model/preset, and the confirm does not say so (blocks S2).
   Q: Binding sets `utilitySelection.presetId` to the assistant's preset and changes `schedulePresetId` (plan S2 orchestration). What does the user see/agree to?
   (a) Confirm names it: "This chat will use the assistant's preset from now on." Rec: a silent model switch in an existing chat is user-visible and not covered by MC-14490, which only talks about memory.
   (b) Bind keeps the chat's current preset; only memory/persona change (may be impossible for Hybrid persona).
   (c) Not in this ticket, build later: bind only allowed when presets already match.
   Q3's confirm line should be merged into this one text.

2. Bind confirm claims memory use even when the assistant's memory is off (blocks S2).
   Q: The confirm says earlier messages "can then be used in its memory". If that assistant has `memory` off (or the legacy answer is "exclude"), nothing is used.
   (a) Pick copy variant by live state (memory on / off / legacy excluded). Rec: the confirm is the only consent step and must not overstate.
   (b) One neutral line ("will count toward its memory if memory is on").
   (c) Refuse bind when memory is off.

3. Quick Chat versus "chats without an assistant" (R5; blocks S2 copy only).
   Q: Casual memory on, user opens Quick Chat: it is bound to the default assistant, so it neither reads nor feeds the casual pool. The plan proposes recording this as a scope cut.
   (a) Not in this ticket, build later (follow-up issue; casual help text says Quick Chat is not included). Rec: matches the plan and keeps S2 small.
   (b) Quick Chat becomes unbound when casual is on (changes MC-13232 item 2 default-assistant behaviour; needs its own ruling).
   (c) Never: Quick Chat is always assistant-bound, and say so.
   Whichever is chosen, the casual help text must state it, or the user will expect Quick Chats to be recalled.

4. Reply text can be cut to make room for the used-memory list (blocks S3; Plan "Turn budget").
   Q: `turnBytesLimit` is a user setting; with a low limit the `usedMemory` member (~100 B x up to 32) shortens the stored reply. The plan calls this the reminder-card precedent, but it is not a maintainer ruling and it trades reply text for a footer.
   (a) Cap the stored list so it never takes more than a small share (e.g. keep the first N items) and cut text only below that. Rec: the footer is advisory, the reply is the user's data.
   (b) Keep plan: reply is cut first.
   (c) Drop the member when it does not fit (plan rejected this; MC-14495 only says the list survives reopening, not under every limit).

5. Workspace switch wording versus what a casual chat gets (blocks S1 copy).
   Q: "Use my personal memory here" says notes and chats outside workspaces, but an unassigned chat in W only gets other unassigned personal chats (no notes), and only if casual memory is on; the switch is per workspace, not per assistant, so it applies to every assistant and to casual. The same switch row does nothing visible when casual is off and no assistant has memory.
   (a) Help text states both ("your notes and chats outside workspaces, for chats with an assistant; unassigned chats get your other unassigned chats"). Rec: honest, no new setting.
   (b) Show the row only when it can matter (some assistant memory on or casual on).
   (c) Per-owner switches (Not in this ticket, build later; contradicts MC-14492 as ruled, so Never unless asked).

6. Chats-out confirm (Q4): disagree with the recommendation, mildly (blocks S1 copy).
   Chats-out can expose file-derived project text to personal recall (R1, marks only partly reliable), and turning it on makes the user's existing history in W recallable at once. The risk is privacy, not reversibility: turning it off does not unsay a reply that already used the text, and that reply keeps the "Used memory" row.
   (a) Help text only (plan). 
   (b) Confirm on turn-on that names "details from its files". Rec: one tap, and MC-13364 sets the pattern of confirming where consequences are not visible. The maintainer's own ruling text (MC-14493) calls out "project details from files".

7. Used-memory rows after a bind, workspace delete or switch-off (blocks S3).
   Q: An earlier reply's footer lists a casual item; after the chat is bound, the item's owner (casual) differs from the chat's. "Forget this" would write a casual suppression for a chat that is now an assistant's source, and the row's status is judged under the old owner. Similar for items from a workspace whose chats-out was switched off.
   (a) Rows show "No longer in memory" and "Forget this" is hidden when the item is not a source for the member's owner and place now. Rec: no write that has no effect.
   (b) Forget still writes (plan).
   (c) After a bind, rewrite the member's owner (touches stored turns; Not in this ticket).

8. Excerpt in each used-memory row (Q5): disagree (blocks S3 layout).
   MC-14494 fixes the row content: origin and matched words, no scores. An excerpt of a workspace chat's text in a personal chat's footer adds a visible exposure path (file-derived text on screen elsewhere). Rec (b): origin and matched words only; "excerpt" goes to Not in this ticket, build later (separate from Never).

9. Casual switch dismissal and what the switch shows when the legacy question is unanswered (blocks S2).
   Q: Dismissing the legacy question leaves the casual switch off (plan: "writes nothing"). Is there a notice, or does the button just not toggle? Rec: stays off and shows no error, like `enableAssistantMemory`, but this should be written down; and if the answer is "exclude", casual recall is empty even when on: show a one-line status ("Past chats are excluded by your older-chats setting"), else the user sees on-but-nothing. Options: (a) status line, (b) silent.

10. Bind refusal for unreadable/foreign-owner states: user text (blocks S2 only the UI).
   Q: Picker options are "enabled" only when saved, unbound, locked and writable; otherwise they stay disabled with no explanation. A user who cannot bind (live run, cannot save, tombstoned) sees dead options.
   (a) Disabled with a one-line reason below the picker. Rec: Android has no hover; plan lists refusal texts but not where they are shown for the disabled state.
   (b) Enabled, refuse on tap with the refusal text.

Disagreements with Q1-Q5 summary: Q4 (see 6) and Q5 (see 8). Q1(a), Q2(a), Q3(a) agreed; Q3(a) text merges into item 1.

Also noted, no question needed: workspace-deleted places never act as sources (plan inv. 5) and unknown owner kinds recall nothing; both are fail-closed.
