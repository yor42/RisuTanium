STATUS: SIZING READY, OPEN PRODUCT QUESTIONS

# Gate 1 sizing packet: #2411 (file-operations tier), #2412 (sync-folder guard), #2465 (delete opt-in)

Designer sizing, 2026-12-21. Worktree `claude/filetools` at `ef18e6644`, clean. Source read in the worktree; MC entries read at their headings. Not the plan. Scope: attended Desktop D1 only; Node workspace (#2457, #2454) and scheduled-run authority rows are out (one generic seam named in 1.2 item 5).

## Summary

- **The only reachable real-folder write path today is the workspace-bound folder ("root" target).** No production caller passes assistant grants into a run (`buildTurnScope` callers: `utilityConversation.svelte.ts:1920` passes `folder` only; schedule and sub-runs pass `readOnly: true`, `schedulePrepare.ts:322`, `scheduledRun.ts:434`, `subRun.ts:56`). D1-4 (access manager), D2-1 (grant-keyed runs), BG-1..BG-3 (auto-create) are unbuilt (`CAMPAIGN-MAP.md:17-21,148-150`; no `FolderAccessManager`, no `plans.rs`; grants file `auto` "stored, never honoured", `grants_file.rs:19,57`). VERIFIED.
- **#2411 is small on the root path**: the folder-write class already equals the MC-14241 tier (create, modify and move are one class `folder-write`; delete is `folder-delete`; read never prompts), `toolCapability.ts:60-64,165-168`. The work is: let that class take "this reply" and a saved "always", keep the hash-bound preview and binding, and add fall-backs. The D1 grant path needs a grants-file v2 and should ride D1-4/BG-3 (question Q1).
- **#2465** rides the same gate change for `folder-delete`, plus a device-local opt-in that a restore clears.
- **#2412 has no exposure in production today**: the sync pick has no page caller (grep `sync_folder_|syncFolder` in `src`: 0 files) and the sink has no non-test caller (`sink.rs:10-11`). But nothing in `folder_fs` knows the sync folder (grep: 0 hits outside `sync_folder/`), and the pick only flags overlap (`pick.rs:11-12,138-145`). The guard must land before #410 exposes the pick, and before #2411/#2465 let writes run without a card.
- Recommended: 3 PRs, all Tier 2, serialized on shared files: #2412, then #2411, then #2465. 16 product questions, section 6.

## 0. Rulings and Kinds (MC-14060)

| ID | Kind | Effect here |
|---|---|---|
| MC-14240 | product ruling | assistant-scoped grants apply to every schedule; a schedule row may only narrow. Seam only |
| MC-14241 | product ruling | read/create/modify/move = one "file operations" tier, off by default; delete, transfer and execution each a separate opt-in, off by default |
| MC-14242 | product ruling | unattended out-of-authority: deny, continue, report (seam only) |
| MC-14243 | product ruling | revocation applies on the next call; "this reply" allowances end |
| MC-14286 | product ruling | tags MC-12922 and MC-7191 scope cut (follow-ups #2411, #2465) |
| MC-14080 row 1 | scope cut (on MC-12898) | maintainer answer: "this reply" and "always" wanted for modification and creation |
| MC-14080 row 2 | scope cut (MC-12920 deletes) | deletes not permanently excluded |
| MC-14080 row 4 | scope cut (MC-13055) | the sync-folder read guard is the deferred part, #2412 |
| MC-12540, MC-12541 | product ruling (untagged, keep force) | rights per grant; Once ends at the first approved change, so the tier never covers a Once grant |
| MC-12923 | product ruling | auto-create: saved with Remember, 20 per reply (1..50), runnables always carded, never on Once |
| MC-12920 (non-delete parts) | untagged, keep force | recovery limits (Undo availability, 5 MiB cap, Undo needs a live grant) shown before approval; preferences never consent |
| MC-7192, MC-7194, MC-7195, MC-3415 | untagged, keep force | "this reply" scope and end events; audit log; stale rows listed; revoke-all ends allowances; restore clears tool approvals and stops if it cannot |
| MC-12922, MC-7191 | scope cut | background only, not a spec |
| MC-8040 | untagged | warn rather than restrict: weighed for #2412 extra classes |

## 1. #2411: "this reply" and saved "always" for file modifications

### 1.1 Current mechanism (VERIFIED)
- Gate: `decideToolCall`, `toolAuthorize.ts:418-782`. A folder write is snapshotted before the first await (`:429-430`) and previewed (`previewFolderWrite`, `:533-547`), which yields a card and a hash-bound `FolderBinding`.
- Covers run after the preview, but only for workspace classes: `workspaceId` is set only for `internal:workspace` or a workspace server (`:558`); `grantable` needs `capabilityFlags(cap).always` (`:561`); the run allowance needs `url === 'internal:workspace' || wsmcp` and `elevate` (`:611-613`).
- Folder card: "Once or deny only", `offerAlways: false` (`:672-680`); a binding is recorded only on `decision === 'once'` (`:772-775`). The folder client writes only through that binding (`folderclient.ts:457-498`, `takeFolderAuthority`).
- The invariant comment at `toolAuthorize.ts:670-671`: nothing awaits between the preview's last comparison and the question, and an added await must compare the arguments with the snapshot again.
- Flags: `folder-write` and `folder-delete` are `{prompt, always:false, elevate:false, autoApprove:false, auditRequired:true}` (`toolCapability.ts:63-64`). Instruction paths escalate to `instruction-write`, which is never covered (`:303-311`).
- Saved "always": `consent/workspace-tool-grants.json` v2 `{workspaceId:{url:{tool:{at,cap,exp}}}}` (`toolGrants.ts:7-23`). An entry with an unknown key, or a class whose flags deny `always`, reads as `stale`, is kept and is listed "needs approval again" (`:202-216`). It is looked up on every call (`toolAuthorize.ts:593`). Rows are removed per workspace only on workspace delete (`workspaceModel.svelte.ts:218`); a folder re-bind does not touch them (grep: no other production caller).
- "This reply": `toolAllowance.svelte.ts` holds it in a WeakMap keyed by run state, with an epoch; revoke-all bumps the epoch (`:69-73`, imported by `toolGrants.ts:3`). The key includes the URL for a non-workspace URL (`:29-31`).
- Undo: every folder write is journaled with a pre-image when it is at most 5 MiB (`FOLDER_UNDO_BLOB_MAX`, `FOLDER_UNDO_CAPS = {entries:50, bytes:50 MiB, days:30}`, `folderUndoPlan.ts:13-14`). The card states "Undo available" or "No undo for this file" (`ToolApprovalPrompt.svelte:94`). A step carries its settled Undo entry (`toolLoop.ts:165-166`).
- Restore and `.bin` import clear the tool approvals and the folder consent, which calls `folder_grants_revoke_all` (`deviceConsentClear.ts:37,39`; `folderConsent.ts:549`).

### 1.2 Proposed mechanism (root path; grant path per Q1)
1. `folder-write` gets `always:true, elevate:true` (autoApprove stays false). An older build reading a folder tier row sees flags without `always`, so the row reads `stale`: listed, never honoured. Degrades safely.
2. In `decideToolCall`, for a root target only: after the preview succeeds, look up a tier row and the run allowance keyed `(folder.workspaceId, 'folder-write', 'internal:folder')`. Re-compare `folderArgsJson(args)` with the snapshot after every await. On a cover: `recordFolderApproval(args, folderPlan.binding)` and go (audit awaited first, since `auditRequired`).
3. The tier row is one row per workspace folder (MC-14241: one tier, not per tool), carries the folder's root key, and goes stale on re-bind. Design: add `root` to `ENTRY_KEYS`; an older build reads such an entry as stale.
4. Fall back to the card (no cover) when: the Undo mode is not `keep` (Q3), the leaf is runnable (Q5), the call is `instruction-write`, the per-reply count is spent (Q4), or the target is a Once grant (MC-12541).
5. Schedule seam (MC-14240): `ToolLoopState.authorityCeiling?: (req) => boolean`, consulted before every cover and every widening offer. It can only remove a cover, never add one. Unset in this ticket. Scheduled runs are `readOnly` today, so it is unreachable.
6. Card: "Allow file changes for this reply" and "Always allow file changes in this folder" (Q2, Q7). The Settings list shows the tier row with Revoke (existing `WorkspaceToolGrants.svelte`).

### 1.3 Expected files
`src/ts/process/mcp/{toolCapability.ts, toolAuthorize.ts, toolGrants.ts, toolAllowance.svelte.ts}`, `src/ts/process/mcp/folder/{folderApproval.ts, folderConsent.ts (re-bind makes the row stale or removes it), folderRunnable.ts (new; the BG-1 list, if Q5=A)}`, `src/ts/process/request/toolLoop.ts` (seam, per-reply count), `src/lib/Others/ToolApprovalPrompt.svelte`, `src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte`, `src/lang/*.ts` (8), and tests under `src/ts/process/mcp/tests/` and `folder/tests/`. Grant path (if Q1=B): `src-tauri/src/folder_fs/{grants_file.rs, grants.rs, grants_file_tests.rs}`.

### 1.4 Critical contracts touched (opus-reviewer at Gate 2)
- The permission gate as the single enforcing point (MC-912). Failure scenarios:
  - F1: a cover await without re-comparing the snapshot runs bytes other than the judged ones.
  - F2: a row keyed by workspace only survives a folder re-bind and covers writes in a different folder.
  - F3: a cover on a Once grant breaks MC-12541.
  - F4: a cover that skips `recordFolderApproval`, or records it for another arguments object.
  - F5: instruction-write or a runnable covered.
- Persisted row shape of `workspace-tool-grants.json`. F6: an older build honouring a tier row. It does not, by the stale rule; this must be shown by a fixture written by the real `addToolGrant`.
- Grant path only: grants file v1 is strict, so an unknown key inside `auto` or the row makes the whole file unreadable (`grants_file.rs:12-17`). A tier field needs v2 plus a forward migration (MC-350 as briefed). Older builds then see "newer": honoured for nothing, kept byte for byte.

### 1.5 Tests (all DESIGNED, NOT DEMONSTRATED)

| Id | Class | Pre-fix base `ef18e6644`, expected failure |
|---|---|---|
| T11 folder card offers "this reply" and "always" for create, replace and move | regression reproducer | `request.view.offerRun`/`offerAlways` false (`toolAuthorize.ts:672-680`) |
| T12 covered write runs without a dialog, records the binding and writes the previewed bytes | regression reproducer | dialog asked; no binding without `once` |
| T13 args mutated during the grant lookup are refused | compatibility guard (the path is new; passes vacuously before) | n/a |
| T14 instruction path, runnable, `no-copy`/`off` Undo, Once grant and spent cap all show the card | compatibility guard | passes before (always carded) |
| T15 tier row on folder A does not cover after re-bind to folder B | regression reproducer once rows exist; guard before | — |
| T16 older-build decode: a fixture produced by the new `addToolGrant` reads `stale` under the old flags | compatibility guard (MC-329 fixture) | passes |
| T17 revoke-all mid-run: the next call asks (MC-14243) | compatibility guard | passes for the workspace class today |
| T18 restore clears the tier rows | compatibility guard | passes (whole file cleared) |

Mutants to kill:
- M1 drop the post-await snapshot compare (T13).
- M2 omit `recordFolderApproval` on a cover (T12).
- M3 key the row without the root (T15).
- M4 allow a cover when `cap !== base` (T14).
- M5 allowance key without the URL (a workspace allowance then covers folder writes: a new test, "workspace-write allowance does not cover folder_write").
- M6 skip the Undo-mode fallback (T14).
- M7 let `authorityCeiling` add a cover (seam test).

### 1.6 Locale and device impact
en.ts: about 4-6 new keys (tier "this reply" and "always" labels, the set-time statement, the cap-reached line, the Settings row label). The existing `toolApprovalAllowRunWrites` (`en.ts:4752`) may be reused if the wording fits. 7 locales via the translator, plus `localeParity`. PC rows (Windows 11, synthetic folders under `%TEMP%`, device-runner, CDP):
- "this reply" chip and End
- "always" saved, listed and revoked
- a covered write's Undo from the step list
- revoke-all mid-reply
- restore clears
- a file over 5 MiB shows the card

No Android rows: folder commands answer `folder-unsupported` off desktop (`commands.rs:28-30`).

## 2. #2465: opt-in delete class

### 2.1 Current mechanism (VERIFIED)
- `folder_delete` is a file only, a permanent `unlink_at` after a fresh-hash check (`write.rs:540-571`); the floor applies (`:561`). It is journaled like the other writes: the pre-image (at most 5 MiB) allows Undo (`folderUndo.ts:30-34,1155`).
- Class `folder-delete`: always carded, Once or deny (`toolCapability.ts:64`).
- By contrast, the virtual workspace already offers "Allow file deletes for this reply" and "always" for `delete_file` (`workspace-delete`, `toolCapability.ts:62`; `toolAuthorize.ts:700`; `ToolApprovalPrompt.svelte:42`). MC-7191 was about real folders only.

### 2.2 Proposed mechanism
- A device-local opt-in. Recommended: one switch in Settings, off by default, stored in a new byte-store key under `consent/`. It is never in DBState, `.bin` or `.rtb`, and it joins `DEFAULT_IMPORT_CLEARS` so a restore or import clears it.
- When the switch is on, the delete card offers "this reply" (allowance key `folder-delete`) and "always" (a separate delete tier row, bound to the folder root like the 1.2 row). The opt-in is read on every call, so turning it off applies to the next call (MC-14243), and turning it off ends the live delete allowances.
- A covered delete requires Undo `keep`; otherwise the card shows (Q9). The `authorityCeiling` seam applies.
- The flags stay static. The opt-in is a gate condition, so an older build sees delete rows as stale.

### 2.3 Files
`toolAuthorize.ts`, `toolCapability.ts` (`folder-delete` `always`/`elevate` true, gated by the opt-in), new `src/ts/process/mcp/folder/folderDeleteOptIn.ts`, `src/ts/drive/deviceConsentClear.ts` (+ restore order tests in `src/ts/drive/tests/restoreClearsFolderConsent.test.ts`), a Settings component (Advanced, beside `WorkspaceToolGrants.svelte`), `ToolApprovalPrompt.svelte` (`runClass` `folder-delete`), `toolGrants.ts`, `src/lang/*.ts`.

### 2.4 Contracts and failures (opus)
- Gate: F7, an opt-in cached at run start, so turning it off misses the next call. F8, a write allowance or row covering a delete (class key confusion).
- Restore clear order (MC-3415, MC-12544). F9: the opt-in survives a restore; or a failed clear of the new store does not stop the restore while the others do.
- New persisted key: no migration (a new file; absent means off). An older build ignores it.

### 2.5 Tests and mutants (DESIGNED, NOT DEMONSTRATED)

| Id | Class | Pre-fix base `ef18e6644`, expected failure |
|---|---|---|
| T21 opt-in off: the delete card offers neither "this reply" nor "always" | compatibility guard | passes before and after |
| T22 opt-in on: offered; a covered delete is journaled with its pre-image and Undo restores it | regression reproducer | not offered |
| T23 turning the switch off mid-run: the next delete asks | regression reproducer | n/a before (no cover) |
| T24 a delete over 5 MiB with the opt-in on shows the card | compatibility guard | — |
| T25 restore and import clear the opt-in, in the stated order; a failed clear stops the restore | regression reproducer for the new store | the log lacks the step |

Mutants:
- M8 opt-in check removed (T21).
- M9 opt-in memoized at run open (T23).
- M10 delete covered by the `folder-write` allowance (T22 variant).
- M11 clear step dropped from `DEFAULT_IMPORT_CLEARS` (T25).

### 2.6 Locale and device impact
en.ts about 5 keys (switch label and description, the set-time statement for deletes, the "always" delete label). The run label `toolApprovalAllowRunDeletes` already exists (`en.ts:4753`). 7 locales. PC rows:
- switch off: no buttons
- switch on: a covered delete and its Undo
- switch off mid-reply
- restore clears the switch

## 3. #2412: guard assistant tool access to the sync folder

### 3.1 Current mechanism (VERIFIED unless marked)
- Assistant real-folder access goes only through `folder_fs` (workspace roots and grants share it, `commands.rs:53-62`). MCP stdio servers can read anything (MC-12542, out of scope).
- Binding refuses a drive root, the profile root, app data and floor directories (`roots.rs:436-474`; `floor.rs:18,85-94`).
- Per call, the floor is checked natively (`walk.rs:373,387,402,472,527,637,738`; `write.rs:395,510,561,585`) and mirrored in TS (`folderFloor.ts`; `toolAuthorize.ts:491,535`; `folderclient.ts:280-383`), pinned by `src-tauri/tests/fixtures/folder-floor-cases.json`.
- Floor classes:
  - trees: `.ssh`, `.gnupg`, `.aws`
  - extensions: `.pem .key .p12 .pfx .jks .keystore`
  - name prefixes: `id_rsa`, `id_dsa`, `id_ecdsa`, `id_ed25519`
  - names: `keystore.properties`, `.netrc`, `_netrc`, `.npmrc`, `.pypirc`, `.git-credentials`, `credentials.json`
  - `.env` and `.env.*` except templates
  - `.docker/config.json`, `.git/config`
  - writes: any `.git` segment

  (`floor.rs:16-80`)
- Not covered by the floor: browser profiles, `.kube`, `.azure`, `gcloud`, `.pgpass`, `.kdbx`, `.ppk`. That is: the list above does not name them.
- Link, case and 8.3 handling:
  - Components are opened one at a time without following links; a reparse point is refused (`mod.rs:6-8,189,233`).
  - The final path of each handle must equal root plus the requested names byte for byte, else `not-exact` (`walk.rs:3-9`; `GetFinalPathNameByHandleW` normalized, `real_windows.rs:93-100`). So an 8.3 alias or a case variant of an existing name fails `not-exact`. This is read from the doc comments plus the call site; the per-branch code was not traced (INFERRED).
  - The floor folds case (`fold_key`) and judges the requested names.
- The sync folder:
  - Record `<app_local_data>/.sync-folder.json`, `{kind:"path", canon, label, at}`, no identity (`record.rs:35,56-66`).
  - The pick allows floor dirs (MC-13055; `pick.rs:10`; test `tests_pick.rs:115-117`) and only flags `overlap`/`pageReach` (`pick.rs:134-145`). No reply carries `canon` (`pick.rs:14`), so the page cannot judge sync paths: the guard must be native.
  - The app owns `risutanium-sync.json`, `keys/` (wrapped-key slots), `packs/<shard>/`, `snapshots/`, `tmp/` (`sink.rs:19,185-229`).
  - Whether the slots are passphrase-wrapped is UNVERIFIED (not traced). If they are, reading `keys/` plus `packs/` enables offline guessing.
  - Neither a grant nor a root bind checks the sync record (grep). So: sync folder `D:\Vault` with a workspace root `D:\Vault` or `D:\Vault\x`, or a root above it, lets the assistant read the slots and packs, and with #2411/#2465 change or delete them without a card.

### 3.2 Proposed mechanism
- Native, per call, at the address step of every `folder_*` read, list, walk and write command (after the root check, before the operation):
  - refuse with a new code `sync-folder` when the target path is inside the current sync canon;
  - compare by path with the volume's fold, and by identity chain like `overlaps_ident` (catches mapped or subst spellings);
  - a walk or list from above skips or refuses entering it.
- Bind time: refuse a root or grant inside the sync folder (Q15).
- The record is read per call through `SyncState`, so a later pick applies on the next call. Lock order: sync lock never inside `RootsLock`/`GrantsLock` (the pick already takes `with_both`, then the sync lock, sequentially, `pick.rs:138-144`).
- The TS twin maps the code to refusal text and a step reason. Optional floor-class additions per Q13, mirrored in TS and in the shared fixture.

### 3.3 Files
`src-tauri/src/folder_fs/{mod.rs (Code), commands.rs, walk.rs, write.rs, roots.rs, grants.rs, fake.rs, command_tests.rs, tests.rs, write_tests.rs}`, `src-tauri/src/sync_folder/{record.rs, mod.rs}`, `src/ts/process/mcp/folder/{folderBackend.ts, folderApproval.ts, folderShare.ts}`, `src/ts/process/request/toolLoop.ts` (refusal reason), `src/lang/*.ts`. If Q13=A: `floor.rs`, `folderFloor.ts`, `src-tauri/tests/fixtures/folder-floor-cases.json`.

### 3.4 Contracts and failures (opus: native security enforcement)
- F10: string-prefix compare without fold, or without component boundaries (`D:\Vault2` matched as inside `D:\Vault`).
- F11: checked only at bind, so a sync pick after the bind bypasses the guard.
- F12: a walk prefix above the sync folder returns its files.
- F13: a lock inversion between `SyncState` and the roots/grants locks (deadlock).
- F14: an unreadable sync record. The default must be decided: refuse every folder call, or treat as no sync folder. Recommend no sync folder: the record holds no secret and a corrupt record cannot point at a new folder.
- No persisted-format change.

### 3.5 Tests and mutants (DESIGNED, NOT DEMONSTRATED; Rust over `fake.rs`, plus `tests_pick`-style real-scratch rows)

| Id | Class | Pre-fix base `ef18e6644`, expected failure |
|---|---|---|
| T31 read, list, walk, write, delete and move inside the bound sync folder answer `sync-folder` | regression reproducer | the calls succeed |
| T32 a case variant of the sync path and an identity-only match are refused | regression reproducer | succeed |
| T33 a walk from the parent omits the sync subtree | regression reproducer | the walk returns `keys/...` |
| T34 sibling `Vault2` is allowed | compatibility guard | passes |
| T35 a sync pick after the bind: the next call is refused | regression reproducer | succeeds |
| T36 an unreadable record follows the F14 choice | — | — |
| T37 the TS code maps to the refusal and the step reason | compatibility guard | — |

Mutants:
- M12 no fold (T32).
- M13 no component boundary (T34).
- M14 check at bind only (T35).
- M15 walk filter removed (T33).
- M16 TS and native code tables diverge (a fixture test).

Locale and device: en.ts about 2 keys (the pick refusal word in `folderShare.ts`, the step reason); 7 locales. PC rows on Windows 11 real NTFS: a junction to the sync folder, an 8.3 alias, a case variant, a mapped or subst spelling.

### 3.6 Product-restriction fields (MC-12896/12904)

| Field | Sync guard (Q12-Q15) |
|---|---|
| Scope | assistant folder tools (`folder_*`), desktop, inside the bound sync folder |
| Authority by kind | MC-13055 premise "assistant-tool reads are guarded separately" and MC-14080 row 4 (scope cut naming #2412). Writes, and the extra classes, are unconfirmed proposals |
| Protected asset | wrapped key slots and sealed packs (backup confidentiality and integrity); for Q13, user credential stores |
| Failure prevented | the model reading key slots and packs (offline guessing, UNVERIFIED wrap), or a covered write or delete destroying backups |
| Workflow affected | a user whose workspace folder contains the sync folder can no longer let the assistant open that subtree |
| Least restrictive alternative | (B) of Q12, guarding only the app-owned names; or warn-only (Q14 C). MC-8040 weighed: the user asked for this guard (MC-13055), so it is enforcing the user's rule. Q13's extra classes are a new restriction and are weighed: recommendation is a fixed list, refusing like the floor |

## 4. Delete opt-in: product-restriction fields

| Field | Value |
|---|---|
| Scope | real-folder `folder_delete` covers ("this reply", "always"); the card stays available |
| Authority | MC-14241 and MC-14286 (product rulings: a separate opt-in, off by default) |
| Protected asset | user files outside the app (permanent unlink) |
| Failure prevented | silent loss through a covered delete with no Undo copy |
| Workflow affected | a cleanup task asks per file until the switch is on |
| Least restrictive | switch on, covering every delete including over 5 MiB (Q9 C) |

## 5. Stages and PR order

1. **PR-A #2412**, Tier 2 critical (native security). Independent of #2411's files except `toolLoop.ts`. First: it closes the exposure before covers exist and before #410 exposes the pick.
2. **PR-B #2411 root path**, Tier 2 (gate, opus). After PR-A.
3. **PR-C #2465**, Tier 2 (gate plus restore-clear order, opus). After PR-B: the same `toolAuthorize.ts`, `toolCapability.ts`, `ToolApprovalPrompt.svelte` and `toolGrants.ts`.
4. **Grant-path tier** (and grant-path delete): recommended as a scope cut with a follow-up issue, built with D1-4/BG-3 (grants file v2 and migration, `auto` extended). Tier 2 critical.

None is Tier 1. Locale-only follow-ups would be Tier 0. One session may run the three tickets serially in this worktree, but each PR needs its own branch (one ticket, one PR). Grilling (MC-778) follows this packet; Gate 1 per PR.

## 6. PRODUCT QUESTIONS (recommended option first)

1. **Which real-folder path gets the tier now?** (A) The workspace-bound folder now; assistant grants later with D1-4/BG-3 ("Not in this ticket, build later", follow-up issue). (B) Both now: blocks on unbuilt D1-4, D2-1 and BG-1, and needs a grants-file v2 migration. (C) Never for grants. Settled part: the tier's composition (MC-14241). Blocks PR-B scope.
2. **"This reply": one tier button or separate create and modify?** (A) One "Allow file changes for this reply" covering create, modify and move (MC-14241's tier; MC-7192 "same class"). (B) Separate create and modify buttons. Blocks PR-B UI.
3. **Diff review once covered.** (A) No card. Each change shows in the step list with its Undo and in the audit log; a change whose Undo cannot keep a copy (over 5 MiB, journal unusable) still shows the card (MC-12920 recovery limits before approval). (B) Never a card once covered. (C) A, plus a per-step after-the-fact diff view (new UI). Blocks PR-B and PR-C.
4. **Per-reply cap.** (A) The covered changes of one reply share one count, default 20, adjustable 1..50 (MC-12923 values, MC-13230 adjustable limits); then cards resume. (B) No cap. (C) Separate counts per operation. Blocks PR-B.
5. **Runnables under the tier.** (A) Scripts, programs and shortcuts (the BG-1 list) always show the card for create, modify and move-to (extends MC-12923 Q-A2). (B) Only create, as ruled. Blocks PR-B.
6. **Saved "always" scope.** (A) Per workspace folder, ending on re-bind. (B) Per workspace, surviving re-bind (F2 risk). Blocks PR-B.
7. **Set-time wording for "always".** (A) A one-time confirm after tapping "Always" that states:
   - what it covers (create, change, move in this folder)
   - the per-reply cap
   - Undo limits (50 changes, 5 MiB per file, 30 days)
   - that runnables, instruction files and (unless opted in) deletes still ask
   - that it stays until revoked in Settings, a re-bind or a restore (MC-3415, MC-14243)

   (B) Text on the card only. Copy via ui-copy. Blocks PR-B and PR-C UI.
8. **Delete opt-in placement.** (A) One device-wide Settings switch, off by default. (B) Per workspace folder. (C) Per assistant (grant path; later). For schedules, a schedule row only narrows (MC-14240, settled). Blocks PR-C.
9. **Delete: trash or permanent.** (A) Permanent as today, covered only when Undo keeps a copy; otherwise the card. (B) Recycle Bin: a new native primitive, not on network shares (MC-12543), loses the handle proof. (C) Permanent, covered regardless of Undo. Blocks PR-C.
10. **Delete widening answers.** (A) Both "this reply" and "always" behind the opt-in. (B) "This reply" only. Blocks PR-C.
11. **Delete opt-in lifetime.** (A) Device-local, cleared by restore and import like tool approvals (MC-3415; a failed clear stops the restore). (B) Kept across restore. Blocks PR-C.
12. **Sync guard scope.** (A) Everything inside the bound sync folder, reads and writes, refused natively per call. (B) Only the app-owned sync entries inside it. (C) Reads only. Blocks PR-A.
13. **Extra credential classes in the global floor.** (A) Add a fixed list in PR-A (browser profile trees for Chrome/Edge `User Data` and Firefox `Profiles`, `.kube`, `.azure`, `.config/gcloud`, `.password-store`, `.pgpass`, `*.kdbx`, `*.ppk`). (B) Not in this ticket, build later. (C) Never. MC-8040 weighed. Blocks only that part of PR-A.
14. **Refuse or warn, and override.** (A) Refuse, no override; the user moves the sync folder or binds elsewhere. (B) Refuse, with a per-folder override in Settings. (C) Warn only. Blocks PR-A.
15. **Bind time.** (A) Refuse a workspace folder or grant inside the sync folder (new pick refusal); a folder around it is allowed under the per-call guard. (B) Per-call guard only. Blocks PR-A.
16. **Unreadable sync record (F14).** (A) Treat as no sync folder. (B) Refuse every folder call until fixed. Blocks PR-A.

Dropped as settled:
- schedule authority shape (MC-14240) and exception outcome (MC-14242)
- revocation timing (MC-14243)
- the Once exclusion (MC-12541)
- instruction files always carded (existing gate)
- audit and revoke-all reuse (MC-7194, MC-7195: existing log and Settings list)

## 7. Premises

| Premise | Status |
|---|---|
| Only the root path is reachable in production | VERIFIED (grep of `buildTurnScope` callers) |
| BG-1..BG-3, D1-4 and D2-1 unbuilt; no issues filed for them | VERIFIED source; issue search returned none (search terms adapted after a quoting error) |
| Sync pick has no page caller | VERIFIED (grep, 0 files) |
| 8.3 and case variants fail `not-exact` | INFERRED from doc comments |
| Workspace-to-assistant relation for MC-14240 "assistant-scoped" on the root path | UNVERIFIED |
| Key-slot wrapping | UNVERIFIED |

## 8. Open items
- Lane A: file a follow-up issue for the grant-path tier if Q1=A.
- Confirm that the brief's request for a forward migration applies to the desktop-only grants file (MC-350 names Android).
- An `investigator` check of the `.rtb` key-slot wrap would firm up #2412's asset.
- The repository Write to `Agents/stages/2411/SIZING.md` was denied by the ownership hook (designer role, no grant). This scratch copy is the packet; the parent copies it or grants and re-dispatches.
