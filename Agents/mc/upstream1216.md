### MC-12260 — upstream triage #2116: Kimi K3 preserved-thinking flag is ported at LLMFlags number 1001; claudeThinkingAlwaysOn stays at 28, 2026-12-16

- Tag: maintainer decision (relayed by lane A), persisted-format choice. Date: 2026-12-16. Related: #2116, MC-175, MC-223, `Agents/Findings-2026-12-16-upstream-triage.md`.

**Decision.** Option B. Upstream's `kimiK3PreservedThinking` (upstream number 28) is ported into the fork as `LLMFlags` number 1001, next to `claudeMidSystem` 1000 in the fork's own range. The fork keeps `claudeThinkingAlwaysOn` at 28. No renumber and no migration.

**Consequence accepted.** An upstream `.bin` that carries Kimi's 28 on a custom model reads on the fork as `claudeThinkingAlwaysOn` (kept unchanged on export, so lossless, but with that flag's meaning for an Anthropic-format custom model). A fork export carries 1001 for Kimi, which upstream ignores as an unknown number. Fork-range numbers (1000 and up) are the fork's way to avoid clashes with upstream's numbering.

**Why not renumber.** The renumber of `claudeThinkingAlwaysOn` (option A) would have been a Tier 2 persisted-number change right before the 0.1.2 dispatch; the maintainer chose the smaller change and accepts the one-way misread.
