# #1269 closeout: what is built, owed PC rows, follow-ups, 2026-12-12

Closeout of #1269 (T6: external folder workspace, desktop first, diff card and file undo). Each line below is either a source or PR fact with its reference, or an observation from the PC run, checked by the session against the run's result file. Nothing here is a new product decision. The maintainer's answers for this closeout are recorded in `Agents/mc/1269.md`, MC-11170 to MC-11173.

## What is built (all merged on origin/main)

| Stage | PR | What it added |
|---|---|---|
| Plan, rulings, stage handoff | #1373 | `Agents/stages/1269/PLAN.md`, MC-8000..8009 |
| T6-G | #1384 | Workspace deny paths enforced on whole-workspace list and search |
| T6-1 | #1394 | Rust read side: allow set, confinement, backend |
| T6 re-plan | #1492 | Stages T6-1b, T6-2a/b, T6-3a/b |
| T6-1b and its follow-ups | #1500 (issue #1395), #1536 (issue #1501), #1549 (issue #1532) | `.folder-roots` deny in any spelling; roots moved to `.folder-roots.json`; first-creation race closed |
| T6-2a | #1554 | Consent, floor, gate and read client (not wired to the UI yet) |
| T6-2b | #1560 | Read side wired up: run owner, restore clear, bind UI and strings |
| T6-3a | #1572 | Write side: write, move, delete, remove_temp |
| T6-3b | #1594 | Undo journal engine and boot hook |
| T6-4 | #1614 | Write tools advertised, diff card, approval bound to the shown bytes, undo UI |

The PLAN stage table ends at T6-4. `Agents/stages/1269/STAGE_T4_HANDOFF.md` ("Next stage: None") leaves the device rows and the follow-ups as the only remaining work.

## Open questions in the issue body: already settled

- "Keep 'deletes are final' (MC-3377) once real folders exist": settled by MC-8000 (`Agents/mc/1269-plan.md`). Real-folder deletes and overwrites keep a pre-image so Undo can restore them. Above the size cap the card says "No undo for this file". MC-3377 stays unchanged for in-app workspace copies.
- "Android SAF scope later": settled by MC-8003 (desktop Tauri only; Android SAF is a later ticket). No issue existed. Filed as #1920 (MC-11171).
- The request-log fence risk (T6-2b leftover) was traced in #1567, which is closed.

## PC rows (desktop release build)

- Build (by this session, log in `%TEMP%\risu1269\build.log`): release exe of origin/main `addf9e414` from worktree `.claude/worktrees/1269`, with no source edits. Built with `pnpm tauri build --no-bundle` and `CARGO_TARGET_DIR` under `%TEMP%\risu1269\target`. `RisuTanium.exe` is 82,769,920 B, sha256 `5728D2C0CE24E66599457B6A47B5A7E8BCA6FDE2258CFD57FAE874D84CC8B65E`; the tester re-hashed it. WebView2 user agent `Edg/158.0.0.0`.
- Driving:
  - one Sonnet device-tester subagent, dispatch `d1269-pc1`;
  - the page over CDP only (port 6460, a closed proxy with a loopback bypass);
  - native dialogs through named controls only: the folder picker's edit 1152 and button 1, the save dialog's edit 1001 and the open dialog's edit 1148, via WM_SETTEXT and BM_CLICK;
  - no OS keyboard or mouse input and no UIA tree dump.
- LLM: the tester's own scripted mock on 127.0.0.1:6451, with a synthetic key.
- Profile: the desktop sandbox profile (synthetic only). Its start census was `S5U3-WS`, `Workspace`, `P2 scripts`, `Workspace`: the #1268 state (`Agents/Findings-2026-12-12-1268-s5u3.md`).
- Fixtures: a synthetic folder under `%TEMP%\risu1269\pc\fx`.

The tester labelled rows OBSERVED-MATCH or OBSERVED-DIFF and judged nothing. The PASS in the Result column is this session's judgement.

| Row | Observed | Result (session judgement) |
|---|---|---|
| D1 | Pick → label `w1`. The Remove confirm text matches `folderRemoveConfirm` (it mentions undo history kept for up to 30 days). No keeps the folder; Yes returns the section to "Choose folder" | PASS |
| D2 | With the deny rule `secret/**`: `secret/hidden.txt` and `folder_list secret` show "blocked by workspace rule"; `.env` and `id_rsa` show "blocked by safety rule". The listing omits `.env`, `id_rsa`, `secret` and `CON.txt`. Searches over denied content return no matches | PASS |
| D3 | A junction, a path inside it, and a symlink: "blocked by safety rule". The junction's target was never read. The case variant `agents.md` and the 8.3 alias `LONGFI~1.TXT`: "No file with exactly that name. Names are exact; list the folder to see them." | PASS. `AGENTS.md` is already an 8.3 name and has no short alias, so the alias leg used a long-named file |
| D4 | A 308-character relative path reads (12 B). `CON.txt` (present on disk), `aux` and `nul.txt`: "blocked by safety rule" | PASS |
| D5 | Edit card at a 360 px viewport (set with `Emulation.setDeviceMetricsOverride`; the OS window stayed maximized): Allow once and Deny both inside the viewport. An external edit after the preview, then Allow once: "The file changed after the approval; nothing was written. Call the tool again." The hash is unchanged, the step is "refused", and Recent has no entry | PASS |
| D6 | Per-step Undo → "Restored 1 of 1 file." Two edits to one file, then "Undo this reply" → "Restored 1 of 1 file.", with the hash equal to the pre-reply hash. External change, then Undo → the conflict panel ("Files changed after the AI's edit"); Restore anyway restores the file. A change during an undo (a disk watcher rewrote the two not-yet-restored files about 2 ms after the first restore) → "Restored 1 of 3 files. A file changed during the undo, so nothing further was changed." (not hit on try 1, which used a blind rewrite loop and gave "Restored 3 of 3 files"; hit on try 2; the scratch fixtures were then reset by hand). While a reply in the same workspace runs, all 9 Recent Undo buttons are disabled; they are enabled after it ends (MC-9573) | PASS |
| D7 | `.rtb` saved to scratch (68,224,209 B), then restored. Consent went from 158 B to `{"v":1,"bindings":{}}`; the roots file went from 116 B to 18 B. The workspace shows "This folder is not linked on this device. Choose it to use it here." | PASS (see incident 1) |
| D8 | The same folder on a second workspace: "This folder, or a folder inside it or containing it, is already used by the workspace "D1269-A"." No binding. The picker needed two button retries before it closed | PASS |
| D9 | 6.0 MiB delete card: "Delete big6.txt (6.0 MiB) / No undo for this file". Recent lists "Delete big6.txt" with no Undo button | PASS. Observation 1 below |
| D10 | Folder renamed, then send: toast "This workspace's folder can't be found, so this reply runs without it."; the captured request's tools have no `folder_*`; the reply completes; the section shows "The folder can't be found. Choose it again." | PASS |
| D11 | File held open with `FileShare.Read`: step "failed"; tool text "The file is in use by another program; nothing was written."; content unchanged (MC-9571) | PASS |
| D13 | Mapped drive or WSL folder: not touched, by brief | UNTESTED |
| D14 | Three ordinary app-data files named like the roots directory (`folder-roots.`, `folder-roots `, `FOLDER-ROOTS`): `plugin:fs\|write_text_file` is not granted by the ACL, so `write_file` was used. Two spellings were written; Win32 folds them into one `folder-roots` directory. The trailing-space spelling gave os error 3. `invoke('folder_read_many', {root: <unpicked dir>})` → `"not-consented"`. After a real pick, writes to `$APPLOCALDATA\.folder-roots.json` and to the old `.folder-roots\roots.json` → "forbidden path"; lengths unchanged. The planted files were deleted | PASS. The row's intent (ordinary files may be written; consent is not granted by them; the native roots file cannot be written) holds |

Rows D12 (= P3, a T6-1 probe) and the macOS and Linux rows are outside this run: MC-8009(11) excludes them, and the PLAN marks macOS-native behaviour UNTESTED.

### Observation 1 (D9): "Undo this reply" after a no-undo delete

After the 6 MiB delete, the step list still showed an "Undo this reply" button. The per-step Undo checks `undoable === 'yes'` (`stepUndo` in `src/lib/Utility/ToolStepList.svelte`). The reply button instead shows when `replyUndoAvailable` (`src/ts/process/mcp/folder/folderUndo.ts`) finds `replyScope(...).steps.length > 0`. `replyScope` (`folderUndoPlan.ts`) counts every done entry that has live effects, with no undoable filter. Whether the no-undo entry counted, and what pressing the button does, were not traced or run. Filed as #1925 (MC-11173).

### Incidents

1. **First `.rtb` export attempt.** The tester's first export attempt came after several failed dialog interactions of the tester's own, ending with a repeated Save press. It ended with "The backup file is incomplete and could not be deleted by the app. Do not use it: delete it yourself, then run the backup again." No `d7.rtb` existed at the scratch path afterwards. User folders were not listed, so a stray partial file elsewhere cannot be ruled out. The cause was not investigated. The retry succeeded. Filed as #1926, a trace ticket (MC-11173).
2. **App relaunch on restore.** The restore relaunched the app (PID 28048 → 36564). PID 28048 was replaced by the relaunch; the tester stopped 36564 and its mock. No settings were changed.
3. **Driver notes.** The save dialog was found through `EnumWindows` by PID and class, not through a UIA root search. A type and id probe with no names was used once. The picker's first button invokes left the dialog open; `BM_CLICK` closed it. A recursive search of `%TEMP%` for `*.rtb` printed other sessions' scratch file names (which were not read); no user folder was listed.
4. **What reset leaves behind.** The tester unbound the folder, deleted the two workspaces and the deny rule, and deleted the 12 Utility conversations it created. The end census of workspaces equals the start census. Left in place:
   - the run's undo-journal entries and tool-audit entries (kept up to 30 days, as the remove confirm says);
   - the profile's app data, which the restore replaced with the backup taken minutes earlier.

   The fixtures and `d7.rtb` were deleted.

Raw result: `%TEMP%\risu1269\pc\RESULT.md`, screenshots `pc\*.png` and run scripts. These are scratch files and not committed.

## Still owed

- Note 9 N1: the folder feature is hidden on Android; no folder section and no `folder_*` tool in a captured request. Not run in this closeout (the brief scoped it to the PC rows). Added to the device-row tracker #349 (MC-11172).
- D13: UNTESTED (no mapped drive or WSL folder).

## Follow-ups filed (MC-11170, MC-11171, MC-11173)

| Issue | Scope | Size |
|---|---|---|
| #1916 | Cap repeated `changed` refusals per path per reply (G12, MC-8009(4)) | Tier 2, security |
| #1917 | folderclient.ts duplicated helpers; the E-a forget-failure residual | Tier 1 (Tier 2 if E-a changes code) |
| #1918 | Guard `bindFolder('')` in the consent layer (MC-9282); a remedy for bindings that name deleted workspaces (MC-9286) | Tier 1-2, persisted consent |
| #1919 | Hybrid real-folder tools: the ruling MC-8009(9) waits for, which T8 (#1271) did not give | Tier 2 sizing |
| #1920 | Android SAF folder workspaces (MC-8003), post-0.1.1, unscheduled | Tier 2 sizing |
| #1925 | Hide "Undo this reply" when no step of the reply is undoable (D9 observation, MC-11173) | Tier 1 |
| #1926 | Trace the desktop `.rtb` export "incomplete and could not be deleted" (incident 1, MC-11173) | Tier 1 trace |

All seven are on project board 1.

## Known limitations carried (not filed)

These were accepted at T6-4 Gate 2 (`STAGE_T4_HANDOFF.md`):
- X5a, the pre-consent re-check in the undo controller, is untested.
- T4-N1: the card builder's non-text throw has no test of its own.
- T4-N2: the refusal says "The file is not text." when it is the new text that is not.
- T4-N3: a lone surrogate is written as U+FFFD.

The T6-3b limitations also carry over (#1594).
