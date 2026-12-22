### MC-14640 — Plugin-added providers are opt-in: guards must not refuse, filter or downgrade them for security or policy, 2026-12-22

- Tag: decision (maintainer ruling relayed by lane A). Kind: product ruling. Date: 2026-12-22. Amends MC-937 Q15, MC-934 Q3 and MC-998. Related: #2567, MC-175, MC-1930 (D3 stays).
- Ruling: a provider or model a plugin adds is something the user opts into. No guard refuses, filters or downgrades it for security or policy reasons; that is a non-goal of this project. A plugin model works in tool-less Utility and Hybrid text runs, summaries and compaction, memory runs and scheduled page runs. Kept: the `blockPlugins` default of the plugin `runLLMModel` and the plugin `sendChat` loop guard (upstream's, MC-175), and the unregistered-plugin-id placeholder that stops the user's key reaching OpenAI (MC-1930).
- Consequence: `utilityRefusal` accepts a registered plugin model; `blockPlugins` is removed from the Utility send, compaction and scheduled rest paths; the allowlists are not extended, the plugin rule is an explicit branch (`isPluginModel`).

### MC-14641 — Tool-needing runs fall back tool-free with a notice; Iris refuses with a technical notice, 2026-12-22

- Tag: decision (maintainer answers via the ask tool). Kind: product ruling. Date: 2026-12-22. Related: #2567, MC-14640.
- Technical limit: the plugin request path never receives tools, so a plugin provider cannot take part in a tool-call loop.
- Answers: Utility/Hybrid runs that would offer tools (switch on, workspace, bound assistant app data) run tool-free with a notice, and delegate_task is not offered. Main chat shows a notice when a plugin model is sent tools it cannot use (asked: "Add a notice now"). Iris (a tool loop) is refused for plugin models with a notice that names the technical reason, never "without using a plugin" wording (asked: "Refuse with technical notice").
- Scheduled runs: a plugin model runs on the page while the app is visible; while hidden the native preparer cannot run plugin code and refuses it with the page-only copy ("This schedule runs only while the app is open", asked: yes).
- Plugin providers now receive the Utility preset temperature and sampler overrides (executed finding: before this ticket they received the db values).

### MC-14642 — Open scope notes for #2567, 2026-12-22

- Tag: note. Kind: scope cut. Date: 2026-12-22. Related: #2567.
- Not done here: `utility.refusalPluginModel` loses its call site and stays in the locales for #1048 (MC-5632); the Constraints Audit CAND-09 note under Agents/Audits is not edited here (ownership; leftover for lane A). An `xcustom:::` model whose stored format is Plugin is now accepted by Utility like any plugin model.
