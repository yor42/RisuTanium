STATUS: PLAN READY

# PLAN-S4b r3a: sync folder pull, commit and replacing phase, desktop first (#2584, #410 stage S4b)

**[r3a]** Editorial pass after Gate 1 r3 `[EDITORIAL]` (`%TEMP%\sync4b\gate1-r3.md`: E3-1..E3-9 incl. the DS19 conflict, and
advisories A3-1/A3-2). No mechanism change. Text changed in r3a is marked **[r3a]**; the r3 markers are kept (r3 is the base of
r3a). Gate 1 has passed. MC-15736 (three commits) is applied in "Commit map".

Designer plan, 2026-12-23, r3 after Gate 1 r2 `[REJECT]` (`%TEMP%\sync4b\gate1-r2.md`: G2-1, G2-2, E-A..E-G), the second
consecutive substantive reject; the flush mechanism is reconsidered, not extended. Worktree `.claude/worktrees/sync4b` at
origin/main 57fe2a5ae. Read-only; this file is the only write. D = `Agents/stages/410/DESIGN.md`, P4a = `PLAN-S4a.md`, H4a =
`S4a_HANDOFF.md`, H4af = `S4A_FOLLOWUPS_HANDOFF.md`. Ids kept from r2. Text changed in r3 is marked **[r3]**; the r2 markers
are removed (r2's text is the base of r3).

**[r3a] SIZE (MC-15736, scope cut, amends MC-15733): one PR, three commits, each with its own Gate 2.** S4b-1 native about
1,650 lines (trigger 2,475); S4b-D power-cut safety layer about 1,520 (trigger 2,400); S4b-2 TS sync steps about 5,280
(trigger 7,800). Against MC-15736's estimates (1,650 / 1,600 / 5,200) one item moves: the fake's power-loss model (about 80
lines) goes to S4b-2 with its first consumer (S4b-FLUSHORDER), so S4b-D is testable on its own. The r3a test additions (E3-2,
E3-4, E3-5) add about 60 lines across S4b-D and S4b-2, inside both triggers. Passing a trigger stops and asks (MC-15736). No
open questions; implementation may start, in commit order S4b-1, S4b-D, S4b-2 ("Commit map").

## Summary

1. S4b continues `pullRun` after `pullPrepare` in the same busy entry and session (H4a:43): b1 plan, **[r3]** W1 pre-commit
   flush, b2 flush and hold, b3 re-checks, b4 `committing`, b5 one carry commit, b6 `landed`, b7 replacing writes, **[r3]** W2
   pre-advance flush, b8 base, b9 finish; recovery r1-r4 (D 5.3 step 9) and the landed-page rule (D:373). No store2 API change.
2. **[r3] One durability rule (DR) replaces r2's per-writer N24 calls.** One pure function `pullWriteSet` derives the pull's
   whole write set from the plan and the durable record; one native command N24 (`pull_flush`) flushes every listed file, every
   directory from its parent up to the store root, and the whole `derived/chromemory-vectors/` subtree (created and removed
   `<seg>/` folders included). It runs at the only two record writes from which N21 can follow: before N16 (S4a's additive
   writes) and before N21 (S4b's replacing writes). Any entry not answered `flushed` means N16 or N21 is not written.
3. **[r3]** A record member `flushOwed` (set by `pull_drop`, cleared by N21) makes writes of an earlier, dropped pull run part of
   the next pull's set, so the "every pull-written key N21 vouches for is flushed" rule holds across runs by construction.
4. **[r3]** MC-15734's premise ("Files, inlays and ChroMemory vectors are flushed and are not affected") is made true by r3
   (section "MC-15734 premise check"); no re-ask is needed for it. E-A..E-G closed. **[r3a]** Q7 answered by MC-15736 (three
   commits, "Commit map"); Gate 1 r3 raised no maintainer question.

## Requirements and scope

In scope (D:480): hold after the additive phase; re-checks; 4b; definite-refusal clear incl. A-4; carry commit; `landed`;
replacing writes from the stage with the inlay `preOid` re-check; `sideStarted`; base; the three-phase predicate with the
neutral and mixed asks (as outcomes); landed-page rule; G-s. Obligations: B1-B5, B7, B8, C6 in S4-EQ, A-1 unit half (B3,
MC-15730), A-4, landed-page rule, S4a-2 notes (decisionBaseOf parity, `deps.noteAndSettle`, `PullDeps extends PushDeps`).
**[r3]** Durability before every base advance of every file and directory entry the pull wrote (G2-1), on the byte store.

Out: case classification, recorded choices, ask actions (S5); retention/GC (S6); copy, cards, locales, page caller (S7);
Android; post-commit re-stage (MC-15732, #2798); **[r3]** browser-side side stores reverted by a power cut (MC-15734, scope
cut, #2806: S4b's accepted limitation); the durability of ordinary app writes and of push base advances (not pull writes).

Constraints: no static import of `platform.ts` or `rtbRestoreHold.ts` in node-run modules (hold, guarded committer, busy-abort
test and `commitDurable` are injected deps); `src/styles.css` untouched; no folder read after step 3; push refuses over any pull
pending (N2); `run_recover` stays push-only except stage reclaim.

### Obligation map

| Obl. | Step | Row | Mutant |
|---|---|---|---|
| B1 flush, hold, re-check; `committing`, `landed`; base; predicate | b2-b8, r1-r4 | S4-HOLD, S4-HOLDLATE, S4-AUTHBASE, S4-INTERRUPT | M23, M25, M73, M86, MB1a-e, MB3a-c |
| B2 full `decodeFrame` of every staged leaf | b1 rule 2 | S4b-B2 | MB34, MB66 |
| B3 unit half of A-1 (MC-15730), MC-15735 | b1 rule 4, result `omittedUnits` | S4-EQ, S4-INTERRUPT(k), **[r3]** (k2) | MB47, MB73, MB74, **[r3]** MB78 |
| B4 resume classifies again | r2 | S4-INTERRUPT(a) | M74, MB52 |
| B5 carried leaf checked when read | b1 rule 3 (never read, R5) | S4-ONE | M11 |
| B7 folder made after the probe | r2 re-probes | S4-INTERRUPT(b) | (S4a MA67) |
| B8 resume re-append is a no-op | r2 drop + fresh begin | S4-INTERRUPT(a) | MB52 |
| C6 in S4-EQ; A-1 decision-time values | b1 rule 5 | S4-EQ, S4b-A1 | MB31-MB33 |
| A-4 wrapped refusal | b5, T22 | S4-INTERRUPT(i) | MB24, MB25 |
| landed-page rule (D:373) | b0, r2.0 | S4b-LANDEDPAGE | MB37, MB38, MB60 |
| G-s (MC-15731, MC-15732) | b7, r4 | S4b-GS | MB6a-c, MB41, MB42, MB53, MB62 |
| commit durable before `landed` (I23) | b5, r3 | S4b-COMMITMAP, S4b-COMMITDURABLE, S4-INTERRUPT(f2) | MB55, MB56, **[r3]** MB89 |
| **[r3]** DR: every pull-written file and directory entry flushed before N16/N21 | W1, W2, N24, `flushOwed` | S4b-FLUSHORDER, S4b-WRITESET, S4b-FLUSHOWED, S4b-FLUSHFAIL, S4b-FLUSH-*, S4b-VEC-FLUSH, **[r3a]** S4b-FLUSHOWED-R, S4b-FLUSHBATCH, S4b-WSET | MB11a-t, MB57, MB58, MB59a-f, MB76, MB79, MB80-MB87 (MB83a-d), MB90 **[r3a]** |
| decisionBaseOf parity | b3 rule 1 | S4b-PARITY | MB35 |
| `deps.noteAndSettle` | b7 rule 1 | S4-NOTE | M26 |
| `PullDeps extends PushDeps` | Expected files | `pnpm check` | - |

## Approach and stages

b0 Landed-page gate (D:373). Module flag `pageHoldsLandedPull()` in `pullCommit.ts`, set when a hold is kept closed (a
non-definite b5 outcome, b6 onward). `pullRun` and `pushSnapshot` check it before `withBusy` and before their own `flush`
(syncPull.ts:175-176) and stop `restart`. Recovery takes no flush and no hold. In a landed page r3's `pull_uncommit`, r3's
`pull_landed`, and r4 (writes, W2, b8, b9) are allowed; r2's resume is not (rule r2.0).

b1 Commit plan, no hold (new `pullCommit.ts`, pure over its inputs plus `stage_read`):
1. Read every target parent and every fetched leaf from the stage (`stage_read`, N8). Statuses T20.
2. Every fetched leaf frame passes full `decodeFrame` (B2); parents parse by unit type (`readUnit`, restoreBuild.ts:105-111).
   A parent that does not parse: T20 `damaged`/`invalid`.
3. Build the request like `planRestore` (restoreBuild.ts:181-268), except a target leaf whose oid is in `build.portable.sources`
   as kind `leaf` is carried by its local key, never read or written; every other leaf is a new unit (stage plaintext); every
   parent is re-encoded with `withReplacedRefs`; the manifest adds `seq`, `createdAt`, `req` = `unionReq(...)` and
   `fixed.legacyKeep` (portable.ts:223-227). "Local" is the decision-time manifest under `prepared.base.currentKey` (b3.1's
   `seq` re-check proves it current). `carry = {from: prepared.base.currentKey, units: carried}`.
4. Omitted unit refs (MC-15730): the target tree is committed as is; predicted post-pull manifest oid = `target.manifestOid`.
   `omittedUnits` = the `kind: 'unit'` entries of `prepared.tree.omitted` (snapshotRoot.ts:27-31), into the result (b9, r4).
5. `baseStateAfter` (D 0.4 with C6, A-1): `localState`-form digest over rule 4's manifest oid; the target's asset and inlay
   bucket items; each target-omitted asset/inlay ref at its `pre.omitted` oid and decision-time size; sides: the target's map for
   synced ids, plus each synced id omitted or in neither map at `pre.sides[id]` (`unreadable` -> sentinel).
   Every b1 stop keeps the pending pull and the stage and replaces nothing; close per T0.

**[r3] W1 Pre-commit flush, no hold.** `flushWriteSet(pullWriteSet(...).pre)` (DR below). **[r3a] (E3-3)** The `flushOwed`
input is read with `readBase` (baseRecord.ts:198) at W1, as `post` is read at W2: a fresh read after any r2 `pull_drop`, never
a value cached from before the drop (not the 1.1 read of a `prepare` that ran before the drop). All entries `flushed`: go on to b2.
Any other answer: stop `flush-failed` naming the refs (count, first refs), N16 not written, nothing held, pending and stage kept
(K20 class: the next Sync reaches r2). A command code: T23, same frame.

b2 Hold. `deps.flush()`, then `deps.acquireHold(busy)`. Statuses T21. b2-b4 run in one `try/finally` whose `finally` calls
`release(false)` unless b5 was entered (`release` idempotent, rtbRestoreHold.ts:88-92); a throw there is T29.

b3 Re-checks under the hold (rtbRestoreInstall.ts:300-327 order):
1. `deps.committer.readCommit()`; `authoritativeOf(prepared.base, read)` (`seq` only). Moved: `saved`; unreadable:
   `store-damaged` (T27).
2. Re-hash every synced side (`buildSide`) against `pre.sides`, every replacing asset/inlay (`localOidOf`) against its `preOid`.
   Any other value: stop `changed` naming the refs.
3. `hold.guard.check()`; decline: `guard-declined`.

b4 `pull_committing({baseState: baseStateAfter, lineage: root.lineage, omittedList: root.omitted.list})` (N16). A failed write
leaves the record unchanged: stop with its code, `release(false)`. (Advisory "N16 answer lost": not adopted, see Finding
dispositions.)

b5 Commit: `deps.guardCommitter(deps.committer, hold.busy).commit(read, {newUnits, build, label:'import', force:true, carry})`.
Never `commitStreamed`; no approval clears (I8). Outcome map T22. `committed` goes to b6 only when `deps.commitDurable(flushed)`
answers true. **[r3] (E-B)** precedent form, independent of tracker state (bootDispatch.ts:476-480): `flushed === true` -> true;
else `session.reflush === null` (not a Tauri page, session.ts:296-298) -> true; else `(await reflushTopLevel(session.backend)).ok`.
Binding rule: `commitDurable` and `committer` are built by one factory from one `Store2Session` (`pullCommitDepsOf(session)` in
`pullCommit.ts`); S7 wires the page through that factory only (O-S7-2). False: non-definite (`committing` and hold kept, b0
flag, stop `unconfirmed`); r3 decides after the next boot's own re-flush.

b6 `pull_landed()` (N18) at once. A failed write: hold kept, stop `unconfirmed` (r3 decides).

b7 Replacing writes, from the stage only (M62); failures, skips and not-started items collected. Assets and inlays: every item
attempted (each write atomic). Sides: the loop stops at the first side whose result is not `ok` without skips, so `sideStarted`
names the only side that can be partial (M11).
1. Assets (key order): `deps.noteAndSettle(key)`, `store.openWriter(key)` fed from `stage_read`, `finish()` with no final key.
2. Inlays: under `withInlayLock(id)` re-check `localOidOf` against `preOid` (recovery: the r4 expected value); mismatch: skip,
   name (G-m next run); else `writeAppInlay`.
3. Sides (`SYNCED_SIDE_IDS` order): `pull_side_started(id)` (N19) durable, then `applySideAction({kind:'restore', id})` with a
   body reader over `stage_read`. Results T24. Any result other than `ok` without skips: failed item, loop ends, remaining sides
   "not started".
4. A stage read failing after the commit (T20b): failed item, cause `io` naming the oid (MC-15732).
5. **[r3]** No per-item flush (r2's per-writer N24 calls are removed; W2 covers them).
6. Any failed, skipped or not-started item: recovery mode counts each failed item with N20 (M17; in-run not counted, D:120).
   Stop `io` when a failed item's cause is a stage read, otherwise `replace-failed`; both list the items; hold kept; base not
   advanced; W2 is not run.

**[r3] W2 Pre-advance flush, under the landed hold.** Runs only when b7 (or r4's writes) ended with no failed, skipped or
not-started item. `flushWriteSet(pullWriteSet(...).post)`. All `flushed`: b8. Any other answer: each affected replacing item is a
failed item, cause `flush`; stop `replace-failed`; recovery counts it with N20 (G-s offer at 2); hold kept; base not advanced. A
command code: T23 (hold kept).

b8 `pull_advance({table})` (N21): the table is `encodeSyncTable(buildPortable(oldTable).table)` over the committed store (must
hold the new tails, D:220). Rust takes `state` from `pending.baseState`, `manifestOid` from `pending.target`, `lineage` from
`pending.lineage`, **[r3]** and clears `flushOwed` in the same record write. A `PortableError` stops with its code: landed kept,
base not advanced (T30). N21 drops the pending's inherited `packs` (E8).

b9 `deps.finishLanded()`: in-run `release(true)`, mark the reload app-initiated, reload (rtbRestoreFinish.ts:219-246 without its
side step). Recovery: mark and reload only. Result `pulled` with `omittedUnits`.

### [r3] The durability rule (DR) and the write set

DR: N16 is written only after every entry of `W.pre` answered `flushed`; N21 is written only after every entry of `W.post`
answered `flushed`. An entry is a file key or the vector tree; "flushed" means the file's data (or every file and directory in
the tree) and every directory from its parent up to and including the app data root are synced (N24).

`pullWriteSet({items, replacing, flushOwed, readInlayBody})` in new pure module `pullWriteSet.ts` (no store writes; reads inlay
meta through the injected `readInlayBody(id)` = `readAppInlayRecord(id).body`, inlayStore.ts:231-233):
- `pre` from `prepared.items` (in-run only; S4a's plan, syncPull.ts:124-137, 500-513): every asset item with `cls === 'additive'`
  (key = ref), every inlay item with `cls === 'additive'` (meta key `inlayMetaKey(id)` and the current body key), and, when
  `flushOwed` (**[r3a]** the value of the `readBase` at W1, E3-3), every asset and inlay item with `cls === 'equal'` the same
  way. Items moved to replacing in step 3 have
  `cls === 'replacing'` and belong to `post`.
- `post` from the durable record's `pending.replacing` (read with `readBase` at W2, in-run and in r4 alike; S4a appends every
  replacing item there, M8): asset -> key; inlay -> meta key and current body key; side `chromemory-vectors` -> the tree
  `derived/chromemory-vectors/` (VECTORS_KEY_PREFIX, sideStoreConfig.ts:32); other synced sides -> none (browser-side, MC-15734).
- Deletions the pull makes are covered through directories: an inlay rewrite deletes its old body in `inlays/` (inlayStore.ts:
  337-349), flushed as the parent of the meta key; the vector clear deletes keys and folders (sideStores.ts:337-366), flushed by
  the tree entry; an asset replaced by rename (`finish`) is persisted by its parent's flush.

Why two points and not one before N21 (deviation from the orchestrator's "one step before N21", argued; **[r3a]** reasons
corrected per E3-6): power loss after N16 and before N21 could leave an additive file zero-filled, and r4 never re-checks
additive items (D:420 and M8 record only `replacing`). The record holds no additive list, and a list of every target asset and
inlay key would not fit it at the maintainer's scale (451,832 assets, D:16) under the 8 MiB record cap (`BASE_READ_CAP`,
base.rs:56, 612; `PULL_LIST_CAP` is 1 << 20 entries, base.rs:61, and is not the binding limit). r4 could rebuild a superset of
the additive set from the staged tree (the stage holds every tree object, syncPull.ts:611-626), but a single flush point before
N21 would then sync every target asset and inlay key on every pull (the R12(a) cost). So the additive part is made durable
before the first record write that can lead to N21, which is N16. W1 and W2 are one rule, one function and one command at those
two writes.

Coverage by construction. Every write a pull makes goes through one of five writers, each keyed by an item in one half of W:
(1) S4a additive asset writer (key = additive item's ref; its temp `incoming-*` key is renamed onto it, syncPull.ts:820-825),
(2) S4a additive inlay `writeAppInlay` (additive item), (3) b7 replacing asset writer, (4) b7 `writeAppInlay` for replacing
inlays (both `pending.replacing`), (5) b7 side restore (the vector side is the only byte-store side; its writes stay under
VECTORS_KEY_PREFIX). Writes of an earlier run of this pull lineage are either re-made by this run (still additive or replacing)
or found `equal`; an earlier run can only end without N21 through `drop_pull` (the only clear of a non-committing pull pending,
base.rs:482-489; N17 leaves the pending; N21 is the other clear), and `drop_pull` sets `flushOwed`, so the next W1 also lists the
`equal` items. N21 clears it after its run's W1 listed them. Keys N21 vouches for that no pull wrote (target-omitted refs at
their pre values; this PC's own earlier app writes) are outside DR.
**[r3a]** Also outside DR, as named limitations (Gate 1 r3):
- A3-1: a dropped run followed by a run for a different target. N21 clears `flushOwed` without flushing the dropped run's files
  that target does not name; a later target that names them vouches them as `equal` without a flush. It matters only with power
  loss inside the OS write-back window after that later N21. Keeping `flushOwed` until a full-library flush is not worth its cost.
- A3-2: a push after a drop in `all` referenced mode (syncPush.ts:557-558, 587-589) vouches the dropped run's unflushed additive
  files in the push's base. Push base advances are out of scope; same window as A3-1.
- E3-7: power loss before W1 (K35b): hash-named additive assets left zero-filled at full size are `equal` by size, so W1 flushes
  the damaged bytes and N21 vouches them. This is the app-wide hash-name trust model, not a pull-write gap.
The guard for this rule is S4b-WRITESET: a recording store logs every key written, renamed or deleted and every directory
created or removed during whole pulls; the row fails if any logged event is not covered by an N24 entry answered `flushed`
before the next N16 (pre-commit events) or N21 (post-commit events). A writer added later outside W fails it (MB90).

### Native seam contract (PR1, new lines; N1-N15 of P4a:424-440 kept)

Every new command runs `stop_stale` first (pull.rs:61-79; nothing written) and writes through `write_record` (pull.rs:83-89).
Shared cases: `rust.s4b.decisions` and **[r3]** `rust.s4b.replies` in `syncVectors.json`, MC-15348 layout rules.

| id | command, input state -> answer | Rust pin | fake | shared case |
|---|---|---|---|---|
| N5 **[r3]** amended | `pull_drop()`: as S4a, plus `flushOwed: true` in the same record write | S4b-FLUSHOWED-R; MB82 | `pullDrop` | DS22, **[r3a]** DS22b; the post-`pullDrop` records of DS4-DS6 in `rust.s4a` (DS19 rule) |
| N16 | `pull_committing({baseState, lineage, omittedList})`: pull pending, `!committing`, `!landed` -> one write `committing:true` + the three members. No pull pending, `committing`, or `landed` -> `order`; body not JSON, `baseState` not a token, `lineage` over 256 or a bad id, `omittedList` neither null nor a token -> `bad-request` | S4b-COMMITTING; MB1a-e | `pullCommitting` | DS14, DS15 |
| N17 | `pull_uncommit()`: `committing && !landed` -> `committing:false`, members cleared; `!committing` or `landed` -> `order` | S4b-UNCOMMIT; MB3a-c | fake | DS15, DS16 |
| N18 | `pull_landed()`: `committing && !landed` -> `landed:true`; already `landed` -> ok, nothing written; `!committing` -> `order` | S4b-LANDED; MB4a-b | fake | DS15, DS16 |
| N19 | `pull_side_started(id)`: `landed`, synced-side id -> `sideStarted: id`; not landed -> `order`; bad id -> `bad-request` | S4b-SIDESTARTED; MB5a-b | fake | DS16 |
| N20 | `pull_item_failed({kind, ref})`: `landed`, entry exists -> `failed` + 1 (saturating); no entry -> `internal`; not landed -> `order` | S4b-FAILED; MB6a-c | fake | DS16, DS17 |
| N21 | `pull_advance({table})`: `landed` -> table file (next gen) durable, one record write: base `{snapId, state: pending.baseState, manifestOid, lineage, tableGen, tableCheck}`, pending cleared, **[r3]** `flushOwed` cleared; then stage deleted, old gen cleaned (base.rs:753 pattern). Not landed -> `order`; `baseState` absent -> `internal`; bad table -> `bad-request` | S4b-ADVANCE; MB7a-f | fake | DS16, DS18 |
| N22 | reader: `sideStarted` absent or `false` -> null; a side id -> that id; `true` -> `base-damaged`, kept (E5); `replacing[i].failed` default 0, omitted at 0; `lineage`, `omittedList` default absent; **[r3]** `flushOwed` absent -> false, `true` -> true, `false` (written by no build) -> read as false; push records byte-identical | S4b-LENIENT, S4a-PUSHREC; MB10a-d | `parsePending`, `parseBase` | `rust.s4b.replies.baseRead` |
| N23 | N2/N3 over the new pull states: push `pull-pending`; `recover` `none`, stage kept | S4b-PUSHGATE (guard) | existing | DS14-DS18 |
| **[r3]** N24 | `pull_flush(body)`, see below | S4b-FLUSH-*; MB11a-t **[r3a]** | `pullFlush` | `rust.s4b.replies.flush`, `rust.s4b.flushPlan`, DS14, DS16 |

**[r3] N24 `pull_flush`.** Body as the probe (pull.rs:405-422): per entry a `u32le` length and the UTF-8 key. Reply: one byte per
entry in request order, `flushed`/`absent`/`failed` (byte values fixed by the coder, frozen by `rust.s4b.replies.flush`).
Branches, each a Rust row and a mutant:
1. No pull pending (any phase) -> `order` (MB11d). A push pending -> `order`.
2. Body over `PROBE_BODY_CAP` (MB11e), more than `MAX_REQUEST_OIDS` entries (MB11f), a key over `KEY_CAP` (**[r3a]** MB11s)
   or not UTF-8 (**[r3a]** MB11t) -> `bad-request`, nothing touched.
3. An entry that is neither a file key under `assets/`, `inlays/m-`, `inlays/b-`, `derived/chromemory-vectors/` (MB11a) nor
   exactly the tree `derived/chromemory-vectors/` (MB11h: another tree accepted) -> `bad-request`; a file key `asset_path`
   (push.rs:817-822) or `resolve_addressable` (chunked_io.rs:301) refuses -> `bad-request` (MB11g).
4. File key: `symlink_metadata` of the final component: not found -> `absent`, nothing synced (MB11c: answered `flushed`); not a
   regular file (a folder or a link) -> `failed` (MB11i); `FileOps::sync_file` error -> `failed` (MB11j). (E-F: the final
   component is never a link; an intermediate link is followed by the open, which only flushes.)
5. Ancestors of a file key: `sync_dir` on its parent and every directory above it up to and including the app data root, each
   distinct directory once per call, in the order of `flush_plan`. An error at the parent (MB11b) or at any higher level (MB11l)
   -> `failed`; a level skipped (MB11k: only the parent synced) is caught by the Faulty op log. A key under a directory whose
   sync failed earlier in the call -> `failed` (memo, MB11p).
6. Tree entry: walk `derived/chromemory-vectors/` with `symlink_metadata` (links are neither followed nor synced; MB11m: a link
   followed); `sync_file` every regular file, `sync_dir` every directory bottom-up, then the tree directory and its ancestors to
   the root. Any error -> `failed` (MB11n); an inner directory not synced (MB11o) caught by the op log. Tree absent: sync the
   nearest existing ancestor and every directory above it -> `flushed` (a removed tree is durable once its parent is; MB11q:
   ancestor not synced).
7. Writes no record. Reply bytes in request order (MB11r: two statuses swapped, caught by `rust.s4b.replies.flush`).
`flush_plan(entries)` is a pure Rust function (the ordered list of syncs for a request over a given tree); the TS fake
implements the same function and both are checked against `rust.s4b.flushPlan` (parity of the fake's power-loss model). The TS
wrapper `pullFlush(token, entries)` batches by `MAX_REQUEST_OIDS` and `PROBE_BODY_CAP` like the probe (E-D; tests_pull.rs:1106).

Decision states (real commands from DS4 of P4a:455): DS14 DS4 + N16; DS15 DS14 + N17; DS16 DS14 + N18 + N19 `side.iris`; DS17
DS16 + N20 twice; DS18 DS16 + N21; DS20 DS16 + record last byte cut; DS19 the frozen S4a record hex in `rust.s4b.frozen` (six
`"sideStarted":false` records from S4a's real `begin_pull`, MC-329); DS21 DS16 with a hand-made `sideStarted:true`. **[r3]** DS22
DS4 + N5 (record with `flushOwed:true`); **[r3a]** DS22b DS22 + a fresh `pull_begin` + `pull_add_replacing` (`flushOwed:true`
still, E3-2); DS23 DS22b + N16 + N18 + N21 (`flushOwed` gone). DS14-DS21 come with S4b-1; DS22, DS22b and DS23 with S4b-D.

**[r3a] DS19 regeneration rule (E3-1; replaces r3's "only that member may change").** `rust.s4a` is regenerated with
`SYNC_VECTORS_WRITE=1` once in S4b-1 and once in S4b-D. Each Gate 2 reviews the diff decoded: every case's answers and named
records decoded to record JSON and compared with the predecessor commit's file, not as raw hex.
- S4b-1: only the `sideStarted` member may change (to S4a's `false` form).
- S4b-D: only the post-`pullDrop` records may change. At 57fe2a5ae DS4 and DS6 name record 2 and DS5 names record 6 as their
  `pullDrop` result (decoded this session); each such record gains `"flushOwed":true` and nothing else. Record 2 is also named by
  other cases, so the producer's `records` table may gain entries and its indices may shift; every other decoded case value stays
  identical. The same rule covers any `pullDrop` answer S4b-1 put in `rust.s4b`.
- Any other change is a Gate 2 finding.

### Status tables (PR2)

Close rule T0 kept. One mapped-wrong mutant per reachable non-ok status, applied one at a time; an unreachable status carries
its reason and no mutant.

| T | source (step) | status -> outcome | row arm | mutant |
|---|---|---|---|---|
| T20 | `stage_read` (b1) | ok -> go on; `missing`/`damaged`/`io` -> `io` naming the oid, pending and stage kept | S4b-STAGEPLAN | MB48a-c |
| | `decodeFrame`, `readUnit` (b1.2) | `too-new` -> `newer` (discard); `damaged` or an unparsable parent -> `damaged`/`invalid` | S4b-B2 | MB34, MB49, MB66 |
| T20b | `stage_read` after b5 (b7, r4) | ok -> write; `missing`/`damaged`/`io` -> failed item, cause `io` (MC-15732), counted by N20 in recovery | S4b-STAGEPOST, S4b-GS stage arm | MB62, MB63 |
| T21 | hold (b2) | held -> b3; throw -> T29. `refused`/`declined` unreachable on Tauri (rtbRestoreHold.ts:54-78 only when `!isTauri`), no arm | - | - |
| T22 | commit (b5) | `committed` and durable -> b6; `committed` not durable -> `unconfirmed`, committing and hold kept; `refused` -> definite, `saved` for `base-unnamed`, else `refused`; busy abort raw or wrapped -> definite, `busy`; `conflict`, `unknown`, `failed`, `abandoned`, other throw -> committing and hold kept, `unconfirmed`. Definite: N17 then `release(false)` | S4b-COMMITMAP, S4-INTERRUPT(i) | MB20-MB25, MB55, MB75 |
| T23 | N16-N21, N24 codes | `order`/`internal`/`io`/`busy`/`session-gone`/`bad-request` pass through; before b5, at W1 and after a definite refusal `release(false)` (W1: nothing held); after a non-definite outcome and from b6 (W2 included) the hold is kept | S4b-NATIVEMAP | MB51 |
| T24 | `applySideAction` restore (b7.3) | `ok` no skip -> done; `ok` with skips (**[r3]** `foreign-folder` skips of the vector side included, sideStores.ts:378-380: a failed item under MC-15731), `malformed`, `changed`, `write-failed` clear or write, a body read failure, **[r3]** a throw from `applySideAction` or the body reader -> failed item, loop ends. `omitted`/`newer`/`absent` unreachable for `restore` (sideStores.ts:669-697) | S4b-SIDERESULT | MB46a-f, **[r3]** MB46g |
| T25 | asset/inlay writes (b7) | writer/`finish` reject, `writeAppInlay` reject (**[r3]** a throw included) -> failed item; inlay `preOid` mismatch -> skipped | S4-INLAYRECHECK, S4b-WRITEFAIL | M95, MB27 |
| T26 | recovery (r1-r4) | as r1-r4 | S4-INTERRUPT(a-l), S4-SIDEEDIT | M74, M84-M87, M76, MB40, MB43, MB54, MB68-MB70 |
| T27 | b3 checks | `seq` moved -> `saved`; unreadable commit key -> `store-damaged`; changed -> `changed`; decline -> `guard-declined` | S4-AUTHBASE, S4-HOLDLATE, S4-GUARD | M24, M25, M73, MB36, MB67 |
| **[r3]** T28 | N24 per entry (W1, W2) | `flushed` -> ok; file `absent` -> not flushed; file `failed` -> not flushed; tree `failed` -> not flushed. Not flushed at W1 -> stop `flush-failed`, no N16; at W2 -> failed item cause `flush`, `replace-failed`, no N21. Tree `absent` is never answered (branch 6). A reply whose length differs from the request -> `internal`, same frame (**[r3a]** checked per batch in the `pullFlush` wrapper) | S4b-FLUSHFAIL, S4b-VEC-FLUSH, **[r3a]** S4b-FLUSHBATCH | MB59a (file `failed` -> ok), MB59b (file `absent` -> ok), MB59c (tree `failed` -> ok), MB59d (decode table swapped), MB59e (batch drops entries past the first batch), **[r3a]** MB59f (a reply of the wrong length taken as ok) |
| T29 | throws | **[r3] (E-E) precedence: a throw from an item write follows T20b/T24/T25 (failed item, counted); T29 covers every other throw.** b1, W1: stop `internal`, nothing held; b2-b4: `finally` `release(false)`, `internal`, pending and stage kept; b5: T22; b6-b9, W2 and r3-r4 outside item writes: hold kept, `internal`, base not advanced | S4b-THROWS | MB61, MB77 |
| T30 | `buildPortable` (b8, r3) | `PortableError` code -> stop with that code; landed kept (b8); committing kept, nothing written (r3) | S4b-PORTABLEMAP | MB64, MB65 |

### Durable write order and crash points

| K | after | on disk | next run |
|---|---|---|---|
| K20 | b1-b3 or **[r3]** W1 stop | pending `!committing`, stage, additive files (maybe unflushed) | r2; `pull_drop` sets `flushOwed` |
| K21 | N16 written | `committing`, `baseState`; additive files flushed (W1) | r3: manifest == pre -> uncommit, r2 |
| K21b | commit not flushed, re-flush failed, power lost | `committing`; commit key may name pre | boot re-flush; r3 by manifest |
| **[r3]** K21c (E-C) | crash inside a bulk commit (`newUnits > 59`, commit.ts:1040), marker `import` standing, `current` = pre | `committing`, marker | boot row 5 keeps the marker (boot.ts:166-188); r3 "== pre" -> uncommit -> r2 resume; the resumed commit meets the standing marker as an interrupted `.rtb` restore does (no new mechanism) |
| K22 | commit durable, N18 not written | `committing` | r3: predicted -> `commitDurable`, N18, r4; with a unit edit: neutral ask |
| K23 | N17 written | `!committing` | r2 |
| K24 | N18 written | `landed` | r4 |
| K25 | asset temp written, rename not done | old value | r4: == preOid -> rewrite |
| K25b | power lost after a replacing write, before W2 | old value, or bytes not on disk | r4: preOid or hash-named -> rewrite; neither -> mixed ask, nothing written (R8) |
| K26 | inlay body written, meta not | old value | r4: rewrite |
| K27 | N19 written, side mid-write | half-written side | r4: `sideStarted` exempt -> re-applied |
| K28 | an N20 write | `failed` + 1 | r4; offer at 2 |
| K29 | N21 table file written, record not | orphan gen | r4, W2, N21; `cleanup_tables` |
| K30 | N21 record written, stage not deleted | orphan stage | N9 at next `pull_begin`/`run_recover` |
| K31 | b9 before reload | base advanced | reload |
| **[r3]** K32 | power lost after N21 | base advanced | every pull-written asset, inlay (meta, body, `inlays/` entries), vector file and directory (created or removed `<seg>/`, a new `derived/chromemory-vectors/`) and every ancestor to the root was flushed (W1, W2): durable |
| **[r3]** K33 | power lost after N21, browser-side side | a side may revert | MC-15734 (scope cut, #2806): accepted limitation of S4b |
| **[r3]** K34 | power lost after W1 or N16, before N21 | additive durable; replacing maybe not | r3/r4 as K21-K25b; r4's W2 flushes every replacing entry again |
| **[r3]** K35 | process killed after additive writes, before W1; quick re-Sync | unflushed additive files in the page cache | r2: `pull_drop` sets `flushOwed`; the next pull's W1 lists the now-`equal` items |
| **[r3a]** K35b (E3-7) | power lost during S4a's additive phase, before W1 (not "right after a pull") | the last additive files may be zero-filled at full size | r2 resume: literal assets and inlays are re-hashed, so `replacing`, rewritten from the stage in b7 and flushed at W2 (safe). Hash-named assets are `equal` by size alone (pullClasses.ts:268-272): never rewritten; W1 flushes the damaged bytes and N21 vouches them. Known limitation of the app-wide hash-name trust model (S4a's accepted classification; app asset writes are equally unflushed, `isDurableKey` excludes `assets/`, tauriDurableWrite.ts:50-54), outside DR. The damage stays local: a push takes a hash-named oid from the name |
| **[r3]** K36 | W1 or W2 answers not flushed | no N16 / no N21 | `flush-failed` -> r2; `replace-failed` -> r4, G-s |

Data a build cannot read is kept (MC-350): a newer record or view stops every N16-N24 with nothing written; an unparsable record
(and `sideStarted: true`) stays `base-damaged` and is kept; the S4a `false` form is read (N22).

## Recovery (`pullRecovery.ts`, D 5.3 step 9), markers only, inside a session with a view; no flush and no hold

- r1 phase: no pull pending: `none`. Else by `committing`/`landed` (M84).
- r2 `!committing`. r2.0: if `pageHoldsLandedPull()`, answer `restart`, write nothing. Else `localState == pre.state` and the
  caller's `targetValid`: `pull_drop` (N5, sets `flushOwed`), then a fresh `pullPrepare` + b1-b9 for the same snapId (B4, B7,
  B8); otherwise `pull_drop` and answer `dropped` with `interrupted: true`. (O-S5-1 kept.)
- r3 `committing && !landed`: local portable manifest oid == predicted: `commitDurable(undefined)` true -> `pull_landed`, r4;
  false -> `unconfirmed`, nothing written. == `pre.manifestOid`: `pull_uncommit`, then r2. Neither: `ask: 'neutral'`, nothing
  written. A `PortableError`: stop with its code (T30).
- r4 `landed` (manifest never read, M85): per replacing item the local value now: == `targetOid`: done; == `preOid`, or the
  `sideStarted` side (M76): to write; a hash-named replacing asset is always "to write" (F2); else mixed. Any mixed:
  `ask: 'mixed'` naming them, nothing written (MB40). Else b7 (recovery mode), **[r3]** W2 over the whole `pending.replacing`
  (done items included: a done item may have been written by a run that died before W2; r2's per-done-item flush is removed),
  b8, b9. Any item with `failed >= 2` after this run: `offer: 'keep-mine'` (G-s). `omittedUnits` read from the stage by the
  recorded `omittedList` oid (pullTree.ts:269-272). **[r3] (E-A, MC-15735)** A failed read: finish anyway; the result carries
  `omittedUnits: null` and `omittedUnreadable: true` (the removed items cannot be listed).

## Expected files

**[r3a]** One PR, three commits in this order, each red-before-green on its predecessor and each with its own Gate 2
(MC-15736): S4b-1 native, S4b-D power-cut safety layer, S4b-2 TS sync steps. Details per commit in "Commit map" below; the
file contents are those of r3 (N16-N24, `flush_owed`, `pullWriteSet`, b0-b9, W1, W2, r1-r4), only regrouped.
- Read-only in every commit: store2, restore, side-store and inlay modules, `chunked_io.rs`, `durable_write.rs`,
  `src-tauri/capabilities/*` (desktop.json:81-84 unchanged; the new commands are `sync_folder_pull_*` handlers registered in
  `lib.rs` like S4a's, lib.rs:1195-1201). No `en.ts` keys, so no locale files.
- Not coder files: `Agents/mc/sync4b.md`, `Agents/stages/410/*` (session records, written by the session).

### [r3a] Commit map (MC-15736)

Write ownership for every row: one coder instance at a time (one application-code writer for the checkout; coder and test
writer count together), all paths inside the session worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b`. No listed path is a
guard, governance, workflow-state, MC-record, legal or branding path, so an implementing writer needs no grant inside the
worktree (docs/workflow/ownership.md, MC-2750, MC-3171); if the orchestrator cuts an exact grant anyway, it is the commit's
file list. Paths are relative to the worktree: R = `src-tauri/src/sync_folder/`, T = `src/ts/drive/sync/`.

| commit (about, trigger) | files (one coder writes all; new files marked new) | rows | mutants | red-before-green base: what the rows fail against | run (each commit builds and tests on its own) |
|---|---|---|---|---|---|
| S4b-1 native (1,650; 2,475) | R`base.rs` (`side_started` lenient, `lineage`, `omitted_list`, `Replacing.failed`, N16-N21 methods; N21 without `flushOwed`); R`pull.rs` (six `run_*` and commands N16-N21); `src-tauri/src/lib.rs` (six registrations); R`tests_base.rs`, R`tests_pull.rs`, R`tests_vectors.rs` (`rust.s4b.decisions` DS14-DS21, `rust.s4b.frozen`, `rust.s4b.replies.baseRead`; `rust.s4a` regenerated, DS19 S4b-1 rule); T`syncNative.ts` (six wrappers); T`syncSession.ts` (six session methods); T`baseRecord.ts` (N22 without `flushOwed`); T`tests/syncNativeFake.ts` (N16-N21 mirrors); T`tests/syncNativePull.test.ts`, T`tests/baseRecord.test.ts`, T`tests/syncVectors.test.ts`, T`tests/syncVectors.json` | S4b-COMMITTING, -UNCOMMIT, -LANDED, -SIDESTARTED, -FAILED, -ADVANCE, -LENIENT (Rust and TS, DS14-DS21 in both suites); CG: S4a-PUSHREC, S4b-PUSHGATE, LENIENT's S4a `false` arm | MB1a-e, MB3a-c, MB4a-b, MB5a-b, MB6a-c, MB7a-f, MB10a-d | 57fe2a5ae (origin/main at the worktree's creation). Rust `s4b_*` rows do not compile (methods and members absent); TS rows fail on missing wrappers, fake methods and the missing `rust.s4b` section; LENIENT's absent and `true` arms fail by assertion. All G (feature-absent red, not a reproducer): the evidence is the mutants at this commit's Gate 2. CG rows pass on both | in `src-tauri`: `cargo test --lib --locked sync_folder` (new rows named `s4b_*`; focus `cargo test --lib --locked s4b_`); `SYNC_VECTORS_WRITE=1` only for the deliberate regeneration, then a plain run. Worktree root: `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncNativePull.test.ts src/ts/drive/sync/tests/baseRecord.test.ts src/ts/drive/sync/tests/syncVectors.test.ts src/ts/drive/sync/tests/syncSession.test.ts`, then `... run src/ts/drive/sync`; `pnpm check` (8 GB heap) |
| S4b-D power-cut safety layer (1,520; 2,400) | R`base.rs` (top-level `flush_owed: Option<bool>`, `skip_serializing_if` none; `drop_pull` sets it; the S4b-1 N21 method clears it); R`pull.rs` (`run_pull_flush`, pure `flush_plan`, command `sync_folder_pull_flush`); `src-tauri/src/lib.rs` (one registration); R`tests_base.rs` (S4b-FLUSHOWED-R), R`tests_pull.rs` (S4b-FLUSH-*), R`tests_session.rs` (FLUSHOWED-R close arm), R`tests_vectors.rs` (`rust.s4b.replies.flush`, `rust.s4b.flushPlan`, DS22, DS22b, DS23, `baseRead` `flushOwed` arms; `rust.s4a` regenerated, DS19 S4b-D rule); T`syncNative.ts` (`pullFlush`: batching under `MAX_REQUEST_OIDS` and `PROBE_BODY_CAP`, reply decode, per-batch length check); T`syncSession.ts` (`pullFlush` session method); T`baseRecord.ts` (`flushOwed` in N22); new T`pullWriteSet.ts`; T`tests/syncNativeFake.ts` (`pullDrop` sets and `pullAdvance` clears `flushOwed`; `pullFlush`; `flushPlanOf`); new T`tests/pullWriteSet.test.ts`; T`tests/syncNativePull.test.ts` (S4b-FLUSHBATCH), T`tests/baseRecord.test.ts` (LENIENT `flushOwed` arms), T`tests/syncVectors.test.ts` (S4b-VEC-FLUSH, DS22-DS23 consumer, `flushPlanOf` parity), T`tests/syncVectors.json` | S4b-FLUSH-* (branches 1-7), S4b-FLUSHOWED-R (incl. DS22b and the close arm), S4b-VEC-FLUSH (both suites), S4b-FLUSHBATCH (incl. length arm), S4b-WSET, S4b-LENIENT `flushOwed` arms; CG: all S4b-1 rows and the S4a vector consumers over the regenerated `rust.s4a` | MB11a-t, MB59d, MB59e, MB59f, MB80, MB82, MB83a-d; at the function level MB76, MB79, MB84 against S4b-WSET (killed again by S4b-2's integration rows) | the S4b-1 commit. Rust `s4bd_*` rows do not compile (`flush_owed`, `run_pull_flush`, `flush_plan` absent); the LENIENT `flushOwed: true` arm fails by assertion (S4b-1's `deny_unknown_fields` reader answers `base-damaged`); TS rows fail on the missing `pullFlush`, `pullWriteSet.ts` and vector sections. All G; evidence is the mutants at this commit's Gate 2 | in `src-tauri`: `cargo test --lib --locked sync_folder` (new rows named `s4bd_*`; focus `cargo test --lib --locked s4bd_`). Worktree root: `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/pullWriteSet.test.ts src/ts/drive/sync/tests/syncNativePull.test.ts src/ts/drive/sync/tests/baseRecord.test.ts src/ts/drive/sync/tests/syncVectors.test.ts src/ts/drive/sync/tests/syncSession.test.ts`, then `... run src/ts/drive/sync`; `pnpm check`. `pullFlush` and `pullWriteSet` have no production caller until S4b-2 (builds clean) |
| S4b-2 TS sync steps (5,280; 7,800) | new T`pullCommit.ts` (b0-b9, W1, W2, `pullCommitDepsOf`); new T`pullRecovery.ts`; new T`devSyncSandbox.ts` (dev-only, dynamic import); T`syncPull.ts` (`PullDeps` gains `committer`, `acquireHold`, `guardCommitter`, `isBusyAbort`, `finishLanded`, `commitDurable`, `readInlayBody`; result kinds and stop codes `saved`, `changed`, `guard-declined`, `refused`, `unconfirmed`, `replace-failed`, `restart`, `flush-failed`); T`pullClasses.ts`; T`syncPush.ts` (b0, `restart`); T`tests/syncNativeFake.ts` (power-loss model over file data and directory entries, driven by `flushPlanOf`); new T`tests/pullCommit.test.ts`, T`tests/pullRecovery.test.ts`, T`tests/pullCommitHold.svelte.test.ts`, T`tests/pullDurability.test.ts` (WRITESET, FLUSHORDER, FLUSHOWED); T`tests/syncPullRows.test.ts` | every other row of "Required tests": S4-*, S4b-PARITY, -B2, -A1, -STAGEPLAN, -COMMITMAP, -SIDERESULT, -NATIVEMAP, -WRITEFAIL, -COMMITDURABLE, -STAGEPOST, -THROWS, -PORTABLEMAP, -FLUSHORDER, -WRITESET, -FLUSHOWED, -FLUSHFAIL, -LANDEDPAGE, -GS, -TABLE, -E2E; CG: S4-RESTORE, ALL; D: S4b-SHAREDUNIT | the D mutants listed under "Mutants to kill"; every MB of the "Unchanged from r2" paragraph; MB46g, MB57, MB58, MB59a-c, MB76-MB79, MB81, MB84-MB87, MB89, MB90 | the S4b-D commit. The new modules are absent, and every row that runs `pullRun` fails because it stops at `prepared`. All G except the CG and D rows; evidence is the mutants at this commit's Gate 2 | worktree root: `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/pullCommit.test.ts src/ts/drive/sync/tests/pullRecovery.test.ts src/ts/drive/sync/tests/pullCommitHold.svelte.test.ts src/ts/drive/sync/tests/pullDurability.test.ts src/ts/drive/sync/tests/syncPullRows.test.ts src/ts/drive/sync/tests/syncPull.test.ts src/ts/drive/sync/tests/syncPush.test.ts src/ts/drive/sync/tests/syncPushRows.test.ts`, then `... run src/ts/drive/sync` and the store2/restore suites S4-RESTORE names; `pnpm check`; `cargo test --lib --locked sync_folder` once (no Rust change, guard) |

Common to all three: the Windows-host failure `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` (key
`assets/a:b.png`) fails on origin/main on this host and passes on Linux CI (H4af:29); it is not a regression of any commit.
Mutants run in scratch mirrors outside the worktree, never with `SYNC_VECTORS_WRITE` set. Each Gate 2 reviews its own commit's
diff against its predecessor; S4b-D's Gate 2 also checks the S4b-1 rows still pass over the regenerated vectors.

## Invariants and compatibility

I7 (one commit, carry from the current manifest, under the hold), I8 (no approval clear, no device-local side), I13 (0.4, with
MC-15730), I17 (replacing writes only after the commit, from the stage), I21 (markers decide phases; the only manifest
comparison is r3), I22 (each stop has a clear: `saved`/`changed`/`guard-declined`/`refused`/`busy`/**[r3]** `flush-failed` ->
Sync again; `unconfirmed` -> r3; `replace-failed`/post-commit `io` -> r4 and G-s; `restart` -> reload; asks -> S5). I23:
`landed` only after the commit key is known flushed (b5, r3). **[r3]** I24 (DR): N16 only after `W.pre`, N21 only after `W.post`
answered `flushed`; W covers every file and directory entry any pull wrote since the last N21 (by construction, above).
Browser-side sides: MC-15734 (scope cut, #2806), S4b's accepted limitation. `.bin`/`.rtb` bytes and readers untouched (I9;
MC-175/MC-223); store2 format and commit API untouched (D:493). Base record stays v1 (device-local, unfrozen until S7).
**[r3]** `flushOwed` is a new optional member; the record struct is `deny_unknown_fields` (base.rs:311), so an S4a build would
read such a record as `base-damaged` and keep it; no S4a build was released (desktop only, MC-011), and MC-350 covers Android.

## [r3] MC-15734 premise check

MC-15734 records: "Files, inlays and ChroMemory vectors are flushed and are not affected." Under r3 this is true for every pull
write: assets (additive at W1, replacing at W2, earlier runs' writes through `flushOwed`), inlays (meta, current body and the
`inlays/` entries that record the old body's deletion), and ChroMemory vectors (every file and directory of the tree, created
and removed folders included), each with every ancestor directory to the app data root, before the record write that can lead
to the base advance (K32). No part of these is left unflushed, so no maintainer re-ask is needed for MC-15734. Stated premise
(UNCERTAIN, existing precedent, not re-proven): a Windows directory `FlushFileBuffers` persists the entries (durable_write.rs:
272-285; store2 relies on it). Not covered by the statement and outside S4b: S5's Keep mine over a landed pending (a push base
advance) must run W2 first (O-S5-2). **[r3a]** Qualifications Gate 1 r3 named, none making the recorded text false: a power cut
during the pull, before W1, is not "right after a pull" (K35b); the A3-1 dropped-run residue (DR, "outside DR").

## Acceptance scenarios

AS1 Fast-forward pull lands: carried items equal the target, `base.state == baseStateAfter == local digest`, push proceeds. AS2 A
save between decision and hold stops `saved`, nothing replaced, rerun completes. AS3 Kill at each K20-K36: the next run ends as
the table says, never a silent overwrite of a post-crash edit. AS4 A refused commit clears `committing` in-run, raw and wrapped.
AS5 A replacing write failing twice in recovery offers Keep mine, also when the failing side is not the last. AS6 In a landed
page, a new pull, push or resuming recovery stops `restart` without waiting. AS7 Approvals and device-local sides
byte-identical. AS8 An unflushed commit never gets `landed`. **[r3]** AS8b Power loss after N21 leaves every pull-written file
and directory entry at the value `base.state` records (additive and replacing assets and inlays, vector folders created and
removed); a file or folder that cannot be flushed means no N16 or no N21. AS9 The result names the units the target left out,
in-run and after recovery; **[r3]** says they cannot be listed when the list is unreadable (MC-15735).

## Required tests

Class key (E1): G = guard for a new rule, red on its commit's predecessor (**[r3a]** "Commit map": 57fe2a5ae for S4b-1, the
S4b-1 commit for S4b-D, the S4b-D commit for S4b-2) only because the feature is absent (`pullRun` stops at `prepared`, or a
missing command/export), which does not qualify as a reproducer; its evidence is its mutant. CG = compatibility guard (passes
before and after). D = diagnostic. No regression reproducers exist for #410 (D:558). Fixtures: real `createCommitter` over the
memory store2 backend, real inlay store, `SideBackends` fakes, records from the real `BaseFile` writer (MC-329), roots from the
real S3 writer; **[r3]** N24 through the fake, whose power-loss model drops file data and directory entries not synced by
`flushPlanOf` (pinned to Rust by `rust.s4b.flushPlan`).

| id | scenario | class | pre-fix base / expected failure | fixture |
|---|---|---|---|---|
| S4-ONE | one commit; carry count = carried leaves, carried keys never written; carry refusal writes nothing | G | `prepared`, no commit | real commit |
| S4-EQ | no edits: carried equal target, `base.state` == local digest; omitted refs kept; C6 id at own oid; unit arm: units gone, `omittedUnits` equals the target's unit entries | G | base not advanced | stores A, B |
| S4-OMITPULL | D:616 three profiles | G | no pull completes | three profiles |
| S4-HOLD | save after landing does not commit | G | - | real `dbWriteLock` |
| S4-HOLDLATE / S4-AUTHBASE | seq moved: `saved`; side changed under hold: `changed`; unreadable commit key: `store-damaged` | G | - | real commit, save-loop fake |
| S4-GUARD | guard decline: nothing committed | G | - | `UnsavedGuard` fake |
| S4-SIDES / S4-GRANTS | sides after commit, base after sides; device-local ids never applied; approvals byte-identical | G | - | recording `applySideAction` |
| S4-INTERRUPT(a-i) | D:633 arms on K20-K24 | G | - | fake crash points |
| S4-INTERRUPT(f2) | K21b: no N18, `unconfirmed`; r3 with `commitDurable` false writes nothing | G | - | fake `commitDurable` |
| S4-INTERRUPT(j) | hash-named repair after a kill: r4 writes it, then base | G | - | real stores |
| S4-INTERRUPT(k) | r4 result carries `omittedUnits` via `omittedList` | G | - | staged list |
| **[r3]** S4-INTERRUPT(k2) | r4 with the staged list `missing`: base advances, `omittedUnreadable: true` (MC-15735) | G | - | stage without the list |
| **[r3]** S4-INTERRUPT(l) | K21c: bulk commit (60 units) killed after the marker: r3 uncommits, resume completes over the standing marker | G | - | real committer, kill hook |
| S4-SIDEEDIT / S4-INLAYRECHECK | D:634, D:636 | G | - | `SideBackends` fakes, real inlay store |
| S4-NOTE, S4-LITERAL, S4-SPLIT, S4-STAGE | noted before write; literal replaced by `finish()`; folder unreadable after b1 still completes | G | - | recording store |
| S4-DEL | deleted chat disappears | G | `prepared`, chat present | real encoder |
| S4b-PARITY | `authoritativeOf` equals `checkAuthoritativeBase` over six reads | G | - | real `rtbRestoreHold` |
| S4b-B2 | leaf above the cap with a bad CRC; unparsable parent: stop before b4 | G | - | real writer, flipped byte |
| S4b-A1 | literal asset omitted by target, edited in phase 3: next Sync pushes it | G | - | real stores |
| S4b-STAGEPLAN / -COMMITMAP / -SIDERESULT / -NATIVEMAP / -WRITEFAIL | one arm per reachable status of T20-T25; COMMITMAP: `flushed` false/undefined with `commitDurable` true and false, stop codes; **[r3]** SIDERESULT throw arm | G | - | fakes, `failAt` |
| **[r3]** S4b-COMMITDURABLE | `pullCommitDepsOf(session)`: a commit whose key write was unflushed (real `trackFlushes` backend) re-flushes that session's backend; a failing re-flush answers false; a non-Tauri session answers true | G | - | real store2 session over a fault-injecting memory backend |
| S4b-STAGEPOST | T20b each status in-run | G | - | fake stage |
| S4b-THROWS | throw at readCommit, `buildSide`, `localOidOf`, `guard.check`, N16 wrapper: hold released, pending kept; after b6: hold kept; **[r3]** a throw from a b7 item write is a failed item, not `internal` | G | - | real `dbWriteLock` |
| S4b-PORTABLEMAP | each `PortableError` code at b8 and r3 | G | - | throwing backend |
| **[r3]** S4b-FLUSHORDER | in-run join and r4: W1 (additive asset, additive inlay meta and body) before N16; W2 (replacing asset, inlay, vector restore that creates one `<seg>/` and removes another, on a PC with no `derived/chromemory-vectors/` before) before N21; simulated power loss after N21: local digest == `base.state` | G | - | fake drops unsynced data and entries |
| **[r3]** S4b-WRITESET | recording store over whole pulls (join, fast-forward with replacing and inlay rewrite, r2 resume with `flushOwed`, r4 after a kill in b7, **[r3a]** a vector-side restore whose `backends.vectors` is the recording store, creating one `<seg>/` and removing another, E3-5): every logged write, rename, delete and directory event is covered by a `flushed` N24 entry before the next N16 (pre-commit events) or N21 (post-commit events) | G | - | recording store with directory events (**[r3a]** also injected as `backends.vectors`, sideStores.ts:69-72) |
| **[r3]** S4b-FLUSHOWED | K35: run 1 writes additive files, stops before W1; r2 drops; run 2 finds them `equal`; its W1 lists them; DS22/DS23 states | G | - | fake crash points |
| **[r3]** S4b-FLUSHFAIL | W1 answer `absent`/`failed`: `flush-failed`, no N16, no hold; W2 `failed` (file, tree): `replace-failed`, no N21, recovery counts with N20, offer at 2 | G | - | fake N24 `failAt` |
| **[r3]** S4b-FLUSHBATCH | 70,000 vector-free asset keys and a 5 MiB body: wrapper splits into requests under both caps, every entry answered; **[r3a]** a batch reply one byte short and one byte long: `internal`, no entry reported `flushed` (MB59f) | G | - | fake (**[r3a]** reply-length hook) |
| **[r3a]** S4b-WSET | `pullWriteSet` unit row (file `pullWriteSet.test.ts`): `pre` holds every additive asset key and additive inlay meta and current body key, and the `equal` ones only when `flushOwed`; `post` holds each `pending.replacing` asset key, inlay meta and body key, the vector tree for `side.chromemory-vectors`, nothing for the other synced sides | G | - | items from S4a's real plan shape, records from the real `BaseFile` writer |
| **[r3]** S4b-VEC-FLUSH | `rust.s4b.replies.flush` (request bodies; replies for each status; each `bad-request` cause) and `rust.s4b.flushPlan` (ordered syncs for nested keys, a tree with created/removed folders, an absent tree) decoded/produced identically in both suites | G | compile red / missing vector | Rust writes, TS reads (S4a-VEC pattern) |
| S4b-LANDEDPAGE | landed page: `pullRun`, `pushSnapshot` stop `restart` within 1 s; recovery with manifest == pre answers `restart` after `pull_uncommit` | G | - | real `dbWriteLock` |
| S4b-GS | in-run failure not counted; first recovery failure no offer; second offers; two sides, first `ok` with skips: loop stops; post-commit stage `missing` counts; **[r3]** a W2 flush failure counts | G | - | failing side backend |
| S4b-TABLE | after a join pull the next push sees no restore signal | G | - | real stores |
| S4b-E2E | pull then push on A over B's T: push publishes | G | push stops `pull-pending` | `pushWorld` |
| S4b-COMMITTING .. -ADVANCE, -LENIENT | Rust rows, one per branch of N16-N22, DS14-DS23 in both suites | G | compile red | `BaseFile` writer, temp dirs |
| **[r3]** S4b-FLUSH-* | Rust rows, one per N24 branch 1-7 (Faulty `sync_file`/`sync_dir` per level, op log asserting each level, a link inside the tree, an absent tree, a failed-dir memo) | G | compile red | temp dirs, Faulty ops |
| **[r3]** S4b-FLUSHOWED-R | `drop_pull` sets `flushOwed` in its one write; N21 clears it; N16-N20, N24 and push writes keep it; push records without it byte-identical; **[r3a]** (E3-2) DS22b (DS22 + `pull_begin` + `pull_add_replacing`) still holds `flushOwed: true`, and so does a DS22 record after a session close that writes dirty view state (tests_session.rs, like `a_dirty_base_record_is_written_once_at_close`) | G | compile red | `BaseFile` writer, **[r3a]** real session close |
| S4b-PUSHGATE, S4-RESTORE, ALL | push/recover over new states; restore, store2 suites | CG | passes before and after | existing |
| S4b-SHAREDUNIT | two chats sharing one chunk after a pull; edit one; the other keeps its chunk | D | - | real stores |

PC rows (dev entry, synthetic profiles): D2, D3, D11 at S4b Gate 2/closeout; **[r3]** D2 also times W1 with `flushOwed` over
the largest synthetic library (R2); D4 owed to S5.

## Mutants to kill

D mutants for S4b: M11, M23, M24, M25, M26 post-commit, M32, M62, M73, M74, M76, M77, M84, M85, M87, M86, M93 S4b half, M95
replacing half (rows as in r2). M75 is S5's.

| MB | one rule broken | must fail |
|---|---|---|
| MB1a / MB1b / MB1c | N16 accepted with no pull pending / when `committing` / when `landed` | S4b-COMMITTING |
| MB1d / MB1e | N16 bad body or lineage over cap accepted / a member not written | S4b-COMMITTING |
| MB3a / MB3b / MB3c | N17 accepted when `!committing` / when `landed` / members not cleared | S4b-UNCOMMIT |
| MB4a / MB4b | N18 accepted when `!committing` / rewrites when `landed` | S4b-LANDED |
| MB5a / MB5b | N19 accepted when not landed / bad id accepted | S4b-SIDESTARTED |
| MB6a / MB6b / MB6c | N20 accepted when not landed / missing entry created / wrong entry counted | S4b-FAILED |
| MB7a-e | N21 accepted when not landed / state from body / absent `baseState` accepted / stage deleted before record / record before durable table | S4b-ADVANCE |
| **[r3]** MB7f | N21 bad table accepted | S4b-ADVANCE |
| MB10a-d | S4a `false` refused / `true` read as null / `failed: 0` written / push record bytes changed | S4b-LENIENT, S4a-PUSHREC |
| **[r3]** MB11a / MB11c / MB11d / MB11e / MB11f / MB11g / MB11h | N24: file key outside prefixes accepted / absent file answered `flushed` / no pull pending accepted / body over cap accepted / entries over `MAX_REQUEST_OIDS` accepted / non-addressable key accepted / a tree other than the vector prefix accepted | S4b-FLUSH-* (branches 1-4) |
| **[r3a]** MB11s / MB11t | N24: a key over `KEY_CAP` accepted / a non-UTF-8 key accepted (lossy decode) (E3-4) | S4b-FLUSH-* (branch 2) |
| **[r3]** MB11i / MB11j | non-regular final component answered `flushed` / `sync_file` error answered `flushed` | S4b-FLUSH-* (branch 4) |
| **[r3]** MB11b / MB11k / MB11l / MB11p | parent `sync_dir` error answered `flushed` / only the parent synced (levels above skipped) / an error above the parent answered `flushed` / a key under an earlier failed directory answered `flushed` | S4b-FLUSH-* (branch 5) |
| **[r3]** MB11m / MB11n / MB11o / MB11q | tree: a link followed / an inner error answered `flushed` / an inner directory not synced / absent tree's ancestors not synced | S4b-FLUSH-* (branch 6) |
| **[r3]** MB11r | reply statuses swapped | S4b-VEC-FLUSH (Rust) |
| **[r3]** MB46g | a side throw mapped `internal` (not counted) | S4b-SIDERESULT, S4b-THROWS |
| **[r3]** MB57 | W1 skipped (N16 with unflushed additive files) | S4b-FLUSHORDER |
| **[r3]** MB58 | r4 runs W2 over the items it wrote only, not the done items | S4b-FLUSHORDER r4 arm |
| **[r3]** MB59a-e, **[r3a]** MB59f | as T28 | S4b-FLUSHFAIL (a-c), S4b-VEC-FLUSH TS (d), S4b-FLUSHBATCH (e; **[r3a]** f, length arm, E3-4) |
| **[r3]** MB76 | vector tree left out of `W.post` | S4b-FLUSHORDER, S4b-WRITESET, **[r3a]** S4b-WSET |
| MB77 | a throw after b6 releases the hold | S4b-THROWS |
| **[r3]** MB78 | unreadable `omittedList` at r4 stops the finish | S4-INTERRUPT(k2) |
| **[r3]** MB79 | additive inlays' body key left out of `W.pre` | S4b-WRITESET, S4b-FLUSHORDER, **[r3a]** S4b-WSET |
| **[r3a]** MB80 | `pullWriteSet` leaves the `equal` items out when its `flushOwed` input is true | S4b-WSET, S4b-FLUSHOWED |
| **[r3]** MB81 | W1 ignores `flushOwed` (**[r3a]** passes `false`, or a value read before the r2 drop, instead of the `readBase` at W1) | S4b-FLUSHOWED |
| **[r3]** MB82 / MB83a / MB83b | `drop_pull` does not set `flushOwed` / N21 keeps it / N16-N20 clear it | S4b-FLUSHOWED-R |
| **[r3a]** MB83c / MB83d | `pull_begin` clears `flushOwed` (rebuilds the record) / `pull_add_replacing` or a session close's view-state write drops it (E3-2) | S4b-FLUSHOWED-R (DS22b arm; close arm) |
| **[r3]** MB84 | replacing inlays' body key left out of `W.post` | S4b-WRITESET, **[r3a]** S4b-WSET |
| **[r3]** MB85 | W1 after N16 | S4b-FLUSHORDER (order) |
| **[r3]** MB86 / MB87 | N21 after a W2 not-flushed answer / N16 after a W1 not-flushed answer | S4b-FLUSHFAIL |
| **[r3]** MB89 | `commitDurable` re-flushes a backend other than the committer's session's | S4b-COMMITDURABLE |
| **[r3]** MB90 | a planted extra writer (b7 also writes a sibling copy of each replacing asset) | S4b-WRITESET |

Unchanged from r2 (id: rule broken -> row that must fail): MB20-MB23: T22 `conflict`, `unknown`, `failed`/`abandoned` mapped definite; `refused` mapped non-definite -> S4b-COMMITMAP; MB24, MB25: wrapped / raw busy abort not recognised -> S4-INTERRUPT(i); MB26: `release(false)` after a non-definite outcome -> S4-HOLD; MB27: replacing asset finished with a final key -> S4-LITERAL; MB31-MB33: `baseStateAfter` drops C6 ids / hold-time omitted values / no sentinel -> S4-EQ, S4b-A1; MB34: B2 decode skipped above the cap -> S4b-B2; MB35: `authoritativeOf` compares `currentKey` -> S4b-PARITY; MB36: side re-hash under the hold skipped -> S4-HOLDLATE; MB37, MB38: landed page: pull flushes / push not refused -> S4b-LANDEDPAGE; MB40: mixed ask writes items first -> S4-SIDEEDIT; MB41, MB42: offer at 1 or never / in-run failure counted -> S4b-GS; MB43: neutral ask writes `landed` -> S4-INTERRUPT(g); MB44: carry `from` = base snapshot's manifest -> S4-ONE; MB45: b8 table without new tails -> S4b-TABLE; MB46a-f: T24 `ok` with skips, `malformed`, `changed`, `write-failed` clear, `write-failed` write, body read failure mapped done -> S4b-SIDERESULT; MB47: MC-15730 broken: this PC's units kept -> S4-EQ unit arm; MB48a-c, MB49, MB51: each non-ok status of T20, T23 mapped to ok -> matching S4b-*MAP row; MB52: r2 resumes without `pull_drop` -> S4-INTERRUPT(a); MB53: side loop continues after a failed side -> S4b-GS two-side arm; MB54: r4 judges a hash-named replacing asset done by oid -> S4-INTERRUPT(j); MB55: `committed`, `flushed` false, re-flush false: N18 written -> S4b-COMMITMAP; MB56: r3 writes N18 without `commitDurable` -> S4-INTERRUPT(f2); MB60: r2 resumes in a landed page -> S4b-LANDEDPAGE recovery arm; MB61: b2-b4 throw leaves the hold held -> S4b-THROWS; MB62 / MB63: post-commit stage `missing` not counted / mapped written -> S4b-GS / S4b-STAGEPOST; MB64 / MB65: b8 `PortableError` advances / r3 `PortableError` taken as "neither" -> S4b-PORTABLEMAP; MB66: unparsable staged parent goes on -> S4b-B2; MB67: unreadable commit key mapped `saved` -> S4-AUTHBASE; MB68 / MB69: r3 "== pre" mapped landed / r2 "local != pre" mapped resume -> S4-INTERRUPT(h) / (c); MB70a / MB70b: r4 "done" written again / "to write" left unwritten -> S4-ONE recovery arm / S4-INTERRUPT(e); MB71: build keeps local parents the target lacks -> S4-DEL; MB72: b8 not run, pending kept -> S4b-E2E; MB73 / MB74: `pulled` drops `omittedUnits` / r4 result drops them -> S4-EQ / S4-INTERRUPT(k); MB75: `base-unnamed` refusal stops `refused` -> S4b-COMMITMAP.

All DESIGNED, NOT DEMONSTRATED.

## Risks and trade-offs

- R1 Memory: b1 holds every fetched leaf and re-encoded parent until the commit. DIAG at D2.
- R2 Hold time: b3 re-hashes every synced side and replacing item. **[r3]** W1 runs before the hold (saves continue); with
  `flushOwed` it syncs every target asset and inlay once (thousands of files at the maintainer's scale; seconds to tens of
  seconds on Windows, measured at D2, soft bar). W2 runs under the landed hold, which already blocks saves until reload.
- R3 `unconfirmed`/`replace-failed` keep `dbWriteLock` closed until reload; O-S7-1.
- R4 r2 resume re-fetches the stage; cost only.
- R5 A carried leaf is never read; residual is a table entry whose oid was wrong when recorded.
- R6 **[r3a]** Size: MC-15736 splits S4b into three commits; passing a commit's 1.5x trigger (2,475 / 2,400 / 7,800) stops and
  asks.
- R7 A replacing literal asset written by the app between b3 and its b7 write is overwritten (D:836 class, accepted).
- R8 Power loss between a replacing write and W2 (K25b) can leave an item at neither oid; r4 asks `mixed`, writes nothing.
- R9 A persistent commit-key flush failure repeats `unconfirmed`; the store2 boot reports it (session.ts:364).
- **[r3]** R10 A persistent file-system flush failure repeats `flush-failed` (pre-commit, nothing replaced) or reaches the G-s
  Keep mine offer (post-commit). Safe direction.
- **[r3]** R11 An app rewrite of an inlay between W's body-key read and N24 answers `absent`: a spurious `flush-failed` or failed
  item; the next Sync passes. Safe direction.
- **[r3]** R12 Rejected alternatives: (a) flush every target-named key on every pull, no `flushOwed` (simpler, but the cost of R2
  on every pull, not once after a drop); (b) durable writes at write time (needs a durable option on `PullStore.openWriter`,
  `writeAppInlay` and the vector side's `store.write`, modules kept read-only, and leaves directory entries of the vector clear);
  (c) one flush before N21 only (**[r3a]** E3-6: to cover K34 it would have to flush a superset of the additive set rebuilt from
  the staged tree, i.e. every target asset and inlay key on every pull, the R12(a) cost).

## Failure scenarios for Gate 1

Answer per scenario (contract; mutants): F1 save between flush and hold -> b3.1 `saved` (commit order; M25). F2 crash between
commit and `landed` -> K22, r3 (durability; M86). F3 wrapped busy in a bulk commit -> T22 definite (MB24). F4 commit `unknown`
-> committing and hold kept (MB21). F5 replacing asset over an existing key -> `finish()` (MB27). F6 crash mid-side ->
`sideStarted`, loop stops (M76, MB53). F7 edit after landing -> mixed ask (MB40). F8 pull, push or resume in a landed page ->
`restart` (MB37, MB38, MB60). F9 join pull then push -> b8 table (MB45). F10 S4a-written pending -> N22 (MB10a). F11 node-run
module and `platform.ts` -> injected deps. F12 target-omitted units -> MC-15730 (MB47, MB73). F13 commit unflushed, power
loss -> `commitDurable` (MB55, MB56, MB89). **[r3]** F14 power loss after base advance -> DR (MB57, MB58, MB76, MB79, MB11k,
MB11o); browser-side sides MC-15734. F15 hash-named repair interrupted -> r4 always writes (MB54). **[r3]** F16 additive files
of a dropped earlier run, quick re-Sync -> `flushOwed` (MB81, MB82). **[r3]** F17 flush reply decoded wrongly -> shared vectors
(MB11r, MB59d, **[r3a]** MB59f).

## [r3a] Finding dispositions (r3a; Gate 1 r3)

| finding | disposition | change made |
|---|---|---|
| E3-1 two commits described; MC-15736 unmapped; DS19 conflicts with amended N5 | ADDRESSED | Line 1 `STATUS: PLAN READY`; size note rewritten for MC-15736; Questions section closed (Q7 resolved); "Expected files" now names three commits and a "Commit map" table (files with write ownership, rows, mutants, red-before-green base, run commands per commit). DS19 rule replaced: S4b-1 may change only `sideStarted`; S4b-D may change only the post-`pullDrop` records of DS4-DS6 (gaining `"flushOwed":true`, record table may grow or re-index), reviewed decoded. One deviation from the reviewer's grouping, stated: the fake's power-loss model goes to S4b-2 with its first consumer (S4b-FLUSHORDER); `flushPlanOf` stays in S4b-D |
| E3-2 FLUSHOWED-R does not pin `pull_begin`, `pull_add_replacing`, session close | ADDRESSED | DS22b (DS22 + `pull_begin` + `pull_add_replacing`, still `flushOwed: true`); DS23 now built on DS22b; close arm in `tests_session.rs`; MB83 split into MB83a-d, MB83c "`pull_begin` clears `flushOwed`", MB83d "`pull_add_replacing` or a close drops it" |
| E3-3 where W1 reads `flushOwed` | ADDRESSED | W1 and the `pre` bullet: read with `readBase` at W1, never a pre-drop value; MB81 wording names the stale-read mutant |
| E3-4 N24 key cap and T28 length mismatch without a mutant | ADDRESSED | MB11s (key over `KEY_CAP`), MB11t (non-UTF-8 key; branch 2's other cause), MB59f (wrong-length reply taken as ok) with a S4b-FLUSHBATCH length arm; length check located in the `pullFlush` wrapper |
| E3-5 WRITESET has no vector-side scenario | ADDRESSED | WRITESET arm with the recording store injected as `backends.vectors`, one `<seg>/` created and one removed |
| E3-6 DR rationale: wrong cap, overstated "cannot rebuild" | ADDRESSED | Rationale cites `BASE_READ_CAP` (8 MiB) as the binding limit, `PULL_LIST_CAP` as not binding; states that r4 could rebuild a superset from the stage and that the reason against one point is the R12(a) cost; R12(c) corrected |
| E3-7 power loss before W1 not named | ADDRESSED | K35b row; "outside DR" bullet; MC-15734 premise qualification |
| E3-8 premise lines on edited files unmarked (PR3) | ADDRESSED | `drop_pull` CHANGED, `BaseFile` CHANGED, probe KEPT in Premises |
| E3-9 O-S5-2 couples Keep mine to W2 succeeding | ADDRESSED (S5's to decide; no decision taken here) | O-S5-2 now requires S5's plan to state what Keep mine does when W2 fails persistently (R10), so the P2 way-out (D:122-124) has a stated exit or a named absence of one |
| A3-1 dropped run then a different target | ADOPTED (wording only) | "outside DR" bullet |
| A3-2 push after drop in `all` mode | ADOPTED (wording only) | "outside DR" bullet |
| Rebuttal "N16 answer lost" (r3 NOT ADOPTED) | ACCEPTED by Gate 1 r3 | none |
| Deviation from the single flush step | ACCEPTED by Gate 1 r3 | reasons corrected (E3-6) |

## Finding dispositions (r3; Gate 1 r2)

| finding | disposition | change made |
|---|---|---|
| G2-1 additive items and vector directories not flushed | ADDRESSED (mechanism replaced) | Per-writer N24 calls removed. DR with one write-set function (`pullWriteSet`) and one command at the two record writes that can lead to N21: W1 before N16 (`W.pre`: additive assets, inlay meta and body), W2 before N21 (`W.post` from the durable `pending.replacing`: replacing assets, inlays, vector tree). N24 syncs every ancestor directory to the app data root (reviewer item 2) and the whole vector tree incl. created/removed folders and an absent tree (item 3). Residue item 4 closed by `flushOwed` (set by the only drop path, cleared by N21), not by a limitation. Coverage-by-construction argument and S4b-WRITESET guard (MB90). K32 "durable", K34-K36; S4b-FLUSHORDER arm as the closure condition asks; mutants MB57, MB79 (additive), MB11k/MB11l (levels above the parent), MB11o (tree directories); Rust rows S4b-FLUSH-* with Faulty `sync_dir` per level. MC-15734 premise now true (section above); no re-ask. Deviation from "one step before N21" argued in DR (K34) |
| G2-2 N24 below PR1/PR2 | ADDRESSED | `rust.s4b.replies.flush` and `rust.s4b.flushPlan` in both suites (S4b-VEC-FLUSH), named in the N24 row; one Rust row and mutant per branch (MB11a-r); T28 mutants per non-ok status incl. file `absent` (MB59b) and `failed` (MB59a), tree `failed` (MB59c), decode swap (MB59d), batching (MB59e); N21 bad table MB7f |
| E-A rulings cited as open | ADDRESSED | Q5/Q6 removed; MC-15734 cited in scope, I24, K33, F14; MC-15735 in r4 with S4-INTERRUPT(k2) and MB78 |
| E-B `commitDurable` binding | ADDRESSED | precedent form (bootDispatch.ts:476-480), `pullCommitDepsOf(session)` binds both; S4b-COMMITDURABLE, MB89; O-S7-2 |
| E-C bulk commit crash | ADDRESSED | K21c, S4-INTERRUPT(l) |
| E-D batching | ADDRESSED | N24 wrapper batches under both caps; S4b-FLUSHBATCH, MB59e |
| E-E throws in item writes | ADDRESSED | T29 precedence sentence; T24/T25 keep throws as failed items; MB46g; S4b-THROWS arm |
| E-F link wording | ADDRESSED | N24 branch 4 |
| E-G prefix set | ADDRESSED | open item closed with the reviewer's answer (four prefixes plus the one tree) |
| Advisory: N16 answer lost | NOT ADOPTED (designer choice, residue stated) | an N16 throw or `io` after the write landed releases the hold; the next r3 asks the neutral question (false alarm, safe direction). Trying N17 once adds a branch for a rare IPC loss |
| Advisory: `foreign-folder` skips | ADDRESSED | T24 sentence |
| Round 1 dispositions | unchanged | all closed per gate1-r2.md:35-58 except F3b, superseded by G2-1 above; the `failed`/`abandoned` rebuttal was ACCEPTED |

## Premises

REOPENED (this session, 57fe2a5ae, 2026-12-23):
- `PullPlanItem.cls`/`written`, `PullPrepared.items`, steps 1-3 order, `pre.state` is the pre-additive build: syncPull.ts:124-161,
  366-515; additive asset writer (temp `incoming-*`, `finish(key)`): :799-841; stage plan holds every tree object: :612-626.
- `drop_pull` is the only clear of a non-committing pull pending; `advance` is push-only: base.rs:480-489, 553-594; callers:
  pull.rs:166 only (Grep `drop_pull(` over src-tauri/src: 1 production caller, tests excluded; COMPLETE for that query).
  **[r3a]** `drop_pull` CHANGED by S4b-D (N5 sets `flushOwed`); `advance` KEPT.
- `BaseFile` is `deny_unknown_fields`, members: base.rs:309-342. **[r3a]** CHANGED by S4b-D (gains `flush_owed`; S4b-1's
  member changes as r3).
- Probe body/reply precedent and caps: pull.rs:403-422, 536-556. **[r3a]** KEPT (N24 sits beside it, the probe is not edited).
- `FileOps` has `sync_file`/`sync_dir`, no directory listing: durable_write.rs:124-139.
- `tauriFilesStore.openWriter` durable only for `isDurableKey`: tauriFilesStore.ts:253-256, 271.
- Precedent re-flush form; `session.reflush` null off Tauri: bootDispatch.ts:473-484; session.ts:296-300.
- Vector clear deletes keys and spares foreign folders; `foreign-folder` skip: sideStores.ts:329-382; prefix sideStoreConfig.ts:32.
- Inlay key shapes (token body keys): inlayKeys.ts:18-20, 76-85.
- D 5.3 steps 3-9: DESIGN.md:395-425.
REOPENED in r3a (same worktree, 57fe2a5ae, `git status --short` shows only the two untracked session files):
- `BASE_READ_CAP` = 8 MiB, `PULL_LIST_CAP` = 1 << 20: base.rs:56, 61 (uses :296-302, 473, 612, 696); maintainer scale D:16.
- `rust.s4a.decisions`: 13 cases, 14 records; `pullDrop` of DS4 and DS6 names record 2, DS5 record 6; record 2 is named 4 times
  in all (executed: PowerShell `ConvertFrom-Json -AsHashtable` over `src/ts/drive/sync/tests/syncVectors.json`).
- `readBase`: baseRecord.ts:198; the prepare's read: syncPull.ts:383.
- Session method list (`pullDrop: true, pullFree: true, pullProbeKeys: true`): syncSession.ts:38-39; wrappers syncNative.ts:
  746-749; command names `sync_folder_pull_*`: lib.rs:1195-1201.
- Session close writes a dirty base record: tests_session.rs:371 (`a_dirty_base_record_is_written_once_at_close`).
- Hash-named equal by size: pullClasses.ts:268-272; `all` mode in push: syncPush.ts:557-558, 587-589; `isDurableKey`:
  tauriDurableWrite.ts:50-54.
- Rust test naming (`s4a_*`, `s4af_*` prefixes) in tests_pull.rs, tests_base.rs, tests_vectors.rs; module list mod.rs:32-84.
- Windows-host vector failure and run commands: S4A_FOLLOWUPS_HANDOFF.md:29-31; vitest invocation precedent S2-gate2-a.md:73.
INHERITED FROM r2 (reopened there, not re-read now): commit.ts:62-104, 1040; session.ts:53-117, 152-176, 356-371;
flushTracker.ts:26-61; inlayStore.ts:231-233, 312-354; pullClasses.ts:256-283; rtbRestoreHold.ts:51-112; portable.ts:31-56;
pullTree.ts:35-63, 269-272; snapshotRoot.ts:24-73; tests_vectors.rs:928-988; boot.ts:166-188 (reviewer-confirmed).
INHERITED FROM SIZING (P4a, H4a): N1-N15, DS1-DS13, T0-T16, K0-K11, B1-B8, PR1-PR4; the Windows-host cargo failure (H4af:29).
UNCERTAIN: whether the writer's boot removes O3/conversation units from its next commit (rows.ts:24-27); whether a Windows
directory `FlushFileBuffers` persists entries (precedent, not re-proven); whether the Tauri byte store removes emptied vector
folders (N24's tree mode covers both cases); W1 duration with `flushOwed` at real scale (D2).

## Questions for the maintainer

- **[r3a]** None open. Q1-Q7 are resolved (below); Q7 -> MC-15736 is applied in "Commit map". Gate 1 r3 raised no maintainer
  question.

## Open items

- No location survey needed.
- O-S5-1 for S5: a resumed pull carrying `choice` needs an atomic re-begin.
- **[r3]** O-S5-2 for S5: Keep mine over a landed pending (a push base advance) runs W2 over `pending.replacing` before its first
  effect; any S5 path that ends a not-committing pull pending uses `pull_drop` (so `flushOwed` is set). **[r3a] (E3-9)** S5's
  plan must also state what Keep mine does when W2 fails persistently (R10: a disk that refuses flushes), so the P2 way-out
  (D:122-124) has a stated exit or a named absence of one; S5 decides, S4b does not.
- O-S7-1 for S7: block editing or reload while a landed hold is kept.
- **[r3]** O-S7-2 for S7: the page builds `committer` and `commitDurable` only through `pullCommitDepsOf(session)`.
- M75 belongs to S5-UNLINKED; P4a:886 lists it with S4b by range. Orchestrator to confirm.
- **[r3]** N24 prefix set: closed by Gate 1 r2 E-G (four file prefixes plus the one tree).
- **[r3a]** Artifacts: this file, edited in place as r3a (about 75 KB: over the 55 KB guide by r3's durability rows plus the
  commit map MC-15736 requires). MB88 is an unused id (MB80 is now used). Scratch outside every repository:
  `%TEMP%\sync4b-r3a-scratch\` (a copy of r3, the patch text and a node apply script), deleted at the end of this pass. No
  repository writes, no git or index writes.

## Resolved rulings (orchestrator, 2026-12-23; `Agents/mc/sync4b.md`)

- Q1 -> MC-15730 (product ruling): follow the other PC; b1 rule 4.
- Q2 -> MC-15731 (product ruling): a failed item under G-s.
- Q3 -> MC-15732 (scope cut): follow-up #2798; the after-commit `missing` stays a stop (`io`).
- Q4 -> MC-15733 (scope cut): one PR, two commits, a Gate 2 each; triggers 2,250 / 5,550 (**[r3a]** amended by MC-15736).
- Q5 -> MC-15734 (scope cut): follow-up #2806; browser-side window is S4b's accepted limitation; its file premise holds under r3.
- Q6 -> MC-15735 (product ruling): finish and say the removed items cannot be listed (r4, S4-INTERRUPT(k2)).
- Q7 -> MC-15736 (scope cut): option B, three commits (S4b-1 native ~1,650; S4b-D safety layer ~1,600; S4b-2 TS ~5,200), a Gate 2 each; 1.5x triggers 2,475 / 2,400 / 7,800.
