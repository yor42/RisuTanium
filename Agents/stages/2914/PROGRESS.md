# #2914 progress: install 0.1.4 over a published 0.1.3 with data

Session `rel014rows`, branch `claude/rel014rows`, MC block 16280 to 16289. Raw evidence: `%TEMP%\rel014rows\` on the PC (not committed). Newest state first in each section.

## State

- Stage 1 ran from 2026-12-25 07:03 KST, stage 2 from 08:38 KST. Both are finished.
- Both leases are released and the profiles on the phones are gone; copies and exports are in `%TEMP%\rel014rows\`.

## Done

| Step | Result |
|---|---|
| Published 0.1.3 APK downloaded | 330257973 bytes, sha256 `8a72f208d022a3d7d6bcefd5ae4f7131e62535f080bd58ce66809a86507693f0` (recomputed, equal to the ticket) |
| Its signer, read on the PC with `apksigner` | certificate SHA-256 `c8619986a8e1d0a782c35d7d5104bb9354b7d68064949d8ef2afc4b623ecb2e0`, versionCode 1003, versionName 0.1.3 |
| What was on phone 1 | debug build of 0.1.3 (`5f90f675...4e0a`, #2816 run `rcbsrows-v5`), data folder empty: 0 files, 4 KB, read with `run-as`; that run's end record shows its `pm clear` |
| What was on phone 2 | debug build of 0.1.3 (`27fe5715...581d`, #2816 run `rcbsrows-v2`), data folder empty: 0 files, 4 KB; that run's end record shows its `pm clear` |
| Base library fixture | `fx\base2914.bin`, `synth-bin-gen.mjs --seed 2914 --scale small`, 289904799 bytes, sha256 `4f8983954be41b9fcfd9c6b131001688d91417264157cc354c269839985f718b`, with its manifest |

| Published 0.1.3 on both phones | the debug builds were refused as a signer mismatch and uninstalled (empty, see above); `install -r` then succeeded; `apk-readback` equal on both, `DEBUGGABLE` absent, Wi-Fi off |
| Reading a RELEASE build | seen on both phones: WebView debugging works on the published 0.1.3 (the `devtools` feature is compiled in, and still is on main); screenshots, UI dumps and `logcat --pid` work; `run-as` is refused |
| Source facts for the rows | `inv\result.md` (source reading only); the four premises below were checked again by the session where marked |

## Row premises that do not hold on 0.1.3

- Row 12, unsent composer text: it is kept in memory only in 0.1.3 and in the candidate (`composerDrafts.svelte.ts`, unchanged between the two; checked). It cannot survive a kill on either version. An open message edit is saved and is tested.
- Row 5, assistant: 0.1.3 has no way to create one (`createAssistant` has no caller outside tests; checked). Not testable.
- Row 6, general Iris history: 0.1.3 has no screen that makes one. The entry is written into the page's store by the run and is disclosed as such.
- Row 9: the asset clean-up only deletes files that an age record at least 24 hours old already names, so one session after the update cannot show a wrong deletion of assets. The row will say so.

## Plan for the phones

- Phone 1, main profile: rows 2, 3, 4, 5, 6, 9, 10, 11, 13, 14, 15, 16.
- Phone 2, Iris-off profile: rows 8, 12, 17 and the large embedding cache of row 10. Then a rebuild on 0.1.3 for row 7 from phone 1's full `.rtb` (it carries the Iris history).
- The cut-off reply of row 12 is made last, just before the install. How long the app keeps one was not established.
- Census: `tools\dump.mjs` copies the saved files, hashes every asset and reads the page databases, all read-only, so before and after are compared by content. Exports are also checked with `synth-bin-verify.mjs`.

## Profiles

- Phone 2, Iris-off profile: MADE (`p2c\result.md`; copy `p2c\state1b`, decoded by the session with 0 missing units). All 1979 fixture images present with equal content hashes, 8 modules, 50 list entries plus 2 in Trash, three Iris histories (two made in the app, the general one written by the run), Iris off, model connection with the synthetic key, streaming on. An open message edit is stored.
- Seen on 0.1.3 itself after a force-stop: the unsent composer text is gone; the open edit is not shown at once but comes back with "Unsaved edit restored" when the message is edited again. Row 12 is judged against that.
- Run `p2b` on phone 2 stopped at the import: the session's steps did not say that two questions come before the file chooser, and the runner made a second file-chooser call after the first exit 7 (a breach of the stop rule, no effect on the phone). Run `p2c` started with a new run folder and so a new failure counter. To be disclosed in the findings.
- The state copier needs the app in front: in the background its page read times out.

- Phone 2, memory and cache: ChroMemory with embeddings used in Synthetic 46 / Chat 1 (`p2d`); the page's `hypaVector` store was created by the app (Playground > Embedding) and then filled over CDP to 22802 entries, about 846 MB used (`p2e`). On 0.1.3 the count is unchanged after a restart and home shows about 4 s after the start. Copy `p2e\state2`, consistent; against `p2c\state1b` the first differences read are the memory settings and Synthetic 46, which that run changed.
- Phone 1, main profile: C1 to C13 done (`p1c\result.md`); that runner reached its turn limit with the restore-point list open (11 times plus Cancel, on one screen, `c8-list3.png`), nothing picked.

- Phone 1, main profile: MADE (`p1d\result.md`; copy `p1d\state1`, consistent, 0 missing units; `state2` after the exports shows 0 differences). 1981 asset files: all 1979 fixture images with the same content hashes as on phone 2, plus the skill and the theme pack; one inlay image; consent files; ChroMemory vectors; 3 Iris histories; 15 `risuStudio` and 4 `risuPresetKeep` records. Language is Korean. The app is force-stopped.
- Phone 1 disclosures: one stray tap added an empty first message to Synthetic 49, deleted at once; one tap (exit 99) and one pull (exit 97) were refused by the guard, sent nothing and were redone once.

## Exports of row 2 (`p1d\exports\`, sha256 equal on phone and PC)

| File | Bytes | sha256 | Check on the PC |
|---|---|---|---|
| `local-20261225 (1).bin` | 293440643 | `9c075d33f74f1651f294bbdc70bb37593a1880db3bb387b2640c91782d646acd` | against the fixture: 1979 of 1979 assets equal, 52 characters and 97 chats all found, 3 and 4 changed (the edited ones), 8 of 8 modules equal |
| `local-20261225.rtb` (full) | 289880221 | `72fa0d04658dca55b45baf93869303cc8442a10c44499a8cc5a6e04a05c2d3b5` | archive CRCs good, 1981 assets, 2 inlay files |
| `local-20261225.rtb (1)` (password `pw2914`) | 289884821 | `f8baa6c63e627e6b5acfed35e9a1212b5f26e62ddd9acbfcb9abaab2632ababa` | sealed header `RTBX`; content not opened on the PC |
| `settings-20261225.rtb` | 6414 | `558d73cac49dbcc164394ac84e7168a4082b1ef991a62144cbcde2bb39d0137c` | archive CRCs good, settings only |

The `.bin` warning named what it leaves out before it started (text in `p1d\result.md`). The password file was saved with the suffix after the extension (`.rtb (1)`): the name comes from the phone's save screen because the plain name was taken. Row 15 will show whether the app accepts it.

## Stage 2 (started 2026-12-25 08:38 KST, after lane A's message)

| Row | State | Evidence |
|---|---|---|
| 1 | PASS | draft APK 338130485 bytes, sha256 `e9b2525c64fa386a97d516ba638140db830087d71b7b05c26e703c6dc01e0a5f` (recomputed, equal to the draft's digest on GitHub); same package and signer certificate `c8619986...ecb2e0` as 0.1.3 (`apksigner`); versionCode 1003 to 1004, versionName 0.1.4 |
| 2 | done in stage 1 | above |
| 3 | PASS for the install, start, counts, images and stored key; the receiver is below | `q1\a\result.md`; state before and after the update: only new default fields and the three imported Iris conversations differ; 1981 images, 2 inlay files, consent and memory files equal |
| 4 | PASS | all seven edits on screen after a restart; two later state copies show 0 differences |
| 9 | PASS; the app's own "clean up unused files" finds none (`q1\c\result.md`) | quiet time of 3 min 20 s, restart, all images equal and shown. The age record of unused images (`store2-sweep`) is empty, so nothing could be deleted; the inlay clean-up has no age wait and deleted nothing |
| 5 | PASS (no assistant could be made on 0.1.3) | `q1\b\result.md`; the stored tool approval works without asking |
| 6 | PASS | three histories, once each, over two restarts; the deleted one stays deleted |
| 11 | PASS | the four 0.1.3 edits are listed; "Revert to here" goes to the state right after the chosen edit |
| 13 | PASS | a 0.1.3 version restored; the replaced state was listed; restoring it back gave 0 differences. The older version imports its Iris histories again |
| 10, summaries and search | PASS: summary unchanged, search works, stored vectors equal in every copy; four sends reuse 93 of 93 vectors, also after a restart. One earlier send embedded all 93 pieces again; the cause was not found, nothing was lost | `q1\b\result.md`, `q1\c\result.md` |
| 12 | PASS, with the unsent composer text excepted (0.1.3 loses it at a restart too) | `q2\a\result.md`: the partial reply of 0.1.3 is there with "Interrupted — the reply may be incomplete"; the open edit comes back with "Unsaved edit restored" |
| 8 | PASS | no imported entry while Iris was off (screen and saved data); after it was turned on, three "Iris history" conversations, no duplicates after a restart. The entries carry no character name |
| 10, cache over 512 MiB | PASS | chat usable about 5 s after the start; cached vectors 22802 to 21651; memory search and the embedding check answer as before; the state copies before and after differ only in what the run did and in new 0.1.4 fields; 1979 of 1979 images equal |
| 14 in the app | PASS, both cancels keep the profile; every count and message text equal; a `.bin` never carries the Iris switch (0.1.3 and 0.1.4 alike) | `q2\b\result.md` |
| 15 in the app | PASS: full, password and settings-only; wrong password refused; every cancel keeps the profile. The settings file carries the values in use (reply length 500), not the stored preset's 300 | `q2\b\result.md` |
| 14, 15 at first run | PASS: counts, message texts and image hashes equal to phone 1's 0.1.3 profile; about 10 s from the file to home | `q2\c\result.md` |
| 3, update receiver | PASS: with the app in the background, the install started `BootRearmReceiver`; no crash, no notification | `q1\d\result.md` |
| 17 | PASS: after a reboot without opening, no crash and no notification; the logs do not show whether the boot broadcast reached the app (the phone had preloaded an empty process) | `q1\d\result.md` |
| 7 | PASS: after a kill about 2.3 s into the first start, one conversation per history; the too-large one gives a notice, stays whole in its store and is added after the limit is raised. 0.1.3 itself had dropped that history's question. The kill may have come before the import, so more timings are running | `q1\d\result.md`, `q1\e\steps.md` |
| 16 | PASS: killed at 14.6 of 273.1 MiB; the earlier profile has 0 differences, one notice, the second restore completes | `q2\c\result.md` |
| 14, saved approvals at an import | PASS: the `.bin` import clears the approval without a notice and the app asks again | `q1\e\result.md` |
| 7, kill timings | PASS: kills at 0.4 to 4 s, three complete histories each time | `q1\e\result.md` |

All rows are done. Verdicts and limits: `Agents/Findings-2026-12-25-0.1.4-install-over.md`. The independent check (`dv\result.md`) overturned no verdict; its corrections and additions are in. Both phones were cleared with the reset helper's `end` (census equal to the start) and both leases are released; the 0.1.4 draft build is still installed on them without data. Left: merge by lane A.

Lane A was told at about 10:20 KST that rows 1, 3, 4, 9, 14 and 15 are done (it asked for that message).

On the first install the app had been force-stopped, so the update receiver did not run there; the second install covers it.

Order: rows 14 and 15 replace the whole profile, so they run on phone 2 (with phone 1's exports) after rows 12, 8 and 10 there, and phone 1 keeps its profile for rows 5, 6, 10, 11, 13 and 16. Rows 7 and 17 use a second install on phone 1 (`q1\d\steps.md`) once its other rows are done; row 16 runs on phone 2 at the end of `q2\c\steps.md`. Common rules for the stage 2 runs: `s2-rules.md`. Mocks on 6271 and 6311 and the lease heartbeat are background tasks of the session (2 hours at most, then restart).
