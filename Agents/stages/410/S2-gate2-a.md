[REJECT]

# Gate 2, #410 stage S2a (format core of the sealed sync folder)

Reviewer: opus-reviewer, fresh instance, 2026-12-22. Read-only in the repository; scratch only under `%TEMP%\g2a-review` and this file.

## Summary

- One SUBSTANTIVE finding (F1, fix-in-this-PR, defect): `pack.rs` carries a raw backspace (0x08) and a NUL (0x00) byte in the `fix_salts` doc comment. Because of the NUL, ripgrep (the Grep tool every agent role uses) treats the whole file as binary and returns **no match** for any symbol in it during directory searches (executed: `MAX_ENTRIES` and `fn finish(mut self, keys` both "No matches found" over `sync_folder/`, though they are at pack.rs lines 30, 382 and 425). Two-byte fix; nothing else blocks.
- Format and security contracts hold on everything I checked against PLAN-S2 r3: byte layouts, key schedule, domain bytes, `K_obj` binding of every header field, per-object random salt (no nonce reuse across objects or chunks), last-chunk flag, in-pack form with no clear kind/size/oid (MC-14743), exact-length and id checks, complete-pair rules, producer checks comparing decoded values (Gate 1 E2). No S2b item (slots, marker, unlock, prune, commands) is in the diff; format code reaches storage only through `SyncSink`.
- Executed: 93/93 `sync_folder` cargo tests pass; 17/17 vitest pass; svelte-check 0 errors; my own 5 mutants all killed (R2, R3 are nonce-reuse mutants); a CRLF vectors run passes; a third implementation (Node/OpenSSL) written from the plan text reproduces every key, id and oid and opens every vector. The implementer's surviving mutant X-longer is equivalent (reasoned below).

## Findings

### F1 SUBSTANTIVE, fix-in-this-PR, classification: defect, plan-level: no

- Contract: repository source must be text that the project's search tooling reads (AGENTS.md routes surveys to `code-searcher`, which uses Grep/ripgrep); comments state the invariant correctly.
- Input/state: `src-tauri/src/sync_folder/pack.rs`, doc comment of `PackWriter::fix_salts`, bytes at offsets 13021 (0x08) and 13055 (0x00). Rendered text: `object n gets <BS>ase + n repeated, the index gets <NUL>xEE`. The intended text was evidently `` `base` + n `` and `` `0xEE` `` passed through an escape-interpreting channel (`\b`, `\0`).
- Expected: a Grep for any symbol defined in pack.rs finds it. Observed (executed, Grep tool, path `.../sync_folder`): `MAX_ENTRIES` -> "No matches found"; `fn finish\(mut self, keys` -> "No matches found". rustc compiles it and git still diffs it as text (the NUL is past git's 8,000-byte probe), so CI and `git diff` do not show the problem.
- Affected scope: every later stage (S2b, S3, S4a, S6) and every reviewer/searcher reading this module; an agent concluding "symbol not defined" from a silent miss is the failure class `feedback-search-all-agents-before-saying-undefined` warns about.
- Closure: pack.rs holds no byte below 0x20 other than CR, LF and tab (a byte scan as in Evidence E5 returns empty), the `fix_salts` comment reads as intended, and a Grep for `MAX_ENTRIES` under `sync_folder/` returns pack.rs. Scan the other changed files the same way (I found none besides pack.rs).

### E1 EDITORIAL: `test_mem_sink.rs` module doc overstates the fake

"a listing classifies like the real one": `MemSink::list` puts every non-marker name into `valid` and never fills the other `Listing` buckets (temps and strays included). No S2a test relies on listing classification, so nothing is wrong today; S2b prune/publish rows will (`list`, re-list, strays). Either make `list` classify or narrow the sentence before S2b uses it.

### E2 EDITORIAL: implementer evidence file and mutant labels

- The brief's implementer report `%TEMP%\sync410\impl-a.md` is the earlier BLOCKED NEEDS GRANT report; it does not contain the "93 tests, 17 vitest, 14/15 mutants" claims. I re-ran everything instead (no reliance on those claims).
- `%TEMP%\sync410\mut-results.txt` labels 15 mutants `COMPILE-ERROR` because `mut.ps1` matches `^error` and cargo prints `error: test failed`. The failing-test lists show they compiled and were killed. Real tally there: 16 mutants, 15 killed, 1 survivor (X-longer). Fix the label rule before the record is cited.

### E3 EDITORIAL: size over the plan estimate, reason not recorded

S2a is 3,726 added lines against the plan's S2a estimate 1,500-1,800: Rust production 1,167 (envelope 504, pack 450, ids 148, keys 53, mod +12), Rust tests 1,286 (incl. `test_mem_sink` 199), TS production 138, TS oracle+test 633, `syncVectors.json` 493 (data), workflow test +7, yml +2. I found no out-of-scope code; the excess is test depth, the TS oracle and the vector data, and the plan's own per-language estimate (Rust ~1,260 production for all of S2) already put most production Rust in S2a. Record the reason in the stage handoff and re-estimate S2b, since S2b carries the slot machinery and will likely overrun the same way.

## Plan conformance (S2a parts)

| Plan item | Where | Result |
|---|---|---|
| H = 68 B `RTSO|v|kind|0|chunk|plainLen|salt16|id32`, LE except nonce index | `envelope.rs` `Header::encode`, `parse_header` | matches |
| `K_obj = HKDF(K_enc, salt16, "RTS v1 obj"||H)` | `envelope.rs` `object_key` | matches; M4 killed |
| nonce = 11-byte BE index + last flag | `envelope.rs` `chunk_nonce` (same as `rtb_native.rs` `chunk_nonce`) | matches; M-ab, M-d killed |
| self-describing kind 9/10; header kind = file type else damaged | `parse_header` row `kind-file` | matches (both languages) |
| in-pack `salt16||chunks`, H rebuilt from entry, oid recomputed | `open_in_pack`; test `a_pack_object_has_no_plaintext_header` | matches; M5 killed |
| classes: kind 0 damaged, >10 newer, reserved newer, chunk 64 B..16 MiB, caps index 16 MiB / root 4 MiB / objLen 2^31 | `parse_header`, `Entry::validate`, `within_caps` | matches; table pinned in both languages |
| open order self: class, length (short), id, decrypt | `open_self` | matches |
| `K_x = HKDF(FK, folderId, "RTS v1 "||label)`; ids `0x01||kind||SHA256`, `0x02||snapId26`, `0x03||packId26`; 52-char canonical oid text | `keys.rs` `derive_key`; `ids.rs`; `objectIds.ts`, `syncKeys.ts` | matches; M49, M-j, M-x killed |
| pack `.rtp` no header; index 48 B header + 64 B entries; rules count 1..2^20, contiguous from 0, ends at packLen, len==objLen, no dup | `pack.rs` `PackIndex::encode/parse`; `envelopeOpen.ts` `parseIndex` | matches; M-i killed, R4 killed |
| refused truncate abandons temp, returns every oid | `PackWriter::rollback` | matches; M-w killed |
| pair: complete / lone rti absent / lone rtp invisible / size mismatch absent / auth or rule failure damaged | `classify_pair` | matches; M41 killed |
| producer checks, write only under `SYNC_VECTORS_WRITE=1`, decoded compare (E2) | `tests_vectors.rs`, `syncVectors.test.ts` | matches; CRLF run passes |
| `rust-check.yml` path lists | yml + `S2-VECPATH` test | matches; M35 simulated |
| no `std::fs` in format code; no S2b items | `envelope/ids/keys/pack.rs` | none found (PowerShell Select-String, since Grep cannot read pack.rs) |

Note: the partial `ts` vector section (keys, oids, ids) lands in S2a although the plan lists "`ts` vectors" under S2b. It is the keys-and-ids half S2a needs for "both languages agree on keys, oids, ids"; S2b extends it with slots. Not a finding.

## Surviving mutant X-longer: equivalent

Mutant: `open_self` skips `if bytes.len() as u64 > total { damaged("length") }`. Every path then reaches `open_chunks`, which first checks `body.len() != body_len(plain_len, chunk_size)` and answers `damaged("length")`, the same class and row. The only observable difference is a file that is both too long and under the wrong name: `damaged("id")` instead of `damaged("length")`, same class, both refusals. So it is equivalent for every accept/refuse outcome and every class; only the row name differs in that double-fault case. Accepted as equivalent (a redundant guard that keeps the plan's check order explicit).

## Non-blocking improvements (advisory)

- `Sealer.key` and the opener's `LessSafeKey` are plain ring keys and are not wiped on drop; `rtb_native.rs` `SealKey` (boxed `MaybeUninit` plus zeroize) does this for the backup stream. The module comment disclaims it ("ring's own copy is not claimed"), and PLAN-S2 asks the wipe pattern only of the S2b key holder, so this is no finding. Benefit of reusing `SealKey`: a per-object key schedule does not outlive the session in freed heap. Cost: ~30 lines and an `unsafe` block already reviewed once.
- `Verified` derives `Debug` (prints plaintext) only so tests can `unwrap_err`; `#[cfg_attr(test, derive(Debug))]` keeps production free of it.
- R3 (salt left out of `K_obj`) is caught only by the vector producer check and the header-byte tamper loop. A direct guard would name the property: seal the same plaintext and spec with two fixed salts, then assert that the bodies after the 16-byte salt differ. Benefit: the cross-object nonce-uniqueness rule gets its own row and survives a future vector regeneration under `SYNC_VECTORS_WRITE=1`. Cost: about 10 lines.
- `COUNT_CAP` (2^20) is unreachable in practice: a 16 MiB index plaintext holds at most 262,143 entries, so a count above that reads `index-size` damaged before the count could matter. Harmless; the DESIGN amendment could say so.

## Evidence

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/sync-design`, branch `claude/s2sync`, HEAD 4dffea01c plus the uncommitted S2a diff (16 files). E0: `git diff HEAD --binary` equals `%TEMP%\sync410\s2a.diff` modulo CR (executed, `True`). Worktree `git status --short` unchanged after all runs. Windows 11, rustc via `cargo --locked`, node with the worktree's junctioned `node_modules`.

- E1 cargo (executed): `CARGO_TARGET_DIR=%TEMP%\g2a-review\target cargo test --lib --locked sync_folder` in `src-tauri` -> `test result: ok. 93 passed; 0 failed; ... 1481 filtered out`, exit 0; 47 of them in `tests_envelope/tests_pack/tests_vectors`. One warning, pre-existing (`saf_tree/key.rs` unused `Digest, Sha256`).
- E2 vitest (executed): `node node_modules/vitest/vitest.mjs run src/ts/drive/sync/tests/syncVectors.test.ts util/buildPipelineWorkflows.test.ts` -> `Test Files 2 passed (2)`, `Tests 17 passed (17)`.
- E3 svelte-check: (executed) `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` with an 8 GB heap in the worktree (the `pnpm check` script body) -> `COMPLETED 12226 FILES 0 ERRORS 9 WARNINGS`, exit 0; no warning names a changed file.
- E4 reviewer mutants and CRLF (executed in a full scratch copy `%TEMP%\g2a-review\mut` of `src-tauri` and `src`, own target dir, `SYNC_VECTORS_WRITE` unset; script `%TEMP%\g2a-review\mut.ps1`, log `%TEMP%\g2a-review\mut-results.txt`):
  - BASELINE (scratch, no change): 93 passed.
  - CRLF-VECTORS (the scratch `syncVectors.json` rewritten with CRLF, no source change): 93 passed, so the Rust producer and consumer read decoded values (Gate 1 E2 holds). TS side: `JSON.parse` of the CRLF and LF text gives deep-equal values (executed, `%TEMP%\g2a-review\crlf.cjs`: `deepEqual true`).
  - R1 `open_self` skips the id32 check: KILLED (3 tests: `s2_ids_a_root_under_another_snap_id_fails`, `s2_ids_an_index_under_another_pack_name_fails`, `an_index_opens_only_under_its_own_keys`).
  - R2 `Sealer` never advances the chunk index (nonce reuse inside an object): KILLED (7 tests incl. round trips and the producer check).
  - R3 `K_obj` derived without the salt in HKDF salt or info (the same key for two objects with equal header fields, so nonce reuse across objects): KILLED by `s2_tamper_every_header_byte_of_a_root_is_refused` and the Rust producer check. Only these two catch it; `a_random_salt_differs_between_seals` would not, because it compares outputs that include the salt itself.
  - R4 index parse accepts a duplicate oid: KILLED (`a_duplicate_oid_in_an_index_is_damaged`).
  - R5 `open_index` ignores the inner packId: KILLED (`an_index_whose_inner_pack_id_is_another_pack_is_damaged_even_under_the_right_id`).
  - The background job reported exit 101: that is the last mutant's failing `cargo test` code passed through as the script's exit code. The log ends with `done`.
- E4b independent third implementation (executed, `%TEMP%\g2a-review\openssl-oracle.cjs`, Node `crypto`/OpenSSL, written from PLAN-S2 text, not from either implementation): it re-derives K_id/K_enc/K_commit for both the `rust` and `ts` sections, root and index id32 and the four `ts` oids, and opens all 8 Rust envelopes, the index and all 4 pack objects (oids re-checked): `opened 12 all match true`. So Rust and TS do not share a wrong byte relative to the plan.- E5 control-byte scan (executed, all changed/new files): only `pack.rs` has bytes below 0x20 other than CR/LF/tab: offsets 13021=0x08, 13055=0x00. All Rust and TS files CRLF in the working tree (CR count = LF count); `syncVectors.json` LF (git warns it becomes CRLF on checkout with `core.autocrlf=true`, which the CRLF run covers).
- E6 Grep tool (executed): `MAX_ENTRIES` and `fn finish\(mut self, keys` under `src-tauri/src/sync_folder` -> "No matches found" (both present in pack.rs).
- E7 M35 (simulated, not a vitest run): the S2-VECPATH assertion logic applied with the worktree's `yaml` to the real yml and to a copy with the first vectors path line removed: real `push=true pull_request=true`; mutant `push=false` -> the test's per-trigger `toContain` fails. Script `%TEMP%\g2a-review\m35.cjs`.
- Implementer's mutant record (`%TEMP%\sync410\mut-results.txt`, read, not re-run except where my mutants overlap): M4, M5, M41, M49, M-d, M-i, M-w, M-j, M-k, M-x, M-ab and X-kindfile, X-mismatch, X-nodup, X-rollback killed; X-longer survived (equivalent, above).

## Open items

- None for the maintainer. Closure of F1 needs a targeted re-check only (byte scan, Grep, `cargo test --lib --locked sync_folder`); no full Gate 2 restart.

## Artifacts (all outside the repository)

`%TEMP%\g2a-review\` : `cargo.log`, `check.log`, `crlf.cjs`, `openssl-oracle.cjs`, `mut.ps1`, `mut-run.log`, `mut-results.txt`, `mut\` (scratch copy), `mut-base\`, `mut-target\`, `target\`, `rust-check-m35.yml`, `m35.cjs`; this file.
