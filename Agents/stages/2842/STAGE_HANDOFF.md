# Stage handoff: rcbsport (#2842, RapidCBS default-on port)

- Deliverable: PR from `claude/rcbsport` (Closes #2842). One stage. Base: origin/main 9341c134d.
- What it does: ports upstream 546b2471e (`@panpka/rapidcbs` 0.3.2, `panpka` mode) as the default CBS engine in `src/ts/parser/rapidcbs.ts`, with a fork host that resolves the owner and chat as the JS parser does, buffers writes and commits them after success through `setChatVar(key, value, subject)`, refuses hidden-message reads for `promptView` parses, refuses parses that start during a render, and a failure guard (negative cache, session breaker, upstream's budget ERROR strings). Hook in `forkChatParser` before the `callStack` increment; init started at the top of `loadData`, awaited before the vault wait. `useLegacyCBS` (upstream key) with a row whose help links `THIRD_PARTY_NOTICES.md` (MC-15707), 8 locales, `.bin`/full `.rtb`/settings-only `.rtb`. The fork's opt-in tree is suspended: live entries removed, code dormant, structural guard in `rcbsEagerGraph.test.ts`.

## Decisions
MC-15950..15959 in `Agents/mc/rcbsport.md` (maintainer answers 2026-12-24 R1-R5; supersedes MC-15700, MC-15702, MC-15704, and MC-15705 for the default engine; MC-15707 continues). Scope cuts: MC-15957 (deletion, #2857), MC-15959 (device rows, #2816).

## Gate record
Sizing (investigator), plan v1 (designer), Gate 1 r1 REJECT (S1 notice link, S2 drop guard), plan v2, Gate 1 r2 EDITORIAL (amendments A1-A6 applied by the orchestrator). Implementation (sonnet-coder), translator (7 locales), scratch mutant run 53: 49 killed, 1 equivalent, 3 survivors closed by new tests. Gate 2 r1 (fresh opus-reviewer) EDITORIAL: E1 recorded in MC-15955, E2 comments fixed, N1 two tests added (both mutants killed). Gate reports and plans are in `%TEMP%\risu-b715\rcbsport\` (session scratch).

## Tests
New: `parser/tests/cbs/rapidcbs.test.ts` (ported), `rapidcbsHost.test.ts` (real wasm), `rapidcbsGuard.test.ts`, `setting/advancedLegacyCbsRow.test.ts`, `storage/tests/databaseLegacyCbsDefault.test.ts`, `drive/tests/rtb/settingsCarriesLegacyCbs.test.ts`. Changed: `rcbsEagerGraph.test.ts`, `install.test.ts`, `checkRcbsDist.test.ts`, three backup tests, `bootstrap.upstreamAgreement.svelte.test.ts` (engine init stubbed). Deleted: `advancedRapidCbsRow.test.ts`. `pnpm check` 0 errors.

## Process note
The implementer showed some red-before-green results by editing repository files in place and restoring them (against ownership.md: mutants run in scratch only). The resulting tree was reviewed at Gate 2; the scratch mutant run and Gate 2's own scratch mutants are the accepted evidence.

## Leftovers
- Release-blocking: `THIRD_PARTY_NOTICES.md` copyright holder and exact 0.3.2 source commit are still TODO(evidence); S4 owed row L4.
- #2857: delete the dormant tree and seam; decide #2815 (S5, superseded by this design) and #2816 (S6, gains device rows: cold start with the boot-time wasm, Grayhall speed-up, refusal churn).
- Not measured: Note 9 boot cost of the ~483 KB wasm awaited at boot.

## Next
Lane A merges after green CI. No next stage in this ticket.
