# Stage handoff: #3056 part 1 (own servers, images, numbers, plugins, memory)

- Deliverable: PR from `claude/limits1`, base be11bdccf, "Refs #3056". All rows of part 1 are in: L1, L4, L5, L6, L7, L63, L77, L79, L81.
- Decisions: `Agents/mc/limits1.md` (MC-17120 to MC-17122); whether to lift each limit was settled by MC-17080, MC-17081 and MC-17086.
- Where things live:
  - On this device only (localStorage, in no backup): `ownServerToolsPref.svelte.ts` (L1), `pluginKeepAnswer.svelte.ts` (L63, a list of script hashes).
  - New Database fields: `attachedImageSize` (L7) and `customApiReasoning` (L4), plus the optional `reasoning` of a custom model (L4). Rules are in `settingsReport.ts`.
  - New keys in containers that already keep unknown keys: `ltmSettings.queryWaitMs` (L81), `utilityMemory.recallBlockTokens` and `recallItemTokens` (L77). No migration.
- L63 also changes one thing for every plugin: a "no" to a repeated question now ends the stored grant. Otherwise turning on "Keep my answer" later would bring the refused access back.
- L4: the ticked settings are sent only in the OpenAI-compatible and Responses formats; `withOwnReasoning` is the one place that decides it, also for a pinned connection.
- L5: `leftOutNotices.ts`. Ollama Cloud chooses its own request format, so the notice reads that one.
- Gate 2 (`opus-reviewer`, commit d48d6d5fc): one defect, fixed here. AWS Bedrock Claude also drops tools, so its format is now in `FORMATS_WITHOUT_TOOLS`; row L5 of `LIMITS.md` does not name it. The confirmation of "Keep my answer" was reworded: turning it off does not end the access, it brings the question back.
- Local tests: Node 26 has its own localStorage, which breaks storage mocks. Set `NODE_OPTIONS=--no-experimental-webstorage`; CI runs Node 24.
- Not changed: scheduled runs do not offer built-in tools to own servers; `loreDense.ts` (#2682).
- Next: see part 2 below.

# Stage handoff: #3056 part 2, first PR (L3, L65, L80)

- Deliverable: PR from `claude/limits4`, "Refs #3056". Part 2 is split: this PR holds L3, L65 and L80; L64 (plugins that edit Hybrid, workspace, assistant and scheduled requests) is a second PR, because its schedule part shares `scheduledRun.ts` and `schedulePrepare.ts` with #3045 and it changes a protection against outsiders.
- Decisions: `Agents/mc/limits4.md` (MC-17220 to MC-17223). MC-17220 and MC-17221 belong to the second PR.
- L3: `utilityAllowedIn` no longer asks for a paired runner. Every other reader of `nodeRunnerGateOpen` is about schedules and is unchanged. A live look (real server, no runner, fake model, synthetic data) showed Utility, workspace tools, Hybrid, Compact and reminders working; only schedules are unavailable.
- L65: `IRIS_SETTING_RULES` in `irisOwnedKind.ts` is the one table of what Iris may suggest, with each value rule; the tool schema, the parser, the Apply check and the card all read it. A model is checked again at Apply. `irisSettingText.ts` holds the labels and stays free of the model list; the model names come with the card's facts.
- L80: `ltmSettings.customLoreFloor` (0 to 1, absent = off), read by `customLoreFloorOf`; `loreFloorOf` gives it to the custom model only. `LORE_DENSE_FLOORS` is unchanged. An older build ignores the key and keeps it. The trace carries `customBest` for the hint.
- Gate 2 (`opus-reviewer`, commit 477cdb2b7): rejected only because CI was red (type errors and three tests that pinned the old rules); no finding on saved data, leaks or a stuck app. Fixed in the one round, with a test that sends through `sendChat` with the custom threshold and a sentence at the field that lorebook text goes to the server.
- Not tested: a server with a runner, a production build, phones, a real embedding provider.
- Next in part 2: L64. Keep `interceptorsSuppressed(signal)` true (`appDataClient.ts`, `irisclient.ts` and the batch cancel in `anthropic.ts` rely on it) and add a second mark that lets only allowed plugins through in `forEachBodyInterceptor`; `approvalJudge.ts` and `assistantEmotionPick.ts` stay closed to all. Store the switch like `pluginKeepAnswer.svelte.ts`. Start when #3045 has merged.
- Then part 3 (needs a phone lease) and part 4 (one PR per model type). Ask the maintainer before starting either.
