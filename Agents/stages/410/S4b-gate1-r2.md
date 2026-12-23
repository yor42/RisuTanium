[REJECT]

# Gate 1 round 2, PLAN-S4b r2 (#2584, #410 S4b): sync folder pull commit and replacing phase

Reviewer: opus-reviewer (fresh, independent), 2026-12-23. Read-only on the repository.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync4b` at 57fe2a5ae3a9d199d595fb2f71b5fe7778bbdc84. `git status --short` shows only
the untracked `Agents/mc/sync4b.md` and `Agents/stages/410/PLAN-S4b.md`. Plan read: `%TEMP%\sync4b\PLAN-S4b.md` (r2, 515 lines, with
"Resolved rulings"). Round 1 verdict read: `%TEMP%\sync4b\gate1-r1.md`. Rulings read: `Agents/mc/sync4b.md` (MC-15730..15735).

## Summary

r2 closes F1, F2, F4, F5 and F6 and all eight editorials on source evidence. F3a is closed: I checked the `commitDurable` formula
against `session.ts` and `flushTracker.ts`, and it holds when the committer is the session's own (see E-B). F3b is only partly
closed, and two substantive findings remain:

- G2-1 (defect; same unresolved issue as F3b): I24 and K32 flush only the files that b7/r4 write. The base advance (N21) also
  claims every additive asset and inlay that S4a's step 3 wrote before the commit. Those were written with no flush
  (tauriFilesStore.ts:253-256; inlayStore.ts:337-349). N24 also never flushes the directory entries the vector-side restore
  creates or deletes: its keys sit one folder deeper (`derived/chromemory-vectors/<seg>/<file>`), and its clear removes whole
  folders. If power is lost after N21, an additive asset can come back zero-filled or missing while `base.state` says it holds
  the target value. The next Sync then silently publishes the damaged value, and other PCs replace their good copy with it.
  MC-15734's recorded premise ("Files, inlays and ChroMemory vectors are flushed and are not affected") rests on this.
- G2-2 (verification-gap): the new seam N24 does not meet PR1/PR2. It has no shared wire vector for its request and per-key
  reply, several Rust branches have no mutant, and T28 `absent` has no mapped-wrong mutant. I24 depends on the reply decode:
  a swapped status code turns `failed` into `flushed` while every TS row on the fake stays green.

Seven EDITORIAL findings. No Maintainer question if G2-1 is fixed. If the designer chooses to accept any residue instead, the
MC-15734 text becomes wrong and has to be asked again (see G2-1).

Round count: this is the second consecutive substantive `[REJECT]`. The "Simpler path" section answers the reconsider-the-mechanism
prompt.

## Closure of round 1 findings

| R1 | r2 change | Verdict | Evidence checked |
|---|---|---|---|
| F1 side partly written becomes mixed | b7 head and b7.3: the side loop stops at the first side not `ok`-without-skips; MB53; S4b-GS two-side arm | CLOSED | Every partial-store outcome (`ok` with `skipped`, `changed`, `write-failed`) ends the loop (sideStores.ts:600-653, 276-283), so `sideStarted` is again the only possibly partial side (D:114 M11). Not-started sides stay at `preOid` and r4 writes them. N20 counts the re-applied side, and G-s offers at 2 |
| F2 hash-named repair marked done | r4: a hash-named replacing asset is always "to write"; MB54; S4-INTERRUPT(j) | CLOSED (different mechanism, valid) | pullClasses.ts:268-272: hash-named replacing means `preOid` is the name oid, and `localOidOf` never reads the bytes. D:420 finishes an item at `preOid` or `targetOid`, so an unconditional rewrite is the idempotent finish. No size lookup is needed |
| F3a `landed` after an unflushed commit | b5/r3 `commitDurable`; I23; K21b; MB55, MB56 | CLOSED | flushTracker.ts:29-40 sets `flags.commit = result.flushed !== true` on every `casCommit`/`commitOrdinary`, and `true` on an unknown outcome. session.ts:304, 361-363: `idleReason` is read live. session.ts:53-83: the re-flush is CAS at the read token, never overwrites a peer and needs no lock, so it cannot deadlock in a landed page. Precedent bootDispatch.ts:474-481. Wiring caveat: E-B |
| F3b replacing writes not flushed | N24 per replacing item, r4 done items; I24; K25b, K32, K33 | PARTLY CLOSED; see G2-1 | Replacing assets and inlays are covered. Additive files from S4a step 3 and the vector-side directory entries and deletions are not |
| F4 recovery flush deadlock | r2.0 `restart` before `pull_drop` in a landed page; b0 list; b9 recovery frame; MB60 | CLOSED | r3 `pull_uncommit` followed by r2.0 writes nothing more and never reaches `pullPrepare`/b2. b9 in recovery only marks and reloads. I found no other `dbWriteLock` wait in r3/r4: `reflushTopLevel` uses the backend CAS, and `noteAndSettle`/`withInlayLock` are the restore's own precedent under the hold (rtbRestoreCopy.ts:122) |
| F5.1 throws before b5 | b2 `try/finally`; T29; MB61, MB77 | CLOSED | `release` is idempotent (rtbRestoreHold.ts:88-92). `acquireRestoreHold` releases on its own throw (:104-110) |
| F5.2 post-commit stage read | T20b; b7.4-5; MB62, MB63 | CLOSED | Matches MC-15732 (the `io` stop is kept) and G-s counting (N20) |
| F5.3 `buildPortable` errors | T30; MB64, MB65 | CLOSED | portable.ts codes as cited |
| F5.4 `readUnit` failure | b1.2; T20; MB66 | CLOSED | - |
| F5.5 T26/T27 mutants | MB67-MB70 | CLOSED | - |
| F5.6 Rust branches lumped | MB1a-MB11d | CLOSED for N16-N22, with one remainder (N21 "bad table" has no mutant). N24 is new: G2-2 | base.rs:263-306 (`valid`, `pull_members`) |
| F5.7 S4-DEL, S4b-E2E mutants | MB71, MB72 | CLOSED | - |
| F5.8 unreachable statuses | T21, T24 carry reasons | CLOSED | rtbRestoreHold.ts:54-78 run only when `!isTauri`. sideStores.ts:669-697: `restore` never returns `omitted`/`newer`/`absent` |
| F6 dropped units not named | b1.4, b9, r4 `omittedUnits`; N16 `omittedList`; MB73, MB74 | CLOSED; the MC-15735 arm is E-A | - |
| E1 class key | relabelled G | CLOSED | - |
| E2 stop codes, N17 | T22 codes; T23 release rule; MB75 | CLOSED | - |
| E3 local manifest source | b1.3 | CLOSED | - |
| E4 DS19 provenance | frozen hex; `rust.s4a` regenerated, diff limited to that member | CLOSED | Executed: the hex `7369646553746172746564223a66616c7365` occurs 6 times in `syncVectors.json`. base.rs:444 writes `Some(false)` and :245 is `Option<bool>` |
| E5 `sideStarted: true` | N22 `base-damaged`, kept; DS21; MB10b | CLOSED | - |
| E6 S7 obligation | R3, O-S7-1 | CLOSED | - |
| E7 R5 | reworded | CLOSED | - |
| E8 packs | b8, r2 | CLOSED | base.rs:429 |

### Rebuttals from the previous round

- Advisory "`failed`/`abandoned` definite": rebutted, kept non-definite. ACCEPTED. It was a non-blocking advisory. Non-definite is
  the safe direction, and `abandoned` can leave a marker standing (commit.ts:82-83, 94-98). The cost is one restart.

## Findings

### G2-1 SUBSTANTIVE: the base advance claims files the pull wrote that were never flushed (additive items; vector-side directories)

- Classification: defect. Follow-up class: blocks-merge (silent data corruption propagated to other PCs). This is the same
  unresolved issue as round 1 F3b; the round count continues.
- Governing contract: durability and commit order, I24 ("the base advances only after every replacing asset, inlay and
  vector-side file is flushed"), K32 ("durable"), M2/0.4 (`base.state` is this PC's state when it last agreed with the folder),
  and MC-15734's recorded premise ("Files, inlays and ChroMemory vectors are flushed and are not affected", Agents/mc/sync4b.md:39).
- Evidence:
  - (a) Additive items. S4a step 3 writes every additive asset through `deps.store.openWriter(...)` plus `finish(key)`
    (syncPull.ts:820-825), and every additive inlay through `writeAppInlay` (syncPull.ts:958). The Tauri writer is opened
    `durable: isDurableKey(key)` (tauriFilesStore.ts:253-256). `isDurableKey` excludes `assets/` and `inlays/`
    (tauriDurableWrite.ts:50-54). `writeAppInlay` writes body, meta and delete with plain writes (inlayStore.ts:337-349). So
    neither kind is flushed. Plan b1.5 puts "the target's asset and inlay bucket items" (additive ones included) into
    `baseStateAfter`, and N21 records it. The plan's N24 runs only for b7/r4 replacing items and r4's done replacing items
    (b7.1-3, r4). The additive set is never flushed, and r4 never looks at additive items (M8 records only `replacing`).
  - (b) Vector-side directories. The keys are `derived/chromemory-vectors/<seg>/<file>` (vectorPersist.ts:26;
    fs_boundary_tests.rs:1764-1765). The restore clears first, deleting every readable folder's keys
    (sideStores.ts:337-366), then writes the target's folders. N24 (plan b7.3) flushes each listed file and its immediate parent
    `<seg>/` only. Not flushed:
    - the entry of a newly created `<seg>/` inside `derived/chromemory-vectors/`;
    - the creation of `derived/chromemory-vectors/` itself, on a PC that had none;
    - the deletions inside a `<seg>/` that ends up with no listed file, or the removal of that folder.
    The repository's own durable precedent flushes the parent of a directory it creates (session.ts:105-112, the comment on the
    durable write command). The same applies to an additive asset under a new `assets/<sub>/` folder: guarded keys may nest
    (asset_batch.rs:137-158).
- Failure scenario (predicted, by reasoning):
  1. PC B pulls A's snapshot, which adds literal asset `assets/x.png` (additive on B). S4a writes it with no flush. S4b commits,
     lands, writes the replacing items and flushes them, then N21 records `base.state = baseStateAfter` durably and deletes the
     stage.
  2. Power is lost within the OS write-back window. On NTFS the rename metadata can survive while the data clusters do not, so
     `x.png` reads back zero-filled; or it is missing.
  3. After reboot, B's local digest differs from `base.state`, so L is true. The next Sync is an ordinary fast-forward push of
     B's state, carrying `x.png` at the zero-filled oid. A then pulls it: `x.png` is "replacing" on A, and A's good copy is
     overwritten from B's stage.
  4. Nothing asks. This is the silent-revert class F3b named, applied to data the pull brought in.
  - The vector case behaves the same: a target `<seg>/` folder lost, or a deleted old one back, makes the side differ from
    target, and the next Sync publishes it.
  - MC-15734 told the maintainer this class does not reach files, inlays or ChroMemory vectors.
- Test masking: S4b-FLUSHORDER asserts N24 only "for every replacing asset, inlay and vector key". The fake's power-loss drop
  of "every key not flushed" would show this only if the row also asserted the additive keys and directory entries, which it
  does not.
- Smallest correction (the designer chooses; any choice that meets the closure condition closes it):
  1. Flush every key the pull wrote before the commit marker. The in-run additive keys are `prepared.items` with
     `written === true` (syncPull.ts:135-136); inlays need meta + body. Do it before N16: from that write on, the record can
     lead to N21, and r4 cannot rebuild the additive set. N24's state gate then becomes "a pull pending exists", not `landed`.
  2. N24 flushes each distinct ancestor directory of a key up to the prefix's top directory and that directory's parent, not
     only the immediate parent.
  3. For the vector side, N24 gains a directory mode: the prefix directory and every directory under it (`symlink_metadata`,
     never followed). That covers created and removed `<seg>/` entries and deletions in emptied folders.
  4. One residue, which the designer either closes or names. On r2's resume after a process kill, items the killed run wrote
     are classified `equal` (still in the page cache), so a "written this run" rule does not flush them. Close it by flushing,
     on the resume path only, every target asset/inlay key found at its target oid. Or name it as a limitation; that needs a
     maintainer ask, because MC-15734 states the opposite.
  If the designer prefers to accept any part instead of fixing it, the MC-15734 text must be corrected and the maintainer asked
  again: it records a false premise.
- Closure condition:
  - The plan states which keys and directories are flushed before N16 and before N21, by one rule (PR3).
  - A K row "power loss after N21, additive item / new vector folder" whose answer is "durable".
  - An S4b-FLUSHORDER arm with an additive asset and an additive inlay, plus a vector restore that creates one `<seg>/` and
    removes another; the fake drops unflushed keys and directory entries.
  - A mutant "additive written keys not flushed" and a mutant "directory entries above the parent not flushed", each killed.
  - A Rust row for the directory mode or ancestor flush, with Faulty `sync_dir` per level.

### G2-2 SUBSTANTIVE: the N24 seam row does not meet PR1/PR2

- Classification: verification-gap. Follow-up class: fix-in-this-PR.
- Governing contract: PR1 (PLAN-S4a.md:39-44): each seam line names the Rust row with "a Rust mutant for each state-classifying
  branch" and the shared case, "byte vectors in both directions for wire bodies". PR2 (PLAN-S4a.md:45-48): every non-ok status
  has an arm and a mapped-wrong mutant. I24, the durability invariant, rests entirely on N24's answer.
- Evidence (plan N24 row, T28, MB11a-d):
  - Shared case "DS16" is a decision state (DS4 + N16 + N18 + N19). There is no wire vector for the key-list body or the
    per-key reply (`flushed`/`absent`/`failed`).
  - S4a pinned its comparable probe reply with shared vectors: `probeAnswers` and `replies` exist in `syncVectors.json`
    (executed key scan), and the TS-side batching is exercised at tests_pull.rs:1106-1109.
  - Rust branches without a mutant:
    - body over `PROBE_BODY_CAP`;
    - more than `MAX_REQUEST_OIDS` keys;
    - a key not addressable;
    - a non-regular file (or link) answered `flushed`;
    - a `sync_file` error answered `flushed` (MB11b covers `sync_dir` only).
  - T28 `absent` has no TS mapped-wrong mutant (MB59 covers `failed` only).
  - From F5.6, N21 "bad table -> bad-request" has no mutant.
- Failure scenario: suppose the TS wrapper decodes the reply status bytes in a different order from Rust (for example `0` read as
  `flushed` where Rust means `failed`). Every TS row runs on `pullFlushKeys` in the fake, which shares the TS encoding, so all
  rows stay green. On the device a failed flush is taken as durable, and N21 advances the base: exactly the G2-1 window, now
  hidden.
- Smallest correction:
  - Add `rust.s4b.replies.flushKeys` to `syncVectors.json`: request bodies, plus replies for each per-key status and each
    `bad-request` cause, run in both suites (S4a-VEC pattern).
  - Number Rust mutants for each listed branch (MB11e-MB11i or similar), a TS mutant "T28 `absent` mapped ok", and an N21
    "bad table accepted" mutant.
- Closure condition: each N24 branch has a Rust row and a numbered mutant; the reply/request vector exists and is named in the
  N24 row; T28 lists a mutant for each non-ok status.

### E-A EDITORIAL: rulings resolved but the body still cites the open questions

- Line 1 still says `STATUS: PLAN READY, OPEN PRODUCT QUESTIONS`. Summary item 4, I24, K33, F14, F3b's disposition and the
  "Questions" section still treat Q5/Q6 as open, though "Resolved rulings" maps them to MC-15734 and MC-15735.
- Cite MC-15734 (scope cut, #2806) as S4b's accepted limitation in I24, K33 and F14, with one consistent sentence.
- Restate r4's "a failed read: per Q6" as MC-15735's behaviour: finish, and the result says the removed items cannot be listed.
  MC-15735 is a product ruling, so give it a row arm (for example S4-INTERRUPT(k2): `omittedList` unreadable at r4, base
  advances, result flagged) and a mutant ("unreadable list stops the finish").
- MC-15732 is stated consistently (Out of scope, b7.4-5, T20b): no change.

### E-B EDITORIAL: pin the `commitDurable` binding to the committer's session

The formula `session.idleReason === null || reflush.ok` is correct only if `deps.committer` is the same store2 session's
committer. The tracker wraps `session.backend` alone (session.ts:300-303, 308-310), so a committer over any other backend leaves
`idleReason` null and answers "durable" for an unflushed commit. In S4b the binding exists only in `devSyncSandbox.ts`, and the
rows use a fake.

Either state the binding rule, with an S7 obligation (O-S7-2) to bind both from one session and test it against the real
`trackFlushes`, or use the precedent form that does not depend on tracker state: `flushed !== true && session.reflush !== null`
-> `reflushTopLevel`, as in bootDispatch.ts:476-480.

### E-C EDITORIAL: no K row for a crash inside a bulk commit

`commit` takes the bulk path when `newUnits > 59` (commit.ts:1040; types.ts:83), with marker label `import`. A crash between the
marker and the final write leaves `current` = pre with an `import` marker standing. Boot does not clear it: with `current` set,
classifyBoot is row 5 (boot.ts:166-188); `markerRow` is reached only for `current === null`. r3 then sees "== pre", uncommits
and resumes, and the resumed commit meets the standing marker exactly as an interrupted `.rtb` restore does. Add K21c naming
this path. It is not a new mechanism.

### E-D EDITORIAL: batch N24 under its caps

The vector list (b7.3) and r4's done set can exceed `MAX_REQUEST_OIDS` (65,536) or `PROBE_BODY_CAP` (4 MiB, pull.rs:42). State
that the wrapper batches like the probe precedent (tests_pull.rs:1106), so a large ChroMemory store never turns into a repeating
`bad-request`.

### E-E EDITORIAL: T24/T25 and T29 disagree about throws during item writes (PR3)

- T24 maps "a throw" from `applySideAction`, and T25 maps writer/`finish`/`writeAppInlay` rejects, to a failed item: counted by
  N20, G-s offer at 2.
- T29 maps every b6-b9 and r4 throw to `internal`, which is not counted. A persistently rejecting asset write implemented by
  T29 would never reach the G-s offer, the P2 way-out (D:122-124).
- State the precedence: item-write throws follow T20b/T24/T25, and T29 covers the rest. Add an MB46 letter "side throw mapped
  to internal", or drop "a throw" from T24 if it is unreachable. restoreSection catches clear and write errors itself
  (sideStores.ts:600-653).

### E-F EDITORIAL: "a link is never followed" is narrower than stated

`symlink_metadata` checks the final component only. `resolve_addressable` checks segments lexically (chunked_io.rs:301-311) and
`sync_file` opens with `write(true)` (durable_write.rs:263-265), so a link in an intermediate folder is followed. This is
harmless, since the command only flushes, but say "the final component is never a link".

### E-G EDITORIAL: answer to the plan's open item on the N24 prefix set

The four prefixes are the right file set: `assets/` through `asset_path`/`guarded_asset_path`
(push.rs:817-822; asset_batch.rs:141-158), `inlays/m-` and `inlays/b-` (inlayKeys.ts:18-20, 76-85), and
`derived/chromemory-vectors/` (sideStoreConfig.ts:32). Nothing else the pull writes lies outside them. What is missing is the
directory coverage in G2-1, not another prefix. Close the open item with this answer.

## Maintainer questions

None if G2-1 is fixed. If the designer instead proposes to accept any part of G2-1, MC-15734's statement that files, inlays and
ChroMemory vectors are flushed becomes false, and the maintainer must be asked again before Gate 1 passes.

## Non-blocking improvements (advisory)

- An N16 wrapper throw, or `io`, can come after the record write: the IPC answer is lost while the write landed. T29 and T23 then
  `release(false)`, and saves resume with `committing` on disk. The next r3 sees "neither" and asks the neutral question, a false
  alarm. Benefit of trying N17 once before releasing, or of treating an N16 throw as non-definite: no spurious ask. Cost: one
  more branch and row.
- `foreign-folder` skips on the vector side (sideStores.ts:261-265) are "ok with skips" and therefore a failed item under
  MC-15731. A PC that holds a newer build's vector folder which the target also names will reach the Keep mine offer. That
  matches the ruling's letter; one sentence in T24 would make it explicit.

## Simpler path (advisory, MC-777)

Two rounds in a row have rejected on durability. The cause is structural: N24 enumerates what to flush by item class
(replacing assets, inlays, vector list), so every write class the enumeration misses (additive items, directory entries)
reopens the window.

A simpler rule removes the class: one flush rule over "every key and directory the pull wrote", applied at two points, before
N16 (pre-commit writes) and before N21 (post-commit writes).

- In-run it is fed from a written-keys log, or from `prepared.items.written` plus the b7 writes. r4 keeps its "done items"
  flush.
- Making pull writes durable at write time would need a durable option on `PullStore.openWriter` and on `writeAppInlay`'s
  writes. That touches modules the plan keeps read-only, and the vector side's `store.write` has no durable form, so the
  two-point N24 rule is the bounded choice.

The rest of the plan's complexity is required by DESIGN 0.1-0.4 and 5.3. No bounded rewrite reduces it.

## Evidence

Reasoning from source reads unless marked executed. Snapshot: 57fe2a5ae, worktree as above, no dirty tracked files.

| Claim | Result | Source |
|---|---|---|
| Tracker flags an unflushed commit-key write; `idleReason` live | CONFIRMED | flushTracker.ts:26-61; session.ts:296-304, 361-363 |
| Re-flush is CAS at the read token, 3 attempts, no lock | CONFIRMED | session.ts:41-117 |
| Precedent re-flushes on `flushed !== true` | CONFIRMED | bootDispatch.ts:474-481 |
| Hold on Tauri returns `held` or throws; release idempotent | CONFIRMED | rtbRestoreHold.ts:51-112 |
| Hash-named replacing `preOid` = name oid | CONFIRMED | pullClasses.ts:256-283 |
| Side restore result set and partial-store outcomes | CONFIRMED | sideStores.ts:261-283, 590-697 |
| Vector side clears and then writes nested `<seg>/` folders | CONFIRMED | sideStores.ts:329-379; vectorPersist.ts:26; fs_boundary_tests.rs:1758-1780 |
| Additive assets/inlays written in S4a without a flush | CONFIRMED | syncPull.ts:799-841, 875-904, 958; tauriFilesStore.ts:253-256; tauriDurableWrite.ts:50-54; inlayStore.ts:312-354 |
| Inlay key prefixes; body deleted after meta in the same folder | CONFIRMED | inlayKeys.ts:18-20, 76-85; inlayStore.ts:337-349 |
| `sync_file`/`sync_dir`, Windows directory handle | CONFIRMED | durable_write.rs:263-285 |
| N24 path helpers | CONFIRMED | push.rs:815-822; asset_batch.rs:137-158; chunked_io.rs:301-311 |
| `MAX_REQUEST_OIDS` 65,536, `PROBE_BODY_CAP` 4 MiB | CONFIRMED | pull.rs:42, 406-414; tests_pull.rs:1037-1046 |
| Pending record shape, `side_started: Option<bool>`, `Some(false)` from `begin_pull` | CONFIRMED | base.rs:214-306, 444 |
| Six `"sideStarted":false` records in `syncVectors.json` | CONFIRMED (executed: hex regex count = 6) | `src/ts/drive/sync/tests/syncVectors.json` |
| S4a shared reply vectors exist (`probeAnswers`, `replies`) | CONFIRMED (executed: key scan of `syncVectors.json`) | same file |
| Bulk path over 59 units; a marker with `current` set boots row 5 | CONFIRMED | commit.ts:1040; backend/types.ts:83; boot.ts:109-131, 166-188 |
| `pullRun` flushes before the session | CONFIRMED | syncPull.ts:174-195 |
| DESIGN landed-page rule, step 5-9, Untouched | CONFIRMED | DESIGN.md:373, 400-425, 493 |

Brief scenarios:

- Crash or power loss at every point between hold and base advance:
  - process kills: K20-K31 hold.
  - commit flush: K21b holds.
  - replacing writes: K25b and K32 hold.
  - additive writes and vector directory entries: NOT covered (G2-1).
  - inside a bulk commit: no row (E-C), no new mechanism.
  - browser-side sides: MC-15734 accepted limitation, stated (wording E-A).
- No stale base: N21 runs only after N18 and N24. The base state is the predicted `baseStateAfter`, never a hold-time read
  (b1.5, MB32).
- MC-350: `stop_stale` runs first on every new command. `sideStarted: true` and unparsable records stay `base-damaged` and are
  kept. The vector restore spares foreign folders (sideStores.ts:335-358). N24 writes no record.
- Deadlock in a landed page: none found after r2.0. `commitDurable` takes no lock beyond the backend's own serialisation.
- store2 commit-API change: none. `committer.commit`, `reflushTopLevel` and `Store2Session.idleReason`/`backend` are all
  existing exports (D:493 holds).
- `.bin`/`.rtb` (MC-175, MC-223): no export or restore format is touched. `label: 'import'` stamps `replaced` as a restore does.
- PR1-PR4:
  - PR1: N16-N22 met; N24 not (G2-2).
  - PR2: T28 `absent` and the T24 throw are missing (G2-2, E-E).
  - PR3: T24/T29 overlap (E-E).
  - PR4: the r2 additions are Gate 1 corrections, within the rule. G2-1 breaks a ruling's stated premise, so it is fixable
    under PR4.

Commands run: file reads and searches (Read, Grep, Glob), `git status --short` and `git rev-parse HEAD` in the worktree, and
two PowerShell scans of `syncVectors.json` (a hex count and a key listing). No tests, builds or mutants were run. Every
"predicted" outcome above is reasoning from source.

## Artifacts

- This report: `C:\Users\yor42\AppData\Local\Temp\sync4b\gate1-r2.md`.
- Scratch directory `C:\Users\yor42\AppData\Local\Temp\sync4b\g1r2scratch\` was not created; nothing else was written.
- No repository writes, no git or index operations.
