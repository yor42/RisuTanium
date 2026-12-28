STATUS: ACCEPTED at Gate 1 round 2 (S2-gate1-r2.md, EDITORIAL). The checklist at the end overrides the text above it.

# Plan r2, #3096 (stage 2a of #2588): what a phone's upload contains

Revision of r1 after Gate 1 round 1 (`g1-r1.md`). What changed is listed at the end; the rest is r1 (two summary lines are merged).

Base 287bf9dee. Static reading only. No test, build or LSP was run, so every reproducer below is **DESIGNED, NOT DEMONSTRATED**.

## Corrections to the packet
1. **Fact 11, units.** A wrong folder listing is not needed for the loss. Text edited since the last sync is not in the table. If its new local file can't be read, `exportClosure` omits it at build time even when the listing is perfect, and a PC that takes the sync loses its older copy. That is one failure, not two. A check of the form "was this object in the folder" misses it, so units need the rule in E.
2. **Fact 11, `view.incomplete`.** It is not needed. A bucket that can't be read counts as "unknown", and unknown asks.
3. **Fact 2/B.** The `buildPortable` in `pullCommit.ts` step b8 uses only `portable.table`. It gets no unlock step, so a vault that does not answer can never hold up a pull that has landed.

## Summary
- `buildPortable` gets an optional injected unlock step for the settings leaf. A phone's build then has the same object id a PC's build has.
- One optional deps object, `PushDeps.phone`, carries the unlock step and both questions together. Desktop does not pass it, so its path is unchanged.
- "Not right now" is a new stop, `keys-locked`: nothing is written, try again.
- A pull whose settings equal the phone's keeps the phone's own wrapped unit under its own Ref, writes no plain key and keeps a dead envelope.
- Question 1 (keys) comes before the first write, question 2 (left out) after the assets are sealed and before the folder tree is.
- A key that died after the last sync counts as a change of the phone. If the folder has moved too, the ordinary "both sides changed" choice comes (F1).
- The start question about damaged data gets one more sentence, on every platform (MC-17343).
- Folder format, Rust and the 53 closed commands are unchanged.
- Three coder stages and one translator stage, in one PR. No maintainer question is open.

## Requirements and scope
In: MC-17281 (keys go up unlocked inside the sealed folder), MC-17341 (question 1), MC-17342 (question 2, phones only), MC-17343 (one sentence in the start question, phones and PCs), a stop for a vault that does not answer, page wiring, texts.
Out (#3107, MC-17340 scope cut): folder pick, record, opener, gates, Android backup, opening commands, device runs, the "this PC" wording of existing stop texts.
Must hold: MC-350 (folder format), MC-17280 (a phone deletes no packs), MC-14970 (which failures stop a push), MC-3074/3076 (undecryptable key is written empty after a confirm, never as ciphertext), MC-3112 (no new plain key on disk where it can be avoided). Existing tests pass unedited, with two named exceptions: `src/ts/syncFolder/tests/texts.test.ts` gets the row of the new stop code (S1), and `src/ts/storage/tests/store2/bootText.test.ts` gets one added test (S3).

## Approach and stages

### A. The unlock step
**Types, in `portable.ts` (no page import):**
- `LostKey { id, name }`: a key this device can never read again.
- `UnlockedConfig`: `{kind:'unchanged'}` | `{kind:'unlocked', body, lost: LostKey[]}` | `{kind:'locked'}`.
- `FolderKeys { unlock(body): Promise<UnlockedConfig> }`, injected as `PortableInput.keys?`.

**In `buildPortable`, only when `keys` is given:**
- `trust` answers false for a `configRoot` child before `eligible++`. The leaf is always read, and it stays out of `eligible`, `hits` and the returned table.
- After the walk, the parsed body goes to `keys.unlock`.
  - `unchanged`: an ordinary `leaf` source, still kept out of the table.
  - `unlocked`: `encodeUnit(configRoot, body)`; the oid is `oidOf(kId, KIND_LEAF, frame)`; length and checksum come from the new frame. The source is the new kind `{kind:'unlocked', frame, tail, bytes, crc}`, where tail, bytes and crc are the **stored** unit's own Ref.
  - `locked`: throw `PortableError('keys-locked', <constant text>)`.
- `PortableResult.lost: LostKey[]`, empty without the hook.

**Adapter, new file `folderKeys.ts`** (page side, loaded dynamically by `pageDeps.ts`):
- `vaultCarriers(body.f)` gives the carriers, then `exportKeySnapshot(carriers)` and `exportKeyReader(snapshot)`.
- For each carrier with `wrappedOf(c)` defined: `keyWrapped` is deleted. `key` becomes its own plain key if it has one, else the unlocked key, else `''` when the envelope is in `snapshot.unreadable` (then it is also in `lost`).
- Any carrier in `unavailableNow`, or a non-empty `reader.late()`, gives `locked`.
- No carrier with an envelope gives `unchanged`. No other field is touched.
- It works on a copy and never changes `DBState`. Its errors and logs carry no name, key or JSON text.

**What turns it on:** `syncPageDeps` adds `phone` when `vaultPlatform() !== 'none'`. On `android-legacy` every envelope counts as dead, as in `exportKeySnapshot` today.

**Why the form is the PC's:** `encodeUnit` writes canonical JSON (sorted keys, codec 0), and `parseContentBody` keeps every field. Only `keyWrapped` and `key` differ, and `wrapPlainKeysAfterLoad` changes exactly those two. T1 proves it by manifest id.

**Fact 10.** Envelopes in unreadable or shared server records, and behind a duplicate id, are not vault carriers. They travel unchanged, as in `.rtb`. Known limitation.

### B. Callers
"Dead" is a key that can never be read here. "Locked" is a vault that gives no answer now.

| Call | Hook | Dead key | Locked |
|---|---|---|---|
| `buildLocal` → `buildPortable` (syncPush) | from `deps.phone?.keys` | `''` form, listed in `lost` | throws `keys-locked` |
| `pushInSession`, first build and rebuild | yes | question 1 in `publishBuild` | stop, nothing written by this build |
| `publishAs` rebuild | yes | no second question | stop; pending push stays as after any stop today |
| `syncRun` `standing()` | yes | `''` form. If the last sync already has the key empty, the states compare equal. If the key died after the last sync, the phone counts as changed: with an unmoved folder it uploads, so question 1 comes; with a moved folder the ordinary "both sides changed" choice (`diverged`) comes | stop `keys-locked` |
| `syncRun` `rebuilt()` | yes | same | stop |
| `syncPull` step 1.5 | yes | `''` form; the pull goes on | stop before `pullBegin` |
| `pullRecovery` `resumeStep` | yes | `''` form | stop; record unchanged |
| `pullRecovery` `classify` | yes; without it a re-wrapped unit reads as "neutral" and asks falsely | `''` form | stop; record unchanged; the next Sync classifies again |
| `syncCheck` | yes | `''` form; asks nothing, since repair seals only objects the folder already names | stop |
| `pullCommit` b8 | **no** | not relevant, only the table is used | cannot happen |

`keys-locked` joins `PortableFailureCode`, `PushStopCode`, `PullStopCode`, both STOP_CODES sets, and `PUSH_STOPS`/`PULL_STOPS` as `'unchanged'`.
The way out is in the text: restart, or enter the keys again.
The text does not name the key: a stop carries a code and a constant message, so a name would need a new field in the portable error and in the push, pull and Sync stops.
A phone with a dead key can always take the folder's data. If the key died after the last sync, the person does that by choosing the folder's data in the "both sides changed" question; no further question follows. `standing()` gets no comparison for this case.

### C. A pull on a phone
- **Settings equal the target's in the unlocked form:** keep the local unit. `PullLeaf` gets an optional `local?: Ref`, filled from the `unlocked` source. `planCommit` then carries `[tail, localBytes, localCrc]` instead of the target's length and checksum. The `seen` consistency check still uses the target's values.
  - Why not fetch: fetching would write a plain key on every pull, and would replace a dead envelope (and its "enter it again" notice) with an empty key after "upload anyway".
- **Settings differ:** the folder's plain unit is written and wrapped at the next start, as for a `.bin` import. This is also the path of a key that died after the last sync, so the phone gets the folder's working key back. The plain copy rests in old store2 units until the store's own clean-up. Known limitation; MC-17281 accepts plain keys in the sealed folder, and this is the smallest path on the phone.
- The base state is still computed from the target's manifest id, and the next build gives the same id.

### D. The two questions
`PushDeps.phone?: PhoneUpload`
- `keys: FolderKeys`
- `onLostKeys(names: readonly string[]): Promise<'continue' | 'cancel'>`
- `onLeftOut(items: readonly OmittedItem[]): Promise<'continue' | 'cancel'>`

All three are required inside the object, so no phone path can have the unlock step without the questions.

**Question 1, keys.** In `publishBuild`, before `declinesLowSpace` and so before `pushBegin`. Asked on the first attempt only: both rebuild loops pass whether this is a rebuild.
- Names every lost key that is not known to be empty in the last sync already:
  - plain publish: read the base's settings (base root → manifest → `fixed.config`), only when `lost` is not empty. A key is left out of the question only if that body has the same carrier id with `key === ''`.
  - base missing or unreadable, or id absent: ask.
  - choice publish: always ask, because the syncs it replaces may still hold the key.
- The id is compared only with the sync this phone itself last agreed with, and no key is copied by it. Fact 8 holds.
- Cancel: `{kind:'declined'}`. Nothing is written; `syncRun` drops a recorded choice as it does today.
- Upload anyway: `''` goes up. The next build gives the same `''` form, so the next Sync is `unchanged`.
- After "both sides changed": choosing the folder's data asks nothing more, because question 1 belongs to `publishBuild` only. Choosing the phone's data is a choice publish, so question 1 comes.
- Comes back: not on later plain uploads, since the last sync already has it empty; again for another key, and on a choice publish. If the key is entered again, it goes up as an ordinary change.

**Question 2, left out.** One place in `publishBuild`: after the final entries, when `omitted` is complete, and before buckets and tree objects are sealed. Held tree frames can't fail to read, so it cannot repeat within a run.
- Cancel: throw `PushError('canceled')`. The pending push and finished packs stay; `syncRun` drops a choice; the existing text says the parts are kept.
- Upload without it: as today. The new root lists the item as left out, so the next Sync is `unchanged` or, after a further edit, does not ask about it again.

**First sync of a phone.** Empty folder: question 1 can come, question 2 can't (nothing was there). Folder with syncs: today's choice comes first; both questions follow if the phone's data is chosen.
**App closed while a question waits.** Question 1: nothing was written. Question 2: the state is that of an upload cut short today, and the next Sync asks again. Sync is only ever started by the person.

### E. "The last sync had it"
Replaced roots: for a plain publish the base root; for a choice publish the base root and every tip in `tipsOf(view.kept)`. No root: ask nothing. A root whose body can't be read: ask.
Rule: **ask unless every replaced root is known not to have it.** All omission reasons count.

| Kind | Source of the answer | Known not to have it | Unknown, so ask |
|---|---|---|---|
| unit | that root's omitted list (`omitted.list`, `parseOmittedList`) | the list names the same ref | list unreadable; ref not listed |
| asset, inlay | that root's bucket for the key | no bucket, or no such key in it | bucket unreadable |
| side | `body.side[id]` | absent | - |

- The bucket is read without `Parent.present()`: "had it" is about the root, not about whether the object is listed now.
- A deleted item produces no omitted entry, so it asks nothing.
- A damaged unit that was never uploaded asks once too often. That is harmless.
- A task preset or alternative reply that the person dropped at the start question is no longer in the store and asks nothing. The sentence of MC-17343 is the warning for it.

Bucket reads are cached per run. The rule and the base-settings read go in a new file `phoneUpload.ts`; `publishBuild` only calls it.

### The start question (MC-17343)
- Built in `confirmFlaggedOpenScreen` (`src/ts/storage/store2/ui/bootText.ts`) from `store2Boot.flaggedBody` and `store2Boot.flaggedListHeading` in `src/lang/en.ts`. `productionBootUi.ts` shows it on every platform; `BootScreen.svelte` draws any number of paragraphs.
- New key `store2Boot.flaggedSync`, shown as its own paragraph between the body and the list heading. A new key, and not a longer `flaggedBody`, because `localeParity` then fails for a language that lacks it.
- No condition on the platform or on a bound folder; the sentence itself says "if you use a sync folder". Buttons, answers, focus and the other texts stay.
- The background runner answers this question without a screen and stays as it is.

### F and G
F is T1 to T8, T17 and T27. G is the guard list and the mutants below.

### H. Stages
**S1, unlock, stop and pull carry (one coder).** Source about 200 lines, tests about 500.
`portable.ts`, new `folderKeys.ts`, `syncPush.ts` (`PhoneUpload`, `buildLocal` mapping, stop code), `syncPull.ts` (code, `PullLeaf.local`), `pullCommit.ts` (`planCommit` only), `pullRecovery.ts` (`classify`), `syncDiff.ts` (`localFrames`), `syncRun.ts` (two records), `texts.ts` (new group `keysLocked` in all three tables), `en.ts` (stop and retry text).
`buildLocal` maps `unlocked` to `KIND_LEAF` with source `{kind:'frame'}`. The push object's `len` is `source.frame.length`, the new frame's length, never the source's `bytes`, which is the stored unit's.
**The one existing test S1 edits:** `src/ts/syncFolder/tests/texts.test.ts`, only the row `'keys-locked': [<the stop text>, 'ok']` in `STOP_ROWS`. Its other checks read the codes from the source and need no edit, but the texts must meet them: a group in `STOP_GROUPS`; a retry text without "Sync stopped" or "sync again"; the landed page shows the existing "unsure" text.
Tests: new `tests/phoneWorld.ts` (helpers), `phoneKeys.test.ts`, `folderKeys.svelte.test.ts`, `phonePull.test.ts` (with T27).

**S2, the two questions (one coder, after S1).** Source about 180 lines, tests about 500.
`syncPush.ts` (`publishBuild`, both loops), new `phoneUpload.ts`.
Tests: new `phoneQuestions.test.ts` (with T17), `phoneLeftOut.test.ts`.

**S3, page wiring and texts (one coder, after S2).** Source about 95 lines, tests about 165.
`pageDeps.ts`: `PageSyncOwn.phone?` with the two handlers; on a phone, missing handlers throw. `flow.svelte.ts`: handlers in `sync()` and `checkAndRepair()` through `askInRun`. `texts.ts`: `lostKeysPrompt`, `leftOutPrompt`. `en.ts`.
Both questions use the existing `'low-space'` screen kind, which draws any `PromptText`; a comment in `hostState.svelte.ts` says so. No Svelte file changes.
Every new text function in `syncFolder` takes only strings and numbers (names arrive already joined): an existing check in `texts.test.ts` calls each one with such values.
`bootText.ts`: the paragraph `flaggedSync` in `confirmFlaggedOpenScreen`.
Tests: new `pageDepsPhone.test.ts`, `src/ts/syncFolder/tests/phoneTexts.test.ts`; one test added to `src/ts/storage/tests/store2/bootText.test.ts` (T28), its existing tests unedited.

**S4, translator.** The 7 other languages. `localeParity` is red between S1 and S4 and must be green before Gate 2.

### English drafts (new keys in `syncFolder`, the last one in `store2Boot`)
- **Stop:** "Sync stopped because saved keys can't be read right now. Try again in a moment. If this happens again, restart the app or enter the keys again."
- **Retry (Check, clean-up):** "Saved keys can't be read right now. Try again in a moment. If this happens again, restart the app or enter the keys again."
- **Question 1.** Title: "Some saved keys can't be read on this device."
  - Line 1: the names, through `shownPromptNames`, with the existing "and N more" pattern.
  - Line 2: "If you upload, these keys are empty in the new sync, and other devices that take it lose their own. To keep them, cancel and enter the keys again."
  - Buttons: "Cancel" (first, focused), "Upload anyway" (danger).
- **Question 2.** Title: "Some items would be left out of this sync."
  - Line 1: counts by kind, in the words of `leftOutList`.
  - Line 2: "The last sync may have had them, but they can't be uploaded now." ("Uploaded", because the rule also counts items that are too large or keep changing.)
  - Line 3, only with units: "Other devices lose these task presets, alternative replies or saved conversations when they take this sync."
  - Line 4, only with other kinds: "Devices that don't have the other items yet won't get them."
  - Line 5: "If your sync app is still working, cancel, wait, and sync again."
  - Buttons: "Cancel", "Upload without them" (danger).
- **Start question** (`store2Boot.flaggedSync`): "If you open it anyway and use a sync folder, other devices also lose these parts after the next sync."

## Expected files
Changed: `src/ts/drive/sync/{portable,syncPush,syncPull,pullCommit,pullRecovery,syncDiff,syncRun,pageDeps}.ts`, `src/ts/syncFolder/{flow.svelte,texts,hostState.svelte}.ts` (the last one a comment), `src/ts/storage/store2/ui/bootText.ts`, `src/lang/en.ts` and 7 locales.
Tests changed: `src/ts/syncFolder/tests/texts.test.ts` (one row, S1), `src/ts/storage/tests/store2/bootText.test.ts` (one test added, S3).
New: `src/ts/drive/sync/{folderKeys,phoneUpload}.ts` and the test files above.
Not touched: Rust, `syncCheck.ts`, `syncSupersede.ts`, `syncTable.ts`, `localState.ts`, `keyVaultStore.svelte.ts`, `mcpServerRecord.ts`, `bootDispatch.ts`, `productionBootUi.ts`, any other existing test or helper.

## Invariants and compatibility
- I1. No envelope of a readable or dead vault carrier is in any object a phone seals.
- I2. An empty key goes up only after question 1 was answered with "Upload anyway" for it, at this upload or an earlier one that the base holds.
- I3. A locked vault never becomes an empty key or an envelope. The run stops.
- I4. The unlocked form's length and checksum are never used for the local unit, nor the reverse. The push object has the unlocked form's length.
- I5. The settings leaf is never in a phone's push table or in `eligible`/`hits`.
- I6. Neither question comes after the root, and question 1 never after a write.
- I7. Folder format unchanged: same kinds, same omitted reasons, no new field. Released PCs read a phone's sync as a PC's.
- I8. Without `deps.phone`, every build, sync question and result is today's. The start question's new sentence is the only change a PC sees.
- I9. No key, name or JSON text reaches the console or an error message.

## Acceptance scenarios
- A1. A PC syncs; the phone takes it, restarts and wraps the keys; its next Sync says nothing changed.
- A2. The phone uploads; a PC takes it and every connection and MCP server key still works.
- A3. A dead key: the phone names it before writing. Cancel leaves the folder as it was. "Upload anyway" uploads it empty, and the next plain Syncs don't ask again.
- A4. A key dies on the phone after its last sync, a PC uploads, and the person presses Sync without having changed anything. The ordinary "both sides changed" question comes. Choosing the folder's data takes it with no further question, and the phone has the key again. Choosing the phone's data brings question 1.
- A4b. The last sync already has the key empty, and a PC uploads something else: the phone takes it without a question.
- A5. The vault gives no answer: push, pull and recovery stop with "try again", and nothing is written. A pull that has landed still finishes.
- A6. An edited task preset whose new file is unreadable: the phone asks. Cancel publishes nothing; "Upload without them" publishes as today.
- A7. The same for an alternative reply, a saved conversation, a file, chat media and device data.
- A8. Something the person deleted asks nothing. Something the last sync did not have asks nothing.
- A9. On a PC no sync changes: no new question, no new stop.
- A10. The start question about damaged data also says that other devices lose these parts after the next sync, on phones and PCs and in all 8 languages. Its buttons and what they do stay.

## Required tests
All keys are made up. Class: R reproducer (base 287bf9dee, DESIGNED, NOT DEMONSTRATED), G guard, N new-module test (teeth come from the mutants).
Reproducers pass `deps.phone` with an inline `FolderKeys` double and don't import the new files, so on the base they run and fail on the behavior, not on an import. The base ignores the unknown property.
Fixtures come from the real producers: `pushWorld`, `pullWorld`, `runWorld`/`syncedWorld`, the store2 encoder, and `WRITER_SHAPED` server records. The vault is the fake over `src/ts/android/keyVault` (v1 envelope layout) under the real `keyVaultStore`.

| Id | Scenario | Class | Expected failure on the base | Fixture |
|---|---|---|---|---|
| T1 | A1: PC unit → phone pull → stored unit wrapped → build has the same manifest id; next Sync `unchanged` | R | the id differs; the Sync uploads or asks | `pullWorld`, connection and slot |
| T2 | A2: settings object in the folder has plain keys; no sealed object holds an envelope string. The root's `counts.bytes` equals the sum of the plaintext lengths of the objects it counts; a control shows that the stored unit and the unlocked frame differ in length | R | the envelope is in the object | `pushWorld` |
| T3 | Re-wrapping a key (new envelope, same key) changes nothing | R | state differs, second upload | `runWorld` |
| T4 | A2: PC B pulls the phone's upload; connection and MCP keys equal the originals | R | B holds envelopes and empty keys | `pullWorld`, two devices |
| T5 | T1, T2 and T4 again with the real adapter and `wrapPlainKeysAfterLoad` | N | - | fake vault |
| T6 | Adapter: own plain key beats the envelope; shared or unreadable record and duplicate id untouched; no envelope gives `unchanged`; `android-legacy` gives `lost`; transient gives `locked`; input not mutated | N | - | fake vault |
| T7 | Settings leaf not in the table, `eligible` or `hits`; no false `restore` stop with a table from before the hook | N | - | `portable` fixture |
| T8 | A key and a name never reach the console or the error text, for a vault error and for a body that does not parse | N | - | canary strings |
| T9 | A5: locked in push and in pull step 1.5: stop `keys-locked`, folder snapshot and record equal | R | publishes the envelope; the pull goes on | `runWorld` |
| T10 | A5: locked in `classify`: stop, record unchanged; the next run lands the pull | R | asks "neutral" | `pullRecovery` world, re-wrapped unit |
| T11 | A5: vault locks after the commit: b8 and the finish complete | G | passes before and after | `pullWorld` |
| T12 | C: equal settings: the committed manifest names the local tail with its own length and checksum; the store opens; no plain key in any written unit; a dead envelope is kept | R | the config counts as different, so the plain unit is fetched and written | `pullWorld` |
| T13 | A3 cancel: names asked once, `declined`, folder snapshot equal, no `pushBegin`, choice dropped | R | publishes without asking | `runWorld` |
| T14 | A3 continue: `''` in the folder; next Sync `unchanged`; a later edit publishes without a question | R | the envelope is published, handler calls 0 | `runWorld` |
| T15 | Question 1 comes on a choice publish though the base has `''`; with an unreadable base; for a second dead key only that name | R | handler calls 0 | `runWorld`, `advanceB` |
| T16 | Question 1 is asked once when a leaf rots and the build repeats | R | handler calls 0 | `native.objects.delete`, damaged leaf |
| T17 | A4: live key, Sync, the key dies, a PC uploads, Sync: asks `diverged`. (a) The folder's data: the pull lands, neither handler is called, the committed settings hold the folder's key. (b) The phone's data: question 1 with the name; Cancel is `declined` and the folder is unchanged | N | - (the base compares envelopes, so there this question does not come) | `runWorld`, `advanceB` |
| T18 | A6: edited preset, unreadable, full listing: asked with the unit; cancel is `canceled`, no new root, pending push and packs stay; continue publishes; next Sync `unchanged` | R | publishes, handler calls 0 | `targetReplace`, `editPreset` |
| T19 | A7: a trusted alternative that must be sealed again and is damaged (rebuild), and a conversation chunk | R | handler calls 0 | `native.objects.delete` |
| T20 | A7: hash-named asset, literal asset unreadable at the build, inlay, side | R | handler calls 0 | `pushWorld` |
| T21 | An unreadable bucket asks; an object that is only unlisted, with the key in the bucket, asks | R | handler calls 0 | bucket damaged in the fake |
| T22 | A8: deleted preset, conversation and asset; a new unreadable asset the base lacks; an item in the base's omitted list: no question | N | - | `runWorld` |
| T23 | Choice publish: an item only another tip has asks; empty folder asks nothing | R | handler calls 0 | `advanceB` |
| T24 | A9: without `deps.phone`, dead keys and left-out items publish as today | G | passes before and after | `runWorld` |
| T25 | `syncPageDeps`: `phone` present on `vault` and `android-legacy`, absent on `none`; missing handlers throw on a phone | N | - | as `pageDeps.test.ts` |
| T26 | Both prompts: lines by kind, name cut and count, danger, no "PC", and "may have had", never "had them" as a fact; the stop code has both texts | N | - | texts |
| T27 | A4b: the phone's own last sync was made with the dead key ("Upload anyway"), a PC then uploads a preset change: the pull lands, no `diverged`, no handler call | G | expected to pass before and after | `runWorld`, `advanceB` |
| T28 | A10: the flagged screen has a paragraph that names the sync folder and other devices, placed after the body and before the list heading; keys, answers and focus as before | R | no paragraph names the sync folder (checked against literal text, not against the new key) | `confirmFlaggedOpenScreen` with a damaged task preset |

**Desktop guards, unedited and green:** `portable`, `syncPush`, `syncPushRows`, `syncPull`, `syncPullRows`, `pullCommit`, `pullCommitHold`, `pullRecovery`, `pullTree`, `pullWriteSet`, `syncRun*`, `syncRecovery`, `syncVectors`, `openedOnly`, `syncDiff`, `syncCheck`, `syncSupersede`, `syncTable`, `syncUnfinished`, `pageDeps`; in `syncFolder`: `callers`, `answers`, `screens`, `loss`, `hostState`, `upkeep`, the flow tests; `SyncHost`, `SyncDialogs`; for the start question `productionBootUi`, `bootDispatch`, `BootScreen`; `localeParity` after S4. **Green with the named edit only:** `texts` (one new row) and `bootText` (one added test). Then `pnpm check`.

## Mutants to kill
| # | Break | Must fail |
|---|---|---|
| M1 | `configRoot` is trusted from the table | T7, T1 |
| M2 | settings leaf counted in `eligible` | T7 |
| M3 | `planCommit` uses the target's length and checksum for the local unit | T12 |
| M4 | pull treats `unlocked` as not local and fetches it | T12 |
| M5 | `unlocked` maps to `KIND_PARENT` | T2, T4 |
| M6 | `keyWrapped` stays beside the plain key | T5, T6 |
| M7 | `unavailableNow` treated as dead | T6 |
| M8 | `locked` ignored in `buildPortable` | T9 |
| M9 | the hook is used in b8 | T11 |
| M10 | no hook in `classify` | T10 |
| M11 | question 1 after `pushBegin` | T13 |
| M12 | question 1 on every attempt | T16 |
| M13 | question 1 skipped on a choice publish | T15 |
| M14 | unreadable base counts as "already empty" | T15 |
| M15 | question 1 always asked (base check removed) | T14 |
| M16 | cancel at question 2 returns `declined` | T18 |
| M17 | "had it" goes through `present()` | T21 |
| M18 | unreadable bucket counts as "not there" | T21 |
| M19 | unit rule asks only if the object was in the folder | T18 |
| M20 | the base's omitted list is ignored | T22 |
| M21 | a choice publish looks at the base only | T23 |
| M22 | `phone` is added on platform `none` | T25 |
| M23 | the vault or parse error's own text is passed on | T8 |
| M24 | the push object's length is the source's `bytes` (the stored unit's) | T2 |
| M25 | question 1 is asked as soon as a build finds a lost key, not in `publishBuild` | T17 (a) |
| M26 | the `flaggedSync` paragraph is missing from the screen | T28 |

## Risks and trade-offs
- **Main risk:** the carry in C. A wrong Ref there breaks the phone's store. It is one line in `planCommit`; T12 and M3 aim at it. `opus-reviewer` should read `planCommit` and `portable.ts` first.
- Each build unlocks the keys not already in memory. A Sync has about three builds; no cache is planned.

Known limitations, one line each in the PR body, no mechanism:
- After a pull with changed settings, a plain key rests in old store2 units until clean-up.
- Envelopes in unreadable or shared server records travel unchanged, as in `.rtb`.
- A key still being typed during a Sync goes up with the next one.
- A key that died after the last sync, with a moved folder, brings the "both sides changed" question although the person changed nothing (A4). Rare; nothing is lost without their choice.
- A key that dies while a pull is unfinished can bring the recovery's own question. It needs both at once.
- Not a limitation any more: items dropped at the start question. MC-17343 settles them; question 2 does not name them.
- A file that is gone without a deletion produces no left-out entry and no question.
- If another device's sync still holds a dead envelope, a phone uploads once more to remove it.
- A key that goes dead between the build and its one rebuild goes up empty without a second question.

## Premises
All REOPENED at 287bf9dee unless marked.
- One settings leaf; oid from the frame; `trust`, `onTrusted`, `onUnits`; sources and table: `portable.ts`.
- Non-leaf sources become `KIND_PARENT`; low space before `pushBegin`; `omitted` complete before the buckets; `Parent.item`/`side` need `present()`; both rebuild loops: `syncPush.ts`.
- `tail` only from a `leaf` source, step 1.7: `syncPull.ts`. Carry with the target's length and checksum, and b8 using only the table: `pullCommit.ts`. `classify` compares manifest ids: `pullRecovery.ts`.
- `declined` and `canceled` drop a recorded choice: `syncRun.ts`.
- `unreadable` against `unavailableNow`, one retry, plain key wins, off-vault envelopes need re-entry: `keyVaultStore.svelte.ts`. Carriers: `vaultCarriers` in `mcpServerRecord.ts`.
- Units the export may omit: `rtb/exportClosure.ts`, `rtb/rows.ts`. Damaged presets and alternatives dropped at the store's start: `store2/leafFallback.ts`.
- Canonical frames and field-preserving parse: `store2/format`, `store2/codec/split.ts`.
- A stop code needs a text (`T1-TABLES`) and the exact port lines: `texts.test.ts`, `callers.test.ts`.
- Exhaustive tables in existing tests: a search of the tests under `src` for the stop code types, `Record<...>` tables of stops and scans of the source found one that a new stop code reaches, `STOP_ROWS`. The stop tables of `syncVectors.test.ts` hold sweep, retention, clean-up and check codes only. `localeParity` reaches every new key; `productName` and the source scans (`callers`, the approval-clear scan in `pullCommit.test.ts`, `serviceKeyScan`) reach the new files and texts but need no entry.
- The push object's `len` feeds the planned bytes (low space, progress) and the root's `counts.bytes`; the sealed bytes come from the frame: `syncPush.ts`. So a wrong length shows only there, and T2 checks it there.
- `standing()` counts any state other than the base's as changed, unless `onlyOpened` accepts it: `syncRun.ts`. That a dead key then gives `diverged` is ACCEPTED FROM GATE 1 (prototype case P3); that the folder's data then lands without a further question is from source, not run.
- The start question: `bootText.ts`, `productionBootUi.ts`, `BootScreen.svelte`. No existing test pins `flaggedBody`'s words or the number of its paragraphs; `bootText.test.ts` and `productionBootUi.test.ts` pin the title, the button keys, the answers and the focus.
- INHERITED: a PC that takes a sync removes its copy of an omitted unit; released readers refuse unknown omitted reasons (inv-asset sections 1, 2, 6).
- INHERITED: device ids such as `conn-3` repeat across devices (packet fact 8).
- NOT CHECKED: `getAppStoreKind()` on Android is `'tauri'`, which `syncPageDeps` requires. It matters only once #3107 opens the commands.

## Open items
**Maintainer questions:** none. MC-17341, MC-17342 and MC-17343 settle them.

For the Orchestrator:
- When question 1 comes back (D): Gate 1 found that it follows from MC-17341 and needs no question. The PR body names it.
- #3107 should check the `getAppStoreKind()` premise and the "this PC" wording of existing stop texts, for example `stop.declined`.
- The English drafts still need the `ui-copy` pass before the translator starts.

## Changes since r1
No finding is rebutted.
- **F1, ADDRESSED (closure 2).** Section B row for `standing()` and the text under the table, one line each in C and D, A4, T17, M25, a known limitation. The case where the last sync already has the empty key has its own row: A4b and T27.
- **F2, ADDRESSED.** S1 names `texts.test.ts` and its one row. Corrected: "Existing tests pass unedited", "Not touched" and the guard list. No other existing test has a table that a new stop code reaches (Premises).
- **F3, ADDRESSED.** The length sentence in S1, I4, the byte check in T2, M24.
- **Q1, ADDRESSED by MC-17343.** Section "The start question", S3, the English draft, A10, T28, M26. The entry under Risks is no longer an open limitation.
- **"May have had them", ADDRESSED.** Question 2, line 2, and T26. "Read" became "uploaded", because too large or changing items are named there too.
- **Naming the key in the keys-locked text, DROPPED.** It would need a new field for names through four error and stop types.

## Implementation checklist after Gate 1
1. (E1) The start sentence reads: "If you open it anyway and use a sync folder, other devices can also lose these parts after the next sync." T28 checks its literal words "sync folder" and "other devices can also lose".
2. (E2) T27, T4 and every T15 or T23 case in which device B uploads after the phone did: B first takes the phone's sync through a helper in `phoneWorld.ts` (the real `pullRun` over B's store), then edits and uploads. T27 keeps "Upload anyway" in its set-up, not a folder that has the empty key from the start.
3. The PR body names when question 1 comes back: not on later ordinary uploads, because the last sync already has the key empty; again for another key and on a choice publish.
