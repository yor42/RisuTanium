[REJECT]

# Gate 2, round 1: PR 1 of #2585 (#410 S5), the native half

Snapshot: uncommitted working tree of `claude/sync5` at HEAD 2dcd07c06, 21 files, +4,828 / -256. Reviewed 2026-12-25 against PLAN-S5.md.

## Summary

- I found **no defect in the production code**. N25 to N35 do what the plan says, and live callers keep their behavior.
- One SUBSTANTIVE finding (F1). The cross-language vector test for request bodies does not check whether Rust accepts two of its five body families. One committed body is already one the real command refuses, and the test is green.
- F1 is a small, test-only repair: no production change, no plan change. It is the lowest-severity kind of reject. I label it SUBSTANTIVE because PR 2 builds on this binding and the plan calls the vectors "the only binding" of TypeScript to Rust (PLAN-S5.md:1095).
- One EDITORIAL finding (F2): comments that the diff made false.

## Findings

### F1. SUBSTANTIVE, fix-in-this-PR. S5N-BODIES accepts bodies that the real commands refuse

- **Classification:** verification-gap. **Plan-level:** no (the row at PLAN-S5.md:881 and the table row at :408 stay as they are).
- **Contract:** the bodies the page encoders build for N25, N26, N28, N30 and N32 are bodies the Rust commands take. `ts.s5.bodies` is the only place where Rust sees real page bytes.
- **Evidence:**
  - `src-tauri/src/sync_folder/tests_vectors.rs:1994-2019` (`consume_ts_s5`): `pushBegin` runs `parse_push_begin` and `heldSide` runs `parse_held_body`. `pullBegin` (:2008) and `pullCommitting` (:2014) only run serde.
  - `src-tauri/src/sync_folder/pull.rs:112-122`: `BeginBody.over` is `Option<Value>`, so serde takes any shape of `over`. The bounds of `held` are not checked on this path either.
  - `src/ts/drive/sync/tests/syncVectors.test.ts:413`: the second `pullCommitting` case has `supersedes: [s('x')]`. The id alphabet is `0-9a-v` (`record.rs:47`), so `x` is not in it.
  - `pull.rs:270-280`: `run_pull_committing` checks `ids_valid(&supersedes, ..)` and answers `bad-request` for that body.
- **Reachable state:** a page encoder that writes a wrong `over` or `held` for `pull_begin`, or a wrong id for `pull_committing`.
- **Expected:** `s5n_bodies_rust_parses_the_committed_page_bodies` turns red.
- **Actual:** it stays green, as it does today on the committed `x` body. Executed: the Rust test passes, and the fake refuses the same body with `bad-request`. Read, not executed: the refusal by the real Rust command.
- **Affected scope:** test evidence only. By reading, the current encoders do write what Rust accepts: `syncNativePull.test.ts` checks the `over` shape, and the DS vectors feed Rust that shape. No single run joins the two halves.
- **Closure condition:**
  1. The committed `pullCommitting` body uses a valid id. The same `s('x')` at `syncVectors.test.ts:388`, inside the opaque `choice`, is harmless but worth changing with it.
  2. The consumer runs every committed `pullBegin` and `pullCommitting` body through the checks the command itself uses, or through the command on a fitting record.
  3. Shown red by an assertion for a `pullBegin` body with a bad `over` (for example an unknown `phase`) and for a `pullCommitting` body with an id outside the alphabet.

### F2. EDITORIAL, fix with F1. Comments the diff made false or incomplete

| Place | What it says | What is true now |
|---|---|---|
| `base.rs:45-47` (module doc) | a root's `supersedes` "is not stored in the record" | `base.supersedes` stores it; lines 14-16 of the same doc say so |
| `pull.rs:384-388` (`run_pull_advance`) | the write "clears the pending"; only a missing `baseState` or `lineage` is `internal` | a choice with a `snapId` leaves the pending push S; the refusal of a bad choice shape, the release of held sides and `supersedes` are not named |
| `syncNative.ts:377` (`pullCommitting`) | "the three members the base advance adopts" | four, with `supersedes` |
| `push.rs:1771-1775` (`run_base_read`) | the summary is the base, the pending push and `verifyFailed` | it also carries `heldSides` and `mark` (the pending pull and `flushOwed` were already missing) |
| `pull.rs:240` (`edit_pull`) | "Edits the pull pending" | `choice_drop` and `held_side` use it for other members |

The first two matter most, because they describe the record contract.

## Answers to the questions

**1. N25 to N35.** They follow the plan, by reading, and the 35 `s5n_` Rust tests pass.
- Refusals come before any write or delete.
- Each command makes at most one durable record write, and a stage goes only after it.
- `pull_begin` with the same id keeps the stage.
- A damaged record is copied whole, exclusively and flushed before it is replaced.
- S names no packs.
- Older records keep their bytes: the new members are skipped when absent. A literal-byte test proves this for a push record. For pull records I rely on reading.

**2. Deviations of step 1a.** All are sound.
- Raw bodies for `push_begin`, `pull_landed` and `held_side` are what lets an unknown member be `bad-request`.
- The plan states "`over` without `choice` is refused" for N25 only.
- The 65th held entry as `io` is not reachable in practice (about five side stores).
- Numbering damaged copies from 1 to the first free name is fine.
- Newer before damaged is the plan's order.

**3. Wrappers, parser, classifiers, fake.** Wrappers and classifiers agree with Rust in order and answers. The parser reads `heldSides: null` and `supersedes: null` as empty where Rust calls the record damaged; that is not reachable, since `base_read` prints only what Rust parsed. The two `repairBegin` differences do not matter in this PR. The places where the fake is more lenient are listed under "PR 2 only".

**4. Safe to merge alone: yes.**
- The callers `pushBegin(token, snapId)`, `pullLanded(token)` and `pullBeginRefusal` without `over` are unchanged and behave the same.
- Page and host change body format in one build.
- All earlier vector sections are identical to HEAD.
- Two intended live differences: `base.supersedes` is written when an adopted root superseded something, and `hash_assets` is allowed in phase `Failed`.

**5. Tests.** Apart from F1, the rows prove what they claim. Records and roots come from the real commands. The fixture edits in older tests are legitimate: added `view()` calls, real commands in place of a shortcut, and one removed special case that makes its test stricter. I did not judge the mutants, which run elsewhere.

**6. Comments, errors, dead code, scope.** See F2. No scope excess, no added `any`, no TODO, `git diff --check` clean, CRLF kept in all 21 files.

## PR 2 only (nothing to do in this PR)

The fake is more lenient than Rust here, so a PR 2 test could pass wrongly. The first two are the ones most likely to matter.

1. After `over: 'damaged'` the fake's `pendingOids` is not cleared, so `need` answers false where Rust answers true (executed). The same holds after `pullAdvance` leaves S with no packs (read).
2. `repairBegin` over a newer view answers `ok`; Rust answers `newer` and stops writes (executed for the fake).
3. `pullBegin` misses an intact root whose body is a later version (`rts: 2`); the fake's `pushBegin` catches it (executed).
4. `pushBegin` and `pullBegin` accept a snapId outside `0-9a-v` (executed).
5. `sightings` and `firstSeen` persist across runs over a damaged record; Rust keeps them only in a record it can parse (executed for `sightings`).
6. The fake reads the live roots, not the last `view()` snapshot (read).
7. `over` without `choice` is judged after the view checks; Rust judges the body first (read).

## Non-blocking improvements (advisory)

- S5N-READ compares JSON values, while its plan row says "the same bytes". Comparing bytes for one frozen pull record would close that.
- No test shows that a failed record write in `push_begin` with `over` keeps the pull's stage. The code order is right.
- `set_aside` (`base.rs:1150`) copies before `write` can refuse an over-cap record, so repeated failures leave more copies. Serialising first would avoid it.
- `run_begin` (`push.rs:1165`) and `PushMachine::begin` have only test callers, hidden by the module's `allow(dead_code)`. The sibling `BaseFile::begin_pull` was made `#[cfg(test)]`; these could follow.
- "a session without a run view begins no push and no repair" (`syncNativePull.test.ts:941`) sits in the unrelated S4b-D block.

## Maintainer questions

None. No `new-risk` hold.

## Evidence

**Executed**

| Check | Result |
|---|---|
| Compiled Rust test binary, filter `s5n_` | 35 passed, 0 failed |
| Same binary: `tests_base`, `tests_pull::s4`, `tests_vectors::s2_vec`, `tests_scope` | 46, 69, 6 and 1 passed, 0 failed |
| Vitest: syncVectors, baseRecord, syncNativePull, syncPullRows, syncSession | 5 files, 464 tests passed |
| Vitest: syncPushRows, syncRecovery, pullRecovery, pullCommit, syncPush | 5 files, 227 tests passed |
| Parsed comparison of `syncVectors.json` with HEAD | only `s5` added under `rust` and `ts` |
| Decoding of the generated DS26, 32, 32m, 34, 38, 39, 41, 46, 47 records and the view reply | as the plan says |
| Scratch probe of the fake | the "executed" items above |
| `git diff HEAD --check`, line endings, scan for stale wording and `any` | clean |

The binary was built at 01:02, after the last change to the Rust test sources (00:19).

**Read:** the whole production diff in Rust and TypeScript, all test diffs, the live callers, and the plan rows.

**Not run by me:** cargo, `pnpm check`, a build, mutants, and the full `sync_folder` run. The coders report 469 passed, 1 failure they call pre-existing and 1 ignored for that run. I did not check that failure.

## Artifacts

All mine, under `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g2p1`: `vitest.probe.config.mjs`, `lenient.probe.test.ts`, `out.json`, `tv.diff`, `tp.diff`, `.vite\`. I changed no repository file.
