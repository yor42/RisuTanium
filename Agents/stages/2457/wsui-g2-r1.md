[REJECT]

# Gate 2 review: batch wsui2622 (#2622 files panel, #2624 Undo history, #2823 per-run Undo)

Reviewer: opus-reviewer (fresh and independent; neither the designer nor the implementer). 2026-12-24.

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\wsui2622`, HEAD 88eba0c0d (= base origin/main 88eba0c0d). All changes are UNCOMMITTED:
- 12 modified tracked files: 8 locales, `ManagerAssistantNodeWorkspace.svelte` and its test, `areaParts.ts`, `registries/manager.ts`;
- 9 untracked app and test files, listed under Evidence.

`Agents/` docs were read only as specs.

## Summary

- **One SUBSTANTIVE finding (F1; defect; fix-in-this-PR).**
  - The files list is a keyed `{#each}` on `entry.name`, but the engine can list two entries with the same decoded name: host names that decode lossily.
  - Svelte then throws `each_key_duplicate`, in production as well, and the panel renders no rows for that folder.
  - Reproduced by execution: a Node `readdir` probe and an in-memory component probe.
  - The fix is one token plus one test.
- **Apart from F1, C1 and C2 hold** in source and tests (details under "Contract checks").
- **Tests.**
  - Targeted run: 8 files, 104 passed, including localeParity and managerParts.
  - Reviewer mutants: 17 run (16 new plus M-F re-anchored). 14 killed; 3 survived (2 equivalent or defence in depth, 1 verification gap kept as non-blocking).
  - svelte-check: 0 errors or warnings in changed files.
- **EDITORIAL:** two reason strings misstate the cause in some contexts (E1). The implementer's mutant evidence predates the final code (E2), but I re-ran the affected mutant on the current code and it is killed.

## Findings

### F1. SUBSTANTIVE: a listing with two identical names breaks the files panel (`each_key_duplicate`)

- **Classification:** defect. **Follow-up class:** fix-in-this-PR. **plan-level:** no. The plan (F1 component) does not prescribe the key; this is implementation.
- **Governing contract:**
  - C1/I-W4: names render only as text, including names the engine flags `unaddressable`;
  - WS-T1/WS-T11: unaddressable entries are listed with no control;
  - PLAN "list: name, size, folders first".
  - The panel must list whatever the engine returns.
- **Input or reachable state.** A host folder holds two entries whose names Node decodes to the same string:
  - Windows host: lone-surrogate names. Each WTF-8 sequence decodes to U+FFFD x3.
  - Linux host (e.g. the Pi 3 server): Latin-1 names that differ only in non-ASCII bytes, e.g. `r\xe9sum\xe9.txt` and `r\xe8sum\xe8.txt`.
  - The engine lists both: `listTask` (`server/node/workspaceFs.cjs:744-778`) pushes `listEntryOf(dirent)` for each lossy name (`:720-731`, `:750-752`) with no de-duplication. Each becomes `{ name: '���.txt', kind: 'file', size: 0, unaddressable: true }`.
  - The agent cannot create such names (the grammar refuses them), but the host can, and the panel exists to browse host-placed files.
- **Expected:** both rows show "Name not supported" with no control, and the rest of the folder lists.
- **Observed (executed):**
  - `src/lib/Manager/ManagerAssistantWorkspaceFiles.svelte:246` has `{#each entries as entry (entry.name)}`.
  - Svelte throws `each_key_duplicate`. Resolved source `node_modules/svelte/src/internal/client/dom/blocks/each.js:485-491` throws in production too: `e.each_key_duplicate('', '', '')` in the non-DEV branch.
  - The probe test rendered 0 rows and Vitest caught an unhandled `Svelte error: each_key_duplicate ... duplicate key '���.txt' at indexes 1 and 2`.
  - In the root folder this disables the whole panel: no listing, and Download is unreachable for every file there. A Retry or reload gives the same result. The thrown error escapes the component with no boundary.
- **Affected scope:** the F1 component only. No data is written; there is no data-loss or security effect.
- **Evidence:**
  - `dupnames` probe (Evidence, item 3): `readdirSync` returns `["���.txt","���.txt"]`, length 2, distinct 1.
  - `dupkey-probe.txt` (Evidence, item 4).
- **Proportionate fix:** drop the key (`{#each entries as entry}`; entries are replaced wholesale on each load) or key by index. Add a WS-T11 case: a listing with two identical unaddressable names renders both rows and no error. Under the old key this case must fail. My probe shows that it does.
- **Closure condition:** a listing with duplicate names renders every entry without a thrown error, and a test pins it.

### E1. EDITORIAL: two reasons misstate the cause in some contexts (ui-copy Q3/Q9)

- `nodeFilesReason.io`, "a server error occurred", is also shown in these cases:
  - for page-side failures: transit failure or 401/403/429 on reads (`folderBackendNode.ts:146-147`, `:177-178`);
  - for a browser save that threw (`ManagerAssistantWorkspaceFiles.svelte:169-174`, `'io'`);
  - for a malformed id.
  - None of these is a server error. A neutral wording ("something went wrong; try again") would stay true for all of them.
- `nodeFilesReason.gone`, "it's no longer there", is used for a hash `not-found` during an upload (`nodeWorkspaceFiles.ts:69`). The line becomes "a.txt wasn't uploaded: it's no longer there". A reader can take "it" to be the picked file. What vanished is the existing workspace copy, and a retry would now succeed. Gate 1 E2 asked for "the file is gone" in the sense of the existing file.
- Copy only; no behaviour change. Follow-up class: fix-in-this-PR, or known-limitation in the PR body at the orchestrator's choice. A changed en string needs the 7 locales re-done by the translator (MC-058).

### E2. EDITORIAL: the implementer's mutant record is stale against the final code

- `wsui2622-code-f1\result.md` (line 42) says the F1 mutants ran before the `.ok === false` change and were not re-run. One anchor (`M-F`: `if (!hashed.ok) {`) no longer exists in the code.
- I re-ran M-F against the current code (`if (hashed.ok === false && hashed.code !== 'invalid') {`): KILLED, 3 failed of 39. The other F1 anchors I checked still match.
- The PR body should cite current-code mutant evidence (this report's list) rather than the stale run.

## Contract checks (no finding)

### C1, browser write and read (traced in source, plus tests and mutants)

- **Containment and switch through the engine.**
  - All ops go through `createNodeFolderBackend(deps)` with canon `nodeWorkspaceCanon(id)` (`nodeWorkspaceFiles.ts:115-119`, `:140-144`, `:184-197`).
  - `server/**` is untouched (git diff).
  - `holdNodeWorkspace` still answers `not-consented` during a delete (`folderBackendNode.ts:131-135`), and that maps to `off`, which stops the batch.
- **Exact confirmed-hash replace.**
  - Create sends `'absent'` (`:197`).
  - On `changed`: hash, then the confirm, then a replace with `hashed.hash` and a new `mintWriteTemp()` (`:210-221`).
  - There is no retry path: every branch returns.
  - The engine's `replaceTask` verifies the hash before rename (`workspaceFs.cjs:963-979`).
  - WS-T10 (real server): a host edit made during the confirm gives `changed`, and the host copy stays.
- **Name grammar.**
  - NFC (`:177`). A single segment is refused for `''`, `.`, `..`, `/` and `\` with no request (`:178-180`).
  - The engine's 400 `invalid` at create maps to `bad-name` (`:68`).
  - The size pre-check runs before the bytes are read (`:181-183`).
- **Code-to-reason mapping.** `BASE_REASON` `satisfies Record<FolderCode, WorkspaceReason>` (`:25-64`) plus `STEP_OVERRIDES` (`:67-72`). These equal the PLAN r2 table with E1/E2:
  - hash: `not-found` -> `gone`, `too-large` -> `io`;
  - download: `workspace-full`, `read-only` and `in-use` -> `io`.
  - WS-T14 asserts every `FOLDER_CODES` member at create, hash, replace and download against literals in the test, not the module's own table.
- **Batch-stop set.**
  - `workspaceReasonStops` = {full, off, root-missing, unavailable} (`:81-83`).
  - `uploadWorkspaceBatch` breaks on `stop` (`:256-258`).
  - Mutants M21/M23 (implementer) and G18 (mine) are killed.
- **Switch-off or unmount mid-batch.**
  - `alive()` is checked before the create, before the hash, before the confirm and after the confirm (`:192`, `:207`, `:214`, `:218`), and at the top of each loop iteration (`:251`).
  - The component sets `alive = false` in `onDestroy`.
  - The parent mounts the panel only under `{#if on}` (`ManagerAssistantNodeWorkspace.svelte:130-133`), so switching off unmounts it.
  - G2 (drop the post-confirm alive check) is KILLED by the unmount test.
- **dir captured per batch.**
  - `const target = dir` (`ManagerAssistantWorkspaceFiles.svelte:129`).
  - Upload, Up, the crumbs and Open are all disabled through `locked` (`:51`).
  - G17 (pass live `dir`) survives because the lock prevents any change, so it is equivalent under the lock; M-E3, which removes the lock, is killed (implementer).
- **Download safety.**
  - `downloadFile` builds `new Blob([data], { type: 'application/octet-stream' })` on non-Tauri pages (`src/ts/downloadFile.ts:67`).
  - It is imported only dynamically (`nodeWorkspaceFiles.ts:159-162`).
  - Link, unaddressable and >5 MiB entries send no request (WS-T9).
  - `perFile` and `total` are 5 MiB (`:144`).
- **Names rendered as text.** Every name goes through `escapeBidiControls` in `<bdi>`; there is no `{@html}` in either component (grep).
  - The confirm text is escaped (`:108`), and the aria-label too (`:181`).
  - Result lines go through `fillTemplate` parts, which do not re-parse a name.
  - WS-T12 is jsdom; M11/M12/M12b are killed (implementer).
- **Pre-existing context.** `ManagerAssistants.svelte:70` wraps the detail in `{#key nav.selectedId}`, so the panel never sees an `id` change while mounted.

### C2, Undo read and restore

- **Scope key and canon.** `nodeWorkspaceUndoAddress` = {`nodeWorkspaceScopeKey(id)`, `nodeWorkspaceCanon(id)`} (`nodeWorkspaceUndoList.ts:10-14`). U-T1 covers it, and M13 is killed.
- **Modules load before use.**
  - `loadRecent` awaits `loadFolderUndoModules()` and then `loaded.undo.listFolderUndo(ws, canon)` (`ManagerAssistantWorkspaceUndo.svelte:32-48`).
  - The `.ts` module imports only a type from `folderUndo`.
  - U-T3 starts from unloaded modules (`vi.resetModules()`), and M26 is killed (implementer).
- **isUndo never forms a reply group.** `groupUndoByRun` excludes `isUndo` and null runs both from counting and from members (`:29-47`).
  - U-T2 and U-T3 cover it.
  - The implementer reports the two `isUndo` guards as individually redundant (only dropping both is killed). I agree from source: the count guard makes any `isUndo` item single, and `members` filters `isUndo` too.
- **A single-item run has no reply button.** The rule is `< 2` (`:38`). M25 is killed.
- **Index order, not re-sorted by `at`.**
  - There is no sort in the module or the component.
  - A group sits at its newest item, in listing order.
  - G16 (reverse the members) is KILLED by U-T2.
  - The time shows `item.at` as is (E4).
- **Controller step and reply kinds.** `start({kind:'step', id})` and `start({kind:'reply', run})` (`:97`, `:113`) go through `createFolderUndoController.start`, which re-checks `folderUndoBlocked` and runs `getFolderConsent` and then `precheckFolderUndo` (`folderUndoRun.svelte.ts:140-179`). M14/G15 are killed.
- **No fork of journal reads.** Only `listFolderUndo` is used. `folderUndo.ts`, `folderUndoPlan.ts`, `folderUndoRun.svelte.ts` and `folderBackendNode.ts` have no diff.
- **A12, fresh page.**
  - The first effect run starts the module load.
  - Setting `modules` re-runs the effect, because it reads `folderUndoBlocked`, and the token drops the stale first listing.
  - The result is one `listFolderUndo` call, with the rows enabled. U-T3 asserts the call count of 1 and that the buttons are enabled.

### Other checks

- **Parts registered as literals.**
  - `areaParts.ts` gets 12 new names. `registries/manager.ts` REACH gets 8: files, -list, -path, -retry, -row; undo, -row, -run.
  - The safe parts (`-meta`, `-notice`, `-status`, `-time`) stay out of REACH.
  - The Retry button is a sibling of the `manager-alert` `<p>` (`:234-241`).
  - managerParts.test passes.
- **Locales.** All 7 non-English locales carry the 39 added lines, with interpolations `{name}` and `{reason}` and function keys kept; localeParity passes. I spot-read the ko and de diffs.
- **CRLF.** All 21 changed or new app and test files are CRLF with 0 bare LF (byte count).
- **No `any` or `unknown` shortcuts in the new source.** The tests use the repository's established `as unknown as` for mock shapes.
- **Theme tokens only:** textcolor, textcolor2, borderc, darkborderc, darkbutton, darkbg, draculared, `selected/30`.
- **No `platform.ts` static import** in `nodeWorkspaceFiles.ts` or its static chain (`folderBackend.ts`, `folderBackendNode.ts`, `tauriByteTransport.ts`); WS-T10 runs the module under `@vitest-environment node`.
- **No protected files edited:** none of branding, Legal, `styles.css`, CI or `server/**`.
- **Existing switch test.** It only adds `vi.mock` stubs of the two children, and no assertion changed (git diff).
- **Rulings honoured:**
  - MC-15861 (scope cut, 5 MiB; cited only for this ticket);
  - MC-15862 (ask, then replace with the confirmed hash);
  - MC-15863 (no journal write: the module has no journal import);
  - MC-15860 (per-run Undo built; the F4-3 scheduled row is not built and waits for #2609).

## ui-copy review (en strings, in context)

Structural checks:
- keys and interpolations are consistent across all 8 locales;
- plurals are real branches (`nodeFilesUploaded`);
- sentence case and straight quotes are used;
- no string goes through markdown, CBS or HTML; `{name}` goes through `fillTemplate` and `alertConfirm` text;
- no tests pin older text, since all keys are new.

In-context findings:
- `io` and `gone`: see E1.
- The other strings read correctly where they render:
  - `kept` is neutral (Gate 1 E2);
  - `UploadUnknown` gives the remedy, "Check the list", and the list reloads after every batch;
  - `OverLimit` gives "Copy it on the server";
  - `ListFailed` and `Retry` state the remedy once;
  - `nodeUndoUndone` matches `no-live-effect`, which `liveEffects` gives only to reversed entries (`folderUndoPlan.ts:245-262`);
  - `nodeUndoWaiting` shows only while the list is blocked and something is restorable.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

1. **Test the relist on reply start and end.** G14 survived: removing `void folderUndoBlocked(target.ws)` from the reload effect fails no test.
   - Benefit: a regression would leave the history stale after an assistant reply until the detail is reopened.
   - Cost: one U-T3 assertion that `listFolderUndo` is called again after `setRun(null, ...)`.
2. **Carried over from Gate 1, still open and still advisory:**
   - abort an open replace prompt on destroy through `alertConfirm`'s `signal`;
   - strip bidi controls from the `a.download` name (Chromium and Firefox already sanitize format characters in download names, which I did not verify here);
   - stop the batch on 401/403.
3. **Equivalent or defence-in-depth survivors, no action:**
   - G8, the second byte-length check after the read: the engine refuses `too-large` anyway;
   - G9, the component's own `alive` check in `confirmReplace`: the module checks `alive()` before it calls the confirm.

## Previous-round rebuttals

None. This is the first Gate 2 round.

## Evidence

Execution, all in the worktree above with its uncommitted snapshot. Runtime: Windows 11, Node from PATH, vitest 4.1.12 (`node node_modules/vitest/vitest.mjs`, no pnpm).

1. **Targeted tests.** Command: `node node_modules/vitest/vitest.mjs run` on these files:
   - `nodeWorkspaceFiles.test.ts`
   - `nodeWorkspaceUndoList.test.ts`
   - `nodeWorkspaceBrowserFiles.test.ts` (real server child)
   - `ManagerAssistantWorkspaceFiles.svelte.test.ts`
   - `ManagerAssistantWorkspaceUndo.svelte.test.ts`
   - `ManagerAssistantNodeWorkspace.svelte.test.ts`
   - `managerParts.test.ts`
   - `localeParity.test.ts`

   Result: "Test Files 8 passed (8); Tests 104 passed (104)", exit 0. Output: `vitest-targeted.txt`.
2. **Reviewer mutants.** In-memory transform via a scratch vitest config (`enforce:'pre'` string substitution); repository files were never changed. Script: `run-mutants.ps1`; raw results: `mutants.txt`.
   - Killed:
     - G1 hash `not-found` -> io (2 failed);
     - G2 no alive check after the confirm (1);
     - G4 download ignores dir (1);
     - G6 download `read-only` not io (1);
     - G7 kept line warns (1);
     - G10 a group is always replyable (1);
     - G11 waiting without blocked (2);
     - G13 no folders-first (1);
     - G15 the reply button sends a step (2);
     - G16 the group re-ordered (1);
     - G18 `changed` stops the batch (2);
     - M-F re-anchored on the current code (3 failed, 36 passed).
   - Survived: G8 and G9 (equivalent, defence in depth), G17 (equivalent under the lock), G14 (verification gap, non-blocking 1).
   - G0 no-op baseline: 39 passed.
3. **Lossy-name probe.** Created two files named `U+D800 + ".txt"` and `U+D801 + ".txt"` in scratch, then ran `node -e "fs.readdirSync(...)"`. Output: `["���.txt","���.txt"] 2 1`.
4. **Duplicate-key probe.** An in-memory substitution of the test fixture in `ManagerAssistantWorkspaceFiles.svelte.test.ts` ("on: the panel lists the folder") with two identical unaddressable names: "Svelte error: each_key_duplicate. Keyed each block has duplicate key `���.txt` at indexes 1 and 2", 0 rows rendered. Output: `dupkey-probe.txt`.
5. **svelte-check.** Command: `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json`, with `NODE_OPTIONS=--max-old-space-size=8192`. Result: "COMPLETED 13013 FILES 2 ERRORS 9 WARNINGS". Both errors are the existing missing `@panpka/rapidcbs` module in `src/ts/parser/rcbs/engine.ts`, and all warnings are in unrelated harness and fixture files. 0 in changed files. Output: `svelte-check.txt`.
6. **Byte counts:** CRLF and bare-LF counts per file (PowerShell `ReadAllBytes`).

Reasoning only, not executed:
- the engine's behaviour on a Linux host with Latin-1 names (inferred from Node's UTF-8 decoding plus the `listTask` source);
- whether the unhandled Svelte error affects components outside the panel;
- whether browsers sanitize download names.

Files read:
- `nodeWorkspaceFiles.ts`, `nodeWorkspaceUndoList.ts`, both components, all 5 new test files, and the diffs of the modified files;
- `folderBackendNode.ts`, `folderWireParse.ts:100-265`, `folderBackend.ts` (imports and type);
- `workspaceFs.cjs:720-781`, `:855-979`;
- `folderUndo.ts:58-71`, `:781-842`;
- `folderUndoRun.svelte.ts:1-240`, `folderUndoPlan.ts:245-262`, `FolderUndoPanel.svelte` (props), `WorkspaceManager.svelte:425-481`;
- `downloadFile.ts:1-79`, `util.ts:100-118`, `ManagerAssistants.svelte:60-79`, `each.js:480-492`;
- the implementer reports f1 and f4, PLAN-wsui.md, wsui-g1-r2.md (headings) and Agents/mc/wsui2622.md.

Enumerations:
- Changed files: 12 tracked modified plus 9 untracked app/test files (COMPLETE per `git status --short` / `git ls-files -o --exclude-standard`). The 5 untracked Agents docs were excluded as specs.
- `{@html}` in the two new components: 0 matches.
- Keyed `{#each ... (x.name)}` in `src/lib`: 1 match (the F1 site).

## Artifacts (scratch only, outside the repository)

All under `C:\Users\yor42\AppData\Local\Temp\wsui2622-gate2\`:
- `result.md` (this file)
- `vitest-targeted.txt`
- `vitest.mutant.config.mjs`
- `run-mutants.ps1`
- `mutants.txt`
- `dupkey-probe.txt`
- `svelte-check.txt`
- `dupnames\`: two lone-surrogate-named scratch files; delete with `Remove-Item -LiteralPath` on the folder

No repository writes, no git or index operations.
