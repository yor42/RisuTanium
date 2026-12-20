# #2415 stage handoff: Iris v2 loop limits (settings, risky values behind one opt-in)

Tracker #2377; rulings MC-14190, MC-14191, MC-14192, MC-14194 (scope cut), MC-14193 (record only) in `Agents/mc/irisloop.md`; plan `Agents/stages/2415/PLAN.md` (Gate 1 [EDITORIAL], five corrections applied). PR `Closes #2415`, `Refs #2377, #2150`.

## Done
- Settings `irisToolRounds` (default 25, 4..250), `irisCardLimit` (default 3, 1..10), `irisHigherLimits` (opt-in): readers are pure (`src/ts/iris/irisLimits.ts`), setters in `irisLimitsSet.ts` (a single module made every irisSession test fail at import). Toggle off or absent clamps reads to 25 and 3 and keeps the stored numbers (MC-350); reads never write.
- `irisSession.svelte.ts` sets `loop.maxRounds` and a per-run card limit; the cap banner names the capped run's own limit.
- UI rows under `acc.irisEnabled`, shown only while Iris is on. `.bin` export names `irisLimits` in the left-out warning; `.bin` import keeps this device's values; settings-only `.rtb` carries them; store2 verbatim. No migration (new optional fields; absent reads as today's constants).
- 15 keys in en and the 7 locales.

## Leftovers (MC-14194, scope cut)
Per-proposal caps (10 changes, 5 script ops, 100k chars) stay fixed; pending-delete and pending-create limits (MC-13895) get their setting in the stage that adds those cards. MC-14193 binds the later background-HTML stage (E4): the tick suffices for every markup class.

## Verification
See the PR: targeted suites, `pnpm check` 0 errors, six reproducers shown failing pre-change, mutants M1..M16 killed by the coder, Gate 2 verdict.
