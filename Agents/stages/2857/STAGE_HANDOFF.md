# #2857 stage handoff (single stage)

- PR: `claude/rcbsdel`, base 5c5de29b9. Deletes the dormant opt-in RapidCBS engine tree (`src/ts/parser/rcbs/`) and the parser's dispatcher seam. Tier 2, because the build check reads a file that moved. No user-visible change.
- Authority: MC-15957 (scope cut) deferred this deletion to #2857. No new maintainer decision, so no MC entry.

## Where things are now
- Failure cache and breaker of the default engine: `src/ts/parser/rapidcbsNegativeCache.ts` and `rapidcbsBreaker.ts`, beside `rapidcbs.ts`. `refusal.ts` is gone: only one of its kinds was ever remembered, so `remember` takes the key alone. Keys, the 256-entry bound and the breaker window are unchanged.
- Package pin: `util/rcbsPin.json`, with `util/rcbsPin.test.ts`. `util/checkRcbsDist.mjs` reads it by default. On a RapidCBS version bump, update it together with `third_party/rapidcbs/`, the notice and the dependency.
- Shared fixture for tests on the real wasm: `src/ts/parser/tests/cbs/rapidcbsWorld.test-helpers.ts`.
- `engineGroup` is gone. In `scripts.ts`, `isPlainDisplay` decides whether a call shows the engine's ERROR sentence.
- `risuChatParser` calls the JS entry `forkChatParser` directly; that function still offers the text to the default engine.
- The `rapidCbsEngine` data field and its backup rules stay. Nothing reads the field; its interface strings are deleted from all 8 locales.

## Tests
- New: `rapidcbsReactive.svelte.test.ts` (a changed chat variable re-renders a displayed text on both parsers; the default engine had no such test). `parserEntry.test.ts` keeps the golden strings of the old dispatcher test.
- Deleted with the tree: its unit tests and four `rcbs*.engineDiff` files. They compared the dormant router with the JS parser and cannot be pointed at the default engine, which differs from that parser on purpose.

## Gates
Gate 1 EDITORIAL (round 1), Gate 2 APPROVE (round 1, no findings). 23 scratch mutants killed. Type check, full suite and build: PR CI.

## Unresolved
- The comment in `.github/workflows/ci.yml` that calls the wasm "reachable only from its lazy chunk" has been stale since #2842. The file is protected and the check itself is right.

## Next
Lane A merges after the 0.1.4 freeze. No next stage.
