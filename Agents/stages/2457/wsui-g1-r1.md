[REJECT]

# Gate 1 review: batch wsui2622 (#2622 files panel, #2624 Undo history, #2823 per-run Undo folded in)

Reviewer: opus-reviewer, fresh instance, read-only. Date 2026-12-24.
Plan: `C:\Projects\RisuAI\.claude\worktrees\wsui2622\Agents\stages\2457\PLAN-wsui.md` (r1, untracked in the worktree). MC block: `Agents/mc/wsui2622.md` (MC-15860..15863, untracked).
Snapshot: worktree `claude/wsui2622` at HEAD 88eba0c0d, `git status` shows only those two untracked files. S3b-2 inspected at `.claude/worktrees/nodes3b2` (HEAD 8a4d4d5ee plus 39 modified and 18 untracked files, uncommitted).
Token note: the brief listed [ACCEPT]; the review doctrine's tokens are [APPROVE]/[EDITORIAL]/[REJECT]. With SUBSTANTIVE findings the token is [REJECT] either way.

## Summary

The core C1 design holds against source. Reusing `fs/*` is sound. Create-first with `expectPreHash:'absent'`, then replacing only with the hash read before the confirm, is enforced by the engine inside the per-workspace queue. The switch is read at dequeue. Download through an octet-stream Blob renders nothing. No new server exposure. The C2 read path reuses `listFolderUndo` and the controller, with the correct scope and canon, and adds no journal writes.

Three SUBSTANTIVE findings, all small and all fixable in the plan:

1. **F1 (defect).** `groupUndoByRun` groups by any non-null `run`. Undo executions carry their own `u-<hex>` run, so a group of "Undo of ..." rows would get an "Undo this reply" button, and pressing it re-applies the assistant's changes.
2. **F2 (verification-gap).** The plan never names `loadFolderUndoModules()`. `folderUndoBlocked` fails closed until the modules load, so Undo can stay disabled and the rows can read "waiting". No test or mutant pins that the modules load.
3. **F3 (verification-gap, C1 filename grammar).** The plan does not say what the person sees when the server refuses a name:
   - names the engine's grammar refuses (`invalid`: `a:b.txt`, `con.txt`, a trailing dot, over 255 bytes);
   - a name that differs only in case on a case-insensitive host (`not-exact` from `fs/hash`).

   No test covers either.

Plan honesty about S3b-2 checks out: S3b-2 adds about 57 lines to `folderUndo.ts` after `replyUndoAvailable`, and this plan edits none.

## Findings

### F1. SUBSTANTIVE: run grouping turns an Undo's own entries into an "Undo this reply" group

- **Follow-up class:** fix-in-this-PR. **Classification:** defect. Plan section: "F4 mechanism" (`groupUndoByRun`) and Q1/A7.
- **Governing contract:** C2, the Undo list's per-run "Undo this reply" (MC-15860). The button undoes one reply's changes.
- **Input and reachable state:** the person presses Undo on a row, or on a reply group that changed two or more files. `runPlan` mints `executionRun = 'u-' + randomHex(6)` (`src/ts/process/mcp/folder/folderUndo.ts:1224`). Every entry that execution writes carries `run: executionRun` (`:1241`, `:1305`). `listedItems` lists those entries, with `isUndo: true` (`:832-835`), next to each other and newest first.
- **Expected:** "Undo this reply" appears only for an assistant reply or run.
- **Predicted outcome under the plan:** "groups adjacent items with the same non-null `run` ... restorable when some item is `undoable:'yes'`" makes those rows a group. Its live effects are the restorations, so the group is `yes`. It then shows "Undo this reply". `{kind:'reply', run:'u-…'}` goes to `replyScope` (`folderUndoPlan.ts:271-282`), which reverses the undo and re-applies the assistant's content under a label that names a reply. Undo copies are kept, so nothing is lost, but the control does something other than what it says.
- **Smaller variant:** a one-file reply gives a one-item group, which shows both Undo and "Undo this reply" for the same change. The plan does not say whether a group of one gets the reply button.
- **Affected scope:** `nodeWorkspaceUndoList.ts` `groupUndoByRun`, `ManagerAssistantWorkspaceUndo.svelte`, U-T2 and U-T3.
- **Closure condition:**
  - `groupUndoByRun` groups only `!isUndo` items, or offers the reply button only for runs with no `isUndo` item.
  - The plan states the rule for a group of one.
  - U-T2 has a fixture with an `isUndo` run of two or more items and asserts no reply group.
  - A mutant that drops the `isUndo` condition fails U-T2.

### F2. SUBSTANTIVE: the plan never names the `loadFolderUndoModules()` load that `folderUndoBlocked` depends on

- **Follow-up class:** fix-in-this-PR. **Classification:** verification-gap. Plan section: "F4 mechanism" / "F4 component", U-T3.
- **Governing contract:** C2, the status computation and restore gating. `folderUndoBlocked(ws)` returns `true` while `modules === null` ("Fail-closed until the modules are loaded, which the surfaces do before they show any Undo control", `src/lib/Utility/folderUndoRun.svelte.ts:48-55`).
- **Reachable state:** a fresh page session where no other folder-undo surface has called `loadFolderUndoModules()`. The plan's `listNodeWorkspaceUndo` "dynamically imports `folderUndo`" directly, and the component disables buttons and shows the waiting status from `folderUndoBlocked(ws) || folderUndoBusy()`.
- **What the existing surfaces do:**
  - `WorkspaceManager.svelte:434` lists through `loadFolderUndoModules()`.
  - `ManagerFolderUndo.svelte:90` calls `void loadFolderUndoModules()`.
  - S3b-2's `ScheduledReplyUndo.svelte:39` does the same.
- **Predicted outcome:** if the implementation follows the plan text rather than the files it cites as models, every row shows "Undo is available when the assistant finishes replying." and Undo stays disabled. Only `controller.start` loads the modules, and it is unreachable behind the disabled button. A6 and A7 fail.
  - U-T3 does not pin this. Its fixture ("mocked `folderUndo` + real controller") can preload the modules in setup, and no mutant covers dropping the load.
- **Closure condition:**
  - The plan names the load. Either `listNodeWorkspaceUndo` goes through `loadFolderUndoModules()` and reads `loaded.undo.listFolderUndo`, as `WorkspaceManager.svelte:432-448` does, or the component calls it on mount.
  - U-T3 starts from an unloaded module state and asserts an enabled Undo and no waiting line when no reply runs.
  - A mutant that drops the load fails U-T3.

### F3. SUBSTANTIVE: the plan does not map the server's name refusals to what the person sees, and no test covers them

- **Follow-up class:** fix-in-this-PR. **Classification:** verification-gap. Plan section: "F1 mechanism" (`uploadWorkspaceFile` steps 2 and 5), WS-T3, WS-T7, ui-copy reasons.
- **Governing contract:** C1, the filename grammar. The plan says "The engine's grammar remains the authority for everything else" (I-W2).

**Inputs and source:**
- **Engine grammar.** Picked names the engine refuses as 400 `invalid` before queuing (`server/node/workspaceFs.cjs:119-133`, `:135-150`, `:190-196`, `:1244`; `server.cjs:2686`). Cases: `FORBIDDEN_RE` (`: * ? " < > |` and control characters), a trailing dot or space, reserved stems (`con.txt`, `com1`), a segment over 255 UTF-8 bytes, `.rt-*.tmp`, a rel over 1024 bytes or 32 levels. These are ordinary file names on Linux and macOS.
  - The plan's page check covers only empty, `.`, `..`, `/` and `\`.
  - The result for a server `invalid` on write is not specified. The `nodeFilesReason` list has no entry that a server `invalid` maps to explicitly.
  - `nodeFilesReason.badName` exists, but step 2 is its only stated source.
- **Case clash.** Upload `readme.md` while `README.md` exists on a Windows- or macOS-hosted server:
  - create answers `changed` (lstat finds the file, `:933-934`);
  - `fs/hash readme.md` then answers 409 `not-exact` (`resolveFile` → `verifyReal` → `checkReal`, `:487`, `:252-259`).
  - Step 5 lists only `ok`, `invalid`, `link` and `not-found`. `not-exact` and the other hash refusals (`in-use`, `read-only`, `io`, `not-consented`, `root-missing`, `folder-unsupported`) are unmapped, including whether `not-consented` or `root-missing` from the hash stops the batch as it does for write.

**Predicted outcome:** no data risk, because no write is sent without an `ok` hash. The person likely gets "a server error occurred" or "the file changed before it could be replaced" for a name problem, and the batch rule is undefined for hash refusals.

**Closure condition:**
- Step 5 and the result table give an explicit mapping for every hash code and every write code. At minimum:
  - write `invalid` → `bad-name`;
  - hash `not-exact` → a name-clash reason, or `bad-name`;
  - hash `not-consented`, `root-missing` and `folder-unsupported` → stop the batch.
- WS-T3 (or a new row) has a seam case where a write answers 400 `invalid` and asserts `bad-name`.
- WS-T7 has a hash `not-exact` case.
- WS-T10 adds one real-server name with `:` and asserts `bad-name`.
- A mutant mapping `invalid` to `io` fails.

### F4. EDITORIAL: premise P8 cites the wrong line for how `ask` renders its message

`AlertComp.svelte:1359` is the toast branch. An `ask` alert goes through `messageDialog` and renders `{displayAlertText(a, $busyRefusalLine)}` as a text node (`src/lib/Others/AlertComp.svelte:612-613`). Only `markdown` uses `{@html}` (`:571-576`). The premise holds; fix the citation. WS-T12 still pins it.

### F5. EDITORIAL: the plan's header and Open items predate the rulings

- Line 1 reads "OPEN PRODUCT QUESTIONS", Q1-Q4 are still listed as open, and line 7 says the file sits in scratch. Record that Q1-Q4 are settled by MC-15860 (product ruling), MC-15861 (scope cut), MC-15862 and MC-15863 (product rulings).
- With Q4 settled as "not undoable", the replace-confirm draft ("The current file is overwritten.") is correct as written. Drop the "if Q4 picks Undo copies, reword" hedge.

### F6. EDITORIAL: say where the Retry control sits relative to `manager-alert`

`manager-alert` is a safe part today: it is absent from `MANAGER_REACH` (`src/ts/themePack/registries/manager.ts:14-27`). `managerParts.test.ts:81-86` recomputes reach from the parts that are or hold an interactive element. If the "Try again" button (`nodeFilesRetry`) is placed inside the `manager-alert` element, the census moves `manager-alert` to reach for every Manager screen. State that the button sits outside the alert element, or give it its own literal part.

Related copy note: "Couldn't load the files. Try again." next to a "Try again" button says the remedy twice (ui-copy redundancy rule). Consider "Couldn't load the files." with the button. Theme-pack effect only: EDITORIAL per MC-3638.

### F7. EDITORIAL: line endings

The worktree checks out with `core.autocrlf=true`. Every file the plan edits is CRLF in the working copy: `en.ts` 8495 CRLF / 0 LF, `ko.ts` and `cn.ts` CRLF, `ManagerAssistantNodeWorkspace.svelte`, `areaParts.ts` and `registries/manager.ts` all CRLF (byte count, see Evidence). Add one line telling the coder and the translator to keep CRLF in the working copy and to write the new files to match their neighbours.

## Accepted limitations and rulings checked (no finding)

- **MC-15861 (scope cut, 5 MiB):** the plan builds only up to the limit. `LIMITS.WRITE_MAX = PER_FILE_MAX = 5 MiB` (`workspaceFs.cjs:29-30`) and `readMany` clamps `perFile` (`:1221`). Not cited as a spec beyond this ticket.
- **MC-15862 (ask, then replace):** the engine enforces it. `replaceTask` stages the temp, then calls `verifyHash(existing.full, expected)` inside the queued task before `rename` (`:963-979`, `:533-552`). `requireHash` validates the format (`:1233-1235`). A crossing change between the confirm and the write gives `changed`, and the old file is untouched.
- **MC-15863 (uploads not journaled):** the plan adds no journal write. The existing restore path stops on a crossing change: `runAction` compares the read-back hash with the observed hash (`folderUndo.ts:1278-1290`), and the engine verifies `expectPreHash`. The plan's risk entry is accurate.
- **MC-15860 (#2823 included; scheduled-run row waits for #2609):** F4-3 is held correctly.
  - P7 is honest. The S3b-2 diff of `folderUndo.ts` is one hunk of +57 lines after `replyUndoAvailable`, adding `replyUndoState` and `runJournalCounts`. This plan lists `folderUndo.ts` under "Not touched", so there is no textual collision.
  - S3b-2 is uncommitted on an older base (8a4d4d5ee), so P7 rightly says "may change".
- **Runner-busy not visible to the page:** already listed under Risks. The hash checks stop a crossing restore. No finding.

## C1 and C2 checks that passed (verified against source)

- **Containment:** unchanged, engine-owned; the plan touches no `server/**` files.
  - Every fs op is pure-checked first.
  - It then waits in the per-id queue, where `isOn(id)` is read at dequeue (`workspaceFs.cjs:331-342`, `:1182-1250`).
  - The route takes the id from `node-workspace:<uuid>` only (`server.cjs:2669-2676`, `:2703-2752`).
- **Switch off mid-upload:** a queued write answers `not-consented`, and a running write completes (`:334-336`). The page's held-workspace set also answers `not-consented` with no request during an assistant delete (`folderBackendNode.ts:97-136`).
- **Create:** `createTask` refuses an existing target with `changed` (`:932-935`) and makes missing parent levels (`:938`). If the shown folder was removed meanwhile, the upload re-creates it; acceptable.
- **Size pre-check:** avoids the 100 MiB `express.raw` read (`server.cjs:2742`, `bodyLimit.cjs:5`).
- **Download:**
  - `readMany` frame parsing is offset-addressed and checks the sha (`folderWireParse.ts:179-221`).
  - `downloadFile` on a non-Tauri page builds `new Blob([data], {type:'application/octet-stream'})` and clicks an anchor with `download` set (`src/ts/downloadFile.ts:66-77`). Nothing is rendered or navigated.
  - A link entry gets `kind:'file', link:true` from the engine (`workspaceFs.cjs:762-763`). The plan refuses it with no request, and the engine would refuse it anyway (`resolveFile` → `link`, `:484-486`).
- **Large listings:** `cap` 500, clamped server-side to 5000 (`:1188`); the reply is small JSON. Non-NFC names get the `unaddressable` flag on the page (`folderWireParse.ts:131-133`).
- **Undo scope:**
  - `listFolderUndo(ws, canon)` filters by `ownsEntry(entry, ws)`, where the string owner means `entry.owner === undefined && entry.ws === ws` (`folderUndoPlan.ts:179-184`).
  - It shows only `rootKey === folderRootKey(canon)`; the Node canon hashes `['node-workspace', id]` (`folderUndo.ts:398-403`, `:803-842`).
  - `boundTo` reads `getFolderConsent`, which answers the canon for `assistant:<id>` only while the server lists the id as on (`folderConsent.ts:632-641`).
  - Another assistant's entries cannot show. U-T1 and M13 pin the scope/canon swap.
- **Status words:** `undoable` values `yes | no-copy | copy-unreadable | no-live-effect` (`folderUndo.ts:58-68`, `:819-831`) map one to one to the plan's words. "Undone" for `no-live-effect` is correct, because only an undo reverses a live effect (`folderUndoPlan.ts:245-259`).
- **Restore concurrency:**
  - `controller.start` re-reads `folderUndoBlocked` after each await (`folderUndoRun.svelte.ts:140-179`).
  - `folderUndoBlocked` matches a run bound to this assistant through `nodeWorkspaceScopeKey(assistantId)` (`:60-62`).
  - The precheck and execution run under `withFolderLock(rootKey)` (`folderUndo.ts:1061-1063`).
- **Time:** `item.at` is a number and `appDateFormat` is reactive to the language (`appIntl.svelte.ts:24-32`).

## Simpler path (MC-777, advisory)

None found for F1. Reusing `createNodeFolderBackend` over the existing routes is already the smallest mechanism, and a new route would duplicate containment.

For F4 the plan's `groupUndoByRun` restorable flag is a second availability rule beside the engine's own. Within the listed items it agrees with `replyUndoAvailable` (`folderUndo.ts:880-898`), because listed `yes` equals `stepHasCopies`. It can differ for a run's steps beyond the 50-item limit or not adjacent in the list. A simpler, non-forking option is to call `replyUndoAvailable(ws, canon, run)` per distinct run (or S3b-2's `replyUndoState` once #2609 merges) and keep `groupUndoByRun` purely for layout. Advisory only.

## Maintainer questions

None. All four product questions are settled by MC-15860..15863.

## Non-blocking improvements

1. **Stop an upload batch when the component unmounts.** Turning the switch off on this page unmounts the panel (`{#if on}`). Today the loop would keep sending, and could open a replace confirm for a component that is gone. The server refuses the writes either way.
2. **Share one refresh signal between the panels.** After an Undo restores files, the Files listing is stale. Reloading the Files list on the Undo controller's epoch, or the reverse, costs one line.
3. **`fs/hash` reads a large existing target in full.** It has no size cap (`workspaceFs.cjs:855-870`) and holds the per-workspace queue while it reads, and the replace re-hashes the file (`:971`). For a multi-GB host-copied file with the same name, the replace flow blocks the assistant's operations for that time. This is in honest-agent scope; a hint may be enough.
4. **Adjacency grouping can split one run into two groups** if two runs interleave; each group's button undoes the whole run. Either group by `run` regardless of adjacency, or note it.

## Previous-round rebuttals

None (round 1).

## Evidence

All reads are against the worktree at 88eba0c0d unless stated otherwise. These are execution-free source reads; no tests were run (Gate 1).

- **Plan and MC file:** both read in full.
- **Engine (`server/node/workspaceFs.cjs`):**
  - read `:1-200`, `:200-539`, `:539-1018` and `:1160-1300`;
  - exports at `:1309` include `LIMITS`, so WS-T13 is feasible.
- **Routes (`server/node/server.cjs:2650-2764`), `bodyLimit.cjs:5`, and the `RISU_WORKSPACE_MAX_FILES` env var at `server.cjs:415-416`:** WS-T10 is feasible.
- **Page client:**
  - `src/ts/process/mcp/folder/folderBackendNode.ts`, read in full;
  - `folderWireParse.ts:1-281`;
  - `folderBackend.ts:110-112`, where `mintWriteTemp` gives `.rt-<16hex>.tmp`;
  - `src/ts/downloadFile.ts`, read in full;
  - `src/ts/util.ts:104-118` and `:274-314`.
- **Undo:**
  - `src/ts/process/mcp/folder/folderUndo.ts:58-85`, `:398-406`, `:700-1120` and `:1225-1314`;
  - `folderUndoPlan.ts:179-184`, `:245-301`;
  - `folderUndoUi.ts:1-219`;
  - `src/lib/Utility/folderUndoRun.svelte.ts`, read in full;
  - `WorkspaceManager.svelte:410-500`, `:870-929`;
  - `ManagerFolderUndo.svelte`, grep hits at `:17`, `:90`, `:119`.
- **Consent:** `folderConsent.ts:600-699`. **Address:** `nodeWorkspaceAddress.ts`, read in full.
- **Alerts:** `AlertComp.svelte:551-630`, `:1340-1368`; `alert.ts:572-590`.
- **Mount target:** `ManagerAssistantNodeWorkspace.svelte`, read in full.
- **Parts:** `areaParts.ts:148-177` (grep), `registries/manager.ts`, read in full, and `managerParts.test.ts:1-100`.
- **Copy:** `en.ts:6906`, `:6910`, `:7486`, `:7491`, `:7494`, `:7506`; `docs/workflow/ui-copy.md` and `.claude/skills/ui-copy/SKILL.md`, both read in full.
- **S3b-2:** `git -C .claude/worktrees/nodes3b2 status --short`, `git diff --stat` (39 files, +1659/-87), and `git diff -- src/ts/process/mcp/folder/folderUndo.ts` (one hunk at `@@ -897,6 +897,63 @@`). Grep of `ScheduledReplyUndo.svelte` hits at `:39` (`loadFolderUndoModules`) and `:57-70`.
- **Line endings:** a PowerShell byte count of CR+LF against bare LF in six files, plus `git config core.autocrlf` (`true`).

## Artifacts

- This file: `C:\Users\yor42\AppData\Local\Temp\wsui2622-gate1\result.md`. The brief named `report.md`, but the harness refuses `REPORT*` names, so it is named `result.md`.
- No other scratch files. No repository writes, no git or index operations.
