# MC entries from the #2268 B1c engine slice session (block 13560-13569, Refs #2268, #2150)

Session `b1ce`, 2026-12-19.

### MC-13560 — Ticket lanes build engines; screens come from separate frontend-design sessions; B1c is split, 2026-12-19

- Tag: **maintainer rule** (stated in this session's brief). Refines MC-13360 (B1c UI waits for the manager, which now exists after M3 #2311) and supersedes the "keep the writers blocked until a caller exists" open item O4 of the #2268 plan for this slice only.

**Ruled.** A ticket lane implements the engine behind a screen and no screens beyond what an engine test needs; the user-facing UI is built in separate sessions with the frontend-design skill. For #2268 this session builds the non-visual parts of B1c-1 (consent order: dialog request registry, refusal reason keys as data, the consent-ordered actions), B1c-3 (the `setRecallCount` and `changeLegacyChoice` writers, MC-13361) and the pure logic of B1c-2 (search and filter, `capHit`, Delete all through `clearAssistantNotes`, MC-13364). The dialog host, notes manager, settings section, `en.ts` keys and locales are held for the UI session.

- Note (session): MC-13540 (a Quick Chat bound to the default assistant uses that assistant's memory under its own switch; an assistant without a persona leaves Quick Chat unbound) already holds in `hybridEntry.ts` and the recall gate; the slice adds only a compatibility guard of the recall flag gate (it does not exercise the Quick Chat binding).
