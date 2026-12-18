# Stage handoff: #2194 B-2 design amendment and #2277 waiting-state design (sched2194)

Status: design stage done, docs only. The PR is `Refs #2194, Refs #2277` and closes neither issue. Branch `claude/sched2194`, base `origin/main` b832fc921. The plan reads source at 2dcc6f5a4 (see the PLAN header).

## What this stage produced

- `Agents/stages/2194/SIZING.md`: the Tier 2 sizing packet. Its section 0 refutes the premises the ticket was briefed with:
  - Part B of `Agents/stages/2193/DESIGN.md` already designs stage 1.
  - The tool-round cap is not a question in current code.
  - Tool approvals never answer No by themselves.
- `Agents/stages/2194/PLAN.md` revision 4, Gate 1 passed. It does two things:
  - It amends Part B by reference, with B-2 covering Android E1, the native due store, the claim and liveness, the outbox and import, the attempt verdict table, and clear order. It also covers the cross-platform wrap, minimal controls, and reserved hooks for N6, N7 and N9.
  - It designs #2277 (W-1).
- `Agents/mc/sched2194.md`: maintainer rulings MC-13410 to MC-13418. MC-13419 is unused.
- Gate records:
  - `g1-r1.md` to `g1-r3.md`: [REJECT] three times.
  - `sa-r1.md`: senior-advisor escalation after the three rejects. Direction: keep the mechanism, add one total attempt-verdict table, and mark the B-2b step detail as reference design.
  - `g1-r4.md`: [EDITORIAL]. The orchestrator applied editorials R4-E1 to R4-E3 in PLAN section 20.

## Architectural decisions (rulings and design)

- **E1 first.** The headless-page spike is evidence only and comes after E1 (MC-13410).
- **Same grace on Android.** The adjustable 15-minute grace also applies on Android, and the UI says runs may be late (MC-13411). A run that started within grace imports its reply at most once, even if the reply ends after grace (MC-13412).
- **Providers.** E1 supports key-based providers only, and confirmation refuses the others with a named reason (MC-13413).
- **Option S.** A visible schedule runs in the page with live streaming, and the native job runs only while the app is hidden. Both take one shared native claim (MC-13414). PLAN section 9 compares S, X and X+ (lane A relay, comparative only). It recommends S and keeps X+ as the reference shape for later detached tasks (N9, D6, E2).
- **#2277.**
  - The token-cap and delete-oldest questions park in an in-memory registry and drain when a holder mounts (MC-13415, MC-13418).
  - There is no timeout, and process death leaves an interrupted turn (MC-13416).
  - Surfaces: a Home badge everywhere, including the classic sidebar and group chats; the existing Android needs-you notice; a desktop system notification; and a non-modal pill in both the shell and classic chat headers (MC-13417).
- **Claim owners.** Owners are opaque `{host, incarnation, instance}`, and a page reload never fails a live native claim (PLAN 5.4).
- **Per-attempt records.** Each attempt writes its own reply_store v1 record with a derived UUID key. One verdict table interprets records: success means outcome `done` with a 2xx status (PLAN 5.6).

## Changed files

`Agents/mc/sched2194.md`, `Agents/stages/2194/{SIZING,PLAN,STAGE_HANDOFF,g1-r1,g1-r2,g1-r3,g1-r4,sa-r1}.md`. No application code.

## Tests

None run: docs only. PLAN section 14 lists the required tests and section 15 the mutants for each implementation ticket. `update-decision-index.ps1 -Check` was run before the PR (see the PR body).

## Unresolved items and leftovers

- **B-2b Gate 1 inputs** (from `g1-r4.md` R4-E4 to R4-E7, and S4):
  - V12 edge cases: settle from the open result; a cancel before open settles `failed: stopped`; an unlistable verdict settles `failed: record (unlisted)`.
  - A pre-head timeout can be a double charge: use streaming requests, or classify it separately.
  - Give E1 its own body budget.
  - Optionally, refuse a non-2xx status in the outbox read command.
  - The reqwest redirect form (UNVERIFIED).
- **Part B pointer.** A one-line pointer from `Agents/stages/2193/DESIGN.md` B3.3/B4 to this plan, to be added by lane A or the B-1a session (PLAN OI-2).
- **MC-13401/13402** are cited from `Agents/mc/r1a1.md`, which is still untracked in the `r1a1` worktree. They become checkable when R-1a1's PR lands.
- **Lane A** folds MC-13410 to MC-13418.

## Next stages (PLAN section 10, dependency order)

1. **W-1 #2277** (Sonnet coder; Tier 2, with Gate 2 by opus-reviewer). No dependency; it can start now.
2. **R-1a1 #2280**, as already planned.
3. **B-1a**, then **B-1b** (B-1b after W-1, because both change `utilityConversation.svelte.ts`).
4. **B-2a**: native due store, trigger, boot and claims (Opus; senior-advisor plus opus-reviewer).
5. **B-2b**: E1 sender, outbox, import and controls (Opus; may split into native and page parts; `lib.rs` is serialized with N3-S1 #2279).
6. **B-2c**: device acceptance DV-7 to DV-16 (Tab S9 rows need an ask under MC-2776). After it, #2194's feature is COMPLETE (MC-13203).

Each implementing session reads this file, PLAN.md and the repository, not this session's transcript. It starts only after the maintainer is asked (MC-3621, MC-3622).
