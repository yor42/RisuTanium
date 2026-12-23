[REJECT]

# Gate 1 r3 (opus-reviewer, critical contracts): PLAN-S4a r6, #2583 / #410 S4a

## Summary

- Reviewed `Agents/stages/410/PLAN-S4a.md` r6 (sha256 9422d3f5...c91e94, 1,220 lines) in /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f2039e. No tracked changes. A parallel `S4a-gate1-r3-adv.md` appeared during the review; I did not read it.
- Every round-1 and round-2 SUBSTANTIVE finding is closed in the plan, and the closures hold against source. That covers G1o S1-S6, G1a F1-F4, G2o N1/N2 and G2a F1. MC-15340 to MC-15347 are applied without contradiction. The MC-15346 probe (rule 5) is sound as specified: Rust re-guards every key, follows no final link, writes nothing and sends no path.
- One new SUBSTANTIVE finding, small and plan-level:
  - S1: the plan both widens and relies on the push-only filter in `run_recover`. Line 394 says `run_recover` must "include a pull pending's packs". The S4a-1 file list names a "recover filter" edit (line 454), and S4a-PACKS asserts "recovery count[s] them" (line 653).
  - Line 411 then relies on the same filter staying push-only, so that a pull pending answers `none` before the new TS gate.
  - Built as lines 394/454/653 ask, a push over a pull pending re-verifies T and stops `order` (base.rs:321). It does not stop `pull-pending`. Every listed row stays green, because the TS rows run on the fake and no Rust row pins the classification.
- Three EDITORIAL findings. No maintainer question.
- This is the third consecutive round with a substantive reject. AGENTS.md requires advisor escalation before a fourth revision. The fix is one sentence, one Rust row and one mutant.
- Static review against source only. No repository test, mutant or `pnpm check` was run (Gate 1 on a plan).

## Findings

### S1 - SUBSTANTIVE (classification: defect, with a verification gap; follow-up: fix-in-this-PR; plan-level: "Rust commands" S3-commands-changed list, "TS push changed", S4a-1 file list, S4a-PACKS, MA24)

- **Governing contract.**
  - D 4.12 "Crash recovery ... One rule per pending kind: `push` ...; `pull`: 5.3 step 9" (DESIGN.md:322-326). S4a builds no pull recovery (step 9 is S4b, D:415-418).
  - The plan's own P13 and "TS push changed": a push over a pull pending stops `pull-pending`. Recovery runs first. "Over a pull pending `recoverPending` returns without a reread: `run_recover` classifies push pendings only (push.rs:1607), so the reply is `none`" (PLAN:401-412).
- **Plan text that contradicts it.**
  - "`pending_packs` (session.rs:251-262) and `run_recover` include a pull pending's packs (MA24)" (PLAN:394).
  - S4a-1 edits to `push.rs`: "refusal at begin, **recover filter**, recover stage cleanup" (PLAN:454-455).
  - S4a-PACKS: "`pending_packs` and **recovery count them**" (PLAN:653).
- **Source.** `run_recover` handles packs in exactly one place: the classification after `file.pending.as_ref().filter(|pending| pending.kind == "push")` (push.rs:1607). The `packs` it reports come from that filtered pending (push.rs:1611). Widening that filter is the only way "recovery count them" can be met. With it widened:
  - pull pending with T absent: the reply is `absent`;
  - T present and not verify-failed: `resume_published(T, packs)` and `present` (push.rs:1617-1624).
- **Predicted outcome (production, plan as written per lines 394/454/653).**
  - `recoverPending` gets `present` and calls `pushVerify` over T's closure. That is a full closure verify (syncPush.ts:257-267; push.rs:1484-1495 uses `pending_packs`, which now holds the pull's packs).
  - It then calls `pushAdvance`. `BaseFile::advance` refuses because `pending.kind != "push"` (base.rs:321), so the push stops `order`, not `pull-pending`. P13 is false, and S5 would read `order` for a half-done pull.
  - If T's closure fails that verify, `fail_verify` writes T into this PC's `verifyFailed` (push.rs:1053-1058) while a pull of T is pending. That is a record write from a recovery D 4.12 assigns to S4b's step 9. The pull and S4b would then meet a verify-failed target.
- **Why no listed row catches it.**
  - S4a-PUSHSTOP and S4a-PUSHAFTERPULL run on `syncNativeFake`, whose `recover` has no kind filter at all today (syncNativeFake.ts:439-452). Once `FakePending` can hold a pull, the fake must be made to answer `none` for it, or those rows go red. Either way they say nothing about Rust.
  - The Rust rows S4a-PACKS and S4a-STAGECLEAN assert pack counts and stage deletion, not the action or the push machine's phase. S4a-PACKS as worded passes only with the widened filter.
  - No mutant names "run_recover classifies a pull pending as a push". MA24 is "`pending_packs` filters push only".
- **Expected.** In S4a, `run_recover` over a pull pending runs its newer check, `cleanup_tables`, `cleanup_own_temps` and the new stage cleanup, then answers `none`. It never resumes the push machine and never verifies. The pull's packs are protected through `pending_packs` (dedupe and GC), which is all MA24 needs. No production TS reads `RecoverReply.packs` (grep of src/ts/drive/sync/*.ts outside tests: zero consumers).
- **Closure condition.**
  - The plan removes "and `run_recover`" from PLAN:394 and "recover filter" from PLAN:454, or rewrites both to say the classification filter stays `kind == "push"`. S4a-PACKS drops "recovery count them", or states that the count is reported without classification.
  - A Rust row: `run_recover` over a pull pending whose target root is present and not verify-failed, and one over a pull pending whose target is absent. Each answers action `none` with `snap_id` none, the push phase stays `Idle`, no verify read happens, and record bytes are equal (an orphan stage aside).
  - A mutant "`run_recover` classifies a pull pending (filter widened to pull)" is red under that row, in commit 1.
  - Fake parity: S4a-1's fake `recover` answers `none` for a pull pending (stated in the fake's parity list, PLAN:462-463).
- **Why this cannot wait for S4b.** Before S4b exists, S4a-1 alone makes a pull pending reachable through the test seam and `pull_begin`. The push gate's position (r5) depends on this reply. S4b's step 9 will replace the `none` arm, and it needs a pinned S4a baseline to change.

### E1 - EDITORIAL: B7 overclaims for a key whose ancestor is an unlisted file, and its UNCERTAIN is answerable

- B7 says a key whose ancestor is an unlisted file fails its step-3 write, and that the resume's step 1.6a "probe included ... stops `damaged`/`key`" (PLAN:112-115). The probe answers `absent` for `NotADirectory`/`NotFound` (PLAN:213-214), and rules 1-4 do not see an unlisted file. So that arm fails `io` again on every resume, and its pending pull blocks pushes. Risks residue (2) states this correctly (PLAN:816-818); B7 contradicts it.
- The plan's "UNCERTAIN whether the create rule keeps such a segment out of keys" (PLAN:817) is answerable from source. `creatableViolation` reserves the temp pattern for the **last** segment only (keyRules.ts:109-111). `assets/risu-write-0123456789abcdef.tmp/x.png` therefore passes rule 1. A dangling link is also unlisted (`collect` lists a link only while it resolves, tauriFilesStore.ts:173-174).
- Reaching this needs this PC to hold that exact temp name or a dangling link in `assets/`, so it stays a named residue. Reword B7 to exclude the ancestor-file arm, or have the probe answer `NotADirectory` as a stop status. (The second option is a reading of MC-15346, which names folders only.)

### E2 - EDITORIAL: a key over `KEY_CAP` passes rule 1 and makes the probe fail as `internal`

- Rule 1 (`tauriAddressableViolation ?? tauriCreatableViolation`) caps each segment at 255 bytes but sets no total key length (keyRules.ts:127-145). `parseBucketBody` caps nothing either (buckets.ts:126-158).
- A lying root's key of 17 or more 255-byte segments (>4,096 bytes) passes rule 1 and enters P. The probe refuses the whole request `bad-request` (PLAN:208, S4a-PROBE), which the pull maps to `internal` (PLAN:211).
- So the stop comes before any write, as MC-15342 requires. But it is `internal` with no key named, not `damaged`/`key` with the item 18 way out. PLAN:204 ("each key is at most `KEY_CAP`") reads as if TS guarantees the cap, but nothing in rule 1 does.
- Add to rule 1: a key over `KEY_CAP` UTF-8 bytes is reason `store`, plus an S4a-KEYS arm. A Linux path near PATH_MAX also fails the write. That residue is lying-root only and needs no row.

### E3 - EDITORIAL: S4a-PUSHSTOP should assert the push machine stayed idle

- Given S1, S4a-PUSHSTOP's "the fake `recover` was called once" (PLAN:652) proves order but not the reply. Add "no `pushVerify`/`pushAdvance` in the fake's log" to S4a-PUSHSTOP and S4a-PUSHAFTERPULL. Then a fake `recover` that answers `present` for a pull pending fails with a direct reason, not through the `order` code.
- This is not a substitute for S1's Rust row.

## Rebuttals from the previous round

None. Both round-2 reports' findings are marked ADDRESSED in the plan and none is REBUTTED (PLAN:947-975).

## Prior findings: closure check

| Finding | Closed in plan | Checked against source | Result |
|---|---|---|---|
| G2o N1 / G2a F1, push `pull-pending` placement | PLAN:401-412 gate after `recoverPending`, before precondition 2; P13; S4a-PUSHSTOP reachable fixture; S4a-PUSHAFTERPULL; MA39 widened | syncPush.ts:376-402 (look, `base-damaged`, precondition 1, `recoverPending`, reread, then precondition 2 at :395). tips.ts `publishCheck` not-ok in every pull-pending state. Fixture feasible: `record` is a public field (syncNativeFake.ts:123), `pushWorld` takes a shared fake (:876), precedent `ahead` test (syncPush.test.ts:230-243) | CLOSED. The Rust half of the reply it depends on is new finding S1 |
| G2o N2, file versus folder | Step 1.6a rules 1-4 over T and L under one fold; P17; S4a-KEYSET arms; MA56, MA57, MA59 | `has` false for a folder (tauriFilesStore.ts:324-335); `collect` lists files at any depth and hides temps (:153-178); chunked_io.rs:128-140 (`create_dir_all`), :164-189 (`is_file`, then rename) | CLOSED |
| G2o N2 residue (unlisted folder) | Rule 5 probe per MC-15346; P18; S4a-PROBE; S4a-KEYFOLDER; MA67-MA71 | `remove_key` never recursive (app_fs.rs:39-50); temps in the key's folder (chunked_io.rs:1-12, 36-44); `asset_path` = `addressable_violation` + `guarded_asset_path` (push.rs:816-821, asset_batch.rs:141-160, lexical `..` and `assets/` guard); `KEY_CAP` 4,096 (push.rs:59); `MAX_REQUEST_OIDS` 65,536 (view.rs:46); command shape as `sync_folder_hash_assets` (push.rs:1802-1820) | CLOSED (E1, E2 are residue wording) |
| G2o E1-E4 | MA62; `seen` through a damaged root (view.rs:239-242) and MA60; M66 left with S3-DEDUPE-R; "every push run and every pull that reaches `pull_begin`" | session.rs:233-248 (`persist_view_state` writes only on change) | APPLIED |
| G2a E1-E4 | MA61; inlay-equal skip MA63, lock scope; INVREF both-absent arm, MA64; store rule over omitted refs, MA65, size reconciled | - | APPLIED |
| Round 1 (G1o S1-S6, G1a F1-F4) | as tabled in G2o, unchanged in r5/r6 | re-spot-checked: syncPush.ts:307-310 (`stopOf`), base.rs:223-239 | still CLOSED |

## Accepted limitations and rulings checked

- MC-15340: the ask is still the last step-1 check, after the record refusals (MA50). Holds.
- MC-15341 / MC-15347: one PR, two commits, a Gate 2 each, 1.5x triggers at 5,775 / 7,725 on the ruled figures (PLAN:441-447). Holds.
- MC-15342: rule 1 and rule 2 apply to bucket keys, `omittedList` asset refs and inlay ids. The one gap is the length cap (E2).
- MC-15343 / MC-15345: `fold = normalize('NFC').toLowerCase()` on the whole key, no OS input (MA52, MA54, MA58). Holds.
- MC-15344: rule 4 covers target-target and target-local pairs under the fold. Local-local pairs are excluded, which the rulings' "target key" wording supports. Holds.
- MC-15346: the probe runs before `pull_begin`, and its failure is a step-1 stop (K0b). The reading "the volume's own lookup" (PLAN:1199-1203) is flagged to the orchestrator. It is consistent with the ruling's text, which, unlike MC-15344, names no fold, so it is no finding.
- D:837 sweep limitation, B4 and O-5: carried unchanged. Not reopened.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- The probe's `symlink_metadata` does not follow the final component, but the OS follows links in ancestor segments. A link inside `assets/` can therefore make the probe report on a path outside `assets/` (one status byte to the page, no read, no write). The write route has the same exposure through `create_dir_all` and rename, so there is no new hole. One line in Security would make the reasoning explicit.
- S4a-1 could carry a Rust compile-time check that `io::ErrorKind::NotADirectory` exists on the CI toolchain. No toolchain is pinned in the repository: no `rust-toolchain*` file, and Cargo.toml sets only `edition`. This settles the plan's UNCERTAIN (PLAN:1187-1189) at build time, not at Gate 2.

## Simpler path (MC-777, advisory)

- S1 does not come from structure. It comes from one sentence that asks recovery to count packs nobody reads. Dropping that requirement removes the class. There is no rewrite candidate.
- The r5 key-set function plus the r6 probe is already the simple form G2o suggested. None found beyond that.

## Evidence and method

- Snapshot: /home/yor42/Projects/RisuTanium-sync4a, `git rev-parse HEAD` ab25a6f2039e2a33b0decf65da945f885bd45171. `git status --short`: untracked `Agents/mc/sync4a.md`, the plan, r1/r2 reports and `S4a-gate1-r3-adv.md` (not read). No tracked change.
- Read in full: PLAN-S4a.md r6; S4a-gate1-r2-opus.md; S4a-gate1-r2-adv.md; Agents/mc/sync4a.md; Agents/mc/sync3.md. r1 reports: headings and the closure tables as carried by r2.
- DESIGN.md:320-330, 413-420, 474-484 opened.
- Source opened:
  - syncPush.ts:40-100, 240-440
  - baseRecord.ts:1-110
  - syncNativeFake.ts:50-140, 425-470, 620-660, 716-741, 860-920
  - syncPush.test.ts:225-245
  - tauriFilesStore.ts:115-131, 140-180, 320-336
  - keyRules.ts:87-145
  - buckets.ts:120-160
  - push.rs:50-65, 790-830, 1040-1065, 1480-1495, 1550-1640, 1690-1700, 1795-1830
  - session.rs:225-265
  - base.rs:118-156, 308-338, 537-578
  - asset_batch.rs:130-175
  - app_fs.rs:1-50
  - chunked_io.rs:1-15, 36-44, 110-192
  - view.rs:38-48
- Commands: only `sed`/`grep`/`git rev-parse`/`git status`/`sha256sum` reads. No test, build, mutant or `pnpm check` was run.
- Every behaviour claim above is reasoning from source, labelled as such. S1's predicted production path is traced through push.rs:1607-1624, syncPush.ts:251-268 and base.rs:315-323, not executed.
- Artifacts: none outside the repository. The only repository write is this report.
