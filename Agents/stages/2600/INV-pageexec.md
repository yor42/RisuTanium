PARTLY: a Node viewer page can run the recorded folder write through `callTool` with no model request and no open conversation, but the ordinary card does not appear whenever a saved "Always" row covers the call, and the design's claim, finish and dead-claim rules are all built for the runner.

# INV pauseb1-inv-pageexec: may the signed-in page run the recorded call itself?

Snapshot: worktree `pauseb1` at 4e467adfe. Source reading only; nothing was run. READ = opened in this pass. INFERRED = reasoned from READ facts. Paths are under `src/ts` unless stated; TA = `process/mcp/toolAuthorize.ts`, FU = `process/mcp/folder/folderUndo.ts`.

## Refuted or narrowed premises
1. "The ordinary card is the approval" (ADVISOR MISSED INSIGHT 1): REFUTED for covered calls. A saved row returns before the card (TA:973-1012). A `change-limit` pause always has an active row (`tierSpent` is set only after a row matched, TA:973-982). On a new loop the count is zero, so pressing Approve would write at once with no card and no diff. The same holds for a `no-row` pause followed by an "Always" given elsewhere. READ.
2. The attended gate does not compare the file with the recorded `pre`. It previews the file as it is now and binds that hash (TA:753-761, `process/mcp/folder/folderGate.ts` `previewWrite`). `LoopAsk` has no `pre` at this commit (`process/request/toolLoop.ts`, type `LoopAsk`). With a card, the user sees the current diff. Without one (item 1), newer content is replaced unseen. This is advisor B-1 again. READ.
3. "The `approve` hook can await the claim": PARTLY. It is awaited after the preview and before dispatch (TA:1174-1179), but only on the uncovered path. A covered call never reaches it. It can also answer only `once` or `deny` (TA:489-507), so a hook that wraps `askToolApproval` cannot pass `always` or `run` back. `dispatchGate` is synchronous (`toolLoop.ts`, `dispatchGate`). READ.
4. A "subject check" is not needed for an assistant folder. It applies to assistant folder grants (`tier.grant`, TA:839, 866-878), and `RunSubject` serves only risuai planning and third-party server grants (TA:772, 1045). READ.

## 1. What a call needs (READ)
- Attended Utility run: `resolveRunScopeFolders({workspaceId, assistantId, files:true, signal})` (`process/utility/utilityConversation.svelte.ts:2127-2133`), then `assembleRunScope` / `applyTurnScope` (`process/utility/runScope.ts`, `turnScope.ts`).
- The scheduled run does the same with `workspaceId: null` (`process/utility/schedules/unattendedRun.ts:35-51`).
- Folder: `resolveNodeRunFolder(assistantId, null)` (`process/utility/nodeWorkspace/nodeWorkspace.ts`) gives `{workspaceId:'assistant:<id>', canon:'node-workspace:<id>', policyWorkspaceId:null}`. It needs a Node page in `store2` mode, the server's workspace capability, the folder switch on (`fs/bound`) and a passing root check. It does not need the attended conversation module.
- Loop: `newToolLoop(signal)` plus `loop.folder`. `folderTargetOf` needs nothing else for a root folder (`folderApproval.ts:137-148`).
- Optional: `conversation` (`{key:'utility:<conversationId>', mode}`; it goes into the log and Undo entry), `advertised` (unset, the check is skipped, TA:642-645), `bindAuditRunId(loop, schedRunId(...))` so the Undo reference matches the paused run.
- Call: `callTool(name, args, {mcpURL:'internal:folder', toolLoop})` (`process/mcp/mcp.ts:736`). `dispatchToClient` ensures only the named client (mcp.ts:713-721).
- No model request: nothing on this path reads a model, a preset or an open conversation. The switch is read at TA:680 and again by the server when the op leaves its queue (`server/node/workspaceFs.cjs:331-345`).
- Result: `loop.onStep` gives the outcome and the Undo reference.
- INFERRED: yes, a viewer page can supply all of it. Not executed.

## 2. Same folder, hash check, Undo and log (READ)
- Same server folder: the canon is derived from the assistant id, and `folderRootKey` hashes `['node-workspace', id]`, so grant rows and Undo entries match between pages.
- Hash check: the page re-reads before the write (FU `writeHeld`), and the server verifies `expectPreHash` inside its per-workspace queue (`workspaceFs.cjs:963-979`; create refuses an existing target, :928-946).
- `fs/*` routes accept any known key (`server.cjs:2705`, `:2743`, `checkAuth`).
- `consent/tool-audit.json` and `consent/folder-undo/*`: a viewer key may write them; the runner is limited to exactly these (`server/node/runnerWriteGuard.cjs`, `RUNNER_TOOL_KEYS`). The grants file is viewer-only.
- Writes are conditional on the key's revision (`toolAudit.ts:512-534`; FU `putIndex`, 5 attempts).
- The attended path logs `once` debounced, not awaited (TA:240, 291-311). A closed tab or a full disk can lose the entry while the write happens. The design's rule "an approval that cannot be logged must not run" is not enforced on the card path.

## 3. Which UI (READ unless marked)
- `askToolApproval` shows the folder card with the diff through `alertToolApproval` (`process/mcp/toolApproval.ts`; `alert.ts:439`). `AlertComp` is mounted at App level (`App.svelte:423-424`), so no conversation screen is needed.
- "Always" behaves as in attended use: offered when the change is tier-eligible (Undo copy kept, nothing runnable, not an instruction file), the folder epoch was read and grants are not sealed (TA:1098-1121; `folderTier.ts:145-161`). It saves the row under that epoch (TA:1245-1261). So it is absent for `runnable-name` and `no-undo-copy`.
- "Allow for this reply" is offered too (`offerRun`, TA:1113). On a one-call loop it equals "once" but says otherwise. INFERRED.
- Escape or Back answers `deny` (`cancelAnswer`, `alert.ts`). If the claim was taken first, a stray press ends the pause.
- No card at all in two cases: a covering row (premise 1), or a preview that cannot be carded (file changed, too large, binary and so on; TA:762-763).
- Forcing the card: `loop.authorityCeiling = () => false` stops every tier cover with no gate edit, but it also removes both offers (TA:979, 1101). No production code sets a ceiling today (grep `authorityCeiling *=|authorityCeiling:` over `src`, tests excluded: 0 hits). INFERRED: ceiling plus an `approve` hook that shows the dialog, claims and returns `once` is one route with no gate change. It gives once or deny only.

## 4. Concurrency
Locks and checks today:

| Mechanism | Scope |
|---|---|
| Server FIFO per workspace (`workspaceFs.cjs` `enqueue`) plus `expectPreHash` | all pages, one file operation at a time |
| Revision-conditional writes of log, Undo index and grants | all pages |
| `withFolderLock`, `journalStep` (FU:149-167), audit chain | one page |
| `startUtilityRun`, one run per conversation (`utilityRuns.svelte.ts`) | one page |
| Foreign pending Undo entries left alone for 10 minutes (FU, `resolveHeld`) | across pages |

No lock spans a run, and none links viewer and runner. READ.

- Scheduled run of the same assistant active: a write between the other page's preview and write fails as `changed`. A write before the preview shows on the card, or is silently replaced if covered. INFERRED.
- Two viewers approving together: the second write fails `changed` or "exists". INFERRED.
- Two viewers one after the other, no claim: the second previews the new file. A `folder_edit` whose `new_text` contains `old_text` then applies twice. A durable claim is therefore required. INFERRED.
- The design's dead-claim rule (section 6: dead when the id is not one this runner page holds) would let a runner pass end a live viewer claim as `error` while the viewer is still writing. It must change. READ (design) / INFERRED.

## 5. Which devices
- Browser on a page served by the Node server, phone or desktop: yes by source. `__NODE__` is injected by `server/node/indexPage.cjs:9`. `nodeFolderPage()` requires it and a non-Tauri transport (`folderBackendNode.ts:39-41`). `sha256Hex` has a fallback without `crypto.subtle` (`assetHash.ts:38-44`), and the signer has a non-WebCrypto path (`nodeStorage.ts:144`). Plain-HTTP behaviour was not run.
- Desktop app and Android app: no. Tauri shells are excluded by `transportKind()` (`storage/tauriByteTransport.ts:109-122`), and I found no screen or setting that points an app at a Node server (searched `remoteServer|nodeServerUrl|connectToServer|WebviewUrl::External`; no `"remote"` capability in `src-tauri/capabilities`). Absence within that search.
- Read-only page load: `nodeWorkspaceAvailable` is false, so it cannot execute.

## 6. Parts compared with DESIGN-r3
No longer needed (INFERRED):
- `answered` state and the saved `answer`; the answer route as written.
- Section 7 void check (`answer.auth`, grants identity, epoch comparison), with advisor B-3 and M-7, P6, M15 to M17.
- Section 8 resume step for approved calls: run slot, keep-alive, minutes timer, reload ticket; the resume approver, one-use token and field comparisons; R2, R3, R9; M10 to M14, M18.
- OQ-2 (approved but not started in time); the language-change mismatch E-1 and M-6.
- B-2 on the runner side, since the runner never gets `once`.
- B2's rendering of the stored view (the live card replaces it). A list with an Approve button is still needed.

Still needed: the opened path (ending in pause only), the pause approver, run end, the store, create/list/get routes, expiry and deny landing, schedule-changed and schedule-deleted handling, restore drop and notice, outbox token, intake.

New:
- A viewer claim route (design: runner-only).
- A viewer finish route that appends the landing record. Outbox append is runner-only (`server.cjs:2639`, `:2643`).
- A liveness rule for viewer claims (timeout, heartbeat or release), and a rule for a claim abandoned at an open card if the claim precedes the card.
- A viewer executor: loop, folder, claim placement, step capture, landing header builder, retry of `finish`.
- A rule for covered calls (force the card, or compare `pre` first). A plain `fs/hash` comparison before `callTool` leaves a short gap before the preview re-reads.
- A pin on `mcpURL === 'internal:folder'` and the three tool names (and/or `advertised`). Otherwise a runner-written entry could run any tool under the viewer's attended authority.
- Explicit checks, if still wanted, for schedule `arm`, assistant, tools/files off and restore generation. The attended gate reads none of the schedule's authority; only the folder switch applies.

## 7. Worse for the user, or obstacles (INFERRED unless marked)
- The page must stay open from the click until `finish`. A suspended or closed phone tab after the write leaves a dead claim: "may have run", with no in-memory result to retry. Under DESIGN the headless runner holds this.
- Possibly two taps (list, then card), and closing the card is a deny.
- Approve takes effect even with the runner or the global schedule switch off. Whether that is wanted is a product question.
- "Always" is lost if the card is forced by a ceiling.
- MC-14708 (READ, `Agents/Maintainer-Context.md:58852-58857`, product ruling) says the run submits the recorded call at resume. The variant changes that sentence.
- B3 (#2602): the runner must continue after the call. If the viewer executes and finishes the entry, nothing tells the runner to continue. B3 would need an "executed, outcome stored" state that the runner picks up. B3 is not designed, so the size of this is unknown.
- Nothing found that makes the variant impossible.

## Blast radius
Command: `grep -rn "new FolderClient\|folderBinding\|internal:folder"` over `src/ts` and `src/lib`, tests excluded. The one client construction is `mcp.ts:157-160`. Only `callMCPTool` reaches it through the gate (`callMCPToolByUser` asks no approval and records no binding, so a folder write through it is refused at `folderclient.ts:475-479`). The variant as traced needs no gate edit beyond those the pause side already needs. PARTIAL: not a count of all affected files.

## Load-bearing risks
1. Silent covered write (premise 1 and 2).
2. Runner ending a live viewer claim (section 4).
3. Double-applied `folder_edit` without a claim.
4. Running a runner-supplied tool name under attended authority without a pin.

## Not determined
- Runtime behaviour on any device, including the card on a phone and a plain-HTTP page.
- Whether a viewer tab that "stopped saving" after a conflict can still write the folder, log and Undo (these do not go through the save loop as far as traced; not confirmed).
- How long a backgrounded phone browser keeps the request alive.
- Any line count; none was counted.

## Observation that would settle the open points
One manual pass on a local Node server with synthetic data: from a phone browser, with no conversation open, call `resolveNodeRunFolder` plus `callTool` once without and once with an "Always" row.

Artifacts: this file only. No repository change.
