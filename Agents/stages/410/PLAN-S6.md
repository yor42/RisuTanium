STATUS: PLAN READY

# Plan r4: #2586 and #2908, #410 stage S6 (retention, GC, clean-up, Check and repair)

Base: claude/sync6 at 5d45c6e31, no application code changed. Source was read; no build, test or mutant was run. Every test below is **DESIGNED, NOT DEMONSTRATED**. This text stands alone and replaces every earlier version. Paths: sync/ = src/ts/drive/sync/, rs/ = src-tauri/src/sync_folder/, D = Agents/stages/410/DESIGN.md. "A" is this PC, "B" and "C" are others.

E2, E3 and the options (1) and (2) of "Three options are off" are changed by `PLAN-S7-AGES.md`, and with them S6-I14, S6-SKIP and mutant G-A23b.

## Summary

- **Rust decides every delete and move alone**, from a walk it does itself. The walk scans the bytes of each tree object, so no body the page accepts can be refused.
- **Evidence against a delete is always used, evidence for one only under conditions.** `take` removes ages after every walk, also one that ended early, and asks nobody. `give` adds ages only at the start of a Sync, once, when `may_count` answers COUNT. The walk cannot be had without the take.
- **A delete needs an earlier Sync**, at least 24 hours before, that already found the file unused for 7 days (MC-16625). After more than 8 days without a counting Sync that finding must be made again, for the sweep and for the clean-up.
- **`known`:** every present root and every tree object below it was read, and nothing absent could be a tree object. Whole packs age and go only while it holds; half files also need that nothing at all is missing (MC-16620).
- **Order in the sweep:** take, write the loss, only then unlink. After any failed record write nothing more is unlinked in that session.
- **Every sync carries `max.deleteRules`** (MC-16627). **An index damaged for 7 days stops nothing** unless something a present sync names is missing (MC-16626).
- **#2908:** a begin leaves out each pending pack whose index reads damaged; nothing is deleted.
- Two PRs: delete lifecycle with #2908, then the page half with all of Check and repair. About 8,500 lines with tests. No open product question.

## Requirements and scope

| Id | Requirement | Source |
|---|---|---|
| R1 | Keep the newest 3 of the shared history plus unmerged tips; delete other roots after a verified push | MC-12979 item 6 |
| R2 | Delete an unused pack only if an earlier Sync, at least a day before, had already found it unused for 7 days. The first Sync after a long absence deletes no pack, half file, temp or stray, whatever was found before it (old roots still go) | MC-16625, item 10 |
| R3 | The same for half files, only while nothing the present syncs need is missing; else name the gap | MC-16620, MC-16625 |
| R4 | Confirmed clean-up moves unreadable roots and indexes to `risutanium-set-aside`; undo is named as 7 days | MC-16621, MC-16624 |
| R5 | A push ignores a pack of its own unfinished push whose index reads damaged and uploads the data again | MC-16622, #2908 |
| R6 | Confirmed clean-up also lists unused packs, under the automatic rules | MC-16623, MC-16625 |
| R7 | Check and repair | D 6.1, I20 |
| R8 | Left-out data never stops cleaning | item 19, I24 |
| R9 | Low-space warning for a push | MC-12973 |
| R10 | Every stop of S6 has a way out in the app (one named exception, see the risks) | D 0.2 (P2) |
| R11 | A damaged index stops cleaning for 7 days at most, except where a present sync may need it | MC-16626 |
| R12 | Every sync carries a delete-rules number; while a higher one is present nothing ages and nothing goes | MC-16627 |
| R13 | A local, size-limited list of deletes and moves | MC-16628 |

**In:** the above, the native commands, wrappers, fake, vectors, page flows, sandbox entries.
**Out:** screens, copy, locales and the app's caller (S7); repack; slot files (MC-14742 to MC-14747 prune them); reading a stray to recover data; `.bin`, `.rtb`, store2.

## Refuted and changed premises

| Premise | Status | Consequence here |
|---|---|---|
| R may come from the page (D 4.3) | Not good enough for a delete | Rust walks (Part 2) |
| `.rti` cache in `sync-cache/` | Refuted: in memory, per process, served while both sizes match (rs/view.rs:355-372) | A delete, a move and #2908 read indexes fresh |
| A damaged root always ages | Refuted when only the page rejects the body (sync/syncView.ts, `classify`) | Rust checks the whole body (Part 1) |
| Shape first, then `max` is harmless | Refuted: a later build's healthy root can be called damaged (sync/snapshotRoot.ts:205-260) | `max` is read first on both sides |
| An index that stays short is "damaged" in the end | Refuted: `Pair::Short`, never in `seen` | It is a half file and ages as one |
| Half pairs, others' temps and strays are in the view | Refuted (rs/view.rs:360-377) | `ViewData` keeps them; the page's reply does not change |
| Slot cap 8, extras in the clean-up | Refuted (`MAX_SLOTS` 256, automatic prune) | Dropped |
| `session.pending_packs` protects pending packs | Only for a push (rs/session.rs) | GC uses its own pin set |
| "GC over the kept roots, delete set left out even if an unlink failed" (D 6, M83) | Replaced | R is taken over the roots still present. A root that could not be deleted can still be pulled |
| One gate for whole packs and half files | Refuted: a missing asset would then stop everything | `known` for both, "nothing missing" for half files only |
| Two sightings are enough | Subsumed by MC-16625 | The first sighting, the 7-day finding and the delete are three different Syncs |
| "An earlier Sync found it" is enough after an absence | Refuted: the finding can be older than the absence, and the deleting Sync is then the first one after it | `lastCount` and `ABSENCE_MS` (Part 3) |
| One answer per Sync may decide both what a view adds to an age and what it takes away | Refuted: a view that may not count (wrong clock, lagging folder, unfinished walk, clean-up) still proves that a pack is used. If it takes nothing, a pack goes days after its last user, not 7 days and 24 hours | `take` and `give` are separate, and `take` asks nobody (Part 3) |
| Ages of damaged files can live in `seen` | Refuted: every view and every failed verify of a session writes `seen` anew from the run's own copy (rs/session.rs `persist_view_state`, rs/view.rs `adopt`), so an age taken away in `recover` would come back with the next view. The page's label "still arriving" also reads it | All ages live in `gc`; `seen` keeps its shape and serves the label only |
| A Sync closes with its record written | Refuted: `declined` and every stop that only the page can see close with `discard` (sync/syncRun.ts, `discardOnClose`) | A loss of an age is written at once (Part 3) |
| A record write that failed is tried again at the close | Refuted: `flush_base` clears `base_dirty` before it writes (rs/session.rs) | It clears the flag only after a write that succeeded (Part 3) |
| An object read that fails still hands back what was read before | Refuted for `read_objects`: one failing read drops the answers of its whole batch (rs/view.rs `read_objects_within`) | The walk reads and scans object by object (Part 2) |
| Every half pair means "arriving" | Refuted for a lone `.rtp` | A push that fails between the two files leaves a lone `.rtp` that no pending names (rs/pack.rs `finish`, rs/push.rs `finish_open`). With a full disk every retry adds one and would keep the gate shut |
| `freeSpace` works | Never supplied outside one test | Part 8 |
| Landed runs clean (D 5.1.2 step 10) | The page reloads inside `pullCommitRun` | The next publishing Sync sweeps |

## Mechanism

Constants, one place (`gc.rs`): `GRACE_MS` = 7 days, `SETTLE_MS` = 24 hours, `ABSENCE_MS` = 8 days, `DELETE_RULES` = 1. "A day" is 24 elapsed hours on this PC's clock, not a calendar day. A vector pins the page's label constants (sync/syncCases.ts `ARRIVING_MS`) to `GRACE_MS`.

### Part 1: the view and the root body (rs/view.rs, pack.rs, push.rs; sync/snapshotRoot.ts)
1. `ViewData` gains `halves: [{pack, rtp, rti}]`, `temps`, `strays`, `blocked` dirs, `vanished`, `rejected: [snapId]`.
2. A half pair is a lone `.rtp`, a lone `.rti`, a pair whose sizes disagree, or a short index. A lone `.rti` is still not read.
3. `Pair::Vanished` is split from `Pair::Absent`: listed, then gone at the read. `verify_run` treats both alike. A vanished root is counted too. Both are silent today.
4. **`check_root_body(plain) -> Ok | Newer | Rejected`** holds every rule of the page's `classifyRoot`. Order on **both** sides: JSON, `rts`, then `max` where it can be read, then the shape. So a later build that raised any member of `max` is "newer", never "damaged". `ViewData::newer` and `stop_newer` use it, so every Rust command, the existing ones included, stops on `max` as the page does. The known values (frame format, codec, unit types, side version) are Rust constants pinned by vector `s6.max`.
5. A `Rejected` root keeps `RootState::Ok`, so the page's reply keeps its shape. It counts as damaged for the label (`seen`), the ages, the gates and the clean-up. It is **not** transit damage: the envelope authenticated. The clean-up item says `why:'body'`, and the page no longer labels it "still arriving" (one condition in `unreadableOf`).
6. `ViewData::newest()`: the present ok root with the highest `createdAt`, with its device, for the clock guard and its message.

### Part 2: the walk (new rs/gc/mark.rs, private to rs/gc.rs)
`mark(view, bad, roots) -> Mark { live, unknown, newer, gaps: snapId -> count, end }`

`end` is `whole`, `io`, `vanished` or `reload`. `known` means `end` is `whole` and `unknown` is false.

**The walk hands back what it found, however it ended.** It is one loop over a queue that starts with the oids of every root body; these are in memory, so no read stands before them. It opens one object, scans it into `Mark`, then goes on. A read error (`io`), a listed file that is gone (`vanished`) or a page reload ends the loop and sets `end`; `live`, `unknown` and `gaps` stay as they are. This is sound, because `live` only grows and `unknown` only turns from false to true while the walk reads. The loop may group reads with `plan_ranges`, but must not call `read_objects`: that one returns nothing when a single read of its batch fails. `run_read_objects` already keeps what it found before a stop, in its `bad` set.

**Scan, not parse.** Every kind 2 and kind 6 body is written by one encoder, `encodeCanonicalJson`: no whitespace, strings exactly as `JSON.stringify` gives them. An id is 52 characters of `0-9a-v`, which are never escaped. Over the plaintext bytes (after the 16-byte frame header for kind 2), with `ID` = 52 such characters that `Id32::parse` accepts:

| Kind | Token | Result |
|---|---|---|
| 2 | `"ID"` anywhere, keys included | `live` |
| 2 | `["ID",<digits>,<digits>` then `,` or `]` | also a **reference** |
| 6 | `"ID"` anywhere | `live` |
| 6 | `,"ID",<digits>]` | also a **bucket item** |
| 7 | - | names no object, not read |

- **It cannot refuse.** There is no string decoder, no number range and no depth limit. A lone surrogate is six plain bytes to it. The object was authenticated under its content id, so its JSON need not be proved again. Only the frame header is checked (magic, `fmt` 1, codec 0, reserved 0).
- **Text cannot hide a reference.** A real reference always appears in exactly this spelling, whatever stands before it.
- **Text cannot imitate one. An array in an unknown field of a workspace or of a workspace file can.** A quote inside a text is always written `\"`. `["` therefore only occurs as the start of an array. A name, path, tag or storage key that is an id gives `live` only, which keeps more. Arrays of text in parent bodies (`tags`, `characters`, `handles`, workspace deny lists) hold no numbers. A bucket key that looks like an id follows `[`, not `,`. The open places in a parent body are the unknown fields of a workspace and of its files, which are copied as they stand (store2 `codec/split.ts` `normalizeWorkspaces`). A value there that starts with a canonical id followed by two numbers counts as a reference. It never makes `live` miss anything; it can only stop deletes (risks).
- **Checked (S6-N1.md):** over full trees of both module layouts, in TypeScript, `live` contained every child the page's walk finds, and `reference` equalled the page's children except in the workspace case above. The Rust scan needs its own vectors (S6-MARK).

**Descend** by the kind in the authenticated index entry: 2 and 6 are read, 1, 3, 4, 5 and 7 are not. The root's positions `manifest.oid`, `assets[]`, `inlays[]`, `omitted.list` and `side{}` are fixed by format v1.

**Something newer that only the walk can see** (a later frame header or codec, or an index entry of another kind) sets `unknown` and `newer`, and the walk goes on. `unknown` takes the ages of whole packs; `newer` stops the sweep and the clean-up as `newer`; `recover` goes on. A build that follows S6-I13 raises `max` as well, so this needs a faulty writer.

**`unknown` is set** when a present root is damaged or rejected, an own directory is blocked, a tree object fails at every location, or an oid without a good location stands anywhere **except** at a bucket item or in the root's `side` map.

**Why that exception, and only that one.** Rust learns an object's kind from its index entry, so an absent object has no kind. Only its place can say that it holds no references. A bucket item is an asset or inlay (raw bytes, kinds 3 and 4) and a `side` entry is a list of records (kind 5): neither encoder writes an oid into the body (sync/buckets.ts, inlayPlain.ts, syncSides.ts). For the other places today's encoders would allow more: only a manifest names parents (sync/syncView.ts `MANIFEST_PARENT_PATHS`), so an absent child of a shard is a leaf now. That is **not** used. A later build can give an existing unit type a reference row without a new unit type and without a new `rts`; an older build would then call an unread parent a leaf and delete what is below it.

**`gaps`** counts, per root, every named oid without a good location, bucket items and sides included. A root is **complete** when the walk is `known` and the root has no gap.

| Who asks | Needs |
|---|---|
| Age of a whole pack | `known` over all present roots |
| Delete of a whole pack | `known` over all present roots |
| Retention trusting another PC's superseder W | W complete |
| Age of a half file, temp or stray | nothing |
| Delete of a half file, temp or stray | all present roots complete |

Rust walks by shape and not with the page's list, because the page's walk cannot show a missed child, and a port of `WALK_TABLE` is a second table whose drift deletes data.

### Part 3: evidence and ages (new rs/gc.rs; the walk is its private child module rs/gc/mark.rs)

**An age is a claim:** this PC has seen the file unused since `firstSeen`, and found it so for 7 days at `ripeAt`. Two kinds of evidence touch it:

| Evidence | Example | Still true when the view is unfinished, late, lagging or timed by a wrong clock? | So |
|---|---|---|---|
| **against** a delete | a root names the pack; a tree cannot be read; the file is pinned, changed or gone | yes, reading more can only add to it | **TAKE**: always, without asking |
| **for** a delete | no present root names the pack | no, it needs a finished walk over a current folder at a time this PC trusts | **GIVE**: only when `may_count` allows it |

**Taking can never cause a delete:** everything that permits one (`due`, the clean-up list, the rows `damaged-index` and `arriving`) reads an entry that has a `ripeAt`. A wrong take costs that entry 7 days and 24 hours. A take that was left out deletes data. Therefore **`take` never reads `may_count`, `gap` or `lastCount`**, and no list of cases decides whether it runs.

**Pure functions over plain values.** No view, sink, session or record type goes in, so that S6-AGE-SEQ can drive the shipped code.

| Function | Input | Answer |
|---|---|---|
| `take(ages, facts, now)` | the entries with `lastCount` | whether it removed anything |
| `may_count(facts, lastCount, now)` | | DROP, SKIP(reason) or COUNT{`known`, `gap`} |
| `give(ages, facts, answer, now)` | | the due keys |
| `is_due(entry, sizes, now)` | one entry | for the clean-up list |
| `step(ages, due, facts, now, write)` | `write` is an argument that answers whether it succeeded | `take`; what went leaves `due`; `write` if anything went; a failed write empties `due`; then `may_count`'s answer **and whether the write failed** |

`facts`: whether a present root, a `Rejected` one included, carries a higher or malformed delete-rules number; per candidate key its sizes, from the listing and the pins alone; the time of the newest present root; whether this PC's last sync is named; whether the view met a vanished file; from the walk `end`, `unknown` and the packs with an oid in `live`.

#### TAKE

| Rule | An entry goes when | Needs |
|---|---|---|
| **T1** | a present root, a `Rejected` one included, has a higher or malformed `deleteRules`. The whole `gc` map goes, `lastCount` included | the root bodies, no walk |
| **T2** | its key is not **the same candidate** in this view: the file is gone, pinned, whole again or no longer damaged, it became something else (such as a complete pack whose index is now damaged), its sizes differ, or a time in the entry is later than `now` | the listing, no walk |
| **T3** | it is the entry of a whole pack, and the walk showed one of its oids in `live`, or showed `unknown` | what the walk read, also when it ended early |

- **Why T1 empties the map:** that root may need a pack through a reference this build cannot see, so every age is worthless, those found before included. The 7 days start when the last such root has left.
- **Why `unknown` takes all whole packs:** what hangs below an unread tree cannot be named. If the ages stood, that root could leave before the next Sync and the packs it needed would be due at once.
- T2 compares times with `now` only to find an entry that cannot be true. It does not ask whether the clock is right.
- `take` never moves `lastCount` (T1 removes it).

#### GIVE

**`may_count`** decides about giving, `due`, the gate rows and the clean-up list, and nothing about taking.

| Answer | When | Effect |
|---|---|---|
| **DROP** | T1's condition. Judged first; it needs no walk | nothing is given, `due` is empty |
| **SKIP** (reason) | in this order: `io` (the walk's `end` is `io` or `reload`), `vanished` (in the view or in the walk), `clock` (`now` is before the newest present root), `no-head` | nothing is given, `lastCount` stays, `due` is empty |
| **COUNT** {`known`, `gap`} | otherwise | the rules below |

`gap` is true when `lastCount` is missing, later than `now`, or more than `ABSENCE_MS` before it.

**`give`** runs only in `recover`, once per session, only under COUNT, after `take`:
1. A candidate without an entry gets `{firstSeen: now}`, a whole pack only while `known`.
2. `ripeAt` missing and `now - firstSeen >= GRACE_MS`: `ripeAt = now`. The entry is **ripe**: a Sync found it unused for 7 days.
3. `gap` and `ripeAt` was there: `ripeAt = now`. `firstSeen` stays. The finding is made again by this Sync.
4. It is **due** when `ripeAt` was there **before** this call, `gap` is false and `now - ripeAt >= SETTLE_MS`.

Then `lastCount = now`. Nothing else creates an entry, sets `ripeAt` or moves `lastCount`.

- **`no-head`:** no base is recorded, or its root is neither present and ok nor named in the `lineage` or `supersedes` of a present ok root. The folder then lags behind this PC's own last Sync, for example while the sync app downloads it anew. The page draws the same line: `above` and `chose` in `relationOf` (sync/syncCases.ts). **A base root that others have pruned is not enough for a SKIP:** with four PCs that sync in turn, each finds its own last root gone at every Sync, and no PC would ever count.
- **A newer format, a higher other member of `max`, or a second marker** never reaches these functions (exception E1).

#### Views of a session

**The walk is reachable only through one function of `gc.rs`, `look_and_take`** (`mark` is private to it). It judges E1, builds `facts`, runs the walk (also when T1 already holds, because Check needs `live`) and `step`, and answers `Mark` with `may_count`'s answer. `retention.rs`, `clean.rs` and `check.rs` get what they need from that answer. A new caller therefore cannot forget to take.

| View | Walk | Takes | Gives | Writes |
|---|---|---|---|---|
| First look of a Sync, in `recover`: directly after its `newer` check and **before** its own cleanups, whose listing can fail and end the call | yes | yes | yes | a loss at once; what was given with the next record write or the close |
| First look that never reaches `recover`: something newer or a second marker; an unusable record; a read error while listing or opening indexes and roots | no | no: E1; there are no ages; E3 | no | - |
| Later views of the page: second looks, `push_verify`, the pull, S, Check's views after its begin, and the development sandbox's `roots`, `pull` and `recover`, which never call the native `recover` | no | no: E2 | no | `seen` and `bad`, as today |
| Sweep, view 1 | yes | yes, before the first unlink | no | a loss at once, before the first unlink |
| Sweep, view 2 | yes | yes, before the object deletes | no | a loss at once, before the object deletes |
| Clean list | yes | yes | no | a loss at once, nothing else |
| Clean apply | yes | yes, before the first move or delete | no | a loss at once, before the first move or delete |
| `check_begin` | yes | yes | no | a loss at once |
| Any view with something newer or a second marker | no | no: E1 | no | nothing, the close included |

**Exceptions, and only these.** In each of them a file can go although a view of this PC held evidence against it:
- **E1** A call stopped by a newer format or a second marker. Nothing may be written (I12), so nothing is taken. S6-I13 binds the later build; otherwise the absence rule covers it.
- **E2** A later view without a walk. A root seen only there takes nothing; the next Sync's `recover` reads it, if it is still there. A run that publishes is covered by the sweep's own views.
- **E3** A root listed, but the view or the walk ended before it read what names the pack.
- **E4** A record that could not be written, and then, before a later write succeeds: a `discard` close or an E1 stop, a page reload, the end of the process, or a close whose write fails too.

For evidence from a root (T1, T3), E2 to E4 need, besides, that the root leaves the folder before this PC's next finished walk. For T2 under E4 no root is needed: the file must be the same candidate with exactly its old sizes again (model row R7). In every run that publishes, that order is safe on this PC's own side: it cannot remove a root itself without view 1 having taken first.

#### The entries

Every age is an entry of `gc`: `{firstSeen, ripeAt?, sizes}`.

| Key in `gc` | Candidate |
|---|---|
| `pack:<id>` | complete pair, not pinned; whether it is used is T3's and rule 1's question. Or a half pair, not pinned |
| `tmp:<tag>-<rand>` | another device's temp |
| `stray:<32 hex of SHA-256(dir/name)>` | a stray file |
| `rts:<snapId>` | a damaged or rejected root |
| `rti:<packId>` | a damaged index |

Rule 1 gives no entry to a complete pair with an oid in `live`.

`seen` keeps its S5 shape, `{firstSeen, sightings}`, and serves the page's label only. One rule is new: a `firstSeen` later than `now` starts anew, with one sighting.

**The time of the last counting Sync** is `gc.lastCount`, a number, one per record. Every other key holds a colon and an object as its value; `lastCount` has neither, so it cannot collide with one. An S5 build decodes `gc` as a free map, never reads it and writes it back as it was (rs/base.rs `BaseFile`); a new member beside `gc` would make the record damaged there (`deny_unknown_fields`). Its Syncs do not move `lastCount`, which only delays.

**Why 8 days.** It must lie below the two weeks of MC-16625's example. It must lie above 7, or a person who syncs once a week would start again every time: weekly Syncs on day 0, 7 and 14 see the pack, find it and free it. The eighth day is slack for a Sync that comes some hours late.

**A PC that syncs more rarely than that** still has a way out: one Sync, then, at least 24 hours and at most 8 days later, a publishing Sync or the clean-up. The clean-up says so: with `gap` its list is empty with `stop:'absence'` (sync first, then come back a day later).

**`due` is fixed at the start.** `recover` puts the due keys in the session. The sweep may only use that set, so a session that stays open for 30 hours cannot serve as its own earlier Sync, and a pack that this Sync's own retention sets free is never in it. The clean-up reads `ripeAt` and `lastCount` from the record, which only a Sync can have written.

**Clock.** Set back below the newest sync: SKIP, so nothing is given with a false early date; entries with a time later than that wrong `now` go (T2). Set forward and corrected: entries lie in the future and go, `lastCount` in the future is a gap. Both delay. Set forward and left wrong: no local rule can tell this from an absence. The 7 days shrink; the Sync after the jump and another one 24 hours of that clock later remain (risks).

**Pins:** the packs of the pending record of either kind, every pack with a `heldSides` target, every pack this session published.

**Durability: losses at once, gains later.** When `take` removed anything, `step` writes the record before the call goes on. Without that, a crash or a `discard` close would bring back an age whose reason to go may have left the folder by the next Sync. The mark "dirty" comes from the take itself, never from comparing the map before and after: a new entry of the same day can look like the old one. What `give` added goes into the in-memory record through `edit_base` and is written with the next record write or at the close; a lost gain only delays. A standing cause costs one extra write, not one per Sync, because the second time there is nothing left to take.

**When a record write fails:**
1. The record stays dirty: `flush_base` clears `base_dirty` only after a write that succeeded. So every later record write of the session and the close carry the loss.
2. `due` is empty for that session, also after `give`: when `step` answers that the write failed, `recover` drops the keys `give` answers. The Sync itself goes on. "On disk" means what `durable` answers; a failed directory flush counts as success (rs/base.rs), so a power loss at that moment is outside the guarantee.
3. **Nothing more is unlinked or moved in the sync folder by the sweep or the clean-up in that session, roots included,** and both answer `io`. `BaseStore::write` is the one writer of the record; it remembers any failure for the life of its session, so no caller has to pass it on, and a later success does not clear it. Without this rule retention could delete the last root that named a pack whose loss is not on disk.

**The record cap.** When the encoded record is above `BASE_READ_CAP`, `BaseStore::write` writes it with an empty `gc` instead. All ages and `lastCount` are then gone together, so nothing is due, and the 7 days start again. There is no cap on the number of entries. `runSeq` stays 0.

### Part 4: the sweep (rs/gc.rs, new rs/retention.rs; command `sync_folder_sweep`)
**Precondition:** the session holds `published = Some(snap)`, set by a successful `push_advance`, cleared by every begin and by a failed verify, and the record's base is that `snap`. Else `{stop:'not-verified'}`, nothing read.

**Order of each step:** new view, `look_and_take` (the loss is on disk), then the stops, then the first unlink. If any record write of this session failed, neither step unlinks anything and both stops are `io`.

**Step 1, retention** (pure planner over view 1). Stops: `newer`, `set-up-twice`, `delete-rules`, `io`, `blocked`, `vanished`, `damaged-root`, and `no-head` when the root this run published is not present and ok. Retention has no `clock` stop: it needs no age, and it is what lets a root with a wrong time leave. The planner's rules:
- keep: the head; the 2 newest **present** ancestors in its lineage; every tip; every root the record's `pending` or its choice names (`snapId`, target, `kept`);
- delete an ok root not kept that is (a) in the head's lineage, or (b) named in `supersedes` of a present root W that no present root supersedes, where W is the head or W is complete;
- one `delete_if_size` each. A failure is counted and the next one goes on.

**Step 2, objects**, only when `due` is not empty: view 2 after the unlinks, `look_and_take`, then the gate, then the deletes. Every index that (b) or this step relies on is read into a **private empty cache**.

**The gate** (first failing row wins; every row is judged from this call's view). `delete-rules`, `clock`, `io`, `vanished`, `no-head` and `incomplete` are the answers of `may_count`; a `gap` stops too, as `absence`:

| Stop | Condition | Way out (P2) |
|---|---|---|
| `newer` | `rts`, any member of `max`, an index or an envelope above this build, or `Mark.newer` | update the app |
| `set-up-twice` | a copy of the marker | as today (G-b) |
| `delete-rules` | a present root with a higher or unreadable number (Part 9) | update the app |
| `clock` | this PC's time is before the newest sync. The reply names that sync's device and time | if this PC's clock is wrong, set it. If the other one's was: wait until that time has passed, or push two or three more times (that root then leaves the newest 3), or Keep mine over it if it is a tip |
| `io` | a read error, or a record write of this session that failed | next Sync |
| `blocked` | an own directory name is not a directory | remove that file; the result names it |
| `vanished` | a listed file was gone at the read | next Sync |
| `no-head` | as in Part 3 | the next Sync asks (MC-16033, item 16) |
| `damaged-root` | envelope or body | it arrives; else clean-up moves it aside |
| `damaged-index` | a damaged index that is not ripe, **or any damaged index while `gaps` is not empty** (MC-16626) | it arrives; after 7 days only the second case is left, and clean-up moves the index aside |
| `arriving` | a short index, a lone `.rti`, a pair whose sizes disagree or another device's temp, neither ripe nor pinned | it completes or becomes ripe |
| `incomplete` | `known` is false | the writer's next Sync; Check and repair; two more pushes (the root leaves the newest 3); item 18 or 9 Keep mine over that tip. For the workspace case of Part 2 none of these helps (risks) |

With the gate open, every key in `due` that is still a candidate with unchanged sizes goes. If `gaps` is not empty, only whole packs go: half files and temps stay and the gap is named. `.rti` first, then `.rtp`; when the `.rti` cannot be deleted, the `.rtp` stays. Strays never go here.

**Why a missing asset does not stop whole packs:** a candidate has no oid in `live`, and with `known` true `live` holds every named oid. So it cannot be the spare copy of the missing one.

**Reply:** `{stop, retention:{stop, deleted, failed}, packs, halves, temps: {deleted, failed}, freedBytes, deadBytes, waiting:{count, bytes}, by?:{snapId, device, createdAt}, gaps:[{snapId, device, createdAt, count}], logged}`. `by` names the sync behind `clock` or `delete-rules`. Rust reads device and time from the root body, so the page maps nothing. `deadBytes` is the total that `recover` measured.

**Attach point (sync/syncRun.ts):** one call between `rows()` and `withWriteBack`, for a `done` result whose action is not `pulled`. Any `SyncNativeError` becomes `did.sweep = {stop:'io'}`; the result stays `done`. `finishPush` is not used: it would miss adoption and S. A run that stops, asks or was declined does not sweep.

### Part 5: #2908 (rs/view.rs, base.rs, push.rs)
**Order in a session:** first view (item 1), `recover` with its take and the loss write, then the begin (item 2). The loss write carries `pending` as it stood, so a crash between the two leaves the same begin to do again. If that loss write failed, the begin's own write carries the loss, because it starts from the session's copy of the record. If the begin's write fails too, the push stops with `io` and no sweep can run.
1. **Fresh for own packs.** The first view of a session drops from the in-memory cache every pack that the record's `pending.packs` names, **push or pull**, before it classifies. The same view drives the dedupe.
2. **Drop at the begin.** `begin_push` carries the prior packs without those in the current view's `damaged_indexes`, in the one durable write that makes the new pending: a plain push, a recorded choice, an `over`, and a push that replaces a pull (a pull inherits a push's packs, rs/base.rs `begin_pull_over`).
3. **Resume of a present root:** no change. Its verify fails once and records the root in `verifyFailed`; the same run reads again and begins a push that drops the pack. With a recorded Keep mine it is `publishChoice` with a fresh id.
4. **Short index:** carried on; verify ignores it and its objects are uploaded again. **Unreadable now:** the view answers `io`, as today.
5. **What the dropped pack loses:** its place in the dedupe (it had no location) and its GC pin. The damaged index stays in the folder with its `rti:` entry. It stops the object gate until it is ripe (MC-16626), and is then listed for the clean-up.

The begin does not classify by itself. If it dropped a pack that the run's view calls complete, the dedupe would have counted its objects as present, verify would no longer look at the pack, and the closure check would pass from memory. Damage that appears between the first view and the begin fails this run's verify, as today; the next Sync heals it.

### Part 6: clean-up (new rs/clean.rs, sync/syncClean.ts)
`sync_folder_clean_list(token)` and `sync_folder_clean_apply(token, items)`. Both take a new view with a private empty cache, pass it through `look_and_take`, give nothing, and do not `adopt` it into the run (so `seen` and `bad` stay). The only change they can make to the record is that ages go. **Due** means `is_due`: `ripeAt` at least `SETTLE_MS` ago, `sizes` unchanged, still a candidate in this view.

| Kind | Listed when | Action |
|---|---|---|
| `root` | damaged or rejected (`why`: `bytes`, `body`); due; not this PC's base, pending `snapId`, pull target, or a choice's `kept` or `snapId` | move aside |
| `index` | damaged; due; not in `pending.packs` | move aside |
| `pack` | unused complete pair, due, gate open | delete |
| `half`, `temp`, `stray` | due, gate open, no gap | delete |

- **Which stops hold for all:** `newer` (`Mark.newer` included), `set-up-twice`, a record that is not usable (`stop:'record'`), a record write of this session that failed (`io`), and every answer of `may_count` other than COUNT without `gap`: `delete-rules`, `io`, `vanished`, `clock`, `no-head`, `absence`. The list is then empty and names the reason; `clock` and `delete-rules` name the sync too. The other rows of the gate close only the deletes, so a damaged file can still be moved.
- **Gate without a publish:** the table of Part 4 with **every** present root, also one the next publish would delete.
- **Strays** follow the half-file rule: if nothing named is missing, a copy cannot be the only copy of anything a sync needs. Three more limits. Only regular files in `packs/`, a shard, `snapshots/` or `tmp/`, never `keys/` (a copy could be the only good password file), a directory, a link or a marker copy. In `snapshots/`, a name that holds the id of a root (any case) which is not present and ok, and which no ok root names, is not offered but reported in `held`.
- **Reply:** `{stop, by?, items:[{kind, name, size, bytes, firstSeen, why?}], held:[{name, size}], waiting, gaps}`. When one of these stops empties the list, `waiting` is null: nothing is offered as waiting before a Sync has looked.
- **Apply.** The page sends back the items it showed. Rust computes the list anew and acts on an item only if kind, name and size are in the new list exactly once; else `skipped`. Directly before a move, that one file is read again and must still be damaged at the same size. Order: moves, strays, halves and temps, packs. A root or index that arrives during the open dialog is in the new view, so `newer` and the rest are judged again.

**Move aside (new sink operation `set_aside(name, size)`, roots and indexes only).**
- Target `<folder>/risutanium-set-aside/<file name>`. `classify` drops every unknown top-level name, and the name does not begin with `risutanium-sync`, so no build takes it for a marker copy (rs/sink.rs:20, 373-393), S5 builds included. Other PCs ignore it and their sync app sends it like any folder.
- The folder is made if missing; a file or link at that name is `blocked-dir`.
- The move is the sink's no-replace path (`publish_strong`). An existing target takes the next of `<name>.2` to `<name>.9`, then fails. It counts only if the old name is gone afterwards. Another size is `skipped`.
- **Undo: 7 days** (MC-16624). Move a `.rts` back into `snapshots/`, a `.rti` into `packs/<first two characters>/`. No pack that only the moved root named can be deleted sooner: its age starts at the first Sync after the move, and at least 7 days and 24 hours lie between that and a delete. For a moved index the limit concerns its own `.rtp`, which is then a half file with a new age.

**Pending work:** both commands run while a question, an unfinished pull or a recorded choice stands. `syncClean.ts` is a thin flow: `restart` in a page with a landed pull, `withBusy('sync')`, the session, one command. No flush, no page view.

### Part 7: Check and repair (new rs/check.rs, sync/syncCheck.ts; PR 2)
1. **Entry stops, in this order:** a page with a landed pull answers `restart` before it waits for the busy entry; then `withBusy('sync')`. `sync_folder_check_begin` takes a new view with a cleared cache and stops on `newer` (all of `max`) and `set-up-twice`; the page then discards on close, as `syncRun` does. Then `look_and_take`: Check takes ages like every other walk and gives none.
2. `check_begin` keeps in the session every entry of every complete pack whose oid is in `live`, every entry whose place is already in `bad`, live or not, and all entries of a wholly bad pack. It answers `{objects, bytes, incomplete}`. A walk that ended early answers `io`; what it took stays taken.
3. `sync_folder_check_step(token)` checks entries until 64 MiB are done, at least one, through `verified_head` (one chunk in memory). Every **location** is checked. A location that cannot be read now is `unchecked`, and the rest of that pack is skipped; if the folder cannot be listed either, `io`. At the end of a pack without `unchecked`, only the entries checked in this run are replaced in its part of `bad`: one that failed is in it, one that read well is cleared. A place that was not checked keeps what it had. For a wholly bad pack every entry was checked, so its part becomes the single places that failed.
4. The last step answers the oids with no good location, `damaged` and `missing`, from the session's own list, which has no cap. An oid with an `unchecked` location is in neither.
5. **Repair (page).** The build runs first, then a new `readView`: newer and marker copies are judged again directly before `repair_begin`. `repairOwnTip` is split; its second half, `repairObjects(run, build, oids)`, serves both callers and seals whatever this PC holds, for the roots of every device.
6. **Proof.** A new `view`, then `leaf_head` over the repaired oids. Only an `ok` counts as repaired (I20).
7. **Report:** `{checked, total, cancelled, repaired, elsewhere:[{snapId, device, createdAt, count}], unchecked, incomplete}`.

- **Progress** is bytes per step. **Cancel** is asked between steps and starts no repair. Low space asks as for a push.
- **`bad` never forgets.** At more than 2,048 single places in total, every pack with an entry becomes **wholly bad** (`"<packId>": ["*"]`), and counting starts again. `good_location` is false for all of it, so `need` uploads its objects again and they count as gaps. Reads still try it last. The size is at most about 113 KB plus 36 bytes per listed pack (INFERRED), below the 512 KiB reserve up to about 10,000 packs. The rule sits in `BadSet::add`, so reads of a pull are bounded too.
- **Allowed while something is pending:** it adds packs and `bad` entries and changes no root and no pending. It runs no retention, GC or clean-up.

### Part 8: low space
`sync_folder_pull_free` gains `folder` (`sink.free_bytes()`). `publishBuild` reads it from there, and the never-supplied `PushDeps.freeSpace` goes. Threshold and Continue / Cancel stay. A cloud quota is not visible to the disk call; such a push fails `io` as today.

### Part 9: the delete-rules number (MC-16627)
- **Where:** `max.deleteRules`, a number, in every root this build writes. `buildMax` sets it to `DELETE_RULES` (1). `rts` stays 1. Neither the state nor any oid covers `max`, so nothing uploads again.
- **`classifyRoot` does not judge it**, in no build. The Rust gates read it; the reply's `delete-rules` tells the page.

| Member in a root | `classifyRoot`, `check_root_body` | Sync | Deletes and moves of this build |
|---|---|---|---|
| missing (S5 builds) | ok | runs | allowed, read as 1 |
| lower or equal | ok | runs | allowed |
| higher | ok | runs | stop `delete-rules`, and every age goes (T1) |
| malformed | ok | runs | the same: some build this one does not know wrote it |

- It is read also from a `Rejected` root, and before `damaged-root`. So an older build never offers to move aside a root whose writer raised the number.
- **An S5 build** accepts the member: `classifyRoot` checks only the four members it knows (sync/snapshotRoot.ts:226-229) and `parse_root_body` reads none of `max`. It never deletes.
- **S (superseding root)** copies the pulled root's `max` (sync/syncSupersede.ts `publishSuperseding`). It now writes `max` with the number raised to `DELETE_RULES` when it is missing or lower, and otherwise **unchanged**, because S carries the other build's tree.
- **It keeps working while the older PC goes on publishing.** The older build stops retention too, so it never prunes the root with the higher number. Only a build that knows the higher number does, and that one has just published such a root itself.
- **When to raise it** (invariant S6-I11).

### Part 10: the local list (MC-16628)
`sync-base-<folderId>-removed.log` in the app's own data directory, beside the record. The page is already denied `sync-base-*` (src-tauri/capabilities/desktop.json), and no code that reads that prefix matches the name. One JSON line per file, appended after each delete or move: `{at, by:'sweep'|'clean', act:'delete'|'move', kind, name, size}`. `name` is the file name without a path. For a stray it is null, because a user may have named that file. At 1 MiB the file becomes `.log.1`, replacing the last one, so at most 2 MiB. A write that fails is skipped, the rest of the call writes no more lines, and the reply says `logged:false`. It never fails, delays or reorders a delete. S7 decides how a report reaches the user.

### Part 11: sandbox
`devSyncSandbox.ts` gains `cleanList(password)`, `cleanApply(password, items)`, `check(password, onProgress?)`; `sync` shows `did.sweep`. No knob for the times exists in any build: with no Sync running, a script beside the PC row moves `firstSeen`, `ripeAt` and `lastCount` in the synthetic profile's record back. S4b-DEVENTRY keeps guarding the import.

## Safety table

"Other PC" is any PC that shares the folder, an S5 build included. "Not visible" means that this PC cannot know the need.

### Preconditions of every delete and move
| What | Preconditions | Who checks | Never touched |
|---|---|---|---|
| Root (retention) | own push verified and advanced in this session; what view 1 took is on disk; no failed record write in this session; no retention stop; planner rule (a) or (b); size unchanged | Rust; the page only calls, for `done` and not `pulled` | head, 2 newest ancestors, tips, roots the record names |
| Unused pack, automatic | the session flag; no failed record write in this session; gate open; in `due`; still unused in a fresh view; sizes unchanged | Rust | pinned packs, any pack with an oid in `live` |
| Half pair, others' temp, automatic | the same, and no gap | Rust | pinned packs, own temps (own rule) |
| Pack, half, temp, stray (clean-up) | as above; instead of the flag: `may_count` answers COUNT without `gap` (last counting Sync at most 8 days ago, this PC's last sync known to the folder), all present roots count, `ripeAt` from an earlier Sync; confirmed with name and size | Rust; the page returns a subset | the same; `keys/`, marker copies, held strays |
| Damaged root or index (move) | due under the same answer; confirmed; read again directly before, still damaged at that size | Rust | base, pending, choice roots; own pending packs; newer files |
| Begin drops a pack (#2908) | index damaged in the session's fresh view | Rust | no file is touched |

### Which need is protected how
| Need | Visible here? | Protection | If it is lost anyway: detection, repair |
|---|---|---|---|
| Objects of any present root | yes | `live`; nothing ages or goes while `known` is false; every walk that shows a pack in use takes its age, whatever the clock or the state of the folder | exceptions E2 to E4: own-tip check of the writer |
| Objects below a root or tree object this PC cannot read, or that is late | yes, as `unknown` | no age, also not one from before; the loss is written at once; the 7 days start afterwards | a moved root is moved back; objects gone by then: the writer's own-tip check |
| A file this PC cannot read **now** | yes, `io` | the sweep or clean-up stops | - |
| This PC's pending packs, held stores, pull target, base, choice | yes, in the record | pins and exclusions | - |
| Another PC's push whose root has not arrived | **not visible** | 7 days, 24 hours and a third Sync; `arriving` while its files are half there | that PC's next Sync finds the objects missing and uploads what it still holds (item 10). A third PC that pulls meanwhile stops with "not complete" and that PC's name |
| The same, after **this** PC was away for more than 8 days | **not visible** | the first counting Sync deletes no pack, half file, temp or stray and the clean-up offers nothing, whatever was found before the absence; it makes the finding anew, and a delete is at least 24 hours later (MC-16625) | the same. Open if the sync app is still behind at that second Sync, as the ruling says |
| The same, after an absence of at most 8 days | **not visible** | 7 days, 24 hours and a third Sync, as without an absence | the same. A finding from before the absence stands, so the first Sync after it can delete (risks) |
| The same, while the folder is downloaded anew and lags behind this PC's last sync | yes, as `no-head` | nothing is counted or deleted | - |
| Another PC that dedupes against a root this PC prunes | **not visible** until its root arrives | the age starts only after this PC saw no root name the pack; a root that arrives and names it takes the age at the next walk | the same |
| A half file that is the pack of an object missing from a sync this PC then removes (Keep mine over it) | yes, as a gap, while that sync is present | the gap holds every half file. Once retention removed that sync, the half file can go in the same Sync: it was a half file here for 7 days and 24 hours, which is the cover MC-16620 names | the writer's own-tip check, as far as that PC still holds the object |
| Another PC's unfinished pull whose target is pruned | **not visible** | the target stays while it is a tip or among the newest 3 | landed: finished from the local stage (MC-16037, MC-16039). Not landed: dropped as broken and asked again (MC-16034) |
| Another PC's base root or recorded choice | **not visible** | the same | that PC sees a newer sync, or asks (item 16, MC-16033). Its data is on its own disk |
| Another PC's half-written store whose whole copy only an unnamed pack holds | **not visible** | the waiting time | the store stays named as broken; Keep mine ends it. **The whole copy cannot be restored** unless another PC holds it. Needs a crash inside one store write there, then more than a week without a Sync there |
| An offline PC that is retired, or edited since | **not visible** | none after the waiting time | own-tip repair covers only what that PC still holds; else its late root is named broken, and Keep mine (item 18). Item 10 accepts this |
| A root the sync app hides for a while | **not visible** | the waiting time | the writer's own-tip check |
| A later build's needs, by a higher number | yes | `delete-rules`; every age goes (T1), so the 7 days start when that sync has left | - |
| A later build's needs, by a higher `rts` or other `max` member | yes, but nothing may be written (I12) | every Sync stops, no command deletes; after 8 days the absence rule. For the time before that, S6-I13 binds the later build | that build's own-tip check |

## Crash table

| Crash point | State | Next Sync here | Another PC |
|---|---|---|---|
| after some root unlinks | fewer roots; the base is already durable | the rest is planned again | the same tips, since `Named` is ids |
| after a pack's `.rti`, before its `.rtp` | lone `.rtp` | half file, new age | invisible pack |
| `.rtp` delete reaches the disk, `.rti` delete does not (power loss) | lone `.rti` | half file; `arriving` until ripe | the same |
| after deletes, before the next record write | `gc` holds entries of gone files | T2 removes them at the next `recover` | - |
| after a delete, before its log line | one line is missing | - | - |
| after `recover` gave ages, before any record write; or the session closes with `discard` | that finding and that `lastCount` are lost, together | given later; after an absence the absence rule applies again | - |
| in the walk, before the take | nothing is taken | the next Sync's walk takes, if the root is still there (as E3) | - |
| after a take and its write, before the first unlink | the loss is on disk, every root is still there | nothing is due that lost its age | - |
| after a take, its write failed; the session goes on | the old ages are on disk; `due` is empty; nothing more is unlinked | the next record write or the close carries the loss; if none succeeds: E4 | nothing was removed |
| begin of #2908 after a failed loss write | the begin's write carries both, or fails and stops the push | as the begin rows below | - |
| record written with a new `ripeAt`, crash before the sweep | the finding stands | due 24 hours later at the earliest | - |
| record written without `gc` (over the cap) | ages gone | 7 days start again | - |
| after the set-aside folder is made | empty folder | ignored | ignored |
| hard-link path of the move, after the link | the file is in both places | still listed; the move then takes `<name>.2` | unchanged |
| after a move | root or index gone from its place | ages begin | writer of a root whose good copy vanished: asks (MC-16033, item 16). Of an index: own-tip check uploads the objects again |
| during apply | some items done | listing again shows the rest | - |
| begin of #2908, before / after its write | old pending / new pending without the pack | the same begin again / uploads again | - |
| Check, during steps | `bad` found since the last record write is lost | run again | - |
| Check, during the repair | whole packs with no root of their own | they hold oids in R: live | uses them |

Deletes are not flushed on purpose: a file that comes back after a power loss is aged again.

## The age rule against stale views, absences and crashes

Reasoned from the text above.

| Attempt | What happens |
|---|---|
| Ripe on day 7; B dedupes against the pack on day 10; A is off until day 21 and syncs before its sync app | `gap`: `ripeAt` becomes day 21, nothing is due. On day 22 B's root is there and the pack is live. If not, the case the ruling accepts |
| The same, with the clean-up instead of a Sync on day 21 | `lastCount` is 14 days old: `absence`, empty list |
| The same, the clean-up right after the Sync of day 21 | `ripeAt` is not 24 hours old: only `waiting` |
| The same, the Sync of day 21 crashes or closes with `discard` before any record write | the old `lastCount` stands, so the next Sync finds the gap again. One more day |
| Two Syncs on day 21 | the second one sees no gap, but `ripeAt` is from that day: not due |
| A session open from day 21 for 30 hours, then its sweep | `due` was fixed as empty at its start |
| SKIP every day from day 8 to day 15 (another PC's clock ahead), COUNT on day 16 | `lastCount` is still day 7: `gap`, nothing due |
| **Ripe on day 7. On day 8 B's root names the pack while A answers `clock` or `no-head`; A's Keep mine removes that root in the same Sync; day 10** | T3 took the entry on day 8, on disk before the root went. On day 10 the pack is new; it goes on day 18 at the earliest |
| The same, but B's root arrives after `recover` | view 1 of the sweep takes before retention unlinks |
| The same, but the walk of day 8 ends early after it read B's tree | the same: T3 uses what was read |
| The same, but the loss write fails | nothing is unlinked in that session, so B's root stays, and the next Sync takes again |
| Only the clean-up or Check saw B's root | it took the age too |
| `lastCount` missing, in the future, or an old record copied back | missing, future or more than 8 days old: `gap`. A copy at most 8 days old counts as an absence of that length |
| A record that lost its `gc` at the cap | no ages and no `lastCount`: 7 days start again |
| A root with a higher number for 8 days, then it leaves and its successor is late | the first Sync that saw it emptied `gc`, on disk. Nothing is due for 7 days and 24 hours |
| That root arrives after `recover` and leaves before the next Sync | the sweep's own view drops the ages. In a run that publishes nothing, a second look can list it without a walk: E2 |
| The process is killed right after `recover` took | the loss is already on disk |
| A root with a late tree pack is here only while the clock is wrong | `unknown` takes the ages of whole packs, whatever the clock |
| The folder is downloaded anew, packs before roots | `no-head` until a root that is or names this PC's last sync is there; entries of files not there yet go (T2) |
| Four PCs sync in turn, each finds its own last root pruned | the newer roots name it in their `lineage`: COUNT |

**An exhaustive model of this text, not of code,** agrees. The reference is the scratch model of the second advisor round (one pack, one PC, everything else an adversary; its rows B01 to B03, C03 to C06, C15 and D01 to D03). This plan differs from its rule `b1s` in three points, all of which only take more: T2 (other sizes), a walk that starts with the root bodies, and `check_begin` as a taker. So the model was changed and run again (%TEMP%/risu-b715/sync6/design4/model-r4.mjs, 29 rows, exit 0, 55 s):

| Row | Adversary | Result |
|---|---|---|
| R1 to R3 | one foreign root of six kinds, walks that end early, kill, `discard`, lag, clean-up, Check, long session | no violation, every reachable state visited (132,353; 262,304; 107,617) |
| R4 | two foreign roots at once | the same (951,546) |
| R5 | two PCs, any record write may fail, all exceptions' views counted | the same (390,703) |
| R6, R9 | the pack's sizes change | the same (210,408; 290,316) |
| R7, R8 | sizes change and record writes fail | R8, at most one failed write, no kill and no `discard`: no violation (408,676). **R7, any number of failed writes, with kill and `discard`: a violation, which is E4** (the loss write fails, then the process is killed) |
| 20 rows | one rule broken at a time | 19 violations. The rest, "the sweep unlinks after a failed loss write", needs failing writes and is found under R5's bounds |

It says nothing about the walk, half files, temps, strays, damaged files, pins, the cap, this PC's own clock, real sync apps or the Rust code.

## Invariants

- **S6-I1** No delete or move takes a fact about liveness from the page. The page can only call, or choose fewer items than Rust lists.
- **S6-I2** A whole pack ages or is deleted only while `known` holds over every present root. A half file, temp or stray is deleted only while every present root is complete.
- **S6-I3** `live` contains every oid the page's walk reaches (bound by vectors over every `WALK_TABLE` row).
- **S6-I4** *Reason:* an absent object at any place other than a bucket item or `side` may be a tree object, and then `live` lacks what it names. This is not a comfort rule; relaxing it deletes live data.
- **S6-I5** Every file a delete, move or begin decides on was classified from disk in that call; for a begin, in that session's first view or later.
- **S6-I6** A begin and the dedupe of the same push judge the pending packs by the same view.
- **S6-I7** A failed or stopped sweep never changes the outcome of the Sync. Neither does a record without ages, or a failed log line.
- **S6-I8** Clean-up changes nothing in the record except that ages may go. Check and repair changes no base root or state, no pending and no choice; ages may go, and a repair may replace the base's table.
- **S6-I9** A damaged root or index is never deleted, only moved, never over another file.
- **S6-I10** No Sync completes its own wait: what is deleted was due at the start of that Sync. The first counting Sync after more than `ABSENCE_MS` deletes no pack, half file, temp or stray, and until it ran the clean-up offers none and moves nothing.
- **S6-I11** A build raises `DELETE_RULES` when an older build could delete what it needs: a reference in another spelling than a Ref tuple, bucket row or root member; references below a bucket item or `side`; a new place where a live need is recorded.
- **S6-I12** A build that writes a root which an S6 build rejects by its shape raises `rts` or a member of `max`. A frozen vector of the S6 shape binds it.
- **S6-I13** A build that raises `rts` or a member of `max` other than `deleteRules` deletes a root that carries the raised value only after another root that carries it has been in the folder for `ABSENCE_MS`. Reason: an S6 build may write nothing while it sees such a root, so it cannot take its ages away. With this duty, either the successor is there too, or this PC's last counting Sync is more than 8 days old, or its sync app has been behind for more than 8 days.
- **S6-I14** **Every walk takes; only `recover` gives, once, and only under COUNT.** No condition may be put before `take`. DROP and SKIP give nothing and leave nothing due; `lastCount` moves only with COUNT. The walk has one caller, `look_and_take`. A view that takes nothing is one of E1 to E4, or a defect.
- **S6-I15** An age that was taken away is on disk before the call that took it unlinks, moves or answers, or the call's record write failed.
- **S6-I16** After a failed record write the sweep and the clean-up unlink and move nothing more in that session.

## DESIGN amendments (exact text)

**0.1, row M13:** add "A pack with too many damaged places is held as wholly bad." **Row M14**, reader column: "the 'still arriving' label only" (the shape stays `{firstSeen, sightings}`; a `firstSeen` in the future starts anew). **Row M15:** "`gc`: one entry `{firstSeen, ripeAt?, sizes}` per pack, temp, stray, damaged root (`rts:`) or damaged index (`rti:`), and `lastCount` | given by the recovery step at the start of a run; taken by every walk of the folder (that step, the sweep, the clean-up, Check) | age of an unused, half or damaged file; time of the last Sync that counted | the sweep and the clean-up | sizes, T, 24 hours, 8 days | an entry goes when any walk shows its file in use or no candidate any more; those of whole packs also while the present syncs are not fully known; all, with `lastCount`, while a sync with newer delete rules is present, or when the record would exceed its cap. `runSeq` is unused."

**0.2, row G-d** (last cell): "still arriving clears itself; once an earlier Sync found it damaged for 7 days, the confirmed clean-up moves the file to `risutanium-set-aside/` (MC-16621, MC-16624). A root that opens and whose body does not check is damaged too." **G-e:** "stops GC for 7 days. After that only while a present root names something that has no complete location (MC-16626). Listed for the clean-up as G-d. An index that stays short is a half file." **G-f**, blocking condition: "a tree object of a present root cannot be read, or an object is absent that could be one (section 6)".

**0.2, row G-o:** "Removed: old password files are pruned automatically (MC-14745, MC-14747)." **Row G-q:** "Any object a present root names is missing | deletes of half files, temps and strays | as G-f | the result names the gap; ways out as G-f (MC-16620)." **Row G-t**, last cell: "the next Sync leaves the pack out and uploads its data again (MC-16622)." **New G-u:** "Newer delete rules | retention, GC, clean-up; not Sync | a present root with a higher `max.deleteRules`; every age is dropped | until this PC updates | install a newer build (MC-16627)." **New G-v:** "This PC's clock is before the newest sync | GC and clean-up | - | no | set the clock; if the other PC's was wrong: wait until that time has passed, two or three more pushes, or Keep mine over that tip. The result names that sync's device and time." **New G-w:** "No counting Sync for more than 8 days | the sweep and the clean-up, for that one Sync | - | no | one Sync, then a day later a Sync or the clean-up (MC-16625)."

**2.1, "Device-local index cache":** "The indexes read so far are kept in memory for the life of the process, while both sizes match. A delete, a clean-up and a check read every index they rely on from disk; the first view of a session reads those of this PC's pending packs from disk."

**2.2:** in `max` add "`deleteRules`". Add: "`deleteRules` is the number of the delete rules the writer knows (now 1; missing reads as 1). A higher or unreadable one stops the deletes and moves of an older build and nothing else (MC-16627). A superseding root keeps the number of the root it carries, at least its own."

**2.3**, first paragraph: "`max` is judged before the rest of the shape." **"Damaged roots"**, last sentences: "Otherwise it is named and offered in the confirmed clean-up, which moves it aside (MC-16621)." Remove "slot files" from every clean-up list in 2.3, 3 and 6.

**2.5**, add: "`sync-base-<folderId>-removed.log` (and `.1`): what this PC deleted or moved in the folder, at most 2 MiB (MC-16628)."

**4 step 11:** "Retention, then GC (section 6), once, at the end of a finished run whose push was verified. Not in the run that landed a pull, which reloads." **Step 12**, first bullet, add: "A begin leaves out each pending pack whose index reads damaged in the run's view." Add a bullet: "The ages of unused and half files are taken and given here, before the own cleanups."

**5.1.2 step 10:** replace "retention and GC (section 6)" with "retention and GC follow in the next publishing run".

**6, whole section up to 6.1:**

> - **Order.** At the end of a finished run whose own push was verified and advanced (an adopted push and S count): retention, then GC. A failure is reported and never fails the Sync.
> - **Retention.** Stops on a newer, damaged or vanished root, a second marker, newer delete rules, a blocked folder, or when this run's root is not there. Keeps this run's root, its 2 newest present ancestors, every tip, and every root this PC's pending work names. Deletes an ok root outside that set that is (a) in this root's lineage, or (b) superseded by a present root that is itself not superseded and is complete: this run's root, or another device's whose every object has a good location. The keep set wins.
> - **R** is taken by Rust over every root that is present after retention. A root that could not be deleted still counts.
> - **R is known** when every present root and every tree object below it was read, and no object is absent except bucket items (assets, inlays) and `side` entries. Those places alone prove that an object holds no references. Any other absent object may be a tree object, and R would then lack what it names.
> - **Gate for every delete of objects** (automatic and in the clean-up): nothing newer, no second marker, no newer delete rules, the clock not before the newest sync, nothing damaged, blocked, vanished or arriving, this PC's last sync in the folder (its root is there and ok, or a present ok root names it), R known. A damaged index counts for 7 days, and afterwards only while something is missing (MC-16626).
> - **Whole packs** need no more than that. **Half files, others' temps and strays** also need that nothing a present root names is missing; else they stay and the result names the gap (MC-16620). `omitted` blocks nothing.
> - **Candidates.** A complete pack with no object in R; a half file (index or pack alone, sizes that disagree, a short index); another device's temp. Never a pack that this PC's pending push or pull names, or that holds a held store's whole copy.
> - **Taking and giving ages.** Every walk of the folder takes: an entry goes when the view shows its file in use, pinned, changed, whole again or gone, and for whole packs also when R is not known, whatever the clock or the state of the folder says, and also when the walk ended early. While a sync with newer delete rules is present every age goes. A loss is written at once, before anything is unlinked. Only a run gives ages, once, at its start, also when it later fails; it gives nothing while a read error or a vanished file left the view unfinished, while the clock is before the newest sync, or while this PC's last sync is not in the folder. After a record write that failed, nothing more is deleted or moved in that session.
> - **Age (MC-16625).** A file goes only if an earlier counting run, at least 24 hours before, had already found it unused for 7 days, with unchanged sizes, and no walk since showed otherwise. After more than 8 days without a counting run the finding must be made again: the first such run deletes no pack, half file, temp or stray, and until it ran the clean-up offers nothing. A time in the future starts anew.
> - **Delete order:** `.rti`, then `.rtp`; no `.rtp` goes while its `.rti` cannot.
> - **Not protected.** Another PC's unfinished push, base, pending pull, recorded choice and held store are not visible here; the waiting time is their only cover (item 10).
> - **Clean-up** (list, confirm, apply): damaged roots and indexes are moved to `risutanium-set-aside/` (MC-16621, MC-16624; undo 7 days); unused packs, half files, others' temps and strays are deleted under the gate and the age above, with every present root counted (MC-16623). Password files, copies of the marker, a copy of a root that is not here, dot-files and unknown folders are never offered. Nothing that changed since the list is touched. A pending question or choice stays as it is; ages may go.
> - **List of deletes:** 2.5.
> - **Dead space** is reported as a total; repack is a follow-up.

**6.1:** replace the second and third bullets' "every ok root, trying every location" with "every present ok root, at every location; a location that reads well again leaves `bad`; missing objects count as well as damaged ones". Add: "Progress by bytes; Cancel between steps starts no repair. Allowed while something is pending. Stops on anything newer, a second marker and a page with a landed pull."

**I4a**, add "and it is not named by this PC's pending work". **I4b:** "a pack, half file, temp or stray is deleted only through the gate of section 6, after an earlier counting run, at least 24 hours before and with no gap of more than 8 days between counting runs since, found it unused for 7 days, with unchanged sizes. Exceptions: own temps and the own stage. A damaged root or index is moved, never deleted." **I12**, add "judged by each command from its own view. A build that raises `rts` or `max` keeps its roots as S6-I13 of the S6 plan says" (copy S6-I13 there).

**8, X23:** replace "cleanup" with "clean-up moves it aside". **9, row S6:** size "~8,500, two PRs". **Tests:** S6-GCKEPT, the C5 obligation and M83 are replaced by S6-PRESENT and G-M4; in S6-CLEAN "deleted" for damaged files reads "moved aside". **PC rows:** as below.

**Stage handoff, obligations on S7:**
1. When the result says `incomplete` for this PC's own base root while the page's own walk of that root finds every object, S7 says that data in a workspace looks like a file reference, instead of calling that sync incomplete.
2. The app wires the automatic delete of objects only after a real-client row has passed with MEGA and one other ruled tool (synthetic data, the maintainer's approval for the account). The row observes: is the set-aside folder sent; is a move sent as a move; in which order do a root and its packs arrive; what happens to a delete made while the client was paused. It also counts, per Sync, walks that ended with `io` or `vanished` and roots that arrived during a session: if both are rare, the two options in the risks are switched on first.

## Acceptance scenarios

- **AC1** Five pushes: 3 roots of the lineage plus tips remain. The packs of the pruned roots are first seen unused by the next Sync (day 0). The Sync on day 7 deletes none of them; a publishing Sync at least 24 hours later does, `.rti` first.
- **AC2** (#2908) The `.rti` of a pack of this PC's interrupted push is damaged. The next Sync publishes and is verified, (a) with a plain push pending, (b) with a recorded Keep mine and no new question, (c) with Keep mine over an unfinished pull that took the pack over. No file is deleted by that step. Also when the damage keeps the size and the app was not restarted.
- **AC3** Keep mine over a sync whose tree pack is gone for 8 days: one tip; retention deletes the broken root; its other packs are still there afterwards, and go only after 7 days, 24 hours and another Sync (A27).
- **AC4** A cut-off pack of another PC, due: deleted while everything is complete. With one referenced image missing: kept, the result names the sync with the gap, and unused whole packs still go.
- **AC5** A damaged root stops all cleaning. Clean-up moves it. Moved back unharmed within 7 days, the folder is as before and that sync can be pulled.
- **AC6** The folder is full, every push fails, and one image of another PC's sync is missing. After failing Syncs on day 0 and day 7, the clean-up on day 8 offers the unused packs with their size; after the confirm the next Sync publishes.
- **AC7** Clean-up while a recorded Keep mine, an unfinished pull or an open question stands: `pending`, choice, base, `seen` and `bad` are unchanged afterwards. The record is byte-identical unless the clean-up's own view showed that an age must go.
- **AC8** A file changes, or a newer sync arrives, between list and confirm: skipped or stopped, and reported.
- **AC9** Check and repair finds a flipped byte in an object of another device's sync that this PC holds too, uploads it, proves it; the other PC's pull works. What this PC lacks is listed with its device.
- **AC10** A delete that fails (file in use) leaves the Sync `done` and is counted.
- **AC11** A permanently left-out item: retention and GC run (A29).
- **AC12** An S5 build on the same folder ignores `risutanium-set-aside/`, reads roots with the new number as ok, and keeps `gc` in a shared record.
- **AC13** An index damaged for more than 7 days: automatic clean-up goes on and the index stays listed. With a missing image besides, it stops (MC-16626).
- **AC14** A root with a higher number: Sync pulls and pushes; no root, pack or stray is deleted and nothing is moved, also after four more pushes by the older PC (MC-16627). When that root has left, nothing goes before 7 days, 24 hours and another Sync have passed, also not what was found unused before it came.
- **AC15** Unused data was found unused for 7 days; then this PC was off for two weeks. It syncs and publishes before its sync app has caught up: no pack, half file, temp or stray is deleted (old roots may go), and the clean-up offers nothing, before that Sync and right after it. A day later the other PC's root has arrived and its packs are kept; what is still unused goes with the next publishing Sync, or in the clean-up (MC-16625).
- **AC16** A character name with a cut emoji changes none of this.
- **AC17** A person who syncs once a week frees space: data left unused on day 0 goes with the publishing Sync of day 14.
- **AC18** Another PC's clock is a week ahead: Sync works, no data is deleted, and the result names that sync's device and time. When its root has left the newest 3, or that time has passed, cleaning goes on; after more than 8 days without a count, one day later.
- **AC19** Data was found unused for 7 days. The next day another PC's sync uses it again, while that PC's clock is ahead, or while this PC's folder still lags. This PC keeps its own side over that sync, which removes it. The data does not go two days later: 7 days, 24 hours and another Sync start anew. The same when only the clean-up or Check saw that sync.
- **AC20** The app's own data folder cannot be written during a Sync that has something to forget: the Sync stays `done` if its push was already published, no sync file is deleted or moved in that session, the result says `io`, and the close or the next Sync forgets it then.

## Required tests

Classes: **RR** regression reproducer (pre-fix base 5d45c6e31), **CG** compatibility guard (may pass before and after), **NG** guard for new behaviour (nothing to reproduce on the base), **DG** diagnostic. Rust rows run in `cargo test --lib --locked`, with folders written by the real pack, index and root writers on the real desktop sink in a scratch dir unless "pure". The clock is an argument. "On disk" means that the test reads the record file again.

**Fixture rule (MC-329).** Trees for the walk come from the page's own encoders. The vector section `ts.s6.tree` holds **two trees, one per module layout** (no single tree can fill all rows, S6-N1.md), built by `buildPortable`, `buildBuckets`, `buildOmitted` and `encodeRoot`, each with the children the page's walk finds. A TS test asserts that the rows with a target in them, **taken together over both trees, are all of `WALK_TABLE`**. The names, module texts, workspace paths, storage keys and tags of both hold: a lone high surrogate, a lone low one, one followed by another escape, a canonical id, and the literal text of a Ref tuple. `rjson` and `good_body` in the Rust tests become complete roots.

### PR 1
| Id | Scenario | Class; expected on the base | Fixture | Kills |
|---|---|---|---|---|
| S6-OWN-PLAIN | killed push, its `.rti` flipped, new process: the next begin, uploads, verify and advance pass; pending no longer names the pack; both files are there | RR: `run_verify` answers `verify-failed` | `push_to_root` before the root, `flip_file` | G-O1, G-O5 |
| S6-OWN-CHOICE | the same with a recorded Mine, and with a root that is present | RR: the same | the same | G-O1 |
| S6-OWN-WARM | the same process, a flip that keeps the size, a new session | RR: `need` answers 0 for the lost objects, then `verify-failed` | shared `SessionState` cache | G-O2 |
| S6-OWN-PULL | a pull took the pack over; Keep mine over it publishes in that run; cold and warm cache | RR: `verify-failed` | `begin_pull_over` after a killed push | G-O6, G-O7 |
| S6-OWN-MID | damage after the session's first view: this run's verify fails, the next Sync publishes | NG | the same | G-O3 |
| S6-OWN-SHORT | a truncated `.rti`: carried on, objects uploaded, publishes | CG | the same | G-O4 |
| S6-BODY | a root that authenticates with a malformed body is in `seen` after 2 sessions, `firstSeen` kept | RR: `sightings` is null | real `seal_self` over each body | G-V1 |
| S6-BODY-VEC | each body of the table: Rust and `classifyRoot` agree on ok, newer, damaged | NG | vector `s6.rootBodies` | G-V1 |
| S6-MAX | a root with a higher frame format, codec, unit type or side version: `repair_begin`, and `push_begin` with a recorded choice, stop `newer` | RR: both answer ok | vector `s6.max` | G-V4 |
| S6-MAXFIRST | higher `max` and an unknown omitted reason: `newer` on both sides | RR: `classifyRoot` says `damaged` | the same | G-V5 |
| S6-FROZEN | the S6 root shape as a literal: member rules, kinds, reasons, bucket counts, caps | NG | literal in the test, with S6-I12 in its message | G-V6 |
| S6-SEEN-CLOCK | the label: a `seen` entry with a time in the future starts anew with one sighting | RR: the future value stays | record bytes | G-V7 |
| S6-VIEW | each half kind, temp, stray, blocked dir, vanished root and index lands in its field; the page's reply is unchanged | NG | mem sink with a file removed between list and read | G-V2, G-V3 |
| S6-RULES | the four rows of Part 9: sweep and clean-up stop or run; a rejected root with a higher number gives `delete-rules`, not an offer; pull and push still run | NG | real roots | G-R3, G-R4 |
| S6-RULES-TS | `buildMax` writes the number; S raises a missing or lower one and keeps a higher or malformed one | NG | `publishSuperseding` on the fake | G-R5 |
| S6-RULES-S5 | the root vector without the member stays ok; the unchanged `classifyRoot` rules accept it | CG | `ts.root` | - |
| S6-MARK | `live` contains, references and bucket items equal, the page's children for both vector trees; an extra workspace field `[<id>,1,2]` is a gap and `live` misses nothing | NG | `ts.s6.tree` | G-M1, G-M2, G-M5 |
| S6-MARK-FAIL | tree object damaged, later codec, unknown kind: `unknown`; for the last two also `newer`: a ripe whole pack loses its age on disk, the sweep and the clean-up stop `newer`. A read that fails, and a file gone, after the first of two trees: `live` holds what the first one names, `end` says why | NG | one object replaced; failing read seam | M29, G-M3, G-M8, G-A23a |
| S6-KNOWN | an absent object, one row per place: manifest, bucket, omitted list, child of a manifest, child of a shard: `known` false; bucket item, side: true with a gap | NG | one pack left out | G-M6, G-M7 |
| S6-RET | keep rules, (a), (b), M72 and b3 cases of DESIGN; `omitted` present; W with an absent tree object, and with an absent asset: the loser stays; a root named by pending or a choice; stops per row | NG, pure planner | root lists | M15, M17, M22, M72, M80, M82, M91, G-R1, G-R2, G-R6 |
| S6-PRESENT | the unlink of a superseded root fails (injected): its packs keep no age; the next Sync deletes it, then they age | NG | failing `remove_file` seam | G-M4 |
| S6-AGE | pure `take` and `give`: new, one giving per session, sizes changed; the entry goes when the file is live again, pinned, gone, or a complete pack whose index becomes damaged; an entry with a future time goes | NG | plain values, injected clock | M16, M43, G-A1, G-A2, G-A22 |
| S6-WAIT | publishing Syncs at day 0, 7, 7 + 23 h, 8: only the last deletes; the clean-up at 7 + 23 h offers nothing, at 8 it does; one session open from day 7 for 30 h deletes nothing | NG | injected clock | G-A6, G-A7, G-A8 |
| S6-ABSENCE | Two folders, because a damaged root stops object deletes: (i) a pack, a half file, a temp and a stray; (ii) a damaged root and a damaged index. All **ripe on day 7**, no Sync until day 21. Clean list on day 21: empty, `absence`. Publishing Sync on day 21 with a fourth root in the lineage: that root goes, no pack, half file, temp or stray does; clean list right after: empty, all waiting. Then (a) nothing changed: on day 22 a publishing Sync deletes pack, half and temp of (i); in a second run of the fixture the clean-up of day 22 offers everything of (i) and of (ii) instead; (b) in (i) the other PC's root arrived in between: its pack stays; (c) the Sync of day 21 ends with a crash or `discard` before a record write: day 22 deletes no such file | NG | injected clock, two device writers | G-A12, G-A14 |
| S6-LASTCOUNT | ripe entries with `lastCount` missing, of a wrong type, in the future, 8 days and 1 ms old: nothing due, `absence`; 8 days old: due. An old copy of the record put back. `lastCount` beside a pack, temp and stray entry survives an S5-shape decode and write unchanged | NG | record bytes | G-A16, G-A14 |
| S6-WEEKLY | publishing Syncs on day 0, 7, 14: day 14 deletes; each Sync 5 hours later than the last: the same | NG | injected clock | G-A24 |
| S6-SKIP | each reason (`io` in the walk, `vanished`, `clock`, `no-head`) with ripe entries: nothing due, `lastCount` equal to before, the `gc` map equal to before **except** for entries whose file the view shows no candidate. Per reason a row "the pack is live in that view": its entry is gone, on disk (for `io` and `vanished`: the tree that names it is read, then the next read fails); a row "other sizes": gone; and with an absent tree object: whole packs lose their age, half files keep it. `io` and `vanished` **before** any tree is read, every root's own oids present: whole-pack ages stay. SKIP daily from day 8 to day 15, COUNT on day 16: nothing due | NG | failing read seam, file removed between list and read | G-A13, G-A18, G-A21a, G-A21b, G-A23a, G-A23b, G-A26 |
| S6-USED | P is ripe on day 7. (a) Day 8: B's root names P and carries a time ahead of A, and the same with A's last sync missing from the folder: A syncs with Keep mine over it, retention removes it. Day 10: a publishing Sync deletes nothing and the clean-up offers nothing; with Syncs on day 17 and 18 P goes on day 18. (b) `vanished` in `recover` before the tree is read, then a whole view 1 in the sweep of the same Sync, which removes B's root: the same. (c) B's root arrives between `recover` and view 1, once with its tree pack and once without, and once between view 1 and view 2: the same, P is not in `due`, and its entry is gone, on disk. (d) only the clean list sees B's root: the same. (e) the listing of `recover`'s own cleanups fails: the call answers `io`, P's entry is gone on disk | NG | two device writers, injected clock, failing list seam | G-A21c, G-A21d, G-A27, G-G15, G-A21a, G-A21b |
| **S6-AGE-SEQ** | the exhaustive sequence test, see below | NG, pure | plain values, no folder | G-A6, G-A12, G-A13, G-A15, G-A17, G-A18, G-A21a, G-A21b, G-A23a, G-A26, G-A28 |
| S6-NOHEAD | base root absent and named by nobody, no base recorded, base root damaged: SKIP, and empty clean list; base root pruned but in the `lineage`, or in the `supersedes`, of a present ok root: COUNT and the clean-up works; packs delivered before roots for 8 days: no age | NG | root lists of four device writers | G-A19, G-A20 |
| S6-RULES-AGE | (a) 8 days of Syncs under a higher number, then that root leaves: a publishing Sync has nothing due; (b) every kind ripe (the two folders of S6-ABSENCE), then one Sync that sees the root, then it leaves: nothing due, the 7 days start anew; (c) the same with a malformed number and with a rejected body; (d) the root arrives between `recover` and the sweep; (e) the process is killed right after `recover`; (f) the root's time is also ahead of this PC, or the walk ends early: every age and `lastCount` are gone, on disk | NG | real roots | G-A15, G-A17, G-A21a, G-A21c |
| S6-LOSS | `unknown`, and a pack live again: `recover` answered, then killed or closed with `discard`; the cause leaves; the next Sync has nothing due. A second Sync with the same cause makes no **extra** write inside `recover` (counted there; the close still writes `lastCount`). The write fails once in `recover`: the Sync goes on, nothing is due, and the close of a run that ends `unchanged` writes the loss; the same when the entry is made anew on the same day with other sizes. The write fails once in view 1, and in a second run in view 2: no root and no object is unlinked, `io`, also when a later write of that session succeeds. A write that is not a loss fails earlier in the session: the same. The clean-up's write fails: nothing is offered, moved or deleted, `io`. At the first unlink of a sweep that took something, the record on disk already lacks the age | NG | `FileOps` that counts and fails on demand; an unlink seam that reads the record | G-A17, G-A25, G-A28, G-A30, G-A31 |
| S6-CLOCK | set back below the newest root: nothing given, stop `clock`, entries with a time later than `now` go, `lastCount` stays; forward and corrected: starts anew; `ripeAt` in the future the same | NG | injected clock | M43, G-A9 |
| S6-AGE-FAIL | a session that begins and fails at the first pack still stores the finding | NG | `fail_append_in` | G-A3 |
| S6-AGE-RESET | packs unused for 8 days, then (a) a damaged root, (b) a root whose tree pack is absent: ages gone; after the move, or after the pack arrives, nothing is due | NG | the same | G-A4, G-A10 |
| S6-LATE-TREE | root W present, its tree pack absent, its leaf pack P there for 8 days and 3 sessions; W is superseded and pruned: P survives that sweep and goes only 7 days, 24 hours and a Sync later | NG | two device writers | G-A10 |
| S6-RECCAP | a pull pending at `PULL_RECORD_LIMIT` and 9,000 ages: every later record step of the pull writes; the ages are gone, `bad` and `seen` are not | NG | the record builder of `tests_pull` | G-A11 |
| S6-GC | due and unused goes, `.rti` first; changed size or live: stays, its entry is gone; `.rti` in use: `.rtp` stays; a crash between the two ends as a half file | NG | the same | M16, M44, G-G1, G-G10, G-A2 |
| S6-PINS | packs of a pending **pull**, of a pending push, and the only pack with a held store's target stay | NG | record with each | G-G2, G-G3 |
| S6-GATE | each row of the gate table stops every object delete and is reported; an empty or missing `snapshots/` is `no-head`; `clock` and `delete-rules` name device and time; the gate stays **open** when a kind 2 body holds an id text that is no reference and has no location | NG | one folder per row | M17, M22, M29, G-G4, G-G6, G-G16, G-M2, G-V2, G-M3 |
| S6-LEAFGAP | (a) one asset missing, one unused pack and one half file due: the pack goes, the half stays, the gap is named with device and time; sweep and clean-up; (b) a chat unit missing instead: nothing goes | NG | one pack left out | G-G5, G-M6, G-M7 |
| S6-HALVES (MC-16620) | each half kind goes when complete; one unit, asset or side missing: all stay | NG | the same | M45, G-G5, G-V3 |
| S6-ARRIVING | a young short index, lone `.rti`, size mismatch, other's temp stops; a ripe one does not; a young lone `.rtp` does not | NG | the same | G-G7, G-G11 |
| S6-INDEX-OLD (MC-16626) | a damaged index: young stops; ripe does not; ripe with a missing asset stops; after the move it does not | NG | the same | G-G12, G-G13 |
| S6-FLAG | a sweep without a verified push, after a failed verify, after a later begin: `not-verified`, nothing read | NG | session | G-G8 |
| S6-FRESH | a warm cache holds an index flipped at the same size: the sweep stops, the clean-up judges it from disk | NG | shared cache | G-G9 |
| S6-LATE-NEWER | after the page's look a root with a higher `max`, or a marker copy, arrives, with ripe ages of its packs in the record: sweep, clean list and clean apply stop, touch no file and leave the record bytes as they were, the close included | NG | file added between the calls | G-V4, G-G14, G-A29 |
| S6-INFLIGHT | (a) B's packs without a root stay while they are not due; (b) B dedupes against a root A prunes | NG | two folder views | M16, M27 |
| S6-CLEAN | list per kind and age; exclusions (base, target, choice, pending pack); nothing without a base; `why`; a damaged file not due is not offered; `clock`, `io`, `vanished`, and an unreadable, damaged or missing record (`record`): empty list with that reason, moves included | NG | real folder and record | M71, M97, G-C1, G-C2, G-C11, G-A8 |
| S6-CLEAN-ALLROOTS | four lineage roots present, a due pack only the fourth names: not listed | NG | the same | G-C7 |
| S6-CLEAN-APPLY | acts only on list and confirm together; size, kind or content changed, or never listed: skipped; failure counted; nothing was taken: the record stays byte-identical. A root that names a ripe pack arrived before the list, or between list and apply: exactly that entry is gone, on disk; `pending`, choice, base, `seen`, `bad` and `lastCount` are equal | NG | the same | G-C3, G-C4, G-C8, G-A21d |
| S6-STRAY | client-style names: offered when due and nothing is missing; none with a gap; a copy of an absent root, also in upper case: held; `keys/`, a marker copy, a dir: never | NG | names from D 2.4 | G-C5, G-C6 |
| S6-ASIDE | the move: bytes equal, old name gone, second one takes `.2`, a file at the folder's name refused, link and plain fallbacks; back again: `ok` | NG; Windows part also [win-local] | temp dir, injectable `SinkOs` | G-C9, G-C10 |
| S6-ASIDE-S5 | `classify` over a folder with `risutanium-set-aside/`: not valid, stray, blocked or a marker copy | CG | real listing | - |
| S6-LOG | one line per delete and move, no path, null for a stray; rolls at 1 MiB; a failing append leaves every delete done and says `logged:false` | NG | failing `FileOps` | G-L1, G-L2 |
| S6-RECORD | a record with `gc` (all five kinds and `lastCount`) and `seen` filled decodes, is written back equal, and has no new top-level member | CG | vector `s6.record` | G-A5 |
| S6-WIRE | replies of the new commands, both sides | NG | `rust.s6.replies` | G-W1 |
| S6-OWN-TS | AC2 (a), (b) and (c) through `syncRun` on the fake: `done`, no ask in (b) | NG (the fake must first model it) | fake bound by vectors | G-O1 in the fake |

### PR 2
| Id | Scenario | Class | Kills |
|---|---|---|---|
| S6-CHECK-RS | two locations, the second damaged: found; a place in `bad` that reads well: cleared; a place in `bad` whose oid is **not live** and still fails: checked and kept; a missing object; a locked pack: `unchecked`; a step stays within its bytes; memory by `read_lens`. `check_begin` over a folder where a root names a ripe pack: its entry is gone, on disk; no entry is made and `lastCount` stays | NG | G-K1, G-K2, G-K3, G-K10, G-A21e, G-K11 |
| S6-BADFULL | 2,049 damaged places over two packs: both wholly bad; `need` asks for every object in them, the delete gate reports gaps, reads still work, the final lists of Check name only what failed; the record of S6-RECCAP still writes | NG | G-K4, G-K8 |
| S6-CHECK-STOPS | a landed page: `restart` before the busy entry; a higher `max` and a marker copy at the begin, and arriving during the build: stop, no pack written, discard on close | NG | G-K9 |
| S6-ATTACH | sweep called once for pushed, resolved, adopted then unchanged, S in a later run; not for pulled, ask, stopped, declined; before the write-back | NG | G-T1 |
| S6-NOFAIL | the sweep throws `io`, `newer`, `session-gone`: the result is `done` with the push, `sweep.stop` set | NG | G-T2 |
| S6-LABEL | a root whose body is rejected is listed as unreadable and not as arriving | RR: `arriving` is true | G-T3 |
| S6-LOWSPACE | `folder` free below the plan: `onLowSpace` is asked; cancel writes nothing; null asks nothing | NG | G-T4 |
| S6-CLEANFLOW | `syncClean`: `restart` first; apply sends exactly the chosen items; no flush, no `view` | NG | G-T5 |
| S6-CHECK | AC9 end to end on the fake, `repaired` only after `leafHead` says `ok`; an object not held is `elsewhere`; no sweep call; no root change | NG | M67, G-K5 |
| S6-CHECK-CANCEL | cancel after step 2, or at the low-space question: no repair, counts right | NG | G-K6 |
| S6-CHECK-PENDING | runs with a pull, a choice and no base; pending is unchanged | NG | G-K7 |
| S6-OWNTIP | the split of `repairOwnTip` changes nothing | CG (S3-OWNTIP, which also kills M28) | M28 |
| S4b-DEVENTRY | unchanged | CG | - |
| DIAG-4 | time of the walk in `recover` for 450,000 synthetic asset entries, 3 roots | DG, PC | - |

### S6-AGE-SEQ in detail

It drives the **shipped** `take`, `may_count`, `give`, `is_due` and `step` with plain values, over every reachable sequence. The scratch model of the second advisor round (%TEMP%/risu-b715/sync6/adv2/model.mjs) and its r4 variant (design4/model-r4.mjs) are the reference for events and assertions. They stay outside the repository. The test ports events and checker, never the rule. No folder, file or key.

- **State:** one pack P; the foreign roots A sees; whether A's last sync is in the folder; the ages on disk and in memory, the dirty mark, `due`, a failed write; the phase of the session. Apart from it, **the checker's own memory**: what A's views showed and when, and when a Sync could count. It is computed from the events, never from an answer of the code under test.
- **Roots:** names P; clock ahead; both; a higher number; tree pack absent; tree pack absent and clock ahead.
- **Events:** 1, 7 or 9 days pass; one day passes inside a session; a root arrives, leaves, or its tree pack arrives, also between two steps; the folder lags or catches up; P's sizes change. A Sync: `recover`; second look; an end without a push (the close writes, its write fails, `discard`); publish, with or without Keep mine; view 1 and retention; view 2 and the delete; the close. The clean list and apply. Check's begin. A walk is whole, ends early after the trees were read, or before. The process ends between any two steps. A record write fails.
- **Assertions**, at every delete and every clean-up offer:
  1. *Recent use:* no view of A showed P in use, possibly in use, or with other sizes during the last 7 days and 24 hours, and a Sync that could count ran at most 8 days before this session.
  2. *Finding:* a counting Sync 1 to 8 days before this session found P unused for 7 days, and every view of A since the first Sync of that run showed P unused and unchanged.
  3. *This Sync:* for a delete by the sweep, this session's own first walk was whole, over a current folder, at a time not before the newest sync. Without this one, "SKIP leaves `due` filled" is **not** found: the model shows no violation of 1 or 2 for it.
- **Runs:** (i) one root of all six kinds, every event but failing writes and changing sizes, views that count: whole walks, walks that ended early after the trees, clean-up, Check; assertions 2 and 3; (ii) the same with 1 and 3; (iii) two PCs: a root leaves only through A's own retention, Keep mine also over a root that came after `recover`, any write may fail, every view counts, the second look and an unread root included; assertions 1 and 3; (iv) as (i) with roots "names P" and "clock ahead" and changing sizes; (v) as (i), roots may leave, at most one failing write, no kill and no `discard`, once with assertions 2 and 3 and once with 1 and 3 (this run finds G-A28). Run (iii) has no size changes: with them it fails by E4 (row R7).

**Accepted when:**
1. With the shipped functions no run finds a violation, every reachable state was visited, and the state count and the number of justified deletes are printed. Zero justified deletes fails the test.
2. Each mutant that names this test in the tables fails it with a printed shortest trace. The mutants of `take`, `may_count`, `give` and `step` are changes of shipped code. The callers (order of write and unlink, which views take) are played by the driver, so for them the test holds fixed **driver switches** that must each find a violation: no take in view 1, in view 2, in the clean-up, in Check's begin (run i), and an unlink after a failed write (run iii). They prove that the checker can see it; the shipped callers are bound by S6-USED, S6-LOSS, S6-CLEAN-APPLY and S6-CHECK-RS.
3. With the take made to wait for `may_count`, and only the root "names P, clock ahead" with whole walks and no clean-up or Check, it prints the first sequence of AC19: `recover` keeps the entry under `clock`, the root leaves, the next Syncs find P ripe and then delete it.
4. It runs inside `cargo test --lib --locked` in seconds.

**It does not cover:** the walk (`live`, `unknown`, `gaps`), how `facts` are built from a view, half files, temps, strays, damaged files, pins, the cap, two packs or two foreign roots (the model ran two roots once, 951,546 states), this PC's own clock, exceptions E1 to E4 outside the named runs, the order in the shipped callers, real sync apps.

**PC rows** (synthetic, owned by PR 2): **D6** five pushes; Sync; record times back 7 days; Sync (no pack goes); all times back 1 day more; a change, then Sync (only a publishing Sync sweeps): roots and packs as AC1; then clean-up of a planted stray and a truncated root, and the removed-list read. Once more with the absence: after the Sync that finds the packs unused for 7 days, all times back 14 days; a change, then Sync: no pack goes and the clean-up list is empty; all times back 1 day; a change, then Sync: they go. **D14** a flipped byte in a pack, then Check and repair. **D15** Keep mine over a root whose pack was deleted by hand: the root goes, its other packs stay; both halves. D6 and D15 note `io`, `vanished` and roots that arrived during a session, per Sync.

## Mutants to kill

From DESIGN: M15, M16, M17, M22, M27, M28 (page row), M29, M43, M44, M45, M67, M71, M72, M80, M82, M91, M97, in the rows above. M16 reads "deletes before an earlier Sync's finding"; M43 "a time in the future keeps its age"; M45 "a half file goes while a named object is missing". M83 is retired: G-M4 is its opposite.

For "take" mutants on shipped callers the test is a folder test; S6-AGE-SEQ stands in the row only where shipped code of the pure functions is changed.

| Id | Mutant | Test that must fail |
|---|---|---|
| G-O1 | begin carries a pack whose index is damaged | S6-OWN-PLAIN, S6-OWN-CHOICE; in the fake S6-OWN-TS |
| G-O2 | the first view does not evict pending packs from memory | S6-OWN-WARM |
| G-O3 | the begin classifies by itself instead of using the view | S6-OWN-MID |
| G-O4 | a short index is dropped too | S6-OWN-SHORT |
| G-O5 | the begin deletes the damaged index | S6-OWN-PLAIN |
| G-O6 | the filter works only over a pending push | S6-OWN-PULL |
| G-O7 | the eviction works only for a pending push | S6-OWN-PULL (warm) |
| G-V1 | `check_root_body` skips one rule (one mutant each) | S6-BODY-VEC |
| G-V2 | a vanished root is dropped silently | S6-VIEW, S6-GATE |
| G-V3 | a short index is not a half | S6-VIEW, S6-HALVES |
| G-V4 | Rust ignores one member of `max` | S6-MAX, S6-LATE-NEWER |
| G-V5 | the shape is judged before `max` | S6-MAXFIRST |
| G-V6 | a new omitted reason without a version change | S6-FROZEN |
| G-V7 | `seen` keeps a future time | S6-SEEN-CLOCK |
| G-R1 | the 2 ancestors are counted by position, absent ones included | S6-RET |
| G-R2 | a root the pending record names is deleted | S6-RET |
| G-R3 | a malformed number counts as 1 | S6-RULES |
| G-R4 | `damaged-root` is judged before `delete-rules` | S6-RULES |
| G-R5 | S lowers or drops the number | S6-RULES-TS |
| G-R6 | rule (b) trusts a W that is only `known`, or has no known tree | S6-RET |
| G-M1 | only Ref tuples go into `live` | S6-MARK |
| G-M2 | every id text counts as a reference | S6-MARK, S6-GATE (open row) |
| G-M3 | an unreadable tree object has no children and does not set `unknown` | S6-MARK-FAIL, S6-GATE |
| G-M4 | roots of the delete set do not count although still present | S6-PRESENT |
| G-M5 | the body goes through a strict JSON string decoder | S6-MARK (surrogate rows) |
| G-M6 | an absent child of a kind 2 body is taken for a leaf (S6-I4) | S6-KNOWN, S6-LEAFGAP (b) |
| G-M7 | an absent bucket item sets `unknown` | S6-KNOWN, S6-LEAFGAP (a) |
| G-M8 | something newer found by the walk leaves the ages, or does not stop the sweep (one mutant each) | S6-MARK-FAIL |
| G-A1 | `give` runs twice in one session | S6-AGE |
| G-A2 | changed sizes keep the age | S6-AGE, S6-GC |
| G-A3 | ages are recorded only in the sweep | S6-AGE-FAIL |
| G-A4 | a damaged root leaves the ages of whole packs | S6-AGE-RESET (a) |
| G-A5 | a new top-level member in the record | S6-RECORD |
| G-A6 | the finding of this Sync completes its own wait | S6-WAIT, S6-AGE-SEQ |
| G-A7 | `due` is computed at the end of the Sync | S6-WAIT (30 h session) |
| G-A8 | the clean-up uses `firstSeen` alone | S6-WAIT, S6-CLEAN |
| G-A9 | no guard against a clock before the newest root | S6-CLOCK |
| G-A10 | only `unreadable` clears the ages, an absent tree object does not | S6-LATE-TREE, S6-AGE-RESET (b) |
| G-A11 | a record over the cap is refused instead of written without ages | S6-RECCAP |
| G-A12 | a ripe entry survives an absence | S6-ABSENCE, S6-AGE-SEQ |
| G-A13 | `lastCount` moves on SKIP | S6-SKIP (day 16), S6-AGE-SEQ |
| G-A14 | the clean-up ignores `lastCount` | S6-ABSENCE, S6-LASTCOUNT |
| G-A15 | a higher number only stops, T1 is missing | S6-RULES-AGE (a), (b), S6-AGE-SEQ |
| G-A16 | a missing or future `lastCount` passes as recent | S6-LASTCOUNT |
| G-A17 | a loss waits for the next record write | S6-LOSS, S6-RULES-AGE (e), S6-AGE-SEQ |
| G-A18 | SKIP leaves `due` filled (one mutant per reason) | S6-SKIP, S6-AGE-SEQ (assertion 3) |
| G-A19 | `no-head` is not asked when giving | S6-NOHEAD |
| G-A20 | `no-head` wants the base root itself to be present | S6-NOHEAD (pruned base) |
| G-A21a | `take` is skipped under `clock` | S6-SKIP, S6-USED (a), S6-RULES-AGE (f), S6-AGE-SEQ |
| G-A21b | `take` is skipped under `no-head` | S6-SKIP, S6-USED (a), S6-AGE-SEQ |
| G-A21c | the sweep's view 1 does not take | S6-USED (b), S6-RULES-AGE (d) |
| G-A21d | the clean list, or the clean apply, does not take (one mutant each) | S6-USED (d), S6-CLEAN-APPLY |
| G-A21e | `check_begin` does not take | S6-CHECK-RS |
| G-A22 | an entry stays when its key is no candidate any more | S6-AGE |
| G-A23a | a walk that ended early takes nothing | S6-SKIP, S6-MARK-FAIL, S6-AGE-SEQ |
| G-A23b | a walk that ended early takes every whole pack (option in the risks, off) | S6-SKIP |
| G-A24 | `ABSENCE_MS` is 7 days or less | S6-WEEKLY |
| G-A25 | the sweep, or the clean apply, unlinks after a failed record write (one mutant each) | S6-LOSS |
| G-A26 | an entry with other sizes survives a skipped Sync | S6-SKIP, S6-AGE-SEQ (run iv) |
| G-A27 | `recover` looks after its own cleanups | S6-USED (e) |
| G-A28 | a failed write clears the dirty mark, or the mark comes from comparing the map (one mutant each) | S6-LOSS; the first also S6-AGE-SEQ if `step` holds the mark |
| G-A29 | `take` runs under an E1 stop, or the close then writes (one mutant each) | S6-LATE-NEWER |
| G-A30 | a later successful write lifts the stop after a failed one | S6-LOSS |
| G-A31 | the loss is written after the unlinks | S6-LOSS (unlink seam) |
| G-G1 | the sweep trusts the stored entry and does not look again | S6-GC |
| G-G2 | the pins use `session.pending_packs` | S6-PINS |
| G-G3 | held targets are not pinned | S6-PINS |
| G-G4 | a missing `snapshots/` passes | S6-GATE |
| G-G5 | a gap at a bucket item or side does not hold half files | S6-HALVES, S6-LEAFGAP |
| G-G6 | `bad` is ignored in the walk | S6-GATE |
| G-G7 | a short index stops for ever | S6-ARRIVING |
| G-G8 | the `published` flag survives a begin or a failed verify | S6-FLAG |
| G-G9 | the sweep or clean-up uses the shared cache | S6-FRESH |
| G-G10 | the `.rtp` goes although its `.rti` could not | S6-GC |
| G-G11 | a lone `.rtp` counts as arriving | S6-ARRIVING |
| G-G12 | a ripe damaged index still stops | S6-INDEX-OLD |
| G-G13 | a ripe damaged index never stops, a gap or not | S6-INDEX-OLD |
| G-G14 | marker copies are not in the native gate | S6-LATE-NEWER |
| G-G15 | the sweep's view 2 does not take | S6-USED (c) |
| G-G16 | the reply does not name the sync behind `clock` | S6-GATE |
| G-C1 | base, target or choice root is offered | S6-CLEAN |
| G-C2 | packs are offered without a base root | S6-CLEAN |
| G-C3 | apply trusts the page's items | S6-CLEAN-APPLY |
| G-C4 | no second read before the move | S6-CLEAN-APPLY |
| G-C5 | a copy of an absent root is offered | S6-STRAY |
| G-C6 | strays of `keys/` or marker copies are listed | S6-STRAY |
| G-C7 | the clean-up takes R over the kept roots | S6-CLEAN-ALLROOTS |
| G-C8 | a clean-up session gives an age or moves `lastCount` | S6-CLEAN-APPLY |
| G-C9 | the move replaces an existing file | S6-ASIDE |
| G-C10 | the move reports success while the old name stays | S6-ASIDE |
| G-C11 | the clean list ignores `clock`, `io`, `vanished` or `record` (one mutant each) | S6-CLEAN |
| G-L1 | a failed log line stops or fails the deletes | S6-LOG |
| G-L2 | the name of a stray is written | S6-LOG |
| G-K1 | a check stops at the first good location | S6-CHECK-RS |
| G-K2 | `bad` is never cleared | S6-CHECK-RS |
| G-K3 | a locked pack counts as damaged | S6-CHECK-RS |
| G-K4 | an add beyond the limit is dropped | S6-BADFULL |
| G-K5 | an object not held is counted repaired | S6-CHECK |
| G-K6 | cancel still repairs | S6-CHECK-CANCEL |
| G-K7 | Check stops while a pull is pending | S6-CHECK-PENDING |
| G-K8 | the lists of Check come from `bad` | S6-BADFULL |
| G-K9 | one entry stop of Check is left out (one mutant each) | S6-CHECK-STOPS |
| G-K10 | a known bad place whose object is not live is forgotten | S6-CHECK-RS |
| G-K11 | `check_begin` gives an age or moves `lastCount` | S6-CHECK-RS |
| G-T1 | the call sits in `finishPush` | S6-ATTACH |
| G-T2 | an error of the sweep ends the run | S6-NOFAIL |
| G-T3 | a rejected body is still "arriving" | S6-LABEL |
| G-T4 | free space of the app folder is used | S6-LOWSPACE |
| G-T5 | the page flushes or sends all items | S6-CLEANFLOW |
| G-W1 | a reply field is renamed | S6-WIRE |

## Stages and files

One coder per stage, in order. Sizes are production / tests, INFERRED.

**PR 1, the native delete lifecycle and #2908 (`Closes #2908`; no caller in the app; opus-reviewer)**

| Stage | Content | Files | Size |
|---|---|---|---|
| 1a | Parts 1, 5 and 9 (number written, S): view fields, root body check with `max`, own packs fresh, begin filter; test roots completed | rs/view.rs, pack.rs, push.rs, base.rs, session.rs; sync/snapshotRoot.ts, syncSupersede.ts; tests_view, tests_push, tests_base, test_mem_sink; snapshotRoot.test.ts, syncSupersede.test.ts | 360 / 950 |
| 1b | Parts 2, 3 and 4 with the `delete-rules` stop; the record writer (cap, dirty mark, remembered failure). **First commit: the TypeScript shape test of S6-N1 (`tests/syncMarkShape.test.ts`), kept. Second: the pure functions with S6-AGE and S6-AGE-SEQ, before any caller.** The comments at `close_with` ("no record is written or created") and in `syncRun` ("Neither stop writes anything, the close included") become untrue when the page alone finds something newer after `recover` wrote a loss: say that no **later** write follows the stop | new rs/gc.rs, gc/mark.rs, retention.rs; base.rs, push.rs, session.rs, mod.rs, lib.rs; sync/syncRun.ts (comment only); new tests_mark and tests_age_seq (below gc), tests_gc, tests_retention; tests_session; syncVectors.test.ts, new syncMarkShape.test.ts | 815 / 1,870 |
| 1c | Part 6 native, `set_aside`, Part 10 | new rs/clean.rs, removed.rs; sink.rs, sink_desktop.rs, mod.rs, lib.rs; new tests_clean; tests_sink, test_mem_sink | 430 / 800 |
| 1d | wrappers, fake, vectors, S6-OWN-TS | sync/syncNative.ts, syncSession.ts; tests/syncNativeFake.ts, syncVectors.*, syncNative.test.ts, tests_vectors.rs | 160 / 660 |

**1b is two coder runs.** 1b1: the shape test, `take`, `may_count`, `give`, `is_due`, `step`, the record writer (cap, dirty mark, remembered failure) and `mark`, with S6-AGE, S6-AGE-SEQ, S6-MARK, S6-MARK-FAIL (the `Mark` half) and S6-KNOWN; nothing calls it. 1b2: `look_and_take`, `recover`, retention and the sweep with their folder tests. 1b1's mutants are seen to fail before 1b2 starts.

1a stands alone (it fixes #2908). 1b changes the live path only in `recover` and in the record writer. 1c and 1d add commands nobody calls. The fake answers the sweep and the clean-up from scripted replies; only Rust holds the rules. It does model Part 5, since `syncRun` depends on it.

**PR 2, the page half and all of Check and repair (`Closes #2586`; opus-reviewer)**

| Stage | Content | Files | Size |
|---|---|---|---|
| 2a | Part 7 native, the bound of `bad`, `folder` free bytes, wrappers, fake, vectors | new rs/check.rs; view.rs, pull.rs, mod.rs, lib.rs; sync/syncNative.ts, syncSession.ts; tests/syncNativeFake.ts, syncVectors.*; new tests_check | 310 / 680 |
| 2b | attach point, `did.sweep`, low space, the arriving label; clean-up flow | sync/syncRun.ts, syncPush.ts, syncCases.ts; new syncClean.ts; tests: syncRun, new syncSweep, syncClean | 180 / 550 |
| 2c | Check and repair flow, sandbox, DESIGN text, handoff with the S7 obligation | new sync/syncCheck.ts; syncPush.ts (`repairObjects`), devSyncSandbox.ts; new syncCheck.test.ts | 270 / 500 |

**PR 1's stage handoff says** that DESIGN sections 0.2 and 6 are amended by this plan until PR 2 lands their text, and names S6-I11 to S6-I16 as binding for later builds.

I found no strong reason against this split. Check and repair shares only `mark` and `BadSet` with the deletes. Until PR 2 the `incomplete` stop lacks one of its ways out, but nothing in the app sweeps before S7.

**Size:** about 2,525 production and 6,000 test lines, together about 8,500.

One Gate 1 for both, a Gate 2 for each PR.

## Risks and accepted limitations

- **Needs of other PCs are not visible.** Named row by row in the safety table; ruled by item 10. The only case without a repair is the held store of a PC that crashed inside one store write and then stayed away.
- **MC-16625 closes the gap after an absence only if the sync app has caught up a day later**, as ruled. An app that is still behind at the second Sync can lose another PC's data.
- **An absence of up to 8 days is not treated as one.** A finding from before it stands, so the first Sync after it can delete while the sync app is still behind. The value lies between two needs: below 7 days a weekly Sync would never free anything, and the ruling's example is two weeks.
- **What a view of this PC showed and the rule does not use** is exactly the list E1 to E4 in Part 3: a stop on a newer format or a second marker; a root seen only by a later look without a walk; a root listed before a walk that ended without reading it; a loss that could not be written before the session ended. Where the evidence came from a root, the pack goes only if that root also leaves before this PC's next whole walk; where it was a changed size under a failed write, only if the file has exactly its old sizes again. Own-tip repair covers what the other PC still holds.
- **Three options are off, because each only narrows one of these and nobody has counted what it would cost:** (1) a later look that lists a root no whole walk of the session covered drops the ages of whole packs (closes E2). (2) A walk that ended early drops every whole-pack age (closes E3); a PC that meets a vanished file at most wake-ups would then never free a pack. (3) The process remembers a loss it could not write and starts its next session without ages (narrows E4 to the end of the process). The PC rows and the real-client row count the causes; S6-AGE-SEQ has the views as switches.
- **Waiting can take long in a busy folder.** Every Sync that finds another PC's root before its tree pack drops the ages of all whole packs, so they need 8 days in a row without that. The same for a root that stays damaged or incomplete. This only delays; half files, temps and strays keep their ages. The sweep's reply shows it as `incomplete` with the sync's name.
- **A PC that always syncs right after a PC whose clock is ahead** answers `clock` each time and rarely counts. The other PC still cleans.
- **A PC that never syncs twice within 8 days** never frees anything by Sync alone, however long it runs. Its way out is a second Sync, or the clean-up, a day after a Sync; the clean-up says so.
- **What this PC saw is not what was.** A pack seen unused, then named and freed again while this PC did not look for at most 8 days, keeps its old age. A copy of the record that is at most 8 days old does the same. Own-tip repair covers it.
- **A half file can go in the Sync that removes the sync with the gap.** While a present sync misses an object, every half file stays. Keep mine over that sync removes it, the gap is gone, and a half file that is due goes, although it may have been the pack of the missing object. Its cover is the 7 days and 24 hours as a half file on this PC, as MC-16620 words it. This is not the case of AC3 or AC19, which are about whole packs.
- **A record that cannot be written stops cleaning** for that session, roots included. If the app's data folder stays unwritable, Sync itself fails with `io` at its next record write. The common form is one full disk that holds both the sync folder and the app's data: a clean-up that has an age to forget then answers `io` and frees nothing until a little local space is free, and failing Syncs store no ages. S7 must say it: free a little space on this PC first.
- **A clock that jumps forward and stays wrong** shortens the 7 days to the Sync after the jump and one more, 24 hours of that clock later. A clock set back by less than the time since the newest sync, then corrected, shortens them by that amount. A clock that is far back for one Sync costs every age (7 days more). Another PC whose clock runs ahead only delays this one: `clock` until that time has passed or that root has left. **A full folder plus such a sync frees nothing until the time has passed**, because the clean-up list is then empty and no push can make the root leave.
- **A full folder with a missing unit or tree object** still frees nothing: `incomplete`, and every way out must upload. A missing asset, inlay or side does not cause this; those are nearly all of the bytes. S7 must say it: free space in the cloud account first.
- **An unknown field of a workspace can look like a reference:** an array there that starts with a canonical id without a place in the folder, followed by two numbers. It does not arise by accident, and no app screen was found that writes one (S6-N1.md, not traced to the end). It deletes nothing wrongly. But `incomplete` then stands, every push writes the field again, and the message points at a device that cannot help. **This one state has no way out in the app** and is the one exception to R10; removing the field ends it. Moves aside still work. S7 can name it, by comparing with the page's own list (obligation 1).
- **The undo of a move has a limit** of 7 days (MC-16624), for a root's packs and for a moved index's own `.rtp`. Later, moving the file back may bring back a sync with missing data.
- **A sync app may send a move as delete plus upload.** The visible folder keeps the bytes for every PC. UNCERTAIN; row D13.
- **Damage no read has met** passes the gate: a leaf with a flipped byte counts as present until something reads it. Check and repair before that finds it.
- **The seconds between the last listing and the unlinks.** A root that arrives in them is not seen. It would have to reference packs that were unused for 7 days and a day more.
- **A replaced file of the same size** between the size check and the unlink is deleted. Names are random and written once.
- **A wholly bad pack** makes the next push upload its healthy objects too. It needs more than 2,048 damaged places.
- **An unmerged tip keeps its ancestors** until someone chooses. **A held stray** can stay for good; the user can delete it by hand. **A PC that never publishes never sweeps**; its clean-up works.
- **A PC on an older version under newer delete rules** never cleans until it is updated (ruled).
- **Cost:** `recover` reads every tree object once more per Sync (INFERRED: about 60 MB of bucket lists for 450,000 assets). If DIAG-4 is too slow, keep the result per **oid** in memory, never per file name and size, and never for the reads of a delete.

## Compatibility

- **`.bin`, `.rtb`, store2:** not touched, read or written.
- **Format `rts` v1:** one more member in `max`. No higher `rts`, no new file kind. Roots without the member stay ok.
- **An S5 build on the same folder:** accepts the member, ignores `risutanium-set-aside/`, sees fewer files and handles a missing root or object (safety table). It never cleans. Its superseding root copies the member as it stands.
- **An S5 build on the same record:** `gc`, `seen` and `bad` are free maps in it; no new top-level member (`deny_unknown_fields`). It keeps `gc` with `lastCount` as it is and does not move it. It drops a "wholly bad" mark, so it could reuse such a pack; no release holds that build.
- **MC-350** is not engaged: no release holds the sync folder (S6-size section 7, INHERITED).
- **Page API:** `view` and `recover` replies keep their shape; `pull_free` gains a member; `PushDeps.freeSpace` goes.

## Rewrite alternative

Not required: no verdict asks for one, and the split of the age rule changes one part of a plan that has no code yet. A folder in which each device writes a signed "I still need" file would make the needs of other PCs visible. It needs a format v2, the same waiting time for devices that never come back, and more files in every Sync. A delete in two steps through a holding folder is a smaller idea; decide it with the evidence of the real-client row. Until then every unlink of a pack goes through one function in `gc.rs`. Neither is recommended now.

## Design choices that are not rulings

A move aside waits as long as a delete, the absence rule included (one Sync more than the words of MC-16621 ask: a wrong move after an absence takes a healthy file from every PC). Newer delete rules stop the whole clean-up, moves included. Strays wait like unused data. R over the roots still present; ages at the start of a run; a short index is a half file; no knob for the times; dead space as a total; `runSeq` unused; the clock guard; `ABSENCE_MS` = 8 days; TAKE and GIVE, with DROP, SKIP and COUNT for the giving; the clean-up and Check take ages; a failed record write stops the unlinks of that session; `no-head` by name; losses written at once; the three options off. If recorded, each is a session disposition, not a product ruling.

## Premises

**REOPENED for this text (source at 5d45c6e31):**
- Dirty mark cleared before the write; a stopped session writes nothing; `discard` and a reload end a session without a write: rs/session.rs:317-356, 540-590. A failed `BaseLog::commit` leaves record and dirty mark as they were, a later commit starts from the session's copy: rs/push.rs:1012-1116. The pull's own record writes: rs/pull.rs:93-102, 180-202. One writer below all of them: rs/base.rs:1133-1140; one `BaseStore` per session (rs/session.rs:497), another one only to read foreign stages (rs/stage.rs:353).
- What a failed read keeps: `read_objects_within` drops its batch (rs/view.rs:645-725); `run_read_objects` and `run_leaf_head` keep `bad` (rs/view.rs:1057-1130); `read_object` opens one object (rs/pack.rs:205-209). So the planned walk can hand back a prefix.
- All callers that build a view: rs/view.rs:1038, rs/push.rs:1525. All page callers of `readView`: sync/syncRun.ts:281, syncPush.ts:431, syncPull.ts:499, pullRecovery.ts:266, syncSupersede.ts:33, devSyncSandbox.ts:106, 123. Native `recover` has one caller, `recoverPending` (sync/syncPush.ts:312-331), used by `syncRun` and `pushSnapshot`. `pullRun` outside tests is called by the sandbox only.
- `run_recover` lists the folder for its own cleanups and can end there with `io`: rs/push.rs:1728-1736. Entry kinds: rs/envelope.rs:306-321.
- `gc` is a free map, only made empty and carried: rs/base.rs:488-535. Writers of `seen`: rs/session.rs:233-265, rs/view.rs:187-206, 450-460. First look, recovery, `declined`: sync/syncRun.ts:259-314, 393-395; sync/syncSession.ts:90-125.

**REOPENED for earlier versions of this text, not again:**
- Base named by a root: sync/syncCases.ts:43-54, 356-400; cap of 256: sync/snapshotRoot.ts:21, 209. The label: sync/syncCases.ts:84-92.
- Root shape, `max` tolerance, order of the rules: sync/snapshotRoot.ts:180-260. S copies `max`: sync/syncSupersede.ts `publishSuperseding`. Rust's reading of a root: rs/push.rs `parse_root_body`, `stop_newer`, `publish_root`, `run_repair_begin`.
- Encoders: store2 `canonicalJson.ts` whole; sync/buckets.ts, portable.ts, syncView.ts, objectIds.ts, syncSides.ts; store2 `refsOf.ts`, `rows.ts`, `versions.ts`, `frame.ts` (16-byte header), `types.ts` and `schema.ts` (parent bodies, unknown members carried); `workspaceConfig.ts`.
- View, cache, `bad`, `seen`, `need`: rs/view.rs:80-500, 986-1054. Classification: rs/pack.rs:155-278, 491-518. Verify, recover, advance, pack closing: rs/push.rs:330-565, 1495-1800.
- Record: rs/base.rs:320-700, 1040-1160; `write` refuses above the cap. Session, close, discard: rs/session.rs:200-620. The reserve of a pull: sync/syncPull.ts:168-169, 606.
- Sink names and marker prefix: rs/sink.rs:20, 265-430. Page denies: src-tauri/capabilities/desktop.json:69-84. Label and constants: sync/syncCases.ts:40-92. Entry, look and rows: sync/syncRun.ts:150-320, 560-700. Own-tip repair: sync/syncPush.ts:1445-1531.
- Base behaviour of the RR rows is **traced, not run**: `verify_run` sets `ok = false` for `Pair::Damaged`; `begin_push` clones the packs of a prior push or pull; `view` serves a same-size cached index; `SeenMap::update` keeps a future `firstSeen`; `damaged_keys` skips `RootState::Ok`; `parse_root_body` reads no `max`; `classifyRoot` judges the shape before `max`; `unreadableOf` answers `arriving` for null sightings.

**INHERITED FROM SIZING:** no release holds the sync folder; Windows sharing refusals are retried, then `io`; the calibration of S5's size; client behaviour.

**INHERITED, checked in the Gate 1 rounds:** sink move and publish steps (rs/sink_desktop.rs), `repairOwnTip`'s callers, held stores, the walk by byte scan, #2908's paths.

**INHERITED FROM S6-N1.md:** `live` misses nothing on full trees of both layouts, run in TypeScript, not in Rust; the workspace fields.

**INHERITED FROM S6-advisor-r2.md, rerun by the orchestrator, not reviewed by anyone else:** the scratch model, its events and its reading of MC-16625 and AC3 in assertions 1 and 2. The reviewer should read those definitions, not trust the passes.

**UNCERTAIN:** how sync apps send a move, and whether they deliver deletes before new files (S6-I13, `no-head` and the absence rule assume that they may); an online-only file that reads as zeros instead of failing (it would look damaged; the 7 days, the confirm and the move instead of a delete are the cover); how often a walk ends early or a root arrives during a session.

## Open items

**Maintainer questions:** none.

**For S7 (wording, no decision here):** the confirm of the clean-up ("This PC cannot read these files. Another PC might. Let your sync app finish first. This changes the folder for every PC. You can undo a move for 7 days."); for `why:'body'` "written by another version of the app; update this PC first"; "nothing to free yet" from `waiting`; for `absence`, sync first and come back a day later, without a promise that something is free then; for `clock`, the device and time from `by`; one quiet line with the number of old syncs deleted; the full folder with a gap; for `elsewhere`, the way out when that PC is gone (item 18); never promise that a losing side can be got back.

**For the PR body (tell the maintainer, no question):**
1. After more than 8 days without a Sync that counted, the first Sync deletes no data; 8 days is the plan's number, not a ruling.
2. Moving an unreadable file aside waits as long as a delete (one Sync more than MC-16621 says).
3. Opening the clean-up can remove ages: if it sees that a file is used again, the waiting time for that file starts anew.
4. The half-file limitation (risks), inside MC-16620.
5. The rare cases E1 to E4 in which data can go although this PC once saw it needed; a PC that still has the data uploads it again.

**For the Orchestrator:** the kept shape test of S6-N1 lies outside the repository and has not run at its final place. At PR 1's Gate 2: whether DIAG-4 runs before or after the merge; and that S6-AGE-SEQ was seen to fail under each mutant that names it.

**Findings of this revision** (none blocks):
1. *Views missing in the advisor's list:* a first look that breaks off while indexes or roots are opened (now under E3), Check's later views and the sandbox's `roots`, `pull` and `recover` (now under E2). No view needs a fifth exception.
2. *`recover` can end with `io` in its own cleanups.* If the take came after them, a view that showed a pack in use would be lost. It comes before them (G-A27).
3. *`read_objects` cannot serve the walk:* one failing read drops the batch (Part 2).
4. *The advisor's acceptance point 2 cannot hold for G-A18 with its two assertions.* The changed model finds no violation for it. Assertion 3 closes that.
5. *S6-AGE-SEQ cannot kill a mutant in a shipped caller,* because its driver plays the caller. Driver switches show that the checker would see it; folder tests bind the callers.
6. *A take followed by a new entry of the same day can look like no change,* so the dirty mark must come from the take (found by the model).

## Finding dispositions

| Id | Disposition | Place |
|---|---|---|
| **H1** | ADDRESSED. Every walk takes, whatever `may_count` answers, before any unlink, and the loss is on disk first. All three closure tests are in | Part 3; Part 4; S6-I14, S6-I15; S6-SKIP, S6-USED (a), (b), S6-AGE-SEQ; G-A21a to e |
| N1 | ADDRESSED | R2, AC15, S6-I10, S6-ABSENCE, DESIGN 6, safety table |
| N2 | ADDRESSED | Part 3 "When a record write fails"; crash table; S6-LOSS; G-A28 |
| N3 | ADDRESSED | S6-LOSS counts the extra write inside `recover` |
| N4 | ADDRESSED, the rule is back | Part 3 `seen`; S6-SEEN-CLOCK; G-V7 |
| N5 | ADDRESSED, as E2 | "The age rule against stale views" |
| N6 | ADDRESSED | Part 2 "Something newer"; gate row `newer`; S6-MARK-FAIL; G-M8 |
| N7 | ADDRESSED, three rows | S6-RULES-AGE (f); S6-USED (c); S6-CLEAN |
| N8 | ADDRESSED | stage 1b |
| Advisory: PC after a PC whose clock is ahead | TAKEN | risks |

| Advisor change | Disposition |
|---|---|
| 1 TAKE and GIVE, T1 to T3 | TAKEN. Part 3 |
| 2 what an early-ended walk read | TAKEN as written. NEXT INVESTIGATION 1: **yes**, `mark` can hand it back, on one code path, if it reads object by object. Option 10 is not needed |
| 3 every caller of the walk takes | TAKEN. `look_and_take` is the only way to the walk; S6-I8, AC7, S6-CLEAN-APPLY |
| 4 the record stays dirty, `due` empty | TAKEN |
| 5 nothing unlinked after a failed write | TAKEN, for every record write of the session, clean-up included. S6-I16 |
| 6 one table of views, E1 to E4 | TAKEN |
| 7 S6-AGE-SEQ | TAKEN, with assertion 3 and driver switches (findings 4 and 5) |
| 8 tests and mutants | TAKEN. G-A21a to e, G-A23a and b, G-A25, G-A26 |
| 9, 10, 11 options | OFF, one sentence each in the risks |
| 12 N1 | TAKEN |
| 13 N2 | TAKEN by 4 and 5 |
| 14 N3 | TAKEN |
| 15 N4 | TAKEN |
| 16 N5 | TAKEN |
| 17 N6 | TAKEN |
| 18 N7 | TAKEN |
| 19 N8 | TAKEN |
| 20 advisory | TAKEN |
| 21 half files and a gap | TAKEN as text: safety table, risks, PR body. No mechanism |
| 22 sizes | TAKEN: +45 production, +320 test lines in 1b (INFERRED) |

Findings of rounds 1 and 2 were closed in round 3 (S6-gate1-r3.md); the mechanisms that closed them stand unchanged here, except that DROP's emptying is now T1.

## Changed sections

For a delta review against r3 (sha256 28133529bd77...). Sections not named are unchanged but for the removal of finding tags.

| Section | Change |
|---|---|
| Header, Summary | new text |
| Requirements; Refuted premises | R2, R12; three new rows, one tag removed |
| Part 2 | signature and `end`; what an early-ended walk hands back; `unknown`; something newer found by the walk |
| **Part 3** | **rewritten:** TAKE, GIVE, pure functions, views table, E1 to E4, failed writes. Same as before: entry shape, `lastCount`, rules 2 to 4, `ABSENCE_MS`, `due` at the start, pins, cap, `may_count`'s conditions and order |
| Part 4 | order of each step; retention and `io` after a failed write; gate rows `newer`, `clock`, `io` |
| Part 5 | order in a session, item 5 |
| Part 6 | first paragraph, "Which stops hold for all", reply |
| Part 7 | items 1 and 2 (the take) |
| Part 9 | one table cell |
| Safety table | retention, pack and clean-up rows; present root; `unknown`; absence; dedupe; new half-file row; higher number |
| Crash table | the rows from "after deletes" to "begin of #2908 after a failed loss write" |
| The age rule against stale views | six new rows, one corrected; the model |
| Invariants | I8, I10, I13 (wording), I14, I15; new I16 |
| DESIGN amendments | M14, M15, step 12, section 6 (ages, clean-up), size, S7 obligations |
| Acceptance scenarios | AC3, AC7, AC15, AC18 (wording); new AC19, AC20 |
| Required tests | S6-SEEN-CLOCK, S6-MARK-FAIL, S6-AGE, S6-ABSENCE, S6-SKIP, S6-RULES-AGE, S6-LOSS, S6-CLOCK, S6-GC, S6-LATE-NEWER, S6-CLEAN, S6-CLEAN-APPLY, S6-CHECK-RS; new S6-USED, S6-AGE-SEQ; D6 |
| Mutants | G-A21 and G-A23 split; new G-V7, G-M8, G-A25 to G-A31, G-K11; reworded G-M3, G-M7, G-A1, G-A13, G-A15, G-A19, G-G15, G-C8, G-C11 |
| Stages, Risks, Design choices, Premises, Open items | stage 1b, sizes; E1 to E4, options, new risks; reopened sources; PR-body notes, findings |

## Corrections after Gate 1 round 4 ([EDITORIAL])

T1 (Part 3 exceptions, risks), T2 (model table), T3 (run (v) of S6-AGE-SEQ), T4 (`step`'s answer, failed writes rule 2), T5 (PR-body item 5), T6 (risk of a full local disk) are taken as S6-gate1-r4.md words them; its two advisories too (1b in two runs, the meaning of "on disk"). Checked by the orchestrator against the diff.
