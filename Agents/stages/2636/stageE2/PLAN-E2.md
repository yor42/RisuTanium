STATUS: PLAN READY

# PLAN-E2: assistant folders stage E2 (#2677): auto-create opt-in and the card skip for new files (r2)

r2 answers Gate 1 r1 [REJECT] (`G1-r1.md`) as adopted by `ARBITRATION-G1r1.md`. The dispositions are at the end. The mechanism is unchanged from r1.

## Summary

- Base: `origin/main` 80d775633 in the `folderE2` worktree, clean (0 status lines). All citations are `file:line` on that base. Gate 1 noted that `origin/main` 1a581ccc3 differs only in `Agents/**`. The plan is written by reference.
- Mechanism: a synchronous TS mirror of the native per-handle counter, held per run entry. One auto-create block runs after D's tier selection and before D's first tier await. It skips the card only for a create that is a grant file-changes tier candidate while the mirror has room. It spends the mirror, never the shared per-reply count. The `auto-create` audit entry, with grant fields, is written and awaited before the write. A synchronous subject barrier is the last check on the skip path. Only that path records a binding with `auto: true`, and only such a binding makes the client send `folder_write auto:true`.
- Native `invalid` on an auto write, per MC-15510 (Kind: product ruling, recorded by the orchestrator): nothing is written, the model is told to call again, and that entry's skipping stops for the rest of the reply.
- Card: one reason line (exists, runnable, no Undo, or allowances used up), shown only while the entry's mirror is `!halted && limit > 0`.
- Manager: a "New files per reply" control (1..50, default 20, off on an add), shown only with Create; the BATCH-GRANT 3.9 statement; Lower and Turn off on the row through E1's auto-only narrow, sent after a refresh with the fresh row's rights; a re-pick sends the row's `auto`.
- Deviations from DESIGN's E2 file list are MC-091 technical prerequisites (see Expected files). `folderGate.ts` is unchanged.
- No open product questions.

## Requirements and scope

From the issue body (`gh issue view 2677`), DESIGN.md:467-514 and the rulings:
- R1: the mirror count comes from the run entries (DESIGN F12; IE8).
- R2: the skip stays within the count. Auto-create goes first, then D's tier (MC-14945).
- R3: the card reason line (grilling 7, `gate1/GRILL.md`).
- R4: an `auto-create` audit decision with grant fields, removed by the import clear (MC-13424; IE7).
- R5: the "New files per reply" control, 1..50, default 20 (MC-12923, MC-12940), shown for Session or Remember with Create and never for Once.
- R6: off or lower is E1's auto narrow. It applies at the next create, the run keeps access and "always" stays (MC-14945).
- R7: a re-pick keeps `auto` (F15).
- R8: the step-list mark and the approval-log label.

Out of scope:
- Native changes (E1 is done).
- Schedules and sub-tasks (MC-14949 is a scope cut that bounds this ticket; they hold no grants).
- The plan ledger (MC-14941).
- Stage F device and PC rows (listed under Risks as owed to #2678).

## Approach and stages

One PR.

### Step 1: mirror data (`request/toolLoop.ts`, `folder/folderGrants.ts`, new `folder/folderAutoCreate.ts`)

- `ToolLoopGrantEntry` (`toolLoop.ts:163-173`) gains `readonly auto?: number | null`. Absent or null means unarmed, which never skips.
- `grantRunEntries` (`folderGrants.ts:380-404`) copies `handle.auto`.
- Add `FOLDER_AUTO_CREATE_MIN/MAX/DEFAULT = 1/50/20` to `folderGrants.ts`. MAX is native `AUTO_CREATE_MAX` (MC-12940).
- New leaf module `folderAutoCreate.ts` holds a `WeakMap<ToolLoopGrantEntry, {used, limit, halted}>`:
  - `autoCreateRemaining` returns `halted ? 0 : max(0, limit - used)`, with `limit` starting at `entry.auto ?? 0`.
  - `noteAutoCreateLimit(entry, rowAuto)` sets `limit = min(limit, rowAuto ?? 0)` and never raises it. This matches native's `min(remaining, n' - used)` (`grants.rs:972-985`). Gate 1 confirmed that TS is the conservative side.
  - `takeAutoCreate` checks and increments synchronously and never refunds (`grants.rs:672-676`).
  - `haltAutoCreate` stops further skips.
  - `autoReasonState(entry)` returns `{armed: !halted && limit > 0, spentLimit}` for Step 4.
- Lifetime: the entries are built once per send, at `run_open` (`utilityConversation.svelte.ts:156-194`; per send at `:2078` and `:2151`).
  - A Continue after a round or error cap goes through `runSend` (`:2616-2629`). That is a new run, so both counts start fresh.
  - The cost-cap `askInRun` stays in the run (`:2245-2249`), so both counts are kept.
  - Gate 1 confirmed this lifetime from source.

### Step 2: the gate (`toolAuthorize.ts`, `decideToolCall`)

The order is unchanged except for the new block:
1. The preview, with its terminal holds check at `folderGate.ts:328-332`.
2. Stop (`:621-626`).
3. Tier selection (`:687-693`).
4. `tierSubject` (`:696`).
5. `switchGen` (`:700`).
6. The `grantRule` import (`:709-717`).
7. `subjectHolds` (`:720-732`).
8. **The auto-create block, inserted between `:732` and `:733`.**
9. The tier block (`:733-806`).
10. The card build (`:885-903`).
11. The args check (`:928-930`).
12. **The terminal synchronous holds barrier (`:933-935`), unchanged and last before the card** (#2292 CC-7).

A call is a candidate only when all of these hold. Eligibility is D's `folderTierEligible` (`folderTier.ts:145-154`); there are no new rules.
- `tier !== null`
- `tier.grant !== null`
- `tier.slot === FOLDER_TIER_KEY`
- `tier.binding.op === 'create'`
- `grantRule !== null`
- `autoCreateRemaining(tier.grant) > 0`

The block:
- A1. `await grantRule.listFolderGrants()` in try/catch (the `grantAlwaysOf` pattern, `:463-479`). Find the row with the same id and subject and `state === 'ok'`. If the read fails or there is no row, fall through with no skip and no halt.
- A2. If `stopped()`, return `stoppedBefore`.
- A3. `noteAutoCreateLimit(entry, row.auto?.create ?? null)`.
- A4. Synchronous, in this order:
  - args unchanged, otherwise `folderRefusal(argsChanged)`;
  - `subjectHolds()`, otherwise the grant-expired stop decision;
  - `ceilingAllows(...)`, otherwise fall through;
  - `takeAutoCreate(entry)`, otherwise fall through.
- A5. `written = await appendAuditAwaited({dec:'auto-create', src:null, ..., folderGrant: tier.audit}, signal)`. `tier.audit` comes from `folderGrantAuditOf` (`folderApproval.ts:163-173`).
- A6. If `stopped()`, return `stoppedBefore`. If `!written`, set `auditBroken = true` and fall through. The mirror slot is not returned.
- A7. Synchronous, with no await before the return:
  - args unchanged, otherwise `folderRefusal`;
  - `subjectHolds()`, otherwise the grant-expired stop decision;
  - then `recordFolderApproval(args, {...tier.binding, auto: true})` and `return goVia('auto-create')`.

D's block:
- The tier cover condition (`:767`) becomes `src !== null && !auditBroken`. Nothing set `auditBroken` before the tier block on base, so D's behaviour is unchanged.
- `grantAlwaysOf` (`:463-479`) also calls `noteAutoCreateLimit(entry, view?.auto?.create ?? null)` when `listed.ok`, so a missing row gives 0. This is the card path's existing list read (F3), and it is reached for a grant tier candidate of any op.

The shared count is never spent: the skip returns before `readFolderChangeLimit` (`:736`) and `reserveFolderCover` (`:774`).

`via`: add `'auto-create'` to `ToolStepVia` (`toolLoop.ts:251`).
- It cannot be `'auto'`: `mcp.ts:441` refuses `'auto'` without a snapshot.
- The stored `via` is an open string capped at 16 (`conversationModel.ts:30`; `conversationStore.ts:273-283`). There is no format change.

### Step 3: carrying `auto` to the wire (`folderApproval.ts`, `folderclient.ts`, `folderUndo.ts`)

- `FolderBinding` (`folderApproval.ts:67-88`) gains `readonly auto?: true`, set only by A7. Add the model text `FOLDER_AUTO_CREATE_REFUSED_TEXT`: "This new file needs the user's approval; nothing was written. Call the tool again to ask."
- `writeTool` (`folderclient.ts:464-556`) refuses an `auto === true` binding with `NOT_APPROVED`, before any wire call, unless all of these hold:
  - `target.kind === 'grant'`
  - `op === 'create'`
  - `undo === 'keep'`
  - `entry.duration !== 'once'`
  - `(entry.auto ?? 0) > 0`

  Only such a binding passes `auto: true` on.
- On `code === 'invalid'` for an auto binding, the client calls `haltAutoCreate(entry)` and returns the refused text tagged `{outcome:'refused'}` with no reason, so the error cap is not counted. Every other code, including `no-right`, is handled as today.
- `FolderGrantWriteInput` and `WriteSpec` (`folderUndo.ts:514-525, 624-651`) gain `auto?: true`. Only `writeHeld`'s create branch (`:594-595`) passes it to `backend.write` (`folderBackend.ts:136,377-383`). An `invalid` removes the pending journal link (`:618-620`).
- Native refusals (`grants.rs:636-676`):
  - `invalid`: an undo handle, Once, auto unset, `remaining == 0`, or `auto_precheck` (`write.rs:375-384`: a root address, a non-absent hash, a mode or a runnable leaf).
  - No Create: the separate code `no-right`.

### Step 4: the card reason (card build in `toolAuthorize.ts`, `toolApproval.ts:23-43`, `alert.ts:65-93`, `ToolApprovalPrompt.svelte`)

- The view gains `autoReason?: 'exists' | 'runnable' | 'no-undo' | 'spent'` and `autoLimit?`.
- It is computed only for `folder_write` on a grant entry whose `autoReasonState(entry).armed` is true (`!halted && limit > 0`). Precedence:
  1. replace: `exists`
  2. create with `cap === base` and `folderRunnable`: `runnable`
  3. `undo !== 'keep'`: `no-undo`
  4. mirror remaining 0: `spent`, with `autoLimit = limit`
  5. otherwise none
- No line is shown when the grant is turned off, halted, an instruction file (already warned at `ToolApprovalPrompt.svelte:92-94`), a ceiling no, a failed read or an audit failure.
- `folder_edit`, move and delete never get a line.
- Mirror freshness (F3, stated choice):
  - Refreshed where the card path already reads the list: A1 for a create candidate, and `grantAlwaysOf` for any grant tier candidate.
  - On a card with `tier === null` (a runnable, a no-undo or an ineligible replace), the mirror may still hold the armed limit after an off that happened mid-reply. This is accepted as a display-only known limitation; see Risks.
- Rendering: one `role="note"` line, `data-tool-approval-auto-reason`, after the folder undo line (`ToolApprovalPrompt.svelte:110`).

### Step 5: audit, log and step list

- `AuditDecision` (`toolAudit.ts:35`) gains `'auto-create'`; the reader accepts any string `dec` (`:681-684`).
- `clearGrantAudit` removes string-`sub` elements (`:712-714`), so R4 is met.
- `ToolApprovalLog.svelte:44-63` gets `case "auto-create"`. `src: null` appends no source word (`:95-102`).
- `ToolStepList.svelte:251-253` shows `via['auto-create']`. `reportToolStep` keeps `via` only on a `ran` step (`mcp.ts:460-465`).

### Step 6: the manager (`ManagerAssistantFolders.svelte`, `manager/assistantFolders.svelte.ts`)

The form:
- `FormState` (`:40-47`) and `GrantForm` (`assistantFolders.svelte.ts:121-128`) gain `autoOn` and `autoCount`.
- A re-pick starts from `replaces.auto`; an add starts off with 20 (`chooseFolder`, `:247-273`).
- The control shows only while the rights include `create`. The form has no Once (`:490-506`).
- It has a checkbox, a number field (1..50) and the statement lines, which render with the checkbox.
- `grantFormRequest` (`:152-178`) sends `auto = {create: n}` only with `autoOn`, Create in the final rights and an integer n in 1..50. Any other value is the new refusal `'auto-range'`, and nothing is sent. Without Create, nothing is sent (MC-12941). An unchanged re-pick sends the row's `auto` (R7).

The row:
- A meta line, plus (inside the access fieldset, `:414-436`, when `row.auto !== null`) a number field 1..n with "Lower", a "Turn off" button and the raise hint.
- Lower and Turn off (F6):
  1. `acting = true`.
  2. `await settle()` (`:126-129`).
  3. Re-find the fresh row by id. If it is gone, not `ok`, has `auto === null`, or has `auto.create <= n'`, send nothing (with 0 for off). Otherwise call `narrowFolderGrant(id, heldRights(fresh), n')`.
  4. `settle()` again.
- They never call `endFolderGrantAllowances` and show no ends-always line.
- `!kept` gives `narrowedNotKept`. An unchanged lower answers `kept:true` without writing, so success is not read from it.
- The remaining cross-window race is a known limitation (Risks).
- Register any new `data-part` names as D did (`areaParts.ts`, `registries/manager.ts`).

### Step 7: copy

The English is in `en.ts`. The translator adds the 7 locales, and localeParity must pass (MC-058).

## Expected files

App:
- `src/ts/process/request/toolLoop.ts`
- `src/ts/process/mcp/folder/folderGrants.ts`
- `src/ts/process/mcp/folder/folderAutoCreate.ts` (new)
- `src/ts/process/mcp/folder/folderApproval.ts`
- `src/ts/process/mcp/toolAuthorize.ts`
- `src/ts/process/mcp/toolAudit.ts`
- `src/ts/process/mcp/folderclient.ts` (deviation)
- `src/ts/process/mcp/folder/folderUndo.ts` (deviation)
- `src/ts/process/mcp/toolApproval.ts`, `src/ts/alert.ts` and `src/lib/Others/ToolApprovalPrompt.svelte` (deviation: needed for the card reason)
- `src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte`
- `src/lib/Utility/ToolStepList.svelte`
- `src/lib/Manager/ManagerAssistantFolders.svelte`
- `src/ts/manager/assistantFolders.svelte.ts`
- Part registries, if parts are added
- `src/lang/en.ts` and the 7 locales

Not touched: `folderGate.ts`, `folderTier.ts`, `toolGrants.ts`, native code and every format.

Tests:
- `src/ts/process/mcp/tests/toolGateFolderAutoCreate.test.ts` (new)
- `folder/tests/folderWriteFake.ts`: an additive native auto model.
  - `grant(handle, {auto})` arms the count.
  - An `auto:true` write applies E1's precheck and step 4 as `invalid` and decrements before I/O.
  - `setAutoRemaining` mirrors `grants.rs:426`.
  - Calls without `auto` are unchanged.
- `folder/tests/folderAutoCreate.test.ts` (new)
- `folderGrants.test.ts`
- `src/ts/process/mcp/tests/folderClientAutoCreate.test.ts` (new, E-T5l)
- `ManagerAssistantFolders.svelte.test.ts`
- `ToolApprovalLog.svelte.test.ts`
- `ToolStepList.svelte.test.ts`
- `toolApprovalFileChanges.svelte.test.ts`

Proposed new `en.ts` keys. They follow ui-copy and are final at Gate 2.

| Key | English |
|---|---|
| `utility.manager.folders.autoToggle` | "Add new files without asking" |
| `...autoCountLabel` | "New files per reply" |
| `...autoStatement(count)` | "The assistant can add up to ${count} new file(s) per reply in this folder without asking. Names and contents aren't shown first; each file is listed in the tool approval log." (with a singular and a plural form) |
| `...autoLasts` | "This stays on until you turn it off, remove Create files or remove the folder. Remembered access keeps it after a restart." |
| `...autoContinue` | "The count starts over with each reply and whenever you continue after the assistant stops. Continuing at the Token cap keeps the count." ("Token cap" per `en.ts:6579`) |
| `...autoFolders` | "Missing folders on the path are created too. They don't count toward the limit and stay after Undo." |
| `...autoUndo(slots)` | "Each new file uses one of the ${slots} Undo slots shared by all folders, so older changes can lose their Undo. Undo of a new file works only while this folder access lasts." (Gate 1 F4.3 confirmed the global scope: `folderUndoPlan.ts:14,532-539`) |
| `...autoRunnable` | "Programs, scripts and shortcuts always ask first." |
| `...autoOutOfRange(min,max)` | "Enter a whole number from ${min} to ${max}." |
| `...autoRow(count)` | "New files per reply without asking: ${count}" |
| `...autoLower` / `autoLowerFor(name)` | "Lower" / "Lower new files per reply: ${name}" |
| `...autoOff` / `autoOffFor(name)` | "Turn off" / "Stop adding new files without asking: ${name}" |
| `...autoRaiseHint` | "To raise it, choose the folder again." |
| `...announceAutoLowered` / `announceAutoOff` | "New file limit lowered." / "New files now need approval." |
| `toolApprovalAutoCreateSpent(count)` | "Asked because this reply has used its ${count} allowance(s) for new files without asking." (singular and plural) |
| `toolApprovalAutoCreateRunnable` | "Asked because files that can run as programs always need approval." |
| `toolApprovalAutoCreateNoUndo` | "Asked because new files are added without asking only when Undo is available." |
| `toolApprovalAutoCreateExists` | "Asked because this file already exists. Only new files are added without asking." |
| `utility.toolAudit.decision.autoCreate` | "New file allowed without asking" |
| `utility.steps.via['auto-create']` | "added without asking" |

## Invariants and compatibility

Invariants:
- IE6: no card is skipped unless the binding carries `auto: true`, and only A7 builds one. The client re-checks the binding.
- IE7: every auto-create entry carries `folderGrant`.
- IE8: `entry.auto` equals the handle's `auto` at `run_open`.
- IE9: a skip never touches the shared count, including on an audit failure.
- IE10: after the skip path's last await, a synchronous subject barrier comes before the return. D's terminal barrier stays last before the card.
- IE11: the mirror only goes down within a run.
- IE12: a native `invalid` halts the entry's skipping, and nothing is retried silently (MC-15510).

Compatibility:
- No database, `.bin` or `.rtb` change (MC-175, MC-223, MC-774). The audit log is device-local.
- MC-350: Android is untouched. SAF refuses `auto` (STAGE_HANDOFF-E1).
- MC-13424: entries carry `sub`.
- MC-14640: no provider check.
- No AR-2 (MC-12926) trigger fires: create only, UC sends only, no new native run, and the runnable list and MAX are unchanged.
- Not applicable: MC-697, MC-3638.

## Acceptance scenarios

SE1-SE9 come from DESIGN.md:496-505, and SE10-SE13 are added here:
- SE10: a native refusal gives the refused text and no file, and the next create shows a card.
- SE11: a seal during the auto audit gives no write and no card.
- SE12: an unwritable auto audit falls to the card without a tier cover, and the shared count stays unspent.
- SE13: the step-list mark.

## Required tests

Classes:
- G: a regression reproducer, red on base 80d775633 by a behaviour assertion. New exports are reached through the gate, the client or a component.
- C: a compatibility guard, which may pass before and after.

Every G row is DESIGNED, NOT DEMONSTRATED.

Fixtures (MC-329):
- Entries come from the real `grantRunEntries` over a reply parsed by `parseRunOpened`.
- The native list uses D's `nativeView`/`stubNativeGrants` (`toolGateFolderGrant.test.ts:701-728`).
- Writes go through the real `FolderClient`, `folderGrantWrite` and the fake.
- Audit goes through the real writer and `clearGrantAudit`.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| E-T5a `gate_skips_card_only_for_create_with_mirror_third_carded` | SE1 | G | base: `h.asked` is 3, expected 1; via is `dialog`, expected `auto-create`×2 | gate rig, n=2 |
| E-T5b `modify_edit_move_carded_and_mirror_unspent` | SE3 | G | base: the later plain create shows a card | n=1, existing `a.txt` |
| E-T5c `runnable_names_and_shebang_carded_mirror_unspent` (`.ps1`, `.lnk`, `#!`) | SE2 | G | same as E-T5b | n=1 |
| E-T5d `auto_first_then_tier_cover_then_card` | SE6, IE9 | G | base: create1 via `run`, expected `auto-create` | limit 1, a "this reply" allowance, n=1 |
| E-T5e `skipped_create_sends_native_auto_dialog_create_does_not` | IE6 | G | base: no `auto` on the wire | wire fields |
| E-T5f `lowered_or_off_mid_run_applies_at_next_create_always_stays` | SE5 | G | base: create1 is covered via `grant`, because `always.changes` is true from the start; expected `auto-create` | `native.views[0].auto` changed, plus `setAutoRemaining` |
| E-T5g `native_refusal_halts_skip_and_tells_model` | SE10, IE12 | G | base: a card, no refused text | `setAutoRemaining(h,0)` with the list unchanged |
| E-T5h `seal_during_auto_audit_refuses_without_write_or_card` (D-T1d pattern, `toolGateFolderGrant.test.ts:862-882`) | SE11, IE10 | G | base: the gate alone asks a card (`h.asked` +1), because the seal hook keyed on `"dec":"auto-create"` never fires | Seal hook on the store write whose bytes contain `"dec":"auto-create"`. (1) The gate alone returns the grant-expired refusal (non-null) with `h.asked` unchanged. (2) `release()`, then the client on the same `args` gives `NOT_APPROVED` and no new `folder_write` |
| E-T5i `unwritable_auto_audit_cards_and_leaves_shared_count_unspent` | SE12, IE9 | G | base: create1 covered via `run` (the throw never fires) | The store write throws only when the bytes contain `"dec":"auto-create"`. Limit 1, n=1, allowance held. Create1: a card with `why: 'audit-unwritable'` and no `covered` entry; the card is answered Deny. Create2 (mirror spent): covered via `run` |
| E-T5j `unarmed_or_repeated_id_entry_never_skips` | IE8 | C | passes before and after | `auto:null` |
| E-T5k `instruction_file_create_carded` | SD4 | C | passes before and after | `AGENTS.md` create |
| E-T5l `client_refuses_hand_recorded_auto_binding_outside_rule` | IE6 (client half) | G | base: the client ignores `auto` and writes; `folder_write` reaches the fake | `recordFolderApproval` with `{...binding, auto:true}` for each of: a Once entry, op replace, `undo` not `keep`, `entry.auto` null. Each gives `NOT_APPROVED` and no wire write |
| E-T6a `auto_create_audit_entry_carries_sub_and_is_cleared` | SE8, IE7 | G | base: no `auto-create` entry | real writer and `clearGrantAudit`; a workspace entry survives |
| E-T6b `approval_log_labels_auto_create` | SE8 | G | base: the text is `""` | viewer rig |
| E-T6c `card_reason_line_per_variant` | SE7 | G | base: no `data-tool-approval-auto-reason` | Gate rig plus prompt render: exists, runnable, no-undo (journal disabled), spent, and runnable after spent (expects `runnable`). No line when unarmed, turned off, or halted. A modify after an off mid-run expects no line, refreshed by `grantAlwaysOf` |
| E-T6d `step_list_labels_auto_create` | SE13 | G | base: no label | `ToolStepList` jsdom |
| E-T7a `manager_auto_control_only_with_create_session_remember` | SE4 | G | base: no control | B rig |
| E-T7b `repick_sends_current_auto_and_none_without_create` | SE9 | G | base: the args lack `auto` | wrapper spies |
| E-T7c `add_sends_auto_only_when_on_and_in_range` | R5 | G | base: no control | 0, 51 and 2.5 are refused |
| E-T7d `auto_lower_and_off_use_fresh_row_keep_allowances` | SE5, R6 | G | base: no control | `endFolderGrantAllowances` spy. Stale-row case: the list widens the rights after render, and narrow receives the fresh rights. Fresh auto already null or lower: nothing is sent |
| E-T8 `entries_from_run_open_reply_carry_auto_count` | IE8 | G | base: `auto` missing | real `openFolderRun` and `grantRunEntries` |
| E-C1 D suites (`toolGateFolderGrant`, `Tier`, `Delete`), `toolAudit`, step storage, the `folderBackend` auto test, localeParity | SD1-SD10 | C | passes before and after | existing |

The implementation hand-back must report the ME19 and ME21 runs against E-T5h and E-T5i.

## Mutants to kill

Scratch only; each mutant breaks one rule.

| Mutant | Killed by |
|---|---|
| ME5: `takeAutoCreate` returns true unconditionally | E-T5a (third create skipped) |
| ME6: auto calls `reserveFolderCover` | E-T5d |
| ME10: `folderGrant` dropped from the auto entry | E-T6a |
| ME11: `grantRunEntries` drops `auto` | E-T8 |
| ME12: re-pick omits `auto` | E-T7b |
| ME13: `takeAutoCreate` does not increment | E-T5a |
| ME14: the `op === 'create'` check removed | E-T5b |
| ME15: the client sends `auto:true` for every create | E-T5e |
| ME16: A7 records the binding without `auto` | E-T5e |
| ME17: `noteAutoCreateLimit` skipped in A3 | E-T5f |
| ME18: no `haltAutoCreate` on `invalid` | E-T5g |
| ME19: A7's `subjectHolds()` removed | E-T5h (the gate returns null; after release the client writes) |
| ME20: `appendAudit` used instead of the awaited write | E-T5i |
| ME21: the `!auditBroken` tier guard removed | E-T5i (create1 covered via `run`; create2 shows a `capReached` card) |
| ME22: the block moved after the tier block | E-T5d |
| ME23: reason precedence swapped (`spent` before `runnable`) | E-T6c (runnable after spent) |
| ME24: the control shown without Create | E-T7a |
| ME25: the auto lower calls `endFolderGrantAllowances` or sends other rights | E-T7d |
| ME26: the client accepts an auto binding for a Once entry, a replace, no-undo or `entry.auto` null (one mutant per clause) | E-T5l |
| ME27: the log label missing | E-T6b |
| ME28: the reason is gated on `entry.auto` instead of `!halted && limit > 0` | E-T6c (halted and off cases) |
| ME29: `grantAlwaysOf` does not note the limit | E-T6c (modify after off) |
| ME30: Lower or Turn off sends the cached row's rights or skips `settle()` | E-T7d (stale-row case) |

## Risks and trade-offs

1. Each auto candidate costs one extra `folder_grants_list` IPC, and a fall-through costs two. Gate 1 advised keeping this (A1).
2. Log-only entries:
   - An `auto-create` entry stays when native then refuses, the seal lands, the file appears or I/O fails. The log is append-only and has no authority, and its label states permission, not an outcome.
   - L4 is carried (`Agents/stages/2293/STAGE_HANDOFF.md:36`; STAGE_HANDOFF-D Known limits): an `auto-create` entry whose append began before the seal may remain after an import clear. This too is log only.
3. Known limitation, `spent` line: a mirror slot taken at A4 is not returned on an audit failure, an args change, a seal or a stop. The line counts allowances used, not files created, so it stays true.
4. Known limitation, stale mirror: on a card with `tier === null` after an off mid-reply, a stale mirror can show a reason line for an entry that is no longer armed. This is display only, and the next create candidate or grant tier read refreshes it.
5. Known limitation, F6 race: a re-pick in another window between `settle()` and the narrow can still turn an auto-only lower into a rights narrow, because native has no expected-rev argument. The existing rights checkbox has the same race.
6. `entry.auto` is optional; absent means no skip.
7. The AR-2 residuals are stated in the manager.
8. 21 keys in 8 locales; the consent statement is long by design.

PC rows owed to stage F #2678. They are not run in E2; carry them in STAGE_HANDOFF-E2.
- R7: auto-create with n=2 plus a `.ps1`: two files are added without a card, then the third create and the `.ps1` each show a card.
- R13: an import clear removes the `auto-create` entries.
- The manager control shows only with Create, and the statement is visible before it is turned on.
- Lower or off mid-reply applies at the next create, and "always" is kept.
- A re-pick keeps n.
- The step-list and approval-log labels.
- Each card reason variant.
- A Session auto ends at reload.

## Premises

- REOPENED on 80d775633:
  - the gate order (`toolAuthorize.ts:612-935`) and `grantAlwaysOf` (`:463-479`);
  - `folderGate.ts:328-332`;
  - `folderTier.ts:145-154`;
  - `grants.rs:636-676, 972-994` and `write.rs:375-384`;
  - the client path (`folderclient.ts:464-556`) and `folderUndo.ts:514-651`;
  - `toolAudit.ts:311-316, 620-623, 681-684, 712-714`;
  - `mcp.ts:441, 460-465`;
  - the step-via cap;
  - the producer and Continue (`utilityConversation.svelte.ts:156-194, 2245-2249, 2616-2629`);
  - `grantRunEntries`;
  - the manager form, rows and `settle` (`:109-157, 126-129`);
  - `FOLDER_UNDO_CAPS` (global);
  - "Token cap" (`en.ts:6579`).
- INHERITED FROM SIZING / STAGE_HANDOFF-E1 and D:
  - native behaviour beyond the lines read;
  - that a repeated id is unarmed;
  - SAF refusing `auto`;
  - the D rig shapes;
  - the BATCH-GRANT 3.9 statement content;
  - the stage F issue number #2678.

## G1-r1 dispositions

- F1, ADDRESSED. E-T5h now follows D-T1d: the gate alone, then release, then the client, with a seal hook keyed on `"dec":"auto-create"`. E-T5i now throws only on the auto entry and asserts that create1 gets an `audit-unwritable` card with no `covered` entry and that create2 is covered via `run`. ME19 and ME21 name these rows, and the implementation hand-back must report both mutant runs.
- F2, ADDRESSED. ME5's site is named (`takeAutoCreate` returns true). E-T6c gains the runnable-after-spent case for ME23. The new client row E-T5l covers ME26 (Once, replace, no-undo, `entry.auto` null).
- F3, ADDRESSED.
  - Every reason is gated on `!halted && limit > 0` (ME28).
  - The stated choice: the mirror is refreshed from the card path's existing list read (A1 and `grantAlwaysOf`, ME29), and the stale-mirror residual on `tier === null` cards is a known limitation (Risk 4).
  - `spent` is reworded as allowances used (Risk 3).
- F4, ADDRESSED. The audit label is now "New file allowed without asking". `autoContinue` covers any Continue after a stop versus the Token cap. `autoUndo` keeps "shared by all folders", and Open item 3 is closed.
- F5, ADDRESSED. L4 is carried in Risk 2. The E-T5f base text now says covered via `grant`. The PC rows owed to #2678 are listed, R7 included.
- F6, ADDRESSED. Lower and Turn off now settle first, re-read the fresh row's rights and send nothing when the fresh auto is already null or lower (E-T7d, ME30). The cross-window race is Risk 5.
- Gate 1's `no-right` note is ADDRESSED in Step 3's wording.
- Advisory A1 (keep the list read) is kept.
- Open item 1 is MC-15510 (maintainer ruling).

## Open items

1. Native `invalid` on an auto write follows MC-15510 (Kind: product ruling; the orchestrator records it). The plan keeps option (a): refuse, halt the entry, ask next time.
2. Which cases show no reason line is a display-only session disposition, per Gate 1. It is not a product question.
3. Closed: the Undo cap is global (Gate 1 F4.3).
4. No location survey is needed. Artifacts: this file only.
