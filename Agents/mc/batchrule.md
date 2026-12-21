# Batching rule, 2026-12-21 (lane A)

MC block 14550..14559 (14551..14559 unused). Source: maintainer message in the lane A session of 2026-12-21.

### MC-14550 — A batch means one Gate 1, one implementation and one Gate 2 over same-area tickets; otherwise one session per ticket, 2026-12-21

Kind: product ruling

- Tag: decisions. The maintainer clarified that "batching" tickets means a unified Gate 1, implementation and Gate 2 for tickets in a similar area, not one session tackling several tickets in series. A serial session carries the previous ticket's context into the next, so it is less token-efficient than one session per ticket, and a failed first ticket spoils the rest.
- Applies to lane A staging: group only tickets that share files or mechanism and can pass one gate round together (normally one PR); stage unrelated tickets, and the stages of one design, as separate fresh sessions seeded from the stage handoff and the repository. Recorded in docs/workflow/gates.md (Batches and sessions) and AGENTS.md (Tickets and PRs).
- Supersedes the staging practice of port batches A-G, hybridmem S1..S2b and the file-tools PR-A/B/C session, which grouped serial tickets in one session.
