# Stage handoff: #2323 durable-pause design and #2322 approve hook (unattended-design)

Branch `claude/unattended-design` off `origin/main` 8262c0059; docs only, no application code, no tests run. PR: `Closes #2323`, `Refs #2322`. #2322 stays open because it is itself the build ticket T1.

## Completed
- `SPIKE.md`: answers to F1 (a)-(d), I1, I3 and D1 from a source read, with the decision-critical claims spot-checked by the orchestrator:
  - The marker carries completed rounds for the same provider. It loses Anthropic thinking blocks and Gemini function-call signatures.
  - A pending call cannot be represented: 3 of 4 adapters throw on one.
  - `side.mcp-tool-calls` is per-browser IndexedDB, cleared only by `.rtb` restore, absent from `.bin`, and has a single writer (roleplay).
  - Utility never writes markers.
  - Approval comes before dispatch.
  - There is no idempotency key.
  - The #2277 park registry holds only cap/delete questions.
  - Ending the run at the approval point via the `stopForSave` precedent works with no adapter change.
  - Conclusion: F1 does not flip to A-loop.
- `DESIGN.md` revision 2.1 (designer r1, then r2; the orchestrator applied the g1-r2 closures in section "r2.1"):
  - T1 = #2322: a root-resolved `approve` hook for the tool ask only. Answers narrow to once/deny, a policy may only deny, and hook answers have their own attribution. Unset means today's behaviour.
  - Durable pause: one record behind a port. The Node backend is S3b's server-owned fsync'd CAS + writeId record. The Tauri backend is built only if S3b gives Tauri a host.
  - Pause = end the run. Resume = a fresh run that submits the recorded call, with the durable claim immediately before the call and every check at the asker.
  - The continuation note covers side-effecting calls only and is gated on P0.
  - Failure table, tests and mutants.
- Rulings in `Agents/mc/unattended-design.md` (all asked with AskUserQuestion on 2026-12-22):
  - MC-14700: scope cut, build after S3b.
  - MC-14701: amended by MC-14708.
  - MC-14702: 24 h expiry then deny; a restore discards.
  - MC-14703: #2322 unparked before S3b.
  - MC-14704: a revoke voids the answer.
  - MC-14705: per-schedule expiry, 1 h to 7 d.
  - MC-14706: later slots run and may pause. Not the recommended option.
  - MC-14707: one system notification per pause. Not the recommended option.
  - MC-14708: run the approved call as recorded.
  - MC-14709: the pair lands at the conversation tail.
  - Pending IDs, assigned by lane A at fold: unattended-design-P1 (scope cut: #2322 tool ask only, spawn kind later), P2 (a saved deny is never gated), P3 (the no-continuation landing).

## Gates
- Senior-advisor `ADVISOR.md`: PROCEED WITH CHANGES. C1 and C4 became maintainer rulings (MC-14708, MC-14709) and C7 became P1. C2, C3, C5, C6 and C8 were applied in r2.
- Gate 1 (opus-reviewer, fresh each round):
  - `g1-r1.md` [REJECT]: G1-1..G1-7.
  - `g1-r2.md` [REJECT]: R2-1 (args binding, token disarm) and R2-2 (revoke window), both closed in r2.1.
  - `g1-r3.md` [EDITORIAL] delta check: N-1..N-3. N-3 is fixed in the issue text. N-1 and N-2 are r3 carries named in #2600.
  - Two rejections: the mechanism was reconsidered at the second one and kept, since both findings were binding details with exact closure conditions.

## Build tickets (filed 2026-12-22)
- **#2322 T1** (existing): ready to build now, before the #2454 plan. Tier 2, Opus coder, opus-reviewer. App files `toolLoop.ts` and `toolAuthorize.ts`; one new test, `approveHook.test.ts`.
  - The brief carries `call.args` exactly as `authorizeToolCall` received it, `call.url = info.mcpURL`, and g1-r2 E-6 (`import type`) and E-7 (the optional signal race).
  - The PR text carries ADVISOR C6: the hook carries onException and the remote asker only. The authority source needs a cover-level ceiling plus an advertised-set rule, both owned by #2454 sizing. Do not generalise `authorityCeiling` in T1.
- **#2600 B1**: pause record, run end, durable consume, run as recorded. Its own Gate 1 starts with design r3, which folds in the #2454 sizing results. P0 is a precondition (maintainer-approved live provider check).
- **#2601 B2**: surfaces, expiry field, the pause choice, notification, locales.
- **#2602 B3**: continuation, gated on P0.
- **#2603**: desktop Tauri unattended tool host and the spawn kind. Build later.

## Leftovers
- **For #2454 sizing:**
  - Hosts, Node pause routes, the revoke stamp and the D-10 membership.
  - The cover-level ceiling and advertised-set rule (C6).
  - `AuditSource 'policy'` (O10, a maintainer question).
  - The pre-existing `utilityRefusal` for `pluginmodel:::` presets (UC:533-539). Under the 2026-12-22 ruling, refuse only for real technical impossibility; no refusal is designed here.
  - Whether plugins load on the Node runner page (O6).
- **Lane A:**
  - Fold MC-14700..14709 and assign IDs to P1-P3.
  - Record the C6 correction beside MC-14703 (O9).
  - Add #2600-#2603 to board 1.
