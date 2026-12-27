[EDITORIAL]

Gate 1, round 1, of `plan-ages.md`, read against the source at `a5641d346` (`claude/syncui3`, clean tree). Source reading only: no build, no test, no mutant was run. Statements below are traced in source unless marked INFERRED.

## Summary

- The mechanism is sound. I found no order of calls, failed write, stop or reload in which either option deletes earlier than today or deletes something else.
- The exemption of the own root holds, also for a pending push adopted from an earlier session.
- Normal use still frees what it frees today.
- Four editorial findings: two about what a test binds, one about a test fixture, one about records. None changes the mechanism. They can go into the implementation without another round.
- Open new-risk holds: none. Maintainer questions: none.

## Findings

### F1. EDITORIAL, fix-in-this-PR: mutant A5 is killed only if `look_and_take` uses the shared helper

- Source: the plan sets `Facts.root_gone` in `look_and_take` "when `view.vanished` holds an `ObjName::Root` that is not in `walked`" and defines `unread(view, walked)` separately for `adopt_view`. T10 tests `unread` over plain `ViewData`. T8 runs in a session where `walked` is still `None`.
- Failure: a coder writes the check in `look_and_take` by hand and forgets `walked`. T10 and T8 stay green. The effect is only delay: a root this session already read and another PC then pruned costs every whole-pack age.
- Smallest correction: say that `root_gone` comes from the same helper as `unread` (its vanished half), or add a T8 row: whole first look with o present, then a second look over a view with o in `vanished`; p keeps its age.

### F2. EDITORIAL, fix-in-this-PR: one more existing test loses part of its meaning

- Source: `s6_skip_a_pack_in_use_and_a_pack_of_other_sizes_lose_their_age_all_the_same` (`gc/tests_sweep.rs`) loops over all four `REASONS`. For `Vanished` and `Io` the age of `p` now goes because the walk ended early, whatever the row sets up. The rows "in use", "other sizes" and "unknown" then prove nothing for these two reasons. Its comment ("it is read before the read that fails") gives a cause that no longer matters.
- Failure: none in behaviour. The test stays green and its name claims more than it shows. `Clock` and `NoHead` still bind the three rows, and the half-file assertion still binds mutant A2.
- Smallest correction: list it under "Existing tests that change". Keep the loop, and state in the comment that for `Vanished` and `Io` the early end alone is enough. The unit rows in `tests_gc.rs` keep the single causes apart.

### F3. EDITORIAL, fix-in-this-PR: T4 must say when "o" leaves

- Source: T4 is "As T3; o is put before the verify and removed after it". T3 has one more `run_view` after the verify.
- Failure: if o is removed only after that `run_view`, the later look takes the ages and mutant B2 (`run_verify_with` calls `RunView::adopt` itself) survives.
- Smallest correction: "removed directly after `run_verify`, before the next `run_view`", and assert the lost ages on disk at that point.

### F4. EDITORIAL, fix-in-this-PR: three sentences of the records do not match the source

1. "The first view is judged by the walk of `recover`" is not true on every path. `Run.rows` (`syncRun.ts`) goes to `damagedRecord` before `recoverPending`, so with a damaged record the session can publish, verify and sweep with `walked` still `None`. This is harmless: a damaged record gives `AgeRecord::file()` = `None`, the fresh record has an empty `gc`, `due` is only filled by `first_look`, and the sweep walks before its first unlink. Name the exception in the comment of `adopt_view`, so that nobody relies on the sentence.
2. "What is left of E2 and E3" leaves out E1. A first view stopped by a newer format or a second marker leaves `walked` at `None` and takes nothing, as today. One clause is enough.
3. `DESIGN.md` section 6, bullet "Age (MC-16625)", says "no walk since showed otherwise". The plan corrects the bullet above it and row M15, but not this one. "No walk or later look since" fits.

## Answers to the seven questions

**1. Can either option make a delete earlier or wrong? No.**
- Ages change only through `take`, called by `step`. `take` removes entries and, under higher delete rules, `last_count`. Both new conditions are extra reasons to remove a whole pack.
- A Sync deletes a file only through `due`, which `give` alone fills and `step` only shrinks, and `delete_due` also needs the entry in the ages of its own look. The clean-up needs `is_due` on an entry. A missing entry cannot satisfy either.
- A missing `last_count` is a gap, which delays. `gate` reads `ripe` only for half files, temps and damaged indexes, which neither option touches.
- Retention reads no ages. Its one new input is `write_failed`, which stops it.
- If the ages lost leave `due` empty, sweep view 2 is skipped. Then no file is deleted in that Sync at all.
- Failed write: `step` empties `due`, `BaseStore::write` sets `write_failed` for the rest of the session, and `run_sweep` and `list_anew` answer `io`. The disk keeps the old ages, exactly as today without the options (E4).
- The new write in the middle of a push is safe. `commit_prepare`, `commit_advance`, `commit_pull_advance` and the push log build a `next` record and swap it in only after their write succeeded. So memory is never ahead of a commit that failed, and a flush during the verify stores nothing a later record write would not store. A crash after it leaves the pending push as before.
- Stopped session: `AgeRecord::flush` answers false, `due` empties. Reload during a walk: `look_and_take` writes before the callers' `checkpoint`.

**2. Is `adopt_view` passed by every later view? Yes, for every view that is kept.**
- Production callers of `build_view`: `view::run_view`, `push::verify_run`, `gc::fresh_view`. No other. Production callers of `RunView::adopt`: `run_view` and `run_verify_with`. All other hits are tests.
- `fresh_view` never adopts. Its users (`run_sweep` twice, `clean::list_anew`, `check::run_begin`) all go on to `look_again` or `look_only`, so they walk.
- A verify that fails after building its view drops that view. The plan names this.

**3. Can a root that is not this session's push be exempted, or stay exempted wrongly? No.**
- `own` is the machine's `snap`. Only two paths make it verifiable: `begin` with this PC's own id, and `resume_published` in `run_recover_at`.
- Adopted push of an earlier session: `present` is judged on the same view that `first_look` has just walked. So that root was read by a whole walk, or the walk ended early or could not name everything, and then no whole-pack age is left. If it was only listed and gone, `recover` answers `absent` and never exempts it, and `root_gone` takes the ages. If it arrives in a later look, it is unread and takes.
- A foreign root under the same id: the id is part of the authenticated data (`root_id32` in `open_self`), so a file under that id that opens is that root. A copied or damaged file does not become another PC's sync.
- What the own root names: `need` calls an object present only in the closure of the roots in the page's current view, or in a pack of the pending push. Those roots were walked, or their arrival took all whole-pack ages. Pending packs are pinned and are no candidates.
- An own root whose verify failed stays exempt and stays in the page's closure, so the next push may reuse its packs. They were pinned at the first look, so they have no age, and the sweep walks both roots.

**4. Can a first view be followed by a delete without a walk? No.** Every unlink of the sweep and of the clean-up follows `look_again` or `look_only` over a fresh view in the same call. `due` is filled only by `first_look`. The damaged-record path of F4 reaches a sweep without `recover`, with no ages and no `due`. In the app no second view comes between the first view and `recover`; only the sandbox does that.

**5. Is everything still freed that is freed today? Yes, when no event happens.**

| Path | Views in order | Result |
|---|---|---|
| Uploading Sync | view, `recover` (whole, fills `walked`), second look with the same roots, verify with the own root exempt, sweep views 1 and 2 (walks) | `due` untouched; frees as today |
| Sync that first adopts a pending push | the same, with a verify and another look before the new push | both own roots exempt for good; frees as today |
| Superseding root after a landed pull | second looks over known roots, verify with own root | takes nothing; no sweep after a pull, as today |
| Pull Sync | view, `recover`, looks over known roots | sweeps nothing today either; keeps its ages |
| Sync without a change | view, `recover`, look | sweep answers `not-verified`, as today |
| Clean-up | fresh view and a walk per list and apply | unchanged unless the walk ends early |
| Check | begin walks and fills `walked`; its later looks go through `adopt_view` | takes only for a new root |

- A question to the user ends the session, so a new sync that caused the question is in the first view of the next one. It is no event.
- Where a file stays unreadable for good, `may_count` already gives nothing today, so option 2 adds no new permanent stop there.
- A busy folder stops the freeing of whole packs on this PC as the plan states. That is delay, not loss, and D13 counted 0 events.

**6. Is the argument for a vanished index right? Yes.**
- A pack whose index vanished is in `pairs`, but not in `locations`, `halves` or `damaged_indexes`. So it is no candidate, and T2 takes its own age.
- If a present root or unit body names a tree object that lay only there, `Walk::name` finds no good location and sets `unknown`. The two exempt places (bucket rows and the `side` map) name only raw bytes and record lists. If another pack also holds the object, the walk reads it there.
- An oid that only stands as text does not set `unknown`, which is the existing rule for any absent object and is not changed here.
- `may_count` still answers `Skip(Vanished)` for such a view, so nothing is given and nothing is deleted from it.
- For a root the argument is the opposite and also right: nothing else in the view shows what it named.

**7. Do the tests bind the rules? Yes, with F1 to F3.**
- T1, T4, T5, T7, T8 (root row) and T9 should fail on `a5641d346` for the stated reason (INFERRED, not run). T2, T3, T6, T13 and the index row of T8 are correctly called guards.
- Mutant table: A5 is bound only through the shared helper (F1); B2 depends on the order in T4 (F3). For all others I followed the named test to a failure.
- The rebuilt `s6_used_the_first_view_of_the_sweep_...` does bind G-A21c: without the take in view 1, retention removes o and view 2 no longer sees it.
- The model: the new bit fits (58 bits today, 59 after). `Rules::facts`, `Rules::new` and `key_of` all have the fault count 3 built in, so all three must grow, not only `key_of`.
- No required case is missing. An adopted pending push needs no own test: its root is in the walked first view.

## Carried limits, checked and not findings

- E4 (a loss that could not be written, then the session ends) is unchanged. Option (3) stays off.
- E3 stays where no walk began, as the plan says. It needs another PC's root to be listed and to leave again before the next whole walk.
- MC-16620, MC-16624, MC-16625: untouched. Half files, temps, strays, `rts:` and `rti:` keep their ages in both options. MC-350: the record keeps its shape; only entries of the free `gc` map go.

## Simpler path

None found. A take on any changed root list, without `walked`, would drop the ages in every uploading Sync. Making every later view walk would close more but read all trees again (about 3 to 5 s on a large library). The set in memory is the smaller mechanism.

## Not checked

- Nothing was compiled or executed: neither the pre-fix failures nor the model's state count and run time.
- Whether the push fixture of T3 and T4 runs over `World` as written. Nothing I read speaks against it, and the plan names a fallback.
- The D13 count was taken from `S7-D13.md`.
- `retention::plan`, the list of deletes and the Windows sink were not reviewed again.

## Artifacts

This file only. No scratch files, no repository writes.
