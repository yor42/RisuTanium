# Stage handoff: upstream port batch C (#2473, #2476, #2480, #2490, #2491)

- PR: branch `claude/portC`, Refs #2448, #2150. Closing keywords per issue in the PR body.
- Ported by hand from upstream: 3a4cc4aee + 6f79d6c29 (edit-protected remove, state reset in `$effect.pre`; CharConfigPanel), b6be8e413 (Firefox translation registry, error recovery; bergamotTranslator), 18fbc1be0 (node "already set" -> login prompt; `runAuthCheck`, no setup-token branch since the fork has none), 43f3a7b9c + e00663524 (bookmark sort by message order, compact rows with a menu; fork `data-part`, aria names and `chatShellMoreActions`/`chatShellRename`/`remove` kept), 4bed0d384 (https-only Custom Search address; MC-14340).
- New en keys: `sortByMessageOrder`, `sortByAddedOrder`, `alerts.googleSearchEnterAddress`, all with 7 locales (translator dispatches portC-tr1, portC-tr2).
- Tests: CharConfig.tabNames (private license), nodeAuthBlankPassword (already set), BookmarkList.iconNames and parts (order, menu), googlesearchclient.test.ts (new). No bergamot test (network and IndexedDB bound; not added).
- Unresolved: de wording "Nach Hinzufügungsreihenfolge sortieren" is long; ja and vi address prompt wording are low confidence (translator flags). Upstream merge `bf5bae3d0`, `f24d064fb`, `ff139609b`, `e4a5fb94f` merge commits are covered by these ports.

## Gate 2
- Sonnet reviewer: one reject (svelte-check `registryUrl`), fixed with `declare registryUrl: string;`; svelte-check now 0 errors. T4, T11, T21 approved. Note: the new Firefox model fetch no longer verifies the sha256 (same as upstream).
- Opus reviewer (key destination): reject on F1 (Cancel on the address prompt saved credentials) and editorial F2 (`?`/`#` empty). Both fixed (ALERT_INPUT_CANCEL ends setup; href with `?` or `#` refused), with tests. The re-check of this small fix was the reviewer's own closure condition run by the orchestrator (21 tests, svelte-check), not a fresh reviewer round. Redirect question closed by maintainer: MC-14341. Reports in `Agents/stages/2473/gate2/`.
- Fresh opus-reviewer re-check of the F1/F2 delta (head 1e6eedce8): [APPROVE], no findings (`gate2/opus-reviewer-recheck.md`). Supersedes the orchestrator-only re-check noted above. The sha256 leftover is not a regression: the fork's `FirefoxBacking.fetch` never passed `integrity` before the port either.
