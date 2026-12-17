# Hybrid Assistant v2 D1-0: native authority design for folder grants (#2159, revision 4, 2026-12-17)

Design only, under senior-advisor direction (`advisor3.md`, binding) after three consecutive substantive Gate 1 rejects. Section 6 is rewritten; every other section is the accepted round-3 text except the dependent lines under "Finding dispositions". QN6 was answered after this revision (D-29). Base: `origin/main` `b51df35f1` (worktree `.claude/worktrees/d10design2159`, HEAD `b51df35f112a1cb6cea7858e0c7356072ce04690`, `git status --short` 0 lines). Inputs: r3 design, advisor3, Gate 1 r2/r3 verdicts, r2-r4 briefs (A1-A6, QN1-QN5). Labels: **READ** = opened by this designer this round; **INHERITED**; **INFERRED**; **UNVERIFIED**. Unlabelled citations in sections 1-5 and 7-16 are INHERITED from r3 (READ there). `N` = `src-tauri/src/folder_fs`, `T` = `src/ts/process/mcp/folder`. Only read-only git, Grep and Read were run. Section numbers follow r3 (no section 14).

## Summary

- **Two native authorities, kept.** The allow set (workspaces) is unchanged; grants live in a native registry (`N/grants.rs`) with a sibling file `.folder-roots.grants.json` for Remember. A grant root never enters the allow set.
- **One opaque handle per (run, grant)**; Rust resolves handle, revision, right and Once budget before any file-system call. Undo-mode handles open only from the undo UI run module.
- **Identity and network folders (section 6, rewritten):** different only by path text; the same by path text or an identity match; network folders on different `\\server\share` prefixes are refused (`other-share`, QN4); a network path that is this PC is refused (`this-pc`); WSL folders are refused for grants (QN5). No existing root is probed at pick time, so an offline NAS blocks nothing. R3-F1 is closed by construction; RES-1..3 are named.
- **Once (A3):** run-bound; one budgeted mutation; settle keyed on `InFlight(this token)` from a drop guard.
- **Imports (A6):** the `.bin` consent clear runs after the import's last question; the incomplete-items residual is accepted (QN3). Restore points keep device permissions (QN1); a reload ends Session access (QN2).
- **Stages:** D1-1b-pre -> D1-1a -> D1-1b (persistence, identity; network grant candidates still refused) -> D1-1c (network lift, after W2-pre on this PC), serialized on `roots.rs`; Windows evidence at each native Gate 2; D1-5 needs D1-1c.

## Finding dispositions (changes from round 3)

Round 1 and 2 findings were checked RESOLVED by Gate 1 round 3 (`g1-r3-verdict.md:19-35`); their text is kept.

| Item | Disposition (section) |
|---|---|
| **R3-F1** different SMB serial taken as different directories | ADDRESSED by the section 6 rewrite: no pair outcome reads `vol` or `file` as "different"; network roots on different share keys are refused `other-share` whatever their identities say; same-share pairs use path text plus a Yes-only identity match. The bounded patch (ignore `vol`, No from id-complete chains) was not applied: Samba's file id is share-relative and Samba lacks a `FileIdInformation` case (advisor3). The finding's tests map to N24 (aliases refused, idents equal and unequal) and N27d; its W2 row is W2-char; Risk 4 and D-21 replaced. M66, M67 (6) |
| E3-a release handle for failed stores | ADDRESSED: `failed(detail, release)`; page `refused` releases failed stores too. T4; M76 (9) |
| E3-b outcomes outside the seal rule | ADDRESSED: a throwing commit keeps every seal for the page life with the notice; page `unconfirmed` keeps seals until the next reload. T4; M77 (9) |
| E3-c stale chain cache | ADDRESSED by removal: no cache, no pick-time probe of existing roots (6.6) |
| advisor3 direction | ADDRESSED: 6.2-6.6; D1-1b split into D1-1b and D1-1c; W2-pre before D1-1c coding, W2-char in D1-5 (13) |
| Removed | three-valued `member`, known/id-complete chains, chain cache, probe-and-repeat loop, both `gen` counters (their only consumer), old D-21/D-22, Risks 11-12, N17-generation and N24-N26; mutants M20, M21, M52, M53, M54, M62 retired, not reused; r3 invariants 11+13 and 14+15 merged (r3 inv. 17 is inv. 15) |
| QN3, QN4, QN5 | D-26, D-21, D-27 |
| QN4 scope reading | The answer says "assistants and workspaces together", so the share rule also applies between workspace roots (D-21); advisor3 had scoped it to pairs with a grant. Workspace-vs-workspace overlap stays the TS string rule |

## Decisions recorded (MC-ready; IDs from the lane A block; answers dated 2026-12-17)

| Id | Question | Answer | Source |
|---|---|---|---|
| D-01 | Network folders in release 1? | Allowed, one share at a time (D-21); path text decides, identity only adds refusals | maintainer (A1, r3, QN4) |
| D-02 | Page-compromise bound | Native checks bound the model and TS bugs only; shell hardening is a separate ticket | maintainer (A2) |
| D-03 | Once | Discover/Read for the run; the first approved change (from D3, the one approved batch) ends it, failed or not; a refusal before the first mutating primitive does not | maintainer (A3) |
| D-04 | Undo of grant changes | Needs a live grant (any duration), same assistant and folder; inverse runs natively without a right check. Once changes never undoable; Session changes lose Undo at restart or reload | maintainer (A4) |
| D-05 | Adding rights | Narrow in place only; widen = pick again | maintainer (A5) |
| D-06 | `.bin` import replacing the profile | Clears tool, stdio and script approvals and folder links (all grants) after the import's last question, before the commit; a failed clear continues with a named notice; on the page path a store that failed to clear applies again after the restart, as the notice says | maintainer (A6) |
| D-07 | Write rights without Read? | No: each requires Read | default |
| D-08 | Rename | Move only; Move creates missing destination directories | default |
| D-09 | Remember cannot be saved | Refuse, say why, offer This session; also without a volume identity | default |
| D-10 | Undo over a later edit | Workspace parity | default |
| D-11 | Folder recreated or replaced | Stop, ask to pick again; `ident` stored, `file` nullable. A same-path recreate on a volume with a serial but no file id (probably normal on Samba) is not detected; filling the id later needs no format change | default; advisor3 |
| D-12 | Strict overlap | Refused across assistants and nested inside one assistant's folder | default (ruled) |
| D-13 | Default rights | Look, read | default |
| D-14 | Global revoke-all placement | D1-4's plan; native command in D1-1a | default |
| D-15 | Expiry | None | default |
| D-16 | Same assistant re-picks a folder | Replaces when the new duration is equal or longer; shorter is `overlap` | design |
| D-17 | Grant label | Folder name; no rename | design |
| D-18 | Who offers Once | In-chat flows that own a run (D2-1, D2-2); the manager offers Session and Remember | design |
| D-19 | Own restore point | Keeps device permissions; grants of assistants it removes are revoked by the start-up check; a revoke whose save failed may return | maintainer (QN1 a) |
| D-20 | Window reload and Session | Ends it: page boot drops Session and Once grants and claims | maintainer (QN2 a) |
| D-21 | Network folders on several shares (QN4) | One share at a time: all network folders in use at once, assistants' and workspaces' together, inside the same `\\server\share`, written the same way; another share, or the same share by another name or IP, is refused with a message naming the share in use; any number of separate folders inside it, online or offline; not detected: NAS-side links inside it (RES-1); loosening later touches no saved data. A workspace moves to another share only after an unbind; a redirected network profile or app-data folder counts as a share in use | maintainer (QN4 a) |
| D-22 | A network path that is this PC | Refused at both picks: "This folder is on this PC. Pick it by its drive path." Nothing is lost. On the workspace pick a shared-cause amendment (protected-root and overlap aliases, MC-091), recorded in D1-1c's PR | design default (advisor3) |
| D-23 | Pending undo entries of a grant folder after a crash | Resolved at the next approved grant write there with that run's handle; the launch pass leaves them | design |
| D-24 | Once arming point | The call of the first mutating primitive, success or not | design |
| D-25 | Undo after restart | Available while the grant's state is `ok` or `unchecked` | design |
| D-26 | `.bin` "some items will be incomplete" declined after the clear (QN3) | Accepted and documented: cleared stores stay cleared (fail closed); the profile is not replaced; the notice says so | maintainer (QN3 a) |
| D-27 | WSL folders for grants (QN5) | Refused in release 1 (`wsl-folder`): WSL shows this PC's drives under `\mnt\c`, which would get around the user-folder and app-data checks. Workspace pick: QN6 | maintainer (QN5) |
| D-28 | Residuals of the network rule | RES-1..3 (6.9). None closable from a client; the only alternative inside A1 is refusing network folders, declined twice | consequence of D-01, D-21 |
| D-29 | Workspace pick and WSL folders (QN6) | Refused for new workspace bindings too (`wsl-folder`); existing bindings keep working | maintainer (QN6, 2026-12-17) |

## Requirements and scope

### R. Rulings (issue #2159, binding)

(1) Workspace-free file tools reversed narrowly for user-granted folders (MC-7193/7473/9281/11921 superseded for those only); no grant = tool-free and streamed. (2) Native-minted per-run capability; native enforces root and operation; no absolute path as proof. (3) Once + Session + Remember-for-this-assistant. (4) Reject overlap, inside or around a bound workspace too. (5) Assistant list in config-root fields, named `.bin` leave-out, `.bin` import plumbed (A1). (6) Utility temporary access later (`utility-task` reserved). (7) M1 marker undecided; D1 independent. (8) Desktop only (Windows 11). (9) Remember reverses MC-3375 only for granted folders; every mutation still shows the allow-once/deny card (round 1 READ `Agents/Maintainer-Context.md:36806-36810`).

### S. Scope

In: native registry, claims, handles, rights, Once budget, Remember file, identity, overlap and the share rule on both picks, the this-PC rule, protected-root identity, retention rule, invalidation on restore/import/reload/assistant removal, revoke, audit, gate/tool/undo plumbing, access manager, PC rows. Out: advertisement and run ownership (D2-1), request-access tool (D2-2), batches and cross-root (D3), drive discovery (D4), Utility temporary access, Android/web, workspace path migration to handles, shell hardening (L1), re-checking allow-set roots bound before D1-1c (MC-011).

### T. Threat model (A2)

| Actor | Guaranteed after D1 | Not guaranteed |
|---|---|---|
| Model / prompt injection | Sees aliases, labels, relative paths only; unknown alias or right refused in TS and natively; one approval binds one args object, alias and handle (`T/folderApproval.ts:79-96`) | D2 purpose text is untrusted |
| TS gate or plumbing bug | No grant root by root string; cannot exceed rights, budget, revoke, narrowing, run close or page reset; no cross-run handle; no undo run from the tool path (T12c); cannot pick | A bug calling `openUndoRun` from a chat loop gets every operation on that folder (D-04) |
| Hostile page code reaching `invoke` | **None from D1.** The main window holds `shell:allow-spawn` for `node`, `npm`, `docker`, `uvx` with `"args": true` (`src-tauri/capabilities/desktop.json:15-39`) | L1 |
| Stale persisted consent | Revalidated at every run open; unreadable or newer file honours nothing and is kept; failed revoke write retried at exit | Same-user process editing the file while the app is closed |
| Restore / import / id collision | Never in `.rtb`/`.bin`; full restore and replacing import revoke all; boot reconcile revokes absent subjects; A1 mints fresh ids | Failed revoke write then same-id return (named notice); D-26 |
| The user's own server setup | Two network roots on different share keys never coexist; a network spelling of this PC is refused | RES-1..3: a one-owner consistency gap, not a right union (handles resolve one grant each) |
| File-system races | Per-call proofs unchanged (INHERITED FROM SIZING 1.1) | Path-based mutation window after the final-path proof |

## Approach and stages

### 1. Two authorities

Kept: the allow set has no subject, rights or duration (`N/commands.rs:165-171`); `retain` replaces the whole set (`N/roots.rs:288-297`). A grant root there would be reachable with every right by any root-string call.

### 2. Handles, runs, IPC, codes

**State** (`N/grants.rs`, `GrantsLock = Mutex<GrantRegistry>` beside `RootsLock`):

- `grants: BTreeMap<GrantId, Grant>`; `Grant { id, subject: {kind: Assistant|UtilityTask, id}, canon, ident: DirIdent, chain: Option<Vec<DirIdent>> (memory), rights: 6-bit set, duration: Once{run, budget}|Session|Remembered, at, rev: u32 (memory), state }`. Every live grant has an ident with `vol` (6.6); a file row with `ident: null` parses and is never honoured.
- `claims` (grant path only): at most 4, TTL 10 minutes, single use, oldest evicted; each holds canon, class, ident, chain. `runs: HashMap<RunId, Run{subject, handles, opened}>`, at most 32 open (a 33rd answers `run-limit`), at most 32 grants per open. `handles: HashMap<Handle, {run, grant, rev, undo: bool}>`.
- No generation counters (r4): a pick compares in-memory state inside the same `with_both` step that inserts (6.6); `FolderRoots::canons()` (new, D1-1a) supplies the allow-set canons.
- Ids: 32 lower hex, `Uuid::new_v4().simple()` (precedent `N/roots.rs:64-66`); runs, handles, claims stay in memory.
- **Both locks only through `with_both(|roots, grants| ...)`** (order `RootsLock` then `GrantsLock`).

**Grant-path execution order** (replaces `Ctx::allowed` when `handle` is present; `N/commands.rs:24-26,43-51`; `mv`/`delete` call `self.allowed` first, `N/write.rs:426,469`): (1) platform gate; (2) shape: exactly one of `root` or `handle`, `handle` 32 lower hex, else `invalid`; (3) write commands: token, then write record, unchanged; `handle` is in the serialized args, so a token reused with another handle is `invalid` (`N/write.rs:125-138`, `N/write_record.rs:116-126`); (4) under `GrantsLock` only: handle known, else `bad-handle`; `grant.rev == handle.rev`, else `grant-expired`; right (section 3) unless undo-mode, else `no-right`; Once budget, else `once-used`; copy `canon`; drop the lock; (5) `check_root(canon)` outside every lock (READ `N/roots.rs:686-722`), then the operation unchanged. Revocation linearizes at step 4. A settled token's re-send answers its first reply; after the 256-entry eviction a re-send runs step 4 again and fails closed (`N/write_record.rs:18,119-122`).

**Run and create scope.** `folder_run_open` refuses per grant a grant of another subject and a Once grant of another run (`bad-handle` in `refused`) unless `undo: true`. `folder_grant_create(..., run)` refuses an unknown run or one of another subject (`bad-handle`).

**IPC (new; Tauri camelCase; errors are bare code strings, `N/commands.rs:3-5`):**

```
folder_grant_pick() -> {claim, canon, label} | {cancelled: true}
folder_grant_create({claim, subject: {kind, id}, rights: Right[], duration: "once"|"session"|"remembered", run?}) -> {grant: GrantView, kept, handle?}
folder_grant_narrow({grant, rights: Right[]}) -> {grant: GrantView, kept}
folder_grant_revoke({grant}) -> {kept}
folder_grants_revoke_subject({subject}) -> {revoked, kept}
folder_grants_revoke_all() -> {}            // `io` when the write failed; memory, claims and runs are empty anyway
folder_grants_list() -> {grants: GrantView[], store: "loaded"|"missing"|"unreadable"|"not-held"}
folder_run_open({subject, grants: string[], undo?: boolean}) -> {run, handles: [{grant, handle, rights}], refused: [{grant, code}]}
folder_run_close({run}) -> {}
folder_page_reset() -> {}                   // closes every run, deletes Session and Once grants, drops claims
```

`Right = "discover"|"read"|"create"|"modify"|"move"|"delete"`. `GrantView = {id, subject, label, canon, rights, duration, state, at}`; `label` = last component of `canon`; both display-only. `state` = last revalidation result (`ok|root-missing|identity-changed|unverifiable|protected|unchecked`); the list does no I/O. `undo: true` takes exactly one grant id. Existing commands `folder_check_root, folder_list, folder_walk, folder_read_many, folder_hash, folder_move, folder_delete, folder_remove_temp` take `root?`, `handle?`; `folder_write`'s `WriteArgs` gets both as `Option<String>`, `serde(default)`.

**Codes** (Rust `Code`: 20 today, READ `N/mod.rs:96-115`; TS twin `T/folderBackend.ts:10-36` in the same PR; 29 after D1-1a, 32 after D1-1c; none counts toward the run's error cap):

| Code | Meaning | Tool-path mapping (`folderApproval.ts`) |
|---|---|---|
| `bad-handle` | unknown, malformed or closed handle; foreign-subject or other-run Once grant at run open; create with a run of another subject | refused, `no-folder`, `refusedToolContent` |
| `grant-expired` | grant revoked, narrowed, ended (Once) or deleted | refused, `no-folder`, `refusedToolContent` |
| `no-right` | the grant lacks the command's right | refused, `floor`, "This folder access does not allow that; nothing was done." |
| `once-used` | second mutation while the Once budget is in flight | refused, `floor`, same text |
| `identity-changed` | no longer the granted directory | refused, `folder-missing`, `folderMissingToolContent` |
| `claim-gone` / `overlap` / `not-saved` | claim unknown, used, expired or dropped / equal to, inside or around another owner's root, or shorter-duration replace / Remember not written | UI only |
| `run-limit` | 32 runs open | run open only |
| `other-share` (D1-1c) | network folder on another share key than a network root in use (D-21) | UI only; text names the share in use via TS `networkShareOf` |
| `this-pc` / `wsl-folder` (D1-1c) | network path that is this PC (D-22) / WSL folder at the grant pick (D-27; workspace pick per QN6) | UI only |

### 3. Rights per native command and tool

Create, Modify, Move or Delete without Read is `invalid` at create and narrow (D-07). Grant-path rights (root path unchanged): `folder_check_root` any live handle; `folder_list`, `folder_walk` Discover; `folder_read_many`, `folder_hash` Read; `folder_write` with `expectPreHash:"absent"` Create (covers missing parents), with a hash Modify; `folder_move` Move (D-08); `folder_delete` Delete; these four mutations are budgeted under Once. `folder_remove_temp`: any of Create/Modify/Move/Delete, never budgeted (removes only `.rt-<16hex>.tmp`); its only page caller is `resolveHeld` (`T/folderUndo.ts:454`), which on a grant root uses the run's own handle (section 11).

Tools (round 1 READ `folderclient.ts:35-107`, `T/folderGate.ts:17-25,180-262`): `folder_list` Discover; `folder_read` Read; `folder_search` Discover+Read; `folder_write` Create when the probe says not-found, Modify when the file exists (refused `no-right` before the preview card); `folder_edit` Modify; `folder_move` Move; `folder_delete` Delete. The approval card (MC-3375) runs for every change. Workspace deny rules do not apply to grant runs; the path floor does, in TS and natively.

### 4. Durations and the Once budget

| Duration | Where | Created by | Ends |
|---|---|---|---|
| Once | memory, `Once{run, budget}` | `folder_grant_create(..., "once", run)` after `folder_run_open`; returns the handle | first consumed mutation, run close, page reset, exit, any revoke |
| Session | memory | `folder_grant_create(..., "session")` | exit, page reset (D-20), assistant removal, revoke, revoke-all |
| Remember | file + memory | `folder_grant_create(..., "remembered")`, opt-in, `kind:"assistant"` only | revoke, revoke-subject, revoke-all, boot reconcile of an absent assistant |

**Once budget rule (D-03):** (1) `budget` is `Free` or `InFlight(token)`. (2) At step 4 of `folder_write`, `folder_move` or `folder_delete` through a non-undo handle of a Once grant, `Free` becomes `InFlight(token)`; `InFlight` answers `once-used` with no I/O, whatever TS called before. (3) The body runs over `ArmingFs`, a forwarding wrapper of the `FolderWriteFs` seam (`N/mod.rs:254-279`) that sets a flag when a mutating primitive is **called**: `mkdir_at`, `create_temp`, `rename_replace`, `rename_noreplace`, `link_at`, `unlink_at` (D-24); `write.rs` bodies are unchanged. (4) **Settle**, under `GrantsLock`, only if the grant still exists, is still Once and its budget is `InFlight(this token)`: `Ok` -> delete; `Err` with the flag -> delete; `Err` without -> `Free`. Otherwise nothing: a same-subject replace during the write (D-16) keeps the new grant; a revoke, run close or revoke-all never sees the grant re-inserted. The settle runs from a drop guard armed at step 4 (pattern `UnwindGuard`, `N/write_record.rs:59-74`); an unwinding body settles as "flag set". (5) Concretely (`N/write.rs:350-485`, re-checked by Gate 1 r3): a replace arms at `create_temp` in `stage()` and hashes after staging, so a precheck `in-use` releases while a `changed` hash or commit `in-use` consumes; a create arms at `mkdir_at` or `create_temp`; a move arms at `mkdir_at` (before `fresh_hash`) or the rename, so its `changed` releases only when no folder had to be created; a delete arms at `unlink_at` after `fresh_hash`, so its `changed` releases. (6) After deletion every handle of the grant answers `grant-expired`, reads included. (7) `folder_remove_temp` and undo-mode handles never touch the budget. D1 has no batch producer (INHERITED FROM SIZING 2.1); no `folder_cap_freeze` in D1.

### 5. Persisted store

TS page-store files rejected (page-writable); roots file v2 rejected (an unreadable v2 would switch off workspace roots); **native sibling `.folder-roots.grants.json` adopted**, covered by the page deny globs `**/.folder-roots*` (`desktop.json:64-69`). Native import/export refuse app data; no backup reads the roots files (survey Q2).

Schema v1 (UTF-8 JSON, native writer only, `deny_unknown_fields` at every level):

```
{"v":1,"grants":[{"id":"<32 hex>","subject":{"kind":"assistant","id":"<1..128 bytes>"},
  "canon":"<canonical root>","ident":{"vol":"<16 hex>","file":"<32 hex>"|null}|null,
  "rights":["discover","read",...],"at":<unix ms>}]}
```

- `vol`: Windows volume serial from `GetVolumeInformationByHandleW` (zero-extended); Unix `st_dev`. `file`: Windows 128-bit id from `GetFileInformationByHandleEx(FileIdInfo)` when it answers, else `null`; Unix `st_ino`. No persisted `rev`, `exp`, `label` or class (class and share key are recomputed from `canon`). v1 writers never write `ident: null`.
- Unreadable = `v != 1`, unknown field, right or kind, duplicate id, `subject.kind` not `assistant`, any parse error: honour nothing, keep the bytes, rewrite only by `folder_grants_revoke_all` (as `forget_all`, `N/roots.rs:306`). Unreadable or NotHeld: Session and Once work; Remember answers `not-saved`; `store` reports it for one notice.
- Durable write and Windows hold through `N/held_file.rs`, extracted from `roots.rs` (`N/roots.rs:113-191`) in D1-1b-pre; temp names `.folder-roots-grants-<16 hex>.tmp`; hold taken in the pre-webview plugin setup, released in the exit hook. A NotHeld file makes `revoke_all` answer `io`, which stops a full `.rtb` restore and yields the named notice on a `.bin` import.
- **Pending-write retry:** a revoke or narrow whose write fails sets `dirty`; every later grants write rewrites the whole file; the exit hook makes one last attempt (also before a relaunch, `lib.rs:1094-1122`).

### 6. Identity, overlap, protected roots, network roots (rewritten in r4)

#### 6.1 Principle

**A folder is proven different from another only by path text inside one namespace; it is proven the same by path text or by an identity match; two network folders on different shares are refused.** No pair rule turns an identity mismatch, a missing identity or a failed probe into "different". Revalidating a grant's own root at run open is not a pair rule: a mismatch there refuses (`identity-changed`), the fail-closed direction.

Why: on a network root the serial and file id are what the server sends. Samba's serial hashes the share and called host name (INHERITED g1-r3 READ `smb2_trans2.c:2147-2152,5081-5089`), its file id is relative to the share's base device (INHERITED advisor3 READ `vfs_default.c:3393-3409`), and it has no `FileIdInformation` case (INHERITED advisor3 READ `smb2_trans2.c:3497-3502,3707-3708`).

#### 6.2 Terms

- **Class** (Windows; a pure function over the canon text in `N/ident.rs` plus a seam `FolderFs::drive_type(letter)` with a settable fake): `\\?\X:\...` whose drive type is fixed, removable, CD-ROM or RAM disk = **Local**; `\\?\UNC\...`, or a remote-type letter = **Network**; anything else (unknown or no-root type, `\\?\Volume{...}` and other verbatim forms) = `unusable` at both picks. Canonicalization is std `canonicalize` (READ `N/real_windows.rs:40-41,113-115`). Unix desktop builds have no Network class (ruling 8; they keep the path rule and the Yes-only identity match).
- **Share key** of a Network canon: its first `Path::components()` element, INFERRED from std's `Prefix::VerbatimUNC(server, share)` to be the whole `\\?\UNC\server\share` prefix (`\\?\Z:` for a remote letter), compared with the existing fold (READ `N/walk.rs:55-71`: lower-cased component compare). The server is compared as written: `\\nas\s` and `\\192.168.0.5\s` differ. Pinned by N28b and W2-pre row 3. TS `networkShareOf(canon)` turns a canon TS already holds into the display text `\\server\share` or `Z:`.
- **`DirIdent {vol, file: Option}`**; `same_dir(a, b)` = equal `vol` and both `file` present and equal. No `PartialEq` is derived.
- **`chain(C)`**: idents of candidate C and each ancestor up to the volume or share root (at most 64), read for the candidate only, outside every lock; an unreadable element ends the chain (fewer Yes answers, nothing else).
- **Identity match of C and existing root E**: E's stored ident (grants only; allow-set roots have none) is `same_dir` with an element of `chain(C)`, or, when E's chain is in memory (grant created or revalidated in this process), C's ident is `same_dir` with an element of `chain(E)`. Consulted only for Yes.

#### 6.3 This-PC rule (both picks, Network candidate, before any pair test)

1. Host is a loopback name or address (`localhost`, IPv4 loopback, the IPv6 loopback literal form) or one of this computer's names (NetBIOS, DNS host, fully qualified, from `GetComputerNameExW`), case-folded -> `this-pc`.
2. Host is a WSL name (`wsl.localhost`, `wsl$`) -> `wsl-folder` at the grant pick (D-27); the workspace pick follows QN6.
3. The candidate's volume serial equals the serial of any Local drive letter (read outside locks at the pick; an unreadable letter is skipped) -> `this-pc`. A Network candidate whose serial cannot be read -> `unverifiable`.

This keeps Network roots off this PC's own disks (except RES-2), which makes the Local-Network row of 6.4 sound. Exact name classes and FFI are D1-1c's mechanism; W2-pre row 2 checks the serial backstop.

#### 6.4 Relation of candidate C to existing root E

E ranges over every allow-set root and every grant root (any subject, any duration), online or offline; no I/O on E. (1) Path test both directions (`starts_with_components` with the fold; `N/roots.rs:643-653,679-681`): hit -> **Yes**. (2) Both Network and share keys differ -> **refused `other-share`**. (3) Identity match -> **Yes**. (4) Otherwise **No**. The pick answers `overlap` if any E is Yes, else `other-share` if any E is refused.

| Pair | Yes (`overlap`) | No | Refused |
|---|---|---|---|
| Local, Local | path test or identity match | otherwise (today) | never |
| Local, Network (either order) | identity match | otherwise; 6.3 keeps Network roots off this PC | never |
| Network, Network, same share key | path test or identity match | otherwise, whatever the NAS reports, online or offline | never |
| Network, Network, different share key | (path cannot hit) | never | always `other-share` |

R3-F1 by construction: `\\nas\home\proj` vs `\\nas\homes\<user>\proj`, and `\\nas\s` vs `\\<ip>\s`, are different share keys and are refused whatever `vol` and `file` say.

#### 6.5 Overlap and share rule (ruling 4, D-12, D-16, D-21)

A grant create is refused against any allow-set root or other grant root in relation Yes (`overlap`) or refused (`other-share`). Same subject, string-equal root: replace when the new duration is >= the old (rights replaced, `rev+1`, old handles die), else `overlap`. A workspace pick may not be in relation Yes with any grant root, and step 2 applies to it against every allow-set and grant root (D-21). Workspace-vs-workspace overlap stays the TS rule (READ `T/folderConsent.ts:286-338`, `conflictingWorkspace` over folded canons).

#### 6.6 Protocol (no existing root is probed at pick time)

1. Outside every lock: dialog, `check_pick` as today (READ `N/roots.rs:724-733`; `Ctx::pick` runs it before the lock, READ `N/commands.rs:140-147`), class, this-PC rule, protected-root bonus (6.7), `ident(C)`, `chain(C)`. The grant pick stores a claim; a grant candidate without a readable `vol` is `unusable` (Local) or `unverifiable` (Network); the workspace pick goes on without the identity bonus when C's ident is unreadable.
2. One `with_both` step: the relation of C against every root in memory; for `folder_grant_create` **re-check and consume the claim** (`claim-gone` if revoke-all or page reset dropped it), then insert (Remember writes the file first; that local write is the only I/O under both locks); for `folder_pick`, add the root.

An offline share costs nothing at any pick: it is never read (R2-F3 stays closed). Run open revalidation is unchanged: snapshot `rev`, probe the grant's own root outside locks, re-lock, `grant-expired` if `rev` moved; a successful revalidation stores the grant's memory chain.

#### 6.7 Protected roots

At every pick and at grant run open, for each env directory D (`home`, `app_data`, `app_local_data`), with A = D's deepest existing ancestor and `rest` the missing tail:

- **Local candidate:** `check_root`'s string tests as today (READ `N/roots.rs:707-717`, via `canonical_with_rest`, `:655-677`), plus an identity bonus: `home`, `rest` empty: `same_dir(ident(C), ident(home))` -> `profile-root`; app-data, `rest` empty: `chain(C)` holds `ident(D)` or `chain(D)` holds `ident(C)` -> `app-data`; `rest` non-empty: D is inside C iff `chain(A)` holds `ident(C)` -> `app-data`. An unreadable ident skips the bonus.
- **Network candidate:** 6.3 refuses every spelling of this PC. If `home` or an app-data dir is itself Network (redirected profile), it counts as an existing root for 6.4: path Yes -> `profile-root`/`app-data`; another share key -> `other-share`.
- Env resolver failure stays `unusable`; an unopenable A is `unusable`.

The per-call `check_root` stays string-only. A UNC share root is already `drive-root` (READ `folder_r4_windows_spellings_of_a_drive_root_and_a_share`, `N/command_tests.rs:588-602`).

#### 6.8 Outcome table

| Case | Grant pick/create | Workspace `folder_pick` | Run open |
|---|---|---|---|
| Canon class unusable | `unusable` | `unusable` (D1-1c) | n/a |
| Network candidate before D1-1c | `unusable` | today plus the Yes-only identity bonus | n/a |
| Network candidate is this PC / WSL | `this-pc` / `wsl-folder` | `this-pc` / QN6 | n/a |
| Network candidate, serial unreadable | `unverifiable` | `unverifiable` | n/a |
| Local candidate, ident unreadable | `unusable` | string checks only | n/a |
| Pairs | 6.4 | 6.4 vs grants; step 2 vs all roots | n/a |
| Existing root offline | not read; path text and share key decide | same | n/a |
| Grant root offline | n/a | n/a | `root-missing` |
| Stored `vol` or `file` differs, or stored `file` now absent | n/a | n/a | `identity-changed` |
| Stored `file` null, `vol` equal | n/a | n/a | honoured (D-11) |
| Identity unreadable now | n/a | n/a | `unverifiable` |
| Mapped or `subst` letter | by canon and drive type (W2-pre row 1 changes only cost 3) | same | same |

#### 6.9 Costs and named residuals

Costs beyond D-21, D-22, D-11: (1) none for offline shares or for separate folders inside the share in use; (2) a server cloned from this PC's disk image reports this PC's serial and is refused `this-pc` (fail closed); (3) if W2-pre row 1 shows a mapped letter keeps its letter in the canon, `Z:\x` and `\\nas\share\y` are different share keys and refused together; D-21's text then says so.

Residuals (D-28): **RES-1** server-side links or nested exports making two paths inside one share the same folder, detected only when the server sends stable file ids (same class as the accepted "mount point below one root"); **RES-2** this PC's disk re-exported by something other than the Windows file server under a name not on the list; **RES-3** server or folders reconfigured after the pick (handles resolve one grant each, so no right is unioned). Allow-set roots bound before D1-1c (for example a workspace on `\\localhost\c$\...`) are not re-checked (MC-011); D1-5 uses a clean synthetic profile.

### 7. Retention and the boot retain reconcile

The allow set keeps one owner (workspace bindings) and one merge point, `narrowSet` (`T/folderConsent.ts:235-242`). Grant code never calls `retain`, `forget` or `forget_all` and allow-set code never calls a grant command, except the restore and import clears. **Boot retain reconcile:** inside `loadState()` (`T/folderConsent.ts:105-126`), after a `loaded` decode and before the memoized promise resolves, `retain(canonsOf(bindings))`; never in `unwritable` mode. The workspace pick goes through a new `pickWorkspaceFolder()` that awaits `loadState()` before `backend.pick()` (only page caller `src/lib/Utility/WorkspaceManager.svelte:490`).

### 8. Claims and the two pick paths

`folder_grant_pick` opens the native dialog, runs `check_pick`, the class and this-PC rule and the identity bonus, computes the chain and stores a claim; nothing is persisted. `folder_grant_create` consumes it in its final locked step. Claims drop on use, TTL, overflow, revoke-all, page reset and exit. `folder_pick` keeps its reply and add-then-bind flow and gains, before the add, the class and this-PC rule, the relation against grants, the share rule against every root and the identity protected-root bonus. `WorkspaceManager.svelte` shows "already granted to an assistant" for `overlap` and the network text for `unverifiable` (D1-2 locales), and texts for `other-share` (naming the share in use), `this-pc` and `wsl-folder` (D1-1c locales).

### 9. Invalidation: restore, import, reload, assistant removal

| Path | Commit | Ends with | Consent after D1 |
|---|---|---|---|
| Full `.rtb` restore, page / boot | own install | relaunch / `location.reload()` (`rtbBootRestore.ts:177`) | all four cleared after its last question, stop on failure (`rtbRestoreInstall.ts:306-370`) |
| `.bin` import, page | `commitStore2Import` (`backuplocal.ts:3806`) | `reloadAfterRestore` | cleared after the last page question |
| `.bin` import, boot | `commitBootImport` (`backuplocal.ts:3767`) | none: opens the installed profile in place | cleared before the commit; seal rule below |
| Own restore point | `commitStore2Import` (`storeRestore.ts:460`) | `reloadAfterRestore` | kept (D-19); boot subject reconcile revokes absent assistants |
| Settings-only `.rtb` | merges `SETTINGS_FIELDS` only | none | none; no assistants once A1 lists them in `EXCLUDED_BY_NAME` (R-A1-1) |

Session and Once grants never survive a landed path (relaunch, reload, or native revoke-all). No in-app profile switch exists.

**`.bin` clear placement.** New `src/ts/drive/deviceConsentClear.ts`: `clearDeviceConsentForImport()` runs the four clears in the `.rtb` order (tool approvals, stdio, folder links incl. `folder_grants_revoke_all`, scripts) with a new option `{ onFailure: 'keep-sealed' }` on the existing clears (`toolGrants.ts:427`, `stdioApproval.ts:314`, `folderConsent.ts:454`, `scriptApprovals.ts:325`; default `release`, so `.rtb` is unchanged; seal semantics `toolGrants.ts:421-452`). It returns per store `cleared(release) | failed(detail, release)` (E3-a: today's `ok:false` has no release, `toolGrants.ts:419`) and never stops the import (MC-223). Page path: after `store2Import.guard.check()` and the second `openedFileChanged()` (`backuplocal.ts:3796-3803`), immediately before `commitStore2Import`; a declined unsaved-edits question or a changed file clears nothing. Boot path: immediately before `commitBootImport` (after the lock, `:3760-3767`). A declined `confirmIncomplete` or a refusal inside the commit leaves the cleared stores empty; nothing was replaced (D-26).

**Seals after the outcome.** Page: `landed` keeps every seal until the relaunch; `unconfirmed` (`backuplocal.ts:3816-3823`) keeps every seal until the next reload; `refused` releases every seal through each store's `release`, failed stores included (they still hold the old profile's consent, which the unchanged profile matches); a throwing commit (`storeImport.ts:1131,1137,1144,1153`, caught at `backuplocal.ts:3835`) keeps every seal for the page life, with the notice (E3-b). Boot: `finished`/`installed` releases the seals of cleared stores and keeps failed ones sealed for the page life with the notice; `cancelled` releases every seal; `reclassify`, `blocked`, `exit` and a throw keep every seal. One notice names each store not cleared; on the page path it says the old entries apply again after the restart this import does now (D-06). The clear sits in `backuplocal.ts` only, never inside `commitStore2Import`, which restore points share (T18).

**`.rtb` restore clear:** `clearFolderConsentForRestore` (`T/folderConsent.ts:454-482`) calls `folder_grants_revoke_all` before `forgetAll`; a failure returns `ok:false` and both `.rtb` paths stop. **Page reset (D-20):** on desktop store2 page boot, before any grant use, D1-2 calls `folder_page_reset`. **Boot subject reconcile:** after a normal load on a writable store2 page, `reconcileFolderGrantsAtBoot(liveIds, complete)` revokes grants of absent subjects; skipped on a degraded load or an unreadable assistant entry (ASSIST-SIZING `:55`). **Assistant removal:** A1's delete cascade calls `folder_grants_revoke_subject` and drops the subject's journal entries; A1 also carries (R-A1-1) assistant keys in `EXCLUDED_BY_NAME` with a guard test and (R-A1-2) a fresh id on every non-replacing add.

### 10. Revoke and revoke-all

`folder_grant_revoke`: deleted from memory and file; handles `grant-expired` at their next step 4. `folder_grant_narrow`: subset only (D-05), `rev+1`. `folder_grants_revoke_subject`: all grants of the subject. `folder_grants_revoke_all`: memory empty, claims and runs dropped, file replaced by empty v1 even when unreadable; `io` if the write failed. A failed write (`kept:false`) leaves the grant on disk while memory dropped it; `dirty` retries. D1-4 shows: "Access removed for now, but it could not be saved and may come back after the app restarts."

### 11. Undo (A4)

- Journal entries of grant writes carry an owner tag `{kind: "grant", sub}` with the existing `rootKey` (`folderRootKey(canon)`). **Available** = a live grant with subject `sub` whose `folderRootKey(canon)` equals the entry's `rootKey`, any duration, state `ok` or `unchecked` (D-25); the undo run open revalidates, and a refusal shows Undo unavailable.
- **Who opens undo runs:** only `src/lib/Utility/folderUndoRun.svelte.ts` (`:81-142`; the only production caller of `precheckFolderUndo` and `executeFolderUndo`): `start()` opens `folderGrants.openUndoRun(sub, grantId)` before `precheckFolderUndo`, `choose()` a fresh one for `executeFolderUndo`, each closed in its `finally`. Both take the address (`{handle}` or `{root}`) as an argument; `folderUndo.ts` never imports `openUndoRun`; the ticket carries the grant id, never a handle.
- **`resolveHeld` has two callers** (`T/folderUndo.ts:388-460`, `:480`, `:1102`). (1) `journaledWriteHeld`, first on every model write: on a grant root the run's own handle replaces the `listFolderBindings()` check and addresses `checkRoot`, `seeHash` (Read by D-07) and `removeTemp`; `grant-expired`, `bad-handle`, `no-right`, `identity-changed` abort like `not-consented` today, leaving entries pending; no undo run is opened. (2) The launch pass is unchanged: it iterates `listFolderBindings()` only, so grant-root entries stay inert until the next journaled grant write there (D-23) or resolve under a later workspace binding.
- Undo-mode handles skip the right check and the Once budget (T12c). Consequences (D-04): Once changes have Undo unavailable at once; Session changes lose Undo after restart or reload; a revoked folder loses Undo until granted again.

### 12. Audit without contents

Grant-path entries add `sub` (clipped id), `gr`, `rt`, `dur`; `ws` null; new `dec` values `grant`, `narrow`. Never logged: canon, label, share, contents; native logs codes only. `AUDIT_ENTRY_KEYS` test updated in D1-3.

### 13. Stages

`opus` = `opus-reviewer`; WE = Windows evidence.

| Stage | Content | Files (+ new) | Depends | Review |
|---|---|---|---|---|
| **D1-1b-pre** | extract `held_file.rs` from `roots.rs`, no behaviour change | `N/held_file.rs`+, `N/roots.rs` | Gate 1 | opus, contract "roots file hold and replace order"; roots suites and mutants re-run; WE |
| **D1-1a** native memory authority | sections 2-4 in memory (Session, Once), claims, string overlap on both picks, `FolderRoots::canons()`, 9 codes, TS twin; grant candidates not `\\?\X:\` are `unusable`; `remembered` answers `not-saved` | `N/grants.rs`+, `N/grant_tests.rs`+, `N/arming.rs`+, `N/commands.rs`, `N/write.rs`, `N/mod.rs`, `N/fake.rs`, `N/roots.rs`, `src-tauri/src/lib.rs`, `T/folderBackend.ts` + test | D1-1b-pre | critical (security): opus; WE |
| **D1-1b** persistence + identity | section 5, `dir_ident` + FFI, `drive_type` seam and class (Network grant candidates stay `unusable`), chains, `same_dir`, Yes-only identity match on both picks, protected-root bonus, revalidation | `N/grants.rs`, `N/ident.rs`+, `N/real_windows.rs`, `N/real_unix.rs`, `N/fake.rs`, `N/roots.rs`, `N/grant_tests.rs`, `N/command_tests.rs`, `lib.rs` | D1-1a | critical (persisted lifecycle, security): opus; WE |
| **W2-pre** | this PC only, rows 1-5 (Required tests) | scratch outside the repo | D1-1b merged | diagnostic; result in D1-1c's plan packet |
| **D1-1c** network lift | share key, 6.4 step 2 on both picks against every root, 6.3, Network grant candidates allowed, 3 codes + TS twin + `networkShareOf`, workspace texts and pick amendments (D-21, D-22, QN6) | `N/ident.rs`, `N/grants.rs`, `N/roots.rs`, `N/commands.rs`, `N/mod.rs`, `N/real_windows.rs`, `N/fake.rs`, `N/grant_tests.rs`, `N/command_tests.rs`, `T/folderBackend.ts` + test, `T/folderShare.ts`+ and test+, `WorkspaceManager.svelte`, `src/lang/*`, `localeParity` | D1-1b, W2-pre; QN6 for one row | critical (security): opus; WE; translator |
| **WE** (each native Gate 2) | Windows 11 worktree: `New-Item -ItemType Directory -Force dist` (as CI, `rust-check.yml:72-74`), then `cargo test --lib --locked folder_fs` in `src-tauri`; output in the packet; Win tests and their mutants run here | none | | Rust CI is Linux only |
| **D1-2** TS store and invalidation | `folderGrants.ts` (seal-aware), `page_reset`, sections 7 and 9, A1 cascade hook, `overlap`/`unverifiable` texts, D-26 notice | `T/folderGrants.ts`+ and test+, `T/folderConsent.ts` + test, `src/ts/drive/deviceConsentClear.ts`+ and test+, `backuplocal.ts`, `toolGrants.ts`, `stdioApproval.ts`, `scriptApprovals.ts` (+ tests), `WorkspaceManager.svelte`, A1 cascade file, `src/lang/*`, `localeParity` | D1-1a (Remember: D1-1b), A1 | critical (consent lifecycle, restore/import order): opus; translator |
| **D1-3** gate, tools, undo, audit | `ToolLoopGrants {run, entries:[{alias, grant, handle, rights, rootKey, sub}]}`; alias in tools; TS right check first; binding gains alias + handle; code mapping; sections 11-12 | `toolLoop.ts`, `folderclient.ts`, `T/folderGate.ts`, `T/folderApproval.ts`, `T/folderUndo.ts`, `T/folderUndoPlan.ts`, `T/folderUndoUi.ts`, `folderUndoRun.svelte.ts`, `toolAuthorize.ts`, `toolAudit.ts`, tests; `src/lang/*` if needed | D1-2 | opus for gate/binding/undo |
| **D1-4** access manager | per-assistant manager (pick, rights, durations, narrow, re-pick to widen, revoke, revoke all), section 10 strings, indicator | `src/lib/Hybrid/FolderAccessManager.svelte`+, A2 settings component, indicator+, `src/lang/*`, `localeParity` | D1-2, D1-1b; lang after D1-3 | Tier 1-2; ui-copy, translator, frontend-design |
| **D1-5** PC rows | P1-P17, W2-char, run rows with D2-1's model rows | `Agents/Findings-<date>-d1-pc-rows.md`+ | D1-4, D1-1c, D2-1 | device-runner; docs PR |

Order: D1-1b-pre -> D1-1a -> D1-1b -> D1-1c (serialized on `roots.rs`), parallel with A1; W2-pre after D1-1b, before D1-1c coding; D1-2 after D1-1a and A1; D1-3 after D1-2; D1-4 after D1-2 and D1-1b (lang after D1-3); D2-1 after D1-3; D1-5 after D1-4, D1-1c, D2-1. Nothing user-reachable creates a grant before D1-4. Network folders ship in D1 (A1): D1 is not complete until D1-1c lands. Shared files (as r3): native files in stage order, then D3-1, D4-2, D4-1; D1-3's TS files before D2-1; `backuplocal.ts` and the A1 cascade file A1 first; `WorkspaceManager.svelte`, `src/lang/*`, `localeParity` one PR at a time.

### 15. Upstream compatibility (MC-175, MC-223, MC-774, MC-350)

Grants, claims and handles are never in the database, `.rtb` or `.bin`; the ruled `.bin` leave-out is the assistant list only. Upstream -> fork `.bin` import has no assistants and always completes: the consent clear never stops it (D-06, MC-223). MC-350: Android untouched (every folder command answers `folder-unsupported` off desktop); no store2 format change.

### 16. Simpler path: what is cut

Cut: workspace path to handles and workspace pick to claims (H1-H4 stay); `folder_cap_freeze` and item matching (no producer before D3-0); `run`+`cap`, `folder_claim_drop`, relabel, `exp`, persisted `rev`, `label`; a native seal; a clear inside the store2 commit (D-26). Cut in r4: see Finding dispositions "Removed"; also no "these are different folders, continue" confirmation (a page-settable overlap flag, advisor3).

## Expected files

Per stage in section 13. Size (INFERRED): D1-1a 800-1100 Rust lines plus tests; D1-1b 500-700; D1-1c 300-450 plus one TS helper and 8 locales.

## Invariants and compatibility

1. A grant root is never in the allow set; a root-string command on it answers `not-consented`.
2. The grant path never accepts an absolute path; authority is a handle resolved in Rust.
3. Order: shape, (token, record), handle, revision, right, Once budget, root check, I/O.
4. A right is added only by a grant created from a claim; narrowing is subset only.
5. Session and Once never reach a file; Remember only for `kind:"assistant"` with a volume identity.
6. Every Once grant has a native budget of one consumed mutation; its settle acts only on `InFlight(this token)` of the same Once grant.
7. Unreadable, newer or not-held grants file: honoured for nothing, kept byte for byte, rewritten only by revoke-all.
8. Revoke, narrow, revoke-subject, revoke-all, page reset, run close and Once consumption make every older handle fail its next step 4.
9. Overlap and the share rule are enforced natively on both picks; a server-reported identity can only add a refusal, never remove one; `same_dir` needs two present file ids.
10. No identity probe, `check_root` or other I/O below a root runs under `RootsLock` or `GrantsLock`; no existing root is probed at pick time.
11. `folder_retain` has one owner (`narrowSet`); both locks are taken only through `with_both`.
12. Full `.rtb` restore stops if the grant revoke fails; `.bin` import continues with a named notice; the `.bin` clear runs after every question outside the commit; restore points clear nothing.
13. Audit entries carry no canon, label, share or content. Android/web: every folder command answers `folder-unsupported`.
14. Undo-mode handles are opened only from the undo UI run module; the model write path never opens one.
15. Compatibility guards: every existing `N/*_tests.rs`, `N/tests.rs` and `T/tests/*` suite passes unchanged on the root path; the `.rtb` restore suites pass unchanged.
16. From D1-1c on, no pick admits a network root whose share key differs from a network root in memory; a network spelling of this PC is refused at both picks.

## Acceptance scenarios

S1 two disjoint grants with different rights: each handle allows exactly its rights natively; TS refuses the rest before any native call. S2 closed-run handle, token reused with another handle, alias A binding sent as B, Once grant of another run, create with another subject's run: refused. S3 invented alias, forged or malformed handle: TS refusal / `bad-handle`. S4 revoke, narrow, revoke-all mid-run: next command `grant-expired`; an in-flight command completes and its re-send returns the first reply; revoke-all or page reset between pick and create: `claim-gone`. S5 Once per section 4 (one change, then `grant-expired`; concurrent `once-used`; arming outcomes; in-flight replace keeps the new grant). S6 Session gone after restart and page reload; Remember back after revalidation. S7 remembered folder renamed -> `root-missing`; recreated or another volume at the same letter -> `identity-changed`. S8 grant inside, around or equal to a workspace; workspace over a grant; grant over another assistant's grant; same-assistant nesting; shorter re-pick: `overlap`. S9 overlap via 8.3 name, case, junction and an identity alias. S10 protected roots refused at both picks, loopback-UNC spellings as `this-pc`; a missing app-data folder refuses nothing else. S11 network grant works online; offline at run open `root-missing`; while offline, local picks and separate folders on the same share proceed without reading it; a folder inside it is refused by path. S12 full `.rtb` restore revokes all grants first; a failed revoke stops it. S13 `.bin` import (page and boot) clears all four stores after its last question and before the commit; a declined question or changed file clears nothing; a failed clear continues with a named notice; seals follow the outcome rule. S14 assistant deletion revokes its grants; boot reconcile revokes absent subjects, skipped on a degraded load or an unreadable entry; own restore point keeps permissions. S15 unreadable/newer grants file: notice, nothing honoured, bytes unchanged; revoke-all replaces it. S16 workspace path (tools, undo, restore, H1-H4) unchanged except the D1-1b/D1-1c pick amendments. S17 grant audit entries carry `sub/gr/rt/dur`, no canon, label or share. S18 Undo per section 11 (live grant, `ok` or `unchecked`; none after revoke or for Once; pending entries resolved with the run's handle, no undo run opened). S19 Android: every new command answers `folder-unsupported`. S20 allow-set and grant removals never touch each other; the first pick after boot is kept. **S21** network folders on two share keys (two share names, or one share by name and by IP): the second is refused `other-share` naming the share in use, whatever the identities report, at both picks and between workspace roots; separate folders on one share are allowed without file ids. **S22** a network path that is this PC (loopback, own name, local-volume serial) is refused `this-pc` at both picks; a WSL folder is `wsl-folder` at the grant pick (workspace pick per QN6); a Network candidate with an unreadable serial is `unverifiable`.

## Required tests

Classes: **G** = new-rule guard (the rule does not exist pre-fix; evidence is the named mutant kill; pre-fix "none"); **C** = compatibility guard (passes before and after); **RR** = regression reproducer, DESIGNED, NOT DEMONSTRATED, pre-fix base `b51df35f1`; **D** = diagnostic. Fixtures (MC-329): grants files from the module's writer (newer bytes as a newer writer would write them); `.bin` from the export writer; `file: None` only where the seam maps a failed `FileIdInfo`; network canons as the exact `\\?\UNC\...` text `canonicalize` produces. **Win** = needs Windows path syntax: skips with a reason elsewhere (precedent READ `N/command_tests.rs:588-592`) and runs, with its mutants, in WE. "fake" = `N/fake.rs` with settable maps. Stage D1-1a unless named.

| Id | Scen. | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| N1 `rights_matrix_refuses_every_command_without_its_right` | S1 | G | none | fake, command x single-right grants |
| N2 `handle_of_closed_run_is_bad_handle`, `foreign_subject_grant_refused_at_open`; N3 `token_reused_with_another_handle_is_invalid`; N4 `forged_and_malformed_handles_are_bad_handle`, `root_and_handle_together_invalid` | S2, S3 | G | none | fake (+ record) |
| N5 `narrowing_kills_older_handles`; N6 `revoked_grant_refuses_live_handle`, `revoke_all_drops_runs_and_claims`; N7 `settled_write_retry_after_revoke_returns_first_reply_without_io` | S4 | G | none | fake, I/O counter |
| N8a `once_allows_one_mutation_then_grant_expired`; N8b `once_precheck_in_use_keeps_budget`; N8c `once_commit_failure_consumes`; N8d `once_concurrent_second_mutation_is_once_used`; N8e `once_remove_temp_is_not_budgeted`; N8f `once_mutation_without_any_ts_step_is_still_budgeted`, `closing_run_deletes_its_once_grants` | S5 | G | none | fake: busy flag, `fail_next`, held body |
| N8g `replace_during_inflight_once_keeps_new_grant`, `revoke_during_inflight_once_is_not_reinserted`; N8h `panicking_once_body_consumes`; N8i `once_replace_changed_after_staging_consumes`, `once_move_changed_without_new_dirs_releases`, `once_failed_first_primitive_consumes` | S5 | G | none | fake: held body, panicking primitive, hash flip |
| N9 `session_grant_never_reaches_file`, `remembered_grant_survives_reload`, `page_reset_drops_session_once_and_claims`; D1-1b | S6 | G | none | temp dir + module writer |
| N10a `missing_root_grant_mints_no_handle`, `identity_changed_grant_refused_at_open`; N10b `volume_serial_mismatch_is_identity_changed`, `null_ident_grant_is_not_honoured`, `remember_without_volume_identity_refused`; D1-1b | S7 | G | none | fake ids; `cfg(windows)` recreate |
| N11 `grant_inside_bound_workspace_refused`, `workspace_pick_over_grant_refused`, `grant_overlapping_other_subject_refused`, `nested_same_subject_refused`, `same_subject_same_root_replaces`, `shorter_duration_replace_refused` | S8 | G | none | fake |
| N12a `overlap_case_folded`, `overlap_by_identity_alias` (D1-1b); N12b `overlap_real_8dot3_and_junction` (Win) | S9 | G | none | fake; temp dir |
| N12c existing `folder_r4_windows_spellings_of_a_drive_root_and_a_share` | S10 | C, Win | n/a | existing |
| RR4 `pick_refuses_loopback_unc_spelling_of_profile_root` (existing `check_pick`; home = temp dir on C:, chosen = its `\\localhost\c$\...` spelling; asserts only `is_err()`, so it compiles on the base; a G sibling asserts `this-pc`); D1-1c | S10, S22 | **RR**, DESIGNED, NOT DEMONSTRATED | `b51df35f1`: `check_pick` answers `Ok` (canon `\\?\UNC\localhost\c$\...`, home compared by string, READ `N/roots.rs:707-711`); `is_err()` fails | real FS, Win; skip with reason if the admin share is off |
| N13 `grant_root_not_consented_on_root_string_path`; N14 `claim_single_use`, `expired_claim_is_claim_gone`, `claim_overflow_evicts_oldest`, `run_open_over_limit_is_run_limit` | inv. 1, S3 | G | none | fake, fake clock |
| N15 `unreadable_grants_file_honours_nothing`, `..._kept_byte_for_byte`, `revoke_all_replaces_unreadable_file`, `not_held_refuses_remember`, `failed_revoke_write_retried_at_exit`; D1-1b | S15 | G | none | newer-writer bytes |
| N16 `write_rights_require_read`, `remember_only_for_assistant`, `narrow_is_subset_only` | D-05, D-07 | G | none | fake |
| N17 `no_probe_under_locks` (ident, drive-type and serial reads assert no lock held), `pick_never_probes_existing_roots` (reads recorded by path; none names an existing root, both picks); D1-1b, serial part D1-1c | inv. 10, S11 | G | none | fake, recording probes |
| N18 `grants_and_roots_temp_rules_disjoint` (D1-1b); N20 `every_new_command_is_folder_unsupported_off_desktop`; N21 `undo_handle_skips_right_check_and_budget`, `undo_run_takes_one_grant` | sec. 5, S19, S18 | G | none | name generators; `platform_gate(false)`; fake |
| N19 existing `N/*` suites; roots suites and mutants after `held_file.rs` | S16 | C | n/a | existing |
| N22 `revoke_all_between_pick_and_create_is_claim_gone`, `page_reset_between_pick_and_create_is_claim_gone`; N23 `run_open_refuses_once_grant_of_another_run`, `grant_create_refuses_run_of_another_subject` | S4, S2 | G | none | fake |
| N24 `network_pair_on_other_share_is_refused` (R3-F1: `\\?\UNC\nas\home\proj` vs `\\?\UNC\nas\homes\u\proj`; `\\?\UNC\nas\s\a` vs `\\?\UNC\192.168.0.5\s\b`; idents equal AND unequal; grant or workspace pick vs grant or allow-set root: all `other-share`); D1-1c | S21 | G, Win | none | fake ident map |
| N24b `same_share_disjoint_paths_allowed_without_file_ids` (same `vol`, `file: None`), `same_share_nested_is_overlap`, `share_key_case_folded`; D1-1c | S21 | G, Win | none | fake ident map |
| N25 `offline_network_root_blocks_nothing` (Network grant and allow-set root with failing probes: a Local and a separate same-share candidate allowed; one inside the offline grant `overlap`; zero ident reads on existing roots); D1-1c | S11 | G, Win | none | fake, failing + recording probes |
| N26 `network_candidate_on_this_pc_refused_by_host` (loopback variants, own names, case), `..._by_serial`, `wsl_candidate_refused_at_grant_pick`, `network_candidate_serial_unreadable_is_unverifiable`; D1-1c | S22 | G, Win | none | fake names, serials, idents |
| N26b `local_alias_of_home_by_identity_is_profile_root`, `missing_app_data_uses_deepest_existing_ancestor`; D1-1b | S10 | G | none | fake env, ident map |
| N27 `identity_match_is_yes_and_mismatch_is_never_no`: (a) Local pair disjoint by path, idents differ: allowed; (b) chain(C) holds E's stored ident: `overlap`; (c) same-share pair nested by path, `vol` and `file` differ: `overlap`; (d) Local vs Network, different `vol`: allowed; `same_dir_needs_both_file_ids` (unit) | S9, S21 | G ((a), (b), unit D1-1b; (c), (d) Win, D1-1c) | none | fake ident map |
| N28a `classify_canon` (fixed letter Local; remote letter Network; unknown type `unusable`; UNC Network), D1-1b; N28b `share_key_is_whole_unc_prefix` (remote letter key `\\?\Z:`), D1-1c | 6.2 | G, Win | none | fake `drive_type`; std `Path` |
| T1 `folder_codes_match_the_native_set` (D1-1a, D1-1c) | twin | G | none | duplicated list |
| T2 `restore_clear_revokes_grants_before_forget_all`, `failed_grant_revoke_fails_the_clear`; D1-2 | S12 | G | none | backend call log |
| T3 `.rtb` restore suites (both paths) | S12 | C | n/a | existing |
| RR2 `first_load_retains_only_bound_canons`; D1-2 | S20 | **RR**, DESIGNED, NOT DEMONSTRATED | `b51df35f1`: one binding and a native set of two canons make no `retain` call (`T/folderConsent.ts:105-126`); "one `retain([bound])`" fails | byte-store fake of `folderConsent.test.ts` |
| RR2b `pick_then_first_bind_keeps_the_picked_root`; D1-2 | S20 | G | none | same + order log |
| RR3 `bin_import_clears_device_consent_before_commit` (page path via `store2ShellStub`, spies on the four `clear*ForRestore`); D1-2 | S13 | **RR**, DESIGNED, NOT DEMONSTRATED | `b51df35f1`: stubbed `commitStore2Import` runs with zero spy calls; "all four after `guard.check()`, before commit" fails | real `.bin` from the export writer |
| T4 `bin_import_continues_when_a_clear_fails_and_names_it`, `page_refused_commit_releases_seals`, `page_refused_releases_failed_store_seal` (E3-a), `page_landed_keeps_seals_until_reload`, `page_unconfirmed_keeps_seals_until_reload`, `page_commit_throw_keeps_seals` (E3-b), `boot_bin_import_clears_before_commitBootImport`; D1-2 | S13 | G | none | same rig |
| T16 `declined_bin_import_keeps_consent_stores`; D1-2 | S13 | G (passes pre-fix; evidence M59) | none | same rig |
| T17 `boot_bin_import_landed_releases_cleared_seals`, `boot_landed_failed_clear_stays_sealed`, `boot_cancelled_releases_all_seals`, `boot_reclassify_keeps_seals`; D1-2 | S13 | G | none | boot rig, stubbed outcome |
| T18 `restore_point_keeps_device_consent` | S14 | C | n/a | restore-point rig |
| T19 `incomplete_decline_after_clear_leaves_stores_cleared` (D-26); D1-2 | S13 | G | none | commit stub asking `confirmIncomplete`, answered no |
| T5 `boot_reconcile_revokes_absent_subjects`, `..._skips_degraded_load`, `..._skips_list_with_unreadable_entry`; T6 `assistant_delete_cascade_revokes_subject`; D1-2 | S14 | G | none | fake list; A1 rig |
| T7 `grant_revoke_never_narrows_allow_set`, `unbind_never_calls_grant_commands`; D1-2 | S20 | G | none | call log |
| T8a `gate_refuses_tool_outside_alias_rights_without_native_call`, T8b `create_only_semantics_refuse_existing_file_before_card`, T8c `new_grant_codes_map_to_refusals_not_errors`; T9 `unknown_alias_refused`, `binding_for_alias_a_cannot_run_as_alias_b`; D1-3 | S1-S3 | G | none | gate rig; `folderWriteScenarios` rig |
| T10 `default_clear_option_is_release` | inv. 15 | C | n/a | four clear suites |
| T11 `grant_audit_entries_carry_no_path_or_label`, `audit_entry_keys_whitelist`; D1-3 | S17 | G / C in place | none | toolAudit rig |
| T12a `grant_undo_available_with_live_grant_of_any_duration`, T12b `..._unavailable_after_revoke_and_for_once`, T12c `tool_loop_never_opens_undo_runs`, T12d `grant_write_resolves_pending_entry_with_run_handle`, T12f `undo_available_for_unchecked_grant`, T12g `undo_ui_opens_and_closes_undo_run_per_step`; D1-3 | S18 | G | none | `folderUndoChain` rig, pending entry from `journaledWrite` + crash stub; `folderUndoRun` rig |
| T12e `launch_pass_leaves_grant_root_entries_pending`; T13 workspace suites; T14 A1 settings-only exclusion (R-A1-1) | D-23, S16 | C | n/a | existing / A1 |
| T15 `localeParity`, manager component tests (jsdom only if sanitized markup) | D1-1c, D1-4 | C / G | none | |
| T20 `network_share_of_canon` (`\\?\UNC\Nas\Share\x` -> `\\Nas\Share`; remote letter -> `Z:`; Local -> null); D1-1c | S21 | G | none | canon text |
| W1 WE output | native gates | D | n/a | Windows 11 |
| W2-pre (this PC, before D1-1c coding; "B" = consequence if it differs): (1) canon and drive type of a mapped letter (to a loopback share) and a `subst` letter; B: 6.9 cost 3; (2) own name, FQDN, LAN IP loopback report the local serial? B: add that name class, RES-2 wider; (3) first component of a UNC canon is the whole prefix? B: two-component extraction; (4) one volume at a letter and a folder gives one DOS canon (INFERRED)? B: local residual; (5) WSL canon host stays `wsl.localhost` (if installed)? B: add what it shows | 6.2, 6.3 | D | n/a | scratch outside the repo; `subst`/`net use` undone after |
| W2-char (maintainer's NAS, at the latest D1-5; decides no outcome): serial per share and server name; `FileIdInfo`; 64-bit index across a remount; one directory through two share names | D-11, RES-1 | D | n/a | maintainer's share, synthetic folders |

## Mutants to kill

Scratch-only (load hook or in-memory substitution), never a repository file swap. Each breaks one new rule; Win tests' mutants run in WE. Retired in r4, not reused: M20, M21, M52, M53, M54, M62. Format: mutant -> test that must fail.

- M1 `read_many` without Read -> N1. M2 handle accepted after run close -> N2. M3 `handle` outside the fingerprint -> N3. M4 rev comparison removed -> N5. M5 revoke leaves handles resolvable -> N6.
- M6 Once budget never checked -> N8a, N8f. M7 armed failure releases -> N8c. M8 unarmed refusal consumes -> N8b. M9 `InFlight` not refused -> N8d. M10 `remove_temp` arms or consumes -> N8e. M11 consumed Once grant still reads -> N8a.
- M12 grant create adds to the allow set -> N13. M13 overlap skips the allow set -> N11 inside-workspace. M14 `folder_pick` skips grants -> N11 workspace-over-grant. M15 same-subject nesting allowed -> N11 nested. M16 shorter duration replaces -> N11 shorter. M17 overlap with `fold:false` -> N12a case.
- M18 identity match removed -> N12a alias, N27b. M19 protected-root identity bonus removed -> N26b home alias. M22 an ident read under `with_both` -> N17 no-probe-under-locks.
- M23 serial not compared at revalidation -> N10b serial. M24 null ident honoured -> N10b null. M25 identity mismatch ignored at run open -> N10a.
- M26 claim reusable / expiry ignored -> N14. M27 run overflow evicts -> N14 run-limit. M28 Session serialized -> N9 session. M29 page reset keeps Session -> N9 reset.
- M30 unreadable file rewritten, partly honoured, or skipped by revoke-all -> N15 (three). M31 exit retry removed -> N15 retry. M32 Modify without Read; superset narrow -> N16. M33 undo handle checks rights -> N21.
- M34 restore clear skips grant revoke -> T2. M35 boot retain reconcile removed -> RR2. M36 reconcile after the pick -> RR2b. M37 `.bin` clear skipped -> RR3. M38 `.bin` clear failure stops import -> T4 continues. M39 failed clear unsealed before reload (page landed) -> T4 landed. M40 `onFailure` default flipped -> T10. M41 list with unreadable entry treated complete -> T5 unreadable. M42 grant revoke calls `retain` -> T7.
- M43 TS right check removed -> T8a (zero native calls). M44 `grant-expired` mapped to `error` -> T8c. M45 unknown alias -> first handle; alias compare skipped -> T9. M46 audit writes canon -> T11. M47 undo available without a live grant -> T12b. M48 TS code list missing a code -> T1. M49 `resolveHeld` on the tool path opens an undo run -> T12c. M50 grant-path `resolveHeld` addresses by root string or keeps the bindings check -> T12d.
- M51 `same_dir` treats two `None` files as equal (derived `PartialEq`) -> N27 unit, N24b disjoint. M55 settle deletes without the `InFlight(this token)` check -> N8g. M56 settle outside a drop guard -> N8h. M57 revoke-all or page reset keeps claims, or the claim is consumed outside the final locked step -> N22. M58 run open accepts a Once grant of another run -> N23.
- M59 `.bin` clear before `guard.check()` -> T16. M60 landed boot import keeps every seal -> T17 landed. M61 the clear inside `commitStore2Import` -> T18. M63 missing env dir answers `unusable` -> N26b missing_app_data. M64 undo availability requires `ok` -> T12f. M65 replace arms only at the commit rename -> N8i replace.
- **r4:** M66 a different share key answers No (step 2 removed) -> N24 (both ident variants). M67 an identity mismatch answers No (differing `vol` or `file` taken as disjoint before the path test) -> N27c, N24 unequal variant. M68 serial test removed -> N26 by_serial. M69 host-name list removed -> N26 by_host, RR4. M70 an existing root's ident is read at pick and used -> N17 pick_never_probes, N25. M71 WSL names removed -> N26 wsl. M72 share key compared without the fold -> N24b case. M73 remote letter classified Local -> N28a. M74 unreadable Network serial allowed -> N26 unreadable. M75 `networkShareOf` returns the whole canon -> T20. M76 page `refused` skips a failed store's release -> T4 refused-failed. M77 a throwing commit releases seals -> T4 throw.

## PC rows (D1-5; Windows 11, synthetic profile and folders)

P1 two grants with different rights via the manager. P2 the four S8 overlap cases: refusal texts. P3 the same folder by 8.3 name and junction: `overlap`; by `\\localhost\c$` and `\\127.0.0.1\c$`: `this-pc`. P4 junction inside a grant pointing outside: listed as link, read refused. P5 drive root, profile root and its `\\localhost\c$` spelling: refused. P6 restart and page reload: Session gone, Remember back. P7 rename, then delete and recreate a remembered folder while closed. P8 full `.rtb` restore: grants gone. P9 revoke, narrow, revoke all. P10 grants file replaced by `{"v":99}` while closed. P11 devtools `invoke` with forged, closed and foreign handles and a root string naming a grant root (native refusal diagnostic, not a hostile-page bound). P12 pick then cancel the grant dialog: `folder_check_root` by root string is `not-consented`. P13 network share (NAS or another PC; else not run): grant, read, disconnect: run open `root-missing`; while offline local picks and a separate same-share folder succeed at once; a folder on a second share and the same share by IP: `other-share` naming the share in use; W2-char recorded. P14 `.bin` import with grants, tool, script and stdio approvals present: decline the unsaved-edits question (all kept), then import (all four cleared), notice when one fails. P15 USB stick swapped at the same letter (if present). P16 restore an own restore point: permissions kept; a grant of an assistant missing from it revoked at start-up. P17 WSL folder at the grant pick: `wsl-folder` (if WSL is installed). Model-driven rows (V06, Once via Attach, grant undo, pending-entry resolution) run with D2-1.

## Failure-mode matrix

Beyond sections 4, 6, 9 and 10, all fail closed: grants file missing (empty Loaded; Windows creates empty v1 at hold time); unreadable / newer / extra field (nothing honoured, bytes kept, Remember `not-saved`, one notice); crash between the two renames (saved grants lost, empty file recreated, as roots); native reject with a non-code (TS reads `io`, `T/folderBackend.ts:109-117`); Once body panics (consumed by the drop guard); crash during a grant write (pending entry inert until the next grant write there); one local letter's serial unreadable at pick (letter skipped; names and other letters still apply).

## Risks and trade-offs

1. New lock order: `with_both`, N17, N22; no pick-time probe of existing roots (inv. 10, M70).
2. `held_file.rs` extraction touches the roots durability contract: isolated first PR, existing guards and mutants re-run.
3. New identity, drive-type, name and serial FFI with no Windows CI: W1 at each native gate, W2-pre before D1-1c.
4. **Network rule (replaces r3 Risk 4):** no allow or refuse outcome depends on what a NAS reports; identity only adds refusals. W2-pre can change only cost text, the name list and the share-key extraction; W2-char decides nothing.
5. Hostile page code stays unbounded (D-02): L1.
6. Undo-mode handles are right-free by ruling; confined to one UI module (T12c, T12g).
7. Once: a late `in-use`, replace `changed` or failed first primitive ends the grant (D-24).
8. D1-3 is unreachable until D2-1: tests drive it directly.
9. A failed revoke write may return after restart (named string, exit retry).
10. Workspace pick changes in D1-1b (identity bonus) and D1-1c (this-PC, share rule, unusable classes; QN6): MC-091 amendment plus QN4, recorded in the PRs; P3, P5, P13, N19.
11. **D-21 cost** (D-21); loosening later needs no format change.
12. **D1-4 to D1-1c window on main:** network grant picks `unusable`, loopback workspace spellings not yet refused; nothing released (MC-011).
13. **D-26 residual:** an incomplete-items decline after the clear costs every device permission (rare).
14. Win tests do not run on Linux CI: their evidence and mutant kills come from WE only.

## Premises

REOPENED, READ this round: `N/walk.rs:53-71`; `N/real_windows.rs:1-60,105-123`; `N/roots.rs:625-733`; `N/commands.rs:120-160`; `N/mod.rs:96-115`; `N/command_tests.rs:588-602`; `T/folderConsent.ts:280-338`; Grep `UnsupportedFs|Unverifiable` in `N` non-test.

| Premise | Status |
|---|---|
| Path test component-wise with lower-case fold; `Ctx::pick` checks outside the lock and adds under it; UNC share root is `drive-root`; 20 codes; workspace-vs-workspace overlap is a TS folded-canon test; network canon `\\?\UNC\server\share\...` from std `canonicalize` | REOPENED (READ); host kept as typed INHERITED (advisor RUN, `advisor.md:38-43`) |
| First `Path::components()` element of a verbatim UNC canon is the whole prefix | INFERRED (std `Prefix::VerbatimUNC`); N28b, W2-pre row 3 |
| Samba serial per share and called host; share-relative file id; no `FileIdInformation` case | INHERITED (g1-r3, advisor3 READ of Samba master; vendor builds may differ) |
| Windows SMB client forwards or synthesizes `FileIdInfo`; loopback by own name/FQDN/IP reports the local serial; mapped and `subst` canons; one DOS canon per multi-mounted volume; WSL canon host | UNVERIFIED (W2-char decides nothing; W2-pre rows 1-5) |
| `resolveHeld` callers, `.bin` question order, seal semantics, arming points and every other cited fact in sections 1-5 and 7-16 | INHERITED (r3 READ; Gate 1 r2/r3; round 1; survey) |
| Unreadable assistant entries kept; per-call proofs, TOCTOU residue, one path per write | INHERITED FROM SIZING (ASSIST-SIZING 1.3-1.4, FOLDERS-SIZING 1.1, 2.1) |
| Boot `.bin` import's consent stores are the byte store `getAppStore()` returns then | UNVERIFIED (O-B) |

## Open items

### Product questions

None open. QN6 (workspace picker and WSL folders) was answered by the maintainer on 2026-12-17: **refuse WSL folders for workspaces too** (already bound workspaces keep working). Recorded as D-29; D1-1c carries it.

### Other open items

- **L1 (leftover, not D1):** shell-capability and ACL hardening ticket (D-02), own sizing.
- **O-B:** D1-2's plan verifies that the boot `.bin` import's consent clears reach the byte store the boot target installs into; if not, the boot path clears through the target's store.
- **O-J:** D1-3 verifies journal decode leniency before adding the owner tag (`T/folderUndoPlan.ts` decoder not read).
- **O-A1:** A1's plan carries R-A1-1, R-A1-2 and its delete cascade hook for `folder_grants_revoke_subject`.
- **O-M:** the session writes MC entries for D-01..D-29 in its own `Agents/mc/<ticket>.md`.
- **O-W2:** W2-pre as section 13 (synthetic folders under `%TEMP%`; WSL row only if already installed); W2-char needs the maintainer's NAS online by D1-5.
- **Review scope (advisor3):** Gate 1 round 4 is incremental (section 6, Finding dispositions, the D1-1b/D1-1c split); the round count continues. If round 4 rejects section 6 again on identity, advisor3's fallback applies (approve with D1-1c carved out as its own Tier 2 plan), not a fifth section 6.

Artifacts: this file only. No repository or git index writes.

## Gate 1 closure and carry-over checklist (session record, 2026-12-17)

Gate 1 ran four rounds: r1 [REJECT] (F1-F3), r2 [REJECT] (R2-F1..F4), r3 [REJECT] (R3-F1; third consecutive, so senior-advisor `advisor3` directed a rewrite of section 6), r4 [EDITORIAL] (no substantive finding). Reviewer `opus-reviewer` each round; senior-advisor challenged the plan after r1. Reports are in the session scratch folder `risu-b715/d10` under the user TEMP directory and are not committed. Maintainer answers are the decision rows above (D-01..D-29); Agents/mc/2159.md holds the MC entries.

Gate 1 r4 EDITORIAL items are not rewritten into the text above. They are binding items for the plan packets of the named stages (gates.md: carried as numbered items):

1. **E4-a (D1-1c plan):** the this-PC serial backstop in 6.3 step 3 must compare against every mounted local volume's serial, enumerated by volume (volume GUID paths), not by drive letter, and W2-pre row 2 adds a folder-mounted volume where one exists. Otherwise narrow invariant 16 and D-22 to "a network spelling of a lettered local volume" and name the gap in RES-2. A skipped (unreadable) letter is the fail-open direction: skipping applies only to drives without media, and the failure-mode matrix row says so.
2. **E4-b (D1-1c plan):** 6.7's Network-home rule is "path equal to home -> `profile-root`; inside or around app-data -> `app-data` as today's string rule; share key differs -> `other-share`". Path-inside-home must NOT refuse (redirected profiles stay usable on both picks).
3. **E4-c (D1-1c tests):** N17 and N25 read "no read of an existing root's path except as an ancestor inside `chain(C)`", or record reads by caller (chain walk versus root probe); M70 stays killed.
4. **E4-d (D1-1c tests):** RR4 drives the pick path `Ctx::pick` with the fake dialog result, or the this-PC rule lives inside `check_pick`. M69's only killer is N26 `by_host` with a fixture serial that matches no Local letter; RR4 is not a killer.
5. **E4-e (D1-1c plan):** Risk 4 reads "no allow outcome depends on what a NAS reports". 6.9 adds the cost that an unstable `FileIdInfo` across reconnects ends Remember grants on that NAS at each restart (`identity-changed`); W2-char's remount row shows whether Remember is usable on the maintainer's NAS.
6. **E4-f (D1-1a plan):** state that non-Windows desktop grants are outside ruling 8's acceptance and that two Unix mount points of one export answer No (residual), or gate grant commands to Windows as Android is gated.
7. **D-29 (D1-1c):** the workspace pick refuses WSL folders (`wsl-folder`); existing workspace bindings keep working.
