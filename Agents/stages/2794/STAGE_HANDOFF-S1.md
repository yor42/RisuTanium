# Stage handoff: RapidCBS S1 (#2811, parser dispatcher seam)

- Deliverable: PR from `claude/rcbs1` (Closes #2811; Refs #2725, #2794). Base origin/main 286b3e12a.
- Changed files: `src/ts/parser/parser.svelte.ts` (dispatcher), `src/ts/parser/tests/cbs/dispatcher.test.ts` (new), `Agents/mc/rcbs1.md` (MC-15790, MC-15791), this file.

## What S1 built
- `risuChatParser` is now: the MEASURE branch, then `dispatchParse`. The old body is `forkChatParser` (internal). The `{{call::}}` recursion, the cbs.ts injection (`initMatcher`'s `risuChatParser`) and `decodeStyleContent` use `forkChatParser`, so no nested parse reaches the engine.
- `resolveParseChara(arg)` (exported, pure) holds the old inline chara resolution (group last speaker, `'bot'` fallback, `tokenizeAccurate`). S4's adapter must use it instead of its own copy (mutants M18-M20).
- Engine seam: `setParseEngineHook(hook | null)`, `ParseEngineHook = (da, arg) => string | null`, type `RisuChatParserArg` exported. Default `null`: the dispatcher calls `forkChatParser` directly. With a hook: non-string input goes to the fork first; otherwise snapshot `callStack` and `functions`, apply the fork's increment and `> 20` refusal to the caller's object, call the hook with `{...arg}`; a string result is returned; `null` or a throw restores both fields and runs `forkChatParser(da, arg)` on the caller's own object.
- S4 notes: the hook is a stub contract (MC-15790); S4 may change its signature. `dispatchParse` does not call `sync()` yet (S3 loader). The identity-text early return still happens inside the fork, so a hook sees identity text too; S4 may short-circuit.

## Tests (Design T1-T4, T26a)
- New `dispatcher.test.ts`: T1, T2 (three cases), T3, T26a, T4a (golden outputs and depth with no hook, also run green against the pre-seam parser in a scratch worktree), T4b (refusing and throwing hooks equal no hook).
- Existing suites unchanged and green: `src/ts/parser` (71 files, 895 tests) and `src/ts/studio/toggleUses.parserDiff.test.ts`.
- Mutants M1-M5 and M36 applied in a scratch worktree copy (never in-tree): each fails at least one named test (M1/M2 T1; M3 T2/T3; M4 T2/T4b; M5 T3; M36 T26a).

## Gates
- No new Gate 1 (issue: Tier 1, covered by the #2794 Gate 1; MC-15791). Gate 2: fresh adversarial-reviewer (Sonnet), report in session scratch; verdict recorded in the PR.

## Leftovers
- None known. Owed rows: none (no device rows; no user-visible change with no hook installed).
