# STAGE_HANDOFF 2567 (plugin providers, final stage)

PR: claude/pluginprov, closes #2567. Base origin/main 994ff9933.

Decisions: MC-14640..14642 in Agents/mc/pluginprov.md. Plan: PLAN.md (rev 3, Gate 1 approved round 2). Gate 2: [EDITORIAL] only, fixed.

Changed: isPluginModel (src/ts/model/pluginModel.ts); collectStreamText; requestPlugin passes temperatureOverride/parameterOverrides; main-chat toast when a plugin model is sent tools; Utility accepts registered plugin models (tool-free scope + notice, compaction collects stream); scheduled rest drops blockPlugins; native preparer refuses plugin models with page-only copy; Iris refuses plugin models with a technical notice; en + 7 locales.

Kept: runLLMModel blockPlugins default, plugin sendChat guard, D3 placeholder, approval judge route, pure tools gate.

Leftovers: Audits CAND-09 note not edited; utility.refusalPluginModel unused (#1048); xcustom with Plugin format accepted by Utility; rebase against hybridmem-s2b (utilityConversation.svelte.ts, lang files) when the second one lands.
Tests: targeted suites green; pnpm check equivalent (svelte-check) 0 errors.
