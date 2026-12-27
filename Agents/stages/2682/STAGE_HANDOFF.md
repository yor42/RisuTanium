# Stage handoff: #2682 Voyage Context 4 lore floor

Single-stage ticket; nothing further is staged.

- Branch `claude/voyagefloor`, Tier 1. Decisions MC-17040 and MC-17041 in `Agents/mc/voyagefloor.md`.
- Changed: `voyageContext4: 0.30` in `LORE_DENSE_FLOORS` (`loreDense.ts`), so Lore Plus matches by meaning on that model once a Voyage key is set, and the settings show the existing Voyage AI privacy line. No new strings, no format change.
- Tests: `loreDense`, `loreStatus` and `denseEmbedder` tests; the voyageContext4 rows fail without the floor row.
- New tool: `Agents/Tools/lore-floor/` (script, frozen text set, offline selftest, README with the results). The numbers are in `voyage-floor-result.json` here.
- The first text set (MC-8128, MC-8771) was kept only in a temporary folder on another PC and is lost for this work. The new set gives voyageContext3 0.32 against 0.39 recorded, so floors measured with it are not directly comparable: always measure a model with a recorded floor beside the new one.
- Known limitations: one measurement on a small synthetic set. The dispatch record `voyagefloor-script-r1` reads "failed" only because its finish call had no status; the review completed.
- Unresolved: none. No device rows owed.
