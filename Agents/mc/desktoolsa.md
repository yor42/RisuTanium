# #3045 rulings (ticket session desktoolsa, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27. Ticket #3045 (desktop app runs schedules that use tools and ticked online servers; stage A of #2603). MC block 17180..17189. Quoted text is the option the maintainer picked.

### MC-17180 — #3045 takes the shorter process for opt-in features instead of Tier 2, 2026-12-27

Kind: product ruling

- Question: the issue says Tier 2, MC-17061 allows less for an opt-in feature. It stated that tools are off until switched on for each schedule, that the shared permission code and all saved formats stay unchanged, and that the main risk is a regression for Node schedules and for schedules without tools.
- Ruling ("Shorter process", recommended option): "I write a short plan myself. After the build, one strict independent review also checks that Node schedules and schedules without tools behave as before. Then one round of fixes, a check of those fixes, and it ships. The Windows checks (in the tray, minimised, quit in the middle of a run) stay."
- Not chosen: the full process with a designer and a plan review.
