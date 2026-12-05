[APPROVE]

# #1131 stage B: Gate 2 remediation re-check, round 2 (F1-F3 from gate2-fix-r1.md)

## Summary

- F1: both new guard rows are in the diff. Each kills its intended mutant on the intended assertion, and only that row fails (executed).
- F2: the JSDoc sentence is in place and accurate.
- F3: `expect(appendBox.calls).toEqual([])` is in T11-B (j). T11-B (j) still fails without the fix on the `removeLog` assertion, as in round 1.
- Nothing else changed:
  - the application-code hunk is the round 1 fix plus the JSDoc lines;
  - `exportMeasureRelease.test.ts` is byte-identical in content to round 1;
  - all four files stay CRLF-only.
- No findings.

## Findings

None.

## Round 1 findings: disposition check

| Round 1 finding | Verdict | Where met |
|---|---|---|
| F1 SUBSTANTIVE (guards for the new branch) | ACCEPTED | The desktop row "T2 guard: a rejected open whose boot says none leaves the file untouched when the JS route fails before its first put" (`backuplocalExportNative.test.ts`, inside 'the native route and its refusals (T2)') is my P2 verbatim. The Android row "T11-B (j) guard: a rejected open invoke with boot none runs the JS route, whose first append truncates" (`backuplocalExportNativeAndroid.test.ts`, in T11-B) is my P1 verbatim. Both are labelled "Compatibility guard" in their comments, which is the right class. M1 and M2 results are under Evidence. |
| F2 EDITORIAL (JSDoc) | ACCEPTED | `backuplocal.ts` JSDoc of `settleRejectedNativeOpen`: "...and so does an empty slot on a `content://` document, whose `wt` open may have run before the invoke failed". This matches the code (the `documentExists` guard, then `claimTouched`). |
| F3 EDITORIAL (no-append assertion) | ACCEPTED | T11-B (j) asserts `appendBox.calls` equals `[]` before the `removeLog` assertion. It passes with the fix, and without the fix the test still fails at `removeLog` (M0 below). |

## Non-blocking improvements

- Cosmetic only, no class needed: neither new row is followed by the blank line that separates the other tests in those blocks. In the desktop file it is missing before the next T2 test. In the Android file it is missing between the guard and the T11-B (j) comment. It may be fixed or left.

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1131-b-rust`, HEAD `7080ad79344aba25e21f9a6298922d3cec3c7f2b`, plus the uncommitted delta. Untracked `Agents/stages/1131/STAGE_B_HANDOFF.md` is not part of the delta and was not reviewed.

- `fix2.diff` sha256 is 428C2CE69468353A6235DA2F663E91EEC0D356845C31DFBD9E8183A11F33E403, which matches the brief.
- The live `git diff`, saved as `g2\fixr2-live.diff` (sha256 7BFBD40D…), equals `fix2.diff` line for line when line endings are ignored (`-ceq` on the joined lines gave True). The byte sizes differ (6708 vs 6597) only by the saved file's line endings.
- `git diff --ignore-cr-at-eol --stat`: 4 files, +59/-1. That is the same as the plain stat, so there is no line-ending churn.
- CRLF counts:

| File | CRLF | Bare LF |
|---|---|---|
| `backuplocal.ts` | 3743 | 0 |
| `backuplocalExportNative.test.ts` | 1294 | 0 |
| `backuplocalExportNativeAndroid.test.ts` | 758 | 0 |
| `exportMeasureRelease.test.ts` | 101 | 0 |

Executed runs (node via `node node_modules/vitest/vitest.mjs`, vitest v4.1.12, Windows 11):

1. Worktree, the 4 touched files plus `nativeExport.test.ts` and `exportWriters.test.ts`: 5 files, 223 tests, exit 0. Log: `g2\fixr2-vitest.log`.
   - My file set differs from the orchestrator's "4 files, 142". I did not reproduce that count.
2. Scratch `g2\fixr1\`, first re-synced from the worktree: the 8 relevant files were copied, which also removed my round 1 PROBE blocks, and each hash was verified equal. The mutant runs used both native test files (77 tests).

| Run | Exit | Failing test (only one) | Assertion that fails | Log |
|---|---|---|---|---|
| M1: unconditional `claimTouched` in the boot-`none` branch | 1 | "T2 guard: …" | `expected 'kept' to be 'untouched'` (`backuplocalExportNative.test.ts:748`, the `fileOutcomeOf` assertion) | `fixr2-m1.log` |
| M2: `tauriWriter.firstWrite = false` beside the claim | 1 | "T11-B (j) guard: …" | `expected false to be true` (`backuplocalExportNativeAndroid.test.ts:664`, `appendBox.calls[0].create`) | `fixr2-m2.log` |
| M0: the 4-line fix removed (reproducer re-check) | 1 | "T11-B (j): …" | `expected [] to deeply equal [ Array(1) ]` (`backuplocalExportNativeAndroid.test.ts:681`, the `removeLog` assertion; the new no-append assertion passes before it) | `fixr2-m0.log` |

   - After the three runs, the scratch `backuplocal.ts` was restored, and its hash was checked equal to the worktree file.
3. The E2 checker-row mutant (M3, killed) and the probe runs from round 1 are reused as they stand: `exportMeasureRelease.test.ts` and the checker script are unchanged since then.

Not run:
- `pnpm check`: the delta adds comments and tests built from existing helpers. The two test files transformed and ran under vitest.
- cargo and the full suite.

## Open items

None for this gate. E3 and E4 from `gate2-opus-r1.md` stay as recorded known limitations.

## Artifacts (outside the repository, my own)

- Scratch copy `C:\Users\yor42\AppData\Local\Temp\risu-b715\1131b\g2\fixr1\`, now synced to the worktree delta. Its `node_modules` is a junction to the worktree's; remove the junction first if deleting the directory.
- Logs: `g2\fixr2-live.diff`, `g2\fixr2-vitest.log`, `g2\fixr2-m0.log`, `g2\fixr2-m1.log`, `g2\fixr2-m2.log`.
- This report: `g2\gate2-fix-r2.md`.
- No repository writes and no git index operations. The only git commands I ran were read-only: `diff`, `status` and `rev-parse`.
