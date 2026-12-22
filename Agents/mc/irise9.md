# MC entries from #2644 (Iris v2 E9), block MC-15460..15469

### MC-15460 — Iris v2 E9 (#2644), 2026-12-23: a peer page's switch-off does not end this page's conversation grants yet

Kind: scope cut

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-23: "Build later", recommended). Date: 2026-12-23. Sweep ref: E9 plan PQ-E9-1 (Agents/stages/2644/PLAN.md).
- Deferred, not refused: on a Node session with two pages, an assistant's "Read app data" turned off (or Iris turned off) on another page reaches this page only through the store2 fast-forward, which does not go through `setAssistantReadsAppData`, so this page's conversation-long grants survive until a run here observes the off. Follow-up: #2755 (clear grants from the fast-forward).
- Related: `MC-15054`, `MC-15059`, `MC-14060`.
