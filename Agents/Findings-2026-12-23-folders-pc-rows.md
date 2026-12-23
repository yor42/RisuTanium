# Assistant folders stage F: PC rows (#2678, Refs #2636), 2026-12-23

Docs only. Observations from the Windows desktop build on the synthetic sandbox profile, driven over WebView2 CDP by one subagent per run (F1 to F7; F2 is the diagnostic row R9). Build facts, the profile creation date, the rulings cited and the maintainer's answer on O3 come from the orchestrating session, not from the run results. No application code changed. Raw evidence (scripts, mock logs, screenshots, hashes, per-run result files) stays in scratch under `%TEMP%\risu-b715\rowsF\runs\F1..F7\` and `...\V1\`; the result files named below are the primary record. Rows are the DESIGN.md "Stage F" list (D1 `P1-P17`, `R1-R13`) plus the rows the stage handoffs owe to F (A, B, D, E2, G).

## Verdict

No FAIL. No issue was filed. Four observations were traced against source by an independent investigator (V1): three are intended, one is unspecified and safe (maintainer ruled "record only", see O3). Rows that could not be reached are named NOT RUN with the reason; they are not passes.

## What was run, on what

| Item | Detail |
|---|---|
| Code | `origin/main` `5ed599ab912fb2f7dc683e05952262669a3dae3c` (merge of #2765, stage E2), clean worktree `claude/rowsF`. R9 used `26b1065e2` (merge of #2693, the commit stage C was cut from per STAGE_HANDOFF-C). |
| Build | `pnpm tauribuild`, then `cargo build --release --features custom-protocol`, own `CARGO_TARGET_DIR`, heavy slot A held and released. Exe SHA-256 `DB6FF4F99283696BA09697373E6E0FD7414566C37E54DFEB4654AEF2B17E0386` (85,001,216 bytes), re-hashed by every runner before launch. Old build SHA-256 `4EA5EA3D5DF96EB42CB4B86317042A167DBB891DE2095FC6FD0B45314003176C`. Production `dist` (not a dev server). |
| Machine | Windows 11 Pro 10.0.26300, the maintainer's PC, WebView2. Observations only, no performance claim. |
| Profile | The declared synthetic-only desktop sandbox (`%APPDATA%` and `%LOCALAPPDATA%\io.github.yor42.risutanium`, created 2026-12-14, after the 2026-11-16 reset). Top-level names identical before and after every run; only "Synthetic N" characters and groups on screen. |
| Containment | Node `spawn` array, `shell:false`; `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS` with CDP port 9751, a host-resolver block and `--proxy-server=http://127.0.0.1:9`. The command-line read-back showed the proxy and resolver arguments on the browser process only; the renderer child carried only the debugging port (F5 to F7; F3 and F4 report two processes carrying the port without separating them; F2 saw one child). F2 printed the full resolver value; the other runs matched it by regex without printing it. WebView2 traffic only; native-side requests were not observed. No request to RisuAI, Realm or other external services was made by any runner. |
| Model endpoint | Scratch loopback mock (`127.0.0.1:9752`), scriptable tool calls, logs the offered tools and their parameter schemas. Custom API, streaming off, no key. |
| Data | Synthetic folders only, under `%TEMP%\risu-b715\rowsF\data\`. Refusal rows typed `C:\`, the user-profile root, `\\localhost\c$...` and `\\wsl...` paths into the app's own dialog to see the app refuse; nothing was listed. The maintainer's mapped drives Y: and Z: were not read. |
| Input | CDP only (`Runtime.evaluate`, `element.click()`, in-page key events, `Page.reload`, `Page.captureScreenshot`; real CDP mouse clicks where user activation was needed; `Page.setInterceptFileChooserDialog` for web-view choosers). The app's own native folder, open and save dialogs were driven by window messages to the dialog's own window (`WM_SETTEXT` on the edit, `BM_CLICK`), found by the app PID (DV8, MC-12764). |
| Verification | V1 (a read-only investigator) traced O1 to O4 below against source. A fresh doc-verifier then checked this file against the run results (78 claims: 64 verified, 4 wrong, 10 unsupported, 8 omissions); every correction is applied here, see `Agents/stages/2678/STAGE_HANDOFF.md`. |

## Verdicts

PASS = observed behaviour matches the quoted expectation. Evidence per row is in the run result named in the last column (`F1-result.md` etc., in `%TEMP%\risu-b715\rowsF\runs\<run>\`).

### D1 P-rows

| Row | Verdict | One line | Run |
|---|---|---|---|
| P1 two grants, different rights | PASS | Read-only and read+create+edit grants; a write right forces Read (checkbox disabled and checked); only Session and Remember offered (no Once); a duplicate name is refused on both exact and different-case spelling. | F1 |
| P2 four overlap cases | PASS | Another assistant same root, a folder inside, a folder containing: refused at "Give access" with the manager's overlap text; same assistant same root replaces. | F1 |
| P3 8.3, junction, loopback UNC | PASS | 8.3 spelling and a junction resolve to the same folder and give the overlap refusal; `\\localhost\c$\Users\...` and `\\127.0.0.1\c$\...` give "This folder is on this PC. Pick it by its drive path." | F1 |
| P4 junction inside a grant | PASS | `folder_list` shows the junction as `link:true`; list into it and read through it answer "not allowed in this workspace"; search through it finds nothing. | F3 |
| P5 drive root, profile root | PASS | `C:\` and the profile root are refused with their own texts; `\\localhost\c$\` gives the drive-root text (O1). | F1 |
| P6 restart and reload | PASS | Grants file bytes identical across a restart; Session grants gone, Remembered back (state "Not checked yet" until a run opens them). Restarts were kill-restarts (see Deviations). | F1 |
| P7 rename, delete and recreate | PASS | Renamed: `root-missing` ("Folder not found"); recreated at the same path: `identity-changed` ("Folder changed"), no silent re-grant; renamed back: ok. | F1 |
| P8 full `.rtb` restore | PASS | Grants gone, delete switch off, the grant audit entries (`folderGrant`) removed, older workspace-folder lines kept. Delete slots "stale by epoch" not exercised (no delete slot existed). | F7 |
| P9 revoke, narrow, revoke all | PASS | Narrow applies at once ("Access reduced."); Remove one has no confirm; Remove all confirms, No keeps, Yes empties. | F1 |
| P10 grants file `{"v":99}` | PASS | Notice "Saved folder access can't be read, so none of it is used." and a "Remove all saved folder access" button; No leaves the bytes; Yes writes `{"v":2,"grants":[]}`. Original bytes restored afterwards (SHA-256 checked). | F1 |
| P11 forged, closed, foreign handles | PASS (diagnostic) | `bad-handle` for forged and closed handles; a root string naming a grant root answers `not-consented`; handle plus root, or neither, answers `invalid`. A "foreign" handle could not be issued (run open returns no handle for a made-up subject). | F1 |
| P12 pick then cancel | PASS | Nothing added; `folder_check_root` on a never-consented path answers `not-consented`. | F1 |
| P13 network share | NOT RUN | The only shares are the maintainer's mapped drives and the machine's own admin shares (admin shares of this PC would be `this-pc` by P3, inferred). | F1 |
| P14 `.bin` import with approvals | PARTIAL | Grant and a workspace tool approval were cleared (grants `[]`, switch off, tool approvals none). Script approval and stdio approval not created (NOT RUN), failing-clear notice not safely causable (NOT RUN), the unsaved-edits question was never asked (NOT RUN). | F7 |
| P15 USB stick | NOT RUN | No removable volume. | F1 |
| P16 own restore point | PASS | Grant of an assistant present in the restore point kept; the grant of the assistant missing from it is gone after start-up. | F7 |
| P17 WSL | PASS (with O1) | `\\wsl.localhost\Ubuntu\home` and `\\wsl$\Ubuntu\home` give "Folders in WSL can't be used..."; the distro was never listed. `\\wsl$\Ubuntu` (the share root) gives the drive-root text, by design (O1). | F1 |

### R rows

| Row | Verdict | One line | Run |
|---|---|---|---|
| R1 custom name, alias `enum` | PASS | Edited name stored only when edited; 42 Korean syllables accepted, 43 (129 bytes) and 129 ASCII bytes refused ("This name is too long. Use a shorter one."). The `enum` reaches the provider request unchanged on the OpenAI-compatible path (Risk 3 for that path only). The `enum` lists every granted alias in every folder tool; only the tool set is filtered by rights (see Notes). | F3 |
| R2 paused line | PASS (note) | Workspace folder present: line shown, no grant tools offered, the `folder` argument ignored; tap focuses the manager "Folder access" heading. Folder missing: line stays, no grant tools. Binding removed: line gone, grant tools offered. The missing-folder notice text was not found after the reply (see Notes). | F3 |
| R3 narrow or remove mid-reply | PASS | Both: step "folder access changed", model gets "Tool folder_write was not run: access to that folder changed during this reply. Continue without it.", no file written, no card. | F3 |
| R4 grant Undo | PARTIAL | Undo from the step list and from the manager "Recent folder changes" both restore ("Restored 1 of 1 file."); the Remove line shows only with undoable changes and the Narrow panel has none. Undo is disabled while a run of the assistant is active, in whichever chat, and re-enables by itself. A stopped run held on a slow model request did not keep Undo disabled; the row's "slow tool call" case was not reached (O2). | F4 |
| R5 "this reply" cover | PASS | A second write in the grant and a write at the grant root both ran with no card, labelled "allowed for this reply"; the cover is per grant (O4). | F4 |
| R6 Remember "always" and Session | PASS | Remember "always" covers the next write after a kill-restart (row state "unchecked"); Session "always" is gone after reload; both end on a rights narrow. | F4, F6 |
| R7 auto-create n=2 plus `.ps1` | PASS | Two creates added with no card ("added without asking"), the third carded ("Asked because this reply has used its 2 allowances for new files without asking."), `x.ps1` carded ("...files that can run as programs always need approval.", buttons Allow once, Deny, Stop). Existing file: "...this file already exists. Only new files are added without asking." Missing subfolder: folders created, not counted. The "no Undo" reason was not reached (NOT RUN). | F6 |
| R8 v1 to v2 | PASS | The v1 empty file became v2 at the first grant. A hand-built v1 file with one row loaded as a remembered row ("Can't be checked" after a run open) and the file stayed v1, byte-identical. | F1 |
| R9 pre-C build (diagnostic) | OBSERVED | The old build (`26b1065e2`) answered `folder_grants_list` with `{"grants":[],"store":"unreadable"}`, showed no folder section at all (F2 saw no folder section on the one old-build page it read; the likely reason, that the access manager arrives with stage B, is an inference), and left the v2 file byte-identical (SHA-256 `888B3B69...31A34` before, after the old build and after the current build); the current build read it normally again. | F2 |
| R10 delete cover, switch on, off, on | PASS | The cover did not survive off and on; the next delete asked again; switch-off emptied the delete slots in the grants file. | F5 |
| R11 moved-folder notice | PASS (partial) | Missing and replaced notices show once per chat per reason, again in the next chat. The "can't be opened" notice was not produced (NOT RUN). | F5 |
| R12 plugin-model line | PASS | A synthetic V3 provider plugin loaded; with its model the line reads "This model can't use tools, so folder access is paused in this chat."; no request reached the mock. The provider-permission prompt was answered No. | F3 |
| R13 `.bin` import clear | PASS | Approval log 80 to 13 entries: auto-create, saved-approval, this-reply and "Always allowed" entries gone, older workspace lines kept; grants file `{"v":2,"grants":[]}`. | F7 |

### Owed by stage handoffs

| Row | Verdict | One line | Run |
|---|---|---|---|
| A, B bind confirm | PASS | The confirm for an assistant with grants carries "Folders that ... has access to can be used in this chat."; the control assistant without grants has no such line. | F3 |
| B add, narrow, re-pick (name kept), remove, Remove all | PASS | "Choose again" keeps the name; Remove all confirm No keeps, Yes empties. | F1 |
| B keyboard-only | PASS (note) | Tab order and focus after each action read; focus lands on the new row's alias after Add. Tab did not reach the Remember radio (radio group, arrow keys not tried). | F1 |
| B 360 px and 200% | PASS | 360 px: scrollWidth 360, no overflow; 200% by CSS zoom and by emulation at DPR 2: no overflow. Overrides cleared and read back. | F1, F6 |
| B claim older than 10 minutes gives `claim-gone` | NOT RUN | Not waited. | F1 |
| D card alias, buttons, Session line | PASS | Allow once, this reply, always, Deny, Stop; the Session card adds "Session access ends when the app restarts or its window reloads, and this \"always\" ends with it." | F4 |
| D Settings label | PASS | "Offer \"this reply\" and \"always\" for file deletes in workspace and assistant folders"; off by default. | F5 |
| D saved approvals, per-slot remove, focus | PASS | Per-slot remove: focus moves to the remaining remove button, then to the row alias; "Saved approval removed."; the line before Narrow, Choose again, Remove and Remove all is wired through `aria-describedby`. A narrow ends both slots. Remove and Remove all were not pressed (would remove grants). | F5 |
| D shared per-reply count | PASS | Limit 3: three covered changes (writes and a delete), the fourth and fifth ask with "This reply has made 3 changes without asking, so this one asks." | F5 |
| E2 manager control and statement | PASS | The control exists only with Create ticked; the statement is visible before it is ticked; 0, 51, 3.5 and empty are refused ("Enter a whole number from 1 to 50."); 1 and 50 typed (statement updated), 2 accepted and submitted; "Choose again" starts from the row's count. | F6 |
| E2 Lower and Turn off mid-reply | PASS | Applied at the next create; "always" stays; also on a Remembered row in state "Not checked yet" right after a restart. | F6 |
| E2 Session auto ends at reload | PASS | | F6 |
| E2 labels | PASS | Step list "added without asking"; log "New file allowed without asking" and "Allowed without asking (saved approval)". The "this reply" label ("Allowed for this reply (by you)") was seen in F4's log, not re-run in F6. | F6 |
| G manager Undo and Remove lines, Undo during a run | PASS (see R4) | | F4 |
| V06 "Once via Attach" | NOT RUN | The build has no folder Attach control; DESIGN puts the Attach and Once flow out of scope (D2-1). | F4 |
| V06 pending-entry resolution | OBSERVED | See O3. | F4 |

## Observations traced to source (V1)

Report: `%TEMP%\risu-b715\rowsF\runs\V1\V1-result.md`.

- **O1, INTENDED.** `\\wsl$\Ubuntu` and `\\localhost\c$\` (share roots) answer the drive-root text because `check_root` refuses a root with no parent before the host-name test (`src-tauri/src/folder_fs/roots.rs:439-450`, `grants.rs:857-867`); D1-DESIGN 6.6 and 6.7 put `check_pick` before the this-PC rule. A different text for share roots would be a product change, not a fix.
- **O2, INTENDED (partly code-derived).** The per-subject run count drops in the run function's `finally` (`utilityConversation.svelte.ts:2060-2062, 2542-2551`); a model request that rejects on abort unwinds at once, so Undo re-enabled while the mock still held the request. A held tool call would keep the count; that case was not exercised and the 2.4 s is not derivable from code. R4's "slow tool call" half stays open.
- **O3, UNDETERMINED, safe.** An undecided grant card stays open, unchanged, when its grant is removed in the manager. No code dismisses it. Allow once then writes nothing and the model gets the "access changed" text (`toolAuthorize.ts:768`, `folderApproval.ts:313-315`). The design (MC-14948) speaks of "the next file call", not an open card. The maintainer was asked in this session (2026-12-23) and chose "record only": no issue, no change.
- **O4, INTENDED.** The "this reply" cover key has no path component (`toolAuthorize.ts:720,729`, `folderTier.ts:36-46`); DESIGN SD1 "this reply covers that grant only". The `r5top.txt` write at the grant root was covered as designed.

## Notes (not findings)

- R1: the brief expected a read-only grant to be absent from write-tool enums. The code limits the `folder` enum to all aliases and filters only the tool set (`advertisedFor.ts`, its own doc comment); a write to a read-only alias is refused with "This folder access does not allow that; nothing was done." Design-consistent.
- R2: after the bound workspace folder was renamed, the page text did not contain `folderNotFoundNotice`. It may be transient or belong to the workspace feature (not assistant folders); not investigated and not filed.
- F1 saw two spellings of the same protection on `Give access`: the overlap refusal in the manager form uses the manager's `overlap` string, and `folderRefusedOverlap` was never displayed. Different surfaces, no mismatch claimed.
- F4: re-adding a Session folder showed "Recent folder changes" entries from the earlier grant of the same folder (journal entries match the folder). Not investigated.
- The `.bin` import added no "Restore installed" log entry; the `.rtb` restore did (5 to 6); the internal restore did not. Observed only.
- No notice text was visible after any import or restore (the app relaunches); only the confirm texts were recorded.
- `Tool folder_list is not allowed in this workspace.` is the shared refusal text for a link or path escape, as in the 2026-12-14 H4 row.

## Deviations and incidents

- No clean quit over CDP: `plugin:window|close` is denied by an ACL, the quit event is ignored and `window.close()` leaves `risuai.exe` alive, so every "restart" was a `Stop-Process` of the runner's own recorded PIDs (kill-restart), never an image-name kill. The grants file was intact every time.
- F1: a mistyped WSL path made the app's folder dialog show an error box; the runner pressed its OK with `BM_CLICK` (outside the briefed element list, on the app's own dialog) and cancelled the dialog.
- F3 and F5 started their loopback mock with `Start-Process` instead of a `spawn` array (loopback only, own PID recorded); F6 and F7 used `spawn`.
- F4 listed node processes once to find its mock and stopped only its own PID.
- Runs past the soft limit: F3 about 55 min (limit 30), F4 about 45 min (limit 35), F1 more than 30 min (no actual stated), F6 about 35 min; no row was cut for it.
- F1: one script typed the second assistant's name into the first assistant's name field; corrected through the same field. F3: dlg.ps1 timed out twice looking for a file dialog (none existed, no side effect) and a first "Remove folder" confirm was answered late. F4: a stray new-conversation confirm sat open and was answered late; two script bugs left superseded attempts. F5: the first click on a "this reply" button did not resolve its card (a second click did; cause unexplained), a stray CDP click hit the manager Presets tab, a script burned a five-item mock queue with no assistant bound, and the model settings page showed stale "Could not refresh. Showing data from 2026. 12. 18." text. F7: one extra Yes click after the save dialog found no button (no effect).
- F7 replaced the profile with the runner's own `.bin` and `.rtb` exports (the profile now equals its 13:40 export; grants, chats and settings made after that were dropped, as the rows required).

## State left in the sandbox profile

Grants file `{"v":2,"grants":[]}`, delete switch off, change limit 20, no workspace tool or script approvals. Global Chat Bot model is Custom API at `http://127.0.0.1:9752/v1/chat/completions` (request model `mock-f3`, no key; was Google Cloud Gemini Flash 3 Preview). Presets and assistants "Untitled task preset", "Synthetic F1 assistant" and "Synthetic F1 other", one workspace "Workspace" and synthetic Utility conversations may remain (F7's restore restored the state of 13:40). Scratch folders remain in `%TEMP%\risu-b715\rowsF\data\`. No process of the runs is alive. The maintainer or lane A may reset the model and remove the synthetic assistants.

## Not run, in one place

P13 network share; P15 USB; P14 script and stdio approvals, the failing-clear notice and the unsaved-edits question; R4 stopped run holding a slow tool call; R7 "no Undo" reason; R11 "can't be opened" notice; a Once grant (the manager offers no Once and no auto for it); the step-list Undo disabled state during a run (only the manager buttons were read); claim older than 10 minutes; Once via Attach; Tab to the Remember radio and arrow keys; Android (no device row by design per DESIGN "Android", the Vitest `folder-unsupported` guards stand in).
