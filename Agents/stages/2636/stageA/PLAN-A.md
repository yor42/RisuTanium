STATUS: PLAN READY

# #2671 Stage A (run producer): implementation plan, by reference to `Agents/stages/2636/DESIGN.md` r5

Designer, 2026-12-22. Worktree `folderA`, HEAD `4a36fb39a`. `origin/main` is now `882eec0dc` (#2670); `git diff --stat HEAD origin/main` touches none of the Stage A files (fetch log, SSE, stream transforms only). `grantAlias` is absent from `origin/main` (`git grep grantAlias origin/main -- src`: 0 matches), so **A adds `grantAlias`**, unless C (#2672, local branch `claude/folderC`, unmerged) merges first. In that case, rebase and keep C's body.
Abbreviations as in DESIGN: `UC`, `T`. Line numbers are at HEAD `4a36fb39a` and are for this report only.

## Summary
1. The plan follows DESIGN "Stage A" mechanism items 1-10, IA1-IA8 and SA1-SA11 unchanged. This file adds re-anchors, the edit list, copy, test files and the scratch mutants.
2. The drift since `691c97519` (UC +121, toolAuthorize, toolLoop, toolApproval) moved the anchors but broke no premise. The new `approve`/`onStop` loop members and `deleteSeen` do not touch the grant path.
3. The design has eight source-level inaccuracies (P1-P8 under Premises). Each has a bounded fix inside A's files, and none reopens a product choice.
4. MA16 is killed inside A by a new `$effect.root` test, so A no longer depends on G-T2 for it. MA11 and MA12 need special rigs, because each is equivalent at the wire or before C.
5. No open product question.

## Requirements and scope
DESIGN "Stage A" Goal, items 1-10 and SA1-SA11, plus rulings MC-14940, MC-14946, MC-14948, MC-13512 and MC-14517. MC-14949 is a scope cut (follow-up #2679): schedules and sub-tasks stay grant-free and are not planned here. Out: everything DESIGN lists for B/C/G/D/E. Also out: C's file format, `parseList`, `FolderGrantView` fields and the views and wrappers in `T/folderGrants.ts`. Plugin providers (MC-14640, MC-14946): A adds no provider or model check. `toolFree = isPluginModel(...)` (UC:1980) remains the only technical limit. A plugin run opens nothing, and `grantsPausedFor` answers `'plugin-model'`.

## Approach and stages
One PR, in this order:
- (1) folder modules and types;
- (2) UC producer and probe;
- (3) UI labels and locales;
- (4) tests and scratch mutants.

### Edit list (function level)
**`src/ts/process/mcp/folder/folderGrants.ts`** (C owns the views, `parseList` and the wrappers; A touches none of them):
- `grantsAvailable()`: add `export`. The body is unchanged (P1).
- New `export const OPEN_GRANTS_MAX = 32`, with a comment that it equals the native per-open cap. Over the cap, the native side answers `invalid` for the whole open (P2).
- New `export function grantAlias(view: FolderGrantView): string` returning `view.label`. A comment says that from C on it returns `name ?? label`.
- New `export async function grantRunEntries(subject: GrantSubject, handles: readonly FolderRunHandle[], views: readonly FolderGrantView[]): Promise<ToolLoopGrantEntry[]>`:
  - Entries follow the order of `views`. It skips a handle with no view of that `grant` id, or of another subject.
  - Rights are the handle's strings narrowed to `FolderRight` through `FOLDER_RIGHTS` (P4).
  - `rootKey = await (await import('./folderUndo')).folderRootKey(view.canon)`. The import is lazy: this module must not load `folderConsent` (P3).
  - `alias = grantAlias(view)`, and a repeat gets ` (2)`, ` (3)`.
  - `sub = subject`, `duration = view.duration`.
  - Imports `ToolLoopGrantEntry` and `FOLDER_RIGHTS` as types or values only.
- Run count:
  - `const runCounts = new SvelteMap<string, number>()`, keyed `${kind}:${id}`;
  - `export function folderGrantRunStarted(subject)` increments;
  - `export function folderGrantRunEnded(subject)` decrements and deletes at 0 (never below 0);
  - `export function folderGrantRunCount(subject): number`.
  - `setFolderGrantRunProbe` and `folderGrantSubjectRunning` are unchanged.

**`src/ts/process/utility/utilityConversation.svelte.ts`** (A only):
- A new static import of the folderGrants functions above. Module top level: `setFolderGrantRunProbe((subject) => folderGrantRunCount(subject) > 0)`, once. A comment states MC-13512.
- New `export function grantsPausedFor(input: { workspaceFolder: boolean, toolFree: boolean }): null | 'workspace' | 'plugin-model'`. `toolFree` is checked first: a plugin run resolves no folder (UC:1998), and the plugin reason is true whatever the folder state (MC-14946).
- A new private `async function openRunGrants(subject, conversationId, held: { run: string | null }): Promise<{ grants: ToolLoopGrants | null, notices: ServerNotice[] }>`:
  - `listFolderGrants()`. On `folder-unsupported`: return silently. On any other failure: one generic notice.
  - Filter to `subject` and to `duration !== 'once'`, sort by `at` descending, and slice to `OPEN_GRANTS_MAX`. With none left, return nothing.
  - `openFolderRun(subject, ids)`. **Assign `held.run` immediately after the await, before anything else.**
  - On a whole failure: `folder-unsupported` is silent; any other code gives one generic notice.
  - Each `refused` entry becomes a named notice: `root-missing` maps to missing, `identity-changed` to replaced, any other code to can't-be-opened. De-duplicate through a module `Set` keyed `JSON.stringify([conversationId, grant, reason])` for the page's life.
  - `grantRunEntries(...)`. Returns `grants` only when at least one entry exists.
- `runSendWith` changes:
  - Next to `allowanceState`: `let grantRun: { run: string | null } = { run: null }` and `const grantSubject = prepared.assistantId === null ? null : { kind: 'assistant', id: prepared.assistantId }`.
  - **First statement of the inner `try`** (the `try` opened after `stopForSave`, before `const skills =`): `if (grantSubject !== null) folderGrantRunStarted(grantSubject)`.
  - In the `runFolder` block, keep `resolved.kind` in `let resolvedKind: RunFolder['kind'] | null`.
  - After that block and before `appDataInput`: the pause decision uses `grantsPausedFor({ workspaceFolder: workspaceId !== null && resolvedKind !== 'not-bound', toolFree })`. When `grantSubject !== null && paused === null && grantsAvailable()`:
    - `await openRunGrants(...)`;
    - add the notices only if `utilityConversation.runId === run.id`;
    - then the usual `if (run.signal.aborted) { turn.state = 'stopped'; return ... }`.
  - The non-`toolFree` `buildTurnScope` call gains `grants` (when not null).
  - Inner `finally`, after `run.end()` and the allowance block, with no await: `if (grantRun.run !== null) void closeFolderRun(grantRun.run).catch(() => { })`. Then `if (grantSubject !== null) folderGrantRunEnded(grantSubject)`.
- `setUtilityAssistant`, `bindSavedConversation` and `compactUtilityNow` are untouched (item 9).

**`src/ts/process/utility/advertisedFor.ts`**: the input gains `grants?: ToolLoopGrants | null`.
- A private `grantTools(entries)` builds per-run copies of `FOLDER_GRANT_TOOLS`. It keeps a tool only if some entry passes `folderToolRightsAllow(tool.name, entry.rights)`. The `folder` property is `{ type: 'string', enum: aliases, description }`, where the description is an English constant followed by `alias: rights` for each entry. `mcpURL: FOLDER_URL`.
- No-workspace branch: after the pure tools.
- Workspace branch: in `folderTools`' place, only when `folderTools` is empty (IA1 belt).
- The read-only branch is unchanged, so it offers no grant tool.

**`src/ts/process/utility/turnScope.ts`**:
- `TurnScopeInput`'s own `grants` field folds into `advertisedFor`'s input type.
- `buildTurnScope` sets `grants: input.readOnly === true ? null : input.grants ?? null`. This is the read-only rule MA7 targets (P8).

**`src/ts/process/request/toolLoop.ts`**: `ToolRefusalReason` gains `'folder-changed'`.

**`src/ts/process/mcp/toolAudit.ts`**: `AuditWhy` gains `'folder-changed'`. This is forced by the type of `refusal()`.

**`src/ts/process/mcp/folder/folderGate.ts`**:
- `FolderRootCheck` gains `'grant-ended'`.
- In `folderTargetCheck`, grant branch: `bad-handle` and `grant-expired` map to `'grant-ended'`, and `not-consented` stays `'no-folder'`.
- `folderRootCheck` is untouched, so `resolveRunFolder`'s ternary is unaffected.

**`src/ts/process/mcp/folder/folderApproval.ts`**:
- A new exported `folderChangedContent(name)` uses a model-facing English constant `FOLDER_ACCESS_CHANGED_TEXT`: "Tool {name} was not run: access to that folder changed during this reply. Continue without it."
- `folderSharedCodeContent`: `bad-handle` and `grant-expired` return it, and `not-consented`, `folder-unsupported` and `root-revoked` keep `refusedToolContent`.
- `folderCodeTag`: those two codes give `{ outcome: 'refused', reason: 'folder-changed' }`.
- The doc comments are updated.

**`src/ts/process/mcp/toolAuthorize.ts`**:
- In `decideToolCall`'s root check: `if(root === 'grant-ended') return refusal(folderChangedContent(name), 'folder-changed', cap)`.
- `folderStopDecision` needs no edit, because it already forwards `tag.reason`.

**`src/ts/process/mcp/folderclient.ts`**: no edit (P6).

**`src/lib/Utility/ToolStepList.svelte`**: `outcomeText` gains `reason === 'folder-changed'`, which shows `language.utility.steps.folderAccessChanged`.

**`src/lib/Setting/Pages/Advanced/ToolApprovalLog.svelte`**: `whyText` gains `case "folder-changed"`, which shows `text.why.folderChanged`.

**`src/lang/en.ts` plus 7 locales.**

## Expected files
- App: the 13 files above.
- Locales: `src/lang/{ko,cn,zh-Hant,ja,de,es,vi}.ts` (translator).
- Tests: see Required tests.
- Records: `Agents/mc/<ticket>.md` only if a decision arises (none expected).

## Invariants and compatibility
- IA1-IA8 as DESIGN. Added:
  - IA9: the grant run id is held before any statement that can return or throw after the open.
  - IA10: the inner `finally` stays await-free.
- Compatibility:
  - No persisted format changes, except that a new `why` value enters the fork-only audit file. Its reader keeps entries opaquely (INHERITED, `toolAudit.ts`).
  - Step reasons are not stored (`storedStep`, `conversationStore.ts`, REOPENED).
  - `.bin`, `.rtb`, upstream and MC-175/223/350 are unaffected.
- Plugin rule: no refusal reads the provider (MC-14640).

## Acceptance scenarios
SA1-SA11 as in DESIGN, plus:
- SA12: more than 32 non-Once grants open the newest 32.
- SA13: the probe change re-runs a reactive reader.

## User-facing strings (ui-copy skill loaded; MC-058)
| Key | English |
|---|---|
| `utility.steps.folderAccessChanged` | `folder access changed` |
| `utility.toolAudit.why.folderChanged` | `folder access changed` |
| `utility.grantFolderMissingNotice` | `(name: string) => \`The folder "${name}" wasn't found, so this reply runs without it.\`` |
| `utility.grantFolderReplacedNotice` | `(name: string) => \`The folder "${name}" was replaced on disk, so this reply runs without it.\`` |
| `utility.grantFolderFailedNotice` | `(name: string) => \`The folder "${name}" can't be opened, so this reply runs without it.\`` |
| `utility.grantFoldersUnavailableNotice` | `The assistant's folders can't be opened right now, so this reply runs without them.` |

- The step text deliberately drops DESIGN's "; not run". The sibling refusals ("server changed", "folder not found") rely on the refused styling, and the checklist asks for consistency. Gate 1 may restore it.
- The notices mirror the existing `folderNotFoundNotice` and render as plain text (`UtilityScreen.svelte`, `{serverNotice.text}`).
- All 7 non-English locales are written by the translator in this PR, and `localeParity.test.ts` must pass.
- The model-facing text and the schema description are English constants, not locale keys.

## Required tests
Pre-fix base for all of them: `4a36fb39a`. Every row is class G (DESIGN "Required tests"), except where C is stated. A G test's red evidence is its named mutant failing it in scratch; a missing-export failure on base does not count. Every row is **DESIGNED, NOT DEMONSTRATED**.

New UC rig: `src/ts/process/utility/tests/utilityGrantRun.svelte.test.ts`, cloned from `utilityFolderRun.svelte.test.ts`'s setup:
- the real UC, `advertisedFor`, folder consent and backend;
- `installFolderWire` answering `folder_page_reset`, `folder_grants_list`, `folder_run_open` and `folder_run_close` in the native reply shapes (MC-329: grant rows as `parseGrant` reads them, run replies as `parseRunOpened` reads them);
- the assistant seeded as in `hybridAppDataRun.svelte.test.ts` (`setUtilityAssistant`).

Held steps use the wire's promise replies.

| Id | Scenario | Class | Pre-fix base / expected failure | File and fixture |
|---|---|---|---|---|
| A-T1 `grant_run_advertises_grant_tools_with_alias_enum`, `two_subject_list_keeps_own`, `alias_from_grantAlias`, `list_capped_newest_first` | SA1, SA12, IA2, IA8 | G | Base has no grant tools. MA5, MA8, MA12 (see P5) and MA18 fail it | unit: new `utility/tests/advertisedForGrants.test.ts` (views from `listFolderGrants` over a wire list reply, entries from the real `grantRunEntries`, scope from the real `buildTurnScope`); run: UC rig (asserts the `folder_run_open` args and that a call reaches the right handle) |
| A-T2 `workspace_folder_present_or_missing_pauses_grants`, `paused_reason_follows_resolved_kind` | SA2 | G | MA1, MA2 | UC rig with `bindFolder` and `folder_check_root` ok or `root-missing` (asserts no `folder_grants_list`); a `grantsPausedFor` table |
| A-T3 `not_bound_workspace_run_gets_both_tool_sets` | SA3 | G | Base offers workspace tools only | UC rig, workspace with no consent |
| A-T4 `run_closed_on_abort_refusal_and_throw` | SA4, SA5, IA3 | G | MA3 | UC rig: open held, then `stopUtility`, then release; all refused; request throws. Asserts exactly one `folder_run_close` with the run id |
| A-T5 `plugin_model_opens_no_run_and_paused_reason`, `read_only_scope_drops_grants` | SA7, IA5 | G | MA7 | plugin model as in `utilityServerListing.svelte.test.ts`; `buildTurnScope({readOnly:true, grants})` |
| A-T5c `schedules_subtasks_open_no_run` | SA6 | C (passes before and after) | none | existing schedule and `subRun.svelte.test.ts` rigs plus the folder wire: no `folder_grants_list` or `folder_run_open` |
| A-T6 `rights_filter_advertised_grant_tools` | IA4 | G | MA4 | `advertisedForGrants.test.ts`, read-only (discover+read) entries |
| A-T7 `run_probe_true_from_run_start_to_finally` (the probe is read inside the `folder_run_close` wire reply and is still true), `two_overlapping_runs_first_close_keeps_probe_true_second_clears`, `unwinding_aborted_run_plus_new_run_keeps_probe_true`, `refused_send_leaves_probe_false` | SA4, IA6 | G | MA6, MA13, MA14, MA17 | UC rig. Overlap: chat 1's `folder_run_open` held, then `stopUtility` and `newUtilityConversation`, then bind the same assistant and send in chat 2; release chat 1, then chat 2. Refused: a send on an unavailable page (read-only page mode, so `utilityAvailable()` is false), which ends at `!prepared.available` after `prepared` is destructured. A prepare-time refusal such as `model: ''` returns before MA17's site and would not kill it |
| A-T7r `probe_change_reruns_effect` | SA13 | G | MA16 | new `mcp/folder/tests/folderGrantRunCount.svelte.test.ts`: `$effect.root` plus `flushSync` reading `folderGrantSubjectRunning` under the UC-equivalent probe; expects [false, true, false] |
| A-T8 `bind_mid_run_does_not_change_run_grants` | SA9 | C (passes before and after: base mints nothing either) | none | UC rig: held run, then `bindSavedConversation` on the chat; no grant command, and `toolLoop.grants` keeps its identity |
| A-T9 `grant_expired_and_bad_handle_are_grant_ended`, `not_consented_stays_no_folder`, `folder_changed_refusal_is_refused_not_error`, `write_answering_grant_expired_reports_folder_changed` | SA10, IA7 | G | MA9, MA15 | `mcp/tests/toolGateFolderGrant.test.ts` (`rig.fake.expire`, an unknown handle, `check_root` rejecting `not-consented`; for the write case, the grant is expired from inside the `h.asked` approval spy) |
| A-T9L `approval_log_labels_folder_changed`; `step_list_says_folder_access_changed` | SA10 | G | MA19, MA20 | `ToolApprovalLog.svelte.test.ts` (pattern of "a refusal for a missing folder…"); `ToolStepList.svelte.test.ts` |
| A-T10 `open_failure_notice_named_once_per_chat`, `unsupported_skips_silently` | SA5, SA11 | G | MA10, MA11 | UC rig, two sends; Android via `useOs` and a read-only page mode as in `utilityFolderRun` F19. MA11 needs `vi.mock` of folderGrants spreading the original with `listFolderGrants: vi.fn(original)` (P7) |
| A-C1 localeParity, plus the existing folder, gate, `advertisedFor` and probe suites | | C | | existing |

**Existing tests whose expectations A changes** (they pin the pre-A mapping, so they flip and are updated in the same PR):
- `folderApproval.test.ts`: rows `bad-handle` and `grant-expired` in the grant-code table.
- `folderclient.test.ts`: the same two rows.
- `toolGateFolderGrant.test.ts`: A5's two root-check tests (content and reason become folder-changed). A8 is unchanged, because its step comes from the gate's `folderTargetHolds` refusal.
- `folderGrants.test.ts`: the probe test stays valid.

Coder: grep `'grant-expired'` and `'bad-handle'` in `*.test.ts` (7 files).

**Loop continuation (SA10).** `requestChatDataMain` is mocked in every UC rig, so "the reply finishes" is evidenced by the tag being `refused` (never `error`). The existing never-error assertion in `folderApproval.test.ts` covers this. This is a recorded limitation; the live counterpart is R-row work for stage F.

## Mutants to kill (scratch copy only; never swap repository files)
| Id | Exact mutation | Killed by |
|---|---|---|
| MA1 | `workspaceFolder: false` in UC's `grantsPausedFor` call | A-T2 |
| MA2 | `workspaceFolder: workspaceId !== null && resolvedKind === 'bound'` | A-T2 (missing case) |
| MA3 | move the `closeFolderRun` line from the inner `finally` to just before the try's final `return` | A-T4 |
| MA4 | drop the `folderToolRightsAllow` filter in `grantTools` | A-T6 |
| MA5 | omit `enum` from the `folder` property | A-T1 |
| MA6 | delete the top-level `setFolderGrantRunProbe(...)` in UC | A-T7 `run_probe_true…` (the after-finally false fails) |
| MA7 | `grants: input.grants ?? null` (no read-only drop) in `buildTurnScope` | A-T5 `read_only_scope_drops_grants` |
| MA8 | drop the `subject` filter in `openRunGrants` | A-T1 `two_subject_list_keeps_own` |
| MA9 | `folderTargetCheck` maps `grant-expired` to `'no-folder'` | A-T9 |
| MA10 | skip the de-dup `Set` check | A-T10 |
| MA11 | drop `grantsAvailable()` from the producer condition | A-T10 (spy) |
| MA12 | `alias = view.label` in `grantRunEntries` | A-T1 `alias_from_grantAlias`, only if C merged first (P5) |
| MA13 | `runCounts` becomes a `SvelteSet`; end deletes the subject | A-T7 two runs |
| MA14a | call `folderGrantRunEnded` twice in the `finally` | A-T7 two runs |
| MA14b | call it before `closeFolderRun` | A-T7 close-stub read |
| MA15 | `folderCodeTag` maps `grant-expired` to `no-folder` | A-T9 write case |
| MA16 | `new Map` instead of `SvelteMap` | A-T7r (and G-T2 later) |
| MA17 | move the increment to right after `const { userTurn, preset, … } = prepared` | A-T7 `refused_send_leaves_probe_false` |
| MA18 | drop the `OPEN_GRANTS_MAX` slice | A-T1 `list_capped_newest_first` |
| MA19 | delete `case "folder-changed"` in `whyText` | A-T9L |
| MA20 | delete the `folder-changed` branch in `outcomeText` | A-T9L |

MA18-MA20 are plan-added (each breaks one new rule).

## Risks and trade-offs
DESIGN risks 3, 4, 7, 8 and 9 apply. Added:
- (a) A static UC import of `folderGrants` loads its delete-step registration earlier. Test rigs that mock `assistantDeleteSteps` must still pass, so run `assistantDeleteGrants.svelte.test.ts`.
- (b) The probe goes false when close is *issued*, not when it is settled. The tool run is already ended and aborted, so no handle of it acts afterwards.
- (c) A delete or restore during a write preview now reads "folder access changed", through the `grant-expired` code stop. The gate's earlier subject-holds refusal stays `no-folder`, and so does the client backstop's text (P6). This is acceptable under MC-14948.
- (d) The alias enum lists every alias, as DESIGN item 6 says. A call naming an alias without the right is refused `floor` by the gate.

## Premises
**Drift re-anchors** (`git diff 691c97519 HEAD`). Every one is REOPENED and none is broken:
- UC:
  - `resolveRunFolder` 103-121 (same);
  - missing toast 2006-2010 (was 2001-2005);
  - `toolFree` 1980 (was 1975);
  - `runFolder` 1997-2011;
  - `buildTurnScope` 2034-2036 (was 2031);
  - inner `try` 1939, first statement 1946 (was 1935);
  - first await `listWorkspaceScriptTools` 1982;
  - inner `finally` 2374 (was 2369);
  - `runSend` try pattern 1689-1691 (was 1686);
  - `bindingMovedSince` 1712, used at 1744;
  - busy check 1681;
  - `continueUtility` 2430-2444;
  - `stopUtility` 2447;
  - `openUtilityConversation` stop 2781;
  - `compactUtilityNow` 2562;
  - `bindSavedConversation` 2922;
  - `setUtilityAssistant` 448.
  - The new `showRecordOf` and `deleteSeen` do not affect A.
- `toolLoop.ts`: `ToolLoopGrantEntry` 163-173 (with `sub` and `duration`), `ToolRefusalReason` 182. The new `onStop`, `approve` and `approverOf` are irrelevant to grants.
- `toolAuthorize.ts`:
  - `refusal()` 290-291;
  - `folderStopDecision` 317-335;
  - root check 552-562;
  - the subject-holds refusal 504-506.
  - The new `askApprover` and `policyRefusal` write `why: null`.
- `toolApproval.ts`: only the Stop option; no A citation.

**Unchanged at HEAD** (diff empty): `folderGrants.ts`, `folderGate.ts`, `folderApproval.ts`, `advertisedFor.ts`, `turnScope.ts`, `toolAudit.ts`, `folderclient.ts`, `ToolApprovalLog.svelte`, `ToolStepList.svelte` and `utilityRuns.svelte.ts`. Their DESIGN citations are REOPENED at the ranges above (`folderGate.ts` 323-366, `folderApproval.ts` 110-200 and 308-370, `advertisedFor.ts` 37-64, `turnScope.ts` 8-56, `folderGrants.ts` 78-81, 278-291 and 320-412).

**Design inaccuracies found (REOPENED, each fixed in the edit list):**
- P1: `grantsAvailable` is module-private (`folderGrants.ts:79`).
- P2: `OPEN_GRANTS_MAX` exists only natively (`grants.rs:45` = 32; `>32` gives `Invalid` at `:876`).
- P3: `folderRootKey` is async and lives in `folderUndo.ts:330`.
- P4: `FolderRunHandle.rights` is `string[]` (`folderGrants.ts:47`).
- P5: MA12 is equivalent while `grantAlias` returns `label`. If C has not merged, record MA12 as EQUIVALENT-UNTIL-C. C's brief should then add an entries-through-`name` case to C-T7.
- P6: `folderclient.ts:576` passes `'grant-expired'` to `folderCodeTag`, so its tag flips without an edit. Its content stays `refusedToolContent`, and it is reached only when the gate is skipped.
- P7: `listFolderGrants` already answers `folder-unsupported` without a native call (`:321`), so MA11 is invisible at the wire.
- P8: every read-only caller (`schedulePrepare.ts:323`, `scheduledRun.ts:439`, `subRun.ts:56`) passes `readOnly: true`, and `buildTurnScope` would forward `grants` (`turnScope.ts:37`).

**INHERITED FROM SIZING / DESIGN:**
- native per-run keying and the `undo` flag (`grants.rs:874-929`; read here);
- the audit reader keeps entries opaquely;
- the plugin interface has no tool channel (G1-r1);
- the eight early returns before the inner `try`;
- `folderAvailable` uses the same predicate as `grantsAvailable` (the comment at `folderGrants.ts:78`);
- a narrow or revoke surfaces as `grant-expired` or `bad-handle` on the next handle call.

## Open items
- No open product question: MC-14940, MC-14946 and MC-14948 settle the pause, the plugin reason and the refusal. `'plugin-model'` precedence in `grantsPausedFor` is a designer choice consistent with MC-14946.
- For the Orchestrator: (1) if C (#2672) merges before A's implementation starts, rebase A and drop A's `grantAlias`; (2) P5 note for C's brief; (3) the step text deviation from DESIGN ("; not run" dropped) is for Gate 1 to accept or reverse.
- Artifacts: this file; scratch `%TEMP%\folderA\drift1.diff` and `drift2.diff`.
