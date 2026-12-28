### MC-17480 — Scheduled runs: how late a missed run may start has no maximum, and 0 means always, 2026-12-28

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, asked by the ticket session of #3058 L49). Date: 2026-12-28. Sweep ref: none.
- Question (verbatim): "Scheduled runs (#3058, L49): today a missed run may still start up to 15 minutes late, for example when you open the app again. This time becomes a setting in Settings > Scheduled runs > Limits, and 15 minutes stays the starting value. Which range should it have?"
- Answer: "Any time, 0 = always (Recommended)". Its option text: "From 1 minute up with no maximum. 0 means no limit, as with the other limits on that card: a missed run always starts when it can. Each schedule catches up once, with its latest missed run, never once per missed day. A line under the field says that missed runs can then start, and cost money, as soon as you open the app or turn scheduled runs back on." Not chosen: "Up to 7 days, no 'always'"; "Up to 24 hours, no 'always'".
- Carries out `MC-17085` (L49) and `MC-13230`; amends `MC-13144` (the 15 minutes are the starting value). Related: `MC-17084`.

### MC-17481 — Scheduled runs: the late-start time is entered as a number of minutes, 2026-12-28

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, same round as `MC-17480`). Date: 2026-12-28. Sweep ref: none.
- Question (verbatim): "How should the late-start time be entered on the Limits card?"
- Answer: "Number of minutes (Recommended)". Its option text: "A number field like the other limits on the card. Under it the app shows longer times in hours or days, for example 1440 = 1 day." Not chosen: "List of times".
