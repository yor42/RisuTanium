# MC entries of the H-P3 session (#2637), block MC-15100..MC-15109

### MC-15100 — Hybrid plugin models (#2637), 2026-12-22: scheduled runs keep the behaviour of #2599; no scheduled refusal is re-added

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Keep #2599 (Recommended)"). Date: 2026-12-22. Related: `MC-15058`, `MC-14640`, `MC-14641`, `MC-15052`, #2599, #2638.
- Context: the Iris v2 design (revision 6, `Agents/stages/2374/DESIGN.md` section 4) and MC-15058 read origin/main 8262c0059, before PR #2599 merged. Since #2599 (MC-14640, MC-14641) a scheduled run on a plugin-added model runs on the page while the app is open, and only the Android background preparer refuses it, with the "runs only while the app is open" copy (`needs-plugin` → `page-only`).
- Ruling: H-P3 keeps that. It adds no scheduled refusal, no run-kind input to `utilityRefusal` or `resolvePresetCopy`, and no rewording of a scheduled refusal. MC-15058's premise ("keeps today's refusal") is overtaken by #2599; its follow-up #2638 is checked against main rather than built as designed.

### MC-15101 — Hybrid plugin models (#2637), 2026-12-22: what is left of H-P3 on current main is the Iris sheet

Kind: scope cut

- Tag: orchestrator record from source (origin/main ad399c309), not a maintainer decision. Date: 2026-12-22. Related: `MC-15052`, `MC-15100`, `MC-14641`.
- Found: on main, attended Utility and Hybrid runs already send a plugin model with no tools (`utilityRefusal` returns null for a resolved plugin model; `runSendWith` builds a tool-free scope, skips app-data, server and script listing, and shows `pluginModelNoTools`; no `blockPlugins` on the Utility send or compaction). These were design section 4 site rows 1, 3 and 4, delivered by #2599.
- Left for this PR: the Iris sheet (site row 5), which still refuses plugin models under MC-14641's "refuse with technical notice"; MC-15052 (later) lifts that refusal: the sheet sends a plugin model with `tools: []`, no tool loop and `blockPlugins: false`. Folded in: the `utility.refusalPluginModel` key, which no code reads any more.
- Deferred: nothing new. Non-plugin formats outside the four tool-loop formats stay refused in the sheet and in Utility (design O5).

### MC-15102 — Iris sheet (#2637), 2026-12-22: an unregistered plugin model is refused before send with the "provider not found" notice

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-22: "Refuse before send (Recommended)"). Date: 2026-12-22. Related: `MC-15052`, `MC-14640`, `MC-15101`.
- Ruling: a `pluginmodel:::` id whose plugin is not registered (not installed or not loaded) cannot be sent, a technical impossibility. The Iris sheet refuses it before send with the existing `pluginProviderNotFound` notice, as `utilityRefusal` does since #2599. A registered plugin model is sent with no tools (MC-15052). Plan option B in `Agents/stages/2637/PLAN.md`.
