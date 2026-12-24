STATUS: DONE (TS half of S4b-D), all rows green; pnpm check 0 errors

# S4b-D TS half (impl-Db)

## Files (CRLF preserved everywhere, CR == LF per file)
- src/ts/drive/sync/syncNative.ts: FlushAnswer, SyncSessionNative.pullFlush, decodeFlush, tauri pullFlush (probe batcher `probeBatches`, now exported; bad-request mapped to internal).
- src/ts/drive/sync/syncSession.ts: `pullFlush: true` in COMMANDS.
- src/ts/drive/sync/baseRecord.ts: `BaseSummary.flushOwed` (absent false, true, false; non-boolean -> damaged).
- src/ts/drive/sync/pullWriteSet.ts (new, 84 lines): `pullWriteSet({items, replacing, flushOwed, readInlayBody})` -> `{pre, post}`; no production caller.
- tests/syncNativeFake.ts: FolderModel durability (syncFile/syncDir/lost, makeDir, treeWorld), exported `flushPlanOf`, `pullFlush`, `flushLog`, `failSyncs`, `FakeRecord.flushOwed` (pullDrop sets, pullAdvance clears, baseRead shows it).
- tests/pullWriteSet.test.ts (new, 211): S4b-WSET unit rows plus a whole real S4a pull over a recording store.
- tests/syncNativePull.test.ts (+~190): S4b-FLUSHBATCH and fake rows. tests/baseRecord.test.ts (+~40). tests/syncVectors.test.ts (+~190). tests/syncSession.test.ts (+13).
- Size: tracked `git diff --shortstat` 2074 insertions (includes Rust half and json) plus 295 new lines = about 2,370, under the 2,400 trigger.

## Commands and results
- Red (scratch mirror scratchDb\mir, syncNative/syncSession/baseRecord at HEAD, no pullWriteSet.ts, new tests and fake kept): 5 files failed, 18 tests failed, pullWriteSet.test.ts could not load (scratchDb\red.txt).
- Green: the five named files, 5 files / 225 tests passed. `vitest run src/ts/drive/sync`: 24 files / 724 tests passed (after the last edit).
- `pnpm check` (NODE_OPTIONS=--max-old-space-size=8192): COMPLETED 12990 FILES 0 ERRORS 9 WARNINGS (existing svelte/tsconfig notices).

## The 11 consumer failures
All fixed by following the regenerated vectors, no assertion loosened: page reader reads flushOwed; fake pullDrop sets it and baseRead shows it (DS13 state and pullBegin record, DS4/5/6 pullDrop records); record-count, case-name and baseRead-arm expectations moved to 11 records, DS14-DS21 + DS22/DS22b/DS23, 11 arms; flushOwedBad is damaged on both text and reply. DS13's two post-drop records are accepted as the vectors show them (impl-Da2 ruling question: consumer takes them as is).

## Mutants (scratch mirror only; runner scratchDb\mutants.cjs; logs mutants-round1.log, mutants-round2.log), five test files
62 applied. Round 1 had 8 survivors, rows added, round 2 killed them; one equivalent remains.
- Wrapper: MB59d (two swaps), failed->flushed, absent->flushed, flushed->failed, failed->absent, unknown byte read as flushed, MB59f short and long, MB59e no batching, bad-request unmapped, wrong command, batches overwritten, body reversed: all killed.
- Session pullFlush not serialized: killed.
- Reader: never read, non-boolean accepted, false as true, absent as true: killed.
- Write set: MB76, MB76b, MB79, MB84, MB80, flushOwed ignored, meta out, additive asset out, replacing joins pre, other sides join post (survived, row added), post from items: all killed.
- Record member in fake: MB82, MB83a, MB83b N16/N17/N18/N19/N20 (N17/N19/N20 survived, rows added), MB83c, MB83d, baseRead omits: all killed.
- N24 fake and flushPlanOf (TS side of MB11a-t): a, g, h, s (survived, row added), backslash (survived, row added), d, c, i, j (survived, row added), l, p, k, k2, o, order, q, q2, n, answer order, u, v: all killed.
- Equivalent: fake readOfRecord ignoring flushOwed (only feeds pullBeginRefusal, which never reads it).

## Answers to the brief
- S4b-FLUSHBATCH: 70,000 keys -> 65,536 + 4,464; 1,320 keys of ~4 KB (~5.2 MiB) split under the body cap; short, long and short-second-batch replies -> internal with nothing returned; byte above 2 -> internal.
- S4b-WSET: unit rows; whole real pullRun over a recording store (write, finish, delete keys logged) must equal `pre`; `post` from the real readBase record.
- S4b-VEC-FLUSH: request hex, reply statuses, refused cases (fake refuses decodable keys; generated bodies split by the page under both caps; over-cap key refused before send), flushPlanOf equals every rust.s4b.flushPlan case and the fake's flushLog equals `syncs`.
- Not done as written: the fake "reply-length hook"; the length arm is tested at the wrapper through the invoke mock (the fake returns decoded answers).

## Deviations, assumptions, amendment requests
1. DS22's pushBegin answer is not-fast-forward (base behind the tip); the fake does not model that rule, so the PUSHGATE guard row asserts the state is the one the rule refuses plus the unchanged record instead of calling the fake. No amendment requested.
2. pullFlush wrapper maps native bad-request to internal and refuses a key over KEY_CAP before sending, like the probe.
3. `BaseSummary.flushOwed` is required; the only TS constructor outside the reader was the test builder in baseRecord.test.ts (updated).
4. `probeBatches` exported; pullProbeKeys behaviour unchanged.
5. The fake's power-loss model (data durable after syncFile, entry durable after syncDir of its folder, a rewrite or re-created name takes it back) is the fake's own; real directory-sync persistence stays the plan's UNCERTAIN premise.
6. No git writes, no pnpm install; only the ten named files touched (plus none); scratch under scratchDb. The mirror's node_modules is a junction to the worktree's; remove with `cmd /c rmdir` (non-recursive) when cleaning.
