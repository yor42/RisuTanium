STATUS: DONE. 82 mutants: 81 killed by assertion (42 by the 2c tests as written, 39 only by new rows), 1 survivor (equivalent). No product defect found.

# Mutants of #2585 commit 2c

## Summary
- No product defect found by any mutant or new row.
- 39 test gaps: R03, R08a, R08b, R10, R11, D12, D13, D15, D16, D17, D20, P1, P2, P4, P5, P6, P7, P1a, P1b, P1c, P1d, P1e, P1f, P1g, P2a, A02, A03, A03a, A03b, A04, E01, E02, E03, E04, E08, E09, E09b, E10, L03.
- Patch: `%TEMP%/risu-b715/sync5/mut2c/newtests/tests-2c.patch` (syncDiff.test.ts +307/-1, syncEmpty.test.ts +69/-1, CRLF, `git apply --check` passes, not applied). syncCases, syncRun and syncNativeFake are unchanged by it.
- Type check not run (no pnpm, no heavy jobs); the new rows use a few `as never` casts for the direct `diffsOf` fixtures.

## Test gaps and the rows that close them

| Gap | Mutants | New row (all compatibility guards: no pre-fix base) |
|---|---|---|
| a PC with a base and no character must not be asked twice | R03 | syncEmpty, "a PC with a base is not asked a second time" |
| counts only ever seen for one tip | R08a, R08b | syncEmpty, "two tips are counted..." |
| unreadable counts | R10, R11 | syncEmpty, "tree cannot be read" and "manifest is not JSON" |
| alt, chunks, core, lore, scripts signatures | D12, D13, D15, D16, D17 | syncDiff, "each field of a character and of a chat" |
| chat name of a chat both have | D20 | syncDiff, "a chat both sides have is named as this PC has it" |
| PARTS entries and members (only presets and taskPresets were seen) | P1, P2, P4-P7, P1a-P1g, P2a | syncDiff, "each member of the manifest outside the characters" |
| inlays and side ids | A02, A03, A03a, A03b | syncDiff, "assets, inlays and side ids" |
| unreadable store of this PC | A04 | syncDiff, "a store of this PC that cannot be read is not compared" |
| errors escaping the list | E01, E02, E03, E04 | syncDiff, "names, reads and failures" rows |
| oid mismatch, deferred reads | E08, E09, E09b, E10 | syncDiff, "another oid", "deferred" rows |
| `neutral` target not asserted | L03 | syncEmpty, neutral arm: diff keys |

## Equivalent survivor
- R14 (`emptyPublishAsk` drops `own`): the second question is formed only without a base, and `ownStateOf` returns null without a base, so `own` is always null there. It survived every mapped file (2c files, syncRun2b, syncRunAnswers, syncRunMarks, syncUnfinished, syncSupersede, syncHeld).

## Observations (not defects of 2c, no code changed)
- A04 row pins current behaviour: a store this PC cannot read counts as not held, so it is listed only when the sync has it. The plan does not say; judge at Gate 2 if wanted.
- E08, E09, E10 guard native replies that the real decoder or the batch rule should not produce (defence in depth); their rows steer the fake.
- Traced only by test behaviour: the pre-existing closure walk in syncView.ts re-queues deferred reads with no all-deferred stop (a mock that always deferred the tip manifest was asked more than 20 times before the diff). Not checked whether the native half can ever answer that way; outside 2c.
- Not covered: `sandbox.sync()` and the sandbox `recover()` change (no test reaches devSyncSandbox behaviour; not mutated).

## Method and evidence
- Scratch copy under `%TEMP%/risu-b715/sync5/mut2c/copy`; mutants applied by a Vite transform (`MUTANT-APPLIED` seen, each edit matched exactly once). A kill is a failed expectation; import or setup errors are not counted.
- Unmutated control before the series: 14 files, 941 tests passed, 0 failed.
- Patched four files (syncDiff, syncEmpty, syncCases, syncRun) unmutated: 4 files, 247 tests passed.
- Every mutant that needed a new row was re-run against the final patched files (`batch2.log`): all 39 red by assertion.
- Every run went through `lightrun.mjs`, `--maxWorkers=2`. Because the queue cost about 10 minutes a run, after R02 each run held up to five (mutant, file) pairs as five Vitest projects (five test modules per run, within the 5-file limit), files tried in order until the first failed expectation. An earlier one-mutant series was stopped (my own processes only) after R01, R02 and part of R03.
- R03, R11 and R14 were run over the other sync files too; R08a, R08b and R10 (gaps) and L03 only over the four 2c-touched files; D, P, A, E mutants were run against the 2c files only (the list did not exist before 2c).
- Worktree not written: 75 files hashed before and after, identical. node_modules junction removed with plain `rmdir`.

## Table

| Id | Rule broken | Verdict | Killing row (first) |
|---|---|---|---|
| R01 | second confirm skipped (MS41) | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) join: the second question carries the counts and the ... |
| R02 | second confirm asked for an empty folder (MS41) | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) an empty folder has nothing to count: the Publish que... |
| R03 | asked although there is a base | test gap; killed by new row | syncEmpty: S5-EMPTY: the counts are of the current tips (guard) > a PC with a base is not asked a second time, though it holds no character |
| R04 | asked although characters exist | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > one character without chats is not empty: no second... |
| R04b | empty = no chats (characters without chats count as nothing) | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > one character without chats is not empty: no second... |
| R05 | asked on join only | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > an empty backup restored during an interrupted join... |
| R05b | recovery question never asks the second time | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > an empty backup restored during an interrupted join... |
| R06 | confirmedEmpty honoured although the ask changed | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > a sync that arrives after the counts were shown is ... |
| R07 | confirmedEmpty ignored (asked for ever) | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > join: the second question carries the counts and th... |
| R08a | counts over every kept root, superseded ones too | test gap; killed by new row | syncEmpty: S5-EMPTY: the counts are of the current tips (guard) > two tips are counted, each with its chats, and a sync one of them replaced is not |
| R08b | counts of the first tip only | test gap; killed by new row | syncEmpty: S5-EMPTY: the counts are of the current tips (guard) > two tips are counted, each with its chats, and a sync one of them replaced is not |
| R08c | counts of the usable tips only | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > an empty backup restored during an interrupted join... |
| R09 | chat count counts characters | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > join: the second question carries the counts and th... |
| R10 | an unreadable sync is counted as 0 instead of null | test gap; killed by new row | syncEmpty: S5-EMPTY: the counts are of the current tips (guard) > a sync whose tree cannot be read is counted as unknown, and the question is asked |
| R11 | countsOf lets a read error escape | test gap; killed by new row | syncEmpty: S5-EMPTY: the counts are of the current tips (guard) > a sync whose manifest is not JSON is counted as unknown, and the question is asked |
| R12 | emptyPublishAsk changes the fingerprint key | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > join: the second question carries the counts and th... |
| R12b | emptyPublishAsk drops the fingerprint state | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > join: the second question carries the counts and th... |
| R13 | emptyPublishAsk drops target | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > an empty backup restored during an interrupted join... |
| R14 | emptyPublishAsk drops own | SURVIVED, equivalent | - |
| R15 | emptyPublishAsk drops stores | killed by 2c tests as written | syncCases: S5-SHOWN: what an answer replaces was shown by its ask (guard; generated id lists, the real tipsOf) > every folder, every ask and every answer it a... |
| D01 | onlyHere and onlyThere swapped | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D02 | here and there swapped | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D03 | both reads as here | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D04 | two-way list given directions | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > without a base the sides differ, with no direction |
| D05 | equal items listed | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D06 | character limit 499 | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the first 500 characters and the first 50 chats of each are named, and the totals count all |
| D07 | character limit 501 | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the first 500 characters and the first 50 chats of each are named, and the totals count all |
| D08 | chat limit 49 | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the first 500 characters and the first 50 chats of each are named, and the totals count all |
| D09 | chat limit 51 | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the first 500 characters and the first 50 chats of each are named, and the totals count all |
| D10 | character total counted after the cut | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the first 500 characters and the first 50 chats of each are named, and the totals count all |
| D11 | chat total counted after the cut | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the first 500 characters and the first 50 chats of each are named, and the totals count all |
| D12 | chat signature lacks alt | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each field of a character and of a chat makes the character listed |
| D13 | chat signature lacks chunks | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each field of a character and of a chat makes the character listed |
| D14 | chat signature lacks core | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D15 | character signature lacks core | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each field of a character and of a chat makes the character listed |
| D16 | character signature lacks lore | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each field of a character and of a chat makes the character listed |
| D17 | character signature lacks scripts | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each field of a character and of a chat makes the character listed |
| D18 | character signature lacks name | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D19 | character signature lacks the chats | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| D20 | chat name taken from the folder copy first | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > a chat both sides have is named as this PC has it |
| D21 | name of a chat only the folder has is not read | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > a chat only the other sync has is named from the folder, and a part outside the characters b... |
| P1 | PARTS entry dropped: settings | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P2 | PARTS entry dropped: modules | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P3 | PARTS entry dropped: presets | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > a chat only the other sync has is named from the folder, and a part outside the characters b... |
| P4 | PARTS entry dropped: plugins | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P5 | PARTS entry dropped: pluginData | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P6 | PARTS entry dropped: workspaces | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P7 | PARTS entry dropped: conversations | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1a | settings lacks f.config | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1b | settings lacks f.configAl | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1c | settings lacks f.statics | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1d | settings lacks f.order | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1e | settings lacks f.loadouts | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1f | settings lacks f.il | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P1g | settings lacks f.chatDrafts ?? null | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P2a | modules lacks moduleBuckets | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > each member of the manifest outside the characters is listed under its part |
| P3a | presets lacks taskPresets | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > a chat only the other sync has is named from the folder, and a part outside the characters b... |
| A01 | assets not compared | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > without a base the sides differ, with no direction |
| A02 | inlays not compared | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > assets, inlays and side ids are listed, whichever side has them |
| A03 | side ids not compared | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > assets, inlays and side ids are listed, whichever side has them |
| A03a | a side only the sync has is not listed | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > assets, inlays and side ids are listed, whichever side has them |
| A03b | a side only this PC has is not listed | test gap; killed by new row | syncDiff: S5-DIFF: every part, field and side is compared (guard) > assets, inlays and side ids are listed, whichever side has them |
| A04 | unreadable local sides compared by their zero oid | test gap; killed by new row | syncDiff: S5-DIFF: the reads and this PC's side on their own (guard) > a store of this PC that cannot be read is not compared |
| E01 | an error in the list of one sync escapes | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > a tree that reads but cannot be compared leaves the sync without a list and the question asked |
| E02 | an error reading a tip or base escapes | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > a manifest that is not JSON leaves the sync without a list and the question asked |
| E03 | an error building the local side escapes | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > a tree of this PC that cannot be read leaves every sync without a list |
| E04 | an error reading chat names escapes (list lost) | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > a chat core that is not readable leaves that chat unnamed and the list whole |
| E05 | unreadable tip listed as empty instead of unlisted | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > a sync whose tree cannot be read has no list, and the question is asked all the same |
| E07 | unreadable base makes every tip unlisted | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > a base that cannot be read leaves a list without directions |
| E07b | a shard that cannot be read is skipped instead of failing the tree | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > a sync whose tree cannot be read has no list, and the question is asked all the same |
| E08 | oid mismatch accepted | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > an object answered under another oid is not used |
| E09 | deferred read not retried | test gap; killed by new row | syncDiff: S5-DIFF: the reads and this PC's side on their own (guard) > a read deferred in a request of several is asked again, not taken for unreadable |
| E09b | deferred read dropped from the queue | test gap; killed by new row | syncDiff: S5-DIFF: the reads and this PC's side on their own (guard) > a read deferred in a request of several is asked again, not taken for unreadable |
| E10 | all-deferred batch retried for ever | test gap; killed by new row | syncDiff: S5-DIFF: names, reads and failures (guard) > a read that stays deferred ends the list instead of looping |
| L01 | list made for mixed and worn | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > no list for the questions that name items |
| L02 | target of restored-pull not listed | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > an empty backup restored during an interrupted join... |
| L03 | target of neutral not listed | test gap; killed by new row | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > the same over neutral: a PC emptied after its commi... |
| L04 | empty set gives {} instead of null | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > no list for the questions that name items |
| L05 | no base ever used by the run | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > with the base readable each character and chat says which side changed it |
| L06 | the list enters the fingerprint key | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the list is shown only: the fingerprint carries none of it, and an answer to the listed ask ... |
| L06b | the list enters the fingerprint state | killed by 2c tests as written | syncDiff: S5-DIFF: three ways with a base, two without (guard) > the list is shown only: the fingerprint carries none of it, and an answer to the listed ask ... |
| L07 | recovery questions carry no list | killed by 2c tests as written | syncEmpty: S5-EMPTY: an empty PC is asked a second time with counts, then publishes (guard; mutant MS41) > an empty backup restored during an interrupted join... |
