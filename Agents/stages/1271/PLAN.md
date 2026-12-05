# #1271 (T8) Hybrid mode = Utility + persona on one shared engine

Provenance: designer plan for #1271, revision 4 (editorial pass on revision 3; design, stages and rulings unchanged) after Gate 1 (round 1 Sonnet and opus-reviewer [REJECT], senior-advisor PROCEED WITH AMENDMENTS; round 2 Sonnet [APPROVE], opus-reviewer [EDITORIAL]), with rulings MC-7880..7889 and MC-7889a/b/c (2026-12-05). Base origin/main a2e08aaba. Read-only design; nothing executed. Every reproducer is DESIGNED, NOT DEMONSTRATED.

## Summary
1. S0 (own PR, Refs #1271): interceptor suppression on every channel. The check moves into the one interceptor loop (`forEachBodyInterceptor`), so `runBodyInterceptors` and `notifyBodyInterceptors` (Gemini `meta_gemini`/`meta_gemini_stream`) both honour it; `anthropic_bedrock` and `ollama_sdk` pass the run signal. A table drives every interceptor kind; a source scan fails on a kind without a row. Shared-cause correction (MC-091); opus-reviewer.
2. Hybrid is a mode of the Utility engine: one `runSend`, screen, store, open conversation. Open state gains `mode`, which only ever holds a mode in `RUNNABLE_MODES` (single door).
3. Persona = optional literal string `persona` on a task preset (MC-7880, MC-7889), read live at every Hybrid send (MC-7885), first in the system message, never in the record. Utility never reads it.
4. Hybrid always suppresses interceptors (MC-7886); neutral summaries, no TTS (MC-7887), no ChroMemory (MC-7881), no character/lorebook reads (MC-7882); spend under ledger code 'hybrid' (MC-7889a).
5. Entries (MC-7884, MC-7888): switch on an empty conversation; Home tile outside `BUILT_HOME_MODES`, Home row, plus-sheet item; shown iff Hybrid toggle on AND Utility available. Workspace pick keeps a chosen persona preset in Hybrid (MC-7889b). .bin leave-out names personas (MC-7889c).
6. S0 suppression (opus); S1 engine, dormant (opus); S2 flip, UI, copy, locales, usage label, device rows (Sonnet Gate 2 + opus pass on the flip). Overall Tier 2, expensive to reverse (advisor challenge done).

## Requirements and scope
- MC-7880 `TaskPreset.persona` + editor field. MC-7881 no memory. MC-7882 no character/lorebook/chat read. MC-7883 Iris untouched. MC-7884/7888 entries and switch (S2), `enterUtilityMode` (S1). MC-7885 record keeps `preset {id, name}`, persona copied per send. MC-7886 suppression for mode 'hybrid' OR a bound workspace, on every channel (S0 + S1). MC-7887 compaction prompt unchanged. MC-7889 literal persona, count, empty-persona note, create-a-persona-preset, copy, title, open selector. MC-7889a purpose 'hybrid', own dashboard row "Hybrid". MC-7889b empty Hybrid chat: a workspace pick does not replace a chosen preset that has a persona; MC-7216 otherwise. MC-7889c .bin task-preset line names personas.
- Settled earlier: MC-7193 (no workspace = no file tools), MC-7197 (key `hybrid:<id>` shares workspace grants), MC-7200..7208 (one store, mode field, cap, older build opens Hybrid read-only), MC-6895 (Iris suppression precedent).
- Out of scope: LTM, TTS, Iris merge, auto-approve (#1272, #1265 S5), character/lorebook/`RisuPersona`/chat data in Hybrid, Home content for Utility (MC-2825), per-workspace or per-mode persona key, seeded preset, stored persona snapshot, exempting suppressed runs from fetch logs (Risks).

## Approach and stages

### S0 interceptor suppression on every channel (own PR)
- request/bodyInterceptors.ts `forEachBodyInterceptor`: if `interceptorsSuppressed(signal)`, return `{ settled: true }` and call nothing. `runBodyInterceptors` returns the payload unchanged; `notifyBodyInterceptors` returns settled. Every current and future entry point inherits it. The `globalFetch`/`fetchNative` checks stay; google.ts call sites already pass `arg.abortSignal` and stay unchanged.
- anthropic.ts Bedrock `globalFetch`: add `abortSignal: arg.abortSignal`.
- request.ts Ollama cloud: a per-request closure made where the `Ollama` client is built (e.g. `ollamaCloudFetchFor(arg.abortSignal)`) passes `signal: runSignal ?? init.signal` to `fetchNative`. Local Ollama (plain fetch, no interceptor) unchanged. request.ts never calls the SDK `abort()`.
- model/ollama.ts `ollama_models`: exempt row (settings model-list GET, never in a run, no run signal).
- interceptorSuppression.ts: doc comment only (registrants: Iris, workspace Utility, Hybrid; every channel checks).
- Consequence: Stop now cancels Bedrock and Ollama cloud requests, as on every other adapter. No persisted effect.
- Ollama cloud signal note: `runSignal ?? init.signal` makes the run signal replace the SDK's own signal for any run that carries `arg.abortSignal`, unregistered role-play runs included. Consequence: an SDK-internal abort would no longer cancel the native fetch; request.ts never calls the SDK `abort()`, so no current path is affected. Stated in the S0 PR body (known limitation, not a design change).
- Reach today: Utility and Iris accept only OpenAICompatible, Anthropic, GoogleCloud, VertexAIGemini, so bedrock/ollama_sdk are unreachable by a suppressed run today; `meta_gemini` (usage metadata, model status, prompt feedback) IS reached by workspace Utility and Iris Gemini runs; `meta_gemini_stream` (reply text) is first reached by streamed Hybrid. S0 closes the class.

### S1 engine seam (dormant)
In process/utility/utilityConversation.svelte.ts unless named.
- State: `mode` (initial 'utility'), holding only modes in `RUNNABLE_MODES`. `getUtilityMode()`; `setUtilityMode(mode): boolean` refuses a non-runnable mode and refuses while `isUtilityWorkspaceLocked()`. `openUtilityConversation` adopts `record.mode` only if `RUNNABLE_MODES.includes(record.mode)`, else leaves mode (on S1 a 'hybrid' record opens read-only, mode unchanged). `clearOpenConversation` keeps mode (New, delete-open, delete-all). No other module writes the field; outside readers use `getUtilityMode()`.
- `enterUtilityMode(mode, confirmDiscard): Promise<boolean>`: non-runnable false; same mode true; unlocked: set, true; else `newUtilityConversation(confirmDiscard)` (existing `needsDiscardAsk`: live run or unsaved non-empty; saved conversations stay in History) then set; declined false, no change.
- Capture: `prepareSend` puts mode in `GoSend` (locked from `preparing`) for record, key, persona, suppression, usage. `compactUtilityNow` reads `getUtilityMode()`.
- Persona: taskPreset.ts `personaOf(preset): string` (string or '') and `hasPersona(preset)` (`personaOf(preset).trim() !== ''`). `PresetCopy.persona = personaOf(found)` only in Hybrid. `validateTaskPreset` unchanged (a flag would disable Utility runs: `canRun` needs zero problems). Interface doc (A2): `persona` is a literal string for good; structured voice data takes other keys.
- Prompt: `assembleUtilityPrompt` (utilityPrompt.ts) gains trailing `persona = ''`. System parts [persona, preset instructions, workspace instructions], each kept iff `trim() !== ''`, verbatim, blank-line joined. No CBS, no `risuChatParser`, no iris.ts import.
- Record: `newConversationRecord` (conversationStore.ts) takes `mode`; both callers (create in `runSend`, `openAsConversation`) pass it.
- Tool loop: `advertisedFor({ mode, ... })`; `toolLoop.conversation = { key: '<mode>:<id>', mode }`; `noteActiveConversation(key)`; `toolLoop.workspace` only from `getUtilityWorkspace()`.
- Suppression: module predicate `suppressesInterceptors(mode, workspaceId)` = `mode === 'hybrid' || workspaceId !== null`, used by `runSend` (registered before auto compaction: main, follow-ups, Continue, auto summary) and `compactUtilityNow`.
- Usage (MC-7889a): usageTypes.ts `UsagePurpose` adds 'hybrid' (add only, never respell). Main request and `runCompaction` (mode from caller) pass `usagePurpose: mode`.
- `RUNNABLE_MODES` stays ['utility']: S1 cannot create a Hybrid record or 'hybrid' spend.

### S2 flip, screen, editor, entries, copy, usage label
- Flip: `RUNNABLE_MODES = ['utility', 'hybrid']` (conversationModel.ts), with the UI (MC-7206). Permanent once a release-signed build saves a Hybrid chat (MC-350).
- New src/lib/Utility/hybridEntry.ts: `hybridEntryVisible(state, pageMode)` = `shownModes(state).includes('hybrid') && utilityVisible(pageMode)`; `openHybridEntry()` = `enterUtilityMode('hybrid', () => alertConfirm(language.utility.newConversationConfirm))` then `utilityOpen.set(true)`; declined changes nothing. Separate module because four tests mock `../Utility/utilityGate` with only `utilityVisible`/`utilityOpen`.
- Home: `switcherEntries(state, built, navigable = [])` (homeSwitcher.ts) with a `navigate` entry (listed, navigable, not built, not held). `BUILT_HOME_MODES` stays ['rp']. HomeModeSwitcher.svelte passes ['hybrid'] when `utilityVisible`, renders it as a `min-h-11` button outside the `home-mode` radio group calling `openHybridEntry()`; Utility unavailable: held. Utility tile held. MainMenu.svelte Hybrid row after Utility (`data-testid="hybrid-card"`), reusing parts `home-row-icon`/`home-utility-text` (MC-3638: no new part or guard). PlusSheet.svelte item after Utility; success also `selectedCharID.set(-1)`. Utility entries keep the mode.
- UtilityScreen.svelte: title `utility.titleHybrid`; switch (`utility.mode.*`) via accessors, disabled when locked with `utility.mode.locked`, shown when `hybridEntryVisible` or mode is 'hybrid'. Hybrid-only plain notes (not `role="alert"`, never disabling send): no workspace -> `hybridNoWorkspace`; `!hasPersona` -> `hybridNoPersona`. No presets in Hybrid: `hybridNoPresets` + `createPersonaPreset` opening the editor on one new empty preset (editor prop `startNew` runs `addPreset` once); nothing created before the tap. Selector stays unlocked, option text unchanged. Markdown heading `markdownTitleHybrid`.
- TaskPresetEditor.svelte: persona textarea after Instructions; label, plain help, count `personaCount([...text].length, estimateTokens(text))`. Absent: value ''; `oninput` assigns `preset.persona` in place (render never adds the key). Present non-string (A2): no textarea, note `editor.personaUnreadable`, never written.
- MC-7889b: `WorkspacePresetInput` (workspaceConfig.ts) gains optional `mode?: string` (absent = utility) and `personaPresetIds?: readonly string[]`; `applyWorkspacePreset` returns 'unchanged' when mode is 'hybrid' and `personaPresetIds` includes `selection.presetId` (after the config/message checks, before the missing check). WorkspacePicker.svelte passes `getUtilityMode()` and the `hasPersona` ids.
- Usage label: usageView.ts `PURPOSE_LABEL_KEYS.hybrid = 'purposeHybrid'`; en.ts `purposeHybrid: 'Hybrid'`. Ships with the flip; older builds show 'hybrid' rows as "Other".
- ConversationHistory.svelte: 'hybrid' -> `history.modeHybrid`; others `modeOther`; lists both modes regardless of the toggle.
- Test edits: 'hybrid'-as-unrunnable pins move to 'x-future' (conversationPipeline; ConversationHistory x2; UtilityScreen.conversations x2) after U3 runs on S1 (result in the S2 stage handoff); copy pins (dataLeaveOutSheet.test.ts T8b, binExportConversations `CONVERSATION_PROMPT`).

### Copy list (en.ts; 7 locales by the translator in the same PR, MC-058)
Unruled wording is proposed; the maintainer may reword at the PR. New keys under `utility.` unless noted.
| key | text |
|---|---|
| `titleHybrid`; `history.modeHybrid`; `mode.label`/`.utility`/`.hybrid` | "Hybrid"; "Hybrid"; "Mode"/"Utility"/"Hybrid" |
| `mode.locked` (ruled) | "Start New to switch." |
| `hybridNoWorkspace` | "Without a workspace, Hybrid has no file tools." |
| `hybridNoPersona` (ruled) | "This preset has no persona." |
| `hybridNoPresets`; `createPersonaPreset` (ruled) | "There are no task presets yet. Create a persona preset to start."; "Create a persona preset" |
| `editor.persona`; `editor.personaHelp` (ruled content) | "Persona"; "Used only in Hybrid. Sent exactly as written: {{user}}, {{char}} and other macros are not replaced." |
| `editor.personaCount` (chars, tokens); `editor.personaUnreadable` | "N characters, about M tokens"; "This persona was saved by a newer version and cannot be edited here." |
| `markdownTitleHybrid` (derived) | "Hybrid conversation" |
| usage stats `purposeHybrid` (MC-7889a) | "Hybrid" |
| Home tile/row/plus item | reuse `settingsShellModesNameHybrid` / `settingsShellModesDescHybrid` |
| `settingsShellModesDescHybrid` (ruled) | "Work on writing or code with an assistant that speaks in a persona you set" |
| `settingsShellDataScopeFullRtbHint` (ruled) | "A full backup includes your saved Utility and Hybrid conversations, including any file text quoted in them." |
| `settingsShellDataLeaveOutConversations`, `settingsShellDataKindConversations`, `backupConversationsConfirm`, `rtbExportConversationsLeftOut`, `rtbExportConversationsConfirm` (ruled) | plural "saved Utility and Hybrid conversations", singular "saved Utility or Hybrid conversation" (also "could not be read" and limits forms); kind label "Saved Utility and Hybrid conversations and their limits" |
| `saveItemConversationLabel` (derived) | `the saved Utility or Hybrid conversation "${name}"` |
| `settingsShellDataLeaveOutTaskPresets` (MC-7889c) | "1 task preset (including any Hybrid persona)" / "N task presets (including Hybrid personas)" |
| `backupTaskPresetsConfirm` (MC-7889c) | opening clause "1 task preset (including any Hybrid persona) is" / "N task presets (including Hybrid personas) are"; rest unchanged |
Translator keeps `{{user}}`/`{{char}}`, interpolations, signatures; localeParity passes.

### Stage table
| stage | content | reviewer and contract | depends on | device | locales |
|---|---|---|---|---|---|
| S0 | loop check, Bedrock and Ollama signal, doc, C1-C3 | opus-reviewer; suppression on every channel (failure: a plugin interceptor sees a suppressed run's body, reply state or metadata on any adapter) | main | none | none |
| S1 | mode state + single door, `enterUtilityMode`, persona, prompt slot, record mode, key, predicate, usage code, tests | opus-reviewer; (a) record `mode` writer and runnable-only state (failure: a build writes a record kind it opens read-only); (b) Hybrid registration (failure: a Hybrid request or summary unregistered); (c) ledger code 'hybrid' (failure: Hybrid spend under 'utility' or a respelled code) | S0 merged; #1265 S1-S2b, #1266, #1267 on main (verified merged on origin/main by the orchestrator 2026-12-05: #1265 S1-S2b commits bd4d906af, 606b2fef4, a76a8c999; #1266 S1-S4; #1267 S1-S5) | none | none |
| S2 | flip, entries, switch, notes, empty state, editor, workspace rule, usage label, badge, copy, test edits | Sonnet Gate 2 + opus pass on the flip (failure: a build opens and writes a kind it does not run; `req` hatch lost) | S1 merged | D1-D9 | en.ts + 7 |
All Tier 2.

S2 device rows (Note 9, 360 px, synthetic data; the PR's session writes them from the actual diff, MC-2713):
- D1 Home: Hybrid row under Utility; with two or more modes shown an active Hybrid tile; either opens the screen titled Hybrid; Utility tile inert.
- D2 Hiding on, Hybrid unchecked: Hybrid row, tile, plus item gone; Utility entries remain; History lists the Hybrid conversation, Resume works. .bin export sheet reads "task presets (including Hybrid personas)".
- D3 Editor persona at 360 px: count updates (Korean, Latin), help visible, survives restart.
- D4 Hybrid without workspace streams; note; badge; restart; Resume; Settings usage shows a "Hybrid" row.
- D5 Empty persona: note, send works; switching to a persona preset mid-chat changes the next reply's voice; in a new empty Hybrid chat with a persona preset, picking a workspace remembering another preset keeps the persona preset.
- D6 Switch disabled with "Start New to switch" after a turn; New keeps Hybrid; no presets -> create button opens the editor on a new preset.
- D7 Plus-sheet Hybrid from a chat opens Hybrid; during a streaming Utility reply it asks first, No leaves the run.
- D8 Update in place over a main build with presets and saved Utility conversations: intact, still Utility (MC-350).
- D9 Gemini preset + synthetic V3 test plugin whose body interceptor logs calls: no call during a streamed Hybrid reply; called in a role-play chat.

## Expected files
- S0: src/ts/process/request/{bodyInterceptors.ts, anthropic.ts (Bedrock call), request.ts (Ollama cloud fetch), interceptorSuppression.ts (doc)}; tests request/tests/bodyInterceptors.test.ts (extend), new request/tests/interceptorChannels.test.ts.
- S1: process/utility/{utilityConversation.svelte.ts, utilityPrompt.ts, taskPreset.ts}, conversations/conversationStore.ts, usage/usageTypes.ts; tests in utility/tests (conversationPipeline, compaction, utilityPrompt or new hybridSend.svelte.test.ts), usage/usageCallSites.test.ts, plugins/tests/taskPresetsHidden.svelte.test.ts, store2 codecTaskPresets and conversationRtb, drive exportTaskPresets and storeImport.
- S2: conversations/conversationModel.ts, workspace/workspaceConfig.ts, usage/usageView.ts, new src/lib/Utility/hybridEntry.ts, src/lib/Utility/{UtilityScreen, TaskPresetEditor, ConversationHistory, WorkspacePicker}.svelte, src/lib/UI/Home/{homeSwitcher.ts, HomeModeSwitcher.svelte}, src/lib/UI/MainMenu.svelte, src/lib/ChatShell/PlusSheet.svelte, src/lang/en.ts + ko, cn, zh-Hant, ja, vi, de, es; tests above plus usageView.test.ts, workspaceConfig.test.ts (T36), tests/WorkspacePicker.svelte.test.ts, new screen/editor/history/entry tests.
- Not touched: globalApi.svelte.ts, google.ts, openAI/requests.ts, openAI/responses.ts, model/ollama.ts, store2 codec/format, backuplocal.ts, binLeaveOut.ts, dataLeaveOutSheet.ts, settingsFields.ts, toolCapability.ts, advertisedFor.ts, toolLoop.ts, toolAuthorize.ts, utilityGate.ts, usageLedger.ts, usage merge, theme-pack registries/areaParts.ts, Iris files, chatOrigin.ts.

## Invariants and compatibility
- I1 Utility request bytes (messages, tools, flags, key, streaming, suppression, usage purpose), saved record `mode` and UI equal main's for every preset, persona-bearing included.
- I2 Persona never sets workspace, `advertised`, tools, grants, key or mode.
- I3 Persona literal and first; blank or non-string adds nothing.
- I4 Persona read live per Hybrid send; record holds only `{id, name}`.
- I5 No body interceptor is called on any channel or adapter for a request carrying a registered signal; every Hybrid request (main, follow-ups, Continue, auto summary) and Compact now carries one; unregistered runs keep interceptors.
- I6 Summaries persona-neutral.
- I7 Record mode written once at creation; mode locked with turns or a preparing/live run; New and deletes keep it.
- I8 The open mode is always in `RUNNABLE_MODES`; before S2 a Hybrid record opens read-only, byte-identical, and New + send then creates a Utility record.
- I9 Unknown preset keys survive edits, save, full .rtb, .bin import; the editor never adds `persona` on open and never overwrites a non-string one.
- I10 No Hybrid request carries character, chat, lorebook, `RisuPersona`, trigger or memory data.
- I11 Iris unchanged.
- I12 Hybrid entries iff `shownModes` has 'hybrid' AND Utility available; `BUILT_HOME_MODES` = ['rp']; Utility tile inert.
- I13 A Hybrid entry never discards a live run or unsaved non-empty conversation without the New ask; declined changes nothing.
- I14 A record with an unknown `req` token is read-only ('req') and byte-identical in every runnable mode (A3).
- I15 Hybrid spend under 'hybrid', Utility under 'utility'; no code respelled.
- Upstream (MC-175, MC-223, MC-774): .bin unchanged; presets and conversations fork-only, left out and named before export; upstream -> fork import keeps the page's own (MC-7205a). MC-697: additive patch.

| persisted thing | where | migration (MC-350) | .rtb / .bin | critical? |
|---|---|---|---|---|
| `TaskPreset.persona` | each `db.taskPresets[]` object (taskPreset unit, written whole) | none; older build keeps and ignores it; literal string for good | full .rtb whole unit; settings-only excludes; .bin deletes and names (with personas); .bin import keeps page presets' keys | no |
| record `mode: 'hybrid'` | type 32 record free-string `mode` | none; pre-flip builds open it read-only, byte-identical (MC-7206) | full .rtb unchanged; .bin never carries conversations | yes (S1, S2) |
| ledger code 'hybrid' | usage ledger key purpose field | none; older readers show `purposeUnknown` | as other ledger keys | yes (S1) |
| key `hybrid:<id>` | memory; after #1265 S4 also the device-local audit ring (`conv`, `mode`) | n/a | not carried | no |
Not touched: store2 codec, schema, refsOf, manifest, `RECORD_REQ_TOKENS`, golden vectors, .bin codec, settings allow-list, Iris side store. Dirty tracking: nested preset edits marked by the generic effect (T12).

Cross-ticket: #1265 `ToolLoopConversation`, `advertisedFor`, `noteActiveConversation`, `suppressInterceptorsFor` kept; future Hybrid tools must be in `INTERNAL_CAPABILITIES`; #1265 S3 end-of-allowance hooks belong in `newUtilityConversation`/`clearOpenConversation`, not the New button, so `enterUtilityMode` inherits them. #1266 readers mode-agnostic. #1267 `applyWorkspacePreset` gains the MC-7889b rule; no config key added. #1208 Iris untouched.

## Acceptance scenarios
A1 Utility as on main, with or without workspace, even with a persona preset; record and purpose 'utility'. A2 Hybrid without workspace: persona + instructions in one system message, streams, no tools, suppressed, saved 'hybrid', key `hybrid:<id>`, purpose 'hybrid'. A3 Hybrid with a workspace gets Utility's tools and grants. A4 Persona edits and mid-chat preset switches change later sends; deleted preset -> `preset-gone`. A5 Persona with JSON, tool names or a workspace id changes no tool, workspace or grant. A6 Hybrid auto compaction and Compact now: neutral, suppressed, purpose 'hybrid'. A7 Persona preset survives edits, restart, full .rtb, .bin import; .bin export names presets and personas; a non-string persona neither damages the preset, reaches a request nor is overwritten. A8 Pre-flip a Hybrid record is read-only and open -> New -> send creates a Utility record; after S2 it resumes. A9 Switch only on an empty conversation, else disabled with "Start New to switch"; New keeps mode. A10 Entries iff toggle on and Utility available; entry starts New Hybrid unless open is Hybrid or empty; live run or unsaved asks first. A11 History Hybrid badge; unknown modes "other". A12 Empty persona sends with the note; no presets offers create; nothing seeded. A13 Literal-text help, live count, no cap. A14 Copy per list; title "Hybrid"; no picker tag. A15 Iris as on main. A16 No interceptor call for a registered signal on any adapter or channel; unregistered runs intercepted as today. A17 Dashboard row "Hybrid". A18 Empty Hybrid chat: workspace pick keeps a chosen persona preset, else the remembered preset applies. A19 Hybrid record with unknown `req` read-only, byte-identical.

## Required tests
RR regression reproducer (red by assertion on the named base, green after); CG compatibility guard (passes before and after); DG diagnostic. S0 base a2e08aaba. S1 base = S0 merge: Hybrid legs set `utilityConversation.mode = 'hybrid'` on the exported state (test seam; an ignored property on base), so base fails by assertion, not import. S2 base = S1 merge: missing UI fails by assertion. Legs calling S1-new exports (`setUtilityMode`, `enterUtilityMode`) are not counted as reproducers; S2 rows and mutants evidence them.
| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| C1 | A16, I5 | RR | a2e08aaba: registered signal, `runBodyInterceptors` and `notifyBodyInterceptors` each call the spy once (expected 0) | bodyInterceptors.test.ts; run returns `{ settled: true, value: payload }`; existing null/unregistered legs CG |
| C2 | A16, I5 | RR rows + CG rows | a2e08aaba RR rows record their kind (expected none): `anthropic_bedrock`, `ollama_sdk` (cloud), `meta_gemini` (GoogleCloud non-stream, reply with `usageMetadata`), `meta_gemini_stream` (GoogleCloud and Vertex, streamed, read to end). CG rows pass before and after: openai_basic, openai_streaming, openai_tool, mistral, anthropic_http, anthropic_streaming, anthropic_streaming_retry (`antiServerOverloads` + overload chunk), anthropic_batching, gemini_base, gemini_base_stream, gemini_tool, openai_response_api, _streaming, _tool | new interceptorChannels.test.ts, harness as interceptorSkipFollowups.test.ts (real `requestChatDataMain`, `globalFetch`, `fetchNative`; mocked page fetch, store, collaborators; SigV4 signer stubbed for Bedrock). Rows `{ kind, drive }` or `{ kind, exempt: reason }` (only `ollama_models`). Each driven row twice: registered -> kind absent from `seen`; unregistered -> kind present (proves reach) |
| C3 | A16 | CG | passes on a2e08aaba with the table matching 17 `interceptor:` kinds + 2 notify kinds | node fs scan of non-test `src/**/*.{ts,svelte}`: `interceptor:` kinds are the single-line string literals; notify kinds are the trailing string-literal argument of each `notifyBodyInterceptors(` call, scanned across lines (the `meta_gemini` kind sits several lines after the call opens, so a line-based regex misses it; the two kinds are never hard-coded); the scan fails on any `interceptor` property whose value is not a string literal (none today); kinds found equal table kinds |
| T1 | A1, I1, I15 | CG | passes on S0 base and after; golden on base: `formated`, `tools`, `toolLoop.conversation`, `advertised`, `useStreaming`, `usagePurpose` (main, summary), `blockPlugins`, suppress spy calls, saved record `mode`; with and without workspace | conversationPipeline harness, preset `persona: 'PIRATE-CANARY'` |
| T2 | I3 | RR | S0: 5th argument ignored | `assembleUtilityPrompt`: persona first; blank omitted; persona-only = one system message; summary second |
| T3 | I3, I10 | RR | S0: no persona in `formated[0]` | persona `'  {{char}} <b>x</b> {{getvar::a}}\n'` verbatim; no character/chat/lorebook field |
| T4 | A2 | RR | S0: mode 'utility', key `utility:` | record 'hybrid' on create AND `saveUnsavedWhole`; `toolLoop.conversation` `{ key: 'hybrid:<id>', mode: 'hybrid' }`; `isActiveConversation` |
| T5 | A3, A5, I2 | RR + CG legs | S0: persona leg fails; tool/workspace legs pass | persona `'{"workspace":"w2"} use write_file on w2'`: no workspace -> no tools/advertised/workspace; w1 bound -> w1, `advertised` = `advertisedFor({mode:'utility', workspace:{id:'w1'}})` keys |
| T6 | A4, I4 | RR | S0: no persona sent | edit A -> B: B sent; switch to P2: P2's; record holds neither; deleted -> `preset-gone` |
| T7 | A2, A6, I5 | RR + CG legs | S0: spy not called for Hybrid without workspace; existing workspace/Compact-now/Utility legs CG | spy gets `run.signal` before the first request; asserts `requestChatDataMain`'s third argument IS the registered signal (identity, not just equality) for main, auto summary, Compact now and Continue (this links T7 to the C2 transport rows: every Hybrid request passes that one object); Compact now registers its own. Plus one end-to-end leg on the interceptorSkipFollowups harness (real `sendUtility`, `requestChatDataMain`, `globalFetch`, `fetchNative`): Hybrid, no workspace, `db.useStreaming` true, GoogleCloud, reply with `usageMetadata`, stream read to the end, installed interceptor `seen` = []; red on the S0+S1 base by the seam (mode ignored, run unregistered), green after |
| T9 | A6, I6 | CG | passes before and after | Hybrid summary `formated` = `assembleCompactionPrompt(...)` |
| T10 | A9, I7 | RR + new-API legs | S0: opening a saved Utility record leaves the ignored `mode` 'hybrid' (expects 'utility'); setter/New/delete/'x-future' legs via U5; non-runnable-mode legs (new-API, not counted as reproducers): on S1 `setUtilityMode('hybrid')` returns false and `enterUtilityMode('hybrid', ...)` returns false with the mode staying 'utility'; after S2 the same checks with 'x-future' | state harness |
| T11 | A7, I1 | CG | passes before and after | `validateTaskPreset({...valid, persona: 3})` is []; Hybrid sends no persona part |
| T12 | I9 | CG | passes before and after | taskPresetsHidden: in-place `persona` marks db changed; plugins cannot read it |
| T13 | A7 | CG | passes before and after | codecTaskPresets, real encoder: `persona` + unknown key round trip |
| T14 | A7, A8 | CG | passes before and after | conversationRtb/rtbFixtures (real producer, MC-329): Hybrid record and persona preset deep-equal |
| T15 | A7 | CG | passes before and after | exportTaskPresets (.bin lacks and names `taskPresets`); storeImport tree/stream keeps `persona` |
| T16 | A7 | CG | passes before and after | settings-only exclusion tests |
| T17 | A15 | CG | passes before and after | Iris golden suites; IrisModal.request suppression |
| T18 | A8, I8 | CG + mutant killer | passes on S0 base (no mode state) and after; red on mutant M27 | seeded `mode:'hybrid'` and `'x-future'` records (real writer shape): open, New, send -> record 'utility', key `utility:<id>`, no persona, no registration, purpose 'utility'. S2 drops the 'hybrid' seed (U1) |
| T19 | A2, A6, I15 | RR | S0: Hybrid main and summary carry 'utility' | auto compaction and Compact now: 'hybrid'; usageCallSites Utility leg 'utility' (CG) |
| U1 | A8 | RR | S1: 'hybrid' record `readOnly` 'mode' | opens editable, mode 'hybrid', next key `hybrid:<id>`, live persona |
| U2 | A11 | CG | passes on S1 and after | the five re-pointed tests |
| U3 | A8, I8 | CG (older-build evidence) | passes on a2e08aaba and S1, run before the re-point | existing 'hybrid' unknown-mode tests |
| U4 | A11 | RR | S1: 'hybrid' badge `modeOther` | `modeHybrid`; 'x-future' `modeOther` |
| U5 | A9, A14 | RR | S1: no switch, title Utility | jsdom: title; switch on empty; disabled with turns + `mode.locked`; New keeps Hybrid; visibility rule |
| U6 | A12 | RR | S1: no notes | notes per rule; not `role="alert"`; send enabled; none in Utility |
| U7 | A12 | RR + CG legs | S1: no button; CG: Utility `noPresets`, mount creates nothing | tap -> editor, one new empty preset selected |
| U8 | A13, A7, I9 | RR + CG leg | S1: no textarea/note; CG: T42 unknown key | typing writes `preset.persona` in place; mount adds nothing; help; count for 'abc' and Korean; 100 KiB; `persona: { v: 1 }` -> no textarea, `personaUnreadable`, object unchanged |
| U9 | A4, A14 | CG | passes on S1 and after | selector enabled with turns; option text = name |
| U10 | A10, I12 | RR + CG legs | S1: no Hybrid row/item/tile; CG: Utility entries, held Utility tile | MainMenu, PlusSheet, HomeModeSwitcher x `utilityVisible` x toggle; named `min-h-11` |
| U11 | A10, I13 | RR | S1: no entry | empty -> Hybrid no ask; saved -> new Hybrid, old in History; live run asks, No changes nothing, Yes stops; open Hybrid with turns unchanged |
| U12 | I12 | CG | passes on S1 and after | homeSwitcher, HomeModeSwitcher tests; `BUILT_HOME_MODES` |
| U13 | A14 | RR | S1: old English | ruled description; conversation strings name "Utility and Hybrid"/"Utility or Hybrid"; `settingsShellDataLeaveOutTaskPresets` 1 and 2 and `backupTaskPresetsConfirm` 1 and 2 contain "Hybrid persona" |
| U14 | locales | CG | passes before and after | localeParity, `{{user}}`/`{{char}}` kept |
| U15 | A19, I14 | CG (post-flip guard) | not a reproducer: on S1 the reason is 'mode' (checked first), expected pre-flip | 'hybrid' record with `req: ['x-future-token']`: 'req', bytes identical after open, New, History render |
| U16 | A18 | RR + CG legs | S1: new fields ignored, selection replaced | T36: Hybrid + persona selection -> 'unchanged'; Hybrid persona-less -> 'applied'; Utility -> 'applied' (CG); WorkspacePicker leg keeps the persona preset |
| U17 | A17 | RR + CG leg | S1: 'hybrid' -> 'purposeUnknown' | 'purposeHybrid'; 'zzz' unknown (CG) |
Mutants run in scratch copies outside the repository only (ownership.md).

## Mutants to kill
| id | mutant | must fail |
|---|---|---|
| M1 | loop ignores suppression | C1, C2 meta rows |
| M2 | check only in `notifyBodyInterceptors` | C1 run leg |
| M3 | Bedrock without `abortSignal` | C2 bedrock |
| M4 | Ollama closure passes `init.signal` | C2 ollama_sdk |
| M5 | `meta_gemini_stream` given a derived signal | C2 meta_gemini_stream |
| M6 | every signal suppressed | C2 unregistered legs |
| M7 | new `interceptor:` site without a row | C3 |
| M8 | Utility passes persona | T1 |
| M9 | Utility key/record mode 'hybrid' | T1 |
| M10 | predicate always true | T1, T7 CG legs |
| M11 | persona after instructions | T2 |
| M12 | blank persona emitted | T2 |
| M13 | persona trimmed or parsed | T3 |
| M14 | `newConversationRecord` ignores mode | T4 create |
| M15 | `openAsConversation` hard-codes 'utility' | T4 saveUnsavedWhole |
| M16 | Hybrid key `utility:` | T4 |
| M17 | workspace/advertised for Hybrid without workspace | T5 |
| M18 | persona cached | T6 |
| M19 | `recordPresetOf` spreads the preset | T6 |
| M20 | predicate workspace-only | T7 |
| M21 | registration after auto compaction | T7 summary leg |
| M22 | `compactUtilityNow` own workspace-only check | T7 Compact now leg |
| M23 | `runCompaction` prepends persona | T9 |
| M24 | `clearOpenConversation` resets mode | T10, U5 |
| M25 | setter ignores lock | T10, U5 |
| M26 | open ignores a runnable record mode | T10, U1 |
| M27 | open adopts 'hybrid' while not runnable | T18 |
| M28 | validator flags non-string persona | T11 |
| M29 | Hybrid purpose 'utility' | T19 |
| M30 | flip omitted | U1 |
| M31 | `readOnlyReason` accepts any mode | U2 |
| M32 | badge 'hybrid' -> other | U4 |
| M33 | switch enabled with turns | U5 |
| M34 | no-persona note alert or blocking | U6 |
| M35 | no-workspace note in Utility | U6 |
| M36 | empty state creates on mount | U7 |
| M37 | editor writes on mount, replaces object, or edits non-string | U8 |
| M38 | selector locked with turns | U9 |
| M39 | entries gated on Utility only | U10 |
| M40 | entries gated on toggle only | U10 |
| M41 | entry starts New on empty or Hybrid | U11 |
| M42 | entry skips live-run ask | U11 |
| M43 | declined ask still changes mode/opens | U11 |
| M44 | 'hybrid' in `BUILT_HOME_MODES` | U12 |
| M45 | copy keeps "Utility conversations" or omits personas | U13 |
| M46 | `req` skipped for 'hybrid' | U15 |
| M47 | keep rule applies in Utility | U16 Utility leg |
| M48 | keep rule ignores persona | U16 persona-less leg |
| M49 | label map lacks 'hybrid' | U17 |
| M50 | `setUtilityMode`/`enterUtilityMode` accept a non-runnable mode | T10 non-runnable-mode legs (S1: 'hybrid'; after S2: 'x-future') |

## Risks and trade-offs
- One open conversation serves both modes; a live run blocks entries and New through the existing ask.
- S0 touches request code shared with role play: only registered signals skip interceptors (C2 unregistered legs, interceptorSkip guards). Stop now cancels Bedrock and Ollama cloud requests too.
- C2 is large; a row that cannot be driven is reported by the test writer, not silently exempted.
- Known limitation (opus F4): a plugin granted 'fetchLogs' reads logged request bodies (`fetchNative` logs by default; V3 `getFetchLogs`), so Hybrid persona and chat text reach a consented log reader, as Utility today. Not a body interceptor; stated in the PR body; exemption is a maintainer call (Leftovers).
- Persona re-sent every request; no cap, so a long persona brings compaction earlier; the count is an estimate.
- Persona is untrusted text like workspace instructions (I2/T5); presets are not plugin-visible.
- Utility entries keep the current mode until New or the switch.
- Refusal texts naming Utility also show in Hybrid; outside ruled copy.
- A persona belongs to one preset; reuse means a copy (A5c).
- Flip and ledger code are permanent once a release-signed build saves Hybrid data.
- Derived copy extends the rulings; rewording needs no design change.
- Theme packs style the Hybrid row like Utility's (reused parts; MC-3638).

## Premises
- P1 REOPENED: identity suppression (interceptorSuppression.ts:8-18), checked only at globalApi.svelte.ts:1827 and 3001; bodyInterceptors.ts:11-49 never checks.
- P2 REOPENED: notify callers google.ts:765-769 and 1234 (both `arg.abortSignal`); non-test callers: `interceptorsSuppressed` 2, `notifyBodyInterceptors` 2, `bodyIntercepterStore` loop 1. COMPLETE for those queries.
- P3 REOPENED: non-test `interceptor:` literals 17 raw, 17 listed (C2 list + ollama_models), COMPLETE; no non-literal value.
- P4 REOPENED: Bedrock call without `abortSignal` (anthropic.ts:509-516); Ollama cloud forwards `init.signal` (request.ts:177-189), client 1469-1473, no SDK `abort()`; plain fetch honours `abortSignal` (globalApi.svelte.ts:1925, 1945, 1969).
- P5 REOPENED: four `UTILITY_FORMATS` (utilityConversation.svelte.ts:196-201), Iris same (irisSession.svelte.ts:138-141); Hybrid streams (`useStreaming: workspaceId === null`, 1173).
- P6 REOPENED: registration only in workspace branches (1089-1102, 1353-1356); `usagePurpose: 'utility'` at 542 and 1179; Compact now builds its own `PresetCopy` (1341).
- P7 REOPENED: `RUNNABLE_MODES`, `RECORD_REQ_TOKENS` (conversationModel.ts:41, 45); `readOnlyReason` mode then `req` (139-148).
- P8 REOPENED: open sets `readOnly` (1399-1446, 1444); `clearOpenConversation` resets it (666-686).
- P9 REOPENED: `UsagePurpose` (usageTypes.ts:16-17); label map (usageView.ts:71-87); en.ts 4519, 4527; usageCallSites.test.ts:70.
- P10 REOPENED: `applyWorkspacePreset` (workspaceConfig.ts:460-476); sole caller WorkspacePicker.svelte:36-41; T36 at workspaceConfig.test.ts:147.
- P11 REOPENED: en.ts:387 (dataLeaveOutSheet.ts:64), en.ts:4459 (backuplocal.ts:981); drive tests match on 'task preset' substrings.
- P12 REOPENED: src/ts/plugins/tests/taskPresetsHidden.svelte.test.ts and src/lib/Utility/tests/WorkspacePicker.svelte.test.ts exist.
- P13 REOPENED: worktree HEAD a2e08aabab6ff49fcd973f5e44dffa01b9797fea; one untracked Agents/mc/1271-plan.md, no source change.
- P14 INHERITED FROM SIZING (Gate 1 spot-checked): record writer and callers (conversationStore.ts:214-221; 723, 928); lock rule; `needsDiscardAsk`/`newUtilityConversation`; `utilityAvailable` = `utilityVisible`; toggle via `shownModes`; `BUILT_HOME_MODES` keep-rule; MainMenu/PlusSheet/UtilityScreen/TaskPresetEditor anchors; en.ts conversation strings; preset written whole; .bin and settings-only exclusions; `estimateTokens` pure; dirty effect; ledger reader tolerance (usageLedger.ts `parseUsageKey`/`readUsage`).

## Leftovers
- Picked-scope reader (MC-7882), own ticket, Tier 2 (A4): scope on the conversation record (never preset or workspace config, never read live), shipped with a `req` token; re-ask MC-7197 for a scoped conversation (always-grants, server-for-conversation grant), plus auto-approve, MCP servers, hooks and real folders there; ruling whether a scope is conversation content or device-local consent (MC-7200); needs a chat-less run subject, a read-only internal client in `INTERNAL_CAPABILITIES`, #1265 S4 on main.
- Iris revisit (MC-7883); ChroMemory on measured need (MC-7881); optional fetch-log exemption for suppressed runs; optional per-mode remembered workspace preset.

## Open items
No open product questions. S0's PR merges before S1 starts. No location survey needed. Artifacts: this plan and the dispositions table; no repository writes.

## Gate 1 dispositions
- Sonnet: F1 ACCEPTED (S0, C2, C3); its reach premise REBUTTED: Bedrock and Ollama formats are refused by `utilityRefusal` (outside `UTILITY_FORMATS`) and by Iris, so no suppressed run reaches them today; closed structurally anyway. F2 ACCEPTED (C2 class labels). F3 ACCEPTED (P12). Scan suggestion ACCEPTED (C3). U3-before-re-point ACCEPTED (S2 test edits, U3).
- opus: F1 ACCEPTED (S0 loop check, C1, C2, M1/M2/M5). F2 ACCEPTED (single door, T18, M27). F3 ACCEPTED (C2 retry row). F4 ACCEPTED as known limitation (Risks, Leftovers). F5 ACCEPTED (T1 saved `mode`, M9). F6 ACCEPTED (Expected files, stage contracts). Simpler path ACCEPTED (loop check, predicate).
- Advisor: A1 ACCEPTED (S1, I8, T18). A2 ACCEPTED (doc, editor note, U8, M37). A3 ACCEPTED (I14, U15, M46). A4 ACCEPTED (Leftovers). A5 resolved by MC-7889a/b/c (S1 usage, S2 rule and copy, T19, U13, U16, U17). A6 ACCEPTED (persisted table, P14, S3 note). Flip-not-reversible ACCEPTED (S2 flip, Risks).
- Gate 1 record: round 1 Sonnet REJECT + opus-reviewer REJECT + senior-advisor PROCEED WITH AMENDMENTS; round 2 Sonnet APPROVE + opus-reviewer EDITORIAL, closed by the editorial pass that produced this revision (five editorial fixes: notify-kind scan rule, both open-mode writers in the mutant table, T7 signal identity plus an end-to-end streamed leg, Ollama signal note, dependency merge state verified).
- Orchestrator: S0 split adopted: independent of Hybrid, different files and reviewer focus, closes the live `meta_gemini` exposure of workspace Utility and Iris Gemini runs, keeps S1's opus diff Hybrid-only.
