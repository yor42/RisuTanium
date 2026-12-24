STATUS: PLAN READY

# #2622 + #2624 + #2823 (batch wsui2622): Node workspace files panel (F1) and per-assistant Undo history (F4), plan r2

Designer, 2026-12-24. Base `origin/main` 88eba0c0d (worktree `claude/wsui2622`). Tier 2, one Gate 1 / one implementation / one Gate 2 / one PR (MC-14550). By reference; no code pasted. Revision of r1 after Gate 1 r1 `[REJECT]` (`Agents/stages/2457/wsui-g1-r1.md`). Citations are to the worktree at 88eba0c0d.

## Summary

- **F1 needs no server change.** `createNodeFolderBackend()` (`src/ts/process/mcp/folder/folderBackendNode.ts:138-221`) already covers `fs/list`, `fs/hash`, `fs/read-many` and `fs/write`. Every op is gated by the switch at dequeue (`server/node/workspaceFs.cjs:331-342`), contained by the engine, and capped at 5 MiB (`LIMITS`, `:25-38`). Upload is create-first (`'absent'`). On `changed` it hashes, asks (MC-15862) and replaces only with the confirmed hash. r2 maps every write and hash refusal code to one reason, and fixes the batch-stop set (F3).
- **F4 needs no `folderUndo.ts` edit.** The list goes through `loadFolderUndoModules()` and then `loaded.undo.listFolderUndo`, exactly as `WorkspaceManager.svelte:432-448` does (F2). Restores go through `createFolderUndoController`. The per-run "Undo this reply" (#2823, MC-15860) groups only non-undo items, and a run of one listed item gets no reply button (F1).
- Settled by the maintainer: MC-15860 (product ruling, #2823 included; the scheduled-run row waits for #2609), MC-15861 (scope cut, 5 MiB, no new route), MC-15862 (product ruling, ask then replace) and MC-15863 (product ruling, uploads write no journal entry and are not undoable). No open product questions.
- Critical contracts for opus-reviewer: C1 (browser write into the workspace) and C2 (Undo read and restore path).

## Requirements and scope

In scope:
- **F1 (#2622; MC-14763 scope cut, deferred part = this panel).** In the assistant detail's Node workspace section, only when `nodeWorkspaceAvailable()` (`folderBackendNode.ts:44-54`) holds and the switch is on:
  - a folder listing (name, size, folders first, breadcrumb);
  - upload of one or more picked files into the shown folder, each 5 MiB or less (MC-15861);
  - download of one file, 5 MiB or less.
- **F4 (#2624; MC-14769 scope cut, deferred part = this list).** In the same section, only while the switch is on, the journal entries of `nodeWorkspaceScopeKey(id)` (`nodeWorkspaceAddress.ts:20-22`), newest first. Each row shows its time, what changed (`itemParts`, `folderUndoUi.ts:207-218`) and its status (restorable, undone, no copy, copy unreadable, waiting). Restorable rows have Undo. Global caps stay (`FOLDER_UNDO_CAPS`, `folderUndoPlan.ts:14`).
- **#2823 (MC-15860).** Per-run "Undo this reply" in that list. Its scheduled-run row (L7, A8) waits for #2609.

Out of scope:
- delete, rename and new-folder controls;
- transfers over 5 MiB (MC-15861, scope cut; follow-up to be filed by lane A);
- per-workspace journal caps (#2626);
- desktop and Android, which stay unchanged.

The user workflow and the look are unchanged from r1, except the Retry placement (see the F1 component).

## Approach and stages

**F1 mechanism (page only).** New `src/ts/process/utility/nodeWorkspace/nodeWorkspaceFiles.ts`. It takes an optional `deps?: NodeFolderSource`, builds `createNodeFolderBackend(deps)` with canon `nodeWorkspaceCanon(id)`, and imports neither `platform.ts` nor `downloadFile.ts` statically.

- `listWorkspaceDir(id, dir)`: `backend.list(canon, dir, 500)`. Folders come first, then files, each sorted by name. It keeps `link`, `large`, `unaddressable` and `truncated`. Unaddressable entries, folders included, are not navigable or downloadable (the engine flags names its grammar refuses, `workspaceFs.cjs:767-769`; the page flags non-NFC, `folderWireParse.ts:131-133`).
- `downloadWorkspaceFile(id, rel)`: no request for a size over `WORKSPACE_FILE_MAX` or for a link or unaddressable entry. Otherwise `readMany(canon, [rel], {perFile: WORKSPACE_FILE_MAX, total: WORKSPACE_FILE_MAX})`, and codes map per the download column of the table below.
- `uploadWorkspaceFile(id, dir, file, confirmReplace)`:
  1. `name = file.name.normalize('NFC')`. The engine refuses non-NFC (`workspaceFs.cjs:136`).
  2. A name that is empty, `.` or `..`, or that contains `/` or `\`, gives `bad-name` with no request. The name is always one segment. The engine's grammar (`:119-133`, `:190-196`) stays the authority for the rest, and its 400 `invalid` maps to `bad-name` (table).
  3. `file.size > WORKSPACE_FILE_MAX` gives `too-large` with no request and no read of the bytes. This avoids `express.raw` reading up to the 100 MiB body limit (`server/node/server.cjs:2742`, `bodyLimit.cjs:5`).
  4. Create: `rel = dir ? dir + '/' + name : name`, `expectPreHash:'absent'`, a fresh `mintWriteTemp()` (`folderBackend.ts:110-112`).
  5. On create `changed`, call `backend.hash(canon, rel)`. On `ok`, call `confirmReplace(name)`: No gives `kept`; Yes sends the replace write with `expectPreHash` set to that exact hash and a new temp. No retry follows any answer.
  6. Every other answer goes through the code table below. A **stop** outcome ends the batch.
  7. The loop ends when the component is destroyed. No request and no confirm follow a destroy (G1 non-blocking 1).
- **Code table (F3).** `FolderCode` is the page's full union (`folderWireParse.ts:9-63`). The engine can emit the 13 codes in `CODES` (`workspaceFs.cjs:40-54`): `invalid` comes back as 400 and the rest as 409 (`server.cjs:2686`). The page adds `folder-unsupported` for a 404 (`folderBackendNode.ts:18`, `:155`, `:171-172`), `too-large` for a 413, `io` for 401, 403, 429 and transit failure on reads, and `unknown` on writes (`:159-181`).
  - The module holds one base table, `satisfies Record<FolderCode, Reason>`, so a new code fails the type check. Per-step overrides cover only `invalid`, `changed` and `not-found`.
  - In the table, "—" means the code does not arise at that step; the base row applies.

| Code | Create write | Hash | Replace write | Download (route or per-file) |
|---|---|---|---|---|
| `ok` | uploaded | confirm | replaced | bytes |
| unknown (write transit or unclassified) | `unknown` | — (read transit is `io`) | `unknown` | — |
| `changed` | go to hash (step 5) | — | `changed`, no retry | `gone` |
| `invalid` | `bad-name` (engine grammar) | `exists-folder` (`resolveFile` dir, `:481-483`) | `changed` (the same rel passed the grammar on create, so the target became a folder) | `gone` |
| `not-found` | `io` (writes map ENOENT to `changed`, `:271`) | `changed` (the file left between create and hash) | `io` | `gone` |
| `not-exact` | `case-clash` | `case-clash` (`checkReal`, `:252-259`) | `case-clash` | `case-clash` |
| `link` | `link` | `link` | `link` | `link` |
| `too-large` | `too-large` | `io` (hash has no cap) | `too-large` | `too-large` |
| `workspace-full` | `full` **stop** | — | `full` **stop** | `io` |
| `not-consented` | `off` **stop** | `off` **stop** | `off` **stop** | `off` |
| `root-missing` | `root-missing` **stop** | `root-missing` **stop** | `root-missing` **stop** | `root-missing` |
| `folder-unsupported` (404) | `unavailable` **stop** | `unavailable` **stop** | `unavailable` **stop** | `unavailable` |
| `read-only` / `in-use` | same name | same name | same name | same name |
| `io`, `unsupported-fs`, any other code | `io` | `io` | `io` | `io` |

  - Stop set: `full`, `off`, `root-missing`, `unavailable`, at any step. All other outcomes continue with the next file.
- `WORKSPACE_FILE_MAX = 5 MiB`. A guard test pins it to `LIMITS.WRITE_MAX` and `PER_FILE_MAX`.

**F1 component.** New `src/lib/Manager/ManagerAssistantWorkspaceFiles.svelte` (props `id`, `disabled`), as in r1:
- breadcrumb, Up, Upload files (`selectMultipleFileObjects(['*'])`, `util.ts:115-118`), rows, Download disabled with a hint above 5 MiB;
- uploads run one at a time, with one result line per file and one "rest not uploaded" line on a stop;
- the list reloads after every batch and on navigation;
- `alertConfirm` (type `ask`, `alert.ts:572-582`) shows the replace prompt with the name passed through `escapeBidiControls`;
- names render only through `fillTemplate` parts in `<bdi>`, never `{@html}`;
- it is mounted in `ManagerAssistantNodeWorkspace.svelte` under `{#if on}`.

A failed list shows the `manager-alert` `<p>` with `nodeFilesListFailed`. The Retry button is a sibling element after that `<p>`, never inside it, and carries its own literal part `manager-node-files-retry` (reach). `manager-alert` stays safe (F6). The look follows r1: project tokens, `min-h-11`, `risu-focus-ring`, and no new colors.

**F4 mechanism.** New `src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList.ts`, pure, with no engine import:
- `nodeWorkspaceUndoAddress(assistantId)` returns `{ws: nodeWorkspaceScopeKey(id), canon: nodeWorkspaceCanon(id)}`, or null for a non-UUID id.
- `groupUndoByRun(items)`. Rules (F1, plus G1 non-blocking 4):
  - an item with `isUndo` or `run === null` is always a single row. An Undo's own entries carry its `u-<hex>` run (`folderUndo.ts:1224`, `:1241`, `:1305`) and `isUndo:true` (`:834`), so they never form a reply group;
  - the other items are grouped by `run`, whether or not they are adjacent. A group sits at its newest item and keeps newest-first order inside;
  - a run with **two or more** listed items is a reply group. Its header carries "Undo this reply" when some item is `undoable:'yes'`, and each item row keeps its own Undo;
  - a run with **one** listed item is a single row with its per-step Undo only, and no reply button, because both buttons would name the same change.

**F4 component.** New `src/lib/Manager/ManagerAssistantWorkspaceUndo.svelte`, modelled on `ManagerFolderUndo.svelte` and `WorkspaceManager.svelte:425-481`.
- **Load (F2).** `loadRecent` awaits `loadFolderUndoModules()` (`folderUndoRun.svelte.ts:28-46`). A null result renders no list. Otherwise it reads `loaded.undo.listFolderUndo(ws, canon)` with the same token rule as `WorkspaceManager.svelte:432-448`. It never imports `folderUndo` directly. This also loads the module state that `folderUndoBlocked` reads (`:52-55`, fail-closed while null), so rows and the blocked state appear together.
- The reload `$effect` reads the switch, the undo epoch and `folderUndoBlocked(ws)`, and the latest token wins (`WorkspaceManager.svelte:450-463`).
- Restores go through `createFolderUndoController`: a step is `{kind:'step', id}` and a reply group is `{kind:'reply', run}`.
- Buttons are disabled while `folderUndoBlocked(ws) || folderUndoBusy()`, with the waiting line. `<FolderUndoPanel>` shows conflicts.
- Time uses `appDateFormat`. The status words are those of r1. Nothing renders for an empty list or `status:'disabled'`.

**Decisions.**
- D1. Reuse the `fs/*` routes; no new route (MC-15861). Kind: design choice.
- D2. Create first, then ask, then replace with the confirmed hash. MC-15862 settles it (Kind: product ruling).
- D3. Uploads write no journal entry and are not undoable. MC-15863 settles it (Kind: product ruling).
- D4. A run's deny rules do not filter the panel. Kind: design choice.

**Build order.**
1. F1-1: module and WS-T1..T9, T13, T14, then WS-T10 on the real server.
2. F1-2: component, mount, parts, en keys, WS-T11, WS-T12.
3. F4-1: pure module, U-T1, U-T2.
4. F4-2: component, mount, parts, en keys, U-T3, U-T4.
5. Translator: 7 locales, then localeParity.
6. Mutants, then live rows L1-L6.
7. F4-3, after #2609 merges (MC-15860): rebase, re-run localeParity and U-T3/U-T4, run L7. If #2609 has not merged by then, the orchestrator chooses between waiting and shipping without the #2823 closing keyword.

**Line endings (F7).** The worktree checks out CRLF (`core.autocrlf=true`). `en.ts`, `ManagerAssistantNodeWorkspace.svelte`, `areaParts.ts`, `registries/manager.ts` and the model files are CRLF with 0 bare LF (REOPENED, byte count 2026-12-24). The coder and the translator keep CRLF in every edited working-copy file and write each new file in CRLF to match its neighbours. No formatter.

## Expected files

New:
- `src/ts/process/utility/nodeWorkspace/nodeWorkspaceFiles.ts`
- `src/ts/process/utility/nodeWorkspace/nodeWorkspaceUndoList.ts`
- `src/lib/Manager/ManagerAssistantWorkspaceFiles.svelte`
- `src/lib/Manager/ManagerAssistantWorkspaceUndo.svelte`
- tests:
  - `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceFiles.test.ts`
  - `src/ts/process/utility/nodeWorkspace/tests/nodeWorkspaceUndoList.test.ts`
  - `src/ts/storage/tests/nodeWorkspaceBrowserFiles.test.ts`
  - `src/lib/Manager/tests/ManagerAssistantWorkspaceFiles.svelte.test.ts`
  - `src/lib/Manager/tests/ManagerAssistantWorkspaceUndo.svelte.test.ts`

Edited:
- `ManagerAssistantNodeWorkspace.svelte` (two imports, two mounts)
- `areaParts.ts`, `registries/manager.ts`
- `en.ts` plus the 7 locales (translator, MC-058)
- possibly `ManagerAssistantNodeWorkspace.svelte.test.ts`: stub the children; never loosen its assertions.

Not touched:
- `server/**`
- `folderUndo.ts`, `folderUndoPlan.ts`, `folderUndoRun.svelte.ts`, `folderBackendNode.ts`
- `src/styles.css`, CI, branding, `Legal.svelte`

**Parts** (each a literal; `managerParts.test.ts` recomputes both lists):
- F1:
  - reach: `manager-node-files`, `-path`, `-list`, `-row`, `-retry`;
  - safe: `-meta`, `-notice`;
  - the existing `manager-alert`, which stays safe.
- F4:
  - reach: `manager-node-undo`, `-run`, `-row`;
  - safe: `-status`, `-time`.

No theme-pack acceptance row (MC-3638).

## Invariants and compatibility

- **I-W1.** A browser upload creates (`'absent'`) or replaces only with the hash the person confirmed. No retry follows any answer, and no request is sent for a name or size the page refuses.
- **I-W2.** A picked name is one NFC segment and is never re-read as a path.
- **I-W3.** Containment, links, caps and the switch stay the engine's alone. `server/**` is untouched.
- **I-W4.** Names render only as text (bdi, bidi-escaped). Bytes are never rendered.
- **I-W5 (F3).** Every `FolderCode` maps to exactly one reason at each step, per the table. A stop reason sends nothing further in that batch.
- **I-U1.** The journal is read only through `listFolderUndo`, after `loadFolderUndoModules()`. Restores go only through the controller. No journal write is added (MC-15863).
- **I-U2.** "Undo this reply" is offered only for a run of two or more listed items, none with `isUndo`.
- **I-U3.** Both sections render nothing and send nothing unless the page is a Node page with the switch on. Desktop and Android are unchanged.
- Compatibility: no `.bin`, `.rtb` or database shape change (MC-175, MC-223, MC-350). Workspace files stay outside backups.

## Acceptance scenarios

- A1-A6 and A9 as in r1 (browse; upload 3 files incl. binary and NFD, then download byte-equal; ask then replace; over 5 MiB refused; off renders nothing; list and step Undo; desktop/Android unchanged).
- **A7.** A reply that changed two files shows one group with "Undo this reply", which restores both. A one-file reply shows one row with Undo only. After an Undo of a group, the "Undo of ..." rows show no reply button.
- **A10.** Uploading `a:b.txt` gives "wasn't uploaded: the name can't be used here", and the batch continues.
- **A11.** On a case-insensitive host, uploading `readme.md` beside `README.md` gives the case-clash line, with no prompt and no write.
- **A12.** On a fresh page where no other Undo surface has loaded, the list shows enabled Undo buttons and no waiting line while no reply runs.
- A8 (scheduled run, after #2609).

## Required tests

No pre-fix reproducer is possible: the modules and components do not exist at 88eba0c0d, and an import failure does not qualify. New-rule tests are labelled NR. Each NR is **DESIGNED, NOT DEMONSTRATED** until its mutant below fails it.

| Id | Scenario | Class | Pre-fix base / expected failure | Fixture |
|---|---|---|---|---|
| WS-T1 | list: dir, cap 500, folders first, flags kept, `truncated`; unaddressable folder not navigable | NR | M-L | `NodeFolderSource` fetch seam |
| WS-T2 | NFD name sent as NFC in the header `rel` | NR | M1 | seam; decoded header |
| WS-T3 | page-refused names (`/`, `\`, empty, `.`, `..`) give `bad-name` with 0 requests; **`a:b.txt` and `con.txt` pass the page, and the write answers 400 `invalid`, giving `bad-name` with exactly 1 request and no hash** | NR | M2, M19 | seam |
| WS-T4 | size 5 MiB + 1 gives `too-large` with 0 requests, and the bytes are never read | NR | M3 | File-like with a throwing reader |
| WS-T5 | create `changed`, then hash `ok`, then No: exactly 2 requests, `kept` | NR | M4 | seam |
| WS-T6 | Yes: the replace carries the pre-confirm hash and a new temp. A replace `changed` gives `changed` with no third write | NR | M5, M6 | seam; hash differs per call |
| WS-T7 | hash `invalid` gives `exists-folder`, `link` gives `link`, **`not-exact` gives `case-clash`**, `not-found` gives `changed`; no confirm, no second write | NR | M-F, M20 | seam |
| WS-T8 | batch stop: create `workspace-full`, `not-consented`, `root-missing`, 404; **hash `not-consented`, `root-missing`, 404**; replace `workspace-full`. After each stop, no further request and one rest line. The batch continues after `bad-name`, `exists-folder`, `case-clash` and `in-use` | NR | M7, M21, M23 | seam, 3-file batch |
| WS-T9 | 500 or transit on write gives `unknown`; a link entry sends no download request; readMany options are 5 MiB; per-file `too-large` gives `too-large` | NR | M8, M9 | seam |
| WS-T10 | real server: upload binary + NFD, list, download byte-equal (sha256); stale-hash replace gives `changed` and the file stays intact; `RISU_WORKSPACE_MAX_FILES=2` gives `full`; **`a:b.txt` gives `bad-name`** (`FORBIDDEN_RE` is platform-independent) | compatibility guard for reused routes (the raw routes pass before; the page module is new) | n/a | `startNodeServer`; bytes and header built as the page's `fs/write` (`folderWriteArgs`) |
| WS-T11 | component (jsdom): hidden when unavailable or off, 0 requests; rows; Download disabled above 5 MiB; link and unaddressable get no control; breadcrumb; **a failed list shows the Retry button outside the `manager-alert` element; unmount mid-batch sends no further request and no confirm** | NR | M10, M27 | stub server |
| WS-T12 | component: a markup name and an RLO name render as text; RLO is escaped in the row and in the confirm | NR | M11, M12 | jsdom; `alertConfirm` spied |
| WS-T13 | `WORKSPACE_FILE_MAX === LIMITS.WRITE_MAX === PER_FILE_MAX` | compatibility guard (passes before and after once the module exists) | M18 | `createRequire` |
| WS-T14 (new) | the mapping table: for every code in `FOLDER_CODES` at each step (create, hash, replace, download), the outcome equals an expected literal in the test, never the module's own table. The stop set is exactly {`full`, `off`, `root-missing`, `unavailable`} | NR | M19, M22, M23 | seam |
| U-T1 | `nodeWorkspaceUndoAddress`: `ws='assistant:<id>'`, `canon='node-workspace:<id>'`; a bad id gives null | NR | M13 | pure |
| U-T2 | `groupUndoByRun` fixture: two `isUndo` items with one `u-…` run, both `yes`; a reply run of 2; a reply run of 1; a null-run item; and a run interleaved with another. Assert: the `isUndo` items are two single rows and no group; the 2-run is one group with the reply flag; the 1-run is a single row with no reply flag; null run alone; the interleaved run is one group at its newest item | NR | M14b, M24, M25 | pure |
| U-T3 | component (jsdom), **starting from unloaded modules**: `vi.resetModules()` per test, the four loader targets `vi.mock`ed, and no `loadFolderUndoModules()` in setup. After mount and flush, with `runId:null`: rows render, Undo is enabled, and there is no waiting line. Then `runId` set for this assistant: disabled and waiting. Step Undo calls the precheck with `{kind:'step', id}`; the group calls it with `{kind:'reply', run}`; the `isUndo` run shows no "Undo this reply"; reload after the epoch; hidden when off | NR | M14, M15, M16, M17, M24, M26 | mocked engine modules + real controller |
| U-T4 | real journal: Node-scope entries listed while consent answers the canon, empty when off | compatibility guard (`listFolderUndo` unchanged; passes before and after) | n/a | in-memory byte store + consent seam |
| U-T5 | `managerParts.test.ts`, `localeParity.test.ts` | existing guards | n/a | repository |

## Mutants to kill

Scratch only (load hook or in-memory substitution, never swapping repository files). Each mutant breaks one new rule.

- M1 to M18, M-L and M-F are unchanged from r1:
  - M1 drop NFC: WS-T2.
  - M2 drop the segment check: WS-T3.
  - M3 drop the size pre-check: WS-T4.
  - M4 replace on No: WS-T5.
  - M5 re-hash or send `'absent'` on replace: WS-T6.
  - M6 retry: WS-T6.
  - M7 continue after `full`: WS-T8.
  - M8 `unknown` as a refusal: WS-T9.
  - M9 `perFile` over 5 MiB, or request a link: WS-T9.
  - M10 render when off: WS-T11.
  - M11 `{@html}`: WS-T12.
  - M12 no bidi escape: WS-T12.
  - M13 swap ws and canon: U-T1.
  - M14 group sends `step`: U-T3.
  - M14b group across runs: U-T2.
  - M15 `no-live-effect` shows Undo: U-T3.
  - M16 ignore blocked: U-T3.
  - M17 no reload: U-T3.
  - M18 6 MiB: WS-T13.
  - M-L drop `truncated`: WS-T1.
  - M-F `exists-folder` confirmable: WS-T7.
- New in r2:
  - **M19** map create `invalid` to `io`: WS-T3, WS-T14.
  - **M20** map hash `not-exact` to `io`, or to the confirm: WS-T7.
  - **M21** hash-step `not-consented` does not stop the batch: WS-T8.
  - **M22** map replace `invalid` to `bad-name`: WS-T14.
  - **M23** drop `root-missing` from the stop set: WS-T8, WS-T14.
  - **M24** drop the `isUndo` condition in `groupUndoByRun`: U-T2 (and U-T3, by render).
  - **M25** a run of one listed item gets the reply flag: U-T2.
  - **M26** list through a direct `import('folderUndo')` instead of `loadFolderUndoModules()`: U-T3 (Undo stays disabled and the waiting line shows).
  - **M27** the upload loop ignores the destroy: WS-T11.

## ui-copy (en drafts; sonnet-coder writes en, translator the 7 locales)

Unchanged from r1 except:
- `nodeFilesListFailed`: "Couldn't load the files." The Retry button carries `nodeFilesRetry` "Try again", so the remedy is said once (F6).
- `nodeFilesReplaceConfirm`: "{name} already exists in this folder. Replace it? The current file is overwritten." The r1 hedge is dropped: MC-15863 makes it final.
- `nodeFilesReason`: `existsLink` becomes `link` ("a link is in the way"). Added:
  - `caseClash`: "a name that differs only in capital letters is already there";
  - `rootMissing`: "the workspace folder is missing on the server";
  - `unavailable`: "workspace folders aren't available on this server";
  - `gone`: "it's no longer there".

## Critical contracts (opus-reviewer, Gate 1 and Gate 2)

- **C1. Browser write into a Node workspace.** Failure scenarios: a silent overwrite of a changed file, a picked name re-read as a path, or a refusal shown as the wrong reason or not stopping the batch. Bound by I-W1..I-W5, WS-T2..T10, WS-T14.
- **C2. Undo read and restore for a Node workspace.** Failure scenarios: another assistant's entries; a restore bypassing the precheck; a reply button that re-applies an Undo; Undo stuck disabled before the modules load. Bound by I-U1, I-U2, U-T1..U-T4.

## Live PC rows

L1-L7 as in r1, plus these rows in L1:
- `a:b.txt`;
- on the Windows-hosted scratch server, `readme.md` beside `README.md` (A10, A11).

## Risks and trade-offs

- r1 risks stand:
  - Undo crossing a panel write stops on `changed`;
  - pending entries resolve by hash;
  - the runner-busy state is not visible to the attended page until #2609;
  - the list cap is 500;
  - stubs in the existing switch test;
  - the 5 MiB limit (MC-15861).
- A run whose other steps fall beyond the 50-item list limit shows as a group of one, with no reply button. The per-step Undo still works. Accepted.
- The reply flag is a display hint. The controller's precheck stays authoritative on press.
- `fs/hash` reads a large existing target in full while it holds the workspace queue (G1 non-blocking 3). This is honest-agent scope; no hint is added.

## Rewrite alternative

Not required. The Gate 1 "Simpler path" found no structural cause.

## Finding dispositions

- **F1** ADDRESSED. `groupUndoByRun` never groups `isUndo` items. A run of one listed item gets no reply button. U-T2 adds the `isUndo` two-item run, and M24 and M25 cover the rule.
- **F2** ADDRESSED. The component lists through `loadFolderUndoModules()`, as `WorkspaceManager.svelte:432-448` does. The ts module is pure. U-T3 starts from unloaded modules, and M26 covers it.
- **F3** ADDRESSED. The code table covers every code at the create, hash, replace and download steps. Stop set: `full`, `off`, `root-missing`, `unavailable`. WS-T3 adds the write `invalid` case, WS-T7 adds `not-exact`, WS-T8 adds the hash-step stops, WS-T10 adds `a:b.txt`, and WS-T14 is new. M19 to M23 cover the rules. All claims were reopened in source (`workspaceFs.cjs:40-54`, `:119-150`, `:252-271`, `:473-489`, `:928-979`; `server.cjs:2686`; `folderBackendNode.ts:140-181`).
- **F4** ADDRESSED. P8 now cites `AlertComp.svelte:612-613`.
- **F5** ADDRESSED. The status is PLAN READY. Q1 to Q4 are recorded as settled by MC-15860..15863, the hedge is gone, and the scratch and placement notes are removed.
- **F6** ADDRESSED. Retry is a sibling of the `manager-alert` `<p>` with its own part, `manager-node-files-retry`, and the duplicate "Try again" is dropped from the copy.
- **F7** ADDRESSED. The line-endings paragraph is under Approach.
- **Simpler path (advisory):** not adopted. Calling `replyUndoAvailable` per run adds an index read per run. The listed flag only decides whether the button shows, and the precheck decides on press.
- **Non-blocking items:**
  - 1 adopted (step 7, M27);
  - 2 not adopted (optional one-line refresh link; the coder may add it without a test);
  - 3 noted under Risks;
  - 4 adopted (grouping by run regardless of adjacency, U-T2).

## Premises

- P1. The page client covers list, hash, readMany and write, binary-safe. REOPENED: `folderBackendNode.ts:138-221`.
- P2. The engine gates every op at dequeue. REOPENED: `workspaceFs.cjs:331-342`.
- P3. Limits. REOPENED: `:25-38`.
- P4. The grammar, `checkReal`, create on existing gives `changed`, and hash on a folder gives `invalid`. REOPENED: `:119-150`, `:252-259`, `:473-489`, `:928-935`.
- P5. `listFolderUndo` and `listedItems`, including `isUndo`; an Undo's run is `u-<hex>`. REOPENED: `folderUndo.ts:781-842`, `:1224`, `:1241`, `:1305`.
- P6. `folderUndoBlocked` fails closed until `loadFolderUndoModules()`. REOPENED: `folderUndoRun.svelte.ts:28-55`.
- P7. The consent seam answers the Node canon only while on. INHERITED FROM SIZING (r1; confirmed by G1: `folderConsent.ts:632-641`).
- P8. An `ask` alert renders its message as a text node. REOPENED: `AlertComp.svelte:612-613`; `alertConfirm` sends type `ask` (`alert.ts:576-578`). WS-T12 pins it.
- P9. MC-14763 and MC-14769 are scope cuts for these parts. MC-15860, MC-15862 and MC-15863 are product rulings, and MC-15861 is a scope cut. REOPENED: `Agents/mc/wsui2622.md`; the MC-147xx entries are INHERITED FROM SIZING.
- P10. S3b-2 touches no file this plan edits. INHERITED (G1 confirmed; uncommitted, may change).
- P11. Planned edit targets are CRLF. REOPENED (byte count).

## Open items

- Product questions: none.
- Location survey: none needed.
- Artifacts:
  - this file (scratch; the orchestrator copies it to `Agents/stages/2457/PLAN-wsui.md`);
  - the scratch directory `C:\Users\yor42\AppData\Local\Temp\wsui2622-design2\`.

  No repository writes and no git or index operations.

## Gate 1 r2 [EDITORIAL] dispositions (binding on the coder; report `wsui-g1-r2.md`)

- E1: the code-to-reason table gets an explicit Base column; every "—" cell takes its base literal; real step overrides are listed (hash `too-large` unreachable but mapped `io`, download `workspace-full` `io`). WS-T14 asserts the table, not invented literals.
- E2: download `read-only` and `in-use` map to a "can't be read" reason (`io`), never the upload "folder is read-only" copy; hash `not-found` is "the file is gone" (not "changed"); the `kept` outcome (No answer) shows no error line and the file is listed as skipped.
- E3: `dir` is captured once per batch; Upload and folder navigation are disabled while a batch runs; WS-T11 asserts remaining writes keep their `rel` after a navigation attempt.
- E4: the time column shows journal `at` as is; "newest" and the order inside a run group follow the listing's index order, never a re-sort by `at`.
- E5: live rows L1/A10 use a name the Windows picker can produce (e.g. a name with a trailing space is also refused; use a >255-byte name or `.rt-0123456789abcdef.tmp`); `a:b.txt`/`con.txt` stay seam-only inputs in WS-T3.
