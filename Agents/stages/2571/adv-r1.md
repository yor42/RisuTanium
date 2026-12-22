PROCEED-WITH-CHANGES

# #2571 store2merge: adversarial challenge of the plan, round 1 (pre-implementation)

## Summary

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\store2merge`, HEAD 16462eb4e. Inputs were `Agents/stages/2571/PLAN.md` (untracked) and `Agents/mc/store2merge.md` (staged and modified, MC-14665..14670). I made no repository writes and ran no tests. Everything below comes from reading source, so treat it as reasoning, not execution.

The core proof holds for state that lives in `db.utilityConversations`. Each pass encodes every conversation (`split.ts:1828,1898`), and encoding is deterministic. A digest match of mine against the acknowledged units therefore does mean the saved copy of that id is unchanged. Hash collision is the only exception, and it is negligible.

The design's failures come from three places the digest cannot see:
- state outside the database: the open view, live runs, unsaved views and tombstones;
- placeholders that the acknowledged encoding holds under `uck:` identities instead of `uc:` identities;
- the build-dependent byte canonicality that I2 relies on.

Four findings need plan changes before Slice 2. Each fix stays inside the chosen mechanism, so a rethink is not needed. Equivalent gate token if this were scored as Gate 1: [REJECT] (F1 to F3 are SUBSTANTIVE).

Blocking items: F1, F2, F3 (plan changes) and F4 (the "ends L-l" claim needs to be corrected or the maintainer asked). Q1 and Q2 below are maintainer questions.

## Findings

### F1. SUBSTANTIVE, defect, blocks-merge. A placeholder the peer removed is resurrected and re-referenced after this page's first commit
- **Contract:** MC-14668 (a placeholder changed or removed by the peer parks), MC-350, plan I4. Also GC reachability: a manifest must not name units that no peer manifest still reaches.
- **Mechanism, VERIFIED:**
  - `emitConversations` carries a held entry under `uck:<unitKey>` identities (`codec/conversations.ts:243-245`).
  - Carried units go into the index units (`split.ts:2426`), and `previousFrom` keeps them (`codec/reuse.ts:412-420`). After this page's own first commit, the acknowledged encoding therefore holds `uck:K…` for every placeholder and **no `uc:<id>`** for it.
  - At boot, `previousOfTree` registers no `uc:<id>` for a placeholder whose record bytes left the source either (`previousOfTree.ts:289`).
- **Predicted outcome:** the plan's table keys B on "`old.units` holds `uc:<id>`".
  - For every held id after any own commit, B = none.
  - If the peer removes that conversation (it can read it, e.g. a local transient `damaged`, or the user deletes the readable twin on the peer), the row is `none | none | present → mine-only, keeps its place`.
  - The page keeps the placeholder and its next pass writes a manifest naming `K…` again. That silently reverts the peer's delete, which is exactly what MC-14668 forbids.
  - The peer's manifest no longer reaches `K…`. An aged Node GC (`gc/pass.ts` header: third sighting, minimum age) that retires them before this page commits leaves the new manifest naming missing units. A tab that slept for days is the realistic trigger.
  - The rows `has | changed/removed | held → park` are reachable only before the page's first commit.
- **Side effect:** an *untouched* held id gives `none | added | present → park`. So any page holding any placeholder parks every conversation change after its first commit. That is wider than L1 as worded in PLAN R5 and MC-14670, which speak of peer pages.
- **Closure condition:** decide held items by their `storedEntry` Refs, not by `uc:`.
  - If T has an entry with the same id and identical record and chunk keys, the item is untouched: keep it, and read.ts does not fetch those units. One way: treat a key held under `uck:<key>` as unchanged in the want filter.
  - Anything else (absent, or different keys) parks.
  - Any held item with id X makes a touched X park, whichever mine entry is first.
  - Tests:
    - a guard (G3b): own commit, then peer removes the placeholder, expect `park conversations`;
    - a reproducer: own commit, placeholder untouched, peer changes another id, expect `ready`. This one fails against the plan as written, which parks.
    - Mutant: B-lookup by `uc:` only. Both tests must kill it.

### F2. SUBSTANTIVE, defect, blocks-merge. A peer delete taken while that conversation is open is silently undone by the next send; the plan's "same as a local delete" premise is false
- **Contract:** MC-14665 (taking the peer's removal), MC-14669 (open-view behaviour after a take), and the user's delete intent on the peer.
- **Mechanism, VERIFIED:**
  - A local delete aborts the id's runs, clears the open conversation and tombstones the id (`utilityConversation.svelte.ts:2782-2786`, `conversationStore.ts:568-575`). `addWhole` then refuses that id (`conversationStore.ts:311-313`).
  - The plan's drop sets no tombstone, and the after hook fires only for changed ids (PLAN A8). `reloadOpenConversation` returns false for an absent id (`utilityConversation.svelte.ts:2685-2687`), so the open view keeps its turns and reads as unsaved (`:733-735`).
- **Predicted outcome:** the next send runs `savedAtStart=false` with `keepTurns>0` and calls `saveUnsavedWhole(openAsConversation(...))` (`:1789-1798`). That re-creates the id with the whole old transcript plus the new turn, and commits it to every page.
  - Guard B catches this only when the conversation had at least 2 chunks: the earlier full chunks re-encode to the base digest, and next has no `uct:` identity, so they are written. That needs more than 128 KiB of turns.
  - A single-chunk conversation (the common case) has a different `uc:` digest (`updatedAt`) and a different `uct:X:0`, so the guard does not hit and the delete is reverted silently.
  - Knock-on effect: the deleting page then appends the re-added id (`none | added | absent`) while its tombstone still hides it from the UI (`getSavedConversation` and `indexOfReadable` check `tombstones`). The data is present but invisible until reload.
  - The same drop also turns a live run's `settleAssistantTurn` into `absent`, which a local delete avoids by aborting first.
- **Closure condition:** a peer removal that is taken does at least one of the following:
  - tombstones the id (and, if open, follows a product-ruled view outcome, see Q2);
  - parks while the id is open with turns, or has a live run.
  - In addition, a peer-added id that is tombstoned locally parks.
  - Tests: drop while open, then send, expect no re-creation; peer adds an id that is tombstoned locally, expect park.
  - The plan text at "Open conversation view after a take" is corrected.

### F3. SUBSTANTIVE, defect, fix-in-this-PR. A take during a live run or prepare on that id lets the stale view overwrite the peer's record fields; the plan's "display and context skew only" claim is false
- **Contract:** MC-14665 ("this page has not changed that conversation"). The page *is* changing it: the run holds in-memory state it will write whole.
- **Mechanism, VERIFIED:**
  - `addUsageTo` for the open conversation adds to the view's in-memory usage and writes the whole field (`utilityConversation.svelte.ts:839-843`, then `persistUsage` at `:757-762`, then `writeRecordField` replaces the field, `conversationStore.ts:446-453`).
  - `reloadOpenConversation` is skipped while `runId` is set or `preparing` (`:2682`), and the plan accepts that (PLAN R6, Q1, MC-14669).
  - Usage sinks fire during runs (`:960`, `:2018`, `:2080`; the Android scheduled run at `scheduledRun.ts:475`).
- **Predicted sequence:**
  1. Page A appends the user turn and the debounced save commits it, so mine equals base.
  2. The run streams.
  3. Page B imports a scheduled pair into the same conversation and adds its usage.
  4. A takes T. A's view usage is not reloaded.
  5. A's next usage sink writes the stale view usage plus the new entry. B's usage is lost silently: the digest differs from base, so guard B cannot hit.
  - The same applies to `persistCompaction` and `persistLastPrompt` for the open id.
  - The reply then settles after B's turns. That ordering matches accepted D0 L-j, so it is not a finding on its own.
  - Usage feeds the per-conversation cap gate (`usedTokens`/`capLimit`, `:1430-1431`), so an undercount lets sends pass a user-set cap.
- **Precedent, VERIFIED:** the intake already refuses to import into a conversation whose run is live or whose open view is preparing or running (`scheduleIntake.ts` production `busyOn`, around `:625-627`).
- **Closure condition:** for a touched id, treat `utilityRunLive(id) || (open && (preparing || runId !== null))` as "mine changed". That means park, or defer under a new host query, so the result matches MC-14666. Alternatively make the open-conversation usage, compaction and lastPrompt writers re-read the saved value before writing. A test must show that a take mid-run either does not happen or does not lose the peer's usage. Mutant: remove the busy check, and the test fails.

### F4. SUBSTANTIVE, verification-gap, known-limitation only with maintainer acceptance. "Ends L-l" is overstated: the two-importer race still parks
- **Contract:** MC-14635 and D0 L-l / D-7 (`Agents/stages/2395/D0-DESIGN.md:336-339, :539`). Follow-up 18 must end L-l before S4b.
- **Mechanism:** D-7 says "Two visible attended pages may run the intake on one revision change. Each imports in memory; store2 lets one commit". Both pages poll the same revision move (D0 :334). The importer that loses has changed X in memory while the peer changed X too, so this plan parks (MC-14666 row). That is today's behaviour.
  - The pairs are not byte-identical (assistant `at: seams.now()` and record `updatedAt`, `scheduleIntake.ts` around `:399`), so a convergence rule based on digests would not help.
  - How often it happens depends on the poll interval against the import-to-consume window. INFERRED, not measured.
- **Closure condition:** the plan states the residual (non-racing imports no longer park; racing imports still park the losing page until it reloads) and adds a guard test for it. The maintainer is asked whether that residual is acceptable before S4b (Q1). If it is not, a turn-id-based convergence rule becomes a later ticket.

### F5. EDITORIAL. Missing an I2 risk statement: build-dependent chunking makes the other page park, not only churn
- Suppose two builds with different `CONVERSATION_CHUNK_CAP_BYTES` (a writer parameter, `conversations.ts:17-18`) share one server, for example Android and Node built at different times. Page A takes T and re-seals it at its own cap, then commits.
- Page B takes A's re-chunked copy and re-seals back. Its chunks equal B's pre-take digests, so guard B hits (`guard.ts:75`) and B parks with `ff-revert` (INFERRED).
- PLAN R2 says this is "churn, not loss". It should say "a peer's ff-revert park". This is low-likelihood today, because the cap is constant and production never sets `conversationParams` (grep: only `types.ts:420`, `conversations.ts:202` and tests; VERIFIED).

### F6. EDITORIAL. M lookup is ambiguous when mine holds a readable item and a `duplicate` placeholder with the same id
`normalizeConversations` allows this (`conversations.ts:82-102`: `seen` counts readable items only). The plan should state that a held item with id X makes a touched X park, whatever the readable item's digest says. This folds into F1's closure.

## Answers to the brief's questions

**(a) Concrete sequences:**
- Append, then settle: F3 (usage loss). The reply ordering is accepted L-j.
- Compaction: same class as F3 for the open id. For a non-open id, `storeCompaction` re-reads the saved copy and is safe (`:868-877`).
- Checklist edits: `writeChecklist` re-reads the stored value (`conversationStore.ts:465-478`), so it is safe. The view mirror is not part of `reloadOpenConversation` (`:2689-2696`), which is a display skew only.
- Delete, then peer edit: parks under MC-14667. That is correct.
- Peer delete with the conversation open: F2.
- In-flight scheduled import: `importScheduledPair` re-reads `currentList()` and answers `exists` by turn id (`:410-418`). A take before the import gives no double apply, and an import before the take parks. Safe apart from F4.
- Tombstones: F2's knock-on effect.
- Tab sleeping with held writes: the held writes make mine differ, so the page parks or keeps mine. Safe. The GC exposure for a long sleep is F1.
- Double application: none found. Takes set whole state, not deltas, and `exists` dedupes imports.

**(b) Simpler path (advisory, MC-777):** adopt the peer's list wholesale only when mine's whole conversation section re-encodes with zero `uc`/`uct` writes and equal page digests against `old`.
- That covers the idle-page churn that drives L-l.
- It fails for a page with any uncommitted conversation change at the peer's commit, for example a user typing in Y while the runner delivers into X within the debounce window.
- It does not remove the advance path (I1), which is where the critical risk is. It also narrows MC-14665, a product ruling, so it cannot replace the per-id design unasked.
- Cheaper hardening inside the current design: F3's busy check (copying the intake's `busyOn`) and F2's tombstone. Both remove whole failure classes for a few lines each.

**(c) Ways the acknowledged encoding can diverge from `previousOfTree`:**
- `uck:` identities. After the plan, the blanket copy no longer carries them. That is correct, because placeholders are carried by Refs at encode time (`conversations.ts:243-245`). But B classification must not rely on `uc:` (F1).
- A stale identity of a removed id. M5 covers it, and it must stay killed: a leftover `uc:`/`uct:` would let reuse name a key the peer's GC can retire.
- Read and want filters keyed only on `uc:` fetch placeholder units on every fast-forward, then park `structure` when they are missing. This is a cost of L1 that F1's fix removes.
- Digest-less unchanged units park (G4). Good.

**(d) Multi-page sequences:**
- A takes B1. A's acknowledged becomes the advanced next, so A's X digests are B1's bytes (I2). On B2, A's mine equals base and A takes again.
- Guard entries are replaced per identity (`guard.ts:63-69`). Earlier identities keep their pre-take digests for 5 minutes. That is sound.
- Alternating commits that each add something only on their own side make progress, so there is no livelock.
- In the guard B window, a legitimate local action cannot reproduce a pre-take digest, except F2's resurrection, where the hit is chunk-count dependent and therefore inconsistent.
- The I3 claim is VERIFIED: the only await inside the decide loop is `index.ts:298`, and `:316-378` hold no await before `applyVerified`.

## Evidence and verification still missing from the plan

1. F1 tests (G3b and the untouched-placeholder reproducer) plus the uc-only mutant.
2. F2 tests (take a drop while open, then send, expect no re-creation; peer adds an id tombstoned locally) and F3 tests (take while running or preparing, expect park or usage preserved), each with a killing mutant.
3. An I2 test with multiple chunks at the **default** cap: turns over 128 KiB, an append that adds a chunk, and a `continueCapped` that shrinks the chunk count. The plan's small fixtures exercise only one chunk.
4. A seeded differential test for I1. Over random peer sequences (add, remove, append, record change, page re-flow past 64 entries or `PAGE_CAP_BYTES`, placeholders), check that `advancePrevious(old, readTree)` equals `previousOfTree(fullTree)` on `uc`/`uct`/`ucp`, comparing identity, key and digest. R8 is a single case.
5. Reachability closure after take and commit in `mergeWorld`: every key the committed manifest names is present in the store. Use the existing closure checker (`rtb/closureVerify.ts`) or a direct walk.
6. A live check, because the fast-forward runs only for `kind === 'node'` (`index.ts:222`, VERIFIED). Two browser pages on a scratch Node server with synthetic data, CDP-driven:
   - a peer change while the other page is idle on X: no park, and the view reloads;
   - the same while it is running on X: the F3 outcome;
   - a peer delete of the open X, then a send: no re-creation.
   - No Note 9 rows are needed, because Android pages park with `kind`.
7. Correct the plan text: "same as a local delete" (F2), "display and context skew only" (F3), "ends L-l" (F4), and R2 "churn, not loss" (F5).

## Maintainer questions

- **Q1 (F4):** with two attended pages, a scheduled reply that both pages import at the same revision still parks the page that commits second, until it reloads. Is that residual acceptable for S4b, or should a turn-id convergence rule be added later?
- **Q2 (F2):** when a peer's delete is taken and that conversation is open on this page, choose one:
  - (a) clear the view, as a local delete does;
  - (b) keep the view as unsaved but tombstoned, so sends refuse. The current refusal copy would read wrong (`:1781-1784` maps `absent` to `too-many-pages`), which means new copy and locales;
  - (c) park instead of taking the delete while the conversation is open with turns.

## Non-blocking improvements

- Use `paramsOf`-equivalent encode options in the proof rather than a hard-coded `DEFAULT_CONVERSATION_PARAMS`, so a future production override cannot silently make every take park.
- The Svelte-proxy identity claims ("a Proxy refuses `structuredClone`"; "identity preserved on assignment") are labelled INFERRED in the plan and only affect memo hit rates, not correctness. Checking them in the resolved `svelte/src/internal/client/proxy.js` costs little.

## Artifacts

This file only: `C:/Users/yor42/AppData/Local/Temp/store2merge/adv-r1.md`. No repository writes, no git or index operations, no processes started.
