# Stage handoff, #1825 (0.1.1 roadmap tracker): release gate audit, 2026-12-14

- **Completed:** read-only audit PR `claude/gateaudit` (docs only). Output: `Agents/Findings-2026-12-14-release-gate-audit.md`. No MC entries (no ruling was needed; maintainer choices are listed in its section 5). #1825 stays open; refs only (`Refs #1825 #515`).
- **Decisions made:** none. The audit compared the roadmap gate (items 1 to 8, waves 0 to 3, MC-10716..10718), the readiness findings and the workflows with `origin/main` `864dc2a8c` and GitHub on 2026-12-14.
- **Changed files:** the findings file and this handoff only.
- **Results:** all gate items MET except 4 (MC-350 install-over of a maintainer-signed candidate: never run, no ticket) and the signed-release part of 5 (#515, maintainer). The in-app update end to end (readiness T3) is also never run and has no ticket. 12 issues open, one PR (#2060) open. `release-desktop.yml` dispatched once successfully on 2026-12-05 (`7d84901fe`, pre-0.1.1); environments and secret names exist. 92 CodeQL alerts open, all under `Agents/`; Dependabot 0.
- **Unresolved, for lane A and the maintainer:** (1) maintainer dispatches `release-desktop.yml` (`includeAndroid`) after answering MQ5; (2) file the T1 install-over and T3 update tickets to run on that candidate; (3) decide #2056 (plugin update drops extra keys: ship or accept), label the open follow-ups `post-0.1.1` or `release:0.1.1`, decide the CodeQL alerts; (4) refresh `Agents/Live-State.md` (it still says 26 open issues, `8ca3aeb8b`).
- **Next stage:** none started; starts only after the maintainer is asked (MC-3621, MC-3622).

## Stage 2: 0.1.1 cut preparation (relprep), 2026-12-15

- **Completed:** docs-only PR `claude/relprep` (Refs #1825 #515): `Agents/stages/1825/RELEASE_RUNBOOK_0.1.1.md` (ordered steps, who does each, dispatch values, post-draft verification briefs V1 to V4, Fold 7 checklist, failure table, release notes draft, known limits), `Agents/Findings-2026-12-15-0.1.1-preflight.md` (pre-flight on `origin/main` `19c00285a`, proposals P1 to P6, claim sources) and `Agents/mc/relprep.md` (MC-12190, MC-12191, block 12190..12199).
- **Decisions made:** none new; MQ5 and the key swap are the maintainer's, recorded as MC-12190 and MC-12191.
- **Results:** version agreement 0.1.1 / 1001 passes; offline release-check rules pass for Android on and off; `Cargo.lock` tracked; six workflow files parse; `main` CI green; no release or tag exists; the current signing secrets and variable passed one full sign job on 2026-12-06 (attempt 4 of run 47584344097).
- **Unresolved:** proposals P1 to P6 (release-body sentence, stale MQ5 comment, SIGNING.md lines, wiki statements, #515 box mismatch, Live-State); the emulator guard scope for V2; the cut waits on #2103, #2098, #2096 and the stage 4 device rows, then the runbook's section 0 delta rule decides whether to repeat the pre-flight.
- **Next stage:** the maintainer's dispatch (runbook section 2), then `rel011verify` for the post-draft briefs, started only after the maintainer is asked (MC-3621, MC-3622).
