# #1462 stage handoff: heavy-card profile (measurement only)

- **PR:** branch `claude/1462-heavy-profile`, documentation only (this file and `Agents/Findings-2026-12-07-heavy-profile.md`). No application code and no instrumentation were added: CPU profiles, traces and an in-page agent were enough, so the #1457 measure-build pattern was not needed.
- **Decisions (maintainer, 2026-12-07, asked in the session):**
  - Note 9 fixture route for this run only: an in-page File over CDP. The fixture bytes went in as a CDP argument after the reverse-port fetch failed.
  - Uninstall of the differently signed test app on Note 9 phone 2 (MC-3874, after the classifier denied it).
  - Follow-ups to file: #1464 (Lua API measure, then the `getFullChat` decode; it replaced "skip idle Lua calls", whose premise was wrong), #1465 (animation-hold rescan), #1466 (settings-close rebuild), #1467 (double sanitize).
  - These are run rulings, not standing policy, so no MC entry was written.
- **Results:** see the findings Verdict. On the Note 9, click to visible is 2.19 s heavy vs 0.04 s light. Lua is 45-51 % of busy time. `getAnimations` rescans cost 0.7-0.9 s per streamed reply on the PC. Typing is close to light.
- **Changed files:** the two Markdown files above. CI skips `Agents/**`; no CI-covered file imports them.
- **Tests:** none apply (documentation). The evidence is the scratch run folders listed in the findings.
- **Unresolved:**
  - Per-Lua-API time (#1464 step 1).
  - The cost of the dirty-tracking partition rebuild on a character switch: not visible at 100 µs sampling.
  - Typing with a real card whose CSS is costlier per layout.
- **Next stage:** none for #1462. Each follow-up is its own ticket. #1467 needs `opus-reviewer` (MC-912) and a jsdom proof (MC-239).
- **Device rows owed:** none. Note 9 phone 2 ended clean (`needsReset` false). Phone 1 still reads `needsReset` true, as it did before this ticket.
