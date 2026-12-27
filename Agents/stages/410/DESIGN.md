# #410 design: incremental sync folder between Tauri desktops

Status: S0 design, Gate 1 passed in round 4 as [PASS WITH CONDITIONS] (doctrine token [EDITORIAL]); conditions C1-C6 are closed in this text (see "Gate 1 conditions closed"). Gate 2 (doc-verifier): see PR.
Date: 2026-12-18. Base: origin/main 0ac1d2d38. Design only; no application code is changed by this document.
Issue: yor42/RisuTanium #410. Maintainer rulings: `Agents/mc/fm410.md` (MC-12970..MC-12978 for the paused full-file design, MC-12979 items 1-19 for sync).
Accepted source: the by-reference pair plan-v5 (SHA-256 prefix 1BC0E9E3) plus plan-v6 (05C90A72), compressed here, with the round-4 conditions applied. The paused full-`.rtb` design is summarised in Appendix A.

Labels used below. READ = source opened by a designer or reviewer and cited with file:line (citations are those verified in the plan and its Gate 1 rounds, not re-read for this document). INFERRED = reasoning. UNCERTAIN = not verified. Tests and mutants are DESIGNED, NOT DEMONSTRATED until the stage that owns them runs them.

Section numbers follow the plan so that the Gate 1 records can be cross-read: "4.7" is push step 7, "5.3" is the install, "5.1.2" the Theirs order, "2.3" head selection.

## Purpose and maintainer intent

The maintainer's original idea for #410 (relayed by lane A on 2026-12-18, MC-12979) was an incremental backup of save data that "can be easily and quickly synced between different Tauri instances", not "multiple .rtb files in a single folder". This design gives that: a sync folder that two or more desktop PCs share through a sync tool (MEGA, Dropbox or Google Drive, Syncthing/NAS/SMB, or a USB drive; MC-12979 item 13). One **Sync** button pulls, pushes or asks; only changed chats and characters travel, and a pull applies them in place (items 1, 8). Everything in the folder is sealed under one folder key wrapped by a password typed on every run (items 3, 14). Both PCs changing data at once is resolved by the user picking a whole-state side, never by merging (items 5, 9, 17).

Goals: fast incremental syncs of a very large library (the maintainer's measured library is 41,578,136,604 bytes with 451,832 assets, about 39,378.7 MiB of assets and roughly 274 MiB of everything else; INHERITED FROM SIZING); no silent data loss on crash, divergence, rollback or damage; no new surface for a page to see absolute paths; `.bin` and `.rtb` untouched.

## Requirements and binding rulings

**Binding:**
- MC-12979 items 1-19, plus its unchanged list: desktop first, Android after #1920, manual runs only (no unattended or scheduled sync), no remembered secrets, no biometrics.
- MC-175, MC-223 and MC-774: `.bin` is untouched; the folder is fork-only.
- MC-350, from the moment Android uses the folder.
- MC-688 (content-addressed folder with snapshot manifests and GC by reference, as the design's base idea).
- MC-698 items 1-3 and 6; item 4 is amended for the folder (item 3 of MC-12979); item 5 is out of scope.
- MC-3074 and MC-3076 (connection keys the Android Keystore cannot decrypt: written empty after a confirm; platform `none` on desktop).
- MC-3415 and MC-2252 still apply to `.rtb`/`.bin` restore only (a pull keeps approvals, item 4).
- MC-8003 to MC-8005, MC-8040, MC-327 items 4, 6 and 11, MC-1096 Q5-Q8, MC-2047 (plugin grants cleared by restore), and MC-12972 to MC-12978 as carried over in the table below.
- **MC-12971 does not carry over to the sync folder** (item 19). It still applies to the paused full-file design (Appendix A). MC-12970 is replaced by item 6 for the folder.

**Settled by MC-12979 (not open):**

| Item | Ruling in short |
|---|---|
| 1 | Per-chat delta: only changed chats/characters travel and are applied in place |
| 2 | A fork-only sync-folder layout is allowed; `.rtb`/`.bin` unchanged; single-file `.rtb` export stays; amends "no format change" and "full self-contained `.rtb`" of 2026-12-16 for the folder only |
| 3 | Everything sealed under one folder key wrapped by the password (assets too); password still typed each time; amends MC-698's fresh key per file for the folder only |
| 4 | A pull keeps this PC's approvals and grants; `.rtb`/`.bin` restore still clears them |
| 5 | On divergence the user picks a whole-state side; no merge |
| 6 | Retention: newest 3 of the shared history plus unmerged branch tips, whoever wrote them (replaces MC-12970 for the folder) |
| 7 | All settings and memory/search/plugin storage sync; UI prefs, plugin permissions and Android-wrapped keys stay per PC |
| 8 | One Sync button: pulls, pushes or asks by sync history, not clocks, then shows a summary |
| 9 | Divergence dialog: use the other PC's sync / keep this PC's data and publish it / Cancel (default); lists differing characters and chats; the losing side stays until clean-up |
| 10 | GC grace 7 days; a PC offline longer is detected (never silent) and repaired by re-uploading from that PC |
| 11 | After a `.rtb`/`.bin` restore on a bound PC: name it ("This PC's data was replaced by a restore since the last sync") and ask before publishing |
| 12 | No extra clearing of approvals; hash binding already re-asks for changed code |
| 13 | Tools to suit: MEGA with MegaSync, Dropbox / Google Drive, Syncthing / NAS / SMB, USB / external drive (OneDrive not selected) |
| 14 | Packs in v1 (about 1-2 thousand files, not about 480k); dead space reported; repack is a follow-up |
| 15 | Missing or damaged base table: ask "This PC's data may have been replaced since the last sync" with Publish / Cancel before publishing |
| 16 | Folder rolled back to an older sync: never pull; ask "The sync folder went back to an older sync (from <device>, <time>), maybe by a version restore in your sync app. Publish this PC's data again?" Publish / Cancel |
| 17 | Two or more competing newest syncs: keep every "use <PC>'s sync" choice plus keep mine and Cancel; supersede by history ids; all replacing writes after the commit under one recovery record |
| 18 | A damaged or incomplete latest sync that its writing PC cannot repair, with no local changes: show "Keep this PC's data and publish it" next to Cancel (default); the choice supersedes the broken tip |
| 19 | Left-out data in the sync folder: every Sync names the left-out items on its result card; old syncs are still cleaned up (newest 3 kept); cleanup never blocks on left-out data |

**Carry-over of MC-12970..MC-12978 (paused full-file design) to the sync folder:**

| MC | Status | Rule here |
|---|---|---|
| 12970 only this PC's own backups pruned | REPLACED by item 6 | Retention keeps the newest 3 of the head's lineage plus every tip, whoever wrote them (section 6) |
| 12971 left-out data blocks prune | DOES NOT CARRY OVER (item 19) | Each Sync's result card names the left-out items of the root it ends on (0.5). Retention and GC run regardless. Mutable items that changed mid-push are carried from the parent, not left out (0.3) |
| 12972 user-confirmed delete of leftovers | ADAPTS | "Clean up the sync folder" lists strays, damaged roots (not "still arriving"), damaged indexes (not still arriving) and half files that section 6 calls due; after a confirm it moves damaged files aside and deletes the rest; never lists dot-files or unknown top-level folders |
| 12973 low-space warn and continue | CARRIES OVER | The estimate is the bytes of the packs this run will write, or for a pull the additive bytes plus the stage |
| 12974 overlap with a workspace warns at pick | CARRIES OVER | Same Rust check |
| 12975 sampled content check before prune | ADAPTS | Full decrypt of the new root, this run's index and tree objects, and every new envelope when the run wrote at most 256 MiB; above that about 64 sampled leaf/side/asset envelopes. Exact-size check of every pack the new root's closure uses (push step 9) |
| 12976 restore lists every top-level `.rtb` | LAPSES for the folder | The folder holds no `.rtb`. The `.rtb` restore entry is unchanged |
| 12977 disabled with reason elsewhere | CARRIES OVER | Android until #1920, Node, web |
| 12978 no notice at a later workspace pick | CARRIES OVER | |

**In scope:** folder grant (desktop); folder init, unlock and password change; the Sync run (pull, push or ask); divergence, join and rollback; retention, GC, cleanup and Check and repair; interplay with `.rtb`/`.bin` restore; UI, copy and 7 locales.

**Out of scope (follow-ups):** Android SAF sink; `.rtb` export directly from a non-current snapshot; merge; repack; folder re-key; scheduled sync; biometrics; a Node/web folder; envelope padding.

## Compatibility

- `.bin`, `.rtb`, sealed `.rtb` writers and readers are untouched (I9; MC-175/223/774). The folder holds fork-only data with no upstream equivalent (MC-774).
- MC-350: the folder format v1 and both device records are unwritten today, so v1 is defined by this design and is durable from its first write. When Android adopts the folder, it brings a forward migration of both records and the SAF sink (follow-up).
- MC-3074/3076: desktop has platform `none`, so no key is unreadable there. The shared export preflight runs at push step 4 so the seam stays for Android. Mine, Keep mine and join Publish run that preflight.
- The root `omitted` field has a new shape in v6 (0.5); the format is unwritten, so v1 is defined here.
- Upstream commits: not touched by this design.

## Design overview

A content-addressed, sealed Merkle snapshot store in write-once **packs**. Terms used throughout:
- **oid**: the content id of an object (HMAC of the plaintext hash; section 1). Objects are store2 leaf frames, portable parent frames, assets, inlays, side-section bodies, buckets and an omitted list.
- **pack**: a `.rtp` file of back-to-back object envelopes plus a sealed `.rti` index. A pack of one object is legal.
- **root** (snapshot root): a sealed file `snapshots/<snapId>.rts` naming the manifest oid, buckets, side sections, `parent`, `lineage` (ids, newest first), `supersedes` (ids), the device and a `state` digest.
- **tip**: an ok root named by no other root's `lineage` or `supersedes`. One tip is the head. Several tips are a divergence.
- **base**: this PC's record of the root it last agreed with (`snapId`, `lineage`, `state`), in a Rust-owned device record.
- **L**: "this PC's state changed since the base", defined as `localState != base.state` (0.4).
- **Sync run**: unlock, take a fresh view of the folder, classify the case (C1-C6), then pull, push or ask. Retention and GC run after a verified push.

Mechanism choices that survived four Gate 1 rounds: (1) `supersedes` is built from lineage ids, never from presence; (2) one write rule for every local write outside store2: additive keys before the commit with no hold, replacing writes after the commit from a device-local stage under one `pending` pull record with a per-item recovery predicate; (3) every user choice is recorded in `pending` before its first effect and resumed after a crash; (4) damaged-but-present objects are handled by every-location reads, a device-local `bad` set, Check and repair and honest messages; (5) markers decide history, digests decide change (P1); (6) every stop has an in-app clear or is listed as external (P2); (7) a root has no hole for an item with a usable published value (0.3).

## 0. Plan-wide rules

### 0.1 P1: markers decide history, digests decide change (generator G1)

Every recovery or classification decision names the durable marker it reads. A digest may be compared only against a value this PC itself recorded for the same purpose ("changed since this PC last agreed with the folder"). It is never compared against a root's value as a proxy for an event. One bounded exception: the `committing && !landed` instant (row M9), where store2's atomic commit makes manifest equality decisive.

**Table G1: every marker or digest used as history.** All markers live in the Rust base record `sync-base-<folderId>.json` unless the row says otherwise.

| # | Marker or digest | Written | Identifies | Read by (decision) | Compared with | Lifetime / cleared |
|---|---|---|---|---|---|---|
| M1 | `base.snapId`, `base.lineage` | 4.10; 5.3 step 7; 5.1.2 steps 7 and 10; 4.12 adoption | the root this PC last agreed with | case classification C1-C6 (5.1) | root ids and lineage ids only | replaced at each base advance |
| M2 | `base.state` | the same writes, value per 0.4 | "this PC's state when it last agreed with the folder" | L = `localState != base.state` | this PC's own recorded value only (0.4) | replaced at each base advance |
| M3 | `table`, `tableCheck` | 4.10 (from `pending.tableDelta`), 5.3 step 7 | local unit key to oid cache | hashing shortcut; restore signal (no current unit key in table; since S5 only the fallback for a record without `mark`, M18); item 15 (missing or damaged table) | Ref length and CRC (shortcut only) | replaced at base advance; missing or damaged: hash everything and ask item 15 |
| M4 | `pending.kind='push'`, `snapId`, `packs`, `startedAt` | 4.7, before the first pack | an in-flight push of root `snapId` | 4.12 recovery (root present: re-verify and adopt; absent: keep the packs for dedupe) | root presence by name | cleared at base advance or when dropped |
| M5 | `pending.tableDelta`, `pending.baseState` | 4.8, one durable write before the root is written. **A root-only publish (S, and any publish entering at 4.8) writes `tableDelta` only and keeps the `baseState` already recorded (C2)** | the table update and the `base.state` value this push will adopt | 4.10 and 4.12 adoption | none (applied verbatim) | with M4 |
| M6 | `pending.verifyFailed` | 4.9 | this root failed verify | 4.12: never adopt; the next push supersedes it | none | until the superseding push's base advance |
| M7 | `pending.choice` `{kind, kept, snapId, supersedes: X, tipsAtChoice}` | before the choice's first effect (5.1.1) | a user choice not yet finished | resume or drop (5.1.1 validity: tip ids against X plus kept) | ids only | cleared at the base advance that finishes it; dropped when invalid |
| M8 | `pending.kind='pull'` with `target`, `pre:{state, manifestOid, baseSeq, sides}`, `replacing[{ref, kind, preOid, targetOid}]` | 5.3 step 2; items moved to replacing are appended in step 3 | an in-flight pull and this PC's values at decision time | 5.3 step 9 | `pre.state` (recorded here) against the local digest, for the resume test only | cleared at 5.3 step 7, or dropped |
| M9 | `pending.committing` + `pending.baseStateAfter` | 5.3 step 4b, one durable write under the hold, immediately before the commit call | "the commit may have run" + the predicted post-pull `base.state` (0.4) | 5.3 step 9 phase choice; `base.state` at completion | only for `committing && !landed`: local manifest oid against `pre.manifestOid` / `target.manifestOid` (a store2 commit flips the manifest atomically, so equality to one of the two decides; "neither" asks with neutral copy) | cleared in-run by a definite refusal (5.3 step 5); otherwise until step 7 |
| M10 | `pending.landed` | 5.3 step 5, durable at once after the commit returns | the commit landed | 5.3 step 9: the landed branch never reads the manifest | per replacing item: local oid against `preOid` (recorded) and `targetOid`. Equal to the target means the write would be a no-op, so writing it is idempotent; this is not used as history | until step 7 |
| M11 | `pending.sideStarted` | before each side write | the one side that may be half-written | recovery exempts it from the per-item check and re-applies it | none | overwritten per side; cleared at step 7 |
| M12 | stage dir `sync-stage/<folderId>/<snapId>/` | 5.3 step 3 | sealed envelopes of replacing items | replacing writes after the commit | envelope oid check | deleted at step 7, or at the next run when no pending pull names it |
| M13 | `bad` | every failing read or verify | damaged locations | dedupe exclusion (4.6), read order (2.1), carry eligibility (0.3) | none | dropped when every pack it names has left the listing. Past 2,048 damaged places in total, every pack with one is held as wholly bad. |
| M14 | `seen` `{firstSeen, sightings}` (covers roots and `.rti` files) | each run's view | how long a damaged root or index has been seen | the "still arriving" label only | sightings and local time (display only) | dropped when the file is ok or gone; a `firstSeen` in the future starts anew |
| M15 | `gc`: one entry `{firstSeen, ripeAt?, sizes}` per pack, temp, stray, damaged root (`rts:`) or damaged index (`rti:`), and `lastCount` | given by the recovery step at the start of a run; taken by every walk of the folder (that step, the sweep, the clean-up, Check), and by every later look of a run that lists a sync the run has not read | age of an unused, half or damaged file; time of the last Sync that counted | the sweep and the clean-up | sizes, T, 24 hours, 8 days | an entry goes when any walk shows its file in use or no candidate any more; those of whole packs also while the present syncs are not fully known, after a walk that ended early, and when a later look lists a sync the run has not read; all, with `lastCount`, while a sync with newer delete rules is present, or when the record would exceed its cap. `runSeq` is unused. |
| M16 | content oids (dedupe in R, the equal class in a pull, own-tip closure) | per run | content identity | dedupe, skip-equal, repair | content against content | n/a (a digest of content, not history) |
| M17 | `pending.replacing[i].failed` (count of recovery runs whose write of this item failed) | written when a recovery write of the item fails | repeats of the same replacing-write stop | the G-s offer (mixed-state Keep mine / Cancel after the second failed recovery of the same item) | none | cleared at 5.3 step 7 with the rest of `pending` |
| M18 | `mark` and `pending.mark` (S5): the store2 `replaced` stamp of the commit key | the top level at the landing of a pull and, copied from `pending.mark`, at the adoption of a push; `pending.mark` at `push_begin` | the last time this PC's whole data was replaced, as this record knew it | the item 11 question; whether a recorded choice may still resume (5.1.1); whether a restore was made over an unfinished pull (5.3 step 9) | the store's current stamp | replaced at the next landing or adoption. A record without it: M3's restore signal |
| M19 | `heldSides[ref] {target, at}` (S5, MC-16030) | when an answer or a finish leaves behind a side store whose write began; `at` is its value then, `unreadable` or null | a store that may be half written stands for the whole copy `target` | what a push publishes for it; the store question when its value is no longer `at` (MC-16039 item 1) | the store's current oid against `at` and `target` | removed when the store is whole again, by a write-back or by the user's answer |

### 0.2 P2: every stop has a way out (generator G2)

No fail-closed condition may be both permanent and without an in-app clear. Conditions that only a new build or the user's own disk can clear are listed as such.

**Table G2: every global stop or gate.**

| # | Gate | What it stops | Blocking condition | Can it be permanent? | Clearing action (who, in the app) |
|---|---|---|---|---|---|
| G-a | Newer anywhere (I12) | every write and delete | marker `v`, slot, envelope, root `rts`/`max`, or a leaf frame above this build | until this PC updates | install a newer build (the card names it); Forget the folder |
| G-b | Marker mismatch / set up twice | every run | the folderId differs from the record, or two markers | yes | Forget the folder and pick another, or set it up again (card names it) |
| G-c | Wrong password | the run | slot does not open | no | type it again |
| G-d | Damaged or still-arriving root | **retention and GC** (not pull or push) | a root that fails authentication | yes for damaged | still arriving clears itself; once an earlier Sync found it damaged for 7 days, the confirmed clean-up moves the file to `risutanium-set-aside/` (MC-16621, MC-16624). A root that opens and whose body does not check is damaged too. |
| G-e | Damaged or still-arriving `.rti` | **GC** | an index that fails authentication | only while something is missing | stops GC for 7 days. After that only while a present root names something that has no complete location (MC-16626). Listed for the clean-up as G-d. An index that stays short is a half file. |
| G-f | Incomplete closure of a **present** root | **GC only** (I4b), not retention | a tree object of a present root cannot be read, or an object is absent that could be one (section 6) | yes if the writer is gone | the writer's next Sync (4.13); Check and repair on the writer; retention moves it out of the keep set (lineage beyond 3, or superseded by a verified root); any PC's item 18 Keep mine or item 9 Mine over that tip supersedes it, and retention then deletes it (6) |
| G-g | This run's verify failed | deletes in this run | `pending.verifyFailed` | no, except G-t | the next push supersedes it (4.12) |
| G-h | `omitted` in the new root | **nothing** (item 19) | - | - | the card names the items (0.5) |
| G-i | Pull stop: missing or damaged object (5.2.3) | the pull | an oid with no complete location not in `bad`, or every location fails | yes if the writer is gone | wait (still syncing); Sync on the writer; Check and repair on the writer; **item 18 "Keep this PC's data and publish it"** at the stop (any PC) |
| G-j | Pull stop: save or change while syncing (5.3 step 4) | the pull | `seq` moved, or a replacing item or side changed | no | Sync again (additive keys make it fast) |
| G-k | Push stop: a leaf read inconsistently twice (4.7) | the push | store2 unit bytes disagree with their own hash on two reads | yes on a failing disk | Sync again. If it persists the store itself is damaged, which is outside sync (store2 recovery); the card names it. Pulls still work |
| G-l | Recorded choice invalid (5.1.1) | the resume | a tip outside the choice appeared | no | the case is classified again and asks once |
| G-m | Mixed-state or neutral ask (5.3 step 9) | Sync until answered | a landed pull with a changed replacing item, or `committing` with a manifest equal to neither | no | the ask's options. Cancel keeps `pending`, so the ask repeats (E-4) |
| G-n | Items 11/15/16 asks | publish | restore signal, missing table, rollback | no | Publish / Cancel |
| G-o | Removed: old password files are pruned automatically (MC-14745, MC-14747). | - | - | - | - |
| G-p | Low space | nothing (warns) | free space below the estimate | - | Continue / Cancel |
| G-q | Any object a present root names is missing | deletes of half files, temps and strays | - | as G-f | the result names the gap; ways out as G-f (MC-16620). |
| G-r | Pick refused | the pick | folder inside app data | no | pick elsewhere |
| G-s | **A replacing write fails permanently after landing (C3)** | Sync (recovery) | the same replacing item's write fails in every recovery run (examples: a local side store that cannot open; `restoreSection` refusing a body) | yes, on a damaged local store | outside sync: the card names the store. After a second failed recovery of the same item the card offers the mixed-state ask's "Keep this PC's data as it is and publish it" / Cancel (the reviewer's wording, adopted). No data is lost meanwhile |
| G-t | The index (`.rti`) of a pack that this PC's own unfinished push published is damaged (S5) | the verify of every later push that takes the pack over; with a recorded Keep mine or Publish the run ends there, before any pull or question. Not the push of S | real damage to that file | no | the next Sync leaves the pack out and uploads its data again (MC-16622). |
| G-u | Newer delete rules | retention, GC, clean-up; not Sync | a present root with a higher `max.deleteRules`; every age is dropped | until this PC updates | install a newer build (MC-16627). |
| G-v | This PC's clock is before the newest sync | GC and clean-up | - | no | set the clock; if the other PC's was wrong: wait until that time has passed, two or three more pushes, or Keep mine over that tip. The result names that sync's device and time. |
| G-w | No counting Sync for more than 8 days | the sweep and the clean-up, for that one Sync | - | no | one Sync, then a day later a Sync or the clean-up (MC-16625). |

### 0.3 R3-1: no hole for an item with a published value

On a seal-time mismatch of a mutable source (a literal-named or hash-named asset, an inlay, a side section):
1. Re-hash the item and re-seal it **once**. If this succeeds, the root carries the new value.
2. If it mismatches again:
   - **Hash-named asset:** omitted with reason `unreadable` (permanent: its bytes disagree with its name). An oid already in R is deduped and never sealed (4.6), so this happens only to an asset with no published value.
   - **Literal-named asset, inlay, side:** the root carries the **parent root's entry** for that ref (key to oid, or side id to oid) when the parent root is ok in this run's view and that oid is in R with a complete location not in `bad`. Otherwise it is omitted with reason `changed`. That covers: no parent (first push, join Publish with `parent = null`), parent absent (C5 Mine), an item new since the parent, or an oid with only `bad` locations.
3. An asset over the sink limit (2.4) is omitted with reason `too-large` (permanent).
4. A synced side whose read fails (`readSideStore` returns `unreadable`, `sideStores.ts:239-241`) is handled like a second mismatch (carry, else omit). Its built value is a fixed `unreadable` **sentinel**, and **it counts as permanent for 0.4 whether it is carried or omitted (C1)**.

Further rules:
- Buckets and the root's `side` map are tree class, written after the asset and side packs, so they are built with the carried entries. **A root's `state` covers exactly what the root carries.**
- **Every synced side id has an entry in the root's `side` map unless it is in `omitted`.** An empty store yields an empty records body (`sideStores.ts:214-238`), so emptiness travels as a value and side deletion still propagates. A reader that meets a synced id that is neither in `side` nor in `omitted` treats it as omitted: the local copy is kept (safe direction). The post-pull prediction treats such an id the same way (C6; 0.4).
- The S3 plan may hash and seal in-memory side and inlay bodies from one buffer, which leaves only file-backed assets able to mismatch (an option; it does not change this rule).

### 0.4 R3-1 and R3-3: `base.state` is always a value recorded before the effect

`base.state` means "this PC's state when it last agreed with the folder". Every write of it uses a value recorded in `pending` before the effect it describes (G1 rows M5 and M9):

- **After a push** (4.10; 4.12 adoption; Mine, join Publish, item 18 Keep mine, the mixed or neutral "Keep this PC's data as it is"): `pending.baseState` = the digest of the root's carried entries **plus each permanently omitted item at the local oid this push built for it**. Permanent items are: `unreadable` and `too-large` omissions, and **an unreadable side, whether it was carried or omitted, taken at the sentinel and not at the carried oid (C1)**. Items carried from the parent (other than an unreadable side) and items omitted as `changed` are **not** added back.
  - Effects: a carried or changed item keeps L true, so the newer value goes up at the next Sync as an ordinary push. A permanent omission does not keep L true, so there is no push loop. The PC still fast-forward pulls without a dialog.
  - When an unreadable side's store opens again, its real oid differs from the sentinel, so L becomes true and the value goes up.
- **After a pull** (5.3 step 7; join Replace; 5.1.2 step 7, kept through step 10): `pending.baseStateAfter` = the digest of the **predicted post-pull state**: the target's entry for every item the target carries, plus, for each ref in the target's `omitted` list **and for each synced side id that is in neither the target's `side` map nor its `omitted` list (C6)**, this PC's oid for it as read under the hold at step 4 (absent if this PC lacks it). It is recorded in the same durable write as `committing`.
  - Effects: a puller's untouched copy of a left-out item makes no spurious L; a later edit to that item does make L; a unit edit made after the landing, in a recovery run, is not absorbed into `base.state`, so it is pushed.
  - This refines the advisor's "the local digest computed when the pull completes": a recovery completion runs in a later page, where post-landing edits would be absorbed and never pushed. In the landing page the two values are equal (the hold blocks saves).
- **I13 restated:** after a completed pull, every item the target carries holds the target's value locally (except the `sideStarted` side re-applied at recovery, items the user kept through the mixed-state ask, and a held store, M19), and `base.state == pending.baseStateAfter`.
- **Known limitation, degraded tree.** When an owner of a tree cannot be assembled, the referenced set falls back to `all` for that kind (`referencedSet.ts:184-196,217-221`). The digest then counts every local key of the kind, so keys left by a stopped pull count as local (the interrupted pull is classified, not resumed: the safe direction) and a pull's prediction may differ from the live state (a spurious L is possible). The card names the degraded owner. Nothing is overwritten silently.

### 0.5 Item 19: naming left-out data

- **Root schema.** `omitted:{counts:[{kind, reason, count}], list: oid or null}`. `list` points to a tree-class `omittedList` object `[{kind, ref, reason}]`, an in-memory kind that is hash-checked like a bucket. It keeps roots small, gives pullers the refs 0.4 needs and gives the card its names.
- **The card of every Sync** names the left-out items of the root the run ends on (this PC's base root after the run): after a push, e.g. "Left out: 2 images that could not be read; they stay on this PC"; after a pull, "<device>'s sync left out N items; this PC kept its own copies"; a carried item gets "N items changed while syncing; they go up with the next Sync". Wording belongs to S7 under `ui-copy`.
- **No gate.** Retention and GC run regardless. Safe because: a carried item's published value is referenced by the new root, so it is in R; a `changed` omission with no parent entry has no published value to protect; a permanent `unreadable` omission never had a valid published value (an oid in R is deduped, not sealed).

### 0.6 Rule (b'): a losing tip's own `supersedes` carries over (amends rule (b) of 2.3)

The new root's `supersedes` = the parent's (inherited) plus, for every losing tip t:

`{t} U (t.lineage \ L') U (t.supersedes \ L')`, where `L' = newRoot.lineage U {newRoot.snapId}`.

Cap ordering: new entries first (per loser: the tip, its lineage newest first, then its supersedes), round-robin across losers, then the inherited set; the cap of 256 drops from the tail.

**Why.** Suppose root r0 lost to s (`s.supersedes` contains r0), and s's closure never completed (writer gone), so retention never deletes r0 on s's account. Item 18's Keep mine then supersedes s and retention deletes s. Under rule (b) r0 would be unnamed and reappear as a tip. With (b'), the new root names r0, it is verified, and retention deletes r0.

**Safety.** No id in L' is ever added, so neither the new root's own history nor its parent is suppressed. The ids in `t.supersedes` were already decided against by the losing side, so they are not choices the user makes now.

### 0.7 Self-check against P1 and P2

- Every write of `base.state` (4.10, 4.12, 5.3 step 7, 5.1.2 steps 7 and 10, join, item 18, the mixed and neutral asks) takes a value recorded in `pending` before the effect. None reads the target's `state` or a live digest.
- A carried entry whose only locations are in `bad` is not carried: it is omitted as `changed`, so L stays true and the next push re-seals it.
- Item 18 Keep mine under a recorded choice replaces the recorded choice in one durable write before its first effect. Cancel leaves `pending` as it was. A not-landed pull's pending is dropped in the same write (nothing was replaced; I17).
- A still-arriving or damaged root still stops retention and GC (G-d); retention never deletes a root it did not classify as ok.
- Found by this check and ruled: rule (b'); a damaged `.rti` was offered for cleanup at first sight (now G-e); the post-pull value is the recorded prediction, not a live digest; additive keys enter the digest in the referenced set's `all` mode (0.4 limitation); the root-only publish of S after a landed pull must not block on the flush (5.1.2 step 8).

## 1. Identity and change detection

Premises REOPENED and CONFIRMED in Gate 1 (citations in Premises): `unitDigest` is not persisted; restore copies leaves verbatim and re-frames parents; `u`, `chaId`, `cid` and module `id` survive a restore; appending a message rewrites the tail chunk, plus the previous tail when a chunk seals; store2 unit keys are device-minted and write-once.

- **Object id**: `oid = base32hex_lower(HMAC-SHA256(K_id, kindTag || SHA-256(plaintext)))`, 52 characters. The `0-9a-v` alphabet passes `isStore2Key` as a Ref tail (`keyRules.ts:47-49`). The S3 plan greps the portable path for any `parseStore2Key` on a Ref tail. Kinds:
  - leaf frame: the verbatim store2 frame;
  - portable parent frame: built bottom-up with `withReplacedRefs` over `WALK_TABLE`; Ref element 0 is the child oid, elements 1-2 the child's portable length and CRC, elements 3+ kept;
  - asset: the raw bytes (for a hash-named key the expected hash is the name);
  - inlay: the canonical meta fields plus the body bytes (body keys are write-once, `inlayStore.ts:313-314`; meta is rewritten in place, `:341`, so it is hashed each run);
  - side section: the `.rtb` side body form (jsonl, `readSideStore`), so pull reuses the two-pass `restoreSection` validation;
  - asset/inlay bucket; `omittedList`.
  The portable manifest drops `seq`, `createdAt`, `legacyKeep` and `req`; `req` travels in the root.
- **Every kind is hash-checked while sealing** (push step 7).
- **State digest**: `state = HMAC(K_id, "state" || manifestOid || assetBucketOids || inlayBucketOids || sorted(syncedSideId, sideOid))`. L means `localState != base.state` (value per 0.4). Synced sides are read and hashed every run (cost measured by DIAG-2). Pending saves are flushed first (MC-327 item 4). A page that cannot save syncs its saved state with a notice (MC-1096 Q7).
- **Logical identity** (display and the divergence list only): chat `cid`, character `chaId`, module `id`, conversation `id`.
- **Base record** (per device and folderId; Rust-owned; 2.5): `{v:1, folderId, base:{snapId, state, manifestOid, lineage[<=256]} or null, table: localUnitKey -> {oid, bytes, crc}, tableCheck, pending, bad, seen, gc, runSeq}` (`runSeq` is unused). A table hit whose Ref length and CRC match is trusted (store2 unit keys are write-once); a miss is hashed. A missing or damaged table means "hash everything".
- **Restore signal**: an intact table with **no** unit key of the current non-empty tree in it (`restoreBuild.ts:17` re-mints every key; `reuse.ts:44-56` keeps unchanged keys). A missing or damaged table means "maybe replaced": with L, item 15's question is asked before any publish.
- **Deletions** propagate structurally, without tombstones.

## 2. Folder layout (format `rts` v1, fork-only)

```
<folder>/risutanium-sync.json                plain, created exclusively once: {"format":"risutanium-sync","v":1,"folderId":"<26 b32>","created":ms}
<folder>/keys/<slotId>.rtk                   password slots, write-once
<folder>/packs/<pp>/<packId>.rtp             pack data, write-once (pp = first 2 chars of packId)
<folder>/packs/<pp>/<packId>.rti             sealed pack index, write-once, published after its .rtp
<folder>/snapshots/<snapId>.rts              sealed roots, write-once
<folder>/tmp/<deviceTag>-<rand>.part         staging
```
- packId, snapId, slotId and folderId are 26 random lowercase base32hex characters (130 bits). Names never collide, so **no publish depends on no-replace for correctness**. No-replace (`MoveFileExW` without REPLACE, `renameat2(RENAME_NOREPLACE)` with a link fallback, `real_unix.rs:196-198`) is kept where available as defence in depth. The marker is created exclusively.
- Readers accept only exact name patterns in the four own directories. Dot-files and unknown top-level folders (`.debris`, `.stfolder`, `.stversions`, `.tmp.drivedownload`; UNCERTAIN names) are ignored by every read and never offered for cleanup. Other non-matching files inside the own directories are **strays**: ignored, deleted only through the confirmed cleanup.

### 2.1 Packs and pack indexes (item 14)

- **`.rtp`**: a 32-byte plain header `{magic "RTSP", v 1, reserved, packId 16 raw bytes}`, then object envelopes back to back (section 3). Envelope length is `envelopeLen(plainLen, chunkSize)`.
- **`.rti`**: one sealed envelope (kind `packIndex`, `id32 = HMAC(K_id, "rti" || packId)`). Plaintext `{v, packId, packLen, entries:[{oid, offset, len, kind, plainLen, chunkSize}]}`, binary, sorted by offset, no gaps or overlaps. Caps: 16 MiB plaintext, 2^20 entries.
- **Complete pair**: both files present, the `.rti` authenticates, header packId equals the name, `.rtp` size equals `packLen`, every entry has `len == envelopeLen(plainLen, chunkSize)`. Only complete pairs provide objects.
- **Partial pairs**: an index without its pack: its oids are **absent**; a pack without its index: invisible; a size mismatch: absent; an index that fails authentication: **damaged**. None is used for dedupe or pull. GC: section 6.
- **Locations.** One oid may lie in several complete pairs (concurrent uploads, or a repair re-upload). The view maps each oid to all its complete locations. A reader tries every location not in `bad`, newest pack sighting first, then the `bad` ones last; the oid is **damaged** only when every location fails decryption or the oid check. Each failing location is added to `bad`.
- **Write order per pack**: `.rtp` temp, `sync_all`, publish; `.rti` temp, `sync_all`, publish; `sync_dir`.
- **Writer policy** (not format; a pack of one is always legal): classes *tree*, *leaf*, *side*, *asset* (assets and inlays); targets 16 MiB tree/leaf, 64 MiB side/asset; hard cap 2 GiB (FAT32); an object above target gets its own pack; classes never mixed; a push closes all open packs at its end. Order: leaf, side and asset packs, then tree packs, then the root.
- **File counts** (ESTIMATE): first push about 620 asset packs plus a few unit packs, about 1,300 files. A one-message push writes about 5 files.
- **Device-local index cache**: The indexes read so far are kept in memory for the life of the process, while both sizes match; an entry is dropped as soon as either file leaves the listing or changes size. A delete, a clean-up and a check read every index they rely on from disk; the first view of a session reads those of this PC's pending packs from disk.
- **Ranged pull reads**: group needed oids by pack, sort by offset, coalesce ranges with gaps up to 1 MiB into reads of at most 16 MiB (`read_range`). Each envelope is decrypted and oid-checked.
- **Sync-client conflict copies of packs** are strays. Two PCs uploading one oid at once produce two locations; the duplicate is dead space.

### 2.2 Snapshot root

Sealed single-envelope file (kind `root`, `id32 = HMAC(K_id, "rts" || snapId)`):

`{rts:1, snapId, folderId, parent or null, lineage[<=256, newest first, lineage[0]=parent], supersedes[<=256, cumulative], device:{label, platform, tag}, writer, createdAt (display only), committedAt, state, manifest:{oid, req}, max:{frameFmt, codec, unitTypes[], sideV:{id:v}, deleteRules}, assets:[256 bucket oids], inlays:[64 bucket oids], side:{id: oid}, omitted:{counts:[{kind, reason, count}], list: oid or null}, counts:{objects, bytes}}`

- `device.tag` is the per-install 8-character deviceTag, sealed.
- `max` is the highest frame `fmt` and codec, the unit types present and the side row versions; readers check it before any fetch.
- `deleteRules` is the number of the delete rules the writer knows (now 1; missing reads as 1). A higher or unreadable one stops the deletes and moves of an older build and nothing else (MC-16627). A superseding root keeps the number of the root it carries, at least its own.
- Every synced side id has an entry in `side` unless it is in `omitted` (0.3).
- Lineage and supersedes at 256 entries each stay under about 16 KiB.

### 2.3 Head selection

Every run lists `snapshots/` and opens every root. One Argon2id per run unlocks FK. Each root is **ok**, **newer** (`rts`, envelope `v` or `max` above this build) or **damaged** (authentication fails, truncated, or inner snapId/folderId disagree with the name or marker). `max` is judged before the rest of the shape.

- **Rule (a)**: `Named = union over ok roots of (lineage U supersedes)`, as sets of **ids** (absent roots included). **Tips = ok roots not in `Named`.**
- **Rule (b)**, as rebuilt (0.6): a new root's `supersedes` is its parent's `supersedes` (inherited) plus, for every losing tip t it decides against, `{t} U (t.lineage \ L') U (t.supersedes \ L')`. Lineage holds ids, so no presence test is made: a loser ancestor that is absent now and arrives later, after its tip was pruned, is already named. Inheritance stays because a superseder is itself pruned from the head's lineage after 3 pushes. No retention special case is needed: superseded roots may be deleted in any order, and a late arrival is classified as named, then deleted by the next retention.
- **Damaged roots** are excluded from tips and **stop retention and GC** (fail-closed), but not pull or push. A damaged root first seen in this run, seen in fewer than 2 runs, or first seen less than T ago is labelled **"still arriving"** (`seen` in the base record holds `{firstSeen, sightings}`): shown as "a sync from another PC is still arriving". Otherwise it is named by name and time. A root that opens and whose body this build refuses never has the label. The label follows `seen`; the offer in the confirmed clean-up, which moves it aside, follows the ages of section 6 (MC-16621). Damaged `.rti` files follow the same `seen` rule (G-e). Distinct from **newer**, which stops every write and delete (I12).
- Ordering never uses clocks (the `seen` label is display only).

### 2.4 Fit to the ruled sync tools (item 13)

All behaviour here is from general knowledge, UNCERTAIN. The S7 plan names one optional real-client sandbox row (synthetic data, maintainer-approved account).

| Tool | Relevant behaviour | Design answer |
|---|---|---|
| MEGA (MegaSync) | Whole-file upload; deletions go to the Rubbish Bin and a local `.debris`; versioning on by default | About 1.3k files is trivial. `.debris` ignored, never cleaned. A restored old version is the rollback case |
| Dropbox / Google Drive for desktop | Online-only or streaming modes; conflict copies on concurrent edits; about 300k-file guidance | Two orders below the guidance. Write-once random names give no concurrent-edit conflicts. A range read of an online-only pack may hydrate the whole pack: the copy advises "keep the folder available offline". Rewind = rollback case |
| Syncthing / NAS / SMB | Hidden temps renamed when done; a Linux cifs mount may lack `renameat2` | Hidden temps are dot-files (ignored). Publish falls back to link, then plain rename (safe: random names). `sync_dir` on SMB is best effort |
| USB / external drive | exFAT/FAT32, no sync client, unplug mid-run; a stick may lie about flush | Pack cap 2 GiB. An asset over 4 GiB on FAT32 is `omitted` with reason `too-large`. Unplug = sink error: the run stops, base unchanged. A lying flush gives size-correct damaged envelopes: verify (push step 9) and Check and repair (6.1) catch them |

### 2.5 Device-local records

Rust-owned under `<app_local_data>`, page-denied in `capabilities/desktop.json`:
- `.sync-folder.json`: `{v:1, root:{kind:"path", canon, label, at} or null, deviceTag, folders:{folderId:{}}}`. An unknown kind, `v>1` or an unparsable file is not honoured and never rewritten except by pick or forget.
- `sync-base-<folderId>.json`: written with `held_file::write_durable`.
- `sync-cache/<folderId>/`: denied to the page; nothing is written there (the index cache is in memory only, 2.1).
- `sync-base-<folderId>-removed.log` (and `.1`): what this PC deleted or moved in the folder, at most 2 MiB (MC-16628).
- `sync-stage/<folderId>/<snapId>/`: the sealed envelopes of a pull's replacing items, copied verbatim; deleted when the pull's pending clears, or at the next run when no pending pull names it. Plaintext never lands here.
- Replies carry labels, counts, sizes and flags, never `canon` (MC-8005).
- One process-wide Rust mutex serialises every read-modify-write of these records. Pick and forget are refused while a run holds the session.

## 3. Encryption

- **Keys.** FK is 32 random bytes. `K_id`, `K_enc`, `K_commit` from HKDF-SHA256(FK, salt=folderId) with distinct labels (`keys.ts:4-9` style).
- **Slots.** Argon2id KEK (writer `DEFAULT_SEAL_PARAMS`, reader `DEFAULT_CAPS`, `policy.ts:11-40`), AES-256-GCM wrap of FK with the header as AAD, plus `K_commit` compared in constant time (`keys.ts:37-47`). At most **8** slot files tried, newest first by the plain `created`; over-cap parameters refused before any KDF; more than 8 is a "damaged folder" notice.
- **Envelope `RTSO`.** Header `{magic, v1, kind, chunkSize, plainLen, salt16, id32}`. `K_obj = HKDF(K_enc, salt, "obj" || header)`. AES-256-GCM chunks of 1 MiB, nonce = 11-byte index plus last flag (`rtb_native.rs:10,187-191`).
- **id32**: objects the oid; root `HMAC(K_id, "rts" || snapId)`; index `HMAC(K_id, "rti" || packId)`. A file renamed to another valid name fails the id check.
- **Integrity.** After decrypt the oid is recomputed and compared with the header id and the index entry.
- **Where it runs.** The page runs the KDF in its worker. `K_id` and `K_enc` cross to Rust once per run and are wiped at session end. Rust (ring 0.17.14, `Cargo.lock:3716-3717`) seals and opens objects.
- **Password change** is a rewrap: write the new slot, verify it opens, delete the old one.
- **Visible metadata**: pack count and sizes; number of roots and slots; folderId; Argon2 parameters; file times. Not visible: names, content, which objects a root uses, device labels, plaintext hashes.
- **MC-698 amendment** for the folder only (item 3).

## 4. Push (the push leg of the one Sync run, item 8)

Ordering; every step is idempotent.

1. **Busy entry and flush.** `withBusy` (the S3 plan picks a new `sync` entry or reuses `backupSave`). Flush pending saves. The committed manifest the push reads is protected from the store2 unit sweep for the run, by the protection the `.rtb` export uses (pin or busy; located by survey).
2. **Unlock and checks.** Load the device and base records. An unknown marker `v`, or a folderId differing from the record's, stops.
3. **Fresh view.** List `packs/` and `snapshots/` with sizes; load indexes (cache first); classify pairs and roots (2.3); update `seen`; run crash recovery (step 12). Walk the tree objects of every ok root (each is decrypted, so a damaged tree object is found every run), giving **R**, the oids reachable from present roots. A missing or damaged tree object marks the view **incomplete** for GC (section 6); R is then only a smaller dedupe set. Classify the case (5.1). Push proceeds when L and the single tip is the base, or after a choice.
4. **Preflight.** The shared export preflight runs the MC-3074/3076 key check (platform `none` on desktop, `exportKeys.ts:1-11`; the seam stays for Android). Left-out data is named before any write; cancel writes nothing. Low-space warning (MC-12973).
5. **Build.** Walk the committed manifest post-order (leaf oids from the table or by hashing), build portable parents bottom-up, buckets from the referenced sets, synced sides hashed; device-local sides never read (I10).
6. **Dedupe.** A needed oid is *present* when it is in R and has at least one complete location, of exact listed size, **not in `bad`**; or when it lies in one of this PC's own `pending.packs`. Otherwise it is uploaded into a new pack. So an oid any read on this PC found damaged is re-uploaded by this PC's next push, including Mine and a join publish.
7. **Write packs.** Before the first pack, record `pending:{kind:'push', snapId, packs:[], startedAt, choice?}` durably (choice: 5.1.1). After each published pair, append its packId (one small durable write per pack). **Hash while sealing, every kind:** Rust streams each envelope into the open pack temp and compares the streamed `HMAC(K_id, kindTag || SHA-256)` with the header oid at its end. On a mismatch it truncates the temp back to the envelope's start (`set_len`) and returns the item, by kind:
   - mutable source (hash-named or literal-named asset, inlay, side section): the outcomes of 0.3 (re-seal once, carry the parent entry, else omit with a reason). The affected bucket or root `side` entry is built after, so it is rebuilt before it is sealed;
   - leaf frame (write-once store2 key): the table entry is dropped and the build (step 5) runs once more from hashing; packs already written stay in `pending.packs` for dedupe. A second mismatch stops the push before the root: "this PC's data could not be read consistently" (G-k);
   - in-memory kinds (portable parent, bucket, `omittedList`, index, root): a mismatch is a bug; the push stops before the root.
   Every `Exists` or present hit was size-checked in steps 3 and 6.
8. **Write the root.** Write `pending.tableDelta` **and `pending.baseState`** (0.4) in one durable write. Then the root goes to a temp, `sync_all`, publish to `snapshots/<snapId>.rts`, `sync_dir`. **A root-only publish (S of 5.1.2, any recovery publish entering here) writes `tableDelta` only and keeps the `pending.baseState` recorded earlier (C2).** It does no flush and no build.
9. **Verify.** Re-open the root from disk; fully decrypt every index and tree object of this run; decrypt **every** new envelope of this run when the run wrote at most 256 MiB of envelopes, above that a spread of about 64 new leaf/side/asset envelopes (chunk-sampled for large assets); re-list and check that every oid in the new root's closure has a complete location of exact size not in `bad`, reused oids included. A failing envelope's location goes into `bad`. On failure set `pending.verifyFailed`, do not advance base; the card says so; retention and GC do not run.
10. **Advance base.** Base = this root with `state = pending.baseState`, the table from `tableDelta`, `pending` cleared, in one durable write.
11. **Retention, then GC** (section 6), once, at the end of a finished run whose push was verified. Not in the run that landed a pull, which reloads.
12. **Crash recovery** at the start of every run, before classification. One rule per pending kind:
    - `push`, root present: **re-verify** as in step 9. Passes: **adopt as base with `state = pending.baseState`, whatever the current local state**; later edits are an ordinary fast-forward push. Fails: never adopted; the next push publishes with `parent = old base` and `supersedes += {it}` (and, when a `choice` is recorded, a fresh snapId under that choice). A begin leaves out each pending pack whose index reads damaged in the run's view.
    - `push`, root absent: keep `pending.packs` for dedupe. If a `choice` is recorded and still valid (5.1.1), the push resumes under it with no dialog; otherwise the rest is dropped and the case is classified.
    - `pull`: 5.3 step 9.
    - The ages of unused, half and damaged files, others' temps and strays are taken and given here, before the own cleanups.
    - Own temps (`tmp/<deviceTag>-*`) are deleted at once; a `sync-stage/<folderId>/<snapId>/` that no pending pull names is deleted.
13. **Own-tip closure check.** Every run, pull-only runs included, checks the closure of this PC's base root in the fresh view: every oid needs a complete location not in `bad`, and every tree object authenticated. Missing or damaged oids that the local state still holds (local tree by table or hash) are re-uploaded into new packs, and the run reports "repaired N files from this PC's last sync". If the local state no longer holds them, the card says so ("N files of this PC's last sync are gone here; the next sync replaces it"), and the next push publishes a new root. Damage to leaf/asset/side envelopes that no read on this PC has met is found only by Check and repair (6.1).

## 5. Pull (the pull leg)

### 5.1 Cases (lineage, not clocks; items 5, 8, 9, 11, 15, 16, 18)

T is the set of tips; L means the local state changed since base.

| # | Situation | Action |
|---|---|---|
| C1 | No roots, folder ours | First push (init). A restore or a missing record is asked about first, when the record can tell (item 11, item 15) |
| C2 | T = {base} | L: push (item 15 ask first when the table was missing or damaged; item 11 ask when the restore signal fired); else nothing to do |
| C3 | T = {t}, base in t.lineage | not L: fast-forward pull; L: Theirs / Mine / Cancel (item 9) |
| C4 | T = {t}, t in base.lineage or in `base.supersedes` (rollback; base root absent) | **Never pull.** Item 16 ask. Publish (a push with `parent = base`; t is named by its lineage, so one tip) / Cancel |
| C5 | T = {t}, no lineage link (base pruned, beyond cap 256, base null, or base in t.supersedes) | Heading: when base is in t.supersedes, "<device> chose its data over this PC's last sync"; otherwise "sync history did not connect". Not L: **pull with that notice** (nothing unpublished can be lost). L and base null: join (section 7). L and base known: Theirs / Mine / Cancel under that heading |
| C6 | \|T\| >= 2 | Whole-state choice listing each tip's device and time: Use <device>'s (one per tip, item 17) / Keep this PC's / Cancel (default) |

**Added by S5 (#2585):**
- **This PC's own last sync cannot be read** (its root is damaged or still arriving, or every sync file is gone or unreadable) is, when no other sync is newer or separate, a question of its own, not a rollback and not a first sync: Publish this PC's data again / Cancel (default) (MC-16033). Beside a newer or separate sync the ordinary rows apply, and their question says that the own sync cannot be read (`PLAN-S5.md`, Table T).
- **Two or more tips, all older than this PC's last sync, which has left the folder:** each is offered as "Use <device>'s", labelled as older, next to Keep this PC's data and Cancel (default) (MC-16035). C4 stays for a single older tip.
- **A join with two or more tips** offers "Use <device>'s" for each (MC-16035).
- **A sync that would replace more items than the record can hold** stops before anything is written, gives the number of files, and offers Keep this PC's data and publish it / Cancel (MC-16039 item 4).

- **Mine** publishes with `parent = base` and `supersedes` by rule (b') over every other tip.
- **Theirs (t)** on C3 or C5 pulls t and publishes nothing (one tip). **Theirs (t)** on C6 pulls t, then publishes a **superseding root** S: `parent = t`, tree = t's tree, so only the root file is new; `supersedes` by rule (b') from the other tips. Order: 5.1.2.
- The differing characters and chats are listed by logical id and name (item 9).
- Item 18 adds "Keep this PC's data and publish it" at the missing/damaged stop (5.2.3).

#### 5.1.1 Recorded choices

**Amended by S5 (#2585; `PLAN-S5.md`, `Agents/mc/sync5.md`), which wins over the text below where they differ:**
- A choice resumes without a question over ordinary edits. After a restore, or when this PC's sync record is missing, it asks again before it publishes (MC-16032).
- A pull that breaks before its commit (missing or damaged objects) is dropped, its choice with it, **before** its question is asked. The question lists every current sync again, and Cancel leaves the record as the question found it (MC-16034; amends 5.2.3 item 18 and both order tables).
- An answer acts once, and only while the question it answers would be asked again with the same facts. Whatever an answer supersedes was named by that question.
- Publish or Keep mine, when it is answered on a PC with no base and no characters, asks a second time, with the characters and chats each sync holds (MC-16036). A hidden system character (the Playground's) does not count. A recorded choice that resumes does not ask again.

- Every choice (Theirs, Mine, join Replace or Publish, the item 11/15/16 Publish, item 18 Keep mine) is written into `pending` before its first effect: `choice:{kind, kept: snapId or null, snapId: S or null, supersedes: X, tipsAtChoice}`. `kept` is t for Theirs and base for Mine; `X` is the rule (b') set the new root will add.
- **Amended by S7 (#2587).** A choice whose run the person cancels is dropped, so the next Sync asks again: Cancel during the upload (MC-16938; the packs already sent stay), Cancel at the question about unsaved changes, and Cancel at the low-space question of a resumed pull (MC-16939; the pending pull goes with it, never one that is committing or landed), and at the low-space question of a resumed upload that carries a choice. "Keep this PC's data" over an unfinished pull is recorded only once its upload begins, so Cancel at low space there writes nothing and the pull stays as it was. If a first attempt of that upload had already begun, the pull is gone, and only the choice is dropped. A crash or any other stop still resumes the choice without a question.
- **Valid** while (i) every current tip is in `X U {kept}` or in `Named` of the pending root's own lineage, i.e. no tip outside the choice appeared, and (ii) `kept`, when not null, is still ok.
- A valid recorded choice is resumed after a crash with no dialog and a card line "finished the interrupted sync". An invalid one is dropped and the case is classified again (a real new divergence asks; I19).

#### 5.1.2 Theirs on two or more tips: order and crash rule

**Amended by S5 (#2585).** Between step 7 and step 8, t is repaired in the folder from what this PC holds. When neither the folder nor this PC can complete t, the choice is dropped and the case is classified again. Any other failure of the repair or of S ends the run with S still pending, and the next Sync goes on from step 7. The run that landed the pull publishes S without looking for a tip outside the choice; a later run checks the choice first.

| Step | Effect | Stop outcome in the run | Crash after this step: next run |
|---|---|---|---|
| 1 | Pre-checks (5.3 step 1): t ok and within `max`; every oid t needs has a complete location not in `bad`; local classification into additive / equal / replacing | Stop, nothing written | Nothing pending: the case is classified again (asks) |
| 2 | `pending:{kind:'pull', target:t, pre, replacing, committing:false, choice:{kind:'theirs', kept:t, snapId:S, supersedes:X}}` durable | - | Pull not landed (5.3 step 9): choice valid and local state == `pre.state`: resume silently; else drop pending and stage, classify |
| 3 | Additive writes; replacing envelopes copied into the stage (no hold) | Stop; additive keys stay unreferenced, nothing replaced | As step 2 |
| 4 | Flush, hold, re-checks under the hold (5.3 step 4), then step 4b (`committing` + `baseStateAfter`) | Release the hold; nothing replaced; card names why | As step 2 (or the 5.3 step 9 predicate when `committing` is set) |
| 5 | Commit; `pending.landed = true` durable at once | Commit refused: nothing replaced | Landed: 5.3 step 9 predicate |
| 6 | Replacing writes from the stage: assets, inlays, then sides | Write error: hold kept (landed), base unchanged, card names the items | Predicate holds: finish from the stage silently, go on at step 7; else the mixed-state ask (5.3 step 9) |
| 7 | One durable write: base = t with **`state = pending.baseStateAfter`** (not `t.state`) and t's lineage, table gets the new keys, `pending:{kind:'push', snapId:S, packs:[], choice, baseState: baseStateAfter}`; stage deleted | - | Push pending, S absent: choice valid: publish S now, no dialog; invalid (a tip outside X U {t} appeared, or t gone): drop, classify (asks once more; known limitation) |
| 8 | Publish S by **entering at push step 8** (root only), in the same page or a later one. It does no flush and no build: the landed hold keeps `dbWriteLock` closed for the life of the page (`rtbRestoreHold.ts:23-24,93-100`), so push step 1's flush would wait on it. Step 8 writes `tableDelta` only and keeps the step 7 `baseState` (C2) | Sink error: base stays t, pending stays; card says | As step 7 |
| 9 | Verify S (push step 9; its closure is t's, already complete) | Fails: S never adopted; base stays t; `choice.snapId` = fresh S2 with `supersedes += {S}`; card says | S present: re-verify, adopt (push step 12) |
| 10 | Base = S, keeping the step 7 `state`; pending cleared; retention and GC follow in the next run that publishes and lands no pull (a resumed S included) | - | Done |
| 11 | Finish/reload as restore (`rtbRestoreFinish.ts`, without its side step) | - | - |

The folder never shows the losers superseded before this PC holds t's state, and a crash between the landed pull and the publish leaves one tip after the next run with no second dialog. Mine and the other recorded choices follow the push order of section 4 with the same `choice` resume rule.

**Obligation on S4b/S5 (reviewer advisory under C3).** A page that holds a landed hold runs only root-only publishes and recovery writes. A Sync that needs a build (for example the mixed-state Keep mine) asks for a restart first.

**Amended by S7 (#2587).** The page restarts when the person presses "Restart now" on the result, not at once. Until then it counts as landed: another Sync, clean-up or Check answers `restart`, `dbWriteLock` and the vector hold stay taken, and the plugins' own storage stays closed. The same holds for a page that finished an old pull, wrote a store back, or stopped or failed after it began to replace items of an old pull. A finish that ends as a question does not mark the page, so the question can be answered.

### 5.2 Fetch and checks

1. Before any fetch: the root's `max` must be within this build (`FRAME_FMT`, `FRAME_CODEC`, `isKnownUnitType`, side `v == 1`), and `manifest.req` must pass the store's `req` check (located by survey). Otherwise stop with "made by a newer version" and write nothing (I12).
2. Walk the target tree. An oid mapping to a local unit (reverse table, restricted to keys reachable from the **current** manifest, carried from the current manifest as in `commit.ts:195-241`) is carried. Anything else is read through ranged reads, trying every location (2.1), decrypted and oid-checked; every fetched leaf goes through `decodeFrame`, and `too-new` stops the pull (`frame.ts:72-83`).
3. Messages (honest: promise only what happens):
   - **missing** object: "The latest sync from <device> (<time>) is not complete in this folder yet. If <device> is still syncing, wait. Otherwise run Sync on <device>; it re-uploads the missing files it still has."
   - **damaged** object (every location failed): "Part of the latest sync from <device> (<time>) is damaged in this folder. On <device>, open Sync folder and choose Check and repair." The failing locations go into `bad`.
   - Both stop before the commit; only additive keys may have been written.
   - **Item 18.** Both messages stand and add **"Keep this PC's data and publish it"** next to **Cancel (the default)**. The ruling covers the case with no L. With L, this is item 9's Mine, already offered in the C3/C5/C6 dialog, and the same button is offered at the stop. The missing-object copy keeps "If <device> is still syncing, wait" above the buttons. Keep mine is a recorded Mine choice (5.1.1): `parent = base` (null on a join), `supersedes` by rule (b') over every current tip, the broken one included, written in one durable write that also drops any not-landed pending pull (nothing was replaced, I17) or any recorded choice it replaces. Cancel writes nothing and leaves `pending` as it was. After this PC's verified publish, retention deletes the broken tip (section 6 per-root rule) and GC proceeds over the present roots, after the waiting of section 6. **S7 copy** states the accepted consequence: a PC that already holds the broken sync's data and has no local change takes this PC's data at its next Sync (C5, "<device> chose its data over this PC's last sync", a pull with no L).

### 5.3 Install: one rule for every local write outside store2

**Classes** (computed in step 1, per item the target needs):
- **additive**: the key is absent locally: an asset key not in the store's listing; an inlay id with no meta record.
- **equal**: present with equal content: skipped. Hash-named asset: equal size (its content is its name). Literal-named asset and inlay: equal oid (hashed).
- **replacing**: present with differing content: a literal-named asset (`rtbAssetPlan.ts:6-9,148-159` writes such keys over the old content); a hash-named asset of another size (a damaged local copy; the write is a repair); an existing inlay id (`writeAppInlay` replaces in place, `inlayStore.ts:336-349`; app paths reuse ids, `inlays.ts:184,242-243,632-633`); every synced side whose local oid differs from the target's.

**Order:**
1. **Pre-checks** before any write: the `max` and `req` checks (5.2.1); every oid the target needs (tree, leaves, buckets, assets, inlays, sides) has a complete location not in `bad`; the classification, with `preOid` and `targetOid` for each replacing item; the decision-time `BaseRead` of the commit key (`baseOfRead`, `rtbRestoreHold.ts:130`) and the decision-time local state.
2. **Pending pull** durable: `{kind:'pull', snapId, target:{state, manifestOid}, pre:{state, manifestOid, baseSeq, sides}, replacing:[{ref, kind, preOid, targetOid}], committing:false, landed:false, sideStarted:null, choice?}`.
3. **Additive phase, no hold.** Saves continue. Each asset key is noted with `noteAndSettleAssetWrite(key)` (`globalApi.svelte.ts:231`) before its write and written through the byte store's writer route (`nativeAssetSave.ts` precedent, no platform bypass); additive inlays go through `writeAppInlay` under `withInlayLock(id)` (`inlayStore.ts:119,312`). Each replacing item's envelope is read, authenticated, oid-checked and copied verbatim (sealed) into the stage, then `sync_all`. A damaged or missing envelope stops here, before anything is replaced. Additions:
   - **Inlay found present at its additive write** (under `withInlayLock(id)`): moves to replacing. Its envelope is staged with `sync_all`, then `{ref, kind:'inlay', preOid, targetOid}` is appended to `pending.replacing` in one durable write, before the hold, so the landed predicate covers it.
   - **Asset key re-check:** an additive asset key is re-checked for absence immediately before its write; if present, it is classified again (equal: skip; differing: moved to replacing as above).
4. **Hold and re-checks.** Flush pending saves (MC-327 item 4), then `acquireRestoreHold(busy)` (`rtbRestoreHold.ts:51`; on desktop it takes `dbWriteLock` at acquisition, `:76-78`). In the restore's order (`rtbRestoreInstall.ts:283-309`):
   - re-read the commit key and `checkAuthoritativeBase` **against the decision-time read** (`pre.baseSeq`; `:152-158` compares `seq`). A save since the decision: stop "This PC saved changes while syncing. Run Sync again.";
   - re-hash the synced sides and every replacing item; any value other than its `preOid` (or the decision-time side oid) stops "changed while syncing";
   - `hold.guard.check()`; a decline stops.
   Every stop releases the hold; nothing was replaced.
   - **4b (under the hold, after the re-checks pass).** Compute `baseStateAfter` (0.4) from the target and the values re-hashed in step 4. Write `{committing:true, baseStateAfter}` durably, then call the commit.
5. **Commit.** `rtbGuardedCommitter(committer, hold.busy)` (`:177`) with `{newUnits, build, label:'import', force:true, carry:{from: currentManifestKey, units: carried}}`. The approval clears of `rtbRestoreInstall.ts:328-372` are **not** called (I8).
   - **Definite refusal** before any commit-key write: `RtbRestoreBusyError` thrown in the build (`rtbRestoreHold.ts:172-184`), a carry refusal, or base moved. Then `committing` is cleared durably in-run, the hold is released and nothing is replaced. **Advisory A-4:** the bulk path wraps the error as `Store2BulkAbortError` (`isRtbBusyAbort`, `rtbRestoreHold.ts:168-170`) and `checkBuilt` can refuse; S4b should recognise those forms as definite refusals too, to avoid a needless neutral-ask window (leaving them out only keeps `committing` set, the safe direction).
   - **Any other commit error** leaves `committing` set. The run stops, and the next run's predicate decides.
   - **On success**, `landed = true` is written durably at once, before any replacing write. Each pull fills one store2 `retained` slot (`commit.ts:308-319`); **Amended by S7 (#2587):** the S7 copy does not mention it; the rotation is a known limitation.
6. **Replacing writes, from the stage only**, never from the folder: assets (noted, writer route), inlays (`writeAppInlay` under `withInlayLock`), then sides through the pull's **own** side plan: each synced id present in the root becomes a `restore` action applied by `applySideAction` (two-pass `restoreSection`, which clears and then writes, `sideStores.ts:600-653`). Before each side, `pending.sideStarted = id` durably.
   - Each replacing inlay write re-checks the local oid against `preOid` under `withInlayLock(id)` immediately before writing. A mismatch skips that write and names the item; the run stops with `pending` (landed) kept, and the next run's predicate asks (G-m).
   - A synced id listed in `omitted`, or absent from `side`, gets no call and is named (0.3, 0.5).
   - **Device-local ids (`ui-prefs`, `plugin-permissions`, `connection-keys`) are never passed**: `leave` clears `plugin-permissions` (`sideStores.ts:671-678`, MC-2047), and restore's `decideSideSection` turns an absent section into `clear` (`sideDecision.ts:44`).
   - A failed item is named; base is not advanced; the hold stays closed (landed). A failure repeating in every recovery is G-s.
7. **Base.** Base = target with **`state = pending.baseStateAfter`**, the target's lineage, the table gets the new keys, `pending` cleared (or, for Theirs on C6, 5.1.2 step 7), stage deleted. Then finish/reload as restore, without its side step.
8. The hold that landed stays closed for the life of the page (`rtbRestoreHold.ts:23-24`).
9. **Interrupted pull**, at the next run's recovery (markers only, P1). **Amended by S5 (#2585), which wins where the bullets differ:**
   - A restore made over the unfinished pull (M18) is named and asked about, never overwritten: finish that sync, keep the restored data and publish it, or Cancel (MC-16031). Finishing completes that sync only; its question names every other current sync. When the sync has left the folder and its chats are not here, each newest sync is offered instead (MC-16039 item 2).
   - "Use <device>'s" on the mixed-state ask never runs the pull again. It writes the named and the unwritten items from the local stage, whether or not the sync is still in the folder, and keeps later chat edits (MC-16037, MC-16039 item 3).
   - "Keep this PC's data" over a pull that committed first checks that the commit is safely on disk; if this PC's disk refuses, nothing is published (MC-16037). A side store left half written is published as the whole copy it stands for (M19, MC-16030).
   - **`!committing` (and so not landed): certainly not landed.** Only additive keys and the stage can exist. The manifest is not consulted.
     - If local state == `pre.state` (recorded at decision) and the target or recorded choice is still valid: resume silently.
     - Otherwise drop pending and stage and classify normally. The card adds "the last sync was interrupted before it changed anything". **A closed join followed by chatting therefore reaches C5 with L and base null, which is the join dialog (Replace / Publish / Cancel) with that note, never the C3 dialog and never the "data was replaced" copy (C4).** A closed fast-forward pull with edits gives C3 (Theirs / Mine / Cancel) with the note.
   - **`committing && !landed`:** if the local manifest oid == `target.manifestOid`, treat as landed (below). If it == `pre.manifestOid`, treat as `!committing`. If it equals neither: the **neutral ask**: "The last sync from <device> may not have finished, and this PC changed since." Use <device>'s (run the pull again) / Keep this PC's data as it is and publish it / Cancel (default). The window is the instant between the commit and one durable write.
   - **`landed`:** the manifest is never consulted. For each replacing item not yet written: if the local oid is `preOid` or `targetOid` (the `sideStarted` side exempt), the write finishes silently from the stage, then step 7 runs. A unit edit made after the landing sits on top of the target and is kept; it becomes L against `baseStateAfter` and goes up as an ordinary fast-forward push. If any replacing item is neither, the **mixed-state ask** names the items: "The last sync from <device> was interrupted after part of this PC's data was replaced. N items changed since and still hold this PC's versions." Use <device>'s / Keep this PC's data as it is and publish it / Cancel (default).
   - **Both asks:** "Keep this PC's data as it is" is a recorded Mine with `parent = base`, which is still the pre-pull base because base advances only at step 7. Its `supersedes` is built by rule (b') over every current tip, so under a recorded Theirs-on-C6 choice it names that choice's X plus t. Use <device>'s re-runs the pull, under the recorded choice when there is one. **Cancel keeps `pending` unchanged, so the ask repeats at the next Sync.** It never falls back to a plain C6 that would not name the mixed state.
   - Every bullet writes its decision into `pending` before its first effect.
   - An edit made after the crash to a side not yet started, to a replacing inlay or asset, or to any unit is never overwritten silently.

**Removed by this rule:** the all-additive install before the commit and its two skip branches as write paths (now the equal/replacing test); a separate side phase (sides are replacing items); a manifest-only interrupted-pull rule and its "never auto-apply sides" special clause (one predicate); MC-1096 Q8's "a stopped pull leaves installed files" for replacing content (only additive, unreferenced keys can be left).

### 5.4 Approvals and device-local data

- **Approvals are kept** (items 4 and 12). Hash bindings re-ask for changed code (`scriptApprovals.ts:4-11`, `v3.svelte.ts:717-725`, `toolGrants.ts:142-148`, `stdioApproval.ts:117,180`). Unchanged code and "always" grants for built-in internal tools run under kept approvals.
- **Never synced** (item 7): the device record, base record, index cache and stage; folder_fs roots; `consent/*` byte-store keys; side `ui-prefs`, `plugin-permissions`, `connection-keys`. On desktop, plain keys travel inside the sealed config unit.
- **Synced**: the store2 tree (config included); sides `iris`, `google-search`, `hypa-vector`, `plugin-safe`, `plugin-safe-ls`, `mcp-tool-calls`, `chromemory-vectors`.

## 6. Retention, GC and cleanup (items 6, 10, 19)

- **Order.** At the end of a finished run whose own push was verified and advanced (an adopted push and S count): retention, then GC. A failure is reported and never fails the Sync.
- **Retention.** Stops on a newer, damaged or vanished root, a second marker, newer delete rules, a blocked folder, a failed read or record write, or when this run's root is not there. It needs no complete view; `omitted` blocks nothing. Keeps this run's root, its 2 newest present ancestors, every tip, and every root this PC's pending work names. Deletes an ok root outside that set that is (a) in this root's lineage, or (b) superseded by a present root that is itself not superseded and is complete: this run's root, or another device's whose every object has a good location. The keep set wins. Deleting a root removes no object, and tips come from ids alone, so the order does not matter.
- **R** is taken by Rust over every root that is present after retention. A root that could not be deleted still counts.
- **R is known** when every present root and every tree object below it was read, and no object is absent except bucket items (assets, inlays) and `side` entries. Those places alone prove that an object holds no references. Any other absent object may be a tree object, and R would then lack what it names.
- **Gate for every delete of objects** (automatic and in the clean-up): nothing newer, no second marker, no newer delete rules, the clock not before the newest sync, nothing damaged, blocked, vanished or arriving, this PC's last sync in the folder (its root is there and ok, or a present ok root names it), R known. A damaged index counts for 7 days, and afterwards only while something is missing (MC-16626).
- **Whole packs** need no more than that. **Half files, others' temps and strays** also need that nothing a present root names is missing; else they stay and the result names the gap (MC-16620). `omitted` blocks nothing.
- **Candidates.** A complete pack with no object in R; a half file (index or pack alone, sizes that disagree, a short index); another device's temp. Never a pack that this PC's pending push or pull names, or that holds a held store's whole copy. A stray is never deleted by itself, only through the clean-up.
- **Taking and giving ages.** Every walk of the folder takes: an entry goes when the view shows its file in use, pinned, changed, whole again or gone, and for whole packs also when R is not known, whatever the clock or the state of the folder says. A walk that ended early, or a listed sync that was gone at its read, costs every whole pack its age: nobody knows what was in use. So does a later look of the run without a walk that lists a sync no whole walk of the run has read, except the one the run published itself (`PLAN-S7-AGES.md`). While a sync with newer delete rules is present every age goes. A loss is written at once, before anything is unlinked. Only a run gives ages, once, at its start, also when it later fails; it gives nothing while a read error or a vanished file left the view unfinished, while the clock is before the newest sync, or while this PC's last sync is not in the folder. After a record write that failed, nothing more is deleted or moved in that session.
- **Age (MC-16625).** A file goes only if an earlier counting run, at least 24 hours before, had already found it unused for 7 days, with unchanged sizes, and no walk since showed otherwise, nor did a later look list a sync the run had not read. After more than 8 days without a counting run the finding must be made again: the first such run deletes no pack, half file, temp or stray, and until it ran the clean-up offers nothing. A time in the future starts anew.
- **Delete order:** `.rti`, then `.rtp`; no `.rtp` goes while its `.rti` cannot. Every delete names one exact file and checks its size first.
- **More than one PC.** A push relies only on objects in R with an undamaged location, or on its own packs, and proves its closure. A PC that was away repairs its own sync at its next run; until then other PCs' pulls name it (5.2.3).
- **Not protected.** Another PC's unfinished push, base, pending pull, recorded choice and held store are not visible here; the waiting time is their only cover (item 10).
- **Clean-up** (list with name and size, confirm, apply): damaged roots and indexes are moved to `risutanium-set-aside/` (MC-16621, MC-16624; undo 7 days); unused packs, half files, others' temps and strays are deleted under the gate and the age above, with every present root counted (MC-16623). Password files, copies of the marker, a copy of a root that is not here, dot-files and unknown folders are never offered, nor is a damaged root or index that this PC's base or pending work names. Nothing that changed since the list is touched. A pending question or choice stays as it is; ages may go.
- **List of deletes:** 2.5.
- **Dead space** is reported as a total; repack is a follow-up.

### 6.1 Check and repair

- A user-started action in the Sync folder card details, with a duration warning (it reads the whole folder, about 39 GB on the maintainer's library).
- It unlocks, takes a fresh view and fully decrypts every envelope in the closure of every present ok root, at every location; a location that reads well again leaves `bad`; missing objects count as well as damaged ones (2.1). It also reads every place already in `bad`, in use or not. Failing locations go into `bad`.
- For each damaged oid this PC holds locally (by table or hash of the current local state), it uploads the object into a new pack (`.rtp`, `.rti`, `sync_dir`) and re-checks the new location. No root changes: roots name oids, and readers find the new location.
- It reports "Repaired N damaged files. M damaged files belong to <device>'s sync (<time>) and are not on this PC: run Check and repair on <device>." It never reports an oid as repaired unless the new location decrypted.
- It runs no retention or GC.
- Progress by bytes; Cancel between steps starts no repair. Allowed while something is pending. Stops on anything newer, a second marker and a page with a landed pull.

## 7. First sync, join, re-pick, export, restore while bound

- **Init (empty folder).** Pick a folder, type the password twice, write the marker exclusively, write the slot, run the first push (about 39 GB in about 620 asset packs; resumable through `pending.packs`). Two simultaneous inits: the second exclusive create fails, or a marker conflict copy appears; every run then stops with "this folder was set up twice; keep one" (G-b).
- **Join** (snapshots exist, no base for this folderId): type the password once, then "Replace this PC's data with the folder's latest sync" (recommended when the local profile is empty; a Theirs pull with base null), "Publish this PC's data as the new latest" (Mine with base null: `parent = null`, `supersedes` = every tip and its lineage ids by rule (b')), or Cancel. Both are recorded choices (5.1.1). Local units are hashed once to build the table. The replace install's long additive phase runs without the hold, so the app keeps saving; a save during it stops the pull at the re-check, and the rerun skips everything already written.
- **Re-pick.** The record is keyed by the marker's folderId, so moving the folder keeps the base.
- **Export a single `.rtb`.** Unchanged.
- **`.rtb`/`.bin` restore while bound.** Unchanged: it clears approvals. The next Sync recognises the restore signal and asks before publishing (item 11). A missing or damaged table asks item 15's question.

## 9. Stages

Sizes are rough lines including tests. All stages are Tier 2 (size tiers, MC-2746). The sum of the rows below is about **11,350-14,750** lines (plan-v6 stated 11,450-14,900; the rows are used here; S6 grew to about 8,500 afterwards and is not in that sum). S3-S6 are reachable only through a test seam until S7. PC sandbox rows run at S4b, S6 and S7 through a dev-only entry the S4a plan names; synthetic profiles only. Each stage boundary writes `Agents/stages/410/STAGE_HANDOFF.md` (MC-3621); the next stage starts only after the maintainer is asked (MC-3622). Each stage gets its own detailed plan and Gate 1; stage-local rules found by Gate 1 of this design are recorded as obligations on that stage's plan.

| Stage | Content | Size | Review | Depends |
|---|---|---|---|---|
| S0 | This design: Gate 1 rounds; senior-advisor challenges done (advisor-v3, advisor-v5); items 5-19 ruled | docs | Gate 1 (passed round 4, conditions closed here); Gate 2 doc-verifier | - |
| S1 Folder grant and sink (Rust) | `.sync-folder.json`, pick with app-data refusal, overlap flag (MC-12974), label-only replies, forget, capability deny (records, `sync-cache`, `sync-stage`), record mutex and run lock. `SyncSink` trait plus desktop impl: exact-name listing with sizes; dot-file and unknown-dir ignore; exclusive temp create; append-write; `set_len` rollback; `sync_all`; publish (no-replace, link, plain rename, declared capability); `read_range`; delete-if-size-matches; `sync_dir`; free bytes. Real-fs Linux tests in CI | ~1,100-1,500 | opus-reviewer (path secrecy, capability, persisted record) | S0 |
| S2 Crypto, envelope, pack format | Marker, slot, object envelope, pack header and index, root envelope in Rust (ring) plus a TS reference; init, unlock, wrong password, slot add/remove, slot cap 8; id32; complete pairs; key crossing and wipe; `syncVectors.json` plus the `rust-check.yml` path entry | ~1,500-1,900 | opus-reviewer (security, format) | S1 |
| S3 Snapshot build and push | oids, portable frames, buckets, side hashing, state digest, restore signal, writer policy, fresh view (listing, index cache, locations, tree walk, R), `bad` set, dedupe-in-R excluding `bad`, hash-while-sealing for every kind with per-kind outcome, re-seal once and carry the parent entry (0.3), `omittedList`, `pending.baseState` and the push `base.state` rule (0.4, with the unreadable-side sentinel), every synced side id present, bucket rebuild after omission, `max`, pending with `choice`, verify with the 256 MiB full-decrypt rule, base, crash adoption, own-tip closure repair incl. damaged tree objects; push read protection | ~2,550-3,300 | opus-reviewer (format, durability order) | S2 |
| S4a Pull fetch and additive phase | case-independent fetch with ranges and every-location reads, too-new checks, pre-checks, classification (additive / equal / replacing), pending pull, asset noting and absence re-check, additive inlays, stage write, damaged/missing messages | ~1,100-1,400 | opus-reviewer (persisted write, security) | S3 |
| S4b Pull commit and replacing phase | hold after the additive phase, re-checks against the decision-time read, step 4b (`committing`, `baseStateAfter` with the C6 rule), definite-refusal clear (incl. the wrapped form, A-4), carry commit, `landed`, replacing writes from the stage with the inlay `preOid` re-check, E-2 append, sync side plan with `sideStarted`, base, the three-phase predicate with the neutral and mixed-state asks, the landed-page rule of 5.1.2, G-s | ~1,350-1,650 | opus-reviewer (commit order, persisted write) | S4a |
| S5 Cases and choices | C1-C6, rule (a) and rule (b') by lineage ids, recorded choices and their validity, Mine, Theirs (C3/C5) and Theirs on C6 (5.1.2), rollback ask (item 16), unconnected pull with the supersede heading, join, damaged and still-arriving roots, restore and maybe-replaced asks (items 11, 15), twice-initialized detection, diff list, item 18 Keep mine at the stop and replacing a recorded choice, the mixed/neutral ask actions | ~1,500-1,950 | opus-reviewer (data-loss choices) | S4b |
| S6 Retention, GC, cleanup, Check and repair | per-root retention planner (pure) with the keep set, pack GC over the present roots with the age rule and the gate of section 6, half-file rules, `bad` pruning, fail-closed view, dead-space report, confirmed cleanup, Check and repair, low space | ~8,500, two PRs | opus-reviewer (delete lifecycle) | S5 |
| S7 UI, copy, locales | Settings > Data "Sync folder" row (disabled with reason off desktop, MC-12977), Sync button, cards (including the left-out names of 0.5), password prompts, choice dialogs (incl. mixed-state, supersede headings, the item 18 consequence copy, and naming the non-character parts of L, advisory A-3), Check and repair, "keep offline" hint; `ui-copy`; 7 locales plus localeParity (MC-058) | ~850-1,250 | fresh Sonnet Gate 2; opus-reviewer for data-loss copy | S6 |

**Android SAF reuse (UNCERTAIN).** A Rust `SyncSink` would reach SAF through the Tauri mobile-plugin bridge; SAF has no portable fsync and its rename may be missing; publish capability `none` is safe because names are random, a crashed `.rtp` without its `.rti` or with a mismatched size is never a complete pair, and `pending.packs` re-verifies the writer's own partial files. Android adds the MC-3074/3076 confirm and MC-350 forward migration of both records. A spike before the Android ticket measures SAF call cost and range reads.

## Expected files

- **New Rust**: `src-tauri/src/sync_folder/{mod.rs, record.rs, pick.rs, sink.rs, sink_desktop.rs, envelope.rs, pack.rs, slots.rs, session.rs, view.rs, stage.rs, gc.rs, retention.rs, check.rs}`, tests as `#[cfg(test)]` modules or `tests_*.rs` declared under `mod.rs`. They must be **in the lib crate**: `rust-check.yml` runs `cargo test --lib --locked` plus only the one named integration target `cargo test --test avatar_preview_alloc` (`rust-check.yml:85-87`), so a new `tests/` file would not run unless the workflow named it. Also `src-tauri/src/lib.rs` (registration), `src-tauri/capabilities/desktop.json` (deny `.sync-folder*`, `sync-base-*`, `sync-cache/**`, `sync-stage/**`), and `folder_fs/*` for `pub(crate)` visibility only.
- **New TS**: `src/ts/drive/sync/{syncKeys.ts, syncSession.ts, portable.ts, objectIds.ts, stateDigest.ts, snapshotRoot.ts, tips.ts, choices.ts, syncPush.ts, syncPull.ts, pullClasses.ts, pullRecovery.ts, syncSides.ts, syncChoices.ts, syncCheck.ts, baseRecord.ts, syncNative.ts}`, tests under `src/ts/drive/sync/tests/`, including `syncVectors.json`. No new file for v6's additions: `omittedList` lives in `snapshotRoot.ts` and `envelope.rs`, the predicate in `pullRecovery.ts`, the retention/GC split in `retention.rs` and `gc.rs`.
- **Touched**: `.github/workflows/rust-check.yml` (add `src/ts/drive/sync/tests/syncVectors.json` to both path lists); the shared export preflight seam; `src/lang/*.ts` (S7); the `DataBackupRow.svelte` area (S7).
- **Read-only consumers**: `rtbRestoreHold.ts`, `rtbRestoreInstall.ts` (pattern only), `rtbRestoreFinish.ts` (finish/reload without sides; a parameter there is a named seam), `sideStores.ts`, `inlayStore.ts`, `globalApi.svelte.ts`, `rtbAssetPlan.ts` (rule only).
- **Untouched**: `.bin` writers and readers, `rtb/manifest.ts`, `rtbWriter.ts`, `rtb/sealed/**`, store2 format/keys/commit (any commit-API change escalates S4b to a store2 plan), `sideDecision.ts`, `server/node`, Android Kotlin.
- The S1 capability deny list is the one above.

## Invariants

- I1 The page never receives or persists an absolute folder path (MC-8005).
- I2 No file in the folder is modified in place. Every published name is random or exclusive-created; publish is no-replace where available.
- I3 A pack's `.rti` is published after its `.rtp` was written and synced. The root is published after every pack it relies on. Base advances only after verify, including the exact-size closure check.
- **I4a (root delete):** a root file is deleted only by the per-root retention rule of section 6, in a run whose own verify passed, with no newer, damaged or still-arriving root present and no other stop of section 6, and it is not named by this PC's pending work. The keep set always wins.
- **I4b (object delete):** a pack, half file, temp or stray is deleted only through the gate of section 6, after an earlier counting run, at least 24 hours before and with no gap of more than 8 days between counting runs since, found it unused for 7 days, with unchanged sizes. Exceptions: own temps and the own stage. A damaged root or index is moved, never deleted.
- I5 A wrong password is detected before any write to the folder or the store.
- I6 Every object read is authenticated and id-checked, every location of an oid is tried before it is declared damaged, and every fetched leaf passes `decodeFrame`. A missing, damaged or too-new object stops the pull before the commit.
- I7 A pull is one store2 commit (carry from the current manifest, `force`) under the restore hold, taken after the additive phase. No save commits between the decision-time read and the commit without stopping the pull, and none commits after it lands.
- I8 A pull never clears approvals or grants and never touches the device-local sides. `.rtb`/`.bin` restore still clears them.
- I9 `.rtb`, sealed `.rtb` and `.bin` bytes and readers are unchanged.
- I10 Device-local data never enters a snapshot.
- I11 Newer data is judged by lineage only. A rollback never pulls.
- I12 A build meeting a higher version anywhere (marker, slot, envelope, root `rts`, root `max`, leaf frame) writes and deletes nothing, judged by each command from its own view. A build that raises `rts` or `max` keeps its roots as S6-I13 of the S6 plan says: A build that raises `rts` or a member of `max` other than `deleteRules` deletes a root that carries the raised value only after another root that carries it has been in the folder for `ABSENCE_MS`. Reason: an S6 build may write nothing while it sees such a root, so it cannot take its ages away. With this duty, either the successor is there too, or this PC's last counting Sync is more than 8 days old, or its sync app has been behind for more than 8 days.
- **I13 (restated):** as in 0.4.
- I14 At most one tip after any arrival or delete order, any prune and any choice, unless a real new divergence exists.
- I15 A push never dedupes against an oid outside R and its own pending packs, nor against an oid whose only locations are in `bad`.
- I16 A PC's own pending root is adopted after re-verify whatever the local state. A verify-failed root is never adopted.
- I17 Before a pull's commit, no local key outside store2 that holds content is written: only absent asset keys and absent inlay ids. Every replacing write happens after the commit, from the local stage, under `pending.pull`; recovery writes silently only items whose local value is still their pre-pull or target value (the one `sideStarted` side excepted).
- **I18 (amended):** `supersedes` entries come from losing tips, their lineage ids and their own `supersedes` ids, minus the new root's lineage. Presence never filters them.
- I19 A recorded choice is acted on at most once per decision: resumed after a crash while valid, never re-asked then; dropped and re-asked when a tip outside it appears.
- I20 No message promises a repair that the named action does not perform; Check and repair reports an oid repaired only after its new location decrypts.
- **I21 (P1):** every recovery and classification decision reads a durable marker. A digest is compared only with a value this PC recorded for that purpose (table G1). The single bounded exception is G1 M9.
- **I22 (P2):** every fail-closed condition has a listed clear (table G2).
- **I23 (R3-1):** a root has no hole for an item with a usable published value. It carries the item's new value or the parent's. `omitted` holds only items with no usable published value.
- **I24 (item 19):** `omitted` never gates retention or GC, and every Sync's card names the left-out items of the root it ends on.

## Acceptance scenarios

- A1 Init on PC-A (synthetic profile): marker, one slot, full first push into packs. Kill mid-push and re-run: it completes, and pending packs are not re-uploaded.
- A2 (replaced) PC-B joins and replaces its data. Every item A's root carries holds A's value on B, and `base.state` equals B's local digest. B's approvals and its `ui-prefs`/`plugin-permissions` are untouched. B keeps saving during the additive phase.
- A3 A appends one message and pushes: one tree pack and one leaf pack (each with its index) plus one root.
- A4 B pulls (C3 fast-forward): one commit under the hold, only those units written, previous state in `retained`, replacing writes after the commit.
- A5 A deletes a chat and pushes; B pulls; the chat is gone on B.
- A6 Both change from the same base and push: two tips. Either PC's next run asks. "Mine" leaves one tip. "Theirs" on two tips publishes a superseding root and leaves one tip. After 4 more pushes and retention, the loser does not come back.
- A7 Wrong password: refused, the folder listing is byte-identical, no store commit.
- A8 A root arrives before its packs: the pull stops and names the device; it succeeds after the packs arrive.
- A9 Retention after a fourth push keeps 3 lineage roots plus tips. Dead packs are recorded, not deleted, until section 6 calls them due.
- A10 A stray conflict copy of a pack, an index or a root is ignored and deleted only through the confirmed cleanup. `.debris` or `.stfolder` is never listed.
- A11 Password change: the new slot opens, the old one is gone, pack bytes unchanged.
- A12 `.rtb` restore while bound: approvals cleared (unchanged). The next Sync names the restore and asks before publishing.
- A13 A `v:2` marker, root `rts:2`, or root `max.frameFmt` above the build: every run refuses with "newer version"; nothing written or deleted.
- A14 (replaced, item 19) Two cases of left-out data. An asset whose bytes disagree with its hash name is published with `omitted` (`unreadable`) and named on the card; the Sync after that, with no edit, pushes nothing; retention and GC run. A literal asset or side that changes twice mid-push is carried at the parent's value, and the next Sync pushes the new value.
- A15 The page never sees the canon path (DevTools search).
- A16 During a pull, a save attempted after the commit lands does not commit. A save committed during the additive phase stops the pull at the re-check with nothing replaced.
- A17 A change only to plugin storage on A is pushed and arrives on B. B's `ui-prefs` and `plugin-permissions` stay byte-identical.
- A18 A push is killed after the root. The user edits, then runs Sync: the old root is adopted silently, the edit is pushed as a fast-forward.
- A19 A pack that B's root relies on is removed. B's next run re-uploads and reports. A's pull before that names B.
- A20 The newest root is deleted from the folder. The PC whose base was that root never pulls the older one and asks item 16's question.
- A21 PC-B pushes b1 then b2; only b2 arrives; PC-A chooses Mine; A's retention deletes b2; b1 arrives: one tip, no dialog, and b1 is deleted by the next retention.
- A22 Theirs on two tips, killed after the pull lands and before the superseding root is published: the next run publishes it with no dialog, and the folder has one tip.
- A23 B has inlay X and literal asset Y that A's tip changes. B's pull is killed before the commit: X and Y are B's own, and Mine from B publishes no mix. Killed after the commit and before the replacing writes: with no edits the next run finishes silently; after a plugin-storage edit on B that side is not overwritten and the mixed-state ask names it.
- A24 A size-preserving corrupt envelope in A's latest sync: B's pull stops and points at Check and repair on A. A's Check and repair re-uploads it; B's next pull succeeds from the new location.
- A25 A damaged root that appeared this run is shown as "still arriving" and not offered for clean-up before section 6 calls it due.
- A26 (R3-1) A's first push omits a side changed mid-push (no parent entry). B pulls, and its side is untouched. B then runs Sync with no edit: nothing is pushed. A's next Sync pushes the side with no dialog. A third PC with no edits then pulls, and its section is not cleared.
- A27 (R3-2, item 18) PC-X's root arrives without its tree pack, and X is retired. B (no L) gets the missing stop with Keep mine / Cancel. Cancel writes nothing. Keep mine leaves one tip. Retention then deletes X's root, and GC sweeps X's exclusive packs once section 6 calls them due.
- A28 (R3-3, corrected by C4) A join is closed during the additive phase, and the user chats. The next Sync shows the **join dialog** (Replace / Publish / Cancel) with "interrupted before it changed anything", never "data was replaced". A fast-forward pull closed the same way, followed by edits, shows C3 (Theirs / Mine / Cancel) with the same note. A pull that crashes after landing, followed by a unit edit, finishes silently, and the edit goes up as a fast-forward.
- A29 (G2-new) A PC whose only push source keeps one permanently unreadable asset runs Sync 5 times with edits. Retention keeps the newest 3, and GC sweeps the dead packs once section 6 calls them due.

## Required tests

Class: every row is **guard (new)** unless marked, because no shipped code exists to reproduce against (no existing defect is fixed, so there are no regression reproducers). A test closing a Gate 1 finding carries a paired mutant (next section) encoding the rejected rule, which must make it fail. All pairings are DESIGNED, NOT DEMONSTRATED until the stage runs them. Fixtures follow MC-329: store2 trees built by the real encoder and committed through the real `commit.ts` on an in-memory byte store; inlays written by the real `writeAppInlay`; side stores through `SideBackends`; folders written by the real S2/S3 writers. Conflict-copy names follow each client's spelling (S1 plan, TODO(evidence)). Rust rows run in CI via `rust-check.yml` (`cargo test --lib --locked`, Linux) unless marked **[win-local]** (run with `cargo test --lib sync_folder` on the dev PC at Gate 2, command and output recorded). Real-fs rows use a uuid scratch dir under `std::env::temp_dir()` (`folder_fs/command_tests.rs:48` precedent). TS rows run in CI's vitest shards.

### S1 (Rust)
| id | scenario | fixture |
|---|---|---|
| S1-REC | unreadable, `v:2` or `kind:"tree"` record not honoured and not rewritten | hand bytes |
| S1-PATH | no reply or error contains canon components | fake fs |
| S1-PUB-LX | real Linux publish: existing target gives `Exists`, original unchanged | temp dir |
| S1-PUB-FB | forced `EINVAL` from `renameat2`: link fallback, then plain rename; capability declared | injectable fs seam |
| S1-PUB-WIN | `MoveFileExW` no-replace on an existing target **[win-local]** | temp dir |
| S1-SYNCDIR | temp, `sync_all`, publish, `sync_dir` order; real `sync_dir` smoke | fake + temp dir |
| S1-RANGE | `read_range` exact bytes; past EOF is an error | temp dir |
| S1-ROLLBACK | `set_len` rollback keeps earlier envelopes intact | temp dir |
| S1-LIST | exact-name classes; dot-files and unknown dirs ignored, never stray | temp dir with `.debris`, `.stfolder`, `.syncthing.x.tmp`, "(1)" copies |
| S1-MUTEX | record read-modify-write serialized; pick/forget refused during a run | threads + fake |
| S1-CAP | deny globs present, `sync-cache` and `sync-stage` included | JSON |

### S2 (crypto and pack format)
| id | scenario | fixture |
|---|---|---|
| S2-VEC | TS and Rust give identical oids, ids, indexes; each decrypts the other's envelopes | `syncVectors.json` |
| S2-VECPATH | `rust-check.yml` path lists contain `syncVectors.json` | parse workflow YAML |
| S2-WRONG | wrong password fails before any sink write | recording fake sink |
| S2-TAMPER | header flip, chunk swap, truncation, last-flag strip, oid mismatch, index entry at another envelope: each refused | real writer output |
| S2-IDS | a root or index renamed to another valid name fails its id check | real writer output |
| S2-PAIR | lone index, lone pack, size mismatch, entry length not equal to `envelopeLen`: not a complete pair | real writer output, cut |
| S2-SLOT | old slot deleted only after the new one verifies | fault-injecting fake |
| S2-SLOTCAP | 9 slot files: at most 8 KDF calls, newest first; over-cap params refused before KDF | counting KDF fake |

### S3 (build and push)
| id | scenario | fixture |
|---|---|---|
| S3-DET | same content on two profiles (one restored from the other's `.rtb`) gives equal `state` | real `.rtb` round trip |
| S3-DELTA | one appended message: only expected oids change; 2 pairs + 1 root | real encoder across a seal boundary |
| S3-ORDER | pending, per pack (`.rtp`, then `.rti`), tableDelta, root, `sync_dir`, verify, base | recording fake sink |
| S3-TABLE | a table hit with a mismatched Ref is rehashed; a missing table gives the same `state` | real store |
| S3-LOCAL | device-local sides and records absent from every envelope | all side stores populated |
| S3-SIDE | a side-only change changes `state` and is pushed | `SideBackends` fakes |
| S3-HASH | hash-named asset with wrong bytes: `omitted`, envelope rolled back, no index entry (Rust CI + TS) | real store, corrupted asset |
| S3-HASHALL (replaced) | a literal asset, an inlay and a side each changed once between hashing and sealing: the re-seal succeeds and the root carries the new value. Changed twice with a parent entry: the parent's entry is carried, root closure complete, `state` covers it. Changed twice with no parent: omitted `changed`. A hash-named asset with bad bytes: omitted `unreadable`. A stale leaf: one rebuild | real store, change hook between build and seal (fires once or twice) |
| S3-CARRY (R3-1) | A pushes rA1 with side V changed twice (parent has V0): rA1 carries V0. A's `base.state` differs from local, so A's next Sync pushes V1 with no dialog. B pulls rA1, then Syncs with no edit: no push (B's no-push half is a plain compatibility assertion in this row; M77 is killed by S4-OMITPULL and S4-EQ, see C5) | two profiles, `SideBackends` fakes, change hook |
| S3-OMITLOOP (G2-new, item 19) | A has a hash-named asset with bad bytes: push gives `unreadable`, card names it. Next Sync, no edit: no push, no dialog. B pushes: A fast-forward pulls with no dialog. Retention and GC run on A's later pushes. **Added by C1:** a side store whose probe throws, with a parent entry: the next Sync with no edit does not push, and when the store opens again the new value goes up | real store, corrupted asset, two profiles |
| S3-VERIFYALL | a run under 256 MiB decrypts every new envelope; a size-preserving flipped byte in a new leaf envelope fails verify, base not advanced, location in `bad` | fault-injecting sink (post-write flip) |
| S3-CACHE | cached index ignored when its `.rti` leaves the listing while its `.rtp` stays | fake listing |
| S3-MAXV | root `max` equals the highest frame fmt/codec/types and side v | real encoder |
| S3-CRASH | (a) kill after root, before base: adopted after re-verify; (b) kill + an edit: adopted, then a fast-forward push, no dialog; (c) verify-failed root never adopted, the next push supersedes it; (d) kill after the root with a permanent omission: adopted with `pending.baseState`; next Sync, no edit, does not push | fault-injecting fake sink |
| S3-RESUME | crashed first push: the next run dedupes against `pending.packs` | fault-injecting fake |
| S3-DEDUPE-R | a needed oid present only outside R is re-uploaded; an oid whose only location is in `bad` is re-uploaded | two fake views |
| S3-OWNTIP | own base root's pack removed, or a tree object of it damaged: the next run (also pull-only) re-uploads and reports; data no longer held is reported as gone, not repaired | fake sink drop/flip |
| S3-SIZE | a complete-looking pair with a short `.rtp` is not used for dedupe or verify | cut file |
| S3-RESTORESIG | after a real `.rtb` restore the signal fires; after an ordinary edit it does not; a damaged table yields the item 15 ask | real restore |
| S3-POLICY | an object above target becomes a pack of one; classes never mixed | pure planner |

### S4 (pull)
| id | scenario | fixture |
|---|---|---|
| S4-ONE | one commit with the expected carry count; a refused carry writes nothing | real commit |
| S4-EQ (replaced) | after a pull with no edits: every carried item equals the target and `base.state` equals the local digest. After a pull of a root with `omittedList` refs: the local copies are kept and the local digest equals `base.state`. **Added by C6:** a target that lacks a synced side id from both `side` and `omitted` is predicted at this PC's own oid (S4b plan adds the case) | real stores A, B |
| S4-OMITPULL (R3-1) | A's first push omits a changed side (no parent). B (holding V0) pulls: side untouched. B Syncs, no edit: nothing pushed. A Syncs: push, no dialog. C (no edit) pulls B's later root: C's section is not cleared | three profiles, `SideBackends` fakes |
| S4-MISS | missing object: stop before the commit; message names the device and "re-uploads the missing files it still has" | fake sink drop |
| S4-LOCATIONS | an oid in two packs, the first location damaged: the pull succeeds from the second and records the first in `bad` | real writer, two packs, flipped byte |
| S4-DAMAGED | every location damaged: stop before the commit; the message points to Check and repair on the device and contains no "will repair" promise; a later push from this PC re-uploads that oid | real writer, flipped byte |
| S4-GRANTS | after a pull, the five approval stores and `ui-prefs`, `plugin-permissions`, `connection-keys` are byte-identical | populated stores |
| S4-HOLD | a save attempted after the commit lands does not commit | real `dbWriteLock`, save-loop fake |
| S4-HOLDLATE | saves commit during the additive phase; a save that moved `seq` after the decision stops the pull at the re-check, nothing replaced; the rerun skips written keys | real commit, save-loop fake |
| S4-GUARD | an edit marked during the install: guard re-asked; decline: nothing committed | `UnsavedGuard` fake |
| S4-AUTHBASE | commit key moved: stop, nothing replaced | real commit |
| S4-NOTE | every installed asset key (additive and replacing) is noted before its write | recording fake |
| S4-INLAY | inlays go through `writeAppInlay` under `withInlayLock`, readable after | real inlay store on memory byte store |
| S4-LITERAL | literal-named asset, equal size, different content: classed replacing and written after the commit | real store |
| S4-SPLIT (amended) | recording byte store: before the commit, every write targets a key absent at classification; an existing differing inlay, a literal asset and a side are written only after the commit; an inlay id that appears during the additive phase moves to replacing and is appended to `pending.replacing` with `preOid` and a staged envelope before the hold; an additive asset key that appears before its write is classified again; a hash-named asset of a differing size is written only after the commit | real stores with a recording wrapper |
| S4-STAGE | replacing content is read from the stage after the commit: the folder made unreadable after the commit, the pull still completes | fault-injecting sink |
| S4-PRECHECK | a replacing item's envelope damaged: stop in the additive phase, before the hold; nothing replaced | flipped byte |
| S4-TOONEW | root `max` above the build: refused before any fetch; a lying root with a too-new leaf: stop, nothing written | patched writer |
| S4-SIDES | sides applied after the commit as replacing items, then base; device-local ids never reach `applySideAction`; a failed side leaves base unchanged | recording `applySideAction` |
| S4-INTERRUPT (replaced) | (a) `!committing`, no change: resume silently. (b) `!committing`, **unit edit**: pending dropped, dialog with "interrupted before it changed anything" and no mixed copy (a fast-forward pull gives C3; a join gives the join dialog, C4). (c) landed, no edit: finished, local equals target on carried items. (d) landed, **unit edit**: finished silently, the edit pushed at the next Sync as a fast-forward. (e) killed mid-side: that side re-applied. (f) crash between the commit and `landed`, no edit: finished silently. (g) the same crash plus a unit edit: neutral ask. (h) `committing`, manifest equals pre: treated as not landed. (i) a refused commit (`RtbRestoreBusyError`, also in its wrapped form) clears `committing` in-run | fault-injecting fakes, real commit |
| S4-SIDEEDIT | landed, a not-yet-started side edited after the crash: not overwritten; mixed-state ask names it | `SideBackends` fakes |
| S4-NOMIX (amended) | existing differing inlay; pull killed **after the additive phase completes, before the hold**; Mine: the published root's inlay bucket equals B's pre-pull inlays | real inlay store, real writer |
| S4-INLAYRECHECK | after landing, an app write to a replacing inlay before its write: not written, named, `pending` kept. The next Sync asks the mixed-state question naming it | real inlay store, write hook |
| S4-RANGE | reads coalesced per pack; unneeded packs never read | recording sink |
| S4-RESTORE | existing `restoreClears*.test.ts`, `rtbRestoreInstall.svelte.test.ts` stay green (compatibility guard, passes before and after) | existing |
| S4-DEL | a deleted chat or character disappears on pull | real encoder |

### S5 (cases and choices)
| id | scenario | fixture |
|---|---|---|
| S5-TIPS (amended) | base cases, plus (a) R1, R3 present and R2 absent or late: one tip; (b) superseder pruned: loser stays non-tip; (c) Theirs on two tips: superseding root, one tip; (d) the losing branch's ancestors are not resurrected; (e) b1 absent at the choice, b2 superseded and pruned, b1 arrives: one tip and b1 named in `supersedes`; (f) r0 superseded by s; s's tree pack missing; B's Keep mine supersedes s; retention deletes s: r0 is not a tip and is deleted by the next retention. **Fixture detail (C5):** r0 must not be in the lineage of the PC that chooses Keep mine, otherwise L' legitimately excludes it | roots by the real writer |
| S5-THEIRS2 (amended) | recording order: commit, replacing, base=t + pending push, publish S, verify, base=S; a crash injected after each step: after the next run one tip and at most the dialogs the 5.1.2 table allows (none after step 5); (d) a new tip outside X U {t} before recovery: choice dropped, asks; step 7 `base.state` equals `baseStateAfter` (not `t.state`); S is published in the same page after the landed hold, with no flush wait. **Added by C2:** a target t whose `omitted` lists a ref this PC holds, plus a crash after S is published: after adoption `base.state` equals `baseStateAfter` and the next Sync does not push | real `dbWriteLock`, fault-injecting sink and stores |
| S5-CHOICE | Mine killed before the root: resumed with no dialog; join Publish likewise | fault-injecting fake |
| S5-ROLLBACK | tip in base.lineage: never pulls; item 16 ask; Publish leaves one tip | real roots |
| S5-UNLINKED | (a) local unchanged, base pruned or beyond the cap: pull with "did not connect"; (b) base in t.supersedes: pull with "<device> chose its data" | real roots |
| S5-LIN256 | lineage keeps 256; root under 16 KiB | 300 synthetic roots |
| S5-DAMAGED | (a) a damaged root excluded from tips, named, offered for cleanup, stops GC, distinct from newer; (b) first seen this run: "still arriving", not offered | cut root |
| S5-REPAIR | publish after an incomplete folder re-uploads the missing objects | fake sink |
| S5-MAYBE | (item 15) missing table with L: ask before publish; Cancel writes nothing | deleted table |
| S5-KEEPMINE (item 18) | broken tip t (missing tree pack; also a damaged envelope), no L: the stop offers Keep mine + Cancel (default), and the missing copy keeps the "wait" line. Cancel: folder listing byte-identical, `pending` unchanged. Keep mine: one tip, `supersedes` contains t and `t.lineage \ L'`. After retention, t is deleted and GC runs under the ages of section 6. Under a recorded Theirs whose t is broken, Keep mine replaces the choice in one write. **Fixture detail (C5):** t has at least one exclusive present ancestor t1; assert one tip **after** retention has deleted t (under M88, t1 then becomes a tip) | real writer, fake sink drop/flip |
| S5-MIXEDC6 (E-4) | mixed-state ask under a recorded C6 Theirs: Keep mine supersedes X plus t (one tip after). Cancel keeps `pending`, and the next Sync repeats the same ask | fault-injecting stores |

### S6 (retention, GC, cleanup, repair)
| id | scenario | fixture |
|---|---|---|
| S6-RET (replaced) | keeps 3 lineage roots + tips. No retention with a newer, damaged or still-arriving root. **Retention runs with `omitted` present and with an incomplete view. A superseded root whose tree pack is missing is deleted once its superseder is verified.** A superseded root is not deleted while another device's superseder has an incomplete closure. The keep set wins: b3 (parent b2) supersedes M, and M.supersedes names b2 and b1: b2 and b1 are kept | pure planner |
| S6-PRESENT | the unlink of a superseded root fails (injected): its packs keep no age; the next Sync deletes it, then they age | failing `remove_file` seam |
| S6-GC | candidate deleted only when section 6 calls it due, still dead, same sizes; `.rti` before `.rtp`; strays never by the sweep | injectable clock |
| S6-INFLIGHT | (a) B's in-flight pack survives A's sweep within T; (b) B dedupes an oid reachable from Z, A prunes Z, B's root not yet visible: no sweep before T; (c) caught by B's own-tip check | two fake views |
| S6-INCOMPLETE | root present, its shard's pack missing, an aged candidate pack holding a leaf under it: kept; `.rti` damaged for less than 7 days: GC stops | fake views |
| S6-CLOCK | a time in the future starts anew; one finding never sweeps | injectable clock |
| S6-PAIRS | lone index, lone pack, size mismatch: deferred; a due half file stays, and the gap is named, while an object a present root names is missing | fake views |
| S6-DEAD | dead bytes per pack and in total | pure |
| S6-CLEAN (amended) | cleanup lists only own-dir strays, damaged files (not still arriving) and old partials; deletes only after a confirm, and a damaged file is moved aside, not deleted; a damaged `.rti` is offered only when section 6 calls it due | fake sink + confirm fake |
| S6-CHECK | Check and repair finds a size-preserving damaged envelope, re-uploads an oid this PC holds, the new location decrypts, another PC's pull then succeeds; an oid this PC does not hold is reported by device, never as repaired; no retention or GC runs | two profiles, real writer, flipped byte |

### S7 and cross-stage
| id | scenario | class |
|---|---|---|
| S7-LOC | localeParity for new keys | compatibility guard (existing test) |
| ALL | existing `rtbExport*`, `rtbRestore*`, `rtbNative*`, `decryptingSource*`, `sideStores*`, store2 commit and `folder_fs` Rust tests stay green | compatibility guards |
| DIAG-1 | first-push wall time and file count for 450k x 90 KB synthetic assets into packs on NTFS with Defender; listing and index-load time | diagnostic, synthetic, PC |
| DIAG-2 | side hashing time per run (largest synthetic `hypa-vector`/`chromemory-vectors`) | diagnostic |
| DIAG-3 | Check and repair wall time over a synthetic 39 GB folder; verify time at the 256 MiB threshold | diagnostic |
| G-s (obligation) | a replacing write that fails every recovery: the card names the store; the second failed recovery of the same item (G1 row M17) offers the mixed-state Keep mine / Cancel; if that Keep mine needs a build it runs in a restart page (landed-page rule, 5.1.2). The S4b plan assigns the row and its mutant | S4b plan |

**PC sandbox rows** (synthetic data only; two Tauri profiles on one PC sharing a local folder; a real-client row needs the maintainer's approval of the account): D1 init, kill mid-push, resume; D2 join/replace while saving; D3 append, push, pull; D4 divergence plus Theirs on two tips, killed between the pull and the publish, then one Sync: one tip, no dialog; **D4b** as D4, killed right after S's root file appears; D5 wrong password; **D6** five pushes; Sync; record times back 7 days; Sync (no pack goes); all times back 1 day more; a change, then Sync (only a publishing Sync sweeps): roots and packs as AC1; then clean-up of a planted stray and a truncated root, and the removed-list read. Once more with the absence: after the Sync that finds the packs unused for 7 days, all times back 14 days; a change, then Sync: no pack goes and the clean-up list is empty; all times back 1 day; a change, then Sync: they go. D7 path text search; D8 side-only change; D9 out-of-order arrival; D10 rollback, to one older sync and then to two; D11 pull while typing; D12 a USB exFAT stick; D13 the optional real client; D14 a flipped byte in a pack, then Check and repair; **D15** Keep mine over a root whose pack was deleted by hand: the root goes, its other packs stay; both halves. D6 and D15 note `io`, `vanished` and roots that arrived during a session, per Sync. **D16** pull killed after its commit, `.rtb` restore, Sync: the ask names the restore, run both answers; **D17** pull killed while a side store is written, with that store made unwritable: Keep mine, then Sync on the second profile, then write to that store from its plugin and Sync: the store question, run both answers; **D18** bound PC, nothing pending: restore an older `.bin` of the same library, Sync: the restore is named, run Publish and Cancel, and the same with an in-app restore point.

**Owed from S5 (#2585), not run:** D4, D4b, D10, D15 (the choice half), D16, D17, D18.

**Not covered by automated tests:** Windows `MoveFileExW` (win-local at Gate 2), macOS `renameatx_np` (no target), real sync-client behaviour (D13 only).

## Mutants to kill

Each row breaks one rule; the named test must fail. DESIGNED, NOT DEMONSTRATED.

| # | Mutant (one rule broken) | Test that must fail |
|---|---|---|
| M1 | publish replaces an existing target | S1-PUB-LX, S1-PUB-WIN |
| M2 | a reply includes canon | S1-PATH |
| M3 | the record is rewritten on an unknown kind | S1-REC |
| M4 | the header is not bound into the object key | S2-TAMPER |
| M5 | the oid is not re-checked after decrypt | S2-TAMPER |
| M6 | the old slot is deleted before the new one verifies | S2-SLOT |
| M7 | the root is written before the last pack pair | S3-ORDER |
| M8 | the portable manifest keeps `seq`/`createdAt` | S3-DET, S4-EQ |
| M9 | a table hit is trusted without the Ref check | S3-TABLE |
| M10 | `ui-prefs`/`plugin-permissions` included in a push | S3-LOCAL |
| M11 | carry from the base manifest instead of the current one | S4-ONE |
| M12 | a pull calls any approval clear | S4-GRANTS |
| M13 | a missing object is skipped and the commit proceeds | S4-MISS |
| M14 | tips ignore `supersedes` | S5-TIPS |
| M15 | retention prunes a tip | S6-RET |
| M16 | GC deletes before an earlier Sync's finding | S6-GC, S6-INFLIGHT |
| M17 | GC runs with a newer root present | S6-RET |
| M18 | a wrong-password path writes the marker or a temp | S2-WRONG |
| M19 | tip test uses `parent` only | S5-TIPS(a) |
| M20 | `supersedes` not inherited from the parent | S5-TIPS(b) |
| M21 | Theirs on two tips publishes nothing | S5-TIPS(c), S5-THEIRS2 |
| M22 | a damaged root counted as ok/tip, or GC proceeds with it | S5-DAMAGED(a) |
| M23 | pull without `acquireRestoreHold` | S4-HOLD |
| M24 | the guard re-check skipped | S4-GUARD |
| M25 | the authoritative base re-read skipped | S4-AUTHBASE, S4-HOLDLATE |
| M26 | installed asset not noted | S4-NOTE |
| M27 | dedupe against any listed oid, including packs outside R | S3-DEDUPE-R, S6-INFLIGHT(b) |
| M28 | own-tip closure check skipped | S3-OWNTIP, S6-INFLIGHT(c) |
| M29 | a missing tree object treated as "no children" | S6-INCOMPLETE |
| M30 | `state` omits the side oids | S3-SIDE, S4-EQ |
| M31 | the pull reuses `decideSideSections`/`restoreSides`, or passes device-local ids | S4-GRANTS, S4-SIDES |
| M32 | base written before sides, or sides before the commit | S4-SIDES, S4-SPLIT |
| M33 | adoption requires `manifest.oid == local` | S3-CRASH(b) |
| M34 | a verify-failed root is adopted | S3-CRASH(c) |
| M35 | vector path removed from `rust-check.yml` | S2-VECPATH |
| M36 | hash-named asset trusted without hashing | S3-HASH |
| M37 | root `max` check skipped | S4-TOONEW |
| M38 | rollback treated as a fast-forward pull | S5-ROLLBACK |
| M39 | unchanged local with an unlinked tip asks instead of pulling | S5-UNLINKED(a) |
| M40 | lineage cap 32 | S5-LIN256 |
| M41 | pair accepted without the exact size check | S2-PAIR, S3-SIZE |
| M42 | the missing-object message omits the device | S4-MISS |
| M43 | a time in the future keeps its age, or a single finding sweeps | S6-CLOCK |
| M44 | `.rtp` deleted before `.rti` | S6-GC |
| M45 | a half file goes while a named object is missing | S6-PAIRS |
| M46 | all slots tried | S2-SLOTCAP |
| M47 | a literal-named asset is skipped by size | S4-LITERAL |
| M48 | the restore signal fires from table misses alone | S3-RESTORESIG |
| M49 | root id32 not bound to snapId | S2-IDS |
| M50 | record read-modify-write without the mutex | S1-MUTEX |
| M51 | inlay written by a raw piece writer | S4-INLAY |
| M52 | `.rti` published before its `.rtp` is synced | S3-ORDER |
| M53 | stray listing includes dot-files or unknown top-level dirs | S1-LIST |
| M54 | `supersedes` restricted to losing roots **present** in the folder | S5-TIPS(e) |
| M55 | `supersedes` takes the losing tip ids only, not their exclusive lineage | S5-TIPS(e), S5-TIPS(d) |
| M56 | Theirs on C6 publishes S before the pull commits | S5-THEIRS2 (order) |
| M57 | the pending push after step 7 carries no `choice`, so recovery drops it | S5-THEIRS2 (crash after step 7: second dialog) |
| M58 | a recorded choice resumed although a tip outside it appeared | S5-THEIRS2(d) |
| M59 | an existing differing inlay written **before** the commit | S4-SPLIT, S4-NOMIX |
| M60 | a differing literal-named asset written before the commit | S4-SPLIT, S4-LITERAL |
| M61 | (v4 rule) recovery re-applies every replacing item when only the manifest oid matches | S4-SIDEEDIT only (S4-INTERRUPT(d) no longer asks) |
| M62 | replacing content read from the folder after the commit instead of the stage | S4-STAGE |
| M63 | pre-checks test presence only, not authentication of replacing envelopes | S4-PRECHECK |
| M64 | hash-while-sealing only for hash-named assets | S3-HASHALL |
| M65 | a reader uses only the first location of an oid | S4-LOCATIONS |
| M66 | dedupe ignores `bad` | S3-DEDUPE-R, S4-DAMAGED |
| M67 | Check and repair reports an oid repaired that this PC does not hold, or without re-reading the new location | S6-CHECK |
| M68 | the damaged-object message says "Run Sync on <device>; it will repair it" | S4-DAMAGED |
| M69 | verify samples although the run wrote under 256 MiB | S3-VERIFYALL |
| M70 | the cache is kept when only its `.rti` left the listing | S3-CACHE |
| M71 | a damaged root seen once is offered for cleanup | S5-DAMAGED(b), S6-CLEAN |
| M72 | a superseded root deleted while another device's superseder has an incomplete closure | S6-RET |
| M73 | the decision-time base read is replaced by a read taken at hold time | S4-HOLDLATE |
| M74 | a not-landed pull with local == pre asks instead of resuming | S4-INTERRUPT(a) |
| M75 | base in t.supersedes shown as "history did not connect" | S5-UNLINKED(b) |
| M76 | the `sideStarted` exemption applied to every side | S4-SIDEEDIT |
| M77 | (R3-1, the v5 rule) after a pull, `base.state = target.state` | S4-OMITPULL, S4-EQ (**not** S3-CARRY: in that row nothing is omitted, so the mutant is equivalent there; C5) |
| M78 | (R3-1) a second mismatch drops the entry although a usable parent entry exists | S3-HASHALL, S3-CARRY |
| M79 | (R3-1) after a push, `base.state` = the live local digest at completion | S3-CARRY |
| M80 | (G2-new, item 19) retention or GC gated on `omitted` | S6-RET, S3-OMITLOOP |
| M81 | (0.4) permanent omissions not added back into `pending.baseState` | S3-OMITLOOP, S3-CRASH(d) |
| M82 | (R3-2) retention gated on whole-view completeness | S6-RET, S5-KEEPMINE |
| G-M4 | roots of the delete set do not count although still present | S6-PRESENT |
| M84 | (R3-3, the v5 predicate) phase decided by manifest equality without `committing` | S4-INTERRUPT(b) |
| M85 | (R3-3) the landed branch consults the manifest | S4-INTERRUPT(d) |
| M86 | (R3-3) `committing` written after the commit call | S4-INTERRUPT(f) |
| M87 | (0.4) a recovery completion sets `base.state` from the live digest, not `baseStateAfter` | S4-INTERRUPT(d) |
| M88 | (item 18) Keep mine names only t, not its exclusive lineage | S5-KEEPMINE (needs the C5 fixture detail) |
| M89 | (item 18) Cancel at the stop publishes, or changes `pending` | S5-KEEPMINE |
| M90 | (0.6) rule (b) without the loser's own `supersedes` | S5-TIPS(f) (needs the C5 fixture detail) |
| M91 | a superseded root's `supersedes` counts for deletes, or a delete reason beats the keep set | S6-RET |
| M92 | an inlay moved to replacing is not appended to `pending.replacing` | S4-SPLIT, S4-INTERRUPT(c) |
| M93 | Cancel of the mixed-state ask drops `pending` | S5-MIXEDC6 |
| M94 | the root-only publish of S enters at push step 1 (flush) | S5-THEIRS2 |
| M95 | a replacing inlay is written without re-checking `preOid` under `withInlayLock`, or an additive asset key is written without the absence re-check | S4-INLAYRECHECK, S4-SPLIT |
| M96 | a hash-named asset of a differing size is written before the commit | S4-SPLIT |
| M97 | a damaged `.rti` that is not due is offered for clean-up | S6-CLEAN |
| M98 | **(new, C1)** a carried unreadable side is not added back into `pending.baseState` at the sentinel | S3-OMITLOOP (side-probe-throws row) |
| M99 | **(new, C2)** the root-only publish at push step 8 recomputes `pending.baseState` | S5-THEIRS2 (the C2 crash row) |

E7 (the `retained` rotation per pull) and the clock-jump limitation have no mutant: they are documented consequences, not rules. M98 and M99 are numbered in this document; plan-v6 stopped at M97.

## 8. Failure scenarios and critical contracts

| # | Scenario | Contract | Answer |
|---|---|---|---|
| X1 | A root arrives before its packs | persisted read | The pull stops and names the device; nothing replaced (I6) |
| X2 | Two PCs push from the same base | durability | Two tips, the choice, supersedes by lineage ids (I14, I18) |
| X3 | Crash mid-push | commit order | `pending.packs` resume; root last; adopt after re-verify; recorded choice resumed (I16, I19) |
| X4 | Crash during a pull | commit order | Additive before, replacing after the commit from the stage; markers decide the phase (I17, I21) |
| X5 | GC deletes a pack another PC relies on | GC lifecycle | Dedupe only in R; the age rule of section 6; own-tip closure repair; pulls name the writer |
| X6 | Sync-client conflict copies; client metadata dirs | format | Exact names; strays only via the confirmed cleanup |
| X7 | Wrong password or a tampered folder | security | Slot GCM plus commitment; header-bound keys; oid and name-bound ids |
| X8 | Plain hash leakage | security | HMAC oids; pack-level sizes only |
| X9 | Stale base table | persisted read | Ref check; seal-time leaf check rebuilds; missing table = full hash plus item 15 ask |
| X10 | Folder replaced at the same path, or initialized twice | format | folderId mismatch stops |
| X11 | Higher version anywhere | migration/format | Refuse before fetch, plus `decodeFrame` (I12) |
| X12 | `.rtb` restore while bound | durability | Restore signal; ask (items 11, 15) |
| X13 | Pull clears approvals or device-local sides | security | S4-GRANTS / M12 / M31 |
| X14 | Kept approvals run changed code | security | Hash bindings re-ask (items 4, 12) |
| X15 | Folder inside app data, or overlapping a workspace | security | Refuse app data; warn on overlap |
| X16 | Path leak to the page | security | Rust-only canon (I1) |
| X17 | Low disk or USB unplug mid-run | durability | Warn; a failed write leaves temps, partial pairs or additive keys only; base unchanged |
| X18 | Keystore-wrapped keys (Android, later) | security | Shared preflight confirm |
| X19 | Commit key moved during a pull | commit order | Decision-time read re-checked under the hold, plus carry refusal |
| X20 | Large, often-changing side sections | capacity | One object per section in v1 (DIAG-2); chunking is a follow-up |
| X21 | A local save during or after a pull | commit order | Re-check stops before the commit; the kept hold after it (I7) |
| X22 | Folder rolled back by a client version restore | persisted read | C4, never pull, item 16 ask (I11) |
| X23 | Damaged root or damaged index | persisted read | Excluded from tips; still-arriving label (roots and indexes share it); clean-up moves it aside; GC stops (index: 7 days, then only with a gap) |
| X24 | Source changed between hashing and sealing | persisted write | Hash every kind while sealing: re-seal once, then carry the parent entry or omit (0.3) |
| X25 | Partial pack under SMB/USB or a cloud client | persisted read | Complete-pair rule with exact sizes |
| X26 | Size-correct damaged envelope (lying flush, client corruption) | persisted read | Every-location reads; `bad`; full verify of small runs; Check and repair; honest messages (I20) |
| X27 | Late loser ancestor after a prune | durability | Rule (b') by ids (I18) |
| X28 | A permanently left-out item | lifecycle | No gate, named every Sync, no push loop (0.4, 0.5) |

### Risks, trade-offs and accepted limitations

- Re-framing parents means one character change re-uploads its shard.
- Packs hold dead space until the whole pack is dead; a repair re-upload leaves the damaged copy as dead space too. Reported; repack is a follow-up.
- Every run reads all ok roots' tree objects (S3 measures).
- Online-only client modes may hydrate a whole pack on a range read; the copy advises offline availability.
- Each pull rotates one local `retained` restore point.
- Retention stopped for more than 256 pushes, or a losing branch more than 256 roots deep, can turn an old root into a spurious tip; resolved by the normal choice. Accepted as rare.
- The first push is long (DIAG-1); Check and repair reads the whole folder (DIAG-3).
- A forward clock jump shortens the GC grace; the own-tip repair and other PCs' pull messages are the backstop.
- The one side being written at a crash (`sideStarted`) is re-applied at recovery, so an edit to exactly that section between the crash and the next Sync is overwritten; the `.rtb` restore's side pass has the same window. Every other item is protected by the predicate.
- Between the re-hash under the hold and a side's write, a side store written outside the save loop (plugin storage) is not blocked; same window as `.rtb` restore. An app write to a replacing inlay between its `preOid` re-check and its write is not blocked either (same class). **Amended by S7 (#2587):** the plugins' own storage is closed from the start of a pull, of the finish of an old pull and of a store write-back, until the run ends or the page restarts, so only the inlay part of this window is left.
- Additive keys left by a stopped pull are unreferenced; a later page's store2 asset sweep may delete them, and the next run fetches them again.
- A push from another PC on top of t while this PC's Theirs-on-C6 publish is pending makes the choice invalid; this PC asks once more.
- Damage to a leaf/asset envelope that no read has met is found only by a pull, verify or Check and repair.
- A carried item's newer value reaches the folder only at this PC's next Sync. The card says so.
- **Replace residual:** a joining PC that chose Replace keeps its own copy of an item the target left out. A later fast-forward from a root that carries the item replaces it. The card names kept items (consistent with the Replace choice; the alternative would delete data the folder does not hold). Advisory A-3 (first-push chain: A's first push omits a twice-changed side; B joins with Replace and later publishes its copy; A then gets a legitimate C3 whose list names only characters and chats): S7's C3/C6 dialog names the non-character parts of L (sides, inlays, assets); the residual is otherwise accepted as rare.
- A permanently unreadable asset repaired locally under the same name travels only with this PC's next change.
- **Degraded tree** (referenced set in `all` mode, 0.4): an interrupted pull is classified instead of resumed, and a spurious L or ask is possible. Nothing is overwritten silently, and the card names the owner.
- The neutral ask can appear only when a crash falls between the commit and one durable write and the user edited before the next Sync.
- Item 18's Keep mine at a missing stop can supersede a sync that was still arriving. The copy keeps "wait" next to it, and Cancel is the default.
- A replacing write that fails permanently on a damaged local store is G-s (outside sync); data is not lost.
- Advisory carried to S4a/S4b: for refs in the target's `omittedList`, record this PC's oids at decision time (step 1, into `pending`) instead of reading them under the hold at step 4; otherwise an edit made during the long additive phase is absorbed into `base.state` and is not pushed until another change (nothing is lost). This is a stage-plan obligation, not a ruling.

## 10. Product restrictions (MC-8040 weighing)

| Restriction | Scope | Authority | Protected asset / failure prevented | Least restrictive alternative |
|---|---|---|---|---|
| Password every run, never stored | every run | MC-12979, MC-698 item 1 | folder content; secret at rest | remembered key (rejected) |
| Always sealed | folder | item 3 | chats, keys, images; plain data in cloud | plain option (rejected) |
| Manual runs only | sync | MC-12979 | confirm moments; silent loss | scheduler (rejected) |
| Desktop only | platforms | MC-12979, MC-8003 | path surface; new remote surface | disabled with reason (MC-12977) |
| Whole-state choice, no merge | divergence | items 5, 9, 17 | user data; silent mixing | merge (rejected) |
| Push only as a fast-forward or after a choice | push | item 8 | other PC's newer head; silent overwrite | none needed |
| Rollback never pulls | C4 | item 16 | this PC's newer data; silent revert | publish automatically (rejected) |
| Missing table asks before publish | C2 | item 15 | the other PCs' data | push without asking (rejected) |
| Refuse a folder inside app data | pick | design | live store | warn only; kept because the protected asset is the store |
| GC grace: 7 days, 24 hours and another Sync (section 6) | deletes | item 10 + design | other PCs' data | no GC |
| **GC** stops on an incomplete or damaged view (section 6); **retention** stops only on a newer, damaged or still-arriving root | deletes | design | other PCs' data; deleting live data | sweep anyway; disk not reclaimed until the clear in table G2; the card names why and the clear |
| Left-out data never blocks cleanup | sync folder | item 19 | folder size; stuck retention | block cleanup (rejected) |
| A save during a pull's additive phase stops the pull | pull | design | this PC's new edits | hold for the whole install (blocks saves for hours); informs, least restrictive found |
| At most 8 password slots tried | unlock | design | unlock time; KDF-bomb folders | try all |
| Device-local list | sync content | item 7 | per-PC prefs and grants | sync all (rejected) |
| Workspace overlap | pick | MC-12974 | backups | warn, not restrict |
| Keep offline hint | copy | design | pull speed | advice only |

## Rewrite alternative

Question (MC-697 point 1): is there a bounded rewrite of the divergence/recovery part that removes the failure class better than this patch path? Candidates weighed:
1. **A single mutable head pointer** (one `HEAD` file swapped by compare-and-swap). The four ruled tools give no cross-client CAS; concurrent writes produce conflict copies, which is the divergence problem again with a worse failure mode. Rejected.
2. **Pull through the existing `.rtb` restore pipeline** (whole-state replace from a reconstructed archive). It removes the partial-apply path but violates item 1 (per-chat delta, apply in place) and item 4 (restore clears approvals), and re-copies the whole library on every pull. Rejected by the rulings.
3. **Shadow-profile apply with an atomic swap.** It would remove the mixed-state class, but store2 has no whole-profile swap covering assets, inlays and sides; it needs a store2 commit-API change (escalation), doubles disk for the maintainer's 39 GB, and still needs the side stores, which are separate backends. Not bounded.
4. **Multi-parent "choice roots"** (a choice root lists every tip as a parent, so `supersedes` folds into a lineage DAG). It renames rule (b) rather than removing it: retention then needs a first-parent rule to keep "newest 3 of the shared history" (item 6), and the 256 cap applies to a DAG. Same complexity, a format change to lineage semantics.

**None better.** The round-3 reviewer ("no bounded rewrite better than v5"), the advisor ("G1 and G2 close by rules, not by structure") and the round-4 reviewer ("no bounded rewrite removes more") agree. The remaining complexity is what items 1, 3, 5, 9 and 17 require: in-place per-chat apply (one commit plus a staged replacing phase) and whole-state choices with every "use <PC>'s" option (recorded choices and supersedes). The two structural causes the second reviewer named (presence-based supersedes, mixed write classes before the commit) are removed rather than patched. The v6 rules (P1, P2) are rules plus two tables, and add no rewrite path. Simpler path: none found by the round-4 reviewer; "drop the base table" stays an S3 option if DIAG shows the table does not pay.

## 12. How the 2026-12-16 narrowing fits

The narrowing of issue #410 on 2026-12-16 (unparked 2026-12-18; `Agents/mc/fm410.md` header) was: desktop first, manual runs, full self-contained `.rtb`, keep last 3, no remembered secrets, no format change; Android after #1920.

| 2026-12-16 point | Status in this design |
|---|---|
| Desktop first | stands (MC-12977: disabled with reason elsewhere) |
| Manual runs only | stands (one Sync button; no scheduler) |
| Full self-contained `.rtb` per snapshot | **replaced for the folder** by MC-12979 items 1, 2, 14 (per-chat delta, a fork-only pack layout); a single-file `.rtb` export stays and is unchanged |
| Keep last 3 | **replaced** by item 6 (newest 3 of the shared history plus unmerged tips, whoever wrote them; MC-12970 does not carry over) |
| No remembered secrets | stands (password typed every run) |
| No format change | **amended** by items 2 and 14 for the sync folder only; `.rtb`, `.bin` and sealed `.rtb` are untouched |
| Android after #1920 | stands (the SAF sink is a follow-up with MC-350 migration) |
| Biometrics out | stands |

v6 amendments to that fit: item 19 makes MC-12971 lapse for the folder; item 18 adds the Keep mine option at an unrepairable stop. The paused full-file design (Appendix A) is not abandoned as a record, but the issue is now carried by this design.

## 11. Open items

**Maintainer questions:** none. O3 is closed by item 18; item 19 closes the MC-12971 carry-over. The carry rule, the `base.state` rule, the split and the predicate are design choices inside items 1-19 (the round-3 reviewer, the advisor and the round-4 reviewer all say so).

**Orchestrator items (not product):**
- A location survey (code-searcher) is needed before S3/S4a (S1 and S2 do not depend on it): (1) the protection the `.rtb` export uses so its manifest's units are not swept during a long read; (2) the store's `req` check entry point; (3) the shared export preflight entry point; (4) the asset writer route's replace atomicity (UNCERTAIN: the files-store path is atomic via `writeFileAtomic`, `tauriFilesStore.ts:44,212`; the native route `nativeAssetSave.ts:8-17` is not traced to its finish; if non-atomic, replacing asset writes get the same durable `started` marker as sides and the predicate exempts only that one item); (5) any inlay sweep and its spare rule, starting at `src/ts/storage/store2/sweep/inlayRun.ts` (`listInlays` `:150`, `runInlaySweep` `:312`; present, spare rule not traced).
- Gate scoping suggestion from the advisor: Gate 1 of S0 covered cross-stage contracts and invariants, including tables G1 and G2; stage-local rules are obligations on each stage's own Gate 1 (they are collected under "Obligations carried to stages" below).
- The S7 session may ask the maintainer for row D13 (a real client account, synthetic data).

**Obligations carried to stages:** S3: C1 sentinel rule, optional single-buffer sealing of in-memory bodies. S4a/S4b: decision-time oids for `omittedList` refs (advisory A-1), wrapped refusal forms (A-4), landed-page rule (5.1.2), G-s row and mutant, C6 case in S4-EQ. S5: C5 fixture details, C2 crash row. S6: S6-PRESENT and G-M4. S7: left-out card wording (0.5), item 18 consequence copy, advisory A-3 copy.

**Proposed follow-ups (not filed):** export `.rtb` from any snapshot (MC-688 item 3); Android SAF sink after #1920 with a SAF cost spike and MC-350 migration; merge; repack (also reclaims repaired damaged copies); folder re-key; chunked side sections; envelope padding; macOS publish test target.

## Premises

- **REOPENED and confirmed in Gate 1:**
  - `writeAppInlay` order: new body, then the meta write (the commit point, so each inlay id reads as old or new), then the replaced body deleted (`inlayStore.ts:312-354`); `withInlayLock` (`:119-131`); `noteInlayWritten` (`:135-137,318`). App paths reuse inlay ids (`inlays.ts:151,184,242-243,632-633`).
  - Asset plan: a hash name with equal size is skipped; an equal-size literal name is copied with a CRC compare; a different size is written (`rtbAssetPlan.ts:6-9,148-159`).
  - Restore hold: `dbWriteLock` acquired at acquisition (`rtbRestoreHold.ts:76-78`); the landed hold keeps `dbWriteLock` closed for the life of the page and `release(true)` does not release it (`:23-24,88-101`); `baseOfRead` (`:130-144`); `checkAuthoritativeBase` compares `seq` with a supplied earlier read (`:152-158`); `rtbGuardedCommitter` refuses by throwing `RtbRestoreBusyError` in the build, before any unit upload (`:172-184`; wrapped in the bulk path, `:168-170`).
  - `restoreSection` pass 2 clears before writing where the store does so (`sideStores.ts:600-653`); `applySideAction` `leave` clears plugin-permissions (`:669-697`).
  - `readSideStore` returns an empty records body for an empty store and `unreadable` only for the `staging` kind (`connection-keys`, device-local) or a read error (`sideStores.ts:208-242`, `STORE_KINDS` `:93-104`).
  - The referenced set falls back to `all` when an owner cannot be assembled (`referencedSet.ts:39-47,184-196,217-221`); this refutes an unconditional "additive keys are unreferenced, so L is exact" for that mode.
  - Commit machinery: carry and force (`commit.ts:195-241`); a carry refusal before the build (`:673-676`); CAS conflict decided by `settle` (`:640-653,700`); `nextRetained` (`:300-324`).
  - The save loop's `withWriteLock` acquires `dbWriteLock` (`globalApi.svelte.ts:1073,1596-1603`). That the push's flush waits on it is INFERRED; the push flush entry point is left to the survey.
  - Tauri files store writes go through `writeFileAtomic` (`tauriFilesStore.ts:44,212`); the native asset route writes into a temp then finishes (`nativeAssetSave.ts:8-17`).
- **INHERITED (reopened in earlier rounds and confirmed):** `rust-check.yml` steps and path filters (`:7-36,80-87`); `RENAME_NOREPLACE` (`real_unix.rs:196-198`); temp-dir test precedent (`folder_fs/command_tests.rs:48`); restore re-checks and clears (`rtbRestoreInstall.ts:275-390`); copy-stage noting (`rtbRestoreCopy.ts:30-45`) and `noteAndSettleAssetWrite` (`globalApi.svelte.ts:231`); sweep spares page-written keys (`sweep/run.ts:22-40`); absent section means clear (`sideDecision.ts:30-45`); restore applies sides after the commit (`rtbRestoreFinish.ts:145-165`); `decodeFrame` too-new classes (`frame.ts:72-83`); restore re-mints unit keys (`restoreBuild.ts:17`); no tempfile crate (`Cargo.toml:84-88`); leaf-frame purity (`reuse.ts:238`); `WALK_TABLE`/`withReplacedRefs` (`rows.ts:20-21,50`); reuse keeps unchanged keys (`reuse.ts:44-56`); the hash bindings (`scriptApprovals.ts:4-11`, `v3.svelte.ts:717-725`, `toolGrants.ts:142-148`, `stdioApproval.ts:117,180`); the key schedule and Rust nonce; ring 0.17.14 at `Cargo.lock:3716-3717`; `unitDigest` not persisted; store layout and keys; asset naming; the side-section list (`entryNames.ts:34`); the MC-3074/3076 flow and platform `none` on desktop (`exportKeys.ts:1-11`); the size model (451,832 assets, 39,378.7 MiB).
- **UNCERTAIN:** sync-client behaviour (2.4); SAF bridge cost; the push read-protection mechanism (pin versus busy); the location of the store's `req` check; side hashing cost; the restore-signal premise that no ordinary save re-keys every unit (guarded by S3-RESTORESIG); whether the byte store's asset writer route replaces an existing key atomically (survey item 4); the inlay sweep's spare rule; whether any inlay sweep would delete additive inlays left by a stopped pull after a reload (cost only; the next run fetches them again).

## Gate 1 conditions closed

Round 4 ([PASS WITH CONDITIONS], doctrine token [EDITORIAL]) found no SUBSTANTIVE finding and six EDITORIAL conditions, each closable in this text without another plan round. Each is closed here and applied in the section named.

| Cond. | Finding | Closure as written in this design | Applied in |
|---|---|---|---|
| C1 | An unreadable side carried from the parent kept L true for ever (0.3 item 4 said "permanent", 0.4 did not add a carried side back), giving push churn and a false C3 ask on an unchanged PC | An unreadable side counts as permanent for 0.4 whether carried or omitted; `pending.baseState` takes the sentinel for that side id, not the carried oid; when the store opens again its real oid differs, so L becomes true and the value goes up. Test added to S3-OMITLOOP (side store whose probe throws, with a parent entry; next Sync with no edit does not push). Mutant M98 | 0.3 item 4, 0.4 push rule, S3-OMITLOOP, M98 |
| C2 | A root-only publish of S entering at push step 8 could recompute `pending.baseState` and push stale copies after a crash | A root-only publish (S, and any publish entering at 4.8) keeps the `pending.baseState` already recorded; 4.8 writes `tableDelta` only. S5-THEIRS2 gains a target whose `omitted` lists a ref this PC holds plus a crash after S is published (after adoption `base.state` equals `baseStateAfter`, next Sync does not push). Mutant M99 | G1 M5, push step 8, 5.1.2 step 8, S5-THEIRS2, M99 |
| C3 | Table G2 lacked a row for a replacing write that fails permanently after landing | Row G-s added (the reviewer's wording): outside sync, the card names the store; after a second failed recovery of the same item the mixed-state ask's Keep mine / Cancel is offered. Related advisory adopted as an S4b/S5 obligation: a page holding a landed hold runs only root-only publishes and recovery writes; a build-requiring push asks for a restart first | G2 row G-s, 5.1.2 obligation, S4b row, test table (G-s obligation row) |
| C4 | A28 and the 5.3 step 9 example named C3 for a closed join; a join (base null) reaches C5 and gives the join dialog | Both corrected: the join dialog (Replace / Publish / Cancel) with "interrupted before it changed anything"; S4-INTERRUPT(b) for a fast-forward pull correctly stays C3 | 5.3 step 9, A28, S4-INTERRUPT(b) |
| C5 | Three test/mutant pairings needed fixture detail and one pairing claim was wrong | M77 removed from S3-CARRY's expectations (equivalent there; killed by S4-OMITPULL and S4-EQ only). S6-GCKEPT keeps the delete-set root listed at GC time (unlink failure injected, or R built from the pre-retention listing). S5-KEEPMINE gives t an exclusive present ancestor t1 and asserts one tip after retention deletes t. S5-TIPS(f) keeps r0 out of the choosing PC's lineage (reviewer's M90 note) | S3-CARRY, S6-GCKEPT, S5-KEEPMINE, S5-TIPS(f), mutant table |
| C6 | The post-pull prediction ignored a synced side id absent from both `side` and `omitted`, giving a spurious L | The prediction treats such an id as omitted: this PC's own oid under the hold. Case added to S4-EQ (S4b plan) | 0.3 further rules, 0.4 post-pull rule, S4-EQ |

Round-4 advisories A-1 to A-4 are not conditions. They are carried as stage obligations (A-1: decision-time oids for `omittedList` refs, Risks and "Obligations carried to stages"; A-2: copy already in S7; A-3: Replace residual and S7 dialog copy; A-4: wrapped refusal forms in 5.3 step 5). Mutants M98 and M99 and the G-s test row are DESIGNED, NOT DEMONSTRATED, like every other pairing.

## Gate history

Rounds on the incremental design are numbered by the plan-version pairing used in the scratch records; the paused full-file design had its own round. Hash prefixes are the first 8 hex characters of SHA-256 of each scratch file (computed 2026-12-18; the files live outside the repository).

| Record | File (hash prefix) | Verdict | Findings and outcome |
|---|---|---|---|
| Paused design plan v2 | plan-v2.md (9AE5BC38) | - | desktop "back up to folder", full `.rtb` keep-last-3; see Appendix A |
| Gate 1, paused design | gate1-r1.md (145B9C7E) | [REJECT] | S1-S5 substantive plus MQ1 (leftover rule and other PCs' backups); paused before closure when the maintainer redirected #410 (MC-12979) |
| Plan v3 | plan-v3.md (B619C7FE) | - | first incremental design: per-object sealed Merkle snapshots |
| Gate 1 (incremental round 1) | gate1-v3-r1.md (CC4ECF4D) | [REJECT] | F1-F7 substantive (head selection and retention; pull hold/commit order; GC dedupe and multi-PC safety; GC incomplete views; state digest and sides; crash adoption; untested real-fs Rust) |
| Senior-advisor challenge | advisor-v3.md (99CE0626) | PROCEED WITH CHANGES | six changes; the expensive-to-reverse one was one file per object for 451,832 assets, answered by packs in v1 (item 14) |
| Plan v4 | plan-v4.md (9C035E7D) | - | packs; maintainer items 13-16 |
| Gate 1 (round 2) | gate1-v4-r2.md (CE91A3AB) | [REJECT] | N1 (presence-based supersedes), N2 (Theirs on C6 order and crash rule), N3 (writes outside store2 before the commit), N4 (damaged-but-present objects); E-A to E-E; second consecutive reject: mechanism reconsidered, maintainer chose item 17 |
| Plan v5 | plan-v5.md (1BC0E9E3) | - | mechanism changes 1 and 2; recorded choices; `bad`, Check and repair |
| Gate 1 (round 3) | gate1-v5-r3.md (ADADFFF6) | [REJECT] | R3-1 (`omitted` makes I13 false, a no-change PC pushes stale data), R3-2 (superseded root with an incomplete closure halts retention and GC), R3-3 (interrupted-pull predicate gives a false "data replaced" ask); E-1 to E-5; A-1 to A-3; third consecutive reject: advisor escalation required |
| Senior-advisor challenge | advisor-v5.md (79AB2599) | PROCEED TO v6 WITH NAMED CHANGES | the findings are two generators (digest used as history; global fail-closed gates), closable by rules P1 and P2 with tables G1 and G2; also found G2-new (a permanent `omitted` halts retention and GC), which led to item 19 |
| Plan v6 | plan-v6.md (05C90A72) | - | by-reference revision of v5 (R3-1..R3-3, G2-new, P1, P2, rule (b'), items 18-19) |
| Gate 1 (round 4) | gate1-v6-r4.md (61525496) | [PASS WITH CONDITIONS] (doctrine [EDITORIAL]) | R3-1, R3-2, R3-3, G2-new closed; no SUBSTANTIVE finding; conditions C1-C6 (closed above); advisories A-1 to A-4 |

Supporting scratch (not gate records): plan-v1.md (C2185E09), advisor.md (6E71760A) and grill.md (91BE79C1) on the paused design; fm410-I1.md (DAF7B699, an ideas digest of two community tools, described in general terms only, MC-027) and fm410-I2.md (93F694F9, the fork mechanism packet: store2 unit keys are device-minted and re-minted on restore, units are write-once, assets are content-named, `.rtb` blocks are not stable under a one-chat change, so a cross-device delta needs a content key and a stored sync base). The gate-1 round 4 check also compared plan-v6 and plan-v5 hashes with the brief's prefixes (both matched).

## Appendix A: the paused full-.rtb keep-last-3 design

**What it was.** Plan v2 (with Gate 1 round on 2026-12-18): a desktop "Back up now" that writes a full ordinary `rtb 1` file (plain or sealed, password typed per run) to a temp in a picked folder, verifies it (structure plus a sampled content check, MC-12975), publishes it under a new UTC-time name without replacing anything, then prunes this PC's own older backups beyond 3 (MC-12970). The folder path lived only in a Rust record in app local data; a ledger of this PC's backups drove retention; a user-confirmed "Delete older backups in this folder" action (MC-12972); low-space warning (MC-12973); overlap warning at pick (MC-12974); restore listing every top-level `.rtb` (MC-12976); disabled with a reason off desktop (MC-12977). Four PRs were planned (two Rust, one TS, one UI and locales). The single open question (a later workspace pick over the backup folder) was answered by MC-12978. It needed no format change, which is also why it saved no bytes: every backup repeats every asset (the maintainer's 41.6 GB library: about 166 GB for 4 copies).

**Its Gate 1 reject.** `gate1-r1.md` ([REJECT]) raised five substantive findings: S1 (the prune gate missed keys written empty after the unreadable-key confirm, contradicting MC-12971), S2 (the failed-file state of a folder run was misreported on the card), S3 (the sampled content check read cached pages, so MC-12975's wrap-around-media rationale was not established), S4 (the page could read any top-level file of the folder, a security-scope widening) and S5 (no lock or busy rule for the persisted record and ledger); plus one maintainer question (MQ1: whether the leftover rule may list another PC's current backups). The plan was paused, not revised, when the maintainer redirected #410 to incremental sync (MC-12979). Similar constraints appear in this design (a process-wide record mutex; sync records denied to the page by capability; a sink that accepts exact name patterns only); that is a design parallel, not a claim that the earlier findings were carried over.

**Rulings MC-12970..MC-12978 and what carries over to the sync folder:**

| MC | Ruling (short) | Carries over? |
|---|---|---|
| 12970 | Folder backup retention deletes only this PC's own verified backups ("Only this PC's own") | **Replaced** by MC-12979 item 6 (newest 3 of the shared history plus unmerged tips, whoever wrote them) |
| 12971 | A backup that left data out does not prune older backups ("Keep older ones") | **Does not carry over** (MC-12979 item 19: name left-out items, keep cleaning). Still applies to the paused full-file design |
| 12972 | Leftover backups get a user-confirmed delete action ("Offer a delete button") | **Adapts**: "Clean up the sync folder" lists strays, damaged roots and indexes, which are moved aside, and half files that section 6 calls due |
| 12973 | Low free space warns and lets the user continue | **Carries over** (estimate: bytes this run writes) |
| 12974 | A folder overlapping a workspace is allowed with a warning at pick | **Carries over** |
| 12975 | Verify before prune includes a sampled content check | **Adapts**: full decrypt of small runs, about 64 sampled envelopes above 256 MiB, exact-size closure check |
| 12976 | Restore lists every top-level `.rtb` in the folder | **Lapses** for the folder (it holds no `.rtb`); the `.rtb` restore entry is unchanged |
| 12977 | Where unavailable, the row shows disabled with a reason | **Carries over** (Android until #1920, Node, web) |
| 12978 | No notice when a workspace folder is picked later over the backup folder | **Carries over** |

The MC-12979 header notes that which of MC-12970..MC-12978 carry over was a design question for the next plan; the table above is that answer as accepted through Gate 1 and rulings 18 and 19.
