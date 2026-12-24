DONE (F3-r2 remediation, test-only)

## Changes
- syncNativeFake.ts: FakeStorage gains setItem/removeItem over `data` (CRLF kept). No other row relied on the throwing behaviour: full sync suite passes.
- pullCommit.test.ts (CRLF kept): hoisted spies plus plain-factory vi.mock for the six approval-clear exports (toolGrants, stdioApproval, folderConsent, folderGrantHistory, scriptApprovals clears, and deviceConsentClear's clearDeviceConsentForImport); afterEach clears the spies. Plain factories (not importOriginal) so a planted import is killed by observation, not by a module-load error (stdioApproval loads `window` under node: first attempt showed P5 killed by load failure, replaced).
- S4-GRANTS row: retitled "...byte-identical and calls no approval clear"; asserts all six spies called 0 times across a whole pull (commit, landed, replacing, advance) with a side replaced. Side-store snapshot now sees a ui-prefs write.
- New row: static guard reading every non-test .ts/.svelte under src/ts/drive/sync (tests dir excluded; whole directory, so transitive within the dir is covered), matching import/dynamic import/require specifiers against the six approval-clear module basenames.
- pullGrants.test.ts not created (not needed).

## Mutants (scratch mirror scratchfix3\m, script mut.ps1, results mresults.txt), pullCommit.test.ts only
- P0 no mutant: 97 pass.
- P1 b7 clears side.ui-prefs: killed (1) by the S4-GRANTS row (byte-identity snapshot).
- P4 clearScriptApprovalsForRestore in writeSide: killed (2): spy row + import guard.
- P5 clearWorkspaceStdioApprovalsForRestore: killed (2): same rows (by observation).
- P6 P4 in try/catch: killed (2).
- P7 planted `import '../../process/mcp/toolGrants'` in syncSession.ts: killed (1) by the import guard.

## Commands
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync --maxWorkers=2`: 28 files, 910 passed, 0 failed.
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): COMPLETED 12997 FILES 0 ERRORS 9 WARNINGS.
- numstat syncNativeFake.ts vs HEAD: +415/-2 (cumulative S4b-2 diff incl. earlier rounds; this round adds 6 lines). pullCommit.test.ts is untracked.

## Omissions
No production change. Mutants run on pullCommit.test.ts only, not the other 7 files. Rust not touched.
