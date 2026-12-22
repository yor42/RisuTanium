STATUS: PLAN READY

# #2673 stage B plan r2: assistant access manager (D1-4) and chat lines

Designer plan r2, 2026-12-22.

- **Base:** worktree `folderB`, branch `claude/folderB` at `origin/main` `c931dddb1`. A #2671 and C #2672 are merged.
- **What this revision answers:** Gate 1 r1 (`%TEMP%\folderB-gate1\G1-r1.md`, [REJECT] on F1). It also folds in the maintainer rulings MC-15180..MC-15183 (`Agents/mc/folderB.md`). See "Finding dispositions".
- **Where this file goes:** the Orchestrator copies it to `Agents/stages/2636/stageB/PLAN-B.md`. The designer has no repository grant.

**By reference to `Agents/stages/2636/DESIGN.md`:**
- "Stage B" (l.266-325);
- "Stage B tests" (l.616-626);
- "Mutants Stage B" (l.712-723);
- "Shared-file serialization" (l.766-785).

**Citations** are `file:line` at the base.

**Abbreviations:**

| Short | Path |
|---|---|
| `FG` | `src/ts/process/mcp/folder/folderGrants.ts` |
| `FR` | `src/ts/process/mcp/folder/folderRights.ts` |
| `UC` | `src/ts/process/utility/utilityConversation.svelte.ts` |
| `AF` | new `src/ts/manager/assistantFolders.svelte.ts` |
| `MF` | new `src/lib/Manager/ManagerAssistantFolders.svelte` |

## Summary

1. **What B adds:**
   - the per-assistant folder access section (`MF`);
   - one app-wide reactive grants cache (`AF`);
   - the paused chat line in `UtilityScreen.svelte`;
   - the bind confirm line in `bindConfirm.ts`;
   - copy in 8 locales;
   - new manager theme parts.
2. **What B leaves alone:**
   - no change to native code, `FG`, `UC` or any format;
   - every call goes through the existing wrappers (`FG:424-547`), and gating stays in `gatedCall` (`FG:398-418`);
   - no new authority path, so B stays Tier 2 with a fresh Sonnet gate.
3. **Cache refresh points:**
   - section mount, each section action and each pick;
   - UtilityScreen, when the bound assistant changes and when a run ends;
   - right before the bind confirm (awaited).

   Rules:
   - `refreshFolderGrants()` settles only once the newest list has been applied (F2).
   - `bindConfirmText` stays synchronous.
   - An unknown or failed list shows the bind line (MC-15183).
4. **Rulings applied:**
   - MC-15180: Discover and Read are pre-checked.
   - MC-15181: duplicate names are refused ignoring case, across all rows.
   - MC-15182: "Choose again" on another folder becomes an add form.
   - MC-15183: the bind line shows when access is unknown.
5. **Tests and mutants:**
   - B-T1..B-T7 (class G, pre-fix base none) and B-C1..B-C3;
   - mutants MB1-MB8 from DESIGN, plus MB9-MB16 and MB12b.
6. **Open items:** none for the maintainer. Gate 1 r1 already accepted the A0 amendments; r2 adds four refusal texts (F4), listed in A0.

## Requirements and scope

**In scope** (DESIGN l.270-301; MC-14940, MC-14946, MC-14947, MC-14949, MC-15010, MC-15180..MC-15183):
- The section: rows, add, narrow, re-pick (widen), remove, and "Remove all" for this assistant.
- The unreadable notice with the app-wide revoke-all.
- The `kept:false` texts and the help lines.
- The two chat lines and the bind confirm line.
- Copy and theme parts.

**Out of scope**, built later at the interface points in A9:
- **G (#2674):** the Undo line before Remove and Remove all, and the row's `FolderUndoPanel`.
- **D (#2675):** the "always" line before Narrow, Remove and Remove all, and the "Saved approvals" lines.
- **E2:** the `auto` control and `auto` on re-pick.
- **Not here:** Once grants and in-chat requests (D2-1, D2-2), and schedules and sub-tasks (MC-14949, a scope cut with follow-up #2679; background only).

No stubs are built for any of these.

## Approach and stages

One PR, one implementation stage.

### A0. Amendments to the DESIGN file list

The Gate 1 r1 reviewer accepted the files and the first two texts (MC-091 prerequisites).

**Extra files:**
- `managerOpen.ts:14-28` gains `focusFolders?: boolean`.
- `ManagerScreen.svelte:54-57` sets `assistantNav.foldersFocus`.
- `assistantNav.svelte.ts:34` gains `foldersFocus = $state(false)`.
- These three mirror `focusVoice`.
- `registries/manager.ts:14-26` (`MANAGER_REACH`) must list the new interactive parts, because `managerParts.test.ts:81-86` recomputes reach from the markup.

**Texts beyond DESIGN B.6:**
- Accepted in r1:
  - a grant `overlap` text. An overlap is also with a workspace root or another subject's grant (`grants.rs:439-453`), while `en.ts:7323` names only assistants.
  - "folder access can't be shown right now", for a failed list.
- New in r2 (F4), for Gate 1 to accept:
  - `io`: "couldn't reach folder access, try again";
  - `invalid`: "this choice can't be used, choose the folder again";
  - `folder-unsupported`: "folder access isn't available here";
  - a generic "folder access couldn't be changed" for every other code.

### A1. The cache, `AF` (DESIGN l.272)

There is one app-wide snapshot, because `folder_grants_list` returns every subject (`FG:424-429`).

**`folderGrantsSnapshot`** is a `$state` holding one of:
- `unknown`
- `unavailable`
- `failed {code}`
- `ready {grants, store}`

**`refreshFolderGrants(): Promise<void>`** (F2):
- Each call takes `gen = ++seq`.
  - If `!grantsAvailable()` (`FG:93-95`), it applies `unavailable` at once.
  - Otherwise it awaits `listFolderGrants()`. Its reply is applied only if `gen === seq` at arrival. A `folder-unsupported` reply is applied as `unavailable`.
- The previous snapshot stays in place while the call is pending. It is never reset to `unknown`, so the chat line does not flicker.
- The promise settles only once the snapshot holds the reply of a call issued at or after this one.
  - Mechanism: a module `latest: Promise<void>`, replaced by each call.
  - A superseded caller, after its own reply, awaits `latest` in a loop until no newer call is in flight.
  - So every awaiting caller sees the newest result.

**`assistantFolderGrants(id)`:**
- every row with `subject.kind === 'assistant' && subject.id === id`;
- null unless the snapshot is `ready`.

**`assistantHoldsFolderAccess(id)`** returns `'yes' | 'no' | 'unknown'`:
- `'no'` first whenever `!grantsAvailable()` or the snapshot is `unavailable` (MB16 guard);
- `'unknown'` for `unknown` or `failed`;
- otherwise `'yes'` exactly when a row of the assistant has `duration !== 'once'`. These are the rows A opens (`UC:145-149`).

**Helpers:**
- pure `grantFormRequest(form, pick, rows)` and `grantRefusalText(code)`;
- `resetFolderGrantsCacheForTests()`, which sets `seq = 0`, `latest` resolved and the snapshot `unknown`. It mirrors `FG`'s `resetFolderGrantsForTests` (`FG:698`). Every `AF`, `MF`, screen and `bindConfirm` test calls it in `beforeEach` (F1). No `vi.resetModules`.

### A2. Refresh points

**Section:**
- It refreshes on mount and after each action: create, narrow, revoke, revoke of the subject, revoke all.
- The section is `acting` from the tap until that refresh settles. All its controls are disabled meanwhile.

**Pick:** after every pick, the refresh is awaited before the form shows. Duplicate and replace detection then read fresh rows.

**UtilityScreen:** an `$effect` refreshes when `boundAssistantId` becomes non-null and when `running` turns false.

**Bind:**
- `bindPick` (`UtilityScreen.svelte:302-312`) awaits `refreshFolderGrants()`, then calls `bindSavedConversation` unchanged. That is its only caller (`UC:3027`).
- `bindConfirmText` (`bindConfirm.ts:12-31`) reads `assistantHoldsFolderAccess` synchronously.
- It adds `language.utility.bind.bindFolderAccess(name)` before the schedules line, unless the answer is `'no'` (MC-15183).

**Accepted staleness:**
- A revoke-all by an import or restore, or a grant change in another path, shows only at the next refresh point.
- The worst effect is informational, because the cache is never authority (`UC:2094-2096`).

### A3. The section, `MF`

**Placement and gating:**
- Mounted in `ManagerAssistantDetail.svelte` after the memory block (`:250-259`) and before Start (`:261`), with `disabled={busy}`.
- The detail sits under `{#key nav.selectedId}` (`ManagerAssistants.svelte:69`, per G1-r1), so form state never crosses assistants.
- Its first statement checks `grantsAvailable()`. Off desktop it renders nothing and calls nothing. This is the single kill point of MB6.

**Content, top to bottom:**
1. A heading, "Folder access" (`tabindex="-1"`).
2. Three static help lines (DESIGN l.281-284):
   - Session ends at window reload.
   - Replies in folder chats appear at once instead of streaming.
   - Folder access works in chats only (MC-14949).
3. The unreadable notice (A6).
4. The rows (A4), then "Add folder" (A5), then "Remove all" (A7).
5. A `role="alert"` notice and a polite live region.

**When the list has `failed`:**
- the list-failure text and a Retry button;
- Add stays disabled until the snapshot is `ready`.

### A4. Row (keyed by grant id)

**Shown:**
- the alias (`grantAlias`, `FG:50-52`);
- the canon path;
- the rights, in `FOLDER_RIGHTS` order (`FR:9`);
- the duration;
- the `state` when it is not `ok`.

**"Change access"** is a disclosure (`aria-expanded`) with one checkbox per right:
- **A held right:** unchecking calls `narrowFolderGrant(id, held minus it)` at once, with no dialog (MC-14947).
- **A right not held:** disabled, with "Choose the folder again to add access" (IB2).
- **The last held right:** disabled, because the native side refuses an empty set (`grants.rs:140`).
- **Read:** disabled while any write right is held (D-07; `grants.rs:132-140`).

**Actions:**
- "Choose again" runs A5.
- "Remove" calls `revokeFolderGrant(id)` at once.

### A5. Add and re-pick flow

**1. Pick.** Call `pickFolderGrant(subject)`.
- If cancelled: focus returns to the opener.
- If refused: show `grantRefusalText(code)`.

**2. Choose the mode.** Refresh, then set the mode from the picked folder:
- **Replace:** a row of this assistant has `canon === pick.canon`. The native side replaces on the same subject and canon (`grants.rs:442-448`).
- **Add:** every other case. This includes a row's "Choose again" that returns a different folder. The form is titled with that folder, and the old row is untouched (MC-15182).

**3. Form fields:**
- The folder's label and path.
- **"Name the assistant sees":**
  - prefilled with the label (add) or `grantAlias(row)` (replace);
  - help text says the assistant sees this name, never the path.
- **Rights:**
  - Add pre-checks Discover and Read (MC-15180). Replace starts from the row's rights.
  - Checking a write right checks Read and disables it, with the reason.
- **Duration** (radios):
  - Only Session and Remember are offered (no Once, D-18). Add defaults to Session.
  - Replace never offers a lower duration than the row's, because the native side answers `overlap` (`grants.rs:445-447`). A Remembered row shows Session disabled with "remove it and add it again".
  - Remember is disabled when `store` is `not-held` or `unreadable`, with each reason linked by `aria-describedby`.
  - **No selectable duration (F4):** a replace of a Remembered row while the store is `not-held` or `unreadable` offers no selectable duration. The submit ("Give access") is then disabled, and both reasons are shown.

**4. Name rule:**
- Let `v` be the trimmed field.
- `name` is sent only when `v !== ''` and `v !== pick.label`. Otherwise the key is omitted (MC-15010).
- So an unedited re-pick of a named row sends `row.name` (IB6), and an emptied field falls back to the label.

**5. Checks before any call.** Each refusal sends nothing.
- More than 128 UTF-8 bytes (`TextEncoder`; `grants.rs:52-58`).
- A `\p{Cc}` character.
- A duplicate:
  - the resulting alias (`v` if sent, else `pick.label`) equals, ignoring case, `grantAlias` of another row of this assistant;
  - every duration counts, and the replaced row is excluded (MC-15181);
  - so a re-pick never compares a row with its own alias.

**6. Create.** `createFolderGrant({claim, subject, rights, duration, name?})`, built by `grantFormRequest`, with rights in `FR` order (IB1).

**7. Result:**
- **On success:** close the form, refresh, focus the row's alias, and announce.
- **On a refusal:** show a notice and keep the form open.
- **On `claim-gone`:** also close the form (`grants.rs:424-427`; the TTL is at `:43`).

### A6. Store states

**`unreadable`:**
- A `role="alert"` notice whose only action is "Remove all saved folder access".
- **The confirm** (`alertConfirm`, `alert.ts:559`):
  - Its text says it removes folder access for every assistant on this device, saved and session alike, and that folders must be chosen again (F4).
  - On yes: `revokeAllFolderGrants()`, then a refresh.
- `io` shows a "couldn't clear" text (MC-14947).

**`not-held`:** Remember is disabled with its reason.

**`missing` and `loaded`:** normal.

### A7. "Remove all"

- Shown while there is at least one row.
- A confirm names the assistant and the count, then `revokeFolderGrantsOfSubject(subject)` runs.
- Only the two Remove-all actions confirm (IB5).

### A8. Texts

**`kept:false`:**
- Remove and Remove all use the D1 section 10 text (D1-DESIGN l.278).
- Narrow uses a narrow variant.

**"Works in chats only"** is static help.

**`grantRefusalText`**, in this order:
1. **New texts:** `claim-gone`, `not-saved`, `overlap`, `io`, `invalid`, `folder-unsupported`, plus the duplicate, length and control-character name refusals.
2. **`grant-expired`:** reuses `folderBindRestoring` (`en.ts:7325`).
   - Caveat (F4): `refusalOf` also answers it for an assistant that no longer accepts work (`FG:302-309`), where "A restore is running" is wrong.
   - The reach is small, because the detail is `busy` while deleting and closes when the assistant is gone (`ManagerAssistantDetail.svelte:50-55`). Accepted and noted for F.
3. **Pick-class codes:** `drive-root`, `profile-root`, `app-data`, `floor-dir`, `this-pc`, `wsl-folder`, `other-share`, `profile-share`, `unverifiable`, `sync-folder` and `unusable`.
   - These go through `workspacePickRefusal(code, null, language.utility.workspaces)` (`folderShare.ts:139-154`).
   - The share is unnamed.
4. **Every other code:** the generic grant text.

### A9. Interface points for G, D and E2

- The row action group (`data-part="manager-folder-actions"`):
  - G's Undo line (Remove) and D's "always" line (Narrow, Remove) render directly above it.
- The "Remove all" group: G's and D's lines go above its button.
- The row body after the actions: G's `FolderUndoPanel` and D's "Saved approvals" lines.
- `grantFormRequest` and the form state type in `AF`: E2 adds `auto` and extends A5 step 4's replace branch (E-T7).

### A10. The chat line (`UtilityScreen.svelte`)

**Inputs:**
- **`workspaceFolder`:**
  - An `$effect` on `boundWorkspace` (`:257`) and on run end calls `resolveRunFolder` (`UC:107-125`), guarded by liveness.
  - It sets `workspaceFolder = boundWorkspace !== null && kind !== 'not-bound'`, as at `UC:2092`.
  - While pending, the value is unknown and no workspace line shows.
- **`toolFree`:** `chosen !== undefined && isPluginModel(chosen.model)` (`:186-190`; `src/ts/model/pluginModel.ts:8`).
- **`paused`:** `grantsPausedFor({workspaceFolder, toolFree})` (`UC:135-140`).

**Shown only when all of these hold:**
- `boundView?.readable === true` (`:178`; F4: an unreadable assistant cannot be focused, per `ManagerScreen.svelte:54`);
- `assistantHoldsFolderAccess(boundAssistantId) === 'yes'`;
- `paused !== null`.

`grantsAvailable()` is not tested here, because `assistantHoldsFolderAccess` already answers `'no'` off desktop (MB16).

**Shape and action:**
- A full-width `<button>` (`min-h-11`, wrapping), after the server notices (`:687-693`).
- A tap calls `openManager({tab:'assistants', focusAssistantId, focusFolders:true})`.
- The section focuses its heading once, as in `ManagerAssistantVoice.svelte:87-94`.
- No `data-part`, because UtilityScreen has none.

### A11. Layout and accessibility

**Scope:** desktop only, so the Note 9 floor means a 360 CSS px window and 200% zoom.

**Layout:**
- `min-h-11` (44 px) on every control.
- Whole-label checkbox and radio rows.
- `flex-wrap`, and `[overflow-wrap:anywhere]` on the alias, path and notices.
- No fixed widths.
- Theme colours only.

**Accessibility:**
- Fieldsets with legends.
- `aria-describedby` reasons.
- `role="alert"` notices and an sr-only `role="status"`.

**Focus after each action:**
- After add: the new or replaced row's alias.
- After narrow: the same checkbox.
- After remove: the next row's alias, else the previous row's, else the heading.
- After Remove all or revoke-all: the heading.
- After cancel: the opener.

### A12. Copy

**New keys:**
- `language.utility.manager.folders.*`
- `language.utility.bind.bindFolderAccess(name)`
- `language.utility.grantsPaused.{workspace,pluginModel}`

**Process:**
- English follows the ui-copy skill.
- The translator writes 7 locales (MC-058).
- Layout follows frontend-design.

## Expected files

**New:**
- `MF`
- `AF`
- `src/lib/Manager/ManagerAssistantFolders.svelte.test.ts`
- `src/ts/manager/assistantFolders.svelte.test.ts`
- `src/lib/Utility/tests/UtilityScreen.grantsLine.svelte.test.ts`

**Edited:**
- `ManagerAssistantDetail.svelte`
- `ManagerScreen.svelte`
- `assistantNav.svelte.ts`
- `managerOpen.ts`
- `UtilityScreen.svelte`
- `bindConfirm.ts`
- `areaParts.ts` (`MANAGER_PART_NAMES`)
- `registries/manager.ts` (`MANAGER_REACH`)
- `src/lang/{en,ko,cn,zh-Hant,ja,de,es,vi}.ts`
- `bindConfirm.test.ts`
- `UtilityScreen.bind.svelte.test.ts`

**Not touched:** `FG`, `FR`, `UC`, native code, `folderShare.ts`, `WorkspaceManager.svelte`.

**Parts:** literal `manager-*` `data-part` values:
- `manager-folders`
- `-heading`
- `-help`
- `-notice`
- `-remove-all`
- `manager-folder-row`
- `-alias`
- `-meta`
- `-rights`
- `-actions`
- `-form`

The census decides which of these are reach. There is no new guard (MC-3638).

## Invariants and compatibility

- **IB1-IB6:** as in DESIGN l.304-309.
- **IB7:** the cache is never authority.
- **IB8:** `name` is sent only when it is non-empty and differs from the label.
- **IB9:** the bind line is left out only on `'no'`.
- **IB10:** a superseded refresh never settles on an older snapshot than the newest issued call's.
- **Compatibility:**
  - MC-175, MC-223, MC-774 and MC-350: no data or format change, and Android is unchanged.
  - MC-697: no rewrite.
  - MC-3638: parts only.

## Acceptance scenarios

- **SB1-SB7:** as in DESIGN l.311-318.
- **SB8:** an add of a held folder becomes a replace and keeps its name.
- **SB9:** the bind confirm reflects grant changes made after the last refresh.
- **SB10:** the list-failure state.
- **SB11:** a replace of a Remembered row on an unheld store cannot be submitted, and shows both reasons.

## Required tests

**Class and environment:**
- Every G test has pre-fix base "none", and its evidence is the named mutant kill (DESIGN l.574).
- There are no regression reproducers.
- New files run in the default environment. The existing UtilityScreen rigs keep their jsdom header.
- No assertion concerns sanitizer output.

**Rig rules (F1, F3):**
- `beforeEach` calls `resetFolderGrantsCacheForTests()` and resets the `FG` spies.
- `vi.mock` of `FG` keeps `grantAlias` real via importActual and spies on:
  - `grantsAvailable` (default true);
  - `listFolderGrants` (rows in the exact `FolderGrantView` shape `parseList` emits, MC-329);
  - `pickFolderGrant`, `createFolderGrant`, `narrowFolderGrant`, `revokeFolderGrant`, `revokeFolderGrantsOfSubject` and `revokeAllFolderGrants`.
- `FOLDER_RIGHTS` is imported from `FR`.
- `src/ts/alert` is mocked for `alertConfirm`.

| Id | Cases | Scenario | Class | Fixture |
|---|---|---|---|---|
| B-T1 | `manager_sends_shown_name_rights_duration`: edited "Notes", Create, Remember, and the exact args of one create call. `unedited_name_not_sent`: `'name' in arg` is false. `defaults_discover_and_read`. `write_right_forces_read`. `no_once_offered`. `duplicate_name_refused`: exact, case-only, and an unedited label equal to another alias; no create. `name_over_128_bytes_refused`: 43 x U+AC00. | SB1, IB1, IB3, IB8 | G | `MF` rig |
| B-T2 | `widen_only_by_repick`. `repick_sends_current_name`: named row gives "Notes"; a null name gives no key. `repick_own_alias_not_duplicate`: unedited and named, each one create. `add_of_held_folder_keeps_name`. `other_folder_from_choose_again_is_add` (the old row is not revoked). `narrow_and_remove_act_without_dialog`. `remove_all_confirms`. | SB1, SB8, IB2, IB5, IB6 | G | same |
| B-T3 | `unreadable_notice_confirmed_revoke_all`: false, then true, then one revoke-all, then a list. `revoke_all_confirm_names_every_assistant`. `kept_false_text`: remove, remove all, narrow. `remember_disabled_with_reason_when_not_held`: `not-held` and `unreadable` disabled with the reason; `loaded` enabled. `remembered_repick_unheld_store_blocks_submit`: Give access disabled, both reasons, no create. `list_failed_shows_retry_add_disabled`. `refusal_texts_io_invalid_unsupported` (each its own key, not `folderRefusedUnusable`). | SB2, SB3, SB10, SB11 | G | list stub |
| B-T4 | `chat_line_workspace_and_plugin_reasons`: consented workspace with root missing, a plugin model, and a tap calling `openManager` with `focusFolders`. `no_line_without_live_grants`: only a Once row, another assistant's rows, a failed list, nothing paused. `no_line_for_unreadable_bound_assistant`. | SB4 | G | `UtilityScreen.grantsLine` rig; `folderConsent` and `folderGate.folderRootCheck` mocked |
| B-T5 | Unit `bind_confirm_line_when_assistant_holds_grants`: `'yes'` and `'unknown'` give the line; `'no'` gives none. Screen `bind_confirm_reads_fresh_list` (F1): (a) the stub lists no grant of A, the test awaits `refreshFolderGrants()` and asserts the snapshot `ready` and holds `'no'`; the stub then gains a Session grant of A; bindPick; the confirm text has the line. (b) The reverse: `ready` with A's grant (holds `'yes'`), the stub drops it, bindPick, and the confirm text has no line. | SB5, SB9, IB9 | G | `bindConfirm.test.ts` (real `AF`, mocked `FG`); `UtilityScreen.bind` rig |
| B-T6 | `section_hidden_off_desktop`: `grantsAvailable` false, no `manager-folders` node, no list or pick call. `chat_line_absent_off_desktop`: a `ready` snapshot holding A's grant is applied first, then `grantsAvailable` turns false, and there is no line. `bind_line_absent_off_desktop`: the same order, and no line. | SB6, IB4 | G | `MF` rig, screen rig, `bindConfirm` unit |
| B-T7 | `refresh_last_issued_wins`: call 1 is issued, then call 2; reply 2 arrives, then reply 1; the snapshot is reply 2. `superseded_caller_settles_on_newest` (F2): call 1's promise has not settled while call 2 is pending, and after it settles the snapshot is reply 2. `snapshot_kept_while_pending`: `ready` stays `ready` during a refresh. `holds_counts_non_once_only`. | IB7, IB10 | G | `AF` unit with deferred list stubs |
| B-C1 | `localeParity` | SB7 | C | existing |
| B-C2 | `managerParts.test.ts` | | C: passes on main before and after; fails until parts are registered | existing |
| B-C3 | existing `bindConfirm`, `UtilityScreen.*` and `Manager*` suites, which are off desktop in their rigs | | C | existing |

## Mutants to kill

Each mutant is made in scratch and breaks one rule.

| Mutant | Killed by |
|---|---|
| MB1: Read not forced | B-T1 `write_right_forces_read` |
| MB2: widen by narrow | B-T2 `widen_only_by_repick` |
| MB3: Remove all without a confirm | B-T2 `remove_all_confirms` |
| MB4: Remember enabled while not held | B-T3 `remember_disabled_with_reason_when_not_held` |
| MB5: the chat line without live grants (`!== 'no'`, or Once counted) | B-T4 `no_line_without_live_grants` |
| MB6: the guard removed from `MF` | B-T6 `section_hidden_off_desktop` |
| MB7: a duplicate name accepted | B-T1 `duplicate_name_refused` |
| MB8: the re-pick omits the name | B-T2 `repick_sends_current_name` |
| MB9: the label sent when unedited | B-T1 `unedited_name_not_sent` |
| MB10: length counted in characters | B-T1 `name_over_128_bytes_refused` |
| MB11: `bindPick` does not refresh | B-T5 screen (a) and (b): the snapshot stays `ready` and stale, so (a) shows no line and (b) shows one |
| MB12: no generation check (the late old reply applied) | B-T7 `refresh_last_issued_wins` |
| MB12b: a superseded caller settles on its own reply | B-T7 `superseded_caller_settles_on_newest` |
| MB13: the bind line left out on `'unknown'` | B-T5 unit `'unknown'` case |
| MB14: replace detection removed | B-T2 `add_of_held_folder_keeps_name` |
| MB15: Narrow or Remove asks to confirm | B-T2 `narrow_and_remove_act_without_dialog` |
| MB16: the off-desktop `'no'` removed from `assistantHoldsFolderAccess` | B-T6 `chat_line_absent_off_desktop` and `bind_line_absent_off_desktop` |
| MB17: the self-alias not excluded at replace | B-T2 `repick_own_alias_not_duplicate` |

## Risks and trade-offs

1. The cache is stale between refresh points; the effect is informational (IB7).
2. One extra IPC round trip happens before the bind confirm.
3. Share-unnamed texts are used for `other-share` and `profile-share`.
4. `grant-expired` can show restore wording for an assistant being deleted (A8 caveat).
5. If an existing Manager rig reports desktop, B-C3 catches it.

## Finding dispositions (Gate 1 r1)

- **F1 (SUBSTANTIVE): ADDRESSED.**
  - B-T5 screen case (a) sets a `ready` snapshot without A's grant, then adds the grant; case (b) is the reverse.
  - MB11 is killed by both.
  - MB13 is killed by the unit `'unknown'` case, not by (b), because (b) never reaches `'unknown'`.
  - Reset rule: the exported `resetFolderGrantsCacheForTests()` runs in every `beforeEach` (A1, rig rules).
- **F2: ADDRESSED.**
  - Settle-on-newest and snapshot-kept-while-pending are in A1.
  - B-T7 adds two cases, and the new mutant MB12b is added; IB10 is added.
- **F3: ADDRESSED.**
  - `FOLDER_RIGHTS` is imported from `FR`.
  - MB16 is added and killed by the B-T6 chat and bind cases. Both apply a `ready` snapshot with a grant first, so only the guard can produce `'no'`.
- **F4: ADDRESSED, item by item.**
  - Submit is disabled with both reasons (A5 step 3, SB11, B-T3).
  - The own mapping for `io`, `invalid`, `folder-unsupported` and other codes (A0, A8, B-T3).
  - The `grant-expired` caveat is noted (A8, Risk 4).
  - The chat line shows only for a readable bound assistant (A10, B-T4).
  - The revoke-all confirm content (A6, B-T3).
  - The own-alias replay (B-T2, MB17).
- **OQ1-OQ4 (r1): closed by rulings.**
  - OQ1 by MC-15183; OQ2 by MC-15180; OQ3 by MC-15181; OQ4 by MC-15182. All are `Kind: product ruling`.
  - Applied in A2, A5 and B-T1/B-T2.

## Premises

| Premise | Status |
|---|---|
| Wrappers; `grantAlias`; `name` sent only when defined; `grantsAvailable`; `refusalOf`; `resetFolderGrantsForTests` | REOPENED (`FG:34-52,93-95,302-309,424-547,698`) |
| `FOLDER_RIGHTS` lives in `FR` | REOPENED (`FR:9`) |
| Native replace on subject and canon; lower duration gives `overlap`; Remember on an unheld store gives `not-saved`; `name` taken from the args | REOPENED (`grants.rs:442-499`) |
| `valid_name`, rights rules, narrow, claim TTL | REOPENED (`grants.rs:42-58,132-140,424-427,841-843,859-877`) |
| `grantsPausedFor`, `resolveRunFolder`, the run's workspace expression | REOPENED (`UC:107-140,2092`) |
| `bindConfirmText` is synchronous and has a single caller chain | REOPENED (`bindConfirm.ts:12-31`, `UC:3027-3037`, `UtilityScreen.svelte:302-312`) |
| `boundView.readable` is available on the screen | REOPENED (`UtilityScreen.svelte:178-182`) |
| Focus pattern; the focus request is ignored for an unknown assistant | REOPENED (`managerOpen.ts:14-28`, `ManagerScreen.svelte:54-57`, `ManagerAssistantVoice.svelte:87-94`) |
| Part census and reach | REOPENED (`areaParts.ts:147-173`, `registries/manager.ts:14-28`, `managerParts.test.ts:73-99`) |
| D1-1c table and keys; D1 section 10 text | REOPENED (`folderShare.ts:139-154`, `en.ts:7314-7328`; D1-DESIGN l.278) |
| Detail keyed per assistant | INHERITED FROM GATE 1 r1 (`ManagerAssistants.svelte:69`) |
| No tool channel for plugin models; A's probe and alias enum | INHERITED FROM SIZING (DESIGN l.72-75; STAGE_HANDOFF-A) |

## Open items

**For Gate 1 to accept:**
- the four r2 texts (A0);
- the noted `grant-expired` mapping (A8).

**Stage F (#2678) on PC** (Windows 11 synthetic profile):
- **R1:** a custom name and the alias `enum`; a Korean name of 42 syllables is accepted and 43 is refused.
- **R2:** the paused line with the folder present, then missing, and the tap focusing the section.
- **R12:** the plugin-model line.
- The full section flow:
  - add with Discover and Read pre-checked;
  - narrow;
  - re-pick with the name kept;
  - Choose again on another folder giving an add;
  - remove;
  - Remove all with its confirm.
- The bind confirm line.
- A keyboard-only run, with the focus after each action.
- The layout at 360 px and at 200% zoom.
- The unreadable notice and revoke-all, only if F may place a synthetic newer-version grants file on the synthetic profile.
- Diagnostic: `claim-gone` after 10 minutes.
- The `grant-expired` wording during an assistant delete.
- A's leftover "can't be opened" wording (STAGE_HANDOFF-A l.14).

`kept:false` and `not-held` are covered by Vitest only.

**Artifacts:** `C:\Users\yor42\AppData\Local\Temp\folderB-plan\PLAN-B-r2.md` (this file) and r1 beside it. No repository writes.
