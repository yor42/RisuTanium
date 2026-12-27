[EDITORIAL]

# Gate 2, round 1, #3051

Read at commit 611d374d935c7a113d7f1b1def9bd018c663a234 (diff `origin/main...HEAD`), clean worktree, Windows. Nothing in the worktree was changed.

## Summary
- **Saved data is safe.** I found no edit by a person, plugin, script or the app that the judge passes. Source reading and a random-edit run on the final file agree: 333 "only opened" verdicts, 0 wrong.
- **`characterFormatUpdate` gives the same result as before.** Old and new code agreed on 20,000 random inputs, including the ones that throw.
- **All 27 mutants of the session's run are killed.** 7 of my 19 extra ones survive. None of the 7 opens a path that this build's own data can reach.
- Three editorial findings: one stale source comment, one inaccurate source comment, and wrong test labels. No behaviour change is needed.
- The three core questions: saved data at risk, no; leak or outsider, no; stuck app, no.

## Findings

### E1. EDITORIAL, fix-in-this-PR: the header of `syncDiff.ts` is no longer true
- **Where:** `src/ts/drive/sync/syncDiff.ts:14`: "Everything here is shown only: it enters no fingerprint and a side that cannot be read never keeps a question from being asked."
- **Why it matters:** `readFolder` and `localFrames` now feed `onlyOpened` (`openedOnly.ts:389-395`), and that answer decides whether a pull replaces data without a question. Someone who trusts the header could loosen `readFolder`, for example its check of the answered oid.
- **Closure:** the header says that the diff is shown only, and that `readFolder` and `localFrames` also serve the judge, so an object they cannot vouch for must stay null.
- impl1.md names this same point for Gate 2.

### E2. EDITORIAL, fix-in-this-PR: the comment on `creation_date` is wrong about imports
- **Where:** `openedOnly.ts:182`: "Only an opening or an import writes the date, and its value is the clock's."
- **Fact:** only the opening uses the clock (`characters.ts:1115`). An import takes the card's date or 0 (`characterCards.ts:1896`, `byafImport.ts:332`).
- **Effect:** none. An import makes a new entry, which counts as a change anyway.
- **Closure:** for example "Opening writes the clock's time here, which cannot be computed again, so any date is accepted where the base has none."

### E3. EDITORIAL, fix-in-this-PR: test labels that do not hold
Both sync test headers define "Guard" as a row that holds with and without the judge. With the judge switched off (RUN), two rows with that label fail:
- `syncRunOpened.test.ts`, "A9: an edit saved between the judgement and the pull (guard)". impl1.md reports the same.
- `syncRunFirstOpening.test.ts`, "an archived character that was formatted before (guard)". It is a guard for part 2 only.

Two smaller ones:
- `syncRunOpened.test.ts`, "A7 of the pull": A7 in the plan is a first opening plus an edit. This row is T5.
- `characters.openFill.svelte.test.ts`, the comment "for a build where the fill reads it from here" describes the code before this change.

**Closure:** correct the labels and the comment. No test logic changes.

## The six points of the brief

### 1. `openedOnly.ts`

| Point | Result |
|---|---|
| Members | Compared over both sides' own keys, absent differs from present (`differing`, 44-48). Entries and chats are paired by position with `u`, `chaId` and `cid` strict. |
| `slotOf`, the `a` list | The writer shows 0 for an absent index (`split.ts:946`) and names it in `a`. Picking greeting 0 drops the name, so 0 meets an expected -1 and counts. An entry value other than 0 in that state counts. |
| `a` with `chatPage` | Not compared. It is view state (MC-17100). A page value that does not fit the entry stays in the core and counts. |
| `bagPair`, null units | A missing unit holds no fields. A filled empty list passes, anything else counts. A field gone here counts. |
| `bagPair`, equal Refs | Skipping is safe: equal content cannot differ, and no fill reads lore or scripts to fill another field. |
| Merged fields | `core.f` may not hold a lore or scripts field, and those units may hold only their own, so a merge cannot hide a difference. |
| Groups | Lore is not migrated and no date is accepted, as in the real opening. Changed members differ in the entry and the core. |
| `newGenData`, `fmIndex` | Computed from the base's own view mode and greeting. If those changed too, they count by themselves. |
| Reply mark with a filled chat core | Judged separately and both must pass. A second difference in either counts (tested). |
| Versions | Manifest `fmt`, shard, chunk, core, lore, scripts and chat core must be 1 on both sides when they are read. |
| Errors | Any throw answers false and is logged. |

A value set by hand passes only when it equals what opening would write, so nothing is lost.

### 2. `syncRun.ts`
- `changed` is set in `standing()` (406) and used in all three `dirty` places. It is true without a base, so a first Sync and a damaged record behave as before.
- `rebuilt()` sets true. Its two callers (`keepMineOverPull`, `question`) only publish an answer the person gave, so its comment holds.
- The no-question pull expects `build.state` (685). `prepare` reads the commit key first, builds again and stops with `saved` on another state (`syncPull.ts`, 1.4 and 1.5). The judge read the frames of that same build. An edit in between therefore stops the pull; M1 and M2 are killed.
- `settleOwed` and the dropped-choice branch keep `changed` with the same build and base, so it stays valid.
- Repair on `unchanged`: a true answer means every base object that differs was read in this run, so none of those is reported gone because of the opening.

### 3. `characters.ts` and `characterOpenFill.ts`
- The moved lines read nothing that the lines left behind write afterwards. RUN: 18,841 equal results, 1,159 inputs where both threw the same error, 0 differences. Objects were compared without key order.
- Key order of new fields changes. The store encoder sorts keys, so no saved byte changes.
- `defaultSdDataFunc` callers outside tests: `characterCards.ts` (two), `characters.ts` `createBlankChar`, `bootRepair.ts`, `characterOpenFill.ts`. `globalApi.svelte.ts` only imports it. All get a new copy of the same table.
- No cycle: `defaultSdData.ts` has no import; `characterOpenFill.ts` imports only that leaf and `inlayScreenFill.ts` at run time, which imports only a type. `openedOnly.ts` adds no database import.

### 4. Deviations in impl2.md
All seven are acceptable. 1 to 3 are stricter than the plan. 4 costs a few more small reads. 5 passes the same function, so the result is the same. 6 is safe for a table of plain strings. 7 is confirmed by the run above.

### 5. Tests
- The member tables fail closed: they are checked against `KNOWN_FIELDS` at run time and against the types by `satisfies`. The type half needs GitHub's `pnpm check`.
- Fixtures come from the real encoder, committer and `changeChar`. Exceptions stated by the coder: assets, inlays and sides are minimal.
- Reproducers: with the judge off, 51 rows fail on the outcome (upload instead of nothing, question instead of a pull); without that, all pass.
- Session mutants: 27 of 27 killed, both control runs green.
- My extra mutants, against `openedOnly.test.ts`: 12 killed, 7 survive (see improvements).

### 6. Comments
They state what holds and carry no history, apart from E1 to E3.

## Non-blocking improvements
- **Rows for seven untested strict checks.** Survivors: the Ref tail comparison (`slice(3)`) in `bagPair`, `unitPair` and `changedShards`; an unknown name in `a`; a core that holds a lore or scripts field; a foreign field in a lore or scripts unit; a `firstMsgIndex` held in the core. Benefit: a later clean-up cannot drop them unseen. No user cost. They concern data from a newer build or odd old data.
- **PR body.** It still says "part 1 of 2". Before merge it needs part 2 and the known limits of the plan: first openings that still upload once, the long-chat hint, `supaMemory`, and the second PC used every few weeks.

## Maintainer questions
None.

## Rebuttals
None (first round).

## Evidence
All runs went through `lightrun.mjs`, from the worktree, with my own configs outside it. No exit 75.

| Run | Result |
|---|---|
| Fuzz on the final judge, real encoder, real `changeChar`, then random edits; expected values from the `origin/main` `characterFormatUpdate` | 663 changed, 129 equal, 333 only opened, 80 refused, 0 wrong |
| The same with the check against the opened value weakened | 6 wrong verdicts reported, so the run can fail |
| Old against new `characterFormatUpdate`, 20,000 inputs | 0 differences |
| 19 extra mutants plus control on `openedOnly.test.ts` | control green, 12 killed, 7 survive |
| Judge off plus control on the three other new test files | control green, 51 rows fail with the judge off |

An earlier fuzz start failed on an import path in my config and tested nothing.

Limits: the fuzz calls `sameButOpened`, not a whole `syncRun`. Not checked: `pnpm check`, build, the mounted chat screen and the PC rows (PC-1 to PC-5). I read the session's mutant log and did not repeat those mutants.

Artifacts: `C:\Users\yoonc\AppData\Local\Temp\risu-b715\synccompare\scratch-gate2\` (`fuzz\` and `mut\`, with configs, outputs and caches).
