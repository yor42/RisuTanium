# #1268 (T5) STAGE_S2B_PLAN_HANDOFF: the OAuth plan for workspace MCP servers

## Completed
- Docs-only PR from `claude/1268-s2b` (`Refs #1268`): the S2b plan (PLAN-S2B.md, revision 2, accepted), its round-1 base (PLAN-S2B.r1.md, which revision 2 cites for sections marked "as r1"), both Gate 1 reports (S2B-G1-r1.md, S2B-G1-r2.md) and the maintainer rulings (Agents/mc/1268-s2b.md, MC-8890..MC-8899). No application code, tests or locales changed.
- Base: origin/main 59e09dcd8. Line numbers in the plan and reports are at that commit.

## Decisions
- Maintainer (MC-8890..MC-8899): code return by pasting the failed loopback redirect address (state compared, PKCE S256, no third party, no native listener or intent filter); https endpoints, other origins only after a confirmation naming each host; protected-resource metadata and `resource` included, dynamic registration, no manual client entry; plan PR then S2b-1 and S2b-2; plain-http sign-in only for servers admitted under the loopback or LAN rule, same origin, clear-text warning; OAuth requests with fetch logging off; `invalid_grant` clears only the refresh slot; sign-out local, ends the server for the rest of the reply; sign-in refused on a server with its own header or bearer slot; credential-free metadata reads before the confirmation.
- Orchestrator: reuse the stored client on re-sign-in, register again only after a rejection or after a cancelled paste with a reused client (in memory, no persisted change); no senior-advisor challenge (no native code, no new persisted format); round 1's simpler path taken (restore guarded by `guardRefusal` and the restore phases, live binding rechecked field by field, no carrier-identity check); round-2 notes N-E1..N-E4 and O-8 as recorded at the end of PLAN-S2B.md.

## Gate record
- Sizing: investigator packet (session scratch). It refuted three premises of PLAN.md: no library UI exists before S5, the library transport pins every request to the server origin (OAuth needs its own egress), and the record writer cannot yet create OAuth slots. It also found that restore does not bump the entry epoch.
- Designer (Opus) r1 → Gate 1 round 1 opus-reviewer [REJECT] (F1, F2, E1-E4) → designer r2 → fresh opus-reviewer round 2 [EDITORIAL] (E1-E4 dispositioned as N-E1..N-E4).

## Unresolved and owed
- Every regression reproducer in the plan is designed, not demonstrated; each stage proves its reproducers fail on the pre-change base.
- Device rows: D10 (Note 9, before S2b-2 coding: the failed loopback address can be copied in the default browser; a fail stops S2b-2 and returns to the maintainer), D8a, D9b, D8b (PC half in S2b-2; the Note 9 half needs S5's button).
- O-4 copy note (the changed-server text after a sign-out) goes to S5.

## Next stage
S2b-1 (token owner, refresh, sign-out, transport bearer, OAuth egress, writer branch; no locale keys): its own session, worktree and PR, started only after the maintainer is asked. Critical contracts security-boundary and persisted-read-write-gc: Gate 2 by opus-reviewer. The brief pastes PLAN-S2B.md's S2b-1 sections and the round-2 notes. Then S2b-2, then S5. The next session needs a new MC block from lane A (this session used 8890..8899).
