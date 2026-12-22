[REJECT]

# Gate 2 (sync3-gate2-a): S3a commit of #410 stage S3 (#2582)

Reviewer: opus-reviewer, fresh, independent. Read-only in the repository; scratch only under `%TEMP%\sync3-g2a`.
Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, HEAD `f84ca23ed`, plus 30 uncommitted entries (`git diff HEAD --stat`: 30 files, +4163/-15). Before and after this review: the same 30 entries and the same stat. No other dirty or untracked files in the worktree.

## Summary

The implementation matches PLAN-S3 r3 section S3a. The S3a contracts hold in source and in execution:
- Pack and index bytes are unchanged. The S2 Rust producer still regenerates its committed section through the new `add_object` wrapper, and streamed objects equal whole-buffer objects.
- `exportClosure`'s `trust` hook is opt-in. `.rtb` export (`rtbExport.ts`) does not pass it, and 132 rtb/store2 export and restore test files pass.
- The MC-14970 mapping is correct (`root` and `conflict` give `store-damaged`, `unreadable` gives `io`).
- No `any`. `unknown` appears only at JSON boundaries and is then narrowed.
- No format code touches `std::fs`.
- `pnpm check` reports 0 errors.

Every one of the 33 mutants I ran myself was killed (23 TS, 10 Rust).

There is one SUBSTANTIVE finding, a test and evidence defect rather than a code defect: the S3-DELTA fixture never crosses a chunk seal. Its name says it does, the DESIGN row requires it, and the coder report uses it to "refute" a DESIGN premise. I confirmed this by running a diagnostic. The fix is small and belongs in this PR.

Changed contracts reviewed:
- Persisted folder format: oid kinds 1 to 7 (A5); portable parent frames (D1: Ref elements 1 and 2 replaced, 3 and above kept); 256/64 bucket bodies; state digest (domain 0x04, side order, sentinel); root body and classification (D2.2, D2.3); omittedList.
- Device table format: RTST v1.
- Pack byte identity of the streamed PackWriter and writer policy (D2.1).
- The `.rtb` export walk: MC-175/MC-223 compatibility, hook absent.
- MC-14970 mapping.

## Findings

### F1. SUBSTANTIVE: S3-DELTA does not cross a chunk seal, and its conclusion against the DESIGN premise is unsupported

- Classification: verification-gap. Follow-up: fix-in-this-PR. Plan-level: no (PLAN-S3 "Required tests", row S3-DELTA; DESIGN.md:591 "real encoder across a seal boundary").
- Governing contract: DESIGN 1 premise "appending a message rewrites the tail chunk, plus the previous tail when a chunk seals" (DESIGN.md:206); acceptance A-a2; required row S3-DELTA.
- Input / reachable state: `syncDet.test.ts` describe "S3-DELTA: one appended message across a chunk seal" grows a chat from 6 to 7 messages of about 20 KB each and asserts that exactly one chatChunk, the shard and the manifest are new (`eligible - hits === 1`).
- Observed (executed diagnostic, real `splitChat` on the same fixture, scratch `zzDiagSeal.test.ts`):
  - `5: chunks=4 sizes=2,1,1,1 st=0,0,0,1`
  - `6: chunks=5 sizes=2,1,1,1,1 st=0,0,0,0,1`
  - `7: chunks=5 sizes=2,1,1,1,2 st=0,0,0,0,1`

  Going from 6 to 7 messages adds the 7th message to the existing last chunk: chunk count 5 to 5, and the last chunk grows from 1 message to 2. No seal is crossed. Going from 5 to 6 does cross a seal. There the previous tail chunk loses its `st` (tail state: `lastDate` from `codecFixtures.ts`, written only in the last chunk, `chat.ts` `splitChat`), so it is rewritten under a new key. That is exactly the DESIGN premise.
- Consequence:
  - The row's required scenario, a seal boundary, is untested.
  - The test name claims something the test does not exercise.
  - Coder c2's deviation 6 ("contrary to the premise text 'plus the previous tail'") is a false refutation, and it would go into the S3 handoff or DESIGN if carried forward.
  - The production code is very likely right (the portable build is content-driven). What is wrong is the evidence.
- Closure condition:
  - S3-DELTA uses a fixture that does cross a seal, for example 5 to 6 messages, and the test itself asserts that the chunk count went up.
  - It asserts the expected changed set for a seal crossing: previous tail chunk plus new chunk plus shard plus manifest; `eligible - hits === 2`; everything else keeps its oid.
  - Optionally, it keeps the 6 to 7 case as the no-seal append under an accurate name.
  - Deviation 6 is withdrawn from the coder notes and handoff.

### F2. EDITORIAL: the hand-back record for the c3 part is stale

`%TEMP%\sync3-c3\result.md` says `STATUS: BLOCKED NEEDS GRANT` and claims no repository file changed. Yet the files it lists (buckets, inlayPlain, syncSides, stateDigest, snapshotRoot, tips, localState, their tests, the vectors and `tests_vectors.rs`) are all in the diff. No completion hand-back or checklist exists for that part (MC-329).

My mutants TM9 to TM16, TM18, TM19, TM25 and TM26 below supply the red evidence for M10, M81, M98, M-s3v1 and M-s3v2 and for the bucket, root and table rules. The session record should cite them, or a c3 completion report, and should not present the stale file as the hand-back.

### F3. EDITORIAL: a claim in a coder report was not backed by its own log

`%TEMP%\sync3-c2\result.md` lists M-s3rt as killed, but `sync3-c2\mutants.txt` says "M-s3rt root maps to io: PATTERN NOT FOUND", so that mutant never ran there. My TM1 now runs it and kills it (3 tests). The record should cite TM1.

### F4. EDITORIAL: `tests_vectors.rs` lost its trailing newline

`src-tauri/src/sync_folder/tests_vectors.rs` now ends in `}` with no final CRLF (last byte 125). At HEAD the file ended with a newline. Restore the final CRLF to match the file's style.

### F5. EDITORIAL: `PackWriter::len` doc

"The bytes written so far" now means the bytes of completed objects. While an object is open, the temp holds more bytes than `len()` reports. Suggested wording: "The bytes of the objects sealed so far".

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- `classifyRoot` treats a root whose `side` or `sideV` names a side id this build does not know as `ok` (`snapshotRoot.ts` checks only versions above `SIDE_VERSION`). A later build that adds an eighth synced side would have that side ignored here on pull or carry. The S4 plan or the S7 format freeze should decide whether an unknown synced side id is `newer`. DESIGN 0.3 covers only a known id that is missing.
- The hash-named rule (`assetOidFromName`, and the S3b seal-time check S3-HASH) assumes every `assets/<64 hex>.<ext>` key names the SHA-256 of its bytes. Fork callers that pass a custom id use the `sk-` and `tp-` prefixes (`libraryImport.ts`, `themePack/install.ts`), so they never match. S3b should confirm that upstream-imported names follow the same rule. Otherwise such an asset would be permanently omitted as corrupted (local copy kept).
- `stateDigest` sorts side ids by UTF-8 bytes, but every synced id is ASCII. A mutant that sorts by UTF-16 units therefore survives the state-digest tests (the bucket tests do cover UTF-16 versus UTF-8). This is harmless while ids stay ASCII.

## Rebuttals from the previous round

None. This is the first Gate 2 round for S3a.

## Gate 2 obligations checked

- **PLAN Open item 4, the D1 grep.** The portable path calls `parseStore2Key` on no Ref tail. `portable.ts` imports only `encodeUnit`, `readUnit`, `refOfFrame`, `refsOfWith` and `withReplacedRefs`. `encodeUnit` is `encodeFrame(encodeCanonicalJson(body))` (`schema.ts:953-955`). `withReplacedRefs` swaps tuples without parsing keys (`recoveryPick.ts:566-585`). Store2 readers check tails with `isStore2Key` (`schema.ts:192`, `keyRules.ts:47-49`), which accepts 52-character base32hex. I grepped `parseStore2Key` across `src/ts/storage/store2` (non-test): it appears only in codec, commit, tree, recoveryPick, bootText and commitMeter key handling on store2 keys, and none of those is on the portable path.
- **Hook absent, behaviour unchanged.** In `exportClosure.ts` the new loop is the old `filter` plus a `view` object. With `options.trust === undefined` every leaf is pushed. `rtbExport.ts:327` passes no `trust`. Row ALL is green (see Evidence).
- **Trust never hides a list.** Trust is skipped when `uses.has(tail)`, and `listUsesOf` registers every al/il/configAl Ref of the parent before its fresh children are evaluated, so the referenced set is unchanged. Killed by TM2.

## Evidence

All commands were executed by me on the snapshot above. Node used the worktree junction to `C:\Projects\RisuAI\node_modules` (vitest 4.1.12). Cargo used `--locked`.

| Check | Command | Result |
|---|---|---|
| Rust sync_folder | `cargo test --lib --locked sync_folder` (src-tauri, worktree) | exit 0, 145 passed, 0 failed (`cargo1.txt`) |
| TS sync | `node node_modules/vitest/vitest.mjs run src/ts/drive/sync` | exit 0, 12 files, 173 tests passed (`vitest-sync.txt`) |
| Row ALL (rtb/store2) | vitest over `src/ts/storage/tests/store2/rtb*`, `conversationRtb`, `rtbRestoreBuild*`, `rtbReferencedSet`, `rtbExportClosure`, `themePackRtb`, `workspaceConfigTravel`, `src/ts/drive/tests/rtb`, `rtbRestore*`, `rtbBootRestore*` | exit 0, 132 files, 2584 passed, 1 skipped (`vitest-rtb.txt`) |
| Types | `svelte-check --tsconfig ./tsconfig.json` (8 GB heap) | 12270 files, 0 errors, 9 warnings in 6 files (`check.txt`) |
| Vectors | `git diff HEAD -- syncVectors.json` | one hunk (`@@ -489,6 +489,509 @@`), additions only, inside `ts.s3`. The `rust` section and S2 `ts` content are unchanged. The TS producer test (regenerate equals committed) and the Rust `s2_vec_rust_producer_regenerates_the_committed_section` both pass, so pack and index bytes via the new `add_object` wrapper are identical to the S2 vectors |

### Mutants (my own; scratch copies; each restored, and hashes rechecked against the worktree afterwards)

TS: scratch copy `%TEMP%\sync3-g2a\mut`, `vitest run src/ts/drive/sync` per mutant. All killed.

| id | mutation | killed by (failing tests) |
|---|---|---|
| TM1 M-s3rt | `root` -> `io` | 3: damaged manifest, never-committed store, mapping |
| TM2 | trust asked for list leaves | 2: trust-hook, table/eligible |
| TM3 M9 | trust without Ref check | 3: S3-TABLE length, checksum, all edited |
| TM4 M8 | manifest keeps seq/createdAt | 4: manifest-drops, S3-DET x3 |
| TM5 | `withoutOmitted` bypassed | 5: S3-UNIT |
| TM7 M-s3x | `max` skips hits | 4: S3-MAXV x2, root MAXV x2 |
| TM8 M48 | signal from misses | 3: truth table, S3-DELTA, RESTORESIG edit |
| TM9 M-s3v1 | verifyFailed subtracted after tips | 2: tips (b) |
| TM10 M-s3v2 | 2(a) counts own failed roots | 1: tips (a) |
| TM11 | side order unsorted | 5: stateDigest, localState, vectors |
| TM12 M98 | unreadable side not added back | 2: S3-OMITLOOP C1 |
| TM13 M81 | permanent asset not added back | 2: OMITLOOP, S3-LOCAL |
| TM14 | sideV newer ignored | 1: classification newer |
| TM15 M10 | ui-prefs synced | 3: S3-LOCAL |
| TM16 | inlay mask 127 | 13 |
| TM18 | root name mismatch accepted | 1 |
| TM19 | side read error rethrown | 1 |
| TM21 | trusted child still read | 4 |
| TM22 | omitted tails kept in table | 2 |
| TM23 | sources include unreached leaves | 1: conversation omission |
| TM24 | parent Ref crc wrong | 1 |
| TM25 | duplicate bucket key allowed | 1 |
| TM26 | unsorted table accepted | 1 |

Rust: scratch copy `%TEMP%\sync3-g2a\rs` (src-tauri plus a copied debug target), `cargo test --lib --locked sync_folder` per mutant. All killed.

| id | mutation | killed by |
|---|---|---|
| RM1 | `abort_object` skips truncate | 3 (incl. `a_failed_append_is_cut_back...`, `s3_stream_a_failed_part...`) |
| RM2 | failed part leaves object open | 2 |
| RM3 | `finish` ignores an open object | `s3_stream_an_open_object_abandons_the_pack_at_finish` |
| RM4 M-s3w | open pack accepts past target | 2 policy tests |
| RM5 | tree packs first | class-order test |
| RM6 | entry cap ignored | entry-cap test |
| RM7 | begin over an open object | `s3_stream_a_failed_part...` (Sequence) |
| RM8 M-s3f | write_part drops a byte | `s3_stream_a_streamed_object_equals_the_whole_buffer_object` |
| RM9 | cap off by one | cap test |
| RM10 | side shares the asset class | 2 |

Red-before-green: S3a is new code with no pre-fix base, so every S3a row is a guard. The red evidence is the mutant table above (DESIGNED pairings now DEMONSTRATED for M8, M9, M10, M48, M81, M98, M-s3f, M-s3rt, M-s3v1, M-s3v2, M-s3w and M-s3x). S3-FKWIPE (the one reproducer) is S3b and is not in this diff.

### Source checks (reasoning, against source)

- **Streaming.** `Sealer::write` buffers across arbitrary part sizes and seals a full chunk only when more bytes arrive (`envelope.rs` `Sealer::write`, `seal_held`). `finish` rejects a short object or an oid mismatch with `Mismatch`, which `end_object` rolls back to `self.len`. `self.len` advances only at `end_object`, so a truncate always cuts back to the object start.
- **Table codec.** Bounds arithmetic is checked: min entry 43 bytes; `at + tailLen + 41 <= len`.
- **Portable Refs.** `portableRefOf` reads the trailing payload CRC, which is the same convention as `refOfFrame` (`frame.ts:97-102`).
- **Leaf fmt and codec offsets.** Bytes 4 and 6 (`frame.ts` layout).
- **Policy.** It matches D2.1 (DESIGN.md:244): classes, targets, an over-target object alone, cap, and the order leaf, side, asset, tree.

## Open items

- F1 closure (fixture and assertion change in `syncDet.test.ts`, and withdrawal of deviation 6). Re-review can be a targeted re-check of S3-DELTA. Other evidence above stays valid unless production code changes.

## Artifacts (all outside the repository)

- `%TEMP%\sync3-g2a\result.md` (this file)
- `cargo1.txt`, `vitest-sync.txt`, `vitest-rtb.txt`, `check.txt`, `base-scratch.txt`
- `mutants.ps1`, `mutants-ts.txt`, `mutants-rs.ps1`, `mutants-rs.txt`, `diag-seal.txt`, `diag-seal2.txt`, `tv-head.rs`
- `mut\` (TS scratch copy with a node_modules junction to the main checkout, plus the diagnostic `mut\src\ts\drive\sync\tests\zzDiagSeal.test.ts`)
- `rs\` (src-tauri scratch copy, debug target copy and a `src` junction to `mut\src`)

Remove the scratch copies through a junction-safe delete: remove the junctions first and never delete recursively through `node_modules` or `rs\src`.
