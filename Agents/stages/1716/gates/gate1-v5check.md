PASS

# #1716 Gate 1 v5 edit-only check (v4 vs v5, git diff --no-index --ignore-cr-at-eol; line-ending churn: none in the diff, only LF/CRLF warnings)

## Hunk classification (13 hunks)
1. Title v4->v5 plus v5 note: bookkeeping.
2. DR1 S5 time bound bullet and pre-emption void rule bullet, N1/N2/released:true qualifiers: S5.
3. DR1 void rule "B5's text names which" replaced with `__dr1w.deref()` discriminator: E16.
4. DR2 B5 stripped-from-build note: E16.
5. DR3 poll returns JSON.stringify([b===null, hasNtop()]); binding line; D1 wording: E17.
6. Class (iv) B5 cell "stripped from builds": E16. "Why no read fails" clause: S5.
7. Decidable branches: N1 qualifier, new pre-emption branch: S5. B1 = 0 line names B3: E16.
8. Finding dispositions header and Gate 1 r4 dispositions section: bookkeeping.
9. A3 note: E16 (consequence of verdict).
10. P14 stripped note: E16. New P18: S5 support.
11. Open items Not run / Artifacts: bookkeeping.
OTHER (unasked changes): none. Two disclosed widenings inside S5 (N1/N2 false deferring to the void rule when the at-once read is null; under-240 s elapsed means code defect), both in the plan's dispositions for the checker. Neither weakens a rule (the first only reroutes a case that is provably a pre-emption; the second adds a defect path).

## Verdicts
- S5: RESOLVED. Verdict asked (a) scripted segment with elapsed time under 240 s, L0 by two-equal-polls rule; (b) void branch for before null / moduleRef null / released:false with linearBytes null; (c) soft observation. All three present. Source check: noteLuaCall totals are {count,ms,maxMs,chars}, no timestamp (chatPhaseRing.ts:114,245-258), so deriving L0 from luaTotal polls is correct. L0 trails the last note by at most one 5 s poll, so 240 s leaves at least 55 s. Widening (i) is sound: after a pre-emption linearBytes() is null (scriptings.ts:1608-1613). Widening (ii) is sound and stricter.
- E16: RESOLVED. B1 = 0 branch uses the verdict's B3 text verbatim; B5 note, class (iv) cell, P14 and A3 added. Source: vite.config.ts:34-36 applies strip on build with include '**/*.(mjs|js|svelte|ts)', as P14 states. Void-rule deviation (rebuttal in part) ACCEPTED: that rule's condition is a non-null linearBytes(), so B3 null cannot occur there and the verdict's literal wording would not separate the causes; `__dr1w.deref()` defined (drop did not happen) vs undefined (factory rebuilt) is a valid discriminator and the silent B5 pointer is removed.
- E17: RESOLVED. Verdict's first option adopted (hasNtop() in the first-null poll evaluate, returned by value as a string primitive); D1 window carries no extra command.

## Binding rules / MC-10695
No weakening found. The MC-10695 decision rule line (PASS if fall >= bar on both cards, else ask) is unchanged context in the diff; Non-vacuity N1/N2 still bind whenever the read gives a number; void runs are repeated, not passed.

## Not run
No execution; reading and diff only. The strip behaviour on wasmoon was taken from the r4 verdict (not re-executed); only the vite.config.ts configuration was re-read.
