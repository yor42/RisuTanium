# Stage handoff: S4b open the Node gate on servers with a paired runner (#2455)

Branch `claude/nodes4b`, rebased on origin/main `fe6e8686b`; one PR, closes #2455 (refs #2347, #2260, #2150). Tier 2, critical contract security-boundary (the Node gate, runner authority for Stop and Run now, the release scan of the removed override). No persisted format change.

## Outcome
- One gate (`schedules/nodeRunnerGate.ts`) settled once per page life from `caps.scheduleRunner === true` before the store2 boot; `utilityAvailable`, `utilityVisible` (new Node clause), `runsSupported` and `nodeCommandsOpen` all read it (MC-14217, MC-15922). The runner page never opens it.
- S4a's development-only override is removed with its release-dist markers and tests (MC-15923).
- Settings "Scheduled runs" on Node: no runner, unpaired since load (reload), not the lock holder, runner offline (no heartbeat in 120 s; MC-15920), server time zone line and the device-zone fallbacks (MC-15928 and amendment), the `${NAME}` line (MC-15921), Node switch-on confirm, Unpair button (MC-14655).
- Stale page after unpairing refuses only arming commands (MC-15924). Stop now writes the server Stop mark on Node; running rows with Stop for server-held runs (MC-15929); Run now on Node pages; server-zone validation and next-run lines (MC-15927).
- A runner booted with the switch off starts once it is switched on, never after stop or on a blocked page (MC-15925).
- Server: additive `holder` field in `GET /api/schedule/runner` status. Readme: gate rule, `${NAME}` effect, manual path for `unreadable` outbox records under `save/__schedule-outbox/`, time zone.
- 12 new `scheduledRuns` keys, copy-reviewed (`COPY-REVIEW.md`), all 7 locales.

## Decisions
MC-15920..15929 in `Agents/mc/nodes4b.md` (all product rulings; amendments under MC-15926 for #2235 L2/N1 and under MC-15928 for an unrecognised server zone). MC-13334 re-check: #2235 L1-L4 and N1 accepted as known limitations of Utility on paired Node servers (MC-15926). E5 session decision at Gate 1 r3: an `unknown` runner status never replaces the last answered note.

## Gates
- Gate 1 (fresh opus-reviewer each round): r1 [REJECT] (F1-F5; MC-15929 asked), r2 [REJECT] (S1 rows pointing at a lost revision, S2 M31 unkillable), r3 [EDITORIAL] (E1-E8 applied as the plan's final section). Plan r0, r2 and r3 kept here.
- Copy review (opus-reviewer): 2 blocking + 1 suggested, applied.
- Gate 2 r1 (opus-reviewer) [EDITORIAL] (E1-E3), fixed in `a1f81b8c1`; independent re-check (adversarial-reviewer) [ACCEPT] (`g2-recheck.md`).

## Tests
Targeted sweep per `CODE-DEFG.md` (443 files, 6038 tests); `src/lang` 365 tests after the locale fixes; `pnpm check` only the 2 known `rcbs/engine.ts` errors. Reproducers red on base and mutants killed per the coder reports; Gate 2 re-ran K1/K4 reproducers and mutants in scratch.

## Owed
- PC live rows L1-L10 (plan "PC live row"): not run. `pnpm build` fails on the shared install (`@panpka/rapidcbs` missing since #2813), which sessions may not repair; lane A's shared install is needed first. Owed, not faked.
- #2235 L1-L4, N1: known limitations (MC-15926), named in the PR body.

## Next stage
S5 Pi 4 class row (#2456) and #2621 (remaining Utility/Hybrid readiness rows) after this merges. Read this file, `Agents/stages/2455/PLAN-S4b.md` and the repository.
