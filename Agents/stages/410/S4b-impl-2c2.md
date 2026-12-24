STATUS: DONE (all items of the brief; one scope note on the Windows-host cargo run, see Omissions)

# S4b-2 part c2 hand-back (sync4b-coder2c2)

## Summary
Commit deps are now required (`PullDeps = PullPrepareDeps + PullCommitDeps`), `commitDepsOf` is gone, the S4a rows use a
prepare-only entry, the dev sandbox entry exists, and the E2E / TABLE / DEL / GS / SHAREDUNIT / DEVENTRY rows are written and
killed by mutants. Worktree C:\Projects\RisuAI\.claude\worktrees\sync4b, nothing staged or committed.

## Item 1: commit deps required (c1 A2), choice made
- syncPull.ts: `PullPrepareDeps` (the old S4a members), `PullDeps extends PullPrepareDeps, PullCommitDeps {}` (all seven members
  required), `PullPrepareInput`, `PullInput extends PullPrepareInput` (deps: PullDeps). `pullRun` and the new `pullPrepareRun`
  (stops at `prepared`, same busy entry, flush, session and discard-close rules) share a private `runPull`. `pullPrepare`,
  `prepare` and `Run.deps` take `PullPrepareDeps`.
- pullCommit.ts: `commitDepsOf` removed; `CommitCapableDeps` kept as an alias of `PullDeps`.
- Tests: syncPullRows.test.ts S4a rows and pullWriteSet.test.ts now use `PullPrepareDeps` and `pullPrepareRun`; the fake's
  `recover` no longer needs `commitDepsOf`. No S4a row changed meaning (all 155 of the earlier rows still pass).
- Deviation to note: `pullPrepareRun` is production code used by tests only (the A2 option "a prepare-only entry").

## Item 2: devSyncSandbox.ts (new, 139 lines, LF)
`window.__risuSyncSandbox` (`roots`, `pull`, `recover`, `push`), installed by `installSyncSandbox()` only when
`import.meta.env.DEV` and `isTauri` (platform.ts loaded by dynamic import inside the function). Page modules (app store, store2
boot session, hold, guarded committer, reload, assets, inlays) are all loaded inside `pageDeps()`; static imports are sync
modules only. No production caller; a dev session loads it with `await import('/src/ts/drive/sync/devSyncSandbox.ts')`. Every root
it makes names the device `Sandbox PC`; it refuses unless the app store is the Tauri kind and the page has a store2 session; the
low-space ask answers `cancel`. It works on the running profile and whatever folder Rust has bound, which for D2/D3/D11 is the
PC sandbox profile (synthetic since 2026-11-16) and a row-made folder: the module cannot itself tell a synthetic profile from a
real one (stated limitation, enforced by the row procedure). Row D2/D3/D11 runs themselves are not part of this part.
`commitDurable` and the committer come from `pullCommitDepsOf(session)`, the E-B binding the gate asked for.
Guard row S4b-DEVENTRY in syncPull.test.ts (see below).

## Item 3: rows (syncPullRows.test.ts +~330 lines, syncPull.test.ts +~35, fake +~15)
- S4b-E2E: join pull to base advance and clear pending, then a push of an edit publishes; fast-forward pull of a B edit (AS1:
  inlay replaced, carried assets, local digest == base.state == B's manifest, hold events twice); AS2 (`saved` stop replaces
  nothing, `recover()` completes it).
- S4b-TABLE: idle push after a join pull is not stopped; a pull over a base that held a stale non-empty table, then an edit, then
  a push publishes (the signal only fires on a changed state, hence the edit).
- S4b-TABLE (PR2): 13-row outcome table over the real `pullRun` (pulled, saved x2, changed, guard-declined, refused, busy x2,
  unconfirmed x2, replace-failed x2, flush-failed): result code, record phase, hold events, landed-page flag; plus the `restart`
  row (no native call, record unchanged).
- S4-DEL: real encoder and committer on B delete the last character (shard rewritten), A fast-forwards: A's characters equal the
  target's, manifest oid equal, base advanced.
- S4b-GS end to end: side whose write fails after its clear (partly restored), in-run no count, first recovery 1 and no offer,
  second recovery offers `keep-mine`, never `pullAdvance`.
- S4b-SHAREDUNIT (D): B's T2 has a second chat sharing the first chat's chunk; A joins at T2 (shared chunk fetched); both chats
  name one chunk key, the pull wrote no unit the manifest does not reach, an edit of one chat leaves the other's chunk readable
  and byte-equal.
- S4b-DEVENTRY (guard): no source other than itself names the sandbox except through `import(`; no static page-module import;
  both gates present.
- Fake: `PullWorld.pushOnB(change)` (B pushes again over its own record; A's record swapped back).
- Plan rows already written in parts a/b/c1 (S4-ONE, EQ, HOLD..., INTERRUPT a-l, SIDEEDIT, PARITY, B2, A1, STAGEPLAN/-COMMITMAP/
  -SIDERESULT/-NATIVEMAP/-WRITEFAIL/-STAGEPOST/-THROWS/-PORTABLEMAP/-COMMITDURABLE, FLUSHORDER/-WRITESET/-FLUSHOWED/-FLUSHFAIL,
  LANDEDPAGE, PUSHGATE) are untouched and still pass.

## Verification (worktree root; the host had ~50 node processes of other sessions, so the full-dir runs use `--maxWorkers=2`;
at default workers three timeout failures appeared under the load and none with 2 workers)
- `vitest run syncPullRows pullWriteSet syncPull`: 3 files, 175 passed (final run before the last edits: 174; rows added since
  are in the next line).
- `vitest run src/ts/drive/sync --maxWorkers=2`: 28 files, 901 passed, 0 failed.
- S4-RESTORE / ALL guards (existing suites, no change of mine touches them):
  `vitest run src/ts/drive/tests/restoreClears src/ts/drive/tests/rtbRestore src/ts/storage/tests/store2/frame
  src/ts/storage/tests/store2/rtb --maxWorkers=2`: 25 files, 578 passed. No localStorage trouble on node 24.19 (the
  `--localstorage-file` flag does not exist in vitest 4.1.12; not needed).
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): COMPLETED 12997 FILES 0 ERRORS 9 WARNINGS (existing ones). One type error of
  my own (void | Partial) was found by the first run and fixed.

## Red evidence
Production for items 1-2 preceded the new rows, so the pre-state evidence is the feature-absent mutant: `pullRun` made to stop at
`prepared` (RED row below) fails 22 tests in syncPullRows + syncPull. The first run of the new rows also failed 3 of my own
fixtures (AS2 resume dropped because the target inlay changes local state; shard 0 empty in the fixture store; B push
`unchanged`), fixed in the rows. Two survivors of the first mutant run (MB45, SHARED) exposed weak rows; the rows were
strengthened and re-run (below).

## Mutant table (scratch mirror C:\Users\yor42\AppData\Local\Temp\sync4b\scratch2c2\m, runner scratch2c2\mutants.ps1, results
there; worktree never mutated; tests run: syncPullRows + syncPull)
| mutant | failed |
|---|---|
| RED pullRun stops at prepared | 22 |
| T saved (base moved) -> refused | 2 |
| T changed -> saved | 1 |
| T guard-declined -> refused | 1 |
| T refused -> saved | 1 |
| T base-unnamed saved -> refused | 1 |
| T busy abort -> refused | 1 |
| T hold not granted -> saved | 1 |
| T unconfirmed -> refused | 2 |
| T unconfirmed leaves the page free | 3 |
| T replace-failed -> saved | 2 |
| T W2 replace-failed -> flush-failed | 1 |
| T flush-failed -> io | 1 |
| T definite refusal writes no N17 | 3 |
| T restart -> busy | 1 |
| T landed page not marked after landing | 3 |
| MB72 b8 not run, pending kept | 7 |
| MB45 b8 table without the new tails (stale decoded table kept) | 1 (after the row was strengthened; 0 before) |
| MB71 build keeps local parents the target lacks | 5 |
| MB41 offer at one failure | 1 |
| MB41b offer never | 1 |
| MB42 in-run failure counted | 1 |
| SHARED: a unit named twice is planned twice | 1 (after the row was strengthened; 0 before) |
| AS2 r2 drops instead of resuming | 1 |
| DEV no development gate / no desktop gate / static platform import | 1 / 1 / 1 |
No survivors. Not re-run by me this part (killed in parts b and c1 over their rows, not changed): the 41 part-b and c1 mutants.

## Checklist: PLAN-S4b S4b-2 rows and mutants
- S4-ONE, S4-EQ, S4-OMITPULL, S4-HOLD, S4-HOLDLATE, S4-AUTHBASE, S4-GUARD, S4-SIDES/-GRANTS, S4-INTERRUPT(a-l, f2, k2), S4-SIDEEDIT,
  S4-INLAYRECHECK, S4-NOTE/-LITERAL/-SPLIT/-STAGE: written+passing (parts a/b/c1; not edited here).
- S4-DEL: written+passing here; MB71 killed (5).
- S4b-PARITY, -B2, -A1, -STAGEPLAN, -COMMITMAP, -SIDERESULT, -NATIVEMAP, -WRITEFAIL, -COMMITDURABLE, -STAGEPOST, -THROWS,
  -PORTABLEMAP, -FLUSHORDER, -WRITESET, -FLUSHOWED, -FLUSHFAIL, -LANDEDPAGE: written+passing earlier; unchanged.
- S4b-GS: unit-level in part b; end-to-end arm with a partly restored side here: written+passing; MB41, MB41b, MB42 killed.
- S4b-TABLE and the PR2 status table: written+passing; one mapped-wrong mutant per reachable status killed (table above);
  MB45 killed.
- S4b-E2E: written+passing; MB72 killed.
- S4-RESTORE, ALL: compatibility guards, 578 + 901 passing (pass before and after by construction: no store2/restore file changed).
- S4b-SHAREDUNIT (D): written+passing; diagnostic mutant (a shared unit planned twice) killed.
- Dev entry: written; S4b-DEVENTRY guard killed by its 3 mutants. PC rows D2, D3, D11 themselves: not run (owed at Gate 2 / closeout
  per the plan; a live Tauri dev page is needed).
- Required commit deps: done (item 1). Mutants MB46g, MB57, MB58, MB59a-c, MB76-MB79, MB81, MB84-MB87, MB89, MB90, MB38/MB60, MB52/54/56/60/64/65/68-70:
  killed in parts a/b/c1 (see impl-2b.md, impl-2c1.md), not rerun here.

## Files and size
Changed this part (line endings kept): syncPull.ts (LF, about +30/-12), pullCommit.ts (CRLF, -12), devSyncSandbox.ts (new, LF, 139),
tests/syncPullRows.test.ts (CRLF, +~340), tests/syncPull.test.ts (CRLF, +~38), tests/pullWriteSet.test.ts (CRLF, 3 lines),
tests/syncNativeFake.ts (CRLF, +~15, -4). S4b-2 whole: `git diff --stat` 1,158 insertions tracked plus new files
(pullCommit 888, pullRecovery 245, devSyncSandbox 139, tests about 1,900) = about 4,350, under the 6,500 stop line.

## Omissions and assumptions
- `cargo test --lib --locked sync_folder` (plan's "once, no Rust change, guard") not run: no Rust file changed in this part and
  the brief did not assign it; part c1 ran it (434 passed, 1 known Windows-host failure).
- D2/D3/D11 PC rows not executed. The sandbox entry compiles (pnpm check) but was not loaded in a dev page.
- Assumed `getStore2BootSession()` is the session whose `committer`/`backend` the pull should use (as storeRestore does).
- The S4b-TABLE row plants a base with a stale one-entry table through the fake's `setBase`, because a real earlier push cannot
  precede a join pull in the fake (it answers `not-fast-forward`).
- No amendment requests. No file outside the write list was written; scratch only under scratch2c2.
