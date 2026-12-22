STATUS: PLAN READY

# #2591 (#1920 S3) + #2592 (S4) plan r4: SAF folder writes and undo, closeout (designer, [workflow-dispatch:saf3-des-4])

Base: worktree `saf3`, branch `claude/saf3`, 7b9454ab6. Written by reference: PLAN = `Agents/stages/1920/PLAN.md` (r4 over r3), SZ = `SIZING.md`, S1B = `S1B_PLAN.md`, S2P = `S2_PLAN.md`, HO = `STAGE_HANDOFF.md`, MC = `Agents/mc/saf3.md`, G1 = `S3_GATE1_r1.md`, ADV = `S3_ADVISOR.md`, G1R2 = `S3_GATE1_r2.md`. Line numbers are from 7b9454ab6. This file is complete on its own. r4 changes only what G1R2 asked; every settled part of r3 stays as written.

## r4 changes (G1R2 finding -> change)

| Finding | Change |
|---|---|
| G2-F1 | Closure (b) taken; checked sound against source (premises S3P28-S3P31). On Android the page sends the `folder_write` body as one standard base64 string in a JSON object `{ bodyBase64 }`, built with the existing `bytesToBase64` (the encoder of every Android journal chunk). `prepare_write` decodes it with the existing `chunked_io::decode_chunk` before the size check and the fingerprint. Fingerprint, token and `WRITE_RECORD` semantics are therefore unchanged: a base64, raw or array body of the same bytes is one call. Desktop keeps the raw body. New S3-I13, T-S3-R13, T-S3-P14 (RR), M123-M125; `FolderWriteFake` decodes the new form as `prepare_write` does. Closure (a)'s device leg added as confirmation: D-18 legs (e) and (f), a 5 MiB binary move + Undo and a delete + Undo, with sha256, recorded time and a stop rule. |
| G2-F2 | The outstanding counter is an injectable `Outstanding` instance, and the static `OUTSTANDING` is only the production instance. `Link` owns one: `Link::new` takes the production instance, so no S1b call site or test changes, and `Link::with_outstanding` serves tests. The write commands pass a `Held` into `settle_write_with`. T-S3-R10/R12 assert exact values on their own instances, M121 is killed deterministically, and M126 is added. |
| E1 | S3P21 is stated as unobserved and inferred (Risks, premise, PR text). D-19 (d) now says it demonstrates guard (a) only. |
| E2 | Acceptance 15 and the D-19 (d) pass text reworded: the entry stays pending and unlisted, and resolves at the next write in that root or the next launch once nothing is outstanding. |
| E3 | S3-I9 now reads "no cap removes one". |
| E4 | The caller builds the mutating-call hold before `spawn_blocking` and passes it by value. `bounded_with` receives a `Held`, never the counter, so the hold cannot be taken inside the closure (enforced by signature). M121 wording extended. |
| G1R2 non-blocking | `writesOutstanding` is a required `FolderBackend` member (taken: type-level only). Resolve-only-where-pending and retry-at-panel-open are not taken (Open items 5). |

## r3 changes (finding -> change)

| Finding | Change |
|---|---|
| F1, A1 | `issued` flag and its prose removed. One outcome table (S3a.3) per op x step x verb answer -> wire answer -> journal effect. Rule W restated (S3-I1): a definite code only where the pre state is proven (no file verb called, a verb's non-`Unknown` error per MC-14130, or a confirmed rollback); directory creates are outside it. T-S3-R2/R4/R5/R6/R9 rewritten from the table; M97 re-scoped; premise on `open_write` corrected. |
| A3 | Commit phase made code-free by type (`Written` has no error; `Proven` codes only from a verb wrapper); write results never reach `tree_err_code`, whose comment is corrected. Debug assertion dropped. Panic row T-S3-R11 + M117. |
| A4, E3 | `settle`/`settle_write` stay as they are and wrap new `settle_with`/`settle_write_with` taking `Result<_, WriteFail>`; no desktop call site or test edited (CG byte-identical). |
| F2, A2 | No-copy replace retargeted to journal `off`; over-5-MiB "No undo" is delete/move only; 1 MiB preview refusal kept and guarded (T-S3-P8 (d), M116). Requirements 2, S3a.3, acceptance 12, D-16, D-21, S3P19, Risks and S4 docs corrected. |
| F3, MC-15034 | Tier covers eligible `saf:` writes; in-place disclosure added to the tier offer note on phone-folder cards; card-shown writes keep the line. T-S3-P11 (tier on `saf:`), T-S3-P7 render leg, M118; Risks line fixed; new en.ts key. |
| F4 | After the `wt` open (or create) returned Ok, every later failure, `gone()` or recheck failure answers `Written{verified:false}` (table rows R4, C6). T-S3-R9 asserts it exactly; D-20 and acceptance 7 pass criteria exact. |
| F5 | Closure (a): native outstanding-write count (write bodies + mutating Kotlin calls still on the worker); `resolveHeld` skips while non-zero or when the query fails. RR T-S3-P13, Rust T-S3-R10/R12, M119-M121, D-19 (d). |
| MC-15035, A5 | Caps computed over non-pending entries only; T-S3-P9 legs updated, new leg "pending bytes over the cap + one fresh unverified done entry"; existing E1 row amended. |
| MC-15036, A6 | S3P16 traced on the Android chunked route; residual recorded in Risks. |
| A7 | Single FIFO Kotlin worker recorded as S3-I11 (Kotlin comment, handoff note); late-truncate row T-S3-R10. |
| A8 | T-S3-P10 legs for an unverified undo restore; D-19 (c) kill during an Undo restore. |
| MC-15037, A9 | Tab S9 smoke TS-1..TS-3 with pass/stop rules. |
| A10 | D-23 createDir probe before D-15; directory rows in the table; #410 note in the handoff. |
| E1 | S3-I3 reworded; `flushed` = sync returned Ok. |
| E2 | Undo panel disabled form required wherever `root-revoked` is known; on-tap refusal only as fallback. |
| E4 | Disclosed in Risks and PR text. |
| E5 | Case-only text attached at the gate's `not-exact` destination path, `saf:` only (T-S3-P12). |
| G1 non-blocking | createDir stray -> definite `not-exact` (adopted); D-21 names delete. |

## Summary

- S3 turns on `folder_write`/`folder_edit`/`folder_move`/`folder_delete` for `saf:` canons under the existing page journal (`folderUndo.ts` `writeHeld`, `:526-612`): pre-image and pending entry durable before the native call, `done` on success, removed on a definite code, kept pending on `outcome-unknown`. S3 adds the Android native write path.
- Rule W (S3-I1): a definite code leaves Rust only when the target is proven at its pre state. Enforced by phases and types, not a flag: the pre phase may answer any code; the commit phase (from the first file-mutating verb) answers success, `verified:false`, `outcome-unknown` or a `Proven` code that only the verb wrapper can build from a non-`Unknown` S1b error (MC-14130).
- A verify failure after the open settles `done` with `verified:false` (Undo at once, MC-13151).
- F5 closure: a page reload in the same process no longer resolves an entry while a native write or a timed-out mutating Kotlin call is outstanding. r4: the count is an injected instance (G2-F2).
- On Android the `folder_write` body crosses the bridge as base64, never as a JSON number array (r4, G2-F1), so a 5 MiB Undo restore costs a ~7 MB string instead of an ~18 MB JSON array.
- Caps never evict and never count pending entries (MC-15032, MC-15035). The tier covers phone writes with the warning moved to its offer (MC-15034). No persisted format changes. S4 closeout and a Tab S9 smoke ride in the same PR (MC-15033, MC-15037).

## Requirements and scope

In (SZ §8 S3 and S4; PLAN r3 S3 row as amended by r4 N2; HO S1b/S2 "Next stage"; MC-15030..15037):
1. Android branches of `folder_write`, `folder_move`, `folder_delete`, `folder_remove_temp` over S1b's `TreeIo` write half, through `WRITE_RECORD` (S3-I4).
2. Overwrite per MC-13151/MC-15030: pre-image (journal `keep` refuses on copy failure, MC-8008(3)); journal `off` proceeds with "No undo" (MC-15030). This is the only reachable no-copy replace: the gate refuses an existing file or new body over 1 MiB (`folderGate.ts:74,223-225,253-255`) and sets `no-copy` only for delete/move (`:262-280,294`). Then a fresh hash, `wt`, write, sync, verify, and Undo on mismatch.
3. Create with missing parents: `create_dir_exact` (MC-14131) then `create_exact`.
4. Move per PLAN r4 N2; delete via `delete_file(expect_len)`.
5. Undo for all four ops on `saf:`; refused with the access-removed text while access is removed (MC-13158(3), MC-15031); undo after a kill (boot resolution).
6. Caps: `selectCaps` never evicts and never counts `pending` entries, every platform (MC-15032, MC-15035); trim unchanged.
7. In-place disclosure: card line on `saf:` create/replace (MC-13151, MC-15030); tier offer note on phone-folder cards (MC-15034).
8. `advertisedFor.ts` offers write tools for `saf:` (HO S2).
9. Reload safety (F5): boot/lazy resolution waits for outstanding native writes.
10. S4 closeout (MC-15033): D-13, D-22, docs, LO-1 issue. Tab S9 smoke (MC-15037).
11. Android `folder_write` body transport (G2-F1): base64 in a JSON object, never a `Uint8Array` argument, so an Undo restore of up to 5 MiB stays inside the envelope that Android journal chunks already use (8 MiB per base64 chunk). This is a technical prerequisite of requirement 5 (MC-091), not a product choice.

Out: #410 sink; D1 grants on Android (MC-12800); other providers (MC-13152, LO-1); directory delete (I-7); lifting the 1 MiB preview refusal (ADV "DO NOT"); any persisted format change (binding store, binding record, journal index v1); recovery of corrupted fork-local state; folder watching. The `deps.desktop` seam stays untouched (rename it to `deps.platform` only if the coder edits `folderJournalAtBoot`'s signature). Base64 for the other folder commands is out of scope: they carry no body.

## Approach and stages

One PR, three tracks in order: S3a (Rust + Kotlin), S3b (page, copy), S4 (device rows, docs). The same writer does S3a and S3b, sequentially. A doc writer does the S4 docs on exact named files after the device rows.

### S3a.1 Wire, record, body transport, outstanding count (`write_record.rs`, `commands.rs`, `outstanding.rs`)

- `enum WriteFail { Code(Code), Unknown }`. New `WriteRecord::settle_with(token, fp, body: impl FnOnce() -> Result<WriteReply, WriteFail>)` holds today's body of `settle` (`write_record.rs:116-146`); `Unknown` is stored as `OUTCOME_UNKNOWN`. `settle` keeps its signature and calls `settle_with(.., || body().map_err(WriteFail::Code))`. `settle_write` likewise wraps `settle_write_with` (`commands.rs:714-727`), whose signature is in the outstanding bullet below. No desktop call site or test changes (A4/E3; CG).
- `WriteReply` gains `Written { flushed: bool, verified: bool }` (Serialize-only, untagged; `write_record.rs:28-33`).
- Android branches in the four write commands (`#[cfg(target_os = "android")]`, as S2 did for reads). `prepare_write`/`prepare_args` get `true` for the platform on Android only (web/Node keep `folder-unsupported`). `android_root_of` refuses handles (MC-13156). Each branch is `saf_tree::write_reply(record, call, hold, make_tree, op)`, which calls `settle_write_with` with a synchronous body. Never route a write through `saf::blocking`/`saf::read`: their join error answers `Code::Io` (`plugin.rs:537-549`) (A3, M117).
- **Body transport (r4, G2-F1).** `prepare_write` decodes the body through a new `decode_write_body(body)` in place of `decode_body` (`commands.rs:687`):
  - `InvokeBody::Json(Value::Object(map))` with exactly one key `bodyBase64` whose value is a string -> `chunked_io::decode_chunk` (standard padded base64, 8 MiB cap checked on the encoded length before decoding, `chunked_io.rs:49-60`);
  - any other object (extra key, missing key, non-string value) -> refused;
  - everything else -> today's `decode_body` (raw bytes or a byte-value array, `durable_write.rs:473-486`).

  Every refusal maps to `invalid`, as today. The size check (`args.size == bytes.len()`) and `fingerprint("folder_write", &args, &bytes)` then run on the decoded bytes, unchanged (`commands.rs:688-695`). A base64 body and a raw or array body of the same bytes are therefore the same call: same token, same fingerprint, the same `WRITE_RECORD` replay answer.

  The decode is platform-independent, which allows the host test; desktop accepting the extra form is additive, since the desktop page never sends it. A body over `WRITE_MAX` (5 MiB, `write.rs:33`) but under the 8 MiB chunk cap still answers `too-large` from the write body as today. Above 8 MiB it answers `invalid`; the page never sends that (the gate caps bodies at 1 MiB and copies at 5 MiB).
- **Outstanding count (F5; r4 injectable, G2-F2).** New `folder_fs/outstanding.rs`:
  - `pub(crate) struct Outstanding { count: AtomicUsize }` with `fn new() -> Arc<Outstanding>`, `fn enter(self: &Arc<Self>) -> Held` and `fn count(&self) -> usize`;
  - `pub(crate) struct Held(Arc<Outstanding>)` decrements on `Drop`, panics included (unwind, `Cargo.toml:92-93`);
  - `pub(crate) static OUTSTANDING: LazyLock<Arc<Outstanding>>` is the production instance only (pattern of `WRITE_RECORD`, `write_record.rs:56-57`);
  - `fn outstanding_reply(o: &Outstanding) -> Value` answers `{ "outstanding": n }`.

  Where the instance comes from:
  - (a) Command hold. Each of the four write commands takes `let hold = OUTSTANDING.enter();` as its first statement, before any await, on every platform. `settle_write_with(record, call, hold: Held, body: FnOnce(A, Vec<u8>) -> Result<WriteReply, WriteFail>)` moves `hold` into the `spawn_blocking` closure, where it drops when the body ends. `settle_write(record, call, body)` (kept for existing tests) passes `OUTSTANDING.enter()`. No test asserts exact values on the static.
  - (b) Mutating-call hold. `Link` (`plugin.rs:107-124`) gains `outstanding: Arc<Outstanding>`. `Link::new(transport, wait)` keeps its signature and uses `OUTSTANDING.clone()`, so the production sites (`plugin.rs:474,608`), `selftest.rs:126`, `fake_provider.rs:491` and every S1b test keep compiling unchanged. `Link::with_outstanding(transport, wait, outstanding)` is for tests.

    A new `Link::call_mut` builds `let hold = self.outstanding.enter();` before calling `bounded_with(&self.transport, verb, args, self.wait, decode, Some(hold))`. `bounded_with` moves the hold into the worker closure and drops it after `transport.call`, `decode` and `sender.send` (E4). `bounded` keeps its signature as `bounded_with(.., None)`, so the `tests_plugin.rs` rows stay unchanged.

    The six mutating verbs of `AndroidTreeIo` (`openWrite`, `createFile`, `createDir`, `rename`, `move`, `deleteFile`) call `call_mut`; every read verb keeps `call`. Because `bounded_with` takes a `Held` by value and never the counter, the hold cannot be taken inside the closure (E4, by signature).

  New command `folder_writes_outstanding` -> `outstanding_reply(&OUTSTANDING)`, registered on every platform; on desktop only (a) contributes. Desktop resolution after an in-process reload (renderer-chunk retry, `rendererChunk.svelte.ts:32`) therefore also waits: deferral only, and the desktop CG rows pass.

### S3a.2 `saf_tree/folder_write.rs` (new), the verb wrapper, `TreeIo::create_dir_exact`

- `checked_write(check, make, pre, commit)`:
  1. `check()?`: a failure answers its code with zero tree calls.
  2. `pre(&fs) -> Result<Plan, Code>`: resolution, prechecks, fresh hash, directory creates. A `gone()` loss outranks the result (as `checked_read`, `folder_fs.rs:203-221`). Any code is allowed here.
  3. `commit(&fs, plan) -> Settled`, where `enum Settled { Written { flushed, verified }, Applied, Unknown, Unchanged(Proven) }`. `commit` has no `Code` channel.
  4. Post: `Written{verified:true}` becomes `verified:false` when `fs.gone()` is set or `check()` fails; every other variant is final.
  5. Wire: `Written{verified:true}` -> `Flushed{flushed:true}` (desktop shape); `Written{verified:false}` -> `Written{flushed, verified:false}`; `Applied` -> `Flushed{flushed:true}`; `Unknown` -> `WriteFail::Unknown`; `Unchanged(p)` -> `WriteFail::Code(p.code())`.
- Verb wrapper `MutVerbs` (in `folder_write.rs`): `create_file`, `open_replace`, `rename`, `move_into`, `delete_file` over the S1b verbs, each returning `Result<T, VerbFail>` with `enum VerbFail { Unknown, Proven(Proven) }`. `Proven` has a private field and one constructor, the wrapper's own exhaustive match from `TreeErr` (`Unknown` -> `VerbFail::Unknown`; every other variant -> its code as `tree_err_code` maps it). The replace/create tail `finish(fs, file, body) -> Written` has no error type. `tree_err_code`'s comment (`tree_io.rs:70-80`) is corrected: its `Unknown -> Io` is the read-side map and no write verb result reaches it.
- `SafFolderFs` gets `tree()` access and `invalidate(dir)` for its listing cache (`folder_fs.rs:73,109-115`); each mutation invalidates the parent(s) it changed before any later lookup or verify (S3-I6).
- Grammar, `file_leaf`, write floor, `android_fence`, `WRITE_MAX` and `fingerprint` are reused from `folder_fs::write`/`walk` (visibility only).
- Op bodies follow the table in S3a.3. Replace: resolve the parent, `row_of(leaf)` file, fresh sha256 == expect else `changed` (zero opens). Then commit: `open_replace`, then `finish` = `write_all`, `sync`, drop, invalidate, verify (`stat` size == body len and fresh sha256 == sha256(body)). `flushed` is true only when `sync` returned Ok (E1). The native path is the same for every undo mode.
- Create: deepest existing ancestor; target present -> `changed`. Each missing level: folded precheck (Unicode lower-case + NFC equal name listed) -> `not-exact`, zero calls; else `create_dir_exact`. Leaf folded precheck, then commit: `create_file` (S1b `create_exact`), `finish`. Created directories stay (desktop parity, `write.rs:319-321`).
- `create_dir_exact(dir, name)` (TreeIo + `AndroidTreeIo` + `FakeTree` + `fake_provider`; Kotlin `createDir(parentUri, nameEnc)` = `createDocument(parent, MIME_TYPE_DIR, name)` inside `refuseUnless`/`afterCall`, reply via `changedReply`). Rust answers:
  - returned id `<dir>/<name>` -> Ok;
  - another valid leaf (stray) -> `TreeErr::Exists`, mapped by the create body to `not-exact` and never deleted (I-7);
  - `Unrepresentable`, an invalid id, a timeout or an uncertain answer -> `Unknown`, which the create body (pre phase) answers as `io`;
  - rejections -> `settle_mutation(.., None)`.
- Move: source fresh hash == expect; exact target free; folded target -> `not-exact`; missing target levels as Create. Then commit per N2: step 1 `move_into` only across directories, step 2 `rename` only when the name differs, rollback only after step 1.
- Delete: fresh hash == expect, then commit `delete_file(dir, name, Some(size of the hashed read))`.
- remove_temp: after `check()`, `Removed{removed:false, flushed:true}` with no tree call. SAF makes no temps; `resolveHeld` calls it for create/replace `pre` verdicts (`folderUndo.ts:476-478`).
- Measure-only `saf_measure_hold_write{phase: "before-open"|"after-half", ms}` (cfg `all(feature="measure", target_os="android")`, pattern of `measure_release.rs`): the next Android write (model or undo) sleeps at that phase; `after-half` writes half the body first. Device rows only.

### S3a.3 Outcome table and commit order (contract: durability/commit order)

Journal effect of a wire answer (`folderUndo.ts:595-611`, `:1160-1170`):
- success or `verified:false` -> entry `done`, copy kept, listed;
- definite code -> `removeLink` (entry and copy removed);
- `outcome-unknown` -> entry `pending`, in `inFlight` for this launch, resolved later (boot or the next write in that root, subject to S3-I12).

| Row | Op, step | Verb answer | Wire | Journal | Proof of pre state |
|---|---|---|---|---|---|
| P0 | any op, pre phase (body decode, check, listings, fresh hash, prechecks, `gone()`) | any failure; hash mismatch; target present | its code (`invalid`, `root-revoked`, `root-missing`, `not-found`, `changed`, `not-exact`, ...) | removed | no file verb called |
| P1 | create/move, `create_dir_exact` level | Ok exact | (next level) | - | - |
| P2 | same | stray leaf | `not-exact` | removed | target file untouched; dir stays (I-7) |
| P3 | same | `Unknown` (timeout, malformed, uncertain, odd id) | `io` | removed | target file untouched; a late dir is harmless |
| P4 | same | Security / Refused / IsDirectory | `root-revoked`/`unverifiable` / `not-found` / `invalid` | removed | before the provider call (MC-14130) |
| R1 | replace, `open_replace` | Err non-`Unknown`: `row_of`/`uris` before the call, Kotlin `Refused`, `Security`, IsDir (`tree_write.rs:198-205,111-116`) | its code | removed | MC-14130 (refusal or security is definite) |
| R2 | replace, `open_replace` | `Unknown` (Timeout, Malformed, any other Kotlin kind; no state check for `wt`) | `outcome-unknown` | pending | none: may have truncated |
| R3 | replace/create, `finish` after Ok | write, sync, verify all pass; no `gone()`; recheck ok | `{flushed:true}` | done | - |
| R4 | replace/create, `finish` after Ok | any write/sync/verify failure, size or hash mismatch, `gone()`, recheck failure | `{flushed: sync ok, verified:false}` | done + notice | none needed: no provider call outstanding once the open returned (F4) |
| C1 | create, `create_file` | `Exists` (stray file deleted with `Some(0)`, `tree_write.rs:179-185`) | `changed` | removed | stray removed |
| C2 | create, `create_file` | `Io` (open failed, the empty document deleted, `:187-194`) | `io` | removed | document removed |
| C3 | create, `create_file` | NotFound/IsDir/Revoked/Denied (refusal or security before the call) | its code | removed | MC-14130 |
| C4 | create, `create_file` | `Unknown` (incl. failed stray delete) | `outcome-unknown` | pending | none |
| M1 | move, step 1 `move_into` | Err non-`Unknown` (pre-call checks; `Io` with source still listed; stray moved back and renamed -> `Exists`, `:254-298`) | its code | removed | listing or rollback inside S1b |
| M2 | move, step 1 | `Unknown` | `outcome-unknown` | pending | none |
| M3 | move, step 2 `rename` | `Unknown` | `outcome-unknown`, no rollback | pending | none |
| M4 | move, step 2, step 1 not run | Err non-`Unknown` | its code | removed | listing (`:215-252`) |
| M5 | move, step 2, step 1 ran | Err non-`Unknown`, rollback `move_into(dst, name, src)` Ok | step 2's code | removed | rollback confirmed |
| M6 | same | rollback Err (any) | `outcome-unknown` | pending | none |
| M7 | move, all needed steps Ok | - | `{flushed:true}` | done | - |
| D1 | delete, `delete_file` | Err non-`Unknown` (pre-call `row_of`/IsDir/len `Changed`; Security; Refused; `Io` with name still listed, `:300-313`) | its code | removed | MC-14130 listing |
| D2 | delete | `Unknown` | `outcome-unknown` | pending | none |
| D3 | delete | Ok | `{flushed:true}` | done | - |
| X1 | any, body panics anywhere | - | `outcome-unknown` (record unwind guard, `write_record.rs:59-74`; join map, `commands.rs:724-726`) | pending | resolution decides later |

- `Applied`/`Written` after a verb returned Ok are not changed by a later `gone()`, except R3 -> R4.
- Undo writes go through the same backend calls (`folderUndo.ts:1155-1159`), and on Android through the same base64 body transport, so the same table applies. `runAction` stops after `verified:false` with reason `unknown` (S3b 3).
- Commit order (durable state, and boot resolution after a kill; `resolveHeld` `:402-483`):
  1. The gate preview hashes the file and reads the pre-image (existing file and new body <= 1 MiB for write/edit; delete/move copy <= 5 MiB, else `no-copy`); approval. Durable: nothing.
  2. `writeHeld`: `resolveHeld`, re-hash == preHash, image check for `keep` (`:532-551`). Durable: nothing.
  3. `appendLink`: blob (`keep` only), then the index with the `pending` entry (`:234-259`); `off` appends nothing. Durable: pre-image + pending entry. Kill now: file == preHash -> `pre`, entry and blob removed. Lossless.
  4. Native pre phase, then `open_replace`. The file may be truncated. Kill now: file == preHash -> `pre`; else `done`, listed, and Undo restores the copy (conflict step; "restore anyway" saves the current bytes first, MC-8008(2)). Journal `off`: no copy, and the file may stay damaged (MC-15030, disclosed).
  5. `finish` write, sync, verify. Kill: as step 4.
  6. Reply; `doneLink` (`:285-304`). Entry done.
- Page reload without process death (`restoreReload.ts:13-21` on Android, `rendererChunk.svelte.ts:32`): Rust and Kotlin keep running and the new page's `inFlight` is empty. Without S3-I12 a `pre` verdict could remove the copy before a late `wt` lands (G1 F5). With S3-I12 the new page's `resolveHeld` returns without resolving while `folder_writes_outstanding` is non-zero or fails, leaves `resolved` unset, and retries at the next write in that root or the next launch. Entries stay pending and unlisted meanwhile (never evicted, MC-15032).
- Revoke before or at the open (R1, MC-14130) -> `root-revoked`, entry removed, nothing touched. Revoke after the open returned -> R4 `verified:false`, entry done and listed, Undo refused with access removed until a re-pick (S3-I8), then it works in the same launch.

### S3b page and copy

1. `advertisedFor.ts:59-61`: `saf:` folders get read and write tools; header comment updated.
2. `folderBackend.ts`:
   - `parseFlushed`: `verified` absent -> true; `false` -> `{ok:true, flushed, verified:false}`; any other type -> UNKNOWN. `FolderWriteResult` success gains `verified`.
   - `writesOutstanding(): Promise<boolean>` is a required member of `FolderBackend` (`:109`), so any future backend must implement it (G1R2 non-blocking). It invokes `folder_writes_outstanding`, and answers true when `outstanding` is a number > 0, and also on a rejection or any other shape (fail safe; documented on the member).
   - `write` (`:358-365`, r4, G2-F1): when `isAndroidTransport()` (`tauriByteTransport.ts:125`, already imported by `folderUndo.ts:3` and `folderConsent.ts:4`), the invoke argument is `{ bodyBase64: bytesToBase64(bytes) }` (`tauriByteTransport.ts:181`, standard alphabet, `=` padding, `:164,205,209`). The header (`size` = `bytes.byteLength`, `tmp`, ...) and the `parseFlushed` mapping are unchanged. Elsewhere the `Uint8Array` stays the argument as today. The field name is one exported constant (`FOLDER_WRITE_BODY_FIELD`) beside `FOLDER_WRITE_ARGS_HEADER`, and the Rust decoder names the same string.
3. `folderUndo.ts`:
   - `JournaledWriteResult` ok gains `verified`; `writeHeld` settles done either way (`keep`/`no-copy`/`off` branches unchanged, `:544-573`).
   - `runAction` returns `{kind:'failed', reason:'unknown'}` after a `verified:false` restore (entry settled done first).
   - `resolveHeld`: after the root/binding checks and before the snapshot (`:415-424`), `if (await backend.writesOutstanding()) return` (S3-I12).
   - `checkConsent`/`observePaths`/`refusalOfCode` and the precheck/executed refusal unions: `root-revoked` refuses with its own reason on both paths (MC-15031). Today `observePaths` maps it to `blocked` (`:811-816`) and `refusalOfCode` to `root-missing` (`:770-772`).
4. `folderclient.ts` `writeTool` (`:522-527`): `verified:false` -> model text "The file was written but could not be confirmed as written. Undo can restore the earlier version." (a constant beside `FOLDER_UNKNOWN_TEXT`; the second sentence is left out for journal `off`), `queueNotice(folderWriteUnverified)`, and the step keeps its undo id.
5. Card (MC-15030, MC-15034):
   - `FolderBinding` gains `inPlaceRoot: boolean` (the target canon is `saf:`), set by the gate for every op.
   - `ToolApprovalFolderCard` gets `inPlace` (= `inPlaceRoot` and op `create`/`replace`) and `inPlaceTier` (= `inPlaceRoot`).
   - `ToolApprovalPrompt.svelte`: the in-place line goes under the undo line (`:103`). Where the file-changes note renders for a `folder-write` offer (`:119-121`), the note is followed by the tier sentence when `inPlaceTier`.
   - The tier is turned on only from a card's run/always buttons (`ToolApprovalPrompt.svelte:124-131`), and Settings only lists and revokes rows (`WorkspaceToolGrants.svelte`), so no Settings text is added. A saved row is per root key (`toolAuthorize.ts:676`), so a `saf:` row can only come from an offer made after S3, which carried the sentence. No gate refusal is added.
6. `folderUndoUi.ts` and the Undo panel: the refusal key for `root-revoked` is `folderUndoAccessRemoved` (MC-15031). Required: the Undo control is disabled with that text wherever the section already knows the root is `root-revoked` (MC-13158(3)); the on-tap refusal is only the fallback where it does not (E2).
7. `folderUndoPlan.ts` `selectCaps` (MC-15032, MC-15035): `counted` excludes `pending` entries as well as marks; the eviction loop runs over `done` only (the `pending` tier at `:540` goes). Doc comment (`:527-531`): "Pending entries are neither counted nor evicted; with only protected entries left the caps stay exceeded." `selectTrim` and both callers (`folderUndo.ts:315,1311`) unchanged.
8. `folderGate.ts` (E5): on a `saf:` canon, a move whose destination hash answers `not-exact` while `to` and `rel` are in the same directory and differ only by letter case answers the model text "Renaming only the letter case isn't possible here. Rename through a temporary name." instead of `FOLDER_DESTINATION_EXISTS_TEXT` (`:282-285`). Desktop unchanged.

New `en.ts` keys (draft English; final wording by `ui-copy`; the 7 non-English locales by the translator, MC-058; localeParity):
- `toolApprovalInPlaceWrite`: "On this phone the file is changed in place. If the write is cut off, the file can be left incomplete."
- `toolApprovalFileChangesInPlaceNote`: "On this phone, allowed changes overwrite files in place. If one is cut off, use Undo from the steps to put back the earlier version." (the tier requires an Undo copy, `folderTier.ts:103`)
- `utility.workspaces.folderWriteUnverified`: "A file couldn't be confirmed as written. Use Undo to put back the earlier version."
- `utility.workspaces.folderUndoAccessRemoved`: "Folder access was removed. Pick the folder again to undo."

Model-facing constants stay English only (as `folderApproval.ts:284-289`).

### S4 closeout (#2592, MC-15033) and Tab S9 smoke (MC-15037)

1. D-23 probe first, then D-15..D-22 and D-13 in one Note 9 session; TS-1..TS-3 on the Tab S9 after the Note 9 rows pass.
2. Docs (doc writer, exact files; `doc-verifier`; CI skips `docs/**`, and none is imported by CI-covered code):
   - `docs/wiki/Hybrid-Folder-Tools.md`: intro (`:5`); Approval (in-place line; "No undo" when the undo journal is off; delete/move over 5 MiB as on desktop; the file-changes tier note on phones); Undo (access-removed refusal; pending entries kept); Platforms Android row (`:97`); What is not verified (`:106`, from rows actually run, with Tab S9 results named by Android version).
   - `docs/wiki/Utility-Mode.md` Folder line (`:81`), only if its wording needs it.
   - `docs/wiki/Settings-Backup-and-Files.md`: one line on a `.rtb` restored on another phone, only from a D-13 PASS.
   - `Agents/stages/1920/STAGE_HANDOFF.md` S3 and S4 sections, including the #410 notes: single FIFO worker (S3-I11), a stray directory is never removed by the app (I-7), `tree_err_code` is read-side only, and Android `folder_write` bodies go base64 (S3-I13). Also `Agents/stages/1920/S3_PLAN.md` and the gate files.
3. LO-1 follow-up issue (PLAN:813 text).
4. PR body: `Closes #2591, closes #2592` when D-13 ran; else `Closes #2591`, `Refs #2592`, D-13 owed (MC-15033). PR text names E4 and the S3-I12 residual (S3P21 unobserved, inferred).

## Expected files

- Rust: `src-tauri/src/saf_tree/{folder_write.rs (new), tests_folder_write.rs (new), folder_fs.rs, tree_io.rs (trait + comment), tree_write.rs (mutating verbs -> call_mut), plugin.rs (Link outstanding field, with_outstanding, call_mut, bounded_with, write_reply), wire.rs, fake.rs, fake_provider.rs, mod.rs, measure_hold.rs (new, measure)}`; `src-tauri/src/folder_fs/{commands.rs (decode_write_body, settle_write_with, holds, folder_writes_outstanding), write_record.rs, outstanding.rs (new), write.rs and walk.rs (visibility only), write_tests.rs (new body-transport rows; existing rows unchanged)}`; `src-tauri/src/lib.rs` (command registration, measure handler). `chunked_io::decode_chunk` is already `pub(crate)`: no edit.
- Kotlin: `SafTreeOps.kt` (`createDir`), `SafTreePlugin.kt` (forward; S3-I11 comment), `SafTreePolicyTest.kt`.
- TS/Svelte: `advertisedFor.ts`, `folderBackend.ts`, `folderUndo.ts`, `folderUndoUi.ts`, `folderUndoPlan.ts`, `folderApproval.ts`, `folderDiff.ts`, `folderGate.ts`, `folderclient.ts`, `src/ts/alert.ts`, `ToolApprovalPrompt.svelte`, the Undo panel component (located by the coder).
- Strings: `src/lang/{en,ko,ja,cn,zh-Hant,de,es,vi}.ts`.
- Tests: as Required tests. Shared fakes:
  - the wire fake (`folderUndoRig.ts` and/or the `FolderWriteFake` it wraps) answers `folder_writes_outstanding` with `{outstanding: 0}` by default, plus a setter;
  - `FolderWriteFake.decide` (`folderWriteFake.ts:332-341`) accepts the `{ bodyBase64 }` form as `prepare_write` does: decode standard base64, `invalid` on a malformed string or an extra key, then the existing size check and a fingerprint over the decoded bytes. Without this the Android-wire rig suites (`createRig(h, { os: 'android' })`, e.g. `folderUndoHooks.test.ts:87`) would answer `invalid` to every phone write.
  - Any in-test `FolderBackend` implementation gets a `writesOutstanding` answering false.

  Amended rows only in `folderUndoPlan.test.ts` (E1 caps row) and `advertisedFor.test.ts:124`. Any other suite whose own invoke mock reaches `resolveHeld` gets the same default answer; the coder lists them, and their assertions stay unchanged.
- Docs: S4 item 2; `Agents/mc/saf3.md` (MC-15030..15037 recorded).
- **Persisted formats: none change.** `.folder-roots.saf.json` v1, binding record v1 and journal index v1 are untouched; no MC-350 migration. `Written`, `verified`, `outstanding` and `bodyBase64` are wire-only; `inPlaceRoot` lives on the in-memory binding (`folderApproval.ts:67-98`).

## Invariants and compatibility

- **S3-I1 (Rule W):** on a journaled path a definite code is answered only when `rel` (and `to`) are proven at their pre state: no file-mutating verb was called, or the verb answered a non-`Unknown` error under MC-14130, or a rollback was confirmed. Directory creates are outside the rule (the target file is untouched). After a file verb returned Ok the answer is success or `verified:false`; after `Unknown`, `outcome-unknown`. Enforced by type (S3a.2). Contract: durability/commit order. Failure guarded: a `wt` that truncated answers a code and the journal deletes the only copy.
- **S3-I2:** the pending entry and copy are durable before the native call (`folderUndo.ts:566-588`); `keep` with a failed append refuses `copy-failed`, with no native call.
- **S3-I3:** a reply with `verified` true (or `Flushed`) only after the verify read matched size and hash and the recheck passed (E1).
- **S3-I4:** every Android write goes through `WRITE_RECORD`; one token runs at most once per process.
- **S3-I5:** a directory never reaches `deleteDocument` (I-7).
- **S3-I6:** the listing cache is invalidated after each mutation.
- **S3-I7:** boot does provider I/O only for bound roots with a pending entry (existing; CG).
- **S3-I8:** `root-revoked` never lets an undo run or promotes a pending entry.
- **S3-I9 (MC-15032, MC-15035):** caps never evict and never count a `pending` entry, every platform; no cap removes one (E3). Contract: persisted GC of the journal.
- **S3-I10 (MC-15030, MC-15034):** every `saf:` create/replace card shows the in-place line (with "No undo" when the journal is off); every phone-folder card offering the file-changes tier shows the tier sentence; desktop cards show neither.
- **S3-I11 (A7):** every provider call of a tree runs on the one FIFO Kotlin worker (`SafTreePlugin.kt:19-26,118`), so a later hash or preview queues behind a late `wt` and observes it. A worker pool or a second provider route needs the late-landing analysis redone.
- **S3-I12 (F5):** `resolveHeld` resolves nothing while a write command body or a mutating Kotlin call is outstanding in the process, or when the count cannot be read. The count lives in an `Outstanding` instance injected into `Link` and `settle_write_with`; `OUTSTANDING` is the production instance (G2-F2). Contract: durability/commit order. Failure guarded: a reload's boot pass removes the copy before a late truncate.
- **S3-I13 (G2-F1):** on Android no `folder_write` body crosses the bridge as a `Uint8Array` argument (a JSON number array); it goes as one standard base64 string in `{ bodyBase64 }`. The native side decodes it before the size check and the fingerprint, so the same bytes give the same call whatever the encoding. Failure guarded: an Undo restore of a multi-MiB copy exhausts renderer or native memory on the floor device while the copy is the only remaining copy.
- PLAN I-8 and I-13 carry over.
- Compatibility:
  - Desktop write/undo replies, copy and the raw `folder_write` body are unchanged. The desktop changes are S3-I9 (ruled for every platform) and S3-I12's deferral of resolution while a desktop write body runs (reachable only after an in-process reload).
  - `prepare_write` accepting `{ bodyBase64 }` on desktop is additive; the desktop page never sends it.
  - `.bin`/`.rtb` untouched (the journal is device-local, MC-8001); upstream unaffected; MC-13159 unchanged.

## Acceptance scenarios

1. A model create (incl. a new subfolder), replace and edit in a bound phone folder succeed after approval; bytes equal the approved bytes; Undo restores each.
2. The card for a phone create or overwrite shows the in-place line; a phone card offering "Allow file changes" shows the tier sentence; a covered phone write then runs without a card; desktop cards show neither.
3. Kill before the `wt` open: after relaunch the file is unchanged and no entry is listed.
4. Kill after a partial write: after relaunch the entry is listed and Undo restores the earlier bytes ("restore anyway").
5. A verify mismatch, write or sync failure after the open: model and user told, Undo offered at once.
6. A provider timeout on the open: outcome unknown, copy kept, the entry resolves at the next launch.
7. Revoke before the open answers `root-revoked` and nothing changes; revoke after the open answers `verified:false`; Undo is refused with "Folder access was removed..." until a re-pick, then works in the same launch.
8. Changed-file conflicts on write and undo behave as on desktop.
9. Move/rename/delete and their undo work; no directory is deleted; collisions are never silent.
10. A replayed IPC write runs once, whichever body encoding carried it.
11. Desktop unchanged apart from scenarios 13 and 15.
12. With the undo journal off, a phone replace shows "No undo" + the in-place line and lands; with the journal on and a failed copy, nothing is written; a phone file or new body over 1 MiB is refused before any card; a phone delete or move of a file over 5 MiB shows "No undo" and no in-place line.
13. Pending entries are never evicted and do not count toward the caps; done entries are evicted only when non-pending entries exceed a cap.
14. S4: `.rtb` restore on a second phone, Hybrid parity, docs updated; Tab S9 smoke run.
15. A page reload while a phone write (or a timed-out open) is outstanding leaves its entry pending and unlisted. It resolves at the next write in that root or the next launch once nothing is outstanding; no Undo is offered for it in that launch before then (E2).
16. On a phone, undoing a delete or a move of a 5 MiB binary file restores it byte-exact, and the page sends every `folder_write` body as base64 (G2-F1).

## Required tests

Every RR is DESIGNED, NOT DEMONSTRATED. Rust rows: `cargo test --lib saf_tree folder_fs` on the host over `fake_provider`/`FakeTree` (fd rows `cfg(unix)`, CI Linux as in S1b). TS rows: vitest; render rows jsdom. Rows that read an outstanding count read only their own `Outstanding` instance, never `OUTSTANDING`, so parallel test threads cannot disturb them (G2-F2).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T-S3-R1 replace order | 1, 3 | NC | none | fake provider call log: list, read (fresh hash), openWrite wt, write, sync, list + read (verify); reply only after verify; hash mismatch -> `changed`, 0 openWrite |
| T-S3-R2 replace outcomes | 5, 6, 7 | NC | none | one leg per table row: P0 (check fails, 0 tree calls); R1 (each of `row_of` missing, Refused, Security with grant gone and held, IsDir -> its code); R2 (Timeout, Malformed, Uncertain -> `outcome-unknown`); R3; R4 (write error, sync error -> `flushed:false`, size mismatch, hash mismatch, verify read Revoked) |
| T-S3-R3 wire and record | 6, 10, 11 | NC + CG | none | `WriteFail::Unknown` through `settle_with` -> `Err("outcome-unknown")`; same token twice -> 1 openWrite; `Written` serializes `{flushed, verified}`; existing `write_record`/`write_tests`/`command_tests`/`grant_tests` rows compile and pass unchanged (CG, before and after) |
| T-S3-R4 create | 1, 9 | NC | none | rows P1-P4, C1-C4, R3/R4 after create: missing `a/b/` -> createDir a, createDir b, createFile in order; dir stray -> `not-exact`, 0 deleteFile, 0 createFile; dir timeout -> `io`; folded variant -> `not-exact`, 0 createDir; file stray -> `changed`; open failure after create -> `io`; createFile timeout -> unknown; failure after Ok -> `verified:false` |
| T-S3-R5 move | 9 | NC | none | rows M1-M7 through the command body (PLAN T-S3c (i)-(iv)); source hash mismatch -> `changed`, 0 moves; new target dir via createDir; step-2 `Unknown` -> unknown and 0 rollback calls |
| T-S3-R6 delete | 9 | NC | none | rows D1-D3: `expect_len` = hashed size; Kotlin Io with source listed -> `io`; with source gone -> unknown; dir -> `invalid` |
| T-S3-R7 remove_temp | 3 | NC | none | check ok -> `{removed:false, flushed:true}`, 0 tree calls after check; check `not-consented` -> that code |
| T-S3-R8 cache | 1 | NC | none | verify after write sees the new size (a stale listing would show the old) |
| T-S3-R9 revoke per step | 7 | NC | none | `after_calls` revoke before the open -> `root-revoked`, 0 openWrite; Security on the open -> `root-revoked`; revoke after the open returned (during write, sync, verify list, verify read, recheck) -> exactly `Written{verified:false}` |
| T-S3-R10 late truncate (r4) | 6, 15 | NC | none | two own instances: `cmd = Outstanding::new()` for the command hold, `link = Outstanding::new()` in `Link::with_outstanding(gated, SHORT, link.clone())`. `write_reply(record, call, cmd.enter(), make_tree, replace)` with openWrite wt held by the gate past SHORT -> wire exactly `outcome-unknown`; after the reply, `cmd.count() == 0` and `link.count() == 1` exactly. Release the gate -> the fake records the truncate, then `link.count() == 0` (polled to a 5 s deadline, then asserted exactly). Per-verb legs: each of openWrite, createFile, createDir, rename, move, deleteFile through a gated `AndroidTreeIo` -> `link.count() == 1` while the gate holds; a read verb (list, openRead) held -> `link.count() == 0` |
| T-S3-R11 panic | 6 | NC | none | `write_reply` with a `make_tree` whose fake panics in `write_all` after the open -> `Err("outcome-unknown")`; repeat token answers the same, 0 further calls |
| T-S3-R12 outstanding guard (r4) | 15 | NC | none | own `o = Outstanding::new()`; `settle_write_with(record, call, o.enter(), body)` where the body records `o.count()` (exactly 1) and then panics -> `Err("outcome-unknown")`, `o.count() == 0` after the await; a second call whose body returns Ok -> 1 inside, 0 after; `outstanding_reply(&o)` with one held -> `{"outstanding": 1}`, after drop -> `{"outstanding": 0}` |
| T-S3-R13 base64 body (r4) | 10, 16 | NC + CG | none (new contract). On 7b9454ab6 the base64 legs answer `invalid` because `decode_body` refuses an object (`durable_write.rs:484`), but that is the missing feature, not the defect, so this row is not counted as an RR | `write_tests.rs`, beside `folder_rw3` (`:1095-1120`). Fixture encoded with `base64::engine::general_purpose::STANDARD.encode`, the producer `bytesToBase64` matches (standard alphabet with `=` padding; T-S3-P14 pins the page side). (i) `{"bodyBase64": b64("abc")}` with the `good_args` header -> Ok, and `(token, fp, body)` equal those of the raw call and the array call of the same bytes (extends E13); (ii) bodies of 0, 1, 2 and 3 bytes (every padding case) -> decoded exactly, `size` matched; (iii) size header 2 or 4 for a 3-byte base64 body -> `invalid`; (iv) `"YWJ"` (bad padding), `"!!"`, an extra key, a missing key, a number value -> `invalid`; (v) an encoded length over the `decode_chunk` cap -> `invalid` without decoding; (vi) CG, before and after: the existing `folder_rw3` legs (`Json("abc")`, `[1, 300]`, raw and array) answer as today; (vii) replay: through `settle_write_with` the same token sent once raw and once base64 runs the body once and answers the first reply |
| T-S3-K1 Kotlin `createDir` | 1 | NC | none | JVM: MIME_TYPE_DIR; `decodeName` refusal -> `refused`; post-call throw -> `uncertain`; reply via `changedReply` |
| T-S3-P1 advertise | 1 | NC (amends `advertisedFor.test.ts:124`) | none (feature switch) | `saf:` folder -> read + write tools |
| T-S3-P2 parseFlushed | 5, 11 | NC + CG | none | `{flushed:true}` -> verified true (CG); `verified:false`; `verified:"x"` -> unknown |
| T-S3-P3 unverified journal | 5 | NC | none | backend answers `verified:false`: entry `done`, blob kept, undo id on the step, notice queued; leg with an empty pre-image and the file left empty (== pre): entry done, Undo completes without error and the file stays empty |
| T-S3-P4 kill windows | 3, 4, 6 | CG (passes on base) | n/a | `saf:` canon; backend answers `outcome-unknown`; `resetFolderUndoForTests`; boot with the file at pre (entry+blob removed, removeTemp called), partial (done, listed), post (done); spy: `appendLink` resolved before `backend.write` (M29) |
| **T-S3-P5 `undo refuses when a hash answers root-revoked`** | 7 | **RR** | **7b9454ab6**: `observePaths` maps `root-revoked` to `blocked` (`folderUndo.ts:811-816`); the precheck answers `choose`/`done` instead of `refused` | done replace entry; `checkRoot` ok, `hash` -> `root-revoked` |
| **T-S3-P6 `undo refused with root-revoked`** | 7 | **RR** | **7b9454ab6**: `refusalOfCode` maps `root-revoked` to `root-missing` (`:770-772`); the `root-revoked` refusal and `folderUndoAccessRemoved` text fail | revoked `checkRoot`; `folderUndoUi` key; panel render (jsdom): control disabled with the text when the section knows `root-revoked` |
| T-S3-P7 card and tier note | 2, 12, 11 | NC + CG | none | `buildFolderCard`: `saf:` replace/create -> `inPlace`; `saf:` move/delete -> no `inPlace`; journal-off `saf:` replace -> `inPlace` + undo `none`; desktop -> neither flag (CG); jsdom render: in-place line; phone card with `offerRun` for `folder-write` -> tier sentence after the note; desktop offer -> none |
| T-S3-P8 journal-off replace and guards | 12 | NC + CG | none | (a) gate on a `saf:` replace with the index unreadable (journal `disabled`): card returned, binding undo `off`, `inPlace`; (b) `journaledWrite` mode `off`: 0 entries, 1 `backend.write`; (c) CG, before and after: mode `keep`, `appendLink` failing -> `copy-failed`, 0 `backend.write`; (d) CG, before and after: `saf:` write of an existing 1 MiB + 1 file -> `FOLDER_TOO_LARGE_TEXT`, no card |
| **T-S3-P9 `caps neither count nor evict pending entries`** | 13 | **RR** | **7b9454ab6**: `selectCaps` counts pending entries and evicts the `pending` tier (`folderUndoPlan.ts:535-540`). (i) 51 pending -> base `['e0']`, expected `[]`; (ii) 51 pending + 1 done -> base evicts the done one and `e0`, expected `[]`; (iii) two pending of 30 MiB + one fresh 1 MiB done entry (an unverified write's copy) -> base evicts the done one and a pending one, expected `[]` | `many(...)` as the existing suite; no protected ids. Existing row `:379-384` amended: its first leg (1 pending + 50 done) now expects `[]` and is replaced by 1 pending + 51 done -> `['e0']` (done evicted, pending kept); its `onlyPending` leg becomes (i) |
| T-S3-P10 undo on saf | 9, 5 | NC | none | each op's undo through the fake backend on a `saf:` canon; an undo restore answering `verified:false` stops with `unknown`; A8: after that stop, the Undo sequence the panel offers returns the model's version and then the pre version, each byte-exact (the coder records the exact sequence the engine offers) |
| T-S3-P11 tier on saf | 2 | CG (passes before and after: eligibility ignores the canon) | n/a | `folderTierEligible` with a `saf:` root target: `keep` -> true; `off` -> false; `toolAuthorize` with an active saved row for the `saf:` root -> covered, no card; journal `off` -> card |
| T-S3-P12 case-only move text | 9 | NC | none | `saf:` move `a.txt` -> `A.txt` with destination `not-exact` -> the case-only text; desktop same input -> `FOLDER_DESTINATION_EXISTS_TEXT` (CG) |
| **T-S3-P13 `resolution waits for outstanding native writes`** | 15 | **RR** | **7b9454ab6**: `resolveHeld` has no such check (`folderUndo.ts:402-483`); a previous page's pending replace entry with the file at pre is resolved `pre` and its entry and blob removed, so "still pending, blob present" fails | rig: pending replace entry from a write answered `outcome-unknown`, `resetFolderUndoForTests` (new page), file at pre, wire answers `{outstanding: 1}`; run `folderJournalAtBoot`. Legs: (ii) `{outstanding: 0}` -> resolves as today (CG); (iii) the query rejects -> skipped (NC); (iv) a new write in that root while outstanding proceeds and leaves the old entry pending (NC) |
| **T-S3-P14 `android folder_write sends the body as base64` (r4)** | 16, 10 | **RR** (legs i, ii) + CG (leg iii) | **7b9454ab6**: `write` passes the `Uint8Array` itself as the invoke argument on every platform (`folderBackend.ts:364`), so on an Android wire `recorded[0].args` is the `Uint8Array` and the assertion that it equals `{ bodyBase64: <string> }` fails (an assertion failure on the defect, not an import or setup failure: the suite already imports `createFolderBackend` and `installTauriWire` supports `os: 'android'`, `tauriWireFake.ts:51`) | `folderBackend.test.ts` with `installTauriWire({ os: 'android' })` and the suite's own `folder_*` recorder. Producer-built fixture (MC-329): bytes from a seeded PRNG, decoded by an independent decoder (`Buffer.from(s, 'base64')`), not by the module's encoder. (i) lengths 0, 1, 2, 3 and 1 MiB + 1: the args are exactly `{ bodyBase64: s }`, `s === Buffer.from(bytes).toString('base64')` (standard, padded), `Buffer.from(s, 'base64')` equals the bytes, the header JSON is unchanged (`size` = the byte length), and no argument anywhere is a `Uint8Array`; (ii) a 5 MiB body (5,242,880 bytes) is sent the same way; (iii) CG, before and after: on the Windows wire WB1 (`:298-309`) still sees the raw `Uint8Array` |
| T-S3-P15 rig base64 round trip (r4) | 1, 16 | NC | none | `createRig(h, { os: 'android', canon: <saf canon> })`: a journaled replace and its Undo through `FolderWriteFake` land the exact bytes (the fake decodes `{ bodyBase64 }`); a fake sent a malformed base64 body answers `invalid` and the entry is removed (row P0) |
| localeParity | all | CG | n/a | 4 new keys in 8 locales |

Also run `pnpm check` and, as CG, the desktop folder suites (`folderUndo*`, `toolGateFolderWrite`, `command_tests`, `write_tests`, `grant_tests`, `tests_plugin`, `tests_write`); only the named amended rows change.

## Mutants to kill

Numbering continues from S1B. Existing: M29 -> T-S3-P4 ordering spy; M39 -> T-S3-P6; M51, M52, M57, M62 -> T-S3-R5.

| Id | Breaks | Must fail |
|---|---|---|
| M94 | wt opened before the fresh-hash check | T-S3-R1 |
| M95 | verify skipped (Verified after sync) | T-S3-R2 R4 mismatch legs |
| M96 | a write/sync/verify failure answered Verified | T-S3-R2 R4 |
| M97 | after the open returned Ok, a revoke answers anything but `verified:false` (e.g. R3 kept on `gone()`) | T-S3-R9 |
| M98 | `WriteFail::Unknown` serialized as `io` | T-S3-R3 |
| M99 | Android write bypasses `WRITE_RECORD` | T-S3-R3 replay leg |
| M100 | stray directory deleted | T-S3-R4 |
| M101 | folded precheck removed | T-S3-R4 (0 createDir) |
| M102 | listing cache not invalidated | T-S3-R8 |
| M103 | `parseFlushed` drops `verified:false` | T-S3-P2, T-S3-P3 |
| M104 | unverified reply removes the entry | T-S3-P3 |
| M105 | `saf:` stays read-only | T-S3-P1 |
| M106 | `observePaths` ignores `root-revoked` | T-S3-P5 |
| M107 | in-place line on desktop, or missing on a `saf:` create/replace | T-S3-P7 |
| M108 | delete passes `expect_len` None | T-S3-R6 |
| M109 | Android remove_temp makes a tree call | T-S3-R7 |
| M110 | file created before its missing parent dir | T-S3-R4 order |
| M111 | `selectCaps` keeps the `pending` tier, or counts pending entries | T-S3-P9 (i)-(iii) |
| M112 | gate refuses or hides the card for a journal-off `saf:` replace | T-S3-P8 (a) |
| M113 | mode `keep` proceeds after a failed `appendLink` | T-S3-P8 (c), existing `copy-failed` rows |
| M114 | `root-revoked` refusal mapped to the missing-folder text | T-S3-P6 |
| M115 | the verb wrapper maps `TreeErr::Unknown` to a code (`io`) | T-S3-R2 R2 legs, T-S3-R4 C4, T-S3-R6 D2 |
| M116 | 1 MiB preview refusal lifted for `saf:` | T-S3-P8 (d) |
| M117 | Android write body run through a join-error-to-`io` helper (as `saf::blocking`) | T-S3-R11 |
| M118 | tier sentence missing on a phone offer, or shown on desktop | T-S3-P7 render legs |
| M119 | `resolveHeld` ignores `writesOutstanding` | T-S3-P13 |
| M120 | a failed or malformed outstanding query read as 0 | T-S3-P13 (iii) |
| M121 (r4) | the mutating-call hold is not kept by the worker until the call ends: dropped at the caller's timeout (held in `call_mut`'s frame, or `bounded_with` drops it before `transport.call`). Taking it inside the worker closure is excluded by the `Held` parameter type (E4) | T-S3-R10 (`link.count() == 1` after the reply, on its own instance) |
| M122 | step-2 `Unknown` triggers a rollback | T-S3-R5 |
| M123 (r4) | Android `write` sends the `Uint8Array` (number-array path) | T-S3-P14 (i), (ii) |
| M124 (r4) | `prepare_write` fingerprints or size-checks the base64 text instead of the decoded bytes | T-S3-R13 (i) (fp differs from the raw call) and (iii) |
| M125 (r4) | the base64 decoder accepts an object with an extra key, or a non-standard (unpadded/URL-safe) string | T-S3-R13 (iv) |
| M126 (r4) | a mutating verb (e.g. `openWrite` or `deleteFile`) goes through `Link::call` instead of `call_mut` | T-S3-R10 per-verb legs |
| M127 (r4) | the command hold dropped before the body runs (not moved into the blocking closure) | T-S3-R12 (body observes 0) |

Mutants run in scratch copies under %TEMP% only.

## Device rows

Note 9 pool, synthetic data, Fold 7 never touched, never list user folders. Measure APK from the S3 head (the picker starts in `RisuSafSelftest`, MC-14134); fixtures pushed by adb; picker by `guard pick --confirm folder --folder RisuSafSelftest` or a maintainer tap; provider calls via CDP. Time bars are soft (recorded and reported); correctness bars are binding.

| Row | Steps | Pass | Stop / inconclusive |
|---|---|---|---|
| D-23 createDir probe (A10, before D-15) | measure self-test: createDir fresh name; exact collision; case-variant collision; adb removes the fixture dirs | fresh name returns exactly `<parent id>/<name>`; collisions recorded (id shape) | any other id shape for a fresh name -> STOP, re-plan the verb before D-15 |
| D-15 write + tier | create `new/sub/c.txt`, approve; on a later card tap "Allow file changes for this reply", then a second edit | card shows the in-place line; offer shows the tier sentence; bytes (adb sha256) equal; folders created; second edit runs without a card; Undo removes the file | wrong bytes, a suffixed name, any other file changed -> FAIL, stop |
| D-16 overwrite | replace `a.txt`, then `folder_edit` it; then delete a 6 MiB `big.bin` | in-place line; bytes equal; Undo restores the earlier sha256; `big.bin` card shows "No undo" and no in-place line, file deleted | line missing or bytes differ -> FAIL |
| D-17 conflict | adb rewrites `a.txt` between preview and approve; later adb edits a written file, then Undo | write answers changed, adb bytes kept; Undo lists the conflict; "restore anyway" saves the current bytes first | silent overwrite -> FAIL |
| D-18 undo (r4: legs e, f) | (a) move to a new dir, (b) in-folder rename, (c) delete; Undo each and (d) "Undo this reply". (e) adb pushes `m5.bin`, 5,242,880 bytes from a seeded PRNG (exactly the copy cap, `FOLDER_UNDO_BLOB_MAX`); the model moves it to `sub/`; Undo. (f) the same file pushed again as `d5.bin`; the model deletes it; Undo. For (e) and (f), record the time from the Undo tap to the step showing undone (CDP timestamps) and the JS heap after (CDP `Runtime.getHeapUsage`), and record that the `folder_write` argument was an object with the single key `bodyBase64` (a CDP `Runtime.evaluate` hook on `__TAURI_INTERNALS__.invoke` that logs only the argument's type and key names, never the bytes) | (a)-(d) each restored by sha256; no directory deleted. (e) and (f): the restored file's adb sha256 equals the pushed one; no renderer loss (`RendererLoss` absent from logcat); times recorded | any wrong sha256, missing file or renderer loss -> FAIL, STOP (plan-level: reroute the body). (e) or (f) taking over 60 s -> STOP and report to the maintainer with the time (soft bar) |
| D-19 kill and reload | (a) hold `before-open 20000`, approve a replace, `am force-stop` in the hold, relaunch; (b) the same with `after-half`; (c) hold `after-half`, tap Undo of a replace, force-stop, relaunch; (d) hold `before-open 20000`, approve a replace, CDP `Page.reload` in the hold | (a) file unchanged, nothing listed; (b) entry listed, Undo restores the pre sha256; (c) the pre or the model version is recoverable byte-exact through listed Undo entries; (d) demonstrates guard (a) only, not S3P21 (E1): after the reload the entry stays pending and unlisted while the hold lasts (CDP read of the index), the write then lands, and the entry resolves at the next write in that root or at the relaunch, after which it is listed and Undo restores the pre sha256 | kill or reload outside the hold (CDP log) -> INCONCLUSIVE, up to 3 runs; copy lost, entry missing or resolved `pre` during the hold -> FAIL, stop (plan-level) |
| D-20 revoke mid-write | hold `after-half`, `saf_measure_release` during the hold | answer exactly `verified:false`; entry listed; Undo disabled with the access-removed text; re-pick -> Undo works in the same launch | any definite code or `outcome-unknown` -> FAIL |
| D-21 caps remeasure (MC-13154) | DX: time of `appendLink` for a 5 MiB copy (delete of a 5 MiB file); journal bytes after 50 ops | recorded only | none |
| D-13 second-phone restore (S4) | full `.rtb` from phone 1 restored on a second Note 9 | "not bound on this device", journal hidden; re-pick binds and folder tools work | phone 2 unavailable -> OWED on #2592; data loss or binding without a pick -> FAIL, stop |
| D-22 Hybrid parity (S4) | D-15 first leg and D-16 first leg in a Hybrid chat | same results; MC-13156 copy shown | -> FAIL |

Tab S9 smoke (MC-15037; personal device, asked and approved; synthetic data only):
- Setup rules: identify the Tab S9 by model before any command (never an unidentified serial; the Fold 7 is never touched). Install the measure APK only if `adb install -r` succeeds without an uninstall; a signature mismatch means STOP and ask (never uninstall). adb creates and touches only `/sdcard/RisuSafSelftest` (no listing of any other path). The picker opens at that folder (MC-14134); if it shows any other folder, no screenshot is taken and the row stops for a maintainer tap.
- TS-1 write: D-15 first leg. Pass as D-15.
- TS-2 overwrite: D-16 first two legs. Pass as D-16.
- TS-3 cut-off write: D-19 (b). Pass as D-19 (b).
- Stop: any FAIL -> stop, record the Android version. All rows answering `verified:false` on correct bytes -> FAIL (the verify read path differs on Android 11+), plan-level. Afterwards adb removes `/sdcard/RisuSafSelftest`, and the measure APK stays only if the maintainer says so.

## Risks and trade-offs

- **Unverified settled done:** Undo at once (MC-13151); the conflict step shows the model's partial write as a change, worded by "restore anyway". The caps neither count nor evict pending entries (MC-15035), so stuck pending entries never push out an unverified write's copy. A done copy is still evictable like any done entry when non-pending entries exceed the caps (MC-8001).
- **Kill windows** leave unknown entries inert until the next launch.
- **Move crash between steps** leaves the file at `<to dir>/<old name>`; Undo rewrites the original from its copy; the stranded file stays (PR text).
- **Move across directories when `<to dir>/<old name>` exists** (E4): step 1 keeps the old name, so `write_move` answers `Exists` (`tree_write.rs:263-265`) and the move answers `changed` although the target name is free; desktop succeeds. Disclosed in the PR text and the wiki.
- **Stray empty directory** from an NFD/full-fold dir create stays (I-7); the definite `not-exact` stops model retries from adding `name (2)`.
- **No-copy overwrite (MC-15030):** reachable only with the undo journal off (unreadable or newer index); a cut-off write can leave the file damaged with no way back; the card says so.
- **Unflushed journal write (MC-15036, accepted):** on Android the journal is written through `writeChunked(key, bytes, true)` (`tauriDurableWrite.ts:72-73`, every body on Android). It syncs the file before the rename and reports a failed directory flush as `flushed:false` (`chunked_io.rs:8-12,179-191`; staged path `chunk_stage.rs:410`, test `:951`). `putKey` accepts `flushed:false` (`folderUndo.ts:187-193`, MC-9441). Residual for an in-place phone overwrite: a power cut at that moment and during the write can lose both the copy and the file content.
- **S3-I12 residual (r4 wording, E1):** the guard is sound under S3P21: an invoke the unloading page sent either never reaches Rust, or its command starts (and takes hold (a)) before the reloaded page's first resolution query, which runs only after the store and bindings load. S3P21 is unobserved and not traced in the WebView/IPC source; it is inferred from the boot cost of the reloaded page. The window is the IPC dispatch before the command future first runs, which includes the JSON parse of the body. With S3-I13 that parse is of one string of at most ~7 MB rather than a 5-million-element array, so the window is smaller than at r3. D-19 (d) demonstrates guard (a), not S3P21. A hung Kotlin call keeps resolution deferred for the process lifetime (fail safe: entries stay pending).
- **Body transport (r4):** base64 costs a 4/3 string plus one decode per write on both sides. For a 5 MiB restore that is a ~7 MB string, inside what Android journal chunks already carry (up to 8 MiB per chunk, ~10.7 MB strings, `tauriByteTransport.ts:67-72`). No chunking of `folder_write` is added: one body is at most 5 MiB, and chunking would add a temp-file protocol to the SAF path. The time and heap cost on the Note 9 is observed by D-18 (e)/(f), not measured on the host.
- **TOCTOU** between the fresh hash and `wt` (SZ §7, accepted); an app holding the file: provider-dependent, disclosed.
- **Security on `wt` is definite (MC-14130):** relies on the provider's permission check preceding the truncate (AOSP, recalled, ADV Uncertainty); D-20 observes only the after-open half.
- **Blast radius:** writes ask unless the file-changes tier covers them (MC-15034); the tier requires an Undo copy (`keep`, `folderTier.ts:99-106`), and its offer on a phone card carries the in-place sentence. Rule W keeps the copy whenever bytes may have changed.
- **Android 11+:** the Tab S9 smoke covers three rows only; other rows are Note 9 (Android 10) evidence; the docs say so.

### Expensive to reverse (senior-advisor challenge done; ADV amendments applied)

1. Rule W and unverified-as-done. 2. `WriteFail` entry (now additive wrappers). 3. Write advertising for `saf:`, incl. journal-off overwrites. 4. Caps semantics (ruled). 5. Kotlin `createDir` in the S1b primitive. 6. S3-I12 query in `resolveHeld` (cheap to reverse; fail-safe direction). r4 adds nothing expensive: the `{ bodyBase64 }` form is wire-only and the counter injection is internal.

## Finding dispositions

| Item | Disposition |
|---|---|
| G1R2 G2-F1 | ADDRESSED by closure (b), with closure (a)'s device leg as confirmation: S3a.1 body transport, S3b 2, S3-I13, acceptance 16, T-S3-R13, T-S3-P14 (RR), T-S3-P15, M123-M125, `FolderWriteFake` decode, D-18 (e)/(f), Risks "Body transport", premises S3P28-S3P31. (b) checked sound against source: headers travel independently of the payload type (tauri 2.12.7 `ipc/protocol.rs` `Message.payload: serde_json::Value`, `options.headers`); a string field in an object payload is serialized as a string (`process-ipc-message-fn.js` replacer converts only `Map`, `Uint8Array`, `ArrayBuffer` and IPC-key objects); `decode_chunk` is the existing standard-base64 decoder with an 8 MiB cap; the fingerprint is taken over decoded bytes. No fallback to (a) needed |
| G1R2 G2-F2 | ADDRESSED: S3a.1 `Outstanding`/`Held`, `Link::with_outstanding`, `call_mut`, `bounded_with`, `settle_write_with(.., hold, ..)`; S3-I12; T-S3-R10/R12 on own instances; M121 (re-scoped), M126, M127. The global-mutex alternative was not used |
| G1R2 E1 | ADDRESSED: Risks "S3-I12 residual", premise S3P21, D-19 (d) pass text, S4 4 PR text |
| G1R2 E2 | ADDRESSED: acceptance 15, D-19 (d) pass text |
| G1R2 E3 | ADDRESSED: S3-I9 wording |
| G1R2 E4 | ADDRESSED: S3a.1 (b) construction before `spawn_blocking`, `Held` by value; M121 wording |
| G1R2 non-blocking: required `writesOutstanding` | ADDRESSED (taken): S3b 2 |
| G1R2 non-blocking: resolve only where pending | NOT TAKEN (not required; reorders `resolveHeld` beyond the narrow fix); Open items 5 |
| G1R2 non-blocking: retry at panel open | NOT TAKEN (adds provider I/O and lock use at panel open; not trivial); Open items 5 |
| G1 F1 | ADDRESSED: S3a.2 phases/types, S3a.3 table, S3-I1, T-S3-R2/R4/R5/R6/R9, M96/M97/M115; premise S3P22 corrected (Security is definite, Refused is NotFound, only Timeout/Malformed/other kinds are `Unknown`) |
| G1 F2 | ADDRESSED: requirements 2, S3a.3 step 1, acceptance 12, T-S3-P8 (a)/(d), M112/M116, D-16 leg 3 (delete 6 MiB), D-21, S3P19, Risks, S4 docs |
| G1 F3 / Q1 | ADDRESSED per MC-15034: S3b 5, S3-I10, T-S3-P7, T-S3-P11, M118, D-15, Risks "Blast radius", new key |
| G1 F4 | ADDRESSED: table rows R3/R4, S3a.2 post step, T-S3-R9, M97, D-20, acceptance 7 |
| G1 F5 / Q2 | ADDRESSED by closure (a): S3a.1 outstanding count, S3b 2-3, S3-I12, T-S3-R10/R12/P13, M119-M121, D-19 (d), Risks residual. Q2 not needed |
| G1 E1 | ADDRESSED: S3-I3, `flushed` = sync Ok |
| G1 E2 | ADDRESSED: S3b 6, T-S3-P6 render leg |
| G1 E3 | ADDRESSED: S3a.1 wrappers (A4) |
| G1 E4 | ADDRESSED: Risks, PR text, wiki |
| G1 E5 | ADDRESSED: S3b 8, T-S3-P12 |
| G1 non-blocking: createDir stray | ADDRESSED: row P2 `not-exact` |
| G1 non-blocking: D-21 | ADDRESSED: delete of a 5 MiB file |
| ADV A1 | ADDRESSED: S3a.3 table, S3-I1 |
| ADV A2 | ADDRESSED as F2; 1 MiB refusal kept; maintainer to be informed (Open items) |
| ADV A3 | ADDRESSED: S3a.2 types, `tree_err_code` comment, T-S3-R11, M117; T-S3-P3 empty pre-image leg |
| ADV A4 | ADDRESSED: S3a.1 |
| ADV A5 | ADDRESSED per MC-15035: S3b 7, S3-I9, T-S3-P9, M111 |
| ADV A6 | ADDRESSED per MC-15036: S3P16 traced, Risks residual |
| ADV A7 | ADDRESSED: S3-I11, Kotlin comment, handoff note, T-S3-R10 |
| ADV A8 | ADDRESSED: T-S3-P10 A8 leg, D-19 (c) |
| ADV A9 | ADDRESSED per MC-15037: Tab S9 smoke |
| ADV A10 | ADDRESSED: D-23, rows P1-P4, handoff #410 note |

No finding is REBUTTED in r4.

## Premises

| Id | Premise | Status | Source |
|---|---|---|---|
| S3P1 | `tree_err_code(Unknown)` is `Io` | REOPENED (r3) | `tree_io.rs:70-83` |
| S3P2 | Page treats any wire code as definite; non-codes as unknown | REOPENED (r3) | `folderBackend.ts:142-144,304-318` |
| S3P3 | `writeHeld` order; code removes; unknown keeps | REOPENED (r3) | `folderUndo.ts:526-612` |
| S3P4 | `outcome-unknown` is a non-code from the record; `settle` takes `FResult` bodies | REOPENED (r3; `settle_write` re-read r4) | `write_record.rs:20-22,59-74,116-146`; `commands.rs:714-727` |
| S3P5 | Android write commands answer `folder-unsupported` | REOPENED (r4) | `commands.rs:678-709,752-796` |
| S3P6 | Boot resolves only bound roots with pending entries; caps run before resolution | REOPENED (r3) | `folderUndo.ts:1296-1344` |
| S3P7 | Verdicts and abort codes; `resolveHeld` never throws, any return leaves `resolved` unset; callers are `writeHeld` and boot only | REOPENED (r3; G1R2 confirmed callers) | `folderUndo.ts:361,402-483,532,1342` |
| S3P8 | `observePaths`/`refusalOfCode` mishandle `root-revoked` | INHERITED (G1, G1R2 checked) | `folderUndo.ts:765-772,811-816` |
| S3P9 | `selectCaps` counts pending entries and evicts the pending tier; base test asserts it | REOPENED (r3) | `folderUndoPlan.ts:527-556`; `folderUndoPlan.test.ts:379-384` |
| S3P10 | Card undo line renders "No undo" for `none`; file-changes note renders on offers | REOPENED (r3) | `ToolApprovalPrompt.svelte:54,103,119-131` |
| S3P11 | `saf:` gets read tools only | INHERITED (G1 checked) | `advertisedFor.ts:59-61` |
| S3P12 | Desktop replace is temp + rename | REOPENED (r1) | `write.rs:414-432` |
| S3P13 | `SafFolderFs` caches listings per call; `gone()` records the first loss | REOPENED (r3) | `saf_tree/folder_fs.rs:70-115,203-221` |
| S3P14 | Preview cap 1 MiB for write/edit; copy and write caps 5 MiB | REOPENED (r3; `PER_FILE_MAX` re-read r4) | `folderGate.ts:74,223-225,253-255`; `folderUndoPlan.ts:13`; `walk.rs:23`; `write.rs:33` |
| S3P15 | S1b verb contracts | INHERITED FROM S1B / MC-14130 | S1B §2-§3; MC-14130 |
| S3P16 | The Android journal write syncs the file before the rename; a failed dir flush answers `flushed:false` | REOPENED (r3) | `tauriDurableWrite.ts:11-24,50-54,72-73`; `chunked_io.rs:8-12,179-191`; `chunk_stage.rs:410,951`; route `tauriFilesStore.ts:198-207` INHERITED (G1 checked) |
| S3P17 | externalstorage is case-insensitive; a taken dir name makes `name (1)` | INHERITED FROM SIZING (files); directories checked by D-23 | SZ §4.2 |
| S3P18 | `wt` + sync gives exact size on the Note 9 | INHERITED (MC-14132, P-4) | |
| S3P19 | Gate: `no-copy` only for delete/move over the copy cap; `off` only for a disabled journal; replace is `keep` or `off` | REOPENED (r3) | `folderGate.ts:262-294` |
| S3P20 | User docs say Android has no folder tools | REOPENED (r2) | `docs/wiki/Hybrid-Folder-Tools.md:5,97,106` |
| S3P21 | An invoke of an unloading page reaches its command (and hold (a)) before the reloaded page's resolution query, or never | INFERRED, UNOBSERVED (r4, E1): not traced in WebView/IPC source and not observed by any row (D-19 (d) demonstrates guard (a) only); inferred from the reloaded page's boot cost | - |
| S3P22 | S1b answers: `settle_mutation` gives Security -> Revoked/Denied, Refused -> NotFound, IsDirectory -> IsDir, Timeout/Malformed -> Unknown, other Kotlin -> listing proof or Unknown; `wt` and create have no listing; create stray -> delete then `Exists`; open after create fails -> delete then `Io` | REOPENED (r3; G1R2 checked row by row) | `tree_write.rs:107-125,165-213,254-313`; MC-14130 |
| S3P23 | Tier eligibility ignores the canon; tier turned on only from card buttons; rows per root key | REOPENED (r3) | `folderTier.ts:99-106`; `toolAuthorize.ts:639-697`; `ToolApprovalPrompt.svelte:119-131`; `WorkspaceToolGrants.svelte:1-60` (lists/revokes; read partially) |
| S3P24 | Pending entries are not listed and stay in `inFlight` for the launch | INHERITED (G1 checked) | `folderUndo.ts:568,605-606,674-689` |
| S3P25 | One FIFO Kotlin worker; Rust waits at most `CALL_WAIT` and the call may still complete | REOPENED (r3; `bounded` re-read r4) | `SafTreePlugin.kt:19-26,118`; `plugin.rs:58-104` |
| S3P26 | `saf::blocking` maps a join error to `Code::Io` | REOPENED (r3) | `plugin.rs:537-549` |
| S3P27 | Undo restore is a journaled write; `ok` settles done and continues; unknown stops | REOPENED (r3; G1R2 confirmed) | `folderUndo.ts:1103-1171` |
| S3P28 | On Android a `Uint8Array` invoke argument crosses as a JSON number array; an object payload is JSON with strings kept as strings; request headers travel in `options.headers` independent of the payload type | REOPENED (r4) | tauri 2.12.7 (`Cargo.lock` pin per G1R2) `scripts/process-ipc-message-fn.js:7-44`; `src/ipc/protocol.rs:231-307` (`Message.payload: serde_json::Value`, `headers: options.headers.0`); repo statement `tauriByteTransport.ts:39-41` |
| S3P29 | `folder_write` decodes its body with `decode_body` (raw or byte array only), then checks `size` and fingerprints the decoded bytes; raw and array bodies of the same bytes are already one call (E13) | REOPENED (r4) | `commands.rs:678-696,752-756`; `durable_write.rs:470-486`; `write_tests.rs:1095-1120` |
| S3P30 | `chunked_io::decode_chunk` is `pub(crate)`, decodes standard padded base64 and refuses an encoded length over the 8 MiB cap before decoding; the page's `bytesToBase64` emits the standard alphabet with `=` padding; `isAndroidTransport` is already imported by the folder modules | REOPENED (r4) | `chunked_io.rs:25-26,49-60`; `tauriByteTransport.ts:124-127,164-209`; `folderUndo.ts:3`; `folderConsent.ts:4` |
| S3P31 | Android journal chunks already carry up to 8 MiB per base64 call on the Note 9 (the envelope the `folder_write` body now joins) | REOPENED (constants, r4); field use INHERITED (MC-15036 trace, `tauriDurableWrite.ts:66-73`) | `tauriByteTransport.ts:67-72,144-147`; `lib.rs:127-164` |
| S3P32 | `FolderWriteFake` accepts only a `Uint8Array` `folder_write` body; Android-wire rig suites exist | REOPENED (r4) | `folderWriteFake.ts:332-341`; `folderUndoRig.ts:146-153`; `folderUndoHooks.test.ts:87` |
| S3P33 | `Link::new` is constructed at two production sites, in the self-test and in test helpers; `bounded` is called directly only by `Link::call` and `tests_plugin.rs` | REOPENED (r4, grep `Link::new\(` and `bounded\(` over `src-tauri/src`: 8 `Link::new` sites, 6 direct `bounded(` test calls plus `Link::call`; COMPLETE for that query) | `plugin.rs:114-124,474,608`; `selftest.rs:126`; `fake_provider.rs:491`; `tests_plugin.rs:375-425,802-894` |

## Open items

1. No open product questions.
2. Inform only (ADV A2): MC-15030's "file over the 5 MiB copy limit" leg does not apply to overwrites, which the gate caps at 1 MiB; it applies to delete/move, which take no in-place line. If recorded, as a note under MC-15030 in the PR's `Agents/mc/saf3.md` (a correction, not a new decision).
3. Review routing: opus-reviewer for Gate 1 r3 and Gate 2 (durability/commit order incl. S3-I12, persisted GC S3-I9; the body-transport change touches the write path's input decode, not the commit order).
4. D-18 (e)/(f) invoke-argument evidence: the device runner records only the argument's type and key names, never the bytes (synthetic data anyway).
5. Not taken from G1R2's non-blocking list, candidates for a follow-up if the maintainer wants them (no decision proposed): resolve only where something is pending (saves per-write round trips under concurrent writes in other roots), and retry resolution when the Undo panel opens (Undo for a reloaded-page entry without a relaunch). Neither affects correctness; both keep the fail-safe direction.
6. Artifacts: this file only (`%TEMP%\risu-b715\saf3\S3_PLAN.md`, r3 overwritten in place as briefed). No repository writes, no git or index operations, no scratch copies.

## Gate 1 r3 editorial dispositions (orchestrator, 2026-12-22; Gate 1 r3 [EDITORIAL], `S3_GATE1_r3.md`)

These override the plan text above where they differ.

- **N1 (applied):** D-18 (e)/(f) do not hook `__TAURI_INTERNALS__.invoke` (non-writable in tauri 2.12.7). The argument shape is evidenced by T-S3-P14. On the device, an optional session-scoped wrap of `JSON.stringify` may log the payload key names when `cmd` is `folder_write`; if the wrap does not install, the row records "not observed", never a pass. The binding pass criteria stay sha256 equality, recorded time and no renderer loss.
- **N2 (applied):** T-S3-R13 (iv) gains two legs: `"-_-_"` -> `invalid`; bytes `[0xfb, 0xef, 0xff]` encoded `"++//"` decode exactly. These kill M125's URL-safe arm.
- **N3 (applied):** S3P33 counts 9 `Link::new` sites (`plugin.rs` 2, `selftest.rs` 1, `fake_provider.rs` 1, `tests_plugin.rs` 5); the signature is unchanged.
- **N4 (applied):** `FolderWriteFake.decide` accepts only canonical standard padded base64 (re-encode the decoded bytes and compare; a mismatch is `invalid`), matching `decode_chunk`.

## Final en.ts wording (orchestrator, `ui-copy` skill, 2026-12-22; overrides the drafts in S3b)

- `toolApprovalInPlaceWrite`: "This file is overwritten in place. If the write is interrupted, the file may be left incomplete."
- `toolApprovalFileChangesInPlaceNote`: "On this phone, files are overwritten in place. If a write is interrupted, use Undo to restore the earlier version."
- `utility.workspaces.folderWriteUnverified`: "Couldn't verify that a file was written correctly. Use Undo to restore the earlier version."
- `utility.workspaces.folderUndoAccessRemoved`: "Folder access was removed. Pick the folder again to undo."

The model-facing unverified text (English only) reads: "The file was written but couldn't be verified. Undo can restore the earlier version." (second sentence left out when the journal is off).

## Implementation amendment (orchestrator, 2026-12-22)

- **AM-1 (folded precheck without NFC):** no NFC crate is a direct dependency, and adding one would change `Cargo.lock` (release builds and `--locked` checks). The folded precheck in S3a.2 uses `str::to_lowercase` only. NFD/NFC variants are still answered definitively by the stray rule (`create_dir_exact` stray -> `not-exact` with no delete; `create_exact` stray file -> `changed`). The stray-empty-directory known limitation now also covers NFC/NFD variants.
- **AM-2 (caps after settle, durability-neutral):** with pending entries no longer counted (MC-15035), `capsLink` run at append time sees the new entry as pending, so the index stays one over the caps after the write settles. `writeHeld` and `runAction` also run `capsLink` once `doneLink` succeeds; the append-time call stays. A kill between `doneLink` and that call leaves the index one over the caps until the next write, which is harmless (no copy is lost; the next caps pass trims the oldest `done`). Existing caps rows in `folderUndoJournal`, `folderUndoChain` and `folderUndoGrant` stay unchanged.
- **AM-3 (E2 fallback only):** no Undo section holds `root-revoked` knowledge today (the workspace manager shows only not-found and not-bound states), so the disabled form has nothing to key on; the on-tap refusal with `folderUndoAccessRemoved` is the implemented form, as E2 allows.
- **AM-4:** `verified` is present on the wire and page results only when `false` (absent means verified), so existing success rows stay byte-identical.
- **AM-5 (Gate 2 r1 finding 1, plan-level correction of S3b item 8):** on Android the destination hash of a case variant answers `not-found` (the SAF read path matches listing names exactly), so the case-only text keyed on `not-exact` never fires. On a `saf:` canon the gate detects a case-only move itself, before the destination hash: same directory, `to !== rel`, `to.toLowerCase() === rel.toLowerCase()`, answering FOLDER_CASE_ONLY_RENAME_TEXT with no card. T-S3-P12 runs on a phone rig configured like the SAF read path (no `insensitive`). Desktop is unchanged.
