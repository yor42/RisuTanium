PASS

# VERIFY-D
## Summary
Independent re-check of stage D (clone RisuTanium-folderD, base 55ed364c8). Tests ran under /usr/bin/node v22 (default Node 26 breaks base per IMPL-D); pnpm check under default Node 26. No gaps blocking.

## Evidence
1. Suites: 38 plan/D-C1/importing files + src/ts/themePack + src/lang: 152 files passed, 7195 passed, 1 skipped, 0 failed (localeParity now green after translator). Log: verify/suites.log.
2. Mutants (own copy of harness, own backups, logs in verify/): MD1a MD1b MD2 MD2b MD3 MD4 MD5 MD6a MD6b MD7a MD7b MD8 MD9 MD10 MD11 MD12a MD12b MD12d MD13 MD14 MD15 MD16 MD17 MD18 MD19 MD20 MD20b MD21 MD22a-c MD23 MD24 MD25 MD26 MD27 MD29 MD30 MD31 MD32 MD33 MD34 MX1 (44 runs): each went red on the named D-T/D-C/(i)-(iv) test (assertion failures, names in verify/mutants-*.json); each reverted. After all: `git diff` byte-identical to pre-run snapshot (cmp), git status identical. MD28 unkillable by plan; MD12c retired; not run.
3. Base check (independent): swapped the 10 changed source files to `git show 55ed364c8:` and ran the 8 touched test files: 7 files failed, 51 failed / 275 passed (implementer: 50). Passing-on-base new rows are only (CG) guards, D-C2, the off-desktop D-T5d row, and a D-T6 "nothing shows without a saved approval" negative (killed by MD14); all other D-T rows red. Restored byte-exact (cmp). Not vacuous: each class-G row is red on base or on a named mutant.
4. Scope: 27 modified files + untracked Agents/mc/folderD.md; all within Expected files (tests/toolAllowance.test.ts and toolAuditStore.test.ts untouched; D-T7c in grant gate file, allowed by plan). All LF (git ls-files --eol), git diff --check clean. No src/styles.css, toolGrants/folderGrants etc. changes.
5. pnpm check: exit 0, 12335 files, 0 errors, 9 warnings (tsconfig overwrite-input, pre-existing).

## Gaps / notes (none blocking)
- MD28 (dynamic-import catch) untested by design; Gate 2 reads it.
- Tests not run on CI Node 24.
- Agents/mc/folderD.md untracked (record file, pre-existing per IMPL).
