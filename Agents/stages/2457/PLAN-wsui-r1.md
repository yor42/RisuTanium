STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2622 + #2624 (batch wsui2622): Node workspace files panel (F1) and per-assistant Undo history (F4), plan r1

Designer, 2026-12-24. Base `origin/main` 88eba0c0d (worktree `claude/wsui2622`, clean). Tier 2, one Gate 1 / one implementation / one Gate 2 / one PR (MC-14550). By reference; no code pasted.

Intended path: `Agents/stages/2457/PLAN-wsui.md` in the worktree. The designer's Write there was denied by the write guard (no grant for this role), so this file sits in scratch. The orchestrator copies it in.

## Summary

- **F1 needs no server change.** The page already has a binary-safe client for every route the panel needs: `createNodeFolderBackend()` (`src/ts/process/mcp/folder/folderBackendNode.ts:138-221`) over `fs/list`, `fs/hash`, `fs/read-many`, `fs/write`. All are gated by the switch at dequeue (`server/node/workspaceFs.cjs:331-342`), contained by the W1a grammar/lstat/realpath walk, and capped (`LIMITS`, `workspaceFs.cjs:25-38`: 5 MiB per write and per read). A new route would duplicate that path. Upload is create-first (`expectPreHash:'absent'`). On `changed` it hashes, asks the person, and replaces only with the hash they confirmed.
- **F4 needs no `folderUndo.ts` edit.** The per-workspace journal read already exists and is exported: `listFolderUndo(ws, canon, limit)` (`src/ts/process/mcp/folder/folderUndo.ts:781-797`). It is used by the desktop "Recent folder changes" list (`src/lib/Utility/WorkspaceManager.svelte:425-481`, `:887-910`). Undo already runs through `createFolderUndoController().start(ws, scope, origin)` (`src/lib/Utility/folderUndoRun.svelte.ts:140-179`), which S3b-2 also calls (`ScheduledReplyUndo.svelte`, uncommitted in `.claude/worktrees/nodes3b2`). F4 is a thin page module plus one Manager component. S3b-2 shares the seam with zero lines of `folderUndo.ts` touched, so there is no textual collision with S3b-2's hunk after `replyUndoAvailable`.
- Four open product questions (Q1-Q4) with recommended defaults. Q1 offers to fold #2823 (per-run Undo in this list) into this PR.
- Critical contracts for opus-reviewer: C1 (browser write into the workspace) and C2 (Undo read and restore path).

## Requirements and scope

In scope:
- **F1 (#2622; MC-14763 scope cut, deferred part = this panel).** In the assistant detail, inside the Node workspace section, show the panel only when `nodeWorkspaceAvailable()` (`folderBackendNode.ts:44-54`) and the switch is on. It has:
  - a folder listing (name, size, folders first, breadcrumb navigation);
  - upload of one or more picked files into the shown folder;
  - download of one file.
- **F4 (#2624; MC-14769 scope cut, deferred part = this list).** In the same section, only while the switch is on, list the journal entries of `nodeWorkspaceScopeKey(id)` (`src/ts/process/utility/nodeWorkspace/nodeWorkspaceAddress.ts:20-22`), newest first. Each row shows its time, what changed (`itemParts`, `src/ts/process/mcp/folder/folderUndoUi.ts:207-218`) and its status: restorable, already undone, no copy, copy unreadable, or waiting while a reply of this assistant runs. Each restorable row has Undo through the existing engine. The global caps stay (`FOLDER_UNDO_CAPS`, `folderUndoPlan.ts:14`).
- Q1 = include: per-run "Undo this reply" (#2823), grouped by `run`.

Out of scope (the tickets' titles):
- delete, rename and new-folder controls in the panel;
- files over 5 MiB in the browser (Q2);
- per-workspace journal caps (F6 #2626);
- desktop and Android, which stay unchanged.

The user workflow:
1. Open Assistants, then an assistant, with the workspace folder switched on.
2. Under the switches there are two sections: "Files" and "Recent folder changes".
3. Browse folders and download a file.
4. Upload files. A name that already exists asks before replacing.
5. In Recent folder changes, Undo one change, or (Q1) one reply's changes. Conflicts open the existing conflict panel (`FolderUndoPanel`).

## Approach and stages

**F1 mechanism (page only).** New `src/ts/process/utility/nodeWorkspace/nodeWorkspaceFiles.ts`. It takes an optional `deps?: NodeFolderSource` and builds `createNodeFolderBackend(deps)` with canon `nodeWorkspaceCanon(id)`. It never imports `platform.ts` or `downloadFile.ts` statically; the component imports `downloadFile` dynamically.

- `listWorkspaceDir(id, dir)` calls `backend.list(canon, dir, LIST_SHOWN)` with `LIST_SHOWN = 500`. Folders come first, then files, each group by name. Entries keep `link`, `large` and `unaddressable`. `truncated` is passed through.
- `downloadWorkspaceFile(id, rel)` refuses, with no request, a size above `WORKSPACE_FILE_MAX` and any link or unaddressable entry. It calls `backend.readMany(canon, [rel], {perFile: WORKSPACE_FILE_MAX, total: WORKSPACE_FILE_MAX})`. It returns bytes, or a code where per-file `too-large` stays `too-large`.
- `uploadWorkspaceFile(id, dir, file, confirmReplace)`:
  1. `name = file.name.normalize('NFC')`. The engine refuses non-NFC (`workspaceFs.cjs:136`) and macOS hands NFD names.
  2. A name that is empty, `.`, `..`, or contains `/` or `\` is refused as `bad-name` with no request. The name is one segment and is never re-read as a path. The engine's grammar remains the authority for everything else (no second grammar on the page).
  3. `file.size > WORKSPACE_FILE_MAX` is refused as `too-large` before the bytes are read. This avoids a 100 MiB body: express.raw reads up to `NODE_BODY_LIMIT_BYTES` before the engine refuses (`server/node/server.cjs:2742`, `server/node/bodyLimit.cjs:5`).
  4. `rel = dir ? dir + '/' + name : name`. Write with `expectPreHash:'absent'` and a fresh `mintWriteTemp()` (`folderBackend.ts:110-112`).
  5. Answer `changed` (the target exists: `createTask` requires `ENOENT`) leads to `backend.hash(canon, rel)`:
     - `ok`: call `confirmReplace(name)`. On no, the result is `kept`. On yes, write with `expectPreHash` = exactly that hash and a new temp. `changed` then is `replace-changed`, with no retry.
     - `invalid`: a folder has that name (`resolveFile`, `workspaceFs.cjs:481-483`), so `exists-folder`.
     - `link`: `exists-link`.
     - `not-found`: `changed`.
  6. Write outcome `unknown` (`sendWrite`, `folderBackendNode.ts:159-181`) is kept distinct from a refusal.
- Results are a union. Words come from a `satisfies Record<…>` table like `folderUndoUi.ts:28-61`, so a new code fails the type check.
- `WORKSPACE_FILE_MAX = 5 MiB`, with a comment that it is the engine's `WRITE_MAX`/`PER_FILE_MAX`. A guard test pins the equality.

**F1 component.** New `src/lib/Manager/ManagerAssistantWorkspaceFiles.svelte`, with props `id` and `disabled`.

- It holds a breadcrumb (root label, then segments as buttons), Up, Upload files (`selectMultipleFileObjects(['*'])`, `src/ts/util.ts:115-118`), and the list.
- Each row has a name and a size. Folders are buttons. Files have Download, which is disabled with a hint above 5 MiB. Links and unaddressable names get a hint and no control.
- Uploads run one at a time with one result line per file. A batch stops at `workspace-full`, `not-consented`, `folder-unsupported` or `root-missing`, and one line says the rest were not uploaded. Other refusals continue with the next file. The list is reloaded after every upload batch and on navigation.
- The replace confirm uses `alertConfirm`. Its `ask` message renders as text (`src/lib/Others/AlertComp.svelte:1359`, INFERRED path for `ask`; the test pins it). The name passes through `escapeBidiControls`. Names in rows and lines render only through `fillTemplate` parts in `<bdi>` (as `ManagerFolderUndo.svelte:119`). There is never any `{@html}`.
- It is mounted inside `ManagerAssistantNodeWorkspace.svelte` under `{#if on}`, after the file-changes help, with `disabled={off}`.

Look (frontend-design rules; project tokens win):
- Compact list rows with `border-darkborderc` and `bg-darkbg`. Hover is `bg-selected/30`.
- Names are `font-mono break-all` in `<bdi>`. Sizes are right-aligned `text-textcolor2 text-sm`.
- Touch targets are `min-h-11`, and buttons use the `risu-focus-ring` class as the sibling switches do.
- Folder and file glyphs come from `@lucide/svelte`, which the Manager already imports, `aria-hidden`.
- Result lines are `text-sm`, with `text-draculared` only for a refusal or an unknown outcome.
- No new colors and no `src/styles.css` edit.

**F4 mechanism.** New `src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList.ts`:
- `listNodeWorkspaceUndo(assistantId)` returns `null` for a non-UUID id. Otherwise it dynamically imports `folderUndo` and returns `listFolderUndo(nodeWorkspaceScopeKey(id), nodeWorkspaceCanon(id))`. `boundTo` resolves through the consent seam, which answers the canon only while the switch is on (`folderConsent.ts:636-641`, `:674-678`).
- Q1 adds the pure `groupUndoByRun(items)`. It groups adjacent items with the same non-null `run` and keeps newest-first order. A group is restorable when some item is `undoable:'yes'`. A null-run item stands alone.

S3b-2 may import `listNodeWorkspaceUndo` later; nothing obliges it to.

**F4 component.** New `src/lib/Manager/ManagerAssistantWorkspaceUndo.svelte`, modelled on `ManagerFolderUndo.svelte` (whole file) and `WorkspaceManager.svelte:425-481`.

- `createFolderUndoController(() => epoch++)` handles each restore:
  - a step: `controller.start(ws, {kind:'step', id}, 'node-recent:'+id)`;
  - a reply (Q1): `{kind:'reply', run}`.
- Buttons are disabled while `folderUndoBlocked(ws) || folderUndoBusy()` (`folderUndoRun.svelte.ts:52-63`, `:82-84`), with a status line.
- The list is reloaded on epoch, on switch change and when `folderUndoBlocked(ws)` flips, latest token wins (`WorkspaceManager.svelte:450-463`). `<FolderUndoPanel {controller} />` shows conflicts and results.
- Time is `appDateFormat({dateStyle:'short', timeStyle:'short'}).format(item.at)` (`src/ts/appIntl.svelte.ts:24-32`). `at` is server-clock on Node (DESIGN r7 section 3 item 4).
- Status words:
  - `yes`: Undo;
  - `no-live-effect`: "Undone";
  - `no-copy`: "No undo copy was kept";
  - `copy-unreadable`: the existing `folderUndoCopyUnreadable`.
- An `isUndo` row reads "Undo of {name}" (existing). The heading reuses `language.utility.workspaces.folderRecentChanges` ("Recent folder changes", the #2823 name). Nothing renders when the list is empty or `status:'disabled'`.

**Decisions (proposed, for Gate 1):**
- D1. Reuse the `fs/*` routes; no new route. Every need is met. A download is one `read-many` frame of 5 MiB or less, and its bytes are offset-addressed, so it is binary-safe (`workspaceFs.cjs:891-924`). Attachment and nosniff headers do not arise, because no server response is rendered or navigated. The page builds an `application/octet-stream` Blob and anchor download (`src/ts/downloadFile.ts:44-81`). The runner key can already call the same `fs/*` ops (`server.cjs:2704`, `checkAuth`), so no new exposure exists to refuse. Kind: design choice.
- D2. The upload replace rule: create first, then ask, then replace only with the confirmed hash. A blind overwrite is never sent. Kind: proposal, decided by Q3.
- D3. Uploads and downloads are not journaled and run no hooks or deny rules. They are the operator's own changes, like host-filesystem copies, which MC-14763 already makes the route. The existing conflict path treats them as later changes: "Restore anyway saves their current content first" (`en.ts:7494`). Kind: proposal, decided by Q4.
- D4. A run's virtual-workspace deny rules (nodews-design-P1) do not filter the panel. They judge runs (DESIGN I7), and the panel is not a run. Kind: design choice from P1's wording.

**Build order.**
1. F1-1: `nodeWorkspaceFiles.ts` and tests WS-T1..T9, plus the real-server test WS-T10.
2. F1-2: files component, mount, parts, en keys, component tests WS-T11..T13.
3. F4-1: `nodeWorkspaceUndoList.ts` and U-T1, U-T2.
4. F4-2: undo component, mount, parts, en keys, U-T3..U-T5.
5. Translator: 7 locales, localeParity.
6. Mutants, then live PC rows L1-L6.
7. **F4-3, the last step, held until S3b-2 (#2609) merges.**
   - Rebase on main with #2609.
   - Re-run localeParity: S3b-2 adds about 25 keys to all eight locale files, in `scheduledRuns`, not in `utility.manager`.
   - Re-run U-T3..U-T5.
   - Run L7: a scheduled run's entries appear grouped, and "Undo this reply" restores them.
   - If S3b-2 by then exports a runner-busy predicate, wire it into the disabled state. INFERRED: today it uses `folderUndoBlocked` too.

   F1 and F4-1/F4-2 do not depend on S3b-2. If #2609 has not merged when F4-2 is done, the orchestrator chooses: wait, or ship without the #2823 closing keyword and leave L7 to #2823.

## Expected files

New:
- `src/ts/process/utility/nodeWorkspace/nodeWorkspaceFiles.ts`
- `src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList.ts`
- `src/lib/Manager/ManagerAssistantWorkspaceFiles.svelte`
- `src/lib/Manager/ManagerAssistantWorkspaceUndo.svelte`
- tests:
  - `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceFiles.test.ts`
  - `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceUndoList.test.ts`
  - `src/ts/storage/tests/nodeWorkspaceBrowserFiles.test.ts` (real server through `nodeServerFixture.startNodeServer`, as `nodeWorkspaceRoutes.test.ts` does)
  - `src/lib/Manager/tests/ManagerAssistantWorkspaceFiles.svelte.test.ts`
  - `src/lib/Manager/tests/ManagerAssistantWorkspaceUndo.svelte.test.ts`

Edited:
- `src/lib/Manager/ManagerAssistantNodeWorkspace.svelte` (two imports, two mounts)
- `src/ts/themePack/areaParts.ts` (`MANAGER_PART_NAMES`)
- `src/ts/themePack/registries/manager.ts` (`MANAGER_REACH`)
- `src/lang/en.ts` and `ko`, `cn`, `zh-Hant`, `ja`, `vi`, `de`, `es` (translator, MC-058)
- possibly `src/lib/Manager/tests/ManagerAssistantNodeWorkspace.svelte.test.ts`, if its request log now sees the children's `fs/list`. Stub the children or extend the stub server; do not weaken its assertions.

Not touched:
- `server/**`
- `folderUndo.ts`, `folderUndoPlan.ts`, `folderUndoRun.svelte.ts`, `folderBackendNode.ts`
- `src/styles.css`, `.claude/settings.json`, `.github/workflows/ci.yml`, `docs/branding/**`, `Legal.svelte`

Size (INFERRED): production about 450-600 lines, tests about 700-1,000.

**Parts** (each a literal; `managerParts.test.ts` recomputes both lists and prints the expected constant):
- F1:
  - `manager-node-files` (reach)
  - `manager-node-files-path` (reach: breadcrumb buttons)
  - `manager-node-files-list` (reach)
  - `manager-node-files-row` (reach)
  - `manager-node-files-meta` (safe)
  - `manager-node-files-notice` (safe)
  - the existing `manager-alert` for a failed list
- F4:
  - `manager-node-undo` (reach)
  - `manager-node-undo-run` (reach)
  - `manager-node-undo-row` (reach)
  - `manager-node-undo-status` (safe)
  - `manager-node-undo-time` (safe)

No theme-pack acceptance row (MC-3638).

## Route table (reused; no route added or changed)

All are POST, `workspaceRouteLimiter` 6000/min, `noStore`, `authBeforeBody(checkAuth)`, `requireWorkspaceEngine` (404 `workspace-unavailable` while the root is refused), id from `node-workspace:<uuid>` (else 400 `invalid`), queued and gated by `isOn(id)` at dequeue (`server.cjs:2665-2752`).

| Route | Request | 200 | Refusals | Limits |
|---|---|---|---|---|
| `fs/list` | `{root, dir, cap}` | `{ok, entries[{name, kind, size, link?, large?, unaddressable?}], truncated}`; temps hidden (`workspaceFs.cjs:738-779`) | 400 `invalid`; 409 `not-consented`, `root-missing`, `link`, `not-exact`, `not-found`, `in-use`, `read-only`, `io` | `cap` clamped to 5000; the page asks 500 |
| `fs/hash` | `{root, rel}` | `{ok, hash, size, mode}` | as above; a folder is 400 `invalid`, a link 409 `link` | none |
| `fs/read-many` | `{root, rels:[rel], options:{perFile, total}}` | octet frame `[u32 LE][JSON v:1][bytes]`; per-file `too-large` inside | as above | perFile and total of 5 MiB or less |
| `fs/write` | raw body + `x-risu-folder-args` (URI-encoded JSON `{root, rel, expectPreHash:'absent'|hex64, tmp, size}`) | flushed | 400 `invalid` (grammar, size mismatch); 409 `changed`, `too-large`, `workspace-full`, `not-consented`, `link`, ...; 413 over 100 MiB; page maps 401/403/429 to `io` and others to `unknown` | engine 5 MiB; workspace cap MC-14764 |

## Invariants and compatibility

- **I-W1.** A browser upload creates (`'absent'`) or replaces only with the hash the person confirmed after seeing the replace prompt. There is never a retry after `changed`, and no request for a name or size the page refuses.
- **I-W2.** A picked name is one NFC segment. The page never sends a rel whose last segment differs from the picked name, NFC aside.
- **I-W3.** Containment, links, caps and the switch stay the engine's alone (DESIGN I1-I4). Nothing in this PR touches `server/**`.
- **I-W4.** File names render only as text (bdi, bidi-escaped). File bytes are never rendered or previewed.
- **I-U1.** The Undo list reads the journal only through `listFolderUndo`. Restores go only through the controller (`precheckFolderUndo`/`executeFolderUndo`): the same server-clock grace, the same caps, the same conflict rules. No journal write is added; uploads add no entry (D3).
- **I-U2.** Both sections render nothing and send nothing unless `nodeWorkspaceAvailable()` holds and the switch reads on. Desktop and Android are unchanged (DESIGN I8).
- Compatibility: there is no `.bin`/`.rtb`/database shape change (MC-175, MC-223, MC-350). Workspace files stay outside backups (DESIGN I5).
- MC-8040 weighing: the replace confirm warns and does not restrict, which fits "warn rather than restrict". The 5 MiB limit is the existing engine limit, not a new restriction (Q2 records it).

## Failure scenarios

| # | Scenario | Behaviour | Test |
|---|---|---|---|
| WF-1 | Upload a name that exists | confirm; No keeps it, no write; Yes replaces with the confirmed hash | WS-T5, WS-T6 |
| WF-2 | The assistant or host changes the file between confirm and replace | `changed`; "the file changed before it could be replaced"; old file intact | WS-T6, WS-T10 |
| WF-3 | A folder has the name | `exists-folder` line; no confirm | WS-T7 |
| WF-4 | Workspace full mid-batch | the rest are not sent; one line | WS-T8 |
| WF-5 | Switch turned off on another page mid-batch | `not-consented`; the batch stops | WS-T8 |
| WF-6 | Network drop during the write | "may or may not have been uploaded"; the list reloads | WS-T9 |
| WF-7 | NFD name (macOS) | sent as NFC; created | WS-T2, WS-T10 |
| WF-8 | File over 5 MiB | upload refused before reading; download disabled with a hint | WS-T4, WS-T11 |
| WF-9 | Undo after the operator replaced the file | the existing conflict panel; Restore anyway keeps the current content as an undo copy | U-T4, L6 |
| WF-10 | Undo while this assistant's reply runs | buttons disabled; status line | U-T3 |
| WF-11 | Undo copy evicted by global caps | row shows "copy can't be read" or the row is gone | U-T3 |

## Acceptance scenarios

- **A1.** On a Node page with the switch on, the person opens the assistant and sees Files with the folder's entries, then navigates into a subfolder and back.
- **A2.** Uploading 3 files, one binary with all 256 byte values and one with an NFD name, gives 3 result lines. The list shows them, and downloading the binary gives byte-equal content.
- **A3.** Uploading an existing name asks first. No leaves the file byte-equal. Yes replaces it.
- **A4.** A file over 5 MiB has no Download and its upload is refused without a request.
- **A5.** With the switch off, neither section renders and no `fs/*` request is sent.
- **A6.** Recent folder changes lists the assistant's changes newest first, with time and status. Undo of one step restores it and the row then reads Undone.
- **A7.** (Q1) "Undo this reply" on a run group restores that run.
- **A8.** (F4-3, after #2609) A scheduled run's changes are listed and undoable.
- **A9.** Desktop and Android render neither section.

## Required tests

No pre-fix reproducer is possible: the module and components do not exist at 88eba0c0d, and an import failure does not qualify. New-rule tests are therefore labelled NR. The mutants below are their evidence, so every NR is DESIGNED, NOT DEMONSTRATED until the mutant fails it.

| Id | Scenario | Class | Pre-fix base / expected failure | Fixture |
|---|---|---|---|---|
| WS-T1 | list: dir passed, cap 500, folders first, flags kept, truncated | NR | n/a (absent); M-L | fetch seam via `NodeFolderSource` |
| WS-T2 | NFD name sent NFC in header `rel` | NR | M1 | seam; decoded header |
| WS-T3 | `/`, `\`, empty, `.`, `..` names: `bad-name`, 0 requests | NR | M2 | seam |
| WS-T4 | size 5 MiB + 1: `too-large`, 0 requests, bytes never read | NR | M3 | File-like with `size` and a throwing reader |
| WS-T5 | create 409 `changed`, then hash, then declined: exactly 2 requests | NR | M4 | seam |
| WS-T6 | accepted: second write carries the hash answered before the confirm and a new temp shape; 409 `changed` gives `replace-changed`, no third write | NR | M5, M6 | seam; hash answers differ per call |
| WS-T7 | hash 400 `invalid` gives `exists-folder`; `link` gives `exists-link`; no confirm | NR | M-F | seam |
| WS-T8 | batch: stops at `workspace-full`/`not-consented`, continues after `exists-folder` | NR | M7 | seam |
| WS-T9 | 500 or network failure gives `unknown`, not a refusal; download per-file `too-large` gives a code; link entry sends no request; readMany options are 5 MiB | NR | M8, M9 | seam |
| WS-T10 | real server: switch on, upload binary + NFD, list, download byte-equal (sha256), replace with stale hash gives `changed` and the file is intact, `RISU_WORKSPACE_MAX_FILES=2` gives `workspace-full` | compatibility guard for reused routes (passes before only as raw route calls; the page module is new) | n/a | `startNodeServer`; synthetic bytes built like the page's `fs/write` (header via `folderWriteArgs`) |
| WS-T11 | component (jsdom): hidden when unavailable/off (0 requests); rows, sizes, >5 MiB Download disabled, link/unaddressable no control; breadcrumb nav | NR | M10 | stub server as `ManagerAssistantNodeWorkspace.svelte.test.ts` |
| WS-T12 | component (jsdom): name `<img src=x onerror=…>` and an RLO name render as text; no `img`; RLO escaped in the row and the confirm message | NR | M11, M12 | jsdom; `alertConfirm` spied |
| WS-T13 | guard: `WORKSPACE_FILE_MAX === require(workspaceFs.cjs).LIMITS.WRITE_MAX === PER_FILE_MAX` | compatibility guard (passes before and after once the module exists) | M18 | `createRequire` |
| U-T1 | `listNodeWorkspaceUndo`: `ws='assistant:<id>'`, `canon='node-workspace:<id>'`; bad id gives null, no call | NR | M13 | `vi.mock` of `folderUndo` |
| U-T2 | `groupUndoByRun`: adjacency, null run alone, order, restorable flag | NR | M14b | pure |
| U-T3 | component (jsdom): statuses and words; Undo calls `precheckFolderUndo(ws, canon, {kind:'step', id})`; group button `{kind:'reply', run}`; disabled while `folderUndoBlocked`; reload after the undo epoch; hidden when off | NR | M14, M15, M16, M17 | mocked `folderUndo` + real controller |
| U-T4 | real journal: Node scope entries listed while consent answers the canon, empty when off | compatibility guard (`listFolderUndo` unchanged; passes before and after) | n/a | the W2a Node journal harness if present (INFERRED), else in-memory byte store + seam |
| U-T5 | `managerParts.test.ts`, `localeParity.test.ts` | existing guards | n/a | repository |

## Mutants to kill

Scratch only (load hook or in-memory substitution, never swapping repository files). Each mutant breaks one new rule.

| Mutant | Must fail |
|---|---|
| M1 drop `.normalize('NFC')` | WS-T2 |
| M2 drop the one-segment name check | WS-T3 |
| M3 drop the size pre-check | WS-T4 |
| M4 replace without honouring a No | WS-T5 |
| M5 re-hash after the confirm, or send `'absent'` | WS-T6 |
| M6 retry on `replace-changed` | WS-T6 |
| M7 continue the batch after `workspace-full` | WS-T8 |
| M8 map `unknown` to a refusal | WS-T9 |
| M9 readMany `perFile` above 5 MiB, or request a link entry | WS-T9 |
| M10 render when the switch is off | WS-T11 |
| M11 render a name with `{@html}` | WS-T12 |
| M12 confirm message without `escapeBidiControls` | WS-T12 |
| M13 swap `ws`/`canon` or the prefix | U-T1 |
| M14 group Undo sends `{kind:'step'}` | U-T3 |
| M14b group across a different run | U-T2 |
| M15 `no-live-effect` shows Undo | U-T3 |
| M16 ignore `folderUndoBlocked` | U-T3 |
| M17 no reload after the undo epoch | U-T3 |
| M18 `WORKSPACE_FILE_MAX` set to 6 MiB | WS-T13 |
| M-L drop `truncated` | WS-T1 |
| M-F `exists-folder` treated as confirmable | WS-T7 |

## ui-copy (en drafts; sonnet-coder writes en, translator writes the 7 locales, localeParity in the same PR)

All keys go under `language.utility.manager` (beside `nodeWorkspace*`, `en.ts:6906-6922`). They use sentence case and straight quotes. `{name}` templates are rendered with `fillTemplate`, so names stay isolated text.

- `nodeFilesHeading`: "Files"
- `nodeFilesRoot`: "Workspace folder"
- `nodeFilesUp`: "Parent folder"
- `nodeFilesUpload`: "Upload files"
- `nodeFilesEmpty`: "This folder is empty."
- `nodeFilesTruncated`: `(shown: number) => \`Showing the first ${shown} items.\``
- `nodeFilesDownload`: "Download"
- `nodeFilesDownloadName`: "Download {name}" (aria label)
- `nodeFilesOverLimit`: "Over 5 MiB. Copy it on the server."
- `nodeFilesLink`: "Link"
- `nodeFilesBadName`: "Name not supported"
- `nodeFilesReplaceConfirm`: "{name} already exists in this folder. Replace it? The current file is overwritten." (destructive: says what is lost; if Q4 picks Undo copies, reword)
- `nodeFilesUploaded`: `(count: number) => count === 1 ? 'Uploaded 1 file.' : \`Uploaded ${count} files.\``
- `nodeFilesNotUploaded`: "{name} wasn't uploaded: {reason}."
- `nodeFilesUploadUnknown`: "{name} may or may not have been uploaded. Check the list."
- `nodeFilesRestNotUploaded`: "The remaining files weren't uploaded."
- `nodeFilesDownloadFailed`: "{name} couldn't be downloaded: {reason}."
- `nodeFilesListFailed`: "Couldn't load the files. Try again."
- `nodeFilesRetry`: "Try again"
- `nodeFilesReason`:
  - `tooLarge`: "it's over 5 MiB"
  - `badName`: "the name can't be used here"
  - `existsFolder`: "a folder has that name"
  - `existsLink`: "a link has that name"
  - `changed`: "the file changed before it could be replaced"
  - `full`: "the workspace folder is full"
  - `off`: "the workspace folder is off"
  - `readOnly`: "the folder on the server is read-only"
  - `inUse`: "the file is in use on the server"
  - `io`: "a server error occurred"
- `nodeUndoUndone`: "Undone"
- `nodeUndoNoCopy`: "No undo copy was kept"
- `nodeUndoWaiting`: "Undo is available when the assistant finishes replying."

Reused: `folderRecentChanges`, `folderUndo`, `folderUndoThisReply`, `folderUndoOf`, `folderUndoCopyUnreadable`, all FolderUndoPanel words.

## Critical contracts (opus-reviewer, Gate 1 and Gate 2)

- **C1. Browser write into a Node workspace (persisted user files).** Failure scenario: a silent overwrite of an assistant- or host-changed file (WF-2), or a picked name re-read as a path. Bound by I-W1, I-W2, I-W3, WS-T2..T10.
- **C2. Undo read and restore path for a Node workspace.** Failure scenario: a list that shows another assistant's entries, or an Undo that bypasses precheck, conflict or server-clock rules. Bound by I-U1, U-T1, U-T3, U-T4.

## Live PC rows (scratch Node server on its own port, CDP only, synthetic data, `docs/workflow/live-checks.md` checklist; download dir set by CDP to %TEMP%)

- **L1.** A1 + A2: sha256 of the downloaded binary.
- **L2.** A3: No, then Yes; hash before and after.
- **L3.** A4.
- **L4.** WF-4 with `RISU_WORKSPACE_MAX_FILES=3`.
- **L5.** A5 on, off, on.
- **L6.** A6 + WF-9 + A7, using the plain-fetch mock provider for two replies that write files.
- **L7** (F4-3, after #2609). A8 with the runner paired.

Each row: 10-minute limit, one diagnostic retry, then park.

## Risks and trade-offs

- **Undo runs while the panel writes.** Panel writes take no page root lock (`withFolderLock` is module-private). The engine's per-workspace queue and hash checks make a crossing op answer `changed` and stop (`FolderUndoStop changed`). Accepted, same as host edits.
- **Pending journal entries resolved after an operator upload.** They resolve by hash as for host edits. INHERITED from DESIGN r7 section 3 item 3.
- **The runner-busy state is not visible to the attended page.** The hash checks still stop a crossing restore. F4-3 rechecks after #2609.
- 500-row cap on the list. Truncation is shown. Larger folders are browsed by subfolder.
- **The existing switch component's tests may count requests.** Extend them; do not loosen them.
- **5 MiB limit.** Larger operator files still need the host (Q2).

## Premises

- P1 Page client has list/hash/readMany/write, binary-safe: VERIFIED `folderBackendNode.ts:138-221`; `workspaceFs.cjs:891-924`.
- P2 Engine gates every fs op on `isOn` at dequeue: VERIFIED `workspaceFs.cjs:331-342`, `:1173-1287`.
- P3 Write 5 MiB, read 5 MiB per file, 16 MiB total, list cap 5000: VERIFIED `workspaceFs.cjs:25-38`.
- P4 Engine refuses non-NFC rel; dir hash is `invalid`; create on existing is `changed`: VERIFIED `:136`, `:473-489`; DESIGN r7 `:139` (INHERITED for create).
- P5 `listFolderUndo` is the per-workspace read, desktop list uses it: VERIFIED `folderUndo.ts:781-842`; `WorkspaceManager.svelte:438`.
- P6 Consent seam answers the Node canon only while on: VERIFIED `folderConsent.ts:636-641`.
- P7 S3b-2 touches `folderUndo.ts` (after `replyUndoAvailable`), `server.cjs` (runner guard), 8 locale files, not the files here: VERIFIED by `git status`/`git diff --stat` in `.claude/worktrees/nodes3b2` (uncommitted, 2026-12-24; may change).
- P8 `ask` alerts render the message as text: INFERRED (`AlertComp.svelte:1359`); WS-T12 pins it.
- P9 MC-14763 and MC-14769 are scope cuts deferring exactly these parts (#2622, #2624); MC-14695 is a product ruling scoped to #2457 ("#2457 ships no browse or download view") and agrees with MC-14763: VERIFIED `git show origin/claude/nodews-design:Agents/mc/nodews-design.md`; `Maintainer-Context.md:58924-58928`. MC-15722 (scope cut, #2823) exists only in S3b-2's uncommitted `Agents/mc/nodes3b2.md`.

## Open items

Product questions, for the orchestrator to ask with AskUserQuestion, recommended option first:

- **Q1 (scope). Fold #2823 into this PR?** #2823 is the per-run "Undo this reply" in a Node assistant's Recent folder changes list (MC-15722 scope cut, uncommitted).
  - "Include in this PR (same area, small)" (Recommended). It adds `groupUndoByRun` and one button per run group. Its scheduled-run row waits for #2609 (F4-3).
  - "Not in this ticket, build later". Per-entry Undo only; #2823 stays open.
  - "Never / not wanted".

  Kind: product ruling if Include or Never; scope cut if later.
- **Q2 (scope). Browser transfers above 5 MiB.**
  - "Not in this ticket, build later: browser up to 5 MiB, same as the assistant's file tools; larger files by host copy" (Recommended).
  - "Include in this PR": new streaming routes, about +200 server lines and an opus-reviewed route.
  - "Never".
- **Q3 (product). An uploaded name that already exists.**
  - "Ask, then replace" (Recommended; D2).
  - "Refuse; delete or rename first", which needs a delete control that is out of scope.
  - "Save under a new name" (`name (1).ext`).

  Kind: product ruling.
- **Q4 (product). Are browser uploads undoable?**
  - "No: the person's own changes, like host copies; a later assistant Undo treats them as changed files" (Recommended; D3). Changing an assistant-written file through the panel then makes that file's Undo show the conflict panel.
  - "Keep an Undo copy of a replaced file". This writes journal entries owned by no run, a new owner kind and a `folderUndo.ts` change.

  Kind: product ruling.
- **Plan file placement.** The orchestrator copies this file to `Agents/stages/2457/PLAN-wsui.md` in the worktree.
- **Location survey:** none needed.
- **Artifacts:**
  - this file;
  - `%TEMP%\wsui-mc.txt` (MC file from the design branch);
  - `%TEMP%\wsui-s3b2.diff` (S3b-2 diff of `folderUndo.ts` and `server.cjs`).

  All three are scratch copies; nothing was written in the repository.
