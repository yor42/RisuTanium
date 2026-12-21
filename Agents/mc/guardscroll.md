# MC entries: guardscroll (PR 1b: picker root navigation for #1920 D-8)

Block MC-14260..14269 (assigned by lane A on 2026-12-21).

### MC-14260 — Ticket guardscroll (PR 1b, refs #2436 and #1920), 2026-12-21: the guard brings an exact synthetic folder row into view with its own bounded scroll (SUPERSEDED by MC-14262, never shipped)

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: #1920 S1b D-8 runs 5-7 on Note 9 phone 1. With the picker at the Internal storage root, `pick --name RisuSafSelftest` found no match because the row was below the visible rows, and the guard had no way to scroll.
- Alternatives rejected: a separate guarded `swipe-list` verb that runners call in a loop. Each swipe would be a separate unchecked step.
- Related: `MC-14172`, `MC-14177`, `MC-14178`.

**What was decided (maintainer).** `pick --name <F> --scroll` takes F from the same synthetic list as the confirm form: an `adbg-synth-*` name or exactly `RisuSafSelftest`.
- The guard swipes only inside the DocumentsUI list, away from protected nodes and the app bar.
- It picks the swipe points itself and never takes them from the caller.
- It re-reads the screen after each swipe and stops at an exact match. At most 10 swipes; a miss ends in PICK-LOCK.
- The first swipe consumes any earlier locate.
- There is no free-form swipe verb.

A no-match on any `pick --name` reports the hit count (`hits=0` or `hits=N`), so the Korean-UI `Download` no-match can be diagnosed.

### MC-14261 — Ticket guardscroll (PR 1b), 2026-12-21: a pick no-match requires a settled dump, for both plain and scrolling `pick --name` (SUPERSEDED by MC-14262, never shipped)

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: a measuring run on Note 9 phone 1 (Samsung DocumentsUI, Korean UI, Internal storage root). Dumps 5 s apart held 2, then 5 of the 8 rows on screen, and the screenshots were identical. That caused the earlier `pick --name Download` hits=0 and the scroll's false end=list.
- Alternatives rejected: fixing only `--scroll` and leaving a follow-up issue for the plain form.
- Related: `MC-14260`.

**What was decided (maintainer).** A first-dump match stays immediate. A no-match, plain or scrolling, is reported only after the guard re-reads the screen until the dump is complete and stable, within a fixed bound. A dump that never settles is a pick error (exit 4, charged to the two-error cap), never a no-match PICK-LOCK. This adds latency only to misses.

Addendum, same date (maintainer, AskUserQuestion after Gate 1 round 3, OI-8): an unsettled miss stays exit 4, charged to the error cap, with no PICK-LOCK. This applies on every screen, including screens with no folder list. The maintainer accepted the narrower lock: one extra pick per state file. The alternative, PICK-LOCK on an unsettled miss, was rejected.

Second addendum, same date (maintainer, AskUserQuestion, plan OI-9): a brief may not name a recovery for an unsettled-miss exit 4. It is the same stop as PICK-LOCK: sweep, stop, the row is owed. Briefs may still name a recovery for transport and protocol exit-4 errors. The alternative, treating it like any other exit 4, was rejected.

### MC-14262 — Ticket guardscroll (PR 1b), 2026-12-21: D-8 opens the picker inside the fixture folder; the guard does not navigate the Internal storage root

- Tag: decisions (maintainer, AskUserQuestion in the guardpick session). Kind: product ruling (security). Date: 2026-12-21. Sweep ref: none.
- Source: a measuring run on Note 9 phone 2 with no input, the picker opened by `am start ... OPEN_DOCUMENT_TREE` (results in the session's scratch notes). At the Internal storage root, dumps about 27 s and 43 s after opening were byte-identical, yet held only 7 distinct folder rows, with 4 listed twice, against 8 on screen; a dump at about 13 s held fewer. Inside the fixture folder, two dumps about 15 s apart were byte-identical and complete (4 rows). The phone 1 runs agree: the guard's 9-page scroll never saw RisuSafSelftest, and `pick --name Download` got hits=0 while the row was on screen.
- Alternatives rejected: keep the scroll and settle on two identical dumps (a stably missing row still gives a false miss); park PR 1b with lane A.
- Supersedes: `MC-14260` and `MC-14261` (with both addenda). Their code was built, reviewed and then dropped unshipped. The diff is kept in the session's scratch notes only.
- Related: `MC-14174`, `MC-14177`, #2446.

**What was decided (maintainer).** For #1920 D-8, the S1b measure build's `folder_pick` passes `EXTRA_INITIAL_URI` for `/sdcard/RisuSafSelftest` itself, so the picker opens inside the fixture. The runner then uses `pick --confirm folder --folder RisuSafSelftest` with no list reading. The guard gains no scroll form. Briefs must not navigate the Internal storage root by `pick --name`, because a miss there is not evidence (live-checks.md, SAF picker entry).