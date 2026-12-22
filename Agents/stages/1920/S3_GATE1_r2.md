[REJECT]

# Gate 1 r2: #2591 (#1920 S3) + #2592 (S4) plan r3, SAF folder writes and undo

Reviewer: opus-reviewer, [workflow-dispatch:saf3-g1-2]. Fresh instance; not the r1 reviewer's context, not the designer.

- **Plan:** `.claude/worktrees/saf3/Agents/stages/1920/S3_PLAN.md` (designer r3).
- **Snapshot:** worktree `saf3` at 7b9454ab6. The worktree's only changes are the untracked `Agents/mc/saf3.md`, `S3_PLAN.md`, `S3_GATE1.md` and `S3_ADVISOR.md`, so the source I read is exactly 7b9454ab6.
- **origin/main since the base:** it adds `server/node/workspaceFs.cjs` (W1a) and its test, and touches no file this plan edits.
- **Changed critical contracts:** durability/commit order (Rule W S3-I1, outcome table S3a.3, outstanding-write guard S3-I12) and the persisted GC of the journal (S3-I9).

## Summary

- **Prior findings:** every r1 finding (F1-F5, E1-E5) and every advisor amendment (A1-A10) is closed in the plan, and I checked each closure against source (table below).
- **The r3 core design holds up against source:**
  - the outcome table matches what the S1b verbs actually answer;
  - the `Settled`/`Proven`/`Written` typing makes a post-open code unrepresentable;
  - the `settle_with` wrappers leave every desktop call site byte-identical;
  - the caps change is correct and its reproducer fails on base;
  - the S3-I12 guard is sound for the three named cases: page reload, a Kotlin call that timed out, and process death.
- **Two SUBSTANTIVE findings block readiness:**
  1. **G2-F1** (verification-gap): the plan never states how `folder_write` gets its bytes from the page to Rust on Android. Tauri 2.12.7 sends them as a JSON number array over `postMessage`, a path this repo avoids for every other Android byte payload. An Undo that rewrites a delete or move copy of up to 5 MiB goes through it, and no test or device row exercises that size.
  2. **G2-F2** (defect): the outstanding count is one process-wide static counter, but T-S3-R10/R12 assert exact values (`== 1`, `== 0`). S1b's own tests drive mutating verbs through the same `bounded`, so those assertions race under parallel `cargo test`, and M121's kill evidence becomes unreliable.
- **Editorial:** four items, E1-E4.
- **Maintainer questions:** none.

## Findings

### G2-F1 SUBSTANTIVE: verification-gap, fix-in-this-PR. The Android page-to-Rust byte transport of `folder_write` is unstated and untested at the sizes Undo reaches

- **Governing contract:** acceptance 9 ("Move/rename/delete and their undo work") and the recovery path of the persisted copy (persisted read/write lifecycle of the journal blob).
- **How the bytes travel:**
  - `folderBackend.ts` `write` calls `invoke('folder_write', bytes, { headers })` with a `Uint8Array` body (`folderBackend.ts:363-370`).
  - On Android, Tauri 2.12.7 (the `Cargo.lock:4686-4687` pin) sends IPC through `postMessage`. `scripts/process-ipc-message-fn.js:26-29` turns a `Uint8Array` into `Array.from(val)`, and `ipc/protocol.rs:237-307` carries `options.headers`.
  - `durable_write::decode_body` accepts that number array (`durable_write.rs:473-486`). So the call works in principle.
- **Why the repo avoids this path:** `tauriByteTransport.ts:39-41` says "the bridge carries a `Uint8Array` argument as a JSON number array (about 3.6 characters per byte)". For that reason every Android journal body goes as base64 chunks (`shouldChunkWrite`, `:144-147`).
- **Sizes reachable:**
  - A delete or move keeps a copy of up to 5 MiB (`folderGate.ts:270-280`; `FOLDER_UNDO_BLOB_MAX`, `folderUndoPlan.ts:13`), and it need not be text.
  - Undo restores that copy with `backend.write` (`folderUndo.ts:1155-1159`, the `create` action of a delete or move undo).
  - A 5 MiB restore becomes a JS array of 5,242,880 numbers, an ~18 MB JSON string sent across JNI, and a `serde_json::Value` array of 5,242,880 elements (32 bytes each on 64-bit, about 168 MB) before `decode_body` collects it. These figures are reasoning from the cited code, not a measurement.
- **What the plan says:** nothing about the write transport.
  - Its device rows run Undo on unspecified sizes (D-18).
  - D-16's 6 MiB leg is a no-copy delete (no Undo).
  - D-21 times only `appendLink`.
- **Predicted outcome (UNCERTAIN, not measured):** on the Note 9 floor device, undoing a delete or move of a file of a few MiB is slow, or fails with renderer or native memory pressure.
  - A renderer loss ends the process (`RendererLoss.kt`, per r1).
  - In either case the Undo entry stays listed but cannot complete on the phone. The copy is the only remaining copy of a deleted file, and the 30-day trim eventually removes it.
  - The device rows as written would not catch this.
- **Closure (testable), either:**
  - **(a)** A premise row naming this transport (Tauri pin, `process-ipc-message-fn.js`, `protocol.rs` headers, `decode_body`), plus device legs in D-18 (and TS-2 if wanted). Move a 5 MiB binary file (just under the copy cap) and Undo it; delete a 5 MiB file and Undo it. Pass: byte-exact sha256, with time recorded. Stop rule: failure, renderer loss or over N s means STOP, plan-level (reroute the body). Or
  - **(b)** Route Android `folder_write` bodies through an existing Android-safe encoding (for example a base64 argument as `write_chunk` does). The fingerprint and record semantics stay unchanged, and a host test covers it.

### G2-F2 SUBSTANTIVE: defect, fix-in-this-PR. The process-wide outstanding counter makes the exact-count Rust rows and M121 race under parallel tests

- **Governing contract:** S3-I12, whose test evidence is T-S3-R10, T-S3-R12 and M121.
- **What the plan specifies:**
  - S3a.1 makes `folder_fs::outstanding` "a process-wide `AtomicUsize` and an RAII guard".
  - Guard (b) is taken in `bounded` (`plugin.rs:82-104`) for every mutating verb.
  - T-S3-R10 asserts "`outstanding()` == 1 while held; release ... `outstanding()` == 0". T-S3-R12 asserts "body observes 1 ... 0 after".
- **Reachable state:**
  - `cargo test --lib saf_tree folder_fs` runs tests in parallel threads.
  - S1b's `tests_write.rs` drives `create_exact`, `open_write`, rename, move and delete through `AndroidTreeIo` over the fake transport, so through `bounded` (for example `tests_write.rs:59-137`). No test lock exists in `tests_write.rs`, `tests_plugin.rs` or `command_tests.rs` (grep for `serial`/`Mutex<()>`: zero matches).
  - Each of those calls moves the global count up and down while T-S3-R10 holds its gate and reads the counter.
- **Predicted outcome:**
  - The exact-value assertions fail intermittently in CI shards.
  - The likely fix under time pressure is loosening them to `>= 1`. That would let M121 survive: a guard dropped at the caller's timeout still leaves the count at 1 or more whenever another test is busy.
- **Closure (testable):** the plan makes the counter injectable. For example:
  - an `Outstanding` instance owned by `Link`/`SafState` and by the write command path, with the static only as the production instance; or
  - per-test instances passed to `bounded` and `settle_write_with`.

  T-S3-R10 and T-S3-R12 then assert exact values on their own instance, and M121 is killed by them deterministically. A global test mutex over every mutating-verb test is an acceptable but weaker alternative, and must cover all existing S1b write tests.

### E1 EDITORIAL. "D-19 (d) observes" S3P21 is not true

- **What the plan claims:** Risks ("S3-I12 residual") and S3P21 say the window between an unloading page's invoke and its command start "D-19 (d) observes".
- **Why D-19 (d) cannot observe it:** D-19 (d) holds at `before-open` inside the write body. That is after guard (a) is taken, so it demonstrates the guard, not S3P21.
- **The real window:** S3P21's window is the IPC dispatch before the command future first runs. On Android that dispatch includes the JSON parse of the body (G2-F1), so the window grows with the body size.
- **Fix:** state S3P21 as unobserved, inferred from the boot cost of the reloaded page, in Risks and in the PR text.

### E2 EDITORIAL. Acceptance 15 wording

- **What it says:** "it resolves once nothing is outstanding".
- **What the plan specifies:** resolution happens "at the next write in that root or the next launch" (S3a.3, S3-I12). Until then the entry is pending and not listed (`folderUndo.ts:673-689`), so no Undo is offered for it in that launch even after the count reaches 0.
- **Fix:** reword acceptance 15 and the D-19 (d) pass text accordingly. See also the non-blocking improvements.

### E3 EDITORIAL. S3-I9 "only the 30-day trim removes one"

A pending entry is also removed by:
- a `pre` resolution verdict (`folderUndo.ts:457-466`);
- `removeLink` after a definite code (`:608-611`);
- workspace removal (`removeWorkspaceFolderUndo`, `:1253`).

Suggested wording: "no cap removes one".

### E4 EDITORIAL. Where guard (b) is constructed

"The guard moves into `bounded`'s worker closure" implies that the caller constructs the guard before `spawn_blocking`. State that explicitly, and extend M121 to "guard taken inside the worker closure".

If the guard were taken at the start of the closure, two things could combine:
- a blocking-pool start delayed past `CALL_WAIT` would let the body answer `outcome-unknown` and drop guard (a);
- the provider call would then start with a count of 0.

The case is unlikely, but the fix costs nothing.

## Closure of r1 findings and advisor amendments (checked against source, not the plan's claim)

| Item | Status | Evidence |
|---|---|---|
| F1 Rule W contradictions | CLOSED | The table rows match `tree_write.rs`, row by row: R1 (`:198-205`, `settle_mutation` `:111-125`: Security -> `fail`, Refused -> NotFound, IsDirectory -> IsDir); R2 (Timeout/Malformed/other Kotlin with `None` -> Unknown); C1/C2 (`:176-195`); M1/M5/M6 (`:254-298`); D1/D2 (`:300-313`). The premise on `open_write` is corrected. M97 is re-scoped. The typed `Settled` with no `Code` channel and the private `Proven` remove the flag. "Rollback done before `Unchanged(step2)`" stays a test obligation (T-S3-R5), which types cannot express; that is acceptable. |
| F2 no-copy replace unreachable | CLOSED | `folderGate.ts:222-225`, `:253-255` (1 MiB refusal) and `:262-280` (`noCopy` only for delete/move) match. T-S3-P8 is retargeted to journal `off`; (d) CG guards the 1 MiB refusal; D-16 leg 3 is now a no-copy delete. |
| F3 tier covers `saf:` | CLOSED per MC-15034 | Eligibility ignores the canon (`folderTier.ts:99-106`). Saved rows are per (ws, rootKey) (`toolAuthorize.ts:676`); the reply allowance is per workspace (`folderTier.ts:34-35`), and every Android root is `saf:`. The note renders only with a run/always offer (`ToolApprovalPrompt.svelte:119-121`). The tier sentence is attached there, and T-S3-P7/P11 and M118 cover it. |
| F4 unverified mapping | CLOSED | R4: any failure after the open returned Ok -> `Written{verified:false}`. T-S3-R9 asserts exactly that, and the D-20 pass text is now exact. |
| F5 reload with outstanding write | CLOSED by closure (a), with residual (E1) | See "S3-I12 soundness" below. |
| E1-E5 | CLOSED | S3-I3 wording; Undo panel disabled form required; `settle`/`settle_write` kept as wrappers (`write_record.rs:116`, `commands.rs:714-727` unchanged signatures); E4 disclosed; E5 attached at the gate's `not-exact` (`folderGate.ts:281-284`). |
| A1, A3, A4 | CLOSED | As F1 and E3. `tree_err_code` (`tree_io.rs:70-83`) is kept off write results by type; its comment is corrected. Panic row T-S3-R11, M117. No `panic = "abort"` profile exists (`Cargo.toml:92-93`), so unwind applies. |
| A2 | CLOSED (inform-only open item 2) | As F2. |
| A5 | CLOSED per MC-15035 | T-S3-P9 (i)-(iii) fail on base, by trace of `folderUndoPlan.ts:532-556`: (i) returns `['e0']`; (ii) returns the done entry plus `e0`; (iii) returns the done entry plus pending `e0`. The amended existing row (`folderUndoPlan.test.ts:379-384`) is consistent. |
| A6 | CLOSED per MC-15036 | `tauriDurableWrite.ts:66-73`: every Android body goes through `writeChunked(key, bytes, true)`. |
| A7 | CLOSED | Single executor `SafTreePlugin.kt:26-28`, dispatch `:116-120`. `configChanges` covers rotation, uiMode, density and more (`AndroidManifest.xml:29`), so plugin recreation (a second worker) is not an ordinary path. |
| A8, A9, A10 | CLOSED | T-S3-P10 A8 leg plus D-19 (c); Tab S9 TS-1..3 with stop rules (MC-15037); D-23 before D-15 with a STOP rule; rows P1-P4. |

No rebuttals were raised against the r1 findings; each was addressed by a change. ACCEPTED/NOT ACCEPTED therefore does not apply.

## S3-I12 soundness (the F5 closure), checked against source

- **Same-process reload while a Rust body runs:** sound.
  - Guard (a) is held across the blocking body.
  - The new page's `resolveHeld` queries the count after the root and binding checks and before the snapshot, so before every observation hash.
  - Boot resolution holds the root lock (`folderUndo.ts:1342`). Overlapping roots are refused (MC-8009(8)), so no new-page write in another root touches these files.
- **Kotlin call past `CALL_WAIT`:** sound.
  - `run_mobile_plugin` blocks on `rx.recv()` with no timeout (tauri 2.12.7 `plugin/mobile.rs:332-350`).
  - The Kotlin invoke settles only after the worker task ran (`SafTreePlugin.kt:116-120`).
  - So a guard owned by the worker closure (`plugin.rs:95-98`) is released only after the truncation landed. The construction point is E4.
- **Process death:** both the count and the late call die with the process, and boot resolution then sees the final file state. Sound.
- **Fail-safe direction:** a query failure or a hung call defers resolution. Entries stay pending, and with MC-15032/15035 they are never evicted or counted.
- **Desktop:** the change is deferral only. Same-root writes are serialized by `withFolderLock` (`folderUndo.ts:497`), so the count a write's own `resolveHeld` sees comes from other roots or from stale old-page bodies. Correctness is unchanged.
- **Residual:** S3P21 (E1).

## Other checks

| Claim | Result | Evidence |
|---|---|---|
| `resolveHeld` callers are `writeHeld` and boot only | CONFIRMED | grep: `folderUndo.ts:532`, `:1342` |
| T-S3-P5/P6 fail on base | CONFIRMED by trace | `refusalOfCode` `:770-772` (root-revoked -> `root-missing`); `observePaths` `:811-816` (root-revoked -> `blocked`) |
| T-S3-P13 fails on base | CONFIRMED by trace | `resolveHeld` `:402-483` has no outstanding check; file at pre -> verdict `pre` -> entry and blob removed (`:457-466`) |
| Undo restore is a journaled write through the same backend | CONFIRMED | `runAction` `:1137-1171` |
| No persisted format change | CONFIRMED | `Written`, `verified` and `outstanding` are wire-only; `FolderUndoEntry` is unchanged; `FolderBinding` is in-memory (r1 check reused, not re-read beyond the gate's binding construction `folderGate.ts:290-300`) |
| App command registration needs no ACL change | CONFIRMED | `build.rs` is plain `tauri_build::build()` (no app manifest command list) |
| Headers reach a command on the Android `postMessage` path | CONFIRMED (source) | tauri 2.12.7 `ipc/protocol.rs:237-307` |

## Maintainer questions

None.

## Non-blocking improvements

- **Resolve only where something is pending.** In `resolveHeld`, take the snapshot first. If it is empty, mark the root resolved without the outstanding query; otherwise query and then hash.
  - Benefit: under concurrent writes in different roots, `resolved` no longer stays unset everywhere, which saves the per-write `checkRoot` + bindings + query round trips.
  - Cost: one reorder, plus one P13 leg.
- **Retry resolution where the user looks.** Re-run resolution (lock held) when the Undo panel opens for a root, so that after a reload the entry becomes listed in the same launch once the count is 0 (E2).
  - Benefit: Undo for a damaged file without a relaunch.
  - Cost: one call site and one test.
- **Make `writesOutstanding` a required `FolderBackend` member** and document the fail-safe. A future Node folder backend (the W1a line merged on main after this base) must then implement it; otherwise its resolution would silently never run.

## Simpler path (advisory, MC-777)

- The complexity is structural: SAF has no atomic replace, and the Kotlin call can outlive Rust's wait, so a durable copy plus "outcome unknown" plus "something may still land" is inherent. The r3 typing is already the simple form of Rule W.
- For G2-F1, the simpler mechanism is to reuse the existing Android-safe byte encoding (base64, as `write_chunk` does) for the `folder_write` body rather than measure the number-array path.
- For G2-F2, an injected counter instance is simpler than any test-serialization scheme.
- Otherwise none found.

## Evidence and method

- **Reads:** Read/Grep/sed over the worktree at 7b9454ab6.
  - Plan and records: `S3_PLAN.md` r3 in full; `S3_GATE1.md` (r1); `S3_ADVISOR.md`; `Agents/mc/saf3.md`; MC-13151..13158 and MC-14130/14131 in `Agents/Maintainer-Context.md`; `STAGE_HANDOFF.md` (grep for the S3 sections).
  - Rust: `write_record.rs` (full); `tree_write.rs` (full); `saf_tree/folder_fs.rs` (full); `tree_io.rs:10-240`; `plugin.rs:40-150`, `:490-570`, `:676-690`; `folder_fs/commands.rs:560-876`; `durable_write.rs:473-486`.
  - Kotlin: `SafTreePlugin.kt:1-60`, `:100-125`; `AndroidManifest.xml` `configChanges`.
  - TS/Svelte: `folderUndo.ts:170-620`, `:760-830`, `:1090-1180`, `:1285-1347`; `folderUndoPlan.ts:500-579`; `folderUndoPlan.test.ts:350-400`; `folderGate.ts:215-300`; `folderTier.ts:85-110`; `toolAuthorize.ts:630-705`; `ToolApprovalPrompt.svelte:45-60`, `:95-135`; `folderBackend.ts:280-394`; `tauriDurableWrite.ts:1-80`; `tauriByteTransport.ts:30-147`, `:440-465`; `bootstrap.ts:595-608`.
- **Resolved dependency source:** `Cargo.lock` pins tauri 2.12.7. I read `~/.cargo/registry/src/*/tauri-2.12.7/src/plugin/mobile.rs:290-350`, `src/ipc/protocol.rs` (grep `:237-307`) and `scripts/process-ipc-message-fn.js` (grep `:9-29`).
- **Main drift:** `git diff --stat 7b9454ab6 origin/main` touches no file this plan edits.
- **Execution:** none. No vitest, cargo or `pnpm check` run (Gate 1 has no code; r1 found no `node_modules` in the worktree). Every claim above is source reading and reasoning. The G2-F1 memory figures are arithmetic from the cited serialization path, not a measurement. No mutants run.
- **Not checked:**
  - `restoreReload.ts` and `rendererChunk.svelte.ts` (r1's trace reused);
  - `WorkspaceToolGrants.svelte`;
  - the Undo panel component;
  - Kotlin `SafTreeOps.kt` (no `createDir` exists yet);
  - `selectSweep` timing.

## Artifacts

This file only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf3\S3_GATE1_r2.md`. No repository writes, no git or index operations, no scratch copies.
