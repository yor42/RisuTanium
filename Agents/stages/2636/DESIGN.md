STATUS: PLAN READY

# #2636 design: assistant access manager (D1-4), grants file v2, grant-path file changes (#2510), auto-create

Gate 1: passed at round 3 ([EDITORIAL], G1-r3), editorial fixes applied in r5.

Designer plan r5, 2026-12-22. Base: worktree `accessdesign`, `origin/main` `691c97519`. Docs only. Its place is `Agents/stages/2636/DESIGN.md`; the Orchestrator copies this file there.

**Revision history.**
- **r5** applies the G1-r3 editorial findings F17 to F20. See "Finding dispositions (r5)".
- **r4** answers Gate 1 round 2 (`%TEMP%\accessdesign\G1-r2.md`). It fixes F11 to F16 and adopts both advisories. Under the second-reject rule it also re-checks the run-probe mechanism. See "Finding dispositions (r4)".
- **r3** answered Gate 1 round 1 (F1 to F10, three advisories adopted). See "Finding dispositions (r3)".
- **r2** applied the rulings MC-14944..MC-14949 and the grilling dispositions. See "Finding dispositions (grilling)".

**Abbreviations.**
- `N` = `src-tauri/src/folder_fs`
- `T` = `src/ts/process/mcp/folder`
- `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`
- `opus` = `opus-reviewer`
- WE = Windows evidence (`cargo test --lib --locked folder_fs` on Windows 11, D1-DESIGN section 13)

Citations are `file:line` at the base. The sizing survey is `SIZING.md` in this folder.

## Summary

1. **Eight build stages, one PR each.**
   - A: run producer.
   - C: grants file v2, holding all the native work D needs, plus the name the assistant sees.
   - B: access manager and chat lines.
   - G: Undo of grant writes in the step list and in the manager. MC-13511 left this to "D2-1 or D1-4", and D and E rely on Undo as their review (MC-14391).
   - D: the grant-path file-changes and delete tier, TS only.
   - E1: native auto-create counter.
   - E2: auto-create opt-in and card skip.
   - F: PC rows.
2. **Order.**
   - A and C run in parallel. The alias comes from one helper, `grantAlias(view)` in `T/folderGrants.ts`: whichever of A and C lands first adds it, and from C on its body is `name ?? label`.
   - Then B (after A and C) and E1 (after C) run in parallel.
   - Then G (after B), then D (after G), then E2 (after E1 and D), and F last.
   - Shared files are serialized (see "Shared-file serialization and order").
   - One follow-up issue (MC-14949) is filed with the stage issues; it is not a stage.
3. **Review.** A, C, G, D, E1 and E2 are critical contracts and go to `opus`, each with its failure scenario named. B gets a fresh Sonnet gate at Tier 2. F is a device-runner docs PR.
4. **Tests.** There are no regression reproducers, because every stage adds a new rule. The evidence is the named mutant kills (class G, as in D1-DESIGN) plus compatibility guards.
5. **No open product question.** See "Rulings applied".

## Requirements and scope

**In scope.** Everything #2636 names:
- the D1-4 manager;
- auto-create;
- the #2510 tier on grants (create, modify and move, plus deletes under the switch, MC-14944);
- grants file v2 with forward migration;
- the security boundary.

Folded in from the same origin:
- the grant-write Undo surfaces (MC-13511);
- the MC-14517 bind re-review and its confirm line (MC-14946);
- the paused and plugin-model chat lines (MC-14940, MC-14946);
- the "folder access changed" refusal (MC-14948);
- grant audit fields on every grant-path entry, so the import and restore clears remove them (MC-13420, MC-13424, MC-13425).

**Out of scope.**
- BG-1 plan ledger, BG-2, D3 transfers (MC-14941).
- From D2-1, the Attach-folder and Once request flow and the file-context markers. A takes only D2-1's "grant-keyed run" part, for standing Session and Remember grants (CAMPAIGN-MAP `D2-1` row).
- D2-2 request access.
- Runs that hold both a workspace folder and grants (MC-14940).
- Grants in scheduled runs and sub-tasks: scope cut MC-14949, with a follow-up issue below.
- Node's store (#2608, MC-14942).
- Android and web: every folder command answers `folder-unsupported`.

**Background only.** The scope cuts MC-14390, MC-14600, MC-14517 and MC-14949 are cited as deferred parts, never as specs.

**Plugin-provider ruling (2026-12-22, MC-14946).** No stage adds an eligibility check that reads the provider or model.
- `toolFree = isPluginModel(...)` (`UC:1975`) is a technical limit, not a security refusal: the plugin provider interface has no tool channel (`plugins.svelte.ts:385-401`, `apiV3/risuai.d.ts:1252-1297`; confirmed in G1-r1).
- A plugin-model run opens no folder run, and the chat line says so (B).
- If plugins ever take tools, nothing refuses them.

## Rulings applied

- **MC-14940.** The workspace folder wins. Grants enter runs of chats without one, and the chat shows the grants paused (A, B).
- **MC-14941.** Auto-create uses a small native per-run counter, with no BG-1 (E1).
- **MC-14942.** The saved "always" is a field of the grant row in native file v2. Narrow, re-pick and revoke end it in the same write. Node keeps its own store (C, D).
- **MC-14943.** v2 is read from v1 and v2, and always written. An older build keeps the bytes (C).
- **MC-14944.** Grant deletes get "this reply" and a saved delete "always" in the v2 row, only while the device-wide delete switch is on. Turning the switch off clears them. A covered delete still needs an Undo copy (C, D).
- **MC-14945.**
  - A Session "always" is held in memory until the grant ends (C, D).
  - An uncarded new file spends the auto-create count first; once that is spent, the file-changes cover may cover it under its own count (E2).
  - Turning auto-create off or lower applies at the next create (E1, E2).
- **MC-14946.**
  - A consented but missing workspace folder still makes the chat a workspace chat (A).
  - One bind-confirm line (B).
  - A plugin-model chat line; the reply runs (A, B).
- **MC-14947.**
  - "Name the assistant sees" defaults to the folder name and is editable at add (C, B).
  - Remove and Narrow act at once, with a line beforehand when they end an "always" or an Undo. Only "Remove all" confirms (B, G, D).
  - The app-wide revoke-all appears only in the unreadable notice, behind a confirm (B).
- **MC-14948.** When access is narrowed or removed mid-reply, the next file call on that folder is not run. Its step says folder access changed, and the model gets the refusal and finishes (A).
- **MC-14949** (scope cut). Schedules and sub-tasks stay grant-free, and the manager says folder access works in chats only (A, B). Follow-up issue.
- **MC-13512.** Undo of a subject's changes waits while "any live run of that assistant" is in progress. A's probe counts exactly that (F11).
- **Also kept.** MC-12540..12544, MC-12923, MC-12926 (AR-2), MC-12940, MC-12941, MC-13420..13425, MC-13511, MC-13513, MC-13514, MC-14241, MC-14243, MC-14391, MC-14392, MC-14396..14399.

## Approach and stages

### Stage A: run producer

**Goal.** A Utility or Hybrid run that is bound to an assistant, in a chat without a workspace folder, holds that assistant's live grants. This gives `openFolderRun` its first production caller.

**Mechanism.**

1. **Pause rule** (MC-14940, MC-14946).
   - Grants enter when `workspaceId === null`, or when `resolveRunFolder` (`UC:103-121`) answers `not-bound`.
   - `bound` and `missing` pause them; `missing` keeps today's toast (`UC:2001-2005`).
   - An exported pure function `grantsPausedFor({workspaceFolder, toolFree}) -> null | 'workspace' | 'plugin-model'`, where `workspaceFolder` means the chat has a workspace and the resolved kind is not `not-bound`. The run passes its resolved kind, and B's chat line passes the same resolution (G1-r1 advisory 3).
2. **Silent skip.** When `grantsAvailable()` is false, the producer is skipped with no list call and no notice. `folder-unsupported` is silent.
3. **Producer.** It runs after `runFolder` (`UC:1992-2006`), when `!toolFree && prepared.assistantId !== null` and the pause rule passes.
   - It calls `listFolderGrants()` (`T/folderGrants.ts:320`), takes the subject's non-Once grants (newest first, at most `OPEN_GRANTS_MAX`), then calls `openFolderRun(subject, ids)` (`:347`).
   - It builds the entries with a new exported `grantRunEntries(handles, views)` in `T/folderGrants.ts` (F12). Each entry has:
     - alias = `grantAlias(view)`;
     - rootKey = `folderRootKey(canon)`;
     - the rights and the duration (`ToolLoopGrantEntry`, `src/ts/process/request/toolLoop.ts:134-150`).
   - **`grantAlias`** (F1, F13). Whichever of A and C merges first adds this exported helper. Before C it returns `view.label`; from C on, `view.name ?? view.label`.
   - Duplicate aliases get a ` (2)` suffix as a backstop. B refuses duplicates at add.
   - The grants go into `buildTurnScope` (`UC:2031`; `turnScope.ts:8-12,54-56`) only when at least one entry exists.
4. **Close.** `closeFolderRun` (`:407`) runs in the run's existing `finally`, including when all grants were refused or the run aborted between open and scope (`:342-346`).
5. **Run probe** (MC-13512; F11).
   - The module keeps a reactive per-subject count of live runs: a `SvelteMap<subjectKey, number>` from `svelte/reactivity` in `T/folderGrants.ts`, as plain `.ts` modules here already do (`src/ts/connections/connectionTestMemory.ts`). A plain `Map` would leave G's Undo controls disabled after the last run ends, because the workspace twin is reactive only through rune state (`folderUndoRun.svelte.ts:48-54`, `ToolStepList.svelte:40`) (F17).
   - **Increment site** (F18): the first statement of the run's `try` (`UC:1935`), mirroring the pattern at `UC:1686`. That point is after `startUtilityRun` succeeded and before the first await (`:1977`). The eight earlier returns (`UC:1734-1919`, including `utilityRefusal` and `run === null`) therefore never count.
   - **Decrement**: exactly once, in that `try`'s `finally` (`UC:2369`), after `closeFolderRun`. The entry is deleted at 0.
   - **Counted runs** (F19): UC sends, including Continue and Hybrid (through `UC:2438`), whether or not they opened a native run. Manual compaction (`compactUtilityNow`, `UC:2557-2632`) and scheduled runs are not counted, because they hold no grant handle (compaction writes no files; schedules are grant-free under MC-14949). The MC-14949 follow-up must feed this count once a scheduled run holds grants.
   - `setFolderGrantRunProbe` (`T/folderGrants.ts:284`) is registered once from `UC` and answers `count > 0`. Today no probe is set, so `folderGrantSubjectRunning` always answers true (`:289-291`).
   - Two overlapping runs of one subject are reachable: a stopped run still unwinding (for example, a slow tool call) plus a new send, in the same chat or in another chat (F20). `openUtilityConversation` stops the open run before switching (`UC:2753`, `:2442-2445`), and `runSend` refuses while `runId` is set (`UC:1677`), but `startUtilityRun` lets the new run start while the stopped one unwinds (`utilityRuns.svelte.ts:87-109`). Native runs are keyed per run (`grants.rs:880-929`).
   - **Mechanism re-check** (second-reject rule). The chosen seam is a TS per-subject count. Reading the native open-run state was rejected for three reasons:
     - the probe is synchronous (`folderGrants.ts:278-291`, read by `folderGrantUndoBlocked`, `folderUndoRun.svelte.ts:60-62`);
     - the native registry also holds the undo runs the probe must exclude (`Run { undo }`, `grants.rs:929`);
     - it has no subject query, so reading it would need a new async command plus a cache, and that cache would itself be this count.
6. **Advertising.** `advertisedFor` (`advertisedFor.ts:37-64`) gains `grants?`. With grants and no folder, both branches (`:50-56`, `:58-62`) add per-run copies of `FOLDER_GRANT_TOOLS` (`folderclient.ts:118-123`):
   - only tools whose right some entry holds (`folderToolRightsAllow`);
   - the `folder` property gets `enum` = the aliases, and its description names each alias's rights. No prompt block is added.
   - The read-only path, the schedules (`schedulePrepare.ts:323`, `scheduledRun.ts:439`) and `subRun.ts:56` stay grant-free (MC-14949).
7. **"Folder access changed"** (MC-14948; F5, F14). Two code mappings, both used only by grant runs, handle `bad-handle` and `grant-expired`.
   - **Before the call.** `folderTargetCheck` (`T/folderGate.ts:350-366`) maps both codes to a new `FolderRootCheck` value, `'grant-ended'` (`folderGate.ts:323`). `not-consented` stays `no-folder`. `toolAuthorize.ts:516-519` refuses `grant-ended` with a new `ToolRefusalReason`, `'folder-changed'` (`toolLoop.ts:153`).
   - **Inside the call.** `folderCodeTag` (`T/folderApproval.ts:344-361`) maps both codes to the `folder-changed` tag, and `folderSharedCodeContent` (`:320-325`) gives the folder-changed model content. These are used by:
     - the preview stop (`toolAuthorize.ts:316`);
     - the read handler (`folderclient.ts:198`);
     - the write result (`folderclient.ts:533`);
     - the subject-holds check (`folderclient.ts:576`).
   - `refusal()` writes `why: reason` (`toolAuthorize.ts:287-289`), so `AuditWhy` (`toolAudit.ts:37`) gains `'folder-changed'`. The audit reader keeps entries opaquely (`:383-394`), and grant-run refusals already carry `folderGrant` through `recordDecision` (`toolAuthorize.ts:192-265`).
   - The approval log viewer (`src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte:44-77`, whose switches default to `""`) gains the label for `folder-changed` (F16).
   - The step text is "Folder access changed; not run". The model content is an English constant saying access to that folder changed and the call was not run. The loop continues.
8. **Open-failure notice** (grilling 4, designer decision).
   - One `serverNotices` line names the folder (its alias) and the reason: missing (`root-missing`), changed (`identity-changed`), or can't be opened (other codes). It shows once per chat per (grant, reason) for the page's life.
   - If the list or open fails as a whole (`io`, `run-limit`, sealed), one generic line appears and the run goes on without grant tools.
9. **MC-14517 re-review.**
   - `setUtilityAssistant` (`UC:448`) and `bindSavedConversation` (`UC:2889`) mint nothing.
   - Handles are minted only in the run, for `prepared.assistantId`, through `gatedCall` (`:294-314`).
   - A bind change during a run is caught by `bindingMovedSince` (`UC:1708`, used at `:1740`).
   - The confirm line belongs to B.
10. **Recorded intent** (G1-r1 advisory 2). In SA3, the workspace's deny and hook rules do not apply to grant folder calls: `hookWorkspaceIdOf` reads `toolLoop.folder` (`hookEngine.ts:17-19`), which is null in a grant run. This is intended. The floor still applies.

**Invariants.**
- IA1: a workspace folder and grants are never both held (`folderTargetOf`, `T/folderApproval.ts:133-154`).
- IA2: a run holds only its own subject's grants.
- IA3: every opened run is closed.
- IA4: no grant tool is advertised without a right that allows it.
- IA5: schedules, sub-tasks and plugin-model runs open no run.
- IA6: the probe answers true exactly while at least one counted run of the subject is live. Counted runs are UC sends, Continue and Hybrid; compaction and scheduled runs are excluded because they hold no grant handle. Each run counts once, from the first statement of its `try` until after its `finally` close (F11, F18, F19). The count is reactive (F17).
- IA7: a stale handle never runs, and its step says folder access changed.
- IA8: the advertised alias comes only from `grantAlias`, and the entries only from `grantRunEntries`.

**Acceptance.**
- SA1: a no-workspace chat with two grants: tools with both aliases, and calls reach the right handle.
- SA2: a consented workspace folder, present or missing: workspace tools only, with the grants paused.
- SA3: a workspace with no folder on this device: workspace tools plus grant tools.
- SA4: an abort after open closes the run. With two overlapping runs of one subject, the first close leaves the probe true and the second clears it.
- SA5: all grants refused: no grant tools, the run is closed, and one named notice that does not repeat on the next send.
- SA6: schedules and sub-tasks are grant-free.
- SA7: plugin model: no run opened, `grantsPausedFor` = `plugin-model`, and the reply runs.
- SA8: an unbound chat opens no run.
- SA9: a bind or unbind mid-run leaves the grants unchanged.
- SA10: a narrow or revoke mid-reply: the next call on that folder, or a write already sent, is refused or reported as `folder-changed`, and the reply finishes.
- SA11: Android or web: no list call and no notice.

**Review.** `opus`. Contract: security enforcement, the first production caller of `openFolderRun` (MC-14517), and the undo wait (MC-13512). Failure scenarios:
- a workspace-folder chat's run also holds handles;
- another subject's grant enters the run;
- a handle outlives its run;
- Undo becomes available while a second run of the subject is live.

**Size (INFERRED).** 320-470 TS lines plus 480-640 test lines.

**Files.**
- `UC`, `advertisedFor.ts`, `turnScope.ts` (type), `toolLoop.ts` (reason)
- `T/folderGate.ts` (`grant-ended`), `T/folderApproval.ts` (`folderCodeTag`, `folderSharedCodeContent`), `folderclient.ts` (only if a caller needs the new tag)
- `src/ts/process/mcp/toolAuthorize.ts` (refusal mapping), `src/ts/process/mcp/toolAudit.ts` (`AuditWhy`)
- `T/folderGrants.ts` (`grantAlias` if first, `grantRunEntries`, the probe count)
- `ToolApprovalLog.svelte` (label), `src/lib/Utility/ToolStepList.svelte` (step text)
- `src/lang/*`

### Stage C: grants file v2, migration, name, "always" commands (native)

**Goal.** MC-14942, MC-14943, MC-14944, MC-14945 (Session "always" in memory) and MC-14947 (the name).

**Mechanism.**

1. **Read v1 and v2.** `decode` (`N/grants_file.rs:142-190`) accepts `v` 1 or 2; `:144` accepts 1 today. v1 rows load with the new keys absent. Any other `v` is unreadable, and its bytes are kept (`:313-321`).
2. **v2 row keys.** All are optional. `deny_unknown_fields` (`:68-106`) applies to the row and to the nested `always` object.
   - `"name"`: 1..=128 bytes, no control characters. Absent means the default label. The same rule applies on read and on create.
   - `"always":{"changes":true,"delete":"<32 hex switch epoch>"}`, each slot optional.
   - A `changes` slot without Create, Modify or Move, or a `delete` slot without Delete, makes the file unreadable. This mirrors `:172` and MC-12941.
   - `name` or `always` in a v1 file is unreadable.
   - Only Remember rows are written. Session grants keep `always` in memory (MC-14945).
3. **Always write v2.** `encode` (`:196-216`) writes `"v":2`. An empty v2 replaces `EMPTY_V1` (`:45`) for the hold-time create and for revoke-all and `clear` (`:289`).
4. **Lifecycle.**
   - `Grant` gains `name` and `always`.
   - A rights `grant_narrow` (`N/grants.rs:806-823`) clears `always` in the same locked step and write.
   - A re-pick replace (`grant_create`, `:779`; fresh `Grant` at `:436-452`) gives a new row without `always`. It takes `name` from the args, so B sends the current name (F7).
   - Revoke removes the row. All of these persist as today (`:820,830,847`).
   - `CreateArgs` (`:667-673`) gains `name?`; an invalid name answers `invalid`.
5. **Commands.** Registered beside `lib.rs:1140-1149`, with TS wrappers in `T/folderGrants.ts`. They use existing codes only.
   - `folder_grant_always_set({handle, slot, epoch?}) -> {kept}`. It is gated and requires all of these:
     - a live non-undo handle with `rev == grant.rev`, else `grant-expired`;
     - not Once, else `invalid`;
     - the slot's right, else `no-right`;
     - for `delete`, an `epoch`;
     - for a Remember grant, a readable held store, else `not-saved`.
   - `folder_grant_always_clear({grant, slot?}) -> {kept}`. It is never gated.
   - `folder_grants_clear_delete_always() -> {kept}` (MC-14944, MC-14397).
6. **Views.** `GrantView` (`:596-605`) and TS `FolderGrantView` (`T/folderGrants.ts:29-38`) gain `name`, `auto` and `always {changes, delete}`. `parseList` changes in the same PR. `grantAlias` returns `name ?? label`, and C adds the helper itself if it lands before A (F13).

**Error behaviour.** As today: an unreadable file honours nothing, keeps its bytes and is rewritten only by revoke-all. `kept:false` means the exit retry owes the write.

**Invariants.**
- IC1: v1 loads losslessly, and its first save is v2 with every v1 field.
- IC2: an unknown `v`, or an unknown key in a row or in `always`, is honoured for nothing and kept byte for byte.
- IC3: no "always" survives a rights narrow, a re-pick or a revoke.
- IC4: setting an "always" needs a live handle at the current rev.
- IC5: a Session `always` never reaches the file.
- IC6: `AUTO_CREATE_MAX` is unchanged.
- IC7: the alias is the row's name when the row has one.

**Acceptance.**
- SC1: a v1 file from main's writer is saved as v2.
- SC2: a v2 file round-trips `name`, `auto` and both `always` slots.
- SC3: `{"v":3,...}` is unreadable and kept; Remember answers `not-saved`; revoke-all writes an empty v2.
- SC4: narrow, re-pick and revoke each clear `always` in one write.
- SC5: a stale handle answers `grant-expired`; an undo handle answers `bad-handle`.
- SC6: the list carries `name`, `auto` and `always`, and `grantAlias` returns the name.
- SC7: the delete clear keeps `changes`.
- SC8: a Session `always` is gone after page reset.
- SC9: on Android the commands answer `folder-unsupported`.

**Known limitation for the PR body (grilling 10).** After this build runs, an older build shows the unreadable notice and honours no remembered grants until revoke-all (MC-14943).

**Review.** `opus` with WE. Contract: persisted format and consent lifecycle. Failure scenarios:
- an "always" outlives a narrow or re-pick;
- a v1 file is rejected or loses `auto`;
- an unreadable v2 file is overwritten by anything but revoke-all.

**Size (INFERRED).** 300-450 Rust lines, 450-650 test lines and about 90 TS lines.

**Files.**
- `N/grants_file.rs`, `N/grants.rs`, `N/commands.rs`, `N/mod.rs`, `src-tauri/src/lib.rs`
- `N/grants_file_tests.rs`, `N/grant_tests.rs`
- `src-tauri/tests/fixtures/grants-v1-*.json` (bytes from main's `encode`, MC-329)
- `T/folderGrants.ts` and its test

### Stage B: access manager (D1-4) and chat lines

**Mechanism.**

1. **Placement.**
   - A new `src/lib/Manager/ManagerAssistantFolders.svelte`, mounted in `ManagerAssistantDetail.svelte` (`:16-20`, `:208,227,251`), and hidden off desktop.
   - A new `src/ts/manager/assistantFolders.svelte.ts` lists the grants. It gives the chat line and the synchronous `bindConfirm` (`bindConfirm.ts:12-31`) the fact "the assistant holds a live non-Once grant".
2. **Rows.** Alias, rights, duration and `state` (`ok`, `root-missing`, `identity-changed`, `unverifiable`, `protected`, `unchecked`).
3. **Add.**
   - `pickFolderGrant`.
   - "Name the assistant sees": defaults to the label; duplicates within this assistant are refused (MC-14947).
   - Read is on by default, and a write right forces Read (D-07).
   - Session or Remember. There is no Once (D-18), and Remember is opt-in.
   - `createFolderGrant` with the name.
   - On `not-held` or `unreadable`, Remember is disabled and the reason is shown (grilling 8).
   - Help text (grilling 8 and 12):
     - "Session access ends when the app window reloads."
     - Replies in chats with folder access appear at once instead of streaming.
     - "Folder access works in chats only" (MC-14949).
4. **Changes.**
   - Narrow and Remove act at once (MC-14947).
   - Widen is a re-pick (MC-12540), which sends the row's current name (F7). The `auto` part of the re-pick arrives with E2 (F15).
   - The lines shown before an action arrive with the stages that create what the action ends:
     - G's Undo line, on Remove and Remove all only (F4);
     - D's "always" line, on Narrow, Remove and Remove all.
   - "Remove all" for this assistant (`revokeFolderGrantsOfSubject`) confirms.
   - `kept:false` shows the D1 section 10 text.
5. **Store states.** On `unreadable`, a notice whose only action is the app-wide `revokeAllFolderGrants`, behind a confirm (MC-14947). On `not-held`, Remember is unavailable.
6. **Refusal texts.** The D1-2 and D1-1c `WorkspaceManager` keys are reused. `claim-gone`, `not-saved` and the duplicate name get new texts.
7. **Chat line** (`src/lib/Utility/UtilityScreen.svelte`; grilling 11).
   - Shown only when the bound assistant holds at least one live non-Once grant and `grantsPausedFor` is non-null.
   - `workspace`: "Folder access is paused in this chat (it uses its workspace folder)."
   - `plugin-model`: "This model can't use tools; folder access is paused in this chat" (MC-14946).
   - Tapping the line opens the manager.
8. **Bind confirm.** `bindConfirm.ts:12` gains one line when the assistant holds folder access (MC-14946).
9. **Copy.** ui-copy, translator (7 locales) and frontend-design.

**Invariants.**
- IB1: the rights and the name sent are the ones shown.
- IB2: a widen happens only through a pick.
- IB3: no Once.
- IB4: nothing renders off desktop.
- IB5: only the two Remove-all actions confirm.
- IB6: a re-pick keeps the name unless edited.

**Acceptance.**
- SB1: add with a custom name, narrow, re-pick (name kept), remove, and Remove all with its confirm.
- SB2: unreadable notice, then the app-wide revoke-all after its confirm.
- SB3: the `kept:false` text, and Remember disabled on `not-held`.
- SB4: the workspace and plugin-model lines, and no line without live grants.
- SB5: the bind confirm line.
- SB6: the section is absent on Android and web.
- SB7: localeParity.

**Review.** Tier 2, fresh Sonnet. Escalate to `opus` if Gate 1 finds a new authority path.

**Size (INFERRED).** 550-800 Svelte/TS lines plus 8 locales.

**Files.** The new component and store module, `ManagerAssistantDetail.svelte`, `UtilityScreen.svelte`, `bindConfirm.ts`, `src/lang/*`, localeParity, and tests (jsdom only for sanitized markup).

### Stage G: Undo of grant writes (step list and manager)

**Mechanism** (F3).

1. **Undo ref.** `ToolStepUndo` (`toolLoop.ts:177-181`) gains a grant variant: `{kind:'grant', id, sub, grant, rootKey, run}`.
   - `folderclient.ts:523-524` emits it for grant targets.
   - The comment at `folderclient.ts:118-122` is updated.
2. **Grant twins.** `T/folderUndo.ts` gains grant twins of `listFolderUndo` and `replyUndoAvailable` (`:673,743`), keyed by `{sub, rootKey}`.
   - Consent is a live grant of `sub` at that `rootKey`, not `boundTo`.
   - The journal format is unchanged.
3. **Entry points.** The step list (`ToolStepList.svelte:26-75`) and a `FolderUndoPanel` on the manager row run undo through `createFolderUndoController.startGrant` (`src/lib/Utility/folderUndoRun.svelte.ts:163`). This is the only opener of undo runs (`openUndoRun`, `T/folderGrants.ts:356`).
4. **Availability.**
   - Follows D1 section 11: a live grant in state `ok` or `unchecked`, never Once.
   - Undo waits while A's probe count for the subject is above 0 (MC-13512). The count is reactive, so the controls re-enable when the last run ends (F17). A control that is still enabled when a run starts is refused at action time by the synchronous re-checks (`folderUndoRun.svelte.ts:164-257`).
5. **Warning line.** Remove and Remove all show one line beforehand when the grant has undoable changes. Narrow does not, because it keeps the grant live at the same `rootKey` and undo handles skip the right check (`grants.rs:559-568`).

**Invariants.**
- IG1: undo-mode handles come only from the undo UI module.
- IG2: no Undo without a live grant of the same subject and `rootKey`.
- IG3: no Undo while a counted run of the subject is live (IA6).
- IG4: workspace and grant undo refs never cross.

**Acceptance.**
- SG1: undo from the step list and from the manager.
- SG2: undo is unavailable after revoke.
- SG3: undo is blocked during a run, including while a stopped run is still unwinding beside a new send. The control re-enables after the last run ends, with no other state change.
- SG4: the Remove line shows only with undoable changes; Narrow shows none.
- SG5: workspace Undo is unchanged.

**Review.** `opus`. Contract: undo authority and the read lifecycle of the persisted journal. Failure scenario: grant entries are undone without a live grant, by another subject, across into a workspace, or during a live run.

**Size (INFERRED).** 400-600 lines plus tests.

**Files.** `toolLoop.ts`, `folderclient.ts`, `T/folderUndo.ts`, `ToolStepList.svelte`, `folderUndoRun.svelte.ts`, `FolderUndoPanel.svelte`, the B component, `src/lang/*`, tests.

### Stage D: grant-path file-changes and delete tier (#2510), TS only

**Mechanism.**

1. **Eligibility.** `folderTierEligible` (`T/folderTier.ts:99-106`) and `folderDeleteEligible` (`T/folderDeleteSwitch.ts`) accept `target.kind === 'grant'` when all of these hold:
   - the entry has the right;
   - `duration !== 'once'` (`T/folderGate.ts:308`; MC-14391);
   - `binding.undo === 'keep'`;
   - nothing is runnable;
   - the ceiling allows it.
2. **Wiring.** `tierBase` (`toolAuthorize.ts:602-613`) gains a grant scope.
   - Allowance keys use the scope `grant:<id>`, built with `allowanceKey(scope, FOLDER_DELETE_KEY or the slot, FOLDER_TIER_URL)`. The switch-off path `endFolderDeleteCover` (`endAllowancesOfClass(FOLDER_TIER_URL, FOLDER_DELETE_KEY)`, `folderDeleteSwitch.ts:104-107`) therefore also ends grant "this reply" delete allowances (G1-r2 advisory 2).
   - `ceilingAllows` (`folderTier.ts:83-93`) receives the `grant:<id>` scope string as `ws`, so a future ceiling sees grant requests apart from workspace requests. `authorityCeiling` is unset in production (G1-r2 advisory 1).
   - The saved lookup is the native row via `listFolderGrants()`, not `lookupFolderTierGrant` (`:639`).
   - The card's "always" calls `folder_grant_always_set` with the entry's handle, not `addFolderTierGrant` (`:861`).
   - The delete slot is stamped with the `readFolderDeleteSwitch` epoch. Another epoch counts as stale and is audited once (as at `:640-646`), with the once-key on `grant:<id>` (F2).
   - The switch generation checks are unchanged (`:614-636`).
   - Switch-off also calls `folder_grants_clear_delete_always` (MC-14944, MC-14397). The epoch still guards if that call fails.
3. **Audit fields** (F2; MC-13420, MC-13424, MC-13425).
   - `clearGrantAudit` removes only elements with a string `sub` (`toolAudit.ts:712-714`). `sub`, `gr`, `rt` and `dur` are written only with `folderGrant` (`:88-92`).
   - Today the tier cover (`toolAuthorize.ts:660`), the stale report (`:643`) and `covered()` (`:579`) pass none.
   - On the grant path, every entry D writes passes `folderGrant`, built as `folderGrantAuditOf` builds it (`T/folderApproval.ts:161-171`).
4. **Count.** `reserveFolderCover` and `readFolderChangeLimit` (MC-14396), shared with workspace covers.
5. **Offer** (F9). All three are needed:
   - `toolGrantsOffered()` (`toolGrants.ts:356-358`);
   - the tier conditions (`:770-775`);
   - for Remember only, store `loaded` or `missing`.
6. **UI.**
   - The card names the folder's alias and says "for this assistant".
   - The manager shows one "Saved approvals" line per slot, each with its own remove (grilling 9).
   - Narrow, Remove and Remove all show a line beforehand when they end an "always" (MC-14947).

**Error behaviour.**
- A stale or missing row falls back to the card.
- `not-saved` or `kept:false` on set gives a single approval plus the existing notice (`toolAuthorize.ts:859-864`).
- `grant-expired` on set saves nothing.
- Changed arguments are refused (`:651,674`).

**Invariants.**
- ID1: a cover needs a live grant whose current row has the slot (MC-14243).
- ID2: never Once.
- ID3: the workspace and grant scopes never answer for each other.
- ID4: one shared per-reply count.
- ID5: a delete is covered only at the current switch epoch, and switch-off ends grant delete allowances.
- ID6: no provider or model check.
- ID7: every grant-path audit entry carries `folderGrant`.

**Acceptance.**
- SD1: "this reply" covers that grant only.
- SD2: a Remember "always" survives a restart and a Session one ends at reload; both are gone after narrow, re-pick or revoke.
- SD3: Once gets a card.
- SD4: runnable files, instruction files and changes with no Undo copy get a card.
- SD5: the count is shared.
- SD6: a delete cover (saved or "this reply") holds only while the switch is on; after off and on, a fresh approval is needed.
- SD7: the line before an action that ends an "always".
- SD8: the workspace tier is unchanged.
- SD9: grant-path cover and stale entries are removed by the import and restore clear.
- SD10: no "always" offer on a `not-held` Remember store; `not-saved` gives a single approval and the notice.

**Review.** `opus`. Contract: consent, authority and the audit clear. Failure scenarios:
- a stale "always" covers;
- the scopes cross;
- a delete is covered after switch-off;
- a grant entry survives a `.bin` import clear.

**Size (INFERRED).** 450-650 TS lines plus 8 locales.

**Files.** `T/folderTier.ts`, `T/folderDeleteSwitch.ts`, `T/folderApproval.ts`, `toolAuthorize.ts`, the B component, `src/lang/*`, tests. `toolGrants.ts` is not touched.

### Stage E1: native per-run auto-create counter (MC-14941, MC-12923, MC-14945)

**Mechanism.**

1. **Create.** `CreateArgs` gains `auto?: {create:n}`.
   - n is in 1..=`AUTO_CREATE_MAX`.
   - The grant needs the Create right and must not be Once; otherwise `invalid` (MC-12941).
   - The TS wrappers `createFolderGrant` and `narrowFolderGrant` gain the `auto` argument.
2. **Narrow.** `grant_narrow` gains an optional `auto` that only lowers or removes the count.
   - An auto-only change does not bump `rev` and keeps `always`.
   - A rights narrow keeps today's rule (`N/grants.rs:814-816`).
3. **Counter on the handle** (F8). The counter lives on `HandleEntry` (`grants.rs:306-311`), which is one per grant per run.
   - `run_open` (`:874`) sets `remaining = grant.auto` and `used = 0` on non-undo handles.
   - `HandleView` (`:646-650`) gains `auto`.
   - No refill. A re-pick bumps rev, so the old handle answers `grant-expired`.
4. **Lowering.** An auto-only narrow to n' sets `remaining = min(remaining, max(0, n' - used))` on every live handle of that grant. Removal sets `remaining = 0`.
5. **Write.** `folder_write` gains `auto: bool` in the fingerprint. At step 4, under `GrantsLock`, it requires all of these:
   - `expectPreHash:"absent"`;
   - a non-undo handle at the current rev;
   - `grant.auto` set and `remaining > 0`;
   - `!runnable_name(leaf)`, the native name-rule twin of `folderRunnable` (`T/folderTier.ts:39-71`), pinned by `src-tauri/tests/fixtures/folder-runnable-cases.json`. The twin is name-only (MC-12923).

   The counter is decremented before I/O and never refunded. Any failure answers `invalid` with no I/O.

**Invariants.**
- IE1: at most n auto creates per (run, grant).
- IE2: never Once, a modify, move or delete, or an undo handle.
- IE3: runnable names are refused natively.
- IE4: a re-pick never re-arms.
- IE5: used + remaining never exceeds max(used, n').

**Review.** `opus` with WE. Contract: security enforcement. Failure scenario: more than n creates, or a runnable created without a card.

**Size (INFERRED).** 250-400 Rust lines plus tests.

**Files.** `N/grants.rs`, `N/arming.rs`, `N/write.rs`, `N/commands.rs`, `N/runnable.rs` (new), `N/grant_tests.rs`, the fixture, `T/folderBackend.ts`, `T/folderGrants.ts`.

### Stage E2: auto-create opt-in and card skip

**Mechanism.**

1. **Mirror count** (F12). `ToolLoopGrantEntry` gains the mirror count. A's `grantRunEntries` (`T/folderGrants.ts`) copies `HandleView.auto` into it, so `UC` is not edited again.
2. **Skip rule.** In `T/folderGate.ts`, `T/folderApproval.ts` and `toolAuthorize.ts`, a create when the file is not found skips the card and sends `auto:true` when all of these hold:
   - the probe says not-found;
   - the entry is not Once and has `auto`;
   - the mirror count is above 0 (decremented synchronously);
   - the file is not runnable;
   - `undo === 'keep'`;
   - the ceiling allows it.
3. **Order** (MC-14945). Auto-create comes first and never spends the shared count. After it, D's cover applies; otherwise the card shows.
4. **Card reason** (grilling 7). One line says why the card shows: count spent, a runnable name, no Undo copy, or the file exists.
5. **Audit** (F2, F16).
   - `AuditDecision` (`toolAudit.ts:35`) gains `'auto-create'`. The key list `AUDIT_ENTRY_KEYS` is unchanged.
   - The entry carries `folderGrant` and is awaited before the write.
   - `ToolApprovalLog.svelte` gains its label, and the step list marks the step.
6. **Manager control** (grilling 7).
   - "New files per reply": 1..50, default 20, offered when creating or re-picking a Session or Remember grant with Create.
   - The BATCH-GRANT 3.9 statement and the Continue line (MC-12923).
   - Off or lower is E1's auto narrow.
   - A re-pick sends the row's current `auto` (F15).

**Invariants.**
- IE6: no card is skipped without native `auto:true`.
- IE7: every auto-create entry carries `folderGrant`.
- IE8: an entry's mirror count equals the `run_open` reply's `auto` for that handle.

**Acceptance.**
- SE1: with n=2, two creates pass without a card and the third gets a card.
- SE2: `.ps1` and `.lnk` get a card.
- SE3: a modify gets a card.
- SE4: Once offers no control.
- SE5: lowering applies at the next create, and the "always" stays.
- SE6: auto first, then the tier cover.
- SE7: the card reason line.
- SE8: auto-create entries are removed by the clear.
- SE9: a re-pick keeps `auto`.

**Review.** `opus`. Contract: consent and the audit clear. Failure scenarios:
- a skip without native `auto`;
- a non-create skips its card;
- an entry survives the clear.

**Size (INFERRED).** 320-520 TS lines plus 8 locales.

**Files.** `T/folderGate.ts`, `T/folderApproval.ts`, `T/folderGrants.ts` (`grantRunEntries`), `toolAuthorize.ts`, `toolAudit.ts`, `toolLoop.ts`, `ToolApprovalLog.svelte`, `ToolStepList.svelte`, the B component, `src/lang/*`, tests.

### Stage F: PC rows

A device-runner works on the Windows 11 synthetic profile with synthetic folders and a plain-fetch mock provider (live-checks), and writes `Agents/Findings-<date>-2636-pc-rows.md`.

**D1 rows.** P1-P12, P14 and P16. P13, P15 and P17 run only if the hardware or WSL is present.

**New rows.**
- R1: a custom name and the alias `enum` in the request.
- R2: the paused line with the workspace folder present, then missing, and no grant tools.
- R3: a narrow or remove mid-reply shows "folder access changed".
- R4: grant Undo from both surfaces, with no Undo line on Narrow. A stopped run still unwinding (a slow tool call) plus a new send, in the same or another chat: Undo waits until both end, then re-enables by itself.
- R5: a "this reply" cover whose entry has `sub`.
- R6: a Remember "always" across a restart; a Session one gone after reload; both end on narrow.
- R7: auto-create with n=2, plus a `.ps1`.
- R8: v1 to v2.
- R9 (diagnostic): a pre-C build shows the unreadable notice and the bytes are kept.
- R10: a delete cover through switch on, off and on.
- R11: the moved-folder notice shows once per chat.
- R12: the plugin-model line, if a synthetic plugin provider loads.
- R13: a `.bin` import clear removes grant cover and auto-create entries.

**Android.** No device row; the Vitest `folder-unsupported` guards stand in.

## Expected files

Per stage above. New files:
- `ManagerAssistantFolders.svelte`
- `assistantFolders.svelte.ts`
- `N/runnable.rs`
- two fixture sets
- the Findings file

No store2, `.bin` or `.rtb` format changes.

## Invariants and compatibility

- **D1 invariants 1-16** are unchanged. The stage invariants are IA1-IE8.
- **MC-175, MC-223, MC-774.** Grants, names, "always" and counters are never in the database, `.bin` or `.rtb`.
  - The import and restore clears empty the grants file (MC-12544).
  - The restore resets the delete switch (MC-14398), which makes delete slots stale by epoch.
  - Grant audit entries carry `folderGrant` (ID7, IE7), so the clears of MC-13420, MC-13424 and MC-13425 remove them.
- **MC-350.** Android is untouched. The v1 to v2 migration is built (MC-14943).
- **Compatibility guards** (class C):
  - the `N/*_tests.rs` grants and roots suites;
  - the `T/tests/*` workspace tier, delete switch and undo suites;
  - the `advertisedFor` cases;
  - the `.rtb`/`.bin` clear suites and the `clearGrantAudit` suite;
  - the `ToolApprovalLog` label tests.
- **MC-697.** No rewrite: no simpler path was found in G1-r1 or G1-r2.
- **MC-3638.** Not applicable.

## Acceptance scenarios

SA1-SA11, SC1-SC9, SB1-SB7, SG1-SG5, SD1-SD10 and SE1-SE9 are listed per stage. R1-R13 are their live counterparts.

## Required tests

**Classes.**
- G: a new-rule guard. Its pre-fix base is "none": the feature is absent before its stage, so the evidence is the named mutant kill.
- C: a compatibility guard, which passes before and after.
- D: diagnostic.
- Win: runs in WE.

**Fixtures** (MC-329).
- Grants files come from the module's `encode`. v1 bytes come from main's `encode`.
- Newer-version bytes are written as a newer writer would write them.
- Scopes come from the real `buildTurnScope`. Entries come from the real `grantRunEntries` over `run_open`-shaped replies.
- Audit entries go through the real writer and `clearGrantAudit` over a fake byte store.

### Stage A tests (all class G)

| Id | Scenarios | Fixture |
|---|---|---|
| A-T1 `grant_run_advertises_grant_tools_with_alias_enum`, `two_subject_list_keeps_own`, `alias_from_grantAlias` | SA1, IA2, IA8 | `buildTurnScope` + `grantRunEntries` |
| A-T2 `workspace_folder_present_or_missing_pauses_grants`, `paused_reason_follows_resolved_kind` | SA2 | `UC` run rig, consent fake |
| A-T3 `not_bound_workspace_run_gets_both_tool_sets` | SA3 | same |
| A-T4 `run_closed_on_abort_refusal_and_throw` | SA4, SA5, IA3 | backend call log |
| A-T5 `schedules_subtasks_plugin_models_open_no_run` (schedule half is C), `plugin_model_paused_reason` | SA6, SA7 | existing rigs |
| A-T6 `rights_filter_advertised_grant_tools` | IA4 | read-only entries |
| A-T7 `run_probe_true_from_run_start_to_finally` (the probe is also read inside the `closeFolderRun` stub and is still true there), `two_overlapping_runs_first_close_keeps_probe_true_second_clears`, `unwinding_aborted_run_plus_new_run_keeps_probe_true`, `refused_send_leaves_probe_false` | SA4, IA6, SG3 | probe + two-run rig (stop, then resend in the same or another chat); a `utilityRefusal` send |
| A-T8 `bind_mid_run_does_not_change_run_grants` | SA9 | bind rig |
| A-T9 `grant_expired_and_bad_handle_are_grant_ended`, `not_consented_stays_no_folder`, `folder_changed_refusal_loop_continues`, `write_answering_grant_expired_reports_folder_changed`, `approval_log_labels_folder_changed` | SA10, IA7 | `folderTargetCheck` native stub; `folderCodeTag` via the write handler; viewer rig |
| A-T10 `open_failure_notice_named_once_per_chat`, `unsupported_skips_silently` | SA5, SA11 | run rig with two sends |

### Stage C tests

| Id | Scenarios | Class | Fixture |
|---|---|---|---|
| C-T1 `v1_file_from_main_writer_loads_and_saves_v2` | SC1 | G | v1 fixture |
| C-T2 `v2_round_trip_name_auto_always` | SC2 | G | module writer |
| C-T3 `newer_version_unreadable_kept_revoke_all_writes_empty_v2` | SC3 | G | newer-writer bytes |
| C-T4 `name_or_always_in_v1_unreadable`, `always_without_slot_right_unreadable`, `unknown_key_in_always_unreadable`, `bad_name_unreadable_and_invalid_at_create` | IC2 | G | writer output with one key changed |
| C-T5 `narrow_clears_always_in_same_write`, `repick_drops_always`, `revoke_removes_always` | SC4 | G | fake ops |
| C-T6 `always_set_needs_live_handle_at_rev`, `refuses_once_undo_handle_missing_right`, `clear_never_gated` | SC5 | G | fake |
| C-T7 `list_view_carries_name_auto_always` (Rust + TS), `grantAlias_prefers_name` | SC6, IC7 | G | list fixture |
| C-T8 `clear_delete_always_keeps_changes` | SC7 | G | fake |
| C-T9 `session_always_never_persisted_and_gone_on_page_reset` | SC8, IC5 | G | fake ops |
| C-T10 `new_commands_folder_unsupported_off_desktop` | SC9 | G | `platform_gate(false)` |
| C-C1 existing grants and roots suites | | C, Win | existing |

### Stage B tests

| Id | Scenarios | Class | Fixture |
|---|---|---|---|
| B-T1 `manager_sends_shown_name_rights_duration`, `write_right_forces_read`, `no_once_offered`, `duplicate_name_refused` | SB1 | G | wrapper spies |
| B-T2 `widen_only_by_repick`, `repick_sends_current_name`, `narrow_and_remove_act_without_dialog`, `remove_all_confirms` | SB1, IB5, IB6 | G | same |
| B-T3 `unreadable_notice_confirmed_revoke_all`, `kept_false_text`, `remember_disabled_with_reason_when_not_held` | SB2, SB3 | G | list stub |
| B-T4 `chat_line_workspace_and_plugin_reasons`, `no_line_without_live_grants` | SB4 | G | screen rig |
| B-T5 `bind_confirm_line_when_assistant_holds_grants` | SB5 | G | `bindConfirm` unit |
| B-T6 `section_hidden_off_desktop` | SB6 | G | component rig |
| B-C1 localeParity | SB7 | C | |

### Stage G tests

| Id | Scenarios | Class | Fixture |
|---|---|---|---|
| G-T1 `grant_step_undo_ref_emitted_for_grant_target`, `grant_undo_lists_by_sub_rootkey_and_runs_via_controller`, `manager_panel_undo` | SG1, IG4 | G | `folderUndoRun` rig, journal from the real grant gate |
| G-T2 `grant_undo_unavailable_after_revoke`, `waits_while_any_run_of_subject_live` (two runs), `rendered_undo_reenables_after_second_close` | SG2, SG3 | G | same + A's probe; rendered step list (jsdom), no other state change between close and assertion |
| G-T3 `remove_line_only_with_undoable_changes`, `narrow_shows_no_undo_line` | SG4 | G | B rig + journal stub |
| G-C1 workspace undo and `folderUndoRunGrant` suites | SG5 | C | existing |

### Stage D tests

| Id | Scenarios | Class | Fixture |
|---|---|---|---|
| D-T1 `grant_this_reply_covers_only_that_grant`, `ceiling_sees_grant_scope` | SD1, ID3 | G | tier rig, grant target |
| D-T2 `saved_always_honoured_then_gone_after_narrow_repick_revoke`, `session_always_from_memory` | SD2 | G | list stub |
| D-T3 `once_never_covered`, `runnable_and_no_undo_copy_carded` | SD3, SD4 | G | same |
| D-T4 `count_shared_with_workspace_covers` | SD5 | G | mixed targets |
| D-T5 `grant_delete_cover_needs_switch_epoch`, `switch_off_clears_grant_delete_rows_and_ends_this_reply`, `off_on_needs_fresh_always` | SD6, ID5 | G | switch fake |
| D-T6 `always_line_on_narrow_and_remove` | SD7 | G | B rig |
| D-T7 `grant_cover_and_stale_entries_carry_sub_and_are_cleared`, `stale_once_key_is_grant_scope` | SD9, ID7 | G | real audit writer + `clearGrantAudit` |
| D-T8 `no_always_offer_when_store_not_held`, `not_saved_is_single_approval_with_notice` | SD10 | G | list stub |
| D-C1 tier and delete-switch suites | SD8 | C | existing |

### Stage E1 and E2 tests

| Id | Scenarios | Class | Fixture |
|---|---|---|---|
| E-T1 `auto_counter_bounds_creates_per_run_grant` | IE1 | G | fake |
| E-T2 `auto_refused_for_modify_once_undo_handle_runnable` | IE2, IE3 | G | fake + fixture |
| E-T3 `repick_mid_run_does_not_rearm`, `auto_narrow_lowers_remaining_by_used_keeps_rev_and_always`, `auto_remove_zeroes_remaining` | IE4, IE5, SE5 | G | fake; n=20 with 3 used, lowered to 5, allows 2 more |
| E-T4 `runnable_twins_agree_on_fixture` | IE3 | G | shared fixture |
| E-T5 `gate_skips_card_only_for_create_with_mirror`, `third_create_carded`, `auto_first_then_tier_cover` | SE1-SE3, SE6, IE6 | G | gate rig |
| E-T6 `auto_create_audit_entry_carries_sub_and_is_cleared`, `approval_log_labels_auto_create`, `card_reason_line` | SE7, SE8, IE7 | G | real audit writer; viewer and card rigs |
| E-T7 `manager_auto_control_only_on_create_repick_session_remember`, `repick_sends_current_auto` | SE4, SE9 | G | B rig |
| E-T8 `entries_from_run_open_reply_carry_auto_count` | IE8 | G | real `grantRunEntries` over a reply with `auto` |

**Live rows.** R1-R13 and the D1 P rows; R9 is class D.

## Mutants to kill

All mutants are made in scratch, never by swapping repository files. Each one breaks one new rule. Mutants of Win tests run in WE.

### Stage A

| Mutant | Killed by |
|---|---|
| MA1: grants pass with `runFolder` set | A-T2 |
| MA2: the pause ignores `missing` | A-T2 |
| MA3: close outside `finally` | A-T4 |
| MA4: all grant tools advertised | A-T6 |
| MA5: no alias enum | A-T1 |
| MA6: probe not registered | A-T7 `run_probe_true_from_run_start_to_finally` |
| MA13: the probe is a set, deleted on the first close (F11) | A-T7 `two_overlapping_runs_first_close_keeps_probe_true_second_clears` |
| MA14: the decrement runs twice, or before `closeFolderRun` | A-T7 (the probe read inside the `closeFolderRun` stub) |
| MA16: the count is a plain `Map` (F17) | G-T2 `rendered_undo_reenables_after_second_close` |
| MA17: the increment sits before the `try`, at the point where `prepared.assistantId` is known (F18) | A-T7 `refused_send_leaves_probe_false` |
| MA7: a schedule passes grants | A-T5 |
| MA8: another subject kept | A-T1 |
| MA9: `folderTargetCheck` maps `grant-expired` to `no-folder` | A-T9 |
| MA15: `folderCodeTag` maps `grant-expired` to `no-folder` | A-T9 `write_answering_grant_expired_reports_folder_changed` |
| MA10: the notice is not de-duplicated | A-T10 |
| MA11: the producer lists when unsupported | A-T10 |
| MA12: the producer reads `view.label` directly | A-T1 `alias_from_grantAlias` |

### Stage C

| Mutant | Killed by |
|---|---|
| MC1: `v==1` only | C-T1 |
| MC2: encode writes v1 | C-T1, C-T2 |
| MC3: v3 accepted | C-T3 |
| MC4: revoke-all writes an empty v1 | C-T3 |
| MC5: narrow keeps `always` | C-T5 |
| MC6: replace carries `always` | C-T5 |
| MC7: no rev check | C-T6 |
| MC8: set allowed on Once | C-T6 |
| MC9: `always` or `name` accepted in v1 | C-T4 |
| MC10: `auto` dropped on the v2 save | C-T1 |
| MC11: the delete clear clears `changes` | C-T8 |
| MC12: a Session `always` persisted | C-T9 |
| MC13: name check removed | C-T4 `bad_name_...` |
| MC14: `deny_unknown_fields` dropped from `always` | C-T4 `unknown_key_in_always_unreadable` |
| MC15: `grantAlias` stays `label` | C-T7 `grantAlias_prefers_name` |

### Stage B

| Mutant | Killed by |
|---|---|
| MB1: Read not forced | B-T1 |
| MB2: widen by narrow | B-T2 |
| MB3: Remove all without confirm | B-T2 |
| MB4: Remember enabled while not held | B-T3 |
| MB5: chat line without live grants | B-T4 |
| MB6: section shown off desktop | B-T6 |
| MB7: duplicate name accepted | B-T1 |
| MB8: re-pick omits the name | B-T2 `repick_sends_current_name` |

### Stage G

| Mutant | Killed by |
|---|---|
| MG1: Undo without a live grant | G-T2 |
| MG2: probe ignored | G-T2 |
| MG3: Undo line always shown, or shown on Narrow | G-T3 |
| MG4: listing by `rootKey` only | G-T1 |

### Stage D

| Mutant | Killed by |
|---|---|
| MD1: Once eligible | D-T3 |
| MD2: workspace key used for a grant | D-T1 |
| MD3: lookup ignores a missing row | D-T2 |
| MD4: separate count | D-T4 |
| MD5: no epoch compare | D-T5 |
| MD6: switch-off skips the native clear and no epoch is stamped | D-T5 |
| MD7: `folderGrant` dropped from the cover | D-T7 |
| MD8: stale once-key on `tier.ws` | D-T7 |
| MD9: offer ignores the store state | D-T8 |
| MD10: grant delete allowance keyed outside `FOLDER_DELETE_KEY`, so switch-off misses it | D-T5 `switch_off_..._ends_this_reply` |

### Stages E1 and E2

| Mutant | Killed by |
|---|---|
| ME1: no decrement | E-T1 |
| ME2: re-arm on re-pick | E-T3 |
| ME3: native runnable check removed | E-T2, E-T4 |
| ME4: auto accepted with a hash | E-T2 |
| ME5: TS skip without mirror check | E-T5 |
| ME6: auto spends the tier count | E-T5 |
| ME7: auto narrow bumps rev, or ignores `used` | E-T3 |
| ME8: Once refusal at create removed | E-T2 |
| ME9: undo-handle refusal at write removed | E-T2 |
| ME10: `folderGrant` dropped from auto-create | E-T6 |
| ME11: `grantRunEntries` drops `HandleView.auto` | E-T8 |
| ME12: re-pick omits `auto` | E-T7 `repick_sends_current_auto` |

## Shared-file serialization and order

Serialize only the files that are actually shared:
- **`src/lang/*` and localeParity**: A, B, G, D, E2.
- **Native `N/grants*.rs`, `commands.rs`, `lib.rs`**: C, then E1.
- **`toolAuthorize.ts`, `T/folderGate.ts`, `T/folderApproval.ts`, `toolAudit.ts`**: A, then D, then E2.
  - #2608 shares `toolAuthorize.ts` and is ordered by merge order with a rebase.
  - `toolGrants.ts` is not touched.
- **`T/folderGrants.ts`**: A and C first, in either order; then E1; then E2.
  - A and C edit disjoint functions. A adds `grantRunEntries` and the probe count; C adds the views, `parseList` and the wrappers.
  - Whichever lands first adds `grantAlias`. The later one rebases, and C leaves the body as `name ?? label`.
- **`toolLoop.ts`**: A, then G, then E2.
- **`folderclient.ts`**: A (only if a caller needs the tag), then G.
- **`T/folderUndo.ts`**: G only.
- **`UC`**: A only. E2 fills the mirror count through `grantRunEntries` (F12).
- **`ToolApprovalLog.svelte`**: A, then E2.
- **`ToolStepList.svelte`**: A, then G, then E2.
- **The B component**: B, G, D, E2.

Parallel lanes: {A, C}, then {B, E1}.

## Risks and trade-offs

1. Writing v2 always means a downgrade loses remembered grants until revoke-all (MC-14943). The file is never corrupted.
2. Setting an "always" through a handle binds it to the rights seen on the card.
3. The alias `enum` relies on providers accepting JSON-schema `enum` (INFERRED; R1).
4. Grant chats are not streamed while tools are offered (`turnScope.ts:26-28`). B's help text says so.
5. AR-2 (MC-12926) carries into E2. L1 (MC-12542) is unchanged.
6. G adds a stage, but D and E need a visible Undo.
7. The alias is sent to the provider every turn. It is user-editable and never audited.
8. Until C lands, the alias is the label.
9. The probe counts UC sends, Continue and Hybrid, including workspace-chat runs that hold no grant handle, so grant Undo also waits during those runs. It fails closed. Compaction and scheduled runs are not counted, because they hold no grant handle today. MC-13512 says "mirroring the workspace rule", and the MC-14949 follow-up must feed the count once schedules hold grants.

## Premises

| Premise | Status |
|---|---|
| `advertisedFor` offers folder tools only for the workspace's own folder and has no `grants` input | REOPENED (`advertisedFor.ts:37-64`) |
| `TurnScopeInput.grants`; `applyTurnScope` copies it | REOPENED (`turnScope.ts:8-12,54-56`) |
| Only the interactive caller could pass grants (grep `buildTurnScope(`: 5 matches, COMPLETE) | REOPENED (`UC:2029-2032`) |
| `resolveRunFolder` kinds | REOPENED (`UC:88-121`) |
| `openFolderRun` closes when all are refused; the probe is synchronous, and while unset it answers running | REOPENED (`T/folderGrants.ts:278-291,342-349`) |
| `folderGrantUndoBlocked` reads the probe synchronously | REOPENED (`folderUndoRun.svelte.ts:56-62`) |
| A new utility run may start while an aborted run unwinds; each conversation gets its own run | REOPENED (`utilityRuns.svelte.ts:84-109`) |
| The native registry keys runs per id, with an `undo` flag and no subject query | REOPENED (`grants.rs:317,874-929,963-972`) |
| `grantsAvailable`; the store states | REOPENED (`T/folderGrants.ts:45,78-80,127-144`) |
| `FOLDER_GRANT_TOOLS` is advertised by nothing | REOPENED (`folderclient.ts:111-123`) |
| `folderTargetOf` refuses folder plus grants | REOPENED (`folderApproval.ts:127-154`) |
| `folderTargetCheck` mapping; the `FolderRootCheck` set | REOPENED (`folderGate.ts:323,345-366`) |
| The second mapping is `folderCodeTag` and `folderSharedCodeContent`, with its four callers | INHERITED FROM G1-r2 (`folderApproval.ts:320-325,344-361`; grep there COMPLETE) |
| `AuditWhy`, `AuditDecision`; `folderGrant` is the only source of `sub`; `clearGrantAudit` keys on `sub` | REOPENED (`toolAudit.ts:35-37,85-93,708-724`) |
| Viewer label switches default to `""` | INHERITED FROM G1-r2 (`ToolApprovalLog.svelte:44-77`) |
| The tier cover, stale report and `covered()` lack `folderGrant`; the offer; the not-saved fallback | REOPENED (`toolAuthorize.ts:575-582,638-664,770-778,855-866`) |
| `toolGrantsOffered()` is `!sealed` | REOPENED (`toolGrants.ts:356-358`) |
| The tier is root-only; the cover is counted per loop; `ceilingAllows` takes `ws` | REOPENED (`folderTier.ts:83-125`) |
| `endFolderDeleteCover` ends allowances by class | INHERITED FROM G1-r2 (`folderDeleteSwitch.ts:104-107`) |
| v1 `decode`; `EMPTY_V1`; the `auto` checks | REOPENED (`grants_file.rs:45-51,142-216`) |
| Narrow, persist sites; `GrantView`, `CreateArgs` (no `auto`), `HandleView`, `HandleEntry` | REOPENED (`grants.rs:306-311,596-673,779-872`) |
| A plugin model gives a tool-free run, and there is no tool channel | REOPENED (`UC:1975`); channel CONFIRMED in G1-r1 |
| `ToolStepUndo` is workspace-only; undo is attached for root targets only | REOPENED (`toolLoop.ts:175-181`); `folderclient.ts:523-524` per G1-r1 |
| Command registration, held-file lifecycle, `parseList` strictness, merged stages, #2608 scope | INHERITED FROM SIZING |
| Continue semantics | INHERITED (MC-12923) |

## Finding dispositions (r5, Gate 1 round 3)

| Finding | Disposition |
|---|---|
| F17 run count not reactive | ADDRESSED: `SvelteMap` count (A step 5, IA6); G step 4; SG3; G-T2 `rendered_undo_reenables_after_second_close`; MA16; R4 |
| F18 increment site | ADDRESSED: first statement of the `try` at `UC:1935`, decrement in its `finally` (A step 5); A-T7 `refused_send_leaves_probe_false` and the probe read inside the `closeFolderRun` stub; MA17; MA14 killer named |
| F19 "every assistant-bound run" overstated | ADDRESSED: counted runs named (UC sends, Continue, Hybrid; not compaction or schedules) in A step 5, IA6, IG3 and risk 9; a line in the follow-up issue |
| F20 "two chats" wording | ADDRESSED: A step 5, the A-T7 rig and R4 say "a stopped run still unwinding plus a new send, in the same or another chat" |
| Issue filing | This session files the stage issues ("Stage issues to file") |

## Finding dispositions (r4, Gate 1 round 2)

| Finding | Disposition |
|---|---|
| F11: the probe set drops on the first close | ADDRESSED. A step 5 keeps a per-subject count of live assistant-bound runs: incremented at run start, decremented once in `finally` after `closeFolderRun`, probe = `count > 0`. Covered by IA6, SA4, SG3, A-T7 (two overlapping runs, and abort plus resend), G-T2, R4, and mutants MA13 (set instead of count) and MA14. Uses the optional literal reading of MC-13512 (risk 9). |
| Mechanism re-check (second-reject rule) | Choice: a synchronous TS per-subject run count. Reading the native open-run state was rejected because the probe is synchronous (`folderGrants.ts:278-291`, `folderUndoRun.svelte.ts:60-62`) and the native registry holds undo runs (`grants.rs:929`) and has no subject query, so a mirror would be this same count. |
| F12: no fill site for the mirror count | ADDRESSED. A adds `grantRunEntries` in `T/folderGrants.ts`; E2 makes it copy `HandleView.auto`, so `UC` stays A-only. Covered by IE8, E-T8, ME11; E2 Files and serialization updated. |
| F13: who creates `grantAlias` | ADDRESSED. Whichever of A and C lands first adds it, and from C on its body is `name ?? label` (Summary 2, A step 3, C step 6, serialization). C-T7 and MC15 hold in either order. |
| F14: second code-mapping site | ADDRESSED. A step 7 maps `bad-handle` and `grant-expired` to `folder-changed` in `folderCodeTag` and `folderSharedCodeContent` (`folderApproval.ts`). A's Files name `folderApproval.ts` and `folderclient.ts`. Covered by SA10, A-T9 `write_answering_grant_expired_reports_folder_changed`, MA15. |
| F15: B sends `auto` before it exists | ADDRESSED. B's re-pick sends the name only (B-T2 `repick_sends_current_name`, MB8). Sending `auto` on re-pick moves to E2 (step 6, SE9, E-T7 `repick_sends_current_auto`, ME12). E1 adds `auto` to the TS wrappers. |
| F16: audit vocabulary and viewer labels | ADDRESSED. `AuditDecision` gains `'auto-create'`, and `AUDIT_ENTRY_KEYS` is unchanged (E2 step 5). `ToolApprovalLog.svelte` and `src/lang/*` gain the labels for `folder-changed` (A) and `auto-create` (E2). Tests A-T9 and E-T6 cover the labels; serialization updated. |
| G1-r2 advisory 1: ceiling scope | ADOPTED (D step 2; D-T1 `ceiling_sees_grant_scope`). |
| G1-r2 advisory 2: switch-off ends grant allowances | ADOPTED (D step 2, ID5, SD6, D-T5, MD10). |
| Simpler path | None was offered. No rewrite alternative is required. |

## Finding dispositions (r3, Gate 1 round 1)

G1-r2 checked all of these as RESOLVED; advisory 1 was reopened as F11 and fixed in r4.

| Finding | Disposition |
|---|---|
| F1 alias never switches to the name | ADDRESSED by `grantAlias` (IA8, MA12, C-T7, MC15); first-lander wording in F13 |
| F2 grant-path audit lacks `folderGrant` | ADDRESSED (D step 3, ID7, IE7, D-T7, E-T6, MD7, MD8, ME10, R13) |
| F3 G under-scoped | ADDRESSED (G Files, `opus`, IG4, MG4) |
| F4 Narrow never ends Undo | ADDRESSED (G step 5, G-T3, MG3) |
| F5 `grant-expired` collapse | ADDRESSED (A step 7); second site in F14 |
| F6 silent on unsupported platforms | ADDRESSED (A step 2, SA11, A-T10, MA11) |
| F7 re-pick keeps the name | ADDRESSED (B step 4, IB6, B-T2, MB8); `auto` part in F15 |
| F8 E1 lowering and key | ADDRESSED (E1 steps 3-4, IE5, E-T3, ME7) |
| F9 "always" on an unsaveable store | ADDRESSED (D step 5, SD10, D-T8, MD9) |
| F10 mutant gaps | ADDRESSED (MC13, MC14, ME8, ME9) |
| Advisories 1-3 | Adopted; 1 is corrected by F11 |

## Finding dispositions (grilling, r2; `%TEMP%\accessdesign\GRILL.md`)

| Item | Disposition |
|---|---|
| 1 plugin-model silent | ADDRESSED by MC-14946 (A, B) |
| 2 schedules and sub-tasks | ADDRESSED by MC-14949, a scope cut (B line, follow-up issue) |
| 3 name sent to the provider | ADDRESSED by MC-14947 (C, B, `grantAlias`) |
| 4 open-failure notice | ADDRESSED, designer decision (R) (A) |
| 5 access ends mid-run | ADDRESSED by MC-14948 (A) |
| 6 destructive confirms | ADDRESSED by MC-14947 (B, G, D) |
| 7 auto-create unit and wording | ADDRESSED, designer decision (R) (E2) |
| 8 Remember on a store not held | ADDRESSED, designer decision (R) (B) |
| 9 listing of "always" | ADDRESSED, designer decision (R) (D) |
| 10 downgrade | ADDRESSED: limitation in C's PR body; R9 |
| 11 breadth of the paused line | ADDRESSED, designer decision (R) (B) |
| 12 no streaming | ADDRESSED, designer decision (R) (B) |
| r1 Q1-Q7 | ADDRESSED by MC-14944 to MC-14947 |

## Stage issues to file (dependency order)

One PR per issue. This #2636 session files the stage issues and the follow-up (not lane A); then #2636 closes (MC-14770). #2510 closes with D.

1. **"Assistant folders A: grants enter chat runs without a workspace folder (run producer)"**
   - **Goal.** Wire `openFolderRun` into Utility and Hybrid chat runs:
     - the pause rule;
     - grant tools with an alias enum (`grantAlias`, `grantRunEntries`);
     - close in `finally`;
     - the per-subject run-count probe;
     - the `folder-changed` refusal at both mapping sites, with its log label;
     - the named open-failure notice;
     - the silent skip off desktop;
     - the MC-14517 re-review.
   - **Depends on.** None (parallel with C; whichever lands first adds `grantAlias`).
   - **Review.** Tier 2, critical (security enforcement, undo wait), `opus`.
   - **Refs.** MC-14940, MC-14946, MC-14948, MC-14949, MC-14517, MC-13512; DESIGN.md "Stage A". Refs #2636 and #2150.
2. **"Assistant folders C: grants file v2 (name, saved always incl. delete slot), forward migration, list fields"**
   - **Goal.** Read v1 and v2 and always write v2; the `name` and `always` row keys; the always set and clear commands and the delete clear; the view fields; `grantAlias` = `name ?? label`.
   - **Depends on.** None (parallel with A).
   - **Review.** Tier 2, critical (persisted format), `opus` + WE.
   - **Refs.** MC-14942 to MC-14945, MC-14947, MC-12940, MC-12941; DESIGN.md "Stage C". Known limitation: downgrade.
3. **"Assistant folders B: access manager in the assistant view, chat folder line, bind confirm line"**
   - **Goal.**
     - The per-assistant section: add with name, rights and duration; narrow; re-pick (keeps the name); remove; Remove all.
     - The unreadable notice and the store states.
     - The chat lines and the bind line.
     - en plus 7 locales.
   - **Depends on.** A, C.
   - **Review.** Tier 2, fresh Sonnet; ui-copy, translator, frontend-design.
   - **Refs.** MC-14940, MC-14946, MC-14947, MC-14949, MC-12540; DESIGN.md "Stage B".
4. **"Assistant folders G: Undo of grant writes in the step list and the access manager"**
   - **Goal.** The grant undo ref, grant listing twins, a `FolderUndoPanel` per grant, waiting on A's run count, and the Undo line before Remove.
   - **Depends on.** A, B.
   - **Review.** Tier 2, critical, `opus`.
   - **Refs.** MC-13511, MC-13512, MC-12541, MC-14947; DESIGN.md "Stage G".
5. **"Assistant folders D: file changes and deletes, "this reply" and saved "always", on folder grants (#2510)"**
   - **Goal.**
     - Grant scope in the tier and in delete eligibility.
     - The native v2 row as the saved approval.
     - The switch epoch and switch-off clear.
     - The shared count.
     - Grant audit fields.
     - The offer and not-saved rules.
     - The card copy and the "Saved approvals" lines.
   - **Depends on.** C, B, G.
   - **Review.** Tier 2, critical, `opus`.
   - **Refs.** MC-13420, MC-13424, MC-13425, MC-14241, MC-14391, MC-14392, MC-14396..14399, MC-14942, MC-14944, MC-14945; DESIGN.md "Stage D". Closes #2510.
6. **"Assistant folders E1: native per-run auto-create counter"**
   - **Goal.** `auto` on create and narrow, including the TS wrappers; per-handle counters; lowering by `used`; `folder_write auto`; the native runnable twin.
   - **Depends on.** C.
   - **Review.** Tier 2, critical, `opus` + WE.
   - **Refs.** MC-14941, MC-14945, MC-12923, MC-12940, MC-12941, MC-12926; DESIGN.md "Stage E1".
7. **"Assistant folders E2: auto-create opt-in in the manager and card skip for new files"**
   - **Goal.**
     - The mirror count filled by `grantRunEntries`.
     - The card skip within the count: auto first, then the tier.
     - The card reason line.
     - The `auto-create` decision with grant fields and a log label.
     - The "New files per reply" control; a re-pick keeps `auto`.
   - **Depends on.** E1, D, G.
   - **Review.** Tier 2, critical, `opus`; ui-copy, translator.
   - **Refs.** MC-12923, MC-14941, MC-14945, MC-12926, MC-13424; DESIGN.md "Stage E2".
8. **"Assistant folders F: PC rows for the access manager, grant runs, file-changes tier and auto-create"**
   - **Goal.** The D1-5 P-row subset plus R1-R13 on the Windows 11 synthetic profile, with a findings report.
   - **Depends on.** All the stages above.
   - **Review.** Device-runner; docs PR.
   - **Refs.** D1-DESIGN "PC rows"; DESIGN.md "Stage F".

**Follow-up issue (not a stage): "Assistant folder grants in scheduled runs and sub-tasks (follow-up of #2636, MC-14949)".**
- Deferred by the MC-14949 scope cut: scheduled runs and sub-tasks stay grant-free, and the manager says so.
- Needs sizing against MC-14240 and MC-14242.
- A scheduled run that holds grants must feed A's run count (MC-13512).
- Refs #2636 and #2150.

## Open items

- O1: closed by G1-r1.
- O2: the Orchestrator records that A takes D2-1's standing-grant run part, and checks whether an existing D2-1 issue needs a scope note.
- Artifacts: this scratch file only. No repository writes.
