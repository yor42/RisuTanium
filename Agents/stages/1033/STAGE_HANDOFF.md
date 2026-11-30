# #1033 stage handoff: plan stage (docs-only PR)

Date: 2026-11-30. Base: origin/main `6e4ca5df1`. Branch `claude/1033-slice1-plan`. Issue #1033 stays open for the build.

## Completed
- Plan r3: `Agents/stages/1033/PLAN.md` (designer, Opus; r0 -> r3).
- Gate 1: round 1 [REJECT] (5 substantive), round 2 [REJECT] (1 substantive; round 1 all closed), round 3 [EDITORIAL] (passed; 7 editorial findings, none blocking). Reports in `Agents/stages/1033/gate1/` (`gate1-report-1..3.md`).
- Senior-advisor challenge: AGREE WITH CHANGES (`gate1/advisor-1.md`); its plan corrections are applied in r2 (see the plan's "r2 changes" and "Finding dispositions").
- Sizing packet (AI-authored input, not an accepted report): `gate1/sizing.md`.
- Maintainer decisions: `Agents/mc/1033.md`, MC-5480..5489 plus one entry "MC-pending" (Q-R2-1, over-bound fallback shows nothing new) that needs an ID from lane A (block 5480..5489 is used up).

## Architectural decisions (summary; the plan is authoritative)
- Thin native task (MC-328 2): Rust holds the descriptor, lists headers from a cursor (cross-checked against the page index), copies the planned asset ranges into `assets/` through the existing key rules and temp+sync+rename write. The page keeps the container rules, routing (one pure `nativeImportPlan.ts` shared with the JS loop), the held judge, inlays and the commit. No Rust journal; no persisted progress record (MC-5482).
- Android URI: Kotlin capture of the WebView chooser result, paired with the launch, token-bound, cleared on a new page (MC-5480). Desktop: OS open dialog and a path arm (MC-5485..5487), all three desktop OSes (MC-5486), no sharing lock.
- Reload: the copy finishes, a card asks for a re-pick (MC-5481). Cancel stays refused after the point of no return (MC-5484). Wake lock only while Rust reports copying, non-reference-counted (MC-5483, D7).
- Stages: A0 (TS only) -> Spike (Note 9, never merges, MC-5489) -> A (Rust engine) -> B (Android wiring + reattach) -> C (Android keep-alive) -> D (desktop). See the plan's "Stages" table.

## Changed files (this PR)
`Agents/stages/1033/PLAN.md`, `Agents/stages/1033/STAGE_HANDOFF.md`, `Agents/stages/1033/gate1/*`, `Agents/mc/1033.md`. Docs only; CI skips `Agents/**`; nothing in `src` imports these.

## Tests
None run (plan stage). The plan's "Required tests" and "Mutants to kill" are the build's obligations.

## Unresolved, owed to the build
- Gate 1 round 3 editorial findings 1-7 (`gate1/gate1-report-3.md`): absorb in the stage that touches them (T5 non-ASCII probe, TG1 deterministic wiring, TG1 fake compare read, T1c kill condition for MA1, wording, two known limitations).
- D7 / MC-5415..5419 are not yet in the repository; PR C must not merge until lane A folds them.
- Release-check row R1 lives in PR B's device rows and in that stage's handoff.
- Third-party line citations come from an untracked `Cargo.lock`; re-check against the shipping build's lock (SP1 records wry/tauri versions).

## Next stage instructions
1. Lane A asks the maintainer to approve the plan.
2. First build session: stage A0 (TypeScript only, Sonnet coder per routing, Tier 2 Gate 2 by a fresh reviewer). The spike can be staged in parallel: device session, Note 9 only, adb touch on the picker allowed (MC-5489), synthetic data, branch never merges.
3. A waits for SP2's outcome, B for SP1's (plan "Spike" branches). Rust PRs carry host `cargo test` output and `cargo check --target aarch64-linux-android`.
