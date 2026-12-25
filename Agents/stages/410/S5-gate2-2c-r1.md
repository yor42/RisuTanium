[REJECT]

# Gate 2 of #2585 commit 2c, round 1

## Summary

- Two SUBSTANTIVE findings, both small and both to fix in this PR.
  - F1: the second confirm of MC-16036 is skipped when the PC's only character is the hidden Playground character.
  - F2: the list says nothing about a character that was moved to the trash, or whose greeting changed.
- No path was found that writes wrongly, loses an answer, or voids an ask. The order of writes from 2b is unchanged.
- C4: reading 1 of the coder is right. `target` and `own` do not have to be compared.
- Commit 8970f14aa: [APPROVE] (separate verdict below).
- Snapshot: HEAD a11cf69fc plus uncommitted 2c. All 10 hashes of `tree.sha256` matched at the start and at the end. That file does not cover `S5-dispositions.md`, `STAGE_HANDOFF-S5.md`, `S5-impl-2c1.md` and `S5-mutants-2c.md`; I read those as they stood.

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: yes (PLAN-S5 "STAGE 2c", second confirm: "hold no entry at all")

A PC that shows no character publishes over the folder without the second question.

- **File:** `src/ts/drive/sync/syncDiff.ts`, `holdsNothing` (`tree.characters.size === 0`); used by `secondConfirm` in `syncRun.ts`.
- **Contract:** MC-16036, "When this PC has no characters and no chats, Publish asks once more and states how many characters and chats the folder's sync holds".
- **Reachable state:** a new PC where the person opened the Playground chat once. `openPlaygroundChat` (`src/ts/playgroundChat.ts`) pushes a character with the id `§playground` into `db.characters`, and it is saved like any other. `hiddenCharacters.ts` hides it from every character list, and `homeEmpties.ts` treats such a library as empty.
- **Expected:** Publish on `join` asks `empty-publish` with the counts.
- **Observed (run, probe P1):** a PC whose only shard entry is `§playground`, `join`, answer `mine`: the run ended `done`, `pushed`. No second question. Its root supersedes the folder's sync.
- **Scope:** every `mine` without a base. `countsOf` has the same mistake in the other direction: it counts the hidden character and its chat as one more of each.
- **Closure:** a PC whose only entries are hidden system characters (`isHiddenSystemCharacter`; that module has no imports) gets the second question, on `join` and on a recovery question, and the counts leave those characters out. One row that is red today. "One character without chats is not empty" stays green.

If the owner wants a Playground chat to count as "a chat" under MC-16036, that is a ruling for the maintainer. Without one, the ruling's purpose (the accidental Publish of an empty PC) is not met.

### F2. SUBSTANTIVE, defect, fix-in-this-PR, plan-level: yes (PLAN-S5 "STAGE 2c", "The list", its field list)

The list gives a false "no difference" for a character that was moved to the trash or taken out of it, and for its selected greeting.

- **File:** `syncDiff.ts`, `characterOf`. The signature takes `name`, `core`, `lore`, `scripts` and the chats.
- **Contract:** `SyncAsk.diff` is "what one sync differs in from this PC"; the brief ranks a false "no difference" as the worse error. The person uses this list to choose which side to discard.
- **Cause:** `ENTRY_MOVED_FIELDS` in `store2/codec/bodies.ts` says that `lastInteraction`, `trashTime`, `chatPage` and `firstMsgIndex` live in the shard entry **instead of** the core. So the character's core ref does not change when it is trashed. Reading 4 of the coder names `chatPage`, `lastInteraction` "and the like"; it does not say that trashing is among them.
- **Observed (run, probes P2, P2b, P3):** the only difference in the characters was `trashTime` (on the other PC, then on this PC) or `firstMsgIndex`. Each time the ask was `diverged` with `characters: []`, `total: 0`. `other` held only the preset edit that the probe made to get the question.
- **In the real app:** a trash also removes the character from `characterOrder`, so `settings` would normally be listed (reasoned from `trashSlotsNow` and `checkCharOrder`, not run). The character itself is still not named. A greeting change alone gives an empty list.
- **Consequence:** "Use <device>'s" can put a character into this PC's trash, or bring one back, while the list says that no character differs. The trash is purged by age, so this matters beyond the display.
- **Closure:** `trashTime` and `firstMsgIndex` are part of the character's signature, with a red-first row for each, and for the trash in both directions. `chatPage` and `lastInteraction` stay out (view state). Simplest safe form: compare the whole entry except `u`, `chatPage`, `lastInteraction` and the lists derived from the core. Then an entry field that a later build adds is seen too (probe P3c: today it is not).

### F3. EDITORIAL, fix the wording

1. `STAGE_HANDOFF-S5.md`, "Gate record", last row: "2c PENDING" for the mutants. `S5-mutants-2c.md` is complete, and `S5-dispositions.md` gives its result.
2. `STAGE_HANDOFF-S5.md`, "Obligations", S7: nothing about `empty-publish`. S7 must answer it with `act: 'mine'`, `confirmedEmpty: true` and the same fingerprint, and must send the store decisions of the first answer again. A missing `counts` value (null) means "could not be read". The hint about narrowing `SyncDiff` with `=== true` is only in the dispositions.
3. `DESIGN.md`: three rulings that the code follows are not in the amendments.
   - MC-16033: this PC's own last sync is unreadable. Table 5.1 has no row for it.
   - MC-16035: two or more tips that are all older are offered one by one, labelled as older. Row C4 and item 16 still know only one.
   - MC-16039 item 4: too many items for the record.
   The handoff tells the next stage to read DESIGN and says that its S5 amendments win, so the gap can mislead.
4. `DESIGN.md` 5.1.1, last new bullet: "asks a second time" is not true for a recorded choice that resumes (see question 2, P5). Add "when it is answered".
5. `syncDiff.ts`, comment in `holdsNothing`: "A tree that cannot be judged is taken for empty". This holds for a null tree only; a throw leaves the run (question 2).
6. `syncDiff.test.ts`, row "a store of this PC that cannot be read is not compared": the row covers only a sync that lacks the store. When the sync has it, it is listed, which is the safe direction. The title should say so.

### Known limitations (EDITORIAL, no change required)

- **Repeated `chaId`.** `treeOf` keys characters by `chaId`, and store2 allows the same id twice. The later entry hides the earlier one. Probe P4: a rename on both sides gave a list that was empty in every part. Boot repairs repeated ids (`repairDatabaseIds`), so a pushed tree should not hold them. Counting entries, or answering `unlisted` on a repeat, would remove the case.
- **A recorded Keep mine of a full PC that is then emptied by ordinary edits** resumes without a second question. MC-16032 covers it ("Ordinary edits are included and it finishes without a question").

## Question 1: C4

No change between the second question and its answer makes `confirmedEmpty` act on a sync that was not shown. `target` and `own` need no comparison.

- `own`: the second question is formed only without a base, and `ownStateOf` then answers null. Always equal.
- `target.snapId`: it is the pending pull's id. On the four pull cases, `key` holds that id and its phase.
- `target.settles`: made from the recorded choice and the tips. The tips are in `key`. A changed recorded choice can only add ids to the ones that are superseded; every current tip is superseded by a `mine` anyway, and every tip was shown.
- `target.device` and `createdAt`: they change only when the root leaves or breaks. If it was a tip, `key` changes. If not, the pull is still named by its id.
- A new, vanished, repaired or newly broken tip changes `key`. A new damaged root changes only `unreadable`; it is no tip, is not superseded, and stays for the next Sync.
- A restore changes `mark`, a lost record changes `warnings`, and a changed store changes `stores`. All are in `key`.

**A pull they were not told about.** I built the sequence and ran it (P7). Second question shown; an older ask is answered "Use"; that run is killed; then the old confirmation is sent.

| Killed | Then | Result of the old confirmation |
|---|---|---|
| after the begin, or before `committing` | nothing changed | the pull resumes and lands; the confirmation is not used |
| the same | this PC was edited | the pull is dropped, the confirmation publishes, and the notice `interrupted` is in the result |
| before `landed` | nothing changed | the pull is finished |
| before `landed` | this PC was edited | asks `neutral`; the confirmation is void |

The second row publishes over a pull that the ask did not show. It replaced nothing on this PC, its sync is one of the tips that were shown, the person had to answer two questions of a dead page, and the plan keeps `interrupted` as a notice that is never compared (accepted in 2b). No finding.

## Question 2: when the second confirm is asked

| Path | Asked? | Basis |
|---|---|---|
| `question`: `join`, also with a damaged record | yes | run |
| `recoveryQuestion`: `restored-pull`, `neutral` | yes | run |
| `recoveryQuestion`: `mixed`, `worn` | yes, same code before any effect | read |
| all roots damaged | yes, with `counts: []` | run (P9) |
| the sync's tree unreadable | yes, with null counts | run |
| held stores with a decision | yes; the first answer writes nothing, so the decisions must be sent again | read |
| `held-store` alone | not needed: without a base it needs an empty folder; it goes back to the tables | read |
| folder without a kept root | no, nothing to lose | run |
| a PC with a base | no, outside the ruling | run |
| resume of a recorded Keep mine | no, MC-16032 | run (P5) |
| only the hidden Playground character | **no: F1** | run (P1) |

- The confirm comes before `commitDurable`, the flush of a landed pull, the store decisions and every begin. A run that ends in it writes nothing to the record or folder.
- **`holdsNothing` throws:** `syncRun` rejects with that error; it is not a stop. Record, tables, roots, objects and stages were the same before and after, and the session was closed (P6, with a forced throw). Earlier rows of the same run may already have written (an adopted push, a dropped pull), as for any crash. I found no way to reach it: the manifest and shards are parents held in memory, so nothing is read from disk.

## Question 3: the list

- **Never blocks, voids or changes an ask.** It is made after the answer was judged, only for an ask that is returned, and joins it by a spread. The fingerprint is not touched. Errors in a side, in one sync's comparison and in chat names are each caught.
- **Bounded in count.** An all-deferred batch ends the loop. The older loop in `syncView.ts` has no such stop; Rust defers only when a reply is full, so I see no way to reach it, and it is outside 2c.
- **Cost, measured on the fake (P8):** an empty PC joins a folder of 500 characters with 50 chats each. One list needed 506 `readObjects` requests and 25,057 objects, 550 ms in memory. On a real disk this is 500 small requests one after another, per sync in the list.
- **Memory is bounded in count, not in bytes.** `folderFrames` keeps every frame until all lists are made, chat cores included. A chat core also holds the chat's saved memory data (comment on `TAIL_STATE_FIELDS`), so it can be large. See improvement 1.
- **One write.** A chat core that fails to open is added to this PC's `bad` list, which the session keeps. The view read does the same for trees. It is harmless: a later push uploads such an object again.

## Question 4: `syncDiff` against the real format

- **Same ids on both sides.** Local parents come from the same `buildPortable` that a push publishes; leaves are the hash of the stored frame; the buckets use the same `buildBuckets`. A synced PC and its base compare equal in every part (row "same", and P0).
- **PARTS is complete.** All 15 members of `manifestFixed` in `schema.ts` except `legacyKeep` are covered; `legacyKeep` is device-local and is removed from the portable form.
- **Assets and inlays:** local items that the push would leave out (damaged, too large) give a false difference. Safe.
- **Unreadable local store:** listed when the sync has the store. When neither has it, nothing is listed.
- **A half-written store of this PC** is compared at the whole copy it stands for, so it can be missing from `other`. A changed one is named in `stores`. Accepted design of 2b.
- **Data of another build:** a higher format, unit type or `req` token stops the run as `newer`. An unknown plain field in `fixed` or in a shard entry is not seen (F2 closes the entry half).
- **False differences that will be common on a first join:** `order` holds the random id `u` of each character, so two PCs that imported the same file differ in `settings`. Safe, but S7 should not word it as a real change of settings.
- **False "no difference":** F2, and the repeated `chaId` above. The order of a character's chats is also not compared (coder's reading 4). I accept that one.

## Question 5: `devSyncSandbox.ts`

Correct. No source names it except its own file and a test; the guard test passes. `installSyncSandbox` needs `import.meta.env.DEV` and Tauri. `recover()` reads the record and then a view before `pullRecover`, and hands that view on, as `syncRun` does. It passes no `afterAdvance`, so a superseding root stays pending for the next Sync. `sync()` and `recover()` were read, not run.

## Question 6: the tests

- They check behaviour: the ask that comes back, the published record, and the unchanged folder. The trees and roots are real store2 commits; the forged roots go through the real encoder and view.
- My two mutants, on `syncEmpty.test.ts`:
  - the second confirm removed from `question`: 8 of 13 rows red;
  - `view.kept.length === 0` changed to `asked.tips.length === 0`: **all 13 green**. No row covers a folder with damaged roots only, although the coder's reading 2 claims that behaviour. P9 shows that the code is right. Improvement 2.
- The rows with hand-made objects (`as never`) test only the read loop and the unreadable store. That is acceptable, because the other rows use the real run.
- No row trashes a character, repeats a `chaId`, or has a hidden character. That is why F1 and F2 were not seen.
- `S5-SHOWN` now compares the second question with the first in five members. Useful.

## Question 7: the records

- Correct against the rulings and the code: M3, M18, M19, row G-t and the change to G-g, the I13 addition, row C1, the first three bullets of 5.1.1, the 5.1.2 paragraph, the three bullets in 5.3 step 9, the PC rows and the list of owed rows.
- Wrong or missing: F3 items 1 to 4.
- After F1 and F2, reading 4 in `S5-impl-2c1.md` and the 2c text of the plan need an amendment.

## Separate verdict: commit 8970f14aa

[APPROVE], by reading; no cargo run.

- `addressable_violation` is now asserted on every host for every key and platform that the page's rule 1 admits. A key that the page admits for Windows and Rust refuses fails on any host.
- Only one case is skipped: a key admitted for POSIX, on a Windows host, that Windows cannot address. No path exists for it there.
- For those keys a Windows run no longer checks `KEY_CAP`, the `assets/` prefix and the dots-and-spaces rule. The Linux job (`cargo test --lib`) still does. Product code is unchanged.

## Maintainer questions

None that blocks. F1 needs a ruling only if somebody holds that a Playground chat counts as "a chat" in MC-16036.

## Non-blocking improvements

1. Do not read chat names for a character that only one side has, and do not keep chat cores in `folderFrames`. Benefit: the usual first join of a new PC needs about 6 requests instead of about 500, and holds no chat data. Cost to the person: the chats of such a character are unnamed or only counted.
2. Add a row: a folder with damaged roots only, empty PC, `mine`: `empty-publish` with `counts: []`.
3. Catch a throw in `holdsNothing` and take it as empty, as its comment already says.

## What was run

Scratch copy `%TEMP%/risu-b715/sync5/probe-g2c`, through `lightrun.mjs`, `--maxWorkers=2`, no pnpm.

| Run | Files | Result |
|---|---|---|
| 1 | probe file, `syncDiff`, `syncEmpty`, `syncEmpty` under mutant 1, `syncEmpty` under mutant 2 | 72 tests, 8 failed, all under mutant 2 as intended |
| 2 | probe file with output to a file, `syncCases`, `syncRun`, `syncPull` | 240 passed, exit 0 |

The probes print what they observe; they are diagnostics and do not assert.

## Not checked

- `pnpm check`, build, cargo, the full suite, and the other sync test files (the PR's CI).
- The 82 mutants of the mutant report were not repeated; I ran two of my own.
- The sandbox, a real folder, real timing and real memory use.
- The effect of F2 through the app's own trash button; the probe sets `trashTime` in a real store2 commit.

## Artifacts

All under `%TEMP%/risu-b715/sync5/`: `probe-g2c/` (scratch copy; `src/ts/drive/sync/tests/probeG2c.test.ts`, `probe-out.txt`, mutants in `src/ts/drive/syncm1` and `syncm2`), `probe-g2c-setup.py`, `probe-g2c-run1.log`, `probe-g2c-run2.log`. The `node_modules` junction was removed with plain `rmdir`. Nothing was written in the repository.
