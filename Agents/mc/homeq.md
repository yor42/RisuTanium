# MC entries from homeq (#2263, Hybrid waiting questions over Home)

Block MC-13340..MC-13349; this file uses MC-13340 onward. Lane A folds it into Maintainer-Context. Stage handoff: `Agents/stages/2263/STAGE_HANDOFF.md`.

### MC-13340 — Hybrid questions that wait for the user appear over Home, same as Utility's, 2026-12-18

- Tag: **maintainer product ruling** (AskUserQuestion, recommended option). Extends MC-10639. Related: MC-12894 (needs-you notice, never auto-approve), MC-12834, #2219, #2263, #2150. Source text: `C:\Users\yor42\AppData\Local\Temp\risu-b715\charter\n5-home-rulings.md` item 6.

**Question, verbatim.** "Hybrid runs now show a Home run card (#2261). Should Hybrid questions that wait for you (a token-cap question or a tool approval) also appear over Home, as Utility's token-cap question does under MC-10639?" Selected: "Yes, same as Utility (Recommended)": a waiting Hybrid question appears over Home so a hidden run is not stuck unseen; Stop and answer stay available.

**Effect.** A Hybrid token-cap question and a Hybrid tool approval reach the user while Home is shown. An unanswered prompt never enlarges authority and nothing is auto-approved; the MC-12894 needs-you notice stays.

### MC-13341 — Hybrid and Utility waiting questions name the asking run; Home visibility needed no behaviour change, 2026-12-18

- Tag: **ticket-session implementation decision** under MC-13340 and MC-10639. Related: MC-12894 (never auto-approve, needs-you notice), MC-175, MC-350, #2263.

Utility and Hybrid share one engine, and `HomeShell` holds the Utility questions for its whole life in every Home mode, so a Hybrid token-cap question and a Hybrid tool approval (global alert queue) already reached Home; this PR proves that with compatibility guards (they pass on the base) and fixes the real defect: neither prompt said which run asks, and the approval card showed the raw `internal:workspace` server. A display-only label (conversation title, assistant name, workspace name, `Workspace: (not found)` for a deleted workspace) is built by the engine at ask time and shown above the cap text, above the approval card's server line and on the text-path approval. Names are untrusted text: collapsed to one line, invisible and bidi characters removed, clipped, quotes escaped (`consentLabelText`, `consentLabelLines` in `stdioSpec.ts`). No decision, grant, `offerServer`, audit, signal or auto-approve path changed; a throwing label never changes a decision. Four new keys (`utility.askingRun`, `askingAssistant`, `askingWorkspace`, `askingWorkspaceMissing`) in 8 locales.

**Known limits.** With neither Home nor the Utility screen mounted (a roleplay chat open) the cap question is still answered No and the run stops (MC-10639, unchanged). The untitled fallback reads `Hybrid conversation "Untitled conversation"`. Invisible characters such as U+2061 to U+2064 and U+3164 still pass through the label, as in `quoteForConsent`.
