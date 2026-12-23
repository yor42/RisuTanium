[REJECT]

# Gate 1 r2 (opus-reviewer, critical contracts): PLAN-S4a r4, #2583 / #410 S4a

## Summary

- Reviewed `Agents/stages/410/PLAN-S4a.md` as it stands (header r4) in /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f2039e (no tracked changes; untracked: the plan, `Agents/mc/sync4a.md`, the two r1 reports and a parallel `S4a-gate1-r2-adv.md` that I did not read). This is Gate 1 round 2.
- Every round-1 SUBSTANTIVE finding (G1o S1-S6, G1a F1-F4) is closed in the plan and holds against source; the editorials E1-E9 and G1a F5/F6 are applied. MC-15340..15343 are reflected without contradiction.
- Two new SUBSTANTIVE findings, both plan-level and small:
  - N1: the TS push's early `pull-pending` stop sits after precondition 2, so in every reachable pull-pending state the push answers `not-fast-forward`, not `pull-pending` (P13 is false; the row can pass on an unreal fixture).
  - N2: a target asset key that is a folder prefix of another key (target-internal, or against a file this PC holds) passes step 1.6a and fails at the step-3 write after the pending pull is durable, on every resume. The plan's own invariant (PLAN:402-403) and MC-15342 say it must stop before any write.
- Four EDITORIAL findings. One maintainer question (scope of N2's local half).
- Static review plus one scratch file-system probe; no repository tests run (Gate 1).

## Findings

### N1 — SUBSTANTIVE (defect, with a verification gap in its row; fix-in-this-PR; plan-level: "TS push changed (S4a-1, G1o S5)", P13, S4a-PUSHSTOP, MA39)

- Governing contract: D 4.12 (DESIGN.md:322-326): crash recovery runs "at the start of every run, **before classification**", and a `pull` pending is handled by 5.3 step 9. S4a's stand-in for that handling is the `pull-pending` stop. The plan's own outcome claims: "a pending pull from S4a blocks ... the next push with `pull-pending`" (PLAN:46-47) and P13 "a push over a pull pending stops `pull-pending` before its build" (PLAN:455).
- Plan text: "`pushInSession` stops `pull-pending` early, beside precondition 4 (syncPush.ts:399-402) ... before the build (MA39)" (PLAN:295-298).
- Source order in `pushInSession`: `look()`, `base-damaged`, precondition 1 (`newer`), `recoverPending`, then **precondition 2** `publishCheck` → `not-fast-forward` (syncPush.ts:395-398), then precondition 4 (syncPush.ts:399-402). `publishCheck` fails whenever the kept tips are not exactly `[base]`, and with base null whenever any kept root exists (tips.ts:63-70).
- Reachable state: a pull pending exists only because the folder holds a target root T other than this PC's base (a newer tip, or any root on a join). T stays in the view (not verify-failed; retention is S6). Rust `run_recover` filters push pendings only (push.rs:1607), so `recoverPending` returns `none` with no reread (syncPush.ts:254-256).
- Predicted outcome as planned: the push stops `not-fast-forward` with case `ahead` (or `join` on base null) at precondition 2. The early `pull-pending` check is reached only if T has left the folder. `push_begin`'s refusal is never reached either. P13 is false in every realistic state; S5/S7 would read a divergence (C3 or join dialog) while a pull is pending, the order D 4.12 forbids.
- Why the row misses it: S4a-PUSHSTOP's fixture is only "fake with a pull pending" (PLAN:480). A fake world whose folder holds just the base root passes the row; the realistic world (T present) fails it or, worse, is never built.
- Expected: the `pull-pending` stop runs after `recoverPending` (so the run's stage cleanup of P14 still happens) and after precondition 1, but before precondition 2.
- Closure condition:
  - The plan places the early stop before precondition 2 (after recovery and the `newer` check).
  - S4a-PUSHSTOP's fixture holds the pull's target root as the folder tip over an older base (and one arm with base null), and asserts code `pull-pending`, not `not-fast-forward`, with no `listSized`/`hashAssets` call and pending bytes equal.
  - MA39 is widened to "early stop placed after precondition 2", red under that fixture.

### N2 — SUBSTANTIVE (defect: untrusted folder data and a stop after the first durable write; fix-in-this-PR; plan-level: step 1.6a, Invariants, P11/P16 rows)

- Governing contract: MC-15342 (Agents/mc/sync4a.md:19-24): a target asset key this PC's store cannot hold stops the pull as damaged **before any write**, naming the keys and count. The plan's own invariant: "Every target asset key S4a admits can be written by the route S4a uses" (PLAN:402-403); F17 (PLAN:672).
- Gap: step 1.6a checks each key alone (create rule) and pairs of keys under case fold (PLAN:123-139). It never checks one key against another as file versus folder. A file system cannot hold a file `assets/a` and a key `assets/a/b.png` at once.
- Source:
  - `has()` is false for a directory (tauriFilesStore.ts:324-330); `list` returns files only and recurses (tauriFilesStore.ts:152-176). So a target key that names an existing local directory is classed additive.
  - Finishing onto an existing directory: `is_file` is false, so the temp is renamed onto it and the rename fails (chunked_io.rs:164-189).
  - A key under an existing file: chunk 0 runs `fs::create_dir_all` on the key's folder and fails (chunked_io.rs:128-140).
  - Executed (scratch, Linux, Python `os` over the same syscalls): rename of a file onto a directory → `IsADirectoryError` (errno 21); `makedirs` where a file holds the name → `FileExistsError` (errno 17); `exists` true and `isfile` false for the directory.
- Reachable inputs:
  - (a) Target-internal: a root whose buckets hold `assets/a` and `assets/a/b.png` (a lying root or a writer bug; same threat model the plan accepts for 6b, F6). Case variant on Windows/macOS: `assets/A` and `assets/a/b.png` are also one name chain there, and MC-15343's fold covers only whole-key equality, not prefixes.
  - (b) Target against this PC: the target holds `assets/a/b.png` while this PC holds a file `assets/a`, or the target holds `assets/a` while this PC holds `assets/a/b.png`. Both PCs honest; it needs only nested literal keys, which the plan itself treats as legitimate (P1, S4a-NESTED).
- Predicted outcome as planned: step 1 passes, `pull_begin` writes the pending pull, step 3 writes earlier keys, then the conflicting key's write fails (`io`/`internal`). The rerun meets `pull-pending`. After S4b, every resume fails the same way, and a drop plus reclassification reaches the same failure. No key is named, the stop is not `damaged`, and the way out MC-15342 names (item 18 at a damaged stop) is not offered. That is the G1o S2 failure shape, reached by a different key pair.
- Expected: the stop happens before any write, with the keys named.
- Closure condition:
  - Step 1.6a adds a file/folder prefix check over the same set as the case check (bucket keys plus `omittedList` asset refs), under the same full-key `toLowerCase` fold: no admitted key, followed by `/`, is a prefix of another admitted key. Each offending key is listed (a new `reason`, or `'store'`). For (b), the target keys are checked against this PC's full `listSized()` listing the plan already reads.
  - S4a-KEYS (or S4a-KEYCASE) gains arms: a target-internal pair; a target key under a local file; a target key naming a local folder. Each stops before `pull_begin`, nothing written, record/stage/store equal (dirty precondition).
  - A mutant "prefix check skipped" is red.
  - (b) may need the maintainer: see Maintainer questions. If the orchestrator reads MC-15342 as covering (a) only, (b) still must not fail after the pending write; then state its outcome (for example an `io` stop before step 2 naming the key).
- Residue that may stay a named known-limitation: an empty local directory under `assets/` (not listed) that a target key names.

### E1 — EDITORIAL: step 3.2(a) re-classifies a hash-named key without the size rule

Step 3.2(a) "classify again by `localOidOf`; equal: skip" (PLAN:256-257). For a hash-named key, `localOidOf` is the name oid, which equals the target oid after 6b, so a key that appears in the race is always skipped. Step 1.6 classes hash-named keys by size (PLAN:156-157; D 5.3 classes, DESIGN.md:388-390). A differing-size copy that appears in the race is then not moved to replacing, so the silent repair is lost until the next pull. Honest app writers name assets by content hash (globalApi.svelte.ts:579-588), so only a damaged write reaches this. State that the re-check uses the step 1.6 rule (size for hash-named, oid for literal).

### E2 — EDITORIAL: the dirty-record precondition cannot be built for the pre-walk `newer` arm

The fixtures section dirties the record through "a tree object or a leaf read in step 1" (PLAN:471-475). S4-TOONEW's unknown-`req` arm stops at step 1.2, before any tree read (PLAN:102-103), so that precondition cannot be met there. "Record bytes equal" then passes with or without `discard`, and no mutant targets that arm's `discard`. The root-max arm is safe without it: a `newer` view makes `persist_view_state` return early and `stop_writes` blocks the close (session.rs:233-235, 316-333). For the `req` arm, dirty `seen` with a damaged root in the folder (`seen` follows damaged roots, view.rs:239-242, 436) and add a mutant "req `newer` closes without `discard`". Low consequence (only `bad`/`seen` would be written), hence editorial.

### E3 — EDITORIAL: M66 is mapped to an S4-DAMAGED row that cannot kill it

DESIGN's S4-DAMAGED includes "a later push from this PC re-uploads that oid" (DESIGN.md:619). M66 ("dedupe ignores `bad`", DESIGN.md:755) is killed by that half and by S3-DEDUPE-R. The plan's S4-DAMAGED row drops the push half (PLAN:497) but keeps M66 on it (PLAN:497, 535). Either restore the push half (a step-1 damaged stop leaves no pending, so a push can follow) or say M66 stays killed by S3-DEDUPE-R.

### E4 — EDITORIAL: "Every run (push or pull) therefore reclaims an orphan stage" is wider than the mechanism

The pull never calls `recover`. Its reclaim is `pull_begin`, which a pull stopped in step 1 never reaches (PLAN:290-292; K1 says this correctly). Reword to "every push run and every pull that reaches `pull_begin`"; P14 already tests the push run.

## Rebuttals from the previous round

None. The plan's dispositions mark every round-1 finding ADDRESSED and none REBUTTED (PLAN:695-712).

## Prior findings: closure check (round 1)

| Finding | Closed in plan | Checked against source | Result |
|---|---|---|---|
| G1o S1 / G1a F3(c) moved asset | PLAN:255-261, K9, P7, S4a-MOVEASSET, MA36 | contract.ts:86-92 (finish keeps the existing value and resolves) | CLOSED. Hash-named nuance in E1 |
| G1o S2 / G1a F1 nested writer | PLAN:249-252, 469-470, S4a-NESTED, MA37 | chunked_io.rs:113-140 (same-folder rule, chunk 0 creates folders); the boot sweep removes temps at any depth (app_fs.rs:573 test), so K5 holds for nested temps | CLOSED. A new pair-wise case is N2 |
| G1o S3 / G1a F2 hash binding | 6b PLAN:149-153, S4a-HASHBIND, MA38 | buckets.ts:42 (`HASH_NAMED` full-key regex, nested keys literal), :65-77 | CLOSED |
| G1o S4 dirty precondition | PLAN:471-475; S4-TOONEW, S4a-LOWSPACE, S4a-KEYS, S4a-BASEREAD | session.rs:233-249, 316-333 | CLOSED for the leaf, parent, base-read, key and Cancel arms. Residue for the `req` arm in E2 |
| G1o S5 push `pull-pending` code | PLAN:287-298, S4a-PUSHSTOP, MA39 | syncPush.ts:307-310 (`stopOf`) | CLOSED as raised (the code no longer maps to `internal`). The stop's position is new finding N1 |
| G1o S6 orphan stage | PLAN:290-292, K11, A-S4a-8, P14, S4a-STAGECLEAN, MA40 | push.rs:1573-1596 (`run_recover` runs in every push via `recoverPending`, syncPush.ts:254) | CLOSED (wording in E4) |
| G1a F3(a) INV-REF | S4a-INVREF, MA41, P15 | - | CLOSED |
| G1a F3(b) small too-new leaf | MA42 | - | CLOSED |
| G1a F3(d) `order` | S4a-PENDING, MA43 | push.rs:1607-1621 | CLOSED |
| G1a F4 A-1 from the filtered build | PLAN:173-182, S4a-A1C6, MA44 | syncPush.ts:505-507, 541 | CLOSED |
| G1o E1-E9, G1a F5/F6 | as listed at PLAN:710-712 | baseOfRead answers (rtbRestoreHold.ts:123-145) match step 1.4 | APPLIED |

## Accepted limitations and rulings checked

- MC-15340: the ask is the last step-1 check (PLAN:202-219), record-state refusals come before it (MA50), Cancel uses `discard` and writes no stage delete. Holds.
- MC-15341: two commits, a Gate 2 each, the 1.5x size trigger (PLAN:305-314). Holds.
- MC-15342: covered for single keys and inlay meta keys. N2 is the pair-wise residue the ruling's words ("a key this PC's store cannot hold") reach.
- MC-15343: whole-key `toLowerCase` fold, no OS input, bucket keys plus omitted refs (PLAN:133-148), MA51-MA55. Holds; the plan flags its reading of "target asset keys" for the orchestrator, which is reasonable.
- D:837 sweep limitation (additive keys unreferenced after a reload): carried with B4. The busy entry blocks sweeps in this page: `withBusy` makes `isBusy()` true, which the putback and backup paths check (busyActions.ts:202-209; characterPutBack.ts:213; modulePutBack.ts:215). Not reopened.
- O-5 (unit refs out of `pre.omitted`, B3): agreed. The reasoning matches commit.ts `seq` and `checkAuthoritativeBase` (rtbRestoreHold.ts:150-158).

## Maintainer questions

1. (policy-conflict, N2 part (b)) A target asset key that collides as file versus folder with a file **this PC already holds** (for example this PC has `assets/a`, the other PC pushed `assets/a/b.png`). Should it take the MC-15342 stop (`damaged`, naming the key, way out item 18), even though the folder data is not damaged? And should it use MC-15343's case fold, which on Linux would stop on a pair that does not collide there? Recommended: the same stop, with the same fold for uniformity with MC-15343. The target-internal half (a) is already "keys this PC cannot hold" under MC-15342 in my reading.

## Non-blocking improvements (advisory)

- Windows reserved device names (`CON`, `NUL`, `COM1`, ...) are not refused by `tauriCreatableViolation` (keyRules.ts:128-145). A Linux-pushed `assets/con.png` would pass step 1.6a on a Windows PC and could fail at the write after `pull_begin`. UNCERTAIN: not traced through Rust std on Windows; the gap is pre-existing in the key rules, not this plan's. Worth one line in Risks.
- `pull_add_replacing` with a ref already in `replacing`: state refuse or replace. S4a cannot append twice in one run, but S4b's resume (B4) can meet it.

## Simpler path (MC-777, advisory)

- The size still comes from two-language parity and per-ref crash rows, as both round-1 reports found. No rewrite would remove N1 or N2.
- One simplification removes the N2 class and the MC-15342/15343 checks as separate passes: a single "can this PC hold this key set" function. It inserts the folded target keys (and, for (b), this PC's listed keys) into one path trie and reports, in one walk, create-rule refusals, whole-key case collisions and file/folder prefix collisions. That replaces three ad-hoc rules with one structural one.

## Evidence and method

- Snapshot: /home/yor42/Projects/RisuTanium-sync4a, `git log -1` ab25a6f2039e2a33b0decf65da945f885bd45171. `git status --short`: untracked `Agents/mc/sync4a.md`, `Agents/stages/410/PLAN-S4a.md`, `S4a-gate1-r1-adv.md`, `S4a-gate1-r1-opus.md`, `S4a-gate1-r2-adv.md`; no tracked change.
- Read: PLAN-S4a.md in full (849 lines); both r1 reports; Agents/mc/sync4a.md, sync3.md; S3_HANDOFF.md; DESIGN.md:322-330, 374-420, 466-484, 605-640, 686-790 (mutant rows grepped).
- Source opened:
  - Rust: chunked_io.rs:90-262; store2_gate.rs:148-178; app_fs.rs (sweep test names, grep); push.rs:1550-1700; base.rs:120-240; session.rs:225-265, 310-340; view.rs (grep for `seen`/`persist_view_state`).
  - TS: syncPush.ts:251-440, 486-575; tips.ts:63-70; baseRecord.ts:1-110; buckets.ts:30-170; tauriFilesStore.ts:100-330; tauriByteTransport.ts:215-230, 925-955; keyRules.ts:1-40, 120-280; contract.ts:70-105; globalApi.svelte.ts:200-232, 570-600; busyActions.ts:186-235 and its consumers (grep); rtbRestoreHold.ts:112-160.
- Executed:
  - One scratch probe: `python3 -I` on Linux in /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/prefix. Output: "rename onto dir: IsADirectoryError 21", "mkdir over file: FileExistsError 17", "exists dir: True isfile: False". Exit 0.
  - This shows the OS behaviour Rust's `rename`/`create_dir_all` sit on. It is not a run of the app's writer.
- Everything else is reasoning from source; no repository test, mutant or `pnpm check` was run (Gate 1 on a plan).
- Artifacts: the scratch directory above (throwaway). The only repository write is this report.
