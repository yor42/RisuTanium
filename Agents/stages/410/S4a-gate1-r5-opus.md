[EDITORIAL]

# Gate 1 r5 (opus-reviewer, closure check): PLAN-S4a r8, #2583 / #410 S4a

## Summary

- Reviewed `Agents/stages/410/PLAN-S4a.md` r8 (sha256 013a9a24138e99716907d5364eab43d8d09ed0dfd123b09a55d59b67528c09aa, 1,773 lines; specification part 1-1275 read in full, Appendix A by its A.0 map only) in /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f20. No tracked change; untracked: the rulings, the plan, ADV and the eight round 1-4 reports.
- (1) Every SUBSTANTIVE finding of rounds 1-4 is closed in r8, and the closures hold against source (table under "Closure check"). G4o S1 is closed by moving the N2 refusal into `preconditions` right after `stop_newer`. That makes N2 true for every input. The DS1-DS13 table says which state each fake command runs over and why the others are left out. G4a F1 is closed by the T15 `stage_read` row, the writer `abort()` rule, arms and mutants, apart from its expected codes. The plan rebuts those codes, and I answer ACCEPTED.
- (2) PR1-PR4 hold, and so does the sweep W1-W7. For each seam line N1-N15 I checked the cited Rust and fake behaviour against source. For the decision-state cases I traced Rust's answer and the specified fake answer per state: every listed cell agrees (reasoning, not executed).
- (3) No r8 edit contradicts a ruling (MC-15340 to MC-15347), a DESIGN S4a requirement or a contract. Four EDITORIAL findings, all wording or bookkeeping a coder would settle at implementation. No new SUBSTANTIVE finding.
- No maintainer question. One orchestrator item: reading 3 (the `stage_read` stop code) is still the plan's own open reading. Record it as accepted beside readings 1 and 2, or rule it.
- Static review only. No test, mutant, build or `pnpm check` was run (Gate 1 on a plan). Every agreement claim below is reasoning from source.

## Findings

### E1 - EDITORIAL: S4a-VEC does not say which record fields it compares

- The plan (PLAN:377-381, :409-411, :762) says the fake must leave "the same answer, record and stage dirs" as Rust. It does not say which fields of the record are compared.
- Source, fake side:
  - The fake's `baseRead` hard-codes `startedAt: 1` (syncNativeFake.ts:416), and `FakePending` has no `startedAt` field (syncNativeFake.ts:59-67).
  - The fake's `table` comes from its own `tables` map and `checkOf` (syncNativeFake.ts:391-404). A fake loaded from a case's record therefore answers `missing` for every base.
- Source, Rust side:
  - Rust's `started_at` is the command's `now` (`run_begin` gets `now_ms()` from the command, push.rs:1721).
  - Rust's `table` comes from the real table file (push.rs:1652-1658). DS3 and every state built on it has a base with a real table.
- Result: a summary-to-summary comparison would fail on these two fields alone, with no seam defect.
- Fix: state that the producers pass a fixed `now`, or that the comparison drops `startedAt` and `table`. The decision answers do not depend on either.
- Bookkeeping in the same table: DS5 `pullDrop` "as DS4" says the stage T dir is deleted, but DS5 makes no stage dir. Write "pending cleared; no stage dir".

### E2 - EDITORIAL: "no tree read" in S4a-EARLY and P20 conflicts with step 1.1's `readView`

- Step 1.1 runs `readView` before `pullBeginRefusal` (PLAN:130-134). `readView` walks the closure of every ok root, T included, through `readObjects` (syncView.ts:243-256 and the walker at :161-199).
- S4a-EARLY (PLAN:776) and P20 (PLAN:714) assert "no tree read" before the record refusal. Taken literally, that is red on a correct implementation.
- MA84 ("after the walk") is still killable: the step-1.3 walk repeats the same oids, so it adds requests to the fake's `readRequests`.
- Fix: reword to "no read beyond `readView`'s own closure reads (the fake's `readRequests` equal those of `readView`)".

### E3 - EDITORIAL: two TS assertions rely on behaviour no fake mirror models

- S4-DAMAGED's main arm asserts "the location in `bad`" (PLAN:779). S4-LOCATIONS has a TS half, "two packs, first flipped: success; first in `bad`" (PLAN:768).
- The fake holds one location per object (`objects` map, syncNativeFake.ts:107-109), and N7 and N8 say its readers record no `bad` (PLAN:395-396).
- The mutant column of S4-DAMAGED already assigns `bad` recording to S4-LOCATIONS's and S4a-HEAD's Rust halves. Under PR1 these two TS assertions are not evidence.
- Fix: drop them from the TS arms, or label them Rust-half only.

### E4 - EDITORIAL (PR2 bookkeeping): two sources have no arm and no reason

- The step-3 re-check `has(key)` (step 3.2) and `has(meta)` (step 3.3) can reject: `has` calls `checkAddressable` and `appFsExists` (tauriFilesStore.ts:324-335). T15 lists the writer, `finish` and `writeAppInlay` failures, but not this one.
- N9's own deletion failure, in `pull_begin` and in `run_recover`, is not stated either: stop `io` before the write, or count and go on.
- Neither breaks a contract: the pending pull stays durable and nothing is replaced. PR2 asks for an arm or a stated reason for each.
- Fix: join the `has` failure to T15's write-failure `io` row, and state N9's failure outcome (the `cleanup_tables` and `cleanup_own_temps` precedent, push.rs:1591-1596, is a count). Mark it UNCERTAIN until traced.

## Rebuttals from the previous round

- G4a F1, its expected stop codes (`missing` -> `missing`; an authentication failure -> `damaged`/`unreadable`). The plan rebuts them with T15's `io` naming the key, plus reading 3 (PLAN:1135-1139, :1244-1248).
  - **ACCEPTED.** D 5.2.3's `missing` and `damaged` copy (DESIGN.md:378-381) names the pushing device and asks it to re-upload or to run Check and repair. `bad` holds folder locations. A stage file is this PC's own copy, which `stage_objects` verified against the oid when it staged it (step 3.1). A failure there is local, so `io` naming the key is the coherent code, and adding nothing to `bad` is correct.
  - What G4a's closure condition needs is met: a named stop, the writer aborted, nothing `finish`ed, the pending kept, arms and mapping mutants (MA96-MA98). Only the asserted code is in dispute.
  - The rebuttal is accepted on source. The reading itself is still the orchestrator's to record (Orchestrator items).

## Closure check (rounds 1-4, against source)

| Finding | r8 closure | Source checked | Result |
|---|---|---|---|
| G1o S1 / G1a F3c (a moved asset is not staged or appended) | step 3.2 routes (a) and (b), staged then `pull_add_replacing` (N4); S4a-MOVEASSET, MA36, MA61 | contract.ts:86-92 (`finish` keeps an existing value) | CLOSED |
| G1o S2 / G1a F1 (nested key write route) | step 3.2: writer in the key's own folder; N12; store wrapper; S4a-NESTED, MA37 | chunked_io.rs:113-127 (final key in the writer's folder), :128-140 (`create_dir_all`) | CLOSED |
| G1o S3 / G1a F2 (hash-name binding) | step 1.6b; T10; S4a-HASHBIND, MA38 | - (carried) | CLOSED |
| G1o S4 (MA14, MA28 fixtures) | "Close assertions" on the fake's `closes` log; N6 | syncNativeFake.ts:137, :332-334; N6 pins tests_session.rs:463-498 (checked by G4a) | CLOSED |
| G1o S5 (`pull-pending` -> `internal`) | `STOP_CODES` + MA39a wire arm | syncPush.ts:49-56, :307-310; no other `PushStopCode` consumer (grep: 0 outside syncPush.ts) | CLOSED |
| G1o S6 (orphan stage reclaimed only at `pull_begin`) | N9 in `run_recover`; every push run calls `recover` | syncPush.ts:377 is unconditional; push.rs:1591-1596 placement | CLOSED |
| G1a F3a, b, d (INV-REF row; small too-new leaf; `order` refusal) | S4a-INVREF MA41/MA64; MA42; S4a-PENDING MA43 | - | CLOSED |
| G1a F4 (`pre.omitted` from the full listings) | step 1.6 "Omitted refs" | - (carried) | CLOSED |
| G2o N1 / G2a F1 (gate placement) | gate after `recoverPending`, before `publishCheck` | syncPush.ts:374-401 order | CLOSED |
| G2o N2 (file versus folder) | rule 4; store wrapper | - | CLOSED |
| G3o S1 (recover widening) | N3: filter KEPT; S4a-RECOVERPULL, MA72 | push.rs:1606-1612 (`kind == "push"`, count from the filtered pending) | CLOSED |
| G3a F1 (frame `damaged`) | T3/T7/T8; S4a-FRAME (a)-(d); MA73-MA75, MA92 | - (checked in r4, unchanged) | CLOSED |
| G4o S1 (N2 against `preconditions`) | (a) N2 sits in `preconditions` after `stop_newer`, before the `choice` return, and states its answer by input; (b) S4a-CLOBBER arms 1-2 red on ab25a6f20, arms 3-5, and the Stop reachability row corrected; (c) DS1-DS13 with exclusion reasons (a), (b); mirror columns say what is not modelled; (d) premise rows | push.rs:1116-1137 (`preconditions` before `machine.begin`); :1279-1314 (`stop_newer`, `with_choice` return, NFF on a base mismatch counts only ok tips; with no base, any root); `preconditions` has no production caller but `run_begin` (grep: push.rs:1131 only); base.rs:223-239 (`begin_push` drops a non-push pending's packs and overwrites the kind); push.rs:1721 the only `run_begin` caller | CLOSED |
| G4o E1-E3 | N9 after refusals with DS12/DS13 arms and MA95; T15 pass-through row; N15 and `PULL_OID_BATCH` | view.rs:46, :587-590 (`parse_oids` cap); syncNative.ts:406 (no split); syncView.ts:170-199 (re-queue `deferred` first) | CLOSED |
| G4a F1 | T15 `stage_read` row; step 3.2 abort; S4a-BIG stage-failure arms; S4-MISS/S4-DAMAGED leaf-above-cap arms; MA96-MA99, MA103 | contract.ts:94-95 (`abort` never rejects); chunked_io.rs:200-211 (`abort_chunk_with` removes the temp only) | CLOSED (codes: rebuttal ACCEPTED) |
| G4a E1-E3 | N15; S4a-KEYS 4,103 bytes; size note | 7 + 17x240 + 16 = 4,103; N13: 7 + 16x240 + 16 + 233 = 4,096 | CLOSED |

## PR1: seam lines against Rust and the fake

| N | Rust claim, checked | Fake/wrapper claim, checked | Shared case can pass in both suites |
|---|---|---|---|
| N1 | `stop_newer` order: record state through `usable_base` (session.rs:133-140: ReadFailed `io`, Damaged `base-damaged`, Newer `newer`), then newer indexes and roots (push.rs:1256-1277). `stopped_by` sets `stop_writes` on `newer` (push.rs:1099-1105). Presence test of any root state, verify-failed first (push.rs:1611-1615) | the fake's `baseRead` throws `newer` and returns `damaged` (syncNativeFake.ts:381-389); the TS view's roots hold every classified root (syncView.ts:244, :269), so `rootIds` matches Rust's any-state test | yes: DS2-DS5, DS7-DS13 cells agree with the stated order |
| N2 | as in G4o S1 above; after S4a the refusal sits before precondition 2 and the `choice` return | `pushBegin` checks the phase, `usableRecord` and the view's `newer`, then begins over any pending (syncNativeFake.ts:458-472); the refusal is added after those | yes over DS4-DS6, DS11, DS12 (`pull-pending`/`newer`/`base-damaged` both ways); the exclusion (b) holds because the TS push runs preconditions 2 and 4 before `pushBegin` (syncPush.ts:396-402) |
| N3 | `run_recover`: `stop_newer`, the phase `order`, the cleanups, then the push-only filter (push.rs:1574-1626) | `recover` has no view check and no kind filter today and answers both counts 0 (syncNativeFake.ts:430-455); no production TS reads `tablesRemoved` or `tempsRemoved` (grep: syncNative.ts:182-183 only) | yes: DS7 `absent` with packs, DS8 `present` (the fake adopts the root body from the case's plaintext), DS9 `verify-failed`, DS10 `absent` with 0 packs, DS11 `newer` once the view check is added, DS12 `base-damaged` |
| N4, N5 | new; `stop_newer` first, as N1 | new; "not modelled" stated (writer bound; `committing`) | yes; E1's field projection applies |
| N6 | tests_session.rs:463-498 (G4a opened it) | `closes` log (:137, :332-334) | n/a (none) |
| N7 | `Entry {offset, len, plain_len, chunk_size, kind}` (envelope.rs:293-301) | new: ignores `damaged`, reads its `bad` set | yes |
| N8 | new commands; `read_objects` wire unchanged | `call` runs `onCall` before the command (syncNativeFake.ts:217-219), so the S4-MISS above-cap drop works; `readObjects` gives `missing`/`damaged` (:357-368) | yes |
| N10 | `free_bytes_of`: unix `available_bytes`, windows `GetDiskFreeSpaceExW` (sink_desktop.rs:112-125) | configurable | yes |
| N11, N13 | `asset_path` = `addressable_violation` then `guarded_asset_path` (push.rs:816-821; asset_batch.rs:107-160); `KEY_CAP` 4,096 bytes (push.rs:59, :935) | rule 1 (keyRules.ts:87-145, :219-240). Every key Rust refuses is refused by rule 1 first: NUL and control characters, `\`, leading `/`, `:` on every platform, empty or dot-led segments, segments ending in a dot or a space, so no dot-and-space-only segment remains; the guard's `assets/` prefix is rule 1's | yes: no key rule 1 admits draws `bad-request` |
| N12 | `remove_key` removes a file, a link or an empty dir, never recursively (app_fs.rs:39-51); `abort_chunk_with` removes only the temp (chunked_io.rs:200-211); `finish` onto a folder: `is_file` false, then rename fails (chunked_io.rs:162-189) | listing: temps skipped, files at any depth, a link only while it resolves (tauriFilesStore.ts:153-176); `has` false for a folder (:324-335) | yes (`folderCases` replay) |
| N14, N15 | `parse_oids` cap (view.rs:587-590); `MAX_REQUEST_OIDS` 65,536 (view.rs:46) | wrapper split new; `readObjects` wrapper does not split (syncNative.ts:406) | yes |

## Advisor rules and sweep

- PR1: each fake addition in "Expected files" has an N line or is injection or a log (`failAt`, the oid-count log). E3 names two TS assertions outside PR1.
- PR2: T0-T16 cover the advisor's source list. E4 names two left-out arms.
- PR3: the N2 behaviour is restated in "Rust commands", "TS push changed" and "Stop reachability", and every restatement agrees with N2. The premise rows for the edited lines are present (PLAN:1159-1190).
- PR4: r8 adds no rule to step 1.6a. It cites only reading 1.
- W1 (close log, no record-bytes rows), W2 (T1 arms and MA83a-e over DS4/DS8/DS10/DS11/DS12), W3 (N14 bodies), W4 (N4/N5 mirrors and DS cells), W5 (MA24 withdrawn), W6 (each listed arm is present: T3 MA92, T5, T11 MA94, T12, T6 MA93, T15 MA90/MA91) and W7 (S5 obligation, reading 2) are all applied.

## Accepted limitations and rulings checked

- MC-15340: the ask is still the last step-1 check (T13, MA50). MC-15341/MC-15347: two commits, triggers on 5,775 / 7,725, and the bottom-up at 5,675 / 5,655 (no trigger on the estimate; the S4a-1 ask is disclosed). MC-15342 to MC-15346: rules 1-5 unchanged since r7. No reopen trigger fired for residues 1-7, B4, B7, O-5, O-6 or A-S4a-6.
- The commit placement of the mutants is consistent between the table (PLAN:828-934) and the per-commit lists (PLAN:562-563, :574-576): MA95, MA100, MA101 and MA103 in commit 1; MA96-MA99 and MA102 in commit 2.

## Maintainer questions

None.

## Orchestrator items (no label)

- Reading 3 (PLAN:1244-1248) is still open in the plan's own words. Record it as an accepted reading beside readings 1 and 2, or ask for a ruling. The rows and mutants differ only in the asserted code.

## Non-blocking improvements (advisory)

- None beyond E1-E4.

## Simpler path (MC-777, advisory)

None found. The r8 changes close the round-4 findings inside the existing mechanism. None of E1-E4 comes from the subsystem's structure.

## Evidence

- Snapshot: /home/yor42/Projects/RisuTanium-sync4a, HEAD ab25a6f20, `git status --short`: untracked rulings, plan, ADV and the round 1-4 reports only.
- Read: PLAN-S4a.md:1-1308 (spec and the A.0 map); Agents/mc/sync4a.md; S4a-advisor-r1.md; S4a-gate1-r4-opus.md and -adv.md in full; the round 1-3 reports by their finding headings and G1a F3's text; DESIGN.md:374-398.
- Source opened:
  - Rust: push.rs:55-62, :370-400, :450-472, :812-822, :1010-1030, :1090-1140, :1250-1320, :1570-1667; base.rs:189-245; session.rs:133-140; tests_view.rs:224-256; envelope.rs:290-302; view.rs:40-48, :583-595; sink_desktop.rs:104-126; asset_batch.rs:95-165; chunked_io.rs:1-60, :100-215; app_fs.rs:36-52.
  - TS: syncNativeFake.ts:50-180, :215-260, :325-480; syncPush.ts:40-62, :240-312, :355-440; syncView.ts:30-80, :160-203, :236-280; baseRecord.ts:1-110; syncNative.ts:398-412; contract.ts:70-100; keyRules.ts:80-150, :215-242; tauriFilesStore.ts:150-178, :320-337.
- Greps: callers of `preconditions(`, `stop_newer(`, `begin_push`, `run_begin(`; `tablesRemoved|tempsRemoved` in production TS; `PushStopCode` consumers; `TAURI_MAX_SEGMENT_BYTES`; `KEY_CAP`; `startedAt: 1` in the fake; stale references in the spec part (MA1, MA39, MA24, `pending_packs`, "record bytes equal").
- Commands: `sed`, `grep`, `awk`, `wc`, `sha256sum`, `git status`, `git log`; all were reads. No test, build, mutant or `pnpm check` was run.
- Artifacts: none outside the repository. This report is the only repository write.
