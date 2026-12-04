# #1234 PR B plan (PLAN-4 r1): chevron lever, gated forced-layout lever (B2), attribution run, acceptance

Base origin/main 1b5e36003; PR A read at FETCH_HEAD b0ba2c33f (second parent of PR A's merge 402c97415, same `src`). origin/main has moved: PR B's base hash is set at branch time. By reference to PLAN-3.md (I13-I20, W/S tests, M19-M40, rule R) and PLAN-2.md (I1-I12). Evidence: investigator `%TEMP%\risu-b715\t1234-plan4\inv-report.md` (INV), `STAGE_S2A_HANDOFF.md`, MC-7590..7592, MC-7600. Labels: MEASURED (INV/S2A, not re-run), INFERENCE, DND (designed, not demonstrated). MC-7601 is a placeholder.

## Summary
- PR B = chevron lever only: one always-mounted ChevronRight turned by CSS keyed on `aria-expanded`, no transition. Wave phase only: about 26 of 182 ms busy through wave frame 7 at 1x (MEASURED, INV Q1). Cannot change S12: wave max 58.4 vs 120 ms; both misses are body/colour or later.
- Body/colour lever = fewer forced style/layout reads per field (INV Q3): separate PR B2, gated on P4-0 and a paired, interleaved PC rule B2-0.
- P4-0: one device-runner row, harness-only (LoAF, rAF-only arm), ordered verdict table. The 358.8 ms gap showed in 1 of 3 S12 runs so far.
- Correction to INV: PR A's W17 asserts `lucide-chevron-down`; PR B rewrites that helper.
- Maintainer questions: post-final gaps under R; N; stop choice (1 and 2B loosen MC-7590); advisory P4-0-first order. No critical contract.

## Requirements and scope
In: (a) chevron lever in `StudioPromptItemCard.svelte`; (b) B2 design and gate; (c) P4-0; (d) acceptance and stop; (e) tests/mutants; (f) PC before/after. Out: `OPEN_WAVE` stays 16 (wave max 58.4 ms, first task 51-64 ms); field-sizing alone (REFUTED, INV F); other icons (under 5%, INV Q3); Collapse all gap (record only, MC-7122); theme packs (MC-3638); storage; `en.ts`.

## Approach and stages
| Stage | Content | Stop rule |
|---|---|---|
| P4-0 (Note 9, diagnostic) | NORMAL build of 402c97415, (c) | verdict tables route to B2-0, park or a bar question |
| PR B `claude/1234-s2b` (parallel, disjoint) | chevron, CH1-CH3, W17 rewrite, spec, MC entry; Gate 1 addendum, Gate 2 | Gate 2 + (f); no own Note 9 row recommended (Open item 4) |
| B2-0 (PC scratch, diagnostic) | baseline vs K1-K3 alone and combined, paired | (b) rule, else no B2 |
| PR B2 `claude/1234-s2b2` | cuts that met the rule; own Gate 1 addendum | S12-B |
| S12-B (Note 9, acceptance) | (d), once, after the last built PR | (d) stop |

### (a) Chevron lever (effect MEASURED, tests DND)
Shape (INV C2): replace the `{#if open}` ChevronDown/ChevronRight swap by one `ChevronRightIcon size={16} aria-hidden="true"` with class `group-aria-expanded:rotate-90`; add `group` to the toggle button. One state source, no icon prop re-run. C1 (class from `{open}`): equal busy, two state sources: not chosen. No transition (none in `src/lib/Studio`; 112 running ones would add post-wave work, INFERENCE); a later one needs `motion-reduce:transition-none` and a CH3 change.
A11y: icon `aria-hidden="true"`; button keeps `aria-expanded`, `aria-controls={bodyId}`, label, `data-part` (I19).
Visual: `m9 18 6-6-6-6` turned 90 degrees clockwise about (12,12) is `m6 9 6 6 6-6` = chevron-down. `currentColor`. No source or pack targets the toggle svg or `lucide-chevron-*` (git grep: zero); no pack guard (MC-3638). First `aria-expanded` variant in `src` (Tailwind ^4.3.3); compiled in INV.
Honesty: 1x busy 159 vs 182 ms (FunctionCall 22.6 vs 48.9; UpdateLayoutTree unchanged); 3x/6x inconclusive; no body/colour effect.
Spec `PRESET_TEMPLATE_SPEC.md` 4.2 and Phone header bullet: one right-pointing icon turned a quarter clockwise while expanded, following `aria-expanded`, no motion.

### (b) Forced-layout lever, PR B2 (INFERENCE until B2-0)
Mechanism (INFERENCE, INV Q3): per field, reads interleave with writes, so each read after a write forces style/layout. Readers: `findScrollRoot` (computed `overflowY` of every ancestor); LongTextField's second `onMount` (`area.clientWidth`, probe `offsetWidth/offsetHeight`, only to seed the unchanged-first-callback skips); `fit()`; LongTextOverlay `applyBox()` (two effects and `check()`). The gain is read-after-write pairs removed, not profile share.
- K1 optional `root` in `NearViewportOptions`: supplied and (`null` or `root.contains(node)`): no walk; else `findScrollRoot`; all inside the existing try, so any throw (`contains` included) fails open. `StudioPresetTemplate` resolves it while the tree is clean (mount, start of `toggleAll`/`toggleOpen`) and provides it by context. No cache in the action (fresh ancestors still force; cross-frame staleness).
- K2 LongTextField: drop the three mount reads; `fit()` records its fitted width; the area observer refits when the delivered width differs; the probe seeds from its first callback (I24 gap).
- K3 LongTextOverlay: skip identical `setProperty` writes.
Blast radius: `nearViewport` production importers 3 (10 files with the string, COMPLETE for that query); 26 files contain `LongTextField.svelte'` (INV: 17 Studio importers); overlay only in LongTextField. Fail-open unchanged; a stale or pack scroller makes "near" later, never "never".
B2-0 rule (PC scratch build, CPU throttle 2x and 3x). Baseline B = PR B tip without K cuts; candidates C = K1, K2, K3, K1+K2+K3. Each C runs interleaved with B in one batch (B,C,B,C..., 5 pairs per rate), same build server, same machine state, fresh load per run. Window = first body-mount frame (first frame with a card body) to last overlay frame (the last LongTextOverlay mounts). Per run, from the frame/longtask/LoAF trace: busy = main-thread task ms summed over the window's frames; forced = LoAF `forcedStyleAndLayoutDuration` summed over the window; largest gap = largest frame gap in the window. Build B2 only if the combined set passes the whole rule first (solo arms then drop the cuts that fail and the reduced set is re-run through the full rule); the combined set must pass at BOTH 2x and 3x: (i) per-pair busy ratio C/B < 1 in at least 4 of 5 pairs and median ratio <= 0.85; (ii) forced ratio < 1 in at least 4 of 5 pairs; (iii) median per-run largest gap of C not above B's. Busy alone is insufficient: the displaced recalc can land in fewer, longer tasks, so busy falls while the largest gap (what R judges) rises. Mixed result (one rate only, gap rises, 3 of 5 pairs): no B2, go to (d). Solo arms pick the set: a K under 4 of 5 on (i) direction is dropped and the reduced set re-run. Pairs reduce drift (INV Q5: 2x tBodies 4563-7679 ms in one batch, up to 2x across batches), not remove it: a direction test, not an effect size. Field-sizing retried only combined, if `fit()` stays the largest forced reader.
Recommendation: B2 separate from PR B: (1) chevron is one low-risk file, K1 a shared action; (2) B2's gain is INFERENCE; (3) P4-0 may put misses outside app work; (4) run 1's 157.8 ms colour miss fits K2/K3 (INFERENCE), so B2-0 runs unless P4-0 puts every miss outside app work. (5) Maintainer option (Gate 1 advisory, MC-777): run P4-0 first and fold the chevron into B2 if B2 happens, or drop it (saves one PR for a PC-measured 13% of wave busy). Recommended order stays the ruling (MC-7600, 2026-12-04: PR B with the chevron), P4-0 in parallel (Open item 8).

### (c) Attribution of the 358.8 ms gap (P4-0)
Note 9 phone 1, S12 setup (112 plain cards, collapsed per run, raw `adb input tap`, Wi-Fi off, battery temperature). Step 0: log `PerformanceObserver.supportedEntryTypes`. Harness only, injected over CDP before the tap; no app or dev-only code. Arm M (`performance.mark` around `stageStep`, `colourStep`, saveScheduler onDue, `requestTokens`): uncommitted scratch build, never shipped (I26).
Recorded: LoAF >= 50 ms (buffered) with renderStart, styleAndLayoutStart, blockingDuration and per script invoker, sourceFunctionName, sourceCharPosition, duration, forcedStyleAndLayoutDuration; longtasks; `usedJSHeapSize` per second. Positions map through a hidden source map from a scratch build of the same commit; chunk names must equal the NORMAL build's.
Arm F: S12 sampler (3 querySelectorAll per frame, counts) + CDP poll (about 0.7 s) + LoAF. Arm R: rAF timestamps into a preallocated array + LoAF; CDP idle until one read after the window. F and R differ in sampler AND CDP poll together; they cannot be separated, so the only harness verdict is "sampler/CDP harness artefact". Window: tap to last overlay + 10 s (R: tap + 18 s). 5 runs per arm, alternating. Phase: Arm F by its counts (rule R); Arm R from LoAF script names and offsets from the tap, referenced to the nearest Arm F run's counts timeline (weaker, reported so). A run reproduces when it has a gap >= 120 ms in any phase. Bounds per arm, never pooled (0 of 5: about 45%; 0 of 10: about 26%; 1 - 0.05^(1/n)).
Harness verdict (first match wins, top to bottom):
| # | Condition | Verdict / action |
|---|---|---|
| 0 | `long-animation-frame` unsupported | limits attribution only (Arm R phase and script content); the F-versus-R artefact test (rAF timestamps and Arm F counts) still runs; Arm M plus longtask; still unattributable: stop, bar question (Open item 3) |
| 1 | no reproducing run in either arm | 10 per arm; still none: not reproduced |
| 2 | reproducing gap in Arm R (R only, or both), compared like for like: a post-final gap in R counts toward row 3; a gap of another phase in R is routed by its class here | app or platform gap (R only: hidden or displaced by Arm F); never artefact |
| 3 | post-final gaps in Arm F in >= 3 of 5 runs, R 0 of 5 | "sampler/CDP harness artefact" (evidence for Open item 1 only) |
| 4 | Arm F gaps only, below row 3 | 10 per arm: F >= 4 of 10 and R 0 of 10: artefact; R gap: row 2; else inconclusive |
Strength (mine): P(R 0 of 5 at rate 1/3) about 13%; one-sided Fisher 3/5 vs 0/5 about 0.08, 4/10 vs 0/10 about 0.04. Inconclusive or not reproduced leaves Open item 1 at "counts".
Each reproducing gap is also classed by content; mixed (several classes): each class takes its action, B2-0 runs if any gap is A, S12 routing follows the largest gap.
| Class | Content | Action |
|---|---|---|
| A | app scripts with large forced style/layout, or style/layout after renderStart, in body/colour | B2-0 |
| B | save path (saveScheduler, database write, store response) | Expand all dirtying data: defect ticket; unrelated autosave: Open item 1 |
| C | tokenizer (`requestTokens` chain) | first load off the open path: own Gate 1 addendum |
| D | small scripts and render, large unaccounted time | GC/platform: park with evidence, (d) option 1 |

### (d) Note 9 acceptance S12-B
S12 recipe unchanged (Arm F, no LoAF), NORMAL build of the last built PR. Bar: largest gap <= 120 ms, no second gap > 100 ms. R: (1) every wave-phase gap, click included, meets the full bar (largest and second) in every run; (2) at most one run with a body/colour miss, a miss being largest > 120 ms or second > 100 ms in that class. Recommended N = 5 always. Never looser than 3+2: both pass on "at most 1 miss in 5", but 3+2 stops after 3 clean runs, so N = 5 fails one case 3+2 passes (clean 1-3, misses in 4 and 5) and agrees otherwise (Open item 2). Per run as S2A (commit and APK sha256, temperature, largest and second gap with offset and phase, first longtask, milestones, Collapse all gap, R misses, verdict), PR A row beside. Second-gap margin thin (94.8 ms, S2A run 2).
If S12-B misses, MC-7590 applies: the session stops and reports and does not change the bar. Maintainer options (recommended order): (1) misses only in gaps P4-0 placed outside app work: park as platform/GC and accept with miss rate k of N stated; (2) misses from app work after B2: no PR B3 without a ruling; 2B bar option B (largest <= 120, no further gap > 120 after the first task) or 2A keep the bar, stop #1234 perf work, record; (3) any wave-phase miss: design revision. Options 1 and 2B each loosen MC-7120/MC-7590 and need explicit ratification; the MC-7590 stop holds until then.

### (f) PC before/after (diagnostic only)
Before: INV Q5 rows A x1/x2/x3. After PR B: `tab.cjs`, 3 runs at 1x, 2x, 3x, plus busy through wave frame 7. Expected: 1x busy about 182 to 159 ms; body/colour unchanged. Also closed and open glyph screenshots from the real build (light, dark, one pack): jsdom does not cover Tailwind emitting the `group-aria-expanded:` rule. 6x is not a Note 9 proxy.

## Expected files
PR B: `src/lib/Studio/StudioPromptItemCard.svelte`; `src/lib/Studio/StudioPresetTemplate.staging.svelte.test.ts`; `docs/design/studio/PRESET_TEMPLATE_SPEC.md`; `Agents/mc/1234-s2b.md`; `Agents/stages/1234/STAGE_S2B_HANDOFF.md`. PR B2: `src/ts/gui/nearViewport.svelte.ts`, `src/lib/Studio/LongTextField.svelte`, `LongTextOverlay.svelte`, `StudioPresetTemplate.svelte`, their tests.

## Invariants and compatibility
I13-I20 unchanged. I21 each toggle holds exactly one `aria-hidden` svg, the same node across open, close and every wave; its turn comes only from `aria-expanded`. I22 closed ChevronRight, open turned 90 degrees clockwise, `currentColor`, no transition. I23 (B2) root is a real ancestor or null; a non-ancestor falls back to `findScrollRoot`; any throw, `contains` included, fails open; no-root callers unchanged. I24 (B2) refit on every area width change against the width last fitted; `onMetricsChange` on every probe change the observer delivers after its first callback. Gap: a metrics change between mount and the first probe callback is no longer seen (today compared with the mount read); B2 Gate 1 reconciles or accepts it with a reason. I25 (B2) overlay applies today's rules; a skipped write is identical. I26 instrumentation never ships. I27 `OPEN_WAVE` 16.
Critical contracts: none (no security, format, durability, dirty-tracking, persisted lifecycle or migration path); `opus-reviewer` not required. MC-175/223/350 unaffected; MC-697 not engaged.

## Acceptance scenarios
A1 open/close one card: one svg, same node, right glyph, token, aria unchanged. A2 Expand all, 40 cards: per wave frame each svg equals its pre-click node; expanded and turn agree. A3 (B2) supplied root: no walk; others walk; throwing root fails open. A4 (B2) fit, probe, overlay as today. A5 P4-0. A6 S12-B. A7 (f) with screenshots.

## Required tests
Base for PR B: origin/main at branch time (contains 402c97415) plus only the new tests. jsdom proves structure, never pixels, emitted CSS or frame time. Fixture: existing staging fixture (40 cards, `installFrameQueue`, real form), built like the real producer (MC-329).
| id | scenario | class | pre-fix base and expected failure | kills |
|---|---|---|---|---|
| CH1 | svg node identity across open and wave 1 | guard of the new rule (fails on base by design, not a defect reproducer), DND | remount: `expected <svg lucide-chevron-down> to be <svg lucide-chevron-right>` (toBe) | MCH1 |
| CH2 | one svg, `aria-hidden`, `aria-expanded` = open, `aria-controls` = body id | guard, passes before and after | none | MCH4, MCH5 |
| CH3 | `lucide-chevron-right` both states, token, button `group`, no `transition` without `motion-reduce:transition-none` | guard of the new rule (fails on base by design) | open svg is chevron-down, no token | MCH1-3, MCH6 |
| W17' | right glyph, token, `aria-expanded` equals expanded per frame | guard, rewritten; weak alone (token constant), CH3 + (f) screenshot cover | n/a | MCH2 |
| NV1 | (B2) ancestor root: used, 0 ancestor getComputedStyle | reproducer, DND | base ignores `root`: "expected 0, got N" | NMa |
| NV2 | (B2) non-ancestor: nearest overflow-y auto/scroll ancestor | guard | none | NMa, NMb |
| NV3 | (B2) root whose `contains()` throws: setup does not throw, always visible, registry empty | guard of the new rule | base observes normally: not always-visible | NMc |
| LT1 | (B2) a: no mount reads outside `fit()`; b: changed first width refits; c: unchanged does not; d: I24 gap per B2 Gate 1 | a reproducer DND; b-d guards | a: "expected 0, got 3" | LMa, LMb |
| OV1 | (B2) a: unchanged `applyBox()` writes nothing; b: change written | a reproducer DND; b guard | a: setProperty count | OMa |
| P/N | (f), B2-0, P4-0, S12-B | diagnostic; S12-B acceptance | never a unit gate | n/a |
B2 rows are a sketch; B2's Gate 1 addendum fixes them.

## Mutants to kill
MCH1 restore the swap: CH1, CH3. MCH2 turn from `open` or static `rotate-90`: CH3, W17'. MCH3 `group` dropped: CH3. MCH4 `aria-hidden` dropped: CH2. MCH5 both icons, one hidden: CH2. MCH6 transition without motion-reduce: CH3. (B2) NMa root without ancestor check: NV2. NMb absent root = viewport: NV2, nearViewport suites. NMc root/`contains` check outside the try: NV3 (uncaught throw). LMa no refit on changed first width: LT1b. LMb fitted width not recorded: LT1c. OMa skip compares the wrong value: OV1b. OMb `check()` reads before applying: overlay suite (named at B2 Gate 1).

## Risks and trade-offs
1. Chevron win small, wave-only. 2. B2 may only move the recalc (gap criterion). 3. K1 staleness: near later, never never. 4. P4-0 may not reproduce (1 of 3). 5. F/R confound sampler and poll. 6. Note 9 sampler cost INFERENCE. 7. PC best case; pairs give direction only. 8. LoAF needs the source-map match; Arm M. 9. Quarter turn may soften the icon ((f) screenshots).

## Premises
1. Card chevron markup, aria, importer: REOPENED. 2. W17 asserts `lucide-chevron-down`: REOPENED. 3. No CSS/pack targets the toggle svg: REOPENED. 4. No prior `aria-expanded` variant: REOPENED; C2 compiles: INHERITED FROM SIZING. 5. Root chosen inside the fail-open try (`nearViewport.svelte.ts`): REOPENED. 6. nearViewport importers: REOPENED. 7. LongTextField mount reads seed both skips; `fit()`; overlay: REOPENED. 8. Two LongTextField sites per body: REOPENED. 9. 17 importers: INHERITED FROM SIZING. 10. PC numbers, Q5 spread: INHERITED FROM SIZING. 11. S12 numbers, gap 1 of 3: INHERITED (S2A, MC-7592). 12. LoAF on WebView 154-156: INFERENCE, step 0. 13. Hidden source map keeps chunks: INFERENCE, checked. 14. Rule R and bar: REOPENED (PLAN-3). 15. MC-7590 stop: REOPENED (402c97415 `Agents/mc/1234-s2a.md`). 16. MC-7600: REOPENED (worktree `Agents/mc/1234-plan4.md`). 17. Statistics: arithmetic mine.

## Open items
1. Maintainer (after P4-0): does a gap after all counts are final count under R? The 358.8 ms gap came about 2.1 s after the last overlay; R sets no window end and S2A counted it. Excluding it loosens MC-7120/MC-7590. Recommended: it counts unless P4-0 returns the artefact verdict.
2. Maintainer: N = 5 always (recommended) or sequential 3+2.
3. Maintainer: stop choice ((d) 1-3); the bar question of P4-0 row 0.
4. Maintainer (device ruling, PR B session): no Note 9 row for PR B alone (recommended).
5. Orchestrator: device-runner and leases for P4-0 (NORMAL APK of 402c97415, source-map scratch build, Arm M if needed); record PR B's base hash at branch time.
6. Orchestrator: location survey before B2 Gate 1: any overflow-y auto/scroll element between the template root and `studio-lt-header` in every Studio layout (my grep: none).
7. Orchestrator: MC numbers 7601, then 7602 on.
8. Maintainer (optional): ruled order (recommended) or P4-0 first with the chevron folded into B2.

## Finding dispositions (Gate 1 round 1)
- F1 ADDRESSED: (b) interleaved baseline B per candidate, defined window and metrics, per-pair 4 of 5 at both rates, largest-gap criterion with reason, mixed = no B2.
- F2 ADDRESSED: (c) confound stated, single verdict name, minimum evidence and extension, Arm R phase (weaker), ordered table with LoAF-unsupported, R-only and mixed rows, "reproduced" defined, per-arm bounds, rate 1 of 3.
- F3 ADDRESSED: (d) miss wording, full bar on wave gaps, N = 5 reasoning.
- F4 ADDRESSED: (d) options 1 and 2B need ratification; MC-7590 stop holds.
- F5 ADDRESSED: NV3 throws from `contains()`, killing NMc; I24 restated with the gap (LT1d, B2 Gate 1).
- F6 ADDRESSED: CH1 reclassified, base text kept; (f) screenshots; base hash at branch time; W17' weak alone.
- Simpler path (advisory) ADDRESSED: maintainer option (b)(5), Open item 8; order stays MC-7600.

## Gate 1 record (session 1234-plan-4)
Round 1 [REJECT] (fresh native adversarial-reviewer: F1 B2-0 protocol, F2 P4-0 table; editorial F3-F6); designer revision r1 (Opus); round 2 [EDITORIAL] (fresh reviewer, no substantive defect; three wording fixes E1 row 2/3 like-for-like, E2 row 0 limits attribution only, E3 combined set passes first: applied by the orchestrator in this file). Gate 1 PASSED. No critical contract is touched (every round agreed), so opus-reviewer was not required. Verdict files stay in the session scratch dir (g1-report, g1r2-report; not committed).
