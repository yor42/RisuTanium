# Stage handoff: Iris v2 H-P3 (#2637), plugin-added models on the Iris sheet

Date: 2026-12-22. Branch `claude/hp3`, base origin/main ad399c309. PR: see the PR that closes #2637.

## What this stage delivered
- On current main, PR #2599 (MC-14640, MC-14641) had already delivered design section 4's attended Utility and Hybrid rows: a resolved plugin model passes `utilityRefusal`, `runSendWith` builds a tool-free scope and shows `pluginModelNoTools`, and the Utility send and compaction carry no `blockPlugins`. The Iris v2 design read 8262c0059, before #2599 merged (MC-15101).
- Scheduled runs keep #2599's behaviour: page runs work while the app is open; the background preparer refuses with the page-only copy. No run-kind input was added to `utilityRefusal` or `resolvePresetCopy`, and no scheduled refusal was re-added (MC-15100, maintainer). Design section 4's run-kind rule, HP3-T5..T7 and the kind-related DO NOT items are void.
- This PR: the Iris sheet (design site row 5).
  - `irisSession.svelte.ts:irisModelUnsupported` tests `isPluginModel` first: a registered plugin model is sendable, an unregistered one is refused before send (MC-15102); other formats keep the four-format allow-list.
  - `runRequest` decides `toolless` once, before any await. A plugin run lists no tools, builds no tool loop, registers no proposal sink or target, and sends `tools: []`, no `toolLoop`, `blockPlugins: false`. Interceptor suppression is unchanged on Send and Continue.
  - A streamed plugin reply is collected, then the run is re-checked before the reply is applied.
  - `continueIris` returns early on `irisModelUnsupported()`.
  - `iris.ts`: an optional `toolless` prompt context gives a tool-free situation and drops the skill index and after-cap note. Prompt goldens are unchanged.
  - `IrisSheet.svelte`, `IrisModal.svelte`: an info notice (`iris.pluginModelNoTools`, "this chat", no persona name) with Send enabled for a registered plugin model; the red `pluginProviderNotFound` notice for an unregistered one; `unsupportedModel` otherwise.
  - Locales: `utility.refusalPluginModel` (no reader) removed and `iris.pluginModelNoTools` reworded in all 8 files.

## Interfaces for later stages
- E2a (#2640) and E8 (#2649) may assume a plugin model reaches the Iris sheet and Hybrid runs without tools. `irisModelIsPlugin()` is the tool-free predicate of the sheet; `IrisPromptContext.toolless` is optional and absent keeps the tool wording.
- No new persisted member, root key or format.

## Tests
- Plan and required tests: `Agents/stages/2637/PLAN.md`. New: `src/ts/iris/tests/irisPluginSend.svelte.test.ts` (real request path to `requestPlugin`). Extended: `irisPluginModel.svelte.test.ts` (send, Continue, Q1-T, T7b for a Plugin-format stored model), `irisPrompt.test.ts`, `IrisSheet.svelte.test.ts`, `IrisModal.parts.svelte.test.ts`.
- Red-before-green on the unmodified source and the mutant table: coder reports (session temp files `hp3/IMPL.md`, `IMPL-2.md`). Every plan mutant killed; Gate 2 r1's surviving prefix-only mutant is killed by T7b.
- `pnpm vitest run src/ts/iris src/lib/Others src/lang src/ts/process/tests/pluginProviderRuns.svelte.test.ts`: one uncaptured failure on the first local run, none on reruns (session and Gate 2). `pnpm check`: 0 errors.

## Gates
- Gate 1: opus-reviewer [EDITORIAL]; F1-F6 and N1-N3 bound into the coder brief.
- Gate 2: round 1 opus-reviewer [REJECT] (F1 test gap; F2, F3 editorial); round 2 opus-reviewer [APPROVE] (all three closed; T7b kills the prefix-only mutant; 3862 targeted tests and `pnpm check` pass).

## Leftovers
- Accepted limitation (Gate 1 F5): a plugin that loads or unloads while the sheet is open does not update the notice until the sheet is reopened; with an unload, the typed text is dropped silently.
- #2638 (scheduled plugin runs while the app is open) was designed before #2599; main already runs them on the page. To check against main and close or rescope (asked of the maintainer).
- Design O5 unchanged: non-plugin formats outside the four stay refused in the sheet and in Utility.

## Next stage
E2a (#2640) and E3b (#2641) proceed per `Agents/stages/2374/DESIGN.md`; E2a no longer waits on H-P3.
