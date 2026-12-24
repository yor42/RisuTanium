[APPROVE]

Summary: the one-line regex fix is correct and the guard keeps its intent. Execution evidence below.

Findings
1. Cause CONFIRMED (executed): old /\bappData\s*:\s*(?!false\b)/ returns true for "appData: false" (one space), "appData: false,", "appData : false" and "appData:\n  false" (backtracking to zero spaces). It returns false only for "appData:false" with no space.
2. New regex /\bappData\s*:(?!\s*false\b)/ (executed on 12 probes): false for appData: false, appData:false, "appData:\n  false", "appData: false,", "appData : false". True for appData: true, appData:true, "appData:\n  true", "appData: appDataInput !== null", "appData: falsey", "appData: false_x", "appData: !false". Every non-false value, including across newlines, is still flagged.
3. Repo scan (all non-test .ts/.svelte under src, scratch script %TEMP%/chk.mjs): old regex matched src/ts/process/utility/schedules/unattendedRun.ts and src/ts/process/utility/utilityConversation.svelte.ts. New regex matches only utilityConversation.svelte.ts. No file newly trips or escapes. 2 matches under old, 1 under new, COMPLETE for the walk of src.
4. unattendedRun.ts line 39: `subTasks: true, canRemind: false, appData: false, propose: false,`. It is the only appData-keyed occurrence there and it is a literal false. utilityConversation.svelte.ts line 2178 passes `appData: appDataInput !== null`, an expression, so it stays the single allowed source.
5. Tests (executed): `node node_modules/vitest/vitest.mjs run` on advertisedForAppData, advertisedForUnattended and unattendedRun tests: 3 files passed, 32 tests passed.

Limitations: the regex misses shorthand `{ appData }` and computed keys; that was already true before the change. Only the named tests were run, not the full suite.
Scratch written: %TEMP%/chk.mjs and this report. No repository writes.
