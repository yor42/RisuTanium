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
- Next, part 2 (L3, L64, L65, L80): L3 needs a live look first; L80 waits for or coordinates with #2682; L64 is a protection against outsiders and needs an `opus-reviewer`. Ask the maintainer before starting. Part 3 needs a phone lease; part 4 is one PR per model type.
