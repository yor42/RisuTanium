STATUS: COMPLETE for the named areas (read-only survey, main checkout at 994ff9933 plus pre-existing dirty files; no commands beyond grep/read/git log -S)

# Plugin provider/model refusal survey (pps3)

## Summary
- A plugin model is `pluginmodel:::<name>` with `format: LLMFormat.Plugin` (v3.svelte.ts:1206-1217). Every refusal below is keyed on that prefix or on the format. No check reads a "customModels" or "custom provider" flag. `xcustom:::` (user custom models) is a different thing and is NOT refused by any plugin guard.
- 9 refusal sites in product code (R1-R9 below), plus 3 non-refusal downgrades (D1-D3). Of those, only the tool-bearing paths have a real technical impossibility. The plain-text-only paths are policy.
- Real technical impossibility (CONFIRMED): `requestPlugin` (request.ts:1193-1291) hands the plugin only `prompt_chat`, `mode`, `bias`, `max_tokens` and the sampling parameters (request.ts:1213-1221). It never passes `targ.tools`/`toolLoop`, and the response type is content only (success/content/stream), so a plugin provider cannot take part in a tool-call loop. risuai.d.ts has no `tools`/`tool_calls` field for providers (grep: 0 matches).
- Policy (not technical): the single stated reason recorded for Utility is "plugin model providers cannot receive the preset temperature" (MC-937 Q15, Maintainer-Context.md:19840). That is a parameter gap; the Constraints Audit (Agents/Audits/RisuTanium-Constraints-Audit.md:1123-1125, CAND-09) says "the provider refusal reason is a parameter gap, not security". It also does not hold: requestPlugin does pass temperature (applyParameters list at request.ts:1219 includes `temperature`, `top_p`, ...), though `temperatureOverride` handling for the plugin path was not traced here (UNCERTAIN, see end).

## Refusal sites

R1. Utility/Hybrid preset model refusal (POLICY on the model check, plus format list)
- utilityConversation.svelte.ts:538-540 (`utilityRefusal`): `preset.model.startsWith('pluginmodel:::') || info.format === LLMFormat.Plugin` returns `language.utility.refusalPluginModel`. Lines 541-544 then refuse any format not in `UTILITY_FORMATS` (514-519: OpenAICompatible, Anthropic, GoogleCloud, VertexAIGemini) with `refusalFormat`.
- Callers: preset resolution at utilityConversation.svelte.ts:1204-1206 (`refuse('model-refused', ...)`) and the send at 1885-1888 (turn marked failed with the text).
- User sees: en "Utility does not support plugin models." (en.ts:6471); fixed in 8 locales. Preset can still be saved with the plugin model; refusal comes at resolve/send.
- Introduced: 8c8211de2 (2026-11-01, CHORE-616 S2). Decision MC-937 Q15 (amends MC-934 Q3 second half, "plugin providers stay selectable"). Wording follow-up MC-998.
- Pinned by test: yes. utility/tests/utilityConversation.test.ts:270-274 (`pluginmodel:::a` returns text containing 'plugin'); lib/Utility/UtilityScreen.svelte.test.ts:298 (seed with plugin model).
- Nature: tool-less Utility runs could in principle use a plugin (text only); Utility with the pure tools or workspace tools cannot. The model-level refusal is blanket, so it is POLICY for tool-less use and TECHNICAL for tool use.

R2. Request-level `blockPlugins` (POLICY in all callers except tool loops)
- request.ts:748-753: `arg.blockPlugins && targ.modelInfo.id.startsWith('pluginmodel:::')` returns `{type:'fail', result:'Plugin calls are blocked by the caller.'}`. Only the main-model/aux slot lookup feeds it (738-746), so it also blocks a plugin model reached via the otherAx/separate-model slot.
- Setters of `blockPlugins: true` (grep over src, non-test): 
  - utilityConversation.svelte.ts:958 (main Utility/Hybrid send) and :2291 (summary/compaction request, 2280-2292)
  - utility/subRun.ts:76 (delegate_task sub-run)
  - iris/irisSession.svelte.ts:336 (Iris, slot `otherAx`)
  - utility/schedules/scheduledRequestRest.ts:38 (scheduled runs)
  - plugins/apiV3/v3.svelte.ts:2153 (`runLLMModel`: `blockPlugins: !options.allowPlugins`; this one is opt-in, see R9)
- User sees: English-only literal 'Plugin calls are blocked by the caller.' (not localised) as a failed request in whichever surface; in Utility the earlier R1 text usually shows first.
- Introduced: 726834767 (2026-03-30, upstream `runLLMModel`, loop-guard rationale "accidental IPC loops between provider plugins", risuai.d.ts:2656-2657). Utility reuse: 8c8211de2 (2026-11-01).
- Pinned by tests: yes, as an argument assertion, not as the message: hybridSend.svelte.test.ts:183,214; utilityConversation.test.ts:207; compaction.svelte.test.ts:242; subRun.svelte.test.ts:668; irisSession.svelte.test.ts:151; scheduledRequestRest.test.ts:71; scheduledRunRequest.test.ts:77; schedulePrepare.test.ts:121. No test pins the 'blocked by the caller' text or the request.ts branch itself (grep: 0).

R3. Iris model gate (TECHNICAL for tools; the message calls it policy-like)
- irisSession.svelte.ts:138-146 (`irisModelUnsupported`): true unless the format of `irisModelId()` (otherAx slot, else subModel; 133-135) is Anthropic, OpenAICompatible, VertexAIGemini or GoogleCloud. `sendIris` returns silently at line 370 when it is true. UI: IrisModal.svelte:45,196,471-473,550 and IrisSheet.svelte:33-36,148-149 disable input and show the notice.
- User sees: en "This model can't reply here. Switch to a supported model such as GPT, Claude or Gemini without using a plugin." (en.ts:6138). Note: the notice also appears for any non-listed format (Cohere, Ooba, Mistral-format, NovelAI, Bedrock, etc.), not only plugins.
- Introduced: the concept is UPSTREAM (5c4737289, kwaroran, 2026-03-31, "which are not plugins"); the fork's helper arrived with 8077329b3 (2026-12-02, #1217).
- Pinned: yes, as UI text only (IrisSheet.svelte.test.ts:217,460,529; IrisModal.parts.svelte.test.ts:206; IrisModal.i18n.svelte.test.ts:242-253). No test builds a plugin-format model and asserts the gate (grep in iris/tests: 0 matches).
- Nature: Iris is a tool loop (`tools`, `toolLoop` passed at 329-330), so a plugin provider cannot serve it: TECHNICAL. Also R2 (blockPlugins at 336) would fail it anyway.

R4. Pure built-in tools gate (TECHNICAL)
- utility/pureToolsGate.ts:20-25 (`pureToolsAllowed`): false unless the switch is on, model is not `reverse_proxy`, not `xcustom:::`, `isResolvedModelId`, and format in `PURE_TOOL_FORMATS` (7-12: same four). Used at utilityConversation.svelte.ts:1980,1983.
- User sees: nothing; the run goes ahead without the pure tools/checklist (silent downgrade). For plugin models R1 refuses before this anyway.
- Introduced: 850580c8b (2026-12-18, PT-1 #2204).
- Pinned: yes, pureToolsGate.test.ts:29 (`pluginmodel:::p` in a refused table).
- Nature: tools need a tool-call API the plugin path lacks: TECHNICAL. Side effect worth noting: the same gate also excludes every `xcustom:::` model (policy: "may be a local server that rejects tools"), not only plugins.

R5. Scheduled runs: preparer refusals (MIXED)
- utility/schedules/schedulePrepare.ts:161-163 `refuse('needs-plugin')` for `format === LLMFormat.Plugin`; :315-317 `refuse('needs-plugin')` for `copy.model.startsWith('pluginmodel:::')`. Same function also refuses VertexAIGemini (155), AWSBedrockClaude (158) and non-listed formats (164) and Claude batching (168).
- Separate meaning of the same code at :420-423: `refuse('needs-plugin')` when ANY plugin body interceptor is registered and the run would not suppress it. That one is about plugin hooks, not providers.
- User sees: `needs-plugin` maps to the 'connection' class in runCopy.ts:162, i.e. the generic connection-type refusal copy, not a plugin-specific sentence (UNCERTAIN on exact wording; copy table not traced).
- Introduced: 675124cee (2026-12-20, #2344, B-2b2 A2-S2). Related: f2ed097e3 (#2393).
- Pinned: yes, schedulePrepareRefusals.test.ts:147 (`format: LLMFormat.Plugin` refused).
- Nature: the scheduled preparer works on the captured request body for REST replay (no plugin code available outside the page): TECHNICAL for an unattended/native runner; the page-side runner is covered by R2 (POLICY).

R6. Approval judge route (TECHNICAL, dormant)
- process/mcp/approvalJudgeRoute.ts:272 `openAICompatibleRoute` returns null for `pluginmodel:::` (doc comment line 15 lists it). Also returns null for non-OpenAI formats, Ooba, `risu::`, etc.
- User sees: no judge route; the module is dormant (approvalSlot.ts:6, "INERT"). Introduced cce3c36ce (2026-12-08, #1282 S1).
- Pinned: approvalJudgeRoute.test.ts:232.
- Nature: the judge posts directly to an OpenAI-compatible wire URL and key, which a plugin has none of: TECHNICAL.

R7. Plugin-facing `sendChat` (SECURITY/POLICY, plugin API, not a user model choice)
- plugins/apiV3/v3.svelte.ts:2191-2194: throws "Sending chat with plugin-based model is currently blocked" when `DBState.db.aiModel` resolves to a plugin model; comment says "can be used for loopholes for ipc".
- User/plugin sees: the plugin author gets a thrown Error. Origin 726834767 (2026-03-30, upstream). Fork reworked in 105915cbe (#596 S5a).
- Pinned: pluginSendChatPinned.svelte.test.ts:290-295.
- Nature: POLICY (upstream's loop guard). It is the only guard here that concerns the plugin API surface rather than a user-chosen model. It blocks the user's plugin model from the plugin sendChat API.

R8. Plugin `runLLMModel` default (POLICY, already opt-in)
- v3.svelte.ts:2133-2155: `blockPlugins: !options.allowPlugins`. A plugin passes `allowPlugins: true` to reach the plugin model (risuai.d.ts:2656). Not a refusal of a user's choice per se; listed for completeness. Upstream origin.

R9. Plugin-model pick lists
- Not refused. `getModelList` (modellist.ts:977-1015) appends a 'Plugins' group; `isResolvedModelId` (947-961) treats a registered plugin model as resolved. No picker filters plugin models. UtilityScreen/Manager UI under src/lib/Utility and src/lib/Manager has no plugin filter (grep 0).

## Downgrades (not refusals)
- D1. Tools silently not sent: request.ts:825-826 routes Plugin format to `requestPlugin`, which ignores `tools`. In the main chat a plugin model therefore never sees MCP tools and nothing tells the user (TECHNICAL).
- D2. Native-reply (away) character count: `formatOwnsReply(format, streaming)` at request.ts:798-802 drops `nativeReplyGrant` for formats that do not own the reply; plugin providers are in that set per MC-1450/MC-1348-line decisions (Maintainer-Context.md ~26531, ~26575: plugin providers stay page-owned, pause while hidden). Not traced to the function body (UNCERTAIN on exact set); TECHNICAL (the page owns the stream).
- D3. Unresolved plugin id placeholder: modellist.ts:901-922 returns a Plugin-format stub so the send fails locally "plugin provider not found" (MC-1930, 2026-11-15) instead of falling to OpenAI with the user's key. This guard protects the user's key; a plugin that IS registered resolves normally (903-905). Pinned: pluginModelUnresolved.svelte.test.ts, modellistAdded tests. Keep: it refuses only an unregistered plugin, not a user-added one.

## Areas checked with no plugin guard found (0 matches)
- Hybrid memory recall/reader model selection: process/utility/memory/memoryRecall.ts, memorySources.ts, assistants/memory*.ts contain no plugin or format check (grep "plugin" over process/utility non-test files lists only the sites above). Memory summarising/Quick Chat memory run through `utilityConversation` and hit R1/R2 only when the preset model is a plugin model (Hybrid sends go through `requestWithPreset`, blockPlugins at 958/2291). The main-chat memory and lore recall paths do not set blockPlugins.
- TTS bridge: android/ttsBridge.ts, process/utility/speech/**, process/tts*.ts: 0 plugin references. TTS is not an LLM provider path.
- Assistant/file tools and MCP: process/mcp/* has no provider refusal except R6; plugin MCP servers (`plugin:` ids, pluginmcp.ts) are supported, not refused.
- Connections/customModels (connections/*, customModelsUnder.ts): no plugin checks; `xcustom:::` are handled as their own kind.
- `sendPrerequisites.ts` explicitly lets plugin and custom providers pass (comment at lines 41-46).

## Related, not a provider refusal
- Plugin body interceptors are suppressed for Hybrid/assistant-bound/workspace Utility runs and Iris (`suppressesInterceptors`, utilityConversation.svelte.ts:936, 1937, 2571; MC-3378, MC-7886, MC-6895). Same word "plugin" but it hides plugin hooks, not a plugin model. If the ruling is meant to cover it, say so; I treated it as out of scope. Audit CAND-09 (Constraints Audit 1122-1128) groups both.

## Consequences for the ruling
1. Policy-only candidates (removing them cannot break anything technical): R1's model check for tool-less runs, R2 `blockPlugins` for Utility/Hybrid/summary (958, 2291) and scheduled page runs, and R5 :315-317.
2. Technically impossible today (plugin path lacks tools): R3 Iris, R4 pure tools, sub-run `delegate_task` (subRun.ts:64-80 passes tools), Utility/Hybrid workspace tool turns. Allowing plugin models there needs either a plugin API for tools or a tool-free fallback (design decision, not mine). Regardless, the format allowlists (`UTILITY_FORMATS`, `PURE_TOOL_FORMATS`, Iris list) must change shape: an allowlist of format ids excludes Plugin format by construction, so a "never refuse a plugin" rule has to be an explicit branch, not a list entry.
3. Decision text to amend: MC-937 Q15 (and MC-934 Q3), MC-998 wording; CAND-09 in the audit; en.ts `utility.refusalPluginModel` (+7 locales) and `iris.unsupportedModel` (+7 locales).
4. Unlocalised string: 'Plugin calls are blocked by the caller.' (request.ts:751).

## UNCERTAIN / observations still needed
- Whether `temperatureOverride` (preset temperature) reaches a plugin: `applyParameters(..., ['temperature', ...], {}, arg.mode, {modelId})` at request.ts:1219-1221 passes db temperature; the override path was not traced. Observation to settle: run a registered stub plugin provider through `requestWithPreset` with `temperatureOverride: 0.4` and print the args the provider received.
- Exact runCopy wording for scheduled 'needs-plugin' (class 'connection' at runCopy.ts:162).
- `formatOwnsReply` membership for Plugin.
- Fork-only scheduled/Utility refusals could be wider than found if other code spells the check differently (for example `info.provider === AsIs`); grep over `pluginmodel:::`, `LLMFormat.Plugin` and `blockPlugins` in all of src was complete (counts: 7 non-test product files for the prefix/format, 8 setters of blockPlugins incl. runLLMModel).

## Scratch artifacts
None created besides this file.
