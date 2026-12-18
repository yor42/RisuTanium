STATUS: COMPLETE (read-only; source reading only, nothing executed)

# GRILL: #2268 B1c plan, product / error-behaviour questions (8)

Read: PLAN.md, SIZING.md, MC-13360..13363, MC-13260..13269, MC-13231..13234, 2257 PLAN sections 2-5, charter sections 3 and 5, ui-copy skill. Recommended option first in each.

## Q1. What the two delete actions remove, and which ask first
Plan: B1c-2 item 4, AS-8, section 5.
Ambiguity: the plan shows a confirm for one note (`confirm`) and an arm-delay `danger` confirm for Delete all. Delete all keeps notes this build cannot read and also keeps the "Left out of memory" list (inferred from B1a I2, which the plan itself flags as unconfirmed, O2). The user pressing "Delete all notes" is not told that the left-out list survives, and has no in-app way to remove the kept newer-build notes except deleting the assistant.
Options:
1. RECOMMENDED: keep the plan (confirm per note; danger confirm for all). Delete all removes readable notes only. The kept-newer-notes line stays. Add no mention of the left-out list (it is not notes). Reason: matches MC-350/MC-13265 (unreadable kept), MC-13267 (removed only with the assistant), MC-13362 (list has undo only), and the history-delete precedent (`ConversationHistory` uses a confirm).
2. Single note deletes at once with no confirm (routine action, ui-copy risk proportionality). Cost: permanent, no undo.
3. Delete all also clears the left-out list. Cost: silently drops the user's forget intents.
MC checked: 13265, 13267, 13362, 350.

## Q2. What the notes manager does while the assistant's memory switch is Off
Plan: section 3 ("in every state the switch can turn memory off"), AS-4, B1c-2 item 7.
Ambiguity: the plan says only that Off keeps the choice and the notes. It never says whether "Memory notes" is reachable, or Add allowed, while Off. Charter section 5 asks for inspect, correct and forget. Notes added while Off are not used until it is turned on, which a user may not expect.
Options:
1. RECOMMENDED: manager fully available while Off (view, edit, delete, delete all, and Add); the effective-state line reads "Off" and the notes count stays visible. Reason: charter section 5 forget must not require turning recall on; Add while Off is harmless and consistent.
2. Manager view/edit/delete only while Off; Add hidden or disabled with a reason.
3. Manager hidden while Off. Cost: user cannot forget notes without re-enabling.
MC checked: 13264, 13265, charter 3 and 5 (no MC settles it).

## Q3. Back or Escape on an unsaved note draft
Plan: B1c-2 item 3 and Risks ("Back discards an open note draft ... alternative: keep drafts").
Ambiguity: a note can be 2,000 characters; a stray hardware Back on Android silently loses typed text. The plan accepts it as precedent and records the alternative as a risk, not a decision.
Options:
1. RECOMMENDED: keep the draft in memory until the manager closes (reopening the editor for the same note, or Add, restores it). No new copy and no extra dialog. Reason: Android-first (MC-13363), cost is small state.
2. Discard silently (plan as written; matches the inline-panel precedent).
3. Back asks "Discard changes?" when the draft differs. Cost: a new dialog and copy on every Back.
MC checked: 13363 (Android-first); no MC covers drafts.

## Q4. What a refused write because of a cap tells the user
Plan: section 5 table and `refusal.full`; Risks (profile-wide 500 cap).
Ambiguity: one text, "Memory is full. Delete notes from any assistant to make room.", serves both caps (500 readable notes, 256 KiB). It names no number and gives no way to see usage; from one assistant's manager the user cannot see other assistants' notes. Charter section 3 says to expose the effective limit when it affects a choice and, at a limit, to show what stopped and how to change the outcome. MC-13265 calls the cap numbers tunable design defaults, so numbers hard-coded in copy would go stale.
Options:
1. RECOMMENDED: keep one refusal text but interpolate the limit it hit (notes count or size) and say it is shared by all assistants; show no permanent usage meter. Reason: honest and cheap; the number comes from the exported bound, not literal copy.
2. Plan as written (no number).
3. Add a standing "N of 500 notes across all assistants" line in the manager. Cost: more UI, a number users then compare against.
MC checked: 13265 (note), charter 3 (not an MC).

## Q5. Legacy-question and switch copy that commits to a behaviour
Plan: section 4 and the copy table (`legacyAllChats`, `switchHelp`, `summaryChatsOut`), Risks (expiry with D2-1).
Ambiguity: `legacyAllChats` says "For now, every chat counts as older." That narrates an implementation state the user cannot act on (ui-copy: outcomes, not implementation details) and expires when D2-1 lands. Separately `switchHelp` promises "your earlier chats with it" for every assistant, but until D2-1 a "Don't include" answer means notes only, so the promise is false for that answer. MC-13261 only says the wording is "settled in B1c copy".
Options:
1. RECOMMENDED: say the outcome, not the state. Dialog: "Older chats may contain text from attached files that isn't marked. If you don't include them, memory uses notes only." Switch help: "When on, this assistant can use its notes and, if you include them, older chats." Keep the effective-state line as the only place that states the current answer. Reason: true today and after D2-1, so O3 shrinks.
2. Keep the draft (accurate today, must be revised by D2-1).
MC checked: 13231, 13261, 13260; ui-copy skill.

## Q6. Search and filters: how much list UI
Plan: B1c-2 item 1, filter select (All, Active, Turned off, Written by you, Written by the assistant).
Ambiguity: the rulings require inspect/edit/forget only. No B1 writer writes assistant-authored notes (author is user, or raw v1 from import), so the two author filters are empty on any real profile; search and paging are justified by the 500-note cap, filters less so.
Options:
1. RECOMMENDED: search plus a three-way filter (All, Active, Turned off); drop the author filters until an assistant-note writer exists. Reason: smaller surface, no dead control, still lets users find turned-off notes.
2. Search only.
3. Plan as written.
MC checked: none restricts it; charter 5 (inspect); MC-13362 (scope trimming precedent).

## Q7 (sharpens OPQ-1). Changing the older-chats answer to Include
Plan: B1c-3 item 2, OPQ-1.
Sharpening: the legacy question has three buttons (Cancel, Don't include, Include). In the change flow the current answer is already Left out, so "Don't include" would be a no-op button. Also the change is profile-wide and instant for every assistant with memory on; the plan does not say the dialog states that.
Options:
1. RECOMMENDED: Left out to Include opens the same file-text explanation with two buttons, Cancel (first focus) and Include older chats; Include to Left out writes at once (withdrawing never asks, never hits a cap). Reason: MC-13231 requires the file-text explanation before inclusion; withdrawal is the safe direction.
2. Both directions immediate, no dialog. Cost: inclusion without the explanation, contradicting MC-13231's intent.
3. Reuse the three-button dialog unchanged.
MC checked: 13231, 13260, 13262.

## Q8 (sharpens OPQ-2). Where the profile settings live and how users reach them
Plan: B1c-3, section 1 slot table, OPQ-2.
Sharpening: the answer is first given from an assistant's detail view, but the plan puts the only control on F6's list screen. A user who regrets "Include" in the dialog has no pointer from the assistant they are in. The effective-state line states the answer, but nothing links to where to change it. F6 is unfiled, so it may not have a list screen on every platform.
Options:
1. RECOMMENDED: one profile section on F6's list screen, plus the notes view or switch block showing the answer in the effective-state line and a control that opens that section (no second copy of the control). Reason: one writer UI, profile-wide scope stays honest (charter 3 scope), reachable from the place the question appears.
2. List screen only (plan). Cost: hard to find.
3. Repeat the controls in every assistant's detail view with the scope line. Cost: a per-assistant UI for a profile value, which misleads.
MC checked: 13260, 13360; charter 3 (effective value and scope).

## Dropped (an existing MC settles it)
- Dismiss, Back, Escape, host unmount store nothing and memory stays off: MC-13262.
- One answer for the whole profile; later assistants not asked: MC-13260.
- B1c ships UI only after F6, no interim host: MC-13360, MC-13264.
- Recall-count and change-answer writers in B1c; no recall-reason display and no "forget this": MC-13361, MC-13362.
- Android-first, everywhere: MC-13363.
- Refusing writes with a visible reason; newer-build data kept and inert; unreadable recall count never rewritten: MC-13265, MC-350.
- Unreadable notes removed only on assistant delete: MC-13267.
- Duplicate copies the flag only; .bin drops choice, recall count and suppressions silently: MC-13266, MC-13263, MC-13269.
- Author immutable, edit sets "edited": MC-13234.
- Legacy answer cannot be pre-set before first enable (absent refuses): MC-13231.
- Unbound chats untouched by memory: MC-13232.

## Observations without a question
- The left-out list can only be populated by suppression writers outside B1c (none exist in B1a/B1b UI; "forget this" is deferred, MC-13362), so the section is empty on real profiles until then. MC-13362 requires it; the copy "Left out of memory" gives no origin and should go through the ui-copy review.
- PLAN O2 depends on `clearAssistantNotes` keeping unreadable notes and suppressions; that is inferred, not read from code (B1a unmerged). Q1 assumes it.
