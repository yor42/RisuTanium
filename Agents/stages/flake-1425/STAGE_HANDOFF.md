# Stage handoff: flake-1425 (Tier 1, test-only)

- Branch `claude/flake-1425`; PR body `Closes #1425`.
- Changed file: `src/ts/usage/usageCallSites.test.ts` (the two Utility-send tests).
- Cause (CI attempt-1 logs of runs 47585503582, 47588647877, 47592903267, shard 3): the Hybrid test failed in all three; two with `ReferenceError: window is not defined` at platform.ts:19 via alert.ts and characters.ts, one with `request` never called (`calls[0]` undefined). The test runs in `node`, where `window` does not exist; the real `../../tokenizer` import (lazy, `estimatePrompt`) fails with exactly that error here (probed in a scratch test), and the run-end `import('../mcp/toolAudit')` is started without a wait. Both load the real chat pipeline lazily and settle on the shard's loader timing. Not reproduced locally in 8 concurrent runs plus a 3 s wait, so the late-settle ordering is the working explanation, not a measured one.
- Fix: stand-ins for `../tokenizer`, `../process/mcp/toolAudit` and the model context window (so the tokenizer path is exercised through the stand-in). The Hybrid test also asserts the stand-in tokenizer ran.
- Evidence: 4/4 pass; mutant (`usagePurpose: 'utility'` at the request call in utilityConversation.svelte.ts) turns the Hybrid test red (`expected 'utility' to be 'hybrid'`), source restored; localeParity/areaParts/StudioPresetAdvancedForm tests pass; `pnpm check` 0 errors.
- Other tests in src/ts/usage with the lazy doMock pattern: none (only usageCallSites.test.ts). Tests under src/ts/process/utility/tests drive the same module; none was shown failing, so none were changed.
- Leftovers: none. No device rows, no en.ts keys, no MC entries.
