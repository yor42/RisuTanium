[EDITORIAL]

# Gate 1 round 2 on #1578 plan v2 (sliding pill). Fresh adversarial reviewer, read-only. Base f75cdc942 (worktree 1578-design).

## Summary
Round 1 blocking finding 1 is resolved in the plan text (not only in the table). No substantive defect found in the new parts. Four editorial findings (test labelling and one robustness note). Source reading only; no tests run (plan not applied, no repository writes). Items marked REASONING are not device-verified; the plan already routes them to D-4.

## Round 1 findings, resolved in text?
1. Capture transfer (BLOCKING): RESOLVED. S3 states no `setPointerCapture`, no `lostpointercapture`/`gotpointercapture` handler, session filtered by pointerId, fallback = capture on the pressed option, never the track. DR-6b, DR-14, M19, M19b guard it. D-4 now covers survival past slop and the first segment boundary. ACCEPTED.
2. Held aria-disabled and TalkBack: accepted limitation, PR line given (AS-3, D-1, Risks). ACCEPTED.
3. Radiogroup: R2 fallback trigger is named in S2 (selected-after-activation, or double-tap on a non-held radio not clicking); both costs go in the PR; A-3 queries `[role=radio]` directly. ACCEPTED.
4. Slop/settle read from the track: `getComputedStyle(track)`, A-13, M28. RESOLVED.
5. darkBase scan: I re-read darkBase.test.ts:213-223. The scan matches `setProperty(`/`.cssText`/`setAttribute('style'` windows, plus `style:--x` and `style="--x:` names, and only fails on names in the domain set. `--pill-n/-i/-drag` are not domain names, `getPropertyValue('--home-...')` does not match any of the regexes, and the component `<style>` block declares no domain names (line 226 parse looks at declarations only). The plan's rules hold. RESOLVED.
6a-6e, 7: RESOLVED (renamed DR-x, class S added, DR-2 is G, same-target fixture, R3 rule stated, header STATUS fixed).

## New parts, falsification
- Implicit touch capture and bubbling: the handlers sit on the track and receive the bubbled pointermove/up/cancel from the pressed option; no hit-testing on the thumb or other options (centres come from option rects measured at drag start). Svelte delegates pointerdown/move/up (bubbling from target), `onpointercancel` is attached directly and bubbles from the option. Sound under implicit capture. If implicit capture were not honoured, the plan names the fallback and D-4. No defect.
- Trailing-click swallow: it is armed only after a session reached `dragging`, and cleared on consumption, on the 100 ms timer, on every abort and on the next pointerdown. A legitimate later touch tap always has its own pointerdown before its click, which clears the flag, so it cannot be swallowed. Residual: a keyboard or AT click inside 100 ms after a drag release is swallowed (negligible). Note: in Chrome a touch moved past slop produces no tap click at all, so the swallow is likely a harmless no-op (the plan already says this). No defect. See finding 4 for the pointerdown wording.
- R3 with the settle: tap or release on Roleplay returns before touching `lastActivationAt`; ignored calls do not restart the window; Roleplay tap then Hybrid 100 ms later opens (A-14). Drag-release on Hybrid then trailing click on Hybrid is ignored by rule 2. Consistent.
- `style:` directives: reading confirms darkBase accepts them for non-domain names. No defect.

## Findings
1. EDITORIAL (known-limitation, test labelling). Several DR tests labelled R are vacuous on the base: DR-5 (release over Roleplay: nothing happens), DR-6 (cancel: no action), DR-7 (second pointer ignored), DR-8 (mouse never drags), DR-9 (unmount: no action), DR-12 (vertical moves), DR-13 (abort on visibility/blur) all assert absence, which also holds on f75cdc942 (base has no drag, so nothing opens). They only fail on the base if they first assert a positive mid-drag state (`data-dragging` set after a qualifying move, thumb offset non-zero). Smallest fix: state in the plan that each of these asserts the mid-drag precondition before the abort/ignore action (then the named mutants M13/M14/M15/M18 kill them), or relabel them G. Likewise A-13 (the track does not exist on base, so it fails structurally; the settle half passes on base) is S, not R. F-1/F-2 say "focus via ArrowRight"; on the base Arrow does nothing, so the failure would be structural; use direct `.focus()` on the Hybrid and held buttons so it fails on the real defect (remember only accepts `input[name=home-mode]`, HomeTopBar.svelte:67-72). A-9 on base: held radios carry no `data-testid` and are disabled, so it fails on a structural selector; acceptable but class it S or query by text.
2. EDITORIAL. Mutant M6 is claimed killed by DR-11b, but in DR-11b the swallow flag is armed (a drag happened), so the trailing click is swallowed whether or not the settle exists; DR-11b does not kill M6. A-10 and A-11b still do. Conversely M26 (swallow removed) is killed only by DR-11, which is fine. Fix: drop DR-11b from M6's list.
3. EDITORIAL. S1 `createPillGesture.down` is accepted "only when idle". If a session's pointerup/pointercancel is ever missed, the session stays active, all later drags are refused and the swallow flag (armed at drag start) stays set until the next pointerdown. Implicit touch capture makes this unlikely. Smallest fix: let a pointerdown with a different id while a session exists whose pointer is no longer down reset it, or state in S3 that abort-on-blur/visibility is the only recovery and accept it.
4. EDITORIAL. State that the swallow clear on "the next pointerdown" runs for any pointerType (mouse/pen/touch), not only for sessions `gesture.down` accepts; otherwise a rejected pointerdown leaves a stale flag.

## Stages stand alone?
S0 (key and locales): yes. S1 (pure helper): dead module until S2, self-tested, no later dependency. S2 (full tap/keyboard component, census, tokens, HomeTopBar re-key): complete without drag; `touch-action: pan-y` without handlers is harmless. S3 (one component file plus its test): depends only on S1/S2. Census edits sit in S2 with the markup that needs them. Yes.

## Limitations
Nothing executed; every test and mutant remains DESIGNED, NOT DEMONSTRATED. Implicit touch capture and click target after a captured gesture on Android WebView are REASONING, settled by D-4. No theme-pack finding reaches the five MC-3638 invariants.

## Simpler path (MC-777, advisory)
None found beyond round 1's note. The capture half was adopted. The one-shot swallow is the only added mechanism and is probably redundant on Chrome Android (no click after a past-slop touch), but it is cheap and test-covered. A plain button group would still remove the roving/Arrow code; the plan's R2 fallback keeps that path open.
