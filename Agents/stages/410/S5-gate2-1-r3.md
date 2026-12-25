[EDITORIAL]

# Gate 2, round 3 (remediation re-check): PR 1 of #2585 (#410 S5)

Snapshot: uncommitted tree of `claude/sync5` at HEAD bc3e74e86, 2026-12-25. Diff under review: `sync5/fix2/fix.diff` (10 test files). 37 entries in `git status --porcelain` at the end; `git diff HEAD --check` clean. I changed no repository file.

## Summary

- G1 is closed. Both parts of its closure condition hold and are red by assertion without the fix.
- No SUBSTANTIVE finding. Three EDITORIAL ones; none has to change before this PR merges.
- One borderline item for the orchestrator (E1): T16b asserts an answer Rust does not give. I rank it EDITORIAL because no production path, other test or planned PR 2 row reaches that state.

## G1 (read, and executed)

- `pushVerify` takes the view after its phase check, on the pass path and the `verify-failed` path. Rust does the same (`run_verify_with` adopts before it looks at `ok`; an error from `verify_run` adopts nothing).
- Mutants of mine: snapshot kept on the pass path only: T3 red. Kept on the fail path only: T1 and T2 red. Old newer flag kept: T3 red. All AssertionError.
- Row 3: **verified**. `run_recover` allows only Idle, Advanced and Failed. A passing verify leaves Verified (`order`). A failing one records the snapId, and `verify-failed` is answered before the view's roots are read. After an advance there is no push pending. A new session has no view. One narrow exception, see E3. The r2 closure condition did not rest on row 3.

## Comparison rows checked against Rust (read)

| Row | Success | Error paths | Result |
|---|---|---|---|
| View snapshot | `run_view` and verify adopt | verify errors adopt nothing; injected fake failures throw first | agrees |
| Verified links | `mark_verified` only; publish no longer sets them | `fail()` clears them | agrees |
| Machine snapId | `begin_with`, `resume_published`, `repair_begin`; kept by `fail()` | publish and verify use it; advance also needs the pending to match | agrees |
| `bad` | `read_one`, `leaf_head`, `stage_all` add; `locate` and `need` consult | a damaged read is kept | agrees, except record creation (E2) and republish (E1) |
| `need` | `view::need`: located, not bad, and in R or in a push pending's pack; opens nothing | damaged or newer record gives no pending packs, no error | agrees |
| Pending packs | `drop_pull` ends them; `add_pack` not in repair | pack over a pull pending fails the push | agrees |
| `seen` and the view's record | once per session from the record; `persist_view_state` skips a newer view | verify-fail persists, verify-pass does not; discard writes nothing | agrees, except E2 minor |
| `recover` phase check | Idle, Advanced, Failed | order of stops is record, then newer view, then phase, as in Rust | agrees |
| Verify's use of `bad` | opens pending-pack envelopes, then closure against `bad` | failure records the root | agrees for closure oids; see E2 |
| Pack, stream, rank | reset by begin, repair_begin, resume, open | `fail()` keeps rank in Rust, fake resets it; unobservable in Failed | agrees |
| View required | need, stage, read, locate, leaf head answer `order` | stage makes no directory without a view | agrees |
| `recover` table cleanup | only over a parsed record; base and pending gens kept | missing record removes nothing | agrees |

**Departure where the fake agreed before:** one. `flushPack` now clears `bad` at once, so `locate` of a republished bad oid answers `ok` before the next view. Before, it answered `bad-only`, as Rust does. See E1. I found no other.

## Findings

### E1. EDITORIAL, known-limitation. The immediate heal of `bad` is not needed, and T16b pins it

- `syncNativeFake.ts:1786` deletes from `bad` at publish. Rust's `run_locate` reads the run view taken before the new pack, so it answers bad-only until the next view.
- `syncNativePull.test.ts:1344-1351` asserts `locate` is `ok` with no view in between, inside the describe "the fake answers as Rust ...". That is not Rust's answer.
- The report's reason (difference 6, "kept so syncRecovery's `damaged.has(side)` after a repair holds") is wrong. `damaged.has` is a separate set. Executed: with the heal moved to the next view (Rust's order), 361 of 362 tests in the five files pass, and the one red is T16b itself (`expected 'bad-only' to be 'ok'`). syncRecovery stays green.
- Why not SUBSTANTIVE: a wrong pass needs a run that reads a repaired oid again before a new view. `repairOwnTip` ends an unchanged run and no PR 2 stage I read plans such a read. The test's name is true one view later.
- One-line correction, now or in 2a: `await fake.view(token)` before that `locate` (the put_heals_bad case stays red, since the fake's `bad` is per oid). Optionally move the heal into `takeView`.

### E2. EDITORIAL, known-limitation. Differences missing from the list

- Rust's `verify_run` opens **every** envelope of the pending packs, so a damaged one outside the closure fails the verify. The fake opens only closure oids. Same leniency as before this change.
- Rust's `persist_view_state` creates a record when `bad` alone is non-empty (after a read that finds damage). The fake creates one only when `seen` is non-empty. Same as before.
- Minor: `RECORD_WRITERS` counts an empty `repairEnd`, a repeated `pullAddReplacing` and a `pullLanded` on a landed pull as record writes; Rust writes nothing. It matters only before a discarding close.

### E3. EDITORIAL, known-limitation (report wording, no code)

"`present` cannot be reached" has one exception: if the record write in `fail_verify` fails, the machine is already Failed and the in-memory record lacks `verifyFailed`, so `recover` in that session can answer `present`. The verify answers `io` then, not `verify-failed`, and the fake does not model record write failures.

## The listed differences and PR 2

None of 2 to 11 must be fixed before PR 2 relies on the fake for its planned single-session flow.

| # | Wrong PR 2 pass possible? |
|---|---|
| 2 busy vs `overlapped` | Only if a row forgets to assert `overlapped` false. 2a rows should assert it. |
| 3 no `stop_writes` | Accepted limitation; only view state flush. |
| 4 record not cached | Needs a row that edits the record mid-session. A test knob only. |
| 5 `bad` survives discard | Only after a discarding close, which follows a stop. Low. |
| 6 heal at once | See E1. Carry to 2a. |
| 7 view-only record survives discard | Affects "record byte-identical after Cancel" rows: mostly a false fail. Note for 2a. |
| 8 prepare failing on the record | Needs a pull taking the pending mid-push; one sequential run cannot. |
| 9 check order | Planted records only. |
| 10 repair_end table | Not reachable. |
| 11 temps, pruning, pack files | Nothing in the page observes them through the fake in PR 2's rows. |

Carry to 2a with 6 and 7: the two items of E2.

## Older test changes

Legitimate. No assertion changed (read in the diff). Executed:

- `readHeads` made a no-op: all four scenarios go red (syncPush "bad oid uploaded again", syncPushRows carry, S3-CRASH, S3-OWNTIP). So the reading session is what carries the planted damage.
- Product mutants in `syncPush.ts`, applied at load time, each still caught: recovery verify with an empty closure (S3-CRASH red); push verify with an empty closure (S3-VERIFYALL red); own-tip `need` answers ignored (5 S3-OWNTIP red); dedupe ignores `need` for oids in R (S3-DEDUPE-R red); carry ignores `need` (S3-CARRY red).
- Meaning narrows in one honest way: "damaged" in these rows now means "found bad by an earlier read". Rust's `need` opens no envelope, so unread rot is not detected by dedupe or own-tip repair. That is existing product behaviour, not a change here.
- The `view()` lines in pullTree, pullClasses, syncPull and syncSession are setup Rust requires.
- syncPullRows: viewing first creates the record the comparison then holds fixed; a begin would still change it.

## New tests fail for the right reason (executed)

Load-time mutants on syncNativePull (baseline 113 passed), each red by AssertionError or the expected `order`:

| Mutant | Red |
|---|---|
| snapshot on pass only / fail only / old newer flag | 1 / 2 / 1 |
| verify ignores missing and bad closure oids | 1 |
| no recover phase check | 2 |
| reads do not add to `bad` | 1 |
| reads see unviewed objects | 1 |
| pullDrop keeps pending oids | 1 |
| view makes no record | 2 |
| wrong-token close resolves | 1 |

## Rebuttals

The report's one rebuttal (G1 row 3 unreachable): ACCEPTED, with the E3 exception.

## Maintainer questions

None. No `new-risk` hold.

## Executed, read, not run

- Executed: five files (syncNativePull, syncPush, syncPushRows, syncRecovery, syncPullRows) 362 passed; the mutants above; one run at a time, memory checked first. One mutant (`no_heal`) was skipped for low memory; `heal_at_view` covers its question.
- Read: `fix.diff`, the report, r2, the fake's state methods, `session.rs`, `push.rs`, `view.rs`, `pull.rs`, `base.rs` parts, `repairOwnTip`, PLAN-S5 stage 2a to 2c excerpts.
- Not run: cargo, the compiled test exe (no Rust or vectors in this fix), `pnpm check`, any build, the other 23 files (the brief reports 28 of 28 passing).
- Limit: type correctness of the changed test files rests on the queued type check.

## Artifacts

All mine, under `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g2p1c`: `mut.config.mjs`, `run.sh`, `*.log`, `.vite-cache\`.
