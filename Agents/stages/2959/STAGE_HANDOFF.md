# Stage handoff: #2959, arrow keys in the character grid

- **Completed:** PR #2968, one stage, Tier 1. Nothing is left for a later stage.
- **Decision:** MC-16570 (one Tab stop, arrows inside) in `Agents/mc/gridkeys.md`.
- **Design choices, not maintainer rulings:** `CharacterWindow.svelte` owns the Tab stop of its grid layout and keeps that row mounted; `gridFocusTarget` in `gridKeyboard.ts` picks the target tile without the DOM; focus does not wrap; the list roles stay.
- **Changed files:** `src/lib/Others/` `CharacterWindow.svelte`, `GridCatalog.svelte`, `CharListAvatar.svelte`, `gridKeyboard.ts` and their tests.
- **Results:** Gate 2 round 1 `[EDITORIAL]` at 8fda7e249, both corrections applied in 5752a9e04; CI green on 5752a9e04; 17 of 17 mutants killed; keyboard check in desktop Chrome with 300 synthetic characters passed for both library variants. That check mounted the real components on a scratch page, not in the full app. No screen reader and no phone was used.
- **Open:** the known limitations in the PR text. The wiki page `Changes-from-upstream.md` may need a line (the wiki belongs to #2944 now).
