[REJECT] 59937aec721bdd3e3486d9fcae736871bfcacd22

# Gate 2 of PR #3074, round 1 (base origin/main f321216bf)

## Summary

- The code is right, and the tests bind it. I found no defect in it.
- One finding blocks. This PR turns on the automatic delete of unused files, and D13 has to show that delete with a real sync app. In D13 no unused pack was ever deleted, and the sheet's step 7 could not have caused it. The record says PASS and does not name this.
- To close it: about 10 minutes of step 7 again with corrected day numbers, or the maintainer's recorded acceptance of the gap. No code change is needed.
- Four editorial findings on the records and the PR body.

## Findings

### F1. SUBSTANTIVE, verification-gap, blocks-merge. D13 never exercised the delete that this PR turns on

**Contract**
- `PLAN-S6.md`, "Stage handoff, obligations on S7", item 2: "The app wires the automatic delete of objects only after a real-client row has passed", and the row observes "what happens to a delete made while the client was paused".
- `PLAN-S7.md`, "Row sheet D13", step 7: "with the record times moved back by the script of the session, so that A deletes old files". Step 7 "as written" is part of the pass condition.
- MC-16930 and condition 4 of the handoff on `origin/main`.

**Reachable state.** Normal use: any PC that syncs for more than 8 days starts deleting unused packs from the shared folder.

**Expected.** With B's client paused, A deletes packs. MEGA carries the deletes to B, B syncs without an error, and nothing comes back.

**Observed in the raw files (counted by script)**
- `mega-A.jsonl`: 20 timed Syncs with a sweep answer, 20 old syncs deleted, **0 packs, 0 half files**.
- `mega-B.jsonl`: 1 Sync with a sweep answer, 1 old sync deleted, **0 packs**.
- The manual Syncs of steps 6 and 7 have no sweep answer. A's `back 8` ran once, at 10:41:51, and the count followed 25 s later.
- The count went from 12 to 14 pack folders. It counts two-letter folders, not files, so it could not show a pack delete either.

**Why it could not happen.** `gc.rs`, `give`:
- A pack goes only when it was found unused after 7 days, that finding is a day old, and there is **no gap**.
- A gap is more than `ABSENCE_MS`, exactly 8 days, since the last counting Sync.
- `d13.mjs back` moves `lastCount` too. After `back 8` the next Sync is always a few seconds over 8 days, so the finding starts again.
- I replayed these rules in a small script (a model, not the Rust code):

| Sequence | Result |
|---|---|
| Sheet as written, three times (Sync, `back 8`), then Syncs | never a delete, also after 8 rounds |
| As run, `back 8` once, then 10 Syncs | never a delete |
| Sync, Sync, `back 7.5`, Sync, `back 1.5`, Sync | delete at the last Sync |

So "The ages were moved back once, not three times" in `S7-D13.md` is not the point. Three times would have shown nothing either.

**What is shown**
- The deletes of old syncs, which are also files, went through MEGA. That includes two of them in steps 6 and 7 (names in the counts of B), and they did not come back.
- The pack delete works in a local folder: `S6-pc-rows.md`, D6 and D15.
- I do not claim that the pack delete fails with MEGA. It was not tried, and it is the part that can take a file another PC still needs.

**Affected scope.** Condition 4, `S7-D13.md` ("PASS"), the handoff ("all passed") and the PR body ("no error and nothing lost").

**Closure, either one**
1. Run step 7 again, only this step, with MEGA and two PCs. The kit can stay as it is; its build is older than #3084, which only makes the wait longer. B's client is paused. On A:
   - change and Sync, twice
   - `back 7.5`, change and Sync
   - `back 1.5`, change and Sync, through `turns FOLDER syncui-pass first 1` so that the sweep answer is noted

   It passes when that note shows `packs.deleted` above 0. Then start B's client and wait. Both PCs list the same files under `packs` (files, not folders), a Sync on B has no error, and "Check and repair" on B finds nothing missing.
2. The maintainer is told that no unused pack was deleted in D13 and accepts it in a recorded ruling. `S7-D13.md`, the handoff and the PR body then name it as not tested with a real sync app.

Plan-level: yes, for the row only (`PLAN-S7.md`, "Row sheet D13", step 7; the numbers are in the kit's `SHEET.md`). No mechanism changes.

### F2. EDITORIAL, fix-in-this-PR. The PR body describes the automatic delete incompletely

- Body: "a Sync that uploads also deletes files in the folder that no sync has used for more than a week."
- Old syncs have no wait. `retention.rs`, `plan`, keeps the newest 3 of the line and the open tips, "no age" (MC-12979 item 6). In D13 every one of the 21 uploads deleted a sync, mostly minutes old.
- Someone who reads the body expects a week to go back to an older sync.
- Correction: "keeps the newest 3 syncs and deletes older ones at once; files that no sync uses any more go after more than a week".

### F3. EDITORIAL, fix-in-this-PR. macOS and Linux are not named as untested

- The row opens on every desktop (`isDesktopTransport()`), and `release-desktop.yml` builds macOS and Linux. Every row of PR 1 to 3 that I read ran on Windows.
- `DESIGN.md` says that the macOS publish step (`renameatx_np`) has no automated test. CI runs the Rust tests on Linux.
- The "Not tested" lists of the PR body and the handoff name only sync apps and line speed.
- Correction: add "macOS and Linux (no row was run there)" to both.

### F4. EDITORIAL, fix-in-this-PR. "about 20 s old" in step 8 does not match the notes

- `S7-D13.md`, step 8: "Each of B's took A's newest sync, about 20 s old."
- A's Syncs end about 10 s into each 90 s round, and B's follow 45 s later. B's notes come about 50 s after A's. The first one of B took a sync that was about 10 minutes old (made 8:01 PM, taken 8:11 PM), because A's series began after it.
- Correction: "about 45 s old, the first about 10 minutes". "MEGA settled within seconds" should then read "within about 45 s".

### F5. EDITORIAL, fix-in-this-PR. The records do not say that the rows ran before #3084

- The PC rows ran at `bfbe592d6`, P3-1 and D13 on `76236f46a`. #3084 changed the delete ages after that, and no app row ran with it.
- This is acceptable: the change can only make a delete later, and it had its own Gate 2.
- Correction: one line in `S7-D13.md`.

## Answers

**1. The code.** Yes.
- The row is in every build on both pages. Off desktop it is disabled with its reason, and a press starts nothing. Both pages mount the same component, so texts and flow are the same.
- `DataSyncFolderRow.svelte` is still the only loader of the flow, and the caller scan holds. The search entry has no condition. `offered.ts` is gone and nothing names it.
- `settings-roles.css` only defines colour names, so the import changes nothing else on the old page. `p31-old-page.jpg` shows the row there in a release build.
- The 7 changed test files pass here: 76 of 76.
- Mutants, applied in memory over 4 test files (baseline 41 of 41); all killed:

| Mutant | Failing tests |
|---|---|
| Old page shows the row only in development builds | 2 |
| Section of the new page gated | 3 |
| Row of the new page gated | 2 |
| Search entry gated | 1 |
| Row always treated as desktop | 2 |

**2. The five conditions**

| Condition | Met |
|---|---|
| 1. PR 2 (#3061) | yes, merged |
| 2. #3051 | yes, closed; its commits are on main |
| 3. Owed S5 rows | yes |
| 4. D13 | **no**, F1. The second app is waived by MC-17172 |
| 5. Age options | yes, #3084 merged |

**3. The evidence**
- `S7-pc-rows-3.md`: the logs support every row. All 11 final logs end with "all checks OK", and the scripts test what the plan asks. The named differences (D17 through the storage class, D18 with a `.bin` of this build) are fair. Of the stopped runs only `d17mine-run1.log` is kept, so I could not check the reasons for the D10 and D16 stops.
- P3-1: supported by the trial notes, the screenshots, the set-aside file and the exe hash, which matches.
- D13: steps 1 to 6 rest mostly on the maintainer's answers, and the record says so. The counts (32 Syncs, 21 sweep answers, 0 stops, 0 foreign syncs) match the raw files.
- **Run again: D13 step 7 only.** No other row.

**4. Records and PR body.** F1 to F5. The rest of what I checked holds. The parts for #2588 and #2806 are right and usable; both issues are open. After F1, the #2588 part should say what was seen of pack deletes through a sync app.

**5. Anything unfinished reachable?** No. Every control of the row (Sync, choose, Check and repair, Clean up, password, name, saved list, forget) has its flow from PR 1 or 2. The development sandbox stays behind `import.meta.env.DEV`. The power-cut case (#2806) becomes reachable for users; it is a named known limitation.

## Maintainer questions

None open, unless the session chooses closure 2 of F1.

## Not checked

- `pnpm check` crashed here twice with exit 134, the second time with an 8 GB heap limit. I rely on the CI job "Check, build and release check", which passed on this commit.
- CI was not finished at my last look: unit test shards 2 and 6 were pending, all other jobs that ran had passed.
- No build, no app, no Rust test, no sync app. The replay in F1 is a model of `give`.
- The engine and pages of PR 1, PR 2 and #3084 were not reviewed again, apart from `gc.rs` and `retention.rs` for F1 and F2.
- Not every screenshot was opened.

## Artifacts

Only this file. Mutants and scripts ran from standard input; the worktree was clean after the last run.
