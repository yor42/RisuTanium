[EDITORIAL]

# Gate 1 round 5: #1632 (T8 of #1619) ChroMemory used-store release after idle (v5 delta)

Reviewer: opus-reviewer, fresh and independent. I did not write this plan, and I was not the designer, the advisor or any earlier round's reviewer.

Snapshot:
- Worktree `C:/Projects/RisuAI/.claude/worktrees/1632-t8` at 2afae710e (`git rev-parse HEAD` = 2afae710e1bea449f8d167191f10f800f0b6ebc5).
- `git status --short` before and after my runs shows only untracked `Agents/mc/1619-t8.md` and `Agents/stages/1632/`. `git diff --stat` is empty. `git status --short --ignored -- src` is empty.
- The plan is `Agents/stages/1632/PLAN.md` v5. It is byte-identical to `%TEMP%/risu-b715/1632/PLAN-v5.md` (checked with `cmp`).

Changed critical contract: the persisted-vector write lifecycle. That is the order of the release persist against dispose, key removal from `denseStores`, and the next read or write of the same chat.

The brief asked for [PASS]. The gate token set in `review-change` is [APPROVE], [EDITORIAL] or [REJECT], so I use [EDITORIAL]: there is no SUBSTANTIVE finding and one EDITORIAL finding.

## Summary

- **Round 4 S1 and S2 are CLOSED. I confirmed this by running the tests, not only by reading them.**
  - **Fixture rule F-SW is in place.** Every edited send now goes through a fresh slot index, and the premise assertions sit where round 4 asked for them.
  - **I re-ran the designer's files from my own scratch directory.** Their results match the recorded output exactly.
  - **I also wrote an independent version from the plan text.** It reimplements the helper, `deferredStore`, E1, E2 and the A10m setup, and adds negative controls. It gives the same results.
- **E1 and E2 are red on main with exactly the intended messages.**
  - E1 fails at its vectors assertion with `expected 29 to be 30`.
  - E2 fails at `readHead().g` with `expected 2 to be 3`. Its `docCount(e3) === 1` premise passes first, so the failure is the skipped persist, not "nothing embedded".
  - The stage 3 precondition is met on independent execution. The implementer's in-place pre-check stays as the PR record.
- **The C2 reclassification is correct.**
  - The red on main is not a broken test. The spy runs: `atDispose` changes from its `'never'` sentinel to `undefined`.
  - The red shows main's real order: dispose comes first, then the snapshot is written.
  - That order is the I-8 (b) property the plan changes, and E1 and E2 show the user-visible defect it causes. C2's spy is a guard of the new order that happens to be red on main. The plan labels it that way and does not call it a reproducer.
- **The delta does not touch Stage 1, Stage 2, Invariants or F-1 (a)-(e).** The diff hunks are only in the sections the delta table lists.
- **Every mutant still has a named killing test.**
- **The round 4 editorials are closed.**
- **One EDITORIAL finding:** the "Required tests" preamble still says guards have no pre-fix base. That is no longer true for C2's spy assertion or for A10l.

## Findings

### E1 EDITORIAL: the "Required tests" preamble contradicts two rows. Follow-up class: known-limitation (wording).

The preamble says "Guard = guard of a new rule. There is no pre-fix base (the timer or API is absent on main ...)". v5 now records two guards that are red on main:

- C2's dispose-spy assertion (X-C2). I re-ran it and got `expected undefined to be 'derived/chromemory-vectors/7-f0e42d91…'`.
- A10l, whose K send gets 29 vectors on main (X-A10l). I re-ran that too.

Each row states this correctly; only the preamble is out of date. Suggested wording: "Guard = guard of a new rule, normally with no pre-fix base. C2's spy assertion and A10l are red on main because main disposes before it persists. They are guards of the new order, not reproducers; E1 and E2 are the reproducers."

Not a finding, a note for the orchestrator: the header and the E1/E2 rows say "independent confirmation pending". This round supplies that confirmation. The implementer's in-place pre-check (Open items) is still the record the PR carries.

## Round 4 dispositions

- **S1 (A10m's failing embedder never called): ACCEPTED, closed. Executed.**
  - My `r5indep.test.ts` ran "A10m setup premise, switch=true" from the plan text:
    - `rebuildCause=chat-switch`, `sameStore=true`, unit 7 ends with " (edited)";
    - `calls@-1=0`, `calls@0=1`, batch of 1, `until-tS=612000`, `s0` clean;
    - main reaches 2 calls by `tS+1 200 001`.
  - Negative control, switch=false (the v4 form): `rebuildCause=null`, unit 7 unedited, 0 calls and no pause. So the switch is load-bearing, and the premise assertions would catch it if it were missing.
  - The designer's `v5release` A10m test also passed in my rerun.
- **S2 (helper fails at step 5; same-slot `EDITED79` sends; E1/E2 at risk): ACCEPTED, closed. Executed.**
  - My independent helper, run for `CHAT` and `a`, passes every step 7 assertion: `docs(e1)=1 g=1 unpersisted=true disposed=false warns=1`.
  - Negative control without the switch: it fails at `docCount(e1)` with `expected +0 to be 1`, which reproduces r4 S2.
  - Every same-slot `EDITED79` send now has a `SWITCH` before it: A10e e1/e2, A10e-switch and E2. The designer's A10e e1, A10e e2 and A10e-switch tests pass with unit 9 edited and g=3.
  - Required 3 (premise assertions) is present in the helper, A10m, A10e, A10e-switch and E2.
  - Required 4 (pre-check runs the helpers first; a failing helper goes back to the designer) is in the demonstration rule and Open items.
- **E1 (sweep UI-suite wording): ACCEPTED, closed.** `PLAN.md:381` now states the transitive import, the prefetch-on-open and the hybrid/prefetch-only rule.
- **E2 (`denseIndexer.ts:206` row): ACCEPTED, closed.** `PLAN.md:455` now reads "by reasoning (the `writeCount` accept check, M22)".
- **Process change ("Simpler path" r4): ACCEPTED.** The Executed premises section reproduces. The 34 designer tests I re-ran give the same 3 failures and the same logged values, apart from absolute fake-clock values.

## C2 reclassification (judged)

- **What is red.** On main, `denseStoreFor`'s loop (`shadow.ts:194-203`) queues `requestPersist(evicted, evicted.snapshot())` and then calls `dispose()` synchronously. So nothing is written before dispose (`atDispose=undefined`).
- **The data still lands on main.** The snapshot carries the rows, which is why the existing assertions (head chat a, 1 chunk) pass on main.
- **The ordering is the real defect.** The key leaves `denseStores` before the persist completes. E1 and E2 show the consequence: a second store reads the stale g=1 directly (vectors 29), and a skipped persist follows at `vectorPersist.ts:555` (g stays 2).
- **What C2 does now.** Its spy pins the new order (I-8 (b)) on the eviction path. It is red on main for a real pre-fix property and is not broken.
- **Classification.** The plan splits C2: the retimed existing assertions are a compatibility guard, and the spy is a new-order guard that exists only with stage 3. That is accurate. The plan does not claim C2 reproduces a user-visible defect, which is correct, since E1 and E2 carry that.
- **M13 kill (REASONING).** Under M13, the fire queues the snapshot and disposes before any write. `mem.writes` is still empty at that point, so `atDispose` is `undefined` and C2 fails. The kill holds.

## Delta against the accepted body and F-1 (a)-(e)

- `diff PLAN-v4.md PLAN.md` hunks are at v5 lines 3, 5-26, 55, 153, 226-268, 274-314, 318-371, 381, 455, 464-489, 547-548, 555 and 558-568.
- None falls in Stage 1, Stage 2, Stage 4, the Timeline, Invariants or Risks (v5 lines 79-152 and 160-205, and the Risks section). Line 153 adds only a scratch-status sentence to the stage 3 precondition. The mechanism, R1-R8, I-8 and F-1 (a)-(e) are unchanged.
- The F-SW `SWITCH` send is consistent with Stage 2 on the fix (REASONING from `shadow.ts:423-428,488-497,723-739`):
  - With no embedder, `fuseWithDense` returns before `denseStoreFor`, and `scheduleDense` is skipped.
  - `beginUse(SWITCH)` creates a record, and `endUse` deletes it through `arm` (no store).
  - The CHAT record is untouched.
  - The later CHAT send reuses the store from `denseStores` and moves the key to the end of the map (`shadow.ts:183-193`). That matches A10l's expected `[c, K]`.
- E1 and E2 on the fix (REASONING, consistent with the executed A10b-switch analogue):
  - At c's send, `enforceCap(c)` marks CHAT. Advance 0 starts its attempt, which holds at the chunk write.
  - The CHAT send's `beginUse` clears `evict`, marks b, and reuses s0 with the edited unit 7, so vectors are 30.
  - After `open()` the attempt writes g=2 and then cancels on the epoch.
  - `EDITED79` embeds unit 9 into s0 (`persistedG` 2), so the head reaches g=3.
  - b's store is clean, because the global job was replaced, so it releases on the clean path.
- Minor observation, not a finding. Under M21, A10e (e2) after the v5 switch is killed by its store-identity premise rather than by the dense state. A10c still kills M21 directly.

## Mutants: each has a named killer (COMPLETE, 26 of 26 listed)

| Mutant | Killed by |
|---|---|
| M12 | A10 (i) and `vectorPrefetch` |
| M13 | A10d, A10b, C2 (stage 3) |
| M14 | A10 (ii) |
| M15 | A10 (iii) |
| M17a | A10b, A10e (e1) at its not-disposed step |
| M17b | A10b-switch, A10e-switch |
| M18a | A10f (i) |
| M18b | O2, O3, A10f (i) |
| M19 | A10c |
| M20 | A10d, A10b, A10b-switch |
| M21 | A10c, A10e (e2) |
| M22 | A10h (i) |
| M23 | A10h (ii), A10t |
| M24 | C4 |
| M25 | A10j |
| M26 | A10t |
| M27 | A10c, A10f (i) |
| M28 | A10k |
| M29 | A10l |
| M30 | A10f (iii) |
| M32 | O10 |
| M33 | A10m (premises now executable on main), A10k |
| M34 | `vectorPersistLifecycle.test.ts:209` |

The list matches v4 (same IDs). v5 changes only the M13 and M33 text.

## Simpler path (advisory, MC-777)

None found for the mechanism. The executed-premises practice adopted in v5 removed the failure class of rounds 3 and 4: fixture facts visible only by execution. This round found no new fixture defect.

## Evidence

Runtime: Vitest 4.1.12 from the worktree `node_modules` junction, run with node, not pnpm. Command, run with the worktree as the working directory and `S = C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/r5scratch`:

`node C:/Projects/RisuAI/.claude/worktrees/1632-t8/node_modules/vitest/vitest.mjs run --root C:/Projects/RisuAI/.claude/worktrees/1632-t8 --dir S --config S/vitest.r5.config.mts <filter>`

The config is a copy of the designer's `vitest.v5.config.mts`: it spreads the worktree `vitest.config.ts` and adds `server.fs.strict: false`, the absolute setupFiles and a scratch include. All runs are on main 2afae710e. No implementation of the plan exists, so nothing ran against the fix; every fix-side statement above is REASONING.

| Run | Files (copies or mine in S) | Result |
|---|---|---|
| Designer files rerun | `v5evict.test.ts`, `v5release.test.ts` (copied unchanged from v5scratch) | `Tests 3 failed / 31 passed (34)`; failures exactly E1 `expected 29 to be 30` (v5evict:225, vectors), E2 `expected 2 to be 3` (v5evict:242, head g), C2 `expected undefined to be 'derived/chromemory-vectors/7-f0e42d91…'`. Logs match X-H1/H2, X-E-diag (`s0.disposed=true s1===s0=false held=1 vectors=29 state=partial rebuildCause=chat-switch`; `s1.persistedG=1`; reload `docCount(e4)=1`), X-E2v4 (`editedUnits=1 docCount(e3)=0`), X-A10l (`vectors=29`), X-A10m (`calls … =2 now-tS=1200001`), X-C2 (`atDispose=undefined`) |
| Independent (mine) | `r5indep.test.ts`, written from the plan text with its own `deferred()` store | helper CHAT and a PASS (`docs(e1)=1 g=1 unpersisted=true disposed=false warns=1`); negative control without the switch fails with `expected +0 to be 1` (asserted, PASS); `deferred(chunks)` holds an exit persist (`held=1`, g=1) and releases it to g=2 (PASS); E1 FAIL `expected 29 to be 30`; E2 FAIL `expected 2 to be 3` after its premises passed (`s1.persistedG=1 head g=2 docs(e3)=1`); E2 reload `docs(e4)=1`; A10m switch=true PASS (premises, timing, 2 calls on main); A10m switch=false (control) PASS with 0 calls |
| C3 and C5 copies | `c5copy.test.ts`, `c3copy.test.ts` | 18 and 30 passed (combined run `Tests 2 failed / 55 passed (57)`, where the 2 failures are my E1 and E2). Both copies' diffs against `hybridIndexer.test.ts` and `hybrid.test.ts` show only the absolute-import rewrites plus the planned C5 edit (`:271`) and the planned C3 lines after the third-chat send |
| Outcome copy | `v5outcome.test.ts` | 11 passed (X-O) |

Source read at 2afae710e:
- `shadow.ts:180-206,420-436,486-504,718-740`;
- `vectorPersistLifecycle.test.ts:270-297`;
- `denseFixtures.ts:53-57`.

Plan read: v5 lines 1-600 and the diff against v4.

Logs: `S/run-designer.txt`, `S/run-indep.txt` (first run; the control's regex was wrong, but the assertion message shows the intended failure), `S/run-indep2.txt`, `S/run-outcome.txt`.

## Artifacts

Everything is outside the repository, under `C:/Users/yor42/AppData/Local/Temp/risu-b715/1632/`:
- This file: `gate1-r5.md`.
- `r5scratch/vitest.r5.config.mts` (a copy of the designer's config).
- Copies of the designer's files: `v5release.test.ts`, `v5evict.test.ts`, `v5outcome.test.ts`, `c5copy.test.ts`, `c3copy.test.ts`.
- My own file: `r5indep.test.ts`. I edited it once to fix the control's regex.
- Logs: `run-designer.txt`, `run-indep.txt`, `run-indep2.txt`, `run-outcome.txt`.

No repository writes and no git or index operations. The worktree status is unchanged.
