# Findings 2026-12-18: always-on assistant, experiment (a) on a Node-hosted page

Refs #2150. This is the one first experiment proposed in section 7 of
[Findings-2026-12-18-always-on-assistant-review.md](Findings-2026-12-18-always-on-assistant-review.md).
It was a throwaway run: no application code is committed, no ticket is created and no decision changes. MC-3370 stands as
written; this report only informs whether to revisit it.

Labels: **MEASURED** = observed in this run (screenshot, log, file or command output named); **INFERRED** = read from
source, not exercised; **UNMEASURED** = not observed and not established from source.

Source citations are against origin/main `9e03d6621f28e248cabd936fc3f4cb3da6b16f8a` (the patch below reverted).
Raw evidence stays outside the repository under `%TEMP%\risu-b715\aoexp\` and is referred to below by path relative
to that folder.

## Verdict

**Defer.** Capability (a) works for tools, the virtual workspace, approval cards, the consent audit and shared presets
when the two browsers take turns (MEASURED, steps a to c). It does **not** pass the "no data loss" bar, and the break is
in storage plumbing, not in consent. The measured loss is in the re-run of step d (r2, below). Two browsers had the same
conversation open. When one saved a turn, the other was parked behind "Another tab saved changes to your data. Reload to
see them. **Nothing in this tab is unsaved.**" At that moment its Utility input still held typed text. After "Keep
reading (this tab cannot save)", the parked tab still let Send run: the model answered from the stale context, and the
turn and reply showed on screen. The page could not save them. Its rescue was an automatic .bin export, which by its own
warning leaves out Utility and Hybrid conversations. Reload then dropped the turn and the reply. A browser that closes
mid-run also loses its in-flight reply and any open approval, because the run lives in the page (MEASURED, step b;
known design, review E10). The approval cards and the audit worked on both browsers.

Run 1's step d is withdrawn as evidence of loss. The peer prompt was already on the PC before the scripted send, and
nothing shows its text ever reached the input (see step d).

What would have to change before (a) is worth revisiting MC-3370 (INFERRED, not designed or tested):
1. The Utility input must count as a draft for the peer prompt. `src/ts/storage/store2/ui/peerUi.ts:291-299` picks the
   "Nothing in this tab is unsaved" title when `live().drafts` is false. That flag is `hasLocalDrafts()`
   (`globalApi.svelte.ts:1496`, `localDrafts.ts:65-67`), and no file under `src/lib/Utility` or
   `src/ts/process/utility` imports `localDrafts` (grep, MEASURED).
2. A parked page must not start a Utility run it cannot save, or must say so before Send. In r2, after "Keep reading
   (this tab cannot save)" was chosen (no lasting marker stays on the page), Send called the model, which on a workspace run could also mean tool calls (UNMEASURED on a parked page).
3. The Node rescue path must hold what it promises. The park question says the automatic .bin includes "its unsaved
   changes" (`saveLoop.ts:1379-1393` starts it), but a .bin has no place for Utility/Hybrid conversations; its first
   confirm says the same of task presets (r2 S6). An .rtb-shaped rescue, or saving the Utility turn some other way, would be needed.
4. Whether a reply should survive the browser closing is capability (b)/(c). It was out of scope and was neither built
   nor tested.

## Patch (throwaway, not committed)

Saved as `throwaway.diff` (SHA-256 `41049079AC12A09A8273F3C63F02854A4DD2D3C5FF6EC590B606E5ACF73F2589`): 3 files, +7/−2,
line endings preserved. It was reverted from the worktree with `git checkout --` before this report was committed
(`git status` clean).

| File | Change | Why |
|---|---|---|
| `src/lib/Utility/utilityGate.ts` (import at the top; `utilityVisible`, line 12) | imports `isNodeServer` from `src/ts/platform.ts`; the return becomes `mode.kind === 'store2' && (isDesktopTransport() \|\| isAndroidTransport() \|\| isNodeServer)` | shows the Utility and Hybrid home tabs on a Node page |
| `src/ts/process/utility/utilityConversation.svelte.ts` (import at the top; `utilityAvailable`, line 473) | same `\|\| isNodeServer` added to `utilityAvailable()` | lets sends and the other `utilityAvailable` callers run on a Node page |
| `src/ts/process/utility/pureToolsGate.ts` (`pureToolsAllowed`, line 20) | inserts `if (enabled && model === 'reverse_proxy') { return true }` before the existing refusal | experiment-only: the mock is reached through Custom API (`reverse_proxy`), which `pureToolsAllowed` normally refuses; without this the pure tools (PT-1) could not be offered to the mock |

`isNodeServer` is `globalThis.__NODE__` (`src/ts/platform.ts:20`), which the Node server injects into the page head
(`server/node/server.cjs:1393`). These two gates are the only Utility platform checks that the UI callers use
(INFERRED from the caller survey in the review's appendix). Folder tools keep their own desktop-only gate,
`folderAvailable()` (`src/ts/process/mcp/folder/folderConsent.ts:485-487`), and stayed off. That was the intent, and it
was not exercised.

Build: `node node_modules/vite/bin/vite.js build` with `--max-old-space-size=8192`, exit 0 (`build.log`). The `dist`
manifest has 1101 files; manifest SHA-256 `C6E2F79AFCF6B06C41449A043A632078A979049308D9BDAA6BCFD925146728FD`
(`dist-manifest.txt`).

## Setup (MEASURED)

- Node server `server/node/server.cjs` on 127.0.0.1:6271 with a scratch data folder (`srv\save`, since deleted) and a
  scratch password. Log `out\server.log`; it has no hub or `/hub-proxy` lines.
- Mock LLM `scripts\mock.mjs`, OpenAI-compatible, on **127.0.0.2**:6272. Log `out\mock.log`. It was first started on
  127.0.0.1. The page then plain-fetched it from the browser, because `127.0.0.1` is a known host
  (`globalApi.svelte.ts:1672`, `decidePlainFetch` at `src/ts/network/androidHttp.ts:23-30`). Moving it to 127.0.0.2
  forced the server relay (`/proxy2`), which a phone needs anyway. Relayed mock requests show `ua:"node"`,
  `via:"127.0.0.1"`.
- PC: own Chrome with CDP on 6273 (`launch-chrome.mjs`, profile `pc-profile`, since deleted). Proxy refusals (Google
  background hosts only) are in `out\pc\proxy-refusals.jsonl`.
- Phone: Note 9 SM-N960N, Chrome, under lease `aoexp-r1` through the device guard. One device-tester run
  (`dev1\BRIEF.md`, result `dev1\result.md`, command log `dev1\adb-commands.log`, shots `dev1\shot-*.png`).
  `reverse tcp:6271 tcp:6271` and `forward tcp:6274` for CDP were both removed at END. Wi-Fi was off and unassociated at
  start and end.
- Task preset "AOEXP preset": persona "PERSONA-AOEXP speak plainly", Custom API
  `http://127.0.0.2:6272/v1/chat/completions`, model `mock-aoexp`, streaming off. One workspace named "Workspace".

## Step a: pure tools and the virtual workspace

| Claim | Label | Evidence |
|---|---|---|
| With the patch, the Node page home shows Roleplay / Hybrid / Utility, all enabled, with no "coming later" tag; the phone home shows the same | MEASURED | `out\shots\pc-02-home.png`; `dev1\result.md` P1 |
| Pure tools ran on the PC (calculate = 14, roll_dice "Rolled 2d6: 8", convert_units "10 km = 6.213711922 mi") and on the phone (calculate 6*7 = 42), each shown as a "ran" step | MEASURED | `pc-a1.png`, `pc-a1b.png`; `dev1\shot-P3*.png`; `out\mock.log` (phone request at 05:11:12.889Z offered `current_time, calculate, roll_dice, convert_units`) |
| Pure tools are offered only without a workspace; with one, only the 7 workspace tools are offered | MEASURED (mock `tools` lists) / INFERRED rule at `utilityConversation.svelte.ts:1485` | `out\mock.log` |
| `write_file` showed the approval card "Allow this tool call?", source `internal:workspace`, with Allow once / Allow file writes for this reply / Always allow this tool in this workspace / Deny, on both browsers | MEASURED | `pc-a2.png`; `dev1\shot-P4d.png` |
| Allow once wrote the file (`{"path":"notes.md","size":30,"created":true}` on the PC, `phone.md` size 17 on the phone); Deny sent "Denied by the user: write_file" to the model | MEASURED | `pc-a2-after.png`, `pc-a3.png`; `dev1\result.md` P4; `out\mock.log` |
| The workspace is shared through the server: the phone's `list_files` returned the PC's `notes.md` and its own `phone.md` | MEASURED | `dev1\result.md` P4 |
| The consent audit is one server-held key, `consent/tool-audit.json` (`src/ts/process/mcp/toolAudit.ts:18`). It holds the PC's `once` and `deny` and the phone's `once`, with different `launch` ids, and nothing was lost | MEASURED | `out\tool-audit-final.json` |
| The audit is safe when two browsers write at the same instant | INFERRED only: `writeGuarded` re-reads and retries on `StoreVersionConflictError` (`toolAudit.ts:434-450`). The writes in this run were seconds apart, so the retry path was not exercised | — |
| Task presets, workspaces and conversations are shared, not per device: the phone saw the PC's preset, workspace and conversations, and the reverse | MEASURED | `dev1\result.md` P1/Q1; `pc-c1-hybridhome.png` |
| The preset editor note reads "Task presets are saved on this device and in full .rtb backups" (`src/lang/en.ts:6289`); the workspace intro at `en.ts:6472` has the same wording. On a Node page that is wrong: they are saved on the server, for every browser. r2's backup confirm repeats it ("1 task preset … is saved on this device") | INFERRED (source; `pc-04-preset.png` shows only the note's tail behind the model picker) / MEASURED for the r2 confirm text | `r2\run-notes.md` S6 |
| The "built-in tools" switch is per browser (`localStorage`, default on) while the presets it pairs with are shared | INFERRED | `src/ts/process/utility/builtinToolsPref.svelte.ts:20-31` |

## Step b: close one browser mid-run

| Claim | Label | Evidence |
|---|---|---|
| PC, approval card open: the tab was closed with the card showing (card shot 05:04:56Z, closed shortly after; the close time was not saved to a file). Reopened, the conversation shows the user turn and "No reply was received. Send a message to try again."; no card, no tool step. `plan.md` was never written: the phone later listed only `notes.md` and `phone.md` | MEASURED | `pc-b1-card.png`, `pc-c3-bpc.png`; `dev1\result.md` P2, P4 |
| Phone, reply in flight: sent with a 30 s mock delay at about 05:12:46.5Z; Chrome force-stopped at 05:12:54.3Z. The server relay dropped the reply: mock `replyDroppedSocketGone:true` for reqId `qb4ixx` at 05:13:16.524Z. Both the PC and the reopened phone then show the user turn with "No reply was received." and no tool step | MEASURED | `out\mock.log`; `dev1\result.md` P5, Q1; `pc-c2-bphone.png` |
| The mock's `clientClosedBeforeReply:true` line at 05:12:46.512Z is an artifact of the mock (the request's `close` event fires once its body is read), not a sign that the phone left early | MEASURED (timing: 1 ms after the request) | `out\mock.log`; `scripts\mock.mjs` |
| The interrupted state is derived, never stored: "no run and the last turn is the user's" | INFERRED | `utilityConversation.svelte.ts:644-648` |
| Saved state after b: the user turn is saved; no assistant turn, no tool result, no approval record (the audit has no `plan.md` entry) | MEASURED | `out\tool-audit-final.json`; screens above |

## Step c: open the same conversation on the other browser

| Claim | Label | Evidence |
|---|---|---|
| The PC Hybrid home listed every phone conversation with the shared preset and workspace; opening the phone's interrupted conversation showed its user turn and "No reply was received. Send a message to try again." | MEASURED | `pc-c1-hybridhome.png`, `pc-c2-bphone.png` |
| The phone opened the PC's interrupted conversation the same way, with no approval card and no resend button | MEASURED | `dev1\result.md` P2, `dev1\shot-P2*.png` |
| Nothing resumes a run on the other browser: the reply is gone and the user must send again | MEASURED (no reply shown) / INFERRED (the run is page-held; review E10) | as above |

## Step d: save from both at once

### Run 1 (PC and phone): no loss shown

Sequence: the PC opened the shared conversation "AOEXP-A2" at about 05:14 and kept it open. The phone opened it too and
sent "AOEXP-D-PHONE phone turn" (mock 05:15:17.541Z, reply "plain reply, no tool"). A script then tried to type
"AOEXP-D-PC pc turn" on the PC and press Send (its mock arming at 05:15:40.497Z).

| Claim | Label | Evidence |
|---|---|---|
| The PC was parked by itself, with no user action, between 05:14:05Z (`pc-d0-a2open.png`, no prompt) and 05:15:35Z (`pc-d1-before.png`). The prompt read "Another tab saved changes to your data. Reload to see them. Nothing in this tab is unsaved." (`peerCleanCommit`, `en.ts:7317`) with Reload / "Keep reading (this tab cannot save)", shown as a modal over the Utility screen. The phone's turn was not shown underneath | MEASURED | `pc-d0-a2open.png`, `pc-d1-before.png` (byte-identical to `pc-d2-after.png` and `pc-d3-after.png`) |
| The scripted send went into the modal: no request reached the mock after 05:15:40.497Z, and the input was empty before and after. Nothing shows the text ever reached the input | MEASURED (no request; empty input) / UNMEASURED (whether text was typed) | `out\mock.log`; `pc-d1..d3` |
| After Reload, AOEXP-A2 on the PC holds A2, A3 and AOEXP-D-PHONE with its reply, and no AOEXP-D-PC; the phone before and after its own reload the same | MEASURED | `pc-d5-a2-after-reload.png`; `dev1\result.md` R1, R2 |
| The phone, as the last writer, saw no notice at any point | MEASURED | `dev1\result.md` R1 |
| The consent audit and the task preset were intact afterwards | MEASURED | `out\tool-audit-final.json`; `dev1\result.md` R2 |

Run 1 shows that the peer park works and needs no user action. It does not show a loss. The gap (text typed before the
park) was re-run as r2.

### r2 (PC only, two Chrome profiles): typed text, Keep reading, Send

Same patch, rebuilt; a fresh scratch server and mock; Chrome A (CDP 6273) and Chrome B (CDP 6275) with separate
profiles; Hybrid, no workspace. Raw outputs: `r2\run-notes.md`, `r2\mock.log`, `r2\r2-*.png`.

| Claim | Label | Evidence |
|---|---|---|
| A sent a baseline turn; B listed and opened it | MEASURED | `r2\mock.log` 05:27:46.323Z; `r2-B00-afterpw.png` |
| A typed "R2-A-DRAFT typed before peer" without sending (input value read back), no prompt | MEASURED | run-notes S1, `r2-S1-A-typed.png` |
| B sent a turn (mock 05:28:24.189Z). By 05:28:42Z A showed the same "Nothing in this tab is unsaved." prompt **while its input held the typed text** | MEASURED | run-notes S3, `r2-S3-A-prompt.png` |
| After "Keep reading (this tab cannot save)" the text was still in the input and Send was enabled. Send ran: the mock got "R2-A-DRAFT…" at 05:28:53.894Z and A showed the turn and the reply. A's prompt held 4 messages, the same count as B's own second send, so B's turn was not in it | MEASURED / INFERRED (stale context, from the message count) | run-notes S4, `r2\mock.log`, `r2-S4b-A-aftersend.png` |
| B, reloaded, had its own turn and no R2-A-DRAFT | MEASURED | run-notes S5, `r2-S5-B-reloaded.png` |
| A then started an automatic .bin export of the tab (`saveLoop.ts:1379-1393`, Node only). Its confirms said the .bin leaves out the task preset, usage statistics and "1 saved Utility or Hybrid conversation". The following park question said the automatic backup was made "including its unsaved changes", with "Reload (this tab's unsaved changes are lost)" / "Export this tab first, then reload" | MEASURED (texts) | run-notes S6, `r2-S6a..c` |
| Whether the download landed: the redirected folder stayed empty and no file of that name is in the user's Downloads | UNMEASURED | run-notes S6 |
| After "Reload (this tab's unsaved changes are lost)", the conversation on A has B's turn and **no R2-A-DRAFT and no reply to it**. A's turn and reply are lost, and the rescue file by its own warning cannot hold them | MEASURED | run-notes S7, `r2-S7-A-reloaded.png` |
| Why the prompt said nothing was unsaved: its title depends on `hasLocalDrafts()` (`src/ts/storage/store2/ui/peerUi.ts:291-299`, `globalApi.svelte.ts:1496`), and Utility registers no local draft | INFERRED (no `localDrafts` import under the Utility folders, MEASURED by grep) | source |
| Whether two desktop windows reach the same state, and whether a parked page's workspace tool calls write files | UNMEASURED | — |

## Other things capability (a) makes visible

- **First phone boot:** the password dialog returned "Password incorrect" once. A second try gave the page
  "store2-profile-unwritable: A store2 profile exists on a store this page cannot write." with a reload button, and the
  reload then loaded normally (MEASURED, `dev1\shot-P1e.png`, `dev1\shot-P1g.png`). The cause, typing through CDP
  versus a real auth or boot-order defect, is UNMEASURED. The PC's password entry worked first time (`pc-01-afterpw.png`).
- **Model routing differs by host name:** a model endpoint on `localhost`/`127.0.0.1`/`0.0.0.0` is fetched by the
  browser itself, any other host goes through the server's `/proxy2` relay (MEASURED by the two mock runs; source
  `globalApi.svelte.ts:1672`, `androidHttp.ts:23-30`). For a phone, a "localhost" endpoint therefore means the phone,
  not the server (INFERRED).
- **The run lives in the browser:** closing it ends the run and drops the reply, even though the server is still up
  (step b). An always-on assistant on the server would need the run itself server-side, which is capability (b)/(c).
- **Custom API and pure tools:** without the experiment-only change, Custom API presets get no pure tools
  (`pureToolsGate.ts:20-25`, INFERRED).
- **Not observed:** no server errors in run 1 (`out\server.log`), no hub traffic, no native-only assumptions failing on
  the Node page for the tested paths. r2's server log has one "Unknown public key" line, after B's first connection; its
  cause is UNMEASURED and nothing visible failed. Scripts, skills, MCP servers and folders were not tried (UNMEASURED).

## Disclosures

- The pure-tools change in the patch makes the tested path differ from shipped behaviour for Custom API presets.
- One PC "Deny" click by visible text did not register. It was repeated at the button's located centre (626, 778).
- On the phone: one guard usage error (exit 2, nothing ran) was corrected once. The runner tapped the reload button on
  the store2-profile-unwritable page, which the brief did not name. It used KEYCODE_BACK only to hide the keyboard, and
  tapped History once without touching "Delete all". Its first-run password screenshots show the scratch password,
  which is now deleted with the server (`dev1\result.md` Disclosures).
- The PC overlay and preset selection had to be fixed before the first send went out. No send was lost to it.
- r2 was added after Gate 2 rejected run 1's step d. It rebuilt the patched page and a fresh scratch stack on the PC
  only, with no device and no lease. In r2 the backup confirms were answered YES, to follow the rescue flow to its
  end. Chrome A's downloads were redirected by CDP to `r2\dl`, which stayed empty.
- No requests went to RisuAI or Realm services. No signing secrets were read. The Fold 7 and Tab S9 were not touched.

## Cleanup (MEASURED)

- `workflow-device-reset.mjs end`: `status ok`, `baseline equal`, `needsReset false`, lease `released`
  (`dev1\reset-end-evidence.md`, `dev1\census-end.txt`). The runner's END: `reverse --list` and `forward --list` empty,
  net-status `wifi_enabled=off associated=no`.
- Stopped only recorded PIDs (server 664, mock 65336, Chrome 17688 and its launcher 52052, lease renewer). Afterwards
  nothing listens on 6271, 6272 or 6273.
- Deleted the scratch data folder, server password, Chrome profile, the worktree build output and the worktree's
  `node_modules` junction (link only; the shared `node_modules` is intact).
- Dispatch `aoexp-dev1` finished as `completed`.
- r2: stopped its recorded PIDs (server 24984, mock 20208, Chromes 29792 and 64928 with their trees; the launchers had
  already exited). Nothing listens on 6271, 6272, 6273 or 6275. Deleted r2's scratch server folder, both Chrome
  profiles and the server password. Reverted the patch again (`git status` shows only the two documents), and removed
  the worktree `dist` and `node_modules` junction again (`r2\run-notes.md`).
- Kept: `throwaway.diff`, logs, screenshots, `tool-audit-final.json`, `revisions-final.log`, the device run folder and
  `r2\`, all under `%TEMP%\risu-b715\aoexp\`.
