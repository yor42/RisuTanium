### MC-9050 — #1518: a persona created from scratch gets its id at creation; an unbound chat never matches a persona by id, 2026-12-07

- Tag: orchestrator ruling in the #1518 ticket session (not a maintainer decision). Date: 2026-12-07. Related: #1518, #349, #187.

**Ruling.** Persona settings' "Create from Scratch" stamps `id: v4()` when it creates the persona, as the import paths already do, instead of waiting for the next boot's `normalizePersonas`. The composer tab label and the persona menu's checked entry take a persona by id only when the chat has a non-empty `bindedPersona`; an unbound chat shows the selected persona and checks the default entry.

**Evidence.** PC reproduction on a throwaway synthetic profile (desktop-emulated Chrome, Node server, origin/main 8bb5ce790): after Create from Scratch the new persona had `id` undefined and the unbound chat's `bindedPersona` was undefined, so `id === bindedPersona` matched it: the tab read the new persona while the menu checked the default entry, and choosing it wrote `''` (default). After a reload the id was backfilled and the behaviour was correct. Not reproduced: the issue's "Synthetic User" label (username already followed the rename here).
