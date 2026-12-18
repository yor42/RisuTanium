# MC entries from the #2257 sizing and design session (block 13260-13269, Refs #2257)

Session `b1design`, 2026-12-18. The maintainer answered ten product questions through AskUserQuestion: seven raised by the designer's draft plan (OPQ-1 to OPQ-6, `Agents/stages/2257/PLAN.md` section 8) and the MC-778 grilling step (items 7 and 8), and three error behaviours the plan left open after Gate 1 round 2 (E8, E10, E11). Every answer took the recommended option. Option text below is quoted as asked; lines marked "Note (orchestrator)" are this session's reading and decide nothing.

### MC-13260 — Hybrid memory legacy-chat choice is one answer for the whole profile, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Refines MC-13231. Related: #2257.

**Asked.** "the legacy-chat question ('may older chats without file-context markers be used?') is asked once and remembered. Is that one answer for the whole profile, or one per assistant?" Options: "Whole profile (Recommended)": asked at the first enablement of any assistant; later assistants use the same answer without asking. "Per assistant". **Answer: Whole profile.**

### MC-13261 — "Older chat without markers" means any chat lacking the marker-era key, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Refines MC-13231. Related: D2-1, #2257.

**Asked.** "no build writes file-context markers yet (D2-1 is unmerged), so today EVERY Hybrid chat counts as an 'older chat without markers'. Which definition should B1b use?" Options: "Any chat without marker (Recommended)": fail closed; until D2-1 ships, "Don't include" means notes-only recall and "Include" covers all chats; dialog wording settled in B1c copy. "Chats before enablement". **Answer: Any chat without marker.**

### MC-13262 — Dismissing the legacy-chat question cancels enabling, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Refines MC-13231. Related: #2257.

**Asked.** "if the user dismisses the legacy-chat question (neither Include nor Don't include), what happens?" Options: "Cancel enabling (Recommended)": memory stays off, nothing stored; the question comes back next time they turn memory on. "Enable, exclude for now". **Answer: Cancel enabling.**

### MC-13263 — Assistant memory in backups: settings-only .rtb excludes notes; .bin warning names the notes only, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Applies MC-774 and the MC-12551 precedent. Related: #2257.

**Asked.** "where do assistant memory notes go? (.bin always leaves them out with a pre-export warning, MC-774; full .rtb always keeps them.)" Options: "Recommended pair": settings-only .rtb excludes notes (like assistants, MC-12551); the .bin warning names the notes (count, unreadable count); the remembered legacy choice and recall count are dropped silently, so the user is asked again after a .bin round trip. "Include in settings-only". "Warn for whole container". **Answer: Recommended pair.**

### MC-13264 — B1a and B1b ship dormant; switch, consent dialog and notes manager in B1c, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: #2257, B1c and assistant management UI (follow-ups).

**Asked.** "B1a (notes store, backups) and B1b (recall in Hybrid requests) have no UI host: there is no assistant management UI yet. Should they ship dormant, with the enable switch, consent dialog and notes manager in a later B1c?" Options: "Ship dormant, B1c UI (Recommended)": nothing user-visible or user-testable until B1c and an assistant UI land (both unscheduled; filed as follow-ups). "Minimal switch in B1b". **Answer: Ship dormant, B1c UI.**

### MC-13265 — Memory writes past a cap are refused with a reason; newer-build memory kept and inert, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Applies MC-350. Related: #2257.

**Asked.** "when a memory note can't be saved (caps: 500 notes / 256 KiB per profile) or the stored memory comes from a newer build, what should happen?" Options: "Refuse and tell (Recommended)": write refused with a visible reason (surface owed by B1c); newer-build data kept untouched and memory inert (MC-350); caps are design defaults Gate 1 may tune. "Evict oldest". **Answer: Refuse and tell.**

- Note (orchestrator): the cap numbers are design defaults, not part of the ruling.

### MC-13266 — Duplicating an assistant copies the memory flag only, never notes, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: #2257, MC-13234.

**Asked.** "duplicating an assistant that has memory on (no duplicate UI exists yet). What does the copy get?" Options: "Flag only, no notes (Recommended)": copy shows memory on (existing behaviour) but starts with no notes; private memory never crosses assistants. "Flag off, no notes". "Defer to F6". **Answer: Flag only, no notes.**

### MC-13267 — Deleting an assistant also removes its memory notes this build cannot read, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Narrows MC-350 for this case; applies MC-12555. Related: #2257.

**Asked.** "deleting an assistant. Some of its memory notes may be unreadable to this build (written by a newer build). MC-350 says unreadable data is kept; the assistant-delete contract (MC-12555) removes everything of that assistant. What should delete do with them?" Options: "Remove them too (Recommended)": the notes belong to an assistant that no longer exists; the delete confirmation says 'its memory notes' (no exact count when some are unreadable); nothing orphaned. "Keep them". **Answer: Remove them too.**

### MC-13268 — A memory recall failure sends the Hybrid message without memory, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Related: MC-13265, #2257.

**Asked.** "if memory recall itself fails (an unexpected error while building the memory block), what happens to the user's Hybrid message?" Options: "Send without memory (Recommended)": the message goes out as if memory were off; the failure is logged, no user-facing error. "Fail the send". **Answer: Send without memory.**

### MC-13269 — .bin export drops memory suppressions without naming them, 2026-12-18

- Tag: **maintainer ruling** (recommended option). Extends MC-13263. Related: MC-774, #2257.

**Asked.** "besides notes, the memory container holds 'suppressions' (sources the user told memory to forget, e.g. after Continue). .bin drops them. Should the pre-export warning name them?" Options: "Drop silently (Recommended)": like the legacy choice and recall count (MC-13263); notes themselves are named. "Name them". **Answer: Drop silently.**