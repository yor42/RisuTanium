STATUS: PLAN READY

# #2567 Plugin providers in Utility, Hybrid, compaction, scheduled runs, main chat and Iris (Tier 2 plan, rev 3)

Rev 3 answers Gate 1 on rev 2 (gate1.md). Maintainer answers kept: Q1 A, Q2 yes, Q3 main-chat notice, Q4 yes, Q5 keep literal, Q6 leave key.

## Summary
- EXECUTED (E1-E4): a plugin provider does NOT get the Utility preset temperature/sampler overrides; pass them.
- Remove policy refusals (utilityRefusal plugin branch; `blockPlugins` in Utility send, compaction, scheduled rest). Keep runLLMModel default, R7, approval judge, D3, Iris blockPlugins, native preparer refusal.
- Utility tool runs go tool-free with a notice; main chat toasts; Iris refuses with a technical notice.
- Compaction collects a streamed plugin reply inside its failure path (F1).
- No new data-part (`serverNotices`, `alertToast`, Iris's notice block).

## Requirements and scope
Rulings 2026-12-22 plus answers, recorded by the session in Agents/mc/2567.md as `Kind: product ruling` (amends MC-937 Q15, MC-934 Q3). Out: R6, R7, R8, xcustom guards, interceptor suppression (MC-3378/7886/13550), tool notices for non-main callers.
`isPluginModel(id)` = `id.startsWith('pluginmodel:::') || getModelInfo(id).format === LLMFormat.Plugin`; covers catalog `custom` (Plugin Legacy) and a stored `xcustom:::` model whose format is Plugin (F5: now accepted; PR body names it).

## Approach and stages
Stage 1, coder 1:
- NEW src/ts/model/pluginModel.ts: `isPluginModel`.
- NEW src/ts/process/request/streamText.ts: `collectStreamText(stream, signal): Promise<string | null>` reads to completion and returns the LAST chunk's `"0"` (chunks are cumulative, as requestPlugin builds them). Null when the stream closes with no chunk or the last chunk has no string `"0"`. Rejects when the reader rejects; on abort cancels the reader and rejects. Reads to `done` or cancels, so usage always settles.
- request.ts requestPlugin: v2Function branch passes `{ modelId, temperature: arg.temperatureOverride, parameterOverrides: arg.parameterOverrides }` to applyParameters (main chat never sets them). `blockPlugins` branch and literal stay (Q5).
- request.ts requestChatDataByFormat `case LLMFormat.Plugin`, before `return requestPlugin(targ)`: `if (targ.mainSend === true && !targ.previewBody && (targ.tools?.length ?? 0) > 0)` -> lazy `await import('../../alert')`, `alertToast(language.pluginModelNoTools)`. Covers plugin fallback models; alertToast dedups.
- scheduledRequestRest.ts: drop `blockPlugins: true`; header: the preparer refuses plugin models itself.
- schedulePrepare.ts: capture check after resolvePresetCopy -> `isPluginModel(copy.model)` refuse('needs-plugin') (was prefix only). refuseUnsupportedFormat unchanged.
- runCopy.ts: group `'page-only'`, `'needs-plugin': 'page-only'`, text `scheduledRuns.prepareRefusedPageOnly`.
- en.ts: add top-level `pluginModelNoTools` (main chat and Utility), `iris.pluginModelNoTools`, `scheduledRuns.prepareRefusedPageOnly`; reword `utility.refusalFormat`, `iris.unsupportedModel`.

Stage 2, coder 2, utilityConversation.svelte.ts only:
- H1 header comment: replace the `blockPlugins` clause with the tool-free rule.
- H2 utilityRefusal, before the UTILITY_FORMATS check: `if (isPluginModel(preset.model)) return isResolvedModelId(preset.model) ? null : language.pluginProviderNotFound`.
- H3 runCompaction: drop `blockPlugins`. Inside the existing try (after requestWithPreset): if `result.type === 'streaming'`, `text = await collectStreamText(result.result, run.signal)`; a null text -> `{ status: 'failed' }`. The existing catch maps a rejection to `aborted`/`failed` by the signal, so nothing escapes runCompaction and the send goes on uncompacted. Then checkSummary.
- H4 runSendWith scope block: `toolFree = isPluginModel(preset.model)`; script/server listing and folder blocks only when `!toolFree`; `appDataInput = toolFree ? null : <existing>` (so no asker and no registerAppDataRun); scope `toolFree ? buildTurnScope({ mode, workspace: null }) : <existing>` (tools [], advertised empty, streams). Notice when toolFree and (workspaceId !== null || builtinToolsEnabled() || (assistantId !== null && readsAppDataFor(assistantId))) and the run is current: `serverNotices = [{ key: 'plugin-model-no-tools', text: language.pluginModelNoTools }]`.
- H5 main request rest: drop `blockPlugins`.

Stage 3, coder 3, Iris (A):
- irisSession.svelte.ts: irisModelUnsupported unchanged (true for Plugin). New export `irisModelIsPlugin()` = `isPluginModel(irisModelId())`. Send path unchanged.
- IrisModal.svelte, IrisSheet.svelte: inside the existing unsupported notice block, `isPlugin ? language.iris.pluginModelNoTools : language.iris.unsupportedModel` with `isPlugin = $derived(irisModelIsPlugin())`; same markup and `data-part="modal-text"`.

Stage 4, translator: 7 locales; localeParity (see merge order).

## Expected files
Coders run one at a time (one app-code writer per checkout); sets disjoint.
- Coder 1: pluginModel.ts, streamText.ts (new), request.ts, schedules/{scheduledRequestRest,schedulePrepare,runCopy}.ts, en.ts; tests pluginProviderRuns.svelte.test.ts and streamText.test.ts (new), the 5 schedules tests in S1/S2/S4.
- Coder 2: utilityConversation.svelte.ts (H1-H5); tests utility/tests/{utilityConversation,hybridSend.svelte,compaction.svelte,utilityServerListing.svelte}.test.ts, lib/Utility/UtilityScreen.svelte.test.ts.
- Coder 3: irisSession.svelte.ts, IrisModal.svelte, IrisSheet.svelte; tests iris/tests/irisPluginModel.svelte.test.ts (new), IrisSheet.svelte.test.ts, IrisModal.parts.svelte.test.ts, IrisModal.i18n.svelte.test.ts.
- Translator: src/lang/{cn,de,es,ja,ko,vi,zh-Hant}.ts.
- Untouched: index.svelte.ts, iris.ts, UtilityScreen.svelte, runCommands, scheduleList, subRun, pureToolsGate, v3.svelte, modellist, areaParts.

## Invariants and compatibility
- D3: an unregistered plugin id never reaches OpenAI; Utility refuses it before sending.
- runLLMModel default, its literal, and R7 unchanged (MC-175). Main-chat bodies unchanged; only the toast is added.
- A Utility plugin run advertises no tool, registers no app-data run and starts no workspace server client.
- Compaction failure stays best effort: a plugin stream failure never fails the user's turn.
- Interceptor suppression unchanged; the chosen provider gets the prompt (Q4). No persisted format change (MC-350).
- Arming (runCommands) with a plugin preset now succeeds because resolvePresetCopy accepts it; while hidden the preparer refuses needs-plugin and the page-only copy says so.

## Behaviour matrix (plugin model)
| Run | Outcome | Notice |
|---|---|---|
| Utility, unbound, switch off, no workspace | text, streamed | none |
| Utility, switch on | text, no tools | pluginModelNoTools |
| Utility/Hybrid with workspace | text; instructions/context rules in prompt; no listing/folder/tools | same |
| Bound assistant, app-data on | text; no app-data tools or run | same |
| Compaction / Compact now | stored; stream collected; stream error -> failed note, send continues | none |
| delegate_task | never offered | none |
| Scheduled page run / while hidden | runs / preparer refuses needs-plugin | none / prepareRefusedPageOnly |
| Main chat, MCP tools listed / preview / none | reply without tools / nothing sent / unchanged | toast / none / none |
| Iris / other unsupported format | refused | iris.pluginModelNoTools / iris.unsupportedModel |
| Unregistered id, Utility | refused at resolve | pluginProviderNotFound |

## en copy (ui-copy skill)
- pluginModelNoTools: "Plugin models can't use tools, so this reply runs without them."
- utility.refusalFormat: "Utility supports OpenAI-compatible, Anthropic, Google and plugin models only."
- iris.unsupportedModel: "This model can't reply here. Switch to a supported model such as GPT, Claude or Gemini."
- iris.pluginModelNoTools: "Iris needs tools, which plugin models can't use. Switch to a model such as GPT, Claude or Gemini."
- scheduledRuns.prepareRefusedPageOnly: "This schedule runs only while the app is open."

## Acceptance scenarios
A1 registered plugin preset accepted, gets preset temperature/overrides. A2 unregistered refused, nothing requested. A3 main send and compaction reach the provider. A4 tool-free scope, app-data and notice rules. A5 streamed reply completes compaction; a failing stream gives a failed note and the turn completes. A6 scheduled page rest reaches the provider; preparer refuses prefix and `custom`; page-only copy. A7 Iris notices. A8 main-chat toast only for mainSend, not preview, plugin, non-empty tools. A9 guards.

## Required tests
Real path (pluginProviderRuns): pluginModelUnresolved mock set (alertToast spy, getTools vi.fn), real request/modellist/v3/utilityConversation, provider via `addProvider`. Pre-fix base 994ff9933. R rows DESIGNED, NOT DEMONSTRATED; "(mech)" = mechanism executed in scratch. Stream fixtures feed >=2 cumulative chunks.
| id | scenario | class | pre-fix failure | fixture |
|---|---|---|---|---|
| P1 | A1 temp 0.4, top_p 0.5 reach provider | R (mech E1d) | 0.8 / 1 | real path |
| P2 | main-chat keeps db temperature | G | - | real path |
| P3 | A1 registered plugin and `custom` accepted | R (mech E4) | refusalPluginModel | real path |
| P4 | A2 unregistered -> pluginProviderNotFound, no fetch | R | refusalPluginModel | real path |
| P5 | A6 scheduledRequestRest via requestWithPreset -> 'ok' | R (mech E1b) | 'blocked by the caller' | real path |
| P6 | blockPlugins still refuses with the literal | G | - | real path |
| P7 | A8 mainSend + plugin + 1 tool -> toast with language.pluginModelNoTools, reply 'ok' | R (mech E1c) | no toast | real path |
| P8 | no toast: tools [] / no mainSend / previewBody / gpt4o | G | - | real path |
| U1 | A4 switch on: tools [], streaming, notice text === language.pluginModelNoTools | R | refused | utilityConversation.test |
| U2 | A4 switch off, unbound: no notice | R | refused | same |
| U3 | A4 workspace: no listing/folder, tools [], notice | R | refused | utilityServerListing |
| U8 | A4 bound, readsAppData on, switch off, no workspace: tools [], createAppDataAsker and registerAppDataRun not called, notice; readsAppData off: no notice | R | refused | hybridSend (spies on appDataRun/appDataAsker) |
| U4 | A3 blockPlugins flips (utilityConversation, hybridSend x2, compaction) | R | true | existing |
| U5 | A1 split "plugin models refused" test | R | refused | existing |
| U6 | A5 (a) 2-chunk stream -> stored, last text; (b) rejects after chunk 1 -> failed note, turn settles | R (a); G (b) | (a) 'failed' | compaction |
| U7 | UtilityScreen refusal reseeded to a still-refused model | G | - | existing |
| S1 | A6 flips scheduledRequestRest, scheduledRunRequest, schedulePrepare | R | true | existing |
| S2 | A6 preparer plugin and `custom` -> needs-plugin | R with real resolve (else G) | 'unarmed' | schedulePrepareRefusals |
| S3 | Plugin-format preview needs-plugin | G | - | existing |
| S4 | A6 page-only group and text | R | 'connection' | runCopy.test |
| T1 | collectStreamText: 2 chunks -> last; empty -> null; last without "0" -> null; reject propagates; abort cancels and rejects | new unit | - | streamText.test |
| I1 | irisModelUnsupported and irisModelIsPlugin true for registered/unregistered plugin | G + unit | - | irisPluginModel |
| I2 | A7 plugin shows iris.pluginModelNoTools; other format unsupportedModel | R | plugin shows unsupportedModel | component tests |
| I3 | en iris.unsupportedModel has no "plugin" | R | contains it | IrisModal.i18n |
| G1 | pureToolsGate plugin row, pluginModelUnresolved, pluginSendChatPinned, irisSession blockPlugins | G | - | unchanged |

## Mutants to kill
M1 no `temperature:` -> P1. M2 no `parameterOverrides` -> P1. M3 H2 refuses -> P3. M4 H2 accepts unregistered -> P4. M5 no H2 -> P3. M6 isPluginModel prefix-only -> P3, S2. M7 blockPlugins back in scheduledRequestRest -> P5, S1. M8 back in main send -> U4. M9 back in compaction -> U4. M10 scope ignores toolFree -> U3. M11 listing when toolFree -> U3. M12 notice always -> U2 / never -> U1. M13 H3 no collect -> U6a. M14 collect outside the try (catch dropped) -> U6b. M15 collectStreamText returns the first chunk -> T1, U6a. M16 null text treated as success -> T1/U6 (empty). M17 appDataInput not nulled when toolFree -> U8. M18 notice omits the app-data switch -> U8. M19 runCopy back to 'connection' -> S4. M20 preparer prefix-only -> S2. M21 toast removed -> P7. M22 no mainSend check -> P8. M23 no tools check -> P8. M24 no previewBody check -> P8. M25 toast for every format -> P8. M26 irisModelIsPlugin false -> I2. M27 Iris texts swapped -> I2. M28 either notice uses a literal or another key -> P7, U1 (both assert language.pluginModelNoTools).

## Risks and trade-offs
- Workspace text and memory go to the chosen plugin (Q4 yes).
- With MCP on and a plugin model the toast shows every send (deduped while visible); intended by Q3.
- A scheduled page run due before plugins load is refused at resolve (skip 'changed'); record if seen.
- No persisted or durability contract change; caller-set blockPlugins is not security enforcement under the ruling.
- Overlap with hybridmem-s2b (F4): both edit utilityConversation.svelte.ts (disjoint hunks today), en.ts, all 7 locales, utility/tests. Merge order: whichever PR lands second rebases onto main; the locale pass runs after the earlier PR merges; after the rebase rerun U1-U3, U6, U8 and localeParity. hybridmem's mid-chat bind makes `assistantId` non-null for old chats; U8 covers it.

## Finding dispositions (Gate 1 on rev 2)
- F1 ADDRESSED: H3 collects inside the try; catch maps to aborted/failed; collectStreamText contract (null on empty/malformed, reads to done or cancels); U6b, T1, M14-M16; >=2-chunk fixtures.
- F2 ADDRESSED: U8, M17, M18.
- F3 ADDRESSED: `!targ.previewBody` in the toast condition; P8 preview case; M24.
- F4 ADDRESSED: merge order and reruns under Risks.
- F5 ADDRESSED: xcustom with Plugin format named in scope; the PR body states it.
- Non-blocking: arming note under Invariants; U1 and P7 both assert language.pluginModelNoTools (M28).

## Premises
- REOPENED: every site named in this plan, incl. requestChatData tool listing, runCompaction try/catch, readsAppDataFor, alertToast dedup, MC-937.
- EXECUTED 2026-12-22, vitest 4.1.12 from the worktree (no app edits), %TEMP%\risu-pluginprov\scratch.config.mts + probe.scratch.test.ts, 6/6, probe-out.txt. E1/E1d: override 0.4, top_p 0.5 -> provider got 0.8, 1. E1b: blockPlugins -> 'Plugin calls are blocked by the caller.', 0 calls. E1c: tools given, success, no tools key reaches the provider. E4: utilityRefusal(registered plugin) = "Utility does not support plugin models.".
- INHERITED FROM SIZING: no other guard spelling; memory recall has no plugin check.

## Open items
- utility.refusalPluginModel loses its call site; left for #1048 (MC-5632).
- Coder 1 greps en.ts help text for "plugin"/"Utility supports" before Gate 2.
- Artifacts: %TEMP%\risu-pluginprov\ (PLAN*.md, probe files).
