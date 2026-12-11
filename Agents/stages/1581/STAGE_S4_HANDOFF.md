# #1581 stage handoff: after S4 (per-mode Home scaffolding), 2026-12-11

## State
- Branch `claude/1581-s4`, PR body uses `Refs #1581` (S5 and S6 follow; the issue stays open). Base origin/main 36e753e2d, rebased before push.
- Tier 2, Opus session. Gates: sizing (investigator), designer plan, MC-778 grilling, Gate 1 opus-reviewer [EDITORIAL] (six amendments, applied), Gate 2 opus-reviewer (xhigh) [EDITORIAL] with F1 to F5 fixed in this PR and re-checked.
- Rulings: MC-10290 to MC-10297 in `Agents/mc/1581-s4.md`.

## Architecture decided in S4
- No visible change (MC-10291): `BUILT_HOME_MODES` is still `['rp']`, so every path resolves to Roleplay.
- Persisted field `lastHomeMode?: string` on `Database` (fork-only profile config). It rides the store2 config unit's `f` (not in `CONFIG_PARTITIONED_FIELDS`), ships in the .bin root like `visibleModes` with no prompt, travels in the full .rtb, and is left out of the settings-only .rtb (MC-10294) and of plugins (`allowedDbKeys`). The loader never normalises or defaults it; an unknown token is kept (MC-350). Read only through `normalizeLastHomeMode` (storage/homeModes.ts).
- State module `src/lib/UI/Home/homeMode.svelte.ts`: `homeMode.selected`, `beginHomeMode()` (read once per HomeShell creation, writes nothing; MC-10295), `switchHomeMode(mode)` (the only writer, only on change; a deliberate tap may replace an unknown token, MC-10296). Deliberately not in homeView.svelte.ts (partial mocks).
- `resolveHomeMode(selected, state, built)` in homeSwitcher.ts clamps live to shown and built modes; a fallback is never stored, and un-hiding brings the remembered mode back (MC-10297). `switcherEntries` takes `selected`; `activationOf` gains `'switch'` (built, not current, not navigable), which HomeModeSwitcher sends to `switchHomeMode`.
- `HomeRoleplay.svelte` holds the Roleplay landing moved verbatim from HomeShell (shelf freeze, lazy library mount, reaim, reveal, Realm jump, request and resume effects, header and stage snippets). Props `{ band, takeResume }`; its root is the same `min-h-0 flex-1` div, so the DOM under `home-landing` is unchanged. HomeShell keeps the mode-neutral chrome (startHomeView, band, drawer, chrome hold, lattice, top bar, CSS imports) and renders `{#if mode === 'rp'}<HomeRoleplay/>{/if}`. HomeTopBar shows the persona chip only for Roleplay.

## Next stages: how S5 (Hybrid Home) and S6 (Utility Home) plug in
- Add the mode to `BUILT_HOME_MODES` and an `{:else if mode === '<mode>'}` branch in HomeShell in the same change; the pill then switches to that Home instead of opening the screen (MC-10290), and the screen opens from inside the new Home.
- Ask the maintainer what each Home shows at the start of S5/S6 (MC-10293).
- S5 carry items (asked at S5, not decided): a library or character request (drawer Characters, Studio return, `openHomeLibrary`) arriving while another mode's Home shows reaches no HomeRoleplay; whether it switches to Roleplay and writes the remembered mode. A pending Studio-return resume stays one-shot per shell and is taken by the first Roleplay Home created later. Leaving and returning to Roleplay re-freezes the shelf, re-defers the library and remounts MainMenu (Realm and Community fetches); a diagnostic test pins this.
- The first real write of `lastHomeMode` becomes reachable at S5, so the MC-350 device row (switch, relaunch, install over existing data, value kept) is owed there.

## Tests
- New: homeMode.svelte.test.ts, HomeModeSwitcher.switch.svelte.test.ts, HomeShell.mode.svelte.test.ts, exportLastHomeMode.svelte.test.ts, rtb/settingsExcludesLastHomeMode.test.ts. Extended: homeModes, homeSwitcher, homeSwitcherPill, homeModesLoad, homeModesCarry, homeModesHidden, topLevelChanges. Source-scan lists updated for the move: ivoryHomeHeadings, homeBackdropContrast, bootMarks.build, sharedTokenConsumers.
- Reproducers fail on base for behavioural reasons; mutants M1 to M18 killed in scratch; see the PR body for counts.

## Device rows owed
- None for S4 (no visible change, no reachable write). The MC-350 install-over-existing-data row moves to S5.
