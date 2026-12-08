# Findings 2026-12-08, device batch P2b (Note 9 phone 2)

Ticket session `dev-p2b-1208`, branch `claude/dev-p2b-1208`, MC block 9460..9469. Refs #1506, #1543, #1389, #1504; this PR closes nothing. Raw hand-backs of every run: [Findings-2026-12-08-dev-p2b-raw.md](Findings-2026-12-08-dev-p2b-raw.md). Runner output is observation; the verdicts below are the orchestrator's. Perf bars are soft (MC-7895); correctness rows are binding.

## Setup

- Device: Note 9 phone 2 (SM-N960N, `2ac80128013f7ece`) only. Wi-Fi off, `wifi_enabled=off associated=no validated=no` at the start, at every run's start and end, and at the end of the batch. Lease `devp2b-note9` (ports 6311 CDP, 6312 mock). Phone 1, Fold 7 and Tab S9 not used.
- Build: MEASURE release APK (`build-apk.ps1 -Kind release -Measure`) of origin/main `a5a589405` (includes #1506 stage 2), built from a detached worktree with the `node_modules` junction and only the gitignored generated Android files copied; `git status` showed only manifest/gradlew eol churn, `git diff --ignore-cr-at-eol` empty. Unsigned sha256 `7792A458...1C244FE2`; test-key signed with `sign-install.ps1` (signed apk sha256 `BE84659C...DDA2377`, test key sha256 `69c387cd...29aaf`). android-build lease released and the apk worktree removed (jniLibs link deleted first).
- Profile: the grant owed a reset, so the reset helper ran `pm clear`; the app started empty. d1 restored `lorecalib-n9.bin` (sha256 `ef7084f8...80a93`) through the load-backup UI with CDP file-chooser interception. Every run therefore started on a fresh profile with an empty persisted embedding cache.
- Measurement: the savepass meters (`__risuSavePassMeter`, yield and commit meters, `signalSlots`, `shadowTally`) turned on through `localStorage risu-measure-savepass` (read back null at the end of every run that set it); long tasks by PerformanceObserver; thermal gate 34.0 C (never reached: 31.3 to 32.5 C).
- Dispatches: one device-runner or device-tester per run (`p2b-d1` to `p2b-d6`), each registered; one read-only investigator (`p2b-inv-cold`).

## Verdicts

| # | Row | Verdict | Evidence |
|---|---|---|---|
| 1 | #1506 stage 2 Note 9 switch row | **OBSERVED** (chat switch: first edit pass lists no character, consistent with a view path; character switches do not show an avoided encode on this meter; no stage 2 PC numbers exist to compare with) | d3 |
| 2a | #1543 CDP-touch drops, LC E3000 A0 | **PASS** (list never empty, 5 drops) | d4 |
| 2b | #1543 small-list leg (12 entries) | **PASS** (12 of 12 rows after each of 3 drops) | d4 |
| 2c | #1543 real-finger drop | **PASS by maintainer observation** ("rows stayed, order changed") | maintainer, phone 2 |
| 2d | #1543 mid-list drop (new observation) | **OBSERVED, cause UNCERTAIN**: visible rows jumped about 94 rows with `scrollTop` unchanged | d4 |
| 3a | #1389 row 1 hosted model with a key | **NOT RUN** (a real key and provider network; agents never use keys, Wi-Fi off) | none |
| 3b | #1389 row 4 (PC only) | **NOT RUN** (PC row, outside this phone batch) | none |
| 3c | #1389 no-request control leg | **PASS for the mock-observable claim**: 0 embedding requests with a custom URL model and with a keyless hosted model; positive control seen | d5 |
| 4 | #1504 Note 9 idle row, MEASURE build | **OBSERVED**: no verdict disagreement, no refused shadow; numbers below | d6 |
| 5 | Cold-start embedding cost, 19 vs 3 calls | **ANSWERED**: 19 is a one-time cache fill on a fresh profile; each of three cold starts made 3 | d2, investigator |

### 1. #1506 stage 2 switch row (d3)

Definition used (Agents/mc/1506.md MC-9270 to MC-9272, stage handoff "Owed"): per switch, count the MARKED save passes (`edit` records) and the idle-net verdict slots after it, separately for a chat switch, a first-visit character switch and a revisit. 75 s window per switch, meters reset right before each click, no sends. Characters: LC E0 (small), LC E3000 A0 and LC Long5000 nomem (large). Series E0, E3000 A0, Long5000 nomem (first visits), then E0, E3000 A0, E0, E3000 A0 (revisits), three repetitions with a force-stop and relaunch between; 6 chat switches 1 and 2 on E3000 A0 (it had one chat; a second was created through the UI). Normalize and emit times are `split.characters[]` in ms.

| Case | Marked passes after the click | First `edit` pass | Idle verdict slots in 75 s |
|---|---|---|---|
| Chat switch (6) | 2 or 3 | `edit` with 0 characters, 44 to 51 ms (all six); a `tick` pass then encodes one character: E3000 A0 372 to 378 ms (186 to 190 ms normalize; 426 ms for the late chat-s6 tick at 32 s), E0 96 to 110 ms | 4 in each window, all clean |
| First-visit character switch | 2 to 4 | encodes 1 to 2 characters: 326 to 510 ms for E3000 A0 or Long5000 nomem targets, 104 ms (E0 only) | 4 to 7, all clean except one dirty slot (E0, 69 ms, r3-s1) |
| Revisit character switch | 2 to 4 | encodes 1 to 2 characters: 81 to 380 ms | 3 to 7, all clean |
| Control, no click | 0 | none | 2 (Long5000 mem, 256 ms) |

- **Chat switch:** all six show an `edit` pass with an empty `characters[]` at 44 to 51 ms: no character listed as encoded (consistent with a view path; the meter has no field that names it). The following `tick` pass still encodes one character about 0.7 s later (and `chat-s6` showed the `tick` first). The time cost is then 96 to 378 ms in that tick, not the full-path cost in the `edit` pass.
- **Character switch:** in most first-visit and revisit rows the first `edit` pass lists the target character (exceptions: r2-s2, r3-s1 and r3-s3, where the target appears in a `tick` pass or the edit pass lists a different character) in `characters[]` (for example E0 to E3000: `[E0 49/20, E3000 115/134]` normalize/emit ms), with no `skipped` flag; the meter has no field that names the view path. On this meter a character switch does not show an avoided encode of the target. The passes listed with one character (E0 only, 91 to 109 ms) are the cheap rows. Whether the view path ran for the target and the list simply names it cannot be told from these fields (not instrumented). The maintainer already accepted that the outgoing character stays a full encode (MC-9271).
- **Idle verdicts after a switch:** 3 to 7 verdict slots per window against 2 in the no-click control; all clean but one dirty (E0, 69 ms, in r3-s1). Commit meter: one record per window, 2 to 4 units, 4,404 to 9,070 bytes, 28 to 131 ms. Longest long task in the first 3 s after a click: chat 81 to 376 ms, character 305 to 670 ms; longest frame gap 83 to 682 ms. JS heap 36 to 68 MB.
- **Caveats:** after a relaunch the app boots on the last selected character, so the "first" switch to E3000 A0 in r2 and r3 is not a true first visit (E0 and Long5000 nomem are). The meter has no `slotPassMs` field (`decisionMs` used). No PC stage 2 numbers are committed (the PC re-profile is lane A's and not in the repository), so there is no PC comparison here; the stage A PC row is in `Findings-2026-12-08-pc-1208.md` row 3 and measures allocation, not these meters. Tell lane A: compare these rows with the pcB B2 stage 2 numbers when they exist.

### 2. #1543 lore reorder (d4, maintainer)

- **CDP touch on LC E3000 A0 (3,000 entries):** four drops (entry 6 dragged up 3 rows, scrollTop 0): after every drop the old list element was replaced (0 tagged survivors), the list was never empty: 17 wrappers at 150 and 350 ms (one spacer 143,184 px), 37 from 700 ms (spacer 142,224 px); order equalled the mid-drag order; five wheel steps mounted 49 to 69 wrappers; close and reopen showed 37 rows. The earlier batch (`Findings-2026-12-08-p2.md` section 1) saw the same 17-then-37 wrapper pattern.
- **Small list (leg not run before):** no character had 1 to 60 entries (8 of 11 have 250 to 3,000; E0, Long5000 mem and nomem show no lorebook). Created the synthetic character "P2B Small Lore" with 12 entries through the app's UI. Three CDP-touch drops: 12 wrappers after each, never empty, order equal to the mid-drag order, reopen 12 rows.
- **Real finger (maintainer, on phone 2, LC E3000 A0 lorebook):** the maintainer dragged an entry with a finger and reported "Rows stayed, order changed" (the list kept its rows and the entry sat in its new place). Reported by the maintainer's answer; no screenshot taken.
- **New observation, mid-list:** with `scrollTop` 20,000 an entry (index 512) dragged down 3 rows left the list never empty (29 to 30 wrappers at 150 and 350 ms, 69 from 700 ms), order correct, but the mounted rows changed from LB-506..527 to LB-412..433 (about 94 rows earlier) while `scrollTop` stayed 20,000. After the drop the entry was not at its place in the viewport. Whether a real finger shows the same, and whether it is a defect or CDP-touch scrolling, is UNCERTAIN; it is not the #1543 symptom (empty list). Restoring the order by CDP drops landed one slot off once and made no change once; those are drag-driver artefacts, not judged.
- **Left on phone 2:** LC E3000 A0 first 15 entries in original order after the CDP drops, then the maintainer's finger move (order read back by d5, see incidents); the synthetic character "P2B Small Lore" (order SL-1,2,3,6,4,8,5,7,9..12).

### 3. #1389 (d5)

- Row 1 and row 4: NOT RUN, as in the owed-rows batch. Row 1 needs a real hosted key and provider network (agents use no keys; Wi-Fi off); row 4 is a PC row.
- **No-request control leg** (mock log is the observer; the CDP network capture is blind to native fetches): positive control, LC Long5000 mem with Lore Plus unreachable: 3 embedding requests and 1 chat request reached the mock. Lore Plus on with a custom-URL embedding model (LC E250 A0, 2 sends): 0 embedding requests, status line `Keywords only: custom embedding models aren't supported for matching by meaning.` Hosted `openai3small` with an empty key (1 send): 0 embedding requests, status line `Keywords only: no API key is set for the embedding model.` Settings restored and read back. Limit: with Wi-Fi off a hosted request cannot be seen leaving the device; the code gate and the mock log back the claim.

### 4. #1504 idle row (d6, MEASURE build, 180 s windows, savepass meters on)

| Window | Long tasks (n / sum ms / max ms) | Save passes / commits | Shadow hits / misses / refused / tripwire runs / disagreements | Verdict slots (clean/dirty/unknown); `decisionMs` median / max |
|---|---|---|---|---|
| LC E3000 A0 idle | 7 / 843 / 210 | 0 / 0 | 6 / 0 / 0 / 0 / 0 | 6/0/0; 54.1 / 268.8 |
| LC E0 after one send | 5 / 786 / 220 | 1 / 0 | 6 / 1 / 0 / 0 / 0 | 7/0/0; 54.5 / 285.5 |
| LC E3000 A0 idle again | 4 / 672 / 220 | 0 / 0 | 7 / 0 / 0 / 0 / 0 | 7/0/0; 53.3 / 271.4 |
| LC Long5000 nomem idle | 7 / 1,512 / 329 | 1 / 0 | 6 / 0 / 0 / 0 / 0 | 6/0/0; 54.5 / 278.4 |

No shadow refused or disagreed in any window, the only miss is the character just sent to (known limitation 2 of MC-9153). The three windows that repeat the earlier batch's rows (phone 2, MEASURE `a3ab3a1af`: 6 / 1,051 / 221, 5 / 776 / 204, 3 / 643 / 225) are in the same range now (7 / 843 / 210, 5 / 786 / 220, 4 / 672 / 220); a different profile and build state, so a same-range reading, not a comparison. The PC row (gate ruling MC-9152; numbers in the PR #1546 body: Heavy Bench idle 0 to 2 long tasks, 4x throttle 5 / 1,795 ms) is on hardware where these are not comparable; the phone shows 4 to 7 long tasks per 180 s with the verdict slots at about 54 ms median. Judged against cost: the verdict slot's cost on the phone is small (median 54 ms, a few slots at 250 to 290 ms); LC Long5000 nomem, the largest resident, costs the most (1,512 ms in 180 s, 329 ms max). Soft bar; no regression seen, no leftover.

### 5. Cold-start embedding cost (d2 and `p2b-inv-cold`)

| Send | Embedding calls (mock log) | Inputs | Request ms | Longest long task ms |
|---|---|---|---|---|
| A first send ever on the fresh profile | 19 | 793 | 13,587 | 3,456 |
| B1, B2, B3 after a force-stop and relaunch | 3 each | 3 each | 6,824 / 7,802 / 7,562 | 3,573 / 3,528 / 3,432 |
| W warm send after B3 | 3 | 3 | 2,621 | 860 |

- **Answer:** the 19 calls (793 inputs) are a one-time fill of the persisted embedding cache (`hypaVector` localforage store, `hypamemory.ts` `addText`: only cache misses go to `embedDocuments`, 50 per request). It does not recur on a cold start: three force-stop cold starts made 3 calls each. The earlier "19 versus 3" is cache state: d4 of the earlier batch was the first mem send after a profile wipe and import, and the BASE build ran second on the already-filled cache. The investigator found zero code diff between `ff22509a2` and `a3ab3a1af` on the send route (source read: `inv-cold.md`; VERIFIED by `git diff --stat` there).
- **What remains per cold start:** after a restart the first send is slower than a warm one (request 6.8 to 7.8 s against 2.6 s; longest long task about 3.5 s against 0.86 s) with no embedding fill. That cost is not explained here and was not investigated; the investigator did not cover it. A fresh install pays the 13.6 s fill once.
- Cost versus benefit: the fill is paid once per character memory and profile (about 793 inputs, 16 requests of up to 50); nothing to fix there. The cold-start long task (3.5 s) is a separate question.

## Incidents and disclosures

1. The lease grant owed a reset, so the app data was cleared by the reset helper before the batch; the earlier fixtures and data left by earlier batches on phone 2 are gone (synthetic only). The BASE/FIX builds of the earlier batch are not on the phone.
2. d2: one stray composer-menu click, toggled closed, nothing sent. d5: scripted sidebar-open misses and a wrong-path cleanup command (re-run with the absolute path). d6: a cleanup call used a wrong pid index; the mock was killed by its exact PID. No guard refusals (exit 89, 92, 93, 95, 97), no PICK-LOCK, no key typed or printed, no stray input in another app.
3. Registration: the first dispatch was blocked until the controller's resource ownership of the previous dispatch was finished; each dispatch was finished with its result file.
4. Left on phone 2: the fixture characters with extra synthetic chat messages, a second chat on LC E3000 A0, the synthetic "P2B Small Lore" character, LC E3000 A0 lore order changed by one finger move (read back by d5 at its start: LB-0, LB-1, LB-9, LB-3 ... LB-8, LB-2, LB-10, an entry moved near the top), the MEASURE build installed. The chat and embedding URLs and the savepass key were restored and read back; d5 read the LoreBook+ toggle (false) before switching experimental features off, after which the toggle is hidden and was not re-read.

## Leftovers

- #1506 stage 2: no PC stage 2 numbers are in the repository to compare against; lane A compares d3 with the pcB B2 re-profile. The meter has no field that names a view-path pass: a `viewOnly` marker in the `edit` record would make the phone row decidable.
- #1543: mid-list drop shifts the visible rows about 94 entries at constant `scrollTop`: UNCERTAIN, not the filed symptom; the maintainer's finger drop did not report it (per d5's read-back the moved entry sat near the top of the list). Candidate ticket only if the maintainer sees it.
- #1389 rows 1 and 4 remain owed (real key and network; PC row).
- Cold-start first-send cost (6.8 to 7.8 s request, 3.5 s long task) after a process restart, with no embedding fill: unexplained.
- #1471 optional row skipped by the brief.

## End state

Renewer stopped; final `net-status` `wifi_enabled=off associated=no validated=no`; `reverse --list` empty; the reset helper `end` reported `released`, `needsReset` false, end census clean; the `android-build` lease was released after the build. No lease is held.
