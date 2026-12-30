### MC-17660 — #3150 A toggle nobody has set reads 0 or empty text, as upstream, 2026-12-30

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, asked by the #3150 ticket session). Date: 2026-12-30. Sweep ref: none.
- Asked: whether a toggle that a card, module or preset defines and the user never touched should read `0` (checkbox, select) or empty text (text, textarea) instead of `null`, as upstream does since `579415afb` and `37a77f62e`. The question named the 2026-11-21 answer it changes and that a card checking for the word `null` behaves differently.
- Answer: "Yes, like upstream (Recommended)". Not chosen: "No, keep "null"".
- Decided: the order is the user's value, the author default (`MC-3012`), the type default, and `null` only for a key nothing defines. It also holds after a Reset and in both parsers. Nothing is written into saved data.
- Amends `MC-3013` item 2 (prompts read `null` after a Reset). `MC-3014` stands: upstream still ignores the author default.
- Related: `MC-175`, `MC-3012`, `MC-3013`, `MC-3014`.

This session's wording, not the maintainer's: a stored empty or `null` value counts as unset, as it already did for author defaults, so such a toggle reads its type default where upstream shows the stored text.

### MC-17661 — #3150 RapidCBS 0.3.4 is taken after the normal release age, 2026-12-30

Kind: product ruling

- Tag: maintainer ruling (AskUserQuestion, asked by the #3150 ticket session). Date: 2026-12-30. Sweep ref: none.
- Asked: what to do with RapidCBS 0.3.4 (published 2026-12-28T11:17Z), which fixes neither the month names of #2964 nor removes the allocation budget. Options: update after the 3-day release age, update now with an exception, or skip it.
- Answer: "Update, but wait (Recommended)". No `minimumReleaseAgeExclude` entry for 0.3.4; it installs from 2026-12-31T11:17Z on.
- Consequence: #2964 stays open until a RapidCBS version with the month fix is out, and the fork keeps its allocation-limit message (`MC-15958`), which upstream removed.
- Related: `MC-15811`, `MC-15958`, `MC-9400`, #2964.
