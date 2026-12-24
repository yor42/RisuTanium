[EDITORIAL]

# Gate 1 r2 review: batch wsui2622 (#2622 files panel, #2624 Undo history, #2823 per-run Undo)

Reviewer: opus-reviewer, fresh instance, read-only. Date 2026-12-24.
Plan: `C:\Projects\RisuAI\.claude\worktrees\wsui2622\Agents\stages\2457\PLAN-wsui.md` (r2, 27730 bytes, untracked). Prior round: `Agents\stages\2457\wsui-g1-r1.md` (r1 [REJECT], F1-F3 SUBSTANTIVE, F4-F7 EDITORIAL). Rulings: `Agents/mc/wsui2622.md` MC-15860..15863 (not reopened).
Snapshot: worktree `claude/wsui2622`, HEAD 88eba0c0d; `git status --short` shows only the untracked `Agents/mc/wsui2622.md`, `PLAN-wsui.md` and `wsui-g1-r1.md`. Source reads only; no tests executed (Gate 1).

## Summary

All three r1 SUBSTANTIVE findings are closed in the r2 plan, and each closure holds against the source:
- F1: `isUndo` items are never grouped.
- F2: the list goes through `loadFolderUndoModules()`, and the test starts unloaded.
- F3: every refusal code is mapped at each step, and hash-step stops are defined.

The four r1 EDITORIAL findings (F4-F7) are also closed.

My own pass found no new SUBSTANTIVE defect in either contract:
- C1: containment, confirmed-hash replace, the name grammar, switch-off and download.
- C2: scope key, `isUndo` exclusion, module load, journal clock, and no forked journal read.

Five EDITORIAL findings remain (E1-E5): table precision, copy accuracy, the batch destination, the clock note and live-row feasibility. Fix them in the plan or at implementation. None blocks Gate 1. No new-risk holds and no Maintainer questions.

## Findings

### E1. EDITORIAL: the code table and the "overrides cover only invalid, changed, not-found" sentence disagree, and "—" cells have no defined base

- **The contradiction.** PLAN-wsui.md:47 says per-step overrides cover only `invalid`, `changed` and `not-found`. Yet the table (:50-65) also gives step-specific values for two more codes:
  - `too-large`: create `too-large`, hash `io`, replace `too-large`, download `too-large`;
  - `workspace-full`: `full` **stop** at create and replace, `io` at download.
- **The undefined base.** :48 says "—" means "the base row applies", but no base column exists. For `changed` the create cell is "go to hash", which is not a reason. So the "—" cells have no defined literal: `changed` at hash, `unknown` at hash and download, and `workspace-full` at hash.
- **Why it is EDITORIAL.** The affected cells cannot be reached:
  - `hashTask` digests with `Infinity` (`server/node/workspaceFs.cjs:860`), so hash never answers `too-large`;
  - reads never yield `FolderUnknown` (`folderBackendNode.ts:140-156`);
  - hash never calls `checkCap`.

  No person-visible outcome depends on them. But WS-T14 asserts "every code in `FOLDER_CODES` at each step ... equals an expected literal", so the test writer has to invent these literals.
- **Fix.** Add an explicit "Base" column, or fill every "—" with its literal. Change :47 to list the real overrides, including hash `too-large` and download `workspace-full`.

### E2. EDITORIAL: some download and step reasons reuse upload copy that misstates the cause

- **Download read refusals.** `read-only` and `in-use` map to "same name" at download (:64). The r1 copy, which r2 keeps (:234), is:
  - `readOnly`: "the folder on the server is read-only";
  - `inUse`: "the file is in use on the server".

  On a read, `read-only` means EACCES (`workspaceFs.cjs:266`), so the file can't be read. "The folder is read-only" is wrong for a download.
- **Hash `not-found`.** It maps to `changed`, "the file changed before it could be replaced" (:56). In fact the file disappeared, and nothing was replaced.
- **The No answer.** The plan never says which line, if any, shows for the `kept` outcome (step 5).
- **Fix.** Map download `read-only` and `in-use` to `io`, or add a "can't be read" reason. Settle the `kept` line. Leave the final wording to the Gate 2 ui-copy review.

### E3. EDITORIAL: the batch destination is not pinned while the person navigates

- **The gap.**
  - `uploadWorkspaceFile(id, dir, file, confirmReplace)` takes `dir` for each file (:38).
  - The component reloads on navigation (:73), but the plan never says that a batch keeps the folder in which it was picked.
  - The plan does not say whether Upload and navigation are disabled while a batch runs.
- **The consequence.** If the loop reads the current folder for each file, later files can land in a folder the person never chose. The replace prompt, "{name} already exists in this folder", would then name a folder other than the one shown.
- **Why it is EDITORIAL.** There is no data risk: creates are `'absent'` and replaces need the confirmed hash (`workspaceFs.cjs:932-935`, `:963-979`).
- **Fix.** Capture `dir` once per batch. Disable Upload and the breadcrumb or Up while a batch runs, or name the folder in the prompt. WS-T11 can assert that a navigation during a batch leaves the remaining writes' `rel` unchanged.

### E4. EDITORIAL: state the journal clock for the time column and pin the order

- **The clock.** `item.at` is stamped on the journal clock. On a Node page that is the page time plus `serverClockOffset` (`src/ts/process/mcp/folder/folderUndo.ts:186-197`, `:1239`), not `Date.now()`.
- **The order.** The newest-first order of `listedItems` is index order (`folderUndo.ts:807`), not `at` order.
- **The plan.** It says only "Time uses `appDateFormat`" (:93) and "A group sits at its newest item" (:84).
- **Fix.**
  - Display `at` as is, since it is journal time.
  - Take "newest" and the order inside a group from the listing's index order, never from a re-sort by `at`.

  Entries from two pages with different measured offsets can disagree with index order, and liveness follows index order (`folderUndoPlan.ts:245-262`).

### E5. EDITORIAL: two named live inputs cannot be picked from a Windows client

- **The rows.** L1 (:250-252) and A10 (:164) name `a:b.txt`. WS-T3 also names `con.txt`.
- **The problem.** On an NTFS client, `a:b.txt` is the stream syntax for stream `b.txt` of a file named `a`, and `con.txt` is a reserved device name. Neither can be a file in the picker on the maintainer's Windows PC.
- **Fix.** Name the client that supplies these inputs: a Linux or Android browser, such as Note 9 Chrome on the Node page, or an injected synthetic `File`. Otherwise rest A10 on WS-T10, which drives the real route with the page's header. WS-T10 is feasible: `FORBIDDEN_RE` is platform-independent (`workspaceFs.cjs:61`), and `RISU_WORKSPACE_MAX_FILES` is read at `server.cjs:416`.

## Prior-round findings: closure check

| r1 | Closure condition | r2 text | Source check | Result |
|---|---|---|---|---|
| F1 | group only `!isUndo`; rule for a group of one; U-T2 `isUndo` fixture; mutant | :82-86, I-U2 :156; U-T2 :190; M24, M25 :227-228 | see below | CLOSED |
| F2 | list through `loadFolderUndoModules()`; U-T3 starts unloaded; mutant | :89, I-U1 :155; U-T3 :191; M26 :229 | see below | CLOSED |
| F3 | explicit mapping of every write and hash code; write `invalid` maps to `bad-name`; hash `not-exact` maps to a clash; hash stops; tests; mutant | table :50-67; WS-T3, T7, T8, T10, T14; M19-M23 | see below | CLOSED (precision nits in E1) |
| F4 | P8 cites `AlertComp.svelte:612-613` | :296 | `AlertComp.svelte:612-613` is the `{:else if a.type !== 'select'}` text-node span | CLOSED |
| F5 | status and Q1-Q4 settled; hedge dropped | :1, :11, :236 | — | CLOSED |
| F6 | Retry outside `manager-alert`, own part | :78, parts :139 | `manager-alert` absent from `MANAGER_REACH` (`registries/manager.ts:14-27`) | CLOSED |
| F7 | CRLF instruction | :110 | `en.ts` 8495 CRLF / 0 bare LF; `ManagerAssistantNodeWorkspace.svelte` 135 / 0; `registries/manager.ts` 39 / 0 | CLOSED |

Source checks for F1-F3:
- **F1.**
  - `executionRun = 'u-'+hex` at `folderUndo.ts:1224`, carried at `:1241` and `:1305`.
  - `isUndo: entry.undoOf !== undefined` at `:834`.
  - `replyScope` filters `entry.run === run` (`folderUndoPlan.ts:271-282`).
- **F2.**
  - `folderUndoBlocked` returns `true` while `modules === null` (`folderUndoRun.svelte.ts:52-55`).
  - `WorkspaceManager.svelte:432-448` (under `src/lib/Utility/`) lists through `loaded.undo.listFolderUndo`.
  - Under M26 nothing else loads the modules before a press, because `controller.start` is behind the disabled button (`:140-149`). So U-T3's enabled-and-no-waiting assertion kills M26.
- **F3.**
  - `CODES` at `workspaceFs.cjs:40-54`; 400 versus 409 at `server.cjs:2686`; the page's 404/413/401/403/429/transit mapping at `folderBackendNode.ts:140-181`.
  - Create `changed`: `:932-935`. Hash on a dir gives `invalid`: `:481-483`. `checkReal` gives `not-exact`: `:252-259`, `:487`.
  - Writes turn ENOENT into `changed` (`:271`); replace's `verifyHash` gives `changed` on a dir (`:540`).

## Independent pass: C1 (browser write into the workspace)

These checks passed against source:
- **Containment and switch.**
  - Every route takes the id only from `node-workspace:<uuid>` (`server.cjs:2669-2676`, `:2703-2752`).
  - The engine checks the grammar before it queues (`workspaceFs.cjs:1227-1250`) and reads `isOn` at dequeue (`:331-342`).
  - The page refuses held ids (`folderBackendNode.ts:97-136`).
- **Confirmed-hash replace (MC-15862).**
  - `replaceTask` stages the temp, then runs `verifyHash(existing.full, expected)` inside the queued task before `rename` (`:963-979`).
  - A change that crosses the confirm gives `changed`, and the old file stays.
  - The prompt cannot appear for a case clash, a link or a folder, because hash refuses each one (`not-exact`, `link`, `invalid`) before the confirm (`:473-489`).
  - The replace keeps the existing mode (`:968`).
- **Name grammar.**
  - The page sends NFC; the engine refuses non-NFC (`:136`).
  - `.rt-*.tmp` names give `invalid` (`:190-196`); the plan maps that to `bad-name` through the engine's 400 answer.
  - The write header is URI-encoded JSON (`folderBackendNode.ts:213-214`), so any Unicode name travels intact.
- **Size.** The page refuses `file.size > 5 MiB` with no request. This is consistent with `requireBytes` (`body.length > WRITE_MAX`, `:198-205`), and it avoids the 100 MiB `express.raw` read (`server.cjs:2742`, `bodyLimit.cjs:5`). A file that grows after the pick is still refused by the engine with `too-large`.
- **Unknown write outcome.** Transit failure or a 5xx gives `unknown` (`folderBackendNode.ts:160-163`, `:180`), and the plan never retries (I-W1).
- **Switch-off mid-upload.**
  - A queued op answers `not-consented`, which the plan maps to `off` **stop** at every write and hash step.
  - Turning the switch off on this page unmounts the panel (`ManagerAssistantNodeWorkspace.svelte`: `on` is reloaded after `setSwitch`). Step 7 and M27 stop the loop.
- **Download safety.**
  - `readMany` options are clamped to `PER_FILE_MAX` (`workspaceFs.cjs:1221`), and per-file `too-large` applies at `:878-879`.
  - On a non-Tauri page, `downloadFile` builds `new Blob(..., {type:'application/octet-stream'})` and clicks an anchor with `download` set (`src/ts/downloadFile.ts:66-77`). Nothing is rendered or navigated.
  - Link and unaddressable entries send no request (`:762-769`; `folderWireParse.ts:131-133`).
- **Rate limit.** `workspaceRouteLimiter` allows 6000 requests per minute (`server.cjs:847-853`), far above any batch.

## Independent pass: C2 (Undo read and restore)

These checks passed against source:
- **Scope key and canon.**
  - `nodeWorkspaceScopeKey` gives `assistant:<uuid>` and `nodeWorkspaceCanon` gives `node-workspace:<uuid>`; both return null for a non-UUID id (`nodeWorkspaceAddress.ts:20-32`).
  - `listFolderUndo` filters by `ownsEntry(entry, ws)` (`folderUndoPlan.ts:179-184`) and by `rootKey === folderRootKey(canon)` (`folderUndo.ts:791`, `:812`).
  - `boundTo` and the controller's `getFolderConsent('assistant:<id>')` answer the canon only while the server lists the id as on (`folderConsent.ts:632-641`).
  - U-T1 and M13 pin a scope/canon swap.
- **`isUndo` exclusion.** An Undo's entries carry a `u-` run (above), so with `!isUndo` grouping no reply button can re-apply a reply. The reply flag is a display hint; on press, `precheckFolderUndo` with `replyScope` is authoritative.
- **Module load.**
  - It matches `WorkspaceManager`.
  - The reload effect reads `folderUndoBlocked(ws)` (as at `WorkspaceManager.svelte:461`), so the list reloads when a run starts or ends and when the modules finish loading.
  - The controller re-reads the blocked state after each await (`folderUndoRun.svelte.ts:140-153`).
- **Clock.**
  - The plan sorts nothing by time, and every clock-sensitive rule stays inside `folderUndo.ts`: the foreign-entry grace on the journal clock (`:199-200`, `:503-512`).
  - The time column shows journal time (E4).
- **No forked journal reads.**
  - `nodeWorkspaceUndoList.ts` is pure.
  - The only read is `loaded.undo.listFolderUndo`. The reply flag derives from listed items, and there is no extra index read.
  - Restores go through `createFolderUndoController` only.
  - No journal write is added (MC-15863).
- **Status words** map one to one to `undoable` values (`folderUndo.ts:67`, `:819-831`). `itemParts` exists at `folderUndoUi.ts:207-218`.

## Accepted limitations and rulings checked (no finding)

- **MC-15861 (scope cut, 5 MiB).** The plan builds only up to the cap and says so; it is not cited beyond this ticket.
- **MC-15862 and MC-15863.** Enforced as above.
- **MC-15860.** The scheduled-run row is held for #2609 (build order step 7). Whether to close #2823 by hand is the orchestrator's decision under the approval matrix.
- **r1 risks carried forward.** The Undo crossing a panel write stops on `changed`. The runner-busy state is not visible to the page until #2609. A run beyond the 50-item limit shows as a group of one. `fs/hash` reads a large target in full. Each invariant still holds in source, and none of their reopen triggers has fired.

## Simpler path (MC-777, advisory)

None found:
- **C1.** Reusing `createNodeFolderBackend` over the existing `fs/*` routes is the smallest mechanism. The code table's complexity comes from the shared `FolderCode` union, not from the panel.
- **C2.** Layout-only grouping plus the controller's authoritative precheck is simpler than one `replyUndoAvailable` read per run. The plan's reason for not adopting the r1 advisory is sound.

## Maintainer questions

None.

## Non-blocking improvements

1. **Withdraw an open replace prompt on destroy.** `alertConfirm` accepts `signal`, and an aborted prompt is withdrawn (`src/ts/alert.ts:572-582`; `alertPrompts.ts:351-369`). Abort it from the component's destroy so an open "Replace it?" prompt does not outlive the panel. WS-T11 could unmount while a confirm is open, answer Yes, and assert that no request is sent.
2. **Strip bidi controls from the download name.** The row escapes them (I-W4), but `a.download` gets the raw name, which an assistant could have chosen. This is advisory: honest-agent scope, with no new guard required.
3. **Stop the batch on 401/403.** A 401 or 403 on a write maps to `io`, and the batch continues (`folderBackendNode.ts:177-178`). Stopping would save N useless requests when the session's auth expires. No safety effect.

## Previous-round rebuttals

The r2 plan rebuts no r1 finding: F1-F7 are all dispositioned ADDRESSED, and each was verified above. The plan declines one r1 advisory item, the Simpler path (per-run `replyUndoAvailable`). That item was advisory, so no ACCEPTED or NOT ACCEPTED ruling applies; its reasoning is sound. r1 non-blocking item 2 (a shared refresh signal) was left optional, which is acceptable.

## Evidence

All observations are source reads in the worktree at 88eba0c0d. Nothing was executed except the commands below.
- **Commands.**
  - `git -C <worktree> log --oneline -3` and `status --short`: HEAD 88eba0c0d, with three untracked files.
  - A PowerShell CR+LF versus bare-LF count on `src/lang/en.ts`, `src/lib/Manager/ManagerAssistantNodeWorkspace.svelte` and `src/ts/themePack/registries/manager.ts`: results above.
- **Reads.**
  - The plan and the r1 report in full; `Agents/mc/wsui2622.md` in full.
  - `folderBackendNode.ts` in full; `folderWireParse.ts` in full; `folderBackend.ts` (grep).
  - `workspaceFs.cjs:1-620`, `:660-1019` and `:1170-1309`; `server.cjs:2655-2770`, `:847-853` and `:416`.
  - `downloadFile.ts` in full; `util.ts:100-121`; `alert.ts:565-590`; `alertPrompts.ts` (grep); `AlertComp.svelte:600-619`.
  - `folderUndo.ts:36-85`, `:175-214`, `:770-905`, plus grep for `executionRun` and `isUndo`; `folderUndoPlan.ts:170-304`; `folderUndoUi.ts:195-219`.
  - `folderUndoRun.svelte.ts` in full; `WorkspaceManager.svelte:400-499`; `folderConsent.ts:610-659`; `nodeWorkspaceAddress.ts` in full.
  - `ManagerAssistantNodeWorkspace.svelte` and `registries/manager.ts`, both in full.
  - The r1 draft copy list at `%TEMP%\wsui2622-design1\PLAN-wsui.md:267-305`.
- **Enumerations.**
  - Engine `CODES`: 13 raw, 13 checked, COMPLETE.
  - Plan table rows: 14 raw, 14 checked, COMPLETE.

## Artifacts

- This file: `C:\Users\yor42\AppData\Local\Temp\wsui2622-gate1r2\result.md`.
- No other scratch files, no repository writes, no git or index operations.
