# MC entries from the #2268 B1c screens session (block 13680-13689, Refs #2268, #2150)

Session `b1cui`, 2026-12-19.

### MC-13680 — A memory-note draft survives a Presets-tab round trip, 2026-12-19

- Tag: **maintainer ruling** (AskUserQuestion, recommended option). Refines MC-13366 ("Back keeps a draft until the notes manager closes").

**Ruled.** If a note is being written in an assistant's notes view and the user switches to the Presets tab and back, the editor is still open with the typed text, matching the Assistants tab's "keeps its place" behaviour. The draft is dropped when the notes view closes, when it switches to another assistant, or when the manager closes.

- Consequence (design, `Agents/stages/2268/DESIGN-UI.md` OI-7 option A): the drafts map lives on the manager's `AssistantNav`, not in the notes component; test row T-1e (6).
