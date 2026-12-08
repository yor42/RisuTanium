STATUS: GATE 1 PASSED ([REJECT] round 1, [EDITORIAL] round 2; amendments below are binding)

# #1578 plan v2: Home mode switcher becomes a sliding pill (tap and drag)

Base origin/main f75cdc942, worktree .claude/worktrees/1578-design (read-only). Design only; every test and mutant below is DESIGNED, NOT DEMONSTRATED. Paths are under src/lib/UI/Home unless stated. Binding rulings: MC-9680..9688 (MC-9685 closes the toast-sound question: `cue: null`).

## Summary
- Replace HomeModeSwitcher.svelte's fieldset of radios, labels and buttons by one `role="radiogroup"` track holding a thumb and N `<button role="radio">` options (N = entries, 2 or 3; 0 renders nothing). `homeSwitcher.ts` (`switcherEntries`) is unchanged (MC-9684).
- The thumb rests on Roleplay always (MC-9680). Tap, Enter or Space on Hybrid/Utility runs `openUtilityEntry(mode)`; on a held mode it posts one silent (`cue: null`, MC-9685) info toast through the existing `toastHost` (polite live region). Touch drag follows the finger; release resolves to the nearest option centre by x only (MC-9687) and acts exactly like a tap on it (MC-9681); the thumb returns to Roleplay in every case.
- Drag uses NO explicit `setPointerCapture`: implicit touch capture delivers move/up/cancel to the pressed option, they bubble to the track, and a session pointerId filter selects them. No `lostpointercapture` handler exists.
- Pure helper `homeSwitcherPill.ts` (nearest centre, drag threshold, focus step, CSS time/px parse, gesture reducer) makes the logic unit-testable; the component only wires events.
- Parts `home-mode-switch/-option/-thumb` and tokens `--home-mode-*` are adopted. Colours stay Tailwind scheme names. Runtime token file src/styles/home-tokens.css gains only names that already exist in the pinned reference; reference and docs/design are NOT edited.
- Pinned lists the PR must touch: `HOME_PART_NAMES` (src/ts/themePack/areaParts.ts) and `SHARED_TOKEN_CONSUMERS` (src/ts/themePack/sharedTokenConsumers.ts). Run list names darkBase.test.ts (scan trap, section "Theme-pack hooks").
- Tier 2, no critical contract (no format, persistence, commit order, dirty tracking or security). Native Sonnet coder per stage, Sonnet reviewers. Upstream: no data change.
- Gate 1 round 2 should look hardest at: R3 consequence (a tap on the current option never starts the settle, so a one-shot trailing-click swallow after a drag is needed; section S3) and the capture-free drag (device row D-4).

## Requirements and scope
In: items 1-9 of the brief; MC-9680..9688 binding; #287 per-option name preserved; #690's 320 px wrap fixed by construction (MC-9688: long names wrap, the pill grows evenly, never truncated). Out: any current-mode state or persistence (thumb derived, MC-9680), Home content per mode, MainMenu/PlusSheet Hybrid entries, docs/design edits, registry/reference edits (pinned by SHA in tokenReference.test.ts), glyphs in options, a visible held tag (MC-9683), mouse/pen drag (touch only), RTL (no RTL locale among the 8).
Live states: S1 Utility available: rp current, hybrid and utility navigable. S2 unavailable: rp current, hybrid and utility held. Plus 2-entry cases and 0 entries from `switcherEntries` (homeSwitcher.ts:26-47). `utilityVisible($pageStorageModeStore)` picks `['hybrid','utility']` vs `[]` (component :13-16).

## Approach and stages
One PR, stages = commits, one Sonnet coder per stage in order. Each stage stands alone.

### Stage S0: copy key and locales (coder for en.ts, translator for 7 locales)
- Add to src/lang/en.ts beside `homeModeComingLater` (en.ts:2498): `homeModeHeldToast: (mode: string) => \`${mode} is coming later\``. Minimal copy per the ui-copy skill.
- Translator writes cn, de, es, ja, ko, vi, zh-Hant (typed arrow function like `chatShellFirstMessageOf`, en.ts:19). Phrase so grammar does not depend on the mode name (Korean particle), for example "{name}: 출시 예정" style; keep every existing key and edit; Korean goes to the maintainer for review (MC-9682).
- Files: src/lang/en.ts + 7 locale files. Tests: localeParity (guard), L-1.

### Stage S1: pure helper src/lib/UI/Home/homeSwitcherPill.ts + homeSwitcherPill.test.ts
No Svelte, no DOM imports. Exports (the contract later stages use):
- `nearestIndex(x, centres: readonly number[]): number` (-1 empty; ties to the lower index; outside the range clamps). Takes measured option-rect centres so unequal widths and the 2-segment case stay exact.
- `clampCentre(x, centres): number`.
- `dragStarted(dx, dy, slop): boolean` = `Math.abs(dx) > slop && Math.abs(dx) > Math.abs(dy)`.
- `nextFocusIndex(count, from, key): number` (ArrowLeft/Right wrap, Home, End; other key returns `from`).
- `parseCssTime(text, fallback)` ('400ms', '0.4s') and `parseCssPx(text, fallback)`; invalid or empty returns the fallback. The component reads `--home-mode-settle` and `--home-tap-slop` with `getComputedStyle(track)` (the track element, so a pack value set on the Home subtree is the one used); fallbacks 400 and 10 match the registry.
- `createPillGesture({slop})` reducer, no timers: `down(id, type, x, y): boolean` (accepts only `type==='touch'` and only when idle), `move(id, x, y): 'dragStart'|'drag'|null` (other id ignored), `up(id, x): {kind:'tap'|'release', x}|null`, `cancel(id?)`, `active`. `up` after no drag returns `tap`, which the component ignores (the native click carries the tap).
- `activationOf(entry): 'none'|'open'|'held'`.
Tests P-1..P-7. No component change in this stage.

### Stage S2: component rewrite without drag, hooks, census, tests
Files: HomeModeSwitcher.svelte (rewrite), HomeTopBar.svelte (focus-memory only), src/styles/home-tokens.css, src/ts/themePack/areaParts.ts, src/ts/themePack/sharedTokenConsumers.ts, tests in section "Required tests".
Markup (spec, not code):
- Root `<div role="radiogroup" aria-label={language.homeModeSwitcherLabel} data-part="home-mode-switch" style:--pill-n={entries.length} style:--pill-i={currentIndex}>`; no `mt-2` (all three HomeTopBar wrappers cancel it with `*:mt-0!`, HomeTopBar.svelte:157-159, left untouched). Drops fieldset and legend (aria-label is the one name source).
- Thumb first child `<span data-part="home-mode-thumb" aria-hidden="true">`, `pointer-events:none`, absolute, width `calc((100% - 2*var(--home-mode-pad) - (var(--pill-n) - 1)*var(--home-mode-gap)) / var(--pill-n))`, left/top/bottom `--home-mode-pad`, radius `--home-mode-option-radius`, `bg-selected/30`, `border-selected`, accent underline `box-shadow: inset 0 calc(-1*var(--home-hairline)) 0 var(--home-select-bar)`. Position `transform: translateX(calc(var(--pill-i) * (100% + var(--home-mode-gap)) + var(--pill-drag, 0px)))`; `transition: transform var(--home-dur-mode-bar) var(--nexus-ease)`; `data-dragging` turns the transition off. `--pill-drag` is set through the Svelte `style:--pill-drag` directive (never `setProperty`; section "Theme-pack hooks" explains).
- Options `<button type="button" role="radio" data-part="home-mode-option" data-mode data-testid="home-mode-{mode}" aria-checked={current} aria-label={name} roving tabindex>`, `risu-focus-ring`, `min-h-11`, centred name, may wrap (MC-9688), no `truncate`. Held: `aria-disabled="true"`, `aria-describedby="{uid}-{mode}-held"`, `opacity-60`, always-`sr-only` span with that id holding `homeModeComingLater` (MC-9683; `uid = $props.id()`). Held options are NOT natively disabled (focusable and clickable so the toast runs).
- Root layout: `grid`, `grid-template-columns: repeat(var(--pill-n), minmax(var(--home-mode-option-min), 1fr))`, gap/padding/radius from `--home-mode-gap/-pad/-radius`, `relative min-w-0 select-none`, `touch-action: pan-y`, `bg-darkbg`, `border border-borderc/10`; below 768 px (`max-[767.98px]`): columns `repeat(var(--pill-n), minmax(0,1fr))`, `w-full`. Scoped `<style>` for thumb and motion (Scrubber idiom, Scrubber.svelte:266-280).
Semantics:
- Chosen model: radiogroup of radios. Reason: one-of-N visually; `aria-checked` is what TalkBack reliably speaks with "n of N". Honest costs, stated in the PR body: (i) APG radio convention moves focus and checks on Arrow; here Arrow moves focus only; (ii) activating Hybrid/Utility navigates and never checks it (forward-correct when a later ticket gives each mode its own Home, MC-9681).
- Fallback trigger (R2), decided on the S5 D-1 row, not ad hoc: switch to the button-group fallback ONLY if D-1 observes either (1) TalkBack announces "selected" (or "checked") for Hybrid or Utility after it was activated, or (2) a TalkBack double-tap on a non-held, unchecked radio option does not fire its click (Hybrid/Utility fail to open in S1). The fallback: the two non-current options become `role="button"` inside `role="group"` (markup-only, isolated; roving/Arrow code stays), and the PR says so. A held option not clicking under TalkBack is NOT a trigger (known limitation below).
- Tab order: roving tabindex, one tab stop (current 0, others -1; while focus is inside, the focused option is 0; focus leaving resets to current).
- Keys: ArrowLeft/Right/Home/End move FOCUS only over every option including held; Enter and Space are native button clicks; Escape none.
- `activate(entry)` rules (R3, MC-9686): (1) current option: return at once, no state change, does NOT touch `lastActivationAt`. (2) otherwise if `Date.now() - lastActivationAt < settle` (settle from `--home-mode-settle`, 400 ms): ignored, and an ignored call does NOT restart the window. (3) otherwise `lastActivationAt = Date.now()`, then navigable: `void openUtilityEntry(mode)` with a `pending` re-entry guard; held: `dismissToast(lastHeldToastId)` then `lastHeldToastId = postToast({kind:'info', cue: null, text: language.homeModeHeldToast(name)})` (toastHost.svelte.ts:1094; info is timed and announced politely, live region ToastHost.svelte:310). So the settle covers navigable and held activations from every origin (pointer, key, AT, drag release), and a quick second tap on another held mode shows no toast (MC-9686).
- Reduced motion: scoped CSS as Scrubber.svelte:279-280: `@media (prefers-reduced-motion: reduce){ :global(html:not(.rm-off)) ... }`, `:global(html.rm) ...`, `:global(html[data-low-power]) ...`, `:global(html.nexus-low-power) ...`; thumb `transition: none`.
- Pack safety: drag maths read option rects, never the thumb (SAFE tier, registries/home.ts:97). The selected option keeps `font-bold text-textcolor` so state survives a hidden thumb.
Runtime tokens (src/styles/home-tokens.css `:root, [data-own-scheme]`, values byte-equal to reference/home/home-tokens.css first :root block; guarded by homeTokens.test.ts): `--home-radius-8: 24px`, `--home-mode-option-min: 84px`, `--home-mode-pad: 3px`, `--home-mode-gap: 2px`, `--home-mode-radius: var(--home-radius-8)`, `--home-mode-option-radius: var(--home-radius-7)` (exists), `--home-dur-mode-bar: 180ms`, `--home-mode-settle: 400ms`, `--home-tap-slop: 10px`. No colour token, no color-mix, no `--risu-theme-`. The coder checks values against the reference by running the test and fixes the runtime file, never the reference.
Census edits: add `'home-mode-option'`, `'home-mode-switch'`, `'home-mode-thumb'` (sorted, that file's quote style) to `HOME_PART_NAMES`; add `src/lib/UI/Home/HomeModeSwitcher.svelte` to the `'--nexus-ease'` entry of `SHARED_TOKEN_CONSUMERS` (run sharedTokenConsumers.test.ts, it prints the expected constant). `min-h-11` gives the 44 px floor (no `--nexus-touch` read).
HomeTopBar re-key: see "HomeTopBar focus restore".

### Stage S3: touch drag
File HomeModeSwitcher.svelte only (+ new HomeModeSwitcher.drag.svelte.test.ts). Wires `createPillGesture` to the track through `onpointerdown/-move/-up/-cancel` on the track (bubbled from the options).
State machine (touch only; mouse and pen never enter it and use click):
- idle -> `pointerdown` (pointerType touch, `gesture.down` true): record id, startX/Y, read slop and centres lazily. NO `setPointerCapture`, NO `preventDefault` (a plain tap still yields a native click on the option; TalkBack double-tap also arrives as click). Implicit touch capture keeps the pressed option as the target of the session's move/up/cancel even when the finger leaves it; they bubble to the track and are filtered by the session id. A second pointerdown while active returns false; its moves/ups are ignored by id.
- pressed -> `pointermove` same id: `dragStarted(dx, dy, slop)`, slop from `parseCssPx(--home-tap-slop)` -> dragging: measure option centres once (`getBoundingClientRect` per option), set `data-dragging`, set the `--pill-drag` state value (`clampCentre(x) - centres[currentIndex]` px) on every move through the `style:--pill-drag` directive; mark `swallowClick = true`. The nearest option gets `data-near` (text colour only).
- dragging -> `pointerup` same id: `idx = nearestIndex(x, centres)`; end session (clear drag state, remove window listeners); schedule `swallowClick` clear (see below); `activate(entries[idx])` (R3 rules: current: nothing; navigable: open without awaiting; held: toast). The thumb animates back as soon as `--pill-drag` clears; the open confirm is modal so the thumb does not wait for it (declined: nothing to undo).
- Trailing click after a drag (R3 consequence): a drag that ends on the current option does not start the settle, so a trailing native click on the option that was pressed (a click fires on the implicit-capture target) would activate it. Fix: after any session that reached `dragging`, `swallowClick` stays true until the first `click` on the track consumes it (capture-phase handler: `stopPropagation`, reset, return), cleared otherwise by a 100 ms timer started at pointerup and by the next pointerdown. Abort paths (cancel, blur, visibility, destroy) clear it at once (no click follows a cancel). Keyboard clicks (Enter/Space) arrive long after the timer and are never swallowed. The settle remains the second line (release activation then the click on the same option within 400 ms is ignored by rule 2).
- `pointercancel`, `visibilitychange` hidden, window blur, component destroy ($effect cleanup) -> abort: no activation, no toast, thumb returns. The component registers NO `lostpointercapture` or `gotpointercapture` handler: a capture event is never a session signal (Gate 1 finding 1). Window-level listeners exist only while a session is active and are removed at its end.
- Fallback if D-4 shows moves are lost when the finger leaves the pressed button (implicit capture not honoured): call `setPointerCapture(id)` on the pointerdown target itself (the option, `event.target.closest('[data-part=home-mode-option]')`, the Scrubber precedent: Scrubber.svelte:168, :259), never on the track; the no-abort-on-capture-event test still holds. Changing to that is a small S3 amendment and the PR says so.
- Vertical page scroll: `touch-action: pan-y` on the root; a vertical-dominant first move lets the browser scroll and sends `pointercancel` (abort).
- Remount mid-drag (wide<->mid) = destroy = abort; the new instance is idle. Long press without movement: no-op (`select-none`, `-webkit-touch-callout:none`).
Device risk: first-segment drag near the left screen edge may trigger system Back (then `pointercancel`, thumb returns; acceptable).

### Stage S4 (PC rows, device-runner subagent) and S5 (Note 9 rows, own session asks per live-checks rules): see "Device and PC rows".

## Expected files
S0: src/lang/en.ts, cn.ts, de.ts, es.ts, ja.ts, ko.ts, vi.ts, zh-Hant.ts.
S1: src/lib/UI/Home/homeSwitcherPill.ts, homeSwitcherPill.test.ts.
S2: HomeModeSwitcher.svelte; HomeTopBar.svelte (selectors/typing at :63-99 only; class maps :146-165 untouched, the MC-1440 wrap comment at :143-144 updated); src/styles/home-tokens.css; src/ts/themePack/areaParts.ts; src/ts/themePack/sharedTokenConsumers.ts; tests HomeModeSwitcher.svelte.test.ts (rewrite), HomeShell.layout.svelte.test.ts (T-S6-46 selector), HomeTopBar.tasks.svelte.test.ts (T-S6-61 selector + F-1/F-2), src/styles/tests/homeTokens.test.ts (+H-1).
S3: HomeModeSwitcher.svelte; new HomeModeSwitcher.drag.svelte.test.ts.
Unchanged by design: homeSwitcher.ts and its test, firstRun/firstRunChoices.test.ts, hybridEntry.ts, registries/home.ts, reference/home/home-tokens.css, docs/design/**.

## Invariants and compatibility
- Nothing writes `visibleModes`/`hideUnusedModes` or any field (A-7/A-8/DR-1 JSON-compare DBState.db). No persisted or format change; `.bin`/`.rtb` untouched; MC-175/MC-223/MC-350 unaffected.
- `switcherEntries` output drives everything; thumb index = index of `current`.
- #287: every option has explicit `aria-label` equal to the mode name and no `aria-labelledby`.
- Held options keep name + description "Coming later" + aria-disabled; no visible tag on any band (MC-9683).
- 44 px minimum option height; three options fit one row at 320, 360, 411 px (wrap allowed, MC-9688).
- Activation invariants: a tap/release on the current option is a no-op that never touches the settle; ignored activations never extend it.
- MC-3638: no new guard, invariant or protected part for packs; only census names added. The three parts already sit in registries/home.ts (`home-mode-switch`, `home-mode-option` reach tier; `home-mode-thumb` safe). packEffects G2-R8 untouched; our reduced-motion rules are component CSS.
- MC-697: patch path is the smallest coherent change; no rewrite alternative required. Gate 1's "Simpler path" (group of buttons) is advisory and unsubstantiated as a structural cause; its capture half is adopted here (finding 1). Radios are kept per R2.

## Acceptance scenarios
AS-1 S1 at 411 px: one row, Roleplay thumbed, Hybrid and Utility plain. AS-2 tap Hybrid: Utility screen opens in Hybrid (confirm when needed); Utility likewise. AS-3 S2: tap or key-activate held Hybrid: silent toast "Hybrid is coming later", polite announcement, thumb stays (toast is a pointer/keyboard path; TalkBack gets the "Coming later" description). AS-4 drag thumb to Hybrid, release: opens Hybrid, thumb slides back; confirm declined: Home stays, thumb at Roleplay. AS-5 drag to a held option, release: toast, thumb back. AS-6 drag then cancel (scroll, system gesture, second finger): nothing. AS-7 keyboard: Tab once into the group, arrows move focus over all options, Enter on Hybrid opens it. AS-8 TalkBack: each option read as mode name, radio, selected/not selected, "n of N"; held also "Coming later". AS-9 reduced motion: no slide. AS-10 layout switch keeps focus on the same option. AS-11 hidden-mode rules (two options, none) unchanged. AS-12 long ko/de/vi/ja labels wrap, never overflow or truncate. AS-13 tapping Roleplay then Hybrid within 400 ms opens Hybrid (current tap does not start the settle). AS-14 drag that starts on Hybrid and ends back on Roleplay does nothing, and the trailing click does not open Hybrid.

## Layout
- Phone band (<768): wrapper `w-full` (HomeTopBar.svelte:157), root grid `repeat(N, minmax(0,1fr))`: ~106 px per option at 360, ~92 at 320, ~125 at 411; `px-1`, 13 px text. Widest labels ja "ユーティリティ" (about 91 px at 13 px) and ko "하이브리드"/"유틸리티"; at 320 px a long one may wrap to two lines and the whole pill grows uniformly (thumb top/bottom anchored). `.home-root` already sets keep-all/anywhere wrapping (home-tokens.css:121-124). Verify PC rows at 320/360 with ja, ko, de, vi, es.
- Mid and wide (>=768): columns `minmax(var(--home-mode-option-min),1fr)`; the grid shrink-wraps inside the `flex justify-center` wrappers (:158-159), equal columns, about 262 px minimum for 3. Mid wrapper keeps its `-ml-10` centring maths (MC-1403/1415/1440); the old two-row wrap case cannot occur (comment updated).
- Wide placement stays the middle auto track (:154). `hasSwitcher` (:35-38) still gates the phone/mid row.
- Tablet check at 768, 1024 (docked sidebar open, MC-1414), 1280 (WIDE_BAR_MIN 1248), 1480. Tab S9 is asked only if the maintainer wants it.

## HomeTopBar focus restore
Current: `rememberSwitcherFocus` accepts only `HTMLInputElement` named `home-mode` (HomeTopBar.svelte:67-72); restore queries `input[name="home-mode"]:enabled` (:96). New: remember `target instanceof HTMLElement && target.matches('[data-part="home-mode-option"]')` and its `dataset.mode`; restore queries `[data-part="home-mode-option"]` in `switcher` and matches `dataset.mode`. Drop `:enabled`. Keep unchanged: forget on focusout with relatedTarget, the same-task body check (:74-85), the `activeElement === body` condition, `preventScroll`. The component syncs roving state from `onfocusin`.
Carry-over tests: T-S6-61 (HomeTopBar.tasks :585-662) selector becomes `button[data-part="home-mode-option"][data-mode="rp"]`, every assertion stays. T-S6-46 (HomeShell.layout :1124-1136): `modes()` reads the `data-mode` list of `[data-part="home-mode-option"]`; expected arrays unchanged. New F-1/F-2: focus Hybrid via ArrowRight (and a held option) then widen: same option focused in the remounted row.

## Theme-pack hooks
Parts: `home-mode-switch` (reach), `home-mode-option` (reach), `home-mode-thumb` (safe). `home-modes-wrap` is not added. Tokens consumed: `--home-mode-pad/-gap/-radius/-option-radius/-option-min`, `--home-dur-mode-bar`, `--home-mode-settle`, `--home-tap-slop` (bounds 6-16 px, registries/home.ts:178), `--home-select-bar`, `--home-hairline`, `--nexus-ease`.
Pinned lists and tests to run: (1) `HOME_PART_NAMES` (areaParts.ts:118-127) and homeParts.test.ts (prints the expected list; parts must be static string literals in markup). (2) `SHARED_TOKEN_CONSUMERS` and sharedTokenConsumers.test.ts. (3) src/styles/tests/homeTokens.test.ts, darkBase.test.ts, homeColourRoles.test.ts, homeBase.cascade.test.ts, tokenReference.test.ts T1. (4) packEffects.test.ts E7 and G2-R8 (a `[data-part="home-mode-thumb"]{transition:all 4s}` pack rule is still rejected); areaParts.test.ts. Run `src/ts/themePack` and `src/styles/tests` whole.
darkBase.test.ts trap (finding 5): it scans every non-test .ts/.svelte outside src/styles for `setProperty(`, `.cssText` or `style="--x:` and takes each `--name` within the next 240 characters; a domain name (any `--home-*`) found there fails "unclassified block" unless an ALLOW row exists. Rules for the coder: no `setProperty` or `.cssText` anywhere in the component; `--pill-n/-i/-drag` go through `style:` directives; the reads of `--home-tap-slop` and `--home-mode-settle` use `getComputedStyle(track).getPropertyValue(...)` (not a match for the scan regex), and no comment names a `--home-*` token within 240 characters after a `setProperty(`. darkBase.test.ts is part of the S2 and S3 run list.
No test may assert anything about all packs (MC-3638).

## i18n
One key `homeModeHeldToast(mode)` (S0); localeParity covers the 8 locales; existing `homeModeComingLater`, `homeModeSwitcherLabel`, `settingsShellModesName*` reused.

## Required tests
Classes: R = regression reproducer (fails on base f75cdc942 on a real assertion about the intended defect); G = compatibility guard (may pass before and after); S = specification test of new structure or module (fails on base only because the structure/module is absent, so it is NOT a reproducer); D = diagnostic. Helper tests are S. All DESIGNED, NOT DEMONSTRATED. jsdom has no layout or real pointer capture: component tests use mocked `getBoundingClientRect` and dispatched `PointerEvent`s bubbling from an option (as Scrubber.svelte.test.ts and ShellChatList.drag.svelte.test.ts do); mocked success does not prove native behaviour.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| L-1 | `homeModeHeldToast('X')` contains 'X' in all 8 locales; localeParity passes | G | key absent on base; new-key guard | language object |
| P-1 | nearestIndex: centres [60,170,280]; 100->0, 120->1, 400->2, -50->0, tie->lower, empty->-1, unequal widths | S | module absent | numbers |
| P-2 | clampCentre bounds | S | module absent | numbers |
| P-3 | dragStarted: 10 exactly not started, 11 started, vertical-dominant not | S | module absent | numbers |
| P-4 | nextFocusIndex wrap, Home, End, count 2, unknown key | S | module absent | numbers |
| P-5 | parseCssTime/parseCssPx incl. '0.4s', '', 'x' | S | module absent | strings |
| P-6 | gesture: touch only, second id ignored, tap vs release, cancel resets, up without down null | S | module absent | events |
| P-7 | activationOf current, navigable, held | S | module absent | entries from `switcherEntries` |
| A-1 | radiogroup labelled `homeModeSwitcherLabel`; options are `button[role=radio]`, count equals entries | S | no `[role=radiogroup]` on base | DBState modes, page mode store2 |
| A-2 | aria-checked true only on rp; held: aria-disabled, describedby resolves to sr-only "Coming later" on every band, no visible tag text | S | no role=radio nodes on base | S1 and S2 states |
| A-3 | every `[role=radio]` has non-empty `aria-label` equal to the mode name and no `aria-labelledby` (direct query, not `controlName`, which special-cases only `input[type=radio]`, a11yNames.test-helpers.ts:11) | G | #287 name-level; old input form passes on base, new selector | DOM |
| A-4 | one tab stop (tabindex 0 on rp); ArrowRight/Left/Home/End move focus over all options incl. held; aria-checked unchanged; openUtilityEntry not called | S | no roving or key handler on base | KeyboardEvent |
| A-5 | two mounts: description ids unique | G | passes on base | two mounts |
| A-6 | one entry renders nothing; two entries two options; follows DBState swap; hidden rules | G | passes on base | existing cases |
| A-7 | click current rp: no call, no write | G | passes on base | JSON compare of DBState.db |
| A-8 | click Hybrid / Utility (S1): `openUtilityEntry` once with 'hybrid'/'utility', rp stays checked, no write | G | passes on base | mocked hybridEntry |
| A-9 | click held (S2): no open, one toast with `homeModeHeldToast(name)` visible, same text in `toastHost.polite`, toast `cue` null (no sound sink call), rp checked, no write | R | base held radios are disabled, no toast | `resetToastHostForTests()`, sound sink spy |
| A-10 | two navigable clicks inside 400 ms: one open; after 400 ms: two | R | base opens twice | fake timers |
| A-11 | held Hybrid then held Utility after 400 ms: one toast visible, previous dismissed | R | no toast on base | toast list |
| A-11b | held Hybrid then held Utility inside 400 ms: second ignored, one toast (MC-9686) | R | no toast on base | fake timers |
| A-14 | click rp (current) then click Hybrid 100 ms later: Hybrid opens once (current tap does not start the settle) | G | passes on base (separate controls); guards the R3 rule, killed by M7 | fake timers |
| A-12 | data-part switch, option x N, thumb present; thumb aria-hidden; `--pill-n`, `--pill-i` set | S | none on base | DOM |
| A-13 | slop and settle read from the track: inline `--home-tap-slop:20px` on the track makes a 15 px move not a drag; `--home-mode-settle:0ms` allows two clicks | R | base has no such read | inline style on track |
| A-15 | source guard: component `<style>` holds the four reduced-motion selector forms and `touch-action: pan-y`; no `truncate` on options; no `setProperty(`/`.cssText` in the component | G | weak text scan, labelled so | readFileSync |
| H-1 | runtime home-tokens declares the nine names with registry values | S | names absent on base | postcss as in homeTokens.test.ts |
| F-1/F-2 | focus remembered and restored to the same option (Hybrid, held) across wide<->mid | R | base remembers only `input[name=home-mode]` | HomeTopBar.tasks harness |
| T-S6-61, T-S6-46 | existing, selectors re-keyed | G | pass on base in old form | existing |
| DR-1 | touch drag rp->Hybrid release: open('hybrid') once, `data-dragging` cleared, `--pill-drag` removed, rp checked, no write | R | base has no drag | mocked rects, touch PointerEvents bubbling from the rp option |
| DR-2 | jitter <= 10 px, up, click on the pressed option: no drag state, one open via click | G | passes the click part on base | same |
| DR-3 | release between segments resolves to nearest centre (unequal mocked rects) -> Utility | R | no drag on base | same |
| DR-4 | release over held: no open, one silent toast, thumb back | R | same | same |
| DR-5 | drag out and back to rp, release: nothing, no toast | R | same | same |
| DR-6 | pointercancel mid-drag: no action, thumb back, `data-dragging` cleared | R | same | same |
| DR-6b | a `lostpointercapture` (and a `gotpointercapture`) dispatched at an option button while a session is active does NOT abort: the drag continues and the release still opens Hybrid; events after pointerup are ignored | R | no drag on base | same |
| DR-7 | second pointer id down/move/up during drag ignored | R | same | same |
| DR-8 | mouse and pen moves never set dragging; click works | R | same | pointerType |
| DR-9 | unmount mid-drag: no action; window listener add/remove balance; later events throw nothing | R | same | unmount() |
| DR-10 | openUtilityEntry resolves false: thumb at rest, rp checked, a second drag works | R | same | mock false |
| DR-11 | press on Hybrid option, drag past slop, release over Roleplay (down and up on the same captured option target), then the trailing click on Hybrid: no open, no toast (swallow); a keyboard click 500 ms later opens | R | no drag on base | fake timers, click dispatched on the Hybrid option |
| DR-11b | press on Hybrid, drag out and back, release over Hybrid, trailing click inside 400 ms: exactly one open | R | same | fake timers |
| DR-12 | vertical-dominant moves never start a drag | R | same | PointerEvent |
| DR-13 | visibilitychange hidden mid-drag aborts; window blur aborts | R | same | document/window events |
| DR-14 | `setPointerCapture` is never called by the component (spy on the track and options) during tap and drag | G | passes on base trivially; documents the R1 decision | spy |

## Mutants to kill
Each applied once in a scratch copy; the named test must fail.
M1 arrows skip held options -> A-4. M2 arrows also activate -> A-4. M3 held click opens Utility -> A-9. M4 held click posts nothing -> A-9. M5 toast kind 'error' (assertive) -> A-9. M5b toast posted without `cue: null` (default info cue) -> A-9 (sound spy). M6 settle removed -> A-10, A-11b, DR-11b. M7 a click on the current option starts or restarts the settle -> A-14 (and DR-11 timing variant). M7b settle applies to navigable only (held exempt) -> A-11b. M7c ignored activation restarts the window -> A-10 (third click at 450 ms after first must open). M8 `aria-checked` follows the last activated option -> A-2, DR-1. M9 aria-label dropped -> A-3. M10 held loses aria-disabled or describedby -> A-2. M11 drag release over navigable does not open -> DR-1, DR-3. M12 release over held opens -> DR-4. M13 pointercancel activates -> DR-6. M14 second pointer accepted -> DR-7. M15 mouse enters drag -> DR-8. M16 slop 0 -> DR-2, P-3. M17 floor(x/width*N) instead of centres -> P-1, DR-3. M18 no abort on destroy -> DR-9. M19 a `lostpointercapture` or `gotpointercapture` handler that aborts the session (the Gate 1 finding 1 defect) -> DR-6b. M19b a `setPointerCapture` call added on pointerdown or drag start -> DR-14. M20 thumb omitted from HOME_PART_NAMES -> homeParts.test.ts; omitted from markup -> A-12. M21 focus restore selector reverted to the input -> T-S6-61, F-1. M22 drop `uid` from description ids -> A-5. M23 roving all options tabindex 0 -> A-4. M24 token block removed from runtime css -> H-1. M25 reduced-motion block removed -> A-15 (weak text scan; device D-8 is the real check). M26 trailing-click swallow removed -> DR-11. M27 swallow never expires (flag outlives 100 ms) -> DR-11 keyboard-click tail. M28 slop/settle read from `document.documentElement` instead of the track -> A-13. M29 `setProperty('--pill-drag'...)` used -> A-15, darkBase.test.ts when a `--home-*` name is within 240 characters.

## Device and PC rows
Rules from live-checks.md "Device and PC checklist" travel in the PR session's own device brief (adbg guard, Note 9 STOP rules, synthetic data, TalkBack settings recorded and restored; Fold 7 never; Tab S9 asked only).
Note 9 (S5): D-1 TalkBack (#287 N3 re-run): each option name, "radio button", selected/not selected, position; held adds "disabled" and "Coming later"; record whether double-tap on a held aria-disabled option fires a click (accepted limitation: the description carries the information). Record the two fallback-trigger observations (selected after activation; double-tap on a non-held radio not clicking) and decide the fallback from them alone. D-2 thumb drag vs vertical page scroll. D-3 left-edge system Back gesture on a drag from the Roleplay thumb. D-4 snap and cancel, and capture survival: a drag from the Roleplay option survives past the 10 px slop and past the first segment boundary, with the finger leaving the pressed button (no explicit capture); release over Hybrid opens it; over a held option toasts silently; interrupt with a second finger and with a scroll. If moves are lost when the finger leaves the button, apply the capture-on-the-pressed-option fallback (S3) and re-run. Also on D-4: after dragging from Hybrid back to Roleplay, the trailing click does not open Hybrid. D-5 360 px fit in ko (and ja if a locale switch is cheap): wrap allowed, no overflow. D-6 Hybrid with confirm declined: thumb at Roleplay, Home intact. D-7 focus after rotation/band change. D-8 reduced motion (Android remove animations and the in-app setting): thumb jumps. D-9 Home toast visible and not hidden under the pill.
PC rows (S4, browser at 320, 360, 411, 768, 1024, 1480, plus 1280 and docked-sidebar 1024): one row, 44 px floor, thumb under Roleplay, no horizontal scroll, labels in en, ko, ja, de, vi, es, zh-Hant at 320 and 360; three placements centred as before; two-entry and S2 states; keyboard path; mouse click; touch-emulated drag via CDP touch events (proves logic, not Android arbitration); a hidden-thumb pack keeps the selected option bold.

## Mockup in words
411 px before: a left-aligned row of three separate bordered tiles ("Roleplay" highlighted with a radio dot), about 330 px used, uneven widths. After: one full-width 44 px capsule (radius 24 px) in darkbg with a faint border; three equal segments of about 125 px; a slightly inset selected-tinted thumb with an accent hairline underline under bold "Roleplay"; "Hybrid" and "Utility" plain secondary-colour text; no dots, no tags; held options dimmed. Dragging slides the thumb with the finger; release returns it in 180 ms.
1480 px before: three tiles centred in the middle track, about 380 px wide, held ones with a visible "Coming later" tag. After: one capsule about 262 to 330 px wide in the same middle track, side tracks unchanged; same thumb; hover tints option text; mouse click only.

## Risks and trade-offs
- Radio semantics that navigate (R2 fallback trigger named). - Held options exposed as disabled to TalkBack may not click (known limitation, PR line: "The held-mode toast is a pointer and keyboard path; TalkBack users get the 'Coming later' description on the option"). - Capture-free drag depends on implicit touch capture (D-4; fallback named). - R3 needs the one-shot click swallow after a drag (tested DR-11, M26/M27); a 100 ms timer is the one timing constant it adds. - Left-edge back gesture (D-3). - `touch-action: pan-y` vs WebView; fallback `none` on the thumb only. - Census edits pinned (small). - 320 px ja wrap grows the pill (MC-9688). - Runtime tokens duplicated from the reference by design; homeTokens test is the drift guard. - Colours stay Tailwind names; a pack recolours through home-roles.css. - Opus not needed; no critical contract.

## Finding dispositions (Gate 1 on v1; the verdict is [REJECT], finding 1 blocking)
| # | Finding | Disposition |
|---|---|---|
| 1 | BLOCKING: `setPointerCapture` on the track transfers capture, `lostpointercapture` aborts every drag on the first post-slop move | FIXED (option a, simplest form per R1): no explicit capture; no capture-event handler; session filtered by pointerId; DR-6b (capture events at an option do not abort; mutant M19), DR-14 and M19b guard against reintroducing capture; D-4 row extended with slop-and-boundary survival; fallback = capture on the pressed option, never the track. G-13/M19 (old capture test) dropped. |
| 2 | held aria-disabled and TalkBack click delivery | ACCEPTED LIMITATION. PR-body line: "The held-mode toast is a pointer and keyboard path; TalkBack users get the 'Coming later' description on the option (MC-9683)." AS-3 and D-1 carry the wording. |
| 3 | radiogroup of radios that navigate; fallback trigger; direct `[role=radio]` aria-label test | FIXED: radiogroup kept (R2); fallback trigger named in S2 (selected-after-activation or non-held radio double-tap not clicking); PR states both costs (Arrow focus-only, never checked); A-3 queries `[role=radio]` directly. |
| 4 | read tap-slop and settle from the track, not documentElement | FIXED: `getComputedStyle(track)`; A-13 (inline token on track) and mutant M28. |
| 5 | darkBase.test.ts 240-character scan trap | FIXED: `style:` directives only, no `setProperty`/`.cssText`, token reads via `getPropertyValue`; darkBase.test.ts named in the run list; A-15 guard and M29. |
| 6a | G-x ids collide with class G | FIXED: drag tests renamed DR-x. |
| 6b | A-1/A-2/A-4/A-12 are specification tests, not reproducers | FIXED: relabelled class S (as are P-x and H-1); a new class S is defined in "Required tests". |
| 6c | G-2 is a guard | FIXED: DR-2 class G. |
| 6d | G-11 fixture: down and up on the same option | FIXED: DR-11/DR-11b press and release on the same captured option target. The consequence of R3 (a drag ending on Roleplay no longer starts the settle) is handled by an explicit one-shot trailing-click swallow, tested by DR-11 and killed by M26/M27. Settle remains the second line. |
| 6e | does a tap on the current option restart the settle | FIXED (R3, MC-9686): no; it is a no-op that neither starts nor restarts the window, and ignored activations do not extend it. Rule stated in S2 `activate`; A-14 (guard; passes on base, stated), M7/M7b/M7c kill the variants, A-11b covers MC-9686 for held modes. |
| 7 | stale OPEN header / open item 1 | FIXED: header now STATUS: GATE 1 PASSED ([REJECT] round 1, [EDITORIAL] round 2; amendments below are binding); MC-9685 recorded as `cue: null`, asserted by A-9 and M5b. |

## Premises
REOPENED this revision: HomeModeSwitcher.svelte (current source, 67 lines); toastHost `cue` option (toastHost.svelte.ts:56, :610: `cue: null` is silent, default is the kind); darkBase.test.ts scan (:208-220: 240-character window after `setProperty(`/`.cssText`/`setAttribute('style'`); MC-9680..9688. INHERITED FROM GATE 1 (it reopened them in source, finding list "Premises re-opened"): postToast/dismissToast exports and polite live region, reduced-motion idiom, HomeTopBar remember/restore code, census lists, runtime vs reference tokens, a11yNames helper. INHERITED FROM v1/SIZING: hybridEntry, switcherEntries, mount sites, Scrubber pattern, design CSS parts. INHERITED, NOT REOPENED: #287/#690 history; Android WebView pointer behaviour (the capture-free drag and the click target after a captured touch gesture are REASONING, to be settled by D-4); jsdom pointer-event usability rests on existing repo tests, not a run. The claim that a trailing click lands on the pressed option after implicit capture is the assumption behind DR-11; if D-4 shows the click lands elsewhere (common ancestor), the swallow is harmless and DR-11 still guards the jsdom contract.

## Open items
1. None blocking. The toast-sound question is closed (MC-9685).
2. For Gate 1 to challenge: the R3-driven one-shot click swallow (S3); it is the only added mechanism relative to v1.
3. Optional, recommend not now: `data-part="home-modes-wrap"` on the HomeTopBar wrapper (one more census name, no behaviour).
4. For the Orchestrator: no location survey needed.

Artifacts: this file. Gate reports: gates/gate1-r1.md, gates/gate1-r2.md; grilling list gates/grill.md; mockup mockup.html with mockup-411.png and mockup-1480.png.

## Gate 1 amendments (binding; orchestrator rulings on gates/gate1-r2.md, 2026-12-08)
Every implementation brief pastes these as a numbered checklist; the hand-back answers each as met / not met / amendment requested, and Gate 2 checks the table against the diff.
1. (r2 finding 1) A DR test that asserts the absence of an action (DR-5, DR-6, DR-7, DR-8, DR-9, DR-12, DR-13) first asserts the positive mid-drag precondition (`data-dragging` set after a qualifying move, thumb offset non-zero) before the abort or ignore step, so it fails on f75cdc942 and kills M13/M14/M15/M18; otherwise it is labelled G. A-13 and A-9 are class S. F-1/F-2 focus the Hybrid and held options with `.focus()`, not ArrowRight, so they fail on the real base defect (the focus memory accepts only `input[name="home-mode"]`).
2. (r2 finding 2) M6 (settle removed) is killed by A-10 and A-11b only; DR-11b is removed from M6's list.
3. (r2 finding 3) A pointerdown with a different pointerId while a session exists whose pointer is no longer down resets that session (and clears the trailing-click swallow) before being handled; abort on blur or visibility change stays. Add a helper test: stale session plus a new pointerdown starts a fresh session.
4. (r2 finding 4) The trailing-click swallow clears on the next pointerdown of any pointerType (mouse, pen, touch), including pointerdowns `gesture.down` does not accept.
5. "Gate 1 round 2 should look hardest at" in the Summary and open item 2 are historical: round 2 found no defect in the swallow or the capture-free drag.
