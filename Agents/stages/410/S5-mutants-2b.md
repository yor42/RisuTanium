STATUS: DONE. No production defect found; one vacuous existing test row (bulk marker).

# Mutants of #2585 commit 2b and C16

## Summary

- Run: 111 mutants (96 listed, 15 own), plus 1 extra (X2+route). Killed: 94. Survived: 17, of which 5 equivalent and 12 test gaps.
- All 12 test gaps turn red with the proposed tests; the changed files pass unmutated (syncUnfinished, syncHeld, syncSupersede: 176 tests).
- X2 as literally written still survives and is equivalent in 2b. The behaviour it stands for (C13: a broken pull that began nothing must not drop the pending) is killed as X2+route by S5-FINISH (vi) and two S5-GONE-USE rows.
- Proposed tests are not type-checked (`pnpm check` excluded). Ready-to-apply patch: `%TEMP%/risu-b715/sync5/mut2b/newtests/tests.patch` (keep CRLF).

## Control and hash proof

- Unmutated control before the series: 15 files (12 sync files, syncNative, syncRestoreAfterPull, restoreSharedKeys), 353 + 350 + 224 = 927 tests passed, 0 failed.
- Worktree `src/ts/drive/sync/**` and `src/ts/storage/store2/commit.ts`: 70 files hashed before and after, lists identical (`sync.sha.before`, `sync.sha.after`). No repository file written.
- Junction `copy/node_modules` removed with non-recursive `rmdir`; shared node_modules untouched.

## Counting notes

- A kill is a failed expectation. C16a is red by the `RangeError ... appears twice in one step` thrown by the code under test (the defect itself; the sanity row still passes). MS24b-body-bad with the new test is red as "promise rejected instead of resolving".
- MS28 and DESIGN M99 are one edit (S takes a live digest for base.state), run once as MS28.
- When a mapped file killed, the other files were not run. Survivors ran all 12 files (C16 mutants were all killed by their two files).
- "failed" of the landedPhase flush has no separate 2b mutant (the S4b rows own it).

## Survivors: test gaps

| Id | What is unpinned | Target file, new test | Red with the mutant |
|---|---|---|---|
| MS25b | R6 under a bulk marker. **The existing row "committing under a bulk marker" is vacuous**: its helper `bulkCommitThenKill` calls `commitHeld` with the pull's request, which throws "commitHeld accepts only IMPORT_REPLACES_BASE", so nothing commits and the next run uncommits and pulls afresh | syncNativeFake.ts: helper rewritten (marker, then `commit` over it); syncUnfinished row now also asserts no `pullUncommit`/`pullBegin` | that row: asks `neutral` instead of finishing |
| MS25c | S5-R-S4B with the stamp at baseSeq+2 | syncUnfinished, "S5-R-S4B ... under a bulk marker" | asks `restored-pull` |
| MS34b | "use" on mixed writes only named and unwritten items (rewriting an item already at target writes the same bytes, but is an extra write that can fail) | syncUnfinished, "an item already at the pulled value is not written again" | setItem called |
| O12 | `expectOf` on mixed: only inlays read it, and no row had a mixed inlay; without it "use" never gets past the question | syncUnfinished, "a named inlay at neither version is overwritten" | asks `mixed` again |
| O14 | committing + `seq` went back + content of neither side must ask `neutral`, not undo and drop | syncUnfinished, "holding neither side" | `diverged` |
| MS24b-copy-stage | a stage that lacks the copy falls through to `locate` | syncHeld, direct `findHeldCopy` row | copy null |
| MS24b-body-bad | `readObjects` missing/damaged gives no body, not a stop (the existing missing/damaged arms go through `stageRead` only) | syncHeld, direct row | rejects instead of resolving null |
| O3 | the whole copy is checked against its oid | syncHeld, direct row | wrong bytes returned |
| MS24b-wb-apply | status table: apply not `ok` keeps the entry even when the store came out whole | syncHeld, "a write-back that reports a failure" | `restored` instead of `broken` |
| O9 | only the started side becomes held (else the person's later value is replaced by the sync's copy) | syncHeld, direct `heldAfter` row | second entry |
| O13 | a rebuild keeps the answer's held entries (else the half value is published) | syncHeld, "a rebuild keeps the answer's held stores" | root names the half value |
| O7 | S inherits `t.supersedes` | syncSupersede, "S inherits what the used sync had superseded" | old id missing |

## Survivors: equivalent

- **X2** (afterBroken drops the pending although this run began nothing): Every caller that reaches afterBroken with began=false runs with no pull pending: pull() sends a not-begun break of an unfinished pull to recovering.unbegun; the other callers (tables, question) run with a push or no pending, or a damaged record, so the kind==='pull' guard already prevents any drop. The behaviour C13 names is killed by the routed form X2+route (below).
- **C13** (as X2, the drop keyed on the pending being a pull (all callers pass began)): Same argument as X2 (the flag passed as true instead of prepared.began === true).
- **O1** (the write-back writes stores a pending pull owns): writeBackHeld runs only after a 'done' result that did not pull. Such a result comes from tables() (reached only with no pull pending, or after the pull was dropped) or from a publish, which replaces a pull pending with its push and finishes it. No pull can be pending there.
- **O6** (S is published although the base is not the sync of the choice): A superseding choice exists only as the push pending that pull_advance leaves in the same write that makes base = kept. Base moves only by writes that consume the pending, so base.snapId === choice.kept whenever the choice is read. Both guards are defence in depth.
- **O8** (the resume leaves the record held stores out of its begin): A begin without held leaves the record's heldSides as they are (fake pullBegin sets them only when held !== undefined; Rust begin_pull_over does not touch held_sides), and resume() passes exactly record.heldSides. It is never over a damaged record.

## Observation (per plan, not a defect)

- A write-back whose store write lands but reports failure records `at = target` and does not reload the page in that run; the next run releases the entry, again without a reload.

## Table

Full exact edits: `mutants.json`; full titles and messages: `logs/<id>.result`.

| Id | Rule broken and change | Verdict | Red tests (first two) |
|---|---|---|---|
| MS25a | classify: replaced when stampSeq >= baseSeq<br>pullRecovery.ts: `at.stampSeq !== null && at.stampSeq > baseSeq` -> `at.stampSeq !== null && at.stampSeq >= baseSeq` | killed (5 red) | syncUnfinished: S5-RESTORE: Table R, each phase against each change (s MS25, MS26) not committing, an edit: dropped, and the next question or push is ...<br>syncUnfinished: S5-RESTORE: Table R, each phase against each change (s MS25, MS26) committing under a bulk marker (`baseSeq` plus 2): the local manife... |
| MS25b | classify: the bulk window of a committing pull is baseSeq + 1<br>pullRecovery.ts: `at.stampSeq <= baseSeq + 2)) {` -> `at.stampSeq <= baseSeq + 1)) {` | SURVIVED, test gap (red with new test) | - |
| MS25c | restoredAfterLanding: the bulk window of a landed record without mark is baseSeq + 1<br>pullRecovery.ts: `at.stampSeq !== baseSeq + 1 && at.stampSeq !== baseSeq + 2` -> `at.stampSeq !== baseSeq + 1` | SURVIVED, test gap (red with new test) | - |
| MS26 | the landed branch ignores the record mark<br>pullRecovery.ts: `return record.mark !== null ? at.mark !== record.mark : at.stampSeq` -> `return at.stampSeq` | killed (14 red) | syncUnfinished: S5-RL1: a landed pull is not finished over a restore (reproducer) a restore that leaves the replacing item at its old value asks and w...<br>syncUnfinished: S5-RESTORE: Table R, each phase against each change (s MS25, MS26) landed, restore to the old content: asks restored-pull and writes n... |
| MS27 | the resume is pullDrop then begin<br>pullRecovery.ts: `(nothing)` -> `await session.native.pullDrop(session.token)`; `over: { kind: 'pull', snapId, phase: 'pending' },` -> `(removed)` | killed (4 red) | pullRecovery: r2: not committing, so certainly not landed (S4-INTERRUPT a, b) (a) this PC unchanged: the same snapshot is pulled again over the pendin...<br>pullRecovery: r2: not committing, so certainly not landed (S4-INTERRUPT a, b) a resume that stops at its own begin returns that stop and keeps the pen... |
| MS28 | S takes a live digest instead of base.state (same edit as DESIGN M99)<br>syncSupersede.ts: `import { oidsOfText, PushError, stopOf, type PushDeps } from './syncPush'` -> `import { buildLocal, runOf, storeMarkOf, oidsOfText, PushError, stopOf, type PushDeps } fr...` / syncSupersede.ts: `await native.pushPrepare(token, table, base.state)` -> `await native.pushPrepare(token, table, (await buildLocal(runOf(session, deps), null, new S...` | killed (4 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) an edit saved after the base advanced is not part of S<br>syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) with a local edit, then pushBegin fails in a later run: nothing is pushed un... |
| MS29 | a failed S in the landing run skips finishLanded<br>syncRun.ts: `(nothing)` -> `if (this.superseding === 'pending') { throw new Error('S-FAILED') }` / pullCommit.ts: `(nothing)` -> `let skip = false`; `} finally {` -> `} catch (error) { if (!(error instanceof Error && error.message === 'S-FAILED')) { throw e...` | killed (15 red) | syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) a failure at pushBegin in the landing run: the finish still runs, and the ne...<br>syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) a failure at pushPrepare in the landing run: the finish still runs, and the ... |
| MS30 | the base is not a loser of Theirs<br>syncCases.ts: `const baseLoses = base !== null && base.snapId !== snapId && !names(base.snapId)` -> `const baseLoses = false as boolean` | killed (2 red) | syncCases: the choice an answer records an own root that is damaged and unnamed by the used tip is a loser even over one tip<br>syncSupersede: S5-BASE-LOSER: the own base is superseded when another sync is used ( MS30) the base root comes back and does not compete |
| MS31 | S of a later run over a missing table writes an empty table<br>syncRun.ts: `: encodeSyncTable(facts.build.portable.table)` -> `: encodeSyncTable(new Map())` | killed (1 red) | syncSupersede: S5-S-TABLE: S of a later run over a missing base table ( MS31) the table of S knows the store's leaves, and a later restore is named |
| MS32 | a flush answering absent stops Keep mine<br>syncRun.ts: `answers[index] === 'failed')` -> `answers[index] !== 'flushed')` | killed (1 red) | syncRun2b: S5-W2: keep mine over a landed pull flushes what the pull wrote (s MS32, MS33) an inlay the user deleted since answers absent, and is publi... |
| MS33a | a failed flush before Keep mine is ignored<br>syncRun.ts: `if (refs.length > 0) {` -> `if (refs.length < 0) {` | killed (2 red) | syncRun2b: S5-W2: keep mine over a landed pull flushes what the pull wrote (s MS32, MS33) a failed flush stops with nothing written, and again on a re...<br>syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) mine stops at a file that cannot be made durable, before anything is w... |
| MS33b | the flush of Keep mine runs after the publish (after pushBegin)<br>syncRun.ts: `(nothing)` -> `const flushed = async (): Promise<SyncResult \| null> => {` / syncRun.ts: `(nothing)` -> `return null }` / (+1 edits) | killed (7 red) | syncRun2b: S5-W2: keep mine over a landed pull flushes what the pull wrote (s MS32, MS33) a failed flush stops with nothing written, and again on a re...<br>syncRun2b: S5-W2: keep mine over a landed pull flushes what the pull wrote (s MS32, MS33) an inlay the user deleted since answers absent, and is publi... |
| MS34a | use on mixed reads the folder (a new pull of the target)<br>syncRun.ts: `if (answer.act === 'use' && kind === 'mixed') {` -> `if (answer.act === 'use' && kind === ('none' as string)) {` / syncCases.ts: `if (facts.case === 'mixed') {` -> `if (facts.case === ('none' as string)) {` | killed (2 red) | syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) use finishes from the stage with the root present, and the edit stays<br>syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) use finishes from the stage with the root deleted, and the edit stays |
| MS34b | use on mixed writes the items that are not named either<br>pullRecovery.ts: `const toWrite = useNamed ? [...judged.toWrite, ...judged.mixed] : judged.toWrite` -> `const toWrite = useNamed ? pending.replacing.map(({ ref, kind, preOid, targetOid }) => ({ ...` | SURVIVED, test gap (red with new test) | - |
| MS35 | a held side is built from the local bytes<br>syncPush.ts: `if (entry !== undefined && heldStateOf(entry, real) !== 'whole') {` -> `if (entry !== undefined && heldStateOf(entry, real) === ('never' as string)) {` | killed (18 red) | syncHeld: S5-HELD-ROOT: the root names the whole copy the entry is in the begin that consumes the pull, and the resumed push names the whole copy<br>syncHeld: S5-HELD-ROOT: the root names the whole copy nothing counts as changed afterwards, and a later push still names the whole copy |
| MS36a | a held side is in the state at its real oid<br>syncPush.ts: `sides: new Map(sides.map(side => [side.id, side.oid])),` -> `sides: new Map(sides.map(side => [side.id, side.held && side.real !== 'unreadable' ? id32F...` | killed (9 red) | syncHeld: S5-HELD-ROOT: the root names the whole copy nothing counts as changed afterwards, and a later push still names the whole copy<br>syncHeld: S5-HELD-GONE: where the whole copy is taken from gone everywhere: one push that leaves it out or carries the old entry, then nothing to do |
| MS36b | a held side that is not whole is in the state at the sentinel<br>syncPush.ts: `sides: new Map(sides.map(side => [side.id, side.oid])),` -> `sides: new Map(sides.map(side => [side.id, side.held && side.real !== text(side.oid) ? unr...` | killed (8 red) | syncHeld: S5-HELD-ROOT: the root names the whole copy nothing counts as changed afterwards, and a later push still names the whole copy<br>syncHeld: S5-HELD-RETRY: the write-back at the end of a run a write that now works removes the entry, reloads once, and the next run has nothing to do |
| MS37a | a held side is at the target in pre.sides and classification<br>syncPull.ts: `const oid = side.real === 'unreadable' ? null : id32FromText(side.real) return { id: side....` -> `return { id: side.id, oid: side.oid, unreadable: side.unreadable }` | killed (5 red) | syncHeld: S5-HELD-MOOT: a pull takes its own version of a named store "finish that sync" writes it and leaves no entry<br>syncHeld: S5-HELD-MOOT: a pull takes its own version of a named store "use" writes it and leaves no entry |
| MS37b | a held side equal to the target is classified equal<br>syncPull.ts: `item.cls === 'equal' && held.has(item.ref)` -> `item.cls === 'equal' && held.has('')` | killed (1 red) | syncHeld: S5-HELD-PULL: a pull over a held store a store already at the pulled value is still replaced, so the entry goes |
| MS38 | a failed write-back does not record the value it left<br>heldSides.ts: `await native.heldSide(token, id, { target: entry.target, at: left })` -> `(removed)` | killed (1 red) | syncHeld: S5-HELD-RETRY: the write-back at the end of a run a write that fails records the value it left, and the next run tries again |
| MS39 | a changed held store is overwritten by the write-back<br>heldSides.ts: `if (state === 'changed' \|\| now !== entry.at \|\| !isSyncedSide(id) \|\| oid === null) {` -> `if (!isSyncedSide(id) \|\| oid === null) {` | killed (2 red) | syncHeld: S5-HELD-ASK: (b) an entry in the record and the store written since a resumed "keep mine" finishes first and the next run asks<br>syncHeld: S5-HELD-ANSWER: undecided, cancel and a kill an undecided store is published whole, left as it is and asked about again |
| MS43a | the begin of Keep mine leaves held out<br>syncRun.ts: `hasEntries(held) \|\| hasEntries(recorded) ? held : undefined)` -> `hasEntries(held) && hasEntries({}) ? held : undefined)` | killed (44 red) | syncHeld: S5-HELD-ROOT: the root names the whole copy the entry is in the begin that consumes the pull, and the resumed push names the whole copy<br>syncHeld: S5-HELD-ROOT: the root names the whole copy nothing counts as changed afterwards, and a later push still names the whole copy |
| MS43b | the begin of a pull over an unfinished pull leaves held out<br>syncRun.ts: `...(hasEntries(standing.held) \|\| hasEntries(record.heldSides) ? { held: standing.held } : ...` -> `(removed)` | killed (2 red) | syncHeld: S5-HELD-MOOT: a pull takes its own version of a named store "finish that sync" writes it and leaves no entry<br>syncHeld: S5-HELD-MOOT: a pull takes its own version of a named store "finish" killed before its commit records the entry, and it is asked about again |
| MS44 | after a restore the entry takes at: now<br>heldSides.ts: `at: replaced && now !== 'unreadable' ? null : now }` -> `at: now }` | killed (7 red) | syncHeld: S5-HELD-ASK: (a) a restore over a half-written pull a restore that writes the store<br>syncHeld: S5-HELD-ASK: (a) a restore over a half-written pull a restore that leaves the store |
| MS45a | a changed store does not make T4 ask<br>syncCases.ts: `return warned ? ask('publish') : facts.changedStores ? ask('held-store') : { act: 'push' }` -> `return warned ? ask('publish') : { act: 'push' }` | killed (17 red) | syncCases: S5-CASES: Table T, every row T4 changed store, clean state<br>syncHeld: S5-HELD-GONE: where the whole copy is taken from changed and gone: only this PC's copy is offered, and the synced one is refused |
| MS45b | a changed store does not make dirty (Table T)<br>syncRun.ts: `const dirty = base !== null && (build.state !== base.state \|\| standing.stores.length > 0)` -> `const dirty = base !== null && build.state !== base.state` | killed (18 red) | syncHeld: S5-HELD-RETRY: the write-back at the end of a run killed inside the write, the next run asks<br>syncHeld: S5-HELD-RETRY: the write-back at the end of a run a changed store, and a run that ends in a question, are not written |
| MS46a | the two store decisions are swapped<br>heldSides.ts: `if (decision === 'mine') {` -> `if (decision === 'synced') {` | killed (7 red) | syncHeld: S5-HELD-GONE: where the whole copy is taken from changed and gone: only this PC's copy is offered, and the synced one is refused<br>syncHeld: S5-HELD-ANSWER: at keep mine over the pull "this PC's copy" is published and has no entry |
| MS46b | an undecided store is treated as mine<br>heldSides.ts: `for (const [id, decision] of Object.entries(decisions)) {` -> `for (const [id, decision] of Object.keys(entries).map(key => [key, decisions[key] ?? 'mine...` | killed (43 red) | syncHeld: S5-HELD-ROOT: the root names the whole copy the entry is in the begin that consumes the pull, and the resumed push names the whole copy<br>syncHeld: S5-HELD-ROOT: the root names the whole copy nothing counts as changed afterwards, and a later push still names the whole copy |
| MS46c | an undecided store is treated as synced<br>heldSides.ts: `for (const [id, decision] of Object.entries(decisions)) {` -> `for (const [id, decision] of Object.keys(entries).map(key => [key, decisions[key] ?? 'sync...` | killed (1 red) | syncHeld: S5-HELD-ANSWER: undecided, cancel and a kill an undecided store is published whole, left as it is and asked about again |
| MS47a | synced is offered when the copy is gone<br>heldSides.ts: `synced: !side.unreadable })` -> `synced: true })` | killed (1 red) | syncHeld: S5-HELD-GONE: where the whole copy is taken from changed and gone: only this PC's copy is offered, and the synced one is refused |
| MS47b | synced is accepted when the copy is gone<br>syncCases.ts: `(decision === 'mine' \|\| store.synced)` -> `(decision === 'mine' \|\| store.id !== '')` | killed (2 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to a store decision needs a named store, and synced needs a copy and thi...<br>syncHeld: S5-HELD-GONE: where the whole copy is taken from changed and gone: only this PC's copy is offered, and the synced one is refused |
| MS48a | fingerprint.held is not compared for use and synced<br>syncCases.ts: `\|\| !sameRecord(answer.fingerprint.held, fingerprint.held))) {` -> `\|\| !sameRecord({}, {}))) {` | killed (3 red) | syncCases: S5-STALE (pure half): what the fingerprint and an answer are bound to use and finish are bound to this PC state and held values; mine is no...<br>syncHeld: S5-HELD-ANSWER: undecided, cancel and a kill the store written again: "the synced copy" is refused and "this PC's copy" includes the write |
| MS48b | expect.held is not compared<br>syncPull.ts: `\|\| Object.entries(expect.held).some(([id, value]) => build.sides.find(side => side.id === ...` -> `)) {` | killed (1 red) | syncHeld: S5-HELD-PULL: a pull over a held store a held store written between the classification and the pull stops it before any write |
| MS49 | R3 ignores the held stores values<br>pullRecovery.ts: `if (now === undefined \|\| now !== pending.pre.sides[id]) {` -> `if (now === undefined) {` | killed (1 red) | syncHeld: S5-HELD-PULL: a pull over a held store an interrupted pull is not resumed over a held store written since |
| MS50a | target gone: no use offered<br>syncCases.ts: `use: finish === null ? tips.filter(tip => tip.snapId !== target.snapId) : [], finish` -> `use: [], finish` | killed (5 red) | syncUnfinished: S5-FINISH: finish completes the recorded pull and nothing else (s MS75, MS78, MS80) (vi) the target breaks before the new begin: the r...<br>syncUnfinished: S5-GONE-USE: a target that is gone leaves the other syncs to use ( MS50) from a pending pull, use of another sync brings it in |
| MS50b | target gone: finish still offered<br>syncCases.ts: `const finish = target.device !== null && broken?.snapId !== target.snapId ? target.snapId ...` -> `const finish = broken?.snapId !== target.snapId ? target.snapId : null` | killed (11 red) | syncCases: the ask of an unfinished pull a target that left or broke in this run is replaced by one use per other tip<br>syncUnfinished: S5-FINISH: finish completes the recorded pull and nothing else (s MS75, MS78, MS80) restored-pull with the target gone: no finish |
| MS50c | use refused because this run's own ask offers finish<br>syncCases.ts: `return answer.snapId !== asked.target?.snapId && asked.tips.some` -> `return asked.options.finish === null && answer.snapId !== asked.target?.snapId && asked.ti...` | killed (3 red) | syncCases: the ask of an unfinished pull use on an unfinished pull is taken for any tip but the interrupted one, also where finish is offered<br>syncUnfinished: S5-NEUTRAL: the answers to a pull that may not have finished use pulls another sync over the pending pull |
| MS51a | the gone target is not a loser<br>syncCases.ts: `...(targetLoses ? [pull] : []),` -> `(removed)` | killed (3 red) | syncCases: the choice an answer records a replaced target the used tip does not name is a loser, with its recorded choice; one it names is not<br>syncUnfinished: S5-GONE-LOSER: the sync that was being pulled does not compete when it comes back ( MS51) the used sync does not name it: S exists ove... |
| MS51b | the gone target does not make an S over one tip<br>syncCases.ts: `=== 'damaged') && !targetLoses) {` -> `=== 'damaged')) {` | killed (6 red) | syncCases: the choice an answer records a replaced target the used tip does not name is a loser, with its recorded choice; one it names is not<br>syncUnfinished: S5-GONE-USE: a target that is gone leaves the other syncs to use ( MS50) from a pending pull, use of another sync brings it in |
| MS52 | the new pull reuses the old pending replacing entries<br>syncPull.ts: `const planned: Planned[] = [...assets, ...inlays, ...sides].map(plannedOf)` -> `const old = record?.pending?.kind === 'pull' ? record.pending.replacing : [] const planned...` | killed (3 red) | syncUnfinished: S5-GONE-CLASS: nothing of the old pull's plan is reused ( MS52) the used sync carries the old target's value: this PC ends on it<br>syncUnfinished: S5-GONE-CLASS: nothing of the old pull's plan is reused ( MS52) the used sync carries the value before the pull: this PC ends on it |
| MS61a | S records the current mark<br>syncSupersede.ts: `import { oidsOfText, PushError, stopOf, type PushDeps } from './syncPush'` -> `import { buildLocal, runOf, storeMarkOf, oidsOfText, PushError, stopOf, type PushDeps } fr...` / syncSupersede.ts: `await native.pushBegin(token, snapId, { ...choice, snapId })` -> `await native.pushBegin(token, snapId, { ...choice, snapId }, undefined, undefined, (await ...` | killed (1 red) | syncRunMarks: S5-MARK2: the mark of a pull survives what finishes or replaces it (a) a "theirs" over two tips killed after the landing, then a .bin re... |
| MS61b1 | the later landing of R6 records no mark<br>pullRecovery.ts: `await session.native.pullLanded(session.token, step.mark)` -> `await session.native.pullLanded(session.token)` | killed (1 red) | syncRunMarks: S5-MARK2: the mark of a pull survives what finishes or replaces it (b) a landed pull recorded by a later run, then a .bin restore: asked |
| MS61b2 | the later landing of R6 records the stamp from before the commit<br>pullRecovery.ts: `await session.native.pullLanded(session.token, step.mark)` -> `await session.native.pullLanded(session.token, read.record.mark ?? 'none')` | killed (2 red) | syncRunMarks: S5-MARK2: the mark of a pull survives what finishes or replaces it (b) a landed pull recorded by a later run, then an edit: pushed witho...<br>syncRunMarks: S5-MARK2: the mark of a pull survives what finishes or replaces it (b) a landed pull recorded by a later run, then a .bin restore: asked |
| MS64 | the ask after a broken pull is formed from the record read before it<br>syncRun.ts: `const read = await this.readRecord()` -> `const read = this.broke && this.first !== null ? this.first : await this.readRecord() this...` / syncRun.ts: `(nothing)` -> `private first: BaseRead \| null = null private broke = false` / (+1 edits) | killed (1 red) | syncRun2b: S5-ANSWER (f): the question after a "use" that broke behind its begin ( MS64) over a damaged record the question is formed from the record ... |
| MS65 | after a failed S a later run goes on at Table T<br>syncRun.ts: `return this.done({ action: 'unchanged', resumed: false, omitted: this.ownOmitted(facts), o...` -> `return facts` | killed (9 red) | syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) two tips, then pushBegin fails in a later run: that run ends pending, the ne...<br>syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) two tips, then pushPublishRoot fails in a later run: that run ends pending, ... |
| MS67a | no repair before S in a later run<br>syncRun.ts: `const repair = await repairOwnTip(this.commonOf(facts))` -> `const repair = { repaired: 0, gone: 0 }` | killed (7 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a repair of the sync to put on top of that fails leaves the superseding ...<br>syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a repair that meets a newer version stops newer, discards, and leaves th... |
| MS67b | gone > 0 is ignored<br>syncRun.ts: `if (repair.gone === 0) {` -> `if (repair.gone >= 0) {` | killed (2 red) | syncSupersede: S5-S-REPAIR: a later run puts back what S is verified over ( MS67) removed on this PC too: the choice is dropped, the sync is asked abo...<br>syncSupersede: S5-S-REPAIR: a later run puts back what S is verified over ( MS67) a repair that stops trusting a leaf: the sync and this PC are read a... |
| MS71 | R12: R11 is not tested again after a failed write<br>pullRecovery.ts: `if (again.mixed.length > 0) {` -> `if (again.mixed.length < 0) {` | killed (1 red) | syncRun2b: S5-ANSWER (j): "keep mine" on a worn question tries the write once more first ( MS71) a write that leaves an inlay at neither version is as... |
| MS73 | after an answered pull broke, the run goes on to a push<br>syncRun.ts: `if (broken !== null) { return stopped('moved') }` -> `(removed)` | killed (2 red) | syncRun2b: S5-BROKEN-LIST: a recorded "use" whose sync breaks is dropped for the full list ( MS73) the picked sync leaves the folder while it is pulle...<br>syncRunAnswers: S5-MAP: when the tables ask nothing after a broken pull, the run stops moved the broken sync leaves the folder while its pull is dropp... |
| MS75 | finish builds its choice by the E1 (use) rule<br>syncCases.ts: `return facts.recorded !== null` -> `return theirs(facts, facts.pull.snapId) ?? (facts.recorded !== null` / syncCases.ts: `}` -> `})` | killed (7 red) | syncCases: the choice an answer records finish records the pending choice unchanged, or an empty one without a superseding root<br>syncCases: S5-SHOWN: what an answer replaces was shown by its ask (guard; generated id lists, the real tipsOf) every folder, every ask and every answe... |
| MS77 | ownUnreadable is not computed on restored-pull and neutral<br>syncCases.ts: `return base !== null && OWN_UNREADABLE_CASES.has(kind)` -> `return base !== null && kind !== 'restored-pull' && kind !== 'neutral' && OWN_UNREADABLE_C...` | killed (3 red) | syncCases: S5-UNLINKED and S5-OWN ownUnreadable is given on competing and the unfinished-pull asks only<br>syncRun2b: S5-ASK-LIST: every question of an unfinished pull lists the other syncs and names the interrupted one ( MS77) restored-pull with this PC's ... |
| MS78 | whether a pull began is read off the pending id<br>syncRun.ts: `return recovering !== null && prepared.began !== true` -> `const now = await this.readRecord() prepared.began === undefined const began = now.kind ==...` / syncRun.ts: `: await this.afterBroken(snapId, prepared.stop, prepared.began === true)` -> `: await this.afterBroken(snapId, prepared.stop, began)` | killed (2 red) | syncUnfinished: S5-FINISH: finish completes the recorded pull and nothing else (s MS75, MS78, MS80) (vi) the target breaks before the new begin: the r...<br>syncUnfinished: S5-GONE-USE: a target that is gone leaves the other syncs to use ( MS50) a finish whose target broke offers use, and the next run acce... |
| MS79 | a dropped theirs push choice sets interrupted<br>syncRun.ts: `// The pull has landed, so dropping its superseding root says nothing.` -> `this.interrupted = true` | killed (2 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) a tip outside the choice, met by a later run: S is dropped and the tables...<br>syncSupersede: S5-S-REPAIR: a later run puts back what S is verified over ( MS67) removed on this PC too: the choice is dropped, the sync is asked abo... |
| MS80 | finish replaces a recorded choice by the empty one<br>syncCases.ts: `return facts.recorded !== null` -> `return facts.recorded === ('never' as unknown)` | killed (3 red) | syncCases: the choice an answer records finish records the pending choice unchanged, or an empty one without a superseding root<br>syncCases: S5-SHOWN: what an answer replaces was shown by its ask (guard; generated id lists, the real tipsOf) every folder, every ask and every answe... |
| MS24b-commit-absent | storeMarkOf: an absent commit key reads as a store never restored<br>syncPush.ts: `(nothing)` -> `return { mark: 'none', stampSeq: null, seq: 0 }` | killed (1 red) | syncRun: S5-MAP: a commit key that goes bad between the build and the begin stops the push ( MS24) absent at the comparison before the begin: store-da... |
| MS24b-commit-damaged | storeMarkOf: a damaged commit key reads as a store never restored<br>syncPush.ts: `(nothing)` -> `case 'damaged': return { mark: 'none', stampSeq: null, seq: 0 }`; `case 'damaged':` -> `(removed)` | killed (1 red) | syncRun: S5-MAP: a commit key that goes bad between the build and the begin stops the push ( MS24) damaged at the comparison before the begin: store-d... |
| MS24b-commit-too-new | storeMarkOf: too-new is store-damaged<br>syncPush.ts: `throw new PushError('newer', 'The commit key was written by a newer version.')` -> `throw new PushError('store-damaged', 'The commit key was written by a newer version.')` | killed (1 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a commit key a newer version wrote, with a pull pending, stops newer, an... |
| MS24b-land-false | R6: commitDurable false records the landing<br>pullRecovery.ts: `if (!durable) {` -> `if (!durable && step.mark === 'never') {` | killed (2 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a landed commit whose disk answers false: unconfirmed, and no landing is...<br>syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a landed commit whose disk throws: unconfirmed, and no landing is record... |
| MS24b-land-throws | R6: commitDurable throwing counts as durable<br>pullRecovery.ts: `durable = false` -> `durable = true` | killed (1 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a landed commit whose disk throws: unconfirmed, and no landing is record... |
| MS24b-keepmine-false | Keep mine: commitDurable false goes on<br>syncRun.ts: `return await this.deps.commitDurable(undefined)` -> `await this.deps.commitDurable(undefined) return true` | killed (6 red) | syncRun2b: S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk restored-pull from a committing pull the disk answers fal...<br>syncRun2b: S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk restored-pull from a landed pull the disk answers false: ... |
| MS24b-keepmine-throws | Keep mine: commitDurable throwing goes on<br>syncRun.ts: `return false` -> `return true` | killed (5 red) | syncRun2b: S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk restored-pull from a committing pull the disk throws: unc...<br>syncRun2b: S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk restored-pull from a landed pull the disk throws: unconfi... |
| MS24b-landed-flush-absent | landedPhase: a flush answering absent is not a failed item<br>pullCommit.ts: `return keys.filter((_, index) => answers[index] !== 'flushed')` -> `return keys.filter((_, index) => answers[index] === 'failed')` | killed (1 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a file the landed pull wrote answers absent at the flush: a failed item |
| MS24b-copy-need | held copy: needed by the folder does not ask the stage or locate<br>heldSides.ts: `(nothing)` -> `if (needed) { return null }` | killed (2 red) | syncHeld: S5-HELD-GONE: where the whole copy is taken from a folder that lacks it gets it sealed again from the stage of the pull<br>syncHeld: S5-HELD-GONE: where the whole copy is taken from a pack no root names still gives it |
| MS24b-copy-stage | held copy: a stage that lacks it ends the search<br>heldSides.ts: `(nothing)` -> `return null` | SURVIVED, test gap (red with new test) | - |
| MS24b-copy-locate | held copy: a failed locate is taken as found<br>heldSides.ts: `return reply.status === 'ok' && reply.kind === KIND_SIDE ? reply.plainLen : null` -> `return reply.status === 'ok' && reply.kind === KIND_SIDE ? reply.plainLen : 0` | killed (2 red) | syncHeld: S5-HELD-GONE: where the whole copy is taken from gone everywhere: one push that leaves it out or carries the old entry, then nothing to do<br>syncHeld: S5-HELD-GONE: where the whole copy is taken from changed and gone: only this PC's copy is offered, and the synced one is refused |
| MS24b-wb-stage | write-back: stageObjects not staged reports changed<br>heldSides.ts: `return 'broken'` -> `return 'changed'` | killed (2 red) | syncHeld: S5-MAP2: each status of a held store has its arm ( MS24) the write-back cannot stage the whole copy (missing): the entry stays, broken<br>syncHeld: S5-MAP2: each status of a held store has its arm ( MS24) the write-back cannot stage the whole copy (damaged): the entry stays, broken |
| MS24b-wb-apply | write-back: the status of applySideAction is not looked at<br>heldSides.ts: `if (result.status === 'ok' && result.skipped.length === 0 && left === entry.target) {` -> `if (result && left === entry.target) {` | SURVIVED, test gap (red with new test) | - |
| MS24b-wb-flush-absent | write-back: a flush answering absent keeps the entry<br>heldSides.ts: `return answers.every(answer => answer !== 'failed')` -> `return answers.every(answer => answer === 'flushed')` | killed (1 red) | syncHeld: S5-HELD-RETRY: the write-back at the end of a run search vectors whose flush answers absent count as flushed |
| MS24b-wb-flush-failed | write-back: a failed flush counts as flushed<br>heldSides.ts: `return answers.every(answer => answer !== 'failed')` -> `return answers.every(answer => answer !== ('never' as string))` | killed (1 red) | syncHeld: S5-HELD-RETRY: the write-back at the end of a run search vectors whose flush fails keep the entry |
| MS24b-body-io | sealing a held body: io is not the outcome unreadable<br>heldSides.ts: `if (error instanceof SyncNativeError && error.code === 'io') {` -> `if (error instanceof SyncNativeError && error.code === ('never' as string)) {` | killed (1 red) | syncHeld: S5-MAP2: each status of a held store has its arm ( MS24) the body of the copy to seal reads io: the parent's entry is carried, and it is pus... |
| MS24b-body-bad | sealing a held body: missing or damaged stops the run instead of unreadable<br>heldSides.ts: `return null` -> `throw new SyncNativeError('internal', 'mapped wrong')` | SURVIVED, test gap (red with new test) | - |
| MS24b-S-landing | a sync error of S in the landing run reads as published<br>syncSupersede.ts: `return 'pending'` -> `return 'published'` | killed (18 red) | syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) a failure at pushBegin in the landing run: the finish still runs, and the ne...<br>syncSupersede: S5-S-FAIL: a failed S waits for a later run (s MS29, MS65) a failure at pushPrepare in the landing run: the finish still runs, and the ... |
| MS24b-S-later | a sync error of S in a later run reads as published<br>syncRun.ts: `this.superseding = 'pending'` -> `this.superseding = 'published'` | killed (11 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a repair of the sync to put on top of that fails leaves the superseding ...<br>syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) the Sync after a failed repair publishes the superseding root and leaves... |
| MS24b-begin-order | PULL_STOPS order (a begin over a moved record) is mapped to 'broken'<br>syncRun.ts: `'session-gone': 'unchanged', order: 'unchanged', restart: 'unchanged', 'base-damaged': 'un...` -> `'session-gone': 'unchanged', order: 'broken', restart: 'unchanged', 'base-damaged': 'uncha...` | killed (1 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a begin refused because the record moved under the run stops order |
| MS24b-2a-missing | PULL_STOPS missing -> unchanged (finish/use of the recovery)<br>syncRun.ts: `missing: 'broken', damaged: 'broken', 'record-full': 'broken',` -> `missing: 'unchanged', damaged: 'broken', 'record-full': 'broken',` | killed (7 red) | syncRun2b: S5-BROKEN-LIST: a recorded "use" whose sync breaks is dropped for the full list ( MS73) broken before the new begin: the pending pull goes,...<br>syncRun2b: S5-BROKEN-LIST: a recorded "use" whose sync breaks is dropped for the full list ( MS73) the picked sync leaves the folder while it is pulle... |
| MS24b-2a-damaged | PULL_STOPS damaged -> unchanged<br>syncRun.ts: `missing: 'broken', damaged: 'broken', 'record-full': 'broken',` -> `missing: 'broken', damaged: 'unchanged', 'record-full': 'broken',` | killed (5 red) | syncRun2b: S5-BROKEN-LIST: a recorded "use" whose sync breaks is dropped for the full list ( MS73) broken behind the new begin: the same<br>syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) finish of a sync that reads damaged: the target counts as gone |
| MS24b-2a-record-full | PULL_STOPS record-full -> unchanged<br>syncRun.ts: `missing: 'broken', damaged: 'broken', 'record-full': 'broken',` -> `missing: 'broken', damaged: 'broken', 'record-full': 'unchanged',` | killed (2 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) finish of a pull the record cannot hold: the target counts as gone<br>syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) use of a sync the record cannot hold: the old pending stands |
| M21 | Theirs on two tips publishes nothing<br>syncCases.ts: `choice.snapId = next` -> `(removed)` | killed (34 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) the landing run pulls, publishes S on top of the target and leaves one ti...<br>syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) an edit saved after the base advanced is not part of S |
| M56 | S is begun before the pull commits<br>syncRun.ts: `(nothing)` -> `if (options.choice?.kind === 'theirs' && options.choice.snapId !== null) { await this.sess...` | killed (25 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) the landing run pulls, publishes S on top of the target and leaves one ti...<br>syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) an edit saved after the base advanced is not part of S |
| M57 | S is begun without its choice<br>syncSupersede.ts: `await native.pushBegin(token, snapId, { ...choice, snapId })` -> `await native.pushBegin(token, snapId)` | killed (31 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) the landing run pulls, publishes S on top of the target and leaves one ti...<br>syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) an edit saved after the base advanced is not part of S |
| M58 | a later run publishes a recorded choice although a tip outside it appeared<br>syncRun.ts: `&& choiceValid(choice, facts.view.kept, [kept, ...target.lineage])) {` -> `) {` | killed (1 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) a tip outside the choice, met by a later run: S is dropped and the tables... |
| M93 | the mixed ask drops the pending (Cancel)<br>syncRun.ts: `(nothing)` -> `if (kind === 'mixed') { await this.session.native.pullDrop(this.session.token) }` | killed (6 red) | syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) asks mixed with the item named, and Cancel repeats it<br>syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) use finishes from the stage with the root present, and the edit stays |
| M94 | the publish of S flushes first<br>syncSupersede.ts: `(nothing)` -> `await deps.flush()` | killed (1 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) S is published while the landed page holds its lock: nothing is flushed u... |
| X2 | afterBroken drops the pending although this run began nothing<br>syncRun.ts: `if (began) {` -> `if (began \|\| !began) {` | SURVIVED, equivalent | - |
| C2 | the landing run drops S for any tip outside the choice<br>syncSupersede.ts: `&& !tips.some(tip => choice.supersedes.includes(tip.snapId))` -> `(removed)`; `(nothing)` -> `(removed)` | killed (1 red) | syncUnfinished: S5-FINISH: finish completes the recorded pull and nothing else (s MS75, MS78, MS80) (iii) a recorded choice is kept as it is: S supers... |
| C5 | the landing run publishes S although the competition was settled elsewhere<br>syncSupersede.ts: `if (settledElsewhere(choice, await viewOf(session, read))) {` -> `if (settledElsewhere(choice, await viewOf(session, read)) && choice.kept === null) {` | killed (1 red) | syncSupersede: S5-THEIRS2: a Theirs over two tips ends on one (s MS28, MS79) a competition settled elsewhere before the landing: the landing run publi... |
| C10 | the mixed ask does not name the use it offers (namedUse)<br>syncCases.ts: `...(facts.case === 'mixed' && target !== null ? { namedUse: target.snapId } : {}),` -> `(removed)` | killed (4 red) | syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) asks mixed with the item named, and Cancel repeats it<br>syncUnfinished: S5-MIXED: a landed pull with an item at neither version ( MS34) use finishes from the stage with the root present, and the edit stays |
| C13 | as X2, the drop keyed on the pending being a pull (all callers pass began)<br>syncRun.ts: `: await this.afterBroken(snapId, prepared.stop, prepared.began === true)` -> `: await this.afterBroken(snapId, prepared.stop, true)` | SURVIVED, equivalent | - |
| C14 | tables(broken) does not hand broken to the damaged-record question<br>syncRun.ts: `return await this.damagedRecord(seen, broken)` -> `return await this.damagedRecord(seen, null)` | killed (1 red) | syncSupersede: C14: Use over a damaged record that breaks asks again with the broken sync the next question names it |
| C15 | the five slot commands hand on a bare string<br>syncNative.ts: `slotsList: () => command(() => invoke<SlotsListReply>('sync_folder_slots_list')),` -> `slotsList: () => invoke<SlotsListReply>('sync_folder_slots_list'),` / syncNative.ts: `initBegin: () => command(() => invoke<InitBeginReply>('sync_folder_init_begin')),` -> `initBegin: () => invoke<InitBeginReply>('sync_folder_init_begin'),` / (+3 edits) | killed (5 red) | syncNative: C15: a slot command rejects with a sync code slotsList: `not-bound` and `marker-not-ok` leave as themselves, for a push and a pull<br>syncNative: C15: a slot command rejects with a sync code initBegin: `not-bound` and `marker-not-ok` leave as themselves, for a push and a pull |
| C17 | Keep mine needs a durable commit on neutral only<br>syncRun.ts: `if (answer.act === 'mine' && pull.phase !== 'pending' &&` -> `if (answer.act === 'mine' && kind === 'neutral' &&` | killed (8 red) | syncRun2b: S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk restored-pull from a committing pull the disk answers fal...<br>syncRun2b: S5-KEEPMINE: over a committing or landed pull, keep mine needs the commit on disk restored-pull from a committing pull the disk throws: unc... |
| C18a | a sync error of the repair before S is an ordinary stop<br>syncRun.ts: `const repair = await repairOwnTip(this.commonOf(facts))` -> `let repair try { repair = await repairOwnTip(this.commonOf(facts)) } catch (error) { const...` | killed (2 red) | syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) a repair of the sync to put on top of that fails leaves the superseding ...<br>syncRun2b: S5-MAP2: each status of an unfinished pull has its own arm ( MS24) the Sync after a failed repair publishes the superseding root and leaves... |
| C18b | no re-read after a repair<br>syncRun.ts: `if (repair.repaired + repair.gone > 0) {` -> `if (repair.repaired + repair.gone < 0) {` | killed (1 red) | syncSupersede: S5-S-REPAIR: a later run puts back what S is verified over ( MS67) a repair that stops trusting a leaf: the sync and this PC are read a... |
| C16a | checkTree reads the descent keys without the dedupe<br>commit.ts: `backend.readUnits([...new Set(descents.map(entry => entry.key))])` -> `backend.readUnits(descents.map(entry => entry.key))` | killed (11 red) | syncRestoreAfterPull: a restore point made by a sync pull restores through `restorePoint`, again after a later save, and reads back as the pull commit...<br>syncRestoreAfterPull: a restore point made by a sync pull the next Sync names the restore of an earlier pull's point |
| C16b | missing is not deduped<br>commit.ts: `missing: [...new Set(missing)] }` -> `missing }` | killed (4 red) | restoreSharedKeys: restore over a manifest that names a unit more than once a shared shard unit that is missing refuses, counted once<br>restoreSharedKeys: restore over a manifest that names a unit more than once a shared plugin-storage bucket unit that is missing refuses, counted once |
| C16c | only the first of several sharing entries is checked<br>commit.ts: `for (const entry of descents) {` -> `for (const entry of descents.filter((one, index) => descents.findIndex(other => other.key ...` | killed (4 red) | restoreSharedKeys: restore over a manifest that names a unit more than once one shard entry of the shared unit with a wrong length refuses<br>restoreSharedKeys: restore over a manifest that names a unit more than once one shard entry of the shared unit with a wrong checksum refuses |
| O1 | the write-back writes stores a pending pull owns<br>heldSides.ts: `if (read.kind !== 'ok' \|\| read.record.pending?.kind === 'pull') {` -> `if (read.kind !== 'ok') {` | SURVIVED, equivalent | - |
| O2 | the write-back does not flush before it looks at the store again<br>heldSides.ts: `await deps.flush()` -> `await Promise.resolve()` | killed (1 red) | syncHeld: S5-HELD-RETRY: the write-back at the end of a run a write made between the read and the write is left as it is |
| O3 | the whole copy read is not checked against its oid<br>heldSides.ts: `if (body === null \|\| id32ToText(oidOf(kId, KIND_SIDE, body)) !== target) {` -> `if (body === null) {` | SURVIVED, test gap (red with new test) | - |
| O4 | held bodies are not loaded before the begin<br>syncPush.ts: `await object.source.load()` -> `(removed)` | killed (1 red) | syncHeld: S5-HELD-GONE: where the whole copy is taken from a folder that lacks it gets it sealed again from the stage of the pull |
| O5 | S reuses an id that failed its verify or is already a root<br>syncSupersede.ts: `const snapId = record.verifyFailed.includes(choice.snapId) \|\| view.roots.some(root => root...` -> `const snapId = choice.snapId` | killed (1 red) | syncSupersede: S5-S-REPAIR: a later run puts back what S is verified over ( MS67) the object is put back, S2 names the failed S and nothing is asked |
| O6 | S is published although the base is not the sync of the choice<br>syncSupersede.ts: `base === null \|\| base.snapId !== choice.kept \|\| choice.snapId === null` -> `base === null \|\| choice.snapId === null` / syncRun.ts: `&& facts.base?.snapId === kept` -> `(removed)`; `(nothing)` -> `(removed)` | SURVIVED, equivalent | - |
| O7 | S does not inherit what the target superseded<br>syncSupersede.ts: `rootSupersedes(record.verifyFailed, choice.supersedes, target.supersedes)` -> `rootSupersedes(record.verifyFailed, choice.supersedes, [])` | SURVIVED, test gap (red with new test) | - |
| O8 | the resume leaves the record held stores out of its begin<br>pullRecovery.ts: `...(Object.keys(record.heldSides).length === 0 ? {} : { held: record.heldSides }),` -> `(removed)` | SURVIVED, equivalent | - |
| O9 | a side that was never started becomes held<br>heldSides.ts: `now !== undefined && item.ref === pending.sideStarted && now !== item.preOid` -> `now !== undefined && now !== item.preOid` | SURVIVED, test gap (red with new test) | - |
| O10 | a pull without a choice is resumed although another tip exists<br>pullRecovery.ts: `? tipsOf(view.kept).every(tip => tip.snapId === snapId)` -> `? true` | killed (1 red) | syncRunAnswers: S5-ANSWER (a) and (b): an ask that carries `interrupted` is answered by the next run ( MS57) after a dropped pull: Mine acts in that r... |
| O11 | a pull is resumed although its choice no longer settles the folder<br>pullRecovery.ts: `: choice !== null && choiceValid(choice, view.kept, [snapId, ...root.lineage])` -> `: choice !== null` | killed (2 red) | syncUnfinished: S5-FINISH: finish completes the recorded pull and nothing else (s MS75, MS78, MS80) (iv) restored-pull: killed after the begin of fini...<br>syncUnfinished: S5-FINISH: finish completes the recorded pull and nothing else (s MS75, MS78, MS80) (iv) neutral: killed after the begin of finish, th... |
| O12 | use on mixed expects the pre value, so the named items are skipped<br>pullRecovery.ts: `expectOf: (item: PullReplacing) => judged.now.has(itemKey(item)) ? judged.now.get(itemKey(...` -> `expectOf: (item: PullReplacing) => item.preOid` | SURVIVED, test gap (red with new test) | - |
| O13 | a rebuild after a changed store drops the answer's held decisions<br>syncPush.ts: `...heldInput(common.record, common.view, plan.kind === 'choice' ? plan.held : undefined),` -> `...heldInput(common.record, common.view),` | SURVIVED, test gap (red with new test) | - |
| O14 | a committing pull with an unreadable stamp is undone at once<br>pullRecovery.ts: `if (!unsure && !replaced) {` -> `if (!replaced) {` | SURVIVED, test gap (red with new test) | - |
| O15 | the answer to the store question removes the entry also for "the synced copy"<br>syncRun.ts: `await this.session.native.heldSide(this.session.token, id, held[id] ?? null)` -> `await this.session.native.heldSide(this.session.token, id, null)` | killed (2 red) | syncHeld: S5-HELD-ANSWER: at the store question "the synced copy" is published and written back here<br>syncHeld: S5-ANSWER (k): the store question nothing changes between the question and its answer, which acts in that run |

## Second run (survivors against the new tests)

```
MS25b KILLED applied=1 pass=78 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncUnfinished | S5-RESTORE: Table R, each phase against each change (guard; mutants MS25, MS26) committing under a bulk marker (`baseSeq` plus 2): the local manifest is the target, so it landed | Error: Expected a completed 
MS25c KILLED applied=1 pass=78 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncUnfinished | S5-R-S4B: a landed record without a mark, committed under a bulk marker (guard; mutant MS25) its own stamp at `baseSeq` plus 2: finished without a question | Error: Expected a completed run, got {"kind":"ask"
MS34b KILLED applied=1 pass=78 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncUnfinished | S5-MIXED: what "use" writes (guard; mutant MS34) an item already at the pulled value is not written again | AssertionError: expected "setItem" to not be called at all, but actually been called 1 times
O12 KILLED applied=1 pass=78 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncUnfinished | S5-MIXED: what "use" writes (guard; mutant MS34) a named inlay at neither version is overwritten with the pulled one | Error: Expected a completed run, got {"kind":"ask","ask":{"case":"mixed","options":{"use"
O14 KILLED applied=1 pass=78 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncUnfinished | S5-RESTORE: a store whose `seq` went back under a committing pull, holding neither side (guard) it may not have finished: asked as neutral, and nothing is undone or dropped | AssertionError: expected 'diverge
X2+route KILLED applied=1 pass=76 kinds={'assert': 3, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncUnfinished | S5-FINISH: finish completes the recorded pull and nothing else (guard; mutants MS75, MS78, MS80) (vi) the target breaks before the new begin: the record stands and the same question comes back | AssertionErro
     syncUnfinished | S5-GONE-USE: a target that is gone leaves the other syncs to use (guard; mutant MS50) the used sync broken before its begin: the old pending stands and the question comes back | AssertionError: expected 'dive
     syncUnfinished | S5-GONE-USE: a target that is gone leaves the other syncs to use (guard; mutant MS50) a finish whose target broke offers use, and the next run accepts it though it would offer finish again | AssertionError: e
MS24b-copy-stage KILLED applied=1 pass=57 kinds={'assert': 4, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) a stage that lacks it: the pack that holds it is read | AssertionError: expected null not to be null
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) a body that reads missing is no body | AssertionError: expected undefined to be null
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) a body that reads damaged is no body | AssertionError: expected undefined to be null
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) bytes that do not hash to the target are no body | AssertionError: expected undefined to be null
MS24b-wb-apply KILLED applied=1 pass=60 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncHeld | S5-MAP2: a write-back that reports a failure keeps the entry (guard; mutant MS24) also when the store came out whole: broken, no reload, and the next run releases it | AssertionError: expected [ { id: 'side.iris', 
MS24b-body-bad CHECK applied=1 pass=59 kinds={'assert': 0, 'timeout': 0, 'other': 2} setup=0 errors=0
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) a body that reads missing is no body | SyncNativeError: internal
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) a body that reads damaged is no body | SyncNativeError: internal
O3 KILLED applied=1 pass=60 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncHeld | S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24) bytes that do not hash to the target are no body | AssertionError: expected Uint8Array[ 115, 111, 109, 101, …(-99) ] to be null
O9 KILLED applied=1 pass=60 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncHeld | S5-HELD: only the side whose write began becomes held (guard) a side that was never started and holds another value gets no entry | AssertionError: expected { 'side.iris': { …(2) }, …(1) } to deeply equal { 'side.i
O13 KILLED applied=1 pass=60 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncHeld | S5-HELD-ROOT: a rebuild keeps the answer's held stores (guard) "keep mine" with the store undecided, a leaf that does not seal: the rebuilt root still names the whole copy | AssertionError: expected 'pt9gtked9ae9qq
O7 KILLED applied=1 pass=35 kinds={'assert': 1, 'timeout': 0, 'other': 0} setup=0 errors=0
     syncSupersede | S5-THEIRS2: S inherits what the used sync had superseded (guard) the id the used sync superseded is superseded by S too | AssertionError: expected [ 'vvvvvvvvvvvvvvvvvvvvvvvvvs' ] to deeply equal ArrayContaini
control SURVIVED applied=0 pass=176 kinds={'assert': 0, 'timeout': 0, 'other': 0} setup=0 errors=0
DONE
```
Later re-run after changing the body row to `.resolves`: MS24b-body-bad red ("promise rejected ... instead of resolving", 2 rows), MS24b-copy-stage red (2 AssertionError), control 176 passed.

## Commands

- `python -I setup.py` (copy of tracked and untracked-src files; `mklink /J` for node_modules), `python -I mutants.py` (writes and checks that every edit matches once), `python -I -u run.py` (background), `python -I -u run2.py`, `python -I newtests/apply.py`.
- Each run: `node node_modules/vitest/vitest.mjs run <at most 5 files> --config vitest.mut.mjs --maxWorkers=2`, one at a time, after the 5 GB / 6 GB memory check.

## Proposed tests (final text)

```diff
--- a/src/ts/drive/sync/tests/syncNativeFake.ts
+++ b/src/ts/drive/sync/tests/syncNativeFake.ts
@@ -2881,8 +2881,11 @@
     return { committer: { ...committer, commit: async () => ({ status: 'unknown' }) as unknown as CommitResult } }
 }
 
-/** The pull's own commit under a bulk marker, so that it takes `baseSeq` plus 2, and then the kill. */
-export function bulkCommitThenKill(world: PullWorld): Partial<PullDeps> {
+/**
+ * The pull's own commit under a bulk marker: the marker takes one `seq` and the commit over the standing marker the next, so
+ * the commit's stamp is at `baseSeq` plus 2.
+ */
+export function bulkCommit(world: PullWorld, killed = false): Partial<PullDeps> {
     const committer = world.deps.committer as Committer
     return {
         committer: {
@@ -2892,15 +2895,20 @@
                 if (opened?.status !== 'opened') {
                     throw new Error('The bulk marker was not set.')
                 }
-                const result = await committer.commitHeld?.(opened.held, opened.read, request)
-                if (result?.status !== 'committed') {
-                    throw new Error(`The bulk commit ended ${result?.status}.`)
+                const result = await committer.commit(opened.read, request)
+                if (result.status !== 'committed') {
+                    throw new Error(`The commit over the marker ended ${result.status}.`)
                 }
-                throw new CrashError('after the bulk commit')
+                if (killed) {
+                    throw new CrashError('after the bulk commit')
+                }
+                return result
             },
         },
     }
 }
+
+export const bulkCommitThenKill = (world: PullWorld): Partial<PullDeps> => bulkCommit(world, true)
 
 /** The key of this PC's current manifest, to restore later as the in-app restore does. */
 export async function currentManifestKey(world: PullWorld): Promise<string> {
--- a/src/ts/drive/sync/tests/syncUnfinished.test.ts
+++ b/src/ts/drive/sync/tests/syncUnfinished.test.ts
@@ -10,11 +10,12 @@
 import { id32ToText, oidOf } from '../objectIds'
 import type { RootBody } from '../snapshotRoot'
 import { clearLandedPageForTests } from '../pullCommit'
+import { readAppInlayRecord } from 'src/ts/process/files/inlayStore'
 import type { RecoverResult } from '../pullRecovery'
 import type { SyncAsk } from '../syncAsk'
 import { GOOGLE_SEARCH_STORE, IRIS_STORE } from '../../rtb/sideStoreConfig'
 import {
-    addInlay, askOfResult, bulkCommitThenKill, bytesOfText, currentManifestKey, CUT_AT, cutPull, cutSync, didOf, editPreset,
+    addInlay, askOfResult, bulkCommit, bulkCommitThenKill, bytesOfText, currentManifestKey, CUT_AT, cutPull, cutSync, didOf, editPreset,
     finishAnswer, folderSnapshot, forgeRoot, LITERAL_BYTES, LITERAL_KEY, manifestBodyOf, mineAnswer, PULL_INLAY_ID, pullWorld,
     restoreManifest, restorePointOf, resave, rootOf, snapIdOf, storeCopy, syncedWorld, targetWorld, tipsInFolder, unitEdit, unknownCommit,
     useAnswer, runWorld,
@@ -230,7 +231,11 @@
         world.native.restart()
         clearLandedPageForTests()
         expect(pendingOf(world)).toMatchObject({ committing: true, landed: false })
+        world.native.log.length = 0
         expect(didOf(await world.sync()).action).toBe('pulled')
+        // Recorded as landed from the local manifest: nothing was undone and no pull began again.
+        expect(world.native.log).not.toContain('pullUncommit')
+        expect(world.native.log).not.toContain('pullBegin')
         expect(world.native.record?.base?.snapId).toBe(target)
     })
 
@@ -893,3 +898,77 @@
         expect(askOfResult(await world.sync()).case).toBe('restored-pull')
     })
 })
+
+describe('S5-R-S4B: a landed record without a mark, committed under a bulk marker (guard; mutant MS25)', () => {
+    test('its own stamp at `baseSeq` plus 2: finished without a question', async () => {
+        const world = await runWorld()
+        const landed = world.native.pullLanded.bind(world.native)
+        world.native.pullLanded = async token => await landed(token)
+        world.native.crashAt('after:pullLanded')
+        await world.pull(bulkCommit(world)).catch(() => undefined)
+        world.native.restart()
+        clearLandedPageForTests()
+        expect(world.native.record?.pending).toMatchObject({ kind: 'pull', landed: true })
+        expect(world.native.record?.mark).toBeUndefined()
+
+        expect(didOf(await world.sync()).action).toBe('pulled')
+
+        expect(world.native.record?.base?.snapId).toBe(world.snapId)
+    })
+})
+
+describe('S5-RESTORE: a store whose `seq` went back under a committing pull, holding neither side (guard)', () => {
+    test('it may not have finished: asked as neutral, and nothing is undone or dropped', async () => {
+        const held = await syncedWorld()
+        const putBack = storeCopy(held)
+        await resave(held)
+        await resave(held)
+        await held.advanceB('one')
+        await cutSync(held, 'never', undefined, unknownCommit(held))
+        expect(pendingOf(held)).toMatchObject({ committing: true, landed: false })
+        putBack()
+        await edit(held, 'content of neither side')
+        held.native.log.length = 0
+
+        expect(askOfResult(await held.sync()).case).toBe('neutral')
+
+        expect(held.native.log).not.toContain('pullUncommit')
+        expect(held.native.log).not.toContain('pullDrop')
+    })
+})
+
+describe('S5-MIXED: what "use" writes (guard; mutant MS34)', () => {
+    test('an item already at the pulled value is not written again', async () => {
+        const world = await mixedWorld()
+        const iris = world.a.sides.forage(IRIS_STORE)
+        iris.data.set('k', TARGET_SIDE)
+        const asked = askOfResult(await world.sync())
+        expect(asked.items).toEqual([{ kind: 'asset', ref: LITERAL_KEY }])
+        const writes = vi.spyOn(iris, 'setItem')
+        const others = vi.spyOn(world.a.sides.forage(GOOGLE_SEARCH_STORE), 'setItem')
+
+        expect(didOf(await world.sync(useAnswer(asked, asked.namedUse as string))).action).toBe('pulled')
+
+        expect(others).toHaveBeenCalled()
+        expect(writes).not.toHaveBeenCalled()
+    })
+
+    test('a named inlay at neither version is overwritten with the pulled one', async () => {
+        const world = await runWorld({ localInlay: 'mine', targetInlay: 'theirs' })
+        const text = async (): Promise<string> => {
+            const record = await readAppInlayRecord(world.a.inlayStore, PULL_INLAY_ID)
+            const bytes = record === null ? null : (await world.a.inlayStore.read(record.body)).bytes
+            return new TextDecoder().decode(bytes ?? new Uint8Array(0))
+        }
+        await cutPull(world, 'after:pullLanded')
+        await addInlay(world.a, PULL_INLAY_ID, 'a third body')
+        const asked = askOfResult(await world.sync())
+        expect(asked.case).toBe('mixed')
+        expect(asked.items).toEqual([{ kind: 'inlay', ref: PULL_INLAY_ID }])
+        expect(await text()).toBe('a third body')
+
+        expect(didOf(await world.sync(useAnswer(asked, asked.namedUse as string))).action).toBe('pulled')
+
+        expect(await text()).toBe('theirs')
+    })
+})
--- a/src/ts/drive/sync/tests/syncHeld.test.ts
+++ b/src/ts/drive/sync/tests/syncHeld.test.ts
@@ -7,7 +7,10 @@
  */
 import { afterEach, describe, expect, test, vi } from 'vitest'
 import { committerOf, createClock } from 'src/ts/storage/tests/store2/commitFixtures'
-import { sideValueOf } from '../heldSides'
+import { findHeldCopy, heldAfter, NO_HELD, sideValueOf } from '../heldSides'
+import { id32ToText, oidOf } from '../objectIds'
+import type { LocalRun } from '../syncPush'
+import { KIND_SIDE } from '../syncSides'
 import { clearLandedPageForTests } from '../pullCommit'
 import type { SyncAnswer, SyncAsk } from '../syncAsk'
 import { encodeSideLine } from '../../rtb/sideLines'
@@ -737,3 +740,99 @@
         expect(contents(world)).toEqual(WHOLE)
     })
 })
+
+describe('S5-MAP2: where a held copy is looked for, and what counts as one (guard; mutant MS24)', () => {
+    const kId = new Uint8Array(32).fill(7)
+    const body = bytesOfText('the whole copy')
+    const target = id32ToText(oidOf(kId, KIND_SIDE, body))
+
+    /** A folder that needs the object again, a stage that lacks it and a pack that holds it, answering `read`. */
+    function runOver(read: { status: string, plain?: Uint8Array }): LocalRun {
+        const native = {
+            need: async () => [true],
+            stageLen: async () => ({ status: 'missing' }),
+            locate: async () => [{ status: 'ok', kind: KIND_SIDE, plainLen: body.length }],
+            readObjects: async () => [read],
+        }
+        return { native, token: 1, kId, deps: { newSnapId: () => 'a'.repeat(26) } } as unknown as LocalRun
+    }
+    const find = (read: { status: string, plain?: Uint8Array }) => findHeldCopy(runOver(read), { ...NO_HELD, stage: 'b'.repeat(26) }, target)
+
+    test('a stage that lacks it: the pack that holds it is read', async () => {
+        const copy = await find({ status: 'ok', plain: body })
+        expect(copy).not.toBeNull()
+        expect(await copy?.load()).toEqual(body)
+    })
+
+    test.each(['missing', 'damaged'])('a body that reads %s is no body', async status => {
+        const copy = await find({ status })
+        await expect(copy?.load()).resolves.toBeNull()
+    })
+
+    test('bytes that do not hash to the target are no body', async () => {
+        const copy = await find({ status: 'ok', plain: bytesOfText('something else..') })
+        expect(await copy?.load()).toBeNull()
+    })
+})
+
+describe('S5-MAP2: a write-back that reports a failure keeps the entry (guard; mutant MS24)', () => {
+    test('also when the store came out whole: broken, no reload, and the next run releases it', async () => {
+        const held = await keptMine()
+        const { world, whole } = held
+        held.fail(null)
+        const iris = irisOf(world.a.sides)
+        const write = iris.setItem.bind(iris)
+        iris.setItem = async (key: string, value: unknown) => {
+            await write(key, value)
+            if (key === 'b') {
+                throw new Error('the write is reported as failed')
+            }
+        }
+        const before = reloads(world)
+
+        expect(didOf(await world.sync()).held).toEqual([{ id: IRIS, state: 'broken' }])
+
+        expect(await valueOf(world)).toBe(whole)
+        expect(entriesOf(world)).toEqual({ [IRIS]: { target: whole, at: whole } })
+        expect(reloads(world)).toBe(before)
+        iris.setItem = write
+        clearLandedPageForTests()
+        expect(didOf(await world.sync()).held).toEqual([])
+        expect(entriesOf(world)).toEqual({})
+    })
+})
+
+describe('S5-HELD: only the side whose write began becomes held (guard)', () => {
+    test('a side that was never started and holds another value gets no entry', () => {
+        const replacing = ['side.iris', 'side.google-search'].map(ref => ({ ref, kind: 'side' as const, preOid: 'pre', targetOid: 'target' }))
+        const now = new Map([['side.iris', 'half'], ['side.google-search', 'written since']])
+
+        expect(heldAfter({}, { replacing, sideStarted: 'side.iris' }, now, false)).toEqual({ 'side.iris': { target: 'target', at: 'half' } })
+    })
+})
+
+describe('S5-HELD-ROOT: a rebuild keeps the answer\'s held stores (guard)', () => {
+    test('"keep mine" with the store undecided, a leaf that does not seal: the rebuilt root still names the whole copy', async () => {
+        const { world, whole, ask } = await restoredOver()
+        const real = world.native.putObjects.bind(world.native)
+        let armed = true
+        vi.spyOn(world.native, 'putObjects').mockImplementation(async (token, frames) => {
+            const leaf = frames.find(frame => frame.kind === 1)
+            if (!armed || leaf === undefined) {
+                return await real(token, frames)
+            }
+            armed = false
+            world.native.mismatch.add(id32ToText(leaf.oid))
+            try {
+                return await real(token, frames)
+            } finally {
+                world.native.mismatch.clear()
+            }
+        })
+
+        expect(didOf(await world.sync(mineAnswer(ask))).action).toBe('pushed')
+
+        expect(armed).toBe(false)
+        expect(sideOfRoot(world, world.native.record?.base?.snapId as string)).toBe(whole)
+    })
+})
--- a/src/ts/drive/sync/tests/syncSupersede.test.ts
+++ b/src/ts/drive/sync/tests/syncSupersede.test.ts
@@ -397,3 +397,19 @@
         expect(tipsInFolder(world)).toHaveLength(1)
     })
 })
+
+describe('S5-THEIRS2: S inherits what the used sync had superseded (guard)', () => {
+    test('the id the used sync superseded is superseded by S too', async () => {
+        const held = await targetWorld()
+        const { world, target } = held
+        const old = forged('q')
+        const u = forgeRoot(world, rootOf(world.b, target), forged('u'), { lineage: [target, world.snapId], supersedes: [old] })
+        const v = forgeRoot(world, held.like, forged('v'), { lineage: [world.snapId] })
+        const asked = askOfResult(await world.sync())
+        expect(asked.case).toBe('competing')
+
+        expect(didOf(await world.sync(useAnswer(asked, u)))).toMatchObject({ action: 'pulled', superseding: 'published' })
+
+        expect(rootOf(world.b, baseOf(world)).supersedes).toEqual(expect.arrayContaining([v, old]))
+    })
+})
```
