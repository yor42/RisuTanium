STATUS: DONE

# Mutants of #2585 commit 2a (#410 S5, PR 2)

## Summary

- Run 90, killed 80, survived 10 (equivalent 2, test gaps 8). Every gap is red with a proposed test that is green without the mutant. Not run: none of the brief.
- No production defect found. All survivors that are gaps are behaviour the production code has right.
- C12 is red on the present rows only by a TypeError thrown out of `parseChoice` (not an import or type-check error). A one-line stricter assertion (below) makes it red by assertion; verified.
- Other reds that are not an `AssertionError`: MS42 is a `toBeGreaterThan` matcher raising TypeError on a null repair; MS20 one of two reds is the fake's `order` refusal thrown, the other is `didOf`; MS76c has 1 AssertionError and 5 TypeErrors. Each counts.
- Editorial, not changed: several `describe` titles name the wrong mutant (S5-OVER-ONCE says MS64, is MS20; S5-SETUP2 says MS54, is MS40; S5-PUBLISH-SAME says MS11, is MS19; S5-EXPECT says MS63, is MS21; S5-MAP says MS66, MS70; S5-KEEPMINE says MS58-MS60).

## Method, control, hash proof

- Scratch copy `%TEMP%/risu-b715/sync5/mut2a/copy`: tracked files with working-tree content plus untracked files under `src`, without `Agents/`, `.claude/`, `docs/` and key files; `node_modules` through a junction, removed afterwards with a non-recursive `rmdir` (the target still lists its entries; `mut1` untouched).
- Each mutant: `S5_MUT=<name>`, one vitest run, applied by a load-time transform (`copy/vitest.mut.mjs`, `mutants.json`); it throws unless every edit matches exactly once. All reported runs show the mutant applied, 0 setup errors, 0 timeouts.
- Command (from the copy): `node node_modules/vitest/vitest.mjs run <named files> --config <copy>/vitest.mut.mjs --maxWorkers=2 --reporter=default --reporter=json`; at most 5 files per run, one run at a time, memory gate 5/6 GB. Driver: `run.py`. A survivor of its own files was also run against the rest of syncRun, syncRunAnswers, syncRunMarks, syncCases, syncPullRows, syncPushRows.
- Unmutated control before the series: 475 + 50 = 525 passed, 0 failed (6 files). With the proposed tests added: 484 + 50 = 534 passed, 0 failed.
- Pure rows: all rerun (not only changed ones), because `syncCases.ts` carries a modification time (05:53) later than most of the 2a1 mutant runs and no snapshot from before it exists to compare. Every edit string still matched once. All killed.
- Worktree: SHA-256 of the 61 files of `src/ts/drive/sync` identical before and after (`sync.sha.before` / `.after`, both lists hash to 87fb6f5ca2db99a838839636fe7f37ada81562623dca9767e447156cd2331746); `git status --porcelain` identical. No repository file written.
- Not run: pnpm, cargo, build, `pnpm check`; the proposed tests are not type-checked.

## Table

Titles are `file: full title`; up to 3 shown, full lists in `logs/<name>.result` (survivors and C12: `logs1/<name>.first`). Exact edits are in "Exact changes".

| Mutant | Change | Verdict | Red tests |
|---|---|---|---|
| MS15 | syncCases.askOf drops restored/table warnings on an ask of another case | killed (17 red) | syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) a restore joins diverged, competing and rollback: one ask that says so<br>syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) a new tip, another mark, another warning, another case or a named store changes the key<br>syncRunMarks: S5-BIN: a real import or restore point is named before this PC's data goes up (guard; mutant MS54) (a) an older .bin through importLegacyTree with a tip above: diverged names it<br>+14 more |
| MS16 | judgeChoice does not compare pending.mark (restored = false) | killed (15 red) | syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) S5-CHOICE-RESTORE: another mark, or none, keeps the choice and says restored<br>syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) S5-CHOICE-TABLE: a lost table keeps the choice once; with table in noted it resumes<br>syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) diverged, killed at after:pushBegin: asked, naming it, until Publish finishes<br>+12 more |
| MS17 | syncRun.tables leaves an invalid choice in the record (choiceDrop removed) | killed (2 red) | syncRunMarks: S5-CHOICE: a killed Mine is finished without a question (guard; mutant MS17) a sync outside the choice drops it for good: after Cancel and the removal of that sync it does not resume<br>syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) a dropped choice leaves its mark: T1 over a restore still asks (mutant MS59) |
| MS19 | publishAs returns unchanged when the built state equals the base state | killed (22 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a missing manifest', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'an envelope that does not open', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a key this PC cannot hold', on an unchanged PC<br>+19 more |
| MS20 | publishAs passes over again after a rebuild | killed (2 red) | syncRun: S5-OVER-ONCE: a begin over a pending passes `over` only once (guard; mutant MS64) a Mine over a damaged record, with one leaf failing to seal<br>syncRun: S5-OVER-ONCE: a begin over a pending passes `over` only once (guard; mutant MS64) a Mine over a pull pending, with one leaf failing to seal |
| MS21 | pullPrepare does not check expect.state | killed (2 red) | syncRun: S5-EXPECT: an edit saved between the classification and the pull's own build stops the pull (guard; mutant MS63) stop saved, nothing written, the edit kept<br>syncRun: S5-EXPECT: an edit saved between the classification and the pull's own build stops the pull (guard; mutant MS63) an answered pull names the state of its question |
| MS22a | keyOf without the tips | killed (5 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) a new tip, another mark, another warning, another case or a named store changes the key<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) join: a new tip<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) competing: a new tip<br>+2 more |
| MS22b | keyOf without the mark | killed (6 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) a new tip, another mark, another warning, another case or a named store changes the key<br>syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) use and finish are bound to this PC state and held values; mine is not<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) join: a restore<br>+3 more |
| MS22c | answerStands lets use act without the state | killed (6 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) use and finish are bound to this PC state and held values; mine is not<br>syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) a store decision needs a named store, and synced needs a copy and this state<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) join: Use refuses a later edit<br>+3 more |
| MS23 | an answer to broken-sync acts without this run's own pull | killed (1 red) | syncRunAnswers: S5-STALE: a broken tip that became whole is pulled by the run that got Mine (guard; mutant MS23) the answer is void |
| MS24-pull-missing | PULL_STOPS missing: broken -> unchanged | killed (6 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a missing manifest', on an unchanged PC<br>syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) before the begin: no begin, Mine acts<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) broken-sync: a new tip<br>+3 more |
| MS24-pull-damaged | PULL_STOPS damaged: broken -> unchanged | killed (11 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'an envelope that does not open', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a key this PC cannot hold', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a malformed manifest', on an unchanged PC<br>+8 more |
| MS24-pull-record-full | PULL_STOPS record-full: broken -> unchanged | killed (2 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a record too small', on an unchanged PC<br>syncRun: S5-RECFULL: a pull the record cannot hold writes nothing (guard; mutant MS62) over: no record write, a broken-sync question with the count, and Keep mine publishes |
| MS24-pull-newer | PULL_STOPS newer: newer -> broken | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a pull that stops newer closes with discard and asks nothing |
| MS24-pull-needs-choice | PULL_STOPS needs-choice: internal -> unchanged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a pull that answers needs-choice is internal |
| MS24-pull-pull-pending | PULL_STOPS pull-pending: internal -> unchanged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a pull that answers pull-pending is internal |
| MS24-pull-unchanged-to-broken | PULL_STOPS saved (unchanged arm): -> broken | killed (3 red) | syncRun: S5-EXPECT: an edit saved between the classification and the pull's own build stops the pull (guard; mutant MS63) stop saved, nothing written, the edit kept<br>syncRun: S5-EXPECT: an edit saved between the classification and the pull's own build stops the pull (guard; mutant MS63) an answered pull names the state of its question<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a pull that answers saved stops with that code, never a question |
| MS24-pull-unchanged-to-internal | PULL_STOPS io (unchanged arm): -> internal | killed (2 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a pull that stops io stays a stop, never a question<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a pull that answers io stops with that code, never a question |
| MS24-push-newer | PUSH_STOPS newer: newer -> internal | killed (3 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a record that cannot be read at all: newer closes with discard, io stops<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers pull-pending is internal, and one that answers newer closes with discard<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a commit key of a newer version stops newer with discard |
| MS24-push-folder-changed | PUSH_STOPS folder-changed: internal -> unchanged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers folder-changed is internal |
| MS24-push-not-fast-forward | PUSH_STOPS not-fast-forward: internal -> unchanged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers not-fast-forward is internal |
| MS24-push-needs-choice | PUSH_STOPS needs-choice: internal -> unchanged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers needs-choice is internal |
| MS24-push-pull-pending | PUSH_STOPS pull-pending: internal -> unchanged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers pull-pending is internal, and one that answers newer closes with discard |
| MS24-push-verify-failed | PUSH_STOPS verify-failed (unchanged arm): -> internal | killed (4 red) | syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) no base and only that root, reading ok: a first push that supersedes it, one tip, no question<br>syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) no base and only that root, reading damaged: a first push that supersedes it, one tip, no question<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers verify-failed stops with that code<br>+1 more |
| MS24-push-io | PUSH_STOPS io (unchanged arm): -> internal | killed (2 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a record that cannot be read at all: newer closes with discard, io stops<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a push that answers io stops with that code |
| MS24-commit-too-new | storeMarkOf too-new commit key -> store-damaged | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a commit key of a newer version stops newer with discard |
| MS24-commit-absent | storeMarkOf absent commit key read as mark none | SURVIVED, gap (red with new test) | new: syncRun: S5-MAP: a commit key that goes bad between the build and the begin stops the push (guard; mutant MS24) absent at the comparison before the begin: store-damaged, no begin |
| MS24-commit-damaged | storeMarkOf damaged commit key read as mark none | SURVIVED, gap (red with new test) | new: syncRun: S5-MAP: a commit key that goes bad between the build and the begin stops the push (guard; mutant MS24) damaged at the comparison before the begin: store-damaged, no begin |
| MS24-push-declined | a declined publish is answered as an internal stop | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a declined low-space question on a push records nothing |
| MS24-pull-declined | a declined pull does not discard at the close | killed (1 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a declined low-space question on a pull records nothing and discards |
| MS40 | marker copies ignored | killed (1 red) | syncRun: S5-SETUP2: a folder set up twice stops with nothing written (guard; mutant MS54) one marker copy: set-up-twice, no view or record write |
| MS42 | own-tip repair skipped before a pull | killed (1 red) | syncRun: S5-OWNTIP: this PC's own last root is repaired before a tip above it is pulled (guard) the manifest of the base root, gone from the folder, is put back before the pull begins |
| MS54a | restoredSince ignores the recorded mark (signal only) | killed (27 red) | syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) a restore is another mark than the recorded one; without a mark the signal decides over a base only<br>syncRunMarks: S5-BIN: a real import or restore point is named before this PC's data goes up (guard; mutant MS54) (a) an older .bin through importLegacyTree: publish, then quiet<br>syncRunMarks: S5-BIN: a real import or restore point is named before this PC's data goes up (guard; mutant MS54) (b) an older .bin through the stream importer: publish, then quiet<br>+24 more |
| MS54b | with nothing pending only the restore signal is asked | killed (26 red) | syncRunAnswers: S5-ANSWER (h) and (i): Mine acts on each ask of the sweep (guard) publish with a change over the base<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish with a change over the base: a new tip<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish with a change over the base: a restore<br>+23 more |
| MS55 | pushBegin gets a mark read at the begin instead of plan.mark | killed (1 red) | syncRunMarks: S5-MARK: the record's mark moves only with data that was published or landed (guard; mutants MS54-MS56, MS70) (g) the store replaced between the last comparison and the begin: the mark of the comparison is recorded (mutant MS55) |
| MS56a | the mark is not compared after a build | killed (5 red) | syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) the store replaced after the build and before the begin: moved, no begin<br>syncRunMarks: S5-MARK: the record's mark moves only with data that was published or landed (guard; mutants MS54-MS56, MS70) (e) the store replaced between the classification and the build: moved, nothing written<br>syncRunMarks: S5-MARK: the record's mark moves only with data that was published or landed (guard; mutants MS54-MS56, MS70) (e) the store replaced while the build reads: moved, nothing written<br>+2 more |
| MS56b | the mark is compared only before a build (first and rebuild), not after it | killed (2 red) | syncRunMarks: S5-MARK: the record's mark moves only with data that was published or landed (guard; mutants MS54-MS56, MS70) (e) the store replaced while the build reads: moved, nothing written<br>syncRunMarks: S5-MARK: the record's mark moves only with data that was published or landed (guard; mutants MS54-MS56, MS70) (g) the store replaced between the last comparison and the begin: the mark of the comparison is recorded (mutant MS55) |
| MS57a | key compares interrupted | killed (3 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) shown-only facts leave the key: interrupted, dirty, which sync broke, state, unreadable, the order of the tips<br>syncRunAnswers: S5-ANSWER (a) and (b): an ask that carries `interrupted` is answered by the next run (guard; mutant MS57) after a dropped pull: Mine acts in that run<br>syncRunAnswers: S5-ANSWER (a) and (b): an ask that carries `interrupted` is answered by the next run (guard; mutant MS57) after a dropped choice: Mine acts in that run |
| MS57b | key compares dirty | killed (7 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) shown-only facts leave the key: interrupted, dirty, which sync broke, state, unreadable, the order of the tips<br>syncRunAnswers: S5-ANSWER (d): a rollback asked on an unchanged PC acts after an edit (guard; mutant MS57) one edit between the ask and Mine<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) rollback: Mine takes a later edit<br>+4 more |
| MS57c | key compares which sync broke | killed (3 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) shown-only facts leave the key: interrupted, dirty, which sync broke, state, unreadable, the order of the tips<br>syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) behind the begin after an asset a chat names was written: the first run already asks diverged, and Mine acts<br>syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) the same, the tip made whole before the answer: Use takes it in that run |
| MS58a | over left out over a kept choice in the answered pull | killed (2 red) | syncRunAnswers: S5-ANSWER (e): an ask over a kept choice that warns of a restore (guard) Use acts<br>syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) Use on diverged instead: one write replaces the push, the sync becomes the base |
| MS58b | over left out over a kept choice in the pull without a question | killed (1 red) | syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) equal to the base with a tip above: pulled without a question |
| MS59a | T1 publishes without asking over a kept choice with a warning | killed (7 red) | syncRunAnswers: S5-ANSWER (h) and (i): Mine acts on each ask of the sweep (guard) publish over an empty folder<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish over an empty folder: a new tip<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish over an empty folder: a restore<br>+4 more |
| MS59b | T1 publishes without asking over a mark that differs (no kept choice) | killed (1 red) | syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) a dropped choice leaves its mark: T1 over a restore still asks (mutant MS59) |
| MS60a | an own verify-failed root counts as a root (names hide nothing) | killed (3 red) | syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) no base and only that root, reading ok: a first push that supersedes it, one tip, no question<br>syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) no base and only that root, reading damaged: a first push that supersedes it, one tip, no question<br>syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) the run whose own verify of a pending push fails goes on to the first push, hashing a literal asset in the failed phase |
| MS60b | the names of an own verify-failed root hide a tip | SURVIVED, gap (red with new test) | new: syncRun: S5-CASES: an own verify-failed root does not hide a sync it names (guard; mutant MS60) a push whose verify failed names the base, which stays a tip: the next run pushes again without a question |
| MS62 | the failed counters are not in the record size | killed (2 red) | syncRun: S5-RECFULL: a pull the record cannot hold writes nothing (guard; mutant MS62) the default limit leaves 512 KiB of the 8 MiB cap, and each replacing entry has room for its counter<br>syncRun: S5-RECFULL: a pull the record cannot hold writes nothing (guard; mutant MS62) just under: it pulls, and with every item failing once after the landing the counted record still reads |
| MS63 | an answer to broken-sync is void when the failing object is located ok (detail invalid) | killed (6 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a malformed manifest', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a malformed bucket', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a malformed leaf', on an unchanged PC<br>+3 more |
| MS64 | the ask after a broken pull is formed from the build before it (no second build) | killed (2 red) | syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) behind the begin after an asset a chat names was written: the first run already asks diverged, and Mine acts<br>syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) the same, the tip made whole before the answer: Use takes it in that run |
| MS66a | a kept choice is dropped when the run ends unchanged | killed (1 red) | syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) equal to the base with the base the only tip: unchanged twice, the record kept, and asked after an edit |
| MS66b | a kept choice is dropped when the run ends in an ask | killed (9 red) | syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) diverged, killed at after:pushBegin: asked, naming it, until Publish finishes<br>syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) diverged, killed at after:putObjects: asked, naming it, until Publish finishes<br>syncRunMarks: S5-CHOICE-RESTORE: a killed Mine and then a restore (guard; mutants MS16, MS58, MS59, MS66) diverged, killed at after:pushPrepare: asked, naming it, until Publish finishes<br>+6 more |
| MS70 | T4 without L pushes over a plain push pending although a warning holds | killed (5 red) | syncRunAnswers: S5-ANSWER (h) and (i): Mine acts on each ask of the sweep (guard) publish over a plain push still pending<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish over a plain push still pending: a new tip<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish over a plain push still pending: a restore<br>+2 more |
| M40 | lineage cap 32 | killed (1 red) | syncRun: S5-LIN256: a root names at most 256 ancestors (compat) 300 recorded ancestors: 256 kept, the two id lists under 16 KiB |
| M88 | Keep mine names only the losers, not their exclusive lineage | killed (10 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a missing manifest', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'an envelope that does not open', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a key this PC cannot hold', on an unchanged PC<br>+7 more |
| M89a | Cancel at the stop publishes (no answer on broken-sync publishes) | killed (17 red) | syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a missing manifest', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'an envelope that does not open', on an unchanged PC<br>syncRun: S5-KEEPMINE: a tip that cannot come in asks broken-sync, and Keep mine supersedes it (guard; mutants MS58-MS60) 'a key this PC cannot hold', on an unchanged PC<br>+14 more |
| M89b | Cancel at the stop changes pending (the broken pull is not dropped) | killed (1 red) | syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) behind the begin: the pending pull is dropped, Mine acts |
| C12 | idText is isId26 without the text test | killed (4 red) | syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) the choice reader answers null, without a throw: kept missing<br>syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) the choice reader answers null, without a throw: snapId missing<br>syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) the choice reader answers null, without a throw: supersedes holds null<br>+1 more |
| MS11 | unlinked tested before older | killed (9 red) | syncCases: S5-CASES: Table T, every row (guard) T7a older, own absent<br>syncCases: S5-CASES: Table T, every row (guard) T7b older, own damaged<br>syncCases: S5-CASES: Table T, every row (guard) T10a and T10b: tips that the base names are all older<br>+6 more |
| MS12 | base.supersedes ignored in older | killed (2 red) | syncCases: S5-CASES: Table T, every row (guard) T10a and T10b: tips that the base names are all older<br>syncCases: S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard) a tip the base only superseded is older too |
| MS13 | own damaged read as absent | killed (6 red) | syncCases: S5-CASES: Table T, every row (guard) T7b older, own damaged<br>syncCases: S5-CASES: Table T, every row (guard) T8b unlinked, own damaged<br>syncCases: S5-CASES: Table T, every row (guard) T10a and T10b: tips that the base names are all older<br>+3 more |
| MS14 | T8b pulls | killed (2 red) | syncCases: S5-CASES: Table T, every row (guard) T8b unlinked, own damaged<br>syncCases: S5-UNLINKED and S5-OWN (guard) S5-OWN: a damaged own root alone, with older, separate and descendant tips; no roots at all |
| MS18 | kept = base although its root is absent | killed (1 red) | syncCases: the choice an answer records (guard) Mine keeps no base when its root is damaged or absent |
| MS76a | ask lists only offered tips | killed (4 red) | syncCases: S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard) one older tip and no own root: rollback, never a pull; the ask names that sync; Publish leaves one tip<br>syncCases: the ask of an unfinished pull (guard) a target that left or broke in this run is replaced by one use per other tip<br>syncCases: the ask of an unfinished pull (guard) use on an unfinished pull is taken for any tip but the interrupted one, also where finish is offered<br>+1 more |
| MS76b | own says nothing of a root that is gone | killed (2 red) | syncCases: S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard) one older tip and no own root: rollback, never a pull; the ask names that sync; Publish leaves one tip<br>syncCases: S5-SHOWN: what an answer replaces was shown by its ask (guard; generated id lists, the real tipsOf) every folder, every ask and every answer it accepts |
| MS76c | settles left empty | killed (6 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to (guard) the pending pull counts on the unfinished-pull asks, by id and phase<br>syncCases: the ask of an unfinished pull (guard) a target that can still come in is finished, and the choice it recorded says what it settles<br>syncCases: the ask of an unfinished pull (guard) a target that left or broke in this run is replaced by one use per other tip<br>+3 more |
| MS75 | finish builds its choice by the E1 rule (S5-SHOWN half) | killed (2 red) | syncCases: the choice an answer records (guard) finish records the pending choice unchanged, or an empty one without a superseding root<br>syncCases: S5-SHOWN: what an answer replaces was shown by its ask (guard; generated id lists, the real tipsOf) every folder, every ask and every answer it accepts |
| M14 | tips ignore supersedes | killed (8 red) | syncCases: S5-CASES: Table T, every row (guard) T6 chose, clean<br>syncCases: S5-CASES: Table T, every row (guard) T6 chose, dirty<br>syncCases: S5-CASES: Table T, every row (guard) T6 chose, broken<br>+5 more |
| M19 | only the parent of lineage names | killed (3 red) | syncCases: S5-TIPS: tips over real root links (guard) (a) R1 and R3 with R2 absent or late: one tip<br>syncCases: S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard) one older tip and no own root: rollback, never a pull; the ask names that sync; Publish leaves one tip<br>syncCases: the choice an answer records (guard) a replaced target the used tip does not name is a loser, with its recorded choice; one it names is not |
| M20 | inherited supersedes not kept | killed (2 red) | syncCases: S5-TIPS: tips over real root links (guard) (b) the superseder is pruned: the loser stays no tip<br>syncCases: S5-CAP: the ids of a new root (guard) verify-failed ids come first, inherited ids last, each once, at most 256 |
| M22 | a damaged root is a tip | killed (6 red) | syncCases: S5-CASES: Table T, every row (guard) T7b older, own damaged<br>syncCases: S5-CASES: Table T, every row (guard) T10a and T10b: tips that the base names are all older<br>syncCases: S5-UNLINKED and S5-OWN (guard) S5-OWN: a damaged own root alone, with older, separate and descendant tips; no roots at all<br>+3 more |
| M38 | rollback pulls | killed (5 red) | syncCases: S5-CASES: Table T, every row (guard) T7a older, own absent<br>syncCases: S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard) one older tip and no own root: rollback, never a pull; the ask names that sync; Publish leaves one tip<br>syncCases: S5-ROLLBACK and S5-ROLLEDBACK: older syncs (guard) a tip the base only superseded is older too<br>+2 more |
| M39 | unlinked always asks | killed (4 red) | syncCases: S5-CASES: Table T, every row (guard) T8a unlinked, own absent, clean<br>syncCases: S5-CASES: Table T, every row (guard) T8a unlinked, own absent, broken<br>syncCases: S5-CASES: Table T, every row (guard) the pull outcomes carry the repair and the notice<br>+1 more |
| M54 | only present ancestors are superseded | killed (2 red) | syncCases: S5-TIPS: tips over real root links (guard) (d) the ancestors of the losing branch are not resurrected<br>syncCases: S5-TIPS: tips over real root links (guard) (e) b1 absent at the choice, b2 pruned, b1 arrives: one tip and b1 is named |
| M55 | losers contribute ids only | killed (6 red) | syncCases: S5-TIPS: tips over real root links (guard) (d) the ancestors of the losing branch are not resurrected<br>syncCases: S5-TIPS: tips over real root links (guard) (e) b1 absent at the choice, b2 pruned, b1 arrives: one tip and b1 is named<br>syncCases: S5-TIPS: tips over real root links (guard) (f) what a loser superseded stays superseded after the loser is deleted<br>+3 more |
| M58 | choice valid if any tip is settled | killed (3 red) | syncCases: S5-VALID: whether a recorded choice still settles the folder (guard) every tip in supersedes, kept or in the lineage: valid; a tip outside: not<br>syncCases: S5-VALID: whether a recorded choice still settles the folder (guard) an older tip the lineage names is no outside tip<br>syncCases: S5-WARN, S5-MAYBE, the restore tests and the kept choice (guard) S5-CHOICE: a kept choice that still settles the folder is resumed; a tip outside it drops it, with the notice |
| M71 | arriving ignores the sighting count | killed (1 red) | syncCases: S5-DAMAGED: a damaged root (guard) (b) is arriving until it was first seen 7 days ago and in 2 runs |
| M75 | chose relation removed | killed (6 red) | syncCases: S5-CASES: Table T, every row (guard) T6 chose, clean<br>syncCases: S5-CASES: Table T, every row (guard) T6 chose, dirty<br>syncCases: S5-CASES: Table T, every row (guard) T6 chose, broken<br>+3 more |
| M90 | loser supersedes not inherited | killed (2 red) | syncCases: S5-TIPS: tips over real root links (guard) (f) what a loser superseded stays superseded after the loser is deleted<br>syncCases: S5-CAP: the ids of a new root (guard) a loser gives its id, then its lineage, then what it superseded, without the ids of the new root |
| X1 | afterBroken drops a pull that is committing or landed | SURVIVED, equivalent | - |
| X2 | afterBroken drops the pending although this run began nothing | SURVIVED, equivalent | - |
| X3 | after a broken pull the tables may push or pull (stop moved removed) | SURVIVED, gap (red with new test) | new: syncRunAnswers: S5-MAP: when the tables ask nothing after a broken pull, the run stops moved (guard) the broken sync leaves the folder while its pull is dropped |
| X4 | use acts on join, competing and the other cases 2a must stop on | SURVIVED, gap (red with new test) | new: syncRunAnswers: S5-MAP: until the unfinished pulls of 2b, Use on join or competing stops internal (guard) join: no pull begins<br>syncRunAnswers: S5-MAP: until the unfinished pulls of 2b, Use on join or competing stops internal (guard) competing: no pull begins |
| X5 | an answer is not consumed: it may act a second time | SURVIVED, gap (red with new test) | new: syncRunAnswers: S5-ANSWER: an answer is acted on once (guard) a Use whose pull breaks returns the question, although the sync is whole again by then |
| X6 | publish ignores a stopped finishPush and reports done | killed (3 red) | syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) no base and only that root, reading ok: a first push that supersedes it, one tip, no question<br>syncRun: S5-CASES: an own verify-failed root is no root (guard; real roots after a failed verify) no base and only that root, reading damaged: a first push that supersedes it, one tip, no question<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) a failed verify stops verify-failed and leaves the answer recorded |
| X7 | a push without a question carries no mark | killed (12 red) | syncRun: S5-PLAIN: a plain push without a mark is the push of before (compat) pushSnapshot begins with a token and a snap id only, and records no mark; a Sync records the store mark<br>syncRun: S5-MAP: each status has its own arm (guard; mutants MS66, MS70) the store replaced after the build and before the begin: moved, no begin<br>syncRunMarks: S5-BIN: a real import or restore point is named before this PC's data goes up (guard; mutant MS54) (a) an older .bin through importLegacyTree: publish, then quiet<br>+9 more |
| X8 | pullLanded is given no mark | killed (18 red) | syncRunAnswers: S5-ANSWER (h) and (i): Mine acts on each ask of the sweep (guard) publish with a change over the base<br>syncRunAnswers: S5-ANSWER (h) and (i): Mine acts on each ask of the sweep (guard) publish over a plain push still pending<br>syncRunAnswers: S5-STALE: an answer given over changed facts is not acted on (guard; mutant MS22) publish with a change over the base: a new tip<br>+15 more |
| X9 | pullPrepare never reports began | killed (1 red) | syncRunAnswers: S5-ANSWER (c): a broken pull is answered in the run that gets the answer (guard; mutants MS57, MS64) behind the begin: the pending pull is dropped, Mine acts |
| X10 | the answered choice is not handed to pullBegin | SURVIVED, gap (red with new test) | new: syncRunAnswers: S5-ANSWER: an answered pull records its decision (guard) Use on diverged: the begin carries the theirs choice over that sync |
| X11 | a resumed push keeps the recorded snap id | SURVIVED, gap (red with new test) | new: syncRunMarks: S5-CHOICE: a resumed Mine publishes under a new id (guard) the root had arrived and its verify fails at the next run: finished under another id |
| X12 | a pending pull without a choice always stands | killed (1 red) | syncRunAnswers: S5-ANSWER (a) and (b): an ask that carries `interrupted` is answered by the next run (guard; mutant MS57) after a dropped pull: Mine acts in that run |

## Survivors

| Mutant | Decision |
|---|---|
| X1 | Equivalent. `afterBroken` is reached only for `missing`, `damaged`, `record-full`. In `pullCommitRun` every `invalidTarget` / `stopOfFinding` throw is in plan building, before `pullCommitting`; `record-full` is before `pull_begin`; `missing` is a prepare stop. No broken stop can meet a committing or landed pending. The guard is defence in depth; it can only be tested by a fault injected into the commit after `pullCommitting`. |
| X2 | Equivalent in 2a. With `began` false the mutant drops only a pending of kind `pull`. `Run.pull` is reached after `tables`, which runs only with no pull pending (or after `pullRecover` said `none`/`dropped`), so none exists when a pull breaks before its begin; `unfinishedPull` passes `began` true exactly when a pull is left. It becomes observable with 2b `finish` (older pending with the same id); the 2b row for it should kill it. |
| MS24-commit-absent, -damaged | Gap. On the build reading, `buildLocal` stops `store-damaged` by itself and hides the arm. The comparison before the begin is the reader that depends on it: the mutant answers `moved` (and, on a store whose mark is `none`, would go on to publish). |
| MS60b | Gap. No row has an own verify-failed root that names a root another run needs as tip, through `syncRun`; the pure S5-CASES row goes through `ignoredRoots` only. Mutant: after a failed verify the base is hidden and the run asks `own-unreadable`. |
| X3 | Gap. Plan, "After a pull that broke" 4: "When the tables now ask nothing: stop `moved`". No row. Mutant ends `done`. |
| X4 | Gap. Plan, Table T: "Until commit 2b, an answer `use` on a case other than `diverged`, `superseded` and `unlinked` stops `internal`". No row. Mutant pulls, replacing this PC's data. |
| X5 | Gap. Plan: "An answer is acted on once." Mutant applies the same `use` again after the broken pull and pulls. (With a sync that stays broken it would repeat without end.) |
| X10 | Gap. The `theirs` choice of an answered `use` is not asserted anywhere; 2b recovery reads it. |
| X11 | Gap. No row resumes a choice whose root had arrived and then fails verify; the mutant stops `verify-failed` there, as the recorded id already names a root. |

## Proposed tests (ready to copy; append to the named file, CRLF)

All are compatibility guards (new behaviour, no pre-fix base), each shown green on the unmutated copy and red by assertion with its mutant. They use only names the target files already import or define.

### src/ts/drive/sync/tests/syncRun.test.ts

```ts
describe('S5-MAP: a commit key that goes bad between the build and the begin stops the push (guard; mutant MS24)', () => {
    test.each([['absent', { bytes: null }], ['damaged', { bytes: Uint8Array.of(1, 2, 3) }]] as const)('%s at the comparison before the begin: store-damaged, no begin', async (_name, read) => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        const begin = vi.spyOn(world.native, 'pushBegin')
        // The presence check is the last native call before the mark comparison, so the next read of the commit key is that comparison.
        let compared = false
        world.native.onCall = name => { compared ||= name === 'need' }
        const backend = new Proxy(world.a.deps.backend, {
            get(target, key) {
                if (key === 'readCommit') {
                    return async () => compared ? read : await target.readCommit()
                }
                const value: unknown = Reflect.get(target, key, target)
                return typeof value === 'function' ? value.bind(target) : value
            },
        })
        expect(stopOfResult(await world.sync(undefined, { backend })).code).toBe('store-damaged')
        expect(begin).not.toHaveBeenCalled()
    })
})

describe('S5-CASES: an own verify-failed root does not hide a sync it names (guard; mutant MS60)', () => {
    test('a push whose verify failed names the base, which stays a tip: the next run pushes again without a question', async () => {
        const world = await syncedWorld()
        await editPreset(world.a.backend, 'mine')
        world.native.failVerify.add(mineId(1))
        expect(stopOfResult(await world.sync()).code).toBe('verify-failed')
        expect(rootOf(world.a, mineId(1)).lineage[0]).toBe(world.snapId)
        expect(didOf(await world.sync()).action).toBe('pushed')
        expect(rootOf(world.a, mineId(2)).parent).toBe(world.snapId)
    })
})
```

### src/ts/drive/sync/tests/syncRunAnswers.test.ts

```ts
describe('S5-MAP: when the tables ask nothing after a broken pull, the run stops moved (guard)', () => {
    test('the broken sync leaves the folder while its pull is dropped', async () => {
        const world = await syncedWorld()
        const like = rootOf(world.b, world.snapId)
        let inlayOid = ''
        const t = forgeRoot(world, like, forgedId('e'), { lineage: [world.snapId] }, root => { inlayOid = newInlay(world, root) })
        world.native.damaged.add(inlayOid)
        const real = world.native.pullDrop.bind(world.native)
        vi.spyOn(world.native, 'pullDrop').mockImplementation(async token => {
            await real(token)
            world.native.roots.delete(t)
        })
        const result = await world.sync()
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'moved' } })
    })
})

describe('S5-MAP: until the unfinished pulls of 2b, Use on join or competing stops internal (guard)', () => {
    test.each(['join', 'competing'])('%s: no pull begins', async name => {
        const { world, asked } = await asking(name)
        const begin = vi.spyOn(world.native, 'pullBegin')
        const result = await world.sync(useAnswer(asked, asked.tips[0].snapId))
        expect(result).toMatchObject({ kind: 'stopped', stop: { code: 'internal' } })
        expect(begin).not.toHaveBeenCalled()
    })
})

describe('S5-ANSWER: an answer is acted on once (guard)', () => {
    test('a Use whose pull breaks returns the question, although the sync is whole again by then', async () => {
        const world = await syncedWorld()
        let inlayOid = ''
        const t = forgeRoot(world, rootOf(world.b, world.snapId), forgedId('e'), { lineage: [world.snapId] }, root => {
            inlayOid = newInlay(world, root)
        })
        await editPreset(world.a.backend, 'mine')
        const asked = askOfResult(await world.sync())
        expect(asked.case).toBe('diverged')
        world.native.damaged.add(inlayOid)
        const real = world.native.pullDrop.bind(world.native)
        vi.spyOn(world.native, 'pullDrop').mockImplementation(async token => {
            await real(token)
            world.native.damaged.delete(inlayOid)
            world.native.bad.delete(inlayOid)
        })
        const begin = vi.spyOn(world.native, 'pullBegin')
        const again = askOfResult(await world.sync(useAnswer(asked, t)))
        expect(again.case).toBe('diverged')
        expect(again.broken?.snapId).toBe(t)
        expect(begin).toHaveBeenCalledTimes(1)
    })
})

describe('S5-ANSWER: an answered pull records its decision (guard)', () => {
    test('Use on diverged: the begin carries the theirs choice over that sync', async () => {
        const { world, t } = await divergedScene()
        const asked = askOfResult(await world.sync())
        const begin = vi.spyOn(world.native, 'pullBegin')
        expect(didOf(await world.sync(useAnswer(asked, t))).action).toBe('pulled')
        expect(begin.mock.calls[0][1].choice).toEqual({
            kind: 'theirs', kept: t, snapId: null, supersedes: [], tipsAtChoice: [t], noted: [],
        })
    })
})
```

### src/ts/drive/sync/tests/syncRunMarks.test.ts

```ts
describe('S5-CHOICE: a resumed Mine publishes under a new id (guard)', () => {
    test('the root had arrived and its verify fails at the next run: finished under another id', async () => {
        const { world } = await killedMine('diverged', 'after:pushPublishRoot')
        const first = world.native.record?.pending?.snapId as string
        world.native.failVerify.add(first)
        const did = didOf(await world.sync())
        expect(did.action).toBe('resolved')
        expect(world.native.record?.base?.snapId).not.toBe(first)
        expect(rootOf(world.a, world.native.record?.base?.snapId as string).supersedes).toContain(first)
    })
})
```

### src/ts/drive/sync/tests/syncCases.test.ts (C12, sharpen the existing row)

```ts
    test.each(malformed)('the choice reader answers null, without a throw: %s', (_name, value) => {
        expect(() => parseChoice(value)).not.toThrow()
        expect(parseChoice(value)).toBeNull()
    })
```

## Exact changes

```diff
#### MS15
--- syncCases.ts
-    const warnings: SyncWarnings = { ...facts.warnings,
+    const warnings: SyncWarnings = { ...facts.warnings, ...(facts.case === 'publish' ? {} : { restored: null, table: false }),
#### MS16
--- syncCases.ts
-const restored = facts.pendingMark !== facts.mark
+const restored = false
#### MS17
--- syncRun.ts
-                await this.session.native.choiceDrop(this.session.token)
#### MS19
--- syncPush.ts
+    if (common.base !== null && build.state === common.base.state) {
+        return { kind: 'unchanged' } as unknown as PushResult
+    }
#### MS20
--- syncPush.ts
-choice: { ...attempt.choice, snapId: null }, over: undefined, held: undefined }
+choice: { ...attempt.choice, snapId: null }, held: undefined }
#### MS21
--- syncPull.ts
-if (options.expect !== undefined && build.state !== options.expect.state) {
+if (false) {
#### MS22a
--- syncAsk.ts
-        tips: [...facts.tips].sort(),
#### MS22b
--- syncAsk.ts
-        mark: facts.mark,
#### MS22c
--- syncCases.ts
-(answer.fingerprint.state !== fingerprint.state || !sameRecord
+(!sameRecord
#### MS23
--- syncRun.ts
+        if (options.choice === undefined && this.answer !== null && this.answer.fingerprint.key.includes('"case":"broken-sync"')) {
+            return await this.afterBroken(snapId, { code: 'missing', message: '' }, false)
+        }
#### MS24-pull-missing
--- syncRun.ts
-missing: 'broken',
+missing: 'unchanged',
#### MS24-pull-damaged
--- syncRun.ts
-damaged: 'broken',
+damaged: 'unchanged',
#### MS24-pull-record-full
--- syncRun.ts
-'record-full': 'broken',
+'record-full': 'unchanged',
#### MS24-pull-newer
--- syncRun.ts
-    newer: 'newer',
+    newer: 'broken',
#### MS24-pull-needs-choice
--- syncRun.ts
-'needs-choice': 'internal', 'pull-pending': 'internal',
+'needs-choice': 'unchanged', 'pull-pending': 'internal',
#### MS24-pull-pull-pending
--- syncRun.ts
-'needs-choice': 'internal', 'pull-pending': 'internal',
+'needs-choice': 'internal', 'pull-pending': 'unchanged',
#### MS24-pull-unchanged-to-broken
--- syncRun.ts
-    saved: 'unchanged',
+    saved: 'broken',
#### MS24-pull-unchanged-to-internal
--- syncRun.ts
-refused: 'unchanged', io: 'unchanged',
+refused: 'unchanged', io: 'internal',
#### MS24-push-newer
--- syncRun.ts
-    newer: 'newer',
+    newer: 'internal',
#### MS24-push-folder-changed
--- syncRun.ts
-'folder-changed': 'internal', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
+'folder-changed': 'unchanged', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
#### MS24-push-not-fast-forward
--- syncRun.ts
-'folder-changed': 'internal', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
+'folder-changed': 'internal', 'not-fast-forward': 'unchanged', 'needs-choice': 'internal', 'pull-pending': 'internal',
#### MS24-push-needs-choice
--- syncRun.ts
-'folder-changed': 'internal', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
+'folder-changed': 'internal', 'not-fast-forward': 'internal', 'needs-choice': 'unchanged', 'pull-pending': 'internal',
#### MS24-push-pull-pending
--- syncRun.ts
-'folder-changed': 'internal', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'internal',
+'folder-changed': 'internal', 'not-fast-forward': 'internal', 'needs-choice': 'internal', 'pull-pending': 'unchanged',
#### MS24-push-verify-failed
--- syncRun.ts
-'verify-failed': 'unchanged',
+'verify-failed': 'internal',
#### MS24-push-io
--- syncRun.ts
-'verify-failed': 'unchanged', io: 'unchanged',
+'verify-failed': 'unchanged', io: 'internal',
#### MS24-commit-too-new
--- syncPush.ts
-throw new PushError('newer', 'The commit key was written by a newer version.')
+throw new PushError('store-damaged', 'The commit key was written by a newer version.')
#### MS24-commit-absent
--- syncPush.ts
+            return { mark: 'none', stampSeq: null, seq: 0 }
#### MS24-commit-damaged
--- syncPush.ts
+        case 'damaged':
+            return { mark: 'none', stampSeq: null, seq: 0 }
-        case 'damaged':
#### MS24-push-declined
--- syncRun.ts
-                return { kind: 'declined' }
+                return stopped('internal', {})
#### MS24-pull-declined
--- syncRun.ts
-            this.session.discardOnClose()
#### MS40
--- syncRun.ts
-if (view.reply.markerCopies > 0) {
+if (false) {
#### MS42
--- syncRun.ts
-const repair = outcome.repair ? await repairOwnTip(this.commonOf(standing)) : null
+const repair = null
#### MS54a
--- syncCases.ts
-return record.mark !== null ? currentMark !== record.mark : record.hasBase && signal
+return record.hasBase && signal
#### MS54b
--- syncRun.ts
-{ mark: record?.mark ?? null, hasBase: base !== null }, mark,
+{ mark: push === null ? null : record?.mark ?? null, hasBase: base !== null }, mark,
#### MS55
--- syncPush.ts
+    const beginMark = plan.mark === undefined ? undefined : (await storeMarkOf(deps.backend)).mark
--- syncPush.ts
-{ ...plan.choice, snapId }, plan.over, plan.held, plan.mark)
+{ ...plan.choice, snapId }, plan.over, plan.held, beginMark)
--- syncPush.ts
-await native.pushBegin(token, snapId, undefined, undefined, undefined, plan.mark)
+await native.pushBegin(token, snapId, undefined, undefined, undefined, beginMark)
#### MS56a
--- syncPush.ts
-    if (plan.mark !== undefined && (await storeMarkOf(deps.backend)).mark !== plan.mark) {
-        return stopped('moved')
-    }
#### MS56b
--- syncPush.ts
-    if (plan.mark !== undefined && (await storeMarkOf(deps.backend)).mark !== plan.mark) {
-        return stopped('moved')
-    }
--- syncPush.ts
+            if (plan.mark !== undefined && (await storeMarkOf(run.deps.backend)).mark !== plan.mark) {
+                return stopped('moved')
+            }
--- syncRun.ts
+        if ((await storeMarkOf(this.deps.backend)).mark !== mark) {
+            return stopped('moved')
+        }
#### MS57a
--- syncCases.ts
-                pull: facts.pull, mark: facts.mark, warnings, stores: facts.stores,
+                pull: facts.pull, mark: `${facts.mark}${facts.interrupted}`, warnings, stores: facts.stores,
#### MS57b
--- syncCases.ts
-                pull: facts.pull, mark: facts.mark, warnings, stores: facts.stores,
+                pull: facts.pull, mark: `${facts.mark}${facts.dirty}`, warnings, stores: facts.stores,
#### MS57c
--- syncCases.ts
-                pull: facts.pull, mark: facts.mark, warnings, stores: facts.stores,
+                pull: facts.pull, mark: `${facts.mark}${broken?.snapId}`, warnings, stores: facts.stores,
#### MS58a
--- syncRun.ts
-const prepared = await pullPrepare(this.session, this.deps, snapId, { ...options, ...over })
+const prepared = await pullPrepare(this.session, this.deps, snapId, { ...options, ...(options.choice !== undefined && typeof over.over === 'object' && over.over.kind === 'push' ? {} : over) })
#### MS58b
--- syncRun.ts
-const prepared = await pullPrepare(this.session, this.deps, snapId, { ...options, ...over })
+const prepared = await pullPrepare(this.session, this.deps, snapId, { ...options, ...(options.choice === undefined && typeof over.over === 'object' && over.over.kind === 'push' ? {} : over) })
#### MS59a
--- syncRun.ts
-            base, kept: view.kept, dirty, changedStores: false, plainPush: push !== null && push.choice === null, warnings,
+            base, kept: view.kept, dirty, changedStores: false, plainPush: push !== null && push.choice === null, warnings: base === null && view.kept.length === 0 && recorded !== null ? { ...warnings, restored: null, table: false } : warnings,
#### MS59b
--- syncRun.ts
-            base, kept: view.kept, dirty, changedStores: false, plainPush: push !== null && push.choice === null, warnings,
+            base, kept: view.kept, dirty, changedStores: false, plainPush: push !== null && push.choice === null, warnings: base === null && view.kept.length === 0 && recorded === null ? { ...warnings, restored: null, table: false } : warnings,
#### MS60a
--- syncView.ts
-        kept: split.kept,
+        kept: [...split.kept, ...split.ignored.map(root => ({ ...root, lineage: [], supersedes: [] }))],
#### MS60b
--- syncView.ts
-        kept: split.kept,
+        kept: split.kept.filter(root => !split.ignored.some(failed => failed.lineage.includes(root.snapId) || failed.supersedes.includes(root.snapId))),
#### MS62
--- syncPull.ts
-const FAILED_RESERVE = 20
+const FAILED_RESERVE = 0
#### MS63
--- syncRun.ts
-        if (answer === null || !answerStands(answer, asked)) {
+        if (answer === null || !answerStands(answer, asked) || (question.case === 'broken-sync' && question.broken?.detail === 'invalid')) {
#### MS64
--- syncRun.ts
-        const build = await buildLocal(runOf(this.session, this.deps), table, new Set())
+        const build = this.firstBuild ?? await buildLocal(runOf(this.session, this.deps), table, new Set())
+        this.firstBuild = build
--- syncRun.ts
+    private firstBuild: PushBuild | null = null
#### MS66a
--- syncRun.ts
+                if (recorded !== null) {
+                    await this.session.native.choiceDrop(this.session.token)
+                }
#### MS66b
--- syncRun.ts
+            if (recorded !== null && this.answer === null) {
+                await this.session.native.choiceDrop(this.session.token)
+            }
#### MS70
--- syncCases.ts
+                if (!dirty) {
+                    return { act: 'push' }
+                }
#### M40
--- syncPush.ts
-[base.snapId, ...base.lineage].slice(0, LINEAGE_CAP)
+[base.snapId, ...base.lineage].slice(0, 32)
#### M88
--- syncCases.ts
-supersedes: supersedingSet(losers, base === null ? [snapId] : [base.snapId, ...base.lineage, snapId]),
+supersedes: supersedingSet(losers.map(loser => bare(loser.snapId)), base === null ? [snapId] : [base.snapId, ...base.lineage, snapId]),
#### M89a
--- syncRun.ts
-        const answer = this.answer
+        const answer = this.answer ?? (question.case === 'broken-sync' ? { act: 'mine' as const, fingerprint: asked.fingerprint } : null)
#### M89b
--- syncRun.ts
-                await this.session.native.pullDrop(this.session.token)
#### C12
--- syncAsk.ts
-return typeof value === 'string' && isId26(value)
+return isId26(value as string)
#### MS11
--- syncCases.ts
-    return base.lineage.includes(root.snapId) || base.supersedes.includes(root.snapId) ? 'older' : 'unlinked'
+    return !(base.lineage.includes(root.snapId) || base.supersedes.includes(root.snapId)) ? 'unlinked' : 'unlinked'
#### MS12
--- syncCases.ts
-base.lineage.includes(root.snapId) || base.supersedes.includes(root.snapId)
+base.lineage.includes(root.snapId)
#### MS13
--- syncCases.ts
-root.status === 'ok' ? 'ok' : 'damaged'
+root.status === 'ok' ? 'ok' : 'absent'
#### MS14
--- syncCases.ts
-                    return ask('competing')
+                    return pull('unlinked')
#### MS18
--- syncCases.ts
-kept: base !== null && ownStateOf(facts.kept, base) === 'ok' ? base.snapId : null,
+kept: base !== null ? base.snapId : null,
#### MS76a
--- syncCases.ts
-        tips,
+        tips: optionsOf(facts.case, tips, target, broken).use,
#### MS76b
--- syncCases.ts
-        own: ownStateOf(kept, base),
+        own: ownStateOf(kept, base) === 'absent' ? null : ownStateOf(kept, base),
#### MS76c
--- syncCases.ts
-        settles: recorded === null ? [] : tips.filter(
+        settles: recorded !== null ? [] : tips.filter(
#### MS75
--- syncCases.ts
+            if (facts.pull !== null) {
+                return theirs(facts, facts.pull.snapId) ?? mine(facts)
+            }
#### M14
--- tips.ts
-        for (const id of root.supersedes) {
-            named.add(id)
-        }
#### M19
--- tips.ts
-for (const id of root.lineage) {
+for (const id of root.lineage.slice(0, 1)) {
#### M20
--- syncCases.ts
-[...verifyFailed, ...superseding, ...inherited]
+[...verifyFailed, ...superseding]
#### M22
--- tips.ts
-root.status === 'ok' && !named.has(root.snapId)
+!named.has(root.snapId)
#### M38
--- syncCases.ts
-return own === 'absent' ? ask('rollback')
+return own === 'absent' ? pull(null)
#### M39
--- syncCases.ts
-return own === 'absent' ? (dirty ? ask('unlinked') : pull('unlinked'))
+return own === 'absent' ? ask('unlinked')
#### M54
--- syncCases.ts
+    const present = new Set(facts.kept.map(root => root.snapId))
+    for (const loser of losers) {
+        Object.assign(loser, { lineage: loser.lineage.filter(held => present.has(held)) })
+    }
#### M55
--- syncCases.ts
-[loser.snapId, ...loser.lineage, ...loser.supersedes]
+[loser.snapId]
#### M58
--- syncCases.ts
-return tipsOf(kept).every(
+return tipsOf(kept).some(
#### M71
--- syncCases.ts
-sightings < ARRIVING_RUNS || 
#### M75
--- syncCases.ts
-    if (root.supersedes.includes(base.snapId)) {
-        return 'chose'
-    }
#### M90
--- syncCases.ts
-[loser.snapId, ...loser.lineage, ...loser.supersedes]
+[loser.snapId, ...loser.lineage]
#### X1
--- syncRun.ts
-                if (pending.committing || pending.landed) {
-                    return this.pullStopped(stop)
-                }
#### X2
--- syncRun.ts
-        if (began) {
+        if (began || !began) {
#### X3
--- syncRun.ts
-        if (broken !== null) {
-            return stopped('moved')
-        }
#### X4
--- syncRun.ts
- || (answer.act === 'use' && !PICK_CASES.has(question.case))
#### X5
--- syncRun.ts
-        this.answer = null
#### X6
--- syncRun.ts
-                if (finished.kind === 'stopped') {
-                    return pushStopped(finished.stop.code, finished.stop.message)
-                }
#### X7
--- syncRun.ts
-return await this.publish(standing, { kind: 'plain', mark: standing.mark }, false)
+return await this.publish(standing, { kind: 'plain' }, false)
#### X8
--- pullCommit.ts
-await native.pullLanded(token, outcome?.status === 'committed' ? markOfKey(outcome.value).mark : undefined)
+await native.pullLanded(token)
#### X9
--- syncPull.ts
-    progress.began = true
#### X10
--- syncPull.ts
-        ...(options.choice === undefined ? {} : { choice: options.choice }),
#### X11
--- syncRun.ts
-return await this.publishChoice(standing, { ...judged.choice, snapId: null }, true)
+return await this.publishChoice(standing, judged.choice, true)
#### X12
--- syncRun.ts
-return tipsOf(view.kept).every(tip => tip.snapId === snapId)
+return true
```
