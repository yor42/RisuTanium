### MC-11440 — #1963: the combined lorebook gets a per-lorebook cached snapshot, refreshed by Svelte reactivity after an edit, 2026-12-12

- Tag: maintainer decision (AskUserQuestion in the chatcompute batch session). Date: 2026-12-12. Related: MC-7895, #1463.

**Ruling.** The maintainer chose the cached snapshot over a trimmed copy (Tier 1, about a third of the clone saved) and over parking the issue. A PC bench (i9, Node, Svelte `$state` proxies, 2,270 entries over 15 modules) showed that reading every entry through the reactive proxies costs most of the clone: 76-112 ms for the clone, 51-71 ms for a shallow copy, about 1 ms for snapshots read while unchanged. The accepted costs are one extra plain copy of each referenced lorebook in memory, plus lifecycle code to drop it. The change is Tier 2, with a designer plan and an `opus-reviewer` Gate 1 and Gate 2.

### MC-11441 — #1962 is left to a later session: its fix lives in ChatBody.svelte, which the #1789 session also edits, 2026-12-12

- Tag: orchestrator ruling in the chatcompute batch session, applying the batch brief. Date: 2026-12-12.

**Ruling.** `checkImg` is a closure inside `src/lib/ChatScreens/ChatBody.svelte`, and branch `claude/1789` changes that file. The brief allowed #1962 only if its fix is disjoint from that session's files, so #1962 stays open for a session that starts after #1789 merges.

### MC-11442 — #1957: speaker names and message prompts are memoized for one synchronous stretch of the scan, 2026-12-12

- Tag: orchestrator ruling in the chatcompute batch session (Tier 1 short plan). Date: 2026-12-12.

**Ruling.** The scan keeps reading messages, the username and characters live across its own awaits; `lorebookScanEquivalence` T2 pins this. So the memo is dropped by a microtask queued when the memo is filled. That microtask runs before the scan resumes from any await, which makes every synchronous stretch build at most one chaId index (`memberNameLookup` in `groupMembers.ts`, first non-group character per chaId, as in `liveMember`) and one prompt per message. Nothing persisted changes.
