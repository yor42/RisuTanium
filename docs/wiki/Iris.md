# Iris

Iris is the built-in assistant of RisuTanium. It is a side chat with the AI model. It reads the character that is open in the chat and the current chat of that character, and it can suggest edits to the character. Iris is a fork feature (not verified: whether upstream RisuAI has no such assistant button was not checked in this task; the 2026-12-02 findings say upstream removed an earlier one).

Iris has two voices. In the Iris voice she answers as a visual-novel character, and the sheet can switch to a novel view. In the plain voice the same assistant answers neutrally and concisely and has no novel view. The voice only changes the tone and the look. What the assistant can read and suggest is the same in both.

<!-- src/ts/iris/irisPersona.ts; src/lang/en.ts (iris.*, settingsShellInputIrisPersonaHint); Agents/Findings-2026-12-03-phone-9-persona.md -->

## Turn Iris on

Iris is off by default. The setting is **Iris assistant**. Turning it on shows an Iris button in the new chat screen (preview), for a single character. The button is a round button in the floating buttons of the chat. Its tooltip and accessible name are **Open Iris**, or **Open assistant** when the plain voice is selected.

Two more settings sit next to it:

- **Assistant personality**: **Iris** or **Plain assistant**. The row only appears while **Iris assistant** is on. A missing or unknown stored value reads as **Iris**.
- **Delete all Iris conversations**: A button that deletes the conversations of every character. It asks first, and the confirm text says that this cannot be undone.

The rows are defined in the accessibility settings data and are also listed in the new settings screen. The exact menu path on a device is not verified here (not verified: the menu path was not opened in this task).

<!-- src/ts/setting/accessibilitySettingsData.ts (acc.irisEnabled, acc.irisPersona, acc.irisDeleteAll); src/ts/setting/inputShellSettingsData.ts; src/lib/ChatShell/ChatShell.svelte; src/lib/ChatShell/ShellFloatingButtons.svelte; src/lang/en.ts (settingsShellInputIris*, iris.open, iris.assistantOpen, iris.deleteAllConfirm) -->

## Which model answers

Iris sends her requests to the **OtherAx** model slot. When that slot is empty, she uses the **Auxiliary Model**. The sheet shows the model as **Model: {model}**.

The model must use one of four request formats: Anthropic, OpenAI-compatible, Vertex AI Gemini or Google Cloud. With another model the sheet shows this text: "This model can't reply here. Switch to a supported model such as GPT, Claude or Gemini without using a plugin."

Iris requests are sent with plugin blocking on (`blockPlugins: true`) (not verified: what this flag suppresses in every plugin path was not traced).

<!-- src/ts/iris/irisSession.svelte.ts (irisModelId, irisModelUnsupported, blockPlugins: true); src/lang/en.ts (iris.unsupportedModel, iris.modelLine) -->

## Privacy

The setting help says what leaves the device: "When you ask Iris something, your Iris conversation and the open character's data and current chat that Iris reads are sent to the OtherAx model, or to the Auxiliary Model when OtherAx is empty." The capability table lists these reads as reads (not verified: whether any read asks before it runs was not traced).

<!-- src/lang/en.ts (irisPrivacy, settingsShellInputIrisHint); src/ts/process/mcp/toolCapability.ts ('internal:iris' reads) -->

## What Iris can read

Iris reads only the character that is open in the chat. With a single character open, she has these read tools:

- Character info, the lorebook list and entries, regex scripts, additional assets, the Lua script and the chat history.
- The creator notes, the triggers and lorebook entries.
- Built-in skill texts. A skill is built-in guidance text that Iris loads by name.

With a group chat or no character open, Iris has the skill tool only. She can still talk, but she cannot read or suggest anything about a character.

<!-- src/ts/process/mcp/irisclient.ts (IRIS_READ_TOOLS, irisToolList); src/ts/process/mcp/toolCapability.ts; src/ts/iris/irisSession.svelte.ts (bindingOf) -->

## What Iris can suggest

Iris never writes by herself. She can only propose a change. A proposal appears as a card in the sheet with the title **Iris suggests changes to {name}** (**Assistant suggests changes to {name}** in the plain voice). The card shows **Before** and **After** for each field, and the buttons **Apply** and **Discard**. Nothing changes until you tap **Apply**.

Iris can propose changes to:

- Character fields: name, description, first message, global note replacement, background embedding and creator notes (one language section at a time).
- Greetings, lorebook entries, regex scripts and scripts (triggers and Lua), through the greeting, lorebook, regex and script propose tools. List changes can add, change, delete and move entries, and can create, rename, move and delete folders (not verified: the exact fields of each list kind were not read).

A card that adds links shows the sites it adds: "Adds links to outside sites: {hosts}". Applying a code card asks for a confirmation first (from the comment in the tool table).

When you tap **Apply**:

- Each field is written as a step of its own in the Studio history, so you can undo it in **Studio > History**. If Studio is off, the message says: "Applied. To undo it, turn on Studio (preview) in Settings > Accessibility and open History."
- If a field changed after Iris made the suggestion, nothing is applied: "Iris's suggestion wasn't applied because these fields have changed: {fields}."
- If another character is open now, nothing is applied: "Not applied: this suggestion was for {name}."
- If a write fails part-way, the app undoes the steps that landed. If it cannot undo all of them, it says "Partly applied: {fields}."

Iris then sees the outcome as a note line in the conversation.

<!-- src/ts/process/mcp/irisclient.ts (PROPOSE_TOOL); src/ts/process/mcp/toolCapability.ts (iris-propose-*); src/ts/iris/irisProposal.ts (IRIS_PROPOSAL_FIELDS, LINK_WARNING_PATHS); src/ts/iris/irisApply.ts (runIrisTransaction, header comment); src/lang/en.ts (iris.proposal*, iris.list*) -->

## What Iris does not do

- She does not write without your tap on **Apply**.
- She does not read other characters, and she has no access to the other tools of the app.
- She does not read or suggest edits for a group chat.
- Her conversation is not part of a `.bin` backup. A `.bin` has no place for it. When you make a `.bin` backup while Iris conversations exist, the app asks: "A .bin backup has no place for your Iris conversations, so this backup leaves them out. This device keeps them, and .rtb backups include them. Create the backup without them?"

<!-- src/lang/en.ts (backupIrisHistoryConfirm, rtbRestoreSideNames.iris); src/ts/iris/irisDialogue.ts (header comment); src/ts/iris/irisSession.svelte.ts (bindingOf) -->

## Conversations and limits

- One conversation is kept for each character, and one general conversation for when no character is open. **Reset** deletes the conversation of the open character after a confirm. Conversations of other characters are kept.
- A conversation keeps at most 200 lines and 100,000 characters. A request carries at most 40 messages and 16,000 characters of it. The newest user message is always carried.
- At most 3 suggestions can wait for your decision at once.
- Suggestion cards live in memory only. Closing Iris with open suggestions asks first: "Close Iris? Suggestions you have not applied or dismissed will be lost."
- One reply can run at most 25 tool rounds. At the limit the sheet offers **Continue**.
- Closing the sheet while a reply is running discards that exchange (seen on a phone in the 2026-12-03 findings).

<!-- src/ts/iris/irisDialogue.ts (IRIS_MAX_LINES, IRIS_MAX_CHARS, IRIS_WINDOW_MESSAGES, IRIS_WINDOW_CHARS); src/ts/iris/irisSession.svelte.ts (MAX_UNDECIDED_CARDS, capped); src/ts/process/request/toolLoop.ts (TOOL_LOOP_MAX_ROUNDS); src/lang/en.ts (iris.resetConfirm, iris.closeDiscardConfirm, iris.continue) -->

## Known issues and unverified points

- Changing the personality does not rewrite stored conversations. The speaker of an assistant line is stored as Iris, and the label shown follows the voice in force when you look. After a switch, old plain lines read as **Iris** and the reverse.
- The intro and tip of a conversation keep the voice and the language they were stored in.
- The 2026-12-03 phone check lists layout problems of the sheet (the newest line behind the composer with the soft keyboard up, card buttons under the composer at 360 px width), tracked as #1250 (not verified: no device access in this task).
- Whether Iris conversations survive a later change of the stored format is not covered by this page (not verified: no source read for this).

<!-- Agents/Findings-2026-12-03-phone-9-persona.md (Defects and findings); Agents/Findings-2026-12-02-iris-side-chat.md (design findings; its "Iris is unreachable" statement is outdated, the opener now exists) -->
