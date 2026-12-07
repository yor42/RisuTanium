### MC-8960 — #349 PC rows: DV8, DV6, #184 and #201 X1 observed on main 5c6e63327, 2026-12-07

- Tag: orchestrator record in the #349 PC-rows ticket session (not a maintainer decision). Date: 2026-12-07. Related: #349, MC-1504, MC-1505, MC-2394, `Agents/Findings-2026-12-07-pc-rows-349.md`.

**Record.** The maintainer approved running the PC rows first on 2026-12-07 (AskUserQuestion). DV6 (second tab refused), #184 (Studio focus on close) and #201 X1 (no neutral emotion image) were run through CDP on a Node-hosted production build of `5c6e63327` (DV8 aside); observations are in the findings file and carry no verdict beyond each row text. DV8 (Tauri) ran on the #197 session's release exe of the same commit through the WebView2 CDP route; the file picker was the app's own native dialog driven by window messages because CDP file-chooser interception gave no event. Tracker rows are ticked by lane A after verification, not by this PR.
