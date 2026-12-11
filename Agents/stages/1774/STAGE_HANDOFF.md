# #1774 Lua streaming-reply edit chains: stage handoff after phase 1 (2026-12-11)

## Completed
- Docs-only PR from `claude/1774` (Tier 0, no application code): `Agents/Findings-2026-12-11-1774-lua-edit-chain-attribution.md`, `Agents/mc/1774.md` (MC-10620), this file.
- Result: per-send Lua edit chain quantified from the #1715 raw ring totals (18 heavy sends). Per pass about 19-21 ms, worst about 170 ms, per-call max 30-49 ms, yield after every pass; Lua edit time about 14-15 % of the window. No chain beyond a soft bar; no yield fix proposed. The three about 1 s long tasks per send are not attributed (ring has no timestamps).

## Unresolved
- Whether to attribute the 1 s tasks: needs a MEASURE-only timeline hook (Tier 1 code, then a Note 9 lease). Maintainer's call. If chosen, a later change to Lua trigger order, `runLuaEditTrigger` or `writeReplyData` is a critical contract (opus-reviewer, AskUserQuestion first).
- #1774 should stay open for that decision; the PR uses `Refs #1774`, not a closing keyword.

## Tests
None (docs only; CI skips `Agents/**`).
