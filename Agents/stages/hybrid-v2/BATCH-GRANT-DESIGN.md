# Hybrid Assistant v2: plan-scoped batch approval and opt-in scoped Create (batchgrant design r4, 2026-12-18)

Design only, docs only (Tier 2, critical contract: security boundary). Refs #2150. Revision r3 after Gate 1 round 2 (`g1-opus-r2.md` [REJECT] R1, R2, E-a..E-i), applying the orchestrator's dispositions and the maintainer's answers of 2026-12-18 (`answers.md`, quoted in 10); every finding is answered in 15. r4 applies Gate 1 round 3 (`g1-opus-r3.md` [EDITORIAL] E1-E10; Gate 1 passed) and re-checks the base against `origin/main` `db3bc4996`: no diff under `N` or `T` since `e4a538afa`. Base: `origin/main` `e4a538afa` (D1-1a merged, PR #2209), read with `git show origin/main:<path>`. `N` = `src-tauri/src/folder_fs`, `T` = `src/ts/process/mcp/folder`, `N@main` = `N` at `e4a538afa`. Test classes in 7; no RR. D1-DESIGN sections 2-4 and 11 are assumed. Headings: Summary 1; Scope 1, 3.9; Approach 2-4; Files 4.1; Invariants 5; Acceptance 6; Tests 7; Mutants 8; Risks 9, 12; Premises 13; Open items 14; Dispositions 15.

## 1. Summary and ruling

**Maintainer ruling (2026-12-18, AskUserQuestion, relayed by lane A; binding):**

> "design an opt-in scoped Create grant (no overwrite, finite operation cap) plus a plan-scoped batch approval (one user approval for an enumerated, previewed selection, bound to exact operations and BOTH endpoints; per-item recheck; invalidated by revocation, changed arguments, target replacement or profile change; stop new work on cancel, report committed effects, never auto-retry a completed mutation); Once is unchanged (MC-12541); existing-file modification keeps diff review or an explicitly approved bounded plan, remembering a root never approves a modification; deletion, external transfer and arbitrary execution keep their separate approvals; cross-volume move verifies the destination before removing the source and otherwise reports a copy and keeps the source; binary-safe cross-root transfer needs separate sizing (MC-8007); the recovery limits (Undo availability, 5 MiB cap per copy, Undo needs a live grant) must be shown before approval and no Undo promise after expiry. Personal preferences may guide a plan but never constitute consent; verify the flow from model context into tool arguments and show relevant destinations and payloads for sensitive external actions. MC-11770 (no model-as-approval-judge) stays closed."

The Q-A1, Q-A2 and Q-C answers (10) are binding too. Every other default is a **design choice** unless it cites an MC.

- **Batch approval = native plan ledger** (`N/plans.rs`, memory only), step 4d: freeze -> preview from the native echo -> approve a selection -> item calls carry `plan`+`item`, every field compared exactly or refused.
- **One rule for a changed bound grant (r3):** any rev change or removal of a bound grant makes the plan `expired`; every later item call and approve answers `grant-expired`. Registry operations expire eagerly; 4d and approve keep a backstop.
- **Once unchanged (MC-12541):** an approved plan is "the one approved batch" (`Plan(id)`), settled natively (3.4); no Undo or journal for Once plan items.
- **Scoped Create (Q-A1, Q-A2):** per-grant `auto: {create: n}` set when granting (Session in memory, Remember in D1-1b's grants file v1), never Once; native arms n per grant per run at run open and is the only authority (TS keeps a display mirror), no refill; runnable names refused natively; opt-in in the D1-4 manager.
- **Stages (4.1):** D1-1b field; BG-1 native ledger and allowance; BG-2 plan tool and executor (absorbs D3-3); BG-3 opt-in and gate skip. No question is open.

## 2. Mechanism options

### 2.1 Batch approval

| Option | Trade-offs | Verdict |
|---|---|---|
| **A. Native plan ledger with item binding** (Once gets `Plan(id)`) | + Under Once the first budgeted mutation deletes the grant (`N@main/arming.rs:53-71`), so a batch needs native awareness. + Natively bounds drift, re-execution, excluded items and grant changes for one click over up to 200 mutations (D1 cut `folder_cap_freeze` only for lack of a producer, `D1-DESIGN.md:150`). - ~650-900 Rust lines (INFERRED), 4 codes | **Recommended** |
| B. Native count-only budget, binding in TS | + ~a quarter of A's Rust. - Native misses drift, re-execution, excluded items | Rejected |
| C. Amend MC-12541 | Refused by the ruling; unnecessary (`Maintainer-Context.md:53418`) | Out |
| D. TS-only binding (`T/folderApproval.ts:63-96`) | No batch under Once | Rejected |

Threat model (MC-12542): native bounds the model and TS bugs, not page code (AR-1). No digest: native compares fields of its own parse and echoes them for the preview. Two-phase: the selection arrives at approve; deselected items stay `excluded`; sent without `plan` they get the per-call card.

### 2.2 Auto-create allowance

| Option | Trade-offs | Verdict |
|---|---|---|
| TS count (card parity) | A TS bug creates past the cap | Rejected |
| r2: per-handle allowance from `folder_run_allow_create` (TS count) | Q-A1 makes the count a grant attribute; a TS count would be a second source | Replaced |
| **r3: per-(run, grant, rev) allowance armed at run open from the stored `auto.create`** | Native holds choice and counter; TS cannot raise, refill or create one; duplicate handles share it (E-b); a mid-run re-pick does not re-arm. Not bounded: a TS bug skipping the card *without* `auto` (AR-2) | **Recommended** (design choice) |

No overwrite is native: create = `expectPreHash:"absent"`; an existing target answers `changed` (`N@main/write.rs:442,457,466`).

### 2.3 Mechanism check at the second consecutive reject

I confirm the reviewer's view that no finding touches the mechanism, for three reasons. (1) R1 is not a ledger flaw: r2 added eager invalidation (for F2's TS-free settle) beside the lazy check without saying which answers. Dropping either half reopens a defect: without hooks a Once plan whose other grant is revoked never settles without a further call (F2); without the backstop a removal no hook sees (today the Once single change consuming a *proposed* plan's grant, `N@main/arming.rs:68-70`; later perhaps a D1-1b reconcile) leaves the plan approvable. One state with one code fixes it in text. (2) R2 is question text. (3) Q-A1 moves the allowance's source from a TS call to the stored grant: one IPC fewer, no set-once rule, no D2-2 stage condition; no ledger rule changes. Option B would have avoided neither reject. No rewrite.

## 3. Contract

### 3.1 IPC (Tauri camelCase; errors are bare code strings; grant path only; desktop gate as D1)

```
folder_plan_freeze({run, items: PlanItemArg[]}) -> {plan, items: PlanItemView[]}
  PlanItemArg  = {kind: "create"|"replace"|"move", ends: {handle, rel}[], expectPreHash, bodyHash?}
                 // create/replace: 1 end; move: 2 ends [from, to], same handle in v1
  PlanItemView = {index, kind, ends: {grant, rel}[], expectPreHash, bodyHash?}   // as compared
folder_plan_approve({plan, selected: number[]}) -> PlanStatus
folder_plan_cancel({plan}) -> PlanStatus                // no new item; runs the settle check
folder_plan_status({plan}) -> PlanStatus                // pure read: no I/O, no check, no write
folder_plan_close({plan}) -> {closed: boolean}          // drops a proposed or settled plan; else false
  PlanStatus = {plan, state: "proposed"|"approved"|"cancelled"|"expired", settled, running,
                items: [{index, state: "pending"|"excluded"|"running"|"done"|"failed"|"stale", code?, armed?}]}
folder_grant_create args += auto?: {create: n}          // Session or Remember, with Create, assistant subject
folder_grant_narrow args += auto?: {create: n} | null   // only lowers or drops
GrantView += auto?: {create: n};   HandleView += auto?: n   // armed count, shared per grant
folder_write header args += plan?, item?, auto?;   folder_move args += plan?, item?
```

- Kinds map to D1 rights: create = Create, replace = Modify, move = Move (each with Read, D-07). Delete is not a kind (MC-12920). D3-1 adds `copy`.
- **Freeze**, under `GrantsLock`, no I/O: run known and not undo; each end's handle of this run, not undo, at current `rev`, holding the right; ends by kind (move: two, same handle, else `invalid`); rel by the existing pure parse (`N@main/grammar.rs` `parse_rel`); `expectPreHash` (`absent` for create, else 64 hex); `bodyHash` 64 hex for create/replace, absent for move; each endpoint `(grant, folded rel)` at most once (no move chains); `items.len() <= PLAN_ITEMS_MAX = 200` (equal to the TS cap, Q-C); at most one unsettled plan per run; freeze drops a settled plan of the run. Records the exact rel and `(grant id, rev)` per bound grant. Failures: `bad-handle`, `grant-expired`, `no-right`, `invalid`.
- **Approve:** `proposed`, else `grant-expired` for `expired`, `plan-inactive` otherwise; backstop: every bound `(grant, rev)` current, else plan `expired` (settle check) and `grant-expired`; `selected` non-empty, in range, no duplicates, else `invalid` (no state change); then each bound Once grant **holding a selected item** goes `Free -> Plan(plan)` (another budget: `once-used`, nothing written); one with no selected item keeps `Free` (E-e). Approve then narrows the bound set to the grants of selected items: a grant bound only through deselected items leaves it, so a later change to it (including a card-approved single change consuming a `Free` Once grant) neither expires the plan nor is checked by it (r3 E1). All checks precede all writes. Plan ids 32 lower hex, in `GrantRegistry`, never persisted.
- **Auto attribute** (BG-1 accepts it; D1-1b stores it, 3.9): create refuses `auto` (`invalid`) with Once, without Create, for a `utility-task` subject (the opt-in lives in the per-assistant manager), or with `n` outside `1..=AUTO_CREATE_MAX` (50, defined by D1-1b). A same-subject replace (re-pick) sets it from its own args (absent = off). Narrow drops `auto` when the new rights lack Create, keeps it otherwise, and its optional `auto` may only lower or drop (`invalid` otherwise). Every change bumps `rev` as today (`N@main/grants.rs:364-367,666-667`).
- **Allowance:** non-undo `folder_run_open` arms, per distinct listed non-Once grant carrying `auto`, `allow[grant id] = (rev, n)` on the `Run` entry (`N@main/grants.rs:262-267`); handles of one grant share it. Nothing else arms, refills or raises it; a grant created or re-picked mid-run is not armed in that run. It dies with the run (`N@main/grants.rs:320-327,686-693,742-749`).

### 3.2 Codes (Rust `Code` + TS twin `T/folderBackend.ts`; 29 on main, `N@main/mod.rs:120-148`; 32 after D1-1c; 36 after BG-1; none counts toward the error cap)

| Code | Meaning | Executor |
|---|---|---|
| `plan-inactive` | unknown, proposed (item call), cancelled, closed or dropped plan; approve on an approved or cancelled plan | stop; rest `not-run` |
| `grant-expired` (existing) | the call's own handle is stale (4b), **or** the plan is `expired` | stop; this item and the rest `revoked` |
| `plan-mismatch` | index out of range, item excluded or stale, or a compared field differs (item -> `stale`) | continue; `stale` |
| `plan-item-used` | item already started, also with a new token | continue; never retried |
| `allowance-used` | `auto` with no armed entry for this grant and rev, or none left | TS shows cards from then on |

**One rule (R1):** a plan becomes `expired` when a bound grant's rev changes or the grant disappears by any path that leaves the plan in place (paths that drop the plan: 3.6); `expired` is terminal and answers `grant-expired` to every later item call and approve, whichever grant the call addresses. `cancelled` wins over `expired`.

### 3.3 Per-item check order (amends D1 invariant 3, invariant 6, section 4(1) and 4(7) at design level; 3.5)

(1) platform gate; (2) shape: `plan`/`item` both or neither, only with `handle` (with `root`: `invalid`); `plan` 32 lower hex; `auto` only on `folder_write`, only with `handle` (with `root`: `invalid`, r3 E4), never with `plan`; **`mode` never with `plan` or `auto`** (`invalid`); (3) token and write record unchanged; `plan`, `item`, `auto` enter the fingerprint (`skip_serializing_if` none, `serde(default)`; `N@main/write.rs:171-184`), other calls fingerprint as before; a plan item's body sha256 is computed here; (4) under `GrantsLock`, all checks first; success-path state writes are the last statements (D1-1a rule, `N@main/grants.rs:480-481`); a refusal writes only its own state (expire, stale), then returns:
- (4a) handle, else `bad-handle`; (4b) handle `rev` = grant `rev`, else `grant-expired`; (4c) right, else `no-right` (undo handles skip it);
- **(4d) plan:** unknown or `cancelled` -> `plan-inactive`; `expired` -> `grant-expired`; **backstop:** a bound `(grant, rev)` not current -> plan `expired`, settle check, `grant-expired`; `proposed` -> `plan-inactive`; item out of range, excluded or `stale` -> `plan-mismatch`; started -> `plan-item-used`; a compared field differs (3.3a) -> item `stale`, settle check, `plan-mismatch`;
- **(4d') `auto`:** `expectPreHash == "absent"`, grant not Once, leaf not runnable (3.9; 4d' calls the pure `parse_rel` itself under the lock to get the leaf, since on main the body parses only after `address`, `N@main/write.rs:367,393`; `parse_rel` returns only `invalid`, `N@main/grammar.rs:16-46`), else `invalid`; armed entry for this grant with entry rev = handle rev and left > 0, else `allowance-used`;
- **(4e)** a plan item on a Once grant needs `Plan(this plan)`; any other budgeted call needs `Free` (`N@main/grants.rs:489`'s `matches!(InFlight)` flips to "`Free` takes, else `once-used`"); an undo-mode call on a Once grant needs `Free`, else `once-used` (never changes the budget);
- **writes:** item -> `running(token)`, `running += 1`; allowance left -= 1; non-plan `Free -> InFlight(token)`.

(5) root check outside every lock, then per-call proofs unchanged. A call refused after step 4 has used its item or allowance (fail closed).

**3.3a Every argument field compared exactly or refused.** The comparator destructures each args struct without `..`; BN13 checks this list against serde's field list.
- `WriteArgs` (`N@main/write.rs:37-54`, 7 fields, `deny_unknown_fields`): compared `handle`, `rel` (**exact bytes**, E-g), `expect_pre_hash`, body sha256 (= `bodyHash`); `size` bound through the body hash (prepare refuses `size != body.len()` before step 4, `N@main/commands.rs:504`); refused `root`, `mode`, `auto`; `tmp` = token carrier.
- `MoveArgs` (`:56-67`, 6 fields): compared `handle` (both ends), `from`/`to` (exact), `expect_pre_hash`; refused `root`; `token` = carrier.
- `fold_key` (`N@main/floor.rs:11-13`) serves only endpoint uniqueness at freeze. `mode` is refused, not frozen: only undo's re-create passes one (`T/folderUndo.ts:986`, undo handle; confirmed by g1-r2).

**Re-send.** A settled token's re-send answers its first reply at step 3 (also after close). After the 256-entry eviction (`N@main/write_record.rs:18,102-107`) it gets 4d's answer: `plan-inactive` once dropped or cancelled, `grant-expired` once expired, else `plan-item-used`; no I/O.

### 3.4 Item lifecycle, plan arm, settle rule

A `PlanArm` (drop guard, pattern `OnceArm`, `N@main/arming.rs:21-72`) is built right after the lock for every plan item and wraps the body in `ArmingFs` (`:74-200`). On drop, under `GrantsLock`, if the plan exists: item -> `done` (Ok) or `failed{code, armed}` (Err; unwind = `outcome-unknown`, armed); `running -= 1`; settle check. A dropped plan leaves nothing to settle (its drop deleted the run's Once grants, `N@main/grants.rs:326`). Failed items are never reset. `Target.arm` (`N@main/commands.rs:185-187`) becomes an enum of the two arms.

**Settle rule (the only one):** `terminal(p)` = `cancelled` or `expired`, or `approved` with no selected item `pending`. When `terminal(p) && running == 0 && !settled`: Once settle (3.5), set `settled`. **Check points:** every `PlanArm` drop; cancel; every 4d or approve refusal write; the registry steps `grant_revoke`, `grants_revoke_subject`, `grant_narrow` and the same-subject replace in `create` (`N@main/grants.rs:346-367,659-683`), which mark every `proposed` or `approved` plan bound to the changed grant `expired` under the same lock and run the check. Status never checks or writes, so a missing hook stays visible (BN5). **Close** drops a `proposed` or `settled` plan, else `closed: false`; never a settle trigger.

**Change paths (g1-r2 table, re-checked on main):** narrow, revoke, revoke-subject, replace: hook; revoke-all, page reset, `drop_run`: plan dropped; `OnceArm` deletion: for a `proposed` plan's Once grant, caught by approve's backstop; after approve a bound Once grant is `Plan(plan)` and only plan items arm it, and a deselected-only Once grant is no longer bound (3.1); any later path: backstop.

### 3.5 Once plan settle and Undo (MC-12541 restated, not amended)

While `Plan(p)`: p's items pass 4e; every other budgeted call and every undo-mode call on the grant is `once-used`; reads unaffected. **Settle:** for each bound grant that still exists, is Once and holds `Plan(this plan)`: an item of this plan on it `armed` or `done` -> delete; none -> `Free`. Otherwise nothing (a same-subject replace, D-16, keeps the new grant: `N@main/grants.rs:357-367` builds a fresh `Budget::Free`). A plan cancelled or expired before any item armed leaves Once usable (D-03, D-24).

**D1 text amended at design level (MC-12921):** invariant 6 "settle acts only on `InFlight(this token)` or, for a plan, `Plan(this plan)`"; 4(1) "`Free`, `InFlight(token)` or `Plan(plan)`"; 4(7) "undo-mode handles never change the budget and are refused while it is not `Free`" (`D1-DESIGN.md:150,329`).

**Undo and Once:** (i) `folder_run_open(undo:true)` refuses (`once-used` in `refused`) a Once grant whose budget is not `Free` (today admitted, `N@main/grants.rs:719`); 4e refuses an undo handle opened earlier. (ii) Once plan items are written with `undo: 'off'`: no entry, no copy (`T/folderUndo.ts:492,503`; the journal-disabled path, `T/folderGate.ts:275`), so they evict no history; a crash leaves a `.rt-*.tmp` the journal does not clean. Single Once changes: 14.

### 3.6 Invalidation

| Event | Effect |
|---|---|
| Revoke, narrow, same-subject replace of **any** bound grant; any other rev change or removal | plan `expired` (hook, else backstop at the next item call or approve); next item and approve `grant-expired`; a running item completes |
| Changed args | item `stale` for good; re-approval = new plan |
| Target replacement | per-call proofs: create on an existing target `changed`; replace/move hash `changed`; item `failed`; root recreated: `identity-changed` at run open |
| Page reset (D-20), `.bin` import clear, `.rtb` restore (revoke-all, D-06), run close; profile change (only by import or restore, D1 section 9) | plans and allowances dropped (BG-1 adds `plans` to `drop_run`, `grants_revoke_all`, `page_reset`; allowances live on `Run`) |
| Cancel | `cancelled`: no new item; settle at the last arm |

### 3.7 Executor rules (TS, BG-2)

- Sequential; bytes from the approved binding (as `FolderBinding.afterBytes`, `T/folderApproval.ts:59-77`), never live model args; no later model call edits it.
- **Continue** after item-level codes (`changed`, `in-use`, `read-only`, `link`, `floor`, `too-large`, `io`, `plan-mismatch`, `plan-item-used`); **stop** after any other. On `grant-expired` the item and every pending item are `revoked`; after another stop, `not-run`.
- **No auto-retry:** a lost reply is re-sent once with the **same token and temp name**, then read from status. `journaledWriteHeld` mints its own temp name and token and re-checks `seeHash` (`T/folderUndo.ts:483-489,501,535-536`), so BG-2 adds token injection and a re-send inside the same journal entry; a second pending entry for one item is a defect (E-c).
- **Cancel:** Stop calls cancel, waits for `running == 0` by status, reports. **finally:** if not settled, cancel; then close. That cancel is **load-bearing** for the early Once settle when the executor stops with selected items `pending` (`outcome-unknown`, a thrown step); the native bound is run close, which deletes the run's Once grants (`N@main/grants.rs:326`); meanwhile only reads work on that grant (E-a).
- **Result states:** `done`; `failed` (code; if `armed`, "it may have left new folders"); `not-run`; `excluded`; `stale`; `revoked`; `unknown`. The model receives the same list.
- Journal: non-Once items through `journaledWrite` with the binding's `undo` and D1-3's owner tag; Once items `off`.

### 3.8 Recovery display before approval and after

Per item: create -> Undo while access lasts; replace/move -> Undo only with a copy <= 5 MiB (`FOLDER_UNDO_BLOB_MAX`, `T/folderUndoPlan.ts:11`), else "no Undo copy"; **Once -> no Undo**; Session -> "until the app restarts or reloads" (D-04, D-20); every grant -> "Undo needs this folder access to still be on". Caps: 50 entries, 50 MiB of copies, 30 days (`:12`); `selectCaps` evicts the oldest done entries until both hold, then unprotected pending ones (`:494-518`); only in-flight ids and pins are protected (`T/folderUndo.ts:215-223`), so the newest survive. Moves keep copies (`T/folderGate.ts:236-252`; `T/folderUndo.ts:492-499,509`). **Q-C (b):** before approval the preview lists every item that will have no Undo (cap, size or Once) and how many earlier changes, in any folder, lose theirs. Later views recompute; the preview is never a promise.

### 3.9 Modification, deletion, transfer, cross-volume, endpoints, auto-create, consent

- **Modify:** plan-eligible only if the full diff fits the gate's 1 MiB text preview (`T/folderGate.ts:197-228`); larger or binary replaces are refused before any card (`FOLDER_TOO_LARGE_TEXT`, `FOLDER_BINARY_TEXT`, `T/folderGate.ts:197-198,205-206,227-232`), so they are never plan items; payload per plan <= 32 MiB (design choice, FOLDERS-SIZING 2.1); before render sha256(shown after-bytes) = `bodyHash` **and** sha256(shown before-bytes) = `expectPreHash`. Remember never approves a modify; `auto` never covers one.
- **Delete, external transfer, execution:** never plan items (MC-12920 plain reading; delete confirmation to D3-0).
- **Cross-volume:** same-root `folder_move` renames without `MOVEFILE_COPY_ALLOWED`, so it fails and the source stays (INHERITED FOLDERS-SIZING 2.1): "not moved; the original is kept". Cross-root move: D3-4; binary-safe transfer: own sizing (MC-8007).
- **Both endpoints:** in v1 the two exact rels of a move inside one grant plus plan-wide expiry; the cross-grant proof is owed by D3-1 with `copy`.
- **Auto-create attribute (Q-A1).** `auto: {create: n}` per grant: Session in memory; Remember in grants file v1 as one optional field per row, e.g. `{..., "rights":[...], "at":..., "auto":{"create":20}}`, absent = off. **D1-1b** (store and load, honour nothing): `deny_unknown_fields` inside `auto`; the file is unreadable (D1 section 5: honour nothing, keep the bytes) when `create` is outside `1..=AUTO_CREATE_MAX`, `auto` has another key, or the row lacks Create; `Grant` carries it; the native writer writes it back; `AUTO_CREATE_MAX = 50` is defined there and never decreases without a version change (a lower constant would make existing files unreadable). Until BG-1 no IPC sets it and nothing arms it. **Default n = 20 per reply**: a design default the maintainer may change within `1..=50` with no format or native change.
- **Turning it on for an existing grant (design choice, recommended): re-pick.** D1-4 widens rights only by re-pick (`D1-DESIGN.md:305`; MC-12540: "widening means picking the folder again in the system dialog", so this is ruling-backed); auto-create widens authority, so it takes the same path (fresh pick, consumed claim, same-subject replace carrying `auto`). Off or lower = narrow, no dialog. A manager toggle with a new native widen command is rejected: the only widen path without a pick.
- **Runnable names (Q-A2).** Pure native `runnable_name(leaf) -> bool` over the grammar-checked leaf (trailing dot or space and `:` already refused, `N@main/grammar.rs`), folded with `fold_key`, true when the leaf ends with a listed extension. Proposed list (content for BG-1's Gate 1): programs and installers `.exe .com .scr .pif .msi .msp .msix .appx .appxbundle .cpl .dll .sys .jar .apk .app .dmg .pkg .deb .rpm .appimage .run`; scripts `.bat .cmd .ps1 .psm1 .psd1 .ps1xml .vbs .vbe .js .jse .mjs .cjs .wsf .wsh .hta .sh .bash .zsh .fish .ksh .csh .py .pyw .pyz .rb .pl .php .lua .command .reg .inf .scf .msc .application`; shortcuts `.lnk .url .desktop .webloc .appref-ms .website`. Consequence: `.js` and `.py` files always get a card. **Native enforces** (4d' `invalid`); TS twin `T/folderRunnable.ts` lets the gate show the card instead of sending `auto`; one shared table `src-tauri/tests/fixtures/folder-runnable-cases.json` pins both sides (pattern `folder-floor-cases.json`, `N@main/floor.rs:1-4`, `T/folderFloor.ts`).
- **Opt-in (BG-3; F4 kept):** in the D1-4 manager, when granting or re-picking a Session or Remember grant with Create, never Once (D-18: the manager offers Session and Remember). It states **before the switch enables**: up to n new files per reply in this folder without asking; stays on until turned off, Create is narrowed away or access is revoked (Remember: also after restart); no preview of names or contents (the activity log lists them after); missing parent folders are created (D1 section 3 "Create (covers missing parents)", `D1-DESIGN.md:138`; a create arms at `mkdir_at`), not counted, and stay after Undo; each new file uses one of the 50 Undo slots, so n new files can push out n older entries from any folder; no top-up within a reply (a round-cap Continue is a user click that starts a new run and a fresh count; a cost-cap Continue keeps the run and its count, MC-7851); Undo of a new file works only while access lasts (Session: until restart or reload); scripts, programs and shortcuts always show the usual card. The D2 request boundary hosts no auto-create control.
- **Preference is not consent:** plans come from a model tool; approval is a click in one component; `auto` is set only by the manager's control; no model or hook judges (MC-11770); the preview shows every destination and payload.

## 4. Layering and stage ownership

### 4.1 Stages and expected files

`opus` = `opus-reviewer`; WE = Windows evidence (D1-DESIGN section 13).

| Stage | Owns | Files (+ new) | Depends | Review |
|---|---|---|---|---|
| D1-1a | MERGED (`e4a538afa`, #2209); nothing new | | | done |
| D1-1b | the `auto` field of grants file v1 (3.9), `AUTO_CREATE_MAX`; honours nothing (lane A relayed) | as D1-DESIGN + BN16 | as planned | as planned |
| D1-1c, D1-2, D1-4 | nothing new (D1-2's clears reach plans through BG-1; D1-4's re-pick is the turn-on path) | | | |
| D1-3 | per-call card decision in one gate function; one-approval-one-call; no skip path; `FolderBinding` alias + handle; `off` usable on grant writes | as D1-DESIGN | | |
| **BG-1** native ledger + allowance | 3.1-3.6 and 3.9's native parts; 4 codes + TS twin; IPC wrappers; freeze-args encoder; runnable TS twin; both fixtures | `N/plans.rs`+, `N/plan_tests.rs`+, `N/runnable.rs`+, `N/grants.rs`, `N/grant_tests.rs`, `N/arming.rs`, `N/commands.rs`, `N/write.rs`, `N/mod.rs`, `N/fake.rs`, `src-tauri/src/lib.rs`, `src-tauri/tests/fixtures/folder-plan-scenario4.json`+, `.../folder-runnable-cases.json`+, `T/folderBackend.ts`, `T/folderRunnable.ts`+ (+ tests) | native order D1-1b-pre -> D1-1a -> D1-1b -> D1-1c -> **BG-1** -> D3-1 -> D4-2, and D1-3's binding shape merged | Tier 2 critical: opus; WE |
| D2-1 / D2-2 | no auto-create control; no "approve all"; a continuation in the same native run never re-arms (Design X, MC-12933) | | | |
| **BG-2** plan tool, preview, executor | `folder_plan` tool, per-item gate checks, TS cap 200, freeze, preview card (selection, hash-bound diffs, destinations, 3.8 Undo list and loss count), approve, executor 3.7 incl. same-token re-send, status, results, journal (Once `off`), audit (`pl` clipped id, no rel) | `T/folderPlan.ts`+, `T/folderPlanRun.ts`+ (+ tests), `folderclient.ts`, `T/folderGate.ts`, `T/folderApproval.ts`, `T/folderUndo.ts` (token injection, in-entry re-send), `toolAudit.ts` (+ `AUDIT_ENTRY_KEYS`), `src/lib/Hybrid/FolderPlanCard.svelte`+, `src/lang/*`, `localeParity` | BG-1, D1-3, D2-1 | Tier 2 critical: opus; ui-copy, translator, frontend-design |
| **BG-3** opt-in and skip | manager control with the 3.9 statement (create/re-pick carry `auto`; off or lower via narrow); gate skips the card for create-when-not-found with `auto` while the run-open count > 0 and the leaf is not runnable; audit `dec: "auto-create"`; journal per create | `src/lib/Hybrid/FolderAccessManager.svelte` (D1-4's), `T/folderGate.ts`, `T/folderApproval.ts`, `toolAudit.ts`, `src/lang/*`, `localeParity` (+ tests) | BG-1, D1-3, D1-4 | Tier 2 critical (consent): opus; ui-copy, translator, frontend-design |
| D3-1 | `folder_copy` with `plan`/`item` from birth and the `copy` kind with two-grant tests | as sized + `N/plans.rs`, `N/plan_tests.rs` | BG-1 | as sized |
| D3-2 / D3-3 / D3-4 / D3-0 | D3-2 TS only via BG-2; D3-3 absorbed into BG-2; D3-4 unchanged; D3-0 adds single-copy plans and the delete confirmation | | D3-2: D3-1, BG-2 | as sized |

r2's BG-3n and D2-2 stage condition are gone (count from the stored grant, arming only at run open). "Per reply" still needs one native run per reply: MC-12933 and Design X keep one run across an in-reply approval (`D2-BOUNDARY-SIZING.md:60-68,205`, on main `db3bc4996`); otherwise AR-2 reopens. Waiting for D1-3 delays nothing (`CAMPAIGN-MAP.md:52-54,121-126` on main). Size (INFERRED): BG-1 650-900 Rust lines plus tests; BG-2 largest; BG-3 small.

### 4.2 Frozen versus open; D1-1a compliance (re-checked on main)

**Relied on:** the step 4 choke point (`N@main/commands.rs:229`); per-run handles; `rev` bumps and removal under `lock_grants`; `OnceArm` keyed on its token; memory-only `Budget`; stable fingerprints. BG-1's changes (section 3) are additive. **D1-1a's must-not list holds on main:** nothing persisted beyond grants (`grants.rs:177-188`; Remember still `not-saved`, `:361`); no approve/auto/skip arg (`write.rs:37-91`); no bypass of `address`; the write record is no ledger; `OnceArm` settles only `InFlight(this token)` (`arming.rs:58`); `grants.rs:489` would admit `Plan` silently, **BG-1 flips it** (BM15); clears are field by field (`:686-693,742-749`; BM18). Nothing to change in merged code.

## 5. Invariants and compatibility

- B1 A plan item runs only if the plan is approved, the item selected and `pending`, every argument field compared exactly or refused, every bound grant at its frozen `rev` (4d, after 4a-4c, before 4e); success writes after all checks; per-call proofs still apply.
- B2 Each item starts at most once per plan; failed items are never reset. B3 Plans and allowances are memory only; run close, page reset and revoke-all drop them.
- B4 A bound grant's rev change or removal by a path that leaves the plan in place makes the plan `expired` (run close, page reset and revoke-all drop the plan with the handles: the next item gets `bad-handle` and the rest are labelled `not-run`, 3.6, SB4); every later item call and approve answers `grant-expired` (hooks plus backstop).
- B5 Under Once an approved plan is the one approved change: `Plan(id)` on Once grants holding selected items; other budgeted and undo calls `once-used`; native settle by 3.4, only on `Plan(this plan)`.
- B6 Freeze, approve, cancel, status and close do no I/O; status writes nothing; no I/O under `GrantsLock`. B7 Calls without `plan`/`item`/`auto` behave and fingerprint as D1, except undo calls on a Once grant need `Free`.
- B8 The preview renders from the native echo, both diff sides hash-bound; approval in one component; `auto` set only from the manager's control (MC-11770).
- B9 The no-Undo list and earlier-loss count are shown before approval and recomputed later; Once items have no journal entry and no Undo; Undo on a non-`Free` Once grant is refused natively.
- B10 `auto`: create-new only, no `mode`, never Once, never `utility-task`, never a runnable leaf (native), at most n per `(run, grant, rev)` armed only at run open from the stored grant; narrowing away Create drops it; limits stated first.
- B11 Deletes, external transfer and execution are never plan items. B12 No started item is sent with a new token. B13 "Both endpoints" in v1 = both exact rels of a move plus plan-wide expiry; D3-1 owes the cross-grant proof. B14 `AUTO_CREATE_MAX` never decreases without a grants-file version change.
- Compatibility: one optional field in the not-yet-merged grants file v1 (no migration); upstream data untouched (MC-175, MC-223, MC-774); folder grants are desktop-only (Android/web `folder-unsupported`), so MC-350's Android rule is not reached; the per-call card path is unchanged without plan or `auto`.

## 6. Acceptance scenarios

- SB1 (proposal 6 scenario 4) preview 100 synthetic files, deselect two, change one destination after approval, revoke mid-run: excluded, stale and revoked items do not execute (native and TS); the result lists done/excluded/stale/revoked/not-run exactly; the preview lists items without Undo and the loss count.
- SB2 cancel mid-run: no new item; the running item completes and is reported.
- SB3 Once plan: the grant ends if any item armed, stays usable if none did, natively on completion, cancel, expiry or a stale last item; close while running drops nothing; other mutations and Undo meanwhile `once-used`; no Undo, no journal entry.
- SB4 page reset, `.bin` import clear, `.rtb` restore, run close mid-plan: remaining items refused; result accurate.
- SB5 lost reply: same-token re-send returns the first reply; a new token is `plan-item-used`; after eviction the state's code; no I/O.
- SB6 a remembered preference shapes destinations; the preview shows them; nothing runs without the click.
- SB7 auto-create: limits stated first; Remember keeps it across restart; up to n per reply without a card, then cards; native refuses `auto` past the count, on an existing file, a replace, with `mode`, on Once, on a runnable name, after run close; Undo removes a created file while access lasts; narrowing away Create turns it off.
- SB8 changing `from` or `to` (also only in case), or any bound grant's `rev`, refuses the item with the stated code. SB9 replace items show full hash-bound diffs or go to the card. SB10 deletes are not plan items. SB11 same-root cross-volume move fails, source kept. SB12 every D1 and per-call card suite passes unchanged.

## 7. Required tests

BN* in BG-1 (BN16 in D1-1b), fake FS `N/fake.rs` (held body, `fail_next`, I/O counter, small-cap record) plus a `cfg(test)` rev setter that bumps a rev **without** the hook. BT1-BT17 in BG-2, BT25 in BG-1, other BT2x in BG-3. Fixtures follow MC-329: item args and write calls from BG-1's encoder in `T/folderBackend.ts`; journal entries from `journaledWrite`; BG-2 items from real gate bindings; grants files from D1-1b's native writer (negative rows = byte edits of writer output). The shared `folder-plan-scenario4.json` drives BN11 natively and BT1 through a scripted backend, and pins `grant-expired`/`revoked` for every item at and after the revoke. G = guard of a new rule: pre-fix base none (the rule does not exist), evidence = the named mutant kill, DESIGNED, NOT DEMONSTRATED; C = compatibility guard; D = diagnostic.

| Id | Scen. | Class | Pre-fix base | Fixture |
|---|---|---|---|---|
| BN1 `freeze_echoes_normalized_items_with_no_io`, `freeze_refuses_undo_foreign_stale_rightless_handles`, `freeze_refuses_duplicate_endpoint_incl_case_variant_and_over_200`, `move_needs_two_ends_same_handle`, `second_unsettled_plan_invalid`, `freeze_drops_settled_plan` | SB1 | G | none | fake, I/O counter |
| BN2 `item_before_approve_is_plan_inactive`, `excluded_item_is_plan_mismatch_without_io` | SB1 | G | none | fake |
| BN3 `changed_args_are_plan_mismatch_and_stale` (move `to`, `from`, create `rel`, body, pre-hash, other grant's handle), `case_variant_rel_is_plan_mismatch`, `mode_on_plan_item_invalid`, `stale_item_refuses_its_original_args` | SB1, SB8 | G | none | encoder bodies; fold on |
| BN4 `started_item_new_token_is_plan_item_used` (running with held body, done, failed), `same_token_resend_returns_first_reply_without_io`, `resend_after_eviction_answers_state_code` (approved, cancelled, dropped, expired), `token_reused_with_other_plan_invalid` (p1 closed, p2 same endpoint, p1's token, identical args; **cap 256, no intervening settle**) | SB5 | G | none | held body; cap 2 except reuse |
| BN5 `revoke_mid_plan_refuses_rest_grant_expired`, `other_bound_grant_revoked_next_item_is_grant_expired` (item on the untouched grant), **`each_registry_op_expires_bound_plan_in_status`** (revoke, revoke-subject, narrow, replace; status only), **`unhooked_rev_change_of_other_bound_grant_expires_plan`** (rev setter; next item on the untouched grant `grant-expired`, status `expired`), `cancelled_plan_stays_cancelled_after_revoke`, `running_item_completes_after_revoke`, `deselected_only_once_grant_consumed_plan_continues` (approved plan; a single change consumes a Once grant bound only through deselected items; the next item runs, status not `expired`) | SB1, SB8 | G | none | two grants, held body, rev setter |
| BN6 `cancel_refuses_new_items`, `cancel_lets_running_item_finish` | SB2 | G | none | held body |
| BN7 `once_plan_runs_every_approved_item`, `once_settle_deletes_when_an_item_armed` (incl. armed failure), `once_settle_frees_when_none_armed`, `once_settle_waits_for_running_item` (via cancel), `close_while_item_running_refused_and_last_arm_settles` (**the running item is the last pending selected item**), `once_settles_at_completion_without_close`, `once_settles_when_other_grant_revoked_without_further_call`, `last_item_stale_settles_plan`, `non_plan_budgeted_call_under_plan_is_once_used`, `approve_with_inflight_once_budget_is_once_used`, `approve_takes_budget_only_on_grants_with_selected_items`, `replace_during_plan_keeps_new_grant`, `panicking_item_is_failed_and_armed`, `undo_run_open_on_once_grant_under_plan_refused`, `undo_handle_opened_before_approve_is_once_used` | SB3 | G | none | held body, `fail_next`, panicking primitive |
| BN7c `undo_run_on_free_once_grant_still_opens` | SB12 | C | passes before and after | fake |
| BN8 `run_close_drops_plans`, `page_reset_drops_plans`, `revoke_all_drops_plans`, `inflight_item_after_drop_settles_nothing` | SB4 | G | none | held body |
| BN9 `plan_with_root_invalid`, `auto_with_root_invalid`, `plan_without_item_invalid`, `check_order_right_before_plan_before_budget` | B1 | G | none | fake |
| BN10 `create_auto_refused_on_once_without_create_utility_subject_or_out_of_range`, `run_open_arms_n_then_allowance_used_without_io`, `two_handles_of_one_grant_share_the_allowance`, `each_run_arms_full_count_from_grant`, `replace_mid_run_does_not_rearm`, `undo_run_arms_nothing`, `auto_without_attribute_is_allowance_used`, `auto_with_hash_invalid`, `auto_with_mode_invalid`, `auto_with_plan_invalid`, `auto_on_once_handle_invalid`, `auto_on_existing_target_is_changed`, `auto_on_runnable_leaf_invalid` (every true fixture row), `narrow_away_create_drops_auto_keeping_create_keeps_it`, `narrow_may_only_lower_or_drop_auto`, `allowance_dies_with_run_close`, `views_show_auto_and_armed_count` | SB7 | G | none | fake; runnable fixture |
| BN11 `scenario4_native` (100 items, 98 approved, item 7 override, revoke after item 50; every reply and final state) | SB1 | G | none | shared fixture |
| BN12 every existing `N/*_tests.rs` incl. `grant_tests.rs`; `root_path_fingerprint_unchanged`, `plain_handle_fingerprint_unchanged` | SB12, B7 | C | passes before and after | existing |
| BN13 `every_args_field_is_compared_or_refused` (3.3a vs serde's field list; each compared field mutated -> `plan-mismatch`, each refused -> `invalid`) | B1 | G | none | fake |
| BN14 `refused_budget_check_writes_no_plan_state` (test-only budget setter; item `pending`, `running == 0`, allowance unchanged) | B1 | G | none | fake |
| BN15 `approve_only_from_proposed`, `approve_empty_or_duplicate_selection_invalid`, **`approve_after_bound_once_grant_consumed_is_grant_expired`** (proposed plan; a non-plan single change consumes the bound Once grant; approve `grant-expired`, plan `expired`), **`approve_after_unhooked_rev_bump_is_grant_expired`** (rev setter) | SB1 | G | none | fake, rev setter |
| BN16 (D1-1b) `grants_file_auto_round_trip`, `auto_out_of_range_other_key_or_without_create_is_unreadable_and_kept`; `file_without_auto_loads_as_off` (C) | SB7 | G / C | none | writer output; byte edits |
| BN17 `runnable_cases_native` (every row) | SB7 | G | none | runnable fixture |
| BT1 `scenario4_ts`: executor over the shared fixture; result exact, Undo recomputed | SB1 | G | none | scripted backend; real bindings |
| BT2 `preview_renders_from_echo_not_model_args`, `binding_hash_must_equal_echo_before_render`, `diff_left_side_must_equal_echoed_prehash` | SB1, SB6, SB9 | G | none | jsdom component (no sanitizer claim) |
| BT3 `preview_undo_column` (create; > 5 MiB; Once; Session note; "needs access"), `preview_lists_items_without_undo_and_earlier_loss_count` (both caps) | SB1, SB3 | G | none | grant views, `journaledWrite` journal |
| BT4 `result_recomputes_undo_after_revoke`, `once_items_never_show_undo_mid_plan_or_after` | SB1, SB3 | G | none | same |
| BT5 `cancel_stops_new_items_and_reports_committed` | SB2 | G | none | scripted backend, held item |
| BT6 `lost_reply_resends_same_token_and_temp_once_then_status`, `resend_keeps_one_journal_entry`, `never_new_token_for_started_item`, `item_level_continues_plan_level_stops`, `grant_expired_labels_rest_revoked` | SB5, SB1 | G | none | dropped reply; `folderUndoChain` rig |
| BT7 `preference_reaches_args_and_preview`, `approve_has_one_caller` | SB6 | G | none | tool-loop rig; import scan |
| BT8 `page_reset_and_import_clear_stop_executor` | SB4 | G | none | scripted backend |
| BT9 `deselected_items_never_sent` | SB1 | G | none | call log |
| BT10 `plan_codes_map_to_refusals`; T1 `folder_codes_match_the_native_set` extended | twin | G | none | duplicated list |
| BT11 `replace_without_full_diff_goes_to_card`, `payload_over_cap_not_eligible`, `over_200_items_refused` | SB9, SB1 | G | none | gate rig |
| BT12 `delete_is_not_a_plan_kind` | SB10 | G | none | plan rig |
| BT13 `plan_item_audit_has_plan_id_no_rel_or_canon`; `AUDIT_ENTRY_KEYS` | B8 | G / C | none | `toolAudit` rig |
| BT14 `each_done_item_journaled_with_owner_tag`, `once_plan_items_take_no_journal_entry`, `cross_volume_move_failure_reports_source_kept` | SB1, SB3, SB11 | G | none | `folderUndoChain` rig; `io` backend |
| BT15 existing `folderGate`, `folderApproval`, `folderUndo*` suites | SB12 | C | passes before and after | existing |
| BT16 `executor_finally_cancels_then_closes`, `stop_with_pending_items_cancels_so_once_settles` | SB2, SB3 | G | none | thrown step |
| BT17 `model_change_after_approval_does_not_reach_executor` | SB1, SB6 | G | none | tool-loop rig |
| BT20 `auto_create_skips_card_within_armed_count_then_cards_resume`, `auto_never_for_existing_file_edit_or_move`, `auto_not_offered_for_once`, `runnable_leaf_shows_card_with_auto_on` | SB7 | G | none | gate rig, backend from run open |
| BT21 `auto_create_undo_removes_file_while_access_lasts`, `auto_create_audit_dec` | SB7 | G | none | `folderUndoChain` rig |
| BT22 `auto_set_only_from_manager_control_not_settings_model_or_d2_card` | SB6, SB7 | G | none | import scan, scripted model |
| BT23 `optin_states_recovery_limits_before_enable` (every 3.9 line, in the manager) | SB7 | G | none | jsdom component |
| BT25 `runnable_cases_ts` (every row through `T/folderRunnable.ts`) | SB7 | G | none | runnable fixture |
| BT26 `manager_turns_on_by_repick_off_by_narrow`, `manager_shows_stored_auto` | SB7 | G | none | jsdom; scripted backend |
| BP1-BP4 PC rows (Windows 11, synthetic folders under `%TEMP%`): scenario 4; cancel mid-run; Once plan; auto-create to the count, then a card, then a runnable card | SB1-3, SB7 | D | n/a | device-runner |

## 8. Mutants to kill

Scratch-only, never a repository file swap; BN mutants also in WE. Each named test reaches the mutated path; where a live hook would mask a mutant, the test uses the rev setter or reads status.

- BM1 4d skipped with `plan` -> BN2, BN3. BM2 omits `to` -> BN3 move-to. BM3 omits `from` -> BN3 move-from. BM4 omits the body hash -> BN3 body. BM5 omits the handle -> BN3 other-grant. BM6 mismatch not `stale` -> BN3 original-args. BM7 excluded as pending -> BN2. BM72 rel compared folded -> BN3 case-variant.
- BM8 `running` set only at finish -> BN4 running. BM9 failed reset -> BN4 failed. BM10 `plan`/`item` outside the fingerprint -> BN4 reuse (cap 256). **BM11 backstop checks only the call's own grant -> BN5 `unhooked_rev_change_of_other_bound_grant_expires_plan`** (no hook ran; only the backstop can refuse). BM12 cancel lets pending run -> BN6. BM13 cancel marks running not-run -> BN6.
- BM14 settle at the first armed item -> BN7 runs-every. BM15 non-plan admitted under `Plan` -> BN7 non-plan. BM16 settle without `Plan(this plan)` -> BN7 replace-keeps-new. BM17 settle before drain -> BN7 waits. BM18 `plans` not cleared by run close, page reset or revoke-all -> BN8 (three). BM19 approve takes no budget -> BN7 approve-inflight, non-plan. BM20 armed failure frees -> BN7. BM21 unarmed plan deletes -> BN7 frees. BM71 budget taken on a grant with no selected item -> BN7 budget-only-selected.
- BM22 freeze does I/O -> BN1. BM23 duplicate endpoint admitted -> BN1. BM24 plan with `root` -> BN9. BM25 plan check before the right -> BN9 order. BM58 freeze keeps a settled plan and refuses the next -> BN1.
- BM45 close drops an unsettled plan -> BN7 close-while-running. BM46 settle only on close/cancel -> BN7 completion. **BM47a-d revoke / revoke-subject / narrow / replace skips the hook -> BN5 `each_registry_op_expires_bound_plan_in_status` (that op's case; status does not check, so the backstop cannot mask it); revoke also BN7 other-grant-revoked.** BM48 4d stale write skips the settle check -> BN7 last-item-stale. BM49 `run_open(undo)` admits a non-`Free` Once grant -> BN7 undo-run-open. BM50 undo 4e admits non-`Free` -> BN7 undo-handle. BM51 a success write before 4e -> BN14. BM52 approve from non-proposed -> BN15. **BM53 approve skips the backstop -> BN15 Once-consumed and unhooked-rev variants** (no hook on either path; with the mutant approve succeeds). BM54 `mode` admitted on a plan item -> BN3; on `auto` -> BN10. BM55 new args field unclassified -> BN13 (and the comparator stops compiling). **BM65 4d answers `plan-inactive` for `expired` -> BN5 other-bound-grant-revoked.** BM66 `expired` overrides `cancelled` -> BN5 cancelled-stays.
- BM26 allowance not decremented -> BN10 arms-n. BM29 counter kept on the grant (no per-run re-arm) -> BN10 each-run-full-count. BM44 create admits `auto` on Once, without Create, for a utility subject or out of range -> BN10 (one case each). BM81 mid-run replace re-arms -> BN10 replace-does-not-rearm. BM67 allowance per handle -> BN10 two-handles-share. BM68 narrow away Create keeps `auto` -> BN10 narrow. BM69 narrow raises `auto` -> BN10 only-lower. BM59 4d' runnable check removed -> BN10 runnable. BM70 native list missing an extension -> BN17 (that row). BM73 undo run arms -> BN10. BM74 D1-1b loader admits out of range or `auto` without Create -> BN16.
- BM30 executor sends excluded -> BT9, BT1. BM31 preview from model args -> BT2. BM32 Undo for Once -> BT3, BT4. BM33 result reuses the preview's promise -> BT4. BM34 new token after reply or unknown -> BT6. BM75 re-send through a fresh `journaledWrite` -> BT6 one-entry. BM35 cancel ignored -> BT5. BM36 second approve caller -> BT7. BM37 `auto` on a replace -> BT20, BN10. BM38 TS display mirror off by one -> BT20 (the mirror only decides whether to send `auto`; native stays the authority, so an early card or an `allowance-used` then card are the only outcomes). BM39 plan code mapped to `error` -> BT10. BM40 delete in a plan -> BT12. BM41 audit writes rel or canon -> BT13. BM42 plan-level code continues -> BT6. BM43 TS list missing a code -> BT10/T1. BM60 diff left side unchecked -> BT2. BM61 Once item journaled -> BT14. BM62 opt-in omits a limit line -> BT23. BM63 later model call edits a binding -> BT17. BM64 gate skips the card for a runnable leaf -> BT20. BM76 TS twin missing an extension -> BT25. BM77 stop without cancel with pending items -> BT16. BM78 preview omits the loss count -> BT3.
- BM79 approve keeps deselected-only grants in the bound set -> BN5 deselected-only. BM80 `auto` with `root` ignored -> BN9 auto-with-root.
- Retired with the r2 allowance IPC: BM56 and BM57 (retired, not reused, D1 convention); the re-arm rule's mutant is BM81.

## 9. Accepted-risk records (proposal section 2.3 format)

**AR-1 Plan approval is a TS-layer consent with native item binding.** Decision and owner: ruling (1), MC-12542; mechanism a design choice under Gate 1. Intended behavior: on desktop the model proposes a plan; the user reviews the native-echoed preview, deselects and approves once; items run one by one. Residual risk: a TS bug calling approve without the click, or sending mutations without `plan`, is not bounded natively (as the card); preview-to-hash binding is TS; hostile page code unbounded (L1). The Once settle is native except after an executor stop with items pending, where it needs the TS finally-cancel and the native bound is run close (3.7). Invariants: B1-B9, B12, B13. Reopen triggers: an approve caller outside the preview; a background caller that can freeze or approve; L1 lands; a plan kind leaving granted folders. Review trigger: L1's plan; D3-1 adding `copy`.

**AR-2 Auto-create skips the card in TS; native bounds count, kind and names.** Decision and owner: ruling ("opt-in scoped Create grant (no overwrite, finite operation cap)"); MC-12923 (Q-A1 "Saved with Remember", Q-A2 "Exclude runnables"); layer, n = 20, `AUTO_CREATE_MAX` = 50 and re-pick are design choices. Intended behavior: in the manager the user reads the limits (3.9) and turns on "create up to 20 new files per reply in this folder without asking" for a Session or Remember grant with Create; each reply then creates up to 20 non-runnable new files without a card, then cards return. Residual risk: the consent outlives the task; a TS bug skipping the card without `auto` is unbounded (pre-existing); names and contents not previewed; parents uncounted and kept after Undo; Undo eviction; natively the bound is per native run, so "per reply" holds while TS opens one run per reply (MC-12933 Design X). Invariants: B10, B14; BN10, BN16, BN17, BT20-BT26. Reopen triggers: a non-create kind becomes auto-eligible; `auto` reachable from a run the user did not start; a TS path opens a further native run within a reply without a user action (a round-cap Continue is a user action and starts a fresh count by design); the runnable list shrinks; `AUTO_CREATE_MAX` lowered. Review trigger: Gate 2 of BG-1 and BG-3.

**AR-3 Partial results without rollback.** Decision and owner: ruling ("stop new work on cancel, report committed effects, never auto-retry a completed mutation"). Intended behavior: done items stay done after a failure, cancel or revocation; the result lists each item; Undo per item within 3.8. Residual risk: a half-applied organization; an armed failure may leave new folders; under Once the grant ends even if every item failed after arming (MC-12541). Invariants: B2, B5, B9, B12. Reopen trigger: a plan kind whose partial application loses data. Review trigger: D3-4's plan.

## 10. Maintainer answers (recorded 2026-12-18; AskUserQuestion in the batchgrant session, `answers.md`)

**Q-A1 (auto-create duration and cap).** Options shown: "One reply, 20 files (Recommended)" / "One reply, pick 5/20/50" / "Saved with Remember" ("Stored with a remembered folder grant (per assistant and folder), cap applying per reply. Outlives the task; needs a control in the access manager and a field in the grants file (no migration if decided before D1-1b merges)."). **ANSWER: "Saved with Remember"** (not the recommendation). Carried in 3.1, 3.9, 4.1 and AR-2 (20 per reply is a design default the maintainer may change).

**Q-A2 (runnable types).** ANSWER: ** "Exclude runnables (Recommended): scripts, programs and shortcuts always show the usual card even when auto-create is on."** Carried in 3.9.

**Q-C (big plans vs Undo journal).** **ANSWER: "Up to 200, show losses (Recommended): one approval for big jobs; before approval the preview lists which items will have no Undo and how many earlier changes lose theirs. No format change."** Carried in 3.1 (cap 200), 3.8; BT3, BT11. *[MC-13230 (charter D1, maintainer ruling): 200 stays the default plan size and becomes adjustable when this area is next revised; the ruling changes configurability only and authorizes no repeated mutations. How `PLAN_ITEMS_MAX` and the TS cap follow an adjustable value is a design item of that revision]*

**Correction of Q-C's text (R2), for the record.** Undo keeps the newest 50 changes and 50 MiB of copies; older ones drop out first, from any folder; only changes in progress are protected (`T/folderUndo.ts:215-223`). A 200-file create plan keeps Undo for files 151-200 only; a 100-file move plan of 2 MiB files keeps Undo for about the last 25 only, fewer if earlier copies are still held. Once *plan* items never have Undo and use no slots; for single Once changes it is D1-3's open item (14). Option (a) should have read: "Limit plans to at most 50 items and 50 MiB of copies; a bigger job is split into further plans, each approved separately. Each later part pushes out the earlier part's Undo, so a 100-file job ends with Undo for the newest 50 only, as under (b); (a) adds a preview per part and Undo for each part until the next part runs, at the cost of more approvals." (b) and (c) were stated correctly.

**Note on the choice.** The maintainer chose (b) on 2026-12-18. As asked, (a) was described as "Limit plans so every item keeps Undo", which overstated (a); the error made (a) look better than it is, so it did not bias the choice toward (b).

**Dropped:** Q-B (deletes are not plan items, MC-12920 plain reading; second confirmation to D3-0). Q-D not asked (enforcement layer = design choice). **Not asked (design choices, reversible):** sequential executor; continuing after an item-level failure; expiring the whole plan when any bound grant changes, also a different folder's grant that is only narrowed; no in-plan retry; the 32 MiB payload cap; replace items over the 1 MiB text preview and binary replaces being refused before any card (`T/folderGate.ts` `FOLDER_TOO_LARGE_TEXT`, `FOLDER_BINARY_TEXT`), never plan items; Once plan items taking no journal entry; the native allowance layer and `AUTO_CREATE_MAX` = 50; n = 20; re-pick to turn on; auto-create for assistant subjects only; the runnable list's content; `auto` also on Session grants (in memory until restart or reload), read as within Q-A1 because a Session grant lives no longer than a Remember grant.

## 11. MC entry drafts (IDs MC-12920..12929; the session writes `Agents/mc/batchgrant.md`)

- **MC-12920 (2026-12-18) Batch approval and scoped Create for folder grants (maintainer ruling).** Quote section 1 verbatim. Plain reading: deletes are not plan items; a second batch confirmation is deferred to D3-0. Related: #2150, MC-12540, MC-12541, MC-12542, MC-8007, MC-11770, CAND-01, CAND-14..16.
- **MC-12921 Under Once, an approved plan is MC-12541's "one approved batch" (consequence, no amendment).** 3.5 in one paragraph, incl. the design-level amendments of D1 invariant 6, 4(1), 4(7), and budgets only on Once grants holding selected items.
- **MC-12922 D1 R(9) "every mutation shows the card" amended for Create only (CAND-14).** Opt-in scoped Create as a per-grant attribute (MC-12923); modifications, moves and deletes keep their cards or a bounded plan; Remember never approves a modification.
- **MC-12923 Q-A answers.** Q-A1 and Q-A2 quoted with options as in 10; consequences as in 3.1 and 3.9 (per-grant `auto` in D1-1b's file, out of range = unreadable, never Once, run-open arming without TS count or refill, dropped with Create, re-pick, manager control, 20 per reply as a changeable default, native runnable refusal).
- **MC-12924** spare (was Q-B).
- **MC-12925 Q-C answer.** Quoted as in 10 (up to 200; no-Undo list and loss count; no format change), with the corrected (a) text and the note that the error did not bias the choice toward (b).
- **MC-12926 Accepted risks AR-1..AR-3** (9); recorded after Gate 1 accepts the mechanism.
- **MC-12927 Stage layering:** D1-1b owns the `auto` field (store/load, honour nothing); BG-1 (ledger and allowance) after D1-1c and D1-3's binding shape, before D3-1; BG-2 absorbs D3-3; BG-3 in the D1-4 manager after D1-4; D3-1 adds `copy`, D3-2 TS only; D1-1a merged unchanged.
- **MC-12928 One rule for a changed bound grant:** plan `expired`, code `grant-expired`, eager hooks plus a backstop (3.2, 3.4).
- MC-12929 spare.

## 12. Risks and trade-offs

1. Step 4 grows (BN9, BN14). 2. Settle points, hooks and backstop (BM11, BM45-BM48, BM53, BM65). 3. A 100-item preview is a large UI. 4. Plans evict Undo history (shown first); Once plans do not. 5. TS preview binding (AR-1). 6. Very old re-sends fail closed. 7. BG-1 waits for D1-1c and D1-3. 8. Cross-volume rename is Windows-only (WE, BP). 9. Auto-create consent persists with Remember (AR-2). 10. Undo refused while `InFlight` (BN7c). 11. Exact rel compare refuses a case-only respelling. 12. `.js` and `.py` always get cards. 13. Lowering `AUTO_CREATE_MAX` breaks grants files (B14).

## 13. Premises

| Premise | Status |
|---|---|
| D1-1a merged; `d9d81c2dd` (r2's `N@d11a`) is an ancestor of `e4a538afa` and `git diff --stat` between them over `N`, `lib.rs` and `T` is empty: **no difference** from the d11a tree; every r2 cite holds as `N@main` | REOPENED (git) |
| Step 4, `Budget`, write-last rule, registry ops, `drop_run`, `run_open`, `Run`/`HandleEntry`, Remember `not-saved`; `OnceArm`; args, fingerprint, create no-replace; `size`, `address`, `Target.arm`; 29 codes; record cap | REOPENED (READ `N@main/grants.rs:1-60,170-509,600-751`, `arming.rs:1-80`, `write.rs:30-189,438-468`, `write_record.rs:15-20,112-124`; grep `commands.rs`, `mod.rs:120-148`) |
| Floor pattern, `fold_key`, grammar refusals | REOPENED (READ `N@main/floor.rs:1-100`; grep `grammar.rs`) |
| `T/` unchanged base -> main except `folderBackend.ts` | REOPENED (`git diff --stat 387b432b7 origin/main -- src/ts src/lib src-tauri/tests`) |
| `off` mode, `protectedNow`, caps, `selectCaps`, move copies, `journaledWriteHeld` token and `seeHash` | INHERITED (r2 READ, g1-r2 re-READ; unchanged on main) |
| Grants file v1, unreadable rule, D-18, D1-4 re-pick, D1 4(5), 4(7) | REOPENED (READ `D1-DESIGN.md:140-167,305`, unchanged on main) |
| D2 Q3 (a), MC-12933, Design X same run | REOPENED (READ `D2-BOUNDARY-SIZING.md:56-68,205` on main `db3bc4996`) |
| CAMPAIGN-MAP D3 rows and order | REOPENED (grep on main) |
| MC-12540..12545; proposal; CAND rows; card binding; no COPY_ALLOWED; 32 MiB; manager component name | INHERITED (READ r1, FOLDERS-SIZING 2.1, `D1-DESIGN.md:305`) |

## 14. Open items

- No product question is open. Design-choice recommendations for later plans: re-pick to turn auto-create on (D1-4/BG-3); the runnable list's content (BG-1 Gate 1; r3 E10 candidates to weigh: `desktop.ini`, `.library-ms`, `.searchConnector-ms`, `.settingcontent-ms`, `.chm`, `.hlp`, `.iso`, `.img`, `.vhd`, `.vhdx`, `.xll`, `.jnlp`, `.gadget`, `.appinstaller`, `.theme`, `.themepack`; the check covers the leaf only, and uncounted parents such as a macOS `x.app` folder are safe because `mode` is refused on `auto`, so no created file gets an exec bit; BG-1 states this reasoning).
- **Lane A:** confirm the D1-1b list it relayed matches 3.9 (field, unreadable rules incl. "row lacks Create", memory carry, round trip, `AUTO_CREATE_MAX` = 50, no IPC, no arming); if D1-1b merges without the field, it becomes a version change with a forward migration. CAMPAIGN-MAP addendum for BG-1..BG-3 and D3-1/D3-2/D3-3. D2-2's plan: no auto-create control, no re-arming across a continuation.
- **For D1-3 (lane A to relay):** D1 section 11's availability rule would show Undo for a journaled single Once change once a later Session or Remember grant of the same assistant covers that folder (against MC-12541/D-04); D1-3 should write single Once changes with `undo: 'off'` or tag and exclude them.
- BG-2's plan reads D1-3 as merged and confirms the import scan works for Svelte components (BT7, BT22).
- Beyond the findings: `expired` replaces r2's plan state `invalid`; `cancelled` wins over `expired` (BM66); status is a pure read so BM47 is observable; no auto-create for `utility-task` subjects (BM44).
- Artifacts: this file, `risu-b715/batchgrant/design-r3-handback.md`, scratch under `risu-b715/batchgrant/` (`main/` copies from `git show origin/main:<path>`, `trim-r3.ps1`..`trim8-r3.ps1` text edits of this file only). Commands: Read, Grep, `git log/ls-tree/show/diff --stat/merge-base --is-ancestor/branch -r`, `Get-ChildItem`/`Get-Item`. No repository write; no git write.

## 15. Finding dispositions

| Finding | Disposition | Where |
|---|---|---|
| **r2 R1** eager invalidation hides the 4d and approve rev checks; BM11, BM53; two codes | ADDRESSED: closure (a) as a dedicated state `expired` (one cause, so no stored code) answering `grant-expired`; (b) backstop kept, killed via a `cfg(test)` rev setter; (c) BN15 Once-consumed path plus a setter variant; status is a pure read so hooks are observable | 3.1-3.4, 3.6, B4; BN5, BN15; BM11, BM47a-d, BM53, BM65, BM66 |
| **r2 R2** Q-C (a) misstated | ADDRESSED: corrected text, both related wording errors, note that (b) was chosen and the error did not bias the choice | 10; MC-12925 |
| r2 E-a early Once settle needs the TS cancel | ADDRESSED | 3.7, AR-1; BT16; BM77 |
| r2 E-b duplicate handles | ADDRESSED: allowance per `(run, grant, rev)` | 2.2, 3.1; BN10; BM67 |
| r2 E-c re-send vs `journaledWrite` | ADDRESSED: token injection and in-entry re-send in BG-2 | 3.7, 4.1; BT6; BM75 |
| r2 E-d BN4 reuse fixture | ADDRESSED: cap 256, no intervening settle | BN4 |
| r2 E-e budget on unselected grants | ADDRESSED: only grants holding selected items | 3.1, B5; BN7; BM71 |
| r2 E-f close-while-running | ADDRESSED | BN7 |
| r2 E-g folded compare | ADDRESSED: exact compare; fold only for uniqueness | 3.3a; BN1, BN3; BM72 |
| r2 E-h Not-asked gap; D-08 cite | ADDRESSED: replace-to-card added; cite now D1 4(5) | 3.9, 10 |
| r2 E-i premise refresh | ADDRESSED: Q3 and MC-12933 recorded; stage condition removed | 4.1, 13 |
| Brief: maintainer answers | ADDRESSED: per-grant attribute, run-open arming, D1-1b field, manager opt-in, native runnable refusal, cap 200 | 1, 2.2, 3.1, 3.8, 3.9, 4.1, 5, 7-11 |
| Brief: D1-1a merged | ADDRESSED: all cites re-checked as `N@main`; no difference | 13 |
| r1 F1, F3, E1, E3-E5, E8, E10; Adv. 1, 2, 5-7 | ADDRESSED in r2, unchanged | r2 section 15 |
| r1 F2, F4, F5, E2, E7, E9; Adv. 3, 4 | ADDRESSED; r3 changes: hooks kept beside the backstop (F2); statement moved to the manager, BT23 kept (F4); fixture fixed (F5, E-d); reachable stale-rev paths (E2); re-send text (E7); Q-C corrected and all questions answered (E9, Adv. 4); stage condition removed (Adv. 3) | 3.3, 3.4, 3.9, 4.1, 10; BN4, BN7, BN15 |
| r1 E6 allowance reset; E11 fresh handle | SUPERSEDED by Q-A1: no allowance IPC; per-run arming cannot refill | 3.1; BN10; BM29, BM81 |
| r3 E1 deselected-only Once grant | ADDRESSED: approve narrows the bound set to selected items' grants | 3.1, 3.4; BN5; BM79 |
| r3 E2 round-cap Continue | ADDRESSED: fresh count on a round-cap Continue (user action), kept on cost-cap; AR-2 trigger narrowed | 3.9, 9 |
| r3 E3 Session uto | ADDRESSED: recorded as a reading | 10, MC-12923 |
| r3 E4 uto with oot | ADDRESSED: invalid | 3.3 (2); BN9; BM80 |
| r3 E5 TS mirror; BM57 reuse | ADDRESSED: native authority, TS display mirror; BM57 retired, BM81 new | 1, 8 |
| r3 E6 leaf for 4d' | ADDRESSED: 4d' calls pure parse_rel under the lock | 3.3 |
| r3 E7 citations | ADDRESSED | 3.3, 4.1, 3.9, 13 |
| r3 E8 large or binary replaces | ADDRESSED: refused before any card | 3.9, 10 |
| r3 E9 B4 wording | ADDRESSED: paths that leave the plan in place | 3.2, 5 |
| r3 E10 runnable candidates | RECORDED for BG-1 Gate 1 | 14 |
