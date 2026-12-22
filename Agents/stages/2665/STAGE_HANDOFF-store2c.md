# Stage handoff: store2c (#2709, #2700, #2701)

Branch `claude/store2c` off `origin/main` `bfe31ae45`. Tier 2, critical: store2 fast-forward take/park/wait decisions over the acknowledged encoding, the persisted conversation lifecycle (tombstone lift, unreadable entries kept byte for byte), Guard B / dirty-dependency entries, and the plugin character write check. Plan: `store2c/PLAN.md` r3. Rulings: `Agents/mc/store2c.md`, MC-15260..MC-15266.

## Outcome
- #2709 N4 (MC-15264): a plugin write may carry a character whose chats shape the codec refuses only when this page already holds that id with a refused shape. The check is holder-counted, so an accepted duplicate cannot throw a save pass. It also covers the V3 setChar, setCharacter and setCharacterToIndex early checks.
- #2709 N1: on an MC-15121 converge, Guard B entries come from the taken copy's digests, not from mine's pre-take digests.
- #2709 N2: a test-side conversation oracle runs after apply (every take, including converge and Flow 2).
- #2701 (MC-15261): an unreadable or duplicate-id conversation is an opaque entry. It is kept by reference in the peer's order (MC-14674), and the read does not fetch units this page holds as placeholders (`heldKeys`, wired in `index.ts`). Only a change that touches it parks.
- #2700 (MC-15260, MC-15263): edit wins over delete.
  - Flow 1, the peer deleted and mine changed: keep mine.
  - Flow 2, mine deleted and the peer changed: take the peer's copy and lift the tombstone.
  - Flow 1b, the peer re-adds an id this page tombstoned: take it.
  - Busy here: wait (MC-15122).
  - Flows 2 and 1b also wait while the id has any run entry, aborted included (`utilityRunUnwinding`), so a delete-aborted run never settles a turn into the restored copy.
- Known limitation (MC-15265, MC-15266): that run's late usage writes, and its last-prompt record if the view was reopened, may land in the restored copy.
- No format change, migration, locale key or `server.cjs` edit. `.bin`/`.rtb` are unchanged.

## Left out
- #2699, the conflict row (MC-15262): after S4b, #2455.
- #2710, the live check.
- Nothing here is reachable from the Node UI until S4b; it is covered by module-driven tests only.

## Gates
| Round | Verdict | Finding |
|---|---|---|
| Gate 1 r1 | [REJECT] | F1 to F4 |
| Gate 1 r2 | [REJECT] | G1: no row on the real `heldKeys` path |
| Gate 1 r3 | [EDITORIAL] | |
| Gate 2 r1 | [REJECT] | F1: a delete-aborted run's late settle landed in a restored copy. Fixed by the unwinding wait. |
| Gate 2 r2 | [REJECT] | F2: a late usage estimate landed in the restored copy. Accepted by maintainer ruling MC-15265. |
| Gate 2 r3 | [EDITORIAL] | E-r3-1: widen the limitation wording. Applied, with MC-15266. |

All rounds were run by opus-reviewer. Reports: `store2c/g1-r*.md`, `store2c/g2-r*.md`.

## Evidence
- Regression rows were shown red before green by the coders. U-R8 drives the real run. The F1 row fails on the r1 diff.
- Mutants were killed. M-N1b is equivalent, as the plan predicted. The F1 mutants ran in scratch.
- Wide run in the worktree after the fix (`src/ts/storage/tests/store2`, `src/ts/process/utility`, `src/ts/plugins`):
  - before the fix (orchestrator): 736 files, 17,862 passed, 72 skipped;
  - after it (coder): 17,864 passed.
- svelte-check: 0 errors.
- CI is the full run.
- Coder reports are in `%TEMP%\risu-b715\store2c\` (`s12-report.md`, `s34-report.md`, `fix1-report.md`).

## Next
- #2699 after #2455 merges.
- #2710, the live check, which also exercises the edit-wins and opaque paths on a scratch Node server once a Node page reaches them.
