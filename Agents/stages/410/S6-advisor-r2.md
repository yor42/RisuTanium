PROCEED WITH NAMED CHANGES: take the round 3 reviewer's TAKE / GIVE split (a revision of one paragraph of Part 3, not an MC-697 rewrite, no maintainer approval needed), but bind TAKE to every walk result (clean-up and Check included) and to what a walk had already read when it ended early, close the failed-loss-write path (N2, and the sweep unlinks nothing after a failed record write), name the three kinds of view that still take nothing as the only exceptions, and add one exhaustive sequence test of the pure age function in Rust.

# Senior-advisor challenge r2 of PLAN-S6 r3 (#2586, #2908), three-reject escalation

## Summary

- **Trigger:** three consecutive substantive rejections (F1; G1 and G2; H1). Eligible under gates.md:100.
- **Shared cause: yes, the structure of the age rule.** r1 to r3 let one answer per Sync (count or not) decide both what a view may add to an age and what it may take away. Every finding except G1 is a view that was not allowed to add and therefore also took nothing away.
- **(b) is right and I found no sequence that breaks it for the views the reviewer named** (finished walks of `recover` and of the sweep). A small exhaustive model agrees: no violation with one and with two foreign roots, kill, discard, walks that end early, a lagging folder, the clean-up and a long session.
- **(b) as worded still leaves five doors.** Four need a third PC that removes a root between two walks of this PC. One needs only two PCs (a walk that ended early, then a failed loss write in the sweep, then a kill). Three of the five cost a few lines each to close; two stay as named exceptions.
- **(c) in its strict form is not worth it.** It is as safe as the best variant of (b) for whole packs and resets the ages of damaged roots, damaged indexes and half files on every skipped Sync, which closes their gates again and can leave a PC that often skips with no way out.
- **The model was worth writing.** It finds F1, G1, G2 and H1 when the rule is set back, plus the hole the r3 plan closed by itself. It must not go into the repository as a second rule; its invariants belong in one Rust test over the shipped function.
- **No maintainer question.** Every named change only delays a delete or is internal. Two things to tell the maintainer in the PR body (clean-up now removes ages; a half-file limitation that MC-16620 already words).
- **Blocking caveats:** nothing of the repository was built or run. The model is a model of the plan's text, one pack, written and checked by me alone. One model run took 307 s, over the brief's 5 minutes (see Evidence).

Scope read: both briefs; gates.md:94-102; Agents/mc/sync6.md whole; PLAN-S6.md r3 whole (783 lines); S6-gate1-r3.md and S6-gate1-r2.md whole; S6-gate1-r1.md lines 1-70; S6-advisor-r1.md whole; Part 3 of plan r1 and r2 (the copies under %TEMP%/risu-b715/sync6/reports). Source at 5d45c6e31, worktree with the nine untracked stage and MC files only: see Evidence. Not read: S6-N1, S6-size, S6-ambig, the test files, issues #2586 and #2908.

## ROOT CAUSE

**One decision carried two jobs.** A `gc` entry is a claim: "this PC has seen this file unused since `firstSeen`, and found it so for 7 days at `ripeAt`". Two kinds of evidence touch it:

| Evidence | Example | Stays true when the view is incomplete, late, lagging or timed by a wrong clock? |
|---|---|---|
| **Against** a delete | a root names the pack; a tree could not be read; a root carries newer delete rules; the file is pinned, changed or gone | yes. Reading more can only add to it |
| **For** a delete | no present root names the pack | no. It needs a finished walk over a folder that is current, at a time this PC trusts |

r1 to r3 asked one question per Sync, "may this view be used", and answered it once for both kinds. So each round found another view that was barred from adding and for that reason also took nothing away:

| Finding | The view that was not allowed to count | What it knew against the delete, and dropped |
|---|---|---|
| F1 (r1) | a root whose tree pack is absent | everything below that tree is unknown |
| G2 (r2) | a root with a higher delete-rules number | that root may need anything |
| not found by a reviewer; closed by the r3 plan itself (its difference 3) | late tree pack while the clock is wrong | the same as F1 |
| H1 (r3) | `clock` or `no-head` | the same walk shows the pack live |
| H1 variants (r3) | the sweep's own view; `io` or `vanished` in `recover` | the sweep's view shows the pack live |

G1 is the same subject seen from the other side: evidence **for** a delete (an old finding) was used by a Sync that had no current view to confirm it. `lastCount` and `ABSENCE_MS` closed that and need no change.

**Why patching did not converge.** The r3 text is a table DROP / SKIP / COUNT with one exception inside SKIP (plan line 119). A table of that shape keeps an age unless a row says otherwise, so a missing row deletes data. Each fix added a row. The rule must be the other way round for the "against" side: it is used always, and nothing has to remember to use it.

## MISSED INSIGHT

1. **"Against" evidence needs no qualification at all, not even a finished walk.** `live` only grows while a walk reads, and "not fully known" only turns from undecided to true. A walk that read a tree naming the pack and then met a vanished file has proved the pack live. The reviewer's wording ("every view with a finished walk") keeps one condition too many.
2. **The evidence belongs to the walk, not to the Sync.** Five callers walk: `recover`, the sweep twice, clean list, clean apply, `check_begin` (plan Parts 3, 4, 6, 7 item 2). r3 lets two take and three look away. If the walk cannot be had without the take, no later caller can forget it.
3. **TAKE can never cause a delete, so it needs no gate.** Every permissive rule of the plan reads an entry that has a `ripeAt`: `due` (line 153), the clean-up list (line 216), the rows `damaged-index` and `arriving` (lines 194-195). Removing an entry can only close something. TAKE moves neither `lastCount` nor any time. This is why TAKE on a lagging or half-delivered folder is safe: it costs that entry a new 7 days and 24 hours and nothing else.
4. **Rule 1 of `count` is two rules.** "New" is a GIVE. "Other sizes, or a time later than now" is a TAKE: such an entry no longer describes the file. Under SKIP r3 leaves it standing; under TAKE / GIVE it must go, because nobody may reset it to now.
5. **Losses at once is not yet true in code terms, in two places.** `flush_base` clears `base_dirty` before it writes (rs/session.rs:346-351), so a failed loss write is never retried unless something else dirties the record (N2). And a close with `discard` skips the flush (rs/session.rs:557-560, `stop_writes`; sync/syncRun.ts:393-395), so "the next write or the close carries it" fails for a declined pull.
6. **The last two-PC sequence is self-inflicted and cheap to remove.** Model rows B09 and C13: a walk in `recover` ends early, the user's Keep mine publishes, the sweep's first view takes the age, its loss write fails, retention then deletes the root that named the pack, and the process dies before the close. The plan already says the sweep judges before its own unlinks. If the loss cannot be written, the sweep must not unlink. With that, every remaining sequence needs a third party to remove the root (model row C15).
7. **A half file has the F1 pattern with a leaf gap, and r3 does not say so.** Ages of half files need "nothing" (plan line 107), deletes need "no gap" (line 108). A root W names an asset X that has no good location; a half file H, ripe for a day, may be X's pack. While W is present the gap holds H. Keep mine over W: retention deletes W, the second view has no gap, H goes in the same Sync. MC-16620 words exactly this ("only when every file that the kept syncs need is present and complete"; "protected only by the 7 days"), so it is inside the ruling. It is not in the safety table or the risks, and the next reader of AC3 will take it for H1.
8. **The class had six instances, not three.** The model run with the r2 rule also finds the late-tree-under-clock hole (row A06b), and with the r3 rule three forms of H1 (A11 clock, A12 no-head, A14 the sweep's own view).

## RECOMMENDED STRATEGY

### Question 1: (a), (b) or (c)

| | Safety | Space that is never freed | Cost |
|---|---|---|---|
| **(a) patch H1 only** | Done to the reviewer's closure condition ("whatever `may_count` answers", gate1-r3 line 56) it is (b) for `recover` and the sweep. Done narrowly (two more words in the SKIP row) it leaves the table shape that produced F1, G2 and H1 | as (b) | about the same lines; keeps the exception text |
| **(b) TAKE / GIVE** | No violation found for finished walks of `recover` and the sweep (model B01 to B03, exhaustive). Open as worded: B04 to B09 below | Nothing new is delayed except single entries that a skipped or lagging view shows in use, changed or gone: 7 days and 24 hours for that entry | removes the SKIP exception, G-A21 as a special case and one sentence of the sweep row. About 40 production lines more with the closures below (INFERRED) |
| **(c) unbroken evidence, strict:** any Sync that passes `recover` and does not count ends every age | For whole packs equal to (b) with both optional closures (model C12: no violation at all four levels). No gain beyond that | Every `clock`, `no-head`, `io` and `vanished` restarts all kinds. Ages of damaged roots and indexes restart too, so `damaged-index` and `arriving` stop every object delete for 7 more days and the move aside is not offered. A PC that syncs after a PC whose clock is ahead, or often meets `vanished` right after wake-up, never frees anything and loses R10's way out | similar lines; no format change |

**Recommendation: (b), completed as below.** Its useful half of (c), "a whole pack keeps its age only when the view proves it", is available as two options (changes 9 and 10) that I leave switched off, for the reason given there.

**(b) is not a rewrite in the sense of MC-697.** It changes one table and two paragraphs of Part 3 of a plan that has no code yet. No interface, caller contract, stored member or stage moves; the `gc` entry and `lastCount` stay as r3 has them. It is the revision "under the senior-advisor's direction" of gates.md:94. The reject streak does not reset and r4 goes to Gate 1 round 4.

### Question 2: attacks on (b) as the reviewer worded it

Common opening for all sequences. A is this PC. Day 0: A prunes r0, the last root naming pack P; A's Sync gives `firstSeen`. Day 7: A syncs, `ripeAt` = day 7, `lastCount` = day 7. Day 8: B, offline since before day 0 and still showing r0, publishes rB; its dedupe counts P's objects as present because r0 names them (rs/view.rs:477-488), so rB names P. rB and its tree pack reach A.

Common ending "E". Day 9: C answers Keep mine over rB; its root rC supersedes rB and C's retention deletes rB; that delete reaches A before rC does (or rC, being C's data, does not name P). B has not seen rC and publishes rB2 on top of rB, deduping against P again. Day 10: A syncs with a change before rB2 arrives: COUNT, `lastCount` 3 days old, `ripeAt` 3 days old, P is due and the sweep deletes it. rB2 arrives and names objects that are gone.

| # | PCs | What happens on day 8 at A | Result under (b) as worded | Model row | Closure |
|---|---|---|---|---|---|
| 1 | A, B, C | A syncs without a push. The walk reads rB's tree (P is in `live`), then a listed file is gone at the read: `vanished`. No finished walk, so nothing is taken. Then E | P deleted 2 days after A's own walk had it in `live` | B04 | change 2 |
| 2 | A, B, C | The user opens the clean-up. Its walk finishes, P is live, P is not offered, nothing is written (S6-I8). Then E, by a Sync or by the clean-up on day 9 | P deleted or offered 1 to 2 days after a finished walk of this PC showed it live | B05 | change 3 |
| 3 | A, B, C | A syncs. rB arrives in the seconds after `recover`'s view. The second look (sync/syncRun.ts:526-529) lists it as a tip, the run asks and ends. No walk saw rB. Then E before A's next Sync | P deleted; the page saw the root, Rust's walk did not | B06 | exception E2, or change 9 |
| 4 | A, B, C | A syncs. The walk ends on a read error before it reads rB's tree. The view lists rB, nothing is known of it. Then E | P deleted; a listed root was never read | B07 | exception E3, or change 10 |
| 5 | A, B, C | A syncs without a push. The finished walk takes P's age in memory; the loss write fails; `base_dirty` is already false (rs/session.rs:346), the close writes nothing. Then E | P deleted 2 days after a finished walk showed it live | B08 | change 4 |
| 6 | **A, B** | A syncs; the walk ends early; the user answers Keep mine over rB. The publish writes the record with P's age. The sweep's first view takes the age, **its loss write fails**, retention deletes rB, the process is killed before the close. Day 10: P is due | P deleted 2 days after A itself removed its last user: H1 again, behind two faults | B09 | changes 2 and 5 |
| 7 | A, B | **TAKE on a lagging or half-delivered folder** (`no-head`, packs before roots, files missing for a while): entries go for files that are missing, changed or shown live by a stale root | No delete and no offer follows from it (insight 3). `lastCount` does not move, so the absence rule is untouched | B01 to B03 include the lag and roots that come and go at will: none | none needed |
| 8 | A, B | **Views of the sweep.** H1's own sequence: on day 8 `recover` takes P's age although the answer is SKIP(`clock`). Day 10: P is new, `firstSeen` = day 10. Variant: rB arrives after `recover`, the sweep's first view takes before retention unlinks, and removes P from `due` | none found | r3 fails A11, A12, A14; (b) passes the same adversary in B01 | none needed |
| 9 | A | **First Sync after more than 8 days.** TAKE and SKIP do not move `lastCount`; only COUNT does. A clean-up before that Sync answers `absence` | none found. Mutants "SKIP moves `lastCount`" and "a ripe entry survives an absence" are found at once (D01, D02) | B01, B03 (spec with the absence clause) | none needed |

So: **no counterexample for the views the reviewer named, with any number of PCs.** Five doors beside them, one of them with two PCs.

### Question 3: the model

**Worth it: yes.** Three rounds of careful reading each missed one interleaving of the same four ingredients (a view, a cause that leaves, a write, a later Sync). That is the kind of error an enumeration finds and a reader does not. I wrote and ran it.

- **What it is.** One PC A runs the age rule on one whole pack P. Everything else is an adversary: other PCs and the sync app are whatever makes a root appear in or vanish from A's copy of the folder. That covers publish, dedupe, prune, supersede and late delivery by any number of PCs without modelling them, because the invariants speak only about what A's own views showed.
- **State.** The foreign roots A sees (one, or two in rows B03 and C06), each of six kinds: names P; clock ahead; both; higher delete rules; tree pack absent; tree pack absent and clock ahead. Whether A's own last sync is in the folder (`no-head`). The record on disk and in memory (`firstSeen`, `ripeAt`, `lastCount` as capped ages), dirty flag, `due`, the phase of the session. The checker's own memory of A's views, kept apart from the rule.
- **Actions.** Time +1, +7, +9 days, and once +1 day inside a session. A root arrives, leaves, or its tree pack arrives, also between the steps of a Sync. The folder lags or catches up. Sync: `recover` (walk finished, ended early after the trees were read, ended early before); second look; end without a push (close writes, close write fails, `discard`); publish, with or without Keep mine; sweep view 1 with retention; sweep view 2 with the delete; close. Clean-up list and apply. The process is killed at any step of a Sync, so also between a record write and an unlink. A record write fails (at most one, or any).
- **Assertions,** checked at every delete and at every clean-up offer:
  - *brief:* no view of A showed P in use, or possibly in use, during the last 7 days and 24 hours; and a Sync that could count ran at most 8 days before this session began.
  - *strict:* a counting Sync 1 to 8 days before this session found P unused for 7 days, and every view of A since the first Sync of that run showed P unused (S6-I10 with AC3).
  - Four switches say which views count as "showed": a walk that ended early after reading the trees; the clean-up's views; a later look without a walk; a root listed by a walk that ended before reading it.
  - Every passing row also reports how many justified deletes it met, so no pass is empty.
- **Result** (44 rows, one process, 65.1 s; 20 exhaustive passes, 24 violations with a shortest trace each):

| Rows | Rule | Outcome |
|---|---|---|
| A02 | r1 | F1, in 7 steps, as round 1 wrote it |
| A04, A05, A07, A06b | r2 | G1; G2; H1's clock half; and late tree pack under a wrong clock. A03 and A06 pass |
| A11, A12, A14 | r3 | H1 by `clock`, by `no-head`, and by the sweep's own view. A08, A09, A10, A10b, A13 pass (G1, G2, F1 stay closed) |
| B01, B02, B03 | (b) as worded | no violation; 245,875, 118,975 and 968,088 states, every reachable state visited |
| B04 to B10 | (b) as worded | the doors of the table above |
| C03 to C06 | (b) + changes 2, 3, 4 | no violation with early-ended walks and clean-up views counted; one and two roots; also when Keep mine may hit a root that came after `recover` |
| C01, C02, C07, C08 | write failures | with N2 fixed a single failed write is harmless without `discard` or a kill (C01); with `discard` it is not (C02); with a per-process memory of the unwritten loss any number of failures is harmless without a kill (C07); failed write plus kill stays open (C08) |
| C13, C14, C15 | two PCs only | (b) + changes 2 to 4 still fails by the failed sweep write (C13, C14); with change 5 no violation, 388,259 states (C15) |
| C09 to C12 | options | the later look (C09) and the unread root (C11) stay open until changes 9 and 10 are on (C10, C12) |
| D01, D02, D03 | mutants of the recommended rule | each found in 8 to 10 steps |

- **What it cannot show.** That `live`, `known` and `gaps` are right (Part 2). Sizes, pins, the record cap, half files, temps, strays, damaged roots and indexes, more than one pack (INFERRED harmless: packs meet only in `known` and `lastCount`, which the root kinds drive). This PC's own clock jumping. What real sync apps do. Needs this PC never sees (the "not visible" rows). The Rust code. And whether my reading of MC-16625 and AC3 in the two assertions is the right one: the reviewer should read those two definitions, not trust the passes.
- **Where it should live.** Not in the repository as a script: a second copy of the rule that can drift is the thing Part 2 refused for `WALK_TABLE`. The scratch file stays evidence. The binding check is a Rust test over the shipped function (change 7). Acceptance for whoever writes it (the coder of stage 1b; opus-reviewer checks it at Gate 2 of PR 1):
  1. with the r4 rule: no violation, every reachable state visited, the state count printed;
  2. each of G-A6, G-A12, G-A13, G-A15, G-A17, G-A18 and the new mutants of change 8 makes it fail with a printed trace;
  3. with the take made to wait for `may_count` (the r3 form) it prints H1's sequence;
  4. it runs inside `cargo test --lib --locked` in seconds, with the clock and the events as plain values and no folder.

### Question 4: what r4 must change

Not for the maintainer unless marked. "Delay only" means the change can only postpone a delete.

**The age rule**

1. **Rewrite the table and the two "why" bullets of Part 3 as TAKE and GIVE.** Delay only.
   - **TAKE** needs no answer of `may_count`, no clock and no `lastCount`. It runs on every walk result. (T1) A present root, rejected ones included, with a higher or malformed delete-rules number: the whole `gc` map goes, `lastCount` included; this needs no walk. (T2) An entry goes when its key is not, in this view, the same candidate with the same sizes and a time not later than now: gone, pinned, whole again, no longer damaged, changed, become something else. (T3) An entry of a whole pack goes when the walk showed one of its oids in `live`, or showed that the trees are not fully known.
   - **GIVE** happens only in `recover`, once per session, only under COUNT: new entries, rules 2 to 4 as they stand, `lastCount`, `due`.
   - `may_count` keeps its conditions and its order. It decides GIVE, `due`, the gate rows and the clean-up list, and nothing about taking. The SKIP row loses its exception; S6-I14 is reworded to this split.
   - Rule 1 keeps only "new". "Other sizes" and "a time later than now" move to T2 (insight 4).
2. **T3 also uses what a walk had read when it ended early.** `mark` hands back what it found (`live` so far, "not fully known" if already proved) with a flag that it did not finish. Only GIVE and the gates ask for a finished walk. Closes door 1 and half of door 6. Delay only.
3. **Every caller of the walk takes: both sweep views, clean list, clean apply, `check_begin`.** Make the walk reachable only through the function that takes (insight 2). The sweep takes before its unlinks and removes what it took from `due`. Closes door 2. Consequences to write down:
   - S6-I8 and AC7 become "the clean-up changes nothing in the record except that ages may go";
   - S6-CLEAN-APPLY keeps "byte-identical" for the case where nothing was taken and gains a row where a root naming a ripe pack arrived: exactly that entry is gone, and `pending`, choice, `seen`, `bad` are the same bytes;
   - a take under an I12 stop still writes nothing.
   - Tell the maintainer in the PR body: the clean-up can now remove ages. No question.
4. **N2, as part of the rule.** After a failed record write the record stays dirty, so every later write of the session and the close carry the loss; `due` is emptied for that session. Say in the crash table that a close with `discard` still loses it, and name the residual (exception E4).
5. **After a failed record write in this session the sweep unlinks nothing more, roots included,** and answers `io` (insight 6). Closes door 6. Delay only.
6. **One table "views of a session" in Part 3,** replacing "Who asks it": one row per view (first look with `recover`; later looks, verify and pull views; sweep 1; sweep 2; clean list; clean apply; check begin; any view under a `newer` or second-marker stop) with the columns walk, takes, gives, writes. The reviewer can then check completeness by rows. **Named exceptions, and only these:**
   - **E1** a Sync stopped by a newer format or a second marker: nothing may be written (I12); S6-I13 and the absence rule cover it.
   - **E2** a later look of a Sync, which has no walk: a root seen only there takes nothing. Seconds to minutes wide; the next Sync's `recover` reads it.
   - **E3** a root listed by a view whose walk ended before it read that root's tree.
   - **E4** a record that could not be written, and then a `discard` close or the end of the process before a later write.
   - The risk bullet at plan line 668 is rewritten to this list. "What only the clean-up saw" and "`io`, `vanished`" in their present wording leave it.
7. **New required test S6-AGE-SEQ (NG, pure, Rust):** the exhaustive sequence test with the acceptance of Question 3. It needs TAKE and GIVE as pure functions over (entries, `lastCount`, per-key facts of the view, walk outcome, now); say so in Part 3. About 250 test lines (INFERRED).
8. **Tests and mutants that change.**
   - S6-SKIP: the `gc` map is equal to before **except** for entries the view shows no candidate; for each reason a row "the pack is live in that view: its entry is gone, on disk".
   - Replace G-A21 by one mutant per place: the take is skipped under `clock`; under `no-head`; in the sweep's first view; in the clean-up; in `check_begin`.
   - Replace G-A23 by two: "a walk that ended early takes nothing" must fail a new row (tree read, then `vanished`: the entry is gone), and "a walk that ended early takes every whole pack" must fail S6-SKIP.
   - The reviewer's three H1 tests (gate1-r3 lines 57-59).
   - S6-LOSS: write fails once, the run ends `unchanged`, the close writes it; write fails in the sweep's first view: no root is unlinked.
   - New mutants: "the sweep unlinks after a failed loss write"; "an entry with other sizes survives a skipped Sync".

**Options, off in r4, each one sentence in the risks**

9. *A later look takes:* a view that lists a root which no finished, fully known walk of this session covered drops the ages of whole packs. Closes E2 (model C10).
10. *A walk that ended early takes every whole-pack age.* Closes E3 (model C12).
    Both only delay. I leave them off because nobody has counted how often a walk ends early or a root arrives during a session, and a PC that meets `vanished` at most wake-ups would then never free a whole pack. NEXT INVESTIGATION 2 decides. If `mark` cannot hand back a prefix (change 2), take 10 instead of 2: never "take nothing".
11. *The process remembers an unwritten loss* and starts the next session of that process without ages. Narrows E4 to a kill (model C07, C08). About 15 lines; the designer's call.

**N1 to N8 of round 3**

12. N1: "no pack, half file, temp or stray" in AC15, S6-I10, R2, S6-ABSENCE and the DESIGN text; retention still deletes roots in that Sync.
13. N2: changes 4 and 5.
14. N3: S6-LOSS counts the extra write inside `recover`, not record writes of the Sync.
15. N4: add the one-line rule for `seen` (a `firstSeen` in the future starts anew) and keep S6-SEEN-CLOCK.
16. N5: correct plan line 352 to exception E2.
17. N6: a later codec or an unknown kind met by the walk itself answers "not fully known" for TAKE (whole-pack ages go), gives nothing to whole packs, and stops the sweep and the clean-up as `newer`. S6-MARK-FAIL checks the age as well as the mark.
18. N7: three rows.
    - A root with a higher number and a clock ahead: every age and `lastCount` are gone (DROP is judged first; under change 1 it is T1 and cannot be ordered wrongly).
    - A root with a late tree pack arrives between `recover` and the sweep. With change 3 this row and the reviewer's H1 test 2 are one family.
    - The clean-up list is empty under `io` and under `vanished`, moves included.
19. N8: update the comments at `close_with` and in `syncRun` in stage 1b.
20. The reviewer's advisory: name in the risks the PC that always syncs right after a PC whose clock is ahead.

**Text only**

21. **Half files and a gap (insight 7).** Add a safety-table row and a risk: a half file that may hold a missing object can go in the Sync whose retention removes the root with the gap; its cover is that it was a half file on this PC for 7 days and 24 hours (MC-16620). No mechanism. Orchestrator: mention it in the PR body beside the two items of gate1-r3 line 146.
22. Size line and stage 1b: about +40 production and +310 test lines (INFERRED).

**Leave alone**

- Parts 1 and 2 (view fields, root body check, the walk by byte scan, `known`, `gaps`), Part 5 (#2908), the retention planner and the gate table of Part 4, the list, apply and move-aside steps of Part 6, Parts 7 to 11.
- In Part 3: the entry shape, `lastCount` inside `gc`, `ABSENCE_MS` and its reasoning, rules 2 to 4, `due` fixed at the start, the pins, the record cap, the conditions and order of `may_count`, `no-head` by name, losses written at once.
- The two PRs and their stages. Every ruling MC-16620 to MC-16628. The stored format: no new member anywhere.

## NEXT INVESTIGATION

1. **Can `mark` hand back what it read before it ended?** (designer, source reading of the planned walk, minutes)
   - Yes: change 2 as written.
   - No, or only with a second code path: change 10 instead. S6-SKIP's `io` and `vanished` rows then expect the whole-pack ages gone, and the starvation sentence goes into the risks.
2. **How often does a walk end early, and how often does a root arrive during a session?** (PR 2's PC rows D6 and D15 and the real-client row that C6 already obliges S7 to run: count `io`, `vanished` and later-look arrivals per Sync)
   - Rare (none in the rows): switch on 9 and 10 before S7 wires the automatic delete; S6-AGE-SEQ already has the switches.
   - Common: keep E2 and E3 as exceptions.
3. **S6-AGE-SEQ against the r4 text before Gate 1 round 4 is asked** (designer, by reading; or the orchestrator reruns the scratch model, 65 s). The r4 rule corresponds to model rule `b1s`.
   - It differs from `b1s` in a take or a give: change the model's rule first and rerun; a violation is a finding before the reviewer sees it.
   - It does not: cite the rows in the plan's "age rule against stale views" section, marked as a model of the text.

## DO NOT

- **Do not keep a table whose rows decide what is taken.** A missing row then keeps an age. This shape produced F1, G2 and H1.
- **Do not let TAKE read `may_count`, `gap`, `lastCount` or the clock,** and do not let anything but `recover` under COUNT create an entry, set `ripeAt` or move `lastCount`. The clean-up, the sweep and Check take only. Mutant D01 shows what one such leak does: after 9 days away the clean-up offers the pack before any Sync counted.
- **Do not adopt (c) in its strict form.** It resets the ages that open `damaged-index` and `arriving` and that offer the move aside, on every skipped Sync.
- **Do not unlink anything in a sweep whose loss write failed.**
- **Do not write the record under an I12 stop to make TAKE work there.** E1 stays an exception with S6-I13.
- **Do not put the script into the repository or call it a test.** Port the invariants to Rust over the real function.
- **Do not add a mechanism for half files and gaps in this revision.** A reset of `ripeAt` under a gap would make `arriving` stop whole packs for as long as an asset is missing, which undoes F2 and AC6.
- **Do not reopen** the walk, `known`, `lastCount`, DROP, #2908 or the stages. Rounds 2 and 3 accepted them and nothing here touches them.
- **Do not treat a pass of the model as proof of the walk or of real clients.**

## UNCERTAINTY

- **The model is mine and was reviewed by nobody.** Its two assertions encode my reading of MC-16625, AC3 and S6-I10. Its r1 and r2 rules are reconstructed from Part 3 of those plan versions and from the reviewers' sequences.
- **One pack, whole packs only.** Half files, temps, strays, damaged roots and indexes, pins, sizes and the record cap are reasoned (insights 3, 4, 7), not enumerated.
- **Keep mine over a root that came after the question.** I read `choiceValid` (sync/syncCases.ts:141-142) and the first test of `answerStands` (539-542), not how the fingerprint key is built. The model's default forbids such a Keep mine (INFERRED); rows C05, C14 and C15 allow it and change no conclusion.
- **Frequency of `io`, `vanished` and of roots arriving inside a session is unknown.** It decides options 9 and 10, not the required changes.
- **Whether a failed record write is rare enough for E4** rests on general experience with a small file replaced atomically in the app's own data folder. Not measured.
- **Line and size figures are estimates.**
- Premises taken from round 3 and not reopened by me: `createdAt` is the writer's own clock (sync/syncPush.ts:1399); retention has no `clock` stop; a loss write is safe beside a pending push or pull (gate1-r3 lines 120-124).
- Real sync apps: unchanged from the first challenge. C6 stands.

## Evidence

**Source read at 5d45c6e31** (worktree: the nine untracked stage and MC files, no code change; `git status --short`, `git rev-parse HEAD`):

| Claim | Where |
|---|---|
| `flush_base` clears the dirty flag before the write | rs/session.rs:342-354 |
| a `discard` close stops writes before the flush | rs/session.rs:544-562 |
| `declined` closes with discard | sync/syncRun.ts:393-395 |
| `recover` follows the first look; a second look always follows | sync/syncRun.ts:293-314, 526-529 |
| `run_recover` stops on newer before anything else | rs/push.rs:1711-1727, 1368-1385 |
| every view passes `adopt`; `seen` and `bad` are written back after each view | rs/view.rs:454-459; rs/session.rs:249-264; grep of `persist_view_state(`: view.rs:1051, 1078, 1124, push.rs:1651, pull.rs:585 (5 call sites, all listed) |
| dedupe counts an object as present when a root in the view names it at a good location, or a pending pack of this push holds it | rs/view.rs:471-488 |
| a recorded choice is resumed only if every present tip is the kept one or settled by it | sync/syncCases.ts:141-142, 152-177 |
| nothing in DESIGN or MC-12972 says the clean-up must not write the record | grep "cleanup\|clean-up" in DESIGN.md: 28 matching lines read; Maintainer-Context.md:54295-54299 |

**Executed** (reasoning marked INFERRED above; these are the only executions):

- Tool: node v26.13.0, no dependencies. File `%TEMP%/risu-b715/sync6/adv2/model.mjs`, 452 lines, sha256 dcb083ab9c02...
- Final command, run in that folder: `node --max-old-space-size=512 model.mjs > out-final.txt`. Exit 0, 44 rows, 65.1 s, heap in use at the end 78 MiB. Output `%TEMP%/risu-b715/sync6/adv2/out-final.txt`, 427 lines, sha256 774731651178... Enumeration COMPLETE for 20 rows ("every reachable state visited"); the 24 violating rows stop at the first, shortest trace by design.
- Bounds: one pack; one foreign root (two in B03 and C06, there without the in-session day); time steps 1, 7 and 9 days; ages capped at 7 (`firstSeen`), "a day or more" (`ripeAt`), 9 (`lastCount`), 8 (last use seen); at most 1,500,000 states for the two-root rows (968,088 reached, exhausted).
- Largest rows: B03 and C06, 968,088 states and 7,834,208 transitions each.
- All runs were sequential, never two at once: 14 processes over three versions of the script, about 500 s together. Earlier outputs of the same folder: `out2.txt` with `model-v2.mjs` (the over-long run); the first version's output was deleted by me and is superseded.

**Incident.** The second version's full run took **307.1 s**, over the brief's limit of 5 minutes by 7 s (one process, 410 MiB heap in use at its end, below the 512 MiB cap; it ended by itself). Cause: two roots with every option gave more than 3,000,000 states per row. I then cut unused checker state, bounded the two-root rows and added a 200 s stop inside the script; no later run exceeded 66 s.

**Not done:** no cargo, pnpm, vitest or build; no repository file written; no real folder touched.

## Open items

- For the orchestrator: whether to hand `model.mjs` to the r4 designer as the reference for S6-AGE-SEQ's events and assertions (I recommend it), and the two PR-body notes of changes 3 and 21.
- For the designer: NEXT INVESTIGATION 1 before writing change 2.
- Maintainer: nothing to ask. A rewrite under MC-697 is not proposed.
