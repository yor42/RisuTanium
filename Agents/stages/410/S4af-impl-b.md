STATUS: COMMIT B IMPLEMENTED (not staged, not committed). Host Windows 11, node 24.19.

# implB: S4af commit B (fold, R2/R2b/R2c/R2d/R3, T3, T4, T5-TS, T7)

## Summary
- Green: `node node_modules\vitest\vitest.mjs run src/ts/drive/sync` in the worktree: 23 files, 631 tests passed (commit A alone was 617; +14 = 4 R2/R2d singles, 2 R2c, 5 R2b, R3, T3, T4, T5, X7 = 15 new tests minus one counted differently? count of new test cases: R2, R2c x2, R2b x5, R2d, R3, T3, T4, T5, X7 = 14). pnpm check not run (as instructed).
- No git writes. Mutants only in the scratch mirror.

## Changed files (all CRLF kept; 0 lone LF checked)
- src/ts/drive/sync/pullClasses.ts: `foldKey` and its doc (cites MC-15632; states F equals NFC of the earlier fold followed by the sigma step, so every earlier stop is kept). Escapes `\u03C2`/`\u03C3` written as escapes (the edit tool turns escapes into literal characters, so a PowerShell pass restored them).
- src/ts/drive/sync/tests/pullClasses.test.ts: R2, R2c (2 rows by test.each: J/j+U+030C, W/w+U+030A), R2b (5 pairs), R2d, R3; import of `probeKeyViolation` from '../syncNative'. New rows use \u escapes for non-ASCII.
- src/ts/drive/sync/tests/syncNativePull.test.ts: T3, T4 (in the stage_read / reply describe), T5 (multibyte 4,096/4,097 in the probeKeyViolation describe); imports `decodeLocates`, `decodeStageRead`.
- src/ts/drive/sync/tests/syncPullRows.test.ts: X7 test in S4a-BIGPARENT (kind-2 characterCore frame at a big-parent position).

## Red evidence on the base fold (`key.normalize('NFC').toLowerCase()`), `vitest run .../pullClasses.test.ts` (59 tests, 4 failed)
- R2: `AssertionError: expected 'assets/aς' to be 'assets/aσ'`
- R2c J/j and W/w: `AssertionError: expected [] to deeply equal [ { origin: 'target', ...}, ... ]` (no entry on the base)
- R2d (second arm): `AssertionError: expected 'assets/aς' to be 'assets/aσ'`
- R2b (5) and R3 and R2d first arm pass on the base (compatibility guards), as planned.
After the new fold: 59 passed.

## Rows already green on the base, by design (guards)
T3, T4, T5, X7, R2b, R3: killed by mutants below instead of a base failure.

## Mutants (scratch mirror C:\Users\yor42\AppData\Local\Temp\sync4af\mutB; script mutB-run.ps1, output mutB-results.txt; 3 test files run per mutant: pullClasses, syncNativePull, syncPullRows; baseline in mirror 230 passed)
| mutant | killed by |
|---|---|
| M11 (`ς`->`σ` removed) | R2, R2d |
| M12 (NFC lead, no trailing NFC, sigma kept) | R2c (both rows) |
| M13 (NFD kept, trailing NFC removed) | R2d first arm |
| MN1 (leading NFD -> NFC) | SURVIVES: equivalent on the Gate 1 sample (47.8M and 4.76M inputs), per plan |
| MN2 (leading NFD removed) | SURVIVES: same |
| M14 (device stems added to tauriCreatableViolation) | R3 |
| MA21-g (`bytes.length !== 1 ||` removed in decodeStageRead) | T3 |
| MA21-i1 (`>` -> `>=`), i2 (`> MAX+1n`), i3 (check removed) in readU64 | T4 (all three) |
| MA82-c (`utf8ByteLength(key)` -> `key.length`) | T5 |
| MA110 (kinds always [leaf,parent]) | X7 |

## Deviations / notes
1. BIGPARENT title: kept "mutant MA110" in the describe title, since the X7 arm now exists (plan: remove until added, then keep). No other title change was needed; the new test names carry "(guard; mutant MA110)".
2. T4 is in the stage_read describe block's neighbour (the "reply that is out of place" blocks); placement only.
3. K8 and T6 were done in commit A and not redone.
4. T5-Rust (`parse_probe_keys`) is commit A's.
5. No Linux run; none of commit B depends on the host.

## Not run
`pnpm check`; Rust tests.
