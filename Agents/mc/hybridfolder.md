### MC-11920 — #1919: The Undo audit row takes its mode from the journal conversation key, 2026-12-14

- Tag: build decision (Gate 1 [REJECT] disposition). Date: 2026-12-14. Related: #1919, MC-11880, MC-7889a, `Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md` S9.

**Decision.** `auditRestored` (`folderUndo.ts`) records `hybrid` when the undone write's journal `conv` starts with `hybrid:`, else `utility`. The journal `conv` is the run's conversation key `<mode>:<id>` (`utilityConversation.svelte.ts`), so no store lookup, no new stored field, and the mode survives the deletion of the conversation. The first plan looked the mode up by `getSavedConversation(conv)`; Gate 1 showed that key never matches a stored id, so every undo would still have been audited `utility`. Test: the engine row uses production-shaped keys (`hybrid:c1`, `utility:c1`, null).

### MC-11921 — #1919: The build is two removed conditions plus the audit mode, 2026-12-14

- Tag: build record. Date: 2026-12-14. Related: #1919, MC-11880.

**Decision.** `advertisedFor.ts` and `utilityConversation.svelte.ts` lose their `mode === 'utility'` conditions in one commit, so the folder and the advertised set still flip together. Hybrid runs without a workspace resolve no folder. No `en.ts` key, locale or stored shape changes (MC-11882). Replies stay plain text (MC-11881); a Hybrid screen guard test pins it.
