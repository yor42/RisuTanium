[EDITORIAL]

# Gate 1 round 3: #1447 Stage B plan v3 (opus-reviewer, [workflow-dispatch:1447b-g1r3])

## Summary
- Reviewed `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\stageB-plan-v3.md`. I re-hashed it: sha256 F1698D26DB5D9095A9A7CA80B8BB342FDC04A2D59CA85CB1ACDC56B10F2CBA27, which matches the brief.
- Source: worktree `C:/Projects/RisuAI/.claude/worktrees/1447-stage-b` at HEAD 597f4c67089af71eef05da4bb5dff3f77d3af96f. `git status --short` returned 0 lines.
- **N1 is fixed.** I re-executed the round 2 flush probe, extended to every v3 leg that flushes (B2 (a)-(f) and B11), on a model of v3 sections 3.4 and 5 under the repository's vitest 4.1.12:
  - on correct code, every leg passes;
  - the v2 lookup flush still fails on correct code, which confirms the cause;
  - every mutant the plan names for these legs (M81, M82, M53 for update, delete and `removeScript`, M72, and a refused update that revokes) is killed by the leg the plan names.
- **E-a to E-d are fixed.**
- **Audit of every test row.** No other leg flushes off the chain or too early. B8 and B9, the only RR rows, fail on 597f4c670 by assertion for the intended reason.
- **Re-attack of the critical contracts:** no regression. The v2-to-v3 line diff touches only the N1/E-a..E-d text, the MC-9907 ruling and the dispositions. Sections 6 to 8 (restore, Worker boundary, forward compatibility) are byte-identical to v2.
- **One EDITORIAL finding (R3-E1):** on the boot first-life path, M78 is equivalent in its "release in `finally`" form. The plan should say which form Gate 2 runs.
- No SUBSTANTIVE finding, so the streak of two substantive rejects ends here.

## Findings

### R3-E1 EDITORIAL (known-limitation wording; fix-in-this-PR as one sentence in section 11)
- M78's first-life half reads "script seal released on ... a boot first-life reload", killed by the "B10 first-life leg".
- On that path `runRtbBootRestore` never reaches its `finally`:
  - it sets `handedOff = true` (rtbBootRestore.ts:411);
  - it calls `deps.reload()` (:414);
  - it then `return await new Promise<BootImportEnd>(() => { })` (:424), which never settles.
- So the `finally` release block (:445-474, guarded by `!handedOff` at :448) never runs on first life. A mutant that drops the `!handedOff` guard for `scriptSeal`, or moves `scriptSeal?.()` out of the guard, changes nothing that can be observed: it is equivalent. The B10 leg cannot kill it, and a Gate 2 that runs M78 in that form would record a false "survived".
- The killable first-life form is a release placed on the first-life path itself, for example next to `held.release(true)` at :412. The B10 leg ("after `reload` is called, `approveScript` returns `sealed`") kills that form.
- Correction: in section 11, define M78's first-life half as "`scriptSeal` released before `reload` on the first-life path". Note that a release inside `finally` is equivalent there, because that path never settles.
- No defect can ship from this, and no test passes vacuously: the designed leg is correct; only the mutant's definition is ambiguous.

## Rebuttals from the previous round
None. Round 2's findings (N1, E-a to E-d) are all ADDRESSED in v3 and none is rebutted, so there is nothing to answer ACCEPTED or NOT ACCEPTED.

## Verification of the round 2 dispositions
- **N1: FIXED.**
  - Section 9 now has a flush rule (plan :230): an awaited `removeWorkspaceScriptApprovals('zz')`, never a lookup, status read, reset or pre-enqueue refusal, never `deleteWorkspaceSettled`. No-write legs take `n = store.writes.length` after seeding and assert byte equality plus no approvals key in `store.writes.slice(n)`.
  - The B2 row (:242) has the flushed legs (a)-(f). The B11 row (:251) flushes every leg. The M25, M53, M72, M81 and M82 killer cells (:278-298) name the flushed legs.
  - Checked against source:
    - `memoryByteStore.ts:59` pushes to `reads`; `:78` and `:111` push to `writes` only when a write succeeds. So the `slice(n)` assertion is meaningful.
    - `deleteWorkspace` and `deleteWorkspaceNow` are synchronous (workspaceModel.svelte.ts:192-194, :203-218).
    - `deleteWorkspaceSettled` calls `deleteWorkspaceNow` before its first await (:197-199).
    - So the planned `void removeWorkspaceScriptApprovals` after :216 is on the chain before the test's flush is enqueued. This depends on E-a, which v3 now states.
  - Executed: see Evidence, run.out.
- **E-a: FIXED.**
  - Section 5 (:166) says: enqueue synchronously with `chain = chain.then(step)`, nothing awaited before it, the store import inside the step.
  - It also says `approveScript`, `revokeScriptApproval` and `removeWorkspaceScriptApprovals` await nothing before calling it, and the reset enqueues the same way (:170).
  - Section 3.4 (:122) says the update's revoke is on the chain before `updateScript` returns.
- **E-b: FIXED.**
  - Section 3.3 (:109) names the participants: every entry with the same string `id`, newer entries included; every holder that is not newer is corrupt. Its fail-closed reasoning (:114) matches `takenIds` (workspaceConfig.ts:943-951, as round 2 cited).
  - The B1 leg is present (:241), and M85 is added (:301).
  - Side check: `removeUnreadableScripts` (:124) does not revoke. So removing an ok entry that was demoted to corrupt for sharing an id with a newer entry cannot remove the newer entry's approval key. This is consistent.
- **E-c: FIXED.** B15a (:255) now:
  - checks the canary config through `DBState` before the export;
  - keeps `result.bin.length > 0` and `result.rtb.length > 0`;
  - gives the correct reason why the `.rtb` part is a side-section guard only.
  - B15b (:256) carries the same guards.
- **E-d: FIXED.** The cause is added to R-6 (:325), and the C2 note is in section 15 (:350).
- **Maintainer ruling 2026-12-09 (keep revoke-on-update):** recorded as MC-9907 (:154) and in the dispositions (:369). The mechanism is unchanged from v2, and round 2 already found it sound.

## Audit of every test row (off-chain or premature flushes, RR meaningfulness)
| Row | Waits on | Result |
|---|---|---|
| B1, B3, B4, B5, B12, B16, B17 | no approvals chain | n/a |
| B2 (a)-(f) | chained flush `removeWorkspaceScriptApprovals('zz')`, expected `true` for ok and `false` for `v:2` | correct; executed on the model |
| B6 | each approve, revoke or remove is awaited directly; raw write between two lookups; pending-read seal leg | no `void` call involved; correct |
| B7 | the held-chain leg awaits a lookup only as a seal check after `clearScriptApprovalsForRestore()` set `sealed` synchronously; the approve and clear promises are awaited afterwards | correct (round 2 executed the M70 kill) |
| B8, B9 (RR) | awaited `installRtbRestore` / `runRtbBootRestore` (`entry: 'exit'` returns, :398-401) | see below |
| B10 | awaited runs; the first-life leg checks after `reload` is called | correct; see R3-E1 for the M78 form |
| B11 | chained flush on every leg, including the `removeScript` legs and the absent leg | correct; executed on the model |
| B13 | each reset awaited | correct |
| B14 (CG) | awaited `revokeAllToolGrants`; plan :284 limits M45 to the awaited form | acceptable; recorded limitation |
| B15a/b | awaited seeding and export | correct |

**RR rows B8 and B9 (reasoning, not executed: the test files do not exist yet).**
- The harness mocks `src/ts/storage/store/appStore` to the per-test memory store (restoreClearsFolderConsent.test.ts:34, :144-146).
- `rig()` passes `Partial<RtbInstallDeps>` and leaves the consent clears to the real default wiring (:171, :194-203).
- `load()` re-imports with `vi.resetModules()` (:91-103).
- A landed install keeps `consent/` bytes across the commit in this harness: the existing leg reads `stored()` equal to the empty folder file after `landed` (:215-217).
- So:
  - On 597f4c670 there is no script clear, and the seeded golden bytes (or the `v:2` bytes) stay unchanged. The assertion "exactly `{"v":1,"approvals":{}}`" fails by assertion, which is the intended defect.
  - After the change, the default script clear writes the empty v1 file into the same store, and nothing later deletes it.
  - The B8/B9 file imports no new module (base-run rule, :226), so it cannot fail at transform on the base.

**Regression side-check (reasoning plus grep).**
- The new `void removeWorkspaceScriptApprovals` runs in every existing test that deletes a workspace. Those are 8 test files that name `deleteWorkspace(Settled)?(`; the grep was COMPLETE over `src` and found 9 files, the 9th being WorkspaceManager.svelte, which is not a test.
- Over an absent file it reads and writes nothing, so exact `store.writes` assertions are unaffected.
- I found no exact `store.reads` assertion in those areas: the grep of `.reads`/`.writes` with `toEqual`/`toHaveLength`/`length` under `src/ts/process/mcp` gave 37 hits, all `writes`, COMPLETE for that pattern. Round 2 covered drive, workspace and utility.
- workspaceDeleteFolder.svelte.test.ts:22 and folderUndoHooks.test.ts:24 mock toolGrants with one export. scriptApprovals imports only a type from it, so this is unaffected.

## Re-attack of the critical contracts (brief)
1. **Restore order, stop, seal and release.**
   - Section 6 is byte-identical to v2 (line diff, Evidence).
   - On boot, the fourth clear goes between `folderSeal = folder.release` and `deps.clearGrants(plan)`. Its release is inside `if (!handedOff)` in `finally` (rtbBootRestore.ts:445-474).
   - The exit path returns (:398-401) and reaches `finally`; the first-life path never does (:424). This is consistent with the plan's kept/released table.
   - No regression.
2. **Worker boundary.** Section 7 is unchanged, and the v3 edits add no import. No regression.
3. **Format.** The only reader change is E-b. It is a v1 structural rule present from the start: it widens corrupt only to entries that share an id with a newer entry, and it fails closed. It does not conflict with S-d, which governs later changes, and a conforming writer never produces such a pair. No regression.
4. **Consent durability.** E-a makes every chained call ordered in call order, which is what the existing stores do. The revoke-on-update stays best effort with the hash binding as backstop (R-6, including the async-hash cause). No new escape.

## Simpler path (advisory, MC-777)
None found. N1 was a wrong test primitive, and v3 fixes it in the test rule only. The mechanism (a guarded read-delta-write chain, `void` calls from synchronous mutators, hash binding as backstop) mirrors toolGrants.ts and folderConsent.ts. A simpler mechanism would not remove a failure class.

## Evidence
- **Hash:** `Get-FileHash` of stageB-plan-v3.md gives F1698D26...BA27, which matches.
- **Worktree:** `git -C <worktree> log -1` gives 597f4c67089af71eef05da4bb5dff3f77d3af96f; `status --short` returned 0 lines.
- **v2 to v3:** `Compare-Object` of the two files' lines gives 78 changed lines, all in the Summary, sections 3.3, 3.4, 4 (MC table), 5 (lookup, writeApprovals, reset), 9 (flush rule), 10 (B1, B2, B11, B15a, B15b), 11, 14 (R-3, R-6), 15, the dispositions, the premises, the open items and the artifacts. Sections 6, 7 and 8 have no changed line.
- **Executed:**
  - Command: `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run --config <g1r3scratch>\vitest.config.mjs --root <g1r3scratch> --silent=false --reporter=verbose`.
  - Runtime: vitest 4.1.12, happy-dom, Node from PATH.
  - Exit 0, 1 test: a matrix that logs pass/FAIL per leg and variant.
  - Inputs:
    - `approvals.ts`, my model of v3 section 5: synchronous enqueue; store loaded by a dynamic import of a `vi.mock`ed module inside the step; decode states absent, ok, newer and corrupt (including the E5 rule); no-op delta writes nothing.
    - `mutators.ts`, my model of 3.4 and the delete: synchronous `updateScript`, `removeScript` and `deleteWorkspace` that fire `void` calls.
    - A memory store with the `memoryByteStore.ts` read/write/`writes` semantics.
  - Results (run.out):

    | Variant | Legs that fail (all others pass) |
    |---|---|
    | correct | only "B2b with LOOKUP flush (v2 text)" (control: the v2 primitive) |
    | M81 never revokes on change | B2b, B2c |
    | M82 revokes on at-only | B2d |
    | refused update revokes | B2e |
    | M53 fresh v1 over newer/corrupt | B2f, B11 delete v:2, delete corrupt, removeScript v:2, removeScript corrupt |
    | M53ok newer read as ok | B2f, B11 delete v:2, removeScript v:2 |
    | M72 no-op delta writes | B2d, B2e, B11 delete absent |

  - Limits: this is my own model of the plan text, not repository code (no Stage B code exists). It shows that the designed legs interleave correctly and fail on the named mutants under vitest's real dynamic import of a mocked module. It does not show that the eventual implementation behaves this way. Gate 2 must re-run the real legs and mutants.
- **Source read at 597f4c670:**
  - workspaceModel.svelte.ts :180-224;
  - workspaceDeleteGrants.test.ts (whole);
  - restoreClearsFolderConsent.test.ts :60-209, plus a grep of its tests and assertions;
  - rtbBootRestore.ts :390-474;
  - a grep of first-life/reload in rtbBootRestore.test.ts;
  - a grep of the mutator exports in workspaceConfig.ts (:408, :638, :673, :981);
  - a grep of `reads`/`writes` in memoryByteStore.ts (:23, :27, :59, :78, :111).
- **Enumerations:**
  - Files naming `deleteWorkspace(Settled)?(` under the worktree's `src`: 9 found, 9 listed; COMPLETE for that pattern.
  - `vi.mock` of appStore/toolGrants/scriptApprovals/workspaceConfig in the 6 named delete-calling tests: 6 hits, all listed; COMPLETE for that glob.
  - `.reads`/`.writes` exact-assertion grep under `src/ts/process/mcp`: 37 hits; COMPLETE for that pattern.

## Open items
- For the designer: R3-E1, one sentence in section 11 (M78 first-life form). It does not block implementation.
- None for the maintainer.

## Artifacts
All under `C:\Users\yor42\AppData\Local\Temp\risu-b715\1447b\g1r3scratch\`:
- `vitest.config.mjs`, `appStore.ts` (copied from g1r2scratch), `approvals.ts`, `mutators.ts`, `legs.test.ts` and `run.out`;
- the `.cache` directory vitest wrote;
- a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. Remove only the link, never recursively.

No repository or index writes.
