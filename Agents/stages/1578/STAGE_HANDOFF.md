# #1578 stage handoff: design and sizing (docs-only PR)

Date 2026-12-08. Base origin/main f75cdc942. Branch `claude/1578-design`, PR "Refs #1578" (implementation is a later stage the maintainer approves). No application code changed.

## Completed in this stage
- Sizing: an earlier read-only sizing pass (base a5a589405, kept by the maintainer in the #1578 comment) plus a delta for #1579. Utility is now a navigable Home entry, so Hybrid and Utility are either both buttons (Utility available) or both held. Held and navigable never coexist today.
- Product decisions: MC-9680..MC-9688 in `Agents/mc/1578.md` (the earlier rulings plus 8 AskUserQuestion answers). MC-9689 is unused.
- Grilling (MC-778): `gates/grill.md`. G1, G2, G4 and G5 were asked and became MC-9685..9688. G3 (arrows move focus only) and G6 (no visible hint on focus) are covered by the plan and MC-9683.
- Plan: `PLAN.md` (designer, Sonnet; revision 2) with its binding "Gate 1 amendments" section.
- Gate 1: round 1 [REJECT] (`gates/gate1-r1.md`; blocking: an explicit `setPointerCapture` on the track would abort every touch drag at its first move). Round 2 [EDITORIAL] (`gates/gate1-r2.md`): four test-labelling and robustness notes, folded into the amendments. Plan accepted.
- Mockup: `mockup.html`, rendered as `mockup-411.png` and `mockup-1480.png` (headless Chrome on the PC, `?w=` sets the page width). Colours are the default theme's token values; the real pill uses token classes only.

## Architectural decisions (see PLAN.md for detail)
- One `role="radiogroup"` track with a thumb and `<button role="radio">` options, each with an explicit `aria-label` (keeps the #287 fix). Roving tabindex. Arrows move focus only; Enter or Space activates. The thumb always rests on Roleplay; nothing is persisted; `switcherEntries` is unchanged.
- Activation: Hybrid or Utility runs `openUtilityEntry(mode)`. A held option posts a silent info toast through `toastHost` (`cue: null`), announced politely. A tap or release on Roleplay is a no-op and does not start the 400 ms settle (orchestrator ruling R3). Held and navigable activations do start it (MC-9686).
- Touch-only drag with no explicit pointer capture: implicit touch capture, events filtered by pointerId, release resolves to the nearest option centre by x only, and a one-shot trailing-click swallow. If a device row shows lost moves, the fallback is capture on the pressed option, never on the track.
- Design-system parts `home-mode-switch/-option/-thumb` and the `--home-mode-*` tokens are adopted. The pinned lists `HOME_PART_NAMES` and `SHARED_TOKEN_CONSUMERS` are updated with the markup. `darkBase.test.ts` has a 240-character scan trap, so drag offsets use `style:` directives only.
- One new key, `homeModeHeldToast(mode)`, with all 7 locales written by the translator role.

## Next stage: implementation (after the maintainer approves it)
Tier 2, no critical contract: native Sonnet per stage, Sonnet Gate 2. One PR from a new worktree, with stages as commits, in this order:
- S0: en.ts key, then the translator writes the 7 locales (Korean included; the maintainer reviews it).
- S1: pure helper `homeSwitcherPill.ts` plus its tests.
- S2: component rewrite without drag, tokens, census lists, HomeTopBar focus-restore re-key, test rewrites.
- S3: touch drag plus a drag test file.
- S4: PC rows (device-runner subagent).
- S5: Note 9 rows D-1..D-9 (device-tester subagent; TalkBack row D-1 re-runs #287 N3 and decides the button-group fallback from the two named observations).
Each coder brief pastes the "Gate 1 amendments" checklist. Before pushing, run the repo-wide scan tests (themePack areaParts, darkBase, homeParts, homeTokens, packEffects, localeParity, fieldRegistry, readFileSync scanners) and svelte-check with an 8 GB heap.

## Unresolved / leftovers
- Design-stage leftovers: none blocking.
- Carried as accepted limitations into the implementation PR body: TalkBack may not deliver a click to a held aria-disabled option (it still gets the "Coming later" description). The arrow keys do not select, and Hybrid never shows as checked.
- Optional, recommended not now: `data-part="home-modes-wrap"` on the HomeTopBar wrapper.
- Device rows owed by the implementation PR: Note 9 D-1..D-9; a Tab S9 row only if the maintainer asks for one. Fold 7 is never used.
