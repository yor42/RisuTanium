[REJECT]

# Gate 1, round 2: plan-r3.md for #3107 (sha256 0c5c9583, checked), base 4588b40e3

## Summary
- **F1 to F7 are closed.** I found no new defect in the shared find-or-update step or in the write-back.
- **"Bytes from the page" is a real defect and the right kind of fix.** 27 commands, 7 places and 4 direct calls are all correct.
- **One thing blocks (H1).** The fix sends one large object as one text message. A long video attached to a chat would close the app on a phone at every Sync. The commands that prevent this exist already and only lack a caller on the page.
- Three small points (H2 to H4) go into the same revision.
- No saved data is at risk, no key leaks and nothing reaches an outsider. No maintainer question is open.
- Almost everything is source reading. What I ran is listed under Evidence.

## Findings

### H1. SUBSTANTIVE, defect, fix-in-this-PR: a large attachment crosses to Rust as one message
- **Contract:** S1, S8 and S13 (a phone uploads its data). The app's own transport rule: a file that does not fit one safe call goes in pieces, 8 MiB on Android (`tauriByteTransport.ts`, `WRITE_CHUNK_BYTES`).
- **State:** a chat on the phone holds a large audio or video attachment that the folder does not have yet. The app accepts attachments up to 1 GiB on Android (`inlayLimits`, `ANDROID_VIDEO_INLAY_LIMIT_BYTES`).
- **How a user gets there:** attach a phone video of a few minutes, then press Sync. Occasional use.
- **Expected:** the attachment is uploaded.
- **Predicted:**
  - `Sealer.memory` in `syncPush.ts` reads the whole attachment and sends it in one `putObjects` call. `MEMORY_BYTES` (4 MiB) only decides when a batch closes. It does not split an object.
  - The text form adds a third. On Android the message becomes one Java string (`Ipc.kt` in wry 0.58.2). The app's Java memory on a Note 9 is 256 MiB (Roadmap, CHORE-372), and the manifest asks for no larger one.
  - From about 190 MiB the string cannot fit, so Android ends the app. Smaller sizes can fail too, depending on what else is in memory. From 384 MiB the page cannot build the text at all, so the Sync ends with an error.
  - The next Sync does the same. That phone cannot upload until the attachment is deleted.
- **Precedent:** reading a 300 MiB file in one piece ended the app with a Java `OutOfMemoryError` (MC-756).
- **Loss:** the running Sync, and work in the app that is not saved yet. No saved data.
- **Scope:** chat attachments above all. Images and assets are read in Rust and are not affected. Downloads are not affected either, because they come in pieces.
- **Why the plan misses it:** it notes that a body can be larger than 8 MiB and lets it pass (T41). It names no upper limit. N8 uses many small pictures, so no row would show it.
- **Evidence:** source, and a small calculation in node. Not reproduced on a phone.
- **Closure:**
  - On a phone, no call carries more object bytes than a stated limit (8 MiB fits). `obj_open`, `obj_write` and `obj_close` do this already. They are in the gate table, and no page code calls them.
  - The plan covers the order with the open batch and an object that Rust hands back to be sent again.
  - A test sends an attachment above the limit with an Android transport. No call exceeds the limit, and the folder holds the same object that a PC writes. A mutant without the split fails it.
  - The PC keeps sending what it sends today.
  - The plan states the expected size of the other large body, the table. One call for it is fine at realistic sizes.
  - Leaving such attachments out on phones would also close this, but that is a product choice and needs the maintainer.

### H2. EDITORIAL, fix-in-this-PR: N8 can mistake the reading phase for a standstill
- A Sync first reads and hashes every chat picture (`buildLocal`) and only then writes to the folder. For 2 to 3 GB that is likely minutes in which the folder does not grow.
- N8 reads the first pace in the first 2 minutes after the press, and counts 2 minutes without growth as a standstill. Both can fall into the reading phase.
- **Fix:** take the pace, switch the screen off and count the 10 minutes only once the folder grows. Size the data by the pace of the upload phase.

### H3. EDITORIAL, fix-in-this-PR: E1 cannot follow the Wi-Fi rule
"Rules for all" asks for Wi-Fi to be read back at start and end. The guard allows `net-status` only on the two Note 9s and answers 97 for the emulator. Say what E1 does instead, or exempt it.

### H4. EDITORIAL, fix-in-this-PR: T5 lacks the case that the shared step makes likely
- `Authority::pick` finds an existing row through `honours(row)`, which accepts only `use: "folder"`. If the shared function keeps that filter, a `sync` row never counts as existing. The pick then takes a grant that is already held and releases it after a failed store write. The bound folder loses its access.
- The plan's step 3 is right, but T5 does not name this case.
- **Fix:** add to T5: choose the same folder again while its grant is held, and let the store write fail. The grant is still there. M4 should run against it.

## F1 to F7: closure conditions
| # | Result | Checked |
|---|---|---|
| F1 | **Met** | Step 4 replaces the row with the same key. The write-back restores it. T10 has the three cases, M29 and M30 break them |
| F2 | **Met** | Sized by bytes, 4 GB ceiling, "inconclusive" does not count. H2 improves it |
| F3 | **Met** | Pure function, T37, T38, M16, M32. N1 and N3 run on a debug build, where `run-as` works |
| F4 | **Met** | The forbidden-words expression finds nothing in the new text (run) |
| F5 | **Met** | T6 asks `tree_of_key` with a read-only grant |
| F6 | **Met** | `syncRun.ts` is listed; `forget_all()` keeps its signature |
| F7 | **Met** | The whole Sync is timed, and the plan says so |

**The write-back, looked at again**
- Same spelling, access lost, record write fails: the row names the tree, so the new grant stays. Correct, because the record still names this folder.
- Other letter case, record write fails: the old spelling returns and the new grant goes. Correct.
- Write-back fails too: nothing is released, and the folder still opens.
- A crash after the row was replaced: the next start releases the old spelling. Until then two grants can lead to the same key. Both open the same folder.
- A Sync that starts while the picker is open: the record write answers `busy`, and the rollback covers it.

## "Bytes from the page"
| Question | Answer |
|---|---|
| Is the defect real? | Yes. tauri 2.13.1 never uses its byte channel for calls on Android. The bytes arrive as a JSON list of numbers, and `raw_body` refuses that |
| Is 27 right? | Yes: 12 in `pull.rs`, 10 in `push.rs`, 4 in `view.rs`, 1 in `session.rs`. All 27 are among the 50 opened commands |
| Are all callers covered? | Yes. `raw`, `rawVoid` and the 4 direct calls (`session_open`, `push_begin`, `push_prepare`, `pull_begin`). Key files already travel as text |
| Do headers still hold? | Yes. The Android path carries them as plain text values, and `folder_write` uses one the same way |
| Do size limits still hold? | Yes. Each command checks the bytes it gets, after decoding |
| Is a large body bounded? | No, see H1 |
| Does a PC stay the same? | Yes. The page returns the same bytes, and Rust refuses the text form there |
| The two folder keys as text | A known limitation, not more. They stay in the app's own memory, tauri's message logging is not switched on, and the password already exists as text on the same page |
| Other assumptions of this kind | None found. The sync code uses no events and no streams. Byte answers arrive on Android and the app already reads files that way. One answer holds at most 64 MiB, the size the app accepts on Android elsewhere (MC-756) |

## Device rows
| Row | Result |
|---|---|
| Two builds, signing | Works without a signing secret. D uses the debug key. M is refused if a release key is present, and is signed with the test key. This worktree has no `keystore.properties` |
| N1 | Works on build D. The file list proves the location on a real phone |
| N3 | Works. The snapshot leaves out only `cache`, `code_cache` and `lib`, so record and store come back. Restoring after a reinstall is a described use of the script. Both questions come in the stated order, and the first cancel is before any write |
| N5, N6, N9, N10 | Nothing refused, by the guard's README |
| N8 | Can be carried out; see H2 |
| E1 | Can be carried out with a person at the picker; see H3 |

## T37 and T38: would they catch a record in the app data directory?
**Yes, together with N1.**
- T37 (b) shows where the real pick writes the file, through the real `build_authority`.
- The choice between phone and PC is not compiled on the host. T38 covers it by reading the source, and M32 breaks it.
- Neither runs on a phone. N1's file list does. The three together are enough.

## Maintainer questions
None. MC-17364 settles the question from round 1. The 2-minute wait is recorded under MC-17362 as derived.

## Non-blocking (advisory)
- N8 needs a made-up backup of up to 4 GB. The plan does not say what makes it. The device brief should name the tool, or the row may stop there.
- N5 should say where its 2,000 files come from (a folder filled by the PC build).

## Simpler path
For H1: the streaming commands were built for this purpose and tested in Rust. Using them on phones removes the failure without a new command or format. The binary stage of #1709 would also work but is much more code, as the plan says. For the rest: none found.

## Evidence
- Snapshot: 4588b40e3, only `Agents/mc/syncsaf3.md` untracked. Same status after my work.
- **Run through the queue:** `vitest run src/ts/drive/sync/tests/syncNative.test.ts src/ts/drive/sync/tests/syncNativePull.test.ts src/ts/syncFolder/tests/texts.test.ts --maxWorkers=2`. 3 files, 236 tests, all passed. It shows that the base is green, nothing about the plan.
- **Run with node:** a copy of tauri's message conversion turns bytes into a JSON list, about 3.6 characters per byte. The longest string gives 384 MiB as the limit of the text form; 192 MiB of bytes fill 256 MiB of text. The designer's check of the lost-access text: no match.
- **Read:**
  - Rust: `authority.rs`, `store.rs`, `refuse.rs`, and parts of `plugin.rs`, `session.rs`, `push.rs`, `pull.rs`, `view.rs`, `folder_fs/commands.rs`, `asset_batch.rs`.
  - Page: `syncNative.ts`, `syncPush.ts`, `phoneUpload.ts`, `tauriByteTransport.ts`, `inlayStore.ts`.
  - Libraries, as locked: tauri 2.13.1 (`ipc-protocol.js`, `process-ipc-message-fn.js`, `protocol.rs`, `channel.rs`), wry 0.58.2 (`Ipc.kt`).
  - The READMEs of the guard and of the device scripts, in parts.
- **Not run:** Rust tests, Android builds, any device, any guard call. H1's sizes are calculated, not measured.
- **Not reopened:** the 12 points of round 1 where the plan did not change.

## Artifacts
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf3/scratch/g1r2-body.mjs` (the conversion and size check)
- This report. No repository file was written.
