# #1234 follow-up plan (final): cheaper card bodies for Expand all (Tier 2, Gate 1 input)

Base: origin/main 9458284e1 (contains #1285), worktree `.claude/worktrees/1234-plan`, read-only. Inputs: Appendix A (profile) (PC 1x trace and stub experiments, Note 9 profile re-read), the draft plan and the grilling list (session scratch, not committed), the settled decisions A1-A4 (MC-7450..7453) and the orchestrator rulings, STAGE_HANDOFF #1234, `Agents/mc/1234.md` (MC-7120..7123), Findings phone-batch-c section 2, Findings 1234-pc-trace. No sizing packet named; premises are marked REOPENED or INHERITED below.

## Summary
- The stall is per-body cost, not staging order: a body is 15 ms busy at PC 1x (Note 9 about 46-58 ms) and the stager already mounts one body per frame. Constants alone cannot reach MC-7120.
- Stage 1 (one PR): (a) a card-body-only "colour pending" state keeps `LongTextOverlay` and the overlay/check timers out of an Expand all body until a later stage of the same stager; focus or reveal into a pending field colours that field at once; (e) `SYNC_BODIES` 4 to 1. Not chosen: (b) `fit()` replacement, (c) selected-option selects, (d) body split (Stage 2 only after a recorded Note 9 miss).
- INFERENCE, margin: PC 1x body 15.0 to about 9.7 ms (E6, -35%); Note 9 body about 46 to about 30 ms; first task = X + 30 ms (X, the 112-card open flush, unmeasured: 0..65 ms); largest gap about 30-95 vs 120; second gap about 60-100 vs 100 (thin). Not proven; the Note 9 row decides.
- Settled by maintainer (A1-A4 (MC-7450..7453) A1-A4): colour later on Expand all only; pending rules; SYNC 1; PC 6x clause becomes diagnostic (MC-7120 amended by a new entry the session writes).
- Persisted/dirty-tracking/format contracts touched: none expected (display-only state; no write path, port, controller or `fieldFlush` change).
- Stage 0 is not a gate: it is the first PC diagnostic step of the Stage 1 session.
- No open product questions remain.

## Settled decisions (A1-A4 (MC-7450..7453), binding)
- A1: plain text first, colour plus problem rows/marks in a later pass (up to about 2 s after the last body), Expand all only. Single-card open, add, move and every other form unchanged. Never a false "0 problems" before the check ran.
- A2: focus OR reveal/search/problem jump into a pending field colours that field at once; low power exactly as today (no colour step added; the flip only clears the flag); hidden page or held drag: the field stays plain and editable until colour resumes, no timeout, no warning; no AT announcement and no AT difference.
- A3: `SYNC_BODIES` 1; longer total finish accepted.
- A4: PC 6x <= 50 ms clause of MC-7120 is DIAGNOSTIC only (record before/after); acceptance is the Note 9 row (largest gap <= 120 ms, no second gap > 100 ms). A new MC entry in `Agents/mc/1234.md` amends MC-7120.
- Orchestrator rulings: a theme pack that restyles the textarea colour sees plain text in the pending window: EDITORIAL known limitation, no guard (MC-3638). Revised-bar options A/B/C stay a maintainer choice after a recorded Note 9 miss.

## Requirements and scope
R1. Expand all on the 112-item R12-P1 template meets, on the Note 9: largest rAF gap <= 120 ms, no second gap > 100 ms. PC 6x numbers are recorded, not gated (A4).
R2. Smallest first-paint cost per body without losing what the user needs at first paint (type select, name, textarea with text and height, role select).
R3. Nothing outside the card bodies changes behaviour. LongTextField has 25 call sites in 17 Studio files (grep `<LongTextField`, COMPLETE). Two (the card's text and inner-format fields, `cbsAssist={false}`) get the new state; the new prop defaults to off, so the other 23 are untouched by construction.
R4. Pending is Expand-all-only (A1): a card opened by toggle, add or move, and every non-Studio-card field, mounts coloured at once as today.
R5. A pending field never shows a positive "no problems" claim: until the check has run it shows no problem rows, no count, no marks, no `aria-describedby` for problems.
Out of scope: Collapse all (MC-7122), the V1 trigger editor, tuning of the 8 non-plain card types, theme packs, every storage contract.

## Approach and stages

### Why this set (PC 1x i9, per body, best case; INHERITED FROM PROFILE)
| Part | PC 1x ms | Share | Decision |
|---|---|---|---|
| LongTextOverlay (mount, 2 effects, applyBox/check forced reads, 30 spans) | 5.3 | 35% | Defer (a). Largest removable part; E6 9.7 vs E0 15.0. |
| fit() first sizing | 1.4 (no overlay) to 3.5 | 9-23% | Keep. After (a) about 1.4 of 9.7; stubs left the textarea unsized so a replacement gains below 1.4 (INFERENCE). |
| Rest of form (3 selects/17 options, input, labels, 2 icon buttons, paint) | about 8.3 | 55% | Not split; floor. |
| Forced reads | 0 net | moved cost | Not a goal; most vanish with the overlay. |

### (a) Defer the overlay (source REOPENED: LongTextField.svelte, LongTextOverlay.svelte, LongTextProblems.svelte, StudioPromptItemCard.svelte, StudioPresetTemplate.svelte, frameStager.ts)
- LongTextField gets a display-only prop `colourPending` (default false) and a local `colourForced` ($state, false). `colourReady = !colourPending || colourForced`; `overlayDrawn = showOverlay && colourReady`. The `{#if showOverlay}` overlay mount, the textarea `style:color` and `class:caret-textcolor` all key on `overlayDrawn` (the last two as `overlayDrawn && overlayState === 'on'`).
- TRAP (source): today the textarea is transparent whenever `showOverlay && overlayState === 'on'`. With no overlay the text would be invisible. One derived governs all three bindings (mutant M2).
- Timers: `touchSchedulers()` (first `syncValue`) and the mount effect `if (!lowPowerOff) overlaySchedule.touch()` fire today 250 ms after mount. While not `colourReady` the overlay and check schedulers are not touched (token scheduler untouched: it is already inert with `cbsAssist` false). A new effect reading `colourReady` touches the check scheduler and (when `!lowPowerOff`) the overlay scheduler on the flip, so rows/marks/spans arrive after the flip with the normal 250 ms pause.
- Problems (R5, source REOPENED): `rows` starts empty, the problem count renders only when `rows.length > 0`, `LongTextProblems` renders only when rows exist, and `describedBy` adds the problems id only with rows. So an unchecked field already shows nothing; this plan keeps that and forbids introducing a "checked, none" state (no new markup, no count of zero). `runCheck` is not called while pending, so `marks` stays empty too. INFERENCE (unmeasured): the overlay and check timer tasks are a candidate cause of the 130-148 ms second gaps; Stage 0 attributes it.
- Forcing (A2): `onFocus` sets `colourForced`. `reveal(start,end,refocus)` sets `colourForced` explicitly as its first line (explicit, not only via the focus event: when the page is not focused the focus event is deferred, and `refocus?.focus()` moves focus away straight after). `jumpTo(row)` needs no change: rows exist only after the check ran, which needs colour, so a problem jump into a pending field is unreachable; it also calls `area.focus()`. `LongTextFind` calls `reveal` (search); no other caller exists (grep, COMPLETE: `LongTextFind.svelte` only; `windowHost.reveal` is a different API). Forcing does not block the jump and does not wait for the check: rows follow after the normal pause.
- Typing needs nothing: `overlayState` is already `typing` during edits and a pending field draws nothing.
- Template pacing: a second positional set `colourPending: ReadonlySet<number>` beside `deferred`, never re-mapped. `toggleAll` opening adds every newly opened position (the sync ones too) unless `motionPrefs.lowPower` is on at that moment (A2: low power adds nothing, so those fields mount exactly as today). `stageStep` keeps today's order: while any eligible `deferred` position remains it mounts the lowest body; only when none remain does the colour phase run. Colour step: if `motionPrefs.lowPower` it clears the whole colour set in one step (no per-frame work, flag only; the field's own `lowPowerOff` keeps the overlay off); otherwise it clears the lowest eligible position (`opened.has(at)`, `at < list.length`, not in `deferred`) and `flushSync()`. Return: more remain in either set. Same `createFrameStager`, same drag pause, same cancel on Collapse all/unmount (both sets reset there). `toggleOpen`, a move's destination and an added item clear their position from both sets (`undefer` extended).
- Card: new boolean prop `colourPending` passed to both LongTextField sites (text and inner format). `StudioPresetTemplate` passes `colourPending={colourPending.has(index)}` next to `deferBody`. No other card change.
- Hidden page / held drag (A2): no timer fallback is added. Phase 2 waits for rAF exactly like phase 1 (`frameStager` is rAF-only; a drag pauses by re-requesting the frame). The field stays plain, readable and editable until frames resume or until focus/reveal forces it.
- Low power (A2, grill 6): the pending flag adds no colour step and never changes what low power draws. Flip in low power: flag clears; the existing `lowPowerOff` keeps the overlay in its 'off' phase; the check scheduler is still touched on the flip so rows arrive as today (gating the check would lose today's low-power problem rows).
- Cost of a colour tick (INFERENCE): overlay mount about 5.3 ms PC 1x, about 13 ms Note 9. Under the 6 ms budget the stager may take 2 per frame at PC 1x. If a colour frame measures over the bar, call `runOverlay()` synchronously in the tick (a lever, not default).
- AT and Find (A2, grill 4): the overlay is `aria-hidden`; textarea text, tab order, count and announcements are identical before and after the tick; in-page Find matches the textarea either way. Recorded as an accepted choice: no announcement of colour arrival, no AT difference (MC-7121 already: no `aria-busy`).

### (e) `SYNC_BODIES` 4 to 1 (A3; plan-level, outside the handoff's 2..8 constant range)
First task is the only gap the stager cannot split. Measured: 184 ms for 4 bodies (Note 9, about 46 each). After (a) about 30 each: 4 give about 120 + X, 2 about 60 + X (X up to 65: borderline), 1 about 30 + X. 0 would delay the first visible body one frame for nothing. `BUDGET_MS` 6 stays (inert for bodies above 6 ms; relevant for the cheaper colour step). With one card the stager must start when either set is non-empty.

### Not in Stage 1
- (b) `fit()` via `field-sizing: content`: needs min/max-height equal to the JS cap, capNow for the handle ARIA, WebView support (Chrome shipped it in 123, from memory: INFERENCE; Note 9 WebView 154-156 per Findings), and a jsdom fallback; about 1 ms PC (INFERENCE). Stage 2 only.
- (c) Selected-option-only selects: native Android picker reads options at open; AT hears a wrong count; about 0.5-1 ms (INFERENCE, TODO(evidence)). Not proposed.
- (d) Body split into chrome then text field over two frames: halves the worst frame, costs a third set and an absent-textarea state (Tab order, `reveal` callers). Stage 2 lever only if the Note 9 body exceeds about 100 ms.
- `findScrollRoot`/`nearViewport`: moved cost (profile E2); out.
- Idle callbacks instead of a staged colour tick: 112 callbacks cluster and re-create the stall; rejected.

### Stages
- Stage 1 (one PR, `claude/1234-*`): code, tests, docs, then PC then Note 9 measurement. Its first step is Stage 0, a PC diagnostic, NOT a gate: on a scratch copy outside the repository (i) X = first-task time with 0 sync bodies minus bodies, (ii) which task types (overlay/check/token timers) share a frame with the 130-148 ms gaps (CDP trace, `v8.execute`). Results go in the PR's findings file and update the margin; they do not block code.
- Stage 2 (separate PR, only after a recorded Note 9 miss): (d) then (b), each with its own Gate 1 addendum; not designed here.

## Expected files (Stage 1)
- `src/lib/Studio/LongTextField.svelte` (prop, `colourForced`, `colourReady`, `overlayDrawn` for overlay/textarea colour/caret, scheduler gating, flip effect, `onFocus` and `reveal` force).
- `src/lib/Studio/StudioPromptItemCard.svelte` (prop plumbed to two sites).
- `src/lib/Studio/StudioPresetTemplate.svelte` (`colourPending` set, `stageStep` colour phase, low-power rule, `toggleAll`, clear points, `SYNC_BODIES`, stager start condition).
- Tests: `StudioPresetTemplate.staging.svelte.test.ts` (SYNC constant 4 to 1; C1/C2/C3/C12/C13 adjusted; new C15..C24), new `LongTextField.colourPending.svelte.test.ts`.
- Docs: `docs/design/studio/PRESET_TEMPLATE_SPEC.md` section 4.2 (CI covers `docs/design/**`), `Agents/mc/1234.md` entries by the session (including the MC-7120 amendment, A4, and the theme-pack EDITORIAL limitation). No `LongTextOverlay.svelte`, `LongTextProblems.svelte` or `en.ts` change; no storage file. Spec text states Expand-all-only and the pending window.

## Invariants and compatibility
1. CBS colour parity once drawn: after the colour stage the overlay content and attributes equal an immediately mounted twin's (segments, `data-overlay="on"`, transparent textarea, caret class). Guard F2.
2. Textarea height: `fit()` untouched; height identical with and without pending (the overlay never sized the textarea).
3. Focus/Tab (spec 4.9): overlay `aria-hidden`, `pointer-events-none`, no tabbable; Tab order of a mounted card identical before and after the tick; focus, selection, caret and scroll survive (same textarea node).
4. Expand all / Collapse all / Ctrl+Alt+O: labels and `aria-expanded` at once; body hidden and empty while deferred (MC-7121); no placeholder, no `aria-busy`; Collapse all cancels both phases synchronously; a second Expand all re-evaluates by position. Toggled/moved/added cards keep today's behaviour.
5. Staging never unmounts a body (positional sets, no re-map); colour never touches the body mount.
6. Drag: neither phase mounts while a drag is active. Hidden page: neither phase runs; no timer fallback.
7. Announcements unchanged.
8. Dirty tracking, ports, `createFieldWriteController`, `registerStudioField`, history, saved data: untouched (display state only). MC-175/MC-223/MC-350 unaffected; MC-697 not engaged (no Gate 1 "Simpler path" finding in this input).
9. Default behaviour of the other 23 call sites and the focus-layer field byte-for-byte as before (prop default false).
10. Low-power rules (`lowPowerOff`, motionPrefs) unchanged: pending is an additional reason not to draw, never an added colour step (A2).
11. No false zero (R5): no problem count/rows/marks and no problems id in `aria-describedby` in a pending field before the check ran.
12. Theme packs: no new guard (MC-3638); the plain pending window under a restyled textarea colour is an EDITORIAL known limitation.

## Acceptance scenarios
S1. Expand all (jsdom, 40-card fixture): first task mounts at most 1 body and no overlay; frames mount bodies in list order with no overlay; after the last body, frames mount colour in list order; queue empty at the end.
S2. A body mounted by Expand all shows readable text before colour (textarea not transparent, no overlay element, no caret class).
S3. Focus on a pending field: that field's overlay mounts at once; others stay pending; text and caret unchanged.
S3b. `reveal()` (search) into a pending field, with the textarea focus event suppressed: that field is coloured at once, others pending, jump unaffected.
S4. Single-card toggle, move destination, added item: body and overlay together at once; if done during staging the position leaves both sets (no second flip).
S5. Collapse all or a second Ctrl+Alt+O during either phase: every card closed, both sets empty, no frame left.
S6. Drag active: neither phase mounts; both resume after drop or Escape.
S6b. Hidden page / no frames: no colour mounts and no timer fallback fires (fake timers 10 s, no frames): fields stay plain and editable; the first frame afterwards resumes colour.
S7. Typed edit in a pending field, then colour tick: overlay draws the edited text; one history step; no extra write.
S8. Other call sites and ordinary mount: overlay present at first render, textarea transparent (existing expectations).
S9. Problems absent, not zero: a pending field whose text has a checker problem shows no count, rows, marks or problems id for at least 300 ms of fake time; after the flip plus 250 ms the count and rows appear.
S10. Low power on at Expand all: bodies mount with no pending flags and no colour phase (no extra frames); fields are exactly as today (overlay element in phase off, checks as today). Low power switched on mid-staging: the colour phase clears the set in one step, no overlay spans drawn, problem rows still arrive.
S11 (PC, diagnostic only, A4). Expand all at 1x on the 112-card fixture: busy ms per body (target about <= 10, E6 reached 9.7), forced layouts per body (was 3.9), largest rAF gap; at 6x record before/after only. Stage 0 results recorded here.
S12 (Note 9, the acceptance row). Expand all on the R12-P1 112-item template (recipe as in Findings phone-batch-c section 2: raw `adb input tap` on the located button, rAF sampler plus longtask observer plus mount poll): largest gap <= 120 ms and no second gap > 100 ms in 3 runs; record time to last body and last colour (INFERENCE: about 4 s plus about 2 s), Collapse all gap (record only), the Expand all label at 411 px (still owed from #1285). Build flavour (NORMAL or MEASUREMENT) named in the row; if a normal build costs nothing extra, run it once and state both.

## Required tests
Base for every "pre-fix" claim: origin/main 9458284e1 with only the new test files added. Every reproducer is DESIGNED, NOT DEMONSTRATED until it has been run against that base. jsdom proves ordering and what is mounted, never frame time. A prop the base does not know is not an import failure (svelte-check type error aside); each expected failure below is an assertion failure.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| C1/C2 (edit) | S1 first task: `mountedSet().length <= 1` | regression reproducer | base: "expected 4 to be <= 1" with the constant edited to 1 against base SYNC 4 | existing staging fixture (40 cards, real form, manual frame queue) |
| C15 | S1/S2: no mounted body holds `[data-part="studio-lt-overlay"]` until the last body is mounted | regression reproducer | base: overlay count 1 in the first mounted body; `overlays === 0` fails | staging fixture |
| C16 | colour phase after the last body, list order, one position per frame (stub `performance.now` so the 6 ms budget does not batch), queue empty at end | regression reproducer | base: no phase exists, overlay present from first mount; "overlay absent at body k" fails | staging fixture, `installFrameQueue` |
| C17 | S2: pending textarea `style.color` not transparent, no `caret-textcolor`, text present | compatibility guard (trivial on base: overlay present there); kills M2 | n/a | staging fixture |
| C18 | S3: focus of a pending textarea mounts exactly that overlay; others stay absent | regression reproducer | base: overlays already present everywhere, "others absent" fails | staging fixture, `dispatchEvent(new FocusEvent('focus'))` |
| C19 | S4: toggle, move, add during staging: body and overlay together, position removed from both sets, element identity stable after one more frame | compatibility guard for body-at-once; reproducer value is on M6 (a later frame must not re-flag) | passes on base for the observable part; kills M6 | staging fixture |
| C20 | S5: Collapse all and second Ctrl+Alt+O in body phase and in colour phase: nothing mounted, `queuedFrameCount()` 0, no later frame mounts anything | compatibility guard (extends C4) | may pass on base; kills M4 | staging fixture |
| C21 | S6: drag active mutes colour phase; resumes after Escape | compatibility guard (extends C9) | passes on base; kills M8 | staging drag helpers |
| C22 | invariant 3/5: textarea node, value, selection, scroll and focusable order identical before and after its colour tick | compatibility guard | passes on base | staging fixture, `querySelectorAll('textarea, select, input, button')` |
| C23 | S6b: no frames, fake timers 10 s: no overlay, no `checkCbs`, fields editable; one frame later colour resumes | regression reproducer | base: overlay present at mount, `checkCbs` called at 250 ms; "overlay absent after 10 s" fails | staging fixture, fake timers, module mock of `checkCbs` as the existing LongTextField tests do |
| C24 | S10: low power on at Expand all: no colour set entries, frame count equals the body count; mid-stage low power: colour phase clears the set in one step, no overlay spans, rows still arrive | regression reproducer for "no extra frames and no pending" | base: no colour phase; the "set cleared in one step" half cannot fail on base, so the base failure is the mid-stage assertion that the overlay element is absent before the flip (present on base); expected "expected null" failure on base | staging fixture plus `motionPrefs.lowPower` toggled as the existing low-power tests do |
| F1 | prop in isolation: pending field has no overlay element, textarea not transparent, schedulers silent (spy `checkCbs`/`tokenSpans`, fake timers 300 ms: neither called); flipping the prop mounts the overlay and after 250 ms spans with `data-kind` | regression reproducer | base ignores the prop: overlay present, `tokenSpans` runs at 250 ms; "overlay element null" fails | existing LongTextField setup (`mode="cbs"`, `cbsAssist={false}`) |
| F2 | parity: pending-then-flipped overlay HTML and attributes equal an immediately mounted twin's | compatibility guard (comparison is new) | passes on base trivially for the twin; kills M9 | LongTextField setup |
| F3 | default prop false: default field draws overlay at first render, textarea transparent | compatibility guard | passes before and after; kills M11 | existing assertions plus one explicit default check |
| F4 | A2 reveal: pending field, `area.focus` replaced by a no-op on the instance so no focus event fires, call `reveal(0, 3)`: overlay mounted at once, selection set | regression reproducer | base: overlay is mounted anyway (base ignores the prop), so the failing assertion is on the setup guard "overlay absent before reveal" (pending field has none on the fixed code, present on base): fails on base at that assertion, and kills M13 on the fixed code at the post-reveal assertion | LongTextField setup |
| F5 | R5/S9: pending field with a text that has a checker problem (fixture from LongTextField.svelte.test.ts problem-count test): no `studio-lt-problem-count`, no problems id in `aria-describedby`, `checkCbs` not called after 300 ms; flip plus 250 ms: count appears | regression reproducer | base: count present after 250 ms; "expected null" fails | LongTextField setup, same macro-index and problem text as the existing count test |
| F6 | low power with the field pending: flip clears the flag, overlay element in phase off, no spans, check still runs and rows arrive | compatibility guard | partly trivial on base; kills M14 | LongTextField setup with `motionPrefs.lowPower` |
| D1 | diagnostic: count `getComputedStyle`/`offsetWidth` reads in one staged frame before vs after | diagnostic | context only | staging fixture |
| P1 | PC 1x per-body busy and forced-layout count (trace), PC 6x gap before/after, Stage 0 (X and gap-cause attribution) | diagnostic (measurement, A4) | evidence only; never a gate | Appendix A (profile) method, 112-card synthetic save |
| N1 | Note 9 row S12 | acceptance measurement | before: 160.6-249.4 ms largest, second gaps 130-148 ms (phone-batch-c) | R12-P1 template |

Existing suites that must stay green: staging C1-C14 (SYNC edit only), the five other StudioPresetTemplate suites (including `StudioPresetTemplate.fields.svelte.test.ts`, whose problem-count test mounts a single card with `mountPreset(0)`: not an Expand all path, so it must pass unchanged; a failure there means pending leaked into single opens), `LongTextField*.test.ts`, `LongTextOverlay.svelte.test.ts`, `LongTextResync.svelte.test.ts`, `StudioExampleForm.svelte.test.ts`, localeParity (no key change), `pnpm check`.

## Mutants to kill (each must make the named test fail)
- M1 overlay mounts regardless of `colourPending`: C15, F1.
- M2 textarea colour/caret still keyed on `showOverlay && overlayState === 'on'` while the overlay is not drawn: C17, F1.
- M3 colour phase before bodies finish (or interleaved first): C16.
- M4 colour set not cleared / stager not cancelled on Collapse all: C20.
- M5 focus does not force colour: C18.
- M6 `toggleOpen`/move/add do not clear the colour position: C19 (identity and absence after one extra frame).
- M7 `SYNC_BODIES` back to 4: C1, C2, C3.
- M8 colour phase ignores the drag pause: C21.
- M9 flip does not touch the overlay scheduler (no spans ever): F1 span step, F2.
- M10 schedulers touched at first sync despite pending: F1, F5, C23.
- M11 prop default true or applied to other sites: F3 and existing LongTextField.svelte.test.ts transparent assertion.
- M12 colour step uses `!deferred.has(at)` wrongly (colours an unmounted body or skips a mounted one): C16 order and C3.
- M13 `reveal` does not force colour (relies only on the focus event): F4 (focus suppressed).
- M14 flip does not touch the check scheduler (rows never arrive after a flip, including in low power): F1 check step, F6, F5 post-flip count.
- M15 a timer or `setTimeout` fallback added to the colour phase: C23 (10 s fake timers with no frames must mount nothing).
- M16 low power at Expand all still adds colour entries or spends frames on the colour phase: C24.
- M17 a "checked, none" state or count of zero rendered while pending: F5 (absence of count element and describedby id).
- M18 pending checks run on first sync (positive "no problems" never rendered, but rows appear early): F5.
- Equivalent-mutant note: changing `BUDGET_MS` is behaviour-equivalent in jsdom with real `performance.now`; C16 stubs time. M14 and M18 are the two sides of the check-timing rule.

## Risks and trade-offs
1. First paint of an Expand all body is uncoloured for up to about 2 s after the last body (INFERENCE from 112 frames of about 17-40 ms). Accepted (A1). A theme pack that restyles textarea colour shows plain text in that window: EDITORIAL known limitation, no guard (MC-3638).
2. Total time to a fully finished form grows by the colour phase; total work unchanged. Accepted (A3).
3. Text-visibility trap (M2): mitigated by one derived, C17 and F1.
4. Layout shift: none expected from the overlay (absolute, no size); `LongTextProblems` rows appear later with the check (A1).
5. Overlay mount can trip `misaligned` (sticky): same exposure as today at a different moment; colour tick runs in a frame with no resize; no new risk class identified.
6. Hidden page: both phases wait for rAF; bodies stay plain and editable (A2); the first focus/reveal colours a field.
7. Margins are INFERENCE: X unknown, 130-148 ms cause unattributed; the second-gap margin may be negative. Stage 0 plus Stage 2 and a revised bar exist for that case.
8. Hardware: PC numbers are best case (i9); do not transfer absolute numbers; Note 9 row decides.
9. PC 6x is super-linear (single toggle 8 ms at 1x vs 150 ms at 6x; Expand all 15 ms/body vs 198 ms/body, 19 bodies): the 50 ms clause was unreachable by any body change (INFERENCE from those measured ratios); hence diagnostic (A4).
10. A pending field forced by focus/reveal still takes one colour-phase frame later (harmless flag clear).

## Revised-bar options if the Note 9 row misses (maintainer choice, not decided)
- A (keep): MC-7120 as written. B: largest <= 120 ms and no further gap > 120 ms after the first task. C: largest <= 120 ms and p95 of staging-window gaps <= 66 ms. Recommended order if a miss: lever (1) synchronous `runOverlay()` in the colour tick, (2) Stage 2 (d), (3) Stage 2 (b), then B only if two of three runs miss the second clause by under 25 ms.

## Premises
1. Per-body PC cost split, E0-E6 stub numbers, first-paint-needed list: INHERITED FROM PROFILE (stubs change behaviour; 2 runs each, noise 1-4 ms/body). Not re-run here.
2. Note 9 per-body 46-58 ms (40-90), first task 184 ms/4 bodies, gaps and second gaps: INHERITED FROM Findings phone-batch-c section 2.
3. Overlay mounted for every `mode="cbs"` field (`showOverlay = mode !== 'plain'`, `{#if showOverlay}`); textarea transparent while `overlayState === 'on'`: REOPENED (source).
4. Overlay and check timers start from `touchSchedulers()` and the mount effect `if (!lowPowerOff) overlaySchedule.touch()`: REOPENED. That they cause second-gap outliers: INFERENCE, unmeasured.
5. `rows` starts empty; count and `LongTextProblems` render only for non-empty rows; `describedBy` includes the problems id only with rows; `runCheck` is the only place `rows`/`marks` are set: REOPENED (LongTextField.svelte, LongTextProblems.svelte).
6. `reveal` and `jumpTo` both call `area.focus()`; `reveal` has one caller, `LongTextFind`; `jumpTo` is reachable only through existing rows: REOPENED (grep over `src/lib/Studio`, non-test files, COMPLETE for `.reveal(` of the field).
7. `lowPowerOff = lowPower && (!focused || length > WINDOW_LIMIT)`; the template does not import `motionPrefs` today (new import needed): REOPENED.
8. `nearby` only gates token counting and `requestCount` returns when `cbsAssist` is false: REOPENED (as in the draft).
9. Card has two LongTextField sites, both `cbsAssist={false}`, inside `{#if open && !deferBody}`: REOPENED (draft read; not re-read for this revision, so INHERITED FROM DRAFT for the exact line).
10. `stageStep`, positional `deferred`, SYNC 4, BUDGET 6, `toggleAll`, `toggleOpen`/`undefer`: REOPENED (StudioPresetTemplate.svelte). `createFrameStager` is rAF-only with a paused re-request: REOPENED (`src/ts/studio/frameStager.ts`).
11. 25 call sites: INHERITED FROM DRAFT (grep COMPLETE then; not re-run).
12. `StudioPresetTemplate.fields.svelte.test.ts` problem-count test mounts one card (`mountPreset(0)`): REOPENED.
13. Note 9 WebView 154-156: INHERITED (Findings 2026-11-28). Chrome field-sizing version: from memory, INFERENCE, Stage 2 only.
14. X (cost of opening 112 cards) and the cause of the 130-148 ms gaps: UNKNOWN, measured in Stage 0 (diagnostic, not a gate).
15. jsdom fires the focus event on `area.focus()` for an attached element; F4 therefore replaces `focus` on the instance: INFERENCE, to be confirmed when the test is written.

## Open items
- Orchestrator: who runs the PC trace and Stage 0 (a designer cannot run a browser) and which APK route (NORMAL vs MEASUREMENT) for the Note 9 row.
- The session writes the MC entry amending MC-7120 (A4) and records the EDITORIAL limitation; no location survey needed.
- F4's base-failure wording depends on how the fixed code exposes the "no overlay before reveal" state; it is a reproducer only in that sense and stays DESIGNED, NOT DEMONSTRATED.

Artifacts: this file only. No repository write, no git, no scratch process.

## Appendix A: body mount profile (perf-analyzer, 2026-12-04; measurement inputs of this plan)

Raw traces stay in `%TEMP%\risu-b715\t1234p\` (not committed). Experiments E1-E6 are scratch-build behaviour stubs: ranking evidence only.

### #1234 card-body mount cost: ranking of cost centres

#### Summary
1. The cost of one body is NOT script. Per body at PC 1x (i9-13900KF, best case) the frame costs about 15 ms (busy main thread): about 3-4 ms script (Svelte mount plus effects), the rest is style, layout, pre-paint and paint of about 79 elements, plus extra relayouts caused by two components.
2. Two parts of the plain-type body cost most, and both are removable without losing first paint:
   - `LongTextOverlay` (the colour copy of the text, mounted for every `mode="cbs"` field even with `cbsAssist={false}`): about 5.3 ms of 15 (35%), measured by not rendering it.
   - `fit()` auto-resize in `LongTextField` (height auto, read, set): about 3.5 ms of 15 (about 25%) while the overlay is present, 1.4 ms without the overlay.
   - Together (E5 below) the body falls from 15 ms to about 8.3 ms. The remaining about 8 ms is the other form (3 selects with 17 options, input, labels, 2 buttons with icons) and is not split further (unmeasured).
3. The synchronous layout reads the Note 9 profile highlights (`get offsetWidth` 37% and `nearViewport` 24% of the Svelte flush) are MOVED cost, not extra cost. Removing the reads (applyBox/check stubbed, findScrollRoot stubbed) left busy time per body at 14-18 ms (E1, E2). The style and layout cost lands in the frame lifecycle instead. Fixing the reads alone will not meet the bar; removing the work (overlay mount, fit, nodes) will.
4. `nearViewport` / `findScrollRoot` is a pure forced-style-recalc point: no net gain when removed at PC 1x (E2). Costs 24% of the flush on the Note 9 only because it is the first read after the DOM insert.

#### Method
- Build: detached scratch worktree of origin/main 9458284e1 (contains #1285), `vite build --minify false` (readable function names; script timing slightly slower than minified, ratios unaffected), node_modules junction, removed after. Served with `server/node/server.cjs` on 127.0.0.1:6330 from a copy of the 112-card synthetic save (srv-pr). Chrome via `launch-chrome.mjs` (proxy belt present, readback checked) on CDP 9480, viewport 411x773, cache disabled for the experiments.
- Trace: CDP Tracing (`devtools.timeline`, `disabled-by-default-devtools.timeline`, `v8.execute`, `blink.user_timing`), main thread only, window from a `SC_START` mark. Forced = UpdateLayoutTree/Layout nested under a script event. CPU profile: `Profiler` at 100 us.
- Runs: single-card toggle 1x x3, 6x x3; Expand all 1x x2, 6x x2 (6x ends after 19 bodies in a 2.5 s window, run is throttled to the end); CPU profile Expand all 1x x2 (all 112 bodies), 6x x1 (33 bodies); experiments 2 runs each.
- Hardware: i9-13900KF, best case (lower bound for the Note 9). 112 plain-type cards; fixture text about 2 KB per plain card.
- Raw files: `%TEMP%\risu-b715\t1234p\` (`trace-*.json`, `prof-*.cpuprofile`, `E*-r*.json`, `an.js`, `sum.js`, `ap.js`, `patch.js`).

#### Fixture per body (MEASURED, DOM read after Expand all)
- Plain-type body (104 of 112 cards): 79 elements: 35 span (30 are the overlay's colour spans for the 2098-char text, 5 labels/headings), 17 option (type select 12, type2 3, role 3 -- counts from the fixture), 3 select, 7 div, 5 label, 2 button, 2 svg (+5 path, 1 circle), 1 textarea, 1 input. Textarea 144 px high, body 502 px.
- Inputs per plain body: 1 text input, 3 selects, 1 textarea. No lore/variable picker is mounted until `{{`/`@@` is typed (MacroPicker only under `trigger !== null && pickerShown`, LongTextField.svelte:835). `LongTextTokens`/MacroSheet are not mounted (`cbsAssist={false}`, StudioPromptItemCard.svelte:412).
- Average over all types: about 49 nodes per body (4392 total nodes at 1 body mounted, 9909 at 112). Authornote body: 31 elements.
- Components per plain body: `LongTextField` (1) + `LongTextOverlay` (1) + `LongTextProblems` (1) + Lucide icons `Search`, `Maximize2`; effects: LongTextField 4 `$effect` + 2 `onMount` (LongTextField.svelte:617, 624, 657, 664, 670, 676), Overlay 2 `$effect` (LongTextOverlay.svelte:69, 82), 1 `use:nearViewport` action (LongTextField.svelte:744), 2 ResizeObservers in LongTextField plus 1 in Overlay (per effect run).

#### Ranked cost centres, PC 1x, per body (MEASURED unless marked)
Baseline (E0, 4 runs): busy 14.6-16.4 ms/body (mean 15.0). Style 2.0, layout 3.0-3.5 (3.9 forced layouts per body, median 21 dirty of 7543 layout objects), pre-paint 3.2, paint 1.4, hit test 0.6, script self about 3.3. All layout and style is forced (inside script); the frame lifecycle only adds PrePaint/Paint/Layerize.

| # | Cost centre | Evidence | ms/body at 1x | share |
|---|---|---|---|---|
| 1 | LongTextOverlay (mount + 2 effects + `applyBox`/`check` + RO + 30 spans) | E6 (overlay not rendered, fit kept) 9.7 vs E0 15.0 | about 5.3 | 35% |
| 2 | `fit()` textarea auto-resize (height auto, getComputedStyle, offsetHeight, scrollHeight, set height), from `syncValue` on first value | E3 vs E1: 10.7 vs 14.2; E6 vs E5: 1.4 without the overlay | 1.4-3.5 | 10-25% |
| 3 | Rest of the form: header buttons+icons, 3 selects with 17 options, input, labels, Svelte template creation, PrePaint/Paint of about 50 elements | E5 (overlay off, fit off) | about 8.3 | 55% |
| 4 | Forced style/layout READS (`applyBox` offsetWidth, `findScrollRoot` getComputedStyle, `fit` offsetHeight) | E1, E2: busy unchanged (14.2 and 15.7-20) | 0 net (moves cost) | - |

Notes: items 1 and 2 overlap (the overlay's resize observers and the fit height write feed each other), so they do not add to 100%. Item 3 is a floor, not split into selects/options/icons (TODO(evidence): one more stub experiment, e.g. 12-option type select reduced to its current value, would split it).

Experiment table (diagnostic experiments, scratch build only, busy main thread ms per body, 2 runs):
- E0 baseline: 15.1, 14.9 and 16.4, 14.6 (second batch)
- E1 `applyBox` and `check` return early: 13.9, 14.4 (layouts per body 3.9 to 2.9)
- E2 E1 plus `findScrollRoot` returns null: 20.4, 15.7 (noise; no gain)
- E3 E2 plus `fit` returns early: 10.7, 10.7 (layouts per body 2.0)
- E5 E3 plus `showOverlay` false: 8.1, 8.5
- E6 `showOverlay` false, fit kept: 8.6, 10.9
These stubs change behaviour; they are ranking evidence only.

#### Function-level profile (MEASURED, unminified build, Expand all 1x, 112 bodies, `stageStep` 947 ms = 8.5 ms/body in JS)
Inclusive, by source (chunk lines map to the components):
- `applyBox` 384 ms (LongTextOverlay.svelte:53-57; `get offsetWidth` 341 self; `overlayBoxStyle` 13) called from the overlay's two `$effect`s (:69 and :82) and from `check` (:62-67). 40% of stageStep.
- `nearViewport` -> `findScrollRoot` 241 ms self (nearViewport.svelte.ts:108-118 `getComputedStyle` loop up the ancestors; action at LongTextField.svelte:744). 25%.
- `syncValue` -> `fit` 100 ms (LongTextField.svelte:237-245, 552-561; `get offsetHeight` 97). 10%.
- Svelte template creation (`update_branch`/`create_effect`, the `{#if open && !deferBody}` branch) about 180 ms total including children, `Icon` 50 (of which `Search` 29), `LongTextField` component body 80.
- `is_dirty` 61, GC 22, `cloneNode` 25.
- At 6x (33 bodies, 1584 ms stageStep = 48 ms/body) the same three reads are about 100% of stageStep self: findScrollRoot 690, offsetWidth 661, offsetHeight 176. The 6x emulation is strongly super-linear (see limits).

#### Note 9 (existing profiles, MEASURED; minified names mapped by call-tree shape = INFERENCE)
`expand-profile.cpuprofile` (8068 ms, 112 bodies, 4 s of Expand all):
- Svelte `flush` 2320 ms = 20.7 ms/body (PC 1x is 8.5: 2.4x slower).
- `get offsetWidth` 835 ms self (36% of flush), almost all under layoutDrop chunk function `g` (line 21 col 24141) called from the two anonymous effects at cols 24555 and 24706: 444 + 409 ms. This is `applyBox` (LongTextOverlay.svelte:55) from effect 1 and effect 2/check. Shape matches the PC profile exactly.
- nearViewport chunk function `a` 557 ms self (24% of flush) = `findScrollRoot` (nearViewport.svelte.ts:108).
- `get offsetHeight` 45 ms under `Lt`/`dt` = `fit` (2%).
- Forced reads together 62% of flush (PC 1x: 65%, PC 6x: about 100%). Profiles 2 and 3 additionally show `querySelectorAll` 955-1108 ms: that is the harness poller (`read-state.js`), not the app.
- The Note 9 wall time (40-90 ms per body) vs profile flush (20.7 ms) differs because the profile counts only JS inclusive of forced work; style, pre-paint, paint and the two other frame costs sit in `(program)`: 2449 ms (30%). INFERENCE: on the Note 9 the same structure holds as PC 1x (overlay + fit + base form), scaled about 2.5x in script and more in rendering.

#### Needed for first paint of an open card vs deferrable (INFERENCE, from source and the experiments)
Needed: type select with its current value, name input, the textarea with its text and a height, the role select.
Deferrable without visible change:
- Overlay colour (`LongTextOverlay`): the textarea shows plain text without it; it can mount when the field is focused or at idle after the staged mounts (E6 -35%). `phase='typing'`/'off' already exists as a no-colour state.
- `fit()` on first value: needs a cheaper sizing, e.g. CSS `field-sizing: content` or one measure after the batch (E3 -25%). Note it is also the only thing that sizes the textarea, so the first paint needs some height.
- The 12-option type select and 3-option selects could render only the selected option until opened (17 of 79 elements; TODO(evidence): not stub-measured).
- `nearViewport` on a field whose `cbsAssist` is false: `nearby` only gates token counting (LongTextField.svelte:670); no read is needed at mount (zero net PC gain, but 24% of the Note 9 flush moves to the frame).

#### Limits and unmeasured
- PC 6x is super-linear and unreliable as a ratio: single toggle 8 ms task at 1x vs 150 ms at 6x (PrePaint 3 -> 72 ms), Expand all 15 ms/body at 1x vs about 198 ms/body at 6x (19 bodies, 3.7 s). I could not reproduce the brief's "22+ ms at 6x" per body; my 6x numbers are heavier. Use 1x for ranking and the Note 9 profile for device claims.
- Single card toggle: script is only about 3 ms (1x); I saw no forced layout inside it (events show the cost in the following frame: style 1.3, layout 0.7, PrePaint 3, paint 1 at 1x). So the single-toggle cost is the rendering lifecycle, not the mount script. PrePaint cost of about 3-4 ms/body (2.6 per body) is large and its cause is not identified (TODO(evidence)).
- The fixture text is synthetic (about 2 KB, 30 overlay spans); real prompts with more segments cost more in the overlay.
- No new Note 9 run: ranking transfers to the Note 9 by call-tree shape only. Missing observation: a Note 9 profile of the same build after removing the overlay and `fit` from the first mount.
- E1-E6 are scratch stubs of behaviour (not product-valid), 2 runs each, noise about 1-4 ms/body (E2 r1 outlier).

#### Proposed ownership/boundary correction (not a refactor)
1. `LongTextField` owns first-mount cost: let the caller (card body) mark staged mounts so the overlay and `fit()` mount at idle or on focus (interface: a prop such as a deferred-colour flag), keeping the textarea, value and height available at first paint.
2. Overlay and `fit` must not both run forced reads per body: one reader per frame.
3. Option lists of the selects are owned by the card; render only the selected option until opened (needs a stub experiment first).
#### Validation criteria
- After the change: Expand all PC 1x busy per body at or below about 9 ms (E5 reached 8.3), forced layouts per body at most 1-2; Note 9 largest rAF gap <=120 ms with no second gap >100 ms (MC-7120) on the current 112-card fixture; PC 6x <=50 ms (measure the 6x harness number before and after, since it is super-linear).
- Keep CBS colour parity tests and the textarea height tests (LongTextField.svelte.test.ts, LongTextOverlay.svelte.test.ts) green.

#### Cleanup
Chrome (CDP 9480), the node server (6330) and my launcher were stopped by PID; both junctions removed with `rmdir`; scratch worktree removed with `git worktree remove`; repo worktree `status` empty. Raw traces and scripts stay in the scratch folder.

## Gate 1 record and binding amendments

Gate 1 round 1: **[APPROVE]** by a fresh native Sonnet `adversarial-reviewer` (source reading on origin/main 9458284e1; no tests run). No persisted, dirty-tracking, port or field-write-controller contract is touched, so `opus-reviewer` is not required. Grilling (MC-778) by a separate fresh reviewer produced 8 items; the product ones were asked and settled as MC-7450..7453 (A1-A4 above). Orchestrator rulings: the theme-pack pending-window limitation is EDITORIAL with no guard; Stage 0 is a non-gating first diagnostic step of the Stage 1 session; revised-bar options stay a maintainer choice after a recorded Note 9 miss.

The Stage 1 implementation brief pastes these as a numbered checklist (gates.md amendment checklist); the hand-back answers each as met / not met / amendment requested.

1. The colour step drops ineligible entries (position closed, or at or beyond `list.length`) from the colour set, the way `stageStep` drops them from `deferred`; it does not only skip them. Otherwise a stale entry keeps "more remain" true and the stager loops every frame without end. Test: close or remove the last pending position during the colour phase, drain, assert `queuedFrameCount() === 0` (C20 may carry it).
2. The `colourReady` effect touches the schedulers only on a pending-to-ready flip (track the previous value), never on its first run for a non-pending field, so the other call sites stay byte-for-byte (invariant 9). F3 asserts timer-spy parity with the base.
3. Every overlay/check scheduler touch site is behind `colourReady`: `touchSchedulers` (first sync, edits, programmatic value changes such as undo or a peer write), the mount effect, and `onScroll` (long text). Add `onScroll` and the programmatic-change path to M10's mapping.
4. Known limitation (PR body, one line): turning low power on mid-staging clears the whole colour set in one step; up to about 112 check runs coalesce 250 ms later. Rare, bounded, no data effect. Spreading the flip is optional.
5. C19 includes toggle-close then toggle-open of a pending position, plus an added item and a move destination, and asserts the reopened field has its overlay at once; C24 names its exact mid-stage assertion; F4 confirms that overriding `area.focus` really suppresses the jsdom focus event (premise 15).
6. The PR and spec text state that the Collapse all gap stays record-only (MC-7122) and that the 411 px label row owed from #1285 is still owed.

Full verdict text follows for reference.

<details><summary>Gate 1 r1 verdict</summary>

[APPROVE]

# Gate 1 r1, #1234 follow-up plan-final.md (Tier 2). Reviewer: fresh native adversarial-reviewer.

## Summary
No substantive defect found. Six numbered non-blocking amendments (all EDITORIAL, fix-in-this-PR or known-limitation). Critical contracts (persisted format, dirty tracking, ports, field write controller) are NOT touched: the change is display state in LongTextField, the card prop plumb and the template's stager sets. opus-reviewer not required by the contract rule.
Execution: none (plan review; no tests run, no repository write; scratch: this file only). All checks below are source reading on worktree 1234-plan (origin/main 9458284e1).

## Premises checked against source (all TRUE unless noted)
- showOverlay = mode !== 'plain' and the overlay mounts under {#if showOverlay} (LongTextField.svelte:222, 831-832); textarea transparent/caret keyed on showOverlay && overlayState==='on' (:804-805). Trap M2 is real: dropping the overlay without changing :804-805 makes text invisible. One derived is the right fix.
- Timers: touchSchedulers() on first syncValue (:243) and every edit (:262); mount effect `if (!lowPowerOff) overlaySchedule.touch()` (:664-666); onScroll touches overlay only for text > WINDOW_LIMIT (:694), so a pending field that is scrolled by the user is already forced by focus or is large-text (see amendment 3). Token scheduler inert with cbsAssist false (premise 8 not re-opened; plan states it).
- rows starts empty; count (:748) and describedBy problems id (:224) need rows.length>0; marks/rows set only in runCheck (:286-290); no "checked, none" markup exists anywhere in LongText*.svelte (grep). R5 holds by construction.
- reveal (:728-733) and jumpTo (:294-298) both call area.focus(); onFocus (:681) is where `focused` is set. lowPowerOff (:220) as quoted.
- stageStep/deferred/SYNC_BODIES 4/BUDGET_MS 6/toggleAll/toggleOpen/undefer as described (StudioPresetTemplate.svelte:186-264); frameStager is rAF-only, re-requests while paused, steps at least once per frame and loops while now-start < budget (frameStager.ts:39-53). Cards are keyed by index (`{#each list as item, index (index)}` :489), so a positional colour set is consistent with positional body state: list removal/move shifts content, not component identity, so no "coloured field re-flagged pending" flip-back is possible (a position re-enters the set only through toggleAll, which adds only newly-opened positions, and a closed card has no mounted field). Checked and refuted as a race.
- Two card sites: StudioPromptItemCard.svelte:401 (mode="cbs", cbsAssist={false}) and :457 inside `{#if open && !deferBody}` (:368). LongTextField non-test occurrences: 43 across 17 files (count of the token incl. imports; plan's 25 call sites not re-derived, plausible).

## Arithmetic and INFERENCE labels
PC 15.0 -> 9.7 ms is -35%; 46 * 0.65 = 30 ms for Note 9, consistent. First task X + 30; 4 bodies at ~30 = 120 + X matches the stated reason for SYNC 1. The unexplained 130-148 ms second gaps (base) are honestly labelled unattributed; a body is 46-58 ms so they are not body frames. The plan's mechanism (timers of the 4 synchronous bodies coalescing) is plausible and SYNC 1 plus gating removes it, but the post-change colour phase will have one overlay+check timer pair landing per frame alongside a ~13 ms mount (est. 30-45 ms frames). The "second gap 60-100 vs 100" margin is thin and correctly flagged; the Note 9 row decides. Labels are correct (INFERENCE where unmeasured).

## Findings
1. EDITORIAL, fix-in-this-PR (amendment): the colour step must drop ineligible entries (position closed, >= list.length) from the colour set the way stageStep does for `deferred` (currently StudioPresetTemplate.svelte:209-219), not only skip them when choosing the lowest. Plan text says "returns more remain in either set" without stating the drop; an undropped stale entry keeps `more` true and the stager loops one frame forever (rAF busy loop, never cancelled). Add a test: remove or close the last pending position during the colour phase, drain, assert queuedFrameCount()==0 (C20 can carry it).
2. EDITORIAL, fix-in-this-PR: the new `colourReady` effect must touch schedulers only on a pending-to-ready flip (track the previous value), not on first run for every non-pending field. Otherwise invariant 9 ("other 23 sites byte-for-byte") is violated by an extra check/overlay touch at mount. Debounce makes it harmless but F3 should assert timer-spy parity with base.
3. EDITORIAL, fix-in-this-PR: scroll of a pending field. onScroll touches the overlay scheduler for long text (:694), and syncValue/touchSchedulers on a programmatic value change (undo, peer write, :657-661) touch all schedulers; the plan gates "while not colourReady" in touchSchedulers and the mount effect but names no gate for onScroll. State that every overlay/check touch site (touchSchedulers, mount effect, onScroll) is behind colourReady, and add it to M10's mapping.
4. EDITORIAL, known-limitation: mid-staging low power clears the whole colour set in one step, flipping up to ~112 fields in one frame; each flip touches its check scheduler, so up to ~112 loadMacroIndex+checkCbs runs coalesce 250 ms later (today they are spread by mount). Rare path, bounded work, no data effect; one line in the PR body, or spread the flip. Not an acceptance row.
5. EDITORIAL: C19 kills M6 only if it includes toggle-close then toggle-open of a pending position (and add/move destination) and asserts the reopened field has an overlay at once; "identity and absence after one extra frame" as written could pass with M6 for toggle. Specify those steps. C24's base-failure story (mid-stage overlay-absent assertion) is valid but convoluted; keep as written but name the exact assertion. F4 correct only if `area.focus` override defeats the jsdom focus event (premise 15, already flagged).
6. EDITORIAL: PR docs/spec should state the Collapse all gap stays unmeasured/record-only and the 411 px label row owed from #1285; plan already lists both in S12.

## Tests vs mutants
Reproducers named (C1/C2 edit, C15, C16, C18, C23, F1, F4, F5) fail on base by assertion, not import/type failure (an unknown prop in jsdom is ignored; svelte-check type error is a separate pnpm check item and fixed code defines the prop). C16 correctly stubs performance.now (frameStager.ts:49 batches under 6 ms in jsdom). Guards (C17, C19-C22, F2, F3, F6) are labelled as such. M1-M18 each map to a named test; weakest mappings are M6 (amend 5) and M10 (amend 3). Untested: stale colour-set entry (amend 1), scroll/peer-write touch gates (amend 3).

## Acceptance row and miss path
S12 is concrete (R12-P1 112-item template, raw adb tap, rAF sampler, longtask observer, 3 runs, thresholds from MC-7120 as amended by A4, build flavour named). Miss path is concrete: lever 1 synchronous runOverlay in tick, then Stage 2 (d), then (b), revised-bar options A/B/C stay a maintainer choice. Stage 0 correctly non-gating.

## Rebuttals from a previous round
None (round 1).

## Limitations (labelled)
- EDITORIAL known-limitation, theme pack restyling textarea colour shows plain text in the pending window: accepted per answers.md and MC-3638, no guard.
- Margins on Note 9 are unmeasured INFERENCE; a miss is handled by the stated path.

## Simpler path (advisory, MC-777)
None found that is simpler for this goal. The alternative of skipping timers only (leave overlay mounted) forfeits the 5.3 ms/body overlay mount, the largest removable part; the plan's two-set stager is the minimal extension of the existing mechanism. A single "phase" enum instead of a second Set is not simpler given positional semantics.

</details>