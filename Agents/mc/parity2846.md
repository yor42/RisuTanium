### MC-15990 — #2846, 2026-12-24: a low-level trigger's nested runs are bounded by depth, not by the cumulative count (supersedes the low-level half of MC-208 item 3)

Kind: product ruling

- Tag: decision (maintainer answer 2026-12-24, AskUserQuestion in the #2846 session: "Measured depth"). Date: 2026-12-24. Sweep ref: none.
- Decided: a trigger without low-level access keeps the cumulative count of 10 for `runtrigger` and `v2RunTrigger` (as upstream) and for `/trigger` (the fork's own, MC-208; upstream's `/trigger` has no count), unchanged. A low-level trigger is no longer held to the cumulative count (fork 50, upstream unbounded). Instead its nested runs are bounded by nesting depth: depth goes back down when a nested run returns, so calls in sequence are unbounded by depth. Every nested run, a low-level trigger's included, still advances the cumulative count, so a normal trigger later in the same run sees them, as upstream. The depth limit is taken from a Note 9 measurement (MC-15991). Reason: upstream parity for card-visible trigger behaviour (MC-15970, MC-15971); a low-level card looping `runtrigger` more than 50 times stopped early in the fork only.
- Supersedes: the low-level limit of `MC-208` item 3 (`LOW_LEVEL_NESTED_TRIGGER_LIMIT` 50, cumulative). The normal limit of item 3 and its `/trigger` sharing stay.
- Related: #2846, #2843, `MC-208`, `MC-15964`, `MC-15991`, `MC-15992`.

### MC-15991 — #2846, 2026-12-24: the low-level nesting depth limit is 100, about half of the Note 9 WebView's estimated overflow depth

Kind: product ruling

- Tag: decision (maintainer chose "measure the Note 9 WebView, set about half", 2026-12-24; the number follows from the measurement). Date: 2026-12-24. Sweep ref: none.
- Measurement: Note 9 phone 1, the app's own WebView (Chrome 156.0.8078.47, Android 10), a plain synchronous self-recursion and an async one, 10 runs each over CDP: minimum 10384 (sync) and 7787 (async) frames. Node 24 under Vitest, same probes: 12434 and 8877. The WebView reaches 0.84 (sync) and 0.88 (async) of Node's depth. With the limit removed, a low-level self-call overflowed on Node under Vitest at 344 levels (`runtrigger`, `v2RunTrigger`) and 245 (`/trigger`). Estimated Note 9 overflow: 245 x 0.84, about 204 levels for `/trigger`, about 287 for the effects. Limit: 100 (`LOW_LEVEL_NESTED_TRIGGER_DEPTH`).
- Limits of the evidence: the estimate scales a mocked test run by a plain-probe ratio; the production call stack per level and the stack already in use when a send starts its trigger run are not measured. Half of the smallest estimate is the margin for that.
- Related: #2846, `MC-15990`.

### MC-15992 — #2846, 2026-12-24: a low-level trigger's top-level run starts at most 10,000 nested runs

Kind: product ruling

- Tag: decision (maintainer answer 2026-12-24, AskUserQuestion in the #2846 session: "Add total bound 10,000"). Date: 2026-12-24. Sweep ref: none.
- Decided: with low-level access, one top-level trigger run (the run and every run nested under it, at any depth and in any branch) starts at most 10,000 nested runs (`LOW_LEVEL_NESTED_TRIGGER_TOTAL`); later calls are skipped and the caller continues. Reason: a depth-only bound lets a trigger that calls itself twice per level start about 2^100 runs and freeze the app; upstream throws a stack overflow there instead.
- Correction to the question as asked: it said the fork "today stops at 50 total runs". The old count was per run and inherited, not shared across sibling branches, so a branching low-level trigger was already exponential in the fork (the #2846 test with the old code ran to its stop condition of 30,000). The total is new in both.
- Related: #2846, `MC-15990`.
