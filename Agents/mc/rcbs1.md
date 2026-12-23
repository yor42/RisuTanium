### MC-15790 — RapidCBS S1 (#2811), 2026-12-23: the dispatcher's engine hook is a null-by-default setter with a refuse-or-throw contract

Kind: scope cut

- Tag: decisions (session design call inside the #2794 Gate 1 envelope; no maintainer question). Date: 2026-12-23. Sweep ref: none.
- Decided: S1 ships `setParseEngineHook(hook | null)` in `parser.svelte.ts`. With no hook (the default and the only state S1 ships), `risuChatParser` is `forkChatParser` byte for byte. A hook returns the rendered string, or `null` to refuse; a throw also refuses. Both restore `callStack` and `functions` and re-render with the fork on the caller's own options object. The engine receives a copy (`{...arg}`) after the fork's depth increment and `> 20` refusal. Non-string input reaches the fork before the hook.
- Deferred: the real engine adapter, the loader and the setting (S2/S3/S4). S4 may change the hook's signature; nothing in S1 binds it.
- Related: `Agents/stages/2794/DESIGN.md` S1, MC-15700.

### MC-15791 — RapidCBS S1 (#2811), 2026-12-23: S1 ran as Tier 1 with a Gate 2 only

Kind: scope cut

- Tag: gates (process note). Date: 2026-12-23. Sweep ref: none.
- Decided: issue #2811 states Tier 1, covered by the #2794 Gate 1 (design v8, S1 section unchanged since v4). The session brief said Tier 2; S1 followed the issue and design: short in-session plan, no new designer plan, no new Gate 1. The default path stays byte-identical (golden test T4a, also run against the pre-seam parser), which is why Gate 2 does not need opus-reviewer.
- Deferred: nothing.
- Related: MC-2746 (size tiers).
