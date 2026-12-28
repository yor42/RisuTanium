[EDITORIAL]

# Gate 1, round 3: plan-r4.md for #3107 (sha256 c9bf7224, checked), base 4588b40e3

## Summary
- **H1 is closed.** The pieces work as the plan says. I found no way in which an object is lost, sent twice or stored wrong. A PC sends what it sends today.
- **H2, H3 and H4 are closed.**
- **One new point (J1), caused by this revision:** N8 and N11 name a loading script that refuses the build they run on. The fix is a change to the text of the device rows. No code, contract or test changes.
- No saved data is at risk, no key leaks, nothing gets stuck. No maintainer question is open.
- The findings rest on reading the source. The only thing I ran is three existing test files on the base.

## Findings

### J1. EDITORIAL, fix-in-this-PR: `import-bin.ps1` refuses build M, so N8 and N11 cannot load their data as written
- **Plan:** "Made-up data" says the files for N8 and N11 "are loaded with `import-bin.ps1`". The table of builds puts both rows on build M, a release build.
- **Source:** the script stops with `release-build: this check reads and restores app data with run-as, which needs a debuggable build` (`import-bin.ps1`, line 238). `Agents/Tools/device/README.md` says the same for every measurement build.
- **Effect:** both rows stop before their first step. N11 must pass before the PR is ready, and it is the only end-to-end proof of the pieces. Nothing is lost for a user.
- **Fix:** use the way the same README paragraph gives: `fixture-push.ps1`, then the app's own "load backup" screen with a small scratch driver. The page reloads after the load, so the driver must connect again. The guard's `file-chooser` verb may help to hand over the file; I did not check that it fits this screen. Any other row that loads a made-up backup on build M (N4, for its 100 MB) needs the same line.
- **Closed when:** the plan or the device brief names a loading way that works on build M.

## 1. H1: large objects in pieces
**Met.** All of H1's closure conditions hold.

| Question | Answer from the source |
|---|---|
| Every object once, whole, in order, one result? | Yes. `put_objects` and `obj_open` both go through `open_object`, so pack choice, order of the classes and "too large" are the same. An empty answer to `obj_open` or `obj_write` means "taken". A given-up pack always lists at least the current object, so its answer is never empty by accident |
| Can another call come in between? | No. `serialNative` runs the whole `putObjects` as one step. The inner calls do not go through `serialNative`, so they cannot block each other |
| Early answer | "Already in this pack", "too large" and "internal" come at `obj_open`, and no object is open afterwards. The plan's rule to stop there is needed: a further piece would get `order` |
| Pack handed back | `obj_write` and `obj_close` both clear the open object. `settle` lets "returned" win over an earlier "stored" and also takes back objects from earlier calls. The next round sends all of them. The limit of 32 rounds is unchanged |
| A piece fails | If Rust can cut the file back, the push is marked failed and the Sync ends with `io`, as with `put_objects`. A new begin is allowed from that state and clears the open object |
| App killed between open and close | The unfinished file has this phone's own name in `tmp/`. `run_recover_at` removes it when the record can be read. The record exists by then, because `push_begin` writes it before the first object. Packs that were already finished count as present |
| Can a wrong or cut object be recorded as stored? | No. At the close, Rust compares the length with the announced one and the hash with the object id. If either differs, it cuts the object out and answers "mismatch". A missing, doubled or swapped piece ends there. A pack with an open object cannot be published |
| Repair | `repairObjects` uses the same `Sealer`, so it is covered too |
| PC untouched? | Yes. The split depends on `isAndroidTransport()`, which is false on a PC and does not throw where the platform cannot be read. The existing tests can stay unedited |
| Is 300 MB within the folder's own limit? | Yes. One object or pack may have 2 GiB |

**Empty answers on Android:** Tauri 2.13.1 sends an answer below 1,024 bytes as `new Uint8Array([…]).buffer`. An empty one arrives as an empty buffer, and `decodePuts` turns it into an empty list. If Tauri falls back to its other way, a list of numbers arrives, and the page's `new Uint8Array(…)` reads that as well.

**Copies in memory:** as the plan says. The store reads in pieces into one buffer, `BytesSource.take` gives a view, and `encodeInlayPlain` copies once.

## 2. The 27 bodies
**No other body is large in normal or occasional use.**
- **Table:** an entry is 42 fixed bytes plus the name. 70 bytes per entry is a fair figure. 100,000 entries are about 7 MB, or 9.3 MB as text.
- **`push_verify`:** 32 bytes per object, at most 4,194,304 objects, so 128 MiB as stated.
- **Lists of ids:** the page sends at most 512 per call in the callers I opened. The probe and flush calls stop at 4 MiB, a root at 4 MiB.
- **Names of assets:** at most 64 with 4,096 bytes each, so about 265 KB. Correct.

## 3. Tests and mutants
**T44 can fail on 4588b40e3 for its stated reason.** The base sends all frames of a batch in one `sync_folder_put_objects`. `MEMORY_BYTES` closes a batch only after an object was added, so 20 MiB go in one call. The mock reads both forms, so the failure is the size.

| Mutant | Killed by | Why |
|---|---|---|
| M37 no split | T44 (a), T46 | One call exceeds the limit |
| M38 PC splits | T45 | `obj_*` calls appear |
| M39 last piece or later objects missing | T46 | The decoded objects differ from the given ones |
| M40 goes on after an answer | T47 | Counts further pieces and the close |
| M41 answers dropped | T47 | `settle` sends the object again until the round limit stops the Sync. T44 would fail as well |
| M42 large object opened first | T46 | The order of the calls differs |
| M43 wrong side of the limit | T46 | Has both sizes, limit and limit plus 1 |

T45 is rightly a guard: it passes before and after. T48 and T49 use fixtures that exist. The four existing Rust tests named as guards exist and test what the plan says. I did not run them.

## 4. H2 to H4 and the changed device rows
| Row | Result |
|---|---|
| H2 / N8 | **Met.** Pace, screen-off time and standstill all count from the first growth of the folder. The reading time is noted separately. The loading needs J1 |
| H3 / E1 | **Met.** The guard's README confirms that `net-status` works only on the two Note 9s, and `live-checks.md` asks for it only there |
| H4 / T5 | **Met.** The case "same folder, grant held, store write fails" is there, and M4 also runs with the old filter |
| N5 | Proves its claim. The generator has the options that the plan uses, and the file is loaded on the PC, so J1 does not touch it |
| N11 | Proves the upload (SHA-256 on the PC) and the return to the phone. The process id shows whether Android ended the app. The loading needs J1 |

## 5. Three rows of "What a phone does that no PC does today"
| Row | Checked | Result |
|---|---|---|
| Free space | `SafSink::free_bytes` answers nothing. `declinesLowSpace` then returns without a question | Correct |
| Restart after a take-over | The page-load hook is registered only inside the desktop block of `lib.rs`. `revoke_on_reload` frees a waiting session and marks a running one | Correct: without the hook a phone would stay "busy" |
| All commands registered for every platform | None of the `sync_folder` entries in the handler list that I opened has a platform condition. No capability file names them | Correct |

## Rebuttals from the previous round
None were made. The plan marks H1 to H4 as addressed, and I accept all four.

## Maintainer questions
None.

## Non-blocking
- **T47:** `FakeSyncNative` has no way to give up a pack while an object is open. If the mock answers "handed back" for a piece without telling the fake, the fake still has an open object and answers `order` to the next call. Collecting the pieces in the mock until the close avoids this.

## Simpler path
None found. Using the existing streaming commands inside `putObjects` is already the small solution: about 45 lines on the page and no new command or format.

## Evidence
- **Snapshot:** 4588b40e3, only `Agents/mc/syncsaf3.md` untracked, the same after my work.
- **Run through the queue:** `vitest run` on `syncNative.test.ts`, `syncNativePull.test.ts` and `syncPushRows.test.ts` with `--maxWorkers=2`: 3 files, 211 tests, all passed. This shows that the base is green, nothing about the plan.
- **Read, page:** `syncNative.ts`, `syncSession.ts`, `syncPush.ts`, `inlayPlain.ts`, `pageDeps.ts`, `inlayBackupExport.ts`, `tauriByteTransport.ts`, `syncTable.ts`, `syncNativeFake.ts` (parts of most of them).
- **Read, Rust:** `push.rs`, `pack.rs`, `envelope.rs`, `policy.rs`, `sink_saf.rs`, `pull.rs`, `session.rs`, `lib.rs`, `tests_push.rs`, `tests_folder_sink.rs` (parts).
- **Read, other:** tauri 2.13.1 (`ipc-protocol.js`, `process-ipc-message-fn.js`, `channel.rs`, `protocol.rs`), `import-bin.ps1`, `synth-bin-gen.mjs`, the READMEs of the device scripts and the guard, `live-checks.md`.
- **Not run:** Rust tests, Android builds, any device or guard call. T44 to T49 do not exist yet, so nothing about them is demonstrated.
- **Not reopened:** what earlier rounds answered and the plan did not change.

## Artifacts
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/syncsaf3/scratch/g1r3-run.txt` (test output)
- This report. No repository file was written.
