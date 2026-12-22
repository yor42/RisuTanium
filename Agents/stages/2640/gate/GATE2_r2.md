[APPROVE]

# Gate 2 round 2 (remediation re-check): E2a (#2640) built-in Iris, opus-reviewer

## Summary
- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/e2a`, HEAD `7699308c3de4ae7c79980ef835943d724fbbc046`, uncommitted. `git status --short` gives 40 lines, the same before and after my runs (`status-before.txt` and `status-after.txt`, `diff` empty).
- `DIFF_r2.patch` SHA-256 `4c8eacac295f8f4a14a5cfd9672507477e112021bfb6b4a88a7d4f8d0857beec`, which matches the brief. I rebuilt the diff from the worktree without writing to the index (`git diff` plus `git diff --no-index /dev/null <file>` for each untracked file) and compared it file by file. All 38 entries in `DIFF_r2.patch` are byte-identical to the live worktree. My rebuild has 4 more entries, all under `Agents/`, which the brief's patch leaves out.
- Fix delta: I split `DIFF.patch` and `DIFF_r2.patch` by file. Exactly 4 entries differ: `hybridPersona.ts`, `assistantPersona.svelte.test.ts`, `assistantStore.svelte.test.ts` and `builtinIris.svelte.test.ts`. The other 34 entries are byte-identical, so the remediation stayed within its claimed scope.
- S1 is closed (executed). E1 and E2 are closed. E3 concerns hand-back and PR text, not the code diff; the orchestrator carries it (see the disposition below). I found no new finding, no Maintainer question and no new-risk hold.

## Disposition of round-1 findings
### S1 (SUBSTANTIVE, verification-gap): CLOSED
- Closure condition from round 1: a row where `irisEnabled` is absent (and ideally non-`true` values) and `builtinIrisAtBoot()` leaves `utilityAssistants` and `taskPresets` unchanged, with no notice and no `markBootWrite`, failing under the `=== false` mutant.
- Code: the "E2-T17/E2-T12: the gates" block in `builtinIris.svelte.test.ts` now has a `test.each` with three rows:
  - absent: the key is deleted after `page()`, and `Object.hasOwn(DBState.db, 'irisEnabled')` is asserted false, so "absent" really is absent rather than `undefined`-valued;
  - `'yes'`;
  - `1`.
  Each row calls `builtinIrisAtBoot()` and asserts that `utilityAssistants` and `taskPresets` are `undefined` and that `h.notice` and `h.bootWrite` were not called. The fixture is a writable store2 page with the desktop transport mocked on. Without the gate, the reconcile would therefore reach the seed.
- Executed in a fresh scratch copy:
  - M5 (`irisEnabled === false`): killed. Exit 1, 3 of 33 tests fail, exactly the absent, `yes` and `1` rows (`mut-M5.log`).
  - M9 (`!DBState.db.irisEnabled`, the truthiness variant): killed. Exit 1, the `yes` and `1` rows fail (`mut-M9.log`). The non-`true` values are pinned too.
- Source unchanged: `builtinIrisReconcile.ts:36` is still `if (DBState.db.irisEnabled !== true) {`.

### E1 (EDITORIAL): CLOSED
- Code: `sendPersonaOf` in `hybridPersona.ts` drops `&& typeof view.persona === 'string'`. The order is:
  1. a non-blank own string persona;
  2. otherwise, for the built-in, `BUILTIN_IRIS_PERSONA`;
  3. otherwise `personaOf(preset)`.
  This matches plan step 7, MC-15241 ("With no persona of its own ... sends the installed build's Iris voice text") and `duplicateAssistant` (`assistantStore.ts:154`, `!(typeof copy.persona === 'string' && copy.persona.trim() !== '')`). The view encodes an absent persona as `''` and a non-string one as `null` (`assistantRead.ts:100`), so the two rules now agree for an absent, blank and unreadable persona alike. An unreadable record has `id: null` (`assistantRead.ts:86`), so `isBuiltinIris(null)` is false and it still falls back to its preset. That is unchanged.
- Doc comment: it now says "no non-blank string persona of its own (including a stored persona this build cannot read)", which matches the code.
- New row (E2-T9): `persona: { future: 'shape' }` gives view persona `null`, the shipped text on `{ persona: '' }` and on `PRESET-VOICE`, and `canStartHybrid` true.
- Executed:
  - M4r (restore the `typeof` clause): killed. Exit 1, 1 of 45 fails, the new row (`mut-M4r.log`).
  - M7 (built-in branch moved ahead of the own-persona branch): killed. Exit 1, "an own persona wins; ..." fails (`mut-M7.log`). The claim that a non-blank own string persona still wins is therefore pinned.
- Touched behaviour checked for new defects:
  - Callers: `canStartHybrid` (Manager, Home, startup resume, workspace pick, `managerStart`), `UtilityScreen` `effectivePersona` and the Hybrid send in `utilityConversation.svelte.ts`. For the built-in with an unreadable persona, each now sees the shipped text, which is MC-15241's rule.
  - The Manager still shows `personaUnreadable` ("This persona can't be read, so it can't be edited here.") for that state. That copy makes no claim about what is sent, so it does not contradict the change.
  - Nothing is written: `sendPersonaOf` stays pure.

### E2 (EDITORIAL): CLOSED
- The header sentence about mutants is gone. The `AM-1` title now reads "the repair branch counts an unreadable entry with the preset id as present, so nothing is pushed". E2-T5's title lost its "evidence is ... mutant" clause.
- Re-grep over all 2013 added lines of `DIFF_r2.patch`, including the untracked new `src` files. Pattern `round [0-9]|MAJOR|MINOR|mutant|brief|first implementation|previously|no longer|used to|AM-[0-9]`:
  - case-sensitive: 0 hits;
  - case-insensitive: 0 hits.
- A wider sweep (`\bround\b|reproducer|gate [0-9]`) finds only:
  - the `round` loop variable in the Manager test, which is not a comment;
  - "reproducer" in four titles. Round 1 accepted these as rows that run red on the base. They are unchanged.

### E3 (EDITORIAL, hand-back and PR text): carried, outside the code diff
- No code change was expected, and none appears in the delta. The orchestrator carries the corrected rows to the PR text:
  - row 11: T7 exists;
  - row 14: the locales are done;
  - row 13: now accurate after E1;
  - AM-2: T22b (f) is a compatibility guard, not evidence of the placement.
- This report does not re-list E3 as an open finding of this round, because the reviewed artifact (the code diff) contains no editorial defect. When the PR text is written, check that it carries these corrections.

## New findings
None. Raw count 0.

## Rebuttals from the previous round
None was raised: the remediation accepted all round-1 findings.

## Observations (no finding)
- Line endings:
  - The three touched tracked files are CRLF in the working copy (`core.autocrlf=true`; the blobs are LF). The diff stat for `hybridPersona.ts` is 6+/1-, so there is no whole-file churn.
  - `builtinIris.svelte.test.ts` is untracked and LF-only, as in round 1. Git converts it on add (git's own warning).
  - No change from round 1.
- Round-1 non-blocking improvements (M6 repair-preset model; T8b's read-only row with Iris on) were not taken up. They stay advisory.

## Evidence and commands (exit codes)
1. `sha256sum DIFF_r2.patch DIFF.patch`: `4c8eacac...beec` and `0a9124b0...dd90`, both matching. Exit 0.
2. Per-file split and `diff -rq split_DIFF split_DIFF_r2`: exactly the 4 files above differ.
3. Live rebuild, `git -C <worktree> diff` plus `git diff --no-index /dev/null` per untracked file, then a per-file `cmp` against `DIFF_r2.patch`: 38 of 38 identical. The only extras are the 4 `Agents/` entries.
4. From the worktree: `node node_modules/vitest/vitest.mjs run` on the six files:
   - `builtinIris.svelte.test.ts`
   - `assistantPersona.svelte.test.ts`
   - `assistantStore.svelte.test.ts`
   - `src/ts/bootstrap.builtinIris.test.ts`
   - `src/ts/setting/accessibilitySettingsData.irisEnabled.test.ts`
   - `src/ts/process/utility/tests/assistantDelete.svelte.test.ts`

   Result: 6 files, 93 of 93 tests pass, exit 0 (`run6.txt`).
5. Scratch copy `g2r2scratch\mut`: built fresh with robocopy of `src`, `patches`, `docs/design` and the root config files, plus a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. `diff -rq` of `src` against the worktree's `src` before mutating: identical, exit 0.
6. Mutants (`runmut.sh` and `mutate.mjs`; `mutants-g2r2.txt`, `mutants-g2r2-M7.txt`):

   | id | mutation | files | result |
   |---|---|---|---|
   | M5 | `irisEnabled === false` | BI, accessibilitySettingsData.irisEnabled, bootstrap.builtinIris, rtbBuiltinIrisRestore | killed, exit 1, 3 failed / 33 |
   | M9 | `!DBState.db.irisEnabled` | BI | killed, exit 1, 2 failed / 26 |
   | M4r | re-add `typeof view.persona === 'string'` | assistantPersona, BI, builtinIrisPlugin | killed, exit 1, 1 failed / 45 |
   | M7 | built-in branch before own persona | assistantPersona, BI, builtinIrisPlugin | killed, exit 1, 1 failed / 45 |

   - M7's first attempt failed to apply because its anchor was LF and the file is CRLF. Nothing was mutated (the script restores and removes its backup on a missing anchor). M7 was re-run after the script was made CRLF-aware.
   - Restored-state run of BI and assistantPersona: 44 of 44 pass, exit 0.
   - No `.g2r2bak` file remains.
   - The mutated scratch files are byte-identical to the worktree after restore (`diff -q`).
7. `pnpm check`: not re-run. The fix changed no types or signatures. It removed one boolean clause and added test rows, which use the file's existing `page(extra: Record<string, unknown>)` and an `as unknown as Record<string, unknown>` cast at the delete. The remediation's run (`fix-check.txt`, exit 0, 0 errors, 9 warnings) is the evidence I accepted. It is not re-executed by me.
8. `git -C <worktree> status --short` after all runs: identical to before (`diff` empty, exit 0). HEAD is unchanged.

## Maintainer questions
None.

## Artifacts (outside the repository, under `C:\Users\yor42\AppData\Local\Temp\risu-b715\e2a\`)
- `GATE2_r2.md`: this report.
- `g2r2scratch\`:
  - `status-before.txt`, `status-after.txt`;
  - `cur_tracked.patch`, `cur_untracked.patch`, `cur_all.patch`, `untracked.txt`;
  - `split_DIFF\`, `split_DIFF_r2\`, `split_cur\`, `added.txt`;
  - `run6.txt`;
  - `mut\` (the scratch copy with its `node_modules` junction);
  - `mutate.mjs`, `runmut.sh`, `mutants-g2r2.txt`, `mutants-g2r2-M7.txt`;
  - `mut-M5.log`, `mut-M9.log`, `mut-M4r.log`, `mut-M7.log`, `mut-restored.log`.
- `status-before.txt` was first written to `e2a\` by mistake and moved into `g2r2scratch\` right away.
- No repository file was written. No git index or ref operation was run.
