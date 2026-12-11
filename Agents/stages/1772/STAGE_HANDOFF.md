# #1772: STAGE_HANDOFF (2026-12-11)

**Completed:** read-only investigation PR (`Closes #1772`): `Agents/Findings-2026-12-11-1772-lua-edit-calls.md`, `Agents/mc/1772.md` (MC-10570), this file. No application code, no device.

**Learned (nothing decided):** the per-send `editOutput`/`editDisplay` calls are per stream write of the one reply times 4 identical Lua triggers (about 360-540 passes x 4), not per chat message; the 400-message prompt loop makes zero Lua edit calls (`scriptings.ts:1992`). The Lua call precedes every cache, so unchanged messages are re-run on chat open/remount (about 100 mounted rows x 4). editOutput is not cacheable (side effects); editDisplay of final messages only under proven script purity. A yield must stay outside the per-mode mutex; a cache in front of Lua, the lock, the write order and `writeReplyData` are critical contracts (opus-reviewer).

**Changed files:** the three documents above.

**Tests:** none (docs-only; CI skips Markdown and `Agents/**`).

**Unresolved / limits:** pass counts, streaming mode and the display/output ratio are fitted, not measured; whether other rows re-run editDisplay during a stream; which chain makes each 1.1 s task; Lua stdlib exposure; persisted write path not traced.

**Proposed follow-ups (the maintainer decides):** (1) re-scope #1774 to a measure-first counter ticket, a yield design only after attribution (display layer, outside the lock); (2) edit-pass coalescing on the streaming tail (product decision); (3) purity-detected editDisplay cache for final messages, Tier 2 with opus-reviewer, low priority; (4) fixture check with a single script; (5) the #1715-fu items remain.

**Device rows owed:** none.

**Next stage:** none scheduled; starts only after the maintainer is asked.
