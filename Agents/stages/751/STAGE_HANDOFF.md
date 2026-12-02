# #751 app motion / low-power fallback: stage handoff

## Delivered
PR on branch `claude/751-app-fallback` (see the PR for the number). `src/ts/themePack/effectsFallback.ts` now emits, after the two OS media groups, app-root rules per selector entry (MC-6900, MC-6901, MC-6902):
- motion: `html.rm <entry>{transition/animation reset}` when the entry sets a transition or animation;
- blur: `html.nexus-low-power <entry>,html[data-low-power] <entry>{filter:none!important[;backdrop-filter:none!important]}` for entries that set a filter, backdrop-filter or animation.
The OS media groups are unchanged and carry no root-mark guard, so "Reduced motion: off" never lifts the OS answer. No `rm-off` rule exists. A throw still reaches `preparePackSheet` and applies no sheet. No effects.ts, validator, manifest, persisted field, `.rtb`/`.bin` or `en.ts` change.

Changed files: `src/ts/themePack/effectsFallback.ts`, `src/ts/themePack/applyEffects.svelte.test.ts`, `Agents/mc/751-app-fallback.md`, this file.

## Owed device rows (PC first via CDP, then Note 9; lane A queues them; no phone used by this session)
Setup for all: synthetic pack with an animated avatar and a header `backdrop-filter: blur(24px)` (as `fx-probe2` of E2-751), or the shipped Terran Eclipse pack (`blur(12px)` on `chat-header`, `home-topbar`, `studio-header`). OS reduce and reduced-transparency stay at their defaults unless a row says otherwise.
- D-3 app Reduced motion: Settings Reduced motion "On" with the OS motion allowed. Expect the avatar `animation-duration` 1e-05 s and iteration 1; header `backdrop-filter` unchanged. Then "Off" with the OS emulated reduce (`Emulation.setEmulatedMedia` prefers-reduced-motion reduce): the avatar still ends at 1e-05 s (the OS wins). Then "System" with the OS allowed: animation runs again.
- D-4 Low power: toggle Low power on. Expect `document.documentElement` has class `nexus-low-power` and attribute `data-low-power`, the header `backdrop-filter` computes `none`, and the avatar animation is not stopped (motion follows `rm`, not Low power). Toggle off: blur returns to the pack value.
- D-8 blur-off row: on a phone where `prefers-reduced-transparency` reads false (Note 9), Low power on turns `backdrop-filter` to `none` on `chat-header`, `home-topbar` and `studio-header` of the shipped pack; with Low power off and OS reduced-transparency emulated, blur is also `none`. Repeat the D-7 gfxinfo windows with Low power on if a cost figure is wanted.
Observation to record per row: computed `animation-duration`, computed `backdrop-filter`, root class list, the number of `style[data-theme-pack]` elements.

## Leftovers
None in code. `rm`-class reduction also fires when the app is on "System" and the OS reduces (redundant with the OS media rule, harmless).
