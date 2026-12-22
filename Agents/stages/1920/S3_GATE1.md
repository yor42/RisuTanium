[REJECT]

# Gate 1 r1: #2591 (#1920 S3) + #2592 (S4) plan r2, SAF folder writes and undo

Reviewer: opus-reviewer, [workflow-dispatch:saf3-g1-1]. Plan: `.claude/worktrees/saf3/Agents/stages/1920/S3_PLAN.md` (designer r2, untracked in the worktree). Snapshot: worktree `saf3` at 7b9454ab6. The only changes are the untracked `Agents/mc/saf3.md` and `S3_PLAN.md`, so the source read is exactly 7b9454ab6. Changed critical contracts: durability/commit order (Rule W, commit table S3a.3) and the persisted GC of the journal (S3-I9, MC-15032).

## Summary

The core mechanism is sound, and I verified it against source:
- An unknown outcome stays off the wire-code channel.
- `unverified` settles as done.
- The pending entry and its copy are durable before the native call.
- The caps keep pending entries.

The premises S3P1-S3P11, S3P13, S3P14 and S3P16 hold. Five SUBSTANTIVE findings block readiness:

1. **F1:** Rule W (S3-I1), its debug assertion and M97 contradict the plan's own required tests and the S1b verbs. The plan answers definite codes after a mutating call in create, move, delete and the `wt` refusal row. A coder cannot satisfy both.
2. **F2:** The "over 5 MiB, no-copy replace" path is unreachable. The gate refuses any write or edit of a file over 1 MiB. T-S3-P8(a) cannot pass, D-16's third leg FAILs by its own stop rule, and acceptance 12, S3P19 and the S4 docs text are wrong.
3. **F3:** The plan says "every write asks", but the file-changes tier (#2411) runs eligible `saf:` workspace writes without a card. So MC-13151's card disclosure is skipped for them. A product choice is missing (Maintainer question Q1).
4. **F4:** The D-20 and acceptance 7 pass criteria ("re-pick -> Undo works") cannot be met on the `outcome-unknown` branch: pending entries are never listed and stay in flight for the launch. The Rust mapping of a recheck failure after `issued` is also left as "unknown or unverified".
5. **F5:** The commit-order analysis covers process death only. On Android a restore or import reloads the page in the same process. A Rust write still running then, or a timed-out Kotlin `wt` call still pending in the worker, can be resolved `pre` by the new page's boot pass. That pass deletes the only copy before the late truncation lands.

No previous-round rebuttals (first verdict on this plan).

## Findings

### F1 SUBSTANTIVE: defect, fix-in-this-PR. Rule W contradicts the required tests and the S1b verbs

- **Governing contract:** durability/commit order. A definite code removes the entry and its copy (`folderUndo.ts:608-611`). It must be answered only when the target is proven unchanged.
- **Plan text:**
  - Rule W: "once a mutating provider call has been issued, the only answers are verified success, `unverified` or `outcome-unknown`; never a definite code."
  - S3a.2 Error map: "a debug assertion that `tree_err_code` is never applied to a post-`issued` result."
  - M97: "`Revoked` after `issued` answered `root-revoked`".
- **Required tests in the same plan that need a definite code after a mutating call:**
  - **T-S3-R4, "file stray -> `changed`".** `create_exact` is issued after `issued=true` (S3a.2 Create). The stray path deletes the stray, then answers `Exists`, so a definite `changed` (`tree_write.rs:179-185`). S1b's open failure after the create deletes the empty document and answers `TreeErr::Io` (`tree_write.rs:191-194`), so a definite `io`. The plan does not say which answer the create path gives there.
  - **T-S3-R5.** PLAN r4 N2: "on a step-2 failure, `move_into(dst_dir, name, src_dir)` and answer step 2's code". That is a definite code after two mutating calls (`PLAN.md:82`, T-S3c (i)).
  - **T-S3-R6, "post-call failure with source listed -> `io`".** This comes from `settle_mutation`'s post-call check `Ok(true) => TreeErr::Io` (`tree_write.rs:117-121`, `:310-313`).
  - **T-S3-R2, "wt `refused` pre-call -> definite".** `issued` is set before `open_write(Replace)`. The `TreeErr` that comes back cannot tell `Refused` (`tree_write.rs:115`, NotFound) apart from the `row_of` query inside `write_open` (`:200`, before the call) or from a post-call failure. No mechanism is specified that would let the body answer definite here and Unknown elsewhere.
- **Premise misstatement:** "`open_write(Replace)` (S1B: failure -> `Unknown` with no state check)" is not what S1b does. `settle_mutation` answers `Security` with `self.fail(error)`, which is Revoked or Denied, with no state check. It answers `Refused` with NotFound and `IsDirectory` with IsDir (`tree_write.rs:114-116`). Only Timeout, Malformed and other Kotlin kinds give `Unknown` (`:113`, `:122`).
- **Predicted outcome:** two cases.
  - A coder who follows Rule W and the assertion makes R4, R5 and R6 fail, or panics in debug tests.
  - A coder who follows the tests ships S3-I1 as stated-but-false, and a later change has no exact rule to keep.
- **Safety check (reasoning):** each definite answer named above is safe on its own. Each comes from an S1b verb that proves the pre-state (stray of length 0 removed, rollback completed, source still listed) or from a refusal before any provider call. The defect is the contract statement, not a data-loss path. Two answers have no proof:
  - A post-call `Security` answer (Revoked or Denied) on `create_file`, `rename`, `move` and `delete`.
  - Any `Revoked` or `Missing` from the post-call state check, which `settle_mutation` turns into `Unknown` (`:120`) and is fine.
  For the post-call `Security` answer the plan must say whether Rule W maps it to Unknown (M97 implies yes) or keeps S1b's answer.
- **Closure (testable):** S3-I1, the error map, the debug assertion and M97 state one rule that the tests then match. Suggested rule:
  - **(a) Replace:** after the `wt` call is issued, only Flushed, Written{verified:false} or Unknown. Each failure variant of `open_write` (row_of before the call, Refused, Security, Timeout, Malformed, other) gets a named answer, and T-S3-R2's rows match.
  - **(b) Create, move, delete:** a definite code only where the S1b verb proves the pre-state (list the cases: stray removed, open failure with the empty document removed, rollback done, source still listed). Every other post-call `TreeErr`, Security included, is Unknown.
  - **(c) The assertion:** it applies to (a) only.
- **Structural suggestion (advisory):** make the replace body after the open return an enum `{Verified, Unverified}` with no error type. Then (a) holds by construction, and the debug assertion and M96/M97 for replace become type checks.

### F2 SUBSTANTIVE: verification-gap, fix-in-this-PR. A replace over 5 MiB with no copy cannot happen; T-S3-P8(a), D-16 and acceptance 12 cannot pass as written

- **Governing contract:** MC-15030 as applied to a `saf:` replace.
- **What the plan says:** S3P19 and S3a.3 step 1 say "<= 5 MiB; larger -> mode `no-copy`, `folderGate.ts:271-294`". Acceptance 12 says "A phone file over 5 MiB ... is replaced after a card showing 'No undo'".
- **What the source does:**
  - `PREVIEW_TEXT_MAX = 1024 * 1024` (`folderGate.ts:74`).
  - For `folder_write` and `folder_edit` on an existing file, `if (hashed.size > PREVIEW_TEXT_MAX) return errorStop(FOLDER_TOO_LARGE_TEXT)` (`folderGate.ts:223-225`). The new bytes are capped the same way (`:253-255`).
  - `noCopy = true` is set only on the delete/move branch (`folderGate.ts:262-280`).
  - So a replace or edit always has a pre-image of at most 1 MiB. On a `saf:` replace, mode `no-copy` never occurs. MC-15030's no-undo replace happens only when the journal is `off` (`folderJournalStatus` disabled, `:293-294`).
- **Predicted outcome:**
  - T-S3-P8(a) ("gate ... with a 6 MiB `saf:` file: card returned (no refusal), binding undo `no-copy`") gets `FOLDER_TOO_LARGE_TEXT`, so the test as specified fails.
  - D-16's third leg ("replace a 6 MiB `big.txt` ... the write lands"; "`big.txt` refused -> FAIL") FAILs on correct code and stops the device session for nothing.
  - The S4 docs bullet "'No undo' for a phone file over 5 MiB" would document a replace path that does not exist. It is true only for delete/move over 5 MiB, and those take no in-place line.
  - M112 can be reached only through journal `off`.
- **Affected scope:** S3a.3 step 1, S3P19, acceptance 12, T-S3-P8(a), M112, D-16, S4 docs item 2 and D-21's "5 MiB copy" (reachable only through a delete or move).
- **Closure (testable):**
  - Retarget T-S3-P8(a) and D-16 leg 3 to a `saf:` replace with the journal `off` (unreadable or newer index). Or drop the leg and add a delete/move over 5 MiB row that shows "No undo" and no in-place line.
  - Correct S3P19, acceptance 12 and the docs text.
  - Optionally add a CG asserting that a `saf:` write over 1 MiB is refused `too-large`.
  - The MC-15030 record can stay as is: its journal-off case is still live. The PR's own records may add a one-line correction that the over-limit replace case is not reachable.

### F3 SUBSTANTIVE: verification-gap, fix-in-this-PR, Maintainer question Q1. "Every write asks" is false: the file-changes tier covers `saf:` in-place writes with no card

- **Governing contract:** MC-13151: "An interrupted write can leave a partial file; the approval card says so and Undo restores it". The plan carries this as S3-I10, acceptance 2, and the Risks line "Hidden blast radius ... every write asks (MC-7191 class gate unchanged)".
- **Reachable state:**
  - `folderTierEligible` covers any workspace (`target.kind === 'root'`) change of class `folder-write` with `undo === 'keep'` and nothing runnable (`folderTier.ts:99-106`).
  - `toolAuthorize.ts:640-697` then runs it with no card, through a saved tier row or this reply's allowance. Nothing excludes a `saf:` canon.
  - Once S3 advertises writes for `saf:` (S3b item 1), every eligible create, replace or edit on the phone runs card-less once the user has a tier row or a reply allowance. The in-place line never shows.
- **Expected vs predicted:** the plan says every `saf:` create/replace card shows the in-place line, which is right for card-shown writes. But the plan neither says nor tests what happens to tier-covered `saf:` writes. Its Risks section claims they do not exist.
- **Why it matters for this contract:** the tier requires `keep`, so the copy is durable before the call. A cut-off write stays recoverable, and data safety is not reduced. What is skipped is the disclosure MC-13151 tied to the card. Whether the tier should cover in-place phone writes is a product choice no ruling settles; MC-13151, MC-15030 and #2411 predate Android writes.
- **Closure:**
  - The plan states the behaviour: either the tier covers `saf:` writes (disclosure moved, for example to the tier's offer card or settings text), or `saf:` writes keep their card.
  - It adds a test on `folderTierEligible`/`toolAuthorize` for a `saf:` root target.
  - It corrects the Risks line.
  - If the maintainer is asked, record the answer as an MC entry in `Agents/mc/saf3.md`.

### F4 SUBSTANTIVE: verification-gap, fix-in-this-PR. The D-20 and acceptance 7 pass criteria cannot be met on the `outcome-unknown` branch, and the post-`issued` recheck mapping is unspecified

- **Governing contract:** S3-I8/MC-15031, and boot resolution S3P6/S3P7.
- **Facts:**
  - `listFolderUndo` lists only `done` entries (`folderUndo.ts:674`, `:686-689`, `entry.state !== 'done'` skipped).
  - An `outcome-unknown` entry stays in `inFlight` for the whole launch (`:568`, `:605-606`), and `resolveHeld` never touches in-flight entries (`:427`).
  - After a re-pick in the same launch, the entry therefore stays unlisted, with no Undo. It resolves only at the next launch (boot, `:1331-1344`) or at the next write in that root after a relaunch.
- **Plan text:**
  - D-20 pass: "answer is unknown or unverified ... Undo refused with the access-removed text; re-pick -> Undo works".
  - Acceptance 7: "Undo is refused ... until a re-pick, then works".
  - S3a.2: "After `issued`: a `gone()` loss, a recheck failure or any `TreeErr` becomes `Unknown` or `Unverified` per Rule W". It does not say which.
  - T-S3-R9 accepts either.
- **Predicted outcome:** D-20 holds `after-half`, then releases. The fd stays valid, so write and sync likely succeed, and the verify `stat` or the recheck then meets the revoke. If the coder maps that to Unknown, the entry is pending and unlisted: no access-removed refusal is shown for it, and "re-pick -> Undo works" fails until a relaunch. The row FAILs, or is judged loosely, on behaviour the plan allows.
- **Closure:**
  - Specify the answer: once the `wt` open returned Ok, there is no outstanding provider call, so any later failure, recheck failure or `gone()` answers `Written{verified:false}`. That is safe: the entry is done and its copy kept.
  - Make T-S3-R9 assert exactly that.
  - Or keep Unknown and amend D-20 and acceptance 7 to "re-pick, relaunch, Undo works", with the in-launch state stated.

### F5 SUBSTANTIVE: verification-gap, fix-in-this-PR. A page reload in the same process can resolve an entry `pre` while a native `wt` is still to land

- **Governing contract:** durability/commit order. The brief's failure class is "the page deletes the only good copy". The commit table (S3a.3) and S3-I2 reason only about "killed", meaning process death.
- **Reachable state:**
  1. On Android, `reloadAfterRestore` reloads the page, not the process (`src/ts/drive/restoreReload.ts:13-21`). The renderer-chunk retry also calls `location.reload()` (`src/ts/parser/rendererChunk.svelte.ts:32`). Rust and Kotlin keep running across these reloads. Renderer loss is not a case: it always ends the process (`RendererLoss.kt` `runRendererLoss` finally `exitProcess`).
  2. `bounded()` keeps the Kotlin call running on its worker after `CALL_WAIT` (30 s) expires (`saf_tree/plugin.rs:59`, `:93-103`). A timed-out `wt` open can therefore truncate after Rust has answered `outcome-unknown`.
  3. The new page's `folderJournalAtBoot` starts with an empty `inFlight`. It resolves every pending entry of a bound root (`folderUndo.ts:1331-1344` -> `resolveHeld` `:424-466`). If the file still equals `preHash`, the verdict is `pre`, and the entry and its blob are removed (`:457-466`).
- **Predicted outcome:** the user reloads the page (restore, import or chunk retry) while a write's Rust body is between the check and the open, or while a timed-out `wt` is still queued in Kotlin. The boot pass drops the copy, then the truncation and partial or no write land. The file is left damaged with no Undo. Desktop does not share this exposure in the restore path, because `reloadAfterRestore` relaunches the process there.
- **Reachability:** the mechanism is traced from source, but how often it happens is UNCERTAIN. One observation is needed: whether a restore, import or chunk retry can reload while a Utility/Hybrid folder write is dispatched. MC-13104 lets a dispatched call complete, but I did not trace whether `reloadAfterRestore` waits for it.
- **Closure:** the plan names this state in S3a.3 and either:
  - (a) adds a guard with a test, for example native state that counts outstanding mutating tree calls (WRITE_RECORD in-flight tokens plus Kotlin calls past their wait) with a page query, where the boot pass skips resolution while any are outstanding; or
  - (b) records it as a known limitation the maintainer accepts. That is an always-ask item, since a phone file can be damaged with no copy.

### E1 EDITORIAL. S3-I3 wording

"a success reply is sent only after the verify read matched size and hash" conflicts with `Written{flushed:true, verified:false}`, which is success-shaped on the page (`ok:true`). Reword it as "a reply with `verified:true` (or `Flushed`) only after ...". Also consider `flushed:false` when `sync` itself failed, so the flag keeps its desktop meaning. The journal ignores `flushed`, so nothing else changes.

### E2 EDITORIAL. Undo panel disabled versus refused on tap

MC-13158(3) says Undo is "disabled with 'folder access was removed...'" while the grant is gone. S3b item 6 leaves "disabled where known, else on tap" to the coder. State that the disabled form is required wherever the section already knows `root-revoked`, with the on-tap refusal as the fallback.

### E3 EDITORIAL. "every existing row passes unchanged" for the `WriteFail` change

The test call sites pass closures returning `FResult` to `settle`/`settle_write`: `write_tests.rs:218-233`, `:859-1027`, `:1075` and `grant_tests.rs:259`. They will not compile against `FnOnce() -> Result<WriteReply, WriteFail>` without edits. Only the assertions are unchanged. To keep the CG call sites byte-identical, take `impl FnOnce() -> Result<WriteReply, E>` with `E: Into<WriteFail>`. Otherwise say that the call sites change mechanically.

### E4 EDITORIAL (known-limitation). Move across directories when the old name is taken in the target directory

Step 1 `move_into` keeps the old name. `write_move` refuses with `Exists` when `<to dir>/<old name>` is listed (`tree_write.rs:263-265`). So `a/x.txt -> b/y.txt` answers `changed` when `b/x.txt` exists, although the target name is free; desktop succeeds. Disclose it (PR text or model text) or name it in Risks.

### E5 EDITORIAL. The case-only rename text may never be reached

The gate refuses a move whose destination hash answers `not-exact` before any native call (`folderGate.ts:282-284`). If the Android hash of `A.txt` beside `a.txt` answers `not-exact` (fold policy), the case-only rename never reaches `folder_move`, and the new text sits on a dead path. Point the coder to check which answer the gate path gives, and attach the text there.

## Maintainer questions

- **Q1 (from F3):** should the file-changes tier (#2411: saved row or "this reply") cover in-place writes to a folder on the phone? Options: (a) yes, with the in-place disclosure moved to where the tier is turned on; (b) no, `saf:` creates, replaces and edits always show their card; (c) "Not in this ticket, build later".
- **Q2 (only if F5 is closed by option (b)):** accept as a known limitation that a page reload during a phone folder write (restore, import, renderer-chunk retry) can leave the file damaged with no Undo?

## Non-blocking improvements

- **`create_dir_exact` stray -> `Unknown`.** The target file is untouched and a create keeps no copy, so a definite `not-exact` is safe. It would also stop a model retry from making `name (2)`, `name (3)` and so on. Each retry passes the same folded precheck that missed the variant. Benefit: fewer stray directories and clearer model text. Cost: one more mapping row.
- **D-21:** the 5 MiB copy timing can only come from a delete or move (F2). Name the operation.

## Checks of the briefed items (what I verified)

| Item | Result | Evidence |
|---|---|---|
| `tree_err_code(Unknown) -> Io` | CONFIRMED | `tree_io.rs:71-83` (`Unknown \| Io => Code::Io`). `map_kotlin_error` also maps `Uncertain` to `Io` (`:64`). `settle_mutation` does not use it. |
| Page treats every wire code as definite; non-codes as unknown | CONFIRMED | `folderBackend.ts:304-318` `writeCall`; `isCode` `:142-144`; `outcome-unknown` is not in `FOLDER_CODES` |
| `writeHeld` order; removal on a code; keep on unknown | CONFIRMED | `folderUndo.ts:526-612`: hash check `:535-541`, image check `:544-551`, `appendLink` `:566`, native call `:588-594`, unknown `:605-606`, code removes `:608-611` |
| `outcome-unknown` from the record | CONFIRMED | `write_record.rs:22`, `:59-74`; `commands.rs:714-727` join error -> OUTCOME_UNKNOWN |
| Android writes answer `folder-unsupported` today | CONFIRMED | `commands.rs:752-796` `cfg!(desktop)`; `mod.rs:188-194` |
| Boot only for bound roots with pending; Android included | CONFIRMED | `folderUndo.ts:1287-1344` |
| Verdicts (`pre` removes entry+blob+temp, else `done`); abort codes include `root-revoked` | CONFIRMED | `folderUndo.ts:361`, `:433-479` |
| `observePaths` root-revoked -> `blocked`; `refusalOfCode` -> `root-missing` | CONFIRMED (T-S3-P5/P6 are valid RRs by reasoning) | `folderUndo.ts:765-772`, `:811-816` |
| Caps evict `done` then the `pending` tier; T-S3-P9 fails on base | CONFIRMED (reasoning; the base assertion is `folderUndoPlan.test.ts:382-383`) | `folderUndoPlan.ts:527-559`; only `folderUndoPlan.test.ts` references `selectCaps` among the tests |
| Card undo line | CONFIRMED | `folderDiff.ts:279`; `ToolApprovalPrompt.svelte:103` |
| `saf:` read-only advertisement | CONFIRMED | `advertisedFor.ts:59-61`; the only `saf:` gate on write tools |
| S3P16 journal durability on Android | CONFIRMED by source (not executed) | `consent/folder-undo/` is a durable key (`tauriDurableWrite.ts:50-54`); `tauriFilesStore.ts:198-207` routes it through `writeFileDurable` on every Tauri platform |
| No persisted format change | CONFIRMED | `FolderBinding` is an in-memory WeakMap record (`folderApproval.ts:67-98`); `FolderUndoEntry` is unchanged; `WriteReply.Written` is wire-only |
| S3P19 (`no-copy` for a replace over 5 MiB) | REFUTED for replace/edit | F2 |
| "open_write(Replace) failure -> Unknown" | PARTLY REFUTED | F1 (`tree_write.rs:111-125`, `:198-213`) |
| "every write asks" | REFUTED | F3 |
| Undo of a changed target | CONFIRMED unchanged | `runAction` re-read `folderUndo.ts:1113-1127`; conflict path `:938-954` |
| Unverified settled done is safe | CONFIRMED by reasoning | The entry stays with its copy and is listed (done), and no late provider call is outstanding once the open returned. It can be evicted by the caps like any done entry (MC-8001, accepted). |
| Move rollback (N2) | Consistent with PLAN r4. It contradicts Rule W as written (F1). | `PLAN.md:80-84`, `tree_write.rs:254-298` |
| `create_dir_exact` never deletes a directory | Consistent with I-7 | S3a.2; `write_delete` refuses a directory (`tree_write.rs:300-305`) |

## Simpler path (advisory, MC-777)

- The complexity comes from the subsystem's structure: SAF has no atomic replace, and MC-13151 settled in-place `wt` plus a copy. No bounded rewrite removes the class.
- One reduction is available: map `unverified` to `outcome-unknown`. That would drop `Written`/`verified`, the `parseFlushed` change, the `JournaledWriteResult.verified` field, the `runAction` stop rule, T-S3-P2/P3 and M103/M104. The cost is that Undo for a failed-verify write arrives only after a relaunch. MC-13151 says "Undo restores it", not "at once", so this is a valid simplification. The plan's choice is also sound, because in-launch resolution is safe only when no provider call is outstanding, which holds after the open returned.
- The F1 enum structure is the other simplification.

## Evidence and method

- **Reads (Read, Grep, sed over the worktree):**
  - Plan: `S3_PLAN.md` in full, `Agents/mc/saf3.md`, `PLAN.md` N2/I-7/I-13 sections, `STAGE_HANDOFF.md` S2 section, MC-13150..13159 in `Agents/Maintainer-Context.md` (`:54680-54790`).
  - Rust: `tree_io.rs`, `tree_write.rs`, `saf_tree/folder_fs.rs`, `saf_tree/plugin.rs` (`:55-140`, `:500-690`), `write_record.rs`, `commands.rs` (`:540-875`), `durable_write.rs` `decode_body`.
  - TS: `folderUndo.ts` (`:170-640`, `:640-1347`), `folderUndoPlan.ts` caps/trim, `folderUndoPlan.test.ts` (`:360-416`), `folderBackend.ts` (`:280-394`), `folderGate.ts` (`:180-314`), `folderTier.ts`, `toolAuthorize.ts` (`:630-710`), `folderclient.ts` (`:490-540`), `advertisedFor.ts`, `folderDiff.ts`, `tauriFilesStore.ts`, `tauriDurableWrite.ts`, `restoreReload.ts`, `rendererChunk.svelte.ts`.
  - Kotlin: `RendererLoss.kt`.
- **Execution:** one attempt to run `folderUndoPlan.test.ts` in the worktree failed: there is no `node_modules` in the worktree (MODULE_NOT_FOUND). Every claim above is source reading and reasoning, not execution. No `pnpm check` was run, since no code exists yet. No mutants were run (Gate 1).
- **Not checked:** Kotlin `SafTreeOps.kt` (no `createDir` exists yet); the senior-advisor items; SIZING §7 TOCTOU acceptance (taken as recorded).

## Artifacts

- This file only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf3\S3_GATE1_r1.md`. No repository writes, no git or index operations, no scratch copies.
