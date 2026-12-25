[EDITORIAL]

# Gate 2 of #2585 commit 2c, round 2 (remediation)

## Summary

- F1 and F2 of round 1 are closed. No substantive finding.
- The remediation did not touch which syncs an answer supersedes, or the order of writes. An Opus reviewer is not needed for that part. `syncRun.ts` differs from round 1 in one comment only; `syncAsk.ts`, `devSyncSandbox.ts`, `syncCases.test.ts`, `syncNativeFake.ts` and `syncRun.test.ts` have the same hashes as in round 1; `syncCases.ts` is unchanged in the tree.
- One EDITORIAL finding (two sentences in DESIGN.md). No blocker.
- Snapshot: HEAD a11cf69fc plus uncommitted 2c. All 17 hashes of `tree-r2.sha256` matched at the start and at the end.

## Findings

### E1. EDITORIAL, known-limitation: two DESIGN.md bullets are wider than the code

- **File:** `Agents/stages/410/DESIGN.md`, "Added by S5", bullets 1 and 2.
- **Bullet 1** says that an unreadable own last sync "is a question of its own". In `tableT` (`syncCases.ts`) this is true when there is no current tip, or every current tip is older than the base. With one newer tip (`above`) the run pulls or asks `diverged`. With one `unlinked` tip, or with several tips that are not all older, it asks `competing`.
- **Bullet 2** says that two or more older tips are each offered as "Use <device>'s". When the own root is damaged, the code asks `own-unreadable` instead, with no "Use".
- **Effect:** an S6 or S7 reader could expect `own-unreadable` or the "Use" list where the code does something else. No product behaviour is wrong; this table behaviour is from 2a.
- **Closure:** add "when no other sync is newer or separate" to bullet 1, and "when this PC's own last sync is not damaged" to bullet 2.

Note for the owner of the records: `STAGE_HANDOFF-S5.md`, "Gate record", row "2c, Gate 2 r2" still says PENDING.

## Questions of the brief

1. **F1: closed.**
   - `join` with only `§playground`, and `restored-pull` with only `§playground`, both ask `empty-publish`. With the old `tree.characters.size === 0` (my mutant m2) both rows are red: the run ended `done`.
   - Counts leave the hidden character and its chats out. With the filter removed from `countsOf` only (m4), the counts row is red.
   - The id rule is the shared `isHiddenSystemCharacter` (covers `§playground` and `§temp`).
   - Hidden beside a real one: `ownCharacters` removes only the hidden entry (read). Hidden only in the folder: not counted (row); the list still names it, and the handoff tells S7.
2. **F2: closed.**
   - The signature is the whole entry without `u`, `chaId`, `chatPage`, `lastInteraction`, `al`, `il`, `chats`. `chats` has its own signatures; `ChatEntry` has exactly `cid`, `core`, `chunks`, `alt`, and the last three are compared.
   - `al` and `il` are derived from the asset and inlay content of the same character (`coreHeadSteps`, `coreSideSteps` in `split.ts`). `dsp` is always written `true`. The other compared members come from the character's own fields.
   - Two synced PCs: probe P1 (the other PC changes `trashTime` and the greeting, this PC pulls for real, then both edit a preset) lists no character. I found no compared member that is made per PC.
   - With the old signature (m1) the six trash, greeting and unknown-field rows are red.
3. **Batched names: correct.**
   - Same caps (500 characters, 50 chats). A chat this PC has is named from this PC's core, any other from the folder's core. My mutant m3 (prefer the folder's name) makes "a chat both sides have is named as this PC has it" red.
   - Names are keyed by the core's content id and the maps are made per call, so no name can cross between syncs or calls.
   - `readFolder` ends: each pass removes a batch, and puts deferred ids back only when at least one id of that batch was answered.
   - A failed request leaves names empty only. Probe P2 (the names request throws): the list is whole, the chat name is empty, the fingerprint is the same. A failed batch can now leave up to 512 chats unnamed (the coder states this; accepted as cosmetic).
   - `named` is outside a `try`, but every read and parse inside it is caught.
4. **`holdsNothing`: correct.** A throw is caught and counts as empty. The only effect is one more question; `confirmedEmpty` then acts as usual.
5. **New rows:** red for the named defect, by assertion, not by setup (m1 to m4 above: 10 rows red, the other 84 green).
6. **Records:** the F3 items are applied. DESIGN.md has the MC-16033, MC-16035 and MC-16039 item 4 bullets (E1 on their width) and "when it is answered". The handoff has the `empty-publish` obligation and the mutant result. The PLAN amendments for F1 and F2 match the code. Item 4 (`record-full` asks `broken-sync` with Keep mine / Cancel) matches the plan and the code.

## Rebuttals of the previous round

None. All round 1 findings were accepted.

## Non-blocking improvements

None needed. If a later format adds a member to `ChatEntry`, the chat signature must take it too (the character entry already does).

## What was run

Scratch copy `%TEMP%/risu-b715/sync5/probe-g2c2`, through `lightrun.mjs`, `--maxWorkers=2`, no pnpm.

| Run | Files | Result |
|---|---|---|
| 1 | `syncDiff.test.ts`, `syncEmpty.test.ts`, my probe file (a copy of `syncDiff.test.ts` with 3 probes) | 79 passed, exit 0 |
| 2 | mutants m1 to m4 | 10 failed, 84 passed, every failure an assertion, as intended |
| 3 | the 3 probes, output to a file | 3 passed, exit 0 |

The probes print what they observe; they are diagnostics. P3 (a lone surrogate in `creatorNotes`) still gives a list.

## Not checked

- The other 39 sync test files and the coder's count of 1,714; the coder's `tsc` run and 7 mutants. The PR's CI is the full run.
- `pnpm check`, build, cargo (no heavy jobs by the brief's rules).
- The sandbox, a real folder, real memory use.
- Handoff statements about code outside this remediation (slot codes, the write-back without a reload): not traced. The `baseSeq` + 2 limitation matches `restoredAfterLanding`.
- The 82 mutants of `S5-mutants-2c.md` were made before this remediation and were not repeated.

## Artifacts

Under `%TEMP%/risu-b715/sync5/`: `probe-g2c2/` (scratch copy; mutants in `src/ts/drive/syncm1` to `syncm4`; `probe-out.txt`), `probe-g2c2-setup.py`, `probe-g2c2-mk.py`, `probe-g2c2-run1.log` to `-run3.log`. The `node_modules` junction was removed without recursion; the worktree's `node_modules` is intact. I wrote no tracked or untracked file in the repository (vitest may have written its cache under `node_modules`).
