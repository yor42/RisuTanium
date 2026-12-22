STATUS: PLAN READY

# PLAN-D: assistant folders stage D (#2675, closes #2510 and #2722), r4.1 (r4 with the Gate 1 round 3 editorial findings applied)

## Summary
- Tier 2, critical: consent and authority, the persisted grant `always` in the native v2 row, and the audit clear on `.bin`/`.rtb`. Gate 1 and Gate 2 by a fresh `opus-reviewer`.
- TS and Svelte only; no native change. C shipped `folder_grant_always_set`, `folder_grant_always_clear` and `folder_grants_clear_delete_always`; none has a production caller yet (`folderGrants.ts:541/552/564`).
- The mechanism follows DESIGN.md "Stage D" points 1-6, ID1-ID7 and SD1-SD10, mapped to base `55ed364c8`.
- **r4 reconsiders the mechanism (second rejection).** r3 folded the grant seal into the switch's offers-only predicate, so a grant whose subject stopped holding during D's new awaits still got a card. r4 splits the two holds by consequence:
  - the switch stays offers-only (`switchHolds`, unchanged);
  - the subject is a barrier (`subjectHolds`). When it fails, the call is refused through the preview's own `grant-expired` stop, with no card and no binding. One synchronous terminal check sits right before the question.
  - This restores #2292 invariant 3 and CC-7 on every grant path. The offers site returns to base, and the r3 mutant MD12c is gone (see "Mechanism reconsidered").
- r4 answers Gate 1 r2 F1 and E1-E5 and adopts advisories 1-5 (section "Finding dispositions (G1 r2)").
- r4.1 applies Gate 1 r3 (verdict `[EDITORIAL]`): E1-E3 are corrected wording, advisory 1 is adopted (`grantSession` follows `offerAlways`; D-T9d, MD34), and advisory 2 is not adopted (section "Finding dispositions (G1 r3)"). The mechanism is unchanged.
- #2722 is included (MC-15350, scope cut): `folderPhoneNote` drops its false first sentence.
- Size (inferred): 440-600 source lines, 850-1100 test lines, 17 new `en.ts` keys plus 2 value edits, 7 locales.
- Product questions: none.

## Requirements and scope
In scope (DESIGN "Stage D" Goal; MC-14241, MC-14243, MC-14391, MC-14392, MC-14396..14399, MC-14942, MC-14944, MC-14945, MC-14947, MC-12541, MC-13420/13424/13425):
1. A file-changes tier (create, modify, move) and a delete tier on a grant target, each with "this reply" and "always".
2. The saved "always" is the native v2 row (`FolderGrantView.always`), set through the entry's handle. A Session one lives in native memory (MC-14945).
3. Delete is covered only while the device switch is on, stamped with the switch epoch. Switch-off clears grant delete rows natively and ends grant "this reply" delete allowances (MC-14944, MC-14397, MC-14399).
4. One shared per-reply count (MC-14391, MC-14396).
5. Every grant-path audit entry is a grant entry (MC-13420/13424/13425).
6. Offer rules and the not-saved rule (DESIGN F9; SD10).
7. The card names the alias and says "for this assistant", which is true for both Session and Remembered. The manager shows "Saved approvals" lines, each with its own Remove. Removing one ends the "this reply" allowances beside it (MC-14243). A line appears before Narrow, Remove, Choose again and Remove all whenever they end an "always" (MC-14947).
8. #2722 phone folder note (MC-15350).
9. Kept from #2292 (r4): a grant card follows a true `folderGrantSubjectHolds` with no await between that check and the question (`Agents/stages/2292/PLAN.md:311-317, 331`; `folderGate.ts:328-332`).

Out of scope:
- native changes;
- `toolGrants.ts` (DESIGN "Stage D" **Files**: "`toolGrants.ts` is not touched", `Agents/stages/2636/DESIGN.md:428`);
- `folderGrants.ts` and `folderGate.ts` (not listed in DESIGN "Stage D" **Files**);
- `folderApproval.ts`: DESIGN "Stage D" **Files** lists it as a D file (`DESIGN.md:428`), but this plan leaves it untouched by its own choice (r4.1, Gate 1 r3 E3). Following Gate 1 r2 advisory 4, a local `folderTierRightOf` in `folderTier.ts`, pinned to `folderWriteRightOf` by the parity row D-T3c, replaces the import, so `folderTier.ts` stays a type-only leaf;
- the E2 auto-create skip (#2677; the count order of MC-14945 stays with E2);
- schedules (#2679);
- any provider or model check (MC-14640, ID6).

## Mechanism reconsidered (second rejection)
**Structural cause of r2 F1.** r3 put two different rules into one predicate (`coverHolds`):
- the delete switch, whose failure means "a card with no offers";
- the grant subject (seal, assistant deleting), whose failure under CC-7 means "no card and no binding".

r3 then routed both through the offers path. Every r3 site that saw a failed subject only cleared offers, so any of D's new awaits could leave a card for a subject that no longer held.

**Alternatives considered:**
1. *Move the tier's awaits before the preview, so the preview's own check stays last.* Rejected:
   - eligibility needs the previewed binding (`op`, `undo`, `preMode`, the runnable test), which exists only after the preview;
   - it would reorder the root path (SD8);
   - the switch re-read after the cover's audit write must stay after the write.
2. *Pass a barrier callback into `previewFolderWrite`, or return its `grantHolds`.* Rejected: it edits `folderGate.ts` and its result type, and it still needs a check after the tier's last await.
3. *Chosen: two predicates with two consequences, plus one terminal barrier.*
   - `switchHolds` is unchanged byte for byte. It clears offers, as on base.
   - A new `subjectHolds` blocks the cover at the cover sites and the grant at the answers.
   - One synchronous `subjectHolds()` check comes after every await of the tier block and before the question. On failure it refuses through `folderStopDecision({ kind: 'code', code: 'grant-expired' })`, which is exactly the preview's stop (`folderGate.ts:330-331`) and gives `folderChangedContent` (`toolGateFolderGrant.test.ts:503-519, 584-600`).
   - A failed load of the grants module makes `subjectHolds` false, so this refuses too, failing closed as `folderTargetHolds` does (`folderGate.ts:44-54`).

**What it removes:**
- the offers site's grant part (base `:810` stays as is);
- r3's MD12c;
- r3's E5 "base card on module failure" branch (now a refusal).

The awaits themselves stay: the tier needs the limit, the switch and the native row (Gate 1 r2 "Simpler path").

## Approach and stages
One PR, built in this order. Each step keeps the tree green.

### Step 1: scope and eligibility (`folder/folderTier.ts`, `folder/folderDeleteSwitch.ts`)
- **Scope string.** New `folderGrantScope(grant: string): string` in `folderTier.ts`, returning `grant:${grant}`. It is the single definition used by both predicates, `tierBase`, the keys, the stale once-key and the allowance-end helpers.
- **Right of an op (r4, advisory 4: keep the leaf).** New exported `folderTierRightOf(op: FolderBinding['op']): FolderRight` in `folderTier.ts`, an exhaustive four-case map:
  - `create` → `create`; `replace` → `modify`; `move` → `move`; otherwise `delete`;
  - type-only imports of `FolderBinding` and `FolderRight`, so `folderTier.ts` keeps only type imports from the folder modules (`folderTier.ts:1-4`).
  - A parity test (D-T3c) pins it to `folderWriteRightOf` (`folderApproval.ts:212-223`) for all four ops.
- **File-changes predicate.** `folderTierEligible` (`folderTier.ts:99-106`) gains a grant branch. All of these must hold:
  - `target.kind === 'grant'`, with `cap` and `base` both equal to `FOLDER_TIER_KEY`;
  - `entry.duration !== 'once'` (MC-14391; a second guard beside `folderGrantUndoMode`, `folderApproval.ts:226`);
  - `entry.rights.includes(folderTierRightOf(binding.op))`;
  - `binding.undo === 'keep'` and `!folderRunnable(binding)`;
  - `ceilingAllows(toolLoop, {cap, url: FOLDER_TIER_URL, ws: folderGrantScope(entry.grant)})`.

  The root branch is unchanged byte for byte.
- **Delete predicate (G1).** `folderDeleteEligible` (`folderDeleteSwitch.ts:200-207`) gets a grant branch: Once excluded, `rights.includes('delete')`, `binding.op === 'delete'`, `undo === 'keep'`, `!folderRunnable(binding)`, and the ceiling on the grant scope.
  - The root branch keeps its "no runnable rule", and so does `folderDeleteSwitch.test.ts:238`. Its doc comment gains one sentence naming the grant difference.
- **Keys.** `folderTierAllowanceKey(scope)` and `folderDeleteAllowanceKey(scope)` (`folderTier.ts:34`, `folderDeleteSwitch.ts:48`) are reused unchanged with the scope string.
  - Every grant allowance therefore sits under `FOLDER_TIER_URL` and its class.
  - `endFolderDeleteCover` (`folderDeleteSwitch.ts:104-107`) ends grant delete allowances too.
- **Allowance end for one grant.** New exported `endFolderGrantAllowances(grant: string, slot?: FolderTierSlot): void` in `folderDeleteSwitch.ts`.
  - It calls `endAllowancesFor` on the tier key and/or the delete key of `folderGrantScope(grant)` (`toolAllowance.svelte.ts:74-77`). It is synchronous.
  - This mirrors `revokeToolGrant` (`toolGrants.ts:520-529`).
- **Saved-row helper.** New pure `grantAlwaysState(view, entry, slot, right, epoch): 'active' | 'stale' | 'none'` in `folderTier.ts`. It takes a type-only import of `FolderGrantView`.
  - `none` when the view is missing, its subject differs from `entry.sub`, either duration is Once, `state !== 'ok'`, or `view.rights` lacks `right` (ID1).
  - Changes slot: `always.changes` gives `active`; otherwise `none`.
  - Delete slot: `null` gives `none`, the same epoch gives `active`, any other epoch gives `stale`.

### Step 2: gate wiring (`toolAuthorize.ts`)
- **Tier base.** `tierBase` (`:643-645`) accepts both targets: `ws` is `folderTarget.folder.workspaceId` for a root and `folderGrantScope(entry.grant)` for a grant.
  - The tier object (`:646`) gains `grant: ToolLoopGrantEntry | null` and `audit: FolderGrantAudit | undefined` (`folderGrantAuditOf(info.toolLoop, folderTarget)`).
  - `const tierSubject = tier?.grant?.sub ?? null` is taken once, right after the tier is chosen (`:647-653`) and before the tier's first await. It stays set even if `tier` later becomes null (switch read off, module failure).
- **The grants module (r4).** On a grant tier, the first await of the tier block loads `./folder/folderGrants` (dynamic import, as `folderGate.ts:44-54`) inside `try`/`catch` into `let grantRule: typeof import(...) | null`.
  - It is the only source of `folderGrantSubjectHolds`, `listFolderGrants` and `setFolderGrantAlways` in the gate.
  - On failure, `grantRule = null` and `tier = null`; the terminal barrier then refuses the call. Nothing throws out of `decideToolCall`.
- **Two predicates (r4, replacing r3's `coverHolds`):**
  - `switchHolds` (`:660`) is unchanged.
  - New `subjectHolds = (): boolean => tierSubject === null || (grantRule !== null && callNeverThrows(() => grantRule.folderGrantSubjectHolds(tierSubject)))`.
    - It is synchronous and never throws: a missing module or a throwing rule gives false (r2 E3).
    - For a root, it is constantly true.
- **Use sites:**
  - (a) Cover check (`:694`): `if(!switchHolds() || !subjectHolds() || !ceilingAllows(...)) tierOffers = false`.
  - (b) Post-audit re-check (`:720`): `if(stillOn && switchHolds() && subjectHolds())` records and runs. Otherwise `tierOffers = false` and the call falls through to the terminal barrier, which refuses a failed subject.
  - (c) `offers` (`:810`): **unchanged** (`switchHolds()` only). A failed subject never reaches the card.
  - (d) Answers (`:901`): `tierHolds = switchHolds() && subjectHolds()`.
  - (e) Stale entry (r2 E2): `row === 'stale' && subjectHolds()`. For a root this is unconditional, as on base (`:680-687`).
- **Terminal barrier (r4, F1).** Immediately after the existing synchronous argument comparison that precedes the question (`folderArgsJson(args) !== folderPlan.binding.argsJson`), and before the run label, `onUserWait` and `askToolApproval`/`askApprover`:
  - `if(folderPlan?.ok && tierSubject !== null && !subjectHolds()) return folderStopDecision({ kind: 'code', code: 'grant-expired' }, name, cap)`.
  - It is keyed on `tierSubject`, not on `tier`, so a grant delete whose switch read off (or whose module failed) is still barred after the tier's awaits.
  - For a grant call that chose no tier (Once, ineligible), nothing awaits between the preview's own check (`folderGate.ts:330-331`) and the question (Gate 1 r2 "Base state"), so the preview's check stays the last one.
  - Code comment (invariant, no line numbers): "A grant card follows a true subject check with no await between it and the question: the preview's when the gate added no await, this one when the tier block ran."
- **Unchanged reads.** The limit and switch reads (`:664-676`) and the switch generation checks (`:657-660`) stay.
- **Saved lookup** (`:679`):
  - A root keeps `lookupFolderTierGrant`.
  - A grant calls `grantRule.listFolderGrants()` inside `try`/`catch` (G7). A rejection or an error result gives `none` with `store = null`, never a throw.
  - On success, it finds the view by `id === entry.grant` and runs `grantAlwaysState` with slot `changes` for `FOLDER_TIER_KEY` (else `delete`), right `folderTierRightOf(binding.op)` and epoch `tierEpoch`.
  - There is no in-memory shortcut: `ToolLoopGrantEntry` carries no `always` (`toolLoop.ts:163-173`).
- **Stale entry** (`:680-687`): gated as (e). The once-key is `${tier.ws}\n${url}\n${tier.slot}\nstale`, so for a grant it is per grant (MD8). The entry passes `folderGrant: tier.audit` (MD7b).
- **Cover** (`:688-728`). The order is unchanged:
  1. compare the arguments;
  2. site (a);
  3. `reserveFolderCover`;
  4. write the awaited audit entry (`:700`, now with `folderGrant: tier.audit`);
  5. re-read the epoch;
  6. compare the arguments again;
  7. site (b);
  8. `recordFolderApproval`.
- **Offers** (`:807-820`):
  - `offers` is unchanged.
  - `offerAlways = offers && toolGrantsOffered() && alwaysOfferable`.
    - `alwaysOfferable` is true for a root and for a Session grant.
    - For a Remembered grant it is true only when the listed store is `loaded` or `missing`. A failed or rejected list is not offerable.
  - `offerRun` is unchanged.
- **Grant card fields (r4, advisories 2 and 3):**
  - every grant folder card (offers or not) carries `grantFolder: escapeBidiControls(entry.alias)` (`escapeBidiControls` is already imported, `toolAuthorize.ts:5`);
  - `grantSession: true` is added only when `offerAlways` is true and the entry is Session (r4.1, Gate 1 r3 advisory 1). The Session line speaks of "this always", so it follows the Always button: during a restore's tool-grants seal (`toolGrants.ts:612`) `toolGrantsOffered()` is false while a changes tier's `switchHolds()` stays true (`toolAuthorize.ts:660`), so `offers` can be true with `offerAlways` false.
- **Answers** (`:893-927`):
  - `run`: `grantAllowance(tier.loop, tier.key, tier.audit)` when `tierHolds`.
  - `always` on a grant, when `tierHolds`, calls `grantRule.setFolderGrantAlways(entry.sub, entry.handle, 'changes' | 'delete', deleteTier ? tierEpoch : undefined)`, never `addFolderTierGrant`:
    - `ok && kept`: saved. A delete re-reads the switch. If the epoch moved, call `endFolderDeleteCover()` and answer `once`; the row is not cleared and stays inert (MC-14399), as on the root path (`:914-918`).
    - `ok && !kept` (unreachable natively, `grants.rs:1008-1057`), or any refusal other than `grant-expired`: `queueNotice(language.alerts.workspaceToolGrantNotSaved)` and answer `once`.
    - `grant-expired` (this includes the seal, which `gatedCall` maps to `EXPIRED`, `folderGrants.ts:75, 311-314, 407-427`): save nothing, answer `once`, no notice.
    - The stop check and the re-check of the arguments after the await (`:920-926`) stay.
  - A root keeps `addFolderTierGrant`.
  - A subject that fails while the card is open (site d) answers `once`, as base does for any grant card. The client barrier (`folderclient.ts:583-586`) then refuses the write. Gate 1 r2 F1 point 4 keeps this out of the terminal window.

### Step 3: the allowance-end entry (`toolAllowance.svelte.ts`)
- `HeldAllowance` (`:18`) gains an optional `folderGrant?: FolderGrantAudit` (a type import from `./toolAudit`).
- `grantAllowance(state, key, folderGrant?)` (`:53`) stores it.
- `endAllowance` (`:86-105`) passes it to `appendAudit`, so `buildSkeleton` writes `sub/gr/rt/dur` and `ws:null` (`toolAudit.ts:293,311-316`).
- Workspace callers are unchanged.

### Step 4: switch-off (`folderDeleteSwitch.ts:145-151`)
- **Desktop check.** A new static import of `isDesktopTransport` from `../../../storage/tauriByteTransport`, which imports nothing under `process/mcp` (Gate 1 r2 checked). `folderBackend.ts:2` already imports it.
- **New private `clearGrantDeleteRows(): Promise<boolean>`.** It never throws.
  - Off desktop, it returns true without loading `folderGrants`.
  - Otherwise it imports `./folderGrants` dynamically and calls `clearFolderGrantsDeleteAlways()`.
    - It returns true for `ok && kept` and for `code === 'folder-unsupported'`.
    - It returns false for any other result and for a throw.
- **The off branch** returns `saved && removed && cleared`, with the clear after `takeBackDeleteRows()`. `noteFolderDeleteSwitchOff()` still runs first, synchronously.
- **Turn-on** adds no native clear: old-epoch rows are inert (MC-14399).
- **Restore and import** are unchanged.
- **Fixture.** `defaultFolderReply` (`folder/tests/folderWire.ts:37-53`) gains `case 'folder_grants_clear_delete_always': return { kept: true }`, the native `KeptReply` (`grants.rs:724-726`; `commands.rs:989-991`; MC-329).
  - T5, T6b and T16 in `toolGateFolderDelete.test.ts` keep every assertion byte-identical.
  - `folderGrantsV2.test.ts` uses its own `replies` map (`:45`), so the new default does not reach it.

### Step 5: the card (`toolApproval.ts`, `alert.ts`, `ToolApprovalPrompt.svelte`)
- Both the inline `view?` type (`toolApproval.ts:23-39`) and `ToolApprovalView` (`alert.ts:62-89`) gain `grantFolder?: string` and `grantSession?: boolean`, documented as display-only. The gate escapes `grantFolder` with `escapeBidiControls`.
- When `grantFolder` is set, the card renders `data-tool-approval-grant-folder` with `{toolApprovalGrantFolder} <bdi>{grantFolder}</bdi>`, on every grant card.
- When `grantFolder` is set:
  - `runLabel` (`ToolApprovalPrompt.svelte:41-46`) uses `toolApprovalAllowRunGrantChanges` for `folder-write` and `toolApprovalAllowRunGrantDeletes` for `folder-delete` (r4, advisory 1);
  - `alwaysLabel` (`:49-53`) and `changesNote` (`:54`) use the grant keys.
- When `grantSession` is also true, the card adds `data-tool-approval-grant-session` with `toolApprovalGrantSessionNote` after the note.
- No `data-part`, so nothing needs registering.

### Step 6: the manager (`ManagerAssistantFolders.svelte`)
- **Which approvals show.** On mount and on every `settle()`, read `readFolderDeleteSwitch()` into `deleteEpoch`. Per row:
  - `savedChanges = row.always.changes`;
  - `savedDeletes = row.always.delete !== null && row.always.delete === deleteEpoch`.

  An inert stale row is not shown.
- **The Saved approvals block.** After `<ManagerFolderUndo>`, when either flag holds: `<div data-part="manager-folder-saved">` with the label `savedApprovals` and one line per slot.
  - Each line has its own Remove: `id="{uid}-saved-remove-{row.id}-{slot}"`, with `aria-label` `removeSavedChangesFor(alias)` or `removeSavedDeletesFor(alias)`.
  - `removeSaved(row, slot)`:
    1. `endFolderGrantAllowances(row.id, slot)`, synchronously, before the native call (MC-14243);
    2. `clearFolderGrantAlways(row.id, slot)`. Ok and kept announces `announceSavedRemoved`; ok and not kept shows `savedRemovedNotKept`; a refusal shows `grantRefusalText(code)`;
    3. `settle()`.
- **Focus after `removeSaved`.** The other slot's saved Remove of the same row if rendered; otherwise the row's alias (`aliasId(row.id)`, `tabindex="-1"`).
- **Allowances end on every action that ends a handle.** Each runs synchronously, right before its native call:
  - `narrow`: `endFolderGrantAllowances(row.id)`, before `narrowFolderGrant`;
  - `remove`: the same, before `revokeFolderGrant`;
  - `removeAll`: for each `rows` id, before `revokeFolderGrantsOfSubject`;
  - `submit` when `current.replaces !== null`: for the replaced id, before `createFolderGrant`;
  - **`removeAllSaved` (r4, E4 and advisory 5):** for every grant id in `folderGrantsSnapshot()` when it is `ready` (every subject's rows, `assistantFolders.svelte.ts:11-12, 33-35`), before `revokeAllFolderGrants`. With a snapshot that is not `ready`, nothing is ended; see Risks for why that is display-only.

  A refused native call still leaves the allowance ended, which fails closed.
- **The line before an action.** When the row has a shown saved approval, `<p id="{uid}-always-line-{row.id}" data-part="manager-folder-always-line">{endsAlways}</p>` sits beside G's undo line (`:329-331`). Its id joins `aria-describedby` on:
  - Remove (`:345`), space-separated with the undo-line id;
  - Choose again (`:333`) (G6);
  - the Change access toggle (`:334-344`) and each rights checkbox (`:354-363`), with its reason id.

  The footer adds `{uid}-always-line-all` (`removeAllEndsAlways`, same part) when any row has one, and Remove all's `aria-describedby` (`:445`) lists it.
- **Theme parts.** Register `manager-folder-saved` and `manager-folder-always-line` in `MANAGER_PART_NAMES` (`themePack/areaParts.ts:161`). Register `manager-folder-saved` in `MANAGER_REACH` (`themePack/registries/manager.ts:21`), because it holds buttons. Never edit `src/styles.css`. No theme-pack invariant or guard is added (MC-3638).

### Step 7: copy (`src/lang/*`)
The keys and value edits are listed under "Copy". The translator writes ko, cn, zh-Hant, vi, de, es and ja (MC-058), and localeParity must pass.

## Expected files
- **Source:**
  - `src/ts/process/mcp/toolAuthorize.ts`, `toolApproval.ts`, `toolAllowance.svelte.ts`;
  - `folder/folderTier.ts`, `folder/folderDeleteSwitch.ts`;
  - `src/ts/alert.ts`;
  - `src/lib/Others/ToolApprovalPrompt.svelte`, `src/lib/Manager/ManagerAssistantFolders.svelte`;
  - `src/ts/themePack/areaParts.ts`, `src/ts/themePack/registries/manager.ts`;
  - `src/lang/{en,ko,cn,zh-Hant,vi,de,es,ja}.ts`.
- **Test fixture:** `src/ts/process/mcp/folder/tests/folderWire.ts`, with one `case` in `defaultFolderReply`.
- **Tests:**
  - `src/ts/process/mcp/tests/toolGateFolderGrant.test.ts`;
  - `src/ts/process/mcp/tests/toolGateFolderDelete.test.ts` (new D-T5d desktop rows only);
  - `src/ts/process/mcp/tests/toolGateFolderTier.test.ts` (r4: new root guard D-C2 only);
  - `folder/tests/folderTier.test.ts`, `folder/tests/folderDeleteSwitch.test.ts`;
  - `tests/toolAllowance.test.ts`, `tests/toolAuditStore.test.ts` (or the grant gate file);
  - `src/lib/Others/tests/toolApprovalFileChanges.svelte.test.ts`, `toolApprovalFileDeletes.svelte.test.ts`;
  - `src/lib/Manager/ManagerAssistantFolders.svelte.test.ts`.
- **Records:** `Agents/mc/folderD.md`, `Agents/stages/2636/STAGE_HANDOFF-D.md`.
- **Not touched:** `toolGrants.ts`, `folderGrants.ts`, `folderGate.ts`, `folderApproval.ts`, `folderConsent.ts`, `folderWriteFake.ts`, `folderUndoRig.ts`, `assistantFolders.svelte.ts`, every native file, `src/styles.css`.
- **Line endings:** every file above is LF (`git ls-files --eol` at `55ed364c8`; r3 re-checked four of them). The coder re-checks `toolGateFolderTier.test.ts` before editing.

## Copy (ui-copy.md; final wording at Gate 2's per-string review)
**17 new keys and 2 value edits** (r4: +2 run labels).

Top-level `en.ts`, the toolApproval block (`:4759-4765`), 8 keys:
- `toolApprovalGrantFolder`: "Folder:"
- `toolApprovalAllowRunGrantChanges` (r4): "Allow file changes in this folder for this reply"
- `toolApprovalAllowRunGrantDeletes` (r4): "Allow file deletes in this folder for this reply"
- `toolApprovalAllowAlwaysGrantChanges`: "Always allow file changes in this folder for this assistant"
- `toolApprovalAllowAlwaysGrantDeletes`: "Always allow file deletes in this folder for this assistant"
- `toolApprovalGrantChangesNote(limit)`: as `toolApprovalFileChangesNote`, with the last sentence `"Always" covers this folder for this assistant until you remove it, change the folder's access, or choose the folder again.`
- `toolApprovalGrantDeletesNote(limit)`: as `toolApprovalFileDeletesNote`, with two differences:
  - the "still ask" sentence reads `Runnable files, files over 5 MB, instruction files and deletes without an Undo copy still ask.` (G1);
  - the last sentence reads `"Always" covers this folder for this assistant until you remove it, change the folder's access, turn off file deletes, or choose the folder again.`
- `toolApprovalGrantSessionNote`: `Session access ends when the app restarts or its window reloads, and this "always" ends with it.` It shows only for a Session grant (MC-14945; `grants.rs:1248-1255`; `helpSession`, `en.ts:6910`).

`utility.manager.folders` (`:6908-6987`), 9 keys:
- `savedApprovals`: "Saved approvals"
- `savedChanges`: "File changes are always allowed"
- `savedDeletes`: "File deletes are always allowed"
- `removeSavedChangesFor(name)`: `Remove saved approval for file changes: ${name}`
- `removeSavedDeletesFor(name)`: `Remove saved approval for file deletes: ${name}` (label-in-name: every locale's label contains its own visible `remove` word)
- `savedRemovedNotKept`: "Approval removed for now, but it could not be saved and may come back after the app restarts."
- `announceSavedRemoved`: "Saved approval removed."
- `endsAlways` (G6): "Choosing this folder again, changing its access or removing it also removes its saved approvals."
- `removeAllEndsAlways`: "Removing these folders also removes their saved approvals."

Value edits (2):
- `toolGrants.deleteSwitchLabel` (`:7971`) becomes `Offer "this reply" and "always" for file deletes in workspace and assistant folders` (MC-14944).
- `utility.workspaces.folderPhoneNote` (`:7433`, #2722) drops "Assistants can only read this folder." and keeps the other two sentences. It is pinned by reference (`WorkspaceFolderSection.svelte.test.ts:174`).

Reused unchanged: `alerts.workspaceToolGrantNotSaved`.

## Invariants and compatibility
- **#2292 invariant 3 and CC-7 (r4).** A grant card follows a true `folderGrantSubjectHolds`, with nothing awaited between that check and the question. When the gate adds no await, the check is the preview's; when the tier block ran, it is the terminal barrier.
  - A grant whose subject stopped holding during the preview or the tier gets no card and no binding. The refusal is the preview's `grant-expired` text, `folderChangedContent`.
  - The rule's wording is now "after the gate's last await" instead of "after the preview's last native call". This is stricter and covers the same cases.
- **ID1:** a cover needs a live grant whose current row has the needed right and slot.
  - The preview's native handle check proves the grant is live, and the list shows the slot.
  - A narrow or re-pick bumps rev and clears `always`; a revoke removes the row.
  - "This reply" and "always" also need `subjectHolds` at the cover sites and at the answers.
  - The list is not a freshness proof (see Risks, G8).
- **ID2:** never Once. Guarded by the predicates, `grantAlwaysState` and native `invalid`.
- **ID3:** the scopes never answer for each other.
  - A `ToolLoopState` is a workspace run or a grant run (`folderApproval.ts:141-143`).
  - Keys carry `grant:<id>`.
  - The saved lookup is native for a grant and `toolGrants` for a root.
  - The ceiling sees the scope.
- **ID4:** one count per state (`folderTier.ts:112-125`), shared by both slots and every grant of the run.
- **ID5:** a delete is covered only at `tierEpoch`, which is read before the cover and again after its entry. Switch-off and turn-on end class allowances, and switch-off clears native delete slots.
- **ID6:** no provider or model check anywhere (MC-14640).
- **ID7 (r4, E1 corrected):** every grant-path entry carries `folderGrant`: covered, stale, allowance-end, refusal and dialog entries.
  - A cover entry and a stale entry are appended only after a true `subjectHolds()`, taken synchronously before the append.
  - Entries written around an import clear fall under accepted limitation **L4** (`Agents/stages/2293/STAGE_HANDOFF.md:36`): "Grant audit entries recorded after the clear by a call already past its barrier, or caused by the seal, remain (log only, no authority)". These are refusal entries caused by the seal, and a cover entry whose append began before the seal.
  - D adds one member to that class: the allowance-end `revoked` entry of a grant "this reply" granted between the clear's allowance-epoch bump (`toolGrants.ts:609`) and its grant seal (`folderConsent.ts:688`), when the run ends after the grant-history step.
  - That entry is log only. The seal refuses the next call and the native grants are revoked, so L4's invariant (no authority) holds. No L4 reopen trigger fires.
- **MC-14243:** removing a saved approval, narrowing, removing, re-picking, Remove all, and (for a `ready` snapshot) Remove all saved end the "this reply" allowances of the grants concerned in every run.
- **SD8:** root branches keep their code paths.
  - `switchHolds`, the offers site, the stale entry, `lookupFolderTierGrant` and `addFolderTierGrant` are unchanged for a root.
  - `subjectHolds` is constantly true for a root, and the terminal barrier never fires for one (`tierSubject === null`).
  - The root delete keeps no runnable rule.
- **`.bin`/`.rtb` (MC-175/223/350):** no format change.
  - The folder-links clear revokes grant rows, and the tool-approvals clear writes the switch off (`deviceConsentClear.ts:36-42`).
  - D's grant entries carry `sub`, so the grant-history step removes them, except the L4 residuals above.
  - The native file stays v2 (C), and a row with an old epoch stays inert.

## Acceptance scenarios
SD1-SD10 as in DESIGN (SD4 covers both slots: runnable deletes on a grant get a card), plus:
- **SD11:** ending a grant "this reply" writes a grant entry, and the clear removes it.
- **SD12 (r4):** a seal taken, or the assistant marked deleting, after the preview and before the question gives no cover, no card, no binding, no stale entry and no held or saved approval. The call is refused with `folderChangedContent`. The windows are:
  - during the tier's limit or switch read, including when the switch reads off;
  - during the lookup, with or without a live allowance;
  - during the cover's audit write.
- **SD12b:** a seal taken while the card is open gives no held or saved approval; the answer is `once` (the client barrier refuses the write).
- **SD13:** switch-off reports failure when the native clear is not kept or fails, and success off desktop without loading the grants module.
- **SD14:** every grant card names the alias (bidi-escaped). An offering card uses the grant labels and notes, including the grant-scoped "this reply" labels. The Session line shows only for a Session grant whose card offers "always" (r4.1). A workspace card is unchanged.
- **SD15:** a removed saved approval, and a narrowed, removed, replaced or Remove-all-saved grant (snapshot `ready`), leave no live "this reply" allowance for that grant. Focus lands on a named element.
- **SD16 (r4, E2):** a root's stale entry is written whenever its row is stale, as on base, even when the switch generation moved during the lookup.

## Required tests
Class G is a new-rule guard (DESIGN legend).
- On base `55ed364c8`, each G test is expected to fail because the grant tier does not exist: a grant change or delete gets a plain card, the list is never called, and a `run` or `always` answer is denied (`toolAuthorize.ts:887`).
- These are not reproducers of r2 F1: F1 is a defect of a plan, not of base. Its killers are the mutants MD26 and MD27, run on the implementation.
- Every G row is DESIGNED, NOT DEMONSTRATED until the coder shows it red on base or on its mutant.
- **Rig resets (G10),** in `beforeEach` of every touched suite:
  - `resetToolAuditForTests()`;
  - `resetFolderDeleteSwitchForTests()` (not in the grant gate rig's `beforeEach` today, `toolGateFolderGrant.test.ts:122-143`);
  - `resetToolGrantsForTests()`;
  - a fresh `ToolLoopState` per test;
  - distinct grant ids per test.
- **List stub (MC-329).** `folder_grants_list` is answered with the native `ListReply` shape (`grants.rs:736`: `{ grants: [view...], store }`), each view built as the native view (`id`, `subject`, `label`, `canon`, `rights`, `duration`, `state`, `at`, `name`, `auto`, `always: { changes, delete }`, as `utilityGrantRun.svelte.test.ts:94`).
  - Without a stub, the default `{}` parses as `IO` (`folderGrants.ts:171-175`): `none` and not offerable. That is what the existing eligible rows (`toolGateFolderGrant.test.ts:454`) now see, and they answer `once`.
- **Barrier hooks.** A seal is taken with `takeSeal()` (`toolGateFolderGrant.test.ts:67`), and deleting is marked with `markAssistantDeleting` (`:54`). Each is called from inside a wrapped reply or read:
  - the `folder_grants_list` reply (as `park`, `:695-710`);
  - the byte-store fake's read of the change-limit or switch key;
  - its write of the audit file.

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| D-T1a `grant_this_reply_covers_only_that_grant` | SD1, ID3 | G | base: the `run` answer is denied, so the second create in `a` gets a card | grant gate rig: `createRig`, `grantLoop(entry('a',..,{grant:A}), entry('b',..,{grant:B}))`, list stub with both views |
| D-T1b `ceiling_sees_grant_scope` | ID3 | G | base: the ceiling is never asked on a grant | same rig; `authorityCeiling` records the requests (ws `grant:A`), then says no |
| D-T1c `grant_seal_during_lookup_with_allowance_refuses` (r4) | SD12 | G | base: no list call, so the seal is never taken and a card is asked; red. Red on **MD12a** (a `covered` entry is written and a count is spent; the call is still refused at site (b) and by the terminal barrier, so it does not run; the row's "no `covered` entry" and "two more calls are covered" assertions are the ones that fail) and on **MD26** (a card is asked) | A `run` answer comes first. The next change call's list reply takes the seal. Assert: result text `folderChangedContent('folder_write')`, `h.asked` length unchanged, no `covered` entry, no `folder_write` on the wire. After release, with limit 2, two more calls are covered (no count was spent) |
| D-T1d `grant_seal_during_cover_audit_write_refuses` (r4) | SD12 | G | base: as D-T1c. Red on **MD12b** (the call runs via `goVia`) and **MD26** | A `run` answer comes first. The next call is covered; the byte-store fake takes the seal when it receives the audit write (for a delete, alternatively on the second switch read). Assert: `folderChangedContent` and no new `h.asked`. Then call `release()` first, as the existing `(NR)` row does (`toolGateFolderGrant.test.ts:584-600`), and assert `client('folder_write', args, loop)` is `NOT_APPROVED` (no binding) and no wire write. While the seal is held the client refuses with a `grant-expired` tag before it looks at any binding (`folderclient.ts:583-586`), so checking before the release would test the wrong refusal (r4.1, Gate 1 r3 E2). The `covered` entry may exist (L4) |
| D-T1e `grant_seal_while_card_open` | SD12b | G | base: `run` denied anyway. The **`run` row** is red on **MD12d** (the allowance is granted; after release `hasAllowance` is true). The **`always` row** is a compatibility guard: under MD12d the set is refused as `grant-expired` and answered `once`, so it passes before and after | `h.onAsk` takes the seal. `run`: audited `once`; after release, `hasAllowance(loop, key)` is false. `always`: audited `once`, no `folder_grant_always_set` on the wire, no notice |
| D-T1f `grant_seal_during_first_call_list_refuses` (r4) | SD12, E2 | G | base: as D-T1c. (i) Red on **MD26**. (ii) Red on **MD23** (an `expired` entry) and MD26 | (i) A fresh loop and a Session entry with write rights; the first change call's list reply takes the seal and returns the view with `always.changes:false`. Assert: `folderChangedContent`, `h.asked` length 0, no audit entry other than the refusal's. (ii) The same for a delete with the switch on at E2 and the view's `always.delete` at E1 (stale). Assert: no `expired` entry for that tool, `h.asked` length 0 |
| D-T1g `subject_deleting_during_list_refuses` (r4, F1 point 5) | SD12 | G | base: as D-T1c. Red on **MD26** | Session entry; the list reply calls `markAssistantDeleting('asst1')`. Assert: `folderChangedContent`, `h.asked` length 0; after `clearAssistantDeleting`, the client write is `NOT_APPROVED` (as `:503-519`) |
| D-T1h `seal_during_switch_read_off_refuses` (r4) | SD12 | G | base: a card is asked for the grant delete; red. Red on **MD27** (barrier keyed on `tier !== null`) and **MD26** | Grant delete with `delete` rights, Session; the switch file holds off; the byte-store fake's read of the change-limit key takes the seal. `tier` becomes null at the switch read, `tierSubject` stays set. Assert: `folderChangedContent`, `h.asked` length 0 |
| D-T2a `saved_always_honoured_then_gone_after_narrow_repick_revoke` | SD2, ID1 | G | base: a card despite `always.changes` | the list stub swaps views: set; cleared (narrow or re-pick); row gone (revoke); state not `ok`; right missing; another subject |
| D-T2b `session_always_from_memory` | SD2 | G | base: a card | a Session view with `always.changes` |
| D-T2c `always_answer_sets_native_row` | SD2 | G | base: `always` denied | `folder_grant_always_set` gets `{handle, slot:'changes'}` with no epoch; no `consent/tool-grants` key is written |
| D-T3a `once_never_covered` | SD3, ID2, SD14 | G | base: false for a grant anyway; red only on MD1 at predicate level. Gate row red on **MD31** | grant entries in `folderTier.test.ts` and `folderDeleteSwitch.test.ts`. Gate-level Once card: no offers, and `view.grantFolder` equals the alias (r4, advisory 3) |
| D-T3b `runnable_and_no_undo_copy_carded` (per slot) | SD4 | G | base: false for a grant anyway; each case is red on its mutant | Changes slot: `x.sh`, `#!` bytes, exec `preMode`, `undo:'no-copy'`, `instruction-write`, missing right. Delete slot: `x.sh`, exec `preMode`, `undo:'no-copy'`, instruction file, missing `delete`. Each is false; the matching clean binding is true. Gate level: a grant delete of `x.sh` gets a card with no offers and with `grantFolder` |
| D-T3c `tier_right_of_matches_write_right_of` (r4, advisory 4) | ID1 | G | base: `folderTierRightOf` does not exist (that is a missing export, so the row is not a reproducer); red on **MD33** | `folderTier.test.ts`: for each of `create`, `replace`, `move`, `delete`, `folderTierRightOf(op) === folderWriteRightOf(op)`; plus a binding `op:'create'` on an entry with only `modify` is not eligible |
| D-T4 `count_shared_across_slots_and_grants` | SD5, ID4 | G | base: no cover at all | One grant run: A (write+delete) and B (write, Remembered, `always.changes`); limit 2; switch on. Sequence: change A gets a card, answered `run`; change A covered (1); delete A gets a card, answered `run`; delete A covered (2); change B gets a card with `capReached: 2` and `grantFolder` set. A `run` answer reserves nothing |
| D-T5a `grant_delete_cover_needs_switch_epoch` | SD6, ID5 | G | base: a card | the switch file in `h.store` at E1 or E2; the view's `always.delete` at E1 |
| D-T5b `switch_off_clears_grant_delete_rows_and_ends_this_reply` | SD6 | G | base: no `folder_grants_clear_delete_always` call. MD10: the last call is covered. MD24: no clear call | `run` on a grant delete; `hasAllowance(loop, folderDeleteAllowanceKey(folderGrantScope(A)))` is true. `setFolderDeleteSwitch(false)`: the wire records the clear (default `{kept:true}`), and the same check is false. `setFolderDeleteSwitch(true)` (E2, the list's `always.delete` null): the next grant delete gets a card |
| D-T5c `off_on_needs_fresh_always` | SD6 | G | base: `always` denied | the `always` answer sends epoch E1; off, then on, gives E2; the list still says E1 (the clear failed): a card |
| D-T5d `switch_off_reports_native_clear` | SD13 | G | base: true despite `kept:false` (no clear is sent) | **Desktop rows** in `toolGateFolderDelete.test.ts` (windows wire, store2): `{kept:false}` gives false; `new RejectWith('io')` gives false; the default `{kept:true}` gives true with exactly one clear call. **Off-desktop row** in `folderDeleteSwitch.test.ts` (no wire): true, and `folderGrants` never loaded (`vi.doMock('../folderGrants', ...)` with a factory that records its call) |
| D-T6 `always_line_on_narrow_and_remove` | SD7 | G | base: no saved block and no line | B rig: `grant('g1',{always})`, a mocked `clearFolderGrantAlways` and switch read. Checks: the lines; the per-slot Remove arguments; the `kept:false` notice; `aria-describedby` on a checkbox, Change access, Choose again, Remove and Remove all; nothing without `always`; a stale delete epoch not shown |
| D-T6b `removal_ends_this_reply_and_moves_focus` | SD15, MC-14243 | G | base: no saved Remove button and no allowance end | The same B rig with the real `toolAllowance.svelte`, `grantAllowance(loop, folderTierAllowanceKey(folderGrantScope('g1')))` and the delete key. (i) Saved Remove `changes`: the changes key ends and the delete key stays; focus is on the delete slot's saved Remove. (ii) Then saved Remove `delete`: that key ends; focus is on the alias. (iii) Remove, Narrow and Choose again with a replace: each ends both keys of that grant before its mocked native call (asserted inside the mock) and leaves another grant's keys live. **(iv) r4:** Remove all saved with a `ready` snapshot holding `g1` (this assistant) and `g9` (another subject): inside the mocked `revokeAllFolderGrants`, both grants' keys are already ended |
| D-T7a `grant_cover_and_stale_entries_carry_sub_and_are_cleared` | SD9, ID7 | G | base: no grant cover entry | the real audit writer (`auditOf`, `flushAudit`), then `clearGrantAudit()`; a workspace entry stays |
| D-T7b `stale_once_key_is_grant_scope` | ID7 | G | base: no stale entry on a grant | two grants with stale delete epochs give two entries; repeats add none |
| D-T7c `grant_this_reply_end_entry_is_cleared` (r4, advisory 5) | SD11 | G | base: `run` denied, no allowance | `endAllowance(loop)`, then `await vi.waitFor(...)` until the `revoked` entry is pending in the audit writer (the append runs after a dynamic import, `toolAllowance.svelte.ts:100`), then `flushAudit()`. The entry has `sub` and `ws:null`; the clear removes it |
| D-T7d `every_grant_path_entry_is_a_grant_entry` | ID7, SD9 | G | base: the `run`, `always`, cover, stale and End decisions do not exist for a grant. Red on MD7a/b and MD11 | One grant run through: card `once`, deny, `run`, `always`, cover, stale, End, and a barrier refusal. With the real audit writer (waiting as in D-T7c), every written element has a string `sub`, and `clearGrantAudit()` leaves none of them |
| D-T8a `no_always_offer_when_store_not_held` | SD10 | G | base: no offers | Remembered with store `not-held` or `unreadable`, an error list, or a rejected list: `run` offered, `always` not. `loaded` or `missing`: both. Session with `not-held`: both. **Rejected list:** the reply is an object whose `grants` getter throws (`folderWire.ts:65-77` returns it as is; `parseList` reads it inside `map(raw)` outside `grantCall`'s `try`, `folderGrants.ts:98-106, 171-174`). Assert no throw out of the gate |
| D-T8b `not_saved_is_single_approval_with_notice` | SD10 | G | base: `always` denied | The set rejects `not-saved`: one notice, audit `once`. `grant-expired`: no notice, `once`. `kept:true`: audit `always` |
| D-T9 `grant_card_names_alias_and_assistant` (both durations) | SD14 | G | base: no `grantFolder` or `grantSession` field | `toolApprovalFileChanges` and `FileDeletes` card tests: Remembered shows the alias, the grant run label, the grant always label and the note, with no Session line; Session also shows the Session line; a grant card without offers shows only the folder line; without `grantFolder`, the workspace texts and run labels stay. No jsdom is needed, since no sanitizer is involved |
| D-T9c `grant_folder_alias_is_bidi_escaped` (r4, advisory 2) | SD14 | G | base: no `grantFolder`. Red on **MD30** | Gate level: an entry alias `a‮b`; `h.asked[0].view.grantFolder` equals `escapeBidiControls('a‮b')` and does not contain U+202E |
| D-T9d `grant_session_line_follows_offer_always` (r4.1, Gate 1 r3 advisory 1) | SD14 | G | base: a grant gets no tier, so no `offerRun` and no `grantSession`; red on the `offerRun` assertion. Red on **MD34** (`grantSession` is true) | Gate level, grant rig. `const cleared = await clearToolGrantsForRestore()` before the call takes the tool-grants seal (`toolGrants.ts:604-660`; it stays sealed until `cleared.release()`), without the folder-links seal, so the subject still holds. Then a fresh `ToolLoopState`, a Session entry with write rights and a native-shaped list stub (MC-329) for it; one `folder_write` call. Assert: `h.asked[0].view.offerRun` is true, `offerAlways` is false, `grantFolder` is the escaped alias, `grantSession` is undefined. Then `cleared.release()`. DESIGNED, NOT DEMONSTRATED |
| D-C1 compatibility guards | SD8, F2 | C (passes before and after) | n/a. **Executed premise:** Gate 1 ran `toolGateFolderDelete.test.ts` at base: 58 passed (`run-delete-base.log`); with Step 4 and no fixture, 3 failed (`run-delete-mut.log`). With Step 4 and the fixture, the coder must show 58 passed, assertions unchanged. Base `(NR)` rows `toolGateFolderGrant.test.ts:503` and `:584` passed at base (`r2-nocard-base.log`) and must still pass | existing |
| D-C2 `root_stale_entry_survives_switch_generation_move` (r4, E2) | SD16, SD8 | C (passes before and after). Red on **MD29** | n/a | `toolGateFolderTier.test.ts` (or the delete suite) root rig: a root delete with a stored row at epoch E1 and the switch at E2; the store fake's read of the tool-grants key calls `endFolderDeleteCover()`. Assert: one `expired` entry for that tool |

**D-C1 suites:**
- `folderTier.test.ts` and `folderDeleteSwitch.test.ts` (including the `:238` root runnable delete);
- `folderDeleteSwitchRace.test.ts`;
- `toolGateFolderDelete.test.ts` (unchanged assertions, including T5, T6b and T16);
- `toolGateFolderGrant.test.ts` (existing rows, including the A8 and NR "no card and no binding" rows);
- `toolGateFolder.test.ts`, `toolGateFolderTier.test.ts`, `toolGateFolderClass.test.ts`, `toolGateDenyPaths.test.ts`, `toolAuditGate.test.ts`;
- `utilityGrantRun.svelte.test.ts` (r4, E5);
- `WorkspaceToolGrantsFolderDelete.svelte.test.ts`;
- `restoreClearsFolderDeleteSwitch`, `deviceConsentClear`, `grantHistoryClear`;
- `folderGrantsV2.test.ts`;
- `managerParts.test.ts`;
- localeParity.

**Re-check of exact `folder_*` call lists (r4 survey, grep at `55ed364c8`):**
- **Switch-off on a desktop wire.** One suite combines a wire with the switch: `toolGateFolderDelete.test.ts`. COMPLETE for `createRig|installFolderWire` crossed with `setFolderDeleteSwitch|folderDeleteSwitch`.
  - It has no exact call-list assertion.
  - The other switch suites install no Tauri wire, so with the desktop check they send no clear.
- **The new `folder_grants_list` on eligible grant calls.** Survey: test files that reference `authorizeToolCall|decideToolCall|runToolLoop|executeTool` and also contain a grant marker (`kind: 'grant'|grantLoop|folderGrant|grants:|FOLDER_GRANT_ARG|grantRun|entry\(`). Raw count 7, all listed:
  - `toolGateFolderGrant.test.ts`;
  - `utilityGrantRun.svelte.test.ts`;
  - `toolGateFolderDelete.test.ts`, `toolGateFolderTier.test.ts`: root loops (`loopFor`, `:64-70`/`:71-77`);
  - `toolAuthorizeGrantsV2.test.ts`, `toolAuditGate.test.ts`, `toolAuthorizeWorkspaceMcp.test.ts`: matched on workspace grant stores, with no folder grant target.
  - So 2 files run grant folder targets through the gate. COMPLETE for this pattern. Limit: a suite that reaches the gate through another entry point without these names would be missed; the coder's targeted run of D-C1 is the backstop.
  - `toolGateFolderGrant.test.ts`: its `toEqual([])` rows (`:198, 209, 274, 499, 577`) are refusals before the tier. The `:433-449` whitelist row is a Once write (not eligible). The `:454` Session/Remembered row is eligible and now sends one `folder_grants_list` (answered `{}`); it asserts no command list, and it answers `once`.
  - `utilityGrantRun.svelte.test.ts`: its `callsOf('folder_grants_list')).toEqual([])` rows (`:233, 247, 258, 345, 474`) open no run, and its only gated call is `folder_list`, a read tool (Gate 1 r2 E5). Unaffected.
  - If the coder finds an affected list anyway, the assertion gains exactly `folder_grants_list` and nothing else is relaxed.

**Existing assertions that must change, without being weakened:**
- `folderTier.test.ts:95-110` (`grant as never` gives false) becomes grant-positive and grant-negative rows.
- `folderDeleteSwitch.test.ts:221-232` (`entry: {}`) uses a real entry.

**Not tested (stated rule, checked by reading at Gate 2):** the `try`/`catch` around the tier's dynamic import of `folderGrants`. It now fails closed by refusing the call through the terminal barrier. It is unreachable after `:505` has loaded the same module, and a throwing module mock refuses at `:505` first. A diagnostic run is optional.

## Mutants to kill (each breaks one rule; the named test must fail)
- **MD1:** a Once grant is eligible (the `duration` check dropped from either predicate). D-T3a.
- **MD2:** a grant uses a constant or workspace key. D-T1a. **MD2b:** the ceiling gets the workspace id or `''`. D-T1b.
- **MD3:** the lookup ignores a missing row or a bad state. D-T2a.
- **MD4:** a separate count per slot or per grant. D-T4.
- **MD5:** no epoch compare in `grantAlwaysState`. D-T5a.
- **MD6a:** switch-off skips `clearGrantDeleteRows`. D-T5b, D-T5d. **MD6b:** the delete set is sent without its epoch. D-T5c.
- **MD7a:** `folderGrant` dropped from the cover entry. D-T7a, D-T7d. **MD7b:** dropped from the stale entry. D-T7d.
- **MD8:** the stale once-key leaves out the grant id. D-T7b.
- **MD9:** `alwaysOfferable` ignores the store state. D-T8a.
- **MD10:** the grant delete allowance is keyed outside `FOLDER_DELETE_KEY` or `FOLDER_TIER_URL`. D-T5b.
- **MD11:** `endAllowance` drops `folderGrant`. D-T7c, D-T7d.
- **MD12 (r4: `subjectHolds` per site; the switch part is unchanged base code):**
  - **MD12a:** site (a) drops `subjectHolds()`. D-T1c.
  - **MD12b:** site (b) drops `subjectHolds()`. D-T1d.
  - **MD12c:** retired in r4. Site (c) is base code with no subject part, and a failed subject never reaches it (MD26 covers the card).
  - **MD12d:** site (d) drops `subjectHolds()`. D-T1e (`run` row).
- **MD13:** `always` on a grant still calls `addFolderTierGrant`. D-T2c.
- **MD14:** the manager shows a stale-epoch delete approval. D-T6.
- **MD15:** `not-saved` answers `always`. D-T8b.
- **MD16:** `clearGrantDeleteRows` ignores `kept:false`. D-T5d (desktop row).
- **MD17:** `!folderRunnable` dropped from the grant delete branch. D-T3b (delete slot, `x.sh`).
- **MD18:** the runnable rule added to the root delete branch too. D-C1 `folderDeleteSwitch.test.ts:238`.
- **MD19:** the list call without `try`/`catch`. D-T8a (the getter-throwing reply).
- **MD20:** `grantSession` ignored by the card. D-T9. **MD20b (r4):** the grant run label ignored. D-T9.
- **MD21:** the saved Remove skips `endFolderGrantAllowances`. D-T6b(i).
- **MD22:** Remove, Narrow or Choose-again-replace skips `endFolderGrantAllowances` (one mutant per action). D-T6b(iii).
- **MD23:** the stale entry is written without `subjectHolds()`. D-T1f(ii).
- **MD24:** `clearGrantDeleteRows` returns true on desktop without sending the clear. D-T5b, D-T5d.
- **MD25:** no focus call after the saved Remove. D-T6b(i)/(ii).
- **MD26 (r4, F1):** the terminal barrier removed. D-T1c, D-T1d, D-T1f(i)/(ii), D-T1g, D-T1h.
- **MD27 (r4):** the terminal barrier keyed on `tier !== null` instead of `tierSubject`. D-T1h.
- **MD28 (r4, E3):** `subjectHolds` returns true when `grantRule` is null. Not reachable by a repository test (see "Not tested"), so it is checked by reading at Gate 2 and declared unkillable by test.
- **MD29 (r4, E2):** the stale entry gated on `switchHolds()` (or `switchHolds() && subjectHolds()`) for a root too. D-C2.
- **MD30 (r4):** `grantFolder` carries the raw alias. D-T9c.
- **MD31 (r4):** `grantFolder` set only when `offers` is true. D-T3a (gate row), D-T4.
- **MD32 (r4):** `removeAllSaved` skips the snapshot end. D-T6b(iv).
- **MD33 (r4):** `folderTierRightOf` maps `replace` to `create` (or any one case wrong). D-T3c.
- **MD34 (r4.1):** `grantSession` set from `offers` instead of `offerAlways`. D-T9d.

## Risks and trade-offs
- **One native list call per eligible grant call.** It reads native memory only, and this is not a relist loop.
- **A refusal instead of a card (r4).** A grant whose subject stops holding during the tier's awaits is refused with `folderChangedContent`, as the preview already does. The model may call again after a restore; the call is then refused at the gate's first barrier (`:505`). This is the #2292 behaviour, not a new trade-off.
- **Known limitation (G8): no freshness check between the list and the write.**
  - The list carries no rev, and `folder_grant_always_clear` neither bumps rev nor is gated.
  - A saved Remove clicked in that window still lets the one already-decided call be covered. The manager's `endFolderGrantAllowances` closes the "this reply" half.
  - A narrow, re-pick or revoke in the window bumps rev or removes the row, so the native handle check refuses the write.
  - Gate 1 accepted this as a known limitation under MC-14243 ("the in-flight call finishes").
- **`removeAllSaved` with a snapshot that is not `ready` (r4, E4 corrected).** No allowance is ended, because the page does not know the ids.
  - Every handle still dies natively. A "this reply" left on another run is refused at `folderTargetCheck` (`toolAuthorize.ts:553`, `checkRoot({handle})`) and at the preview's native `hash` (`folderGate.ts:220/271`), both before the tier. No count is spent and no `covered` entry is written.
  - The only residual is the run chip listing the class until the reply ends (display only).
- **L4 extended (r4, E1).** One more class of log-only residual: an allowance-end entry for a grant "this reply" granted between the import clear's allowance-epoch bump and its grant seal. It carries no authority.
  - The alternative closure, ending allowances at the seal in `clearFolderConsentForRestore`, would add `folderConsent.ts` to the change set and a second epoch bump inside the clear. Not taken, because L4 already covers this class and the residual is log-only.
- **A grant's saved "always" in the restore clear window (r4.1, Gate 1 r3 advisory 2, not adopted).** After the tool-approvals step seals `toolGrants` (`toolGrants.ts:609-612`), a root's saved row reads `none`, while a grant's native `always.changes` keeps covering until the folder-links seal (`folderConsent.ts:688`). MC-14942 ties a grant's "always" to the grant row's lifetime, the grant stays live until its own seal, and the delete slot is off from the clear's first step (`noteFolderDeleteSwitchOff`). This is the same class as L4. Root parity (requiring `toolGrantsOffered()` for a `src === 'grant'` cover) is not taken.
- **Switch-off's return value now includes the native clear,** so Settings shows `deleteSwitchNotSaved` when the clear is not kept. The epoch still guards.
- **A new static import edge:** `folderDeleteSwitch.ts` imports `tauriByteTransport`, which imports nothing under `process/mcp`.
- **A duplicated four-case map (r4, advisory 4).** `folderTierRightOf` duplicates `folderWriteRightOf` to keep `folderTier.ts` a type-only leaf. D-T3c pins the two together.
- **Old-epoch grant rows are not cleaned at turn-on.** MC-14399 accepts that, and the manager hides them.
- **A grant delete is stricter than a root delete:** runnable files get a card (G1, DESIGN point 1).
- **E2 (#2677) will put the auto-create skip before this tier** (MC-14945). D keeps the tier block self-contained; E2 must keep the terminal barrier after its own awaits.
- **Local Node 26 environment:** the localStorage getter throws on an import of `folderGrants`, and `restoreClearsFolderDeleteSwitch.test.ts` fails on base locally. CI uses Node 24. The coder runs targeted suites under the CI Node major, or records the environment.

## Finding dispositions (G1 r3)
Gate 1 r3 verdict: `[EDITORIAL]`, no substantive finding, no rebuttal owed from r2. r4.1 changes wording, one display condition and one test row; the mechanism, invariants and the r2 dispositions are unchanged.

| Finding | Disposition | Where |
|---|---|---|
| E1 D-T1c says MD12a gives "outcome go" | ADDRESSED. The parenthetical now says a `covered` entry is written and a count is spent, and the call is still refused at site (b) (`stillOn && switchHolds() && subjectHolds()`) and by the terminal barrier. The row's own "no `covered` entry" and "two more calls are covered" assertions kill MD12a | D-T1c |
| E2 D-T1d's no-binding check must release the seal first | ADDRESSED. D-T1d now calls `release()` before the client check, as `toolGateFolderGrant.test.ts:584-600` does, and states why: while sealed the client refuses with `grant-expired` before any binding (`folderclient.ts:583-586`). REOPENED both citations at `55ed364c8` | D-T1d |
| E3 the out-of-scope line credits the wrong source for `folderApproval.ts` | ADDRESSED. Out of scope now cites DESIGN only for `toolGrants.ts` (`DESIGN.md:428`). It states that `folderApproval.ts` is a DESIGN D file left untouched by this plan's choice, citing Gate 1 r2 advisory 4 and D-T3c. `folderGrants.ts` and `folderGate.ts` are named as absent from DESIGN's list. REOPENED `DESIGN.md:428` | Requirements and scope |
| Advisory 1: tie `grantSession` to `offerAlways` | ADOPTED. `grantSession` needs `offerAlways`, not `offers`. New gate row D-T9d (tool-grants seal held, Session grant: `offerRun` true, `offerAlways` false, no `grantSession`) and mutant MD34. SD14 wording updated. DESIGNED, NOT DEMONSTRATED | Step 2; SD14; D-T9d; MD34 |
| Advisory 2: a grant's saved "always" during the restore clear window | NOT ADOPTED. The reviewer states it is not a defect: MC-14942 ties the grant's "always" to the grant row's lifetime, the grant is live until its own seal, the delete slot is off from the clear's first step, and the window is the L4 class. Root parity would change a covering rule with no product ruling asking for it. Recorded in Risks | Risks |

No finding is REBUTTED, and no finding is an open product question.

## Finding dispositions (G1 r2)
| Finding | Disposition | Where |
|---|---|---|
| F1 a card for a grant whose subject stopped holding during D's awaits | ADDRESSED, with the mechanism reconsidered. The subject hold is split from the switch hold (`subjectHolds` beside the unchanged `switchHolds`). The terminal synchronous barrier refuses through `folderStopDecision({kind:'code', code:'grant-expired'})`, the preview's own stop (`folderGate.ts:330-331`), giving `folderChangedContent` with no card and no binding. Nothing awaits between it and `askToolApproval`/`askApprover` (only the sync label and `onUserWait` hooks). Closure points: (1) done, keyed on `tierSubject` so a switch-off read or module failure is still barred; (2) D-T1c, D-T1d and D-T1f now assert the refusal with `h.asked` of length 0, red on MD12a, MD12b and MD23 respectively, plus MD26; (3) MD12c retired, since site (c) is base code; (4) D-T1e unchanged; (5) adopted as D-T1g, plus D-T1h for the switch-off window. Invariant 3's wording is restated as stricter, not weaker. DESIGNED, NOT DEMONSTRATED | Mechanism reconsidered; Step 2; Invariants; SD12; D-T1c/d/f/g/h; MD26, MD27 |
| E1 ID7 overclaims; name L4 | ADDRESSED (first option). ID7 now names L4 (`Agents/stages/2293/STAGE_HANDOFF.md:36`) and extends it to the allowance-end entry of a grant "this reply" granted between `toolGrants.ts:609` and `folderConsent.ts:688`. The second option (an epoch bump at the seal) is recorded in Risks as not taken, with the reason | Invariants ID7; Risks |
| E2 the stale-entry gate changes the root path | ADDRESSED. The gate is `subjectHolds()` only, which is constantly true for a root, so the root entry is unconditional as on base (`:680-687`). New compatibility guard D-C2 and mutant MD29 | Step 2 (e); SD16; D-C2; MD29 |
| E3 `coverHolds` must not throw when the module failed | ADDRESSED. `subjectHolds` is false when `grantRule` is null or the rule throws, and never throws. The terminal barrier refuses that call before the dialog, so `tierHolds` (`:901`) is never reached with a null module. MD28 is declared unkillable by test (unreachable), checked by reading | Step 2; MD28 |
| E4 the `removeAllSaved` Risks text misstates two facts | ADDRESSED. Both facts corrected: the snapshot holds every subject's grants (`assistantFolders.svelte.ts:11-12, 33-35`), and a dead handle is refused at `folderTargetCheck` and the preview's `hash` before the tier, with no count or `covered` entry. The closure was adopted: `removeAllSaved` ends the allowances of every id of a `ready` snapshot first (D-T6b(iv), MD32). The residual is display-only | Step 6; Risks; D-T6b(iv); MD32 |
| E5 the grant-loop survey missed `utilityGrantRun.svelte.test.ts` | ADDRESSED. A new, wider survey (raw 7 files, all listed, 2 with grant folder targets at the gate) names `utilityGrantRun.svelte.test.ts` and its `:233, 247, 258, 345, 474` rows. It also states the pattern's limit. The suite is added to D-C1 | Required tests, survey; D-C1 |
| Advisory 1: grant-scoped "this reply" label | ADOPTED. 2 keys, `toolApprovalAllowRunGrantChanges` and `toolApprovalAllowRunGrantDeletes`, used when `grantFolder` is set; D-T9, MD20b. Final wording at Gate 2 | Step 5; Copy; D-T9 |
| Advisory 2: escape the alias line | ADOPTED. `grantFolder: escapeBidiControls(entry.alias)` at the gate; D-T9c, MD30 | Step 2; Step 5; D-T9c |
| Advisory 3: Folder line on every grant card | ADOPTED. `grantFolder` on every grant folder card; `grantSession` only with offers; D-T3a, D-T3b, D-T4, MD31 | Step 2; Step 5 |
| Advisory 4: keep `folderTier` light | ADOPTED as a local exhaustive map `folderTierRightOf` with type-only imports, pinned by the parity row D-T3c (MD33) | Step 1; D-T3c |
| Advisory 5: D-T7c timing; `removeAllSaved` | ADOPTED. D-T7c (and D-T7d) wait for the dynamic-import append before `flushAudit()`. `removeAllSaved` is handled under E4 | D-T7c; D-T7d; Step 6 |

No finding is REBUTTED, and no finding is an open product question.

## Finding dispositions (G1 r1, closed by Gate 1 r2)
| Finding | Disposition | r4 note |
|---|---|---|
| F1 MD12c killed by no test | ADDRESSED in r3 (D-T1f(i)) | r4 retires MD12c (site (c) is base code); D-T1f is now killed by MD26 and MD23 |
| F2 Step 4 turns 3 guards red | ADDRESSED in r3 (the `{kept:true}` default) | unchanged |
| E1-E5 | ADDRESSED in r3 | E5's r3 "base card on module failure" becomes a refusal through the terminal barrier |
| Advisories 1-4 | ADOPTED in r3 | advisory 3's combined `coverHolds` is replaced by the split predicates (Mechanism reconsidered) |

## Grilling dispositions (pre-gate, unchanged since r2)
| Finding | Disposition | Where |
|---|---|---|
| G1 grant delete drops "nothing is runnable" | ADDRESSED: option (a), per DESIGN "Stage D" point 1 and SD4 | Step 1, Copy, D-T3b |
| G2 D-T5b cannot kill MD10 | ADDRESSED | D-T5b, MD10 |
| G3 `toolApproval.ts` missing | ADDRESSED | Step 5, Expected files |
| G4 card note false for Session | ADDRESSED | Step 2, Step 5, Copy, D-T9 |
| G5 seal sites | ADDRESSED; r4 makes the subject a barrier | Step 2, tests, mutants |
| G6 re-pick ends "always" silently | ADDRESSED (MC-14947 applied to Choose again) | Step 6, Copy, D-T6 |
| G7 list may reject | ADDRESSED | Step 2, D-T8a |
| G8 list-to-write window | ADDRESSED as a known limitation | Risks, ID1 |
| G9 D-T4 underspecified | ADDRESSED | D-T4 |
| G10 module-level state | ADDRESSED | Required tests |
| G11 ID7 asserted, not tested | ADDRESSED: D-T7d | D-T7d |
| G12 #2722 edit | ADDRESSED (MC-15350, Kind: scope cut, this ticket) | Copy |

## Premises
**REOPENED in r4.1** (Gate 1 r3, clone at `55ed364c8`, same `git status`):
- `toolAuthorize.ts:655-660` (`switchHolds` includes `toolGrantsOffered()` only for a delete tier), :714-724 (site (b)), :805-820 (`offers`, `offerAlways`);
- `folderclient.ts:578-590` (the grant barrier refuses with `grant-expired` before any binding);
- `toolGateFolderGrant.test.ts:584-600` (the `(NR)` row releases the seal before the client check);
- `toolGrants.ts:356-358` (`toolGrantsOffered`), :579 (`KeptSealedOptions`), :604-660 (`clearToolGrantsForRestore`: the seal is taken synchronously and stays until `release`);
- `Agents/stages/2636/DESIGN.md:428` (Stage D **Files**).

**REOPENED in r4** (read again in source at `55ed364c8`, clone `/home/yor42/Projects/RisuTanium-folderD`; `git status`: only the untracked `Agents/mc/folderD.md`):
- `toolAuthorize.ts`:
  - :1-25 (imports; `escapeBidiControls` at :5);
  - :317-336 (`folderStopDecision`; a `code` stop goes through `folderWriteCodeContent`/`folderCodeTag`);
  - :480-963 (barrier :505, rights :509, `folderTargetCheck` :551-566, preview :578-593, tier :642-728, other covers :729-770, request :772-840, argument comparison before the question :842-846, the question :858-876 (`askToolApproval` :866), answers :877-963).
- `folderGate.ts`: :36-55 (`folderTargetHolds`), :300-334 (the preview's last check before the card, `codeStop('grant-expired')`), :336-384 (`folderTargetCheck`).
- `folderApproval.ts:189-223` (`folderToolRightsAllow`, `folderWriteRightOf`), :336 and :373 (`grant-expired` tags).
- `folderGrants.ts`: :160-190 (`parseList`: malformed gives `IO`); :320-328 (`folderGrantSubjectHolds`, synchronous).
- `folderDeleteSwitch.ts`: :25, :99-113, :200-212 (generation bump only in `endFolderDeleteCover`).
- `toolAllowance.svelte.ts:1-110`.
- `folderTier.ts:1-4` (imports).
- `assistantFolders.svelte.ts:1-90` (app-wide snapshot); `ManagerAssistantFolders.svelte:1-16, 160-177` (`removeAllSaved`).
- `ToolApprovalPrompt.svelte:41-54` (run, always and note labels); `en.ts:4759, 4761` (run labels).
- `folder/tests/folderWire.ts:30-53` (no `folder_grants_list` default).
- `toolGateFolderGrant.test.ts:54, 67, 400-486, 495-525, 578-602`.
- `toolGateFolderTier.test.ts:56-70`; `toolGateFolderDelete.test.ts:58-77` (root loops).
- `grants.rs:736` (`ListReply`).
- `Agents/stages/2292/PLAN.md:311-317, 325-335` (CC-7, invariant 3).
- `Agents/stages/2293/STAGE_HANDOFF.md:30-40` (L1-L6).
- Gate 1 r2 report and `r2-nocard-base.log` (read as the reviewer's evidence, not re-run).

**Grep surveys (r4):**
- Gate suites with grant markers: raw 7, listed 7, COMPLETE for the stated pattern (2 with grant folder targets).
- `folder_grants_list` in `*.test.ts`: 8 files, listed 8. COMPLETE. Of these, only `utilityGrantRun.svelte.test.ts` reaches the gate.
- Suites whose views are asserted exactly in the grant gate suite: 0 (`view).toEqual` / `toStrictEqual`), so the new `grantFolder` field changes no assertion.

**REOPENED in r3, not changed since:** `folderGrants.ts:60-110, 255-335, 400-440, 536-570`; `folderDeleteSwitch.ts:1-20, 40-55, 95-160`; `folderTier.ts:28-40`; `toolGrants.ts:515-532`; `tauriByteTransport.ts:1-20, 109-132`; `folderWriteFake.ts:215-232`; `folderUndoRig.ts:150-180`; `folderGrantsV2.test.ts:45`; `grants.rs:724-726`; `commands.rs:989-991`; `ManagerAssistantFolders.svelte:60-230, 300-375, 425-450`; `en.ts:6910`; MC-14243 (Kind: product ruling).

**REOPENED in r2, not changed since:**
- DESIGN.md "Stage D" :361-420, :637-649, :734-747;
- MC-14391, MC-14392, MC-14944, MC-14945, MC-14947;
- `toolApproval.ts`, `alert.ts`;
- `toolLoop.ts:160-180`; `folderApproval.ts:135-156, 226`;
- `toolAudit.ts` (`buildSkeleton`, `isGrantElement`, `clearGrantAudit`);
- `grants.rs:1008-1098, 1248-1255`;
- theme registries; line endings.

**INHERITED FROM SIZING:**
- the restore and import clear order (`deviceConsentClear.ts`, `folderConsent.ts:683-720`), as cited by Gate 1 r2 (`toolGrants.ts:609`, `folderConsent.ts:688`);
- the preview's native handle and rev check (`grant-expired`, A handoff);
- the grant rig's desktop and store2 setup.

## Product questions
None.
- G1 is settled by DESIGN "Stage D" point 1 and SD4.
- G6 applies MC-14947 to Choose again (Gate 1 r2: no new trade-off).
- The refusal in r4 is the #2292 contract (CC-7), not a new behaviour.
- Advisory 1's labels are copy under ui-copy, reviewed at Gate 2.
- MC-14243 (Kind: product ruling) covers ending allowances, including at Remove all saved.
- MC-14944 settles the Settings label; MC-15350 (Kind: scope cut, this ticket) settles #2722.
- Proposed decision records: none.

## Open items
- **PC rows owed to stage F (#2678).** None can be run here:
  - the grant card shows the alias, the grant buttons and (for Session) the line;
  - a Remember "always" survives a restart, and a Session one ends at reload;
  - switch-off empties the grant delete slots in the grants file;
  - the "Saved approvals" lines, their Removes and the focus after one;
  - the line before Narrow, Choose again and Remove;
  - the Settings label;
  - the phone note (Android).
- **For the coder:**
  - D-T9d: `clearToolGrantsForRestore()` writes the switch off and the empty grants through the mocked byte store; if the grant rig's store fake rejects that, take the seal through the `{ onFailure: 'keep-sealed' }` form with a failing write instead and record which;
  - demonstrate D-C1 for `toolGateFolderDelete.test.ts` (58 passed with Step 4 and the fixture) and the two `(NR)` no-card rows;
  - show each G row red on base or on its mutant, MD26 and MD27 in particular;
  - until then each one stays DESIGNED, NOT DEMONSTRATED.
- **For E2 (#2677):** its auto-create skip must keep the terminal barrier as the last check before the question.
- **Artifacts (outside every repository):**
  - this file, revised in place (r4.1);
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/.PLAN-D-r4.bak` (a copy of r4 before r4.1);
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD-apply-r3.py` (the edit script);
  - `/tmp/claude-1000/-home-yor42-Projects-RisuTanium/7a702b7e-3862-5ee4-9d0b-a2f701e3d110/scratchpad/folderD/.PLAN-D-r3.bak` (a copy of r3 for diffing);
  - the earlier `.PLAN-D-r2.bak`.

  Written with a shell heredoc because the Write tool is blocked on this host. No repository file was modified.
