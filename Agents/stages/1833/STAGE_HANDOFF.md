# #1833 stage handoff (desktop smoke and .bin/.rtb compat rows on the PC), 2026-12-11

- **Deliverable:** `Agents/Findings-2026-12-11-desktop-smoke.md` (verdict per row, findings F1-F6, AppImage MIME proposal, owed list); `Agents/mc/1833.md` (MC-10790, MC-10791). Docs only, no application code. PR `claude/1833`, Refs #1833 (not Closes: rows owed, see below).
- **Under test:** `origin/main` `3f75f10c8`; desktop exe built from it, web `dist` from it; installer is the older CI test build `0207d4150`.
- **Results:** D1-D4, D6, W1-W4, I1-I4 PASS; D5 (DV-S9-3) INCONCLUSIVE (silent cancel, intended behaviour unknown; `.bin` cancel leg NOT RUN); Linux, macOS and Windows arm64 rows NOT RUN (owed).
- **Open for the maintainer or lane A:** AppImage MIME decision (recommend: document as a limit for 0.1.0); F1 (restore keeps old assets, export carries them); F2 (does upstream read `botPresets[i].slot`); F6 (synthetic file `Downloads\local-20261211.bin`, delete?); mapping of DV-S8-1/DV-S9-3 to D4/D5 (original row text not in the repository).
- **Next stage:** none scheduled. If a Linux or Mac machine appears, run the owed table; if F1 matters, one investigator on the asset sweep after restore.
