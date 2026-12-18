# MC entries from the #2268 B1c UI sizing and design session (block 13360-13369, Refs #2268)

Session `b1cdesign`, 2026-12-18. The maintainer answered four product questions through AskUserQuestion after the sizing packet found that no user-facing surface names, picks, creates or deletes a Hybrid assistant. Option text below is quoted as asked; lines marked "Note (orchestrator)" are this session's reading and decide nothing.

### MC-13360 — B1c memory UI is hosted by the F6 assistant management UI; no interim host, 2026-12-18

- Tag: **maintainer ruling** (not the recommended option). Refines MC-13264. Related: #2268, F6 (assistant management UI, `Agents/stages/2257/PLAN.md` section 9).

**Asked.** "no screen today names, picks, creates or deletes a Hybrid assistant (no F6 assistant management UI, and the Hybrid chat header shows no assistant). Where should the memory switch, legacy-chat question and notes manager live?" Options: "Settings section (Recommended)": a 'Hybrid assistants' section in Settings listing every assistant by name, each with its memory switch and a notes manager; create, rename, delete and default stay in F6. "Panel in the Hybrid chat": for that chat's bound assistant only. "Wait for F6": design B1c now but implement only after F6 (assistant management UI) is filed and built; B1c then adds rows to F6's screen. **Answer: Wait for F6.**

- Note (orchestrator): B1c implementation is blocked on F6 being filed, designed and merged. The B1c design defines host-agnostic components and the slot F6 must provide.

### MC-13361 — B1c adds the recall-count writer and the change-the-legacy-answer writer, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Extends the B1a writer set (`Agents/stages/2257/PLAN.md` section 2 B1a item 2) without changing B1a's approved scope. Related: MC-13260, MC-13263, MC-13265, #2266.

**Asked.** "the follow-up list puts a recall-count control (1-32, default 8) and changing the remembered legacy-chat answer in B1c, but the B1a contract has no writer for either (recallCount is never written; the legacy answer is never overwritten). How should B1c handle them?" Options: "Add writers in B1c (Recommended)": a small B1c stage adds setRecallCount and a change-the-answer writer to memoryStore after B1a merges, with Opus review because it touches a persisted writer; B1a's scope stays as approved. "Defer both". **Answer: Add writers in B1c.**

### MC-13362 — Recall-reason display and "forget this" are deferred to a follow-up after B1b, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: MC-13269, #2267.

**Asked.** "showing why a note or older message was recalled, and a 'forget this' action that creates a suppression, both need B1b to report which items it recalled on each send (B1b today keeps that inside one send and stores nothing). What should B1c do?" Options: "Defer to follow-up (Recommended)": B1c lists existing suppressions with an undo action but has no recall-reason display or 'forget this' button; a follow-up ticket after B1b adds both, with its own B1b-side change; B1b scope stays as approved. "Include in B1c". **Answer: Defer to follow-up.**

### MC-13363 — Hybrid memory recall and its UI work wherever Hybrid runs, including Android (QA-6b), 2026-12-18

- Tag: **maintainer ruling** (recommended option). Answers QA-6b (`Agents/stages/hybrid-v2/SPEC-RECONCILIATION.md`). Related: #2268.

**Asked.** "where should Hybrid cross-chat memory recall work?" Options: "Everywhere (Recommended)": wherever Hybrid runs, including Android; the UI is laid out Android-first and Android device rows join the checks. "Desktop only". **Answer: Everywhere.**

### MC-13364 — Memory note deletes confirm; "Delete all" removes readable notes only, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: MC-13265, MC-13267, MC-13362, #2268. Raised by the MC-778 grilling step (`Agents/stages/2268/GRILL.md` Q1).

**Asked.** "what should 'Delete all notes' and single-note delete do?" Options: "Confirm both (Recommended)": a confirm for one note and a stronger danger confirm for 'Delete all'; Delete all removes the readable notes only; notes written by a newer build stay (removed only with the assistant, MC-13267), and the 'left out of memory' list stays. "One note at once". "All also clears left-out". **Answer: Confirm both.**

### MC-13365 — The notes manager works fully while an assistant's memory is off, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Applies charter v1.2 section 5 (inspect, correct, forget). Related: #2268 (GRILL Q2).

**Asked.** "while an assistant's memory switch is Off, what can the user do in its notes manager?" Options: "Everything (Recommended)": view, edit, delete, delete all and add notes while Off; the status line says memory is off; forgetting never requires turning recall on. "No adding while off". "Hidden while off". **Answer: Everything.**

### MC-13366 — Back keeps an unsaved memory-note draft until the notes manager closes, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: MC-13363, #2268 (GRILL Q3).

**Asked.** "the user is typing a memory note (up to 2,000 characters) and presses Back or Escape. What happens to the draft?" Options: "Keep draft (Recommended)": Back closes the editor but the draft is kept until the notes manager closes; reopening that note (or Add) restores it; no extra dialog. "Discard silently". "Ask to discard". **Answer: Keep draft.**

### MC-13367 — A cap refusal names the limit it hit and says the limit is shared by all assistants, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Refines the MC-13265 refusal surface. Related: #2268 (GRILL Q4).

**Asked.** "a note can't be saved because profile memory is full (design caps: 500 notes or 256 KiB, shared by all assistants). What does the refusal say?" Options: "Name the limit (Recommended)": one message that names the limit it hit (for example 500 notes) and says the limit is shared by all assistants; the number comes from the code, not hard-coded copy; no permanent usage meter. "Generic message". "Usage meter too". **Answer: Name the limit.**

### MC-13368 — The notes manager has text search and an All / Active / Turned off filter; no author filters yet, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: MC-13234, #2268 (GRILL Q6).

**Asked.** "how much list filtering? (No current writer creates assistant-written notes, so author filters would be empty on real profiles.)" Options: "Search + 3 filters (Recommended)": text search plus All / Active / Turned off; author filters wait until assistant-written notes exist. "Search only". "Search + 5 filters". **Answer: Search + 3 filters.**

### MC-13369 — Changing the older-chats answer to Include explains first; profile memory settings live once on the F6 list screen, 2026-12-18

- Tag: **maintainer rulings** (two questions, recommended option each). Refines MC-13231, MC-13260, MC-13360, MC-13361. Related: #2268 (GRILL Q7, Q8; PLAN OPQ-1, OPQ-2).

**Asked (1).** "the user earlier answered 'Don't include' for older Hybrid chats (one answer for the whole profile) and now wants to change it to Include. What happens?" Options: "Explain, then include (Recommended)": changing to Include shows the same unmarked-file-text explanation with Cancel (focused first) and 'Include older chats'; changing back to 'Don't include' takes effect at once with no dialog. "Both immediate". "Reuse 3-button dialog". **Answer: Explain, then include.**

**Asked (2).** "where do the profile-wide memory settings (recall count 1-32, default 8; the older-chats answer) live, given they apply to every assistant?" Options: "List + link (Recommended)": one 'Memory for all assistants' section on the F6 assistant list screen; each assistant's memory block shows the current answer and links to that section; no second copy of the controls. "List screen only". "In every assistant". **Answer: List + link.**