STATUS: PLAN READY

# Plan: the two age options of the sync folder's automatic delete (#2587, before PR 3)

Read at `claude/syncui3`, `a5641d346`. Nothing was built or run. Every "today" statement was read in the source and names its function; what was not verified is under Premises.

## Summary

- Option 1: `Session` remembers the roots a whole walk of this session read (`walked`). Every view the page takes later goes through one new function, `gc::adopt_view`. If that view lists a root not in `walked`, the shipped `step` runs with "not everything in use is known": all whole-pack ages go, on disk before the call answers.
- Option 2: `take` also drops whole-pack ages when the walk did not end `Whole`, or when a root was listed and gone before anyone read it.
- **Trap:** the root this session publishes is new in the view of `push_verify`. Without an exemption every uploading Sync would drop all ages and nothing would ever be freed.
- **Trap:** the first view of a session comes before any walk. It must take nothing; `recover` walks that same view next.
- Both options only remove ages, so a delete can only come later. No format, reply, stop code or text changes.
- One event costs 8 days plus the time to the next Sync that counts. Tier 2 (it decides what is deleted): Gate 1, then an `opus-reviewer` at Gate 2.

## Requirements and scope

In: options (1) and (2) of `PLAN-S6.md`, "Three options are off". Out: option (3); E1; E4; any retry of a view that failed.
Rulings: MC-16620 (half files have their own rule, so their ages stay), MC-16624 and MC-16625 (untouched), MC-350 (the record keeps its shape), MC-17060.

## The mechanism now

| Step | Function | Fact |
|---|---|---|
| Lose ages | `gc::take` | Reads no `may_count`. T1: higher delete rules clear everything. T2: no longer the same candidate. T3: a whole pack that is in `live_packs`, or any whole pack while `unknown`. It does not look at `facts.end` or `facts.vanished` |
| Store a loss | `gc::step`, `AgeRecord::flush`, `flush_record` | `due` loses what went; the record is written at once; a failed write empties `due` and `BaseStore::write` remembers it (`write_failed`) |
| Walk | `mark::mark`, reached only through `gc::look_and_take` | Root bodies first, from memory. `WalkEnd` is `Whole`, `Io`, `Vanished` or `Reload` |
| Gain ages | `gc::give`, called only by `first_look` (from `push::run_recover_at`) | Once per session (`Session.gave`), only under `Count`; it fixes `Session.due` |

**Views.** `view::build_view` has three production callers:

| Caller | Used by | Walk |
|---|---|---|
| `view::run_view` | every page view (`readView`): first look, second looks, `supersedeLanded`, `publishSuperseding`, Check after its begin, the sandbox | Only the first one, when `recover` follows |
| `push::verify_run`, through `run_verify_with` | `push_verify` | No |
| `gc::fresh_view` | sweep views 1 and 2, clean list and apply (`clean::list_anew`), `check::run_begin` | Always, through `look_again` or `look_only` |

The first two keep their view through `RunView::adopt`, and nothing else in production calls it. That is the one place for option 1.

**The S6 table against the code.** It holds, with four additions:
1. Sweep view 2 exists only while `due` is not empty (`run_sweep`, `objects`).
2. E2 says a run that publishes is covered by the sweep's own views. Not always: a landed pull can publish a superseding root (`supersedeLanded`), and `withSweep` does not sweep after a pull.
3. `verify_run` can fail after it built its view. That view is thrown away unread. This belongs to E3 and is not in the table.
4. The sandbox's `roots`, `pull` and `recover` take a view and never walk. Development builds only.

E1 (`look_and_take` returns before the walk) and E4 (failed write, then the session ends) are as described.

## Approach and stages

One change, one PR, production code and tests together.

### Option 1, a later look

1. **State.** `Session` gets `walked: Option<BTreeSet<Id26>>`, in memory only, `None` at open, lent out through `GcParts`. No begin clears it.
2. **What counts as covered.** `look_and_take` turns `None` into an empty set once it has walked. Only when `mark.end == WalkEnd::Whole` does it add every root in `view.roots`, damaged and rejected ones included: a whole walk over those sets `unknown`, so their ages are already gone. `Io`, `Vanished` and `Reload` add nothing. E1 returns leave `None`.
3. **The one place.** New `gc::adopt_view(lease, ops, view, now, own: Option<&Id26>)`:
   - calls `RunView::adopt`; `run_view` passes `own = None`, `run_verify_with` passes `Some(&snap)`. Both stop calling `RunView::adopt` themselves;
   - `walked` is `None`: return. The first view is judged by the walk of `recover`;
   - adds `own` to `walked`, for good. The own root is no evidence: it names packs that are live under a root already judged, or packs of its own pending push, which are pinned;
   - E1 (newer view or record, marker copy): return, nothing taken or written. Move the two checks of `look_and_take` into one helper that both use;
   - no unread root: return. `unread(view, walked)` is true for a root in `view.roots`, or an `ObjName::Root` in `view.vanished`, that is not in `walked`;
   - otherwise build `Facts` from the listing with `unknown: true`, `end: Whole`, no `live_packs` and the real `delete_rules`, then call `step` with the same write closure as `look_and_take`. Share the listing part of `Facts` in one helper (`listed_facts`).
4. **Effect.** Whole packs lose their age. Half files, temps, strays, `rts:` and `rti:` keep theirs unless T2 speaks against them. A root with higher delete rules clears everything (T1), as in a walk.
5. **Disk.** The write happens inside `adopt_view`, before `sync_folder_view` or `sync_folder_push_verify` answers. A later `discard` or kill cannot bring the ages back.
6. **`due`.** `step` removes the lost keys. Half files and temps stay due. Ages that `recover` gave today go too, and `gave` stays true, so the next Sync starts them again.
7. **Failed write.** `adopt_view` returns nothing the caller can fail on: the Sync goes on, `due` is empty, and the sweep answers `io` through `write_failed`, as today.

### Option 2, an early end

1. `Facts` gets `root_gone: bool`. `look_and_take` sets it when `view.vanished` holds an `ObjName::Root` that is not in `walked`.
2. In `take`, a whole pack's age goes if `facts.unknown || facts.root_gone || facts.end != WalkEnd::Whole || live_packs contains it`. `Reload` counts: the roots were just as unread.
3. `may_count`, `give`, `gate`, `mark.rs` and Check's `incomplete` do not change. Do not fold `root_gone` into `unknown`: Check would then report `incomplete`.

**`facts.vanished` as a whole does not count as an early end; only an unread root in it does.**
- A vanished **root** is E3 itself: it was listed, and nobody knows what it named.
- A vanished **index** hides nothing. If its pack held a tree object, the named oid has no good location and the walk sets `unknown` (`Walk::name`). If it held only leaves, they name nothing. Counting it would cost 8 days whenever another PC's deletes arrive during a listing.
- A root an earlier whole walk of this session read has already been judged, so its pruning costs nothing.

With option 2 on, "only `Whole` counts as covered" has no visible effect, because an early end leaves no whole-pack age to lose. Keep the condition so that option 1 is right on its own; T10 checks the set directly.

### Why neither option can make a delete earlier

- The new code changes ages only through `take`, which removes entries and, under T1, `lastCount`. It never calls `give`, sets `ripeAt` or advances `lastCount`.
- Every delete of a file needs an entry with a settled `ripeAt` (`delete_due`, `is_due`), and every clean-up item needs `is_due`. A missing entry can only close `gate` further. A missing `lastCount` is a gap, which delays.
- Retention reads no ages (`retention_facts`). Its only new input is `write_failed`, which stops it.
- **Failed write:** the disk keeps the old ages, as today without the options. This session unlinks nothing more. If it then dies, that is E4, unchanged.
- **Stopped session** (`writes_stopped`): `AgeRecord::flush` answers false, `due` empties, nothing is written, and `run_sweep` answers `io`.
- **Reload during the walk:** `step` writes before the next `checkpoint`, so the loss stands.

### What it costs the user

| Case | Extra wait before unused packs go |
|---|---|
| Normal use, no event | None. D13 counted 0 events in 21 Syncs |
| One event, daily Syncs | About 9 days: the next Sync sees the packs first, 7 days later finds them, a day later frees them |
| One event, weekly Syncs | 21 days |
| Busy folder, an event at least every 8 days | This PC frees no whole packs while that lasts. Another PC with quiet Syncs still does |

- An event is: another PC's new sync is listed during a Sync, a read of the folder fails or a file is gone during a walk, or the page reloads during a walk. A long upload has more time for the first.
- Only space waits. Syncs run, old syncs are still removed, and half files, temps, strays and unreadable files keep their ages.
- **Sweep:** if view 1 ends early, whole packs are no longer tried again in view 2 of the same Sync.
- **Clean-up:** a list or apply whose walk ends early answers `io` or `vanished`, as today. Today an immediate retry can still offer the unused packs; now they wait again. The existing text fits: "The folder is still changing or can't be read completely. Let your sync app finish, sync, then try again." After that Sync the list says the files "are kept for a while". Moving damaged files aside still works on the retry.

## Expected files

| File | Change |
|---|---|
| `src-tauri/src/sync_folder/gc.rs` | `take`, `Facts.root_gone`, `listed_facts`, `unread`, the E1 helper, `adopt_view`, `walked` in `look_and_take`, comments |
| `session.rs` | `walked` in `Session`, `GcParts`, `open_inner` |
| `view.rs`, `push.rs` | `run_view` and `run_verify_with` call `adopt_view` |
| `gc/tests_later_look.rs` (new) | T1 to T10, T13 |
| `gc/tests_sweep.rs`, `tests_gc.rs`, `gc/tests_age_seq.rs`, `tests_clean.rs` | See Required tests |
| `Agents/stages/410/PLAN-S7-AGES.md` (new) | This plan: the stage record of the new rule |

**Sentences that become untrue**

| Place | Change |
|---|---|
| `gc.rs` header | "take removes ages after every walk": add the later look without a walk, and that an early end takes every whole pack |
| `gc.rs`, `Candidate.whole` | Add "or that ended early" |
| `view.rs`, `run_view` doc | It may now write the record when a later view costs ages |
| `session.rs`, `close_with` doc | "the loss of an age at its first look" becomes "at a look" |
| `tests_age_seq.rs`, docs of `BASE` and `TWO` | Which views count |
| `DESIGN.md`, row M15 and section 6 "Taking and giving ages" | Living text, so correct it: whole packs also lose their age after an early end, and when a later look lists a sync this run has not read |
| `PLAN-S6.md`: views-table row "Later views of the page", E2, E3, the age-rule row "That root arrives after `recover`", the crash row "in the walk, before the take", S6-I14, test S6-SKIP, mutant G-A23b, both risk entries on E1 to E4 and the three options | Not rewritten. One pointer under its title: "E2, E3 and options (1) and (2) are changed by `PLAN-S7-AGES.md`" |
| `STAGE_HANDOFF-S7.md`, PR 3 item 5 | Mark done, with the same pointer |

**What is left of E2 and E3**, for the record: E2 only in the development sandbox. E3 only where no walk began: a view that fails while listing or opening, a verify that fails after its view, or a process that ends between the first view and `recover`.

## Invariants and compatibility

- S6-I14 becomes: every walk takes, and every later view that lists an unread root takes. Only `recover` gives.
- S6-I15 and S6-I16 hold for the later look too.
- `RunView::adopt` has one production caller, `gc::adopt_view`.
- Record, folder, `.bin` and `.rtb` keep their shape; the record only holds fewer `gc` entries. An older build reads and writes it as today and applies its own rule.

## Acceptance scenarios

1. Another PC's sync first appears in a second look and leaves again: its packs survive this Sync and the next (T1).
2. The same during an upload, first seen by the verify (T4).
3. A walk stops before it reads another PC's sync, which then leaves: its packs survive (T7).
4. An ordinary uploading Sync still frees what is due (T3).
5. A second look that shows only known syncs changes nothing and writes nothing (T2).
6. After an early end the clean-up says why, and unreadable files can still be moved aside (T13).

## Required tests

RR = regression reproducer on `a5641d346`; each is DESIGNED, NOT DEMONSTRATED until its pre-fix failure is shown. CG = compatibility guard, may pass before. Folder tests use `World` (real pack writer, real desktop sink). "o" is another PC's root, "p" and "e" are ripe unused packs, "r" is a half file with an age.

| Id | Name | Class | Fixture and expectation |
|---|---|---|---|
| T1 | `s6_later_a_new_root_takes_every_whole_age_on_disk_and_leaves_a_half_file` | RR: p and e stay on disk and are deleted | `looked`, put o (names neither), `run_view`; the record file has lost p and e and keeps r and `lastCount`; remove o; the sweep deletes no pack |
| T2 | `s6_later_a_root_the_first_walk_read_takes_nothing` | CG | o there from the start, second `run_view`: same ages, `FaultOps::renames` unchanged; the sweep frees p |
| T3 | `s6_later_the_root_of_this_push_takes_nothing` | CG | `run_begin`, `run_prepare`, `run_publish_root` with `World::body('j', ['h'])`, `run_verify`, one more `run_view`, `run_advance`, sweep: p goes |
| T4 | `s6_later_a_root_first_listed_by_the_verify_takes_the_ages` | RR: p is deleted | As T3; o is put before the verify and removed after it |
| T5 | `s6_later_a_failed_write_lets_the_sync_go_on_and_deletes_nothing` | RR: no write is tried, so the sweep deletes | `fail_writes`, `run_view` answers Ok, heal, sweep stops `io` with no unlink; the close stores the loss |
| T6 | `s6_later_something_newer_or_a_second_marker_takes_and_writes_nothing` | CG | Rows: o with a higher `frameFmt`; o plus a marker copy. The record bytes are equal after `run_view` |
| T7 | `s6_early_a_root_the_walk_never_read_keeps_its_pack` | RR: the second Sync deletes p | o names p's leaf; pack `t` is gone at the walk, so it ends before o's tree; close; put `t` back, remove o; next Sync |
| T8 | `s6_early_a_root_gone_at_the_read_takes_and_a_gone_index_does_not` | RR for the root row, CG for the index row | Clone the session's `ViewData`, add the name to `vanished`, `RunView::adopt`, `run_recover_at`. Root row: p gone, r stays. Index row: p stays |
| T9 | `s6_later_higher_delete_rules_empty_the_ages` | RR: the map stays | As T1, o with `deleteRules` 2: `gc` on disk is empty, `lastCount` included |
| T10 | `s6_later_which_roots_are_unread` | Diagnostic (new helper and state) | `unread` over plain `ViewData`: present or vanished root, in or not in `walked`; vanished index. Also `gc_parts().walked` is an empty set after an early walk and holds the roots after a whole one |
| T11 | `tests_gc.rs`, `s6_age_an_entry_goes_when_...`: four new rows | RR for three; the `root_gone` row is new API | `end` = `Io`, `Vanished`, `Reload`; `root_gone`. Left: the half entry; `lastCount` unmoved |
| T12 | `tests_age_seq.rs` | Runs (i), (ii), (iv), (v) are RR once every view counts | Below |
| T13 | `s6_early_the_clean_up_still_moves_files_after_an_early_end` | CG | `folder_two` on day 8: a list that ends `vanished`; the next one offers the damaged root and index |

**T12, the model.**
- `BASE.level` becomes `PARTIAL | CLEAN | NOWALK | EARLY`, so every run counts every view. Update its comment.
- New state bit `cov`: set in `recover` when a root is there and the walk is whole; cleared when the root leaves or a new one arrives, after publish, and at the end of a session. The state then has 59 of 63 bits.
- New fault value `LISTED` for `facts_of`: `unknown` true, `end` whole, no live pack. The size of `key_of` grows with it.
- The second look, and the verify's look inside "publish", call `checker_sees(NoWalk)` and, when a root is there and `cov` is 0, the shipped `step` through `view`, with failing writes where the run has them.
- New switch `NoTake::Later`, which `s6_age_seq_every_broken_caller_rule_is_seen` must find.
- Worked through by hand, not run. Print state counts and run time, and compare them with today's. If a run finds a violation, stop and report it; do not lower `level`.

**Existing tests that change**

| Test | Why |
|---|---|
| `s6_skip_nothing_is_given_and_last_count_stays` | Rows `Vanished` and `Io` now lose p; assert only `lastCount` is left. `Clock` and `NoHead` stay equal |
| `s6_skip_an_absent_tree_takes_whole_packs_only_and_an_early_end_takes_none_by_itself` | It pins option 2 being off. Second half: p goes, a half file stays. Rename the end to `..._and_so_does_an_early_end` |
| `s6_used_the_first_view_of_the_sweep_takes_before_retention_removes_the_root` | It would pass without testing view 1, because the first look now takes p. New setup: whole first look, then o arrives (`h` supersedes it), then the sweep. Without this change mutant G-A21c survives |
| `facts()` in `tests_gc.rs`, `facts_of` in `tests_age_seq.rs` | New field `root_gone: false` |

These stay green unchanged: `s6_used_a_root_that_arrives_between_the_looks_takes_the_age` (no `run_view` in between), `s6_clean_a_view_that_would_not_count_offers_nothing` (one list per world), `s6_check_a_walk_that_ends_early_...`, and `tests_view.rs`, which calls `RunView::adopt` directly.

## Mutants to kill

| Id | Change | Killed by |
|---|---|---|
| A1a to c | `Io`, `Vanished` or `Reload` does not count as an early end | T11 (one row each), T7 |
| A2 | An early end also takes half files | T11, `s6_skip_an_absent_tree_...` |
| A3 | `take` ignores `root_gone`; `look_and_take` never sets it (two) | T11; T8 root row |
| A4 | Any vanished file counts, not only a root | T8 index row, T10 |
| A5 | A vanished root that was already read counts | T10 |
| B1 | `adopt_view` never takes | T1, T12 |
| B2 | `run_verify_with` calls `RunView::adopt` itself | T4 |
| B3 | A later look takes although every root was read (`walked` never filled) | T2 |
| B4 | An early walk fills `walked` | T10 |
| B5 | The own root is not exempt; or exempt only during the verify (two) | T3 |
| B6 | The first view of a session takes | `s6_gc_a_due_unused_pack_goes_index_first_and_a_used_one_stays` |
| B7 | The later look ignores the delete rules | T9 |
| B8 | The later look runs under a newer view; under a second marker (two) | T6 |
| B9 | The loss waits for the next record write | T1 (reads the disk while the session is open) |
| B10 | A failed loss write fails the view | T5 |
| B11 | `unread` ignores vanished roots | T10 |
| B12 | The later look also takes half files | T1 |

Re-run G-A21c (view 1 does not take) after its test is rebuilt. G-A23b is now the shipped rule. G-A23a ("a walk that ended early takes nothing") is still killed.

## Size

Production about 100 changed lines (`gc.rs` about 80, the rest `session.rs`, `view.rs`, `push.rs`). Tests about 330: the new file about 210, the model about 60, changed tests about 60. Records about 15 besides this plan.

## Risks and trade-offs

- **A busy folder can stop this PC from freeing packs.** It shows only as "kept for a while" in the clean-up. The measured rate comes from quick transfers by one sync app.
- **Taking at the verify is stricter than strictly needed:** the sweep's first view usually walks the same root seconds later. An exemption would have to assume that the sweep runs and that the root is still there, and would leave E2 open for a kill in between.
- **A walk that sees another PC's root again** after an early end costs nothing more, because no whole-pack age is left in that session.
- **Known limitation:** what is left of E2, E3 and E4, as listed above.
- **Model run time** can grow with the new bit; not measured.

## Premises

- REOPENED in source: `gc.rs`, `gc/mark.rs` and `session.rs` in full; `build_view`, `RunView` and `run_view` in `view.rs`; `verify_run`, `run_verify_with`, `begin_checked` and `run_recover_at` in `push.rs`; `list_anew` and `offer` in `clean.rs`; `run_begin` in `check.rs`; `BaseStore::write`; the page's callers of `readView`; the tests named above.
- INHERITED: the count of D13 (`S7-D13.md`) and the decision to switch the options on; MC texts as quoted in `Maintainer-Context.md`.
- NOT VERIFIED: that the push fixture of T3 and T4 runs over `World` as written. It needs `h` as the only tip and a table commit over a planted record. If a step refuses, use the crash-and-adopt fixture of `tests_push.rs` (`crash_then_adopt`) for the verify.
- NOT VERIFIED: that the listing order puts `h` before `o` in T7. The existing S6-USED test relies on the same order.

## Open items

- For the maintainer: none.
- For the orchestrator: commit this file as `Agents/stages/410/PLAN-S7-AGES.md`. The PR body needs one line: after a read error, or when another PC's sync arrives during a Sync, unused packs wait about 8 more days.

## Corrections of Gate 1

Report: `S7-AGES-gate1.md`, [EDITORIAL] at `a5641d346`. They win over the text above.

1. `Facts.root_gone` comes from the same helper as `unread` (`root_gone`), and T8 has a third row: a root that an earlier whole walk of the session read and that is gone later costs nothing. It kills A5 in `look_and_take`.
2. `s6_skip_a_pack_in_use_and_a_pack_of_other_sizes_lose_their_age_all_the_same` also changes: its comment says that for `Vanished` and `Io` the early end alone takes the age of `p`.
3. T4: "o" is removed directly after `run_verify`, before the next `run_view`, and the lost ages are read from disk at that point.
4. The first view is judged by the walk of `recover` on every path but one: with a damaged record the page asks first and `recover` does not run. There are no ages and nothing is due then; the comment of `adopt_view` says so. What is left of E1: a first view stopped by a newer format or a second marker takes nothing, as before. `DESIGN.md` section 6, "Age (MC-16625)", names the later look.

## Corrections of Gate 2

Report: `S7-AGES-gate2.md`, [EDITORIAL] at `84d37d9c2`. "A delete can only come later" holds for whole packs. The write of a loss also stores what the first look of the same Sync found, so a half file or temp can go one Sync earlier than before if the run is then killed or discarded. Its waiting rule (MC-16625) holds: that Sync did find it.

## Evidence (2026-12-27)

- PR #3084. The whole Rust suite passed on GitHub on the first commit: 2345 tests, the model included.
- Old behaviour, run on Windows through a switch in a copy: 14 tests fail, among them T1, T4, T5, T7, T8, T9, T11 and runs (i), (ii), (iv) and (v) of the model. T2, T3, T6 and T13 pass, as compatibility guards.
- All mutants of the table, G-A21c and G-A23a are caught, each by the test named or by more. A5 is caught in the helper and in `look_and_take`.
- States of the model:
  - AC19, shipped: 21618 states, 9 justified deletes
  - (i): 103177 states, 89 justified deletes
  - (v) finding: 192748 states, 95 justified deletes
  - (ii): 198429 states, 94 justified deletes
  - (iv): 201668 states, 178 justified deletes
  - (v) recent use: 335445 states, 120 justified deletes
  - (iii): 540666 states, 196 justified deletes
