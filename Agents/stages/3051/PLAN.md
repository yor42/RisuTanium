STATUS: PLAN READY

## Summary
- One new module, `openedOnly.ts`, answers one question: does this PC differ from its base only in what opening does? It runs only when the state digest differs, reads the base's manifest and the shards that differ from the folder, and answers `false` on any doubt.
- `syncRun.ts` asks it once per standing. `dirty`, the asks and the warnings use that one answer. The no-question pull expects the state really built (`build.state`), no longer `base.state`.
- Part 1 (commit 1): last-used time and open chat. Part 2 (commit 2): first openings. Same PR.
- First-opening rule: a member may differ only if its value is exactly what the app's own opening code makes out of the base's value. The rule and `characterFormatUpdate` call the same function, so they cannot drift.
- I ran a prototype of both parts on real openings (real `changeChar`, encoder and committer): all 8 opening cases of the sizing were judged "only opened", all 9 edits "changed" (section Premises).
- No format change. Part 2 costs about as much as part 1, not much more, so it stays in scope.
- No open product question.

## Requirements and scope
In scope: MC-16960, MC-17100, MC-17101, under MC-17060 (saved data strict). The eight requirements of the brief are answered here:

| Brief | Where |
|---|---|
| 1 doubt = changed, 3 fail closed | Contract of `openedOnly.ts` |
| 2 no format change | Invariant I1 |
| 4 first openings | Part 2 |
| 5 every reader | Table "Readers" |
| 6 same bytes | "Why a pull cannot lose an edit" |
| 7 cost | "Cost" |
| 8 old records, older builds | "Compatibility" |

Out of scope: `SyncDid` and all texts (PR 2 of #2587), `syncFolderOffered()`, `ENTRY_NOT_COMPARED` in syncDiff.ts, `pushSnapshot`/`pushInSession`, Rust.

## Approach and stages

### Part 1 (commit 1): the judge and its use

**New file `src/ts/drive/sync/openedOnly.ts`**, two exports.

`onlyOpened(run: LocalRun, build: PushBuild, base: BaseInfoSummary): Promise<boolean>`, the shell:
1. `base.manifestOid` parses with `id32FromText`, else `false`.
2. `localState(kId, …)` over the build's assets, inlays and sides (the same mapping `buildLocal` uses) with the base's manifest oid must equal `base.state`, else `false`. This proves assets, inlays and sides are unchanged and needs no folder read.
3. Calls the judge with two readers: folder objects (`readFolder` of syncDiff.ts) and this build's objects (`localFrames` of syncDiff.ts). Both get an `export` and are otherwise untouched.
4. The whole body sits in one `try`; every thrown value answers `false`.

`sameButOpened(manifests: { base: string, here: string }, read: { base: Read, here: Read }): Promise<boolean>`, the judge. It is pure apart from the readers, so tests drive it with plain objects. `Read` takes oid texts and a unit type and answers parsed bodies. An object that is missing, damaged, too large, answered under another oid, newer, of another unit type or not a JSON object ends the judgement with `false`.

Contract. A member is compared over the **union** of both sides' own keys; absent and present differ; values are equal when `canonicalJson` is equal. The code names only what may differ:

| Level | May differ | Condition |
|---|---|---|
| manifest | `shards` | both lists, same length; only positions whose Ref differs are read |
| shard | `entries` | both lists, same length, paired by position |
| entry | `lastInteraction` | absent or a finite number on each side |
| entry | `chatPage` | a whole number of at least 0 on each side |
| anything else, at any level | nothing | one difference answers `false` |

`u` is not in the table, so a moved or replaced entry counts. Compare raw JSON, not `readUnit`: the portable manifest has no `seq`, `createdAt` and `req`, so the store2 parser refuses it, and raw objects keep unknown members visible.

**`syncRun.ts`:**
- `Standing` gains `changed: boolean`: "this PC's data differs from its base in more than what opening does; true without a base". Set in `standing()`: `base === null || (build.state !== base.state && !await onlyOpened(run, build, base))`.
- `rebuilt()` sets `changed: true`. It only feeds a publish the person chose, and true is the strict value.
- `recoveryQuestion` and `question`: `dirty = standing.changed || standing.stores.length > 0`.
- `tables`: `dirty = base !== null && (standing.changed || standing.stores.length > 0)`.
- The no-question pull passes `expect: { state: build.state, held: standing.values }`.

Doc comments that say "differs from the base's state" (localState.ts header, `TableFacts.dirty` in syncCases.ts, the `syncRun` header) are corrected in the same commit.

### Part 2 (commit 2): first openings

**One shared source.** New leaf file `src/ts/storage/characterOpenFill.ts`, with code moved out of `characterFormatUpdate`, not copied:
- `fillOpenedCharacter(cha)`: the fixed defaults of the character branch (`sdData` to `ttsMode`, with `updateInlayScreen` and the `'none'` to `''` step), the group branch (`characterTalks`, `characterActive`), and `customscript`.
- `fillOpenedChat(chat, cha)`: `fmIndex ??= cha.firstMsgIndex ?? -1` and the missing `localLore`.

Stays in `characterFormatUpdate`: `applyCharacterDefaults`, the first chat, `chatPage`, `message`, `type`, `chaId`, `postHistoryInstructions`, `creation_date`, the lore loop, `lastInteraction`, chat ids. The moved lines do not read or write any of these except `firstMsgIndex` and `type`, so doing the fill in one block changes no result. Keep the call before the `postHistoryInstructions` step.

`defaultSdData` and `defaultSdDataFunc` move to a leaf `src/ts/storage/defaultSdData.ts`; `database.svelte.ts` re-exports the function, so its importers and mocks stay as they are. The leaf keeps `openedOnly.ts` free of the database graph.

**The rule.** At entry level `core`, `lore`, `scripts`, `chats` and `firstMsgIndex` may now differ if their contents pass:
1. Read core, lore and scripts of both sides and merge their `f` into one object per side. Add the entry's `firstMsgIndex` unless the core's `a` list names it or the core holds its own. A body member other than `v`, `f` (and `a` in a core), or a name in `a` other than `chatPage` and `firstMsgIndex`, answers `false`.
2. `expected` = a copy of the base object after `applyCharacterDefaults`, `fillOpenedCharacter` and `migrateLoreEntryToV2` on each `globalLore` entry.
3. Every member that differs between base and here must be present here and equal `expected`. One exception: `creation_date`, where the base has none (or null) and here is a finite number.
4. `chats`: same length, paired by position; only `core` may differ in a chat entry; the core body may differ only in `f`; every differing member of `f` must equal the copy of the base's `f` after `fillOpenedChat(copy, expected)`.

Per-member (base value or opened value) instead of "all of expected" also covers a character that was only partly filled, for example by a boot.

**Why this is safe.** A member that passes carries nothing that is not already in the base: opening the base's version on any PC gives the same value. A person who sets a default by hand on a member the base lacks has chosen what the app shows anyway. `fmIndex`: a chat without one gets the character's `firstMsgIndex`; a swipe to any other greeting, `-1` included, differs from that and counts. `creation_date`: nothing on a screen edits it; only an import and a card update write it, and a card update meets a character that opening has already filled.

**What stays "changed" (once per character, then never again):**
- `postHistoryInstructions` moved into the chat note, a character without any chat (gets one with a random id), chats or characters without an id, a `chatPage` stored as null, a fraction or a negative number;
- `supaMemory` switched on by selecting, when the memory preset has "always on". A person can set it by hand, so it is not told apart.

**Cost of part 2 against part 1** (prototype line counts): part 1 about 35 lines of judge plus 25 of shell and 10 in syncRun; part 2 about 35 lines of rule, about 45 moved lines and two small leaf files. Tests about equal. If Gate 1 wants less at once, commit 2 can become its own PR, but then the archived character of the issue still uploads.

### Readers of the state

| Reader | Treatment |
|---|---|
| `tables` dirty | `changed`; view-only leads to `unchanged` at the own tip and to a pull above, chose or unlinked |
| No-question pull `expect` | `build.state`. With an equal state it is the same value as before |
| Asks' `dirty` (two places) | same `changed`, so the ask agrees with the table |
| Ask fingerprint `state`, `expect` of an answered pull | raw `build.state`, unchanged. An opening between ask and "Use" asks again |
| Warnings (`publishable`) | follow `dirty`: a restore, or a lost table, whose data differs only by openings warns about nothing, as it does today for equal data |
| Missing or damaged base table | not used by the judge; the build hashes every leaf and the state is as valid |
| Changed held stores | their own term in `dirty`, untouched; the digest of step 2 takes held stores as `build.state` does |
| Plain push pending | own tip: still published (`plainPush`). Tip above: the pull replaces it, as today for an unchanged PC |
| Answered push (`judgeChoice`) | does not read the state; unchanged |
| `resumeStep` | raw `pre.state`: an opening after a cut pull drops it; the tables then judge "only opened" and pull again, no question |
| `classify` neutral question | compares manifest ids; unchanged |
| `repairOwnTip` | see below |
| `settleOwed` | a lost base object still counts `gone`, the choice is dropped, the tables run |
| `pushInSession` equality (syncPush.ts:509) | unchanged and strict. Its only caller outside tests is `devSyncSandbox.ts` |
| `baseStateAfter`, `baseState`, superseding root | built from target or base values; unchanged |

**Repair.** The base objects this PC cannot seal again are exactly those that differ, and the judge has just read every one of them from the folder. So "only opened" implies they are there, and a lost one gives `changed`, which publishes a complete new sync. Nothing extra is needed.

### Why a pull cannot lose an edit
The judge reads the frames of `build` (parents in memory, leaves by write-once key), so the judgement is about exactly the bytes `build.state` stands for. After it:
1. `prepare` reads the commit key (step 1.4) **before** its own build and stops with `saved` when that build's state is not `expect.state` (step 1.5). This catches every edit saved between judgement and that read.
2. `pullCommitRun` flushes, takes the tab hold, reads the commit key again and stops with `saved` when its `seq` moved since step 1.4; `changedRefs` checks sides and replaced files; `hold.guard.check()` covers unsaved edits.
3. The commit itself is refused (`base-unnamed` becomes `saved`) when the key moved in between.

These are today's checks. Only the value given to the first one changes.

### Cost
- State equal: nothing extra.
- Assets, inlays or a side differ: one more digest over lists already in memory, no folder read.
- Otherwise the base manifest, then only shards whose Ref differs: at most 2 requests. A real edit ends at its first difference.
- The library is split into 16 to 32 shards. ESTIMATE for 3,000 characters with 5 chats each (about 1.2 KB per entry): one opened character reads the manifest and one shard, about 0.2 MB; openings in every shard read about 4 MB.
- Part 2: per never-formatted opened character, one request for its core, lore and scripts and one for the chat cores that differ. One character at a time, so memory stays bounded by one character.
- The base does not advance on an `unchanged` run, so this small read repeats at each Sync until the next push or pull.

### Compatibility
- Records written before this change hold `state` and `manifestOid` (`parseBase` requires both), so they work as they are.
- A folder an older build also syncs with: that build still uploads openings. This build pulls such a sync without a question when it is itself only opened. Nothing in the folder tells the two builds apart.
- A base written by a newer build with members this build does not know: equal on both sides is equal, different counts as a change.

## Expected files
Commit 1: `src/ts/drive/sync/openedOnly.ts` (new), `syncRun.ts`, `syncDiff.ts` (two `export` words), comments in `localState.ts` and `syncCases.ts`; tests `openedOnly.test.ts`, `syncRunOpened.test.ts` (new), `syncNativeFake.ts` (one helper).
Commit 2: `openedOnly.ts`, `src/ts/storage/characterOpenFill.ts`, `src/ts/storage/defaultSdData.ts` (new), `src/ts/storage/database.svelte.ts` (re-export), `src/ts/characters.ts`; tests `openedOnly.test.ts`, `syncRunFirstOpening.test.ts`, `src/ts/characters.openFill.svelte.test.ts` (new).
No Rust, locale or store2 file.

## Invariants and compatibility
- I1. No change to folder, record or store2 bytes; the judge writes nothing.
- I2. The judge names what may differ. Everything unnamed, unknown or unreadable counts as a change.
- I3. Whatever is judged "only opened" is a function of the base plus view state plus a filled `creation_date`.
- I4. The state a pull expects is the state that was judged.
- I5. "Only opened" implies every base object this PC does not hold was readable in this run.
- I6. `characterFormatUpdate` gives the same result as before for every input.

## Acceptance scenarios
Through `syncRun` unless said otherwise. "Opened" = `lastInteraction` and `chatPage` changed.

| Id | Scenario | Expected |
|---|---|---|
| A1 | opened, own sync is the newest | `unchanged`, no new root, `repair.gone` 0 |
| A2 | opened here, another PC uploaded a real edit | pulled without a question; the entry has the other PC's time and open chat |
| A3 | opened and edited here, another PC uploaded | ask `diverged`, `dirty` true |
| A4 | opened and edited here, own sync newest | `pushed` |
| A5 | two PCs that differ only in view state | no question; the other PC's values arrive |
| A6 | first opening, resident and archived, character and group | as A1 and A2 |
| A7 | first opening plus an edit of a filled character | as A3 and A4 |
| A8 | base manifest or shard missing, damaged, newer or not JSON | as a real edit |
| A9 | an edit is saved between judgement and pull | stop `saved`, nothing replaced; next Sync asks `diverged` |

**PC rows** (desktop debug build, made-up data, two profiles on one folder):
- PC-1: the issue's case. Sync, open a character, look at another chat, Sync: nothing uploads.
- PC-2: the same with an archived character that was never opened.
- PC-3: open one character, edit another, Sync uploads; also edit the opened one.
- PC-4: PC A edits and syncs; PC B only opens characters, then syncs: no question, B shows A's data, times and open chats.
- PC-5 (diagnostic, do it first): with the chat screen really mounted, in both chat layouts, open a formatted character and a group and Sync. An upload here means the mounted screen writes something the sizing could not see; report the differing members before adding any rule.

## Required tests
Base for every reproducer: 696aac776 with only the test files and the helper applied. The reproducers do not import `openedOnly.ts`, so on the base they fail on the outcome, not on an import. All are DESIGNED, NOT DEMONSTRATED.

**Helper** `editEntries(backend, change, how)` in `syncNativeFake.ts`: rewrites entries **in the shard they are in**, keeps the Refs of untouched shards, and can put new unit bodies. Do not use `editShards` for "only opened" rows: it moves every entry into the first shard, which correctly counts as a change. The existing syncDiff row about the selected chat relies on that and must stay as it is.

| Id | Scenario | Class | Failure on the base / note |
|---|---|---|---|
| T1 | A1 | reproducer | `pushed` instead of `unchanged` |
| T2 | A2, also for a tip that superseded the base and one that is unlinked | reproducer | asks `diverged`, `superseded`, `unlinked` |
| T3 | A5: B uploads view changes only | reproducer | asks `diverged` |
| T4 | restore whose data differs only by openings; same with the table file lost | reproducer | asks `publish` |
| T5 | pull cut at `pending`, then an opening, then Sync | reproducer | asks `diverged` instead of pulling |
| T6 | `competing` and `restored-pull` asks on an opened PC have `dirty` false | reproducer | `dirty` true |
| T7 | plain push pending, opened, tip above | reproducer | asks `diverged` |
| T8 | plain push pending, opened, own tip | guard | `pushed` before and after |
| T9 | A3 and A4 | guard | |
| T10 | A8, one row per way to be unreadable, with the base's own tip: `pushed`, never `unchanged` with `gone` | guard | |
| T11 | A9: the edit is saved from the `watch.phase('pull')` hook | guard | |
| T12 | ask, then an opening, then "Use": asks again, nothing pulled | guard | |
| T13 | opened plus a changed held store: ask `held-store` | guard | |
| T14 | state equal: no `readObjects` call from the judge; a changed asset: none either | guard | count calls |
| T15 | judge, table over every member | see below | new unit |
| T16 | judge: an unknown member at manifest, `fixed`, shard, entry and chat entry, added and changed | new unit | |
| T17 | judge: `lastInteraction` or `chatPage` of a wrong type; entry added, removed, swapped; shard count changed | new unit | |
| T18 | real opening through `syncRun`: seed with the real encoder, Sync, real `changeChar`, save, Sync. Cases: never formatted resident, archived never formatted, group with archived members, archived formatted | reproducer | `pushed`; harness as in `scratch-size1` |
| T19 | A7 on the same harness: description, message, greeting swipe, chat name, lore text, trash, deleted chat, picture; each with a first opening | guard | |
| T20 | the `buildLegacyCases` list opened for real: expected judgement written out per label (Premises has the observed list) | reproducer for the "only opened" labels, guard for the others | `pushed` |
| T21 | judge: base lacks `firstMsgIndex` (entry shows 0, core lists it in `a`), person picks 0 | new unit | must count |
| T22 | judge: chat without `fmIndex`, character's `firstMsgIndex` 2: value 2 passes, `-1` counts | new unit | |
| T23 | judge: `creation_date` passes only where the base has none; changed, removed or not a number counts | new unit | |
| T24 | judge: a filled member with another value, and a base member that is gone here, count; unknown member in a core, lore, scripts or chat core body counts | new unit | |
| T25 | `characterFormatUpdate` on a bare character, a bare group and each `buildLegacyCases` entry gives the written-out result | guard for I6 | record the expected values on the base, with ids and clock fixed |
| T26 | the leaf `defaultSdDataFunc` answers a new copy each time and is what `database.svelte.ts` exports | guard | |

**T15 in detail.** The expected treatment is a literal table per level, typed `satisfies Record<keyof ShardEntry, …>` (same for `ChatEntry`, the manifest and `Manifest['fixed']`). Its key set must equal `KNOWN_FIELDS.shardEntry`, `.chatEntry`, `.manifest` and `.manifestFixed`, so a new member fails the test until someone decides about it. The four members a portable manifest does not have (`seq`, `createdAt`, `req`, `fixed.legacyKeep`) are listed as such, and one row asserts that `buildPortable` really leaves them out. For each other member a changed, an added and a removed value is judged; only `lastInteraction`, `chatPage` (and, after commit 2, a matching fill) may answer `true`.

Fixtures follow the real producer (MC-329): shards placed by `shardOfU`, bodies from the store2 encoder, base objects from `buildPortable`.

Also run after each commit: all of `src/ts/drive/sync/tests`, `src/ts/syncFolder`, and for commit 2 every test that imports `characters.ts`; then `pnpm check`. An existing test may need a change only where it counts `readObjects` calls.

## Mutants to kill
| Id | Mutant | Must fail |
|---|---|---|
| M1 | `expect` of the no-question pull back to `base.state` | T2 |
| M2 | no `expect` for that pull | T11 |
| M3 | step 2 (digest) skipped | T14, and a row with a changed side |
| M4 | the shell's `catch` answers `true` | T10 |
| M5 | an unreadable object is skipped instead of ending in `false` | T10 |
| M6 | members taken from the base side only, not the union | T16 |
| M7 | the entry compared by a list of known members | T16 |
| M8 | `trashTime` added to the free members | T15 |
| M9 | the type condition on `chatPage` or `lastInteraction` dropped | T17 |
| M10 | different numbers of entries allowed | T17 |
| M11 | `dirty` without `stores.length` | T13 |
| M12 | one ask still on `build.state !== base.state` | T6 |
| M13 | fingerprint `state` replaced by `base.state` when only opened | T12 |
| M14 | the check against `expected` dropped (any member the base lacks passes) | T24, T19 |
| M15 | `a` ignored | T21 |
| M16 | `fmIndex` passes for any value | T22 |
| M17 | `creation_date` passes when the base has one | T23 |
| M18 | chat entries: `chunks` may differ | T15, T19 (message) |
| M19 | one default in `fillOpenedCharacter` changed | T25 |

## Risks and trade-offs
Main risk: a real edit judged "only opened" would be replaced by a pull without a question. The guard is the shape of the rule (I2, I3), T15 and T19.

Editing `characterFormatUpdate` touches code every opening runs. The other way, a second table of about 25 defaults plus a drift test, leaves `characters.ts` alone but repeats the values and cannot cover `newGenData` or lore without calling the same functions. I chose the move; T25 pins the behavior.

Known limitations for the PR body:
- The first openings listed under "What stays changed" still upload once.
- When the other PC synced three or more times and the clean-up (over a week) has removed this PC's last sync files, an only-opened PC is asked as today.
- When some question is asked anyway, its list can name a character that was only opened for the first time (`ENTRY_NOT_COMPARED` is untouched).
- An opening during a Sync's preparation of a pull stops it with "changed since", as today; the next Sync works.
- What plugins or triggers write when a chat opens counts as a change.

## Premises
REOPENED (source read in this worktree):
- The three `dirty` places, both kinds of `expect`, `rebuilt`, `settleOwed` in syncRun.ts; `tableT`, `warningsOf`, `answerStands` in syncCases.ts.
- Pull checks: syncPull.ts steps 1.4 and 1.5; pullCommit.ts b2 to b5; `resumeStep` and `classify` in pullRecovery.ts.
- `repairOwnTip` asks `need` over the base's closure, and seals only what the build holds.
- `buildPortable` removes `seq`, `createdAt`, `req`, `legacyKeep`; a base table hit does not change the oid.
- `localState` takes the manifest oid as one input beside assets, inlays and sides, so step 2 is exact.
- `read_objects` answers missing, damaged, deferred and too large per object; a failed folder read is an error, caught by the shell.
- `characterFormatUpdate`, `applyCharacterDefaults`, `migrateLoreEntryToV2`, `updateInlayScreen`; the last two import only types.
- `creation_date` is written only by imports, the card update and the opening (grep over `src`, tests left out).
- Retention keeps the newest root and two ancestors; unused files stay at least 7 days plus 1.

RUN (diagnostic, not acceptance): a prototype of the judge and the fill on the sizing's harness, exit 0, 1 test passed.
- Judged "only opened": cases a, b, c1, c2, d, e, f1, f2 of the sizing. Case g had an equal state.
- Judged "changed": description; trash; deleted chat; picture; and a first opening together with a description, message, greeting, chat name or lore edit.
- `buildLegacyCases`: "changed" for `postHistoryInstructions`, `chatPage-negative`, `chatPage-null`, `chatPage-fraction`, `empty-chats`, `chats-absent`, `chat-missing-id`. Equal state for `numeric-chaId`. "Only opened" for all others, `ttsMode-none` and `lore-bookVersion-1` included.
- Limits: `defaultSdDataFunc` was mocked, assets, inlays and sides were empty, no `syncRun` ran and no screen was mounted.

INHERITED FROM SIZING: opening changes only `manifest.shards`; no opening write to a side store was found; the writers of `lastInteraction` and `chatPage`; a send always changes chat content; a pull takes the target's view data whole.

## Open items
- No open product question and no new MC entry.
- UNCERTAIN until PC-5: writes of the mounted chat screen.
- For the orchestrator: check that the branch of PR 2 of #2587 does not also edit syncRun.ts or syncDiff.ts. I could not compare it, because this session may not run git in that worktree. The edits here are small and away from `SyncDid`.
- Artifacts: `C:\Users\yoonc\AppData\Local\Temp\risu-b715\synccompare\scratch-design1\` (judge.ts, zz-design1.test.ts, vitest.scratch.config.mjs, out.txt, cache). `git status` of the worktree is unchanged.

## Amendments after Gate 1 r1 (EDITORIAL on f477d339b, `gate1-r1.md`); they win over the text above

- **E1, fixed in part 1.** Showing a chat clears its new-reply mark, which lives in `st` of the chat's last chunk. Rule as the reviewer gave it: in a chat entry `chunks` may differ when both lists have the same length, every Ref but the last is equal, and the two last chunk bodies (type 8) are equal in every member except `st`; `st` (absent reads as empty) differs only in `unseenReply`, whose base value is `'reply'` or `'error'` and which is absent here. A mark that is new or changed here, an unknown mark, or any second difference counts as a change. The Ref's own count member must be equal.
  - T27 (reproducer, through `syncRun`): a chat with a mark, Sync, the mark cleared, Sync: `unchanged`; on the base commit `pushed`.
  - T28 (judge): both known marks cleared pass, also when `st` held nothing else; a mark set, changed or unknown, another `st` member changed too, a message changed too, an earlier chunk changed, and another length count.
  - Mutants: M20 `st` may differ in any member (T28); M21 a mark that is set here passes (T28); M22 `msgs` not compared (T28).
- **E2, known limitation.** In the new chat layout, the first opening of a chat with more than 2,000 messages stores "hint shown" in `fixed.chatDrafts` and uploads once. Goes under "What stays changed" and into the PR body.
- **E3, PC-5.** Also open a chat whose reply ended off screen and, in the new layout, a chat with more than 2,000 messages (this one is expected to upload once).
- The shell's `catch` answers `false` and logs with `console.error`, so a fault in the judge can be seen.
- Mutants: M23 "must be present here" dropped (T24); M24 any differing member of a chat core passes (T19, chat name).
- PR body: a second PC used every few weeks while the main PC syncs daily is asked each time a character was opened since its last Sync, because the clean-up has removed its base files.
