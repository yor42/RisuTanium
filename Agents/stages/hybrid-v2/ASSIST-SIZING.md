# Hybrid Assistant v2: mechanism sizing for A, the file-context marker and D2

Session hv2assist (discovery, docs only). Base: origin/main `c79ca0dc9`, worktree `claude/hv2assist`. Spec: `Agents/RisuTanium-Hybrid-Assistant-v2.md` (untracked third-party proposal; every default in it is a proposal, not an MC decision). Sibling session hv2recon covers decision/ticket inventory and spec section 3 drift; this file does not repeat it.

Method: three registered native investigators (`hv2assist-ident`, `hv2assist-send`, `hv2assist-marker`) read source statically; no code ran, no tests ran. Labels: **READ** = seen in source at the cited `file:line` on the base above; **INFERRED** = reasoned from READ facts; **UNVERIFIED** = not checked. Paths are relative to the repo root. `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`. A Gate 2 doc-verifier result is recorded in the last section.

## 0. Findings that change the plan

1. **No Hybrid LTM exists.** ChroMemory runs for RP chats only; MC-7881 says the first Hybrid neither reads nor writes it (READ, marker report). B1 must build extraction, retrieval and the eligibility predicate itself. The marker therefore has no existing consumer to retrofit except compaction and the history/export surfaces.
2. **Streaming is one expression, not a provider rule.** `UC:1528` `useStreaming: workspaceId === null` (READ). The real cost of D2 is that the whole folder-tool path is keyed by a *workspace id*, and the native root set has a single owner (the consent file). D2 cannot start before D1's data model.
3. **A conversation's `preset` is not identity.** `appendUserTurn` overwrites it on every send (`conversationStore.ts:335`, READ). "Last-used preset" is not saved at all: `utilitySelection` is module `$state` that is "never saved" (`UC:218`) and is re-derived from the newest saved record (`UC:225-243`). A default-assistant preference must be a new stored field.
4. **Naming trap.** `assistantPersona` and `irisEnabled` (`src/ts/storage/database.svelte.ts:1016-1021`) already mean the Iris assistant (READ). New fields must not reuse "assistant" names that collide (suggest `utilityAssistants`, `defaultUtilityAssistantId`; naming is a maintainer/designer call).
5. **Native layer does not enforce operation rights.** Native commands take only a `root` string and check it against a flat set (`src-tauri/src/folder_fs/roots.rs:288-306`, `commands.rs`; READ). Rights (Discover/Read/Create/Modify/Move/Delete) would be TS-only today, which contradicts spec section 2 "native layer enforces the granted root and operation". That is a D1 decision, surfaced here because D2 depends on it.
6. **Native root retention would drop personal roots.** `retain(keep)` replaces the set (`roots.rs:294-297`); TS passes the canons of workspace bindings only (`folderConsent.ts:210-212, 240`). A root added by `folder_pick` for a personal grant is dropped by the next workspace bind/unbind unless the keep set becomes a union of both owner kinds computed in one module (INFERRED from READ; this is the load-bearing D1/D2 hazard).
7. **Workspace-free tool runs lack run plumbing.** `toolLoop.onStep` and `maxConsecutiveErrors` are set only inside `if (workspaceId !== null)` (`UC:1412-1422`, READ). Without change a workspace-free tool run shows and stores no steps and has no consecutive-error cap (only the 25-round cap).

## 1. Package A: Persistent Assistant

### 1.1 Where things live today (READ unless marked)

| Concern | Source |
|---|---|
| TaskPreset shape `{id,name,instructions,model,temperature?,maxTokens?,persona?}`, open object, extras survive | `src/ts/process/utility/taskPreset.ts:6-26`; stored as `Database.taskPresets` (`database.svelte.ts:960`) |
| Preset editor: add pushes `{id: v4()}` (`TaskPresetEditor.svelte:36-45`), delete is a bare splice after confirm (`:55-68`), **no duplicate action exists** | `src/lib/Utility/TaskPresetEditor.svelte` |
| Conversation record `{mode, workspaceId, preset:{id,name}\|null, title, ..., [extra]: unknown}`; "extras travel on the record" | `conversations/conversationModel.ts:80-103` |
| Record created once (mode never changed) | `conversationStore.ts:219-228`; call sites `UC:961`, `UC:1186` |
| Persona is literal text on the preset, read per send, Hybrid only; MC-7885 says a Hybrid conversation follows the preset's *current* persona | `UC:1015`, `utilityPrompt.ts:18-20` |
| Entry guards: `preparing` (`hybridEntry.ts:65,102`), `homeStartTargetExists` (`workspacePick.ts:35-48`), discard-ask on live run or unsaved turns (`UC:1766-1768`) | `src/lib/Utility/hybridEntry.ts` |
| Home rows/chips are pure, no assistant concept | `src/lib/UI/Home/homeHybrid.ts:36,68` |
| Visibility gate = store2 page mode and (desktop or Android transport) | `src/lib/Utility/utilityGate.ts:12` |
| Opening a saved chat never writes the record; a deleted preset gives read-only/`preset-gone` refusal | `UC:1814-1870`, `UC:1003-1006` |
| Mode/workspace lock after first turn | `isUtilityWorkspaceLocked` `UC:349-351` |
| **No auto-resume on launch exists**; Home remembers only `lastHomeMode` (MC-10397) | `homeMode.svelte.ts:16-23`; no draft guard in the engine (draft is component-local, `UtilityScreen.svelte:85`) |

### 1.2 Smallest persisted shape (recommendation)

- **Assistant list** `utilityAssistants?: AssistantRecord[]` and **default** `defaultUtilityAssistantId?: string` as **config-root fields** (like `slashCommands`, `utilityLibrary`, `lastHomeMode`). Every Database key outside `CONFIG_PARTITIONED_FIELDS` lands in the open `config` unit with unknown fields kept (`storage/store2/split.ts:63-67,106`, `bodies.ts:14-15`; READ). No new unit type, no manifest key, no `REQ_*` token (INFERRED). Treat list items as open JSON, "kept as stored, never rebuilt" (`database.svelte.ts:990-993` pattern).
- Fields: opaque `id` (v4), `presetId`, optional `name`, `memory` flag (reserved for B1; the spec's grants are device-local and never in this record).
- **`assistantId` as an extra on the conversation record**, written once in `newConversationRecord` (`conversationStore.ts:219`). It survives the existing `{...held.record}` spreads (`:335, :358, :300`; INFERRED, tests would pin it). Do **not** route it through `recordPresetOf` (`:214`), which builds only `{id,name}`.
- Rejected alternative: a new manifest list like task presets. That touches about 14 storage files plus a `REQ` token (`manifest.ts:32,97,120`, `schema.ts:74`, `split.ts:1801-1899`, `rtb/rows.ts:29`, ...) for no benefit; avoid.
- Unknown: config-unit size ceiling and whether rewriting the config unit on every default change is acceptable (no per-field dirty split found; UNVERIFIED, assistant list is small).

### 1.3 Backup, .rtb, .bin treatment (READ unless marked)

- Full .rtb: config unit and records travel whole; assistants and `assistantId` ride without code (INFERRED, `rtb/rows.ts` enumerates units).
- Settings-only .rtb: allowlist `SETTINGS_FIELDS` (`drive/rtb/settingsFields.ts:97`) with `EXCLUDED_BY_NAME` (`:189-225`, `satisfies keyof StoredDatabase`). Add both new keys to `EXCLUDED_BY_NAME` (precedent: `taskPresets`, `utilityConversations`, `slashCommands`, `utilityMcpServers`, `:206-216`) plus a `settingsExcludes*.test.ts`. A hidden "every key is classified" test was not found (UNVERIFIED).
- .bin export: `backuplocal.ts` deletes fork-only keys one by one (`:354 taskPresets`, `:394 utilityConversations`, `:406 slashCommands`). A key not deleted would ride into the `.bin` as an unknown field (INFERRED), so both new keys need `delete plain.<key>`. Named leave-out summary: `backuplocal.ts:1352-1371`, `binLeaveOut.ts:18-44,86-118`, `dataLeaveOutSheet.ts:63-65,141`, 8 locales. **Maintainer call (MC-774):** named line for the assistant list (user-authored, no silent precedent) vs silent for the default id (device-preference precedent: `irisEnabled`, `assistantPersona`, `lastHomeMode`). Conversations already have a named leave-out (`binLeaveOut.ts:32-33`), so `assistantId` needs none.
- .bin import (fork side): fork-only fields are carried across explicitly (`importTree.ts:83-133,285-349`, `importStream.ts:67`, `storeImport.ts:896,956,996`, `resolve.ts:495`). A config-root field not plumbed is silently reset by a `.bin` import (precedent: `lastHomeMode`). For the assistant **list** this orphans conversations that keep an `assistantId`, so plumbing costs about 5 files (INFERRED). Policy options: plumb it, or accept reset and surface orphans as unresolved (maintainer call).
- Upstream to fork: no assistant data, works unchanged.

### 1.4 Lifecycle

- Duplicate: nothing exists for presets, so "duplicate assistant" is new (fresh id, no grants/memory by construction since grants live elsewhere).
- Delete preset today: splice only; saved records keep `{id,name}`; opening shows the name, does not select, and send is refused `preset-gone` (`UC:1003-1006, 1850`). No cascade or orphan marker. An assistant whose preset is gone needs "explicit repair before send" (spec A.2): mirror the `preset-gone` path.
- Orphans: a record with an unknown `assistantId` resolves **by exact id only**, read-only for send, mirroring `preset-gone`. UUID v4 never recycles; collision only matters on merge paths (none found for presets; list dedupe is "first wins, keep unreadable as stored", INFERRED).
- Assistant deletion cascade (clear default, revoke grants, remove LTM, keep raw history) has two dependencies that do not exist yet (grants = D1, LTM = B1). A's delete must expose an ordered hook list those packages register into; the ordering and "invalidate pending work" are critical-contract behavior.
- Startup resume: guards that exist: `preparing`, `needsDiscardAsk`, read-only tiers, missing preset/workspace skip. Missing: any launch-time call path and any draft guard. A launch caller must pass a confirm that resolves false (never asks) so it can never replace unsaved work, and reuse `openHomeConversation`/`startHomeConversation`. Resume preference is a new stored field (opt-in).
- Identity lock after first turn: same predicate as the workspace lock (`UC:349-351`), written once at record creation, never by `appendUserTurn`. MC-7885 means persona text follows the preset while *identity* is locked; not a conflict, but the spec wording should say so.

### 1.5 Staged tickets

| Ticket | Scope | Depends | Tier | Reviewers |
|---|---|---|---|---|
| A1 | Data + lifecycle: `utilityAssistants`, default id, `assistantId` on new records, orphan/preset-gone resolution, duplicate/rename, delete cascade hook list, settings-only exclusion, `.bin` delete + leave-out line, `.bin` import plumbing decision, locales | none (needs decisions A-D1..D4) | **Tier 2** | designer plan, Gate 1, **opus-reviewer** for the persisted shape, read leniency, `.bin`/import carry, write-once lock and cascade order |
| A2 | Hybrid Home UI: assistant chips/rows replace persona chips, Set/Clear default, New chat, assistant picker in `hybridEntry.ts`/`homeHybrid.ts`/`HomeHybrid.svelte`, `workspacePick.ts` target check | A1 | Tier 1 (calls existing entry functions only) | sonnet reviewer |
| A3 | Opt-in startup resume (preference + launch call path with never-ask confirm, live-run/unsaved/read-only/missing-ref guards) | A1, A2 | Tier 1 to 2 (uncertain scope takes the higher; recommend Tier 2 plan because it adds a new launch path) | fresh reviewer, device row |

Shared-file conflicts (A): `utilityConversation.svelte.ts` (new-record call sites `:961,:1186`, `restoreUtilitySelection`, open path), `conversationStore.ts:219`, `database.svelte.ts`, `backuplocal.ts`, `binLeaveOut.ts`, `rtb/settingsFields.ts`, `importTree.ts`/`storeImport.ts`, `src/lang/*` (8 files), `HomeHybrid.svelte`. Heaviest overlap: with the marker ticket in `conversationStore.ts`/`UC` and with D2 in `UC`.

Device rows (A): PC Windows: restart with default set, rename/model change keep identity, delete assistant (confirm text, cleared default), orphaned chat read-only, resume opt-in with live run and with unsaved draft (must not replace). Android: existing profile loads in place, Hybrid hidden/unchanged (MC-350). Existing test files that change: `homeHybrid.test.ts`, three `hybridEntry*.test.ts`, `conversationStore`/`conversationPipeline`/`hybridSend`/`hybridFlip` suites, `TaskPresetEditor*` tests, `settingsFields.test.ts`, `binLeaveOut.test.ts`, `binExport/binImport` tests, `codecTaskPresets.test.ts` (open-field guard) (READ, names from ident report).

Estimate (INFERRED): about 12 to 15 non-test files plus 8 locale files plus tests; template commit for a config-root field is `ced4a8110` (slashCommands).

Critical contracts in A: persisted shape and read leniency; `.bin` leave-out/import carry; write-once identity lock; delete cascade ordering and orphan resolution. Not critical: Home UI, strings, resume UI.

## 2. Shared file-context eligibility marker

### 2.1 What exists

- Turn and record are open JSON: `Turn {id,role,content,at,state,error,capped,steps[],stepsOmitted,truncated,[extra]}` and the record above (`conversationModel.ts:65-77, 90-103`; codec treats values as open JSON `:5-8`; READ).
- **Tool results are not stored.** A step keeps name, redacted summary (empty for non-workspace-file tools), outcome, via (`conversationStore.ts:239-247`, MC-7924). File text reaches storage only through a user turn that pasted/selected text, or assistant `content` quoting it. So the marker cannot hang off tool-trace presence; it must be decided from the send's inputs *before* the user turn is appended (`appendUserTurn`, `conversationStore.ts:327-347`).
- Stored assistant turn is rebuilt field by field in `persistSettled` (`UC:1245-1254`); a per-turn flag not added there is dropped (READ).
- `writeRecordField` has a closed key union `usage|lastPrompt|compaction|cap` (`conversationStore.ts:373-396`); a new record key needs a union member or a dedicated writer (READ).
- **Compaction drops extras:** `persistCompaction` writes exactly `{summary,through,createdAt,modelKey}` (`UC:598-603`) and `readCompaction` returns only those (`conversationModel.ts:186-196`), so a taint flag needs both edited (READ).
- `RECORD_REQ_TOKENS` is empty (`conversationModel.ts:47-48`); an unknown `req` token makes older builds open read-only. Do not use `req` for the marker.

### 2.2 Recommended marker

- **Record-level watermark** `fileContext: { sinceTurnId, ... }` (plain extra key, no format change, no migration). It is monotonic, so deleting, regenerating or continuing a later turn cannot rewind it; when the referenced turn id is gone, fall back to "whole conversation tainted" (uncertain provenance means omit). This implements the spec's "rest of the conversation" rule.
- A `tainted: true` on the **compaction** object: set when the covered range reaches the watermark, and sticky because summaries fold the previous summary (`UC:737-775`). Compute at store time from stored state, not request start (`storeCompaction` applies only if `through` is still stored, `UC:658-675`).
- Per-turn flag: optional second field for UI/diagnostics, not sufficient alone (cannot express "rest of conversation", lost if rebuilt).
- Set **before** the user turn is appended, in the same assign (or immediately before) and request an immediate save (`requestSaveNow`), otherwise a crash between marker and turn loses it. Writes must go through the single assign path `DBState.db.utilityConversations = ...` (`conversationStore.ts:283-285`) or dirty tracking misses them.
- Restore marker state in `openUtilityConversation` (`UC:1814-1870`) or the in-memory conversation loses it on reopen (disk keeps it).
- Workspace chats: file tools exist **only** with a workspace today (`UC:1412-1422`), so "file-related" currently equals `workspaceId !== null`. Treat workspace chats as tainted from turn 0 for any Hybrid LTM purpose (INFERRED; spec says absence no longer proves private, it does not say presence is clean). Maintainer confirm.

### 2.3 Consumers

| Consumer | State | Source |
|---|---|---|
| ChroMemory/LTM (RP) | exists, RP only; zero Hybrid wiring besides 13 incidental `hybrid` retrieval-mode hits in `shadow.ts` (per-hit check UNVERIFIED) | `src/ts/process/memory/memoryEngine.ts`, `chroMemory/*` |
| Hybrid extraction/retrieval/recall gate | **do not exist**; B1 builds them and the `isEligible(conversation, turnIndex)` predicate | none |
| Compaction/summary | must set taint and must not feed a tainted summary to extraction | `UC:737-775, 1460-1510, 1706-1756` |
| Full .rtb | marker travels as record extra; restore keeps it (conversationRtb tests exist, not run) | `codec/conversations.ts:215-275` writes `{...item.record, v:1}` |
| Settings-only .rtb | `utilityConversations` excluded by name (`settingsFields.ts:210`; allowlist semantics UNVERIFIED) | |
| .bin | conversations never enter it (MC-685, `backuplocal.ts:392-395`); round-trip question is moot | |
| History UI, copy/fork/search | none found in `ConversationHistory.svelte` (UNVERIFIED elsewhere); any future copy must carry the marker | |
| Tombstones/delete | marker lives in the record and goes with it | `conversationStore.ts:435-443` |

### 2.4 Failure modes still open

Quote without a tool call (cannot be detected by content, so the rule is provenance-based: everything after the watermark is excluded); regenerate/retry/Continue (`continueCapped`, `conversationStore.ts:405-432`) must not rewind; interrupted stream (watermark stays; assistant turn stored as `stopped`); a user typing file text into a clean chat is undetectable, and V11 only tests the app-supplied path.

### 2.5 Ticket

| Ticket | Scope | Depends | Tier | Reviewers |
|---|---|---|---|---|
| M1 (marker) | S1 model + writer + compaction taint + `readCompaction`; S2 send/open/regenerate integration; S3 eligibility predicate API that B1 and D2 both call; no codec/schema change | none technically; **must land before B1 and before D2's first file task** (spec section 9) | **Tier 2, critical contract** (persisted read/write, compaction lifecycle, dirty tracking) | designer, Gate 1, **opus-reviewer**; optional senior-advisor on watermark vs per-turn |

Estimate (INFERRED): about 200 to 350 production LOC, 400 to 700 test LOC, 3 stages; files `conversationModel.ts`, `conversationStore.ts`, `UC` (send gate, open/restore, `persistCompaction`), one new eligibility module, 5 to 8 test files. Shared-file conflicts: `UC` and `conversationStore.ts` with A1 (new-record call sites) and D2 (send path). Device rows: PC restart-reopen of a tainted chat; V11 canary through compaction and reopen once B1/D2 exist; mock-only rows are application evidence only.

## 3. D2: dynamic file access during ordinary chat

### 3.1 Why streaming depends on workspace absence

- The single request is `requestChatDataMain({ tools, toolLoop, useStreaming: workspaceId === null, noMultiGen: true, blockPlugins: true, ... })` (`UC:1521-1540`). `advertisedFor` returns no tools when workspace is null (`advertisedFor.ts:32-34`), so workspace-free means tools empty and streamed; workspace means tools and not streamed. The global setting also ANDs in: `targ.useStreaming = arg.forceStreaming ? true : db.useStreaming && arg.useStreaming` (`request.ts:707`); `escape` forces streaming off (`request.ts:298-301`).
- Provider reality: tool-loop-in-stream wrappers exist for OpenAI chat (`openAI/requests.ts:1041`, used `:724`), OpenAI Responses (`responses.ts:520/706`), Google (`google.ts:1000/659`); OpenAI sets `tools` regardless of stream (`requests.ts:510,634`). Anthropic streamed tools: not traced (`anthropic.ts:971` streaming branch, `:1155` `beginToolRound`; UNVERIFIED), and the engine comment says tool results only on the non-streaming Anthropic path (`UC:95-98`). Findings file `Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md:70` lists streamed Hybrid with folder tools as never run. Today there is no per-provider decision, only the boolean; D2 needs a `canStreamWithTools(format)` helper that falls back to non-streamed for unknown formats.

### 3.2 Advertisement and the two sides

- Advertised keys: folder tools are added only if `folder.workspaceId === workspace.id` (`advertisedFor.ts:36`); the gate refuses a key not in `advertised`, `url==='internal:folder'` without `toolLoop.folder`, and re-checks consent and root (`toolAuthorize.ts:418-446, 487-495`; `folderGate.ts:28-30`; `folderConsent.ts:434`). `ToolLoopFolder = {workspaceId, canon}` (`toolLoop.ts:75-79`): no grant id, assistant id, rights or run-scoped handle.
- Workspace coupling further out: policy view (`folderclient.ts:214,307`), undo journal `ws` (`folderclient.ts:407,417`, `folderUndo.ts:559-560`), audit `ws` (`toolAudit.ts:239`), deny/hook rules (`toolAuthorize.ts:455-479`).
- A workspace-free run reaching both sides needs a second `ToolLoopFolder` shape or an owner key (grant id) accepted by `advertisedFor`, the gate, folderclient, undo and audit; the floor `folderFloorRefuses` (`toolAuthorize.ts:465`) is then the only deny layer unless D1 defines one (INFERRED).
- Native: `folder_pick` adds to the native set immediately (`commands.rs:140-145, 251`); `folder_retain` replaces (`roots.rs:294-297`); abandoned picks persist until a later retain/forget (`folderConsent.ts:272-275`).

### 3.3 The "authorized request boundary" (spec D2 step 4)

Reusable: one live run per conversation with an AbortController (`utilityRuns.svelte.ts:25-40`), Stop = `abortUtilityRun` (`UC:1631-1634`); `ToolLoopState` is shared by every round, retry, fallback and nested call (`toolLoop.ts:14-18`; 25-round cap, `capped`, `consecutiveErrors`, signal, token `budget`, `UC:1372-1386`); plugin suppression registers once per run (`UC:1300, 732-734`); compaction runs once before the main request and non-streamed (`UC:1460-1514, 751`); one user + one assistant turn pushed before the run and settled once (`UC:1232, 1245-1256`).

Two designs, maintainer/designer decision:

- **Design X (same run, second request):** keeps counters but the first tool-free streamed reply cannot call any tool (none advertised), so a model-initiated request-access tool only works from an enabled file turn that is already tool-advertised and non-streamed. After approval the owner must build a *new* `toolLoop`/advertised set (spec forbids in-place mutation) and copy rounds/capped/consecutiveErrors explicitly.
- **Design Y (new run per authorized boundary, like Continue):** `continueUtility` (`UC:1614-1628`) already re-sends through the whole send order but only for capped turns, removes the pair, rebuilds the loop (`UC:1292`) and restarts rounds and allowance. Cleaner reset, but "one logical user turn, linked run accounting" is new code and compaction/cap prompts re-run.
- Neither exists. The first stage should ship the **user-initiated Attach folder + file-task turn** (no model-initiated tool), which needs no mid-run continuation, and defer the model-initiated tool to a later stage.

No request-access tool, no picker prompt and no mid-run question UI for tools exists: `UtilityPrompts` has only `confirmDeleteOldest` and `confirmCap` (`UC:533-555`; `src/lib/Utility/utilityQuestions.svelte.ts` is the UI implementation of those two, READ; corrects the investigator's "file not found"). `askToolApproval` (`toolApproval.ts:114`) is a per-call approve/deny card. A picker card is a third prompt type plus UI in the Hybrid screen and compact chat; native picker precedent `WorkspaceManager.svelte:490-497`. `confirmCap` already takes a `signal` (`UC:1363`), the model for cancelable prompts.

Invalidation: consent changes reach pending *calls* through `folderConsentHolds` at execution and the restore seal (`toolAuthorize.ts:444`, `folderConsent.ts:402`); pending *picker cards* need their own invalidation on revoke, profile change, restore, assistant change and Stop. Return to streaming on later tool-free turns is trivial if `useStreaming` is computed per send from "tools advertised this turn" (INFERRED). A grant must not by itself make the next turn tool-enabled, so a per-turn file-mode flag is new conversation state; persisting it touches the record (MC-350).

### 3.4 Conflicts with existing contracts

- One owner / one request path / one save loop: not violated if D2 stays inside `runSend` and settles through `settleAssistantTurn` (`UC:1256`); both designs call the same `requestChatDataMain`.
- Workspace lock: a workspace-free chat can never later bind a workspace (`UC:349-351`), which keeps grant-vs-workspace exclusivity simple; the "no personal grants in a bound workspace" default only needs a `workspaceId === null` guard (`UC:1342`).
- Restore seal and consent file: schema is `{v:1, bindings:{workspaceId:{canon,at}}}` (`folderConsent.ts:13`); grants need a v2 schema or sibling file (a persisted-format decision; MC-350 says data a build cannot read is kept). Overlap check `conflictingWorkspace` (`folderConsent.ts:194-203`) covers workspace bindings only and must cover grants both ways. `holdsCanon` (`:206-208, 236`) and `clearFolderConsentForRestore` (`:454-463`) must take the union.
- Tool schemas are single-root and relative-path (canon never shown). Multi-root needs a `root` handle argument in `FOLDER_*_TOOLS`, which changes advertised keys for workspace-bound runs too. Rights today are two classes (read tools, write tools; `advertisedFor.ts:37`), not the six in spec D1.

### 3.5 What D1 must supply first (all missing, separate sizing owed)

Assistant-scoped grant record and store/schema; grant-vs-workspace overlap both ways; native retain/forget over the union of owners; run-scoped opaque handles and relative-path-only model view; the rights model and its enforcement location; access-manager UI and indicator; revoke/narrow/expire; a workspace-free policy view; workspace-free step display and error cap (`UC:1412-1422`). Exists: native picker and root set, consent file with seal, folder tool set with floor, write preview/diff card/undo, run lifecycle, token and round caps, `utilityPromptHost` pattern. Estimate (INFERRED): D1 about 10 to 14 files, 1,200 to 2,000 LOC including Rust and UI, 3 to 4 stages.

### 3.6 Staged tickets for D2 (after D1 and M1)

| Ticket | Scope | Depends | Tier | Reviewers |
|---|---|---|---|---|
| D2-1 | Workspace-free tool-enabled non-streamed turn: grant-keyed `ToolLoopFolder`, `advertisedFor`/gate/folderclient/undo/audit accept a grant owner, step display and error cap for workspace-free runs, per-turn file-mode flag, **Attach folder** action, calls M1 setter before the turn | D1, M1 | **Tier 2, critical** (security enforcement, persisted consent, run commit order) | designer, Gate 1, senior-advisor on owner-key choice (expensive to reverse), **opus-reviewer** *[R 'calls M1 setter' is stale (M1-RESIZE line 224); D2-1 writes reply marks only (MC-12780)]* *[R 2026-12-18 PT-0: the workspace-free advertisement, step display and error cap moved out of D2-1 into PT-1 (#2204, merged as PR #2217); D2-1 builds on that tool run (stage handoff 2204)]* |
| D2-2 | Request-access tool + picker/approval prompt (full and compact), nonce binding, denial path, continuation (Design X or Y), invalidation on revoke/profile/restore/assistant/Stop | D2-1 | **Tier 2, critical** | same, plus adversarial-reviewer on cancellation races |
| D2-3 | Streaming policy helper by provider format, non-streamed fallback and return to streaming, PC rows with a real provider | D2-1 (can parallel D2-2 after shared `UC` edits) | Tier 1 to 2 | sonnet reviewer; device rows |

Shared-file conflicts (D2): `UC` (everything), `advertisedFor.ts`, `toolLoop.ts`, `toolAuthorize.ts`, `folderGate.ts`, `folderConsent.ts`, `folderclient.ts`, `toolAudit.ts`, `folderUndo.ts`, `utilityPromptHost.ts`, `utilityQuestions.svelte.ts`, Hybrid screen UI, `src/lang/*`, `src-tauri/src/folder_fs/{roots,commands}.rs` (shared with D1 and D3, must be serialized). Estimate (INFERRED): about 8 to 12 files, 900 to 1,500 LOC plus tests and locales, on top of D1.

Device rows (D2): V07 (streamed chat without tools, attach, deny once, approve, matching advertised keys and provider payload, one transcript entry, non-streamed fallback, back to streaming) and V08 (revoke/profile switch during picker, preview, queued, executing) need PC Windows with a mock provider first and then a real configured provider on synthetic data; Anthropic/Google streamed-tool behavior is unproven and needs its own rows or a non-stream default. Android and unsupported platforms keep folder tools off (Findings `:69`).

## 4. Dependencies and order

`M1` (marker) has no technical prerequisite and gates B1 and D2's first file task. `A1` gates C, D1 (assistant-scoped grants), B1. `D1` (separate sizing) gates D2. Suggested critical path: A1 and M1 in parallel (disjoint except `conversationStore.ts` and `UC` new-record sites, so land M1's record/compaction edits first or share one design), then D1, then D2-1, D2-2/D2-3. A2/A3 are off the critical path.

## 5. Decisions the sizing needs

| # | Decision | Recommendation | Consequence |
|---|---|---|---|
| 1 | Storage of the assistant list: config-root field vs new manifest list | Config-root (no format change) | New manifest list costs about 14 storage files and a `REQ` token |
| 2 | `.bin` leave-out: assistant list named vs silent; default id silent; plumb `.bin` import or accept reset (orphans) | Named line for the list; silent default id; plumb the list | Silent leave-out has no precedent for user-authored data (MC-774) |
| 3 | Settings-only .rtb: exclude both keys | Exclude both | Matches spec section 8 |
| 4 | Assistant delete cascade ordering with hooks registered by D1/B1 | Define the hook contract in A1 | Without it D1/B1 re-open the A1 contract |
| 5 | Marker granularity: watermark (plus compaction taint) vs per-turn flag | Watermark plus taint, per-turn optional | Per-turn alone cannot express "rest of conversation" *[R superseded by MC-12701 Ask A and MC-12780 (turn-level reply note)]* |
| 6 | Workspace chats treated as file-tainted from turn 0 for Hybrid LTM | Yes | Workspace chats never feed Hybrid recall *[R superseded by MC-12897 item 2 (project-local recall)]* |
| 7 | Tainted chat stays tainted after the file turn is deleted | Yes | Matches "until a new clean chat" *[R kept for assistant turns (M1-RESIZE O2(3)); superseded for user turns by MC-12701 Ask B1]* |
| 8 | D2 first-stage scope: Attach-folder + file-task turn only vs also model-initiated request-access tool | Attach first | Tool-free first reply cannot call a tool; avoids mid-run rebuild in stage 1 *[R design default (unratified)]* |
| 9 | Continuation design X (same run, rebuilt state) vs Y (new run like Continue) | Designer decides after D2-1; senior-advisor challenge | Decides counter carry-over and allowance scope *[R now the D2 design owed by MC-12898 (k), sized first]* |
| 10 | Which provider formats may stream with tools | OpenAI chat/Responses/Google only after proof, default non-streamed | Anthropic and custom endpoints stay non-streamed *[R needs ruling (SPEC-RECONCILIATION QA-4)]* |
| 11 | Native layer enforces operation rights, or TS-only first release | Decide in D1 sizing | Contradicts spec section 2 if TS-only |
| 12 | Grant owner key in `ToolLoopFolder` (replace `workspaceId` vs union) and the undo journal `ws` field | Owner key; migrate journal reads leniently | Persisted undo entries reference `ws` (MC-350) |
| 13 | Consent store v2 schema vs sibling file; unreadable-file behavior | Sibling file, kept on unreadable | Seal and restore behavior must cover both |
| 14 | Per-turn file-mode flag persisted or transient | Transient | Persisting touches the record format *[R design default (unratified)]* |

## 6. Not checked

`AllowanceChip` and the allowance module; Hybrid/Quick Chat UI components; Anthropic streamed tool handling end to end; `write.rs`; a `Database` key classification test; per-hit `shadow.ts` matches; settings-only .rtb allowlist semantics; MC originals beyond the Decision-Index titles (Agents/mc/*.md not grepped by the identity investigator); no test, build or device run happened. No MC ruling is recorded here (block MC-12500..12509 unused).

## 7. Gate 2

Fresh doc-verifier (`hv2assist-verify`, report under TEMP `risu-hv2assist/verify-report.md`) checked 8 claim groups against source at `c79ca0dc9`: all behaviour claims CONFIRMED, no WRONG. One stale citation (database path) was corrected in this file. Verifier notes: the `toolLoop.ts` citation for the shared `ToolLoopState` comment is slightly off (type starts at line 18), and only the prioritized claims were re-read; sections 1.3 import plumbing, 3.1 provider wrappers and the 2.3 consumer table were not rechecked and stay INFERRED/UNVERIFIED as labelled.

## Reconciliation addendum (2026-12-18)

Appended by the spec reconciliation (`SPEC-RECONCILIATION.md` section 4); nothing above was deleted, and inline `[R ...]` tags mark the affected lines.

- Decision 5 (watermark plus taint) is superseded by the turn-level reply note (MC-12701 Ask A, MC-12780); decision 6 (workspace chats tainted from turn 0) by MC-12897 item 2; decision 7 holds for assistant turns only (MC-12701 Ask B1).
- Decision 9 (same-chat transition) is now a per-turn authorized request boundary in D2, sized first (MC-12898 (k)). Decision 10 (streaming for tool turns) needs a ruling (QA-4). Decisions 8 and 14 stay design defaults.
- 3.6 D2-1 "calls M1 setter" is stale: D2-1 writes reply marks only (MC-12780).
- Memory reaches tool-capable requests (MC-12897 item 1); the grant gate never reads it (SPEC-RECONCILIATION section 5 item 6).
