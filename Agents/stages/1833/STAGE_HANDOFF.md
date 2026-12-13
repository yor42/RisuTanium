# #1833 stage handoff (desktop smoke and .bin/.rtb compat rows on the PC), 2026-12-11

- **Deliverable:** `Agents/Findings-2026-12-11-desktop-smoke.md` (verdict per row, findings F1-F6, AppImage MIME proposal, owed list); `Agents/mc/1833.md` (MC-10790, MC-10791). Docs only, no application code. PR `claude/1833`, Refs #1833 (not Closes: rows owed, see below).
- **Under test:** `origin/main` `3f75f10c8`; desktop exe built from it, web `dist` from it; installer is the older CI test build `0207d4150`.
- **Results:** D1, D1b, D2, D3, D6, W1-W4, I1-I4 PASS (D3 with F1 and an unexplained mid-export app relaunch); D4 PASS and D5 INCONCLUSIVE, both only as my reading of DV-S8-1/DV-S9-3 (original row text is not in the repository); D1c INCONCLUSIVE (native-side updater traffic was not observed; containment covered WebView traffic only); D5 .bin cancel leg UNCERTAIN; Linux, macOS and Windows arm64 rows NOT RUN (owed).
- **Open for the maintainer or lane A:** AppImage MIME decision (recommend: document as a limit for 0.1.0); F1 (restore keeps old assets, export carries them); F2 (does upstream read `botPresets[i].slot`); mapping of DV-S8-1/DV-S9-3 to D4/D5 (original row text not in the repository).
- **Next stage:** none scheduled. If a Linux or Mac machine appears, run the owed table; if F1 matters, one investigator on the asset sweep after restore.

## Update 2026-12-14 (pcbatch session, PR `claude/pcbatch`)

Docs-only re-run on `origin/main` `8ca3aeb8b` after #1985 changed `src-tauri`: D1, D2, D3, D4, D5, D6 and the #1854 updater capture all PASS again; see `Agents/Findings-2026-12-14-pcbatch.md` (evidence in `Agents/stages/pcbatch/evidence/`, MC-11760, MC-11761). #1833 stays open for hardware (Linux, macOS, Windows arm64) and the signed-release installer smoke (#515); #1854 stays open for signature verification and install over an older build (#515). One unfiled observation for lane A: O1, two third-party fetches at boot on an empty profile (openrouter.ai model list, litellm price JSON).
