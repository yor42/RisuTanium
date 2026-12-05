# Findings 2026-12-05: #1131 stage B prerequisite rows (#1033 D1, D5, D6): already recorded, no device run owed

Refs #1131. No closing keyword. Documents only; no application code, test, locale or device state was touched. No phone was leased, no APK was built, no fixture was pushed. Snapshot: origin/main `a2e08aaba`. Evidence labels: READ = lines read in the files named; VERIFIED = command run by this session (git ancestry and diff commands, quoted below).

## 1. Question

`Agents/stages/1131/PLAN.md` (lines 12, 80, 179) and `STAGE_A_HANDOFF.md` (line 40) say stage B starts only after stage A merges (done, `cc8ff11fc`) and "#1033 C's Note 9 rows D1, D5 and D6" pass. Which of those rows already passed, on which build, and is any run still owed?

## 2. Row mapping (READ)

The stage text says "#1033 C", but the plan was written on 2026-12-01 when the #1033 stages were still being built, and the row names D1, D5, D6 are the ones in the #1033 stage B handoff and plan, not stage C's own rows.

| Stage text | Definition (source) | Not to be confused with |
|---|---|---|
| D1 | hand pick in Load Backup, LISTENER mode (the default): phase note `native route: copy started`, commit, assets compared with the fixture's vectors (`Agents/stages/1033/STAGE_HANDOFF.md` "Device rows owed", stage B section; `Agents/stages/1033/PLAN.md:267`) | #148 D1 (delete in classic and Studio; `Agents/stages/148/PLAN.md:135`), a different ticket |
| D5 | `location.reload()` mid-copy: reattach card, outcome `done`, a re-pick counts `present` (same files; `PLAN.md:271`) | #1033 stage C's D8 (the same action, judged by wake lock and `KeepAliveService`), and #148 D5 (settings `.rtb` merge) |
| D6 | kill mid-copy; next launch: no `risu-write-*.tmp`, previous profile intact (same files; `PLAN.md:272`) | #1033 stage C's D9 (kill with the lock check) |

Stage C's own rows (D4, D8, D9, D10) are not what the 1131 plan names; they were run in DQ-R15 as well (see section 3) and are noted as extra support only.

`en.ts` `nativeImportReattachDone` reads "The backup restore was interrupted. Your data is unchanged. Restore the same backup file again to finish." (`src/lang/en.ts:836`). That is the card text for outcome `done` in D5: the Rust copy finished, but the page that would commit is gone, so the data stays unchanged by design (READ, `PLAN.md:119-123`). It is not a failure.

## 3. Where each row passed (READ)

Sources: `Agents/Findings-2026-12-01-dq-r15-device.md` (DQ-R15: release APK of `a6f0884fa`, phone 2, synthetic fixture `spike.bin` 1,563,824,386 bytes, 17,070 assets; observations only, lane A judges), and `Agents/Findings-2026-12-02-phone-rows-1203.md` (MEASURE build of `f2133bca92c2`, phone 2).

| Row | Recorded observation | Judged against the row's own pass text (JUDGEMENT of this session) |
|---|---|---|
| D1 | DQ-R15 run1a: hand pick through Load Backup Locally, third confirm, copy phase, `KeepAliveService` listed, page reloaded itself, Home `Characters (18)`; end state `assets` 17,070, `risu-write-*.tmp` 0, missing 0, extras 0 against the fixture's name list. 1203 run2 (post-#1045 build): the same hand pick of a 7.26 GB fixture; ring `native route: copy started, 40177 entries, workers 1` and `copy ended done, written 40120`, `Characters (485)`, assets 40,120, tmp 0. | PASS on two builds. Limits: the normal DQ-R15 build has no phase ring (route shown only indirectly: copy-phase card, wake lock in D4/D8), and assets were compared by 64-hex name set, not by an `adb pull` sha256 of files (not possible on a normal build). The 1203 MEASURE build did show the route note. No defect is named in either record. |
| D5 | DQ-R15 run1a: `location.reload()` at 304.8 MiB; 4 s later the card "Finishing an interrupted restore" with a counter rising to 1479.8 MiB, no Cancel; then the `nativeImportReattachDone` text; `assets` 17,070, tmp 0, missing 0, extras 0; presets 1, characters 0 (data unchanged). Repeat pick: counter reached the total about 14 s after accept (the files were already there); end state `assets` 17,070, characters 20. `Agents/Findings-2026-12-01-1089-orphan-files.md` reads the repeat as `present 17070`. Stage C's D8 (run4) saw the same card and the same terminal text with the wake lock held throughout. | PASS on the DQ-R15 build. All three parts of the row's text were observed (reattach card; terminal `done` text; re-pick counted present). No defect named. |
| D6 | DQ-R15 run1b arm A: clean profile, `am force-stop` at 155.6 / 1487.7 MiB, relaunch after about 19 s: Home of the unchanged profile (presets 1, characters 0, same first preset), no dialog or card; `assets` 1,850 names, tmp 0, non-64-hex 0, stable across a second listing. Arm B and D9 (`am kill`) did not end the process (MC-6413). 1203 run3b (post-#1045 build): `am force-stop` at 22.0 percent of a 7.1 GiB copy: previous profile intact (names, store key hash, character count identical), `.tmp` keys 0, `risu-write-*.tmp` in assets 0, no recovery card. | PASS on two builds, through a real process death (arm A; run3b). The `am kill` observations are not counted. |

Not named by either record as a defect, but open and not part of D6's text: the killed copy leaves complete final-named assets behind (162 in arm A, 9,363 in 1203). `Agents/Findings-2026-12-01-1089-orphan-files.md` and `Agents/Findings-2026-12-02-1182-orphan-assets.md` already cover it; it is not a stage B prerequisite.

## 4. Has the code under the rows changed since DQ-R15? (VERIFIED)

D5 has no later device observation, so the question is whether its code changed.

- `git merge-base --is-ancestor 8b1eafa78 a6f0884fa` fails: #1045 (native import without the page walk) came after the DQ-R15 build. It changed the pre-copy path (`backuplocal.ts`, `openNativeImport`, the listing check). 1203 run2 and run3b ran on a build that includes it (`8b1eafa78` is an ancestor of `f2133bca`), which is why D1 and D6 have post-#1045 passes.
- `git diff a6f0884fa origin/main -U0 -- src/ts/drive/nativeImport.ts` has no hunk in lines 616 to 698 of the old file, where `followNativeImport` (616) and `nativeImportAtBoot` (671) live; the last old-side hunk is at line 591 inside `runNativeCopy` (measure-only stage notes). `git diff a6f0884fa origin/main --stat` over `src/**/restoreProgress*` and `src/**/keepAlive*` is empty. `src/ts/bootstrap.ts` gained only the unrelated `nativeExportAtBoot` call (#1131 stage A, desktop). `src-tauri/src/native_import.rs` gained `pub(crate)` on `file_id`/`meta_of` and measure-feature timing calls.
- So the reload-reattach code D5 exercises is byte-identical to what DQ-R15 ran. What is not re-observed on a current build is D5 itself end to end. I judge a rerun not owed: the rule in this task is not to repeat a recorded PASS without a named defect, and the code path is unchanged. This is a judgement, not an observation. If the maintainer wants D5 re-observed on current main, it is one build plus one short run (reload at about 20 percent of the `spike`-class fixture; DQ-R15 run1a's steps).

## 4a. Caveats from the independent check (doc-verifier, all claims otherwise VERIFIED)

- D1 on 1203 run2 compared counts and 64-hex names only, not an `adb pull` sha256 against vectors; that build's record also says `dirty: true` with an unrecorded cause (`phone-rows-1203.md` Builds table). The D1 pass is therefore on names and counts, and the 1203 repeat is supporting evidence, not a vector match.
- D6's wording is "no `risu-write-*.tmp`". Both records counted temps in `assets` (and `.tmp` store keys in 1203) only; the app-data-root count was never read (`phone-rows-1203.md` deviation 5). Native import writes its temp beside the final asset, so `assets` is where the temp would be (READ, `Agents/Findings-2026-12-01-1089-orphan-files.md`), but the root-level count is an unobserved gap, so D6 is PASS on what was observable.
- The D5 repeat "present 17070" is the 1089 findings' reading; that file also says the 17078 name count was not traced. The device record itself shows only the counter reaching the total in about 14 s with `assets` staying 17,070.
- Outcome `done` in D1/D5 is inferred from the terminal card text: the normal build had no phase ring and logcat showed no `native import` lines.
- Scope of the section 4 diff check, extended by this session after the verifier's note (VERIFIED, `git diff a6f0884fa origin/main --stat`): the Kotlin changes are `ImportPickBridge.kt`, `ImportPickCapture.kt` and their tests (the arm/take path, #1145 stage K), none in the keep-alive sources; `native_import.rs` hunks are visibility words, the measure status block, timing wrappers and the copy-command signature, with no change to the job slot's reattach reply beyond an added measure field. The pre-copy path changed (#1045, #1145 K), upstream of the reattach path. Still a judgement, not an observation.

## 5. Answer

- D1: passed (DQ-R15 run1a; again 1203 run2). D5: passed (DQ-R15 run1a, with stage C's D8 as support). D6: passed (DQ-R15 run1b arm A; again 1203 run3b).
- No row was still missing, so none was run. Step 2 (build, lease, install) was skipped: it would only repeat recorded passes and would not change the answer.
- **Stage B of #1131 is unblocked by these rows.** The remaining stage B conditions in the plan (stage A merged: done; M2 branch where it applies) are not this session's to judge. Stage B's own Note 9 rows (N1 to N7 in the plan) are a separate matter and will exercise the Android native paths again.

## 6. State left

No phone lease taken or released by this session; phone 1's reset owed from #1131 M1 is untouched and still owed to the next device holder. No scratch APK worktree was created.
