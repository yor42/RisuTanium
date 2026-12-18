# MC entries from mgr (Assistants & presets manager for Utility and Hybrid: sizing and design, #2274)

Block MC-13370..MC-13379 (lane A); this file uses all ten. Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2274/SIZING.md`; plan: `Agents/stages/2274/PLAN.md`; stage handoff: `Agents/stages/2274/STAGE_HANDOFF.md`.

**Source for MC-13370 to MC-13374.** The maintainer's direction of 2026-12-18 as given in the #2274 session's staging brief (lane A) and the issue body of #2274. Each is tagged **maintainer direction**; the brief says not to re-ask these. Wording is the brief's, condensed; nothing is added.

### MC-13370 — Presets and assistants get a standalone manager, separate from starting a chat, 2026-12-18

- Tag: **maintainer direction**. Related: #2274, MC-12820, MC-13360.

Today the preset editor (TaskPresetEditor) is a panel inside the chat screen reached from New Chat and Home entries, and assistants (the A1/A2 records) have no management UI. Each preset and each assistant, and its initial chat, gets its own editor window that is not tied to starting a chat, the way RP character management is separate from chats.

### MC-13371 — A preset is the base unit: a saved full setup, character-like, 2026-12-18

- Tag: **maintainer direction**. Related: MC-13370.

A preset is a saved full setup: model, backend, prompt and tuned parameters. Utility mode ends up as a frontend where the user keeps a list of presets and switches between them per task.

### MC-13372 — An assistant is preset plus memory plus folder grants, one record for Utility and Hybrid, 2026-12-18

- Tag: **maintainer direction**. Related: MC-13371, MC-3370, MC-13234, #2266, #2267, #2248.

One assistant record serves both Utility and Hybrid: the same stored format, the A1/A2 records reused, only the mode gate changes. Utility is closer to a coding harness (no persona, no social layer). Hybrid adds persona fields and, later, the social layer (the D5 Shared Board, MC-13234). This overturns the Hybrid-only assumptions for assistant records, B1 memory (B1a #2266, B1b #2267) and D1 folder grants (D1-2b #2248, D1-3); the #2274 plan reconciles each explicitly. MC-3370 (Utility and Hybrid hidden on Node pages) still stands.

### MC-13373 — New Chat only picks a preset or assistant; all editing lives in the manager, 2026-12-18

- Tag: **maintainer direction**. Related: MC-13370.

### MC-13374 — B1c UI and the A3 default-assistant switch land in the manager, 2026-12-18

- Tag: **maintainer direction**. Related: #2268, MC-12820, MC-13360.

The B1c UI (#2268; `Agents/stages/2268/PLAN.md` section 1 gives the minimum shape of F6) and the A3 default-assistant switch (MC-12820, hidden until a default-assistant UI exists) land in this manager. MC-13360 stands: B1c implementation waits for the manager, with no interim host.

**Source for MC-13375 to MC-13379.** The maintainer's answers to the #2274 session's AskUserQuestion prompts on 2026-12-18, asked after sizing (MC-778 step settles decision-critical behaviour before the plan). Each is tagged **maintainer ruling**. Option labels are the session's wording that the maintainer chose; the maintainer's own typed words are quoted verbatim and marked as such.

### MC-13375 — A preset stores a connection reference and its own sampler values, 2026-12-18

- Tag: **maintainer ruling (persisted-format choice)**. Related: MC-13371, MC-350, #2274.

**Question.** Today a preset stores model, instructions, temperature, max tokens and persona; the connection and every other sampler value come from global settings. **Chosen option.** "Connection + full samplers": the preset gains a reference to a saved connection (keys stay in Connections) and its own sampler and thinking values; any value left unset falls back to global settings. New optional fields only, no migration; old presets behave as today. Declined: pointing at an RP chat preset; keeping today's fields.

### MC-13376 — The assistant's own persona overrides its preset's persona, 2026-12-18

- Tag: **maintainer ruling (persisted-format choice)**. Related: MC-13372, #2274.

**Chosen option.** "Assistant persona overrides": the assistant gets its own persona fields; when they are empty the preset's persona is used. No data is rewritten; existing presets and unbound Hybrid chats keep working. Declined: persona only on the preset; moving persona to the assistant with a migration.

### MC-13377 — "Initial chat" means an empty chat screen with the composer, not a first-message field, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13370, MC-13373, #2274.

**Question.** What "its initial chat" in MC-13370 meant; the options offered were an optional first message, the setup the chat starts from, or a first message plus starter prompts. **Answer (maintainer's own words, verbatim):** "I meant getting empty chat screen with composer. similar to how RP mode without first message looks." Reading: no first-message field is added; picking a preset or assistant in New Chat opens an empty chat with the composer, as an RP chat with no first message looks.

### MC-13378 — Workspaces coexist with assistant folder grants and stay a per-chat pick, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13372, #2248, #2274.

**Chosen option.** "Coexist, workspace per chat": the assistant carries its folder grants; a workspace stays a separate pick per chat in New Chat, as today. No workspace data changes; the D1 chain proceeds as designed. Declined: an assistant remembering a default workspace; folding workspaces into assistants.

### MC-13379 — The manager is its own full-screen surface; deleting an in-use preset warns with names, 2026-12-18

- Tag: **maintainer ruling** (two answers; the block has one slot left). Related: MC-13370, MC-8040, #2274.

**Location. Chosen option.** "Own full-screen surface": like character management, a list and an editor, one pane at a time on phone, opened from Home Utility/Hybrid, the drawer and a "Manage" link in New Chat; it needs a new theme area for packs. Declined: a Settings page.

**Preset delete. Chosen option.** "Warn with names, then delete": the confirm names the assistants that use the preset; after the delete they show "choose a preset" in the manager and refuse to send until re-pointed. Same data behaviour as today, made visible. Declined: refusing the delete while the preset is in use.

## Rulings past the block (IDs to be assigned by lane A at fold)

The block MC-13370..13379 is used up. These maintainer rulings from the #2274 grilling step (MC-778) on 2026-12-18 are recorded here as MGR-R1 to MGR-R12 (MGR-R12 at the three-reject escalation; MGR-R10 and MGR-R11 after Gate 1 round 2; MGR-R6 asked after the designer's revision 1; MGR-R7 and MGR-R8 after Gate 1 round 1; MGR-R9 after revision 2); lane A gives them MC IDs when it folds this file. Source: the maintainer's answers to the session's AskUserQuestion prompts after the independent grilling report. Each is tagged **maintainer ruling**; option labels are the session's wording.

### MGR-R1 — An unresolved preset connection pin refuses the send, with a one-tap fix, 2026-12-18

- Tag: **maintainer ruling (security/privacy choice)**. Related: MC-13375, MC-8040.

**Chosen option.** "Refuse, one-tap fix": when a preset's pinned connection no longer exists (deleted, or the pin dropped on a `.bin` import), the send is refused before any request, naming the preset and the missing connection, with a button to the manager. Declined: falling back to the global connection with a notice (the prompt could go to an account the user did not pick, and a notice cannot unsend it).

### MGR-R2 — Vertex presets use the global Vertex connection for now, 2026-12-18

- Tag: **maintainer ruling (narrows MC-13375 for Vertex)**. Related: MC-13375.

**Chosen option.** "Global only for now": a Vertex model in a preset always uses the global Vertex connection, and the editor says "Global setting only". Declined for this stage: a per-connection Vertex token cache so Vertex presets can pin.

### MGR-R3 — Duplicating an assistant copies its setup only, and says so, 2026-12-18

- Tag: **maintainer ruling (security choice)**. Related: MC-13372, #2266.

**Chosen option.** "Setup only, say so": Duplicate copies configuration (name as a copy, preset, persona, the memory switch); memory notes and folder access are never copied, and the duplicate dialog says so. Declined: also copying memory notes.

### MGR-R4 — A Hybrid start without a persona shows a disabled button with a reason, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13376, MC-13377.

**Chosen option.** "Disabled with a reason": the manager's Hybrid "Start chat" button stays visible but disabled when neither the assistant nor its preset has a persona, with a reason to add one. Declined: hiding it.

### MGR-R5 — The startup-resume switch appears in the manager and stays in Settings, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13374, MC-12820.

**Chosen option.** "Both places": the manager shows the A3 switch beside "Default assistant", and Settings keeps its copy; both read the same device preference. Declined: moving it to the manager only.

### MGR-R6 — One persona rule for every Hybrid start from an assistant, 2026-12-18

- Tag: **maintainer ruling**. Related: MGR-R4, MC-13376.

**Question.** Today Home's Hybrid start accepts an assistant without a persona check (only presets need one). **Chosen option.** "One rule everywhere": Home's Hybrid start from an assistant also requires a persona on the assistant or its preset; a persona-less assistant shows disabled with the same reason as in the manager. Declined: the persona rule in the manager only.

### MGR-R7 — A preset's connection pin covers reverse-proxy and custom-endpoint connections only, 2026-12-18

- Tag: **maintainer ruling (narrows MC-13375)**. Related: MC-13375, MGR-R1, MGR-R2.

**Question.** Gate 1 round 1 found that the Connections page allows one connection per provider; only reverse-proxy and custom-endpoint connections can exist several times (`providerCatalog.ts`, `allowsSeveral`). **Chosen option.** "Proxy/custom only": a preset picks among the user's reverse-proxy and custom-endpoint connections; other providers use their single connection, chosen by the model. No Connections-page change. Declined: lifting the one-per-provider rule so several accounts per provider can be saved and pinned.

### MGR-R8 — A pinned preset counts tokens with a local estimate, 2026-12-18

- Tag: **maintainer ruling (privacy choice)**. Related: MGR-R1, MGR-R7.

**Question.** Utility's token counter uses the global RP model's tokenizer, which for Google models posts the prompt to the global Google account. **Chosen option.** "Local estimate": when the preset pins a connection, count with a local tokenizer (no network); the count may be slightly off for Google models, and the prompt only goes to the pinned account. Declined: keeping today's counter as a documented limitation.

### MGR-R9 — Quick Chat opens unbound when the default assistant has no persona, 2026-12-18

- Tag: **maintainer ruling**. Related: MGR-R6, MC-12820.

**Question.** Quick Chat binds the default assistant to a new empty Hybrid chat with no persona check and no button to disable. **Chosen option.** "Open unbound": when neither the default assistant nor its preset has a persona, Quick Chat skips the binding and opens unbound with the user's preset choice; that chat does not reach the default's memory or folder access. Declined: binding anyway as an exception to MGR-R6.

### MGR-R10 — After two Gate 1 rejects, the pin keeps its scope but resolves once at request entry, 2026-12-18

- Tag: **maintainer ruling (mechanism simplification offered at the second reject, gates.md)**. Related: MGR-R1, MGR-R2, MGR-R7.

**Question.** Gate 1 rejected the preset connection pin twice because the request code reads keys in many format-specific places. **Chosen option.** "Smaller mechanism, keep pin": keep MGR-R7's proxy/custom pin, resolve it once at request entry and treat its key as final; allow pins only for OpenAI-compatible, Anthropic and Google formats; Vertex-format custom models are refused (the session reads MGR-R2 as covering them). Declined: splitting the pin into a later ticket.

### MGR-R11 — Startup resume with a persona-less default behaves as if the switch were off, 2026-12-18

- Tag: **maintainer ruling**. Related: MGR-R6, MC-12820.

**Chosen option.** "Act as if the switch is off": when the default assistant and its preset have no persona, there is no resume; the app boots normally and the usual last-character restore runs. Declined: claiming the launch and staying on Home.

### MGR-R12 — A preset pinned to a reverse proxy carries its own request model and format, 2026-12-18

- Tag: **maintainer ruling (persisted-format choice)**. Related: MC-13371, MC-13375, MGR-R7, MGR-R10.

**Question.** Raised by the senior-advisor at the three-reject escalation: every proxy request uses the global proxy request-model name and API format, so a preset pinned to a second proxy would send the first proxy's model name in the first proxy's format; RP presets already carry both per preset. **Chosen option.** "Per-preset proxy model + format": the preset gains optional proxy request-model and format fields, used with its proxy pin; empty means global, as with the other fields. Declined: keeping both global as a documented limitation.
