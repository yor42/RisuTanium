### MC-11720 — #1988: uniform throw containment only; no tree rebuild after an outside abort, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the abort1988 session). Date: 2026-12-13. Related: #1988, MC-11484, MC-11485, MC-11486, MC-11570; sizing `%TEMP%\risu-b715\abort1988\result.md`.

**Ruling.** #1988 delivers uniform throw containment for the effects in `registerDbChangeEffects` that do not yet have it (preset, loadouts, plugins, pluginCustomStorage, 6a, the 6b-char mark and the identity effect): a read runs in `try`, its error is rethrown from a microtask, and the mark runs in `finally`. A throw from one of our own effects then no longer aborts the 6b tree in the same update. No tree rebuild is built for a throw from an outside effect. After storesave PR 2 the save side fails safe for a chat left untracked: the narrowed pass re-reads every chat without a covered family, and the write hook marks its proxied writes. A write the hook misses is caught by the idle-net verdict (MC-11570). The cost is carry speed, not data. A reactive rebuild reads stale chat-list values after an aborted Svelte update, so it cannot be relied on. The rejected options added a MEASURE-only abort counter, or attempted a real rebuild.

### MC-11721 — #1988: the two modules marks join the containment scope, 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the abort1988 session). Date: 2026-12-14. Related: #1988, MC-11720; plan `%TEMP%\risu-b715\abort1988\plan-r1.md` OI-1.

**Ruling.** #1988 also contains the modules slot effect's mark and the module reader's mark against a throwing mark (`opts.markContentChanged` when supplied), with the MC-11720 rule: the mark runs in its own `try`, its error is rethrown from a microtask, and the first-run flag is still set. Each gets an S1-style test row. The alternative, a follow-up ticket, was not chosen.
