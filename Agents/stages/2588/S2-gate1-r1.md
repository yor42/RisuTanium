[REJECT]

# Gate 1, round 1, #3096: what a phone's upload contains

Snapshot: worktree syncsaf2 at 287bf9dee. The only untracked file is `Agents/mc/syncsaf2.md`; no source is changed.
Plan read: `reports/plan-r1.md`.

## Summary
The mechanism holds. I built a scratch prototype of sections A and C (with a test double for the vault) and tried to break it. It gave no Ref that mismatches its bytes, no endless loop, and no empty key from a locked vault.

One acceptance scenario is false as written. A phone whose key dies **after** its last sync does not take a moved folder "without a question" (A4). It gets the "both sides changed" choice. T17 would not notice. The correction is small.

One maintainer question is open: whether the start-up prompt for damaged data counts as the answer MC-17342 asks for.

| # | Finding | Label | Class |
|---|---|---|---|
| F1 | A4 and T17 are false for a key that dies after the last sync | SUBSTANTIVE, defect | fix-in-this-PR |
| F2 | "Existing tests unedited" can't hold: `texts.test.ts` | EDITORIAL | fix-in-this-PR |
| F3 | The length of the unlocked leaf in `buildLocal` is not stated | EDITORIAL | fix-in-this-PR |
| Q1 | Items dropped at the start-up prompt skip question 2 | policy-conflict | Maintainer question |

## Findings

### F1. SUBSTANTIVE, defect, fix-in-this-PR: a dead key plus a moved folder asks "whose data to keep"
- **Contract:** acceptance A4 ("A phone with a dead key takes the folder's data without a question"), required test T17, and the section B row for `standing()` ("`''` form, so states compare").
- **How a user gets there:** the phone syncs while its key works. Later the Keystore loses the key. A PC uploads. The person presses Sync on the phone and has changed nothing.
- **How likely:** a key dying is rare. Once it has died, this is the ordinary case, and it is the state MC-17341 is about.
- **Expected:** the pull lands, no question.
- **What happens:** the last sync holds the real key and the new build holds `''`. The states differ, so `standing.changed` is true (`syncRun.ts:420`). `onlyOpened` tolerates changed shards only. An "above" folder with a changed phone asks `diverged`.
- **Evidence, executed:** prototype case P3 gave `done:unchanged`, then `ask:diverged`, with `lost = ["conn-1"]`.
- **What is lost:** nothing directly. The person gets a question about changes they did not make. Its "keep this phone's data" answer replaces the PC's newer data. Question 1 still follows on that path, so the keys are covered.
- **Why T17 misses it:** it is classed "passes before and after". That is true only if the last sync already has `''` for the key, which is not the case A4 describes.
- **Scope:** A4, T17 and the section B wording. The packet's requirement that such a phone *can* take the data is met: choosing the folder's data works.
- **Closure, either one:**
  1. For the pull decision, a build that differs from its base only by lost keys counts as unchanged. A reproducer covers it: live key, sync, key dies, folder moves, Sync gives `pulled` with no question. A phone that also has a real edit must still ask.
  2. A4, T17 and the section B row say that the ordinary "both sides changed" choice comes. A test uses that same sequence and shows that choosing the folder's data lands with no further question.
- Option 2 is enough for the core rule. Option 1 is kinder, but adds a comparison to `standing()`.

### F2. EDITORIAL, fix-in-this-PR: one existing test must be edited
- `src/ts/syncFolder/tests/texts.test.ts:814` declares `STOP_ROWS: Record<SyncStopCode, ...>`. Line 842 expects its keys to equal the stop codes read from the source unions. A new `keys-locked` code makes both the test and its type check fail until a row is added.
- This contradicts three statements in the plan: "Existing tests pass unedited", "Not touched: ... any existing test or helper", and `texts` in the list of unedited guards.
- **User effect:** none. The coder would hit a red guard that the plan forbids touching.
- **Closure:** S1 names this file and limits the edit to the new code's row and whatever the same file requires for its text. All other guards stay unedited.

### F3. EDITORIAL, fix-in-this-PR: say which length `buildLocal` uses
- Section A makes the source's `tail`, `bytes` and `crc` the **stored** unit's Ref. The push object needs the **new frame's** length. H says only "maps `unlocked` to `KIND_LEAF` with source `{kind:'frame'}`".
- **User effect if missed:** the pushed object's length would be the stored unit's. I did not run this variant. I4 states the principle, but no mutant aims at it.
- **Closure:** one sentence ("the push object's length is `frame.length`") and one mutant that uses the source's `bytes` instead, killed by T2 or T4.

## Maintainer questions

### Q1 (policy-conflict). Does the start-up prompt for damaged data count as the answer to MC-17342?
- **How a user gets there:** a task preset or an alternative reply on the phone is damaged. Question 2 comes, and the person cancels, as it suggests. The app restarts and finds the damage: "Part of your saved data is damaged or missing". They choose "Open with these parts empty". The next save drops the item. The next Sync uploads without it and **asks nothing**.
- It is also reached without question 2 first: damage, start, open, Sync.
- **How likely:** rare, because it needs a damaged file. It is one failure, not two, and the restart is ordinary.
- **What is lost:** a PC that takes that sync removes its own good copy.
- **Existing behavior:** the prompt says the parts are empty "and RisuTanium keeps that state the next time it saves". It does not mention other devices. Damaged conversations are not affected: they stay as placeholders, so question 2 still covers them.
- **Why it needs an answer:** MC-17342 asks before a sync leaves out something the last sync had. The plan lists this case as a known limitation, but no record accepts it.
- **Options:**
  1. Accept it: opening with the parts empty is the person's own choice. Record it.
  2. Keep the prompt, and add a line saying that other devices lose these items after the next sync.
  3. Remember the items dropped at start, so the next Sync asks question 2 for them. This needs a new stored note.
- The reviewer has no blocking objection to 1 or 2. The PR waits for the answer because its diff contains question 2.

### Settled, no question needed: when question 1 comes back
MC-17341 exists because a PC would lose its **working** key. If the last sync already has the key empty, nothing more is lost, so not asking follows from the ruling. Comparing by connection id is safe even though ids repeat across devices: the comparison is only with this phone's own last sync, and any doubt asks. The PR body should name the behavior.

## The nine points of the brief
1. **Unlocked leaf: holds.** Id, length and checksum come from the new frame. All readers of `portable.sources` are covered (`buildLocal`, `syncPull` 1.7, `syncDiff.localFrames`). Repair seals only objects the folder already names. See F3 for the one unstated detail.
2. **Carry in `planCommit`: holds.** With equal settings, the committed Ref equals the wrapped unit's real bytes, the store opens, and the next Sync is `unchanged` (P2). A pull cut before it was marked as landed recovers, also after a locked vault (P5). b8 without the hook is harmless because it uses only the table.
3. **Byte equality: holds.** Units are canonical JSON and the parser keeps every field. Re-wrapping gives the same id (P1). If two app versions fill in different defaults, the cost is at most one extra upload; that part is reasoned, not run.
4. **Callers: hold, except A4 (F1).** Locked never becomes an empty key or an envelope. A vault that stays locked has a way out: enter or clear the key.
5. **Questions: hold by source reading.** `pushPrepare` comes after question 2, so recovery only adopts a root that is already past both. `publishSuperseding` republishes content that was already in a sync. Question 2 can't repeat within a run. After Cancel, question 1 returns at each Sync until the key is entered again; that is the ruling.
6. **The packet correction is right.** `exportClosure` leaves out a damaged or missing unit at build time, whatever the folder listing says. The rule in E covers units, assets, inlays and side data. Items dropped at start are the exception (Q1 above).
7. **Desktop: unchanged by design.** Without `deps.phone` every new branch is off. Existing tests: see F2.
8. **Reproducers and mutants.** T1, T2, T3, T10 and T12 have a real failure on the base, shown by P1, P2, P4 and P5. M3 breaks the store as predicted, so T12 can kill it. The T13 to T23 reproducers can fail on the base because it has no handler to call; that is reasoned, not run. T17 has the wrong fixture (F1).
9. **Product choices.** See "Maintainer questions".

## Non-blocking improvements
- The `keys-locked` text does not say which key. Naming it would shorten the way out.
- Question 2 says "The last sync had them" also when that is only unknown. "The last sync may have had them" would always be true.

## Simpler path (advisory)
None found. Unlocking inside `buildPortable` is the narrowest point, because every comparison and every upload passes through it. Unlocking only at the seal step would leave the comparisons wrong. For F1, correcting the text and the test (closure 2) is the simpler of the two options.

## Evidence
**Executed, scratch prototype** of plan sections A and C, applied by a transform at test time, with made-up keys. The tests record results and assert little. The real vault adapter and both questions were not prototyped.

| Case | Prototype | Base 287bf9dee | Mutant M3 |
|---|---|---|---|
| P1 pull, wrap, Sync, re-wrap, Sync | pulled, unchanged, unchanged | pulled, pushed, pushed | as prototype |
| P2 equal settings, folder moved | pulled, unchanged; store opens; own wrapped unit kept | asks `diverged` | stop `store-damaged`; "The unit does not match its Ref" |
| P3 key dies after the last sync, folder moved | unchanged, then **asks `diverged`** | no result: the setup failed, because the phone's own Sync had uploaded | as prototype |
| P3b key dies, folder not moved | pushed, unchanged (question 1 is due here) | pushed, unchanged | as prototype |
| P4 upload with a key, then the key dies | 0 objects with an envelope; pushed; unchanged | 1 object with an envelope | as prototype |
| P5 pull cut before it was marked as landed | locked: stop; then pulled, unchanged | asks `diverged` each time | as prototype |

**Executed, existing tests, unmodified source:** `texts`, `syncRun` and `portable` test files: 3 files, 191 tests passed.

**Read in source:** `portable`, `syncPush`, `syncPull`, `pullCommit`, `pullRecovery`, `syncRun`, `openedOnly`, `syncCheck`, `syncSupersede`, `syncDiff`, `pageDeps`, `keyVaultStore`, `exportClosure`, `leafFallback`, the boot prompt and its `en.ts` texts, `texts.test.ts`.

**Not run:** the other existing test files, `pnpm check`, any device.

## Artifacts
All in `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf2/scratch/g1/`: `vitest.config.mts`, `keys.scratch.test.ts`, `out.txt`, `cache/`. Nothing in the repository was written.
