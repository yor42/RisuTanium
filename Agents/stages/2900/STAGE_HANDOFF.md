# #2900 stage handoff

- Branch `claude/varcopy`, one PR. Tier 2 (the code decides which chat variables are saved).
- Mechanism: `setChatVar` reports each write it makes through a subject to the optional `RunSubject.beforeChatVarWrite`. `index.svelte.ts:expandChatVariables` keeps the first old value per key for the message at hand and, when the message is refused or throws, restores those keys in place. No copy of the variables remains. MC-16115 is unchanged.
- Changed: `src/ts/process/{chatOrigin.ts,index.svelte.ts}`, `src/ts/parser/chatVar.svelte.ts`; tests `tests/sendChatCbsLimits.svelte.test.ts`, `tests/sendChatCbsSize.svelte.test.ts`, both moved to `happy-dom` because `$state` is a plain object under `node`.
- Tests: the two files 66 passed, 8 skipped. On the old production code the two new reproducers fail. 14 planned mutants (M1 to M12, with M7 and M10 in two forms) all fail a test. `chatVar.sharedGlobals`, `rapidcbsGuard`, `rapidcbsHost`, `parserTarget` and the three `dbChangeEffects` files pass. Type check and full suite are left to PR CI.
- Other #2868 sites: the two prompt parses and the regex-script step pass no `runVar` and copy no variables.
- Gates: Gate 1 REJECT (tests ran on plain objects), then EDITORIAL. Gate 2 REJECT (a type error in a test helper), then a re-check of the fix.
- Unresolved: no Android time for the fix. The #2816 session runs the "T8 Vars" first send with `time-engine.bin`; before #2868 it took 3.2 and 3.9 s (frame gap about 0.5 s), on `2dcd07c06` 19.3 and 19.4 s (gap about 16 s).
- Difference from before: when a refused message created a variable and a later one creates it again, its place in the key order can differ.
