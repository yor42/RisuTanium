STATUS: GRILL DONE (1578d-grill-1). Scope: plan-v1 vs MC-9680..9684. Dropped as settled: thumb rests on Roleplay, drag release opens navigable, held toast text with name, no visible tag, entry rules, touch-only drag, settle-return after confirm declined.

## Product questions

G1. Held-toast sound (plan open item 1). Options: (a) silent, cue null (recommended); (b) default info cue. Why: a tap on a held mode is a passive hint, and the screen-reader announcement already speaks it; a sound on every tap or drag-release is noise. Blocks implementation: no (one-line cue arg); recommend deciding now.

G2. Rapid second tap ignored silently by the 400 ms settle (DD-263), now applied to keyboard and TalkBack too, and to held options. Example: tap held Hybrid then held Utility within 400 ms: the second toast never appears, with no feedback. Options: (a) keep, settle applies to all activations (recommended, matches the plan and one code path); (b) settle only navigable opens, so held taps always toast (toast replacement already dedupes). Why: user may think the second tap was dead. Blocks: no.

G3. Arrow keys move focus only and never activate (plan S2 Keys). Radiogroup convention in other apps is arrow = select; here activation navigates away, so focus-only is the safe choice. Options: (a) focus-only, Enter/Space activates (recommended; arrow-selects would open Utility and a discard confirm while merely browsing); (b) none better. Include only as confirmation. Blocks: no.

G4. 320 px ja/ko long label wraps to two lines and grows the whole pill (plan Layout). Options: (a) wrap, pill grows uniformly (recommended; MC-3638-neutral, no name truncation); (b) shrink font at narrow widths; (c) ellipsis. Why: truncation hides the mode name, which #287 requires readable. Blocks: no.

G5. Drag ending outside the pill (finger leaves vertically or off-screen) then release: plan resolves by x only to the nearest option and activates it. Options: (a) x-only nearest, as plan (recommended; simple, predictable, matches "release resolves to nearest centre"); (b) cancel if the finger is far outside the pill vertically (a way to back out). Why: a user who regrets a drag has no abort except moving back to Roleplay; (b) adds a rule not in MC-9681. Blocks: no; default (a), note for maintainer.

G6. Toast while the pill is the only feedback for a held option on keyboard focus: focus alone says nothing visible (no tag, MC-9683); only activation toasts. Options: (a) accept (recommended, per MC-9683); (b) none. Blocks: no.

## Technical, for Gate 1 (not product)
- radiogroup of radios vs group of buttons for TalkBack (plan has a fallback); aria-disabled held options and whether TalkBack fires click on them (D-1).
- touch-action pan-y vs none on thumb; left-edge system Back gesture on drag (D-3).
- Settle applied to all activation sources vs pointer only; interaction with trailing click after drag release.
- Census lists (HOME_PART_NAMES, SHARED_TOKEN_CONSUMERS) and runtime token values vs pinned reference.
- cue null vs defaults in toastHost; a polite announce of an info toast under TalkBack.
- Roving tabindex and focus restore across wide/mid remount (F-1/F-2).

Blocks implementation: none.
