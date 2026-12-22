
# PLAN-S3 r3: sync folder snapshot build and push, desktop first (#2582, #410 stage S3)

Designer plan r3, 2026-12-22, revising r2 after Gate 1 r2 [REJECT] (`%TEMP%\sync3-g1\gate1-r2.md`: N1, N2, E-a..E-g).
r2 revised r1 after Gate 1 r1 [REJECT] (`%TEMP%\sync3-g1\gate1-r1.md`: S1-S9, E1-E10). Narrow revision: only the
N1/N2 text, the editorial items and their tests and mutants changed; nothing else restructured.
Base origin/main 263c540fe, worktree .claude/worktrees/sync3, branch claude/sync3. Repository path
Agents/stages/410/PLAN-S3.md (the orchestrator copies this file in; the designer has no repository grant).
Tier 2. Critical contracts: persisted folder format (root body, object kinds, bucket, omittedList, state digest),
persisted device format (base record, table file), durability and commit order (D4.7-D4.10), crash adoption (D4.12),
key handling. Gate 1 opus-reviewer; senior-advisor challenge stays required (formats freeze at S7).
By reference: Dn = DESIGN.md section n; G1-Mx = table G1 row; G-x = table G2 row; DESIGN rows and M-numbers keep
DESIGN's text (DESIGN.md:587-609, 688-788).

## Summary

1. S3 makes a bound folder pushable: owned key session, fresh view, TS-built portable state (store2 tree, assets,
   inlays, synced sides), dedupe in R, write-once packs, sealed root, verify, base advance, crash adoption, own-tip repair.
2. One PR, two commits (brief): S3a pure builders, table, walk hook, streamed PackWriter; S3b session, view, push,
   verify, adoption, repair, S2 leftovers. Realistic size 9,000-12,000 lines incl. tests (INFERRED, S2 ratio).
3. One tree walker, in TS (S9). Rust is a sealed-object store (listing, pairs, locations, read by oid, need, write,
   verify by oid list, base record); it parses no store2 or portable frame and computes no state digest (E10).
4. Table shortcut and restore signal built as D1 defines them (S3, option i).
5. MC-14970 reuses the `.rtb` export's own walk and judge through an optional `exportClosure` hook, and the restore's
   own `withoutOmitted` (exported): push and export cannot disagree on the rule (S7). Export kind `root` -> `store-damaged` (N2).
6. This PC's `verifyFailed` roots are ignored before tips and the empty-folder test, and never adopted (N1, I16).
7. MC-14970, MC-14971 and MC-14972 are applied, not re-asked. No open maintainer question.

## Requirements and scope

In scope: DESIGN 9 row S3 in full (DESIGN.md:478); PLAN-S2 S3 obligations (PLAN-S2.md:235-236); S2_HANDOFF
leftovers 1-5 and 7; MC-14970; MC-14971; MC-14972.
Out of scope: retention, GC, cleanup, Check and repair (S6; `gc`, `runSeq` carried verbatim); pull (S4); case choices,
dialogs, recorded-choice validity and resume, the item 11/15/16/18 asks (S5: S3 stops with `needs-choice` and the case,
writing nothing); UI, copy, locales (S7); Android.

S2_HANDOFF leftovers (its numbering, S2_HANDOFF.md:66-74):
- 1 Run lock: the five slot commands (slots.rs `run`/`with_bound_sink`, :632-661) take `begin_run()` first and hold it
  to the closure's end; held -> `busy` (new `SlotsCode::Busy`; SlotsCode has none today, slots.rs:61-64). Unlock calls
  slot commands before `session_open`, so no self-deadlock. S3-L1, M-s3a.
- 2 R2: S3-R2. 3 T2: S3-T2 (unlock tests `newerPresent` first, syncKeys.ts:368-372).
- 4 initFolder (syncKeys.ts:482-507): try/finally around buildSlotWith, verifySlot, initCommit wipes `fk` unless the
  result is `created`. S3-FKWIPE (regression reproducer).
- 5 create_exclusive (sink_desktop.rs:522-556): `path_of` before `create_temp`. Unreachable today (E4): code tidy,
  S3-CXTIDY guard through a cfg(test) seam.
- 6 S7 copy: nothing here. 7 size: see Risks.

## Approach and stages

Split: TS does unlock (S2), K_id/K_enc derivation, the store2 walk, portable frames and oids, table and restore
signal, buckets, side bodies, inlay plaintexts, state digest, root body, tips, the R walk over tree objects read
through Rust, closure sets for verify, adoption and own-tip, and every D0.3/D0.4 decision. Rust does the session and
run lock, the view (listing, `classify_pair`, index cache, locations, `bad`, `seen`, roots returned as plaintext),
`read_objects` (every location, `bad` last, D2.1), `need`, pack writing with hash-while-sealing, asset reads, root seal
and publish, verify, the base record and table file, and command order.

### S3a (commit 1): pure builders, table, walk hook, streamed PackWriter

TS (src/ts/drive/sync/ unless noted):
- `storage/store2/rtb/exportClosure.ts`: optional `trust?(child:{tail,type,bytes,crc}) => boolean`, asked only for a
  fresh child that is not a WALK_PARENT_TYPES type and has no list use (lists are always read, so the referenced set
  stays exact). A trusted child is not read, judged or emitted; `onTrusted?` reports it. Absent = today's path (row ALL).
- `storage/store2/rtb/restoreBuild.ts`: `withoutOmitted` (:161) becomes `export`; no behaviour change.
- `portable.ts`: `buildPortable` runs `exportClosure` with `trust` = table hit whose `bytes` and `crc` equal the Ref (D1;
  keys are write-once). A table-miss leaf is hashed (`oidOf(kId, 1, frame)`) and dropped; parent frames and bodies are
  kept. Bottom-up from the manifest: body' = `withoutOmitted(type, body, omittedTails)`, then `withReplacedRefs(type,
  body', map, WALK_TABLE)` with map(tail) = [childOid, portableLen, portableCrc] (D1 elements 1-2; for a leaf they equal
  the stored Ref, for a parent they are of its re-encoded frame), `encodeUnit`, kind 2. The portable manifest drops
  `seq`, `createdAt`, `legacyKeep`, `req` (D1); `req` goes to the root. Output: manifestOid, oid -> source map (leaf
  tail or parent bytes; limited to oids the portable manifest reaches, so healthy sibling chunks of a removed
  conversation entry are not uploaded), new table entries, omitted units, `max` inputs, restore-signal counts, `referenced`.
- MC-14970 via the judge (exportClosure.ts:272-287): a missing or damaged unit whose every Ref is at `OMITTABLE_ROWS`
  (rows.ts:28-47) is omitted; elsewhere the export throws, mapped to `store-damaged`. A conversation record or chunk
  omission removes the whole conversation entry (`withoutOmitted`, restoreBuild.ts:166-170). Other failures: `too-new`
  -> `newer` (I12); `moved` -> `moved` (Open item 2); `conflict` -> `store-damaged`; `root` (commit key or manifest
  damaged, missing, not binary or not a manifest key, exportClosure.ts:186-207) -> `store-damaged` (MC-14970; a
  damaged unit outside the omittable rows; never omitted, since the manifest has no Ref row); `unreadable` (a
  `Store2BackendError`, exportClosure.ts:117-119, 198-200, 252-254) -> `io`. Commit key `absent` or no current
  manifest (a never-committed store) also arrives as `root`: Open item 6.
  omittedList unit entry `{kind:'unit', ref, reason:'unreadable'}`, ref = conversation id for CONVERSATION_ROWS, else
  `<rowId>/<local tail>`. D0.4: the manifest is built without the unit, so its oid already reflects the omission;
  nothing is added back to `pending.baseState` for units, the next run rebuilds the same oid, no push loop. A unit
  cannot heal in place (write-once keys); a later save re-keys its parent and pushes normally.
- `syncTable.ts`: bytes "RTST" u16 v1 u32 count, entries sorted by tail bytes: u8 tailLen, tail, oid 32, u32 bytes,
  u32 crc, u8 fmt (A1). New table = every leaf walked this run (hits and hashed), omitted tails excluded. Restore signal
  (D1): table ok AND non-empty AND walked trust-eligible leaves > 0 AND hits == 0 (list leaves never count). Missing or
  failing `tableCheck` = hash everything plus the item 15 case.
- `buckets.ts`: asset bucket SHA-256(utf8 key)[0] (256), inlay bucket SHA-256(utf8 id)[0] & 63 (64); body canonical
  JSON `[[key, oid, size], ...]` sorted by UTF-8 key bytes, kind 6; empty buckets exist. Asset keys and sizes from
  `listRtbAssets` (rtbExportSources.ts:133-144: sized listing filtered by `referenced.assets`); inlay ids from the inlay
  listing filtered by `referenced.inlays`.
- `inlayPlain.ts`: u32le metaLen || canonical meta `{v:1,id,repr,mime,fields}` || body, kind 4, via `openInlay`.
- `syncSides.ts`: synced iris, google-search, hypa-vector, plugin-safe, plugin-safe-ls, mcp-tool-calls,
  chromemory-vectors; ui-prefs, plugin-permissions, connection-keys never read (I10, D5.4). Body = jsonl of
  `encodeSideLine`, kind 5. `{unreadable:true}` or a thrown `RtbSideReadError` (sideStores.ts:109-119, 208-242) gives
  the sentinel = 32 zero bytes (A2), pinned in vectors.
- `stateDigest.ts`: HMAC-SHA256(K_id, 0x04 || manifestOid || 256 asset bucket oids || 64 inlay bucket oids || per
  synced side, ids sorted by UTF-8 bytes: u16le len || utf8 id || oid-or-sentinel); a side omitted `changed`
  contributes no entry; the sentinel stands only for the permanent unreadable case; both pinned in a vector (E-c).
  `DOMAIN_STATE = 0x04` in objectIds.ts (reserved there, :4-17).
- `snapshotRoot.ts`: root body per D2.2, canonical writer and parser, `omitted:{counts,list}`, omittedList kind 7, `max`;
  root classification ok/newer (rts, `max`) on plaintext Rust returns; snapId/folderId against name and marker.
- `tips.ts`: one helper `ignoredRoots(view, verifyFailed)` = this PC's `verifyFailed` snapIds, matched by the root's
  name so ok and damaged roots alike are covered. It removes them from the root set BEFORE rule (a): Named = union over
  the remaining ok roots of lineage U supersedes, tips = remaining ok roots not in Named. Preconditions 2(a) and 2(b),
  recovery (step 11) and S5's classification all use this helper; R (D4.3) is not narrowed by it (N1).
- `localState.ts` (pure): `baseState` = digest of the carried entries plus each permanent omission at the local oid
  this push built: a hash-named asset at its name-derived oid (never its bytes' oid), an unreadable side at the
  sentinel whether carried or omitted (C1); `changed` items and ordinary carried items are not added back.

Rust (src-tauri/src/sync_folder/):
- pack.rs: `begin_object`, `write_part`, `end_object -> Result<Entry, AddErr>`; `add_object` (:375-415) wraps them; a
  Sealer `Mismatch` (envelope.rs:491-499) rolls back to the object start (pack.rs:358-372). Pack and index bytes unchanged.
- Writer policy (pure): class by kind (1 leaf; 2, 6, 7 tree; 3, 4 asset; 5 side), targets 16/16/64/64 MiB, an
  over-target object alone, classes never mixed, cap 2 GiB (D2.1).
- src/ts/drive/sync/tests/syncVectors.json: adds root body, bucket, state digest with sentinel and side order,
  inlay plaintext, portable parent, table bytes; S2 vectors unchanged.

### S3b (commit 2): session, view, push, verify, adoption, repair, leftovers

Session (S5; precedent rtb_native.rs `SlotState{Empty,Idle,Busy{token,mark}}`, `Taken`, :640-800):
- `SessionState` (managed): `Mutex<Slot>`, Slot = `Empty | Idle(Session) | Busy{token, revoked: Arc<AtomicBool>}`. The
  mutex is held only to take or put back, never during work, never while taking the record lock.
- A call takes the Session out, works unlocked, checks `revoked` at each object boundary and between range reads, puts
  it back on exit; a concurrent call answers `busy`. TS issues session calls one at a time (no `Promise.all`).
- `revoke_on_reload` (desktop_shell.rs:637-643, Started on "main"): Idle -> `keys.clear()`, drop (run released), Empty;
  Busy -> set `revoked`; the in-flight call clears its keys at its next boundary, drops the session (the `OwnedRun` drop
  releases the run) and returns `session-gone`. Later calls: `session-gone`.
- `OwnedRun`: `SyncState.inner` becomes `Arc<Mutex<Inner>>` (record.rs:216-231) so the guard can span IPC calls;
  `RunGuard` (record.rs:234-242) stays for slot commands.
- `session_open(raw K_id||K_enc, header folderId)`: raw body in `Zeroizing` from entry. Order: gate;
  `begin_owned_run` (`busy`); read record (canon, at, tag); open sink; marker folderId != header -> `folder-changed`;
  bind; only then `SyncKeys::from_raw` (keys.rs:81-86) and a fresh token. Every refusal before `from_raw` zeroizes the
  raw body and releases the run (S8).
- Bind (PLAN-S2.md:235): one `rmw` decide (record.rs:268-286, Op::Update, allowed in a run): `folders` empty ->
  NewlyBound, writes `{folderId:{}}` (D2.5 shape); has folderId -> Bound, no write; another id -> FolderChanged, no
  write, `folder-changed` (G-b). Refused when `root.at` differs from the `at` read at sink open. `forget` keeps clearing
  `folders` and never touches `sync-base-*` (record.rs:304-314; MC-14971): a re-pick of the same folder is NewlyBound
  over the old base record, so no full upload.

Base record (`base.rs`; device state, D2.5; `held_file::write_durable` with TempNames prefix `sync-base-tmp-`, inside
the `sync-base-*` deny glob, desktop.json:73-76, and disjoint from record and table names, held_file.rs:60-69):
- `sync-base-<folderId>.json` = `{v:1, folderId, base:{snapId, state, manifestOid, lineage[<=256], tableGen,
  tableCheck} | null, pending: null | {kind:'push', snapId, packs:[], startedAt, choice?, tableGen?, tableCheck?,
  baseState?}, verifyFailed:[snapId], bad, seen, gc, runSeq}`. No `root` field (root presence by name, G1-M4).
  `verifyFailed` is top-level (A4): `push_begin` never touches it; only the advance of a root whose `supersedes` names
  an entry clears it. Base never names a `verifyFailed` id: `push_advance` refuses (`order`) a snapId in `verifyFailed`
  (N1). `choice` is opaque to S3 (S5 writes and validates it).
- Table file `sync-base-<folderId>-<gen>.table`: bytes from TS, `tableCheck` = SHA-256; Rust never parses it.
- v>1: `newer`, never written (G-a). Unparsable: `base-damaged` before any write, file kept (MC-14972). `seen`/`bad`
  changes ride the run's next record write, or one write at session close when dirty; a `newer` or `base-damaged`
  stop skips that write (I12, MC-14972).
- Cleanups run only after the view and precondition 1 pass and only over a parsed v1 record (E-a): delete this
  folder's tables other than `base.tableGen` and `pending.tableGen` (E6), and own temps `tmp/<deviceTag>-*` (D4.12).

View: Rust `view.rs` lists fresh every run; `classify_pair` per packId; `Pair::Short` = still arriving (not complete,
not damaged; PLAN-S2.md:236); locations = every complete location; index cache in memory keyed by (packId, rti size,
rtp size), dropped when either file leaves the listing (A3); roots returned as plaintext or `damaged`; `Pair::Newer`
and newer envelopes reported; `seen` updated. TS `syncView.ts`: classifies roots; R = union of closures of every ok
root (D4.3, no narrowing; own verify-failed roots included, dedupe still needs a complete location not in `bad`),
walked through `read_objects` (tree kinds 2, 6, 7 only; other oids come from their parents unread); a tree object
failing every location goes to `bad` and marks the view incomplete (S6 input).

Push preconditions (S6), before any folder or record write. Roots in `ignoredRoots` (this PC's `verifyFailed`) are
removed first, for 2(a) and 2(b) alike (N1):
1. Any newer root, index or envelope, a too-new local unit, or a base record v>1: stop `newer` (I12, G-a). An
   unparsable base record: stop `base-damaged` (MC-14972).
2. Publish only when (a) base is null and no ok, damaged or newer root exists other than this PC's `verifyFailed`
   roots (C1), or (b) base is not null and the tips of (ok roots minus this PC's `verifyFailed`) are exactly {base}.
   Otherwise `not-fast-forward` with the case (C3-C6, join, base gone).
3. With L: table missing or damaged while base is not null, or the restore signal fired: `needs-choice`, case `table`
   or `restore` (items 15, 11; asks are S5).
4. A pending push carrying `choice`: `needs-choice`, case `choice` (S5 resumes or drops it).

Push in durability order:
1. D4.1 `withBusy('sync', ...)` (new BusyKind member, process/memory/busyActions.ts:26-29); busy stops the unit, asset
   and inlay sweeps (P15). Flush pending saves.
2. D4.2 unlock -> fk; derive K_id, K_enc; `fk.fill(0)`; `session_open`; `K_enc.fill(0)` right after; `K_id` wiped and
   `session_close` called in the push's `finally` (E9, E-e; MC-698 best effort), so a TS throw never leaves the run held.
3. D4.3 view and R; recovery (step 11) first; preconditions 1, 2, 4.
4. D4.5 build: portable tree (table shortcut), assets (hash-named: oid from the name, no read; literal: Rust hash pass),
   inlays, sides, buckets, side map, state. state == base.state and nothing pending: no root (step 12 still runs).
   Precondition 3.
5. D4.6 dedupe (`need`): present iff in R with a complete location of exact size not in `bad`, or in own
   `pending.packs` at a location not in `bad`. Planned bytes are known now: below free space plus 2 x 64 MiB, the
   `onLowSpace` callback answers Continue or Cancel (G-p; S7 wires the dialog; Cancel writes nothing). No `no-space` stop.
6. D4.7 `push_begin(snapId, choice?)`: pending durable before the first pack (G1-M4); over an existing pending it
   carries the prior `pending.packs` forward, so verify counts their envelopes as new (E-d). Packs leaf, side, asset,
   then tree; per pair `.rtp` sync, publish, `sync_dir_soft`, `.rti` `put_file` (pack.rs:425-449), then the packId
   appended durably. Hash while sealing, every kind: leaf mismatch -> drop that table entry and rebuild once from step
   4 with the key untrusted (the judge then omits or stops per MC-14970); second -> `unstable` (G-k). Mutable kinds
   re-read at seal (A6): mismatch -> re-hash and re-seal once; again -> carry the parent root's entry if the parent
   root is ok in this view and that oid is in R with a complete location not in `bad`, else omit `changed` (D0.3);
   hash-named -> `unreadable`; envelope over 2^31 -> `too-large`; in-memory kinds -> `internal`.
   `AddErr::Abandoned{returned}`: TS re-sends `returned` into a new pack. Buckets, side map, omittedList and the final
   state are then built from the final entries (a root's state covers what it carries).
7. D4.8 `push_prepare(table bytes, baseState | keep)`: table file durable, then one record write naming
   `pending.tableGen`, `tableCheck`, `baseState` (commit point, G1-M5); `keep` = root-only publish keeps the recorded
   value (C2). `push_publish_root(body)`: refused while a pack is open or failed, or if snapId/folderId differ from
   pending; temp, `sync_all`, publish, `sync_dir`. Lineage = [base, ...base.lineage][:256] (base null: []);
   supersedes = base root's supersedes plus `verifyFailed`, new entries first, cap 256 (rule b'; own failed roots'
   lineage lies inside L').
8. D4.9 `push_verify(closure oids)`: re-open the root from disk; decrypt every index and tree object of this run; new
   envelopes = every entry of the packs in `pending.packs`; their total <= 256 MiB -> decrypt every one, else about 64
   leaf/side/asset envelopes drawn from them only (chunk-sampled for large assets); re-list and check every closure oid,
   reused included, for a complete location of exact size not in `bad`. Fail: location into `bad`, snapId into
   `verifyFailed`, base unmoved, pending kept (snapId, packs) (S2, N1).
9. D4.10 `push_advance`: one record write {base = snapId, state = pending.baseState, manifestOid, lineage and
   supersedes taken by Rust from the root body it re-opened at verify (the rts JSON, these fields only, in-run and at
   recovery alike, E-b), table gen and check from pending, `verifyFailed` minus those the root supersedes, pending
   null}; refused for a snapId in `verifyFailed`; then the old table file is deleted.
10. D4.11: S6.
11. D4.12 recovery at session start: pending snapId in `verifyFailed` -> treated as root absent whatever the folder
    holds: never re-verified, never adopted (I16, N1); its `pending.packs` count for dedupe (choice: precondition 4);
    the next push supersedes it. Otherwise root absent -> `pending.packs` count for dedupe (choice: precondition 4);
    root present -> TS walks its closure, Rust re-verifies as step 8; pass -> advance with `pending.baseState` whatever
    the local state (I16); fail -> `verifyFailed`, never adopted.
12. D4.13 own-tip, every run (also with no root): closure of the base root in this view; missing or damaged oids this
    run's build still holds (oid -> source map) are sealed into new packs (repair mode: packs, no pending, no root) and
    counted repaired; the rest counted gone. A repair-mode hash mismatch (a trusted local leaf that rotted) counts the
    item gone and drops its tail from the table: `repair_end` takes the table bytes without it and commits them as
    `push_prepare` does (table file durable, then one record write naming the new gen and check; base otherwise
    unchanged), so the next build reads and judges that unit (E-f).

State machine (`push.rs`): Idle -> Begun -> Packs -> Prepared -> Published -> Verified -> Advanced, and Repair -> Idle;
out of order -> `order`; Failed sticky until the next `push_begin`. Commands (`sync_folder_` prefix, lib.rs,
desktop-gated, token-bound): session_open, session_close, view, read_objects, need, base_read (record summary plus
table bytes, or `missing`/`damaged`), push_begin, put_objects (raw frames [kind u8][oid 32][plainLen u64le][bytes]),
obj_open/obj_write/obj_close, hash_assets, put_assets, push_prepare, push_publish_root, push_verify, push_advance,
repair_begin, repair_end. Rust reads assets through `addressable_violation` and `guarded_asset_path` (asset_batch.rs:108,
141). Codes `^[a-z-]+$`: busy, session-gone, order, folder-changed, newer, not-fast-forward, needs-choice,
store-damaged, unstable, moved, base-damaged (MC-14972), verify-failed, io, internal. Omission reasons changed,
unreadable, too-large: counted and listed (D0.5), none silent.

## Expected files

New Rust: sync_folder/{session.rs, view.rs, push.rs, base.rs, tests_session.rs, tests_view.rs, tests_push.rs,
tests_base.rs} (lib crate, declared in mod.rs). Changed Rust: sync_folder/{mod.rs, pack.rs, record.rs, slots.rs,
sink_desktop.rs, tests_pack.rs, tests_slots.rs, tests_sink.rs}; lib.rs (registration, managed state); desktop_shell.rs
(on_page_load hook). envelope.rs, ids.rs unchanged.
New TS (src/ts/drive/sync/): portable.ts, syncTable.ts, buckets.ts, inlayPlain.ts, syncSides.ts, stateDigest.ts,
snapshotRoot.ts, tips.ts, localState.ts, syncView.ts, syncSession.ts, baseRecord.ts, syncPush.ts; tests in
src/ts/drive/sync/tests/. Changed TS: objectIds.ts, syncNative.ts, syncKeys.ts, src/ts/process/memory/busyActions.ts,
src/ts/storage/store2/rtb/exportClosure.ts, src/ts/storage/store2/rtb/restoreBuild.ts; tests/syncVectors.json.
No locale, capability or workflow change.
Grants (one app-code writer at a time): S3a = TS builders, syncTable.ts, exportClosure.ts, restoreBuild.ts,
objectIds.ts, vectors, pack.rs, policy, their tests. S3b = the rest. No grant: rtb_native.rs, asset_batch.rs, store2
format/keys/commit, rtbExport.ts, locales, capabilities.

## Invariants and compatibility

- DESIGN numbering: I2 write-once; I3 `.rti` after `.rtp`, root last, base after verify incl. exact-size closure; I6
  authenticated reads, every location; I10 device-local never read; I12 newer anywhere writes nothing; I15 dedupe only R
  and own pending, never `bad`-only; I16 adoption with `pending.baseState`, verify-failed never adopted (base never
  names a `verifyFailed` id; own verify-failed roots ignored for tips and the empty-folder test); I21; I23; I24.
- Folder bytes only through SyncSink; base record, table and asset reads are app-data device state (D2.5).
- MC-175/MC-223/MC-774: store2, `.bin`, `.rtb` bytes and readers unchanged (I9); the hook is off for the `.rtb` export.
  MC-350: no store2 change; base record v1 new; v>1 kept; unparsable kept (MC-14972). MC-14740..14747 unchanged.
  MC-698: best-effort wipes.
- Lock order: RootsLock, GrantsLock, record lock (leaf); session-slot mutex only to take or put back.
- Survey: 1 withBusy (P15); 2 `req` into the root, check in S4a; 3 no desktop preflight confirm (E8); 4 asset writes
  S4b; 5 inlay sweep stops on busy.
- Known limitation (E7): `chromemory-vectors` reads skip a failing folder with a console warning (sideStores.ts:173-205);
  a side body may carry a partial rebuildable cache, as the `.rtb` export does; the sentinel does not cover it.

## Acceptance scenarios

S3a: A-a1 TS and Rust agree on every vector; A-a2 a one-message append changes only the chain to the manifest; A-a3
streamed and whole-buffer packs are byte-identical; A-a4 with the hook off every `.rtb` test stays green.
S3b: A-b1 first push, verify, base advance (DESIGN A1, A3); A-b2 an unchanged run with a complete own-tip closure
writes no pack and no root; A-b3 the four S3-CRASH cases; A-b4 slot commands `busy` under a session, pick and forget
refused; A-b5 reload during an in-flight call: `session-gone`, keys zero, run released; A-b6 folderChanged before keys
or token; A-b7 omissions counted and listed, MC-14970 units included, a damaged manifest stops `store-damaged`; A-b8
verify failure keeps base and the next push supersedes, across a crash, including a failed first push (base null) and
a failed root whose re-verify would now pass (never adopted); A-b9 own-tip repair; A-b10 not-fast-forward and newer
stop before any write; A-b11 forget and re-pick keeps base (MC-14971); A-b12 initFolder wipes fk on every failure.

## Required tests

DESIGN rows are guards (new) whose paired DESIGN mutant is the red evidence; S3-FKWIPE is the one regression
reproducer. Every pairing is DESIGNED, NOT DEMONSTRATED. Fixtures per MC-329 and DESIGN "Required tests" (real encoder
and `commit.ts` on an in-memory byte store; `saveAssetBytes` naming plus a customId literal; `writeAppInlay`;
`SideBackends`; real S2/S3 writers on `test_mem_sink` or DesktopSink in a uuid temp dir; `buildSlotWith`). Durable-state
rows split: Rust rows drive the state machine and base record with Rust-built closures; TS rows drive `syncPush.ts` over
a recording fake `SyncNative` holding an in-memory base record and folder model and throwing at named crash points.

DESIGN S3 rows (scenario = DESIGN text; only plan fixture detail added):

| id | class | pre-fix base / red under | fixture (plan detail) |
|---|---|---|---|
| S3-DET | guard | none / M8 | real `.rtb` export from A, restore into B, same K_id |
| S3-DELTA | guard | none / no DESIGN mutant | real encoder across a seal boundary |
| S3-ORDER | guard | none / M7, M52 | recording sink plus record op log (table before record) |
| S3-TABLE | guard | none / M9 | real store, table entry edited; table deleted |
| S3-LOCAL | guard | none / M10 | all side stores populated |
| S3-SIDE | guard | none / M30 | SideBackends fakes |
| S3-HASH | guard | none / M36 | real store, corrupted hash-named asset (Rust and TS) |
| S3-HASHALL | guard | none / M64, M78 | change hook between build and seal (once or twice); inlay and side re-read at seal (A6) |
| S3-CARRY | guard | none / M78, M79 | two profiles; B's no-push half plain (M77 is S4's, C5) |
| S3-OMITLOOP | guard | none / M81, M98 | corrupted asset; throwing side probe. Pull half = S4-OMITPULL, retention/GC half = S6-RET (deferred) |
| S3-VERIFYALL | guard | none / M69, M-s3p | post-write flip in a new leaf envelope; pre-existing closure above a cfg(test)-lowered limit, small run; recording sink shows every new entry read and no old envelope read |
| S3-CACHE | guard | none / M70 | fake listing |
| S3-MAXV | guard | none / M-s3x | the only leaf of one type is a table hit |
| S3-CRASH | guard | none / M33 (b), M34 (c), M81 (d) | Rust crash points plus the TS fake |
| S3-RESUME | guard | none / M-s3c2 | crash after two pairs; a second `push_begin` carries the first attempt's packs and verify decrypts their envelopes (E-d) |
| S3-DEDUPE-R | guard | none / M27, M66 | two fake views |
| S3-OWNTIP | guard | none / M28 | sink drop and flip; held and not-held oids; a rotted trusted local leaf: counted gone, tail dropped from the table, next build reads it (E-f) |
| S3-SIZE | guard | none / M41 (view level) | cut `.rtp` |
| S3-RESTORESIG | guard | none / M48 | real restore; ordinary edit; damaged table gives case `table` (the ask is S5-MAYBE) |
| S3-POLICY | guard | none / M-s3w | pure planner |

New rows (fresh ids):

| id | scenario | class | pre-fix base / red under | fixture |
|---|---|---|---|---|
| S3-UNIT | MC-14970: damaged task preset unit and conversation chunk omitted `unreadable`, conversation entry removed; damaged chat chunk stops `store-damaged`, nothing written; damaged committed manifest frame (export kind `root`) stops `store-damaged`, not `io`, nothing written; next Sync no edit: no push | guard | none / M-s3m, M-s3n, M-s3rt | real store, flipped frame bytes (chunk, preset, committed manifest) |
| S3-PRECOND | base b0 plus t1 on b0: `not-fast-forward`; `rts:2`, `Pair::Newer`, `max` above build: `newer`; base null with another PC's ok root: `not-fast-forward`; listing byte-identical; base, pending and `verifyFailed` unchanged; on the `newer` cases the record file is byte-identical (E-a) | guard | none / M-s3k, M-s3l | real writer roots |
| S3-VFKEEP | base b0; r1 (authenticating root, a new leaf envelope flipped) fails verify; push_begin(r2); crash before r2's root; next run: precondition 2 passes (not `not-fast-forward`), r1 not a tip, the new root has parent b0 and supersedes r1, `verifyFailed` cleared only at its advance | guard | none / M-s3o, M-s3v1 | Rust crash points plus the TS fake over real writer roots |
| S3-VFNULL | base null; first push r1 fails verify; next run publishes with `parent = null`, `supersedes` contains r1, and advances; once with r1 ok (leaf envelope flipped) and once with r1 damaged (root envelope flipped) | guard | none / M-s3v2 | TS fake over real writer roots; DesktopSink temp dir |
| S3-VFNOADOPT | pending r1 in `verifyFailed`; before the next run its missing oid gains a complete location (another pack, as another PC would upload), so a re-verify would pass; recovery issues no `push_verify`/`push_advance` for r1; base unchanged; the next push supersedes r1. Rust half: `push_advance` for a snapId in `verifyFailed` answers `order`, record unchanged | guard | none / M-s3v3 (Rust), M-s3v4 (TS) | Rust state machine on temp app data; recording TS fake |
| S3-TABLEKEEP | crash after the commit point: pending table kept, adopted base names an existing table; stale tables deleted; no record names a non-durable table; no table deleted over a `newer` view or an unparsable record (E-a) | guard | none / M-s3s, M-s3z | temp app data |
| S3-RESEAL1 | a source changing on every read: exactly two seals, then carry or omit | guard | none / M-s3y | always-firing hook |
| S3-OWNTEMP | own `tmp/<deviceTag>-*` deleted at recovery; others kept; none deleted when precondition 1 fires (E-a) | guard | none / M-s3q | DesktopSink temp dir |
| S3-SHORT | `Pair::Short` neither present for dedupe nor damaged in `seen` | guard | none / M-s3r | cut `.rti` |
| S3-BIND | NewlyBound writes `{folderId:{}}`; Bound, FolderChanged write nothing; FolderChanged before `from_raw` and token, raw body zero; changed `at` refused; race | guard | none / M-g, M-s3u | record.rs test_hook |
| S3-FORGET | forget, re-pick same folder: NewlyBound, base and table kept, next push dedupes all | guard, passes before and after | none / M-s3i | temp app data |
| S3-RELOAD | reload idle and during an in-flight streamed call: `session-gone`, keys probe zero, `running()` false, next call `session-gone` | guard | none / M-s3e | SessionState, direct `revoke_on_reload` |
| S3-SESSION | concurrent session call `busy`; `syncPush.ts` never overlaps calls | guard | none / M-s3j | threads; recording fake |
| S3-KEYS | fk zero after `session_open`, K_enc after it, K_id after the push, on success and throw; `session_close` called and `running()` false after a throw (E-e) | guard (MC-698 best effort) | none / M-s3t | injected rng, fake native |
| S3-L1 | slot commands `busy` while a run holds the lock | guard | none / M-s3a | DesktopSink temp dir |
| S3-R2 | keep=A over {A created 10, B created 5 replaces A}: keep-named | guard, passes before and after | none / M-s3h | buildSlotWith |
| S3-T2 | v2 slot beside a commit-failing v1 slot: `newer` | guard, passes before and after | none / M-s3b | real slots |
| S3-FKWIPE | initFolder wipes fk when `aead` throws in verifySlot and when initCommit rejects | regression reproducer, DESIGNED, NOT DEMONSTRATED | base 263c540fe: the fk the injected rng returned is not all zero after the throw (syncKeys.ts:496-506, no try) | injected rng, aead, native |
| S3-CXTIDY | refused target name leaves no temp | guard (tidy, E4; seam is new) | none / M-s3d | cfg(test) path_of fault seam |
| S3-STREAM | streamed equals whole-buffer object | guard | none / M-s3f | random 3 MiB object |
| S3-VEC | TS and Rust agree on new vectors, sentinel and side order included | guard | none | syncVectors.json |
| ALL | existing `rtbExport*`, `rtbRestore*`, store2 rtb, sideStores, S2 sync Rust and vitest green | compatibility guard, passes before and after | none | existing |

## Mutants to kill

DESIGN mutants (DESIGN meanings): M7, M52 -> S3-ORDER; M8 -> S3-DET (S4-EQ later); M9 -> S3-TABLE; M10 -> S3-LOCAL;
M27 -> S3-DEDUPE-R; M28 -> S3-OWNTIP; M30 -> S3-SIDE; M33 -> S3-CRASH(b); M34 -> S3-CRASH(c); M36 -> S3-HASH;
M41 -> S3-SIZE; M48 -> S3-RESTORESIG; M64 -> S3-HASHALL; M66 -> S3-DEDUPE-R (S4-DAMAGED later); M69 -> S3-VERIFYALL;
M70 -> S3-CACHE; M78 -> S3-HASHALL, S3-CARRY; M79 -> S3-CARRY; M81 -> S3-OMITLOOP, S3-CRASH(d); M98 -> S3-OMITLOOP
(C1 row). M80 (retention/GC gated on `omitted`) deferred to S6-RET: S3 has no retention code to mutate. Not S3: M77
(S4, C5), M57 and M99 (S5).

Plan mutants (fresh ids):

| mutant | breaks | killed by |
|---|---|---|
| M-g (PLAN-S2) | binding writes on Bound or FolderChanged | S3-BIND |
| M-s3a | slot commands skip the run lock | S3-L1 |
| M-s3b | commitFail tested before newerPresent | S3-T2 |
| M-s3c | initFolder skips the fk wipe on failure | S3-FKWIPE |
| M-s3c2 | resume ignores `pending.packs` | S3-RESUME |
| M-s3d | create_temp before path_of | S3-CXTIDY |
| M-s3e | reload does not revoke a busy session | S3-RELOAD |
| M-s3f | write_part drops a tail chunk | S3-STREAM |
| M-s3h | keep-named refusal only when the replacer orders above | S3-R2 |
| M-s3i | forget deletes `sync-base-*` | S3-FORGET |
| M-s3j | slot mutex held for the call (second call blocks, not `busy`) | S3-SESSION |
| M-s3k | publish whenever L, tips unchecked | S3-PRECOND |
| M-s3l | newer root or index ignored | S3-PRECOND |
| M-s3m | damaged unit omitted at any row | S3-UNIT |
| M-s3n | stop on an O3 or conversation unit | S3-UNIT |
| M-s3o | push_begin resets `verifyFailed` | S3-VFKEEP |
| M-s3p | verify threshold and sample over the closure | S3-VERIFYALL |
| M-s3q | own temps kept at recovery | S3-OWNTEMP |
| M-s3r | `Pair::Short` treated as damaged | S3-SHORT |
| M-s3rt | export kind `root` mapped to `io` | S3-UNIT (damaged manifest case) |
| M-s3s | table cleanup keeps only `base.tableGen` | S3-TABLEKEEP |
| M-s3t | K_enc not wiped after session_open | S3-KEYS |
| M-s3u | keys installed before the bind decide | S3-BIND |
| M-s3v1 | precondition 2(b) subtracts `verifyFailed` from the tips after rule (a) instead of from the root set before it | S3-VFKEEP |
| M-s3v2 | precondition 2(a) counts this PC's own `verifyFailed` roots as existing roots | S3-VFNULL |
| M-s3v3 | `push_advance` accepts a snapId in `verifyFailed` | S3-VFNOADOPT (Rust half) |
| M-s3v4 | recovery re-verifies and adopts a pending root whose snapId is in `verifyFailed` | S3-VFNOADOPT (TS half) |
| M-s3w | over-target object shares a pack | S3-POLICY |
| M-s3x | `max` from read leaves only | S3-MAXV |
| M-s3y | re-seal repeated until success | S3-RESEAL1 |
| M-s3z | record names `pending.tableGen` before the table file is durable | S3-TABLEKEEP |

## Risks and trade-offs

- Size 9,000-12,000 lines incl. tests (INFERRED: S2 was 2x its plan, 4x its DESIGN row). One PR as briefed; Gate 2 per
  commit. If S3b exceeds about 7,000 lines at Gate 2, own-tip repair could move to S6 as a scope cut with its own issue
  (asked then).
- The hook touches the `.rtb` export's walker; it is opt-in and absent for the export (row ALL). A sync-local copy of the
  MC-14970 walk would need a parity test and could drift.
- Table: a 10+ MB file per base advance; DESIGN keeps "drop the table" open if DIAG shows it does not pay. The E-f
  repair-mode drop adds a table rewrite only when a trusted local leaf has rotted.
- In-memory index cache (A3): an app restart re-reads every `.rti` once (about 620 small files on the maintainer's
  library); the D2.1 disk cache is a follow-up if DIAG-1 shows index load matters.
- R over every ok root decrypts all distinct tree objects each run (DESIGN accepted).
- The N1 rule makes the TS skip and the Rust `push_advance` refusal two layers of one invariant; each has its own
  mutant and test half, so neither masks the other in its own row.
- S4 obligation: a pulled root may omit a conversation (MC-14970); S4's plan decides how a puller treats a unit named in
  `omittedList` (named by conversation id). Not decided here.

## DESIGN amendments (design choices, not rulings; recorded in the S3 handoff; E1)

- A1 table entry carries the frame `fmt` byte; the table lives in `sync-base-<folderId>-<gen>.table` named by
  `tableGen`/`tableCheck` so the commit point stays one small record write; `pending.tableDelta` = the staged generation.
- A2 state digest domain byte 0x04 in place of the "state" label; sentinel = 32 zero bytes.
- A3 index cache in memory keyed by (packId, rti size, rtp size) instead of `sync-cache/`.
- A4 `verifyFailed` top-level in the base record (G1-M6 lifetime unchanged).
- A5 kinds: 1 leaf, 2 portable parent, 3 asset, 4 inlay, 5 side, 6 bucket, 7 omittedList, 8 unused (envelope.rs:44).
- A6 the optional single-buffer sealing of D0.3 is not used; every mutable kind re-reads at seal (S3-HASHALL as written).
Format freeze stays at S7 (S2_HANDOFF.md:28).

## Gate 1 r2 disposition

| finding | disposition | exact change |
|---|---|---|
| N1 | ADDRESSED | (1) `tips.ts`: helper `ignoredRoots` removes this PC's `verifyFailed` snapIds (by name, ok and damaged alike) from the root set BEFORE rule (a); used by 2(a), 2(b), recovery and S5; R not narrowed. (2) Preconditions: lead sentence plus 2(a) "no ok, damaged or newer root exists other than this PC's `verifyFailed` roots" and 2(b) "tips of (ok roots minus this PC's `verifyFailed`) are exactly {base}". (3) Step 8 failure keeps pending; step 11 treats a pending snapId in `verifyFailed` as root absent (packs for dedupe), never re-verified or adopted; `push_advance` refuses a snapId in `verifyFailed` (`order`); base-record text "base never names a `verifyFailed` id"; I16 line extended. (4) Step 7 states lineage [] for base null. (5) Tests: S3-VFKEEP extended (precondition 2 passes, parent b0); new S3-VFNULL (base-null first push, r1 ok and r1 damaged; next root parent null, supersedes contains r1); new S3-VFNOADOPT (re-verify would now pass, still not adopted; Rust and TS halves). (6) Mutants M-s3v1 (subtract after tips), M-s3v2 (2(a) counts own failed roots), M-s3v3 (Rust advance accepts), M-s3v4 (TS recovery adopts). A-b8 reworded |
| N2 | ADDRESSED | S3a MC-14970 bullet: `root` (commit key or manifest damaged, missing, not binary, not a manifest key; exportClosure.ts:186-207) -> `store-damaged` per MC-14970 (Agents/mc/sync3.md:9); `unreadable` stays `io`. S3-UNIT gains a damaged committed manifest case asserting `store-damaged` and nothing written; mutant M-s3rt ("`root` -> `io`"); A-b7 extended. The never-committed-store sub-case (commit key `absent`, no current manifest) is Open item 6 with a recommendation |
| E-a | ADDRESSED | Cleanups (stale tables, own temps) run only after the view and precondition 1 pass and only over a parsed v1 record; `newer` and `base-damaged` stops skip the session-close `seen`/`bad` write. S3-PRECOND: base/pending/`verifyFailed` unchanged on every stop, record byte-identical on `newer`; S3-TABLEKEEP and S3-OWNTEMP gain the no-delete-on-precondition-1 case |
| E-b | ADDRESSED | Step 9: `manifestOid`, `lineage` and `supersedes` taken by Rust from the root body it re-opened at verify (rts JSON, these fields only), in-run and at recovery alike |
| E-c | ADDRESSED | `stateDigest.ts`: side ids sorted by UTF-8 bytes; a `changed`-omitted side contributes no entry; sentinel only for the permanent unreadable case; pinned in a vector (S3-VEC) |
| E-d | ADDRESSED | Step 6: `push_begin` over an existing pending carries the prior `pending.packs` forward; S3-RESUME fixture asserts verify decrypts the first attempt's envelopes. Step 5: own pending entries count only at a location not in `bad` (I15) |
| E-e | ADDRESSED | Step 2: `session_close` in the same `finally` as the K_id wipe; S3-KEYS asserts `running()` false after a throw |
| E-f | ADDRESSED | Step 12: repair-mode hash mismatch counts the item gone and drops its tail from the table via `repair_end` (table durable, then one record write; base otherwise unchanged); S3-OWNTIP fixture case added |
| E-g | ADDRESSED | MQ1 block and Open item 1 replaced by MC-14972 (a); base-record and codes text cite MC-14972 |
| Non-blocking: restore signal | ADDRESSED | "walked trust-eligible leaves > 0 (list leaves never count)" |
| Non-blocking: orphan sibling chunks | ADDRESSED | oid -> source map limited to oids the portable manifest reaches |
| Simpler path (advisory) | ADOPTED for N1 | The single `ignoredRoots` helper is the advisory's "roots this PC must ignore"; no rewrite-alternative section (no structural cause substantiated) |

## Gate 1 r1 disposition

| finding | disposition | change or rebuttal |
|---|---|---|
| S1 | ADDRESSED | DESIGN rows restored in id and meaning; DESIGN mutants mapped by DESIGN meaning; r1's own mutants renamed M-s3*; new rows fresh. Deferred halves named (S3-OMITLOOP pull -> S4-OMITPULL, retention -> S6-RET; M80 -> S6). The traced M81 loop is closed by localState.ts: digest and `baseState` both use the name-derived oid |
| S2 | ADDRESSED | Push step 8 states D4.9 (threshold and sample over this run's new envelopes, every index and tree object, exact-size closure check); S3-VERIFYALL fixture detail; M-s3p |
| S3 | ADDRESSED, option (i) | Table hit via the `trust` hook with the Ref check; `base_read` returns the table; restore signal per D1; S3-TABLE, S3-RESTORESIG, M9, M48 as DESIGN; precondition 3 hands the item 11/15 case to S5 |
| S4 | ADDRESSED | Top-level `verifyFailed` (A4), untouched by push_begin, cleared by a superseding advance; S3-VFKEEP, M-s3o (a new row rather than editing DESIGN's S3-CRASH(c), per S1) |
| S5 | ADDRESSED, pattern (b) | Take-out slot, mark outside the session, one call at a time, concurrent `busy`, TS never parallel, keys cleared at revoke when idle else at the in-flight exit, run released there; S3-RELOAD in-flight case, S3-SESSION, M-s3j |
| S6 | ADDRESSED (corrected in r3 by N1) | Preconditions 1-2: `newer` for any newer root/index/envelope/local unit/base v>1; publish only on an empty folder (own failed roots ignored) or tips of (ok roots minus verifyFailed) == {base}; else `not-fast-forward`; S3-PRECOND, M-s3k, M-s3l |
| S7 | ADDRESSED | Detection = the export judge (`checkFramedUnit`); rewrite = exported `withoutOmitted` (no copy, so no parity test needed); conversation removal; omittedList unit shape; D0.4 statement; `store-damaged`; S3-UNIT, M-s3m, M-s3n. A trusted leaf missing from R is read at seal and goes through the rebuild, where the judge applies the ruling |
| S8 | ADDRESSED | Bound writes nothing (obligation kept verbatim); NewlyBound writes `{folderId:{}}`; FolderChanged refused before `from_raw` and token, raw body zeroized; `pick` field dropped; M-g, M-s3u |
| S9 | ADDRESSED | TS is the only walker (build, R, own-tip, adoption, verify closure); R over every ok root as D4.3, so no narrowing deviation |
| E1 | ADDRESSED | No MC for design choices (A1-A6); MC-14970/14971 cited; MQ1 became MC-14972 |
| E2 | ADDRESSED | DESIGN invariant numbers; commit point cited as G1-M5 |
| E3 | ADDRESSED | Tests and vectors under src/ts/drive/sync/tests/; busyActions path corrected to src/ts/process/memory/busyActions.ts (found on re-read) |
| E4 | ADDRESSED | S3-CXTIDY is a tidy guard with a cfg(test) seam; S3-FKWIPE the only reproducer |
| E5 | ADDRESSED | Estimate 9,000-12,000; the false freeze argument removed; one PR kept because the brief requires it |
| E6 | ADDRESSED | Table keep rule; temp prefix; no `root` field; sentinel pinned; Ref elements 1-2; own temps (S3-OWNTEMP); `Pair::Short` (S3-SHORT); own-tip every run, A-b2 reworded; cache deviation A3; keys via the referenced set (`listRtbAssets`); free space = G-p after dedupe via `onLowSpace`, no `no-space` stop |
| E7 | ADDRESSED | Known-limitation line |
| E8 | ACCEPTED | No preflight confirm; no BusyKind map; side over 2 GiB `too-large` without an ask |
| E9 | ADDRESSED | K_enc wiped after session_open, K_id in `finally`; S3-KEYS, M-s3t |
| E10 | ADDRESSED | Rust `state_digest` dropped; ids.rs unchanged |
| Non-blocking: bucket size | ADDRESSED | Size from the sized listing, no per-file stat; kept because S4's equal class compares hash-named sizes (D5.3) |
| Non-blocking: forget row | ADDRESSED | S3-FORGET, M-s3i |
| Simpler path (advisory) | PARTLY ADOPTED | One TS walker adopted. Table replacement not taken before DIAG data. S3a as its own PR not taken (brief). No rewrite-alternative section: no structural cause beyond S9 is substantiated |

## Premises

REOPENED this round (r3, sync3 worktree at 263c540fe):
- P19 export `root` kind sites: commit key not parsed / absent (:186-188), no current manifest (:189-191), not a manifest
  key (:194-196), manifest missing or not binary (:201-204), manifest `damaged` (:205-208); `unreadable` only from
  `Store2BackendError` (:117-119, :198-200, :252-254): exportClosure.ts.
- P20 MC-14970 text "any other damaged unit stops the push with `store-damaged`" (Kind: product ruling) and MC-14972
  (Kind: product ruling): Agents/mc/sync3.md:5-24.
- P21 DESIGN rule (a) over ok roots (DESIGN.md:265), 4.12 verify-fail path "never adopted; the next push publishes with
  `parent = old base` and `supersedes += {it}`" (DESIGN.md:323), I16 (DESIGN.md:514), S3-CRASH(c) (DESIGN.md:603).
REOPENED in r2 (sync3 worktree at 263c540fe):
- P1 OMITTABLE_ROWS: rows.ts:28-47. P2 `withoutOmitted` private, removes conversation entries: restoreBuild.ts:161-179.
- P3 export judge, `allO3`, `moved` re-check, lists read for the referenced set: exportClosure.ts:168-393.
- P4 `listRtbAssets`: rtbExportSources.ts:133-144; ReferencedSet is a predicate: referencedSet.ts:39-47.
- P5 frame fmt/codec, readable frames have codec == FRAME_CODEC: frame.ts:53-94; `refOfFrame`: :97-102.
- P6 `rmw` refusal, `forget` clears `folders`, `RunGuard<'a>`, plain Mutex inner: record.rs:216-382.
- P7 `from_raw` wipe, `clear(&mut self)`, `probe`: keys.rs:75-121.
- P8 `add_object`, rollback, `Abandoned`, `finish` order, `Pair::Short`: pack.rs:211-449.
- P9 `OBJ_LEN_CAP`, `MAX_OBJECT_KIND = 8`, `Mismatch`: envelope.rs:40-46, 491-499.
- P10 `create_exclusive` returns at `path_of` without cleanup: sink_desktop.rs:522-556.
- P11 slot commands take no run lock; no `SlotsCode::Busy`: slots.rs:61-64, 632-661.
- P12 initFolder no try; unlock order: syncKeys.ts:338-378, 482-507. P13 0x04 reserved: objectIds.ts:4-17, ids.rs:1-23.
- P14 TempNames exact match and sweep: held_file.rs:42-70, 326-339; deny globs: desktop.json:69-84.
- P15 on_page_load: desktop_shell.rs:636-643. P16 slot precedent: rtb_native.rs:640-800.
- P17 `readSideStore` shapes, vectors skip: sideStores.ts:93-242. P18 BusyKind, `withBusy`: busyActions.ts:26-29, 202.
These r2 premises are INHERITED in r3 (not re-opened this round; Gate 1 r2 re-checked several, gate1-r2.md "Snapshot checked").
INHERITED FROM SIZING / r1 (several re-checked in gate1-r1.md "Premises re-checked"): busy stops the sweeps
(autoGc.ts:100, maintenance.ts:96, 151); `readReq` too-new (schema.ts:235-243, versions.ts:54); asset guards
(asset_batch.rs:108, 141); hash-named names are SHA-256 hex (globalApi.svelte.ts:386); `encodeSideLine`
(sideLines.ts:189); `openInlay` (inlayBackupExport.ts:257); raw-body precedent (rtb_native.rs:1303-1325); lib.rs
registration block; DESIGN steps, invariants and rows; S2 leftovers.
Not re-opened in r3: whether Rust's `push_publish_root` already parses the root JSON for snapId/folderId (E-b relies on
Rust reading those few rts JSON fields, which the r2 plan's publish check already implies).

## Maintainer questions

None open. MQ1 was answered (a) and recorded as MC-14972 (Kind: product ruling): an unparsable base record stops the
push with `base-damaged` before any write and keeps the file; the way out is S5's join dialog, whose recorded choice
replaces the file.

## Open items

1. MC-14972 (a): stop `base-damaged` before any write, keep the file; way out = S5 join. Nothing blocks.
2. `moved` during the build: recommended stop `moved` ("Sync again"), as the `.rtb` export does (exportClosure.ts:226-229);
   error behaviour following a precedent; the orchestrator decides whether it needs an ask.
3. Senior-advisor challenge before implementation (base record, table file, root body).
4. Gate 2 obligation: the D1 grep for `parseStore2Key` on portable Ref tails.
5. Artifacts: C:\Users\yor42\AppData\Local\Temp\sync3-design3\plan.md only. No repository writes, no git operations,
   no code run.
6. Never-committed store (commit key `absent`, or a commit key naming no current manifest; export kind `root`):
   error behaviour not settled by MC-14970, which speaks of damaged units. Recommended: the same `store-damaged` stop
   in S3 (nothing written; one mapping for every `root` kind, so M-s3rt stays a single rule), with S7 free to word that
   case separately. Alternative: a distinct `nothing-saved` code or a no-op push, which would need the hook caller to
   classify the commit key before the walk. Whether a bound desktop profile can reach this state after step 1's flush
   is not traced (UNCERTAIN). Precedent-following error behaviour; the orchestrator decides whether it needs an ask.
