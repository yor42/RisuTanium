### MC-16940 — The native `.bin` import and `.rtb` restore keep separate copy runners, 2026-12-26

Kind: product ruling

- Tag: maintainer answer (AskUserQuestion, recommended option). Related: #2523, #2503, MC-15045, PR #2721.
- Asked: what should happen with #2523. Offered "No change, close it (Recommended)", "Small fix only" (the import stops at once when a copy worker panics), "Build the shared engine", "Not now, keep it open". Answer: **No change, close it.**
- Basis: `Agents/stages/2523/STAGE_HANDOFF.md`. No saved data was found that a user loses because the import lacks the restore's four additions.
