STATUS: ready for re-review (F1-F4 fixed, E1 applied)

# fix2: Gate 2 r1 remediation, S4b-2

## Changes
- F1 (pullRecovery.ts `lengthsOf`): a `SyncNativeError` with code `io` from `stageLen` leaves no entry (counted failed item via `plainLenOf` null); other codes still propagate. Import of `SyncNativeError` added. E1: `pullRecover` comment now says a crash ends as an `internal` stop.
  Rows (pullRecovery.test.ts): "a stage file whose length cannot be read is an `io` stop that counts, and offers at two" (S4b-GS), "a session code from the length request is no failed item" (busy propagates, nothing counted), "(k2) a staged list whose length cannot be read finishes ... unreadable".
- F2 rows: pullCommit.test.ts b3 arms for a replacing literal asset and a replacing inlay saved before the hold (`changed`, refs named, no N16, lock released) (R10); pullRecovery.test.ts "(f2) a durability check that throws" (R02); "a replaced side leaves this PC digesting to the recorded base state" (R29); b0 row now counts `flush` calls (0) (R35/MB37).
- F3: pullCommit.test.ts "S4-SIDES and S4-GRANTS (post-commit half)": whole pull replacing a synced side; plugin-permissions, restored-keys forages and a ui-prefs local-storage key byte-identical, none opened; order pullLanded < pullSideStarted < pullAdvance. (mcp-tool-calls is a synced side, so not in the device-local set.)
- F4: syncNativeFake.ts `openWriter.finish(finalKey)` keeps an existing value at `finalKey` (aborts the folder writer, resolves) per PieceWriter; logs `store:finish:<key>` for the no-key form and `store:finish-to:<finalKey>` otherwise. No other row relied on the old behaviour (all sync tests pass).

## Evidence (scratch mirror scratchfix2\m, tests: pullRecovery, pullCommit, syncPullRows, pullDurability, pullCommitHold.svelte; baseline 312 tests)
| mutant | result |
|---|---|
| R10 b3 item check `if (false)` | killed (2 failing) |
| R02 r3 throw taken as durable | killed (1) |
| R29 target sides ignored | killed (1) |
| R15 `finish(item.ref)` (MB27) | killed (13) |
| R35 pull flushes before landed check (MB37) | killed (1) |
| F1 stageLen `io` rethrown (the pre-fix behaviour) | killed (2; red evidence) |
| planted plugin_permissions clear after applySideAction (S4-GRANTS) | killed (1) |

## Commands
- 5 files, --maxWorkers=2: first run 311 passed / 1 failed (my row wrongly listed the synced mcp store; fixed), then all pass; mutants above run against the final tests.
- `node node_modules/vitest/vitest.mjs run src/ts/drive/sync --maxWorkers=2`: 28 files, 909 passed, 0 failed.
- `pnpm check` (8192 heap): COMPLETED 12997 FILES 0 ERRORS 9 WARNINGS.
- numstat (git diff, tracked files only): syncPull.ts 101/22 (unchanged by me; mirror mutation only), syncNativeFake.ts 409/2. pullRecovery.ts, pullCommit.ts, pullCommit.test.ts, pullRecovery.test.ts are untracked (new).

## Notes
- syncPull.ts not edited. Line endings preserved (CRLF pullCommit.test.ts; fake edited via Edit).
- One deviation: I removed the MCP store from the pullCommit.test.ts row via a one-off shell string replace (UTF-8 no BOM, CRLF preserved) instead of Edit.
- Not done: advisory items (log the swallowed error, R34 row, expectOf) and E2/E3 (record only).
