# #1268 (T5) STAGE_HANDOFF: sizing and plan (docs-only PR)

## Completed
- Docs-only PR from `claude/1268-plan` (`Refs #1268`), base origin/main ca0f9cd8d: the accepted plan `Agents/stages/1268/PLAN.md` (revision 4), the rulings `Agents/mc/1268-plan.md` (MC-7990..MC-7999) and this handoff.
- No application code, tests or locales changed. Nothing was executed beyond source reading; every reproducer in the plan is designed, not demonstrated.

## Changed files
- New: `Agents/stages/1268/PLAN.md`, `Agents/stages/1268/STAGE_HANDOFF.md`, `Agents/mc/1268-plan.md`. Nothing else.

## Test results
- Docs only; no tests run (none apply). `update-decision-index.ps1 -Check` passes with MC-7990..MC-7999 pending.

## Decisions (MC-7990..MC-7999)
- MC-3338's exclusion is reversed: a workspace may enable MCP servers (HTTP everywhere Utility shows, stdio on the desktop app only); stdio entries are marked desktop-only on Android; Hybrid with a workspace gets the same servers (MC-7990). No workspace, no MCP (MC-7213).
- A user server library in its own config-root field `utilityMcpServers` with req token `mcp-servers`, left out of `.bin` with a named warning; pinned starter entries, list confirmed at S5 (MC-7991).
- Dialog for workspace-server tools: once, this reply (that server), always for this tool in this workspace, deny; amends MC-3375 and replaces MC-7197's per-conversation choice for these servers only (MC-7992).
- "Always" is tied to the exact definition; any user edit drops grants and stdio approval; OAuth refresh does not (MC-7993). Silent calls (always or this reply) write their audit entry first (MC-7994).
- MC-878 network rule with a per-server warned LAN toggle or the global toggle; every library server refuses cross-origin redirects (Rust policy flag) (MC-7995).
- Secrets travel like connection keys: Keystore at rest on Android, full `.rtb` only, written empty when undecryptable, never `.bin` (MC-7996).
- OAuth is in #1268 with tokens in the server's secret slot; never a sign-in inside a run; its detailed design gets its own Gate 1 right before S2b (MC-7997).
- Masked secret env in the stdio consent; code-selecting env names cannot be secret (MC-7998). Caps on untrusted server text and results (MC-7999).

## Mechanism (see PLAN "Mechanism decision")
Synthetic `wsmcp:` routing URL carrying the definition hash; run-owned HTTP clients through one T5-owned library transport (single egress, terminal close, origin pin, redirect flag); a per-entry epoch; stdio stays in the shared registry behind admission-first creation, epoch kill and invalidation; stdio consent rows keyed `ws:<workspaceId>` in the existing v1 approvals file.

## Gate record
Gate 1 round 1: opus-reviewer [REJECT] plus senior-advisor PROCEED WITH AMENDMENTS. Round 2: [REJECT] (mechanism reconsidered: run-owned HTTP clients). Round 3: [REJECT]; three-reject senior-advisor escalation REVISE UNDER DIRECTION, NO REWRITE (library transport O1, entry epoch O2, OAuth design deferred to its own Gate 1 with the maintainer's agreement). Round 4: fresh opus-reviewer [EDITORIAL], E1-E8 applied by the designer. Gate 2 of this docs PR: see the PR body.

## Next stages (each its own ticket session, worktree and PR; start only after the maintainer is asked, MC-3621/3622)
Order S1 -> S2a -> S3h -> S3s -> S4 -> S2b -> S5, all Tier 2, opus-reviewer for S1-S4 and S2b, Sonnet plus translator for S5. S2b first writes its own OAuth plan and passes its own Gate 1 (with the "OAuth plan inputs" section). S5 merges only after S2a, S3s, S4 and S2b. Each stage brief pastes the stage amendments (SA1-SA7) it owns and answers them in its hand-back. Read PLAN.md (Approach, Stages, Persisted format, Required tests, Mutants, Stage amendments); earlier transcripts are not needed.

## Interfaces owed by other tickets
- #1271 S1 (Hybrid engine): create the loop state before listing, call `listWorkspaceServerTools`, call `endRunServerClients` in its `finally`; acceptance row SA4.
- #1265 S5 (inert slot) and S4 of this plan both edit `toolAuthorize.ts` and `toolCapability.ts`: the second to merge rebases.
- `auditSpawnDecision` (#1265 S4 leftover, A10) is wired in S3s with a `ws` argument.

## Unresolved
- No open product questions.
- Evidence owed at stage gates: SA6 (re-read reqwest 0.12.28 redirect code before S3h relies on it), SA1 (native cancel on abort), Android release cleartext to loopback/LAN (device rows D2, D3).
- The plan is about 62 KB, above the usual by-reference size; kept whole because the committed plan cannot cite scratch reports.
- Starter list and its pinned versions are confirmed by the maintainer at the S5 PR.
