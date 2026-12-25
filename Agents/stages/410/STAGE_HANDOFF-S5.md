# #410 stage handoff: S5 (sync folder cases and choices)

Written 2026-12-25 for the orchestrator of S6 (#2586), and after it S7 (#2587) (MC-3621). Read this file, `DESIGN.md` by section (its S5 amendments win over the older text around them), `Agents/mc/sync5.md` and, for details, `PLAN-S5.md` with `S5-dispositions.md`. Do not read earlier transcripts.

## State

- PR 1 (#2907, merged): the native half. PR 2 (#2953, `Closes #2585`): the cases, the choices and the questions.
- `syncRun` (`src/ts/drive/sync/syncRun.ts`) is the one entry of a Sync. It returns `done`, a stop, or an ask; an answer goes in with the next call. Nothing in the app calls it yet: only the development sandbox does (`devSyncSandbox.ts`).
- The folder format, `.bin`, `.rtb` and the store2 format are unchanged. No release has the sync folder.

## Decisions

- Rulings MC-16030 to MC-16039 and MC-16270.
- A replaced pending is always one durable write (`over` on both begins). A restore is recognised by the store's commit-key stamp against one recorded `mark`.
- An answer runs the ordinary classification again and acts only when it arrives at the same ask. What an answer supersedes must be shown by its ask (S5-I9, test S5-SHOWN).
- A side store that a pull left half written is held (`heldSides`): a push publishes the whole copy it stands for.

## Where things are

| File in `src/ts/drive/sync` | Holds |
|---|---|
| `syncRun.ts` | the order of a run: unfinished pull, recorded choice, tables, answer |
| `syncCases.ts` | the pure decisions: Table T, `askOf`, `choiceFor`, `answerStands` |
| `syncAsk.ts` | the types and the fingerprint of an ask and an answer |
| `pullRecovery.ts`, `pullCommit.ts` | an interrupted pull, and what may run under a landed hold |
| `syncSupersede.ts`, `syncPush.ts` | the superseding root S; the repair of this PC's own sync |
| `heldSides.ts` | half-written side stores |
| `syncDiff.ts` | the list of differences and the counts of the second confirmation |
| `tests/syncNativeFake.ts` | the test double of the native side; the vectors bind it to Rust |

## Obligations

**S6 (#2586)**
- #2908: a damaged index of this PC's own unfinished push stops its later publishes (DESIGN table G2, row G-t).
- PC row D15, the retention half.

**S7 (#2587)**
- `restored-pull`, `neutral`, `mixed` and `worn` say which other syncs Keep mine replaces, by device and time (`tips` without `target`), and on the first three which of them the interrupted sync already settles (`target.settles`).
- `competing` and `rolled-back` say when this PC's own last sync is no longer in the folder (`own`). `neutral` and `mixed` need a form without a device name.
- `mixed`: "Use" is also offered when the interrupted sync has left the folder; it is named by `namedUse`, so an empty `options.use` does not mean that there is no such answer.
- `empty-publish` is answered with `act: 'mine'`, `confirmedEmpty: true` and the same fingerprint; the store decisions of the first answer are sent again. A count of null means "could not be read", and `counts` is empty when the folder holds damaged syncs only.
- `SyncAsk.diff` is keyed by snapId. `strict` is off in this repository: narrow with `unlisted === true`. The list can hold the hidden Playground character, which needs a name of its own. `settings` often differs on a first join, because each PC gives its characters random order ids; do not word it as a changed setting.
- "Restored" can also appear after an interrupted answer to `neutral`: word it with care.
- Slot codes other than `io`, `busy`, `not-bound` and `marker-not-ok` still end as `internal`. Decide which of them need a message of their own.
- A write-back of a held store that wrote but reported a failure does not reload the page.
- Input is blocked from the tab hold until the reload, on every pull (found by #2855).

## Known limitations

- A restore at `baseSeq` + 2 over an unfinished pull is not named when the record has no `mark`. No released build writes such a record.
- Two characters with the same id in one tree (the app repairs these at start) are compared as one in the list of differences.
- A side store that cannot be read at the decision and again later is asked about as `mixed`. Nothing is overwritten unasked.

## PC rows owed, not run

D4, D4b, D10, D15 (the choice half), D16, D17 and D18 of DESIGN's "PC sandbox rows". Drive them with `sync(password, answer?)` of the sandbox.

## Commands

- Sync tests: `src/ts/drive/sync/tests` plus `src/ts/storage/store2/tests/restoreSharedKeys.test.ts`.
- Rust: compile once (`cargo test --lib --locked --no-run`, a heavy job), then run the test binary with the filter `sync_folder`.
- Vectors: `SYNC_VECTORS_WRITE=1` on the producer `sync_folder::tests_vectors::s2_vec_rust_producer`, then on `syncVectors.test.ts -t "ts section"`; CRLF after each.
- Type check: `pnpm check` needs `NODE_OPTIONS=--max-old-space-size=8192`, or use the PR's CI.

## Gate record

| Gate | Reports | Result |
|---|---|---|
| Gate 1 r1 to r4 | `S5-gate1-r{1,2,3,4}.md`, `S5-advisor-r3.md` | REJECT, REJECT, REJECT (advisor: patch, no rewrite), EDITORIAL |
| PR 1, Gate 2 r1 to r3 | `S5-gate2-1-r{1,2,3}.md` | REJECT (test gap), REJECT (fake), EDITORIAL |
| 2a, Gate 2 r1, r2 | `S5-gate2-2a-r{1,2}.md` | REJECT, EDITORIAL |
| 2b and the restore fix, Gate 2 r1 | `S5-gate2-2b-r1.md` | EDITORIAL; restore fix APPROVE |
| 2c, Gate 2 r1 | `S5-gate2-2c-r1.md` | REJECT (hidden character counted as data; trash not listed) |
| 2c, Gate 2 r2 | `S5-gate2-2c-r2.md` | EDITORIAL |
| Mutants | `S5-mutants-1.md`, `-2a.md`, `-2b.md`, `-2c.md` | 2c: 82 run, 81 killed, 1 equivalent |
