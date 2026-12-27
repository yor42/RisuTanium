STATUS: PLAN READY

# #2806 plan r2: browser-side stores that fall back after a pull (Tier 2, critical), on eb553ba26

## Summary

1. **B for the five IndexedDB stores, plus a receipt for the one localStorage store.** About 190 lines without tests. TypeScript only: no native command, no change to the folder, the base record or `.sync-folder.json`.
2. IndexedDB: before the base advances (N21), one final strict transaction per replaced database makes the restore durable. That closes the exact revert and the half store.
3. localStorage (`side.plugin-safe-ls`) cannot be flushed. The pull writes a random receipt first durably into a small IndexedDB database ("expected"), then into localStorage as its last write. If the copy in localStorage is missing at the next Sync, the restore may be lost, and the store is compared with the synced one.
4. A store found reverted becomes an ordinary held entry `{target, at: null}`; question, answers and write-back are the existing `held-store` machinery.
5. **New in r2 (S1):** the expected receipt is removed, never renewed, and it goes on **every** failure of `armReceipt`, not only when its last write throws. The verdict's narrower rule would fail its own test (a) for the marks store.
6. A store that cannot be made durable stops the pull and is counted, as a failed file is. After two recoveries "Keep this PC's data" gets out, because there the durability step no longer stops anything.
7. The two title strings change (8 locales). What stays open is under Risks.

## Requirements and scope

- After a pull, a synced browser-side store that fell back is never published without a question (issue #2806; the deferred part of MC-15734, a scope cut and no spec).
- No false alarm that repeats; the question can always be answered; an answer ends it; Sync can always be finished.
- The folder format does not change. A build from main without this change works on the same device state without loss and without calling it damaged (MC-350), and this build handles what such a build did in between.
- In scope: every place that trusts a store a pull or a write-back restored: W2 of a pull and of its recovery, "Keep mine" over a landed pull, the write-back of a held store, the next Sync.
- Out of scope: a fall-back after an ordinary upload (no pull involved); wiped or damaged browser profiles; disks that report a flush they did not make.

## Mechanisms compared

Gate 1 accepted the choice; in short:

| | Closes | Stays open | Lines |
|---|---|---|---|
| A. Pre-pull and target oids in `.sync-folder.json`, equality check at the next Sync | Exact revert of all six, while nothing wrote to the store since | Half stores; a store a plugin wrote since; needs a time rule and a native command; asks a user who really set a value back | ~300 |
| B. Strict transaction per database before N21 | Exact revert and halves of the five IndexedDB stores, except risk 2 | localStorage | ~90 |
| C. A plus a check at app start | The "plugin wrote since" gap of A | The rest of A; work at every start | ~380 |
| D. B + A for localStorage only | As B; exact localStorage revert | localStorage store written since; the time rule | ~330 |
| **E. B + receipt for localStorage (recommended)** | As B; localStorage exact, partial, and written since | Risks 1 to 6 | **~190** |

IndexedDB gets no receipt: B leaves nothing to detect except risk 2, and a receipt in the same database would sit in the newer log and not show it. B alone is the smaller cut; not recommended, because localStorage falls back most easily, even on a forced end without a power cut.

## Approach and stages

One PR, three commits.

### Stage 1: durability (B)

**`src/ts/drive/rtb/forageFlush.ts` (new)**, `flushForageDb(config: ForageStoreConfig): Promise<void>`:
- Opens the database by `config.name` with no version. If `onupgradeneeded` fires (the database does not exist), it aborts the upgrade and rejects, so it never creates one.
- Opens `readwrite` with `{ durability: 'strict' }` on `config.storeName ?? 'keyvaluepairs'`, does `put(0, key)` and `delete(key)` with an **array key** (`['flush']`). localforage only uses string keys, so it cannot meet a user's record.
- Resolves on `complete` only; rejects on `error` or `abort`; closes the connection on every exit.

**`sideStores.ts`**: `SideBackends` gets the optional member `flushForage?(config): Promise<void>`, set in `defaultSideBackends`. A small export answers the forage config of a side id (or null) from `STORE_KINDS`. The restore code does not change, so `.rtb` restores are untouched.

**`src/ts/drive/sync/sideDurable.ts` (new)**, `settleBrowserSide(backends, id): Promise<boolean>`: "what was restored into this store survives a power cut, or its loss will be seen".
- An IndexedDB side: `backends.flushForage(config)`. A missing member counts as a failure, never as success.
- `side.plugin-safe-ls`: `armReceipt` (stage 2).
- It never throws; a failure answers `false`. The search vectors are not its business: they are files.

**Callers**
1. `pullCommit.ts`, `flushFailures` (W2): the files go through `pullWriteSet.post` as today, the vectors with them. Then each other `side` entry of the durable record's `pending.replacing` goes through `settleBrowserSide`. `false` makes that entry a failed item with cause `flush`: stop `replace-failed`, N21 not written, counted by N20 in recovery. It takes all replacing entries, not only those this run wrote, because recovery does not rewrite an item already at its target (except the side started last).
2. `heldSides.ts`, `durable`: vectors as today; every other store through `settleBrowserSide` instead of a plain `true`. `false` keeps the entry (`broken`), and the next run finds the store `whole` and tries the release again.
3. `syncRun.ts`, `keepMineOverPull`, phase `landed`: after the file flush, whose failure still stops, every browser side of `pending.replacing` goes through `settleBrowserSide` and **the answers are ignored**. No filter for half-written stores: a flush of one harms nothing, and its held entry protects it.

**When a store can never be settled.** W2 stops and is counted. The first run stops, the next Sync is recovery 1, the one after is recovery 2 and asks `worn`; "Keep this PC's data" then publishes and ends the pull. Stopping is preferred to going on, although main goes on today: most failed flushes pass, and going on would let a lost restore be published unseen, which is this ticket's defect. The store is at its target by then, so what is uploaded is the pulled content with this PC's later edits.

### Stage 2: the receipt (localStorage)

In `sideDurable.ts`:
- `SYNC_MARKS_STORE = { name: 'risutanium-sync-marks', storeName: 'marks' }`, key `side.plugin-safe-ls`, value the expected receipt. Device-local; in no `.rtb` section and no synced side.
- localStorage key `risutanium.sync.receipt`: not under `safe_plugin_`, not in `UI_PREFS_KEYS`, so no backup, restore, sync or plugin clear touches it.
- Receipt: 32 hex characters from `crypto.getRandomValues`. Not `deps.newSnapId()`: the receipt is no snap id, and the tests count those.

`armReceipt(backends)`, in this order: (1) `setItem` of a new receipt in the marks database; (2) `flushForage(SYNC_MARKS_STORE)`; (3) `localStorage.setItem(receipt key, receipt)`. **If any of the three throws, it removes the expected receipt, ignores a failure of that removal, and answers `false`.** It runs after the store's own writes. localStorage changes reach the disk in order, one batch at a time, so a surviving receipt means the restore before it survived.

`findReverted(session, deps, seen): Promise<boolean>`, called in `Run.tables()` right after `look()` and the damaged check, before `standing()`, **at most once per run** (a flag on `Run`):
1. No base, or a pull pending: `false`.
2. Expected receipt absent or unreadable: `false`. Receipt in localStorage equal to it: `false`; the expected one stays, since a later cut can still take the batch back.
3. `target` is the side's oid in the **base's root in this view** (`kept`, status `ok`, `body.side[id]`). None: `false`, nothing changed.
4. `now = sideValueOf(...)`. `unreadable`: `false`, nothing changed.
5. `now !== target` and the record has no entry for this store: `native.heldSide(token, id, { target, at: null })` (existing N30, durable). A throw ends the run with the expected receipt still there.
6. Then **remove the expected receipt**. A failure is ignored; the next Sync repeats steps 2 to 6.

It answers `true` when step 5 wrote; the caller then reads the record again before `standing()`.

**Why removing is safe.** The receipt is absent from localStorage only when its batch was lost, so the page was started since and the values just read came from the disk, or when it could not be written, and then the expected one is gone already. From step 5 on the entry carries the finding; at the target there is nothing to find. The next write-back or pull arms a new one before it releases anything.

**Why once per run.** After "This PC's copy" `settleStores` drops the entry and `tables()` runs again in the same run. If the removal of step 6 failed, a second check would write the entry again and the answer could never end the question. With the flag the answered store is uploaded, `now === target` from then on, and a read per run is saved.

Why the root of the base and not a recorded target: a push of this PC after the pull moves what "synced" means. If the base's root is not readable, nothing is uploaded without a question anyway: `tableT` answers `push` only for the relation `own`, whose tip is that root.

Why the finding is written into the record: every later path (rebuild after a leaf that does not seal, a resumed "Keep mine", a pull over it, write-back) reads the entry from there, and an older build then asks too. The header comment of `syncRun.ts` ("a question writes nothing to the record") must name this one write, made before the question.

### Stage 3: wording and comments

- Today: `heldTitle` "Only part of ${store} was synced, and there are changes since."; `heldTitleMany` "Some data was only partly synced and has changed since." For a reverted store both are untrue. Proposed, true for both causes, and saying that this PC's copy may be the older one:
  - `heldTitle`: `This PC's copy of ${store} differs from the synced copy and may be older or incomplete.`
  - `heldTitleMany`: `This PC's copies of some data differ from the synced copies and may be older or incomplete.`
  - The answers stay ("... replaces the synced one at the next upload." / "... replaces this PC's, which is lost."). No new string. Seven locales by the translator role.
- Comments that become false: `VECTOR_SIDE` in `pullWriteSet.ts` ("the others live in the browser (MC-15734)"), `durable` and the head of `heldSides.ts` (an entry can also come from a lost restore), "W2" and `flushFailures` in `pullCommit.ts`, `keepMineOverPull`, the head of `syncRun.ts`. No comment names a number of seconds for localStorage.

### Write order and crash points

Order: stores restored -> files flushed -> strict transaction per IndexedDB side -> expected receipt durable in the marks database -> receipt in localStorage -> N21 -> finish.

| Power cut or forced end | On disk | Next Sync |
|---|---|---|
| R1 during the restore or before W2 | pull `landed`, stores old, half or new | Recovery as today: old or started stores are written again, a store at neither value asks `mixed` |
| R2 after a strict commit, before N21 | that database is whole | Recovery: whole stores are left, W2 settles all again, N21 |
| R3 expected receipt on disk, none in localStorage, N21 not written | pull `landed`, localStorage old | Recovery writes the store again, arms a **new** receipt over the old expected one, N21 |
| R3b as R3, but `armReceipt` had failed, before or after its removal | pull `landed` | As R3. Whether the removal reached the disk does not matter: the next arming overwrites it |
| R4 N21 written, localStorage batch not on disk | base new; store old; receipt absent or an earlier one | Found: held entry, expected receipt removed, question. "Synced copy" writes it back, "This PC's copy" uploads the old one |
| R5 as R4, batch cut inside the loop | store half, receipt absent | As R4 |
| R6 all values on disk, receipt not | store at target | Expected receipt removed, no question. If a plugin wrote before this Sync: one unneeded question (risk 5) |
| R7 all on disk | receipt present | Nothing, whatever a plugin or the user wrote since |
| R8 after N21, an IndexedDB store | durable | Nothing to find |
| R9 held entry written, expected receipt still there | entry in the record | Step 5 writes nothing, step 6 removes; the question as R4 |
| R10 answered "this PC's", not yet uploaded | entry gone, expected receipt gone | Uploaded as answered. If the removal had not reached the disk: asked once more, then ended |
| R11 answered "this PC's", uploaded | base's root holds this value, expected receipt gone | Nothing. If the removal had not reached the disk: `now === target`, removed again, no question |
| R12 answered "synced", ended before or inside the write-back | entry `{target, at}` | Written back or asked, as today (S5-HELD-RETRY) |
| R12b inside the arming of the write-back | entry still there, maybe a new expected receipt | Step 5 writes nothing, step 6 removes; the entry leads to the write-back or the release, which arms again |
| R13 write-back done and released, then cut | localStorage old again; the new expected receipt is durable, its copy absent | Found again, question. For IndexedDB: durable before the release |
| R14 "Keep mine" after a failed arming, before its upload ends | push choice pending, no expected receipt, store perhaps old | The store goes up as it is (risk 4) |

**Can a removal hide a loss?** Every place that removes was walked. W2 and the write-back: the pull stays pending, or the entry stays, so the store is judged again. Step 6 after step 5: the durable entry carries it. Step 6 at the target: nothing is lost at that moment. "Keep mine" after a failed arming: open, R14. One further case is new against r1: a forced end between the two batches (R6), a Sync that finds the store at its target, and then a power cut before the operating system has written that first batch out. Two failures one after the other, listed under risk 4.

### False alarms and lifetime

A receipt that reached the disk stays true, so there is no clock and nothing to clean up:
- **A Sync soon after the pull:** the receipt is equal, the expected one stays, so a later cut that takes the values also takes the receipt and is found. Also after a push of this PC in that window, with the pushed value as target.
- **User or plugin sets the old value back, or empties the store:** receipt present, no question.
- **Second pull:** replacing the store arms a new receipt; not replacing it leaves the old one, which still speaks for the older restore.
- **After a finding or a failed arming:** no expected receipt, so no check until the next pull or write-back arms one.
- **Backup or restore point restored:** neither writes the receipt key. The existing "restored" question is unaffected.
- **Forget, other folder:** without a base nothing is checked. After a new join the target comes from the new base's root. A question can come wrongly only after a cut that was never synced, a join that left the store alone, and a plugin write since: once, and answerable.
- **"Finish", `pullUseNamed`, superseding push:** all end in `landedPhase`, so W2 arms. The superseding push publishes the pulled root's own content, never the store.

## Expected files

New: `src/ts/drive/rtb/forageFlush.ts` (~45 lines), `src/ts/drive/sync/sideDurable.ts` (~90). Changed: `rtb/sideStores.ts` (~12), `sync/pullCommit.ts` (~12), `sync/heldSides.ts` (~6), `sync/syncRun.ts` (~22), `sync/pullWriteSet.ts` (comment), `src/lang/*.ts` (2 strings in 8 files). No file under `src-tauri`.

Tests: new `drive/tests/rtb/forageFlush.test.ts` and `sync/tests/syncReverted.test.ts`; `sync/tests/syncNativeFake.ts` (`sideFakes()` gets `flushForage` and the power model, `FakeForage` a `removeItem`); `syncFolder/tests/texts.test.ts` (both title assertions).

**Existing tests with their own side backends:** none needs an edit once `sideFakes()` has the member. `pullCommit.test.ts` builds two (the side store that cannot be opened at its clear, and at the re-hash under the hold), but both spread `world.a.sides.backends`, and both stop before W2. `pullWorld({ localVectors })` in `syncNativeFake.ts` spreads as well. `syncHeld.test.ts` and `syncSupersede.test.ts` pass `sideFakes().backends` whole. `syncSides.test.ts` has a full set of its own, but only reads. The coder confirms this by running the `drive/sync` and `syncFolder` tests; a new test that writes `sideBackends` out by hand and pulls must name the member.

## Invariants and compatibility

- I1 N21 is written only after every replaced IndexedDB store answered a strict commit and the expected receipt is durable.
- I2 The receipt in localStorage is written after the last value it speaks for, and the expected one before it.
- I3 A held entry of the record is never replaced or removed by the check; only an answer or a whole store ends it.
- I4 The question stays the existing one: cancel writes nothing further and the next Sync asks again (MC-16938, MC-16939).
- I5 A browser store that cannot be settled never stops "Keep this PC's data".
- I6 An expected receipt is removed only after an arming that failed, with the finding in the record, or with the store at its target.
- **Folder format:** unchanged. **Base record:** no new member, so `deny_unknown_fields` never meets one. `heldSides` with `at: null` is a form main writes and tests today.
- **An older build after this one:** ignores the marks database and the receipt key. It reads a held entry written here, asks the same question and writes the store back itself. A pull by it clears only `safe_plugin_*` keys, so an older receipt survives and nothing is asked wrongly here later; that pull has the old window, as every pull of that build.
- **An older build that already published reverted values:** here `now` equals the base's root, so the expected receipt is removed without a question.
- **First run of this build:** no expected receipt, no check.
- `.bin` and `.rtb`: writers, readers and bytes untouched.

### Platform seam for Android (#2588)

The mechanism needs from a platform: (1) IndexedDB that honours `durability: 'strict'`; (2) localStorage that reaches the disk in write order; (3) the existing N24 file flush and N30 `held_side`. No small record in app data and no new command. The Android WebView is Chromium, so (1) and (2) are the same code as on Windows. There the page reloads instead of the process restarting; both the values and the receipt are then read from memory together, so the receipt is equal and the expected one stays. Nothing in the TypeScript part is desktop-only.

## Acceptance scenarios

- S1 A pull replaces the plugin localStorage store; it falls back. The next Sync asks about that store; nothing is uploaded before the answer.
- S2 As S1, and a plugin wrote another key after the start. Still asked.
- S3 A pull replaces an IndexedDB store; power is cut after the pull. The store holds the pulled values, whole; the next Sync has nothing to do.
- S4 After S1: "Synced copy" brings the pulled values back; "This PC's copy" uploads the old ones; Cancel changes nothing and the next Sync asks again. After either answer no further question.
- S5 Normal use after a pull (restart, plugin writes, a value set back to the old one): no question.
- S6 This PC uploaded after the pull, then the store fell back: asked, with the uploaded value as the synced copy.
- S7 The browser store refuses the strict commit once: the pull stops before the base moves, and the next Sync finishes it.
- S8 "Keep mine" over a half-landed pull and a written-back store have the same protection.
- S9 A record touched by a build of eb553ba26 in between is read without loss and without "damaged".
- S10 The strict commit or the receipt fails every time: after two recoveries "Keep this PC's data" finishes, and later Syncs ask nothing.

## Required tests

Every reproducer is **DESIGNED, NOT DEMONSTRATED**. The coder shows the pre-fix failure by running the new test file and the changed fake on eb553ba26 sources.

**Fixture.** `sideFakes()` gets a power model built like the real writers (MC-329). Each `FakeForage` keeps a durable copy and the list of operations since (one `clear`, then one `setItem` each, as localforage does); `flushForage(config)` makes that database durable; `FakeStorage` is one ordered batch. `settle()` makes all durable. `cut({ forage?: k, storage?: k, only?: id })` replays the first `k` operations over the durable copy (default 0), for every store or for one. On the base nothing calls `flushForage`, so a cut takes the restore back and the test fails on the behavior, not on a missing export. World: `syncedWorld` with `targetSides` setting the old values, `settle()`, B writes new values with `pushOnB`, this PC syncs, `cut()`, `clearLandedPageForTests()`.

T16 and T17 of r1 are dropped; the other ids are kept.

| Id | Scenario | Class | On eb553ba26: expected failure | Assertion after the fix |
|---|---|---|---|---|
| T1 | S1, localStorage, whole batch lost | reproducer | `sync()` ends `pushed` and the new root's `side.plugin-safe-ls` is the old oid | ask `held-store` naming the store, `synced: true`; no new root; the expected receipt is gone |
| T2 | S2, as T1 plus `safe_plugin_run` written | reproducer | `pushed`, no question | as T1 |
| T3 | R5, batch cut after k operations, for each k at which the store is not yet at its target | reproducer | `pushed` with a half store | as T1. For all values but no receipt (R6): `unchanged`, expected receipt gone |
| T4 | S3, each of the five IndexedDB sides, k = 0 | reproducer (`test.each`) | `pushed` with the old values | store at target; `unchanged`; roots untouched |
| T5 | S3, two records, k = 1 and 2 (cleared, half) | reproducer | `pushed` with an empty or half store | as T4 |
| T6 | S6: pull, edit, Sync (`pushed`), cut | reproducer | second `pushed` with the old store | ask; the held `target` is the side of this PC's own root |
| T7 | S8: two IndexedDB sides replaced, the write of the second fails, "Keep mine", then a cut of the first only | reproducer | the first store falls back and is `pushed` | first store at target, no upload |
| T8 | S8: half-written Iris, "Keep mine", `settle()`, write-back works, then cut | reproducer | entry gone, half store `pushed` | store whole, `unchanged` |
| T9 | S4: "synced", "mine", cancel; after each answer a plugin write and one more Sync. Variant: the marks store's `removeItem` rejects and "mine" is answered | new behavior (the base never asks) | none; stated | contents and roots as S4; the last Sync uploads without a question. Variant: the answering run ends `pushed`, not in the same question |
| T10 | R13: "synced", written back, cut again | new behavior | none | asked again |
| T11 | R11: "mine" uploaded, then the expected receipt put back as if its removal was lost | false-alarm guard | none | `unchanged`, no `heldSide` call, expected receipt gone |
| T12 | S5: plugin write; value set back to the pre-pull one; store emptied; each without a cut | compatibility guard, passes before and after | none | `pushed`, no question |
| T13 | S7: `flushForage` rejects once at W2, for an IndexedDB side and for the marks store | new behavior | none | `replace-failed` naming the store, cause `flush`; log has no `pullAdvance`; next Sync `pulled` |
| T14 | I1 and I2 at the call of `pullAdvance` | new behavior | none | nothing of a forage pending; expected receipt durable; receipt is the last operation of the storage batch |
| T15 | R3: ended `before:pullAdvance`, cut, next Sync. Variant for M4: plugin settings and MCP tool calls both replaced (recovery always rewrites the side started last, so the settings must not be that one); ended after the last side write and before W2, page reloaded without a cut, recovered, then cut after N21 | compatibility guard for the stores, new for the receipt | none | recovered, store at target, a new receipt. Variant: asked, nothing uploaded |
| T18 | S9, build of main in between: (a) an entry `{target, at: null}` and no receipt data; (b) base moved, receipt missing, store equal to the base's root | (a) compatibility guard; (b) false-alarm guard | none | (a) asked; variant: an entry with an `at` value beside an expected receipt without its copy: entry unchanged, expected receipt gone; (b) no question, no `heldSide` call, expected receipt gone |
| T19 | No base (join); base root damaged; store unreadable; each with an expected receipt without its copy | guard | none | outcomes as today, no `heldSide` call, expected receipt still there |
| T20 | `flushForageDb` over real localforage 1.10.0 and `fake-indexeddb` | unit | none | strict option passed; settles after `complete`; all records intact; no key left; a database or store that does not exist rejects and is not created |
| T21 | Receipt key and marks store are in no `.rtb` section, synced side, UI preference or plugin key list | guard | none | not present in `readSideStores` output |
| T22 | Titles | unit | none | `texts.test.ts`, localeParity |
| T23 | S10 (S1 a): `flushForage` always rejects (i) for a replaced Iris that is at its target, (ii) for the marks store with `side.plugin-safe-ls` replaced and at its target | new behavior (the base finishes the pull at once) | none | `replace-failed`, `replace-failed`, `worn`; "Keep mine" ends `pushed`; then a plugin write into that store and one Sync: `pushed`, no question |
| T24 | S10 (S1 b): `setItem` of the receipt key always throws, the store at its target | new behavior | none | as T23; no expected receipt after the first stop |

Rust: no native code changes, so no new Rust test. The guard for the record as today's build reads and rewrites it exists: `s5n_held_sets_and_removes_one_entry_with_and_without_a_base` (`tests_pull.rs`), and T18 on the page's side.

### Windows debug-build rows (own identifier, own data folders, made-up data, local folder)

- **W1, values put back while closed.** A and B in sync, with a `safe_plugin_` value "old" on both. Close A normally; copy A's `EBWebView\Default\Local Storage`. On B set "new", Sync, close. On A Sync: pulled. Close A normally. Replace A's `Local Storage` with the copy. Start A, let one plugin write another key, Sync. Expect: the question names the plugin store. Cancel; Sync asks again. "Synced copy": "new" is back on A, B gets no change. Repeat with "This PC's copy": B receives "old" and the other key. Then one more Sync on both: up to date. Only `Local Storage` is put back: putting back the IndexedDB folder too would undo a strict commit, which a power cut does not do.
- **W2, a real loss.** As W1, but end A's process tree, webview processes included, within 3 seconds of the pull's result. Read the store in the next run before the Sync. If "old" is back: the question comes. The replaced IndexedDB stores hold the new values.
- **W3, no false alarm in normal use.** As W1 without the copy: after A's pull choose "Restart now" at once. In the new run let a plugin write one key **before** the Sync, then Sync. Expect: "new" and the plugin's key on A, no question, B receives the key. Without the plugin's write the row proves nothing, because a lost receipt beside whole values stays silent. Run it twice: with small data, and with enough ChroMemory search data on B that more than 5 seconds pass between the write of the plugin settings and the pull's result (MCP tool calls and search data are written after them, and W2 follows), so that values and receipt can fall into two localStorage batches. A question in either run means that normal use meets it: stop and return to the design.

An IndexedDB loss cannot be produced by ending a process; its evidence is the engine source plus T4, T5 and T20. State that in the PR body.

## Mutants to kill

| Id | Change | Killed by |
|---|---|---|
| M1 | W2 skips `settleBrowserSide` for IndexedDB sides | T4 |
| M2 | Settle after `pullAdvance` | T14 |
| M3 | A rejected `flushForage` counts as success | T13 |
| M4 | W2 settles only the items this run wrote | T15 variant |
| M5 | Receipt written into localStorage before the store's values | T3 (all k), T14 |
| M6 | Expected receipt not flushed | T14 |
| M7 | The check compares with the pre-pull value instead of the receipt | T2 |
| M8 | Target taken from the pull instead of the base's root | T6 |
| M9 | Entry written although `now === target` | T11, T18b |
| M10 | Expected receipt not removed after the check | T9 (after "mine" and a plugin write the last Sync would ask again), T3 (R6) |
| M11 | Write-back releases without arming or flushing | T8, T10 |
| M12 | `keepMineOverPull` settles nothing | T7 |
| M14 | `durability` option dropped | T20 |
| M15 | An existing held entry is overwritten by the check | T18a variant |
| M16 | `keepMineOverPull` stops when a browser store cannot be settled | T23, T24 |
| M17 | `armReceipt` removes the expected receipt only when its last write throws | T23 (ii) |
| M18 | `armReceipt` never removes the expected receipt | T24 |
| M19 | The check runs again in the same run | T9 variant |

M13 of r1 is dropped: settling a half-written store is no longer wrong.

## Risks and trade-offs

Known limitations, for the PR body:

1. **After an upload instead of a pull.** If a plugin changes its data, a Sync uploads it and the power fails before the browser has saved it, the older data can come back on this PC and the next Sync uploads it over the newer. This has always been so and is not about a pull. (An upload soon after a pull is covered against falling back behind that pull, S6.)
2. **IndexedDB relies on the browser engine and the disk keeping their promise.** Read in the engines' source, not shown by a power cut. If a disk reports a write it did not make, an old store is uploaded as before. Also, after a very large restore a power cut within a short moment may still leave a gap in the store: a strict commit syncs the current log file of the database, and the end of the previous one is safe only once its compaction ends (INFERRED). The page can neither see nor flush that, and main is exposed for far longer.
3. **A store that can never be settled** (localStorage full to within some 60 characters, or the browser's database cannot be opened): the pull stops with "couldn't be replaced", and after two more Syncs "Keep this PC's data" finishes it. Each later pull that replaces the store goes the same way. A store waiting for its write-back is reported as incomplete at each Sync until it can be settled. Rare; nothing is lost.
4. **Two failures in one**, each can upload old plugin values without a question: "Keep this PC's data" over a half-finished pull or after point 3, and then a power cut before its upload ends or before the browser has saved the store; a forced end, a Sync, and then a power cut before the system has written the first part out; a disk error in one localStorage save and a power cut or forced end soon after; an interrupted pull, a restored backup that leaves these stores alone, "Finish", and a later power cut.
5. **One unneeded question** is possible: the app is ended by force between two saves of localStorage and a plugin writes before the next Sync; or "Forget this folder" and a new join after an unfinished power-cut state. An answer ends it. The browser saves localStorage after 5 seconds at the earliest and under load much later (minutes), so the PR body must not say "seconds" for this store.
6. Between two stores of one pull (before W2) an earlier IndexedDB store can still be cut to a half. That is the existing `mixed` question, not a silent upload.

Trade-offs: a strict commit costs one disk sync per replaced database and only when a pull replaced that store. The check costs one small read per Sync. The marks database is one more database in the profile. Point 3 costs a user in that state three Syncs where main needs one.

## Finding dispositions

- **S1, part 1 (Keep mine as a best effort): ADDRESSED.** Stage 1 caller 3, I5, S10, T23, T24, M16. Checked in source: `flushFailures` and `landedPhase` count a W2 failure (`pullCommit.ts`), `finishFromStage` offers `keep-mine` at `failed >= 2` (`pullRecovery.ts:450`), `recovered` asks `worn` and `keepMineOverPull` is its only exit (`syncRun.ts:482-485, 553-557, 583-600`). The dead end was real. The filter for stores at their target falls away with it.
- **S1, part 2 (remove instead of renew): ADDRESSED, widened in two places.**
  - "When its last write throws" is not enough. In closure test (a) for the marks store the first write succeeds and the *flush* rejects: the expected receipt then stays beside a localStorage without it, and the plugin write after "Keep mine" raises the question the test forbids. So every failure of `armReceipt` removes it (M17).
  - If the removal itself keeps failing, the loop the verdict describes would remain. The check therefore runs once per run, so the answer always ends in an upload (T9 variant, M19).
  - R1 to R13 were walked again, with R3b, R12b and R14 added. The removal opens one case that r1 did not have (forced end, Sync, power cut); two failures, risk 4.
- **S1, W2 when the receipt cannot be written:** stop and be counted; the way out is `worn`. Reasons in stage 1.
- **S1, closure tests:** T23 (a, both stores) and T24 (b). R6, R9, R10, R11, T9, T11, T18b and M10 changed. M13 and T17 dropped.
- **E1: ADDRESSED.** W3 has the plugin write before the Sync and a second run across two batches.
- **E2: ADDRESSED.** Risk 5, stage 3 comments, premises. `ComputeCommitDelay` reopened.
- **E3: ADDRESSED.** Risk 2, comparison table. One line is enough: no page API sees or flushes the older log.
- **E4: ADDRESSED.** `settleBrowserSide` knows no vectors; W2 and "Keep mine" leave them to `pullWriteSet.post`, the write-back keeps its own branch.
- **Answer 1 (the path not covered): ADDRESSED** as a limitation, risk 4, last case.
- **Answer 7:** T16 and the malformed part of T19 dropped, ADDRESSED. "`pullCommit.test.ts` builds its own backends in two places" and needs the member: **REBUTTED**. Both objects start with `...world.a.sides.backends` (`pullCommit.test.ts:713-722, 789-798`), so they inherit it from `sideFakes()`, and both runs stop before W2. See Expected files.
- **Answer 8 (wording quoted wrongly): ADDRESSED.** Both present strings are quoted exactly; `texts.test.ts` asserts both.
- **Non-blocking, "This PC's copy" may be the older one: ADDRESSED** in the reworded titles, no new string.
- **Open item 1 of r1: CLOSED** by ENGINE-FACTS 6 and `leveldb_scope.cc`: only an empty batch is skipped, and a put with a delete is not empty.

## Premises

"r1" means reopened by the r1 designer and carried over; Gate 1 round 1 contested none of these.

| Premise | Status |
|---|---|
| A pull restores browser sides, flushes only files at W2, then N21; N21 clears the held entries of the replaced sides | REOPENED `pullCommit.ts` (`writeSide`, `flushFailures`, `landedPhase`), `pullWriteSet.ts`, `base.rs` (`advance_pull`) |
| A reverted store makes the state differ and is pushed without a question | REOPENED `syncRun.ts` (`standing`, `tables`), `syncCases.ts` (`tableT`) |
| Restore is one `clear`, then one `setItem` per key; localforage sets no durability | REOPENED `sideStores.ts` (`opsFor`, `restoreSection`), localforage 1.10.0 `createTransaction` |
| An entry with `at: null` and another value is `changed`, asked, built at its target, written back only after an answer | REOPENED `heldSides.ts`, `syncPush.ts` (sides of `buildLocal`) |
| After "mine" the entry is dropped and `tables()` runs again in the same run | REOPENED `syncRun.ts:792-795, 838-843` |
| N30 is refused only over a pending pull, and works beside a pending push; `at: null` is valid | REOPENED `base.rs` (`set_held`), `tests_pull.rs` (`s5n_held_*`) |
| When IndexedDB cannot be opened, localforage falls back to its next driver, so the restore succeeds and a raw open fails | REOPENED localforage `driverPromiseLoop` for the fallback; the failing raw open follows from it |
| Recovery leaves an item at its target alone, except the side started last, so W2 must settle all replacing entries | REOPENED `pullRecovery.ts` (`judgeItems`) |
| A begin without `held` leaves the entries as they are | r1 |
| Sync cannot run again on a page that holds a landed pull; plugins are held back until the restart | REOPENED `syncRun.ts:182-186`, `pageDeps.ts`; the plugin gate r1 |
| Nothing in the app clears all of localStorage | r1, confirmed by Gate 1 |
| One strict commit covers the earlier relaxed ones of the same database, except risk 2 | INFERRED from ENGINE-FACTS 2 to 4, 6 and 7. Not shown by a power cut |
| localStorage is committed per origin as one atomic batch, never two in flight, after the largest of 5 s and two rate limits, and on an orderly shutdown. A failed batch is not repeated | REOPENED `sai.cc` (`StartCommitTimer`, `ComputeCommitDelay`, `CollectCommit`, `OnCommitComplete`), `lsi.cc` (`ShutDown`). Main branch, not the shipped build |
| Desktop restarts the process, Android reloads the page | REOPENED `restoreReload.ts` |
| "Restart now" is an orderly shutdown for the webview | UNCERTAIN; row W3 |
| `side.chromemory-vectors` is flushed at W2 | REOPENED `pullWriteSet.ts` (`VECTOR_SIDE`) |

## Open items

1. Do the shipped WebView2 and Android WebView versions have the behavior of ENGINE-FACTS 1 to 6, or an older one? UNCERTAIN. The plan's logic does not change with the answer, only how much B is worth.
2. Does the webview commit localStorage when the app restarts itself? Row W3 decides it.

For the orchestrator:
- No product question is open and no new decision entry is needed. If one is wanted for limitation 1, tag it `Kind: scope cut` with a follow-up issue.
- MC-15734 is closed by this ticket; its text in the S4b and S7 handoffs ("known limitations of PR 1") should point to the PR.
- Read-only survey; no tests or builds run. Artifacts: this file only.
