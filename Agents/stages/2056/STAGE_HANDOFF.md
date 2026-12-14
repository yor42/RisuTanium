# #2056 stage handoff (single stage)

- Ticket: #2056, plugin update drops extra keys other plugins stored on the entry. Branch `claude/pluginkeys`, base origin/main 864dc2a8c. PR: see the branch's PR (Closes #2056).
- Tier 2, critical contract: persisted shape of a `db.plugins` entry after an update (MC-9966, MC-175, MC-11897).

## Architectural decision
`carrySavedValues` (src/ts/plugins/pluginListMerge.ts) now copies every own key of the live entry that is not one of the 12 `RisuPlugin` keys (`APP_OWNED_PLUGIN_KEYS`), then spreads the header-derived entry over it, then the `realArg` carry and `enabled`. All three update callers share it: `applyPluginChanges`, `applyPluginBatch` (pluginBatch.ts) and the `importPlugin` replace path (plugins.svelte.ts). Foreign values are kept by reference; `__proto__` stays an own data key (defineProperty). A type-level exhaustiveness const fails `pnpm check` if `RisuPlugin` gains a key the list lacks. No format change, no migration. Recorded as MC-11950; limitation MC-11951 (list writes still ignore an incoming entry's own foreign keys).

## Changed files
- src/ts/plugins/pluginListMerge.ts (fix + doc comments)
- src/ts/plugins/pluginBatch.ts, src/ts/plugins/plugins.svelte.ts (comments only)
- src/ts/plugins/tests/pluginForeignKeys.test.ts (new), src/ts/plugins/tests/importPluginUpdateTarget.svelte.test.ts (T5 describe), src/ts/plugins/tests/pluginListMerge.test.ts (header comment)
- Agents/mc/pluginkeys.md, this file

## Tests and gates
- Red on base 864dc2a8c: 21 reproducers failed for the missing foreign keys (guards T2, install, no-mutation passed).
- Green: 6 targeted files, 120 tests. `pnpm check` (12 GiB heap): 0 errors.
- Mutants M1-M8 all killed (M8 also by `pnpm check`); MX1 (spread order) is equivalent.
- Gate 1: opus-reviewer [EDITORIAL], F1-F5 applied. Gate 2: opus-reviewer [EDITORIAL], E1-E3 comment wording applied after the gate; targeted tests re-run green.

## Unresolved / leftovers
- MC-11951: follow-up only if the maintainer wants plugin-written keys accepted through plugin-list writes.
- No committed test drives a `$state`-proxied live entry (Gate 2 N1; covered by the reviewer's scratch diagnostic).
- Coordination: #1682 (claude/modplug) does not touch pluginListMerge.ts; no file overlap.

## Next stage
None. Lane A merges after green CI and removes the worktree.