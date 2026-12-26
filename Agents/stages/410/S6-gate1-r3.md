[REJECT]

# Gate 1 round 3 (delta) of PLAN-S6 r3 (#2586, #2908)

Snapshot: branch claude/sync6 at 5d45c6e31, plan sha256 28133529bd77..., only the eight untracked stage and MC files present. Static reading of plan, source, rulings and earlier reports. **No test, build, mutant or script was run.** "Predicted" means reasoned from plan text and source. Paths: sync/ = src/ts/drive/sync/, rs/ = src-tauri/src/sync_folder/. Plan lines are lines of PLAN-S6.md r3.

## Summary

G1, G2 and E1 to E7 are closed for the cases round 2 named. The four differences from the orchestrator's decisions hold, except that the third one stops half way, which is the one blocking finding.

| # | Finding | Label | Classification | Follow-up class |
|---|---|---|---|---|
| H1 | A skipped Sync that sees an unused pack **in use** leaves its old age standing. The pack can go days after its last user left, not after 7 days and another 24 hours | SUBSTANTIVE | defect | blocks-merge |
| N1 to N8 | Wording, missing test rows, one rule without a home | EDITORIAL | - | known-limitation, coder brief |

This is the third consecutive substantive rejection, so the senior advisor comes next. The remaining hole is one rule ("who may take an age away"), and its fix makes the plan simpler. Nothing in the walk, `lastCount`, DROP, #2908 or the staging needs to be reopened.

## Findings

### H1. SUBSTANTIVE, defect, blocks-merge (data loss): SKIP keeps the age of a pack that the same view shows in use

- **Contract:**
  - MC-12979 item 10 and MC-16625: a pack goes only after 7 days unused and one more Sync.
  - Plan R2.
  - AC3 (line 427): the packs of a pruned loser "go only after 7 days, 24 hours and another Sync".
  - Safety table, line 303, "Another PC that dedupes against a root this PC prunes": "the age starts only after this PC saw no root name the pack".
- **What the plan says:**
  - SKIP (line 119): "`gc` stays. One exception: with `clock` or `no-head` the walk did finish, and if it proved `known` false the entries of whole packs go".
  - The rule "every key that is no candidate loses its entry: ... live again, pinned" (line 155) belongs to `count()`, which runs only for COUNT.
  - The sweep "only takes ages away (DROP, `known` false)" (line 134).
  - So a finished walk that proves a pack **live** changes nothing under SKIP, while a walk that only says "not known" clears it.
- **Input / state:** pack P is ripe on PC A, and a root that names P is present only while A's Sync answers `clock` or `no-head`.
- **Sequence** (A and B; B's clock is some hours ahead, for example a UTC / local-time mix-up on a dual-boot PC):
  1. Day 0: A prunes root r0, the last one that named P. B is offline and its copy of the folder still shows r0.
  2. Day 7: A syncs. P has `ripeAt` = day 7, `lastCount` = day 7. Nothing goes.
  3. Day 8: B, still offline, publishes rB on its own line. Its dedupe finds P's objects through r0 (rs/view.rs `need`, `in_r` with a good location), so they are not uploaded. B comes online and rB reaches A.
  4. Day 8: A syncs and answers Keep mine over rB. In `recover`, `now` is before rB's `createdAt` (the writer's own clock, sync/syncPush.ts:1399), so the answer is SKIP(`clock`). The walk finished, `known` is true and P is in `live`. P keeps `ripeAt` = day 7.
  5. The same Sync publishes rA1, which supersedes rB. Retention has no `clock` stop (line 174) and rule (b) (line 176) deletes rB. **A itself removes both the last user of P and the cause of the SKIP.** `due` is empty, so P stays for now.
  6. Day 9: B has not seen rA1. It publishes rB2 on top of rB and dedupes against P again.
  7. Day 10: A syncs with a change, before rB2 has arrived. rB is gone, so the clock is fine. The base is present. `lastCount` is 3 days old, so there is no `gap`. P is a candidate with unchanged sizes and `ripeAt` 3 days old: **due**, and deleted by this Sync's sweep. The clean-up would offer it too.
  8. rB2 arrives and names objects that are gone.
- **Expected:** P's 7 days start after rB left (day 8). It goes on day 16 at the earliest, by a later Sync.
- **Predicted:** P goes on day 10, two days after this PC deleted its last user. Step 7 does not depend on step 6: the shortened wait alone breaks AC3 and R2.
- **Control:** with B's clock right, day 8 is COUNT, P is live and its entry goes at once, and P is safe. Only SKIP opens this.
- **Variants:**
  - `no-head`: this PC's base root is missing and unnamed when `recover` looks, rB names P, and the user answers Keep mine.
  - A pack that is *pinned* only during the skipped Sync.
  - `vanished` or `io` in `recover`: the first view gives no answer, but the sweep's own view may be whole. It shows P live before the unlinks, and the sweep, by its row in "Who asks it", does nothing with that.
- **Not covered by the disclosed risks:**
  - Line 671 speaks of a pack named and freed "while this PC did not sync". Here it synced, saw the use and ended it.
  - Line 668 lists newer format, second marker, `io` and `vanished`, not `clock` or `no-head`.
  - Line 125 gives the very reason why `clock` and `no-head` must not keep such ages ("that root could leave before the next Sync and the packs it needed would be due at once"), but applies it to `known` false only.
- **History:** the `clock` half was already in r2, and round 2 did not name it. r3 rewrote the rule, added `no-head` as a second way in, and S6-SKIP (line 479, "the `gc` map equal to before") and G-A21 now describe the narrow exception as the wanted result.
- **Scope:** whole packs through the automatic sweep and through the clean-up; by the same rule a half file that was pinned meanwhile. Repair is only the writer's own-tip check, as in G1.
- **Evidence:** plan lines 119, 125, 134, 155, 174, 176, 303, 427, 479, 668, 671. rs/view.rs `need`. sync/syncPush.ts:1399. sync/syncCases.ts `supersedingSet` (a loser's own id comes first).
- **Closure condition:** after any view of `recover` or the sweep whose walk finished, no entry stands for a file that this view shows live, pinned or otherwise no candidate, whatever `may_count` answers. The sweep judges this before its own unlinks. The loss is written as in "losses at once". Tests:
  1. The sequence above, for `clock` and for `no-head`: day 10 deletes nothing and the clean-up offers nothing.
  2. `vanished` in `recover`, then a whole view in the sweep of the same Sync that prunes the pack's last user: the same.
  3. A mutant "SKIP keeps the entry of a live pack" fails, and so does "the sweep ignores a pack that is live in its view".

  `lastCount` and the giving of ages stay as planned.

### N1. EDITORIAL: "nothing is deleted" after an absence is too wide

AC15, S6-I10, R2, S6-ABSENCE and the text for DESIGN section 6 ("the first such run deletes nothing") say that the first Sync after an absence deletes nothing. Retention still deletes roots in that Sync: its stops (line 174) do not contain `absence`. That is safe, because packs start to age only afterwards, and MC-16625 speaks of data. Say "no pack, half file, temp or stray". Otherwise the publishing row of S6-ABSENCE is red with a fourth lineage root.

### N2. EDITORIAL: a failed loss write is not retried as the text says

`Session::flush_base` clears `base_dirty` **before** it writes (rs/session.rs:342-356). If `recover` uses it and the write fails, the close does not try again, and a Sync that publishes nothing never carries the loss. For the sweep, the crash-table row at line 323 ("a push cannot have been published without a record write") does not help, because the push is already published. Say: after a failed loss write the record stays dirty, so the next write **or the close** carries it. S6-LOSS gets a row "write fails once, run ends as `unchanged`, the close writes it".

### N3. EDITORIAL: "writes no record" in S6-LOSS

`lastCount = now` changes the record in every COUNT, so every counting Sync writes once at its close. "A second Sync with the same cause writes no record" and "a standing cause costs one write, not one per Sync" are true only for the extra write inside `recover`. The test must count there.

### N4. EDITORIAL: the rule behind S6-SEEN-CLOCK has no text any more

S6-SEEN-CLOCK (RR) wants a `seen` entry with a future time to start anew. r2's common rule said so. r3 says "`seen` stays as S5 writes it" (line 137), and today's `SeenMap::update` keeps the future value. Add the one-line rule for `seen`, or drop the row.

### N5. EDITORIAL: "no view of this PC saw it" (line 352)

`rows()` always takes a second look after `recover` (`tables`, sync/syncRun.ts:526-529), so a run that publishes nothing can see such a root. The case is seconds wide and belongs to the disclosed class. Correct the sentence, or let that second view take ages away too.

### N6. EDITORIAL: `newer` found by the walk itself has no answer

Line 127 says that a newer format never reaches `may_count`. The walk can find one alone: a later codec in the 16-byte frame header, or an index entry of kind 8, which `Entry::validate` accepts (rs/envelope.rs:306-321; higher kinds already make the index `newer`). A later build that follows the rules raises `max`, so this needs a faulty writer. Name the answer, at least like `known` false, never COUNT with `known`. S6-MARK-FAIL then checks the age as well as the mark.

### N7. EDITORIAL: three rules without a row that can fail

- DROP is judged before SKIP: a root with a higher number **and** a `createdAt` ahead of this PC. Judged the other way round, the ages survive.
- The sweep's own view takes ages away for `known` false: a root with a late tree pack arrives between `recover` and the sweep. S6-RULES-AGE (d) covers only DROP, so G-G15 is killed for DROP alone.
- The clean-up list is empty under `io` and under `vanished`, moves included.

### N8. EDITORIAL: comments that become untrue

`close_with` ("no record is written or created", rs/session.rs) and `syncRun` ("Neither stop writes anything, the close included") will no longer hold when the page alone finds something newer, for example a newer table, after `recover` has written a loss. That is not a breach of I12: its list names the folder's versions, and those stop before `recover`. Update both comments in 1b.

## Closure of round 2

| Id | Result | Checked against |
|---|---|---|
| G1 | **Closed.** After more than 8 days `due` is empty. A ripe entry takes `ripeAt = now`, so a second Sync, the clean-up or a long session on that day gets nothing. The clean-up before that Sync answers `absence`. A lost record write repeats the gap | Part 3 rules 1 to 4; Part 6; S6-ABSENCE, S6-LASTCOUNT, G-A12, G-A14, G-A16 |
| G2 | **Closed.** DROP needs no walk, covers rejected bodies and malformed numbers, empties every kind and is on disk before `recover` answers. The sweep's first view repeats it even when `due` is empty | Parts 3, 4, 9; S6-RULES-AGE. H1 is a neighbouring hole, not this one |
| E1 | Closed | Part 4 `clock` row, `by`, AC18, risks |
| E2 | Closed | Part 7 items 2 and 3, G-K10 |
| E3, E4 | Closed | Part 2, risks, S7 obligation; fixture rule |
| E5 | Closed for COUNT and for `due`. For SKIP the state is now named, but wrong for live and pinned files (H1) | Part 3 |
| E6 | Closed; it leaves N4 | Part 3, rows M14 and M15 |
| E7 | Closed | S6-SKIP, S6-CLEAN, S6-GATE |

There was no rebuttal of a round 2 finding to answer.

## The four differences from the orchestrator's decisions

1. **Ages of damaged files in `gc`: right.** `persist_view_state` writes `seen` from the run's own map after every view (rs/session.rs:248-264), and `adopt` updates that map before anything is judged. An age removed there would come back.
2. **`no-head` satisfied by a root that names the base: right.**
   - Beyond the cap of 256 the base is unnamed, so the answer is SKIP. The same Sync then judges the tip as `unlinked` and pulls it or asks (sync/syncCases.ts `tableT`). A pull gives a new, present base, and the next Sync counts.
   - A loser's own id is the first one taken into `supersedes`, so Keep mine by another PC names the base.
   - It is no state for ever, except while the user leaves a question open. The gate table says so.
3. **SKIP takes whole-pack ages under `known` false: right but too narrow.** See H1.
4. **Losses written at once: safe beside a pending push or pull.**
   - The write replaces the record atomically with the session's own copy, and `BaseLog::commit` always starts from that copy (rs/push.rs:1037-1044). Pending, phase, choice, mark and `heldSides` are unchanged.
   - Above the cap the record goes out without `gc`.
   - A record that is missing or damaged is not written.
   - Failure: see N2.

## What else I tried to break

- **Absences** just under and over 8 days, weekly Syncs with 5 hours of drift, rarer Syncs, two Syncs on the return day, a 30-hour session: as the plan's table says. The boundary is consistent ("more than" 8 days in Part 3, Part 6 and S6-LASTCOUNT).
- **Clock:** back, forward, corrected, left wrong. A future `lastCount` counts as `gap`; an entry with any future time starts anew. The cases that shorten the wait are disclosed.
- **Restored or copied record:** older than 8 days is `gap`; younger is disclosed.
- **S5 build on the same record:** it keeps `gc` and `lastCount` and moves neither (`gc` is only carried, rs/base.rs:499, 527). That only delays, except that it cannot DROP, and no release holds that build.
- **`gc` dropped at the cap:** ages and `lastCount` go together. A `due` set already fixed in that session was true when it was taken.
- **DROP, then the root leaves:** a missing `lastCount` is a gap and all entries are new.
- **S6-I13:** holds on every order I tried. Either the successor is present, or this PC's last count is over 8 days old, or its sync app is.
- **Conditions that stand for ever:** the workspace case (E3) and rare Syncs are disclosed. A malformed delete-rules number needs a faulty writer and was judged in round 2.
- **New mutants:** G-A12 to G-A24 (but G-A21 and S6-SKIP must change with H1), G-C11, G-G16 and G-K10 each have a killer that fails for the stated reason. G-A24 needs the "5 hours later" row, which is there.
- **Reproducers:** only S6-SEEN-CLOCK changed among the RR rows. Its base behaviour matches source (rs/view.rs `update`).
- **Stages:** PR 1 still stands alone. Its live effects are the ones round 2 listed, plus the loss write. The label for a rejected body comes in 2b; until then it reads "still arriving" for up to 7 days, which is harmless.

## Residual risk text

- **Absence of up to 8 days: honest.** The risk list, the safety table (line 301) and "Why 8 days" all state it.
- **Is a maintainer question hidden?** I see none.
  - **8 days against MC-16625:** the ruled condition (an earlier Sync, a day before, had found it unused for 7 days) is met with or without the constant. The constant only adds waiting. Below 7 days a weekly user would never free anything.
  - **Moves waiting as long as deletes, against MC-16621:** stricter by one Sync, delay only, and MC-16625 names the confirmed clean-up.
  - Telling the maintainer about both in the PR body is enough.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- Name in the risks that a PC which always syncs right after a PC whose clock is ahead answers `clock` each time and rarely counts. The other PC still cleans. Cost: one sentence.

## Simpler path (advisory)

Yes, and it removes the class behind F1, G2 and H1. Split the rule into two halves:

- **Take:** every view with a finished walk removes the entry of each file that is no candidate in it. `known` false makes every whole pack "no candidate". DROP removes everything.
- **Give:** only COUNT creates entries, sets `ripeAt` and `lastCount`, and fills `due`.

Evidence *against* deleting is then always used, and `may_count` guards only evidence *for* it. The special exception inside SKIP disappears. A missing file may also lose its age in a lagging folder; that only delays. No rewrite of the subsystem is suggested.

## Evidence and artifacts

- **Read whole:** PLAN-S6 r3, S6-gate1-r2, Agents/mc/sync6.md. **In part:** the removed lines of r2-r3.diff, MC-12979 (items 6, 10, 16, 19), DESIGN I12 and the lines around it, gates.md "Finding classifications".
- **Source, in part:** rs/session.rs 200-620; rs/push.rs 1012-1087, 1130-1150, 1360-1395, 1480-1810; rs/view.rs 160-210, 445-500, 1020-1060; rs/base.rs caps, `write`, `replace_damaged`, `commit_prepare`; rs/pack.rs 95-125; rs/envelope.rs 303-335. sync/syncRun.ts 140-470, 526-566; sync/syncCases.ts 30-130, 180-240, 340-420; sync/syncPush.ts 305-365, 1390-1402; sync/syncSession.ts 60-120; sync/snapshotRoot.ts 86-92, 170-265.
- **Executed:** git, sha256sum and text searches only.
- **Reused from round 2, not reviewed again:** the byte scan, `known`, #2908, the move and apply steps, strays, the log. Issues #2586 and #2908 were not opened again.
- **Not checked:** real sync clients, walk timing.
- **Artifacts:** this file only.
