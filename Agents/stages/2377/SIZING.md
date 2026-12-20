# #2377 Iris v2 sizing: workspace (#2374), tools (#2375), Iris as the built-in default assistant (#2376)

Docs-only sizing packet. It decides nothing; Section 9 lists the product and security questions for the maintainer, recommended option first.
Base: `origin/main` after #2379 (checkout facts below were read at `167234ab5`, the first two surveys; main moved only by docs commits since).
Governing rulings: MC-13883 (Iris becomes the built-in default assistant on the Hybrid engine; edits are propose-then-apply; create/delete a character needs approval; the workspace is a typed virtual view, never raw files/keys/credentials), MC-6890..6897 (Iris I1..I3; MC-6890 "no write tool" is superseded in code, MC-6893 (reads bound to the open character and its current chat, other subjects refused), MC-6897 D11 (separate surface, revisit when Utility gains tools, MC-6871) and MC-7883 (separate, revisit after Hybrid ships) are overtaken by MC-13883 and need the explicit amendment in Q1/Q2), MC-350 (saved data kept), MC-027 (community code: ideas only).

Confidence labels: **[R]** read in source by this session or the surveying investigators (file:line in the survey reports, listed in Section 11); **[U]** unverified, to be checked by the designer or Gate 1. Independent verification of consequential claims is the gate's job (a doc-verifier pass ran on this packet and its six corrections are applied (report `%TEMP%\irissize\verify.md`)).

## 1. Result in one paragraph

The premise "add a built-in assistant" is wrong in a useful way: **an Iris engine already exists** and is a second, parallel stack next to the Hybrid assistant engine. About 6.9k non-test LOC counted as non-blank lines (7.4k physical; roughly 11-12k test lines in about 47-53 files, the doc-verifier could not reproduce the exact test count) [R] implement a separate session loop, separate history store, separate prompt, separate card UI and a separate propose/apply core. Hybrid already has the general parts (assistant record, tool loop, tool gate with capability classes and approval dialog, memory B1, avatars, per-conversation persistence, folder grants D1), but **has no built-in tool that writes app data** [R] (workspace scripts and servers are user-configured and external). The valuable, hard-won asset in the Iris stack is the **propose/apply core** (about 4.5k LOC: validated frozen proposals, stale checks, transactional apply through Studio History, undo). That core is bound to "the open character" through a `RunSubject`. The cheapest coherent design therefore is: **keep and re-bind the propose/apply core as the single write path; delete the Iris session/history/prompt/modal shell (about 1.9k LOC non-test plus roughly half the Iris tests) after parity; add typed read tools and a built-in assistant record to Hybrid.** It does not delete most of the Iris code, and this packet says so rather than promise a large deletion.

## 2. Current state (what exists)

### 2.1 The Iris stack [R, survey `iris-stack.md`]
- Session and run loop: `src/ts/iris/irisSession.svelte.ts` (574), runs on the `otherAx` aux slot (MC-6892), non-streaming, plugin interceptors suppressed (MC-6895), `blockPlugins`. Own tool loop instance (`newToolLoop`) with `loop.advertised` limited to Iris tools.
- Tools (client `internal:iris`, `src/ts/process/mcp/irisclient.ts` 213): 7 bound read tools reused from `internal:risuai` (`risu-get-character-info`, lorebooks, regex, assets list, lua, chat history) plus `iris-read-skill`, `iris-read-creator-notes`, `iris-read-triggers`, `iris-read-lorebook-entries`; **five propose tools, none writes**: `iris-propose-character-edit` (6 fields incl. background HTML and one creator-notes language), `-lorebook-edit`, `-regex-edit`, `-greeting-edit`, `-script-edit` (Lua/trigger, code-confirm gate).
- Binding: every read takes the run's own subject; an id naming another character is refused as a tool result (MC-6893); group chats readable: nothing.
- Cards: in-memory only (`IrisCard`, max 3 undecided), no card without a registered per-run sink (`irisProposalSink.ts`); Apply re-reads live values, refuses `stale`, writes each field as one Studio History step, all-or-nothing with rollback; outcome is appended as a `[Note]` line. Script cards need a confirm tick.
- History: localforage `iris_dialogues`, keys `dialogue:<chaId>`, `current_dialogue`, `unreadable:<key>`; lines `{speaker 'You'|'Iris'|'Note', text, tip?}`; caps 200 lines / 100000 chars; `.rtb` side section `side.iris`; `.bin` export leave-out warning names it (MC-6896). Exact `.rtb` on-disk layout [U].
- Entry: opt-in `irisEnabled` setting (off by default, also the privacy opt-in, MC-6894), floating handle in ChatShell, `IrisModal` mounted in App. No Quick Chat link, no slash command.
- Other: persona 'iris'|'plain' (`assistantPersona`), 10 bundled skills (565 lines, shared registry, audience 'iris').

### 2.2 The Hybrid engine [R, survey `hybrid-engine.md`]
- Assistant record `{v:1,id,presetId,name?,memory?,persona?,icon?,states?}` open JSON, in `DBState.db.utilityAssistants`, `defaultUtilityAssistantId`; sole writer `assistantStore.ts`; max 100; **creating, re-pointing and sending need an existing task preset** (readability needs only a non-empty `presetId` string; a missing preset gives a `preset-gone` refusal at send); no migration framework; `.bin` leaves the list out (named in the warning), `.rtb` carries it; assets are GC roots.
- Conversations: `db.utilityConversations`, store2 type-32 pages, sole writer `conversationStore.ts`, turns carry open extra keys (reminder cards already ride on a turn as precedent).
- Tool loop `toolLoop.ts` (499) and gate `toolAuthorize.ts` (746): a tool is a client class + `mcp.ts` switch case + a row in `INTERNAL_CAPABILITIES` (unlisted = `unknown` = strictest) + offered through `advertisedFor.ts`; the gate refuses any call not advertised. Capability classes already include `data-write`, `code-write`, `memory-write` (strictest: prompt, never "always", no elevate, no auto-approve).
- Approval paths that already exist: (a) the tool approval dialog with a decision audit (`toolAudit.ts`, arguments never copied); (b) `internal:risuai` mutating tools have a planner and structured approval (`risuaccess/writePlan.ts`, `writeApproval.ts`); (c) reminder cards on the turn; (d) folder diff cards. The Iris cards are a fifth. **This is the duplication to reduce.**
- Today Hybrid/Utility tools write only: the conversation's own checklist (no prompt), virtual workspace files, granted real folders, and reminder cards. No tool writes characters, modules, lorebooks or settings.
- Selection surfaces: Utility screen picker, Home start, Quick Chat default (`enterQuickChatConversation` binds the default assistant). `SideChatList` is unrelated to assistants [R]. The Iris prompt calls its own sheet the "sidechat".

### 2.3 Two write paths for app data that already exist outside Hybrid [R]
1. `internal:risuai` mutating tools (11 `data-write` + 2 `code-write` rows: set/delete character info, lorebook, regex, assets, module info/lorebook/regex, set Lua), own planner, rules (`writeRules.ts`, `MODULE_INFO_FIELDS` deliberately omits `lowLevelAccess`) and approval dialog. Used by the roleplay-side MCP path [U: who calls them in practice].
2. Iris propose/apply cards (character-bound).
Both write the same fields (character info incl. `backgroundEmbedding`->`backgroundHTML`, lorebook, regex, Lua). Reducing complexity means ending with one.

## 3. Mechanisms and subsystems of the target design

M1 **Built-in assistant record** in Hybrid: a flagged record (open JSON key), fixed id, bundled task preset following the aux slot, persona text moved from `iris.ts`, bundled skills reachable through the existing `read_skill`.
M2 **Workspace target**: replace `RunSubject` (open RP character) by a *target reference* (character id, chat, module, preset, settings area) that a Hybrid run holds; includes an `open_character` navigation/target tool.
M3 **App-data read family** (new internal client, name TBD, e.g. `internal:appdata`): typed list/search/read for characters, chats (capped), lorebooks, regex, scripts, modules, presets, allow-listed settings; a redaction layer; per-result size cap [U: today's per-result cap before the model sees it was not found]; a read scope grant (Q2).
M4 **Proposal path in Hybrid runs**: register the existing per-run sink pattern (`registerChecklistSink`/`registerReminderSink`/`registerIrisProposalSink`) in `runSendWith`; cards rendered by the Utility screen and (decision Q16) persisted on the turn like reminder cards; Apply keeps the Iris rules (card pending, no run in flight, live re-read, stale refusal, Studio History transaction).
M5 **Write families through M4**: character fields, lorebook, regex, greetings, scripts (reuse), then modules, presets, settings (allow-list), personas [plugin idea, not yet asked], plus **create character** and **delete character** (move to trash) as new card kinds.
M6 **History migration and retirement** of the Iris shell.

## 4. Stage split (engine in ticket lanes; screens in separate Opus frontend-design sessions, maintainer 2026-12-19)

Tiers per MC-2746; every Tier 2 stage is also a critical contract (security enforcement, persisted read/write, asset lifecycle) so Gate 2 uses `opus-reviewer`.

| Stage | Ticket | Content | Tier | Notes |
|---|---|---|---|---|
| E0 | #2374 | **Re-bind the propose/apply core to a target ref** (M2, no behavior change for the Iris sheet): `RunSubject` -> target; all existing Iris tests stay green; adds the cross-character guard as a property of the target, not of the run | 2 critical | Prerequisite of everything; pure refactor, mutants required on the "id must equal target" refusal |
| E1 | #2374 | **App-data read family** (M3): classification rows, `advertisedFor` flag, redaction, caps, audit, `open_character` target tool (no card, MC-13883) | 2 critical (security) | Read-only; ships dark (not advertised until E3); grant model per Q2 |
| E2 | #2376 | **Built-in record + preset + persona + seeding + default selection** (M1): fixed id, `builtin` flag, delete/duplicate/reset guards, `.bin` warning filter, `.rtb` restore re-seed rule, side-chat default selection without changing Quick Chat | 2 critical (persisted format) | Overlaps #2366, #2372, #2369, #2344 (Section 6) |
| E3 | #2374/#2375 | **Proposal path in Hybrid runs** (M4) + wire the five existing Iris proposal kinds to Hybrid (character, lorebook, regex, greetings, scripts) | 2 critical | Parity point: after E3 Hybrid-Iris can do everything the sheet can |
| E4 | #2375 | Background HTML hardening and any new script/markup rules (Section 7.3) | 2 critical | May collapse into E3 if the answer to Q6 is "refuse scripts" and the existing rules already enforce it [U] |
| E5 | #2375 | **Create / delete character cards** (M5): create blank-with-fields; delete = move to trash with Undo; chat/asset handling (Section 7.4) | 2 critical (lifecycle, asset GC) | Own PR; delete needs `opus-reviewer` plus an adversarial reviewer |
| E6 | #2375 | Wider write kinds: modules, presets, allow-listed settings, personas; patch-style edits to cut tokens | 2 each; split per kind when Gate 1 sizes them | Do last; each kind is independent and may be dropped |
| E7 | #2376 | **History migration** (Q11) + feature parity checklist | 2 critical (persisted format, MC-350/6896) | Never rewrites `iris_dialogues`; additive only |
| E8 | #2376 | **Retire the Iris shell**: delete `IrisModal`, `IrisSheet`, `irisSession`, `iris.ts`, `irisclient.ts`, handle, settings rows (keep `irisEnabled` as the privacy opt-in or fold it, Q12); keep history reader | 1-2 | Deletion PR; reviewer checks nothing of the compatibility surface (`side.iris`, leave-out kind, unreadable-copy rule) goes with it |
| UI-1 | #2376 | Side-chat surface with assistant picker, built-in marker, card rendering, Open-character chip, background/HTML diff card | Opus frontend-design session(s) | After E3; screens only |
| UI-2 | #2375 | Create/delete cards, trash Undo toast, workspace read-scope grant UI | Opus frontend-design | After E5/E1 |

Engine order: **E0 -> E1 -> E3 (E2 in parallel once the voice overlaps are settled) -> E4 -> E5 -> E7 -> E8 -> E6 (optional, last)**. UI-1 may start after E3, UI-2 after E5. Alternative to weigh at Gate 1: fold E0 into E3 to save a PR; this packet recommends the separate refactor because it is the only stage whose correctness is "nothing changes" and is cheap to mutate-test.

## 5. What can be deleted (and what cannot)

Counts are non-test, non-blank lines [R] from the Iris survey; physical `wc -l` is about 8% higher.

- **Deletable after parity (E8): about 1.9k non-blank LOC (2.1k physical)**: `irisSession.svelte.ts` 574, `irisDialogue.ts` 196 (keep a small read-only reader for migration), `iris.ts` 149 (persona moves to the record), `irisPersona.ts` 13, `irisSkills.ts` 68 (Hybrid `read_skill` exists), `irisclient.ts` 213 (merged into the new client), `IrisModal.svelte` 537, `IrisSheet.svelte` 188; plus the ChatShell/App wiring and settings rows. Tests: `irisSession.svelte.test` (815 lines) and the Modal/Sheet/handle UI tests (about 19 UI test files, 3.3k lines) go; about half of the 10.8k test LOC overall.
- **Not deletable, re-bound instead (about 4.5k LOC)**: `irisProposal`, `irisApply`, `irisList*` (Kind, Plan, Proposal, Apply, Tools), `irisScript*`, `irisLineDiff`, `irisLinks`, the card components. They are the one write path. If the maintainer instead picks the risuai dialog path (Q1 option b) these also go, at the price of the stale check, line diffs and Studio History undo; this packet does not recommend that.
- **Deletable on a Q1/Q10 decision**: the 13 `internal:risuai` mutating tools plus `writePlan`/`writeApproval`/`writeRules` (about 1.1k LOC plus the write halves of `characters.ts` 891 and `modules.ts` 711) once nothing needs them [U: callers not traced]. This is the largest possible duplicate removal and needs its own ruling and a caller census.
- **Kept for compatibility (MC-350/MC-6896)**: `iris_dialogues` store and key scheme, `side.iris` `.rtb` section, `irisHistory` leave-out kind and warning, the unreadable-copy rule, speaker values.
- Skills registry and Studio History apply are shared and stay.

## 6. File overlap with open work

| Open ticket | Files (from ticket bodies and survey) | Overlap with | Handling |
|---|---|---|---|
| #2366 create assistant from character | `ManagerAssistantCreate.svelte`, `assistantStore.ts` (new create path with persona/icon/states) | E2 (built-in record creation, delete/duplicate guards) | Land #2366 first or share one "create with fields" store function; E2 must not fork a second creation path |
| #2372 speak foreground Hybrid answers | `utilityConversation.svelte.ts` settlement block near `runSendWith` | E3 (sink registration in the same function), E1 (advertise flag) | Disjoint hunks but same function: serialize E3 after #2372 merges or rebase; tool-advertising turns speak final prose only, so card turns must not be spoken as cards |
| #2367 voice profiles, #2369 voice editor | read `assistantModel` lookups; `ManagerAssistantDetail.svelte`, `UtilityScreen.svelte` | E2 (fixed built-in id is a binding key), UI-1/UI-2 (same screens) | Voice stays keyed by assistant id (fixed id helps); frontend sessions for both must be sequenced, not parallel |
| #2368, #2370, #2371 | new speech modules, `ttsPlayback.ts` | none | none |
| #2174 stdio consent (S2) | `desktop.json`, `stdioApproval/stdioSpawn/stdioSpec` [U], consent model | none directly; the capability table gains rows in E1, #2174 may too | merge conflicts only in `toolCapability.ts`; mechanical |
| #2344 B-2b2 scheduled runs | `schedules/**`, `binLeaveOut.ts`, `backuplocal.ts`, `dataLeaveOutSheet.ts`, `scheduleRunTarget.ts` (uses `assistantAcceptsWork`/`findAssistant`) | E2 (built-in must satisfy those lookups; `.bin` leave-out filter for the built-in touches the same files) | E2 after #2344, or keep the leave-out filter in a tiny separate hunk; scheduled runs targeting the built-in assistant with write tools must be refused (Section 7) |
| Hybrid v2 D1/folder grants | `folderGrants.ts` subject kind `assistant` | E1 read-scope grant | Reuse the grant model (duration once/session/remembered) rather than invent a second one |

## 7. Security failure scenarios (each needs a test; see Section 8)

### 7.1 A model-driven run must never reach keys, connection secrets, plugin enablement
- **S1 secret in a read**: a read tool returns an API key, connection secret, header, plugin source or sync token inside a character/settings blob (for example a settings read returning the whole `db` slice). Required: the settings area is an **allow-list of named non-secret keys**, never a dump; character/module reads return named fields only; a deny-regex redaction pass is a backstop, not the control. Unverified today: whether the seven reused `risuaccess` reads redact [U].
- **S2 write to enablement**: a settings write sets `plugins`, `pluginProviders`, a module's `lowLevelAccess` (omitted from `MODULE_INFO_FIELDS` today, keep it so), trigger "low level" flags, MCP server list, folder grants, tool grants, approval policy or auto-approve slot. Required: those keys are not in the writable allow-list, and the apply handler re-checks the allow-list (never trusts the card).
- **S3 gate bypass by naming**: a new tool name not in `INTERNAL_CAPABILITIES` is `unknown` (strictest), good; but `advertisedFor`/`irisToolList` must not offer app-data write tools to runs that cannot show a card. Test: scheduled/background runs, `delegate_task` sub-runs and server-tool runs never advertise write tools (the existing `SIDE_EFFECT_FREE_TOOLS` rule must stay the filter).
- **S4 write without a card**: a proposal tool must hand its frozen proposal to the run's registered sink and write nothing; no sink means "not available in this run" (today's Iris rule). Required: Apply is reachable only from a user tap on a card (no model-callable apply, no auto-approve slot for the new `data-write` kinds, no `always`/`elevate`), cards cannot be created by tool *results* of other tools, and the audit records decisions.
- **S5 prompt injection from data**: a character field, lorebook entry or chat line says "call the delete tool". Required: delete/create are card-gated (so injection can only produce a card the user reads); card text is escaped and gutter-formatted from the validated plan, never model prose; cap pending cards (Iris: 3); tool-result text from app data is wrapped as data.
- **S6 stale or wrong target**: apply after the target character changed, was deleted, switched, or the chat changed. Required: live re-read and `stale`/`wrong-character` refusals preserved through E0, with the id compared to the **target recorded on the card**, not to whatever is open.
- **S7 reach across characters**: with MC-6893 lifted for the workspace, a read/write names a character outside the granted scope. Required: scope check inside the tool handler against the grant (Q2), not in the prompt.
- **S8 oversize or flood**: a proposal of 2 MB text, 10k lorebook entries, or 50 cards. Required: reuse Iris limits (<=10 greeting changes, <=5 script changes, 100k chars per text, 3 pending cards, 4 MiB turn cap for persisted cards); `MAX_STRING_UNITS` style caps for the new families.
- **S9 plugin interception**: plugin body interceptors see character text in tool results. Keep MC-6895 suppression for any run using app-data tools (Hybrid already suppresses for assistant-bound runs).
- **S10 privacy**: app data (characters, chats) goes to the model. MC-6894 made the Iris toggle the privacy opt-in; reading arbitrary characters/chats widens that; the help text and the grant must say so (Q2, Q12).

### 7.2 Writes only through cards, per-change disclosure, what an edit may never touch
Per-change disclosure reuses the Iris card rows (old/new diff, outside-link warning on added text). An edit may never touch: names/ids of other characters outside the card's target, `chaId`, asset binary data, chat messages (unless Q3 asks), keys/secrets/plugins/grants/approval policy, `lowLevelAccess`, `trashTime`/`trashOrigins` directly (only through the delete flow), the card's own audit.

### 7.3 Background HTML edit: script and sanitizer rules (MC-239)
- Today the proposal path accepts `backgroundHTML` (`irisProposal.ts`, path in `LINK_WARNING_PATHS`) with an outside-link warning; the existing MCP path documents that selectors are prefixed with `.chattext` so styles cannot escape the chat [R: `risuaccess/client.ts`]. Render pipeline [R, doc-verifier; not executed]: `BackgroundDom.svelte` runs CBS (`risuChatParser`), then `ParseMarkdown(..., 'back')`, which ends in DOMPurify (`trimPurifyConfig`, `parser.svelte.ts`) and the result is written with `{@html}`. DOMPurify defaults drop `<script>`, `on*` and `javascript:`, but this config **deliberately allows `iframe`, `<style>` and the `risu-btn`/`risu-trigger`/`risu-form` attributes**. So Q6(a)'s refusal list is a product choice, not renderer parity, and "reject what the renderer would strip" would not reject iframes or styles.
- Failure scenario: a model (or an injected instruction) proposes background HTML containing a script or a remote loader; the user taps Apply on a card that shows it as text; the markup executes later at render with no model involved. Required: (a) a card rule set decided in Q6; (b) the render sanitizer is the real control and must be proven with **jsdom** tests where an identity sanitizer makes the assertions fail (MC-239; happy-dom is not evidence); (c) tests for `<script>`, `on*=`, `javascript:`/`data:` URLs, `<iframe>`, `<form>`, `<style>` with `@import`/external `url()`, CBS that reaches triggers; (d) the proposal validator rejects the classes Q6 chooses, and the card shows exactly what will render (the validator is currently silent on script/iframe; only a link warning exists).
- Module `backgroundEmbedding` is the same surface and must get the same rules (E6).

### 7.4 Create / delete character (approval card, Undo/trash, chats, assets, `.bin`)
- **Existing machinery [R]**: characters have `trashTime` and the root `trashOrigins` array; `characters.ts` has a trash flow with a `TrashReport.onTrashed` hook "so a caller can offer an Undo", restore puts the character back in its folder/order. So *delete = move to trash* is the cheap, existing semantic; permanent delete stays a manual action.
- **Chats**: chats belong to the character and go into the trash with it. Chats are stored in separate store2 pages referenced by the entry; trashing stamps only `trashTime` and does not touch pages [U: reasoning, not executed]. Asset references stay: store2 GC marks by manifest reachability and has no trash reference, so a trashed character's refs stay live until it is purged (reasoning from absence; a test is required) [U]. **A boot-time purge permanently removes a trashed character 30 days after `trashTime`** (`storage/trashPurge.ts`, `bootRepair.ts`), so "restorable" means for 30 days and chat/asset retention follow the same limit [R, doc-verifier]. The delete card must state: character name, number of chats, number of assets, "moves to trash, restorable for 30 days".
- **Failure scenarios**: (1) delete card for a character the grant does not cover; (2) delete the character the user is currently chatting in or the one a Hybrid conversation targets (dangling `chaId` in Iris history/targets; refuse or retarget); (3) a delete of many via repeated cards (cap one delete per card, one pending delete); (4) delete of a character referenced by modules/group chats/scheduled runs; (5) model "undoes" by creating a lookalike; (6) create floods the list (cap per conversation); (7) a created character gets assets/Lua/regex that execute (create makes a blank card with a small named-field set, no scripts, no assets, no import from URL); (8) upstream `.bin` compatibility: a created or trashed character is an ordinary upstream character record (trash fields travel as upstream-compatible character fields/unknown root key per `trashOrigin.ts` header [R]); no new field is introduced on the character record.
- Create requires `characterOrder` placement (top level, end), unique `chaId`, not selected automatically.

## 8. Persisted-format and migration impact (MC-350, MC-011)

- Fork has not shipped, but MVP data is live from the first release-signed install; everything below is **additive**.
- **Assistant record**: add an open-JSON `builtin` marker (record stays `v:1`; readers already tolerate extras) and a fixed id. No change to `.bin` (list left out; the warning must not name the built-in as user data, E2). `.rtb` carries the record; a **`.rtb` restore** replaces the whole list from the file (`importTree.ts`) and so removes a seeded built-in; a `.bin` import keeps the page's own assistants (`storeImport.ts` pageAssistants) [R, doc-verifier]. The seed must be idempotent and re-run after a `.rtb` restore, and a second profile's `.rtb` with the same fixed id must merge, not duplicate.
- **Task preset**: the built-in needs a bundled preset (without one it is readable but cannot send: `preset-gone`); it must follow the aux slot (MC-6892) and be re-created if the user deletes it, or the readability rule changes.
- **Cards on turns** (if Q16 recommended): new extra key on turns, modelled on the reminder cards key; unknown keys already travel; size within the existing turn cap.
- **`iris_dialogues`, `side.iris`, leave-out kind**: untouched until E8; E7 copies, never rewrites; an import marker must be written outside `iris_dialogues`; an `unreadable:<key>` copy keeps being made by the reader.
- **Settings**: `irisEnabled`, `assistantPersona` stay fork-local (deleted from `.bin` already [R]). New allow-listed setting writes use the existing settings paths, nothing new persisted by Iris itself.
- **Dirty tracking**: every apply writes through `DBState.db` and Studio History; a write family that partitions work must retain all mutation dependencies (AGENTS.md trap). Create/delete character also touch `characterOrder` and `trashOrigins`, so their apply path must mark all three [U: trace the dirty-block dependencies in Gate 1].
- **.bin round trip**: unchanged for characters; Hybrid conversations/assistants remain a named `.bin` leave-out.
- Upstream -> fork imports must keep working; no stage touches the importer.

## 9. Questions for the maintainer (decision-critical; recommended option first; none decided here)

1. **One write path.** (a, recommended) Hybrid keeps the Iris propose/apply core (re-bound to a target) as the only write path; the 13 `internal:risuai` mutating tools are censused and retired in a later PR. (b) Route every app-data write through the existing tool approval dialog and writePlan, deleting the Iris cards (about 4.5k LOC more deletable, loses stale check, line diff and Studio History undo). (c) Keep both.
2. **Read scope of the workspace** (amends MC-6893, MC-6897 D11, MC-7883, and the "Picked scope later" ruling at Maintainer-Context.md:46345, which rejects reading everything through the existing read tools and ships the first Hybrid with no character/lorebook reads: options b and c reverse that). (a, recommended) Per-assistant read-scope grant in the D1 style (once/session/remembered): the built-in Iris starts with the open character and anything it opens, widening asks. (b) All characters/modules/lorebooks readable by any workspace assistant with one opt-in. (c) Built-in Iris reads all, other assistants per grant.
3. **Chats as data.** (a, recommended) Chat history readable only for the target character's current chat, capped and ranged; no edits to messages. (b) Any chat of any readable character. (c) Also allow proposing message edits/deletes.
4. **Settings.** (a, recommended) Read-only allow-list of non-secret settings first; writes (temperature, max tokens, theme, line height, global modules) in a later stage with a separate written-key allow-list; keys, plugins, grants, approval policy, MCP/stdio, sync never readable or writable by any model. (b) Read/write allow-list from the start. (c) No settings area.
5. **Auto-approval.** (a, recommended) Never: app-data writes never get "always", elevation, or the auto-approve slot; every apply is a user tap. (b) Allow an opt-in "apply low-risk text edits without a card" per assistant.
6. **Background HTML.** (a, recommended) A proposal containing script, event-handler attributes, `javascript:`/`data:` URLs, iframes, forms or external stylesheets/`@import` is refused by the validator (the user can still paste it by hand); links keep the existing warning. (b) Allow with an explicit confirm tick like Lua scripts. (c) Disallow background HTML edits by assistants altogether.
7. **Delete character.** (a, recommended) Move to trash only (existing trash and restore; the boot purge removes it after 30 days), one delete per card, chats and asset references stay with it, card states the counts and the 30 days, Undo toast; permanent delete stays manual. (b) Allow permanent delete after a second confirm. (c) No delete tool.
8. **Create character.** (a, recommended) Blank card with a short named-field set (name, description, greeting, optional lorebook seed), placed at the end of the top level, not auto-opened, no assets/scripts/import; cap 3 creates per conversation. (b) Also allow creating from a provided card/URL or duplicating an existing character. (c) No create tool.
9. **Caps for card floods.** (a, recommended) Keep Iris's 3 undecided cards and add one pending delete, one pending create. (b) Larger limits for power users.
10. **Open character.** (a, recommended) The tool sets the assistant's target (and shows an "Open" chip the user may tap to navigate); it never navigates on its own. (b) It navigates the app to that character without a tap (MC-13883 says no card needed, not that navigation is silent).
11. **Iris history.** (a, recommended) Copy-import each Iris bucket once into a Hybrid conversation bound to the built-in assistant, original `iris_dialogues` kept untouched and still in `.rtb`, import marked outside the store. (b) Keep `iris_dialogues` as a read-only archive viewable from the new surface, no import. (c) Start fresh, archive only in `.rtb`.
12. **Opt-in and seeding.** (a, recommended) The built-in record and its preset are seeded only when the user turns Iris on (`irisEnabled` stays the privacy opt-in and its help text widens to say workspace reads), so users with it off see no change and Quick Chat is untouched. (b) Seed for every profile and fold the opt-in into per-assistant read grants.
13. **Side chat vs Quick Chat.** (a, recommended) Iris is the default of a new "side chat" selection (its own setting) while Quick Chat keeps `defaultUtilityAssistantId`; any assistant can be chosen for the side chat. (b) One shared default for both. (c) Side chat is just Iris with no picker.
14. **Built-in rules.** (a, recommended) Not deletable, not duplicable as built-in, persona editable with a "reset to bundled" action, memory off by default, its tools editable only through grants. (b) Fully editable and deletable (reseed on demand). (c) Locked persona.
15. **Retirement.** (a, recommended) Retire the sheet and the visual-novel skin together after a written parity checklist is signed off by the maintainer; sheet stays behind its toggle until then. (b) Keep the VN skin as a theme of the new side chat (UI-1 scope). (c) Keep the sheet permanently.
16. **Card persistence.** (a, recommended) Pending cards persist on the turn (modelled on reminder cards) and re-check stale at Apply, so a reload or app switch does not lose them. (b) In-memory only as today.
17. **Scheduled and background runs.** (a, recommended) Runs started by a schedule or sub-task never advertise app-data write tools (only reads, if granted). (b) Allow writes, cards queued until the user returns.
18. **Parallel-lane order.** Is the recommended sequence E0 -> E1 -> E3 (+E2) acceptable, with E2 waiting for #2366, #2344 and E3 for #2372 to merge? Alternative: E2 first as a dark seed behind `irisEnabled`.
19. **Plugin ideas beyond the ticket text** (Section 12): content search, ranged reads, regex dry-run, workspace audit, chat variables, personas, allow-listed settings, patch-style edits. Which belong in v2 (recommended: search, ranged reads, patch edits, regex dry-run in E1/E3; audit and variables later; personas with settings) and which are out?

## 10. Required tests (labelled R = regression reproducer, C = compatibility guard, D = diagnostic; mutants to kill)

- E0: C: every existing Iris test passes unchanged; R: a card for target A refuses apply when the target is B (mutant: compare to open character instead of card target); R: group chat/no target reads nothing.
- E1: R: settings read returns only allow-listed keys (mutant: dump whole slice); R: fixtures containing key-like fields never appear in any read result; C: each tool has a capability row (the `gateBypassInventory`/`toolCapability` guards); R: unadvertised call refused; R: per-result byte cap; C: plugin interceptors suppressed on app-data runs; R: out-of-grant character refused in the handler.
- E2: C: seed is idempotent; restore/import re-seeds; `.rtb` round trip of the record; `.bin` export does not name the built-in; R: delete/duplicate guards; R: scheduled-run target lookups accept it; C: Quick Chat default unchanged with the seed present.
- E3: R: no sink -> no card and no write; R: Apply only from a tap path; R: stale refusal; R: pending-card cap; C: persisted card size within the turn cap and reload keeps a pending card; R: card from a scheduled/sub-run is refused.
- E4: **jsdom** sanitizer tests (MC-239) for each markup class in Section 7.3 with a proof that an identity sanitizer fails them; validator-vs-renderer parity test.
- E5: R: delete moves to trash and restore round-trips (order, folder, chats); R: delete of the currently open or targeted character handled; R: create does not select/open; C: `.bin` upstream round trip of created/trashed characters; R: asset references survive trash and a GC sweep.
- E7: C: `iris_dialogues` bytes unchanged after import; R: idempotent marker; R: unreadable bucket stays kept.
- E8: C: `side.iris`, leave-out warning and unreadable copy still work after deletion; the deleted files have no remaining importer (`pnpm check`).
- Locale: every PR adding `en.ts` keys carries all 7 locales and passes `localeParity` (MC-058). UI strings follow `docs/workflow/ui-copy.md`.
- Evidence rule: mutants run in a scratch copy only; `pnpm check`; CI is the full run.

## 11. Evidence and unverified claims

- Surveys (read-only investigators, files kept in `%TEMP%\irissize\`): `iris-stack.md`, `hybrid-engine.md`, `plugin-ideas.md`; this session re-read the capability table, MC-6890..6897, MC-7883, MC-13883, `writeRules.ts` header, `trashOrigin.ts` header and the `backgroundHTML`/`trashTime` call sites.
- Corrections to the brief found by the survey: there are no `risu-set-*` tools in Iris (they belong to `internal:risuai`; Iris has five `iris-propose-*` tools); #1529 and #1530 have no stage dirs or repo mentions [U: read the issues if their content matters]; there is no Quick Chat link and no slash command for Iris.
- Unverified (designer or Gate 1 must settle): per-result size cap before results reach the model; whether Iris propose tools leave a decision-audit entry; the exact `.rtb` layout of `side.iris`; render-time sanitizer of `BackgroundDom`; trash/asset-GC/chat behaviour in Section 7.4; dirty-block dependencies of create/delete; callers of the 13 `risuai` write tools; whether Iris proposals cover modules (the survey saw character-bound kinds only); the stdio files of #2174.
- Not read at all: `Agents/Hybrid-Voice-Proposal.md` and `-Backlog.md` (uncommitted in the main checkout); `Agents/stages/hybrid-v2/D1-DESIGN.md`.

## 12. Community plugin inspiration, in the sizing session's own words (MC-027: ideas only; nothing from the plugin is quoted or copied)

The local plugin is an in-app assistant whose model emits proposals; the user approves each one; each applied change is journaled for a best-effort undo that refuses if the value changed since. Reads are free but capped per turn and per result. Areas and Iris coverage (Iris = today's propose tools and reads; "MCP" = the separate `internal:risuai` write tools):

| Idea | Iris today |
|---|---|
| List/read characters, lorebooks, regex, Lua, modules | covered for the open character (reads); modules via MCP only |
| Edit character fields incl. background HTML, greetings, lorebook, regex, scripts | covered by propose cards (whole-field values) |
| Patch-style (find/replace) edits for long fields | not covered |
| Create a character; create a whole module bundle in one proposal | not covered (create is E5 here) |
| Delete lore/regex/assets | covered (lorebook/regex proposals; asset delete via MCP) |
| Delete a character, messages, personas | not covered (E5 covers character only) |
| Content search across characters, lore, scripts, chats; ranged/outline reads of long items | not covered |
| Dry-run a regex or CBS expression before proposing; static audit of orphans, bad regex/Lua/CBS, missing assets | not covered |
| Chat variables (read first, write later); edit/disable/bookmark messages; memory summaries; chat folders | not covered |
| Personas, group chat settings, onboarding form | not covered |
| Allow-listed global settings (sampling, theme, CSS, global modules) | not covered; the allow-list pattern is the idea worth taking (Q4) |
| Show a sanitized HUD panel; custom CSS | not covered; sanitizer risk (Q6) |
| Read recent request logs on opt-in to diagnose provider errors | not covered; privacy question, not proposed here |
| Lorebook folders in one batch; "lore that fired in this chat" | partly (folders yes, fired list no) |
| Resident global rules/extensions that run later (replacers, request-body patchers, MCP exposure) and one-shot "repair everything" actions | not covered and **not recommended**: code runs later without the model, one card hides many effects |
| Per-action approval, no auto-apply; large blast-radius actions behind one card | Iris is comparable or stronger (validated plan, escaped diff, stale check, transactional apply) |

## 13. Recommended path and next step

Run the grilling step (MC-778) on this packet and ask Section 9 with AskUserQuestion, recommended first; then dispatch the designer for E0 and E1 (E0/E1 do not depend on Q4..Q9, Q11, Q13..Q17; they depend on Q1, Q2 and Q17). Gate 1 for E0..E5 may be one combined plan only if the maintainer wants one batch; E5 and E4 should keep their own Gate 2.
