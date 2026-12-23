DONE (remediation of G2-r1)

## Summary
F1 fixed with a red-before-green test; F2 relabelled; MY2, MY4, MY5 pinned and killed by their mutants. Only the four named files were written.

## Changes
- ManagerAssistantFolders.svelte `changeAuto`: dropped the `fresh.state !== 'ok'` clause (and "not ok" from its doc comment, added a sentence that state does not matter because Remembered grants are unchecked until a run opens them). Gone / already off / at or below still send nothing.
- ManagerAssistantFolders.svelte.test.ts, E-T7d: new test "Turn off and Lower on a row that is not ok yet..." over `unchecked` Remembered and `root-missing` rows: Lower sends once with the fresh rights (incl. 'move') and 4, Turn off sends again with 0.
  - RED on the old code (recorded): `AssertionError: unchecked: expected "vi.fn()" to be called 1 times, but got 0 times`. GREEN after the fix.
- toolGateFolderAutoCreate.test.ts: F2 test renamed "(C) guard for the count refresh: a replace after an off ..." (guard for ME29); MY2 assertion `h.asked[1].view?.autoReason` undefined in E-T5i; new E-T5m stop-during-auto-audit (abort in the audit write hook, `via` null, content contains "Stopped before folder_write ran.", no card, no wire write, no file).
- folderClientAutoCreate.test.ts: new (C) row: the native file already exists so the fake answers `changed` to the auto write; content equals `folderWriteCodeContent('folder_write','changed')`, is not the auto refused text, `autoCreateRemaining(grant)` is still 2 (not halted), file untouched.

## Mutants (in place, run, reverted; sha256 of toolAuthorize.ts and folderclient.ts equal before and after: True/True)
- MY2 (`!auditBroken` removed from the card reason guard): KILLED by E-T5i.
- MY4 (halt on any code, `result.code !== undefined`): KILLED by the new client row.
- MY5 (the `stopped()` check after the auto audit removed): KILLED by E-T5m.

## Verification
- Three changed test files: 3 passed, 73 tests passed.
- Whole `src/lib/Manager` + `src/ts/process/mcp`: 192 files, 4821 tests passed (free RAM 26.6 GB; no teardown error). Output in rem1-suite.txt.
- `svelte-check` with NODE_OPTIONS=--max-old-space-size=8192: COMPLETED 12417 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS (same pre-existing warnings in untouched files as G2-r1).
- The four files have 0 bare LF (CRLF preserved).

## Not done
F3 (ko.ts autoRow) is the translator's.
