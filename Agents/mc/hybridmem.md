### MC-14490 — Bind-later: a saved chat with no assistant can be given one, once, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2413, MC-13232, MC-14491; `Agents/stages/2406/SIZING.md`.
- Asked: today a chat's assistant is fixed once it has its first message, so a saved chat without an assistant can never be bound later; how far should a new "give this chat an assistant" action go? Options: unbound to bound (recommended), also move between assistants, not in this ticket, never.
- Answer: **unbound to bound.** A saved chat with no assistant can be given one, once; all its earlier turns then count toward that assistant's memory. Moving a chat from one assistant to another stays impossible.

### MC-14491 — Casual memory: chats with no assistant share their own pool, off until turned on, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2413, MC-13232 (assistant memory of unbound chats; still none), MC-14490, MC-14497.
- Asked: chats with no assistant may have memory too; whose memory do they share? Options: own casual pool, off by default (recommended); the same pool on by default; read the default assistant's memory; not in this ticket.
- Answer: **own casual pool.** Chats with no assistant recall only each other, never any assistant's notes or chats, and no assistant recalls them. A profile setting turns it on; it is off until the user turns it on. Binding a chat later (MC-14490) moves its turns out of this pool into the assistant's memory.

### MC-14492 — Personal memory enters a workspace only through a per-workspace switch, off by default, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2406, MC-12897 item 2, MC-14493.
- Asked: in a workspace chat, may recall use the assistant's personal memory (its notes and non-workspace chats), or only that workspace's own chats? Options: per-workspace switch, off (recommended); notes always, chats by switch; always; never.
- Answer: **per-workspace switch, off.** By default a workspace chat recalls only earlier chats of the same workspace and assistant. Each workspace has a setting "use my personal memory here" that adds the assistant's notes and non-workspace chats.

### MC-14493 — Workspace chats leave a workspace only through a per-workspace switch, off by default, never into other workspaces, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2406, MC-12897 item 2, MC-14492.
- Asked: may a workspace's chats be recalled outside it (in the assistant's personal chats or other workspaces)? These chats can hold project details from files. Options: per-workspace switch, off (recommended); never leaves; not in this ticket; always leaves.
- Answer: **per-workspace switch, off.** Workspace chats stay inside the workspace by default. A per-workspace setting "let this project's chats be recalled elsewhere" adds them to the assistant's personal memory, never to other workspaces.

### MC-14494 — Recall reasons show under each reply, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2408, MC-13362 (scope cut, background only).
- Asked: where should the user see what memory a reply used, and why? Options: under each reply (recommended); only in the notes manager; both.
- Answer: **under each reply.** A small "Used memory (N)" line under the reply; tapping it lists each note or earlier message with where it came from (note, or chat title and date) and the words that matched. No scores are shown.

### MC-14495 — A reply saves the ids of the memory it used, no text, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2408, MC-14494.
- Asked: should a reply's "used memory" list be saved with the chat, so it is still there after reopening? Options: save ids only (recommended); this session only.
- Answer: **save ids only.** The reply stores which notes and messages it used (ids, no copied text). The list shows after reopening; an item since removed shows as no longer in memory. Fork-only data, not in `.bin`.

### MC-14496 — "Forget this" leaves out a message or switches off a note; nothing is deleted, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2408, MC-13364.
- Asked: what should "forget this" on a recalled item do? Options: leave out, undoable (recommended); delete notes after a confirm, leave out messages.
- Answer: **leave out, undoable.** An earlier message is added to the "left out of memory" list, with undo there. A note is switched off; it stays in the notes manager and can be switched back on. Nothing is deleted.

### MC-14497 — Unassigned workspace chats with casual memory recall the same workspace only, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: product ruling. Date: 2026-12-21. Related: #2406, #2413, MC-14491 to MC-14493.
- Asked: a workspace chat with no assistant, when casual memory is on, recalls which chats? Options: same workspace only (recommended); no memory in workspaces; not in this ticket.
- Answer: **same workspace only.** Unassigned chats of the same workspace recall each other; the workspace switches of MC-14492 and MC-14493 apply to the casual pool the same way.

### MC-14498 — Hybrid memory audiences: grilling and Gate 1 answers on bind-later, casual modes, the chats-out confirm, used-memory rows, the reply size limit, workspace replies and provenance, 2026-12-21

- Tag: decisions (maintainer answers via the ask tool, the recommended option each except item 7; each item is independent). Kind: product ruling. Date: 2026-12-21. Related: #2406, #2408, #2413, MC-14490 to MC-14497, MC-12701; `Agents/stages/2406/PLAN.md` Q1 to Q5, the MC-778 grilling and Gate 1 round 1 with the senior-advisor challenge (session scratch).

1. **Left-out messages at bind-later (S2).** When a chat is given an assistant, its messages left out of casual memory stay left out: they move to the assistant's "left out of memory" list.
2. **Bind-later effects (S2).** Binding is allowed; the bind confirm states that the chat uses the assistant's preset from now on and that its scheduled runs must be confirmed again.
3. **Casual pool modes (S2).** Chats without an assistant join the casual pool in both Utility and Hybrid mode.
4. **Chats-out confirm (S1).** Turning on a workspace's "let this project's chats be recalled elsewhere" asks one confirm naming that details from the project's files may appear in personal chats. Turning it off asks nothing.
5. **Used-memory rows (S3).** Each row shows its origin and the matched words only, no excerpt of the recalled text.
6. **Reply size limit (S3).** The reply text wins: the stored used-memory list is trimmed (fewer items kept) so it never shortens the stored reply; trimmed items are not listed.
7. **Workspace replies (S1; not the recommended option).** Asked: assistant replies in a workspace chat can quote text from files read by folder tools, nothing marks such replies, and MC-12701 keeps file text out of other chats' recall; should workspace recall use the user's messages only (every workspace reply marked as file context, recommended) or replies too? Answer: **replies too.** Workspace assistant replies are recalled in other chats of the same workspace and owner, and with the workspace's chats-out switch on, in the owner's personal chats, even when they quote file contents. This narrows MC-12701 Ask B1 for workspace replies; the chats-out confirm (item 4) names that file text may appear.
8. **Provenance from S1.** Replies can restate recalled text, which can then be recalled elsewhere even after the original is forgotten. Answer: **keep the record from S1.** S1 already stores which memory each reply used (ids only, no display), so a later ticket can stop restated text crossing; blocking it is not built in this batch.
9. **Per-chat left-out entries and older builds.** Left-out entries of chats without an assistant are stored per chat and follow the chat when it is later bound; a build older than the change would ignore them for a chat bound later. Answer: **accept**; no copy into the assistant's list for older builds.
10. **Bind and armed scheduled runs.** Answer: **binding disarms the chat's armed runs**; each must be confirmed again before it runs, and the bind confirm says so.
### MC-14499 — Quick Chat and the casual memory pool: not in this batch, 2026-12-21

- Tag: decision (maintainer answer via the ask tool, the recommended option). Kind: scope cut. Date: 2026-12-21. Related: #2413, MC-13232 item 2, MC-14491; follow-up issue #2531.
- Asked: Quick Chat always starts bound to the default assistant, so with casual memory on, Quick Chats are not in the casual pool; what now? Options: not in this ticket, build later (recommended); unbound when casual is on; never.
- Answer: **not in this ticket, build later.** Quick Chat keeps its default-assistant preselection in this batch; the casual setting's help text says Quick Chat is not included. Deferred: Quick Chat's memory behaviour, follow-up #2531.
