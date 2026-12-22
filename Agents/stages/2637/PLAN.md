STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2637 (H-P3) plan: the Iris sheet sends a plugin-added model without tools

Designer plan, 2026-12-22, base origin/main ad399c309, worktree `.claude/worktrees/hp3`. Tier 2. By reference; ranges are `file:line` on ad399c309.

The intended destination `Agents/stages/2637/PLAN.md` in the worktree was refused by the write hook ("invalid or ungranted request; role=designer; worktree=none"). This file holds the plan's full text. The Orchestrator, as the session writer, copies it to `Agents/stages/2637/PLAN.md` unchanged. The first line becomes the file's line 1.

## Summary

- Remaining H-P3 scope is design section 4 site row 5 only (MC-15101): the Iris sheet and novel view. Utility/Hybrid was delivered by #2599. MC-15100 bans any scheduled-path or `utilityRefusal` change; design HP3-T5..T7, the run-kind rule and its DO NOT items are void.
- `irisModelUnsupported` tests the plugin model first. A plugin run sends `tools: []`, no `toolLoop`, no proposal sink or target, `blockPlugins: false`, and a tool-free system prompt. `suppressInterceptorsFor` stays registered in both `sendIris` and `continueIris`.
- New finding: a plugin provider can answer with a stream whatever `useStreaming` says (`request.ts:requestPlugin` 1265-1281). Today `runRequest` treats every non-`success` result as a failure, so a streaming plugin would always fail in Iris. The plan reads the stream with the existing `collectStreamText`.
- UI: Send is enabled for a plugin model. `iris.pluginModelNoTools` is reworded in place and shown as a neutral info notice instead of the red error style. Fold-in: `utility.refusalPluginModel` is deleted from all 8 locale files.
- Open product question Q1: should an unregistered plugin id (plugin not loaded) be refused before send with `pluginProviderNotFound`, as Utility does (recommended), or be sent and fail? Only rows marked [Q1] depend on the answer.

## Requirements and scope

1. **MC-15052 (product ruling):** the Iris sheet sends a plugin-added model with `tools: []`, no tool loop and `blockPlugins: false`. Everything else is sent as today: the system prompt, the request window and the subject.
2. **MC-14640 (product ruling):** no refusal is added for policy or security. A refusal is allowed only for a technical impossibility and must say so.
3. **Design O5 / MC-15101:** non-plugin formats outside the four tool-loop formats (Anthropic, OpenAICompatible, VertexAIGemini, GoogleCloud) stay refused in the sheet.
4. **MC-15100 (product ruling):** nothing under `src/ts/process/utility/**` changes. `utilityRefusal`'s signature and the scheduled path stay as they are.
5. **MC-058:** the reworded key and the deleted key are changed in all 8 locale files in this PR. The maintainer's other Korean edits are kept.
6. **Out of scope:**
   - `request.ts`, including its `blockPlugins` guard and the `LLMFormat.Plugin` toast.
   - The plugin API `runLLM`/`sendChat` (MC-175).
   - Theme packs.
   - `docs/workflow/ui-copy-coverage-e2-keys.md`, a dated report.

## Approach and stages

One stage, one PR.

**A. Session (`src/ts/iris/irisSession.svelte.ts`)**
- `irisModelUnsupported` (139-148): read `irisModelId()` once. If `isPluginModel(id)`, return `false`. Under [Q1] option B, return `!isResolvedModelId(id)` instead. Only then apply the four-format allow-list, unchanged. Update the doc comments of `irisModelUnsupported` and `irisModelIsPlugin` (150), which says such a model "is also unsupported".
- `runRequest` (289-368): set `const toolless = irisModelIsPlugin()` synchronously at entry, before any await. The decision belongs to the request being built, so `sendIris` and `continueIris` both get it without a field on `Run`.
- When `toolless`:
  - skip `irisToolList`, `newToolLoop`, `registerIrisProposalSink` and `registerIrisTarget`; `current.loop` stays null;
  - call `getIrisSystemPrompt({ ..., toolless: true, skills: [], afterCap: false })`;
  - call `requestChatDataMain` with `tools: []`, no `toolLoop` key and `blockPlugins: false`, with `subject`, `noMultiGen`, `useStreaming: false`, `extractJson: ''` and `noJsonSchema` as today.
- When not toolless, everything stays byte-identical: tools, loop, sink, target, `blockPlugins: true`.
- Why `tools: []` and not an omitted field: `requestChatData` lists the user's MCP tools when `tools` is falsy (`request.ts:300-310`). `requestChatDataMain` does not go through that path today, but the explicit empty array is the contract MC-15052 names.
- Why `blockPlugins` stays true on non-plugin runs: if the user switches the model to a plugin during the run's awaits, the tool-loop request then fails locally ("Plugin calls are blocked by the caller.", `request.ts:748-753`) instead of reaching a plugin provider with a loop it cannot run. This is a technical guard, not a policy refusal.
- Result handling:
  - Add a `streaming` branch: `text = await collectStreamText(result.result, signal)` (`src/ts/process/request/streamText.ts`).
  - A `null` text is treated like today's empty `success` (`''` is pushed), so no new error copy is needed.
  - An abort during the read rejects into the existing `catch`, which returns on `signal.aborted`.
  - The capped check becomes `current.loop !== null && current.loop.capped` (or reads the local `loop` variable, which is null on a tool-free run). Without that, a failed plugin run would throw on `loop.capped`.
- `sendIris` and `continueIris` keep their `suppressInterceptorsFor(controller.signal)` before `runRequest`; no change there. A plugin run is never capped, so Continue appears only after a non-plugin cap. If the model was switched to a plugin before Continue, `runRequest` sends tool-free with `afterCap: false`.

**B. Prompt (`src/ts/iris.ts`)**
- `IrisPromptContext` gains an optional `toolless?: boolean`, documented as "the run has no tools; absent keeps the tool wording".
- `irisSituation` returns one fixed tool-free situation first when `ctx.toolless` is set. That text says:
  - this conversation has no tools;
  - the model cannot read the user's characters, chats or settings, and cannot change or suggest changes to anything;
  - it explains what to change and where in the app.
- `irisRulesBlock` puts no skills line and no after-cap line when `toolless`, whatever the caller passes. That is defence in depth: the caller already passes `[]` and `false`.
- The situation is model-facing text, not a locale key. Because the field is optional, the goldens in `irisPromptGolden.test.ts` and `irisPersona.test.ts` stay byte-identical.
- Chosen over a required field (which would edit every test matrix) and over passing `characterName: null`, whose wording ("No character is open") would be false.

**C. UI**
- `IrisSheet.svelte` (34-38, 150-152) and `IrisModal.svelte` (46-47, 473-477, 552, `submitUserInput` 196-201). Notice order:
  1. `pluginModelSelected && !unsupported` shows an info notice with `language.iris.pluginModelNoTools`.
  2. Otherwise `unsupported` shows the red notice: `language.pluginProviderNotFound` for an unresolved plugin [Q1 option B], else `language.iris.unsupportedModel`.
- `canSend` and `disabled` keep reading `unsupported`. That now leaves a resolved plugin model enabled.
- Info style:
  - Sheet: `border-t border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2`, with a leading `InfoIcon` (`@lucide/svelte`, `aria-hidden="true"`, size 16, `text-textcolor2`); no `border-s-draculared`.
  - Modal: the tip style at 469 (`mt-2 rounded-md border border-darkborderc bg-bgcolor px-3 py-2 text-sm text-textcolor2`).
  - Both keep `data-part="modal-text"` and the text as a direct text node.
- Copy, reworded in place (key name kept). Constraints:
  - it must not name Iris, because the plain persona shares the key;
  - it keeps the word "plugin" (`IrisModal.i18n.svelte.test.ts:253` guards that);
  - it names both losses.
- Proposal: "Plugin models can't use tools, so replies here can't read your characters or suggest changes." The design's "This model can't use tools, so it can't read app data or suggest changes." is the fallback. The coder applies the ui-copy skill and Gate 2 checks it.

**D. Locales**
- `en.ts`: reword `iris.pluginModelNoTools` (6142) and delete `utility.refusalPluginModel` (6475).
- The translator rewrites `iris.pluginModelNoTools` and deletes `utility.refusalPluginModel` in `ko, ja, cn, zh-Hant, de, es, vi`.
- Why the deletion is in this PR:
  - grep over `src` finds no reader outside the 8 locale files;
  - MC-14642 is a scope cut and does not bind;
  - its target #1048 is CLOSED (`gh issue view 1048`);
  - MC-15101 folds the deletion in.

## Expected files

- **sonnet-coder:**
  - code: `src/ts/iris/irisSession.svelte.ts`, `src/ts/iris.ts`, `src/lib/Others/IrisSheet.svelte`, `src/lib/Others/IrisModal.svelte`, `src/lang/en.ts`;
  - tests: `src/ts/iris/tests/irisPluginModel.svelte.test.ts`, `src/ts/iris/tests/irisPrompt.test.ts`, `src/lib/Others/IrisSheet.svelte.test.ts`, `src/lib/Others/IrisModal.parts.svelte.test.ts`, the new `src/ts/iris/tests/irisPluginSend.svelte.test.ts`;
  - `src/lib/Others/IrisModal.i18n.svelte.test.ts` only if the final copy drops "plugin".
  - Under [Q1] option B, the `modellist` mocks of the UI tests gain `isResolvedModelId`.
- **translator:** `src/lang/{ko,ja,cn,zh-Hant,de,es,vi}.ts`, nothing else.
- **Session (not coder):** `Agents/mc/hp3.md` and `Agents/stages/2637/STAGE_HANDOFF.md`, plus copying this plan to `Agents/stages/2637/PLAN.md`.
- Every file is CRLF (`file` check on en.ts, irisSession.svelte.ts and IrisSheet.svelte). Preserve line endings; run no formatter.

## Invariants and compatibility

- I1/I3: a tool-free run registers no proposal sink or target and advertises nothing, so no card and no propose path can exist.
- Interceptor suppression is unchanged for every Iris run: other plugins' body interceptors see nothing. Only the provider the user chose receives the prompt (MC-15052 supersedes MC-7886/MC-13550 for that provider).
- No persisted change. Iris buckets get the same line shapes, so MC-350 and the `.bin`/`.rtb` paths are untouched.
- Non-plugin Iris requests are unchanged: same tools, loop, limits and `blockPlugins: true`.
- No edit under `src/ts/process/**` or in `request.ts`.
- `localeParity` holds: the key set is equal across the 8 files.

## Acceptance scenarios

- **S1.** A registered plugin model in the `otherAx` slot, or in `subModel` with the slot empty: the notice is the info line, Send is enabled, and one request goes out tool-free with `blockPlugins: false`, the system prompt first and the question last.
- **S2.** The plugin run registers interceptor suppression on the run's signal.
- **S3.** A streaming plugin reply becomes the Iris line with the full text.
- **S4.** A failed plugin run alerts `irisLlmFailed` with the provider's text, drops the question and shows no cap row.
- **S5.** Horde (a non-plugin format outside the four) stays unsupported, with the red notice and Send disabled; nothing is sent.
- **S6.** A supported format keeps its tools, loop and `blockPlugins: true`, with no `toolless` flag.
- **S7.** The tool-free prompt names no tool and has no skills or after-cap line; the existing goldens are unchanged.
- **S8.** After a cap on a supported model, the model is switched to a plugin and the user taps Continue: the request is tool-free with `afterCap: false`.
- **S9 [Q1].**
  - Option B: an unregistered `pluginmodel:::gone` shows the red `pluginProviderNotFound` notice and nothing is sent.
  - Option A: it is sent and fails with that text.
- **S10.** `utility.refusalPluginModel` is absent from all 8 files and parity passes.

## Required tests

R = regression reproducer; C = compatibility guard; D = diagnostic. Every R is DESIGNED, NOT DEMONSTRATED until the coder shows it failing on ad399c309. The plugin fixture is built like `v3.svelte.ts:addProvider` (1206-1218): id and internalID `pluginmodel:::<name>`, `LLMProvider.AsIs`, `LLMFormat.Plugin`, flags `[hasFullSystemPrompt]`, the default parameter list, `LLMTokenizer.Unknown`. It is pushed to the mocked `customV3ProviderMetaStore` (MC-329). The existing fixture's `parameters: []` should match the producer.

| id | scenario | class | pre-fix base (ad399c309) and expected failure | fixture / file |
|---|---|---|---|---|
| T1 | S1 gate: registered plugin in `otherAx` (`subModel` a supported xcustom) gives `irisModelUnsupported() === false` and `irisModelIsPlugin() === true` | R | returns true at 139-148, so `toBe(false)` fails | `irisPluginModel.svelte.test.ts`, real modellist |
| T2 | S1 gate via `subModel` fallback (slot empty) | R | same | same |
| T3 | S1 send: `syncIrisEntry`, wait for ready, `sendIris('hi')`. `requestChatDataMain` is called once with mode `'otherAx'`, `tools` `toEqual([])`, `'toolLoop' in arg` false, `blockPlugins === false`, `formated[0]` = system, last = user `hi`. `irisToolList` is not called. The prompt context has `toolless: true`, `skills: []`, `afterCap: false` | R | `sendIris` returns at 376 (`irisModelUnsupported()` true), so the request count is 0 | same, plus request/prompt/irisclient spies |
| T4 | S2: `suppressInterceptorsFor` is called with the same signal passed to `requestChatDataMain` on the plugin run | R | no run, so no call | same, mock `interceptorSuppression` |
| T5 | S3: the mock returns `{ type: 'streaming' }` with cumulative chunks `{0:'He'}`, `{0:'Hello'}`; the bucket's last line is `{ speaker: 'Iris', text: 'Hello' }`, and no `alertError` | R | no request | same |
| T6 | S4: the mock returns `{ type: 'fail', result: 'boom' }`; `alertError` gets `fillLang(irisLlmFailed, {error:'boom'})`, the question is dropped, `irisSession.capped` is false | R | no request | same |
| T7 | S1 for a stored `xcustom` with `format: Plugin` (sent tool-free) | R | unsupported, so no request | same |
| T8 | S5: Horde xcustom stays unsupported, is not a plugin, and `sendIris` makes no request | C | passes before and after | same |
| T9 | S6: OpenAICompatible xcustom; `irisToolList` returns one tool; the request has that tool with `mcpURL`, a `toolLoop`, `blockPlugins === true`; the prompt context has no truthy `toolless` | C | passes before and after (no existing test pins `blockPlugins`) | same |
| T10 | S8: a supported run is capped (`arg.toolLoop.capped = true`, fail result), the model is switched to a plugin, then `continueIris()`; the second request is tool-free with no loop, `blockPlugins` false, `afterCap: false` | R | `continueIris` does not check the model; the second request carries tools and `blockPlugins: true` | same |
| T11 | S1 end to end: real `requestChatDataMain`, `modellist` and `addProvider` (module-mock set copied from `src/ts/process/tests/pluginProviderRuns.svelte.test.ts`); the provider `vi.fn` is called once with `prompt_chat` containing the system text and `hi`, and the Iris line is its reply. One case returns the reply as a `ReadableStream` | R | Send is gated, so the provider is never called. Variant M4 (sent with `blockPlugins: true`) fails locally at `request.ts:748`, and this row is what observes it | new `irisPluginSend.svelte.test.ts` |
| P1 | S7: the context `{characterName:'Alice', group:false, afterCap:true, skills: irisSkillIndex(), toolless:true}` gives a prompt with no `iris-` tool name, no "With your tools", no "most tool rounds", no "Skills (", and does contain the tool-free sentence (a stable substring) | R | the field is ignored, so the prompt contains `iris-propose-character-edit` | `irisPrompt.test.ts` |
| P2 | S7: goldens unchanged | C | passes before and after | `irisPromptGolden.test.ts`, `irisPersona.test.ts` (no edit) |
| U1 | S1 sheet: replaces the test at `IrisSheet.svelte.test.ts:225`. `pluginmodel:::probe` shows `pluginModelNoTools` and no `unsupportedModel`; Send is enabled; the click captures a request with `tools` `[]`, no `toolLoop`, `blockPlugins` false | R | Send is disabled (`disabled` true) | `IrisSheet.svelte.test.ts` |
| U2 | sheet info style: the plugin notice's `sideColours` lack `draculared`; text ratio is at least 4.5 in both schemes; the first child is an `aria-hidden` svg; the text is a direct text node | R | red rule present, so the `not.toContain('draculared')` assertion fails | same, `#1227` helpers |
| U3 | S5 sheet: the existing tests at 214, 237, 476 and 545 (red `unsupportedModel`, disabled) | C | pass before and after | same, unchanged |
| U4 | S1 novel view: replaces `IrisModal.parts.svelte.test.ts:213`. The plugin notice is `modal-text` in the body, without the `border-s-draculared` class; the Send button is not disabled after typing | R | Send is disabled | `IrisModal.parts.svelte.test.ts` |
| U5 | S5 novel view: existing tests at 204 and 221, and i18n 239-258 (their `'plugin-model'` id is a non-plugin format 99) | C | pass before and after | unchanged |
| Q1-T | S9 [Q1 B]: `pluginmodel:::gone` gives `irisModelUnsupported()` true and no request; the sheet shows `language.pluginProviderNotFound` and not `pluginModelNoTools` | session part C; UI part R | session: unsupported already. UI: shows `pluginModelNoTools`, so the text assertion fails | `irisPluginModel` + `IrisSheet` tests (replace `irisPluginModel` test 2) |
| L1 | S10: `localeParity` | C | passes before and after; fails if only en.ts or only the locales drop the key | `src/lang/localeParity.test.ts` |

Existing `irisPluginModel.svelte.test.ts` rows 1 and 3 flip to "not unsupported", and its header labels are rewritten. Row 4 (Horde) becomes T8 and row 5 becomes the gate part of T9.

## Mutants to kill

| # | mutant (one rule broken) | killed by |
|---|---|---|
| M1 | the allow-list refusal returns before the plugin branch in `irisModelUnsupported` | T1, T2, T3, U1, U4 |
| M2 | the plugin branch also clears other non-allow-listed formats (for example, it returns false for any format outside the four) | T8, U3 |
| M3 | a plugin run still sends the listed tools | T3, U1 |
| M4 | a plugin run keeps `blockPlugins: true` | T3, U1, T11 |
| M5 | `tools` omitted instead of `[]` | T3 (`toEqual([])`) |
| M6 | a plugin run still passes `toolLoop` (and registers the sink and target) | T3 |
| M7 | `suppressInterceptorsFor` skipped when the model is a plugin | T4 |
| M8 | the `streaming` branch is missing (falls to the failure alert) | T5, T11 (stream case) |
| M9 | `loop!.capped` read on a tool-free run | T6 (the alert text becomes a TypeError message) |
| M10 | the tool-free decision is made in `sendIris` only (stored on `Run`) | T10 |
| M11 | `toolless` is not passed to the prompt | T3 |
| M12 | `irisSituation` ignores `toolless` | P1 |
| M13 | a non-plugin run gets the tool-free shape | T9 |
| M14 | the plugin notice keeps the red style | U2, U4 |
| M15 | Send stays disabled for a plugin (`canSend` also reads `pluginModelSelected`) | U1, U4 |
| M16 [Q1 B] | an unresolved plugin is treated as resolved | Q1-T |
| M17 | `refusalPluginModel` is deleted from en.ts only | L1 |

## Risks and trade-offs

- **The decision is taken once at the start of `runRequest`.** A model switch during the run's awaits gives one of two outcomes, both safe:
  - plugin to non-plugin: a tool-free send;
  - non-plugin to plugin: a local "blocked" failure alert.
  Re-reading the model just before the request would narrow that window but split the prompt decision; not worth it.
- **The `streaming` branch also covers non-plugin formats** that might ignore `useStreaming: false`. That is strictly more tolerant; T9 keeps the `success` path pinned.
- **The tool-free prompt does not name the open character.** That is the simplest honest text. Naming it would help questions like "how do I edit Alice's lorebook" at the cost of one more branch. Gate 1 may ask for the name; it is not a product rule.
- **`$derived(irisModelUnsupported())` does not re-run** when a plugin registers after the sheet opens, because `customV3ProviderMetaStore` is a plain array. This is unchanged from today; under [Q1 B] a late-loading plugin keeps the red notice until the sheet is reopened. Accepted limitation; not fixed here.
- **The copy proposal** needs the ui-copy review. If the novel view's layout shifts with a longer line, the batch lists a device look (ui-copy.md step 5). The Note 9 playground rules allow it.

## Premises

- REOPENED:
  - `irisSession.svelte.ts:134-152` (allow-list, `isPluginModel`);
  - `irisSession.svelte.ts:289-368` (tools, loop, sink, target, `blockPlugins: true`, `loop.capped`, success-only handling);
  - `irisSession.svelte.ts:374-413` (`suppressInterceptorsFor` in `sendIris`/`continueIris`; `continueIris` has no model check);
  - `request.ts:737-753` (`otherAx` resolves `subModel`, then the slot, as `irisModelId` does; `blockPlugins` tests only the `pluginmodel:::` prefix);
  - `request.ts:286-310` (`getTools` when `tools` is falsy, in `requestChatData`);
  - `request.ts:677-683` (`requestChatDataMain` goes straight to `ByFormat`, with no fallback list);
  - `request.ts:1198-1281` (`requestPlugin` ignores tools and may return `streaming`);
  - `streamText.ts:collectStreamText`;
  - `iris.ts:17-24, 152-167` (tool wording, skills and after-cap lines);
  - `irisPromptGolden.test.ts` matrix;
  - `IrisSheet.svelte:34-38, 150-152`; `IrisModal.svelte:46-47, 196-201, 469-477, 552`;
  - `modellist.ts:901-921, 947-959` (unresolved placeholder, `isResolvedModelId`);
  - `utilityConversation.svelte.ts:606-612` (Utility refuses an unresolved plugin with `pluginProviderNotFound`);
  - `v3.svelte.ts:1206-1218` (producer shape);
  - `localeParity.test.ts:76` (extra keys fail);
  - the `refusalPluginModel` grep (8 locale files and one dated doc, no reader);
  - `gh issue view 1048` gives CLOSED.
- INHERITED FROM SIZING (design `Agents/stages/2374/DESIGN.md` section 4, MC-15101): #2599 delivered Utility/Hybrid site rows 1, 3 and 4; scheduled behaviour per MC-15100. Not reopened, because nothing here touches them.
- No sizing packet path was named; the design section and MC-15101 serve as the sizing input.

## Open items

- **Q1 (error behaviour; Kind: product ruling if asked).** An unregistered `pluginmodel:::x` (plugin not installed or not loaded) in the Iris slot:
  - **(B, recommended)** is refused before send with the red `language.pluginProviderNotFound` notice, matching `utilityRefusal` (#2599) and MC-15052's "refuse only for technical impossibility and say so";
  - **(A)** is enabled and fails at send with the same text in the `irisLlmFailed` alert, after the question was briefly saved.
  
  Only `irisModelUnsupported`'s plugin line, the notice order and Q1-T/M16 depend on it; everything else can proceed.
- **Copy:** the final English for `iris.pluginModelNoTools` is the coder's under the ui-copy skill, within the constraints in C; not a product question.
- **Translator dispatch:** after the coder's en.ts lands (reword and deletion), dispatch the translator for the 7 locale files.
- **Targeted commands:**
  - `pnpm vitest run src/ts/iris/tests/irisPluginModel.svelte.test.ts src/ts/iris/tests/irisPluginSend.svelte.test.ts src/ts/iris/tests/irisPrompt.test.ts src/ts/iris/tests/irisPromptGolden.test.ts src/ts/iris/tests/irisPersona.test.ts src/ts/iris/tests/irisSession.svelte.test.ts src/lib/Others/IrisSheet.svelte.test.ts src/lib/Others/IrisModal.parts.svelte.test.ts src/lib/Others/IrisModal.i18n.svelte.test.ts src/lib/Others/IrisModal.request.svelte.test.ts src/lib/Others/IrisModal.auxModel.svelte.test.ts src/lang/localeParity.test.ts src/ts/process/tests/pluginProviderRuns.svelte.test.ts`
  - then `pnpm vitest run src/ts/iris src/lib/Others src/lang`
  - then `pnpm check` (heap per gates.md "CI ownership").
  - Reproducers: run T1-T7, T10, T11, P1, U1, U2, U4 against ad399c309 with the new tests applied (scratch copy, mutants scratch-only), and record each failure message.
- **Write incident:** the hook denied the Write of `C:\Projects\RisuAI\.claude\worktrees\hp3\Agents\stages\2637\PLAN.md` (role=designer, worktree=none). The write was not retried. The Orchestrator copies this file there.
- **Artifacts:** `C:\Users\yor42\AppData\Local\Temp\hp3-plan-1\result.md` only.
