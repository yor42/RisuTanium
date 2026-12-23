[S4a-2 MUTANT RUN: 86 of 88 items fully killed; 1 equivalent survivor (MA46), 1 partial with a test gap (MA102 leaf-read batching); TS vector-consumer check itself unguarded (test gap)]

# S4a-2 mutants against the uncommitted S4a-2 change (HEAD 3efe3952e + working tree)

## Summary
- Method: execution. 140 variant runs, each one exact-string edit (match count asserted) applied to a scratch mirror, the named rows run, the file copied back from the repository. Mirror: `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/mut-s4a2` (rsync of the worktree minus node_modules, src-tauri/target and .git; node_modules symlinked; Rust target `.../scratchpad/mut-target`). Harness, mutant list, raw results and logs: `.../scratchpad/s4a2/` (`harness.py`, `mutants.py`, `extra.py`, `rust_mut.py`, `ts_vec.py`, `results.jsonl`, `results2.jsonl`, `logs/`).
- Baseline before mutation (mirror): `vitest run syncPullRows syncPull pullClasses pullTree`: 4 files, 207 passed. `cargo test --lib --locked s4a_vec`: 7 passed.
- Items asked: 88 = 14 DESIGN S4a halves (M12, M13, M26, M31, M37, M42, M47, M51, M59, M60, M63, M92, M95, M96; M65 is a commit 1 mutant) + 70 MA ids + S3 M15 + the MA82 second killer + 2 vector consumers. Result: 86 fully killed; MA46 survives (equivalent, unreachable arm); MA102 is killed only when both batching guards are removed (test gap for the single-guard variant). Variant-level survivors are listed below.
- Repository safety: sha256 of every file under `src` and `src-tauri/src` (7,932 files) before and after: `cmp` IDENTICAL (`.../scratchpad/s4a2-before.sha256`, `s4a2-after.sha256`). `git status --short` shows the same 10 modified and 10 untracked files as at the start (plus this report). No test or production file edited; no git writes; no pkill; I started no process I did not wait for.
- Mutants were my own realizations of the plan's one-line descriptions; several ids ran in more than one realization (a lettered suffix is mine, not the plan's). For discard-close mutants a `WeakSet` side-channel marks the one stop site (the production `closesWithDiscard` is otherwise unchanged), so only that site changes.

## Survivors
| variant | verdict | reason |
|---|---|---|
| MA46 (T2 `checkReqTokens` `damaged` mapped to ok: `if (req.kind === 'damaged')` -> `if (false)`) | EQUIVALENT (unreachable arm) | `classifyRoot` (snapshotRoot.ts) refuses a manifest `req` that is not an array of strings, so the view reports such a root `damaged`, `targetRootOf` gives null and the stop is `order` before step 1.2; `checkReqTokens` returns `damaged` only for exactly those two inputs. The arm is defence in depth and no input reaches it (matches d6 deviation 2). The S4a-REQ row pins the reachable behaviour (stop `order`). |
| MA22site (`oneClassEach` call-site net in `prepare` replaced by `false`) | EQUIVALENT at the call site | `parseBucketBody` demands strictly ascending keys, each in its own bucket, so a bucket cannot repeat a key and the classifiers emit one class per target ref by construction; no input makes the net fire. The function itself is killed (MA22fn: `oneClassEach` returns true -> pullClasses "a ref without an outcome, a ref with two and a count that differs are...", fails). |
| MA34a (large-inlay head: the early `attempt.status === 'invalid'` refusal removed, the reader then runs to the end and stops `The inlay ends inside its head`) | EQUIVALENT in code and detail; differs in message and in the stage reads made after the bad head | The plan's mutant is "refusal mapped to ok": MA34b (invalid head accepted as a blob head, the inlay written) is KILLED by S4a-BIG "a head that is not canonical stops damaged/invalid after pull_begin and the inlay is not written, above and below the cap". |
| MA75b (T3: parent `frame.status !== 'ok'` narrowed to `=== 'too-new'`, a damaged frame goes on) | EQUIVALENT in code and detail | A damaged `decodeFrame` result has no `payload`, so the body decode and `JSON.parse('')` always throw into the `body does not parse` stop: still `damaged/invalid`. The real "damaged mapped to ok" (MA75c: the payload reinterpreted from the raw bytes, a parseable body with a bad checksum accepted) is KILLED by S4a-FRAME (c) "a parent with a bad payload checksum" and "a shard with a bad magic". |
| MA102a (`readEach` unbatched: the whole list in one `readObjects`) | TEST GAP | S4a-NET reads 1,025 additive assets; those reads come through `plainOf`, which caps its own window at `PULL_OID_BATCH`, so `readEach`'s batching is never exercised with more than 512 oids there. The other caller, `checkLeaves` (every fetched leaf at or below the cap, passed whole to `readEach`), has no row with more than 512 fetched leaves. Missing assertion: a target with at least 513 fetched leaves at or below the cap and an assertion that no `readObjects` request carries more than 512 oids (plus every leaf judged). MA102b (`plainOf`'s own cap removed alone) also survives: equivalent while `readEach` batches (each guard covers the other on the asset path). MA102c (both removed) is KILLED by "1,025 additive assets are read in requests of at most 512 oids". |
| MA82b-KEYS (`KEY_CAP + 1` bound, S4a-KEYS filter only) | not a survivor of the plan id | S4a-KEYS is MA82's second killer for the removed bound (MA82a-KEYS KILLED: "five keys, sorted, reason store, count 5..."); the off-by-one is killed by the S4a-1 boundary rows (MA82b-all: 3 failed, "a key of exactly 4,096 bytes is admitted and one of 4,097 is refused", pullClasses key-set store rule). |
| TS vector consumer (`family()` non-empty check in syncVectors.test.ts removed) | TEST GAP of the guard itself | See "Vector consumers". |
| R-limits-assert-removed (Rust `ts["limits"].is_object()` assert removed) | EQUIVALENT | the next lines `limits["pullOidBatch"].as_u64().unwrap()` panic on a missing block. |

## Vector consumers ("a consumer skips an empty family")
- Rust (`consume_ts_s4a`, tests_vectors.rs), `cargo test --lib --locked s4a_vec`:
  - data mutation (committed `ts.s4a` with a family emptied): `bodies.locate` emptied, `bodies.probe` emptied, `keyCases` emptied: each KILLED by `s4a_vec_rust_consumes_the_ts_section_when_the_page_has_produced_it` (1 failed, 6 passed).
  - code mutation (the non-empty asserts removed): family-loop assert removed: KILLED (2 failed: the empty-family and missing-family `should_panic` rows); key-cases assert removed: KILLED (1 failed: the empty-key-cases row); all three removed: KILLED (3 failed); `limits` assert alone: survives, equivalent (above). With the family assert removed and `bodies.locate` emptied the consume test passes (consumer skips) and the two `should_panic` rows fail: the rows, not the committed data, guard the consumer.
- TS (`S4a-VEC consumer`, syncVectors.test.ts), `vitest run syncVectors.test.ts`:
  - data mutation (`rust.s4a.replies.<family>` emptied in the committed JSON copy): locate, leafHead, stageObjects, stageRead, probe, free: all six KILLED (1 failed, 65 passed each, in the family's own test).
  - code mutation (the `family()` non-empty `expect` removed): SURVIVED with the committed JSON (66 passed) and also with `locate` emptied (66 passed): no repository row feeds the consumer an emptied family, so the check is guarded by the committed data only. TEST GAP (low): a row that runs the consumer's loop over a synthetic section with one family emptied and expects the failure, as Rust's `should_panic` rows do. The `family` helper sits inside the `describe`, so a row needs the helper lifted or the loop run over an injected section.

## Killed (per plan id; variants run; first failing row)
Killing rows named here are the failing tests the run printed; they are the rows the plan names unless a note says otherwise. S4a-2 runs: `vitest run syncPullRows syncPull pullClasses pullTree` (plus inlayPlain.test for MA34, syncPushRows for S3 M15, syncNativePull and syncVectors for the MA82 all-rows run).

| id | variants (all KILLED unless marked) | first failing row |
|---|---|---|
| M12 | M12 KILLED | every store operation is under assets/ or inlays/, whole writes only under inlays/, and th |
| M13 | M13 KILLED | a missing asset object |
| M26 | M26 KILLED | (a) a hash-named key that appears with the same size is skipped; with another size it is m |
| M31 | M31 KILLED | ids outside the synced list are ignored and counted, never classified |
| M37 | M37 KILLED | a root whose max is above this build |
| M42 | M42 KILLED | a leaf above the cap that the fake drops at the head read, after locate answered it, is mi |
| M47 | M47 KILLED | K2 present with other bytes: K2 is replacing with its own preOid and K1 is written |
| M51 | M51 KILLED | a blob inlay: the record and body are written, and the oid of what reads back is the targe |
| M59 | M59a KILLED; M59b KILLED | T12: a present inlay that cannot be read is replacing with a null preOid |
| M60 | M60 KILLED | T12: a literal key whose hash cannot be read is replacing with a null preOid |
| M63 | M63 KILLED | a replacing envelope that is damaged stops damaged/unreadable at the stage; the pending pu |
| M92 | M92 KILLED | an inlay that appears under the lock with other bytes is moved: its envelope is staged and |
| M95 | M95a KILLED; M95b KILLED | (a) a hash-named key that appears with the same size is skipped; with another size it is m |
| M96 | M96 KILLED | a hash-named key: equal size is equal; another size is replacing at the name oid |
| MA3 | MA3 KILLED | a save that lands during the build moves seq; the pending pull records the seq read before |
| MA4 | MA4 KILLED | T12: a literal key whose hash cannot be read is replacing with a null preOid |
| MA5 | MA5 KILLED | a hash-looking key under a folder is literal: another value of the same size is replacing |
| MA6 | MA6 KILLED | an inlay whose meta names another id is damaged/invalid, is not written, and the pending p |
| MA7 | MA7a KILLED; MA7b KILLED | a bucket size other than the object's plain length is damaged/invalid before any write |
| MA8 | MA8 KILLED | an unknown req token |
| MA11 | MA11a KILLED; MA11b KILLED | K3: a crash right after the stage leaves the pending pull and the stage and still no write |
| MA12 | MA12 KILLED | (a) a hash-named key that appears with the same size is skipped; with another size it is m |
| MA13 | MA13 KILLED | (b) a literal key that appears between the check and finish keeps the other value and is m |
| MA14 | MA14 KILLED | a too-new leaf above the cap is found from its head |
| MA16 | MA16a KILLED; MA16b KILLED | an omitted asset and inlay present here but unreferenced are recorded at their local oids; |
| MA17 | MA17 KILLED | an omitted asset and inlay present here but unreferenced are recorded at their local oids; |
| MA18 | MA18a KILLED; MA18b KILLED | ids outside the synced list are ignored and counted, never classified |
| MA22 | MA22site SURVIVED; MA22fn KILLED |  |
| MA25 | MA25 KILLED | Cancel is declined: the close discards, and the record, the stage and the store are as the |
| MA26 | MA26a KILLED; MA26b KILLED | Cancel is declined: the close discards, and the record, the stage and the store are as the |
| MA28 | MA28a KILLED; MA28b KILLED | Cancel is declined: the close discards, and the record, the stage and the store are as the |
| MA30 | MA30a KILLED; MA30b KILLED | present at the target bytes is equal; absent is additive; legacy-only is replacing with no |
| MA32 | MA32a KILLED; MA32b KILLED | free below the estimate asks once with the exact estimate and the free bytes, before pull_ |
| MA33 | MA33 KILLED | a too-new leaf above the cap is found from its head |
| MA34 | MA34 SURVIVED; MA34b KILLED |  |
| MA35 | MA35a KILLED; MA35b KILLED; MA35c KILLED | a colon pair that is also a case pair |
| MA36 | MA36a KILLED; MA36b KILLED | (a) a literal key that appears with other bytes before its re-check is not overwritten, an |
| MA37 | MA37 KILLED | a target key under the empty folder is not stopped and is written there |
| MA38 | MA38 KILLED | a hash-named key whose bucket entry names another authentic asset oid is damaged/invalid w |
| MA41 | MA41a KILLED; MA41b KILLED | K1 equal here and K2 absent: only K2 is written, K1 is untouched |
| MA42 | MA42 KILLED | a too-new leaf at or below the cap |
| MA44 | MA44a KILLED; MA44b KILLED | an omitted asset and inlay present here but unreferenced are recorded at their local oids; |
| MA45 | MA45a KILLED; MA45b KILLED; MA45c KILLED; MA45d KILLED | a too-new commit key is newer with the discard close |
| MA46 | MA46 SURVIVED |  |
| MA47 | MA47 KILLED | a shard of an unknown unit type is `newer` |
| MA48 | MA48a KILLED; MA48b KILLED; MA48c KILLED | a bucket key beside an omitted ref that folds equal |
| MA50 | MA50 KILLED | Cancel is declined: the close discards, and the record, the stage and the store are as the |
| MA51 | MA51 KILLED | NFC and NFD of one name are one name |
| MA52 | MA52 KILLED | NFC and NFD of one name are one name |
| MA53 | MA53 KILLED | NFC and NFD of one name are one name |
| MA54 | MA54 KILLED | a folder-case pair |
| MA55 | MA55 KILLED | a bucket key beside an omitted ref that folds equal |
| MA56 | MA56 KILLED | a file and a folder of the target |
| MA57 | MA57 KILLED | a target file over a local folder |
| MA58 | MA58 KILLED | NFC and NFD of one name are one name |
| MA59 | MA59 KILLED | a file and a folder of the target under another case |
| MA60 | MA60 KILLED | an unknown req token |
| MA61 | MA61a KILLED; MA61b KILLED | K9: a crash inside the moved item's stage call leaves the item staged nowhere and not in r |
| MA62 | MA62 KILLED | (a) a hash-named key that appears with the same size is skipped; with another size it is m |
| MA63 | MA63 KILLED | an inlay that appears with the target's own bytes is skipped and not appended |
| MA64 | MA64 KILLED | both absent: both are written, though they share one oid |
| MA65 | MA65 KILLED | an omitted asset ref gets the same rule as a bucket key |
| MA67 | MA67a KILLED; MA67b KILLED | a rule-4 pair and a rule-5 folder are one stop naming all three keys |
| MA70 | MA70 KILLED | a path the host cannot hold is a stop with reason store and the discard close |
| MA71 | MA71a KILLED; MA71b KILLED | five keys, sorted, reason store, count 5, none of them probed; close discard, nothing writ |
| MA73 | MA73a KILLED; MA73b KILLED | (a) a leaf at or below the cap with a bad magic |
| MA74 | MA74a KILLED; MA74b KILLED | (b) a leaf above the cap with a bad header checksum |
| MA75 | MA75a KILLED; MA75b SURVIVED; MA75c KILLED | (c) a parent with a bad payload checksum |
| MA84 | MA84a KILLED; MA84b KILLED; MA84c KILLED; MA84d KILLED | a newer view stops newer and closes with discard |
| MA85 | MA85 KILLED | a snapId that names no root, and one that names a damaged root, stop order before the walk |
| MA87 | MA87 KILLED | a damaged local chat chunk is store-damaged with the ordinary close |
| MA88 | MA88 KILLED | a local unit of a newer format is newer with the discard close |
| MA89 | MA89a KILLED; MA89b KILLED; MA89c KILLED; MA89d KILLED | T12: a literal key whose hash cannot be read is replacing with a null preOid |
| MA90 | MA90a KILLED; MA90b KILLED | an object whose pack is gone after pull_begin stops missing: at the stage for a replacing  |
| MA91 | MA91a KILLED; MA91b KILLED | io naming the key; the pending pull is durable; the folder is untouched; no later key is w |
| MA92 | MA92 KILLED | (d) an authentic parent with an ok frame whose body does not parse |
| MA93 | MA93 KILLED | an oid whose only location is known bad is damaged with no read of it, although its bytes  |
| MA94 | MA94a KILLED; MA94b KILLED | a probe that fails io stops with that code, an ordinary close and no pull_begin |
| MA96 | MA96a KILLED; MA96b KILLED | an additive asset above the cap: a chunk is damaged |
| MA97 | MA97 KILLED | an additive asset above the cap: a chunk is damaged |
| MA98 | MA98a KILLED; MA98b KILLED; MA98c KILLED; MA98d KILLED; MA98e KILLED | an additive asset above the cap: a chunk is damaged |
| MA99 | MA99a KILLED; MA99b KILLED; MA99c KILLED; MA99d KILLED | a leaf above the cap that the fake drops at the head read, after locate answered it, is mi |
| MA102 | MA102a SURVIVED; MA102w KILLED; MA102b SURVIVED; MA102c KILLED |  |
| MA105 | MA105a KILLED; MA105b KILLED; MA105c KILLED; MA105d KILLED | a path the host cannot hold is a rule-5 entry with reason store |
| S3M15 | S3M15 KILLED | an abandonment answered inside a later asset put hands a sealed inlay back, which is seale |
| MA82 | MA82a-KEYS KILLED; MA82b-KEYS SURVIVED; MA82a-all KILLED | five keys, sorted, reason store, count 5, none of them probed; close discard, nothing writ |

Notes on the table: M12 is realized as a store write outside `assets/` and `inlays/` (S4-GRANTS asserts every op prefix; no side-store write seam exists in `PullDeps`). M31 shares MA18a's edit (the synced-id filter removed). M37 is the root `max.frameFmt` check in snapshotRoot.ts (S3 code, read by the pull through the view). M51 writes the inlay with `store.write` of the plain bytes in place of `writeAppInlay`. M59 ran twice (classification `additive` for a present differing inlay; the step-3 lock re-check writing over a differing inlay). M95 ran twice (asset absence re-check removed; inlay `has(meta)` re-check removed). MA11 ran as pull_begin after the stage (a) and after `writeAssets` (b). MA14, MA45d, MA48c, MA60 and MA88 mark only their own stop site with the no-discard side channel. MA28a moves the ask after `pull_begin`; MA28b makes Cancel close ordinarily. MA84 ran as skipped (a) and as run after the walk (b), the listing (c) and the ask (d). MA102w (extra, not a plan id): the walk's `fetch` batching removed, KILLED by pullTree "more tree objects than one request holds are read in requests of at most 512".

## Coverage limits
- Hand-chosen realizations of one-line descriptions; a different realization could behave differently. Ids with alternatives ran in several (the lettered rows above).
- TS mutants ran the pull rows (4 files, 207 tests) plus the named neighbours; the full `src/ts/drive/sync` directory and the store2 frame suites were not re-run per mutant (the d6 report ran them green). Rust ran only `s4a_vec` (the consumer mutants); the Rust production files are not changed by S4a-2 apart from a doc comment, so no Rust production mutants belong to this commit.
- A KILLED result means at least one row failed; I read the first failing row of every id (above) and they are the intended rows, but I did not read every failing row of every variant. No variant failed by a compile error (esbuild strips types; a runtime TypeError would show as a failing row, and none was the first failing row of an id).
- MA85 realization walks the first ok root of the view instead of the named one; MA3 moves only the decision read.
- Host: Linux, node v26.15.1, vitest 4.1.12; `localStorage` experimental warning is the known host caveat from the d6 report and did not affect the pull rows.

## Source or test amendment requests (none applied by me)
1. Test gap MA102: one row in syncPullRows.test.ts with at least 513 fetched leaves at or below the cap, asserting no `readObjects` request over 512 oids.
2. Test gap (low): a TS vector-consumer row that fails on an emptied family (syncVectors.test.ts), matching Rust's three `should_panic` rows.
3. Optional, no production change: MA46 and the `oneClassEach` call-site net are unreachable; keeping them is a defence-in-depth choice for the reviewer, not a test gap.
