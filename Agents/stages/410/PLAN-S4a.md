STATUS: PLAN READY (GATE 1 PASSED r5; r10 amends it for the S4a-1 Gate 2 round 1 outcome)

# PLAN-S4a r10: sync folder pull, fetch and additive phase, desktop first (#2583, #410 stage S4a)

Designer plan r10, 2026-12-23 (r1 to r9 2026-12-22 and 2026-12-23). Base origin/main ab25a6f20 (S3 #2728 merged), checkout
RisuTanium-sync4a, branch claude/sync4a. Tier 2. Critical contracts: persisted device format (pending pull in the base
record, stage layout), durability order (pending before the first local write; stage synced before its append), persisted
read of untrusted folder data (security), asset and inlay write lifecycle against the sweeps. Gate 1 opus-reviewer.
By reference: D = DESIGN.md, S3P = PLAN-S3.md, H3 = S3_HANDOFF.md, SV = the O-2 survey packet, G1o/G1a to G4o/G4a =
S4a-gate1-r1 to -r4-opus.md and -adv.md, G5o = S4a-gate1-r5-opus.md, ADV = the senior-advisor report
Agents/stages/410/S4a-advisor-r1.md, G2-1 = S4a-gate2-1-r1.md (S4a-1 Gate 2 round 1), d2 = S4a-impl-d2.md.
DESIGN row ids and M-numbers keep DESIGN's text (D:611-639, D:686-788); plan rows `S4a-*` and mutants `MA*` are new.
Every DESIGN-row pairing is DESIGNED, NOT DEMONSTRATED.
r8 revised r7 under ADV's rules, adopted as plan rules PR1-PR4, and answered Gate 1 round 4 (G4o, G4a). Gate 1 round 5
(G5o) passed r8 as [EDITORIAL]; r9 applied its findings E1-E4 and recorded orchestrator reading 3. r10 amends the plan
for the S4a-1 Gate 2 round 1 outcome (G2-1 [REJECT], S1-S3, E1-E5) under the orchestrator's remediation decisions (a) to
(f) and MC-15348, and changes no other behaviour ("Finding dispositions"): `syncSession.ts` joins S4a-1; the record's
asset-ref bound equals `KEY_CAP`; staging reads through the planner; the probe answers `cannot hold` per key
(orchestrator reading 4); the generated `s4a` vector sections are compacted; d2's deviations 6 and 7 are stated in N10
and N8; the fake's `locate` `len` is the envelope length. Revision notes, earlier dispositions, gate history and dated
premise lists are in Appendix A, which is not specification; Appendix A.0 maps every r7 section to its r8 place, and r10
moves only the r9 dispositions (to A.2).

## Summary

1. S4a builds D 5.2 and D 5.3 steps 1-3 (D:377-397): `pullRun` (busy, flush, session) runs `pullPrepare`, which ends with
   an in-memory `PullPrepared`, a durable pending pull and a stage; nothing commits, holds, replaces or advances base (D:480).
2. Step 1 writes nothing. Every stop, its close and its row are in "Status tables" (T0-T16); step 3 writes only keys absent
   at their re-check, and moved items are staged, then appended to `pending.replacing`.
3. Every Rust or file-system behaviour TS relies on is one line of "Native seam contract" (N1-N15), pinned in Rust and by a
   shared case in `syncVectors.json` that both suites run; each fake command runs only over the decision states its line
   names and says what it does not model (PR1).
4. One PR, two commits (MC-15341, MC-15347), each with its own Gate 2 and a 1.5x trigger on the ruled figures
   (5,775 / 7,725); r8's bottom-up is about 5,675 / 5,655 (Risks "Size"). No open product question. S4a-1 measured 9,620
   added lines at its first Gate 2; MC-15348 compacts the generated vectors and the PR continues (r10).

## Plan rules (r7, adopted from ADV R1-R4)

- **PR1 Native seam contract (ADV R1).** "Native seam contract" is the only place that states a Rust or file-system
  behaviour the TS code or a TS row relies on. Each line names the command, the input state and the answer; the Rust row
  that pins it, with a Rust mutant for each state-classifying branch; the fake or wrapper behaviour that mirrors it; and the
  shared case in `syncVectors.json` both suites run (byte vectors in both directions for wire bodies, decision cases for
  classifications). A TS row whose outcome depends on a seam behaviour with no line is not evidence. Nothing is emulated in
  `syncNativeFake.ts` or the store wrappers without a line. A TS row on the fake never stands for native behaviour.
- **PR2 Status-complete checks (ADV R2).** "Status tables" lists, for every status-returning source the pull reads, each
  status with its outcome, its close, the row arm and the mutant. Every non-ok status has an arm and a mutant of the form
  "status X mapped to ok (or to another stop)"; an arm left out carries its reason. Mutants of the form "check skipped" are
  redefined as mapping mutants (MA8, MA33, MA42).
- **PR3 One statement per behaviour (ADV R3).** A behaviour is stated once: in its step (cited as `step 1.6a rule 5`), its
  seam line (`N*`), its status table (`T*`), its obligation (`B*`) or its crash point (`K*`). Summary, Expected files, rows,
  mutants, Invariants and Risks cite the id. Every premise citing a line in a file on the edit list is marked KEPT or
  CHANGED ("Premise check").
- **PR4 Freeze (ADV R4).** S4a's rule set is closed at MC-15346 (MC-15347 rules size only). A residue found after r7 is a
  named limitation with a follow-up issue unless it breaks a ruling or a DESIGN row. A ruling-only revision is gated before
  another ruling is stacked on it (orchestrator routing, not a product choice).
- Rewrite against patch (gates.md:100): ADV finds no bounded rewrite that removes the failure class (moving the decisions
  into Rust breaks the S3 split, exceeds MC-15347 and still needs a fake for TS rows). No "Rewrite alternative" section.

## Requirements and scope

In scope: the D:479 row; D 5.2.1-5.2.3; D 5.3 classes and steps 1-3 including both additions (D:396-397); the G1 markers
M8 pending pull, M12 stage and M13 `bad` (D:111,115,116); A-1 decision-time oids for `omittedList` asset, inlay and side
refs (D:847, D:907; unit refs go to S4b, B3); the 0.3 reader rule and the C6 inputs (D:162, D:172); the pull half of the
MC-12973 carry-over (D:60, G-p D:145) per MC-15340; the key-set stop per MC-15342 to MC-15346; H3 leftovers E-2, E-3 and
part of E-4 (H3:55-57); the push's `pull-pending` stop (G1o S5, placed per G2o N1).
Out (S4b, D:480): flush-before-hold, hold, re-checks, 4b, commit and carry, `landed`, replacing writes, `sideStarted`, base,
predicate, asks, landed-page rule, G-s and A-4. Out (S5, D:481): cases C1-C6, choice validity, the item 18 action, the
`choice` begin over a pull pending, and the run-start recovery and own-tip check of a pull-only run (S5 obligations). Out
(S6): retention, GC, Check and repair (D:482 "low space" there means the push/GC side only). Out (S7): copy, UI, locales,
the page's `onLowSpace` dialog. Android is out.
Reachability: no page caller until S7 (H3:12, D:471). Until S4b lands, a pending pull from S4a blocks the next pull and the
next push with `pull-pending`; the test seam then calls `pullDrop` (N5).

**S4a/S4b boundary (the S4a output S4b consumes):**
- Run frame: `pullRun(input)` = `withBusy('sync')` -> `deps.flush()` -> `withSyncSession(...)` (the push's shape,
  syncPush.ts:276-302; syncSession.ts:55-87) -> `pullPrepare(session, deps, ...)`. `pullPrepare` closes nothing. S4b runs
  its continuation inside the same session callback (K_enc for `stage_read`, the same busy entry for `acquireRestoreHold`,
  INHERITED FROM G1o E2). In S4a `pullRun` returns after `pullPrepare`; the session closes at the end of the callback, as T0
  says.
- In memory, `PullPrepared`:
  - the target root body;
  - per ref, a plan item `{key: 'asset:'|'inlay:'|'side:'|'omit:' + ref, class, targetOid, preOid?, staged}`;
  - leaf decisions: carried (target leaf oid -> local tail from `buildPortable().sources`, portable.ts:209), or staged by oid;
  - target tree node list (oids, kinds, bucket items) with plaintext re-read from the stage;
  - the decision-time `BaseRead` `{seq, at, currentKey}` (rtbRestoreHold.ts:117-121);
  - `pre` and the device label and time for messages.
- Durable: the pending pull (M8; "Persisted format") and `sync-stage/<folderId>/<snapId>/` (M12).
- S4b obligations (recorded here so they are not lost):
  - B1 flush and hold, then re-check against `pre.baseSeq`; compute `baseStateAfter` from `pre.omitted` and `pre.sides`
    (A-1, C6); build the commit from the stage; write `committing`, then `landed`; replacing writes from the stage
    (`stage_read`); write base; run the predicate. S4b owns `committing` and `landed`; S4a writes them as `false`.
  - B2 run the full `decodeFrame` on every staged leaf above the read cap before it is committed (A-S4a-6): its length and
    payload CRC are not read in S4a (T8).
  - B3 the unit half of A-1: for unit refs in the target's `omittedList`, S4b takes this PC's values from the local tree
    under the hold. They equal the decision-time values because every store2 commit moves `seq` (commit.ts:22,679) and S4b
    stops on any `seq` change since `pre.baseSeq` (`checkAuthoritativeBase`, rtbRestoreHold.ts:150-158). S4b adds a typed
    member if it needs one (format unfrozen until S7).
  - B4 (G1o E8) a resume after a page reload rebuilds `PullPrepared` by classifying again; the `!committing` "resume
    silently" of D 5.3 step 9 never reuses a pre-reload classification, so a swept additive key becomes additive again.
  - B5 carried leaves are checked against their oid when S4b reads their local bytes for the commit; a mismatch stops
    before the commit, the push's seal-time rule (syncPush.ts:43-46,72-75) applied to the pull.
  - B6 withdrawn (r4; MC-15343 stops a case-aliased target in step 1.6a).
  - B7 (MC-15346) a folder that appears at a target key after the step 1.6a probe (another writer between step 1 and
    step 3) fails that key's step-3 write after `pull_begin`: T15 (stop `io` naming the key, pending kept). S4b's resume
    classifies again (B4), so the probe answers `folder` and the pull stops `damaged`/`key` naming the key; the way out is
    item 18. A key whose ancestor is an unlisted file is not this case: it is residue (2) under Risks "Key-set residues".
  - B8 a resume that classifies again (B4) may append a ref already in `replacing`; N4's identical-entry rule makes that a
    no-op.
- S5 obligations:
  - E4 (G1o): a Keep mine `push_begin` with `choice` over a `!committing` pull pending (D 5.2.3 item 18, D 0.7) replaces
    the S4a refusal (N2) for that case: it drops the pull pending in the same durable write, hands its inherited packs on
    and deletes its stage. S5 lets that `choice` push past the TS push's pending-state gate in the same change.
  - A pull pending that exceeds the record cap (step 2 "Record size") has no G2 clear; S5 decides its ask.
  - W7 (ADV): D 4.12 runs crash recovery "at the start of every run, before classification" and D 4.13 the own-tip closure
    check on "every run, pull-only runs included" (D:322-327). Both belong to the one Sync run, which runs recovery in its
    fresh view and then classifies the case (D 4 step 3, D:309); case classification is S5's row (D:481). `pullRun` is not
    that run and runs neither: over a present push pending it refuses `order` (T1). S5 runs both before it calls
    `pullRun`; S4b supplies the pull arm of recovery (D 5.3 step 9). Orchestrator reading 2, accepted: Resolved rulings.
- S6 obligation (ADV C1): S4a keeps `pending_packs` and `run_recover`'s classification push-only (N3). A pull pending's
  inherited packs stay in the record (`pending.packs`, N1). GC must keep them (D:442): S6 reads them from the record or
  widens the filter for its own reads; any other consumer that runs under a pull pending widens it itself.
- S7 obligations: the low-space estimate omits S4b's later replacing writes (G1a advisory; MC-15340 fixes the formula, so
  only the copy may mention it); the MC-15342 to MC-15346 copy (how many of the named keys to show; how reasons `store`,
  `fold` and `folder`, a key of origin `local`, and a `folder` entry with no local partner are explained); the inlay memory
  note (G1a F6).

## Approach and stages (mechanism per step)

Split as in S3 (S3P:50-55): TS walks, classifies and decides; Rust reads sealed objects, keeps the record and owns the stage.
Rust parses no store2, inlay or side bytes. What TS relies on from Rust is listed in "Native seam contract"; what every
status-returning source maps to is listed in "Status tables".

**Step 0, run frame.** `pullRun` as above: busy stops the unit, asset and inlay sweeps in this page (scout-install sec. 5,
INHERITED). Flushing before the decision read keeps saves made before the pull from tripping S4b's seq re-check.

**Step 1, pre-checks; no writes** (D:393). No step 1 stop writes to the store or the stage or writes a pending; each closes
as T0 says.
1. Record and view (G1o advisory, adopted): `base_read` and `readView` (syncView.ts:243), as the push's `look()` does
   (syncPush.ts:363-375). The record refusals run here, after `readView`'s own closure reads (syncView.ts:243-256) and
   before the target walk (step 1.3), any listing or ask, through
   `pullBeginRefusal(read, view)` (baseRecord.ts, S4a-1; `view` is `{newer, rootIds}`): the TS classifier of N1, which
   `pull_begin` repeats as the authoritative check (ADV C3: one classifier per decision, both driven by the same decision
   cases). Then `targetRootOf(view, snapId)` (syncPull.ts) finds the target, the ok root named by `snapId`; Rust does not
   repeat this lookup (N1). The target's `max` was already judged by `classifyRoot` (snapshotRoot.ts:251-265). Statuses:
   T1.
2. `checkReqTokens(target.manifest.req)` (refsFingerprint.ts:76-92; statuses T2). The portable manifest drops `req`
   (portable.ts:25).
3. Target walk (new `pullTree.ts`): the S3 Walker shape (syncView.ts:154-203), keeping per node the kind, the children and
   the bucket items `{key, oid, size}` (parseBucketBody, buckets.ts:126); the S3 walker drops them (syncView.ts:118-121). It
   reads the `omittedList`. A parent frame is judged by `decodeFrame`; unlike the S3 walker, a `too-new` parent is not
   `damaged` (syncView.ts:127-131; G1o E9), so I12 holds for parents as for leaves. Replies are matched by request position
   and by oid together (S3-gate2-b2 A). Statuses: T3.
4. Decision-time `BaseRead`: `baseOfRead(committer.readCommit())` (rtbRestoreHold.ts:130-145), taken before the local build
   (MA3). Statuses: T4 (a fresh profile with no manifest is the S5 join path).
5. Local build `buildLocal`: the push's `buildAll` (syncPush.ts:489-573) exported, with the push's table rule (the base
   table when a base exists and its table reads `ok`, else none; syncPush.ts:404-412) and the push's `RebuildSignal` loop
   (one rebuild with the tail untrusted, `unstable` the second time; syncPush.ts:414-437). It gives `pre.state`,
   `pre.manifestOid`, the reverse map `sources` (portable.ts:209,231) restricted to the current manifest (D:378), the local
   sides, and the full `deps.assets.listSized()` listing (syncPush.ts:82) that step 1.6 reads. The per-item oid rule of
   `buildAll` (hash-named: name oid; literal: `hashAssets`; inlay: `readInlayPlain` + `inlayOid`) is factored into one
   helper `localOidOf` that step 1.6 also uses, so the class pass and `pre.omitted` give the oid the build would give.
   Statuses: T5.
6. Classification (`pullClasses.ts`, D:387-390), in this order:
   - **6a Key-set check (MC-15342 to MC-15346), before any class.** One function, `keySetViolations` in
     `pullClasses.ts`, answers one question: can this PC's file system hold the target's asset keys beside the keys it
     already holds. Inputs: the target set T, every bucket asset key and every `omittedList` asset ref (distinct strings);
     the local set L, every key of the full listing of step 1.5 (the files store lists files only, at any depth, N12);
     every target inlay id; and the set of target keys the native folder probe answers `folder` (rule 5). No platform
     input beyond the store rule's own and the probe's answers, which come from this PC's volume (MA52). Every violation is
     collected, never first-only:
     1. Store rule, per key of T (MC-15342): `probeKeyViolation(key, platform)` (syncNative.ts, S4a-1) answers null. It
        holds when the key starts with `assets/`, passes the store's create rule for this platform,
        `tauriAddressableViolation(key, platform) ?? tauriCreatableViolation(key)` (tauriFilesStore.ts:124-129, bound
        through `deps.keyViolation`), and is at most `KEY_CAP` (4,096) UTF-8 bytes, the bound of every key a sync_folder
        command takes (push.rs:59, :919-941), so a key this PC's sync commands cannot carry is named, not answered
        `internal` (G3o E2, G3a E1; orchestrator reading 1, Resolved rulings). On these inputs the create rule equals the writer route's own
        check (`creatableRefusal`, tauriByteTransport.ts:223-226, run at `finish`, :934-941). It applies to `omittedList`
        asset refs too (G2a E4): MC-15342 names an asset key "the target snapshot holds", and the omitted list is part of
        the snapshot. An honest pusher omits only keys of its own store listing (syncPush.ts:529, 1066, 1071), which passed
        the same create rule, so this adds no honest stop on the same platform (MA65). Reason `store`.
     2. Inlay meta key, per target inlay id (MC-15342): `inlayMetaKey(id) !== null` (inlayKeys.ts:76-79) and that key
        passes the same create rule. Reason `store`. Inlay keys take no part in rules 3-5: an encoded id holds only `a-z`,
        `0-9`, `-` and `%` with two UPPERCASE hex digits, so two ids never share a key even ignoring case (inlayKeys.ts:9-13,
        inlayKeys.test.ts:74-79), and they live under `inlays/`, never under `assets/`.
     3. Same folded key, within T (MC-15343, MC-15345): `fold(k) = k.normalize('NFC').toLowerCase()` on the whole key.
        Every fold group of T holding two or more distinct keys puts all of them in `keys`, reason `fold`.
     4. File versus folder, under the same fold (MC-15344): a folded name n is used as a file when a key of T or L folds to
        n, and as a folder when the fold of a key of T or L starts with `n + '/'`. A name used both ways is a collision.
        Every file-folder pair in which at least one key is in T is named, both keys, reason `folder`. Pairs of two local
        keys are not this pull's (the rulings name target keys). Target-local keys that fold equal without a folder
        conflict (target `assets/Pic.png`, local `assets/pic.png`) are not stopped: on a case-insensitive volume the step-3
        re-check finds the key present and moves it (route (a)); on a case-sensitive one they are two files.
     5. Unlisted folder at a target key (MC-15346), found by the native probe N11 before `pull_begin`. The probe set P is
        every key of T that passes rule 1 and is not in L (exact string; a key in L is a file the store listed), sent in
        batches within N11's caps. A key of P the probe answers `folder` is an entry, origin `target`, reason `folder`
        (rule 4's reason; a key both rules name gets it once). A key of P the probe answers `cannot hold` (the host
        refuses the key's path as too long, N11) is an entry, origin `target`, reason `store`: a key this PC cannot store
        (MC-15342; orchestrator reading 4, Resolved rulings; r10). `absent` and `file` add nothing: a `file` outside L is a case
        or normalization variant this volume folds (step 3's route (a)) or a name the listing hides. The probe answers the
        volume's own lookup: a case- or normalization-insensitive volume folds the name itself, a case-sensitive one does
        not (designer reading of MC-15346, Open items). Cost: one metadata call per key of P; |P| <= |T|; a fast-forward
        pull probes only the target keys this PC lacks, a join every target asset key (time: Risks "Probe cost").
     Order: rule 1 runs first and gives P; the probe runs; then one pure pass computes rules 1-5 with the probe's `folder`
     and `cannot hold` sets as inputs, so `keySetViolations` stays pure and one stop names every violation. A failed probe call is a step-1
     stop (T11).
     Mechanism: one pass builds a map from folded name to its keys, each with origin `target` or `local` and its use (file,
     or the folder of a deeper key); a name used both ways, or a file name with two distinct target keys, yields its
     entries; the probe's `folder` keys are added as rule-5 entries. Folding never creates or removes `/` (node probe over
     every code point, Appendix A.4 r5), so a key and its fold have the same segments. Cost: linear in the total segment
     count of T and L, plus the probe.
     Output: stop `damaged`, detail `key`, carrying `keys: [{origin: 'target'|'local', kind: 'asset'|'inlay', ref,
     reasons}]`, one entry per (origin, kind, ref) with every reason that applies, sorted by origin, kind, then ref (all of
     them; S7 decides how many to show), and `count` (the number of entries), plus the device fields. Close: T0.
     - Why this fold: the whole key, because Windows and case-insensitive macOS fold every path segment, so
       `assets/Sub/x.png` and `assets/sub/x.png` are one file (MA54); NFC first (MC-15345), as `workspacePathKey` does
       (src/ts/process/utility/workspace/paths.ts:88-91), so an NFC/NFD pair, one name on APFS, stops like a case pair
       (MA58); `toLowerCase`, the locale-independent full mapping, not `toLocaleLowerCase`, whose Turkish `I` rule would
       tie the check to the host locale.
     - Why a probe (MC-15346): a folder under `assets/` that holds no listed key is not in L: it is left empty when its
       files are removed, or holds only writer temps the listing skips (N12). So rules 1-4 cannot see it, and without the
       probe its key's write would fail at step 3 after `pull_begin` (N12, `finish` onto a folder). Residues: Risks
       "Key-set residues".
   - **6b Hash-name binding (G1o S3, G1a F2).** For every target asset key that matches `HASH_NAMED` (buckets.ts:42),
     `targetOid` must equal `assetOidFromName(kId, key)` (buckets.ts:65-77); otherwise T10. An honest root always satisfies
     it: the S3 build carries a hash-named key at its name oid only (syncPush.ts:510-515) and leaves a mismatching one out
     `unreadable` (D 0.3 step 2, D:157). With Rust's oid check on the bytes, this binds the bytes to the name (MA38).
   - **Assets.** Presence comes from the full `listSized()` listing, not the referenced-filtered one (syncPush.ts:505-507).
     An unreferenced present key is never additive (MA4). Local oid by `localOidOf`.
     - Hash-named: equal size means equal; another size means replacing, `preOid` = the name oid (equal to the target oid
       after 6b, so the S4b write is a silent repair).
     - Literal: local oid against the target oid. Equal means equal; another oid means replacing. A key whose local value
       cannot be read is T12.
     - The store2 `assetKeyOf` rule is not used: it works on the basename (assetKey.ts:21-28 -> assetRefKey.ts:66-69 ->
       `isHashStemKey`, assetList.ts:25-27), so `assets/sub/<hex>.png` is hash-named there and literal under `HASH_NAMED`.
       MA5.
   - **Inlays.** Absent means `store.has(inlayMetaKey(id))` is false AND the id is not listed in the legacy LocalForage
     inlay store (`legacyInlayStore.keys()`, read once, inlayStore.ts:32; the same read maintenance.ts:155 makes).
     - A legacy-only id is replacing with `preOid: null`, never additive (MA30): the boot copy-in skips an id the app store
       holds (inlayCopy.ts:149-151).
     - `hasAppInlay` is not used: it swallows errors. A present inlay is compared by the oid of `inlayPlainOf`
       (inlayPlain.ts:47,60). An unreadable one, and a failed legacy listing: T12.
   - **Sides.** Only `SYNCED_SIDE_IDS` (syncSides.ts:19). Target side oid against the local `buildSide` oid: a difference
     is replacing. Ids outside the synced list are ignored and counted (D:411, D:430). A synced id in neither `side` nor
     `omitted` is treated as omitted (D:162).
   - **Omitted refs.** Never classified or fetched (D:181). Their decision-time local values go to `pre.omitted` (A-1),
     taken from the full local listings, not the referenced-filtered build (G1a F4): the pusher's omitted ref may be
     referenced on this PC only after the pull brings the chats that use it.
     - asset refs: `localOidOf` over the full `listSized()` (name oid, or `hashAssets` for a literal key); absent, or a
       literal key that cannot be hashed or is too large: `null` (the post-pull build would leave it out of the state too,
       syncPush.ts:521-529);
     - inlay refs: over the unfiltered `deps.inlays.ids()` with `readInlayPlain` + `inlayOid` (syncPush.ts:541-549); not
       listed or unreadable: `null`;
     - side refs: from `pre.sides`;
     - unit refs: not recorded in S4a (O-5, B3).
   - **Pre-step-2 net.** Every target ref has exactly one class, and no ref lacks an outcome; otherwise `internal` (MA22).
     Class maps and outcomes are keyed by ref, never by oid (MA41).
7. Locate (new Rust `locate`, N7). It runs over every oid to fetch or stage: tree, non-carried leaves, additive and
   replacing assets and inlays, and replacing sides. Allowed kinds by position: a manifest or a parent's child 1 or 2 (the
   S3 walker accepts a leaf at a parent position, syncView.ts:127-129), asset 3, inlay 4, side 5, bucket 6, omitted list 7
   (S3P:409); a bucket item's size must equal `plainLen` (MA7). Statuses: T6.
8. Leaves (too-new before any write, I12):
   - `plainLen <= READ_OBJECT_CAP` (view.rs:42): `read_objects` (now coalesced per pack, below), then `decodeFrame`
     (frame.ts:53) on each. Statuses: T7.
   - `plainLen > READ_OBJECT_CAP`: no store2 unit cap exists (SV item 1), so such a leaf is legitimate. New Rust
     `leaf_head(oid)` (N8) answers the first `FRAME_HEADER_BYTES` (16) of the plaintext once the whole oid matched. TS runs
     `frameHeaderStatus(head)`, a new pure export of frame.ts that `decodeFrame` itself calls (frame.ts:54-83 moved,
     behaviour unchanged). Statuses: T8; length and payload CRC are B2's.
   - Plaintexts are dropped after the check; memory stays bounded by `READ_REPLY_CAP` (view.rs:44) and one chunk.
9. **Low-space check (MC-15340), last pre-check, still no writes.**
   - Estimate: `additiveBytes` = target size of every additive asset + `plainLen` of every additive inlay; `stageBytes` =
     for every distinct oid step 3 stages (tree objects, non-carried leaves, replacing envelopes, and additive objects above
     the read cap), `STAGE_HEADER_BYTES` (32) + envelope `len` from `locate`. `estimate = additiveBytes + stageBytes`
     (MC-12973 carry-over, D:60). An item moved in step 3 swaps its additive bytes for its envelope plus 32 bytes, the same
     order of size; the estimate is not re-asked.
   - Free space: new Rust command `sync_folder_pull_free` (N10) answers `{appData, stage}`: the file system under
     `app_data_dir` (asset and inlay writes, tauriFilesStore.ts:64) and under `app_local_data_dir` (the stage,
     desktop.json:81-84). `app_data_free_bytes` is not reused: its non-unix branch always errors (free_space.rs:34-37).
   - Decision: `free` = the smaller of the known values; `await deps.onLowSpace(estimate, free)` when `free < estimate`. The
     callback is REQUIRED in `PullDeps` (unlike the push's optional one, syncPush.ts:97). Both values unknown gives no ask
     (O-6, precedent: the push asks only when `free !== null`, syncPush.ts:1007-1008, and `readAppDataFreeBytes` callers
     treat `null` as "cannot check and go on", appFreeSpace.ts:3-7, storeImport.ts:493). Statuses and answers: T13.

**Step 2, pending pull** (D:394): Rust `pull_begin(body)` (N1) is one immediate durable record write, the `BaseLog::commit`
pattern (push.rs:1004-1010). Its refusals, its pack hand-on and the stage cleanup before the write are N1 and N9; the body
is N14.
- Record size (G1o E1): the reader caps ("Persisted format") stay; the writer's bound is `BASE_READ_CAP` (8 MiB,
  base.rs:44), enforced by `BaseStore::write` with `io` (base.rs:424-431). A pull pending that does not fit stops `io` at
  `pull_begin` with nothing written (T14). At `pull_add_replacing` the append is refused (N4), the item stays out of
  `replacing` (K9, the safe direction: B's own value, never replaced), and the pull stops `io` (T15). Realistic sizes:
  about 220 bytes per replacing entry (an `assets/<64 hex>.<ext>` ref plus two oid texts), so about 38k replacing entries;
  unit refs do not enter the record (O-5). No new stop code (S5 decides any ask).

**Step 3, additive phase, no hold** (D:395-397). Statuses: T15.
1. **Stage** (new Rust `stage_objects`, N8): target tree objects, non-carried leaves, replacing envelopes, and additive
   assets and inlays above `READ_OBJECT_CAP`.
   - Every location is tried, `bad` last; failures are added to `bad`.
   - Each object is a streamed verified copy: range reads through the planner ("Reads coalesced per pack"), per-chunk open, `OidHasher` over the plaintext (ids.rs:91), sealed
     bytes appended to a temp, `sync_file`, then publish, then `sync_dir` (FileOps, durable_write.rs:124-140).
   - Publish never relies on rename-over-existing (Windows replace semantics UNCERTAIN, SV item 7): an existing final file of
     the same oid is removed first, then the temp is renamed with `rename_with_retry` (durable_write.rs:316). A crash between
     the two leaves no final file, which counts as not staged.
   - Plaintext never lands (D:287). A stop leaves pending and the stage as they are (D:383 Cancel rule).
2. **Assets** (in key order).
   - `noteAndSettleAssetWrite(key)` (globalApi.svelte.ts:213-216), then the absence re-check `has(key)` (D:397, M95 half).
     A rejected `has` (`checkAddressable` or `appFsExists`, tauriFilesStore.ts:324-335) stops as a write failure does
     (T15); no writer is open yet.
   - Write route: `store.openWriter(dirOf(key) + '/incoming-<uuid>')` and `finish(key)` (G1o S2, G1a F1): the writer opens
     in the key's own folder, because `finish` takes only a key in that folder (contract.ts:86-90; natively N12).
     `finish` never replaces an existing value (contract.ts:86-92; precedent globalApi.svelte.ts:579-588, flat keys only).
     MA12, MA37. Plaintext from `read_objects` when `plainLen <= READ_OBJECT_CAP`; otherwise from the stage with
     `stage_read`, chunk 0, 1, ... until `plainLen` bytes (from `locate`) are held, each streamed to the writer; `finish`
     runs only after the last chunk opens. Every failure after `openWriter` and before `finish` resolves (a `stage_read`
     status, a native error, a rejected `write`) calls the writer's `abort()` before the stop (contract.ts:94-95; natively
     the temp is removed, N12), as `saveAsset` does (globalApi.svelte.ts:591-593). Statuses: T15.
   - **Moved asset (G1o S1, G1a F3c; D:397 "moved to replacing as above").** Two routes:
     (a) the re-check finds the key present: classify it again by the step 1.6 rule (G2o E1): a hash-named key by size
     (equal size: skip; another size: moved, `preOid` = the name oid), a literal key by `localOidOf` (equal: skip;
     differing: moved, `preOid` = that oid, `null` when it cannot be read, T12) (MA62);
     (b) literal keys only: after `finish`, `hashAssets(key)` differs from `targetOid` (another writer won between `has` and
     `finish`; `finish` kept its value): moved, `preOid` = the hashed oid (MA13).
     A moved asset is staged (`stage_objects` for its oid, unless already staged) and only after the stage reply is it
     appended with `pull_add_replacing {ref, kind: 'asset', preOid, targetOid}` (N4) in one durable write before
     `pullPrepare` returns (MA36, MA61).
3. **Inlays.** Under `withInlayLock(id)` (inlayStore.ts:118), re-check `has(meta)` and the legacy listing of step 1.6.
   A rejected `has(meta)` stops as an inlay write failure does (T15).
   - Absent: plaintext from `read_objects` (at or below the cap) or from `stage_read` pieces (above it, read as in step 3.2;
     a failure writes nothing for the id, T15).
     - At or below the cap: `decodeInlayPlain` (inlayPlain.ts:65-96). Above it: new `decodeInlayHead(prefix)` in
       inlayPlain.ts checks `metaLen`, the canonical meta bytes and `v == 1` exactly as `decodeInlayPlain` does for the head
       (which then calls it); the body is the remaining pieces. `meta.id` must equal the id (MA6). Statuses: T9.
     - Value conversion (the rtbRestoreCopy.ts:519-527 precedent): `data = new Blob(bodyPieces, {type: repr === 'blob' ?
       mime : ''})`, `value = {...meta.fields, data}`, `textRepr = repr === 'blob' ? undefined : repr`, then
       `writeAppInlay(store, id, value, {textRepr})` (inlayStore.ts:312, M51). `writeAppInlay` never writes the legacy store.
     - Memory: the read is chunked, but the `Blob` holds the whole body in page memory, as the push's `readInlayPlain` does
       (G1a F6). Only the asset route is streamed end to end.
   - Present (D:396): under the lock, read `preOid` by `inlayPlainOf`; equal to `targetOid`: skip, not appended, as an
     equal asset is skipped (G2a E2, MA63); unreadable: T12. The lock is released before staging, so a large envelope never
     holds it; then stage the envelope (`sync_all`) and, after the stage reply, `pull_add_replacing {ref, kind: 'inlay',
     preOid, targetOid}` (N4) in one durable write before return (M92, MA61). A value the app writes after the lock is
     released is S4b's re-check (S4-INLAYRECHECK); `preOid` is the decision-time value.
4. **Done.** Return `PullPrepared`. The session is not closed here; `pullRun`'s close follows T0.

**Reads coalesced per pack** (D:247, S4-RANGE, M65). `read_objects_within` (view.rs:500-560), `leaf_head` and
`stage_objects` share one planner (`plan_ranges`, with `read_order` and `tried_order`). Deferral under `READ_REPLY_CAP`
is decided first (`read_objects` only), in request order, exactly as today;
then, for the admitted oids: the first non-bad location per oid; grouped by pack, sorted by offset; gaps of up to 1 MiB merged
into ranges of at most 16 MiB; an object above 16 MiB read alone. A range-level `PastEof` or `NotFound`, or an oid whose
envelope fails inside a range, falls back to the S3 per-oid every-location loop for those oids; no oid is marked `bad` by a
range failure alone (G1o advisory). Wire format and reply order do not change, so S3 read tests stay green.
- Staging (r10, G2-1 S3): `stage_objects` reads each planned range once and stages each member envelope out of the range
  bytes, chunk by chunk as step 3.1 says (the salt, then each sealed chunk opened under the oid-bound key, its plaintext
  fed to the oid hasher, the sealed bytes appended to the temp), then publishes it. A member that fails inside the range,
  and every member of a range whose read fails, takes the per-oid every-location loop (`stage_object` per location, `bad`
  last), where a failing location is added to `bad` as today; the range failure alone adds nothing. An object above 16
  MiB is staged alone by the streaming per-chunk read. Memory stays one range plus one chunk (Invariants).
- `leaf_head` reads only objects above `READ_OBJECT_CAP` (64 MiB), each above 16 MiB and so read alone by the planner; it
  shares the ordering and location choice and streams one chunk at a time (N8; G2-1 S3 code note). No behaviour change.

**Rust commands** (`sync_folder_` prefix, lib.rs:1164-1192, desktop-gated, token-bound): `locate` (N7), `leaf_head`,
`stage_objects` and `stage_read` (N8), `pull_free` (N10), `pull_probe_keys` (N11), `pull_begin` (N1), `pull_add_replacing`
(N4), `pull_drop` (N5). S3 commands changed:
- `SessionCode::PullPending` (wire `pull-pending`) added to session.rs:44-67;
- `preconditions` refuses a pull pending right after `stop_newer`, before precondition 2 (N2), so `push_begin` answers
  `pull-pending` over every pull pending whose record and view are not newer;
- `run_recover` deletes orphan stage dirs (N9) and answers `none` over a pull pending (N3); `RecoverReply` gains
  `stagesRemoved`. Its classification filter and `pending_packs` stay push-only (ADV C1; push.rs:1607, session.rs:251-262
  KEPT): no S4a path reads a pull pending's packs through them (the push stops before its build, T16, and `push_begin`
  refuses, N2), and the record keeps the packs (N1). So every push run, and every pull that reaches `pull_begin`, reclaims
  an orphan stage, as D:115 "the next run" requires; a pull stopped in step 1 reclaims nothing (K1; G2o E4);
- `base_read` and `parsePending` (baseRecord.ts:79-100) carry the pull members (N14).

**TS push changed (S4a-1; G1o S5, G2o N1, G2a F1).** `PushStopCode` and `STOP_CODES` gain `pull-pending`
(syncPush.ts:49-56), so `stopOf` no longer maps it to `internal` (syncPush.ts:307-310). The order of `pushInSession`
(syncPush.ts:362-401) becomes, as D 4.12 gives it ("before classification", D:322-326): record and view, `base-damaged`,
precondition 1 (`newer`), `recoverPending` with its reread, then a pending-state gate, `pending.kind === 'pull'`
(`PendingSummary.kind`, baseRecord.ts:23-24) stops `pull-pending`; only then precondition 2 (`publishCheck`), precondition 4
and the build (MA39b).
- Why not later: a pull pending is written while its target T is a tip other than this PC's base (on a join, while any
  root exists), and stays so unless T's root later leaves the folder or stops being an ok tip (DS6). So `publishCheck`
  (tips.ts:63-70) answers `not-fast-forward` in every pull-pending state but that one, and a check after it would be dead
  there (G2o N1); in DS6 the gate, before or after, stops it.
- Why after recovery: the run's stage cleanup (N9) still happens, and over a pull pending recovery answers `none` (N3), so
  `recoverPending` returns with no verify and no reread (syncPush.ts:254-256; T16).
- `push_begin`'s refusal (N2) stays the authoritative check; it precedes Rust's precondition 2, so it answers in every state
  the gate sees.

**Outcomes.** `prepared`, `declined` (MC-15340 Cancel), or a stop. Stop codes (`^[a-z-]+$`): `newer`, `missing`, `damaged`
(detail `unreadable` | `invalid` | `key`), `pull-pending`, `needs-choice`, `base-damaged`, `store-damaged`, `moved`,
`unstable`, `order`, `busy`, `session-gone`, `io`, `internal`. A native code outside this set maps to `internal`, as the
push's `stopOf` maps one (syncPush.ts:307-310). `missing` and `damaged` carry `{device: root.device.label, createdAt, count}`
for D:380-381 (M42); `damaged`/`key` also carries `keys`. No text promises a repair (M68, I20); copy is S7's.

### Native seam contract (PR1)

Shared cases live in `src/ts/drive/sync/tests/syncVectors.json` under new `rust.s4a` and `ts.s4a` sections, with the S2/S3
rule: each producer regenerates its section in an ordinary run and compares it with the committed file, which is written
only under `SYNC_VECTORS_WRITE=1` (tests_vectors.rs:1-6, syncVectors.test.ts:2-8); a change to the file runs the Rust check
(rust-check.yml:18). Rust produces what Rust builds (records, replies, file-system outcomes, decision answers); TS produces
what TS builds (request bodies, key-rule answers). S4a-VEC runs every case in both suites (commit 1).
`rust.s4a.decisions`: one case per decision state DS1-DS13 ("Decision states", below): the `base_read` reply bytes Rust's
`run_base_read` gives over the record the real `BaseFile` writer wrote (MC-329), the roots of the session's view (snapId,
state, an ok root's plaintext), the view's `newer`, the stage dirs present, and Rust's answers to N1-N5 over that state with
the record and the stage dirs each command leaves. Each state is produced by its own commands over a folder they could have
met ("Reachable device state"). The record is compared as the `base_read` summary without `startedAt` and `table`: Rust's
`startedAt` is the command's `now` (push.rs:1721) and the fake's is fixed at 1 (syncNativeFake.ts:416; `FakePending` has
none, :59-67), and the fake's `table` comes from its own `tables` map (:391-404), so a fake loaded from a case answers
`missing` for a base Rust reads with a real table (push.rs:1652-1658). No decision answer depends on either field.
Layout (MC-15348, r10): the two `s4a` sections hold the same cases with no repeated bytes, under about 1,000 JSON lines
together as the file prints them. `rust.s4a.decisions` holds a `records` table (each distinct `base_read` reply once, as
hex, keyed by a short id; no separate summary is stored, since the summary is the JSON inside those bytes and the TS
consumer reads it with `parsePending`), a `roots` table (each distinct root once, keyed by snapId) and the cases DS1-DS13,
each naming its record id, root ids, view `newer` and stage dirs. An answer is its code alone when the record and the
stage dirs the command leaves equal the state's (every refusal, N1-N5); otherwise it also names the record id and stage
dirs it leaves, plus its own members (`pullBegin`'s `packs`; `recover`'s `action`, `snapId`, `packs`, `stagesRemoved`).
`ts.s4a.keyCases` lists each key once with one admitted flag per platform. Both consumers resolve every id and fail on
an unresolved or an unreferenced one; the TS consumer asserts that the case names are exactly DS1-DS13 and runs each
over the commands "Decision states" names; the Rust consumer checks every key case. The line count is the session's
Gate 2 re-check (Risks "Size").
Session codes: every command can also answer `busy` and `session-gone` (session.rs:44-67). Failure injection: a TS row may
make one fake command answer a code that command's line lists (`failAt(command, code)`, new in S4a-1 beside `crashAt`,
syncNativeFake.ts:170); injection models no state, so it needs no line of its own, and a code no line lists is never
injected.

| id | seam behaviour (command, input state -> answer) | Rust pin (row; mutants) | fake or wrapper mirror | shared case |
|---|---|---|---|---|
| N1 | `pull_begin(body)` (body N14), in this order: `stop_newer` (push.rs:1256-1272: a newer record `newer`, an unparsable one `base-damaged` with the file kept, an unreadable one `io`, then a newer view `newer`, which also sets `stop_writes`, push.rs:1100-1105); a pull pending: `pull-pending`; a push pending with `choice`: `needs-choice`; a push pending whose root is in the view (any state, `run_recover`'s presence test, push.rs:1615) and not verify-failed: `order`; then the stage cleanup (N9) and one durable write, in which a push pending whose root is absent or verify-failed hands its `packs` on (reply: their count; uniform with `run_recover`, push.rs:1611-1615; `begin_push` precedent base.rs:223-227); no record or no pending: 0 packs. A refusal writes and deletes nothing. Rust does not look the body's `snapId` up in the view: the page sends only a target `targetRootOf` found (step 1.1) | S4a-PENDING, S4a-PACKS, S4a-STAGECLEAN; MA2, MA23, MA43, MA49, MA76, MA77, MA78, MA95 | `pullBeginRefusal(read, view)` (baseRecord.ts) applies the same order to a `base_read` reply and `{newer, rootIds}`; a `base_read` that throws (`newer`, `io`) stops its caller first (T1). The fake `pullBegin` (new) answers its record's own `newer` and `base-damaged` first, as its `baseRead` does (syncNativeFake.ts:381-389), calls `pullBeginRefusal` over its record and view state, then N9 over its stage-dir set, then the write with the same hand-on. A decision case's `newer` is Rust's; TS's root classifier may add newer roots Rust does not judge (`max`, snapshotRoot.ts:249-261, against Rust's `rts` only, push.rs:1209-1215), which only stop step 1.1 earlier | decisions: `pullBegin(T)` over DS2-DS5 and DS7-DS13 |
| N2 | `push_begin` over a pull pending. `preconditions` (push.rs:1279-1314, which `run_begin` calls before the push machine, push.rs:1131) gains the refusal right after `stop_newer` and before its `choice` return. By input: a newer, unparsable or unreadable record, or a newer view: that stop, as today; otherwise, with or without `choice` and whatever the roots: `pull-pending`, nothing written. At ab25a6f20 the answer depends on the roots: without `choice`, precondition 2 answers `not-fast-forward` while T is a tip other than the base (every state the TS gate sees), and the begin clobbers the pull pending (base.rs:223-239) when the roots pass it (with a base, its single ok tip is the base: T removed or its root damaged; with no base, no root at all); with `choice`, only `stop_newer` runs (push.rs:1280-1283) and the begin always clobbers it. `begin_push` is unchanged: production reaches it only through `run_begin` (push.rs:1016-1024, :1136) | S4a-CLOBBER; MA1a, MA1b, MA1c | the fake `pushBegin` (syncNativeFake.ts:458-472) checks the phase, the record (`newer`, `base-damaged`, :248-256) and the view's `newer`, then begins over any pending; S4a-1 adds the refusal after those checks and nothing else. It does not model precondition 2 or 4 (`not-fast-forward`, `needs-choice`): the TS push decides both before it calls `pushBegin` (syncPush.ts:396-402), and Rust's answers there are S3's (tests_push.rs:1727-1731) | decisions: `pushBegin` without and with `choice` over DS4-DS6, DS11, DS12 |
| N3 | `run_recover` (push.rs:1574-1626), by input: `stop_newer` first (push.rs:1582: a newer, unparsable or unreadable record, or a newer view: that stop, nothing deleted); a push phase other than idle, advanced or failed: `order` (S3); otherwise `cleanup_tables`, `cleanup_own_temps`, the stage cleanup (N9), then: no record, no pending, or a pull pending: action `none`, `snapId` null, packs 0, the push machine idle, no verify read, record bytes equal (the filter `kind == "push"`, push.rs:1607, KEPT); a push pending: `verify-failed`, `absent` or `present` as today | S4a-RECOVERPULL, S4a-STAGECLEAN; MA72 | the fake `recover` (syncNativeFake.ts:430-455) checks the record (`newer`, `base-damaged`) and classifies any pending as a push today; S4a-1 adds, in Rust's order, the view's `newer` check after the record's, the `kind === 'push'` filter and N9 over its stage-dir set. It answers `tablesRemoved` and `tempsRemoved` 0 (no TS code reads them; their only TS mention is the reply type, syncNative.ts:182-183) and does not model the phase `order` (every decision state starts idle; the push calls `recover` once per run, syncPush.ts:377). No TS row reaches its `newer` arm: the TS push stops on a newer view before it calls `recover` (syncPush.ts:374-377) | decisions: `recover` over DS1-DS13 (`action`, `snapId`, `packs`, `stagesRemoved`, the stage dirs left) |
| N4 | `pull_add_replacing(entry)`: `stop_newer` first (as in N1; nothing written); then over a pull pending: appended in one durable write; an identical entry for a (kind, ref) already in `replacing`: ok, nothing written; a different one: `internal`, nothing written; past the 8 MiB writer bound, or an entry the record's shape rules refuse ("Persisted format": an empty ref, a ref over its kind's bound, an oid that is not a token): `io`, nothing written (r10; the shape refusal is unreachable from a page that applies step 1.6a rule 1 to asset keys and the inlay key rule to inlay ids); no pull pending (no record included): `order` | S4a-PENDING, S4a-RECORD; MA31, MA66, MA101 | the fake `pullAddReplacing` (new): the record and view checks of the fake `pushBegin`, then the identical, different and no-pending rules; it does not model the writer bound or the shape refusal (a row injects `io`) | decisions: `addReplacing` (a new, an identical, then a different entry) over DS1-DS13 |
| N5 | `pull_drop`: `stop_newer` first (as in N1); then `!committing`: pending cleared in one durable write, then the stage deleted; `committing`: `order`, nothing written or deleted; no pull pending: `order` | S4a-STAGECLEAN; MA79, MA101 | the fake `pullDrop` (new): the same checks, then it clears the pending and its stage dir. It does not model `committing`: no S4a command writes `committing: true`, so that arm is Rust's (S4a-STAGECLEAN over a record from the `BaseFile` writer) and no TS row reaches it | decisions: `pullDrop` over DS1-DS13 |
| N6 | session close over a dirty record: with `discard` nothing is written; without, the record is written once | tests_session.rs:463-478 and :480-498 (existing, KEPT: both arms, dirty through `seen`) | the fake's `closes: {discard}[]` log (syncNativeFake.ts:137, :332-334); TS rows assert the request (ADV C2) | none: the page's side is the request, Rust's side its effect |
| N7 | `locate(oids)`: per oid good `{kind, plainLen, len}` from the index entry (envelope.rs:294-301), bad-only (every location in `bad`), or missing; it opens no envelope. Request size: N15 | S4a-LOCATE; MA20, MA80 | wrapper decoder; the fake `locate` (new) answers from its objects (missing when absent; ok with `len` the envelope length, 16 + `plainLen` + 16 per chunk of the fake's `stageChunk`, at least one chunk: Rust's `obj_len` with `stageChunk` as the envelope chunk size, r10, G2-1 E3) and its `bad` set (bad-only), and ignores its `damaged` set, as Rust opens nothing: a damaged object is located good and fails at its read (T7, T8) | `rust.s4a.replies.locate` (with the writer's `chunkSize`; TS asserts the fake's `len` equals Rust's for every ok entry at that chunk size) |
| N8 | read replies. `read_objects` coalesced (wire and order unchanged, view.rs:500-560). `leaf_head` per oid: the first 16 plaintext bytes only after the whole oid matched, every location tried with `bad` last and each failing one added to `bad`; none opens: `damaged`; none left (the pack gone after `locate`): `missing`. `stage_objects` per oid: staged (the folder envelope verbatim), `missing` or `damaged`; it reads through the planner ("Reads coalesced per pack", Staging); it reads no record, so it stages under any `snapId` with or without a pull pending naming it, and a stage no pull pending names is an orphan N9 removes at the next `pull_begin` or `run_recover` (d2 deviation 7, r10). `stage_read(snapId, oid, chunk)`: that chunk's plaintext, authenticated; `missing` when the stage file is absent or its header is not `RTSS` v1; `damaged` when the chunk fails to open or the file ends inside it; another read failure: command `io`; it records nothing in `bad` (a stage file is no folder location). Request size: N15 | S4-RANGE (staging arms r10), S4a-HEAD, S4a-STAGE, S4a-STAGEORDER, S4a-REPUBLISH; MA9, MA10, MA19, MA20, MA27, MA29, MA103 | wrapper decoders (a status byte outside the listed ones, or an ok `stage_read` chunk that is empty or runs past `plainLen`: `internal`, MA21). The fake `leafHead`, `stageObjects` and `stageRead` (new) answer from its objects (`missing` when absent, `damaged` for an oid in its `damaged` set, as its `readObjects` does, syncNativeFake.ts:357-368) and from a stage map its `stageObjects` fills (`stageRead`: `missing` when the entry is absent, `damaged` from a chunk a row marks); they record no `bad` (Rust's half, S4a-HEAD) | `rust.s4a.replies.leafHead`, `.stageObjects`, `.stageRead` (ok; `missing` for a removed stage file; `damaged` for a flipped byte in chunk 1) |
| N9 | stage cleanup: deletes the `sync-stage/<folderId>/*` dirs no pull pending of the record names, the record as it is before the command's own write. It runs only after the command's refusals pass, so only over a missing or parsed v1 record: in `pull_begin` after N1's refusals and before its write; in `run_recover` after `stop_newer` and `cleanup_own_temps`. A refusal deletes nothing: over an unparsable record (kept, MC-14972) every stage stays, whether or not that record names it. `stagesRemoved` (the recover reply) counts the dirs removed. A stage root that cannot be listed, or a dir that fails to delete, is not counted and the command goes on, as `cleanup_tables` and `cleanup_own_temps` go on (base.rs:537-578: a failed `read_dir` counts 0, a failed remove is not counted); the dir is tried again at the next run. A dir the new pending then names holds only verified copies, and step 3.1 restages every oid it needs over an existing final file. Traced at S4a-1 Gate 2 round 1 (G2-1 "Contracts checked"): the implementation matches this statement; its arm is left out: a failed delete changes only a count and leaves disk space | S4a-STAGECLEAN; MA15, MA40, MA95 | the fake keeps a stage-dir set and applies the same order in its `pullBegin` and `recover` | `rust.s4a.decisions` (DS4, DS12, DS13: stage dirs left, `stagesRemoved`) |
| N10 | `pull_free`: `{appData, stage}`, each the free bytes of the file system holding that directory (`free_bytes_of`, sink_desktop.rs:112-125, made `pub(crate)`), read at the directory's nearest existing ancestor while it does not exist yet (the stage root is made by the first `stage_objects`; d2 deviation 6, r10, pull.rs `free_under`), clamped to 2^53-1 (free_space.rs:7); a failed read, or no existing ancestor, `null` | S4a-FREE (Rust half diagnostic; the ancestor arm a guard) | the wrapper turns anything not a safe non-negative integer into `null` (MA21), as `readAppDataFreeBytes` (appFreeSpace.ts:8-17); fake configurable | `rust.s4a.replies.free` |
| N11 | `pull_probe_keys(body)`: body per key a `u32le` byte length, then the key's UTF-8 bytes; at most `MAX_REQUEST_OIDS` keys (65,536, view.rs:46) and `PROBE_BODY_CAP` (new, 4 MiB); a key over `KEY_CAP` (push.rs:59, made `pub(crate)`), not UTF-8, or refused by `asset_path` (push.rs:816-821, made `pub(crate)`: `addressable_violation`, then `guarded_asset_path`, asset_batch.rs:108-160): `bad-request` for the whole request. Per key one `fs::symlink_metadata`, never following the final link: a directory 2, any other entry 1, `NotFound` or `NotADirectory` 0, `InvalidFilename` 3 `cannot hold` (r10, orchestrator reading 4: ENAMETOOLONG on unix, a key within `KEY_CAP` whose joined path exceeds the host's path limit, PATH_MAX 4,096 on Linux and 1,024 on macOS; on Windows the codes std maps to `InvalidFilename`, INFERRED, not run), another error `io` for the request. Reply one byte per key in request order; no record, folder or path reaches the page. Runs on a blocking worker under the session lease, as `sync_folder_hash_assets` (push.rs:1802-1820) | S4a-PROBE; MA68, MA69, MA81, MA104 | `pullProbeKeys` (syncNative.ts): batching within both caps, decodes 3 as `cannot-hold`, refuses a reply of another length or holding a byte above 3 (`internal`, MA21); the fake answers from its folder model (N12), and `cannot-hold` for a key in its `unholdable` set (a row's stand-in for the host's limit; the fake models no path length) | `ts.s4a.bodies.probe` (decoded by Rust's parser), `rust.s4a.replies.probe` (a real temp dir, answers 0-2), `rust.s4a.limits.probeAnswers` (the four byte values, host-independent) |
| N12 | store folder behaviour: a written key or an opened writer creates every folder above it (chunk 0 `create_dir_all`, chunked_io.rs:128-140); `finish(finalKey)` refuses a final key outside the writer's folder (chunked_io.rs:113-127) and fails onto a folder (`is_file`, then rename, chunked_io.rs:164-189; EISDIR on Linux, INHERITED FROM G2o); `abort()` removes the writer's temp and keeps every folder chunk 0 made (`abort_chunk_with`, chunked_io.rs:200-211); `remove_key` never removes a folder recursively and nothing prunes one (app_fs.rs:39-50); a writer temp `risu-write-<16 hex>.tmp` sits in its key's folder and the listing hides it (chunked_io.rs:1-12, :40-42; tauriFilesStore.ts:171); the listing holds files at any depth and a link only while it resolves (tauriFilesStore.ts:152-176); `has` is false for a folder (:324-335) | S4a-PROBE (real temp dir, real `write_chunk_key`, `abort_chunk_key` and `remove_key`) | the TS store wrapper ("Store wrapper", Required tests) | `rust.s4a.folderCases`: op sequences (write, remove, abandoned writer, aborted writer, `finish` outside the folder, `finish` onto a folder) with the outcomes and probe answers Rust gives on a real temp dir; the wrapper replays them |
| N13 | key acceptance: every key `probeKeyViolation(key, platform)` admits (step 1.6a rule 1), the probe's guard admits (`asset_path` with `windows` for that platform, and `KEY_CAP`). By source there is no other difference: `addressable_violation` mirrors `tauriAddressableViolation` (asset_batch.rs:103-131, keyRules.ts:219-240), and `guarded_asset_path` refuses only a key outside `assets/`, a segment made only of dots and spaces, and a path leaving `assets/` (asset_batch.rs:141-160), each of which rule 1 refuses first (keyRules.ts:87-145); and the record holds every such key as an asset ref (the asset-ref bound equals `KEY_CAP`, "Persisted format", r10, G2-1 S2) | S4a-PROBE refusal arms, S4a-RECORD (4,096/4,097-byte asset refs); MA31b, MA31c, MA69 | rule 1 itself | `ts.s4a.keyCases`: TS writes rule 1's answer for `posix` and `windows` over the keys of assetKeyParity.json plus S4a's: `assets/` then 16 segments of 240 `a` and a last segment of 233 (4,096 bytes, admitted) or of 234 (4,097 bytes, refused), joined by `/`; a temp-like non-last segment; an NFD key. Rust asserts that every key TS admits, its guard admits (MA82 for the cap) |
| N14 | wire bodies and record members: the `pull_begin` body, the `pull_add_replacing` entry and the oid lists of `locate`, `leaf_head` and `stage_objects` and the `stage_read` request come from pure TS encoders the wrappers call; `base_read` carries the pull members (`target`, `pre`, `replacing`, `committing`, `landed`, `sideStarted`), read by `parsePending` (baseRecord.ts:79-100) | S4a-RECORD; MA31a-d | wrapper encoders and `parsePending` | `ts.s4a.bodies` (decoded by the commands' own Rust parsers), `rust.s4a.replies.baseRead` (a pull pending's summary); MA86 |
| N15 | request size: `locate`, `leaf_head` and `stage_objects` parse their oid lists with `parse_oids` (view.rs:587-590), so more than `MAX_REQUEST_OIDS` (65,536, view.rs:46) is `bad-request` for the whole request, as for `read_objects`. The wrappers of the three split a list into requests of at most `PULL_OID_BATCH` (512, syncNative.ts, S4a-1) oids and join the replies in request order, each batch checked by position and oid. The pull's own `readObjects` calls batch at the same constant and re-queue `deferred` oids first, as the S3 walker does (syncView.ts:170-199), because that wrapper does not split (syncNative.ts:406) | S4a-LOCATE, S4a-HEAD, S4a-STAGE (a request over the cap: `bad-request`, nothing staged) | none: the fake answers any length, and the splitting is TS code (S4a-REPLY; MA100, MA102) | `rust.s4a.limits` (`MAX_REQUEST_OIDS`, `KEY_CAP`, `PROBE_BODY_CAP`; r10: `assetRefCap`, `refCap`, `probeAnswers`): TS asserts `PULL_OID_BATCH <= maxRequestOids`, that the copies `probeKeyViolation` and `pullProbeKeys` use equal Rust's, and that `KEY_CAP <= assetRefCap` |

#### Decision states (`rust.s4a.decisions`, S4a-VEC)

A is this PC, R its base root, B the other PC, T B's root (on R, or alone for a join; B's push is made as "Reachable device
state" says), S A's own push. Each answer is Rust's
after S4a; after a refusal the record bytes and the stage dirs are unchanged. `-` marks a command not run over that state,
for the reason under the table. The fake, loaded with the case's record, roots, view `newer` and stage dirs, must give the
same answer, record (without `startedAt` and `table`, as the preamble says) and stage dirs (S4a-VEC).

| DS | state and its producer | `pullBegin(T)` | `pushBegin` without / with `choice` | `recover` | `addReplacing` new, identical, different | `pullDrop` |
|---|---|---|---|---|---|---|
| DS1 | no record, empty folder | - (a) | - (b) | `none` | `order` | `order` |
| DS2 | no record; the folder holds B's T only (join) | ok, 0 packs | - (b) | `none` | `order` | `order` |
| DS3 | A's push of R advanced (base R, no pending); B pushed T on R | ok, 0 packs | - (b) | `none` | `order` | `order` |
| DS4 | `pull_begin(T)` over DS3; stage dir T made | `pull-pending` | `pull-pending` / `pull-pending` | `none`; stage T kept | ok; ok, nothing written; `internal` | ok: pending cleared, then stage T deleted |
| DS5 | `pull_begin(T)` over DS2 (a join pull pending) | `pull-pending` | `pull-pending` / `pull-pending` | `none` | as DS4 | ok: pending cleared; no stage dir |
| DS6 | DS4, then T's root file removed from the folder (R is the single tip and the base) | - (a) | `pull-pending` / `pull-pending` (ab25a6f20: both begin and clobber it) | `none` | as DS4 | as DS4 |
| DS7 | base R; A's push of S begun and a pack flushed while the folder held R only, stopped before `publish_root`; then B pushed T on R | ok, the push's packs handed on | - (b) | `absent` S, its packs | `order` | `order` |
| DS8 | as DS7, then A's `publish_root` of S (it re-checks no tip, push.rs:375-399), stopped before `push_verify` | `order` | - (b) | `present` S | `order` | `order` |
| DS9 | DS8, then a later run's `recover` (`present`) and a failed `push_verify` of S (`fail_verify`) | ok, the push's packs handed on | - (b) | `verify-failed` S | `order` | `order` |
| DS10 | A's `push_begin` of S with `choice` over DS3's folder, stopped after the begin | `needs-choice` | - (b) | `absent` S, 0 packs | `order` | `order` |
| DS11 | DS4 plus a root sealed by the real envelope with a later root version (tests_view.rs:237-247) | `newer` | `newer` / `newer` | `newer`, nothing deleted | `newer` | `newer` |
| DS12 | DS4, then the record's last byte cut (unparsable, kept by MC-14972; stage T stays) | `base-damaged`, stage T kept | `base-damaged` / `base-damaged` | `base-damaged`, nothing deleted | `base-damaged` | `base-damaged` |
| DS13 | DS4, then `pull_drop` stopped between its record write and the stage delete (K11): stage T is orphan | ok, 0 packs; stage T deleted before the write (N9) | - (b) | `none`, `stagesRemoved` 1 | `order` | `order` |

(a) `pullBegin` runs only with a `snapId` that is an ok root of the view: the page sends no other (`targetRootOf`, step
1.1), and DS1 and DS6 hold no such root. (b) `pushBegin` runs only over the states whose answer N2 or `stop_newer` decides
(DS4-DS6, DS11, DS12). Over the others Rust answers by precondition 2 or 4 (`not-fast-forward`, `needs-choice`) or begins;
the fake models neither (N2), the TS push decides both before it calls `pushBegin` (syncPush.ts:396-402), and Rust's
answers there are S3's rows (tests_push.rs:1727-1731).

### Status tables (PR2)

**T0, the close rule.** A stop closes with `discard` when its code is `newer` (any source; the push's rule,
syncPush.ts:280-292), when it is the key-set stop (`damaged`/`key`; MC-15342 reading, Open items) and on `declined`; then
the record keeps its bytes (N6). Every other stop closes ordinarily, so `bad` and `seen` persist at the close
(session.rs:316-333; K0b). A TS row asserts the fake's last `closes` entry ("Close assertions", Required tests).

Outcome "go on" means the step continues. Unless the row says otherwise, nothing is written by a step-1 stop, and a step-3
stop keeps the pending pull and the stage and replaces nothing. "Left out" arms carry their reason.

| T | source (step) | status | outcome | close | row arm | mutant |
|---|---|---|---|---|---|---|
| T1 | `pullBeginRefusal` (1.1; N1) | view `newer`, or `base_read` fails `newer` | `newer` | discard | S4a-VEC, S4a-EARLY | MA83a |
| | | `base_read` damaged | `base-damaged` | ordinary | S4a-VEC, S4a-EARLY | MA83b |
| | | a pull pending | `pull-pending` | ordinary | S4a-VEC, S4a-EARLY, S4a-LOWSPACE | MA83c |
| | | a push pending with `choice` | `needs-choice` | ordinary | S4a-VEC, S4a-EARLY | MA83d |
| | | a push pending whose root is in the view (any state), not verify-failed | `order` | ordinary | S4a-VEC, S4a-EARLY | MA83e |
| | | `base_read` fails `io`, `busy`, `session-gone` | that code | ordinary | left out: the native code passes through the stop map unchanged, as in the push (syncPush.ts:307-310) | - |
| | | no record; no pending; a push pending whose root is absent or verify-failed | go on | - | S4a-VEC; P1 | - |
| | | step 1.1 itself skipped or run after the walk or listing | - | - | S4a-EARLY | MA84 |
| | `targetRootOf` (1.1, after `pullBeginRefusal`; TS only, N1) | `snapId` is not an ok root of the view | `order` | ordinary | S4a-EARLY | MA85 |
| T2 | `checkReqTokens` (1.2) | `newer` | `newer` | discard | S4-TOONEW (`req` arm) | MA8, MA60 |
| | | `damaged` (not a list, a non-string token) | `damaged`/`invalid` | ordinary | S4a-REQ | MA46 |
| T3 | tree walk (1.3) | missing | `missing` | ordinary | S4-MISS | M13 |
| | | damaged at every location | `damaged`/`unreadable` | ordinary | S4-DAMAGED | (stop shape) |
| | | authentic, ok frame, body does not parse | `damaged`/`invalid` | ordinary | S4a-FRAME (d) | MA92 |
| | | parent frame `too-new` (frame.ts:72-83) | `newer` | discard | S4-TOONEW | MA47 |
| | | parent frame `damaged` (frame.ts:55-91) | `damaged`/`invalid` | ordinary | S4a-FRAME (c) | MA75 |
| | | reply position or oid disagrees | `internal` | ordinary | S4a-REPLY/-NET | MA21 |
| T4 | `baseOfRead` (1.4) | `too-new` | `newer` | discard | S4a-BASEREAD | MA45a, MA45d |
| | | `commit-key-unusable` | `store-damaged` | ordinary | S4a-BASEREAD | MA45b |
| | | `no-current-manifest` | `store-damaged` (the local build stops there too, portable.ts:41-56) | ordinary | S4a-BASEREAD | MA45c |
| T5 | `buildLocal` (1.5) | `PortableError` `newer`, or the base table `newer` | `newer` | discard | S4a-BUILDSTOP | MA87, MA88 |
| | | `PortableError` `store-damaged` | `store-damaged` | ordinary | S4a-BUILDSTOP | MA87 |
| | | second `RebuildSignal` | `unstable` | ordinary | S4a-BUILDSTOP | MA87 |
| | | `PortableError` `moved`, `io` (a failed listing included) | that code | ordinary | left out: the same `PortableError` path as `store-damaged` (`portableCodeOf`, portable.test.ts:344-353) | - |
| T6 | `locate` (1.7; N7) | missing | `missing` | ordinary | S4-MISS | M13 |
| | | bad-only | `damaged`/`unreadable`, no read | ordinary | S4-DAMAGED (bad-only arm) | MA93 |
| | | a kind its position does not allow, or a bucket size other than `plainLen` | `damaged`/`invalid` | ordinary | S4a-SIZEKIND | MA7 |
| T7 | leaf <= cap: `read_objects`, `decodeFrame` (1.8) | read missing / damaged | `missing` / `damaged`/`unreadable` | ordinary | S4-MISS, S4-DAMAGED | M13 |
| | | frame `too-new` | `newer` | discard | S4-TOONEW | MA42, MA14 |
| | | frame `damaged` | `damaged`/`invalid` | ordinary | S4a-FRAME (a) | MA73 |
| T8 | leaf > cap: `leaf_head`, `frameHeaderStatus` (1.8; N8) | `leaf_head` missing (the pack gone after `locate`) / damaged at every location | `missing` / `damaged`/`unreadable`, each with the device | ordinary | S4a-HEAD (Rust: both, the location in `bad`); S4-MISS and S4-DAMAGED leaf-above-cap arms (TS) | MA27 (Rust); MA99a, MA99b (TS) |
| | | header `too-new` | `newer` | discard | S4-TOONEW | MA33, MA14 |
| | | header `damaged` (magic, header CRC, `fmt` 0; frame.ts:57-71) | `damaged`/`invalid` | ordinary | S4a-FRAME (b) | MA74 |
| | | length and payload CRC | not read in S4a | - | left out: only the head is read; B2 | - |
| T9 | inlay plaintext (3.3) | `decodeInlayPlain` or `decodeInlayHead` refuses | `damaged`/`invalid`; the inlay is not written | ordinary | S4a-BIG | MA34 |
| | | `meta.id` is not the id | `damaged`/`invalid`; the inlay is not written | ordinary | S4a-BIND | MA6 |
| T10 | key-set check, hash binding (1.6a, 1.6b) | any key-set violation (rules 1-5) | `damaged`/`key` with `keys` and `count` | discard | S4a-KEYS, S4a-KEYSET, S4a-KEYFOLDER | MA35, MA48, MA51-MA59, MA65, MA67, MA70, MA71, MA82, MA105 |
| | | a hash-named key bound to another oid | `damaged`/`invalid` | ordinary | S4a-HASHBIND | MA38 |
| T11 | probe (1.6a rule 5; N11) | 0 absent, 1 file | no entry | - | S4a-KEYFOLDER | MA67 |
| | | 2 folder | a rule-5 entry (T10) | discard | S4a-KEYFOLDER | MA67 |
| | | 3 cannot hold (r10) | a rule-5 entry with reason `store` (T10; MC-15342, reading 4) | discard | S4a-KEYFOLDER (cannot-hold arm); S4a-PROBE (Rust: 3 for that key, the others answered) | MA105 (TS); MA104 (Rust) |
| | | reply of another length, or a byte above 3 | `internal` | ordinary | S4a-REPLY | MA21 |
| | | command `bad-request` | `internal` (no key rule 1 admits draws it, N13) | ordinary | S4a-REPLY | MA21 |
| | | command `io`, `session-gone` | that code; no `pull_begin` | ordinary | S4a-KEYFOLDER | MA94 |
| | | command `busy` | that code | ordinary | left out: the same native-code path as `session-gone` | - |
| T12 | local values (1.6, 3.2(a), 3.3) | a literal key's `hashAssets` unreadable or too large; an inlay's `inlayPlainOf` unreadable | replacing, `preOid: null` (classification and re-check alike) | - | S4-LITERAL, S4-SPLIT | MA89 |
| | | the legacy inlay listing fails | `io` | ordinary | S4a-LEGACY | MA30 |
| T13 | low space (1.9; N10) | both values `null` | go on, no ask | - | S4a-LOWSPACE | MA32 |
| | | one value `null` | the other value is compared | - | S4a-LOWSPACE | MA32 |
| | | `free >= estimate` | go on, no ask | - | S4a-LOWSPACE | MA26 |
| | | `free < estimate`, answer `continue` | step 2 | - | S4a-LOWSPACE | MA25 |
| | | `free < estimate`, answer `cancel` | `declined` | discard | S4a-LOWSPACE | MA25, MA28 |
| | | the callback throws | propagates, not a stop value (the push's frame, syncPush.ts:274-302) | ordinary | left out: a programming error, as in the push | - |
| T14 | `pull_begin` (2; N1) | a refusal | its code (T1 runs first in TS and shadows it there) | ordinary | S4a-PENDING (Rust) | MA23, MA43, MA76-MA78 |
| | | record over the writer bound | `io`, nothing written | ordinary | S4a-RECORD | MA31 |
| T15 | step 3 (N4, N8, N12) | `read_objects` or `stage_objects` damaged | `damaged`/`unreadable` | ordinary | S4-PRECHECK | M63 |
| | | `read_objects` or `stage_objects` missing | `missing` | ordinary | S4-PRECHECK (missing arm) | MA90 |
| | `stage_read` (3.2, 3.3; N8) | `missing` / `damaged` / command `io` | `io` naming the key or inlay id (accepted reading 3, Resolved rulings); the open writer aborted (step 3.2), nothing `finish`ed or written for it; later keys not written; nothing added to `bad`; the next `stage_objects` of that oid replaces the file (step 3.1) | ordinary | S4a-BIG (stage-failure arms) | MA96, MA97, MA98 |
| | | an asset write fails (writer `io`; `finish` refused or onto a folder), or its re-check `has` rejects (step 3.2) | `io` naming the key; later keys not written (B7) | ordinary | S4a-WRITEFAIL; the `has` arm left out: the write failure's stop path, before any writer opens (step 3.2) | MA91 |
| | | an inlay write fails, or its re-check `has(meta)` rejects (step 3.3) | `io` naming the id | ordinary | left out: `writeAppInlay` errors and a rejected `has(meta)` take the asset write's stop path | - |
| | | `pull_add_replacing` refused (`internal`), over the bound or its entry refused by the shape rules (`io`, N4; the shape arm unreachable from the page) | that code; the item is not in `replacing` (K9) | ordinary | S4a-CRASH (K9), S4a-PENDING (Rust) | MA66 (Rust); the TS half is the native-code map of Outcomes |
| | `read_objects`, `stage_objects`, `stage_read`, `pull_add_replacing` (3) | command `io` (for example a full disk while staging), `busy`, `session-gone`; `stage_read`'s `io` is its own row | that code; an open writer aborted first (step 3.2) | ordinary | left out: the native code passes through the stop map unchanged, as T1's `io`/`busy`/`session-gone` row; the abort is the `stage_read` row's arm | - |
| T16 | `recover` in the push, over a pull pending (N3) | `none` | the push reaches its pending-state gate: `pull-pending` | ordinary | S4a-RECOVERPULL, S4a-PUSHSTOP, S4a-PUSHAFTERPULL | MA72, MA39b |
| | | `present`, `absent`, `verify-failed` | unreachable over a pull pending (push.rs:1607, KEPT) | - | S4a-RECOVERPULL | MA72 |

### Stop reachability (r5 audit; N2 and `stage_read` rows r8)

Each stop this plan adds, the state that produces it, and why earlier checks do not shadow it:

| Stop | Reached when | Earlier checks |
|---|---|---|
| push `pull-pending`, TS gate | a pull pending: its target T a tip that is not the base, or T gone (DS6) | record, `newer`; recovery answers `none` over a pull pending (N3, T16); the gate precedes `publishCheck`, which would answer `not-fast-forward` |
| push `pull-pending`, `push_begin` (N2) | any pull pending whose record and view are not newer, with or without `choice`: N2 precedes precondition 2 | in S4a the TS gate stops first, so only direct calls reach it: S4a-CLOBBER over DS4-DS6; its TS wire mapping is S4a-PUSHSTOP's `stopOf` arm (MA39a). With `choice` it is S5 E4's path |
| pull step 1.1 record refusals (T1) | record states | only the view `newer` (I12), as in the push |
| pull `newer` from `req` (T2), parent (T3), base read (T4), build (T5) | target or local data | record refusals: disjoint states |
| key-set stop (1.6a, T10) | target keys and the local listing | 1.1-1.5: disjoint inputs; a failed listing is T5's `io` |
| key-set stop, rule 5 probe (T11) | a folder with no listed key at a target key's path on this PC, or a target key whose path this PC's host refuses as too long (`cannot hold`, r10) | rules 1-4 cannot see it (not in L); a key rule 1 refuses is never probed, so rule 1 names it; a failed probe is T11 |
| hash binding (1.6b) | a lying bucket | 1.6a may report the same key first; nothing is written either way |
| `missing`/`damaged` (T6-T8) | folder objects | none |
| low-space ask (T13) | free below the estimate | every refusal above runs first (MA50) |
| moved item (3.2, 3.3) | another writer between step 1 and the write | none; both routes are rows (S4a-MOVEASSET, S4-SPLIT) |
| step-3 write failure (T15) | a folder made at a key after the probe (B7), or residue (2) | the probe ran in step 1; nothing re-probes in step 3 |
| step-3 `stage_read` failure (T15) | a stage file removed or damaged on this PC between its staging and its read | none |

## Expected files (two commits, MC-15341)

One PR closing #2583, two commits, one Gate 1 (this plan), a Gate 2 per commit. Each commit is red-before-green on its own
base: S4a-1 on ab25a6f20, S4a-2 on the S4a-1 commit. Each commit's mutants are shown red by the implementer against that
commit and re-checked at its Gate 2. A commit is complete only with its Gate 2 passed; S4a-2 starts after S4a-1's Gate 2.

**Size check at each Gate 2 (MC-15341, MC-15347).** The session records `git diff --shortstat <base> <commit>` (production
and test lines separately) against the ruled estimate: S4a-1 about 3,850, S4a-2 about 5,150, about 9,000 in all
(MC-15347). Above 1.5 times its estimate (5,775 / 7,725), the session reports the cause to the maintainer and asks before
the next commit or PR open. The triggers stay on the ruled figures; r8's bottom-up and its headroom are in Risks "Size".

**S4a-1, Rust and the native layer:**
- Rust (src-tauri/src/sync_folder/): new `stage.rs` (N8 stage, N9), `pull.rs` (N1, N4, N5, N11 `probe_asset_keys`),
  `tests_stage.rs`, `tests_pull.rs`; edits to `base.rs` (typed pull members, `valid_for`, the `committing` check of N5, E-4
  doc order; `begin_push` unchanged), `view.rs` (planner, `locate` N7, `leaf_head` N8), `session.rs`
  (`SessionCode::PullPending`), `push.rs` (`preconditions` gains N2's refusal; `run_recover` stage cleanup and
  `stagesRemoved` N3/N9; `asset_path` and `KEY_CAP` made `pub(crate)`; E-4 doc space and trailing newline),
  `sink_desktop.rs` (`free_bytes_of` made `pub(crate)`, no other change), `mod.rs`, `test_mem_sink.rs` (range recorder),
  `tests_view.rs`, `tests_push.rs` (S4a-CLOBBER, S4a-RECOVERPULL), `tests_base.rs`, `tests_session.rs` (the wire-code list
  gains `pull-pending`), `tests_vectors.rs` (the `rust.s4a` producer and the `ts.s4a` consumer); `src-tauri/src/lib.rs`
  (registration).
- TS: `src/ts/drive/sync/syncNative.ts` (wrappers, their pure encoders and decoders, `PULL_OID_BATCH` and N15's batching,
  `pullProbeKeys`, `probeKeyViolation`, `stagesRemoved`), `src/ts/drive/sync/baseRecord.ts` (pull members,
  `pullBeginRefusal`), `src/ts/drive/sync/syncPush.ts` (`pull-pending` in `PushStopCode`/`STOP_CODES`, the pending-state
  gate).
- TS tests: `src/ts/drive/sync/tests/syncNativeFake.ts` (the mirrors N1-N5 and N7-N12 name, `failAt`, a per-request oid
  count log, nothing else), `baseRecord.test.ts`, new `syncNativePull.test.ts` (wrapper reply checks and batching),
  `syncPushRows.test.ts` (S4a-PUSHSTOP), `syncVectors.test.ts` (the `ts.s4a` producer and the `rust.s4a` consumer),
  `syncVectors.json` (both new sections).
- Rows: S4a-CLOBBER, S4a-RECOVERPULL, S4a-PUSHSTOP, S4a-PACKS, S4a-PENDING, S4a-RECORD, S4a-VEC, S4a-STAGE,
  S4a-STAGEORDER, S4a-REPUBLISH, S4a-STAGECLEAN, S4-RANGE, S4-LOCATIONS (Rust only), S4a-LOCATE, S4a-HEAD, S4a-FREE,
  S4a-REPLY (wrapper half), S4a-PROBE, S4a-PUSHREC, ALL-1; diagnostic D-PROBECOST; r10: S4a-SERIAL (optional).
- Mutants: MA1a-MA1c, MA2, MA9, MA10, MA15, MA19, MA20, MA21, MA23, MA27, MA29, MA31, MA39a, MA39b, MA40, MA43, MA49,
  MA66, MA68, MA69, MA72, MA76-MA83, MA86, MA95, MA100, MA101, MA103; r10: MA19h, MA19i, MA20e, MA31a-d, MA104, MA106.
- r10 remediation (G2-1; plan amendments, decisions (a) to (f)):
  - `src/ts/drive/sync/syncSession.ts` joins S4a-1's write set: `COMMANDS` lists `locate`, `leafHead`, `stageObjects`,
    `stageRead`, `pullBegin`, `pullAddReplacing`, `pullDrop`, `pullFree` and `pullProbeKeys`, so `serialNative` serializes
    them and `pnpm check` is clean (the `Record<keyof SyncSessionNative, true>` type is the guard against a later
    omission). Optionally `src/ts/drive/sync/tests/syncSession.test.ts` joins it too, for row S4a-SERIAL.
  - `base.rs` (the per-kind ref bound, "Persisted format"; the `add_replacing` doc names the shape refusal, N4), `pull.rs`
    (staging through the planner; the probe's answer 3; the `run_pull_add_replacing` doc), `stage.rs` (copying member
    envelopes out of range bytes; its header comment and `allow(dead_code)` state what they actually cover, or go, G2-1
    E2), `view.rs` only if the planner's span type needs sharing, `tests_base.rs`, `tests_pull.rs` and `tests_view.rs` (the
    new arms), `tests_vectors.rs`, `syncVectors.test.ts` and `syncVectors.json` (the compacted sections, MC-15348),
    `syncNative.ts` (`ProbeAnswer` `cannot-hold`, its decoder), `syncNativeFake.ts` (`locate` `len`, `unholdable`) and
    `syncNativePull.test.ts`.

**S4a-2, the TS pull:**
- TS (src/ts/drive/sync/): new `syncPull.ts` (`pullRun`, `pullPrepare`, `targetRootOf`), `pullTree.ts`, `pullClasses.ts`; edits to
  `syncPush.ts` (export `buildLocal` and `localOidOf`, factored from `buildAll`; no behaviour change), `inlayPlain.ts`
  (`decodeInlayHead`, used by `decodeInlayPlain`). `portable.ts` is not edited (O-5).
- TS outside drive/sync: `src/ts/storage/store2/format/frame.ts` (`frameHeaderStatus` extracted; `decodeFrame` calls it; no
  format change).
- TS tests (src/ts/drive/sync/tests/): new `syncPull.test.ts`, `syncPullRows.test.ts`, `pullClasses.test.ts`; edits to
  `syncPushRows.test.ts` (E-2 row, E-3 wording), `inlayPlain.test.ts` (head decode).
- Rows: every S4-* row and S4a row not listed under S4a-1.
- Mutants: DESIGN S4a halves, MA3-MA8, MA11-MA14, MA16-MA18, MA22, MA25, MA26, MA28, MA30, MA32-MA38, MA41, MA42,
  MA44-MA48, MA50-MA65, MA67, MA70, MA71, MA73-MA75, MA84, MA85, MA87-MA94, MA96-MA99, MA102, MA105 (r10); S3 M15. MA82
  has a second killer here (S4a-KEYS).

Read-only for both: `inlayStore.ts`, `inlayCopy.ts`, `globalApi.svelte.ts`, `rtbRestoreHold.ts`, `rtbRestoreCopy.ts`,
`contract.ts`, `keyRules.ts`, `refsFingerprint.ts`, `exportClosure.ts`, `portable.ts`, `free_space.rs`,
`durable_write.rs`, `chunked_io.rs`, `app_fs.rs`, `asset_batch.rs`, `tauriByteTransport.ts`, `tauriFilesStore.ts`,
`assetKeyParity.json` (read by the `ts.s4a.keyCases` producer, not edited). One coder writes both commits (TS and Rust
together count as one writer).

## Persisted format (device-local; frozen at S7)

- **Pending pull.** It replaces the opaque `rest` use for kind `pull` (base.rs:130-151) with typed optional members:
  - `target{state, manifestOid}`;
  - `pre{state, manifestOid, baseSeq, sides{id: oid|"unreadable"}, omitted[{kind: asset|inlay|side, ref, oid|null}]}`;
  - `replacing[{ref, kind: asset|inlay|side, preOid|null, targetOid}]`;
  - `committing`, `landed`, `sideStarted`;
  - the existing `packs` field, holding the packs handed on from a push pending (N1).

  `pre.omitted` is the A-1 field for asset, inlay and side refs (amendment A-S4a-2); unit refs are not recorded (O-5, B3).
  Sub-objects use `deny_unknown_fields`, with reader caps and kinds enumerated. Caps (r10, G2-1 S2): `replacing`,
  `pre.omitted` and `pre.sides` at most 2^20 entries each; an asset ref, in `replacing` and in `pre.omitted`, at most
  `KEY_CAP` (4,096) UTF-8 bytes, so every key step 1.6a rule 1 admits fits; an inlay or side ref and a `pre.sides` id at
  most 1,024 bytes, as before: an inlay id with a meta key is at most 91 bytes (`MAX_ENCODED_ID_LENGTH`,
  inlayKeys.ts:22-25, from `NODE_MAX_WRITE_KEY_BYTES` 117, keyRules.ts:30), and side ids come from `SYNCED_SIDE_IDS`
  (syncSides.ts:19). `rust.s4a.limits` carries both bounds (N15). The writer's bound is the 8 MiB record (step 2). A pull pending that fails these rules makes the record
  `damaged` (`valid_for`, base.rs:187-215). Push records are byte-identical (S4a-PUSHREC).
- **Stage.** `<app_local_data>/sync-stage/<folderId>/<snapId>/<oidText>.rss` holds a 32-byte header (`RTSS`, v1, kind,
  chunk size, plainLen) followed by the envelope bytes verbatim. The path is built only from parsed Id26 and Id32 values. A
  file with `v != 1`, or one that fails to open, counts as not staged, and a `!committing` pull stages it again. The
  capability deny already covers `sync-stage*` (desktop.json:81-84, tests_scope.rs:67-106), so no capability change.
- **`RecoverReply.stagesRemoved`** (wire, not persisted): a count, as `tablesRemoved` (push.rs:1560-1569).
- Forward compatibility: the base record stays v1 (v>1 stops `newer`, S3P:163-164). Android (MC-350) is not in scope.

## Durable write order and crash points

| # | After | On disk | Next run (S4a) / S4b's predicate |
|---|---|---|---|
| K0 | a step 1 stop T0 closes with `discard` | nothing | classify again; a dropped `bad` means one more failed read |
| K0b | another step 1 stop | `bad`/`seen` only, at close | same |
| K1 | stale-stage delete (N9) | fewer orphan stages | same |
| K2 | pending durable | pending, `!committing` | `pull-pending`; S4b resumes or drops (D:416-418) |
| K3 | stage temp written | temp in the stage dir | dir kept while pending names it; temps removed by `pull_drop` |
| K4a | stage: old final removed, rename not done | temp only | not staged; staged again |
| K4 | stage rename and `sync_dir` | staged envelope | the next staging of that oid replaces it (step 3.1) |
| K5 | asset writer before `finish` | writer temp only, in the key's folder | same exposure as an app save (globalApi.svelte.ts:579) |
| K6 | asset `finish` | unreferenced additive key | rerun: equal, skipped (D:464) |
| K7 | inlay body, no meta | orphan body | same as an app write (inlayStore.ts:330-349) |
| K8 | inlay meta | additive inlay | rerun: equal |
| K9 | moved item (asset or inlay) staged, not appended; or an append refused (N4) | stage file, item not in `replacing` | the item is B's own; the resume classifies it again (B4) |
| K10 | `pull_add_replacing` | item in `replacing` | the landed predicate covers it (D:396) |
| K11 | `pull_drop`: pending cleared, stage not yet deleted | orphan stage | deleted at the next `run_recover` or `pull_begin` (N9) |

## Invariants and compatibility

- **INV-REF-PULL.** A local write for ref R uses bytes read from the object R's own target entry names: Rust checks the
  oid on that read; the size equals the entry and `plainLen` (T6); for inlays `meta.id === R` (T9); for a hash-named asset
  key the hash-name binding holds (step 1.6b). Refs that share an oid (empty sides, equal assets) share the fetch, never
  the class or the outcome (S4a-INVREF). A ref with no outcome is `internal` before step 2. Leaves are content, so oid
  identity is correct for them.
- I17: before step 3 ends, only keys absent at their own re-check are written; a legacy-only inlay id is not absent. A key
  that appears in between is kept (`finish` never replaces), and the item is moved: staged and appended (steps 3.2, 3.3).
- I12, MC-15340, MC-15342 and MC-15346: no write in step 1 (step 1); the closes are T0. I6 and M13: every needed oid is
  located and read with every location tried (N7, N8). I8 and M12: S4a calls no approval clear and touches no side store.
  I1: no path reaches the page (N10, N11).
- Key set (MC-15342 to MC-15346): every asset key of an admitted target passes rule 1, no two are equal under `fold`, none
  is a file where another target key or a key this PC lists is a folder under `fold`, none names a folder this PC's
  volume holds at its path, the host can look up every one's path (step 1.6a rule 5, r10), and each fits the record as
  an asset ref ("Persisted format"). So every admitted key can be written by the route S4a uses, and no two refs S4a or
  S4b writes or replaces share one file, or a file and a folder name, on any desktop volume, except Risks "Key-set
  residues".
- Security: folder bytes are untrusted.
  - Authentication and the oid check apply to every read (envelope.rs:325-339; streamed: envelope.rs:360, ids.rs:91),
    `leaf_head` included (N8).
  - Checks on folder data are the sources of T2, T3 and T6-T10, each with every status mapped.
  - The probe takes keys from the page; Rust re-guards every key before any metadata call and writes nothing (N11). The OS
    follows links in ancestor segments, so a link inside `assets/` can make the probe report on a path outside `assets/`:
    one status byte to the page, no read, no write; the write route has the same exposure through `create_dir_all` and
    rename (G3o advisory), so the probe opens no new hole.
  - Request caps: `MAX_REQUEST_OIDS` (N15), `READ_OBJECT_CAP` for page plaintext, `PACK_CAP` (policy.rs:20) for staged
    envelopes, and N11's.
  - Rust memory is bounded by one coalesced range plus one chunk (`MAX_CHUNK`, envelope.rs:36). Page memory: one reply
    under `READ_REPLY_CAP`, one stage chunk for an asset; a large inlay's body is held whole, as the push holds it.
- Sweep and GC:
  - Same page: the busy entry, `noteAndSettleAssetWrite` and `writeAppInlay`'s `noteInlayWritten` (inlayStore.ts:318) keep
    additive keys.
  - After a reload, unreferenced additive keys can be swept: assets after 24 h or at once by a manual clean-up; inlays at
    the next boot. Accepted at D:837; the safe direction. Cost: a refetch, given B4.
  - Folder GC: a pull pending keeps a crashed or verify-failed push's packs (N1); S6 reads them (S6 obligation).
- Compatibility: `.rtb`/`.bin` and store2 commit, format and keys are untouched (D:493); `frame.ts` changes structure only
  (guarded by its existing tests). Folder formats are unchanged (H3:43-45). The push's behaviour changes only over a pull
  pending (a state that cannot exist before S4a). `syncVectors.json` gains two sections; the S2 and S3 sections are
  unchanged.

## Acceptance scenarios

- P1: a fast-forward target with new chats, assets (one nested, `assets/sub/pic.png`) and inlays. Step 3 ends with every
  additive key written and readable, the replacing items staged, pending durable, and store2 unchanged (no commit).
- P2: a root before its packs (A8, X1). The stop is `missing` with the device; nothing is written. After the packs arrive,
  P1 holds.
- P3: a size-preserving corrupt envelope at its only location (A24, first half). The stop is `damaged` and the location is in
  `bad`. With a second location, the pull succeeds from it. The same holds for a leaf above the read cap, whose head is read
  (T8).
- P4: root `max` above the build, an unknown `req` token, a `req` that is not a list, a too-new parent, or a lying root
  with a too-new leaf, small or above the read cap (A13). Each refuses (`newer`, or `damaged`/`invalid` for the malformed
  `req`) before any write; the too-new ones close with `discard`.
- P5: an existing differing inlay X and a literal asset Y (A23, pre-commit half). Neither is written in S4a. Both are in
  `replacing` with `preOid`, and their envelopes are staged.
- P6: B saves during step 3 (A2, A16 first half). Saves commit; additive writes continue; the run after a stop skips
  written keys.
- P7: an inlay id or an asset key appears during step 3 with other bytes (before the re-check, or between the re-check and
  `finish`). It is not overwritten, and it is staged and appended to `pending.replacing` before return.
- P8 (MC-15340): free space below additive + stage bytes. The caller is asked once with the estimate and the free bytes
  before anything is written. Cancel: `declined`; record, stage dir and store unchanged. Continue: P1 holds. Free space at
  or above the estimate, or unknown on both: no ask. A record-state refusal comes before any ask.
- P9: an additive asset and an additive inlay above the read cap are written from the stage and read back equal; a leaf
  above the cap is header-checked before step 2.
- P10: an inlay id held only in the legacy store is not written in S4a and is in `replacing` with `preOid: null`.
- P11 (MC-15342): a target with an asset key outside `assets/`, one the create rule refuses, an `omittedList` asset ref the
  create rule refuses, an asset key over `KEY_CAP`, and an inlay id with no usable meta key. The pull stops `damaged`/`key`
  naming all five and the count 5; record, stage and store unchanged.
- P12: a hash-named key whose bucket entry names another asset's oid: `damaged`/`invalid`, nothing written.
- P13: this PC's base is root R; the other PC pushed T on R; this PC prepared a pull of T (pending durable). A push now
  runs its recovery, which answers `none`, and stops `pull-pending`, not `not-fast-forward` and with no verify, before its
  build; the pending pull is byte-identical. The same with no base (a join pull pending).
- P14: an orphan stage (crash after `pull_drop` cleared pending) is removed by the next push run's recovery.
- P15: two asset refs share one target oid; one is equal locally, the other absent: only the absent one is written. Both
  absent: both are written. Two synced sides share the empty-side oid; one differs locally: only that one is replacing.
- P16 (MC-15343, MC-15345): a target pushed from a case-sensitive PC holding `assets/Pic.png` and `assets/pic.png` (and,
  separately: `assets/Sub/x.png` and `assets/sub/x.png`; a bucket key that folds equal to an `omittedList` asset ref;
  `assets/caf\u00E9.png` beside `assets/cafe\u0301.png`). On every desktop, Linux included, the pull stops
  `damaged`/`key` naming both keys of each pair with reason `fold`; record, stage and store unchanged. Keys that differ by
  more than the fold are not stopped.
- P17 (MC-15344): a target holding `assets/a` and `assets/a/b.png`; or `assets/A` and `assets/a/b.png`; or a target key
  `assets/a/b.png` while this PC holds a file `assets/a`; or a target key `assets/a` while this PC holds `assets/a/b.png`.
  Each stops `damaged`/`key` before any write, naming both keys (origin `target` or `local`) with reason `folder`; record,
  stage and store unchanged. `assets/a.png` beside `assets/a/b.png` is not stopped.
- P18 (MC-15346): this PC once held `assets/p/q.png` and removed it, leaving the folder `assets/p` empty; a target pushed
  by the other PC holds a file `assets/p`. Separately, `assets/t` holds only an abandoned writer temp and the target holds
  `assets/t`. Each stops `damaged`/`key` before `pull_begin`, naming the target key with reason `folder`; record, stage and
  store unchanged. A target key `assets/p/r.png` beside the empty folder `assets/p` is not stopped (the folder is its
  parent) and is written.
- P19 (G3a F1): a lying root whose authentic, oid-correct leaf at or below the cap, leaf above the cap, or parent carries a
  damaged (not too-new) frame, or whose authentic parent does not parse: `damaged`/`invalid` before any write.
- P20 (ADV W2): each record state of T1 (newer view, damaged record, pull pending, push pending with `choice`, present
  push pending) refuses at step 1.1 with N1's code before any read beyond `readView`'s own closure reads, any listing or
  ask.
- P21 (G4a F1): after it was staged, the stage file of an additive asset above the read cap is removed, or a chunk of it is
  corrupted on this PC's disk. The pull stops `io` naming the key; the key is absent and its folder holds no writer temp;
  the pending pull and the stage are kept and `bad` is unchanged. The same for an additive inlay above the cap: `io` naming
  the id, nothing written for it.
- P22 (MC-15342, orchestrator reading 4; r10): a target asset key that passes rule 1 but whose path under this PC's app
  data exceeds the host's path limit (on Linux the 4,096-byte key of N13). The pull stops `damaged`/`key` naming it with
  reason `store` before `pull_begin`; record, stage and store unchanged; the probe answers the request's other keys.
- P23 (r10, G2-1 S2): a target asset key of 1,025 to 4,096 bytes that this PC's host can hold (for example 2,048 bytes
  on Linux), replacing here or in the target's `omittedList`: `pull_begin` and `pull_add_replacing` accept it, and
  `base_read` returns it unchanged.

## Required tests

Classes: guard (new) unless marked. DESIGN rows have no shipped defect (D:558); the paired mutant is the red evidence.
Fixtures (MC-329): the real store2 encoder and `commit.ts` on an in-memory byte store; `writeAppInlay`; `SideBackends`; the
real legacy LocalForage store over `fake-indexeddb` (package.json:113; precedent inlays.layout.test.ts); folders written by
the real S3 push through `syncNativeFake` `pushWorld` (syncNativeFake.ts:876) for TS, and by MemSink/DesktopSink with real
writers for Rust. Every default fixture has shared-oid refs: seven empty sides and two equal assets (S3 class A).
Objects above the read cap: TS rows take the cap from `deps.readObjectCap` (default mirrors `READ_OBJECT_CAP`, lowered in
tests so real-producer fixtures stay small); Rust rows use a small chunk size and multi-chunk objects.
**Store wrapper (N12).** The in-memory store of every TS row that writes assets is wrapped to mirror N12 and nothing more:
`finish(finalKey)` refuses a final key outside the writer key's folder and discards the pieces, and fails onto a folder; an
opened writer or a written key creates every folder above it; `remove` never removes a folder; an abandoned writer leaves
its temp in its folder and the listing hides it; `abort` removes that temp and keeps the folders. The wrapper logs each
writer's `abort` and `finish`. The fake's `pullProbeKeys` answers from that model (`folder`, `file`, else
`absent`), so a folder in a TS row exists only because the store's own producer made it. S4a-VEC binds the wrapper to Rust
through `rust.s4a.folderCases`.
**Close assertions (N6, T0; ADV C2).** A TS row whose stop closes with `discard` asserts that the fake's last `closes` entry
is `{discard: true}`, that the fake's `record` deep-equals its value before the run, and that the fake's log holds no
`pullBegin` and no stage call and the store no write. A row whose stop closes ordinarily asserts `{discard: false}` where it
names the close. What a close writes is Rust's, pinned by tests_session.rs (N6). r6's dirty-record precondition is
withdrawn: the fake's record holds no `bad` or `seen` (syncNativeFake.ts:69-73), so "record bytes equal" could not fail on
it.
**Reachable device state (r5; MC-329 applied to device state):** a row over a pending record builds it through the command
that produces it, over a folder that command could have met. A pull pending comes from `pullBegin` (the fake's, or Rust's)
over a folder that holds its target root as a tip: in TS, device A's `record` after pushing R is kept, the real push of T by
device B runs on the same fake folder, A's kept record is put back (the state B's push leaves A in), then `pullBegin` for T;
an arm with no base holds T only. A push pending comes from a push stopped at its own crash point. The `rust.s4a.decisions`
producer builds DS1-DS13 the same way in Rust ("Decision states"). No row patches a pending into a record whose folder could
not have produced it. One exception, for a pre-fix run only: ab25a6f20 has no `pull_begin`, so S4a-CLOBBER's pre-fix run
writes the pull pending with the real `BaseFile` writer (kind `pull`, which ab25a6f20's `valid_for` accepts, base.rs:204-212)
over the same folders.
**Shared cases (PR1).** A row that relies on a seam line runs its shared case in both suites (S4a-VEC); a fake mirror that
disagrees with a Rust-produced case fails S4a-VEC, not a pull row.

| id | commit | S4a scenario | class | pre-fix base / red under | fixture |
|---|---|---|---|---|---|
| S4a-CLOBBER | 1 | N2, by arm, each refusal with record bytes equal: (1) `run_begin` with `choice` over DS4 and (2) without `choice` over DS6: `pull-pending`; (3) without `choice` over DS4 and DS5: `pull-pending`; (4) over DS11, without and with `choice`: `newer`, and the session's `stop_writes` is set; (5) `preconditions` unit arms beside tests_push.rs:1727-1731: a parsed record holding a pull pending, both `with_choice` values, roots with T a tip and with the base the single tip: `PullPending`; with a newer root: `Newer` | **regression reproducer** (arms 1, 2); guard (arm 3: at ab25a6f20 `not-fast-forward`, red by its code only; arm 4 passes before and after; arm 5) | ab25a6f20, pull pending from the real `BaseFile` writer (Reachable device state): arms 1 and 2 answer Ok, `pending.kind` becomes `push` and the pull members are gone (base.rs:223-239). DEMONSTRATED for arms 1 and 2 by G2-1 Evidence 3 (the pre-fix run on ab25a6f20: `Ok(BeginReply { carried: 0 })`, pending kind `push`). Red under MA1a (arms 1, 2), MA1b (arm 1; arm 3 for the place after precondition 2), MA1c (arm 4) | Rust rig; DS4, DS5, DS6, DS11 from the `rust.s4a.decisions` producers |
| S4a-RECOVERPULL | 1 | N3 over a pull pending whose target root is present and not verify-failed, and over one whose target is absent: action `none`, `snap_id` none, packs 0; the push phase stays idle (a following `push_verify` answers `order`); the sink's read log holds no read of the target's closure; an orphan stage is removed and the named stage kept; record bytes equal | guard (pins a KEPT filter, push.rs:1607; ab25a6f20 cannot build the fixture) | none / MA72 | Rust rig; pull pending from `pull_begin` over a folder holding the target root; MemSink read log |
| S4a-PUSHSTOP | 1 | reachable device state: A's base is R, the folder holds B's T on R, A's record holds a pull pending of T from the fake `pullBegin`. A's `pushSnapshot` stops `pull-pending`, not `not-fast-forward` and not `internal`, with no `listSized`/`hashAssets` call; the fake's pending deep-equal; the fake `recover` was called once and answered `none`; no `pushVerify` or `pushAdvance` in the fake's log (G3o E3). Arm with no base and the folder holding T only (join pending): same. Wire arm: `stopOf` of a native `pull-pending` (the code N2 answers) is `pull-pending`, not `internal` | guard (ab25a6f20's fake cannot hold a pull pending, `FakePending.kind: 'push'`, syncNativeFake.ts:59-67) | none / MA39a (wire arm), MA39b | `pushWorld` with the real S3 push for R and T; `record` kept and put back; fake `pullBegin` |
| S4a-PACKS | 1 | N1: a pull over a root-absent push pending, and over a present verify-failed one: the pull pending's `packs` hold the push's packs, in the record and in the `base_read` summary | guard | none / MA2, MA49 | Rust |
| S4a-PENDING | 1 | N1 refusals, each with record bytes equal: a pull pending, a push pending with `choice`, a present not verify-failed push pending (`order`), a damaged record (`base-damaged`, bytes kept), a newer view; N4: an identical entry ok, a different one `internal`, no pull pending `order`, over DS11 `newer` and over DS12 `base-damaged`, each with record bytes equal | guard | none / MA23, MA43, MA66, MA76, MA77, MA78, MA101 | Rust |
| S4a-RECORD | 1 | pull members round-trip; an unknown member, an over-cap list or a bad kind makes the record `damaged`; a pull pending above 8 MiB: `pull_begin` stops `io`, record bytes equal; push bytes equal. r10: `replacing`, `pre.omitted` and `pre.sides` at `PULL_LIST_CAP` accepted and one more refused (`valid_for` in memory; G2-1 E1); a 4,096-byte asset ref (N13's key) accepted in `replacing` through `run_pull_add_replacing` over DS4 and in `pre.omitted` through `run_pull_begin` over DS3, each read back unchanged through `run_base_read`; a 4,097-byte asset ref refused (`pull_begin` `bad-request`, `pull_add_replacing` `io`, record bytes equal); an inlay ref of 1,024 bytes accepted and of 1,025 refused | guard; regression reproducer for the 4,096-byte arms (r10) | the 4,096-byte arms: the S4a-1 round-1 snapshot (G2-1's reviewed tree, its tree-before.sha256): `Err(io)` from `run_pull_add_replacing` and `Err(bad-request)` from `run_pull_begin` (G2-1 Evidence 7 executed the same assertions in scratch); the repository rows' own pre-fix run DESIGNED, NOT DEMONSTRATED. Red under MA31a-d | Rust + `baseRecord.test.ts`; DS3, DS4 from the `rust.s4a.decisions` producers |
| S4a-VEC | 1 | every shared case of N1-N5 and N7-N15 in both suites: Rust produces `rust.s4a` (decisions, replies, folder cases) and consumes `ts.s4a` (bodies through each command's own parser; key cases through `asset_path` and `KEY_CAP`); TS produces `ts.s4a` and consumes `rust.s4a` through `pullBeginRefusal`, the wrappers' decoders, `parsePending`, the fake commands loaded with each decision case's record, roots, view `newer` and stage dirs and run over the states "Decision states" names for each (answer, record without `startedAt` and `table`, and stage dirs equal to Rust's), the store wrapper, and `rust.s4a.limits`. r10: the compacted layout (seam preamble "Layout", MC-15348): every id resolves, none is unreferenced, the case names are exactly DS1-DS13, every key case is checked by Rust; the fake's `locate` `len` equals Rust's for each ok `replies.locate` entry at its `chunkSize`; `KEY_CAP <= limits.assetRefCap`; `limits.probeAnswers` equal the wrapper's decoding | guard (new seam; no shipped defect) | none / MA21, MA82, MA83a-e, MA86 | real `BaseFile` writer and `run_base_read`; real Rust reply encoders over MemSink and a temp dir; real TS encoders; assetKeyParity.json keys |
| S4a-STAGEORDER | 1 | stage `sync_file` precedes publish; publish precedes the reply | guard | none / MA9 | FileOps recorder |
| S4a-STAGE | 1 | staged bytes equal the folder envelope verbatim; `stage_read` opens them; a multi-chunk object above the range cap streams within the memory bound; `stage_read` answers `missing` for a removed stage file and for a header with v 2, and `damaged` for a flipped byte in chunk 1 and for a file cut inside chunk 1 (chunk 0 still opens in both), `bad` unchanged in every arm; a `stage_objects` request over 65,536 oids: `bad-request`, nothing staged | guard | none / MA10, MA103 | real writer |
| S4a-REPUBLISH | 1 | restaging over an existing final removes it first; a crash between remove and rename leaves "not staged" and a rerun stages it | guard | none / MA29 | FileOps recorder + crash point |
| S4a-STAGECLEAN | 1 | N9: an orphan stage is deleted at `pull_begin`, and by `run_recover` in a run with no `pull_begin`; a stage the pending pull names is kept; a newer view deletes nothing. N5: `pull_drop` clears pending, then the stage; while `committing`: `order`, record and stage unchanged. After N1's refusals (G4o E1): over DS12, `pull_begin` and `run_recover` answer `base-damaged`, the stage the unparsable record names stays and the record bytes are kept; over DS13, `pull_begin` deletes the orphan before its write; `pull_drop` over DS11 `newer` and over DS12 `base-damaged`, nothing written or deleted | guard | none / MA15, MA40, MA79, MA95, MA101 | Rust temp dir; a `committing` record from the `BaseFile` writer |
| S4-RANGE | 1 | recording sink: coalesced ranges <= 16 MiB, gaps <= 1 MiB; unneeded packs unread; the deferred set under `READ_REPLY_CAP` equals the S3 request-order set; a range `PastEof` falls back per oid. Staging arms (r10, G2-1 S3), over `stage_objects`: adjacent one-chunk objects of one pack are read in one range and each staged file equals its envelope verbatim; a gap of exactly 1 MiB merges and 1 MiB + 1 does not; a range stops at 16 MiB and an object above it is read alone in per-chunk reads; a failing range falls back per oid, stages the others, and adds only the failing location to `bad` | guard; regression reproducer for the staging arms (r10) | staging arms: the S4a-1 round-1 snapshot: the read log holds one read for the salt and one per chunk of each object, not one range (G2-1 S3, by reading); DESIGNED, NOT DEMONSTRATED. Red under MA19 (a-i), MA20e | MemSink `read_ranges` |
| S4-LOCATIONS | 1 | Rust only: two packs, first flipped: success; first in `bad`; also inside a coalesced range. No TS half: the fake holds one location per object (syncNativeFake.ts:107-109) and its readers record no `bad` (N7, N8), so a TS arm would not be evidence (PR1) | guard | none / M65, MA20 | real writer, flipped byte |
| S4a-LOCATE | 1 | N7: kind, `plainLen`, `len`; bad-only and missing distinct; a bad-only oid is answered bad-only although its bytes would authenticate; a request over 65,536 oids: `bad-request` | guard | none / MA20, MA80 | real writer |
| S4a-HEAD | 1 | `leaf_head` returns the first 16 bytes only after the whole oid matched; an oid mismatch tries the next location and adds the failing one to `bad`, then `damaged`; a removed pack: `missing`; a request over 65,536 oids: `bad-request` | guard | none / MA27 | real writer, flipped late chunk |
| S4a-FREE | 1 | `pull_free` answers numbers for both dirs on the host; a directory not yet created is read at its nearest existing ancestor (N10); the wrapper maps errors, negatives, non-integers to `null` | guard (TS); Rust half diagnostic (host-dependent value) | none / MA21 | temp dirs; fake replies |
| S4a-REPLY / -NET | 1 (wrapper), 2 (net) | reordered or oid-mismatched native replies: `internal`; a probe reply of another length, or holding a byte above 3: `internal`; a byte 3 decoded `cannot-hold` (r10); a probe `bad-request`: `internal`; `pullProbeKeys` splits at 65,536 keys and at `PROBE_BODY_CAP`; `locate`, `leafHead` and `stageObjects` split 1,025 oids into requests of 512, 512 and 1 and join the replies in request order, a batch reply out of place being `internal`; `rust.s4a.limits`: `PULL_OID_BATCH <= maxRequestOids`, and the TS copies of `KEY_CAP` and `PROBE_BODY_CAP` equal Rust's; (net) a pull over 1,025 objects at or below the read cap sends no `readObjects` request above 512 oids (the fake's oid count log); a ref without an outcome: `internal` | guard | none / MA21, MA22, MA100, MA102 | fake; wrapper over a recording `invoke` |
| S4a-PROBE | 1 | N11, N12 over a temp app data dir: `assets/p` left empty by `write_chunk_key` of `assets/p/q.png` then `remove_key`: `folder`; `assets/t` holding only the temp of a chunk-0 `write_chunk_key` of `assets/t/incoming-x` that never finished: `folder`; a written `assets/f.png`: `file`; `assets/n.png`: `absent`; `assets/f.png/x.png` (ancestor a file): `absent`; one byte per key in request order. Refused, `bad-request`, with nothing created or removed: a key outside `assets/`, `assets/../x`, a key over `KEY_CAP`, a body over `PROBE_BODY_CAP`, more than 65,536 keys. Unix arm: a link to a folder answers `file`. Unix cannot-hold arm (r10, G2-1 E4): N13's 4,096-byte key (16 segments of 240 `a` and one of 233) under the temp app data dir, whose joined path exceeds the host's path limit, answers 3 and the other keys of the same request their own answers; nothing created | guard (new command; no shipped defect); regression reproducer for the cannot-hold arm (r10) | cannot-hold arm: the S4a-1 round-1 snapshot answers `io` for the whole request (G2-1 E4; a scratch Rust run on this Linux host gives `symlink_metadata` `InvalidFilename`, os error 36, for such a path); DESIGNED, NOT DEMONSTRATED. Red under MA68, MA69, MA81, MA104 | real temp dir, real `write_chunk_key` and `remove_key` |
| S4a-SERIAL (optional, r10) | 1 | `withSyncSession`'s `session.native` exposes the nine pull commands, and a pull command called while another call is pending starts only after it settles | guard (the `Record<keyof SyncSessionNative, true>` type is the compile-time guard: `pnpm check` on the round-1 snapshot fails with the missing-properties error, G2-1 Evidence 6, a type failure and so no reproducer) | none / MA106 | `syncSession.test.ts` over a recording session native |
| D-PROBECOST | 1 | 100k absent keys and 100k present files probed in a temp dir; the time is reported, nothing asserted beyond completion (an `#[ignore]` test run by hand, for Risks "Probe cost") | diagnostic | - | temp dir |
| S4a-PUSHREC / ALL-1 | 1 | push records, the S2/S3 vector sections and the S3 suites unchanged (`sync_folder` Rust, `src/ts/drive/sync`) | compatibility guard (passes before and after) | - | existing |
| S4a-EARLY | 2 | P20: each refusing record state of T1, built through its producer, makes `pullPrepare` stop at step 1.1 with the code its decision case names: no `listSized`, no read beyond `readView`'s own closure reads (the fake's `readRequests` equal those `readView` made), no `onLowSpace`, no `pullBegin`; `newer` closes with `discard`, the others ordinarily. A `snapId` naming a damaged root, or no root: `order` | guard | none / MA84, MA85 | `pushWorld`, reachable device state |
| S4a-LOWSPACE | 2 | T13: free below the estimate: `onLowSpace` called once with the exact estimate (additive + stage, computed from the fixture) and the free bytes, before `pull_begin`; Cancel: `declined`, close assertions (discard), stage dir and store unchanged; Continue: P1; free equal to the estimate, or both `null`: not called; one `null`: the other is compared (a short known value asks); a pull pending in the record: `pull-pending` and not called | guard | none / MA25, MA26, MA28, MA32, MA50 | fake free bytes, real stores |
| S4-MISS | 2 | missing leaf, bucket and asset: stop names the device; nothing written. Leaf-above-cap arm (T8): a leaf above the lowered cap whose object the fake drops at the `leafHead` call (`onCall`, syncNativeFake.ts:217-219), after `locate` answered it good: `missing` with the device, no `pullBegin` | guard | none / M13, M42, MA99a | fake sink drop |
| S4-DAMAGED | 2 | every location damaged: code `damaged`, detail `unreadable`, `{device, createdAt, count}`, ordinary close (the location in `bad` is Rust's, S4-LOCATIONS and S4a-HEAD: the fake records no `bad`, N7, N8). Bad-only arm (T6): an oid whose only location is in the record's `bad` while its bytes are intact: `damaged` with no read of it. (The M68 copy half is S7's, G1o E7; the DESIGN row's push half is not built here: a push after this stop meets `not-fast-forward` on the target tip; M66 stays killed by S3-DEDUPE-R, PLAN-S3.md:306, G2o E3). Leaf-above-cap arm (T8): a leaf above the lowered cap in the fake's `damaged` set (located good, N7): `damaged`/`unreadable` with the device, ordinary close; the `bad` half is S4a-HEAD's | guard | none / MA93, MA99b (stop shape otherwise; `bad` recording is S4-LOCATIONS's and S4a-HEAD's) | flipped byte; `bad` from an earlier run's record |
| S4-TOONEW | 2 | root max, unknown `req` token, a too-new parent, a too-new leaf at or below the cap, a too-new leaf above the cap: each refused with `newer` before any write; close assertions (discard) | guard | none / M37, MA8, MA14, MA33, MA42, MA47, MA60 | patched writer, flipped first copy |
| S4a-FRAME | 2 | T3, T7, T8 (G3a F1), each object hand-sealed through the real frame encoder and the real envelope, authentic and oid-correct: (a) a leaf at or below the cap with a bad payload CRC, and one with a bad magic; (b) a leaf above the cap with a bad header CRC, a bad magic, and `fmt` 0; (c) a parent with a bad payload CRC (not too-new); (d) an authentic parent with an ok frame whose body does not parse. Each: `damaged`/`invalid`, ordinary close, no `pullBegin`, store unchanged | guard | none / MA73, MA74, MA75, MA92 | real `encodeFrame` with one flipped byte, sealed by the real envelope |
| S4a-REQ | 2 | `req` not a list, or holding a number: `damaged`/`invalid`, nothing written | guard | none / MA46 | patched root |
| S4a-BASEREAD | 2 | T4: the decision commit read answers `too-new`: `newer`, close assertions (discard); `commit-key-unusable` and `no-current-manifest`: `store-damaged`, ordinary close; all before any write | guard | none / MA45a-d | patched commit key |
| S4a-BUILDSTOP | 2 | T5: a local unit too new: `newer`, close assertions (discard); a seal mismatch twice: `unstable`; a damaged local unit: `store-damaged`; nothing written | guard | none / MA87, MA88 | real store2 with a patched unit frame; injected seal mismatch as syncPushRows.test.ts:405 |
| S4a-FRAMEHEAD | 2 | `decodeFrame` gives the same result on the existing frame vectors after the extraction | compatibility guard (passes before and after) | - | existing frame tests |
| S4-NOTE (additive) | 2 | every additive key noted before `has` and `finish` | guard | none / M26 | recording fake |
| S4-INLAY | 2 | additive inlay through `writeAppInlay` under the lock; `inlayPlainOf` of the result gives `targetOid`; blob and string reprs | guard | none / M51 | real inlay store |
| S4a-BIG | 2 | an additive asset and inlay above the cap stream from the stage and read back with the target oid; a non-canonical head stops `invalid`. Stage-failure arms (T15, G4a F1): after `stage_objects`, the fake's stage entry of an additive asset above the cap is removed (`missing`), or its chunk 1 marked damaged (`damaged`), or `stageRead` is injected with `io`: each stops `io` naming the key; the store wrapper's log holds `abort` and no `finish` for that writer and its folder holds no temp; the key is absent; the fake's pending pull deep-equal its value after `pullBegin`; no later key in key order written; ordinary close. The same three over an additive inlay above the cap: `io` naming the id, no meta or body written | guard | none / MA34, MA96, MA97, MA98 | real store, lowered cap; store wrapper |
| S4a-NESTED | 2 | an additive literal `assets/sub/pic.png` (absent folder) is written through the store wrapper and reads back with the target oid | guard | none / MA37 | store wrapper over the real store |
| S4-LITERAL (classes) | 2 | literal equal size, other bytes: replacing, not written; T12: a literal key whose hash read fails: replacing with `preOid: null` | guard | none / M47, M60, MA89 | real store |
| S4-SPLIT (pre-commit) | 2 | recording store: every write targets a key absent at its re-check; existing inlay, literal and hash-named-other-size are not written; an inlay appearing with other bytes is moved and appended with a staged envelope; an inlay appearing with the target's own bytes is skipped, not appended; T12: an inlay whose `inlayPlainOf` fails is replacing with `preOid: null` | guard | none / M59, M60, M92, M95, M96, MA12, MA63, MA89 | recording wrapper |
| S4a-MOVEASSET | 2 | an asset key appearing (a) before its re-check and (b) between `has` and `finish` with other bytes: not overwritten; durable `pending.replacing` holds `{kind: 'asset', preOid, targetOid}` with the right `preOid`; `stage_read` opens its staged envelope; for (a) with equal bytes: skipped, not appended; for (a) on a hash-named key: equal size skipped, another size moved with `preOid` = the name oid | guard | none / MA13, MA36, MA62 | recording wrapper, injected writer |
| S4a-LEGACY | 2 | an id only in the legacy store: replacing, `preOid: null`, nothing written; a failed legacy listing stops `io` before any write | guard | none / MA30 | `fake-indexeddb` legacy store |
| S4a-KEYS | 2 | P11: asset keys `docs/x.png` (outside `assets/`) and `assets/a:b.png` (create rule), an `omittedList` asset ref `assets/c:d.png`, an asset key of `assets/` and 17 segments of 240 `a` joined by `/` (4,103 bytes: over `KEY_CAP`, each segment within 255), and an inlay id with no usable meta key: stop `damaged`/`key`, `keys` lists all five sorted with reason `store`, `count` 5, before any write; none of them is probed; close assertions (discard); a target without such keys is not stopped | guard | none / MA35, MA48, MA65, MA82 | patched root (real bucket and omitted-list encoders) |
| S4a-KEYSET | 2 | target from the real S3 push of a profile whose in-memory store (case-sensitive, as a Linux PC) holds referenced `assets/Pic.png` and `assets/pic.png`: stop `damaged`/`key`, both keys with reason `fold`, `count` 2, before `pull_begin`; close assertions (discard). Arms: `deps.keyViolation` bound for `posix` and for `windows`, both stop; folder-case pair `assets/Sub/x.png` / `assets/sub/x.png`; a bucket key beside an `omittedList` ref that folds equal; `assets/caf\u00E9.png` beside `assets/cafe\u0301.png`; a three-key group, `count` 3; target pairs `assets/a` + `assets/a/b.png` and `assets/A` + `assets/a/b.png` (`posix`), reason `folder`; target `assets/a/b.png` with a local file `assets/a`, and target `assets/a` with a local `assets/a/b.png`, each naming the local key with origin `local`; `assets/a:b.png` beside `assets/A:b.png`: one entry each with reasons `store` and `fold`. Not stopped: `assets/pic.png` + `assets/pic2.png`; `assets/a.png` + `assets/a/b.png`; a local-only pair (`assets/x` file, `assets/X/y.png`) with no target key in it; target `assets/Pic.png` with local `assets/pic.png` | guard (new rules; no shipped defect, D:558) | none / MA51-MA59 | real S3 push via `pushWorld` from a case-sensitive in-memory store for every target arm (the omitted arm uses an asset the real push leaves out, syncPush.ts:521-529); the `:` arm from a patched root with the real bucket encoder, as S4a-KEYS; local keys written into this PC's real store |
| S4a-KEYFOLDER | 2 | target from the real S3 push of B's profile holding referenced files `assets/p` and `assets/t`; this PC's store (store wrapper) wrote and removed `assets/p/q.png` (empty folder) and abandoned a writer in `assets/t` (writer temps only). Stop `damaged`/`key`, both target keys with reason `folder`, `count` 2, before `pull_begin` (no `pullBegin` in the fake's log); close assertions (discard). Arms: each folder alone, `count` 1; target `assets/p/r.png` beside the empty folder `assets/p`: not stopped, `prepared`, written; recording fake: the probe receives exactly the target keys that pass rule 1 and are not listed (S4a-KEYS's `assets/a:b.png` and a listed key are not sent); a target with a rule-4 pair and a rule-5 folder: one stop naming all three keys; the fake probe failing `io`, and failing `session-gone`: stop with that code, ordinary close, no `pullBegin`. Cannot-hold arm (r10): the fake probe answers `cannot-hold` for one target key (its `unholdable` set): stop `damaged`/`key` naming it with reason `store`, no `pullBegin`, close assertions (discard) | guard (new rule; no shipped defect, D:558) | none / MA67, MA70, MA71, MA94, MA105 | `pushWorld` real S3 push; local folders made through the store wrapper by the store's own writer and `remove` |
| S4a-HASHBIND | 2 | a hash-named key whose bucket entry names another authentic asset oid: `damaged`/`invalid`, nothing written; an honest root passes | guard | none / MA38 | hand-built bucket via the real encoder |
| S4a-INVREF | 2 | assets K1, K2 with one target oid: K1 equal, K2 absent -> K2 written, K1 untouched; both absent -> both written; mirror: K2 literal-present with other bytes -> K2 replacing with its own `preOid`; sides: two with the empty-side oid, one differing locally -> only that one replacing | guard | none / MA41, MA64 | real push fixture, patched local store |
| S4-PRECHECK | 2 | T15: a replacing envelope damaged: stop in step 3; a staged object's pack removed after `pull_begin`: stop `missing`; in both, pending kept and nothing replaced | guard | none / M63, MA90 | flipped byte; fake sink drop after `pullBegin` |
| S4a-WRITEFAIL | 2 | B7, T15: a folder made at an additive target key after the probe (an injected writer between the probe and that key's write): stop `io` naming the key; pending durable; the folder untouched; no later key in key order written | guard | none / MA91 | store wrapper, injected writer |
| S4-NOMIX (kill point) | 2 | killed after step 3: X and Y are B's own bytes; `replacing` names both | guard | none / M59 | real stores |
| S4-GRANTS (S4a half) | 2 | writes are limited to `assets/*` and `inlays/*`; no approval clear and no side write | guard | none / M12, M31 | recording store |
| S4a-ORDER | 2 | the pending write precedes the first stage, asset or inlay write; for each moved item the stage reply for its oid precedes its `pull_add_replacing` | guard | none / MA11, MA61 | op log |
| S4a-CRASH | 2 | K2, K6, K9 and K10 via named crash points: state on disk as in the table; K9 also by a crash inside the moved item's stage call, and by an append refused (the item is not in `replacing`) | guard | none / MA11, MA61, M92 | fake crash points |
| S4a-UNREF / -HASHRULE | 2 | an unreferenced present key is not additive; `assets/sub/<hex>.png` is literal | guard | none / MA4, MA5 | real store |
| S4a-BIND / -SIZEKIND | 2 | inlay `meta.id` != ref (T9), bucket size != `plainLen`, a kind the position does not allow (T6): `damaged`/`invalid`; a leaf at a parent's child position is accepted | guard | none / MA6, MA7 | hand-sealed objects via real envelope |
| S4a-DECIDE | 2 | a save injected during the local build: `pre.baseSeq` is the pre-build seq | guard | none / MA3 | real commit |
| S4a-A1C6 | 2 | `pre.omitted` holds this PC's values for asset, inlay and side refs; a target-omitted asset and inlay present locally but unreferenced by local chats are recorded at their local oids (not `null`); unit refs are not recorded; a synced side in neither map is kept and recorded | guard | none / MA16, MA17, MA44 | three profiles; one holds unreferenced copies of the omitted items |
| S4a-SIDEIDS | 2 | `ui-prefs`, `plugin-permissions` and an unknown id in the target side map are ignored and counted | guard | none / MA18 | patched root |
| S4a-E2 | 2 | a held RETURNED for an inlay oid inside a `putAssets` answer during drain: the inlay is re-sealed, root complete | guard | none / S3 M15 (S3-gate2-e.md:25-30) | `syncNativeFake` held answers |
| S4a-PUSHAFTERPULL | 2 | end to end: device A's real `pullRun` over B's T (pushed on A's base R) returns `prepared`; A's `pushSnapshot` then stops `pull-pending`, not `not-fast-forward`; no `pushVerify` or `pushAdvance` in the fake's log; the fake's pending deep-equal | guard | none / MA39b (second killer) | `pushWorld`, real stores, reachable device state |
| S4-RESTORE / ALL-2 | 2 | `restoreClears*`, `rtbRestoreInstall.svelte.test.ts`, store2 frame and rtb suites, S3 suites green | compatibility guard | - | existing |

S4b keeps: S4-ONE, S4-EQ (incl. C6 and the unit half of A-1, B3), S4-OMITPULL, S4-HOLD, S4-HOLDLATE, S4-GUARD,
S4-AUTHBASE, S4-SIDES, S4-INTERRUPT(a-i), S4-SIDEEDIT, S4-INLAYRECHECK, S4-DEL and G-s, plus the post-commit halves of
S4-NOTE, S4-LITERAL, S4-SPLIT, S4-STAGE, S4-NOMIX (Mine is S5) and S4-GRANTS. No PC rows in S4a: D:471 starts them at S4b.
The dev-only entry is named here as `src/ts/drive/sync/devSyncSandbox.ts` (`window.__risuSyncSandbox` only under
`import.meta.env.DEV && isTauri`, synthetic profiles); S4b builds it for D2, D3 and D11.

## Mutants to kill

DESIGN (S4a halves): M12, M13, M26, M31, M37, M42, M47, M51, M59, M60, M63, M65, M92, M95 (absence half), M96 -> rows
above (commit 2; M65 commit 1). M68 moves to S7 with its copy (G1o E7). S4b: M11, M23-M25, M32, M62 (post-commit),
M73-M77, M84-M87, M93, G-s. S3 M15 -> S4a-E2 (commit 2). M66 stays killed by S3-DEDUPE-R (PLAN-S3.md:306; G2o E3).
Each mutant breaks one rule, named by its step, seam line (N) or status arm (T). Mapping mutants (PR2) are applied one
status at a time; a lettered id is one mutant per letter.

| id | commit | breaks | killed by |
|---|---|---|---|
| MA1a | 1 | N2: the refusal removed (`push_begin` begins over a pull pending and clobbers it) | S4a-CLOBBER (arms 1, 2) |
| MA1b | 1 | N2: the refusal placed after the `choice` return, or after precondition 2 | S4a-CLOBBER (arm 1; arm 3 for the second place) |
| MA1c | 1 | N2: the refusal placed before `stop_newer` (a newer view answers `pull-pending` and sets no `stop_writes`) | S4a-CLOBBER (arm 4) |
| MA2 | 1 | N1: a pull pending drops a root-absent push's packs | S4a-PACKS |
| MA3 | 2 | step 1.4: decision `BaseRead` taken after the local build | S4a-DECIDE |
| MA4 | 2 | step 1.6: presence from the referenced-filtered listing | S4a-UNREF |
| MA5 | 2 | step 1.6: `assetKeyOf` in place of `assetOidFromName` | S4a-HASHRULE |
| MA6 | 2 | T9: inlay `meta.id` mismatch mapped to ok | S4a-BIND |
| MA7 | 2 | T6: a bucket size or kind the index refutes mapped to ok | S4a-SIZEKIND |
| MA8 | 2 | T2: `checkReqTokens` `newer` mapped to ok (r7: was "`req` check skipped") | S4-TOONEW |
| MA9 | 1 | N8: stage publish before `sync_file` | S4a-STAGEORDER |
| MA10 | 1 | N8: stage holds plaintext or re-sealed bytes | S4a-STAGE |
| MA11 | 2 | step 2: pending written after the first local write | S4a-ORDER, S4a-CRASH |
| MA12 | 2 | step 3.2: additive asset via `store.write` | S4-SPLIT |
| MA13 | 2 | step 3.2(b): literal post-write hash skipped | S4a-MOVEASSET |
| MA14 | 2 | T0/T7/T8: a too-new leaf stop closes without `discard` | S4-TOONEW (close assertions) |
| MA15 | 1 | N9: orphan stage kept at `pull_begin` | S4a-STAGECLEAN |
| MA16 | 2 | step 1.6: `pre.omitted` missing, or taken from the target | S4a-A1C6 |
| MA17 | 2 | step 1.6: a side in neither map classed replacing | S4a-A1C6 |
| MA18 | 2 | step 1.6: a device-local or unknown side id classified | S4a-SIDEIDS |
| MA19 | 1 | N8: no coalescing, caps exceeded, or a deferred set that differs from the S3 request-order rule; r10: (h) `stage_objects` reads per object (no coalescing), (i) a staging range past 16 MiB or across a gap above 1 MiB | S4-RANGE (h, i: its staging arms) |
| MA20 | 1 | N7/N8: a range failure skips the remaining locations; r10: (e) a staging range failure adds to `bad`, or answers `missing` or `damaged` without the per-oid loop | S4-LOCATIONS, S4a-LOCATE; (e) S4-RANGE (staging fallback arm) |
| MA21 | 1 | N10/N11/T3/T11: reply matched by position only, or a bad free reply, or a probe reply of the wrong length or with an unknown byte, passed through | S4a-REPLY, S4a-FREE, S4a-VEC |
| MA22 | 2 | step 1.6: missing outcome read as ok | S4a-NET |
| MA23 | 1 | N1: `pull_begin` accepted over a pull pending | S4a-PENDING |
| MA24 | - | withdrawn in r7 (ADV C1): `pending_packs` stays push-only, KEPT | - |
| MA25 | 2 | T13: `onLowSpace` answer `cancel` mapped to `continue` | S4a-LOWSPACE |
| MA26 | 2 | step 1.9: estimate drops the stage bytes (or the additive bytes) | S4a-LOWSPACE (free between the two sums) |
| MA27 | 1 | N8: `leaf_head` returns the head before the whole oid is checked, or swaps `missing` and `damaged` | S4a-HEAD |
| MA28 | 2 | T0/T13: low-space check after `pull_begin`, or Cancel closes without `discard` | S4a-LOWSPACE (close assertions) |
| MA29 | 1 | N8: publish renames over an existing final without removing it, or treats a missing final as staged | S4a-REPUBLISH |
| MA30 | 2 | step 1.6/T12: a legacy-only inlay id classed additive, or a failed legacy listing mapped to ok | S4a-LEGACY |
| MA31a-d | 1 | N14/"Persisted format": (a) pull members accepted with unknown fields or past their caps, the `replacing`, `pre.omitted` and `pre.sides` list caps included (r10); (b) the asset-ref bound below `KEY_CAP` (a 4,096-byte asset ref refused); (c) the asset-ref bound above `KEY_CAP` (a 4,097-byte one accepted); (d) the inlay and side ref bound raised to the asset bound (a 1,025-byte inlay ref accepted) | S4a-RECORD |
| MA32 | 2 | T13: `free` taken as the larger of the two values, or `null` read as 0 | S4a-LOWSPACE |
| MA33 | 2 | T8: `frameHeaderStatus` `too-new` mapped to ok (r7: was "header check skipped") | S4-TOONEW |
| MA34 | 2 | T9: the large-inlay head decode's refusal of a non-canonical meta mapped to ok | S4a-BIG |
| MA35 | 2 | step 1.6a rule 1 or 2 skipped (MC-15342) | S4a-KEYS |
| MA36 | 2 | step 3.2: a moved asset not staged, or not appended to `pending.replacing` | S4a-MOVEASSET |
| MA37 | 2 | step 3.2: the asset writer opened under `assets/` instead of the key's folder | S4a-NESTED |
| MA38 | 2 | step 1.6b: the hash-name binding skipped | S4a-HASHBIND |
| MA39a | 1 | TS push: `pull-pending` left out of `STOP_CODES`, so a native `pull-pending` maps to `internal` | S4a-PUSHSTOP (wire arm) |
| MA39b | 1 | TS push: the pending-state gate absent or placed after precondition 2 | S4a-PUSHSTOP (S4a-PUSHAFTERPULL in commit 2) |
| MA40 | 1 | N9: `run_recover` leaves an orphan stage, or deletes the stage a pending pull names | S4a-STAGECLEAN |
| MA41 | 2 | step 1.6: class map or outcome keyed by oid instead of ref | S4a-INVREF |
| MA42 | 2 | T7: `decodeFrame` `too-new` mapped to ok for a leaf at or below the cap (r7: was "`decodeFrame` skipped") | S4-TOONEW |
| MA43 | 1 | N1: `pull_begin` accepted over a present, not verify-failed push pending | S4a-PENDING |
| MA44 | 2 | step 1.6: omitted asset or inlay values taken from the referenced-filtered build | S4a-A1C6 |
| MA45a-d | 2 | T4: (a) `too-new`, (b) `commit-key-unusable`, (c) `no-current-manifest` mapped to ok; (d) the `too-new` stop closes without `discard` | S4a-BASEREAD |
| MA46 | 2 | T2: `checkReqTokens` `damaged` mapped to ok | S4a-REQ |
| MA47 | 2 | T3: a too-new parent mapped to `damaged` (no `discard`) | S4-TOONEW |
| MA48 | 2 | step 1.6a output/T0: key-set stop names only the first key, gives a wrong count, or closes without `discard` | S4a-KEYS |
| MA49 | 1 | N1: a verify-failed push pending's packs dropped at `pull_begin` | S4a-PACKS |
| MA50 | 2 | step 1.9: the low-space ask runs before the record-state refusals | S4a-LOWSPACE |
| MA51 | 2 | step 1.6a rule 3: same-fold pairs not checked (MC-15343) | S4a-KEYSET |
| MA52 | 2 | step 1.6a: the check runs only when the platform is `windows` (or reads any OS input) | S4a-KEYSET (`posix` arm) |
| MA53 | 2 | step 1.6a: only one key of a colliding pair named, or the pair counted as one | S4a-KEYSET |
| MA54 | 2 | step 1.6a `fold`: applied to the last segment only, so a folder-case pair passes | S4a-KEYSET (folder-case arm) |
| MA55 | 2 | step 1.6a: `omittedList` asset refs left out of the key set | S4a-KEYSET (omitted arm) |
| MA56 | 2 | step 1.6a rule 4 skipped (MC-15344) | S4a-KEYSET (`assets/a` + `assets/a/b.png`) |
| MA57 | 2 | step 1.6a rule 4: this PC's listing not consulted, so target-local pairs pass | S4a-KEYSET (both local arms) |
| MA58 | 2 | step 1.6a `fold`: NFC skipped (MC-15345) | S4a-KEYSET (NFC arm) |
| MA59 | 2 | step 1.6a rule 4 compares exact keys, not folded ones | S4a-KEYSET (`assets/A` + `assets/a/b.png`, `posix`) |
| MA60 | 2 | T0/T2: the `req` `newer` stop closes without `discard` | S4-TOONEW (`req` arm, close assertions) |
| MA61 | 2 | steps 3.2, 3.3: a moved item appended before its stage reply | S4a-ORDER, S4a-CRASH (K9) |
| MA62 | 2 | step 3.2(a): the re-check classes a hash-named key by oid, not by size | S4a-MOVEASSET (hash-named arm) |
| MA63 | 2 | step 3.3: a present inlay equal to the target appended to `replacing` | S4-SPLIT (inlay-equal arm) |
| MA64 | 2 | step 3.2: the write loop deduped by oid, so one of two absent refs with one oid is not written | S4a-INVREF (both-absent arm) |
| MA65 | 2 | step 1.6a rule 1 skipped for `omittedList` asset refs | S4a-KEYS (omitted arm) |
| MA66 | 1 | N4: `pull_add_replacing` replaces or duplicates the entry of a ref already in `replacing`, or appends with no pull pending | S4a-PENDING |
| MA67 | 2 | step 1.6a rule 5 skipped, or its `folder` answers dropped (MC-15346) | S4a-KEYFOLDER (empty-folder and temps-only arms) |
| MA68 | 1 | N11: the probe answers a folder `absent` or `file` (an `is_file` or `exists` test in place of the directory test) | S4a-PROBE |
| MA69 | 1 | N11/N13: the probe builds the path without `asset_path`, so a key outside `assets/` or with `..` is probed, not refused | S4a-PROBE |
| MA70 | 2 | step 1.6a rule 5 raised after `pull_begin` (the probe run in step 3, or the stop built from the write failure) | S4a-KEYFOLDER (no `pullBegin`; close assertions) |
| MA71 | 2 | step 1.6a rule 5: the probe set built without the rule-1 filter or the listing filter | S4a-KEYFOLDER (recording arm) |
| MA72 | 1 | N3: `run_recover`'s filter widened to a pull pending (it answers `absent` or `present` for it and resumes the push machine) | S4a-RECOVERPULL |
| MA73 | 2 | T7: `decodeFrame` `damaged` mapped to ok (or to `newer`) for a leaf at or below the cap | S4a-FRAME (a) |
| MA74 | 2 | T8: `frameHeaderStatus` `damaged` mapped to ok (or to `newer`) | S4a-FRAME (b) |
| MA75 | 2 | T3: a parent frame `damaged` mapped to ok (or to `newer`) | S4a-FRAME (c) |
| MA76 | 1 | N1: `pull_begin` accepted over a push pending with `choice` | S4a-PENDING |
| MA77 | 1 | N1: `pull_begin` over an unparsable record writes a fresh record | S4a-PENDING |
| MA78 | 1 | N1: `pull_begin` over a newer view writes | S4a-PENDING |
| MA79 | 1 | N5: `pull_drop` accepted while `committing` | S4a-STAGECLEAN |
| MA80 | 1 | N7: `locate` answers a bad-only oid good | S4a-LOCATE |
| MA81 | 1 | N11: `NotADirectory` answered `io` (the request fails) instead of `absent` | S4a-PROBE (`assets/f.png/x.png`) |
| MA82 | 1 | step 1.6a rule 1/N13: `probeKeyViolation` without the `KEY_CAP` bound | S4a-VEC (key cases), S4a-KEYS (commit 2) |
| MA83a-e | 1 | T1: `pullBeginRefusal` maps (a) a newer view, (b) a damaged record, (c) a pull pending, (d) a push pending with `choice`, (e) a present push pending to ok | S4a-VEC (decisions) |
| MA84 | 2 | T1: step 1.1 skips `pullBeginRefusal`, or runs it after the walk, the listing or the ask | S4a-EARLY |
| MA85 | 2 | T1: a `snapId` that is not an ok root is walked (`targetRootOf` skipped) | S4a-EARLY |
| MA86 | 1 | N14/N11: a wrapper encoder or decoder changes a field's byte order, width or length prefix | S4a-VEC (bodies, replies) |
| MA87 | 2 | T5: a build stop (`PortableError` or the second `RebuildSignal`) mapped to `internal` | S4a-BUILDSTOP |
| MA88 | 2 | T0/T5: a build `newer` closes without `discard` | S4a-BUILDSTOP |
| MA89 | 2 | T12: an unreadable literal or inlay classed equal or additive | S4-LITERAL, S4-SPLIT |
| MA90 | 2 | T15: a `missing` reply in step 3 treated as staged or read | S4-PRECHECK (missing arm) |
| MA91 | 2 | T15: a step-3 asset write failure skipped (the pull returns `prepared`), or the key not named | S4a-WRITEFAIL |
| MA92 | 2 | T3: an authentic object that does not parse treated as an empty node or skipped | S4a-FRAME (d) |
| MA93 | 2 | T6: a bad-only `locate` answer mapped to a read | S4-DAMAGED (bad-only arm) |
| MA94 | 2 | T11: a probe command failure (`io`, `session-gone`) mapped to `internal` or to no stop | S4a-KEYFOLDER |
| MA95 | 1 | N9: the stage cleanup in `pull_begin` runs before N1's refusals (a refused begin over DS12 deletes a stage) | S4a-STAGECLEAN (DS12 arm) |
| MA96 | 2 | T15: a `stage_read` failure mapped to ok (the writer finishes a partial value, or an inlay is written from partial pieces) | S4a-BIG (stage-failure arms) |
| MA97 | 2 | step 3.2: the writer not aborted on a failure before `finish` (its temp left) | S4a-BIG (writer log, no temp) |
| MA98 | 2 | T15: a `stage_read` failure mapped to another stop (`missing`, `damaged`, `internal`), or the key not named | S4a-BIG |
| MA99a-b | 2 | T8: the `leaf_head` reply (a) `missing` or (b) `damaged` mapped to the other code or to `invalid` (for example passed to `frameHeaderStatus` as an empty head) | S4-MISS (a), S4-DAMAGED (b), leaf-above-cap arms |
| MA100 | 1 | N15: a `locate`, `leafHead` or `stageObjects` wrapper sends more than `PULL_OID_BATCH` oids in one request, or joins batch replies out of request order | S4a-REPLY (wrapper batching arm) |
| MA101 | 1 | N4/N5: `pull_add_replacing` or `pull_drop` writes over a newer view (`stop_newer` skipped) | S4a-PENDING, S4a-STAGECLEAN (DS11 arms) |
| MA102 | 2 | N15: a pull's `readObjects` call carries more than `PULL_OID_BATCH` oids | S4a-NET (batching arm) |
| MA103 | 1 | N8: `stage_read` answers a chunk that fails to open, or a file cut inside the chunk, as ok or `missing`, or records the oid in `bad` | S4a-STAGE |
| MA104 | 1 | N11 (r10): `InvalidFilename` answered `io` for the request, or `absent`, instead of 3 for that key | S4a-PROBE (cannot-hold arm) |
| MA105 | 2 | step 1.6a rule 5/T11 (r10): a probe `cannot hold` mapped to no entry, to reason `folder`, or to `internal` | S4a-KEYFOLDER (cannot-hold arm) |
| MA106 | 1 | S1 (r10): `COMMANDS` omits a pull command, so `serialNative` drops it | `pnpm check` (the `Record` type); S4a-SERIAL when present |

Each is shown red by the implementer on its own commit and re-checked at that commit's Gate 2. A survivor needs a written
equivalence argument. Mutants run on a scratch copy outside the repository, never by swapping the repository's working
files (MC-329 as G2-1 E5 cites it).

## Risks and trade-offs

- Leaves are read twice (step 1 check, step 3 stage); leaves above the cap too (`leaf_head`, stage). Rejected: staging in
  step 1 breaks I12; keeping them in memory breaks the memory bound; reading them under S4b's hold lengthens the hold. On an
  online-only client the first read hydrates the pack (D:830).
- A-S4a-6 moves the length and payload CRC check of a leaf above the read cap to S4b's apply (B2). Its header (all
  too-new signals) and its oid are checked in S4a (T8), so I12 holds.
- Staging tree objects and leaves goes beyond D:287's "replacing items" (A-S4a-1). Disk use is about the size of the units
  for a join; the MC-15340 estimate counts it.
- The low-space `free` is the smaller of the two values; when both read it may warn when only one volume is short and never
  misses one. When one read fails, only the other volume is compared, so a short volume whose read failed is missed; both
  failing gives no warning (O-6, T13).
- TS rows run on doubles. PR1 binds each double to Rust through a shared case, but a behaviour with no N line, or a case
  the producer does not exercise, stays unbound; no TS row is evidence of native behaviour, and S4a has no device row. Each
  fake command says what it does not model (N1-N5, N7, N8) and runs only over the decision states its line names.
- MC-15342 consequence (G1o, G1a maintainer notes): one such key in the folder head stops every pull of it on this PC until
  item 18 or a later push without the key. A key that is addressable but not creatable (for example upstream Windows data's
  `assets/<hash>.`, keyRules.ts:18-24) falls under the ruling too, if it ever reaches a root (UNCERTAIN, Premises). Rule 1
  over `omittedList` refs adds no honest stop on the pusher's own platform (step 1.6a rule 1).
- MC-15343 to MC-15345 consequence: a fold pair, or a folded file-folder pair, pushed from a Linux PC stops every pull of
  that head on every desktop, Linux PCs included, where the pair would be harmless; and an honest target-local pair (this
  PC holds a file `assets/a`, the other PC pushed `assets/a/b.png`) stops although no folder data is damaged. The way out
  is item 18 or a later push without the pair. Accepted by the rulings (no OS check; local pairs included). Asset names are
  usually content hashes or UUIDs (keyRules.ts:22-23), so a pair is rare.
- MC-15346 consequence: a target key naming a folder this PC holds with no listed key stops every pull of that head on this
  PC until the folder is removed, item 18, or a later push without the key, although no folder data is damaged. Rare: it
  needs a removed nested local key and a target file named exactly as its folder.
- **Key-set residues** (named limitations under PR4; each is a reading or an extension of a ruling, not a gap in one):
  1. a folder that appears at a key after the probe (another writer between step 1 and step 3): B7;
  2. a key whose ancestor is an unlisted file: a writer-temp-named segment that is not the last one passes rule 1 (the
     create rule reserves the temp pattern for the last segment only, keyRules.ts:109-111; assetKeyParity.json "a temp-like
     name that is not the last segment", accepted), and a dangling link is unlisted (tauriFilesStore.ts:175). The probe
     answers `absent` (`NotADirectory`, N11), and the key's write fails `io` after `pull_begin` (T15) on every resume, so
     its pending pull blocks pushes until it is dropped. MC-15346 names folders only; extending the probe is not planned
     (ADV "Do not"). It needs this PC to hold that exact temp name, or a dangling link, inside `assets/`. Follow-up issue:
     Open items;
  3. a link at the key's path answers `file`, since links are never followed; the write's rename replaces the link on unix
     and is UNCERTAIN on Windows;
  4. the probe answers the volume's own lookup, so on a case-sensitive volume an empty folder `assets/pic.png` does not
     stop a target `assets/Pic.png` (two names there; Open items reading);
  5. inlay keys are not probed (MC-15346 names asset keys; UNCERTAIN whether anything makes a folder under `inlays/`);
  6. the fold residue: `toLowerCase` can differ from a volume's fold on a few non-ASCII letters, for example `\u017F` (long
     s) and `\u0131` (dotless i) keep their own lower form (node: both map to themselves) while NTFS's upcase table is
     believed to map them to `S` and `I` (UNCERTAIN, not traced to a file system's own table). Such a pair would pass the
     check and reach S4b's replacing write on that volume. Rejected: `toUpperCase().toLowerCase()`, which also joins pairs
     that do not differ by letter case (`\u00DF` with `ss`), outside the rulings. NFC joins canonical pairs only; whether a
     volume also joins compatibility forms is UNCERTAIN and outside MC-15345;
  7. Windows reserved device names (`CON`, `NUL`, `COM1`, ...) are not refused by `tauriCreatableViolation`
     (keyRules.ts:128-145). A Linux-pushed `assets/con.png` may pass step 1.6a on a Windows PC and fail at its step-3 write
     after `pull_begin` (UNCERTAIN: not traced through Rust std on Windows; newer Windows releases relax the rule). The gap
     is in the shared key rules, which S4a does not widen (G2o advisory); a key-rules follow-up is the orchestrator's call.
- Probe cost (MC-15346): one metadata call per probed key, no read; INFERRED at about a second per 100k keys on a local
  disk (a few microseconds per call, not measured), measured on the host by D-PROBECOST. A join probes every target asset
  key once per run; a fast-forward pull only the keys this PC lacks.
- The S4a walk keeps bucket items in memory: about 451k items on the maintainer's library (D:923). Acceptable on desktop.
- `bad` is written only at session close (session.rs:233-249). A crash loses it; the next read fails again and re-adds it.
- A bad-only oid stops the pull until Check and repair or a re-upload (D:138); that is the design.
- A legacy-only inlay id is deferred to S4b as replacing; after the commit the boot copy-in skips it (inlayCopy.ts:149-151),
  so the legacy value stays in the old store until its clean-up. Desktop pages rarely hold any legacy entry.
- A large inlay's body is held whole in page memory (inlay limit inlayStore.ts:92), as the push's `readInlayPlain` holds it;
  no regression, and not called streamed.
- **Size** (INFERRED, bottom-up by file; MC-15347 rules about 9,000 with S4a-1 about 3,850 and S4a-2 about 5,150 as the
  figures the 1.5x triggers use, 5,775 / 7,725):
  - S4a-1, about 5,675 bottom-up (1.47 of 3,850; its trigger fires at 1.02 of this bottom-up, so its Gate 2 size check is
    the expected ask):
    - Rust production about 1,515: `pull.rs` 490, `stage.rs` 365, `view.rs` 300, `base.rs` 180, `push.rs` 85, `session.rs`
      35, `lib.rs`, `mod.rs` and `sink_desktop.rs` 60.
    - Rust tests about 2,470: `tests_pull.rs` 680, `tests_stage.rs` 535, `tests_vectors.rs` +380, `tests_view.rs` 380,
      `tests_push.rs` 280 (S4a-CLOBBER, S4a-RECOVERPULL), `tests_base.rs` 210, `tests_session.rs` 5.
    - TS production about 430: `syncNative.ts` 290, `baseRecord.ts` 100, `syncPush.ts` 40.
    - TS test side about 1,260: `syncVectors.json` +470 (generated), fake 275, `syncVectors.test.ts` +270,
      `syncNativePull.test.ts` 140, S4a-PUSHSTOP in `syncPushRows.test.ts` 75, `baseRecord.test.ts` 30.
  - S4a-2, about 5,655 bottom-up (1.10 of 5,150; its trigger fires at 1.37 of this bottom-up):
    - TS production about 2,070: `syncPull.ts` 920, `pullClasses.ts` 720, `pullTree.ts` 250, `syncPush.ts` export
      refactor 80, `inlayPlain.ts` 60, `frame.ts` 40.
    - TS tests about 3,585: `syncPullRows.test.ts` 1,755, `syncPull.test.ts` 930, `pullClasses.test.ts` 700,
      `syncPushRows.test.ts` 100, `inlayPlain.test.ts` 100.
  - Total about 11,330 bottom-up, 1.26 of MC-15347's about 9,000. r8's net over r7's 10,520 is about +810. S4a-1 +610:
    decision states DS1-DS13 with their producers and the generated JSON about +290, S4a-CLOBBER's arms +70, the new Rust
    arms for N4, N5, N8, N9 and N15 about +125, fake mirrors and `failAt` +40, wrapper batching and its tests +60,
    `begin_push` left unchanged -30, other +55. S4a-2 +200: stage-failure and leaf-above-cap arms +130; the writer abort,
    the `stage_read` mapping, `targetRootOf` and read batching +40; the net batching arm +30.
  - Earlier figures (r7's 10,520 and its itemisation; r3 to r6) are in Appendix A.4.
  - Measured (G2-1 MQ1, executed): S4a-1 at its first Gate 2 added 9,620 lines (production 2,083; hand-written tests and
    the fake 4,224; generated `syncVectors.json` 3,313), 6,307 without the JSON, above the 5,775 trigger. MC-15348: the
    generated cases are compacted to the same coverage, under about 1,000 JSON lines for both `s4a` sections (seam
    preamble "Layout"), and S4a continues as one PR with two commits. r10's remediation adds hand-written lines
    (INFERRED, about +450: staging through the planner and its arms about +220, the probe answer on both sides about +80,
    the ref bound and its rows about +60, the compacted producer and consumers about +60, `COMMANDS` and S4a-SERIAL about
    +30) and removes about 2,300 generated lines. The session records the measured counts at the Gate 2 re-check, the
    JSON count with `python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); print(sum(len(json.dumps(x,
    indent=2).splitlines()) for x in (d["rust"]["s4a"], d["ts"]["s4a"])))' src/ts/drive/sync/tests/syncVectors.json`.
  - Causes as S3's (scout-lessons sec. 4): two-language parity (now explicit as shared cases and decision states), the
    per-ref matrix, crash rows, streaming staging, coalesced reads, test depth at least production. S3 landed at 1.46-1.9
    times its plan; the per-commit 1.5x check is the guard. Neither trigger fires on the estimate, but S4a-1 has almost no
    headroom; the plan-level growth past 9,000 is an Open item for the orchestrator.

## Leftovers

- E-2: in S4a-2 (S4a-E2), test-only.
- E-3: in S4a-2, a wording fix in the same test file (syncPushRows.test.ts:626-631).
- E-4, in S4a-1 for touched files: the `encode_hashes` doc space (push.rs), the `decode_base` doc order (base.rs) and the
  trailing newline in push.rs.
- E-4 to S6: verify memory wording, the R3/R5/R6 arms, owner-encoding pinning in both byte orders, E3-1 to E3-4.
- E-4 to S5: E1 (begin with `choice`) and E5 (`keep` prepare); plus the S5 obligations above.

## DESIGN amendments (design choices, not rulings)

- A-S4a-1: the stage also holds the target's tree objects and fetched leaves, sealed. S4b reads no folder after step 3.
- A-S4a-2: `pre.omitted` carries the A-1 values for asset, inlay and side refs, from the full local listings; the unit half
  is S4b's, under the hold (B3).
- A-S4a-3: `locate` checks kind and size against the index; inlay plaintext is bound to its id; a hash-named asset key is
  bound to its name oid.
- A-S4a-4: target side ids outside the synced list are ignored and counted.
- A-S4a-5: a pull pending over a root-absent or verify-failed push pending takes over its packs (N1).
- A-S4a-6: a leaf above `READ_OBJECT_CAP` is header- and oid-checked in step 1; its length and payload CRC at S4b's apply.
- A-S4a-7: an inlay id listed in the legacy store and absent from the app store is replacing with `preOid: null`.
- A-S4a-8: every run's recovery reclaims stage dirs no pending pull names (D:115 "the next run"; N9).

## Failure scenarios for Gate 1

F1, the oid used as ref identity in classes or outcomes (S3 class A). F2, the push clobbering a pending pull, or reporting
it as `internal`. F3, I12 broken by staging before the leaf check, or by a too-new parent closing without `discard`. F4, an
additive write replacing a key that appeared, or a moved item missing from `replacing`. F5, an unreferenced present key
overwritten. F6, a lying bucket (size, kind, inlay id, hash-name binding, asset key) steering a write. F7, the decision read
taken after the build. F8, a damaged stop promising a repair. F9, the stage holding plaintext or not synced before its
append. F10, a crashed push's packs lost to GC through the pull pending. F11, page memory on a join (64 MiB replies;
streamed large assets; a large inlay held whole). F12, additive keys swept after a reload (accepted, D:837, given B4). F13,
the low-space Cancel or the key-set stop leaving a write (pending, stage delete, `bad`) behind. F14, a too-new leaf above the
read cap reaching step 2. F15, a legacy-only inlay shadowed by an additive write. F16, a stage rename-over on Windows. F17, a
nested key admitted by the key check and refused by the writer. F18, an orphan stage that only a pull reclaims. F19
(MC-15343 to MC-15345), two target asset keys equal under the fold, or a folded file-folder pair (target-target or
target-local), admitted (or admitted on Linux only), so one name on some volume is written or replaced for two refs, or a
write fails after the pending pull is durable. F20 (G2o N1), a new stop placed where no reachable state reaches it, with a
row that passes only on an unreal fixture. F21 (MC-15346), a target asset key naming an unlisted folder under `assets/`
admitted by step 1, so its write fails after the pending pull is durable; or the probe resolving a page-sent key outside
`assets/`. F22 (G3o S1, ADV RC1), a TS row that passes on a double Rust contradicts (a fake `recover` that resumes a pull
pending, a wrapper that encodes a body Rust parses otherwise). F23 (G3a F1, ADV RC4), a non-ok status mapped to ok while
every "skipped" mutant dies (a damaged frame staged and later committed). F24 (G4a F1), a step-3 stream failure
that finishes a partial value, or leaves an unaborted writer temp no sweep removes. F25 (G4o S1), a seam line or a fake
mirror written against a helper (`begin_push`) instead of the command's own order (`preconditions` first), so a shared
case cannot pass as planned.

## Resolved rulings

All Kind: product ruling (Agents/mc/sync4a.md). Where each is applied:
- **MC-15340** (:5-10): the low-space ask, last in step 1: step 1.9, T13, P8, S4a-LOWSPACE, MA25, MA26, MA28, MA32, MA50.
- **MC-15341** (:12-17): one PR, two commits, a Gate 2 with a size check each: "Expected files".
- **MC-15342** (:19-24): step 1.6a rules 1-2, T10, P11, S4a-KEYS, MA35, MA48, MA65, MA82; with reading 4, rule 5's
  `cannot hold` entries, T11, P22, S4a-PROBE, S4a-KEYFOLDER, MA104, MA105.
- **MC-15343** (:26-31) and **MC-15345** (:40-45): step 1.6a rule 3 and `fold`, P16, S4a-KEYSET, MA51-MA55, MA58.
- **MC-15344** (:33-38): step 1.6a rule 4, P17, S4a-KEYSET, MA56, MA57, MA59.
- **MC-15346** (:47-52): step 1.6a rule 5, N11, N12, T11, B7, P18, S4a-PROBE, S4a-KEYFOLDER, D-PROBECOST, MA67-MA71, MA81,
  MA94, F21. Rejected by the ruling: a named known limitation.
- **MC-15347** (:54-59): the size check and triggers ("Expected files"), Risks "Size".
- **MC-15348** (:61-66): the generated `s4a` vector sections compacted to the same coverage before the S4a-1 Gate 2
  re-check, and S4a continues as one PR with two commits: seam preamble "Layout", S4a-VEC, Risks "Size".
- Designer readings settled earlier: "target asset keys" = the bucket asset keys plus the `omittedList` asset refs, and
  MC-15344's "another target key" and MC-15346's "target asset key" are read over the same set; r5 OI-1 resolved as read in
  r6 (MC-15342 covers any asset key the target holds, Agents/mc/sync4a.md:23).
- Orchestrator readings, accepted 2026-12-23 (readings, not rulings; recorded here at the orchestrator's direction):
  1. a target asset key over `KEY_CAP` is a key this PC cannot store under MC-15342: reason `store`, `damaged`/`key`, named
     (step 1.6a rule 1, N13, P11);
  2. the run-start crash recovery and the own-tip closure check of a pull-only run (D 4.12, D 4.13) belong to S5's Sync run;
     S4a's `pullRun` keeps refusing a present push pending with `order` (T1; S5 obligation W7).
  3. a step-3 `stage_read` failure (`missing`, `damaged` or command `io`) stops `io` naming the key or inlay id and adds
     nothing to `bad`: `missing` and `damaged` describe folder data (D 5.2.3's copy names the pushing device, D:378-381),
     and a stage file is this PC's own copy, verified against its oid when it was staged (step 3.1). Applied in T15, step
     3.2, P21, S4a-BIG, MA96-MA98. Recorded after G5o answered the G4a F1 rebuttal ACCEPTED.
  4. (r10, the orchestrator's remediation decision (d) for G2-1 E4) a key whose probe answers ENAMETOOLONG, or the
     platform's equivalent, is a key this PC cannot store under MC-15342: the probe answers it per key (`cannot hold`,
     N11) instead of failing the request with `io`, and step 1.6a rule 5 names it with reason `store` (T11, P22,
     S4a-PROBE, S4a-KEYFOLDER, MA104, MA105).
- Orchestrator remediation decisions for G2-1, 2026-12-23 (routing and design within the rulings, not rulings): (a)
  `syncSession.ts` joins S4a-1 and `COMMANDS` lists the nine pull commands; (b) the record's asset-ref bound is raised to
  `KEY_CAP`, inlay and side refs keeping 1,024; (c) staging follows the planner, with per-pack coalescing, chunk-wise
  verification and the per-oid fallback; (d) reading 4 above; (e) the MC-15348 compaction; (f) G2-1 E1 to E3 applied, E3
  by modelling the envelope length in the fake.
## Finding dispositions (r10; S4a-1 Gate 2 round 1: G2-1 [REJECT] on the S4a-1 diff)

The orchestrator's remediation decisions (a) to (f) (Resolved rulings) direct each closure. No finding is an OPEN PRODUCT
QUESTION or REBUTTED. Gate 1 dispositions are in Appendix A.2.
- G2-1 S1 (plan-level): ADDRESSED, decision (a). Expected files moves `syncSession.ts` into S4a-1 (its `COMMANDS` lists the
  nine pull commands) and out of "Read-only for both", with the optional `syncSession.test.ts`; row S4a-SERIAL
  (optional); MA106. Closure: `pnpm check` reports 0 errors. Observed in r10's read: the worktree's `syncSession.ts`
  already lists the nine (uncommitted).
- G2-1 S2 (plan-level): ADDRESSED, decision (b), the closure's option (i). "Persisted format" bounds an asset ref at
  `KEY_CAP` (inlay and side refs keep 1,024, with their source bounds); N4 names the shape refusal `io` (the closure's
  "the `io` docs name the ref-bound refusal", kept as the code answers today); N13; N15's `limits` carry `assetRefCap` and
  `refCap` and TS asserts `KEY_CAP <= assetRefCap`; S4a-RECORD's 4,096/4,097-byte rows; MA31b-d; P23.
- G2-1 S3: ADDRESSED, decision (c). "Reads coalesced per pack" (Staging; `leaf_head` stated as conforming, G2-1's own
  note); step 3.1; N8; S4-RANGE's staging arms, a recording-sink row MA19 (h, i) fails; MA20e.
- G2-1 E1: ADDRESSED, decision (f). S4a-RECORD carries the `pre.sides` list-cap case beside the replacing and omitted
  cases; MA31a names the three list caps.
- G2-1 E2: ADDRESSED, decision (f). Expected files (r10 remediation) names the `stage.rs` header comment and its
  `allow(dead_code)`.
- G2-1 E3: ADDRESSED, decision (f), modelled: N7's fake column gives `len` as the envelope length; S4a-VEC compares it with
  Rust's `replies.locate` at the writer's `chunkSize`. S4a-2's S4a-LOWSPACE then computes stage bytes from it (step 1.9).
- G2-1 E4: ADDRESSED, decision (d), reading 4. N11's answer 3; step 1.6a rule 5; T11's row; Stop reachability;
  Invariants; P22; the S4a-PROBE and S4a-KEYFOLDER arms; MA104, MA105. This is the plan-level change to N11 that G2-1 E4
  names; it adds no rule beyond MC-15342 (PR4: a ruling engaged by the orchestrator, not a new one).
- G2-1 E5: d2's deviations 6 and 7: ADDRESSED as amendments to N10 and N8, checked against pull.rs (`free_under` and
  `free_pair`; `run_stage_objects` and `stage_all`, which read no record). The mutant practice: ADDRESSED in the "Mutants
  to kill" footer. The MC-329 hand-back table is the implementer brief's (Open items).
- G2-1 MQ1: answered by MC-15348, decision (e): seam preamble "Layout", S4a-VEC, Risks "Size".
- G2-1 A1 to A4 (advisory): not adopted in r10, since none was directed and none changes a failure; listed for the
  orchestrator under Open items.
- Also recorded from G2-1's evidence: S4a-CLOBBER arms 1 and 2 DEMONSTRATED (Evidence 3); N9's failure outcome traced
  ("Contracts checked").

## Premises

### Premise check (PR3): cited lines in files S4a edits

KEPT: the cited behaviour holds after S4a. CHANGED: S4a edits it, and the plan relies on the new behaviour only.

| file:line | premise | r8 (r9 rows marked) |
|---|---|---|
| push.rs:1100-1105, :1116-1137 | `stopped_by` sets `stop_writes` on `newer`; `run_begin` loads the record and calls `preconditions` before the push machine (:1131, :1136) | KEPT (N2 sits inside `preconditions`) |
| push.rs:1209-1215, :1256-1272 | `parse_root_body` (`rts` above 1 is newer); `stop_newer`: the record's state, then a newer view | KEPT (N1-N5 call `stop_newer`) |
| push.rs:1279-1314 | `preconditions`: `stop_newer`, the `choice` return, precondition 2, needs-choice | CHANGED: N2's refusal after `stop_newer`, before the `choice` return; the rest KEPT |
| push.rs:1582-1590, :1607, :1611, :1615 | `run_recover`: `stop_newer`, the phase `order`; the `kind == "push"` filter; the count from the filtered pending; the presence test | KEPT (C1, N3) |
| push.rs:1591-1596 | `run_recover` runs `cleanup_tables` and `cleanup_own_temps` after its newer check | CHANGED: stage cleanup added after them (N9) |
| push.rs:1560-1569 | `RecoverReply` fields | CHANGED: `stagesRemoved` added |
| push.rs:59, :816-821 | `KEY_CAP` 4,096; `asset_path` = `addressable_violation` + `guarded_asset_path` | CHANGED visibility only (`pub(crate)`); values and behaviour KEPT |
| push.rs:919-941, :991-1002, :1004-1010, :1016-1024, :1053-1058, :1484-1495, :1802-1820 | request key cap; `BaseLog::parsed` record states; `BaseLog::commit`; `BaseLog::begin` calls `begin_push`; `fail_verify`; `run_verify_with` reads `pending_packs`; the hash-assets command shape | KEPT |
| base.rs:223-239 | `begin_push` clobbers a non-push pending | KEPT: unchanged, and unreachable over a pull pending through `push_begin` (N2) |
| base.rs:130-151, :187-215 | `Pending.rest`; `valid_for` | CHANGED: typed pull members, validated |
| base.rs:44, :321, :424-431, :537-560 | `BASE_READ_CAP`; `advance` refuses a non-push pending; the write bound; `cleanup_tables` only over a parsed record | KEPT |
| base.rs:537-578 | `cleanup_tables` and `cleanup_own_temps` count only removed entries and go on (a failed `read_dir` 0, a failed remove not counted) | KEPT (r9; N9 follows them) |
| push.rs:1652-1658, :1721 | `base_read` reads the real table file; `run_begin` gets `now_ms()` from its command | KEPT (r9; the S4a-VEC record comparison) |
| session.rs:44-67 | `SessionCode` | CHANGED: `PullPending` added |
| session.rs:133-140, :233-249, :251-262, :316-333 | `usable_base`; `persist_view_state`; `pending_packs` push-only; the close writes only a dirty record | KEPT |
| view.rs:500-560 | `read_objects_within` | CHANGED: planner; wire and order KEPT |
| view.rs:42-46, :239-242, :587-590, :763 | caps; `seen` of damaged roots; the `parse_oids` cap; `run_need` reads `pending_packs` | KEPT |
| sink_desktop.rs:112-125 | `free_bytes_of` | CHANGED visibility only |
| tests_session.rs:463-498 | close with and without `discard` over a dirty record | KEPT (N6 pin) |
| tests_session.rs:510-520 | the wire-code list | CHANGED: `pull-pending` added |
| tests_push.rs:1727-1731 | `preconditions` unit arms | KEPT; S4a-CLOBBER adds arms beside them |
| tests_vectors.rs:1-6; syncVectors.test.ts:2-8 | producer/consumer rule, `SYNC_VECTORS_WRITE` | KEPT; new sections follow it |
| syncPush.ts:49-56 | `STOP_CODES` | CHANGED: `pull-pending` added |
| syncPush.ts:362-401 | `pushInSession` order | CHANGED: the pending-state gate after recovery |
| syncPush.ts:374-377, :396-402 | precondition 1 before `recover`; preconditions 2 and 4 before `pushBegin` | KEPT |
| syncPush.ts:489-573 | `buildAll` | CHANGED structure only (`buildLocal`, `localOidOf` exported); behaviour KEPT |
| syncPush.ts:244-262, :274-310, :404-437, :505-507, :521-529, :1007-1008 | `recoverPending`; the run frame (every `newer` discards) and `stopOf`; table rule and rebuild loop; filters and omissions; the push's low-space ask | KEPT |
| syncNative.ts:182-183, :406 | `RecoverReply` fields; the `readObjects` wrapper does not split | CHANGED: `stagesRemoved`; the split KEPT absent (N15 batches at the pull's calls) |
| baseRecord.ts:23-24; :79-100 | `PendingSummary.kind`; `parsePending` | KEPT; CHANGED: pull members (N14) |
| syncNativeFake.ts:59-67, :430-455, :458-472 | `FakePending.kind: 'push'`; `recover` with no kind filter and no view check; `pushBegin` begins over any pending | CHANGED: the mirrors N1-N5 |
| syncNativeFake.ts:69-73, :137, :170, :217-235, :248-256, :332-334, :357-368, :381-389, :876 | `FakeRecord` fields; the `closes` log; `crashAt`; `call` runs `onCall` first; `usableRecord`; `sessionClose`; `readObjects`; `baseRead` record states; `pushWorld` | KEPT; `failAt` added beside `crashAt` |
| syncNativeFake.ts:107-109, :156, :360, :391-404, :416 | one location per object; `readRequests` and its push in `readObjects`; `baseRead`'s table from its own `tables` map; `startedAt: 1` | KEPT (r9; E1-E3) |
| frame.ts:53-91 | `decodeFrame` statuses | CHANGED structure only (`frameHeaderStatus` extracted); every status KEPT (S4a-FRAMEHEAD) |
| inlayPlain.ts:65-96 | `decodeInlayPlain` | CHANGED structure only (`decodeInlayHead`) |
| lib.rs:1164-1192 | sync_folder registration | CHANGED: new commands |
| syncSession.ts:33-53 | `COMMANDS` keys build `serialNative`'s wrapper | CHANGED (r10): the nine pull commands listed |
| base.rs `REF_CAP`, `ref_valid`, `Pending::valid`, `add_replacing` (S4a-1 code) | one 1,024-byte bound for every ref; an entry failing it answers `io` | CHANGED (r10): asset refs at `KEY_CAP`; the `io` answer KEPT and named (N4) |
| pull.rs `probe_of`, `stage_all` (S4a-1 code) | `InvalidFilename` is `io` for the request; staging per object | CHANGED (r10): answer 3; staging through the planner |
| pull.rs `free_under`, `free_pair`, `run_stage_objects` (S4a-1 code) | nearest existing ancestor; no record read | KEPT (r10; now stated in N10 and N8) |
| syncNativeFake.ts `locate` (S4a-1 code) | `len` equal to `plainLen` | CHANGED (r10): the envelope length |

Files read but not edited (chunked_io.rs including `abort_chunk_with` :200-211, app_fs.rs, asset_batch.rs,
durable_write.rs, tauriFilesStore.ts, keyRules.ts, contract.ts including `abort` :94-95, globalApi.svelte.ts:591-593,
syncView.ts:36, :170-199, snapshotRoot.ts:249-261, tests_view.rs:237-247 and the rest of "Read-only for both") keep every
cited line.

### PR1 check of the seam lines r8 touched (designer, against syncNativeFake.ts at ab25a6f20)

The question for each line: does the fake really behave as the line claims? A grep of syncNativeFake.ts finds 0 matches
for `pullBegin`, `pullAddReplacing`, `pullDrop`, `locate`, `leafHead`, `stageObjects`, `stageRead`, `failAt`,
`not-fast-forward` and `needs-choice`, so those mirrors are new S4a-1 code and their columns are specifications.
- N1: the new fake `pullBegin` builds on `pullBeginRefusal`, the fake's record states (`baseRead`, :381-389) and its view
  state (`newerIndex` and root states, :341-355). Holds as specified.
- N2: today's `pushBegin` (:458-472) checks the phase, `usableRecord` (:248-256: `newer`, `base-damaged`) and the view's
  `newer`, then begins over any pending; it has no precondition 2 or 4. The line claims exactly that plus the new refusal.
  Holds.
- N3: today's `recover` (:430-455) checks `recordNewer` and `recordDamaged`, then classifies any pending; it has no view
  check and no kind filter, and answers both counts 0. The line claims these and the three additions. Holds.
- N4, N5: new; `committing` and the writer bound are stated as not modelled. Holds as specified.
- N7, N8: new; they follow `readObjects` (:357-368: `missing` when absent, `damaged` for the `damaged` set). `call` runs
  `onCall` before the command (:217-219), so a row can drop an object between `locate` and `leafHead`. Holds.
- N9, N12: new (the fake's stage-dir set; the store wrapper). Hold as specified.
- N15: makes no fake claim. Holds.
- Session codes and injection: `call` throws `session-gone` for a stale token (:226-228); `crashAt` (:170) throws a
  `CrashError`, not a code, so `failAt` is new. Holds.

### REOPENED in r8 (designer read, 2026-12-23, worktree RisuTanium-sync4a at ab25a6f20, no tracked change; untracked plan, rulings, verdicts and ADV only)

- push.rs:1100-1140 (`stopped_by`, `BeginReply`, `run_begin`), :1250-1320 (`stop_newer`, `preconditions`), :1540-1640
  (`RecoverReply`, `run_recover`), :985-1030 (`BaseLog::parsed`, `commit`, `begin`); a grep for callers of
  `preconditions(`, `run_begin` and `machine.begin` (production: push.rs:1131, :1136, :1721 only).
- base.rs:200-260 (`valid_for` pending rule, `begin_push`, `add_pack`), :349-358 (`BaseState`), :537-560
  (`cleanup_tables`); session.rs:133-140 (`usable_base`); tests_push.rs:1727-1731; tests_session.rs:502-520.
- syncNativeFake.ts:40-145, :160-480 and the grep above; syncPush.ts:44-62, :240-262, :270-312, :355-405;
  syncView.ts:30-75, :160-203, :242-277; snapshotRoot.ts:245-262; syncNative.ts:398-412.
- view.rs:40-48, :580-595; contract.ts:70-100; globalApi.svelte.ts:575-598; chunked_io.rs:200-215; keyRules.ts (grep of
  length rules: :29-30, :52, :140-141); tests_view.rs:224-254 (a newer root sealed by the real envelope).
- DESIGN.md:374-398 (D 5.2, 5.3); S4a-gate1-r4-opus.md, S4a-gate1-r4-adv.md and S4a-advisor-r1.md in full;
  Agents/mc/sync4a.md.

### REOPENED in r9 (designer read, 2026-12-23, same worktree at ab25a6f20, no tracked change)

- S4a-gate1-r5-opus.md in full; push.rs:1574-1630 (`run_recover`), :1648-1660 (`base_read` table), :1715-1725
  (`run_begin`'s `now_ms()`); base.rs:537-578 (`cleanup_tables`, `cleanup_own_temps`); tauriFilesStore.ts:320-337 (`has`);
  syncNativeFake.ts:55-75, :105-110, :378-425 and a grep of `readRequests` (:156, :360); DESIGN.md:618-619, :754-757.

### REOPENED in r10 (designer read, 2026-12-23, worktree RisuTanium-sync4a at ab25a6f20 with S4a-1 uncommitted)

- S4a-gate2-1-r1.md and S4a-impl-d2.md in full; Agents/mc/sync4a.md:54-66 (MC-15347, MC-15348).
- syncSession.ts:1-95 (`COMMANDS`, `serialNative`, `withSyncSession`); base.rs:61-63 (`PULL_LIST_CAP`, `REF_CAP`),
  :230-295 (`ref_valid`, `Pending::valid`), :464 (`add_replacing`'s check); pull.rs:1-390 (`run_pull_begin`,
  `run_pull_add_replacing`, `stage_all`, `run_stage_objects`, `free_under`, `free_pair`, `parse_probe_keys`, `probe_of`);
  stage.rs:1-40 and its function list; view.rs:57-59 (`RANGE_GAP`, `RANGE_MAX`), :521-559 (`plan_ranges`, `tried_order`,
  `read_order`); envelope.rs:33-40, :106-118 (`SALT_LEN`, `TAG_LEN`, `chunk_count`, `obj_len`); push.rs:60 (`KEY_CAP`).
- syncNative.ts:247-262, :602-609 (`ProbeAnswer`, `decodeProbe`); syncNativeFake.ts:275-278, :700-715, :775-776;
  inlayKeys.ts:15-50 (`MAX_ENCODED_ID_LENGTH`); keyRules.ts:29-30, :51-52, :136-141; syncSides.ts:19.
- tests_base.rs:600-631 (the ref and list-cap rows); tests_vectors.rs:751-863, :954-994 (the probe producer, `limits`,
  the `ts.s4a` consumer); the committed syncVectors.json surveyed with Python (`rust.s4a`: decisions 2,374 printed lines,
  folderCases 165, replies 122, limits 5; `ts.s4a`: keyCases 602, bodies 36, limits 5).
- Executed (scratch, outside the repository): a rustc 1.99.1 program calling `std::fs::symlink_metadata` on this Linux
  host answers `ErrorKind::InvalidFilename` (os error 36, ENAMETOOLONG) for `<dir>/assets/` plus 4,089 bytes and for a
  256-byte segment. The Windows mapping is INFERRED, not run.

### Inherited and uncertain

- Every other premise is INHERITED from the r1-r7 reads (Appendix A.4) and the r8 and r9 reads above, not re-read in r10.
- UNCERTAIN (open, bounded): Rust std `fs::rename` replace semantics on Windows (the plan does not depend on it); whether
  production `deps.inlays.ids()` lists legacy-only ids (`pre.omitted` uses the same source as the post-pull build); whether
  an addressable-not-creatable key such as `assets/<hash>.` can reach a root; the largest leaf kind a real library
  produces; the probe's time per key (D-PROBECOST); the NTFS fold and Windows device names (Risks residues 6, 7); the line
  count of the generated `s4a` vector sections (Risks "Size"); whether DS1-DS13's Rust producers need more test rig than
  two device records over one MemSink (the r5 UNCERTAIN, Appendix A.4, applied to Rust). r10: which Windows error codes std
  maps to `InvalidFilename`, and whether Windows long-path handling makes such a lookup succeed (then the probe answers 0
  or 1 and the write route decides); the compacted sections' line count until generated. N9's failure outcome is traced
  (G2-1).

## Open items

- No OPEN PRODUCT QUESTION. No new ruling is proposed.
- MC-15346 reading (kept from r6; Kind if ruled: product ruling): "names a folder ... on this PC" is read as the volume's own
  lookup of the key's path, so the probe folds case or normalization only where the volume does; the alternative, a
  directory walk of the whole asset tree compared under the MC-15345 fold, is not recommended.
- MC-15342 reading (kept from r6): "before any write" is read as the MC-15340 Cancel is read: the key-set stop closes with
  `discard` (T0). If read as local data only, the stop may persist `bad` like other `damaged` stops; MA48's `discard` half
  is then dropped.
- Follow-up issue (PR4; the designer cannot file it): Risks "Key-set residues" (2), a key whose ancestor is an unlisted
  file, fails its write after `pull_begin` on every resume and blocks pushes until the pull pending is dropped. The
  orchestrator files it (or folds it into the key-rules follow-up of residue 7) and names it in the PR.
- Size (information for the orchestrator): r8's bottom-up is about 11,330 against MC-15347's about 9,000 (1.26). Neither
  per-commit trigger fires on the estimate (S4a-1 about 5,675 against 5,775; S4a-2 about 5,655 against 7,725), so
  MC-15347's shape and checkpoints stand. S4a-1's headroom is 1.02 of its bottom-up, so its Gate 2 size check is the
  expected ask, not a regression (G4a E3).
- Gate standing: G5o returned [EDITORIAL] on r8 and the orchestrator records Gate 1 as passed at round 5; r9 applied the
  editorials. r10 amends the plan for G2-1 at the orchestrator's direction; S4a-1's Gate 2 round 2 checks the
  remediation against r10. Whether r10's amendments get their own plan check first is the orchestrator's routing.
- r10 observation (not a finding): `stage_objects` reads no record and no view `newer` (pull.rs `run_stage_objects`). In
  S4a every call follows `pull_begin` in the same session, whose `stop_newer` ran first. Stated in N8; no change proposed.
- G2-1 advisories (orchestrator's call): A1 (the Rust `ts.s4a` consumer asserts decoded values, not only parsing) and A3
  (one object-key derivation, `envelope::object_key` made `pub(crate)`) fit the S4a-1 remediation if chosen; A2 (the
  stage's parent directories are not flushed) and A4 (stages of a folder this PC no longer binds) are follow-up
  candidates.
- Hand-back format (G2-1 E5, MC-329): the implementer briefs ask for the met / not met / amendment-requested table.
- Appendix A may move to a companion file at the orchestrator's choice (ADV R3); the designer writes only this plan file.
- O-3 (senior-advisor on the record format): closed; G1o agrees none is needed (device-local, transient, unfrozen until S7,
  MC-011).
- O-5 (design point, resolved by the designer from source): unit refs are not recorded in S4a's `pre.omitted` and move to
  S4b (B3). (1) No S4a or S4b consumer of a leaf-oid list: the state digest holds units only through `manifestOid`
  (localState.ts:58-66), and the post-pull manifest cannot be predicted from leaf oids because parents are re-encoded with
  omitted refs removed and refs carry `[oid, len, crc]` (portable.ts:200-232). (2) The A-1 hazard does not exist for units:
  every unit change is a store2 commit that moves `seq` (commit.ts:22,679), and S4b stops on any `seq` change since
  `pre.baseSeq` (rtbRestoreHold.ts:150-158). Kind: design choice, not a ruling.
- O-6 (error behaviour on code precedent): free space unknown on both directories gives no ask (step 1.9, T13). Kept.
- Location survey needed: none.

## Appendix A: history (not specification)

Nothing in this appendix is a rule of the plan. It keeps each revision's own words (r6's and r7's), so ids and figures
here are theirs (for example MA24, MA1 and MA39 before their split, the dirty-record precondition, the 9,235- and
10,520-line bottom-ups); where they differ from the sections above, the sections above apply.

### A.0 Section map, r7 to r8 (PR3)

| r7 section | r8 place | behaviour change in r8 |
|---|---|---|
| Header revision note | header (shortened) | history to Appendix A; G4o/G4a; ADV's repository path |
| Summary | same | N1-N15; decision states; r8 sizes |
| Plan rules | same | none |
| Requirements and scope; obligations | same | W7 cites accepted reading 2 |
| Step 1.1 | same | `pullBeginRefusal(read, view)`; the `snapId` lookup is `targetRootOf` |
| Step 1.6a | same | rule 1 cites accepted reading 1 |
| Step 3.2, 3.3 | same | the chunk loop; the writer's `abort()` on every failure before `finish` |
| Rust commands; TS push changed | same | N2 lives in `preconditions`, before precondition 2 |
| Native seam contract | same | preamble: decision cases, session codes, failure injection; N1-N5, N7-N9 and N12-N14 restated; N15 and "Decision states" DS1-DS13 new |
| Status tables | same | T1 `targetRootOf` row; T8 TS arms; T15 `stage_read` and pass-through rows; T16 cites MA39b |
| Stop reachability | same | N2 row corrected; `stage_read` row |
| Expected files | same | `begin_push` unchanged; `preconditions`; `tests_session.rs`; `PULL_OID_BATCH`; `failAt`; mutant lists |
| Durable write order | same | K4 wording |
| Invariants | same | the request caps cite N15 |
| Acceptance scenarios | same | P3 extended; P21 new |
| Required tests | same | the store wrapper's `abort`; "Reachable device state" names DS1-DS13 and the pre-fix writer; rows S4a-CLOBBER, S4a-PUSHSTOP, S4a-PENDING, S4a-VEC, S4a-STAGE, S4a-STAGECLEAN, S4a-LOCATE, S4a-HEAD, S4a-REPLY/-NET, S4-MISS, S4-DAMAGED, S4a-BIG, S4a-KEYS |
| Mutants to kill | same | MA1 split into MA1a-c, MA39 into MA39a-b; MA27 widened; MA85 reworded; MA95-MA103 new |
| Risks and trade-offs | same | the doubles note; size |
| Failure scenarios | same | F24, F25 |
| Resolved rulings | same | orchestrator readings 1 and 2, accepted |
| Finding dispositions (r7) | A.2 | none |
| (none) | Finding dispositions (r8) | new |
| Premises | same | premise check rows; "PR1 check"; r8 reads; the r7 read list to A.4 |
| Open items | same | readings 1 and 2 to Resolved; reading 3 added; ADV location resolved; gate standing |
| Gate history | A.3 | none |

### A.0b Section map, r6 to r7 (r7 text)

| r6 section | r7 place | behaviour change in r7 |
|---|---|---|
| Header revision notes r3-r6 | A.1 | none |
| Summary | Summary (shortened) | none |
| What r5 reconsidered | A.1 | none |
| (none) | Plan rules | new: PR1-PR4 |
| Requirements and scope; S4a/S4b boundary; B1-B8; S5, S7 obligations | same | B2 also names the length check; B7 reworded (G3o E1); B8 cites N4; S5 obligations add W7; S6 obligation added (C1) |
| Step 0 | same | none |
| Step 1.1 | same | the refusals run through `pullBeginRefusal` (C3); statuses moved to T1 |
| Steps 1.2-1.5 | same | statuses moved to T2-T5 |
| Step 1.6a | same | rule 1 adds `KEY_CAP` (G3o E2); rule 5's wire and Rust text moved to N11, the folder facts to N12 |
| Steps 1.6b-1.9 | same | statuses moved to T6-T13; the probe-cost figure moved to Risks |
| Step 2 | same | refusals and hand-on moved to N1, cleanup to N9 |
| Step 3 | same | reply statuses moved to T15; the stage reply to N8 |
| Reads coalesced per pack | same | none |
| Rust commands | same (shorter) | the `pending_packs` and `run_recover` widening withdrawn (C1); each command cites its N line |
| TS push changed | same | "why after recovery" cites N3 |
| Outcomes | same | states the native-code map once |
| (none) | Native seam contract, Status tables | new (PR1, PR2) |
| Stop reachability | same | first row cites N3; T ids; a step-3 write-failure row |
| Commits | Expected files | file, row and mutant lists updated; size moved to Risks |
| Persisted format | same | the pending pull's `packs` named (N1) |
| Durable write order | same | K0/K0b cite T0; K1, K9, K11 cite N9, N4 |
| Invariants and compatibility | same | statements cite step, N and T ids; Security gains the link note (G3o advisory) |
| Acceptance scenarios | same | P4 and P11 reworded; P13 adds recovery `none`; P19, P20 new |
| Required tests | same | "Close assertions" replace the dirty-record precondition (C2); "Store wrapper" cites N12; "Shared cases"; rows S4a-RECOVERPULL, S4a-VEC, S4a-EARLY, S4a-FRAME, S4a-BUILDSTOP, S4a-WRITEFAIL new; arms added to S4a-PACKS, S4a-PENDING, S4a-STAGECLEAN, S4a-LOCATE, S4a-PROBE, S4a-PUSHSTOP, S4a-LOWSPACE, S4-DAMAGED, S4-TOONEW, S4a-BASEREAD, S4-LITERAL, S4-SPLIT, S4a-KEYS, S4a-KEYFOLDER, S4-PRECHECK, S4a-PUSHAFTERPULL |
| Mutants to kill | same | MA24 withdrawn; MA8, MA33, MA42, MA45 redefined; each row names its rule id; MA72-MA94 new |
| Risks and trade-offs | same | low-space wording (G3a E2); double-binding risk; residues gathered under "Key-set residues"; size |
| Leftovers, DESIGN amendments, Failure scenarios | same | A-S4a-6 names the length check; F22, F23 new |
| Resolved rulings | same (shorter) | none |
| Finding dispositions (r5), (r3) | A.2 | none |
| Gate history | Gate history (r7 entry) and A.3 | none |
| Premises (dated lists) | Premises (premise check, r7 reads) and A.4 | none |
| Open items | same | readings 1 and 2, the follow-up issue, size, ADV location added |

### A.1 Revision notes r3-r6 and "What r5 reconsidered" (r6 text)

r3 answered Gate 1 round 1 (both REJECT); r4 applied MC-15343. r5 answers Gate 1 round 2 (G2o and G2a, both REJECT on r4):
the push's `pull-pending` stop moves before precondition 2 with a reachable fixture (G2o N1, G2a F1), and step 1.6a becomes
one key-set check that applies MC-15342 to MC-15345 (G2o N2: file-versus-folder keys, target and local; NFC in the fold).
Every editorial is applied. This is the second consecutive substantive reject round: "What r5 reconsidered" names the
mechanism changes; "Finding dispositions (r5)" and "Gate history" answer every finding.
r6 applies MC-15346 and MC-15347 only, on the orchestrator's brief (no new Gate 1 verdict is an input; r5 was not reviewed):
a native folder probe in step 1.6a (rule 5) stops a target asset key that names an unlisted folder under `assets/` before
`pull_begin` (OQ-4 closed); MC-15347 is recorded against the size line and the 1.5x triggers; OI-1 is resolved as read.

Both round-2 substantive findings came from one habit: r3 and r4 added each new rule as a patch next to an existing step,
checked against the rule's own words, not against the structure that makes it hold or the state that makes it reachable.
r5 changes the mechanism in three places and keeps the rest:
- **Keys: one structural question instead of per-rule passes.** r3 added the store rule and r4 a whole-key case rule; G2o
  N2 found a third collision neither covered. r5 asks one question, "can this PC's file system hold the target's asset keys
  beside the keys it already holds", over one folded path model (G2o "Simpler path", adopted). The store rule, same-fold
  pairs and file-versus-folder pairs are properties of that model, computed in one pass over target and local keys. What
  the model cannot see (a folder with no listed key) is named as its residue (OQ-4), not discovered at a write. (r6:
  MC-15346 closes the residue with a native probe, rule 5 of step 1.6a.)
- **Stops: placed in the run order and checked against reachability.** r4 put the push's `pull-pending` check "beside
  precondition 4" without asking which state reaches it. r5 states the push's order as D 4.12 gives it (record, recovery,
  pending-state gate, then classification) and audits every stop this plan adds against the state that produces it and the
  earlier checks that could shadow it ("Stop reachability", under Approach).
- **Fixtures: device state built by its producer.** MC-329 was applied to folder formats only; the PUSHSTOP row's "fake with
  a pull pending" let an unreal state pass. r5 extends it: a row over a pending record builds it through the command that
  produces it, over a folder that command could have met ("Reachable device state", Required tests), and the push over a
  pull pending also runs end to end in S4a-2 (S4a-PUSHAFTERPULL).
- **Kept:** the TS/Rust split, the stage, the additive phase and the two commits. Neither round-2 report substantiates a
  structural cause for a rewrite (G2o: "No rewrite would remove N1 or N2"; G2a: none found), so there is no "Rewrite
  alternative" section.

### A.2 Finding dispositions of Gate 1 rounds 1 to 5 (r6 to r9 text)

#### Finding dispositions (r9; Gate 1 round 5: G5o [EDITORIAL] on r8) (r9 text)

No finding is an OPEN PRODUCT QUESTION or REBUTTED; G5o answered r8's one rebuttal (G4a F1's expected codes) ACCEPTED.
Earlier rounds' dispositions are in Appendix A.2.
- G5o E1: ADDRESSED. The seam preamble, "Decision states" and S4a-VEC compare the record as the `base_read` summary
  without `startedAt` and `table` (Rust's `startedAt` is the command's `now`, push.rs:1721; the fake's is fixed at 1,
  syncNativeFake.ts:416; the fake's `table` comes from its own `tables` map, :391-404); no decision answer depends on
  either. DS5 `pullDrop` reads "ok: pending cleared; no stage dir".
- G5o E2: ADDRESSED. Step 1.1, P20 and S4a-EARLY say "no read beyond `readView`'s own closure reads" (S4a-EARLY: the
  fake's `readRequests` equal those `readView` made). MA84 stays killable: the step-1.3 walk repeats the same oids and adds
  requests.
- G5o E3: ADDRESSED. S4-LOCATIONS is Rust only (commit 1) and says why; S4-DAMAGED's main arm no longer asserts `bad` and
  names the Rust rows that do; M65 is a commit 1 mutant only.
- G5o E4: ADDRESSED. Steps 3.2 and 3.3 state that a rejected re-check `has(key)` or `has(meta)` stops as the write failure
  does; T15's asset and inlay write rows carry it, with the left-out reason. N9 states its failure outcome on the
  `cleanup_tables` and `cleanup_own_temps` precedent (base.rs:537-578, REOPENED in r9): not counted, the command goes on,
  tried again at the next run; marked UNCERTAIN until the implementation is traced, with its left-out reason.
- G5o orchestrator item (reading 3): recorded under "Resolved rulings" as accepted reading 3, at the orchestrator's
  direction; removed from Open items; T15 cites it there.
- G5o "Simpler path": none found; no rewrite.

#### Finding dispositions (r8; Gate 1 round 4: G4o REJECT, G4a REJECT, both on r7) (r8 text)

No finding is an OPEN PRODUCT QUESTION. One part of G4a F1 (its expected stop codes) is REBUTTED with source; the next
round answers it ACCEPTED or NOT ACCEPTED. Earlier rounds' dispositions are in Appendix A.2.
- G4o S1 (substantive): ADDRESSED. What Rust answers (push.rs:1131, :1279-1314): `run_begin` runs `preconditions` before
  the push machine. Without `choice`, precondition 2 answers `not-fast-forward` in every pull-pending state in which T is a
  tip other than the base, and passes where the base is the single ok tip (T removed or its root damaged) or, with no base,
  where no root exists; with `choice` only `stop_newer` runs. Closure:
  - (a) N2 places the refusal inside `preconditions`, right after `stop_newer` (G4o's advisory variant, with `newer` kept
    first for I12), and states the answer by input; `begin_push` is unchanged, so base.rs:223-239 is KEPT and no
    `BaseFile`-level refusal exists.
  - (b) S4a-CLOBBER arms 1 (DS4 with `choice`) and 2 (DS6 without) are red on ab25a6f20 by the clobber; arm 3 pins the
    place before precondition 2 and arm 4 the place after `stop_newer`; arm 5, the `preconditions` unit arm, takes the r7
    `BaseFile` arm's place, because the rule no longer lives in `BaseFile`. The pre-fix run builds the pull pending with the
    `BaseFile` writer, since ab25a6f20 has no `pull_begin`. The "Stop reachability" N2 row is corrected; MA1 is split
    into MA1a-c.
  - (c) "Decision states" DS1-DS13 gives Rust's answer to each command over each state and the states each fake command
    runs over, with the reason for each exclusion. The N2 and N3 mirror columns say what the fake does today
    (syncNativeFake.ts:430-455, :458-472), what S4a-1 adds (the N2 refusal; the view's `newer` check, the push filter and N9
    in `recover`) and what it does not model (preconditions 2 and 4; the phase `order`; the table and temp counts).
  - (d) Premise check: push.rs:1116-1137 and :1256-1272 KEPT, :1279-1314 CHANGED, base.rs:223-239 KEPT. The same check is
    applied to every other line r8 touched ("PR1 check", Premises); it changed N1 (the `stop_newer` order, the `snapId`
    lookup left to TS as `targetRootOf`), N4 and N5 (`stop_newer` first; record states; what the fake does not model), N7
    (the fake ignores `damaged`), N8, N9 and N12.
- G4o E1: ADDRESSED. N9 runs only after the command's refusals, over a missing or parsed v1 record, judged on the record
  before the command's own write; S4a-STAGECLEAN DS12 and DS13 arms; MA95.
- G4o E2: ADDRESSED. T15 pass-through row for `io`, `busy` and `session-gone` of `read_objects`, `stage_objects`,
  `stage_read` and `pull_add_replacing`, with T1's reason; an open writer is aborted first.
- G4o E3: ADDRESSED. N15: the `parse_oids` cap, `PULL_OID_BATCH` (512) in the three wrappers, and the pull's own
  `readObjects` calls batched at it; S4a-REPLY wrapper and net arms; Rust over-cap arms in S4a-LOCATE, S4a-HEAD and
  S4a-STAGE; `rust.s4a.limits`; MA100, MA102.
- G4o advisory (the refusal first in `run_begin`): ADOPTED as above, placed after `stop_newer` inside `preconditions`.
- G4o "Simpler path": agreed, no rewrite.
- G4a F1 (substantive): ADDRESSED.
  - (1) T15 `stage_read` row (statuses `missing`, `damaged`, command `io`; outcome, ordinary close, arm, MA96-MA98); N8
    states the statuses and S4a-STAGE pins their Rust shapes in commit 1 (MA103).
  - (2) Step 3.2: every failure after `openWriter` and before `finish` aborts the writer (contract.ts:94-95; natively
    `abort_chunk_with` removes the temp, chunked_io.rs:200-211, now in N12 and the store wrapper). S4a-BIG asserts
    `abort` and no `finish`, no temp, the key absent and the pending pull durable, for an asset and an inlay; that `bad`
    stays unchanged is Rust's (N8, S4a-STAGE); P21.
  - (3) T8 row 1 has TS arms in S4-MISS and S4-DAMAGED and mutants MA99a-b; the `bad` half stays Rust's (S4a-HEAD).
  - REBUTTED in part: G4a's expected codes (`missing` -> `missing`, an authentication failure -> `damaged`/`unreadable`).
    Source: D 5.2.3 (D:378-380) gives `missing` and `damaged` copy that names the pushing device and asks it to re-upload
    or to run Check and repair, and `bad` holds folder locations. A stage file is this PC's own copy, verified against the
    folder when it was staged, so its failure is a local `io` naming the key, as T15's write failure is, and adds nothing
    to `bad`. Reading 3 (Open items) puts this to the orchestrator.
- G4a E1: ADDRESSED with G4o E3.
- G4a E2: ADDRESSED. S4a-KEYS builds `assets/` and 17 segments of 240 `a` joined by `/`, 4,103 bytes; N13's cases of 4,096
  and 4,097 bytes are built exactly.
- G4a E3: ADDRESSED. S4a-1's Gate 2 size ask is the expected outcome (Risks "Size", Open items). ADV now sits at
  Agents/stages/410/S4a-advisor-r1.md, and the plan cites it there.
- G4a advisories: no Windows junction probe row (optional and UNCERTAIN; PR4); no `rust-version` pin (CI uses stable,
  rust-check.yml:66; noted for the implementer).
- Orchestrator readings (brief, 2026-12-23): reading 1 (`KEY_CAP` under MC-15342) and reading 2 (the run-start recovery of
  a pull-only run is S5's; S4a refuses with `order`) are recorded under "Resolved rulings" as accepted readings, not
  rulings.

#### Finding dispositions (r7; Gate 1 round 3: G3o REJECT, G3a REJECT, both on r6; ADV on r6)

Every finding is ADDRESSED; none is REBUTTED, and none is an OPEN PRODUCT QUESTION. Two readings ADV leaves with the
orchestrator are in Open items. Earlier rounds' dispositions are in Appendix A.2.
- G3o S1 (substantive): ADDRESSED by ADV C1 rather than by G3o's alternative: the `pending_packs` and `run_recover`
  widening is withdrawn (no S4a consumer, ADV "Missed insight" 2), MA24 is withdrawn, and the packs stay in the record (N1,
  MA2, MA49; S6 obligation). N3 states `run_recover` over a pull pending (cleanup, then `none`, push machine idle, no
  verify); S4a-RECOVERPULL pins it in Rust over a present and an absent target; MA72 ("filter widened to pull") is red
  under it in commit 1; the fake `recover` answers `none` (N3 mirror, bound by S4a-VEC). S4a-PACKS no longer says
  "recovery count them". The premise push.rs:1607 is KEPT in the premise check.
- G3o E1: ADDRESSED. B7 covers only a folder that appears after the probe; the ancestor-file case is Risks "Key-set
  residues" (2), answered from source (keyRules.ts:109-111, tauriFilesStore.ts:175): such a segment passes rule 1, the
  probe answers `absent`, the write fails `io` on every resume. Named limitation under PR4; follow-up issue in Open items.
- G3o E2 / G3a E1: ADDRESSED. Rule 1 includes the `KEY_CAP` bound (step 1.6a rule 1), so such a key is named `store`, not
  probed; N13 states the full acceptance relation and S4a-VEC checks it; S4a-KEYS arm and P11 (count 5); MA82. ADV marks
  the `store` reading as the orchestrator's (Open items).
- G3o E3: ADDRESSED. S4a-PUSHSTOP and S4a-PUSHAFTERPULL assert no `pushVerify` or `pushAdvance` in the fake's log, and
  S4a-PUSHSTOP that `recover` answered `none`.
- G3o advisories: the link-in-ancestor reasoning is in Invariants "Security"; `io::ErrorKind::NotADirectory` is settled by
  the CI toolchain (`dtolnay/rust-toolchain@stable`, rust-check.yml:66; stable since Rust 1.83) and MA81 pins its mapping.
- G3a F1 (substantive): ADDRESSED as an R2 table, not as three arms: T3, T7 and T8 map every frame status; S4a-FRAME
  hand-seals arms (a) small leaf, (b) large leaf header, (c) parent, plus (d) an unparsable authentic object (ADV W6);
  MA73-MA75 and MA92. The large-leaf route reaches only header reasons (frame.ts:57-71); length and payload CRC are B2's.
  MA8, MA33 and MA42 are redefined as mapping mutants.
- G3a E2: ADDRESSED. Risks: "when both read"; the one-null case is stated as a miss, matching T13 and S4a-LOWSPACE.
- G3a E3: ADDRESSED. N11 and N14: the probe body is a `ts.s4a.bodies` vector decoded by Rust's parser, and the reply a
  `rust.s4a.replies` vector decoded by the wrapper (S4a-VEC, MA86).
- G3a advisory (a second location for a tree object in the dirty-record precondition): moot; ADV C2 withdraws the
  precondition.
- G3o and G3a "Simpler path": none; ADV agrees.
- ADV R1-R4: ADOPTED as PR1-PR4, with "Native seam contract" (N1-N14), "Status tables" (T0-T16), the premise check and
  Appendix A.
- ADV C1: ADOPTED (above). C2: ADOPTED ("Close assertions"; N6 pinned by tests_session.rs:463-498, both arms, so no new
  Rust row, ADV next investigation 1). C3: ADOPTED (`pullBeginRefusal`, one classifier driven by `rust.s4a.decisions`; the
  fake `pullBegin` calls it).
- ADV sweep, COMPLETE over W1-W7: W1 by C2. W2 by T1, S4a-EARLY, P20, MA83a-e, MA84, MA85. W3 by N14 and S4a-VEC. W4 by N4,
  N5, MA79 and the fake mirrors bound by S4a-VEC. W5 by C1. W6 by T3 (d), T5 and S4a-BUILDSTOP (`newer` discards, T0),
  T11 (`session-gone`), T12 (`preOid: null` arms), T6 (bad-only arm), T15 (`missing` arm, S4a-WRITEFAIL), MA87-MA94. W7 by
  the S5 obligation and Open items reading 2.
- ADV next investigations: 1 answered (tests_session.rs:480-498 dirties through `seen`, both arms, so C2 needs no new Rust
  row); 2 answered by D 4 step 3 (D:309) and the S5 row (D:481): S5's Sync run, S4a keeps `order` (reading 2); 3 answered
  from source in N13 (no difference apart from `KEY_CAP`), checked by S4a-VEC at implementation; 4 answered:
  assetKeyParity.test.ts pins the page's Android write rules against `put_batch_with` (assetKeyParity.test.ts:1-46,
  asset_batch.rs:1803-1826), not the desktop probe guard, so S4a reuses its keys in `ts.s4a.keyCases` and does not edit it.
- ADV "Do not": r7 is not a patch list (the r6 sentences behind S1 are removed at their origin and each behaviour is stated
  once); nothing is emulated without an N line; no rule is added to step 1.6a beyond the `KEY_CAP` bound G3o E2 and G3a E1
  ask for inside rule 1; `run_recover`'s filter is not widened; the plan is not re-drafted (sections keep their r6 order and
  text apart from the edits Appendix A.0 lists); Gate 1 and the PR are not split.

#### Finding dispositions (r5; Gate 1 round 2: G2o REJECT, G2a REJECT, both on r4)

All ADDRESSED unless marked. None REBUTTED. No OPEN PRODUCT QUESTION comes from a finding; OQ-4 was the residue G2o named,
settled by MC-15346 and applied in r6.
- G2o N1 / G2a F1 (substantive): ADDRESSED. "TS push changed": the pending-state gate sits after recovery and before
  precondition 2; "Stop reachability"; P13 rewritten; S4a-PUSHSTOP builds the pull pending over a folder holding its
  target as the tip (and a join arm); S4a-PUSHAFTERPULL runs it end to end in S4a-2; MA39 widened to "placed after
  precondition 2".
- G2o N2 (substantive): ADDRESSED. Step 1.6a is one key-set check (rules 1-4) over the bucket keys, the `omittedList` asset
  refs and this PC's full listing, with `fold` per MC-15345 and file-versus-folder pairs per MC-15344; P16, P17,
  S4a-KEYSET, MA56-MA59. G2o's maintainer question 1 is answered by MC-15344 (same stop, same fold). The residue G2o allowed
  as a named limitation (a folder with no listed key) was OQ-4 and B7; r6 closes it per MC-15346 (step 1.6a rule 5, P18,
  S4a-PROBE, S4a-KEYFOLDER, MA67-MA71), and B7 now covers only a folder that appears after the probe.
- G2o E1: ADDRESSED. Step 3.2(a) re-checks by the step 1.6 rule; S4a-MOVEASSET hash-named arm; MA62.
- G2o E2: ADDRESSED. Fixtures: the `req` arm dirties `seen` through a damaged root; MA60 on S4-TOONEW.
- G2o E3: ADDRESSED. M66 stays killed by S3-DEDUPE-R (PLAN-S3.md:306); S4-DAMAGED no longer lists it and says why its push
  half is not built.
- G2o E4: ADDRESSED. "Rust commands": every push run, and every pull that reaches `pull_begin`.
- G2a E1: ADDRESSED. Stage reply before append stated in steps 3.2 and 3.3; MA61 on S4a-ORDER and S4a-CRASH (K9).
- G2a E2: ADDRESSED. Step 3.3: an inlay equal at its re-check is skipped (MA63, S4-SPLIT arm); the lock covers the
  re-check and the `preOid` read only, and staging runs after it is released.
- G2a E3: ADDRESSED. S4a-INVREF both-absent arm, P15, MA64.
- G2a E4: ADDRESSED. The store rule applies to `omittedList` asset refs (step 1.6a rule 1, P11, S4a-KEYS omitted arm,
  MA65; OI-1, resolved as read in r6); size reconciled and re-derived bottom-up (Risks "Size"), ruled by MC-15347.
- G2o advisory (Windows reserved device names): recorded in Risks, UNCERTAIN; not adopted (shared key rules).
- G2o advisory (`pull_add_replacing` over a ref already in `replacing`): adopted: "Rust commands", B8, S4a-PENDING, MA66.
- G2o "Simpler path" (one key-set function over a path model): adopted ("What r5 reconsidered"). G2a "Simpler path": none.
- G2a advisory (the MC-15340 ask can wait while saves move `seq`): noted, no change; S4b stops on the `seq` change, which
  the design accepts for the additive phase.

#### Finding dispositions (revision r3; Gate 1 round 1: G1o REJECT, G1a REJECT)

All findings ADDRESSED unless marked. None REBUTTED. The one OPEN PRODUCT QUESTION r3 raised from a G1a advisory (OQ-3)
is settled by MC-15343 and applied in r4 (below).
- G1o S1 / G1a F3(c): ADDRESSED. Step 3.2 "Moved asset" (both routes), K9, P7, S4a-MOVEASSET, MA36 (MA13 moved there).
- G1o S2 / G1a F1: ADDRESSED. Writer opened in the key's folder (step 3.2), folder-rule store wrapper, S4a-NESTED, MA37.
- G1o S3 / G1a F2: ADDRESSED. Step 1.6b, INV-REF-PULL, A-S4a-3, P12, S4a-HASHBIND, MA38.
- G1o S4: ADDRESSED. Dirty-record precondition named for S4-TOONEW, S4a-LOWSPACE, S4a-KEYS and S4a-BASEREAD; MA14, MA28,
  MA45, MA47, MA48 rely on it.
- G1o S5 (and G1a advisory "push over a pull pending"): ADDRESSED. `SessionCode::PullPending`, `STOP_CODES`, early stop,
  S4a-PUSHSTOP, MA39, in S4a-1.
- G1o S6: ADDRESSED. `run_recover` stage cleanup, `stagesRemoved`, K11, A-S4a-8, P14, S4a-STAGECLEAN, MA40.
- G1a F3(a): ADDRESSED. S4a-INVREF, MA41, P15.
- G1a F3(b): ADDRESSED. MA42 on S4-TOONEW's small-leaf case.
- G1a F3(d): ADDRESSED. `order` case in S4a-PENDING, MA43.
- G1a F4: ADDRESSED. `pre.omitted` from the full listings via `localOidOf`; S4a-A1C6 fixture; MA44.
- G1a advisory (case aliasing): ADDRESSED in r4 by MC-15343: step 1.6a case-fold check, P16, S4a-KEYCASE, MA51-MA55.
- Editorial: G1o E1 (step 2 "Record size"; S4a-RECORD), E2 / G1a F5 (run frame, boundary), E3 (step 1.4, S4a-BASEREAD,
  MA45), E4 (S5 obligations), E5 (packs handed on, MA49), E6 (step 1.2, S4a-REQ, MA46), E7 (S4-DAMAGED reworded; M68 to S7),
  E8 (B4), E9 (step 1.3, MA47); G1a F6 (step 3.3 memory note, Risks, F11).

### A.3 Gate history, Gate 1 rounds 1 to 5, S4a-1 Gate 2 round 1 and revisions r4 to r10

Gate 1 round 1 (2026-12-22): opus-reviewer G1o [REJECT], adversarial G1a [REJECT], both on r2. Round count: 1 substantive
reject round (two reviewers in one round).
- G1o S1: closed, moved-asset stage and append (step 3.2, MA36).
- G1o S2: closed, writer in the key's folder (step 3.2, MA37).
- G1o S3: closed, hash-name binding (step 1.6b, MA38).
- G1o S4: closed, dirty-record precondition in the fixtures section.
- G1o S5: closed, `pull-pending` push stop (S4a-1, MA39).
- G1o S6: closed, `run_recover` reclaims orphan stages (MA40).
- G1o E1: closed, writer bound stated, over-cap row in S4a-RECORD.
- G1o E2: closed, `pullRun` frame and boundary text.
- G1o E3: closed, step 1.4 mapping, MA45.
- G1o E4: closed, recorded as an S5 obligation.
- G1o E5: closed, packs handed on for a verify-failed push pending, MA49.
- G1o E6: closed, step 1.2 mapping, MA46.
- G1o E7: closed, S4-DAMAGED reworded, M68 moved to S7.
- G1o E8: closed, S4b obligation B4.
- G1o E9: closed, step 1.3 parent too-new -> `newer`, MA47.
- G1o advisory (early record refusals): adopted, step 1.1, MA50.
- G1o advisory (planner deferral and range failures): adopted, "Reads coalesced per pack", MA19 widened.
- G1o advisory (`buildLocal` table and `RebuildSignal`): adopted, step 1.5; S4b obligation B5.
- G1o O-5 / G1a advisory O-5: closed by the designer, unit refs dropped from `pre.omitted` (Open items O-5).
- G1o O-3: agreed by G1o; closed. G1o O-6: agreed by G1o; kept on precedent.
- G1o / G1a OQ-2: closed by MC-15342.
- G1a F1: closed with G1o S2. G1a F2: closed with G1o S3.
- G1a F3(a): closed, S4a-INVREF, MA41. F3(b): closed, MA42. F3(c): closed with G1o S1. F3(d): closed, MA43.
- G1a F4: closed, full-listing A-1 values, MA44.
- G1a F5: closed with G1o E2. G1a F6: closed, wording.
- G1a advisory (case aliasing): raised as OQ-3 (product) in r3; closed by MC-15343 (2026-12-23), applied in r4.
- G1a advisory (estimate omits S4b replacing writes): recorded as an S7 copy obligation; MC-15340 fixes the formula.
- G1o and G1a "Simpler path": no rewrite substantiated (both say none found beyond O-5 and S2, both applied). No rewrite
  alternative section.

Revision r4 (2026-12-23, designer): applies MC-15343 only, on the orchestrator's brief; no new Gate 1 verdict was an input.
Round count unchanged: 1 substantive reject round. Changed: header, Summary 4, 6-8, scope, S4b obligation B6 withdrawn, S7
obligations, step 1.6a, Commits (S4a-2 list and size check), Invariants, P16, S4a-KEYCASE, MA51-MA55, Risks, F19, Resolved
rulings, Finding dispositions, Premises, Open items. The plan's Gate 1 standing after r4 is the orchestrator's routing.

Gate 1 round 2 (2026-12-23): opus-reviewer G2o [REJECT], adversarial G2a [REJECT], both on r4. Round count: 2 consecutive
substantive reject rounds; a third requires advisor escalation before a fourth revision (AGENTS.md, gates).
- G2o N1: closed, pending-state gate before precondition 2, reachable fixture, S4a-PUSHAFTERPULL, MA39 widened.
- G2a F1: closed with G2o N1.
- G2o N2: closed, key-set check applying MC-15344 and MC-15345, P17, S4a-KEYSET, MA56-MA59; residue as OQ-4 and B7 (r6: closed by MC-15346).
- G2o E1: closed, step 3.2(a) uses the step 1.6 rule, MA62.
- G2o E2: closed, `req` arm dirty through `seen`, MA60.
- G2o E3: closed, M66 left with S3-DEDUPE-R.
- G2o E4: closed, wording.
- G2a E1: closed, stage-before-append stated, MA61.
- G2a E2: closed, inlay equal skip (MA63), lock scope stated.
- G2a E3: closed, INVREF both-absent arm, MA64.
- G2a E4: closed, store rule over omitted refs (MA65, OI-1), size reconciled bottom-up.
- G2o maintainer question 1: answered by MC-15344 (2026-12-23); MC-15345 added the NFC fold.
- G2o advisories: device names to Risks (not adopted); duplicate-append rule adopted (B8, MA66).
- G2o "Simpler path": adopted. G2a "Simpler path": none. No rewrite alternative section.
- Designer Open items of r4 (target asset key set; NFC): moved to Resolved rulings.

Revision r5 (2026-12-23, designer): the mechanism changes are in "What r5 reconsidered". Changed: header, Summary, What r5
reconsidered, scope, B7, B8, S7 obligations, step 1.6a, step 3.2, step 3.3, Rust commands, TS push, Stop reachability,
Commits (sizes, mutant lists), Invariants, P11, P13, P15-P17, Fixtures, rows, mutants MA39 and MA51-MA66, Risks, F19-F20,
Resolved rulings, dispositions, Premises, Open items.

Revision r6 (2026-12-23, designer): applies MC-15346 and MC-15347 only, on the orchestrator's brief; no new Gate 1 verdict
was an input and r5 had not been reviewed. No new round: the count stays at 2 consecutive substantive reject rounds (round
2, on r4). Changed: STATUS line (PLAN READY), header, Summary 2 and 5-7, What r5 reconsidered (one note), scope, B7, S7
obligations, step 1.6a (inputs, rule 5, mechanism, why a probe), Rust commands, Stop reachability, Commits (files, rows,
mutants, size check), K0/K0b, Invariants (I12 line, I1 line, key set, security), P18, Fixtures (folder model), rows
S4a-PROBE, D-PROBECOST, S4a-KEYFOLDER, S4a-REPLY, mutants MA21, MA67-MA71, Risks (MC-15346 consequence and residue, probe
cost, size), F21, Resolved rulings (MC-15346, MC-15347, OI-1), dispositions (notes only), Premises, Open items (OQ-4, OI-1,
OI-2 removed; one reading added). The plan's Gate 1 standing after r6 is the orchestrator's routing.

Gate 1 round 3 (2026-12-23): opus-reviewer G3o [REJECT], adversarial G3a [REJECT], both on r6 (r5 and r6 reviewed for the
first time). Round count: 3 consecutive substantive reject rounds (round 1 on r2, round 2 on r4, round 3 on r6). The
senior-advisor escalation that AGENTS.md and gates.md:100 require before a fourth revision was done (ADV, 2026-12-23,
patch path, no rewrite).

Revision r7 (2026-12-23, designer, under ADV's direction; inputs ADV, G3o, G3a, the plan r6 and MC-15340 to MC-15347):
- ADV directions applied: R1 as PR1, "Native seam contract" N1-N14 and row S4a-VEC; R2 as PR2, "Status tables" T0-T16,
  MA8/MA33/MA42/MA45 redefined as mapping mutants and MA72-MA94 added; R3 as PR3, the premise check, Appendix A with its
  section map A.0; R4 as PR4. C1: the `pending_packs` and `run_recover` widening and MA24 withdrawn, S6 obligation added.
  C2: "Close assertions" replace the dirty-record precondition. C3: one classifier `pullBeginRefusal`.
- Round 3 closures: G3o S1 (C1, N3, S4a-RECOVERPULL, MA72, fake `recover` mirror); G3o E1 (B7, residue 2); G3o E2 and G3a
  E1 (rule 1 `KEY_CAP`, N13, S4a-KEYS, P11, MA82); G3o E3 (S4a-PUSHSTOP, S4a-PUSHAFTERPULL); G3a F1 (T3/T7/T8, S4a-FRAME,
  P19, MA73-MA75); G3a E2 (Risks low space); G3a E3 (N11, N14, S4a-VEC, MA86).
- Sweep closures: W1 (C2); W2 (T1, S4a-EARLY, P20, MA83-MA85); W3 (N14, S4a-VEC); W4 (N4, N5, MA79); W5 (C1); W6 (T3, T5,
  T6, T11, T12, T15; S4a-BUILDSTOP, S4a-WRITEFAIL; MA87-MA94); W7 (S5 obligation, Open items reading 2).
- Editorials applied: G3o E1-E3, G3a E1-E3, G3o advisories (Security link note, NotADirectory).
- Self-consistency check: every changed term (`pending_packs`, `run_recover`, `recover filter`, MA24, `KEY_CAP`, dirty-record
  precondition, "never misses", B7, `pullBeginRefusal`, N and T ids, MA72-MA94) was grepped across the spec part; Appendix A
  keeps r6's words as history.
- The plan's Gate 1 standing after r7 is the orchestrator's routing.

Gate 1 round 4 (2026-12-23): opus-reviewer G4o [REJECT] (S1, E1-E3), adversarial G4a [REJECT] (F1, E1-E3), both on r7.
Round count: 4 consecutive substantive reject rounds (round 1 on r2, round 2 on r4, round 3 on r6, round 4 on r7). The
advisor escalation was done before r7; whether a second advisor pass is needed is the orchestrator's routing (G4o).

Revision r8 (2026-12-23, designer; inputs G4o, G4a, ADV, the plan r7, MC-15340 to MC-15347 and the orchestrator's accepted
readings 1 and 2):
- G4o S1: N2 in `preconditions` after `stop_newer`; S4a-CLOBBER arms 1-5 with the pre-fix `BaseFile` writer; "Decision
  states" DS1-DS13 with per-command case lists and exclusions; N2 and N3 mirrors stated against syncNativeFake.ts source;
  premise check rows; MA1a-c.
- G4o E1 (N9 order, DS12, MA95); E2 (T15 pass-through row); E3 (N15, `PULL_OID_BATCH`, `rust.s4a.limits`, MA100, MA102).
- G4a F1: T15 `stage_read` row, the step 3.2 abort, N8 statuses, N12 `abort`, S4a-BIG stage-failure arms, S4-MISS and
  S4-DAMAGED leaf-above-cap arms, P21, MA96-MA99, MA103; the expected codes REBUTTED in part (reading 3). G4a E1 with G4o
  E3; E2 (exact key construction); E3 (size noted; ADV location resolved).
- Self-consistency: every changed term (`begin_push`, `preconditions`, N1-N15, DS ids, `pullBeginRefusal`,
  `targetRootOf`, `stage_read`, `abort`, `PULL_OID_BATCH`, `failAt`, MA1, MA39, MA95-MA103, readings 1-3, sizes) was
  grepped across the spec part; Appendix A keeps r6's and r7's words as history.
- The plan's Gate 1 standing after r8 is the orchestrator's routing.

Gate 1 round 5 (2026-12-23): opus-reviewer G5o [EDITORIAL] (E1-E4; one orchestrator item, reading 3) on r8, a closure
check of rounds 1-4: every substantive finding closed against source, the G4a F1 rebuttal ACCEPTED, no new substantive
finding, no maintainer question, no simpler path. Gate 1 passed (orchestrator's brief).

Revision r9 (2026-12-23, designer; inputs G5o, the plan r8 and the orchestrator's direction to record reading 3):
applies E1-E4 and records reading 3; nothing substantive. Changed: STATUS line, header, step 1.1 (wording), steps 3.2 and
3.3 (`has` rejection), the seam preamble (record comparison), N9 (failure outcome), "Decision states" (comparison, DS5),
T15 (two rows, the reading 3 citation), P20, Expected files (S4-LOCATIONS), rows S4-LOCATIONS, S4a-VEC, S4a-EARLY and
S4-DAMAGED, the DESIGN mutant line (M65), Resolved rulings (reading 3), Finding dispositions (r9; r8's to A.2), Premises
(r9 rows and reads), Open items (reading 3 removed; gate standing).

S4a-1 Gate 2 round 1 (2026-12-23): opus-reviewer G2-1 [REJECT] (S1-S3; E1-E5; MQ1; A1-A4) on the uncommitted S4a-1 diff;
S1 and S2 plan-level. S4a-CLOBBER's pre-fix run DEMONSTRATED (arms 1, 2). MC-15348 answered MQ1.

Revision r10 (2026-12-23, designer; inputs G2-1, d2, the plan r9, MC-15348 and the orchestrator's remediation decisions
(a) to (f)): amends the plan for G2-1 and changes no other behaviour. Changed: STATUS line, header, Summary 4, step 1.6a
rule 5, step 3.1 (wording), "Reads coalesced per pack" (Staging, `leaf_head`), the seam preamble ("Layout", MC-15348),
N4, N7, N8, N9 (traced), N10, N11, N13, N14, N15, T10, T11, T15, Stop reachability, Expected files (`syncSession.ts`; the
r10 remediation; mutants; the read-only list), "Persisted format" (ref bounds), Invariants (key set), P22, P23, rows
S4a-CLOBBER (DEMONSTRATED), S4a-RECORD, S4a-VEC, S4-RANGE, S4a-FREE, S4a-REPLY, S4a-PROBE, S4a-KEYFOLDER and S4a-SERIAL
(new, optional), mutants MA19, MA20, MA31a-d, MA104-MA106 and the footer, Risks "Size", Resolved rulings (MC-15348,
reading 4, decisions (a) to (f)), Finding dispositions (r10; r9's to A.2), Premises (r10 rows and reads), Open items.

### A.4 Premises of r1 to r7 (r6 and r7 text), and the size reconciliations

- REOPENED (read 2026-12-22 on ab25a6f20, r1):
  - view.rs:42-46,500-560; base.rs:130-151,187-239; session.rs:233-262,316-333; push.rs:1004-1010,1115-1138,1279-1317;
    envelope.rs:325-375; ids.rs:85-118; durable_write.rs:124-140,425-470; desktop.json:81-84.
  - syncView.ts:108-263; snapshotRoot.ts:187-265; refsFingerprint.ts:76; schema.ts:236-243; portable.ts:25,59-64,83-96;
    syncPush.ts:80-98,277-278,489-573,877-885; buckets.ts:42,65; inlayPlain.ts:47-79; inlayStore.ts:118-140,312-354;
    inlayKeys.ts:76; globalApi.svelte.ts:213-216,393-407,579-590; contract.ts:79-99; rtbRestoreHold.ts:130-158;
    commit.ts:208-241.
  - DESIGN sections 0, 2, 5.2-5.4, 8, 9, tests and mutants; MC-12979; sync3.md; H3.
- REOPENED in r2 (2026-12-22, ab25a6f20): free_space.rs:1-49; sink_desktop.rs:106-125; appFreeSpace.ts:1-18;
  syncPush.ts:85-98,1000-1011; storeImport.ts:465-500; MC-12973; D:55-64; D:145; envelope.rs:294-301; policy.rs:20;
  frame.ts:19-83; assetKey.ts:1-28, assetRefKey.ts:1,66-69, assetList.ts:20-27, buckets.ts:36-75,120-160; keyRules.ts
  :128, :219; tauriFilesStore.ts:25-68,115-131; inlayPlain.ts:13-96; inlayStore.ts:300-330; rtbRestoreCopy.ts:505-530;
  inlayCopy.ts:24-40,120-170; inlays.ts:285-298,600-645; inlayRun.ts:18-28; exportClosure.ts:59-66,296-297,325-335;
  keys.ts:125,177-179; S3-gate2-e.md:22-40; S3_HANDOFF.md:53-58; STAGE_HANDOFF.md:53.
- REOPENED in r3 (designer read, 2026-12-23, ab25a6f20, worktree clean apart from the untracked plan, rulings and verdicts):
  - chunked_io.rs:95-150 (`final_path.parent() != Some(directory)` refusal; chunk 0 creates missing folders).
  - contract.ts:75-100 (`finish(finalKey)` same folder, never replaces).
  - tauriByteTransport.ts:223-226,932-951 (`creatableRefusal` at `finish`, Windows rule set on every desktop).
  - tauriFilesStore.ts:115-130 (`checkCreatable` = `tauriAddressableViolation(key, platform) ?? tauriCreatableViolation`).
  - keyRules.ts:1-40,120-140,205-260 (creatable refuses `:`, `\`, `.`-leading and empty segments, trailing dot or space;
    case aliasing and `assets/<hash>.` are addressable by design).
  - globalApi.svelte.ts:205-225,570-600 (`noteAndSettleAssetWrite`; `saveAsset` opens `assets/incoming-<uuid>`, flat keys).
  - buckets.ts:36-80 (`HASH_NAMED`, `assetOidFromName` is an HMAC of the name hash); syncPush.ts:486-575 (`buildAll`:
    referenced filter on assets :505-507 and inlays :541; hash-named at name oid; literal via `hashAssets`; omissions
    :521-529; inlay `readInlayPlain` :542).
  - syncPush.ts:40-62 (`PushStopCode`, `STOP_CODES`), 270-325 (`pushSnapshot` frame, `stopOf` -> `internal`), 360-437
    (`look`, preconditions, table, `RebuildSignal` loop); syncSession.ts:5,24,55-87 (`withSyncSession`, `discardOnClose`).
  - session.rs:40-67 (`SessionCode`, no pull variant), 225-262 (`persist_view_state`, `pending_packs`), 310-335
    (`flush_base` writes only when dirty, nothing after `stop_writes`).
  - push.rs:1560-1640 (`RecoverReply`, `run_recover`: newer check, `cleanup_tables`, `cleanup_own_temps`, push-only filter,
    verify-failed treated as absent).
  - base.rs:40-48 (`BASE_READ_CAP` 8 MiB), 120-155 (`Pending` with `rest`), 215-240 (`begin_push`), 418-435 (read cap).
  - baseRecord.ts:1-100 (`PendingSummary.kind`); syncNativeFake.ts:50-75,455-475 (`FakePending.kind: 'push'`; fake
    `pushBegin` clobbers like Rust); syncNative.ts:182-183 (`RecoverReply` fields).
  - rtbRestoreHold.ts:110-160 (`BaseRead`, `baseOfRead` answers, `checkAuthoritativeBase` compares `seq`); commit.ts:22,679
    (every commit is `seq + 1`).
  - localState.ts:15-75 (digest = `manifestOid` + asset and inlay buckets + sides; units only through `manifestOid`);
    portable.ts:38-56 (`portableCodeOf`), 200-232 (parents re-encoded without omitted refs).
  - refsFingerprint.ts:70-92 (`checkReqTokens` answers `damaged`); syncView.ts:108-135 (`parseNode`: leaf accepted at a
    parent position; non-ok parent frame -> null).
  - inlayKeys.ts:55-95 (`inlayMetaKey` null when the id does not encode).
  - appFreeSpace.ts:1-18 and storeImport.ts:493 (null = "cannot check", go on); syncPush.ts:998-1012 (ask only when
    `free !== null`).
  - DESIGN D:105-120 (G1 rows M8-M17), D:155-185 (0.3, 0.4), D:392-420 (5.3 steps 1-9), D:840-852, D:900-910.
- INHERITED FROM SURVEY (SV, not re-read): view.rs:520 cap branch; unitUploader.ts:134 batch cap; saveEncoder.ts:475 shadow
  cap; inlays.ts:294,615 legacy reads; durable_write.rs:24-28,309-330 rename retry; lib.rs:1081 registration.
- INHERITED FROM SCOUTS (not re-read): sweep timings and spare rules (scout-install sec. 5); the Tauri atomic write
  (tauriFilesStore.ts:199-213); the fake seam lines; E-3 and E-4 detail.
- INHERITED FROM G1o / G1a (reviewer reads, not re-read by the designer): `acquireRestoreHold(busy)` needs the run's busy
  handle (G1o E2); the inlay size limit at inlayStore.ts:92 (G1a F6); tauriFilesStore.ts:152-176,242-251 recursive `list`
  (G1o S2); the S3 build omits a mismatching hash-named asset `unreadable` at seal time (G1o S3, matches syncPush.ts:43-46).
- UNCERTAIN (open, bounded):
  - Rust std `fs::rename` replace semantics on Windows; the plan no longer depends on it.
  - Whether production `deps.inlays.ids()` lists legacy-only ids (no production caller until S7). `pre.omitted` uses the
    same source as the post-pull build, so the two agree whatever it lists.
  - Whether an addressable-not-creatable asset key such as `assets/<hash>.` can reach a root (a Windows listing may return
    the stripped name). If it can, MC-15342 stops the pull for it (Risks).
  - The largest leaf kind a real library produces (test realism only).
- REOPENED in r4 (designer read, 2026-12-23, worktree RisuTanium-sync4a at ab25a6f20, untracked plan, rulings and verdicts
  only):
  - Agents/mc/sync4a.md:26-31 (MC-15343 text).
  - keyRules.ts:1-25 (Windows: names that differ only by case are one file; such keys stay addressable; asset names are
    content hashes or UUIDs), :162-168 (inlay body key alphabet).
  - inlayKeys.ts:9-13 (uppercase letters always escaped, ids never share a key even ignoring case);
    inlayKeys.test.ts:74-79 (the `toLowerCase` set-size proof).
  - workspace/paths.ts:88-91 (`workspacePathKey` = NFC then `toLowerCase`, the repository's case-merge key).
  - store2/format/keys.ts:5-8 (store2 names are lower case only, so they never alias).
  - Command: `node -e` over U+017F, U+0131, U+0130, U+212A, U+1E9E, U+03A3: `toLowerCase` keeps U+017F and U+0131, maps
    U+0130 to two code units, U+212A to `k`. Exit 0. The NTFS upcase mapping in Risks is UNCERTAIN (not traced).
- REOPENED in r5 (designer read, 2026-12-23, worktree RisuTanium-sync4a at ab25a6f20, untracked plan, rulings and verdicts
  only):
  - syncPush.ts:244-262 (`recoverPending` returns `none` with no reread unless the reply is `present`); :362-401
    (`pushInSession`: look, `base-damaged`, precondition 1, recovery and reread, precondition 2 `publishCheck`,
    precondition 4, then the build); tips.ts:55-70 (`publishCheck`: base null ok only with no kept root; else the single
    tip must be the base); push.rs:1604-1620 (`run_recover` keeps `pending.kind == "push"` only); baseRecord.ts:20-26
    (`PendingSummary.kind`).
  - syncPush.ts:79-97 (`PushDeps.assets.listSized()`), :492, :529, :1053-1114 (omitted refs come from the pusher's own
    build and listing).
  - tauriFilesStore.ts:145-176 (`collect`: files only, recursing into folders), :324-335 (`has` is false for a folder);
    grep of tauriFilesStore.ts for `empty`, `prune`, `recursive`: zero matches (no folder pruning found; UNCERTAIN
    beyond that file).
  - chunked_io.rs:110-190 (final key in the key's folder; chunk 0 `create_dir_all`; `is_file` check, then
    `rename_with_retry` onto the destination).
  - keyRules.ts:120-145 (`tauriCreatableViolation` refuses no reserved device name).
  - src/ts/process/utility/workspace/paths.ts:88-91 (`workspacePathKey` = NFC then `toLowerCase`; r4 cited it as
    workspace/paths.ts, a shortened path).
  - view.rs:239-242 (`seen` keys of damaged roots and indexes); syncNativeFake.ts:105-140 (`record` is a public field),
    :876-900 (`pushWorld` takes an optional shared `FakeSyncNative`).
  - Agents/mc/sync4a.md:33-45 (MC-15344, MC-15345); PLAN-S3.md:306 (S3-DEDUPE-R kills M66).
  - Command (scratch, node v26.15.1): over every code point except surrogates and `/`,
    `s.normalize('NFC').toLowerCase()` holds `/` for 0 code points; `fold('assets/Cafe\u0301.png') ===
    fold('assets/caf\u00E9.png')` is true; `fold('assets/\u017F') === fold('assets/s')` is false; a lone surrogate passes
    `normalize` unchanged. Exit 0.
- INHERITED FROM G2o (reviewer reads and probe, not re-run): renaming a file onto a folder fails (EISDIR) and creating a
  folder where a file holds the name fails (EEXIST) on Linux; view.rs:436 and session.rs:233-235, 316-333 for the
  `newer` close.
- UNCERTAIN (r5): whether two device records over one fake folder need more fake support than keeping and restoring
  `record` (S4a-1's fake parity adds what S4a-PUSHSTOP needs).
- REOPENED in r6 (designer read, 2026-12-23, worktree RisuTanium-sync4a at ab25a6f20, untracked plan, rulings and verdicts
  only):
  - Agents/mc/sync4a.md:47-59 (MC-15346, MC-15347 text).
  - tauriFilesStore.ts:142-176 (`collect`: recurses into folders, lists files, skips names matching
    `ATOMIC_TEMP_NAME_PATTERN` at :171, never enters a link), :324-335 (`has` false for a folder); tauriAtomicWrite.ts:38,
    58-65 (`risu-write-<16 hex>.tmp`).
  - chunked_io.rs:1-12 (a chunked write's temp sits in the target's folder and the listing hides it), :40-42
    (`temp_name_for`), :97-190 (chunk 0 `create_dir_all`; final key in the key's folder; rename onto the destination),
    :301-311 (`resolve_addressable`).
  - app_fs.rs:1-50 (`exists_key`; `remove_key` removes a file, link or empty folder, never recursive; no pruning of a
    parent).
  - durable_write.rs:43-68 (`key_violation`), :108-121 (`resolve_key`); asset_batch.rs:141-169 (`guarded_asset_path` keeps
    a path under `<app_data>/assets/`; `prepare_put`).
  - push.rs:59 (`KEY_CAP` 4,096), :797-821 (`AssetEnv`, `asset_path`), :919-941 (`parse_asset_reqs`: `MAX_REQUEST_OIDS`,
    `KEY_CAP`, `BadRequest`), :1695 (`gate`), :1802-1820 (`sync_folder_hash_assets`: token lease, `app_data_dir`,
    `spawn_blocking`); view.rs:46 (`MAX_REQUEST_OIDS` = 65,536); session.rs:106,111 (`io`, `bad-request` wire codes);
    lib.rs:1164-1192 (sync_folder registration).
  - syncPush.ts:49-56, 307-310 (`STOP_CODES` holds no `bad-request`; `stopOf` maps it to `internal`).
  - Command: `rustc --version` on this host: 1.99.1. `io::ErrorKind::NotADirectory` is stable from Rust 1.83 (designer
    knowledge, not traced to the tracked toolchain pin; UNCERTAIN until the implementer builds; fallback: compare the raw
    OS error to ENOTDIR on unix).
- UNCERTAIN (r6): whether Rust's `asset_path` refuses any key the TS rule 1 (`tauriAddressableViolation ??
  tauriCreatableViolation`) admits; such a key would answer `internal`, a stop before any write (fail-safe), never a wrong
  probe. The probe's time per key (D-PROBECOST measures it).
- Removed in r3: the `conversationTails` closure-walk premise (O-5 drops its only consumer).

  - Total about 9,235 bottom-up, range 8,000-10,000; MC-15347 rules on about 9,000. r6's own additions are about 240
    (S4a-1 +145: probe function and command +40, Rust rows +60, wrapper +15, fake and wrapper tests +30; S4a-2 +95: rule 5
    +25, S4a-KEYFOLDER and the folder model +70). r5's were about 545: the key-set check over r4's case check (+60
    production, +200 test), the reachable PUSHSTOP fixture and S4a-PUSHAFTERPULL (+80 test), the editorial arms and rules
    (+170 test, +35 production in TS and Rust).
  - Reconciliation (G2a E4): MC-15341 was ruled on about 6,950. r3 itemised +970 and -150 but stated 8,250 (+1,300), so
    about 480 lines of r3's step were an unitemised re-estimate of existing parts; r4 added 200 (8,450). The bottom-up
    figures above supersede that chain; the 480 is not reconstructed (r3's text is not kept).
  - Causes as S3's (scout-lessons sec. 4): two-language parity, the per-ref matrix, crash rows, streaming staging,
    coalesced reads, test depth at least production. S3 landed at 1.46-1.9 times its plan; the per-commit 1.5x check is the
    guard. The growth to about 9,000 was put to the maintainer and is ruled by MC-15347 (r5's OI-2, closed).

#### REOPENED in r7 (r7 text)

Designer read, 2026-12-23, worktree RisuTanium-sync4a at ab25a6f20, no tracked change; untracked plan, rulings and verdicts only:

- push.rs:55-62, :795-821, :1585-1625; session.rs:248-262; base.rs:215-240, :312-323.
- syncPush.ts:40-100, :240-330, :355-440; baseRecord.ts:1-110; syncNativeFake.ts:50-140, :217-218, :425-475.
- frame.ts:15-92 (`damaged` at the cut-header, magic, header CRC, `fmt` 0, length and payload CRC checks; `too-new` at
  `fmt`, codec, reserved byte and type).
- tests_session.rs:463-498; tests_vectors.rs:1-60, :118-170, :305-315; syncVectors.test.ts:1-40, :340-372, :449-458;
  syncVectors.json section keys (`python3 -I` listing: `rust` {entryCases, envelopes, fk, folderId, headers, indexId,
  keys, pack, rootId}; `ts` {fk, folderId, indexId, keys, oids, rootId, s3, slots}; 1,142 lines).
- assetKeyParity.test.ts:1-46, assetKeyParity.json (51 cases), asset_batch.rs:95-175, :1803-1826; keyRules.ts:55-150,
  :219-240; buckets.ts:120-160 (fatal UTF-8 decoder; canonical bytes); tauriFilesStore.ts:168-176.
- rtbRestoreHold.ts:110-146 (`BaseCheck` answers); portable.test.ts:283-353; syncPushRows.test.ts:353-405.
- DESIGN.md:303-330 (D 4 steps 1-6, 12, 13), :331-345 (5.1), :360-420 (5.1.2-5.3), :474-484 (rows); gates.md:100;
  rust-check.yml:10-38, :66; chunked_io.rs (grep: `temp_name_for` :40, `create_dir_all` :139, `is_file` :166).
- ADV, G3o, G3a, Agents/mc/sync4a.md in full.

#### Size in r7 (r7 text, superseded by Risks "Size")

- **Size** (INFERRED, bottom-up by file; MC-15347 rules about 9,000 with S4a-1 about 3,850 and S4a-2 about 5,150 as the
  figures the 1.5x triggers use, 5,775 / 7,725):
  - S4a-1, about 5,065 bottom-up (1.32 of 3,850; the trigger fires at 1.14 of this bottom-up): Rust production about
    1,495 (`pull.rs` 480, `stage.rs` 350, `view.rs` 300, `base.rs` 190, `push.rs` 80, `session.rs` 35, `lib.rs`, `mod.rs`
    and `sink_desktop.rs` 60); Rust tests about 2,185 (`tests_pull.rs` 650, `tests_stage.rs` 470, `tests_view.rs` 365,
    `tests_base.rs` 230, `tests_push.rs` 210 with S4a-RECOVERPULL, `tests_vectors.rs` +260); TS production about 390
    (`syncNative.ts` 250 with the pure encoders and decoders and `probeKeyViolation`, `baseRecord.ts` 100 with
    `pullBeginRefusal`, `syncPush.ts` 40); TS test side about 995 (fake 235, `syncNativePull.test.ts` 105, S4a-PUSHSTOP 55,
    `baseRecord.test.ts` 30, `syncVectors.test.ts` +220, `syncVectors.json` +350 generated).
  - S4a-2, about 5,455 bottom-up (1.06 of 5,150; the trigger fires at 1.42 of this bottom-up): TS production about 2,030
    (`syncPull.ts` 880, `pullClasses.ts` 720, `pullTree.ts` 250, `syncPush.ts` export refactor 80, `inlayPlain.ts` 60,
    `frame.ts` 40); TS tests about 3,425 (`syncPullRows.test.ts` 1,625, `syncPull.test.ts` 900, `pullClasses.test.ts` 700,
    `syncPushRows.test.ts` 100, `inlayPlain.test.ts` 100).
  - Total about 10,520 bottom-up, against MC-15347's about 9,000 (1.17). r7's net change over r6's 9,235 is about +1,285:
    S4a-1 +1,055 (shared cases about +830 with the generated JSON, Rust rows and mutant arms +135, TS classifier, pure
    encoders and `probeKeyViolation` +75, C1 -15, fake +10); S4a-2 +230 (new arms and rows about +350, C2 about -90, the
    classifier moved to S4a-1 -30).
  - Earlier reconciliation (r3's unitemised 480, r4's +200, r5 and r6 additions) is in Appendix A; the bottom-up figures
    above supersede it.
  - Causes as S3's (scout-lessons sec. 4): two-language parity (now explicit as shared cases), the per-ref matrix, crash
    rows, streaming staging, coalesced reads, test depth at least production. S3 landed at 1.46-1.9 times its plan; the
    per-commit 1.5x check is the guard, and S4a-1 has the smaller headroom. The plan-level growth past 9,000 is an Open item
    for the orchestrator.

## S4a-2 implementation amendments recorded at Gate 2 (rounds 1 and 2)

- Step 1.3 and 1.7: a parent position the reader answers `tooLarge` allows kind 1 only (a header-checked leaf); a kind 2 there is `damaged`/`invalid`, ordinary close (T6). Rows S4a-BIGPARENT; mutants MA110, MA110b.
- Step 1.7 and 1.8, T7 and T8: every fetched leaf whose frame type (`decodeFrame` at or below the read cap, `frameHeaderStatus` above it) is the manifest or a `PARENT_UNIT_TYPES` type is `damaged`/`invalid` before `pull_begin`, ordinary close, because store2 descends into exactly those types and the walk would never locate, judge or stage the subtree. A kind-1 object of a leaf type at a parent position stays a leaf. Row S4a-LEAFTYPE; mutant MA112.
- The run frame maps a native or portable error from `withSyncSession` to a `stopped` value (the push's shape); row S4a-RUNSTOP; mutant MA111. Row S4a-LEAFNET (more than 512 leaves, batched requests); mutant MA102a.
- Unreachable guards: T5 `unstable`, S4a-BUILDSTOP's second arm and MA87's second half, and the `oneClassEach` call-site net.
- Added ids and shapes: S4a-REQ `order` (MA46 equivalent); `PullDeps extends PushDeps`; `decisionBaseOf`; injected deps.
- S4a-CRASH has no K10 crash-point row: the K10 state (an entry durable in `replacing` after `pull_add_replacing`) is asserted by S4a-MOVEASSET and S4-SPLIT, and a crash after the append leaves the same record.

## S4af amendments (2026-12-23; batch #2778, #2779, #2780, #2781; plan `PLAN-S4af.md`)

- Layout: the decision cases keep roots inline; MC-15348's target is met at 704 lines. There is no roots table, and `rust.s4a.decisions` needs none.
- S4-RANGE: the exact 1 MiB gap edge is pinned by the shared planner rows `s4_range_*` (gap edge `<` killed); the staging row is near the edge by design.
- S4a-BIGPARENT: the MA110 attribution moved to the X7 arm (S4af T7); MA110b and MA112 cover the rest.
- Key-set residues: 2 and 7 are closed (MC-15630, MC-15631); 3 is closed for an unlisted (dangling) link, a live link is listed and replaced as before; 6 is closed for the pairs the NTFS scans found (single code points, final sigma, base letter plus combining mark, MC-15632); other volumes and macOS stay UNCERTAIN. Residues 1, 4 and 5 stay named limitations.
- The probe (N11) walks the key's ancestors; a file, a dangling link or a Windows device path on the way answers `cannot-hold`; a link at the key answers `cannot-hold`.
- `stage_objects` makes the snapshot's stage directory and flushes its three ancestors before the first object; `run_recover` also reclaims the stages of folders this PC no longer binds, each by its own kept record.
