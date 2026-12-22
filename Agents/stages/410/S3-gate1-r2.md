[REJECT]

# Gate 1 r2: PLAN-S3 r2 (#410 stage S3, issue #2582: sync folder snapshot build and push)

Reviewer: opus-reviewer, fresh instance, read-only. Dispatch: sync3-gate1-r2. Date: 2026-12-22.

## Summary

The r2 plan closes all nine r1 findings in substance, and I checked each one against source, not against the disposition table. Specifically:

- The DESIGN S3 rows and mutants are restored with DESIGN's meanings.
- Verify follows DESIGN 4.9.
- The table shortcut fits the existing export walker without disturbing the `.rtb` path.
- `verifyFailed` is now durable.
- The session uses the take-out pattern.
- The newer and fast-forward stops exist.
- MC-14970 reuses the export judge and `withoutOmitted`.
- The binding writes only on NewlyBound.
- TS is the only walker.

Two SUBSTANTIVE findings remain. Both are small fixes in the plan text:

- **N1 (defect).** Push precondition 2 does not exclude this PC's own verify-failed roots from the root set. As written, the push that is meant to supersede a verify-failed root is itself refused with `not-fast-forward`. That contradicts DESIGN 4.12 and the plan's own A-b8, S3-CRASH(c) and S3-VFKEEP. For a failed first push the refusal is certain, whichever way `tips.ts` is read. A related gap: recovery can adopt a root that is already in `verifyFailed`, which breaks I16. The wording came from my own r1 closure condition for S6, which had the same flaw.
- **N2 (defect, settled-ruling breach).** The export's `root` failure kind covers a damaged, missing or non-binary manifest and a damaged commit key. The plan maps it to `io`. MC-14970 names `store-damaged` for a damaged store2 unit outside the omittable rows.

Seven EDITORIAL items follow. None blocks.

## Snapshot checked

- Worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, branch `claude/sync3`, HEAD `263c540fe` ("Merge pull request #2660").
- `git status --short`:
  - `A Agents/mc/sync3.md`
  - `A Agents/stages/410/PLAN-S3.md`
  - `A Agents/stages/410/S3-gate1-r1.md`
  - No application-code changes.
- Inputs read:
  - PLAN-S3.md r2 (whole).
  - `%TEMP%\sync3-g1\gate1-r1.md` (whole).
  - `Agents/mc/sync3.md`: MC-14970, MC-14971, MC-14972.
  - DESIGN.md lines 85-112, 140-232 and 262-330: terms, G1 table, 0.3-0.5, 1, 2, 2.3 rule (a), 2.5 and 4.
  - DESIGN.md lines 587-609: S3 required tests.
  - DESIGN.md S3 mutant rows: M7-M10, M27, M28, M30, M33, M34, M36, M41, M48, M52, M64, M66, M69, M70, M77-M81 and M98.
- Source opened with Read or targeted Grep:
  - `src/ts/storage/store2/rtb/exportClosure.ts` (whole)
  - `rtb/rows.ts` (whole)
  - `rtb/restoreBuild.ts` lines 1-200
  - `store2/format/refsOf.ts` lines 36-80 (REFS_TABLE)
  - `src/ts/drive/sync/objectIds.ts` (whole)
  - `syncKeys.ts` lines 336-508
  - `src-tauri/src/sync_folder/record.rs` lines 180-383
  - `slots.rs` lines 590-703
  - `pack.rs` lines 330-450
  - `pick.rs` (Grep for `folders`, `pick_root` and `forget`)
  - `src-tauri/src/folder_fs/held_file.rs` lines 36-70 and 240-349
  - `desktop_shell.rs` lines 637-643
  - `capabilities/desktop.json` lines 69-84
- Nothing was executed beyond reads and `git status`. This is a plan gate and no S3 code exists. Every claim below is traced from source and plan text (reasoning), unless it is marked otherwise.

## Changed critical contracts (named)

| Contract | What S3 makes persistent or ordered | Findings |
|---|---|---|
| Persisted folder format | Root body, kinds 1-8 (A5), bucket body, omittedList, inlay plaintext, portable parents, state digest 0x04 | none blocking; E-c |
| Persisted device format | `sync-base-<folderId>.json` v1 (top-level `verifyFailed`), table file `-<gen>.table` | N1 (how `verifyFailed` is read), E-a, E-b |
| Durability and commit order | `pending` → `.rtp` → `sync_dir_soft` → `.rti` → append packId → table file → record (`tableGen`, `baseState`) → root → `sync_dir` → verify → advance | verified consistent with DESIGN 4.7-4.10; E-d |
| Crash adoption | root present → re-verify → adopt with `pending.baseState`; absent → dedupe against `pending.packs` | N1 (adoption of a root already in `verifyFailed`), E-d |
| Run lock and session wipe | `OwnedRun` across IPC, take-out slot, `revoked` outside the session, reload wipe | verified; E-e |
| MC-14970 stop codes | export failure kind → push code | N2 |

## Findings

### N1. SUBSTANTIVE: precondition 2 does not exclude this PC's own verify-failed roots from the root set, so the superseding push is refused; recovery can adopt a root already in `verifyFailed`

- **Classification and follow-up:** defect; fix-in-this-PR. Closed in the plan text.
- **Governing contract:**
  - DESIGN 2.3 rule (a) (DESIGN.md:265): `Named` = the union over **ok roots** of lineage ∪ supersedes; tips = ok roots not in `Named`.
  - DESIGN 4.12 (DESIGN.md:323): verify fails → never adopted; "the next push publishes with `parent = old base` and `supersedes += {it}`".
  - I16 (DESIGN.md:514): "A verify-failed root is never adopted."
  - G1-M6 (DESIGN.md:109).
  - The plan's own A-b8, S3-CRASH(c) (M34) and S3-VFKEEP (M-s3o).
- **Observed in the plan:**
  - Precondition 2 (PLAN-S3.md:152-153): "(a) base is null and no ok, damaged or newer root exists … or (b) base is not null and the ok tips minus `verifyFailed` are exactly {base}. Otherwise `not-fast-forward`."
  - `tips.ts` (PLAN-S3.md:94): "rule (a) by ids; the push excludes this PC's `verifyFailed`". Whether that removes failed roots before `Named` is computed or subtracts them from the tips afterwards is not said. Precondition 2(b) literally says the latter.
  - Recovery (PLAN-S3.md:192-194): "root present -> … re-verifies … pass -> advance with `pending.baseState` whatever the local state". There is no exception for a pending root whose snapId is already in `verifyFailed`. Push step 8 (:188) does not say whether `pending` is cleared when verify fails.
- **Failure scenarios:**
  1. **Base not null.** Base is b0. r1 (parent b0, lineage [b0, …]) is published and fails verify, so `verifyFailed = [r1]`. r1's root authenticates, so it is an ok root. Rule (a) over the ok roots gives `Named ⊇ {b0}`, so tips = {r1}. Under 2(b), {r1} \ {r1} = ∅ ≠ {b0}, and the next push stops `not-fast-forward`. Neither S3-VFKEEP ("the new root supersedes r1") nor A-b8 can pass. Only the other reading of `tips.ts` (drop failed roots before `Named`) works, and the plan's precondition text rules that reading out.
  2. **Base null (first push).** The first push r1 to an empty folder fails verify, which the plan's own USB lying-flush case makes plausible. The next run: base is null and r1 exists as an ok root (or as a damaged one, if the root envelope itself was hit). Under 2(a) the stop is `not-fast-forward` **under either reading**. The PC can never retry its own first push. After S5 it would land in the join dialog over its own broken root, where Replace pulls r1 and fails at G-i.
  3. **Adoption of a verify-failed root (I16).** r1 fails verify in-run because a reused oid has no complete location, so nothing goes into `bad`. `pending` still names r1. Before the next run, another PC B, whose R contains that oid through r1 but has no complete location for it, uploads its own copy (dedupe 4.6 requires a complete location, so B re-uploads). The next run's recovery re-verifies r1, passes, and adopts it: base = r1 while `verifyFailed` still holds r1, because the advance clears only ids r1 supersedes. Precondition 2(b) then removes base itself from the tips, and every later push stops `not-fast-forward`. This path is rare: it needs another PC and a GC or listing race. It breaks I16 as written, and the fix is the same one line.
- **Affected scope:** the verify-failure recovery path, a core S3 durability scenario (A-b8, S3-CRASH(c), S3-VFKEEP), and the S5 classification built on `tips.ts`.
- **Provenance:** r1's S6 closure condition said "the ok tips, minus this PC's own verify-failed roots, are exactly {base}", and the plan adopted it verbatim. The defect is mine as much as the designer's. It was missed in r1.
- **Closure condition:**
  1. The plan states that this PC's `verifyFailed` snapIds are removed from the root set, ok and damaged alike, **before** `Named` and tips are computed, and before the "no root exists" test of 2(a). Equivalently: 2(a) reads "no root other than this PC's `verifyFailed` exists", and 2(b) reads "tips of (ok roots minus `verifyFailed`) == {base}".
  2. Recovery never adopts a pending root whose snapId is in `verifyFailed`. Either a verify failure clears `pending`, keeping `pending.packs` for dedupe as the root-absent case does, or step 11 skips adoption for such a root. Base never names a `verifyFailed` id.
  3. S3-VFKEEP or S3-CRASH(c) gains:
     - a base-null first-push variant, where the next run publishes with `parent = null` and `supersedes ⊇ {r1}`;
     - the "re-verify would now pass" case: still not adopted.
  4. Mutant: "precondition subtracts `verifyFailed` after tips" (or "2(a) counts own failed roots"), killed by that row.

### N2. SUBSTANTIVE: export failure kind `root` (damaged or missing manifest, damaged commit key) is mapped to `io`; MC-14970 names `store-damaged`

- **Classification and follow-up:** defect, a breach of a settled ruling (MC-14970); fix-in-this-PR, one line.
- **Governing contract:** MC-14970 (`Kind: product ruling`, `Agents/mc/sync3.md:9`): "any other damaged unit stops the push with `store-damaged`".
- **Observed:**
  - Plan line 72: "`root`/`unreadable` -> `io`".
  - In `exportClosure.ts`, kind `root` is thrown in these cases:
    - a commit key that does not parse (`:186-188`);
    - no current manifest (`:189-191`);
    - a non-manifest key (`:194-196`);
    - a manifest that is missing or not binary (`:202-204`);
    - a manifest that `readUnit` reports as `damaged` (`:206-208`).
  - Only `unreadable` (`:117-119`, `:198-200`, `:252-254`) comes from a `Store2BackendError`, which is a real I/O failure.
- **Failure scenario:** the committed manifest frame rots on disk after the page loaded it. The push walks, `readUnit` reports `damaged`, the export throws `root`, and the plan stops with `io`. The S7 copy then reports a folder or disk problem ("couldn't read or write"). Under the ruling it should say the local data is damaged. No data is written either way. What is wrong is the stop code that the ruling fixes and that S7's copy keys on.
- **Closure condition:** `root` maps to `store-damaged`. Optionally, "commit key absent / no current manifest" on a never-saved profile gets its own code or a no-op push, which the plan should state. `unreadable` stays `io`. S3-UNIT gains a damaged-manifest case asserting `store-damaged`, with nothing written.

### E-a. EDITORIAL: session-open cleanups run before the base record and the view are classified

- Session open deletes "this folder's tables other than `base.tableGen` and `pending.tableGen`" and own temps `tmp/<deviceTag>-*` (PLAN-S3.md:140-141).
- Over a v>1 or unparsable base record, `base.tableGen` is unknown. Over a folder holding a newer root, I12 says "writes and deletes nothing". MC-14972 says "stops with `base-damaged` before any write and keeps the file".
- Recommend stating:
  - the table cleanup runs only over a parsed v1 record;
  - own-temp deletion follows DESIGN 4.12's position: after the view, and not when precondition 1 fires.
- Related: S3-PRECOND asserts "record unchanged", while `seen` and `bad` are written "at session close when dirty". Say that a `newer` stop skips that write. Otherwise the row and the rule conflict.

### E-b. EDITORIAL: where the advance gets `lineage`, `manifestOid` and `supersedes`

- `push_advance` (PLAN-S3.md:189-190) lists `base = snapId`, `state`, table gen and check, and `verifyFailed` minus those the root supersedes. The base record also carries `manifestOid` and `lineage[<=256]` (:132-133).
- The plan says Rust "parses no store2 or portable frame" (:19-20). It does not say whether Rust reads these fields from the root body it re-opened at verify (`rts` JSON, not a store2 frame), or whether TS passes them in.
- Recommend: from the root re-opened at verify, in-run and at recovery alike, so the base record cannot disagree with the adopted root.

### E-c. EDITORIAL: state-digest side order and absence

`stateDigest.ts` (:90-92) gives "per synced side by id". Recommend stating explicitly:

- the ids are sorted by UTF-8 bytes;
- a side omitted as `changed` contributes no entry;
- the sentinel stands only for the permanent unreadable case.

Pin both in a vector.

### E-d. EDITORIAL: does `push_begin` on a resume carry the prior `pending.packs` forward?

- Step 6 (`push_begin`) writes a new pending, and step 11 dedupes against the old `pending.packs`.
- If `push_begin` resets `packs: []`, then:
  - a second crash loses the first attempt's packs for dedupe (wasteful, not incorrect);
  - verify treats the first attempt's envelopes as reused, so they are size-checked only and never decrypted.
- Recommend carrying them forward, so "new envelopes = every entry of the packs in `pending.packs`" (:185) covers them. S3-RESUME's fixture can then assert it.

### E-e. EDITORIAL: close the session in the push's `finally`

- The plan wipes `K_id` in the push's `finally` (:161-162), but does not say that `session_close` runs there.
- A TS throw that leaves the session Idle holds the run lock until a reload. Every later Sync answers `busy`, and pick and forget are refused.
- State `session_close` in the same `finally`. S3-KEYS ("on success and throw") can assert `running()` false afterwards.

### E-f. EDITORIAL: own-tip repair mismatch

- Repair mode (:195-197) re-seals oids from the build's source map. A trusted leaf whose local bytes rotted can be in that map. The DESIGN `bad` rules already cover the folder side.
- Say what a repair-mode hash mismatch does: count the item as gone, and drop the table entry so the next build rehashes it.

### E-g. EDITORIAL: stale text after MC-14972

- Open item 1 (:437) still says "MQ1 blocks only the `base-damaged` branch". The MQ1 block (:425-433) still lists options and recording instructions, although MC-14972 answered it.
- Reduce both to "MC-14972 (a): stop `base-damaged` before any write, keep the file; way out = S5 join".

## Disposition check (r1 findings, verified against source)

| r1 | Plan disposition | Verified? | Evidence |
|---|---|---|---|
| S1 | ADDRESSED | Yes | All 20 DESIGN S3 rows (DESIGN.md:590-609) appear with DESIGN ids and scenarios (PLAN-S3.md:262-281). These DESIGN S3 mutants are mapped by DESIGN meaning: M7, M8, M9, M10, M27, M28, M30, M33, M34, M36, M41, M48, M52, M64, M66, M69, M70, M78, M79, M81 and M98 (:310-315; DESIGN.md:696-787). M80 is deferred to S6-RET with a reason; M77 belongs to S4 per C5. The plan's own mutants are renamed M-s3*. The M81 loop is closed: the build (:63, :164) and `baseState` (:96-98) both use the name-derived oid of a hash-named asset (`oidOf` hashes `SHA-256(plain)`, `objectIds.ts:90-92`, and the name is that hex) |
| S2 | ADDRESSED | Yes | Step 8 (:184-188) matches DESIGN 4.9 (DESIGN.md:319): threshold and sample over this run's new envelopes, every index and tree object decrypted, exact-size check over the closure, reused oids included. S3-VERIFYALL has the large-closure, small-run fixture |
| S3 | ADDRESSED (i) | Yes | See "Trust hook feasibility" below |
| S4 | ADDRESSED | Yes for the lifetime | `verifyFailed` is top-level, `push_begin` never touches it, and it is cleared only by a superseding advance (:134-136, :189-190). The supersedes rule includes `verifyFailed` (:182-183). **N1 is a new defect in how it is read**, not a regression of S4 |
| S5 | ADDRESSED (b) | Yes | `Mutex<Slot>` with `Busy{token, revoked: Arc<AtomicBool>}` (:111-117). The mutex is held only to take or put back; a concurrent call gets `busy`; TS issues one call at a time. Idle revoke clears and drops the session; Busy revoke sets the mark, and the in-flight call clears and drops at its next boundary. `OwnedRun` needs `Arc<Mutex<Inner>>`: confirmed, since `RunGuard<'a>` borrows `&'a SyncState` (`record.rs:234-242`) and `Inner` is a plain `Mutex` (`record.rs:226-231`). The hook point exists (`desktop_shell.rs:637-643`, `Started` on "main") |
| S6 | ADDRESSED | Partly | The newer stop (precondition 1) and the fast-forward rule exist. N1: the fast-forward rule breaks the verify-failure path, a flaw inherited from the r1 closure condition |
| S7 | ADDRESSED | Yes, except N2 | The judge already implements "omit only when every Ref is at `OMITTABLE_ROWS`" (`exportClosure.ts:279-287`, `allO3` maintained at `:338`, `:346-349`). `withoutOmitted` is private at `restoreBuild.ts:161` and removes whole conversation entries (`:166-170`) and O3 Refs (`:172-177`). Exporting it is behaviour-neutral. D0.4 statement: the next run rebuilds the same manifest oid, because omitted tails are excluded from the table (:79), so the damaged unit is read and judged again. Confirmed by reasoning. The ruling is applied, apart from the `root` mapping (N2) |
| S8 | ADDRESSED | Yes | Bound writes nothing; NewlyBound writes `{folderId:{}}`; FolderChanged is refused before `from_raw` and the token, and the raw body is zeroized (:120-127). `rmw` with `Op::Update` is allowed in a run (`record.rs:275-278`). Note: `pick_root` keeps `folders` (`record.rs:291-299`), so picking a different folder without Forget gives `folder-changed`. That is G-b behaviour, not a defect |
| S9 | ADDRESSED | Yes | TS is the only walker. Rust gets oid lists for `need`, verify and repair (:18-20, :48-53, :146-148). R covers every ok root, as in DESIGN 4.3 |
| E1-E10 | ADDRESSED | Yes | These were checked:<br>- E3 paths: `tests/syncVectors.json` exists.<br>- E4: S3-CXTIDY is a guard with a seam, and S3-FKWIPE is a valid reproducer: `syncKeys.ts:495-506` has no try, and `fk` stays non-zero on an `aead` throw in `verifySlot` or an `initCommit` reject.<br>- E6 temp prefix: `sync-base-tmp-` + 16 hex + `.tmp` (`held_file.rs:55-69`) sits inside the deny glob `**/sync-base-*` (`desktop.json:73-76`). It cannot match `sync-base-<26 b32hex>.json` or `.table`.<br>- E10: no Rust `state_digest` |

### Trust hook feasibility (S3 option i), traced in `exportClosure.ts`

- **Where the hook fits.** Fresh children are decided at `:337-341`. Leaves and parents are split at `:352-353`, and leaves are read in batches at `:354-366`. A `trust` predicate fits between the split and `readKeys`: a trusted leaf is dropped from the batch before it is read.
- **Lists stay exact.** List uses for this parent's `al`/`il` children are registered at `:310-312`, before the fresh-child loop. So "no list use" is known when trust is asked. A tail named both at a list row and at another row meets the `conflict` check at `:343-345`, because `PATH_TYPES` gives different types. Lists are always judged, so `builder.addAssetList`/`addInlayList` (`:296-304`) and `referenced` stay exact.
- **Effect of a trusted leaf.** It skips `checkFramedUnit`, which covers both damage and `too-new`. The plan covers this in three ways:
  - `max` comes from the table's `fmt` byte (A1, S3-MAXV);
  - damage is found at seal time by hash-while-sealing, leading to the untrusted rebuild in which the judge applies MC-14970 (:172-173);
  - a deduped trusted leaf whose local copy rotted is never read. The good folder copy stays referenced. That is acceptable, and DESIGN's table design implies it.
- **Restore signal.** "table ok AND non-empty AND walked leaves > 0 AND hits == 0" (:78-79) needs at least one trust-eligible leaf. `fixed.config` is a non-list manifest leaf (`refsOf.ts:42`), so a store with a manifest always has one.

## Rebuttals from the previous round

The r1 report had no designer rebuttals, and the r2 plan rebuts no r1 finding: every row is ADDRESSED. E8 was a confirmation, which the plan ACCEPTED. The "Simpler path: PARTLY ADOPTED" row answers advisory text and needs no ruling. **No rebuttal to answer.**

## Maintainer questions

None. MC-14970, MC-14971 and MC-14972 cover the plan's questions. N2's optional "never-saved profile" code is an error-behaviour detail that follows a precedent, so it is not a maintainer choice.

## Simpler path (advisory, MC-777)

- N1 does not come from the subsystem's structure. It is a one-rule omission: own failed roots must be treated as absent. A named helper in `tips.ts`, "roots this PC must ignore", used by both 2(a) and 2(b) and by recovery, removes the class.
- The r1 suggestion to replace the full table with a key-set marker, if DIAG shows hashing is cheap, still stands as an S3 option under DESIGN "Rewrite alternative". The plan's choice to build the table per DESIGN is legitimate.
- None found beyond that.

## Non-blocking improvements

- The restore signal could ignore list leaves explicitly ("walked trust-eligible leaves"), so that a future change to what is trust-eligible cannot make it fire on an ordinary edit. Benefit: robustness. Cost: none.
- A conversation entry removed under MC-14970 leaves its healthy sibling chunks walked, hashed and entered into the table, but unreferenced by the portable tree. They may be uploaded as orphans until GC. Consider dropping them from the oid source map. Benefit: a few wasted bytes saved. Cost: one filter.

## Evidence

- Reasoning traces only, over the source lines cited above. No code was executed.
- Source state: worktree `sync3` at `263c540fe` with no application-code changes, so the plan describes unbuilt code. Every mutant and test pairing is DESIGNED, NOT DEMONSTRATED, as the plan itself says.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\sync3-g1\gate1-r2.md` (this file). No other files written, no repository writes, no git index operations.
