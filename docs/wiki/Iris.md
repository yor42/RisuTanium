# Iris

Iris is the built-in assistant of RisuTanium. You talk to it in a side chat. Once **Read app data** is turned on for it, it can read your characters, chats, modules, presets and personas, and it can suggest edits. Iris is a fork feature (not verified: whether upstream RisuAI has no such assistant button was not checked in this task; the 2026-12-02 findings say upstream removed an earlier one).

<!-- src/ts/process/utility/assistants/builtinIris.ts (BUILTIN_IRIS_ID); src/lang/en.ts (settingsShellInputIrisHint, utility.sideChatOpen) -->

## Turn Iris on

Iris is off by default. The setting is **Iris assistant**. Turning it on shows an Iris button in the new chat screen (preview). The button is a round button in the floating buttons of the chat. It opens a side chat, and its tooltip and accessible name are **Open side chat**. It also adds Iris to your assistants.

The button shows only where side chats are available (not verified: which pages lack side chats was not listed in this task; the follow-up #2786 tracks side chats on those pages, MC-15610). The setting's hint reads: "Shows an Iris button in the new chat screen (preview) that opens a side chat, and adds Iris to your assistants. Iris can read your characters, chats, modules and presets. What it reads is sent to the model of Iris's preset."

The row is defined in the accessibility settings data and is also listed in the new settings screen. The exact menu path on a device is not verified here (not verified: the menu path was not opened in this task).

<!-- src/ts/setting/accessibilitySettingsData.ts (acc.irisEnabled); src/ts/setting/inputShellSettingsData.ts; src/lib/ChatShell/ChatShell.svelte (the iris handle); src/lib/ChatShell/ShellFloatingButtons.svelte; src/lang/en.ts (settingsShellInputIrisHint, utility.sideChatOpen) -->

## Which model answers

Iris answers with the model of Iris's preset, the preset that belongs to the built-in Iris assistant under **Assistants** (MC-15614). The old **OtherAx** and **Auxiliary Model** wording no longer applies to Iris.

<!-- src/lang/en.ts (settingsShellInputIrisHint, help.irisPrivacy). Not verified: how the assistant's preset is chosen and which request formats it accepts were not traced in this task. -->

## Privacy

The setting help says what leaves the device: "Iris can read your characters, chats, modules and presets. What it reads is sent to the model of Iris's preset." The capability table lists these reads as reads (not verified: whether any read asks before it runs was not traced).

<!-- src/lang/en.ts (help.irisPrivacy, settingsShellInputIrisHint); src/ts/process/mcp/toolCapability.ts ('internal:iris' reads) -->

## What Iris can read

A side chat with the built-in Iris assistant reads through the app-data read tool (`app_read`), with parts such as regex scripts, greetings, lorebooks and creator notes, and through the skill tool. A skill is built-in guidance text that Iris loads by name. Two fallback reads, for the lorebook entries and the triggers, are offered beside them. The Iris client lists no tools itself; the run offers the Hybrid tool set, so a module that names the Iris URL gains no tool.

Iris reads and suggests only after **Read app data** is turned on for it under **Assistants**. Turning Iris on in Settings adds Iris with that switch on; when the app adds Iris by itself at startup, the switch is off. <!-- src/ts/process/utility/assistants/builtinIrisReconcile.ts (seedBuiltinIris readsAppData: source === 'toggle') --> Once it is on, Iris can read your characters, chats, modules, presets and personas, and your settings, not only the character that is open in the chat.

<!-- src/ts/process/mcp/irisclient.ts (hybridIrisTools, HYBRID_TOOL_NAMES, HYBRID_READ_WORDING, readCreatorNotes, IrisClient); src/ts/process/utility/advertisedFor.ts; src/ts/process/mcp/toolCapability.ts -->

## What Iris can suggest

Iris never writes by itself. It can only propose a change, and only while **Read app data** is on for it. A proposal appears as a card in the side chat with the title **Iris suggests changes to {name}**. The card shows **Before** and **After** for each field, and the buttons **Apply** and **Discard**. Nothing changes until you tap **Apply**.

Iris can propose changes to:

- Character fields: name, description, first message, global note replacement, background embedding and creator notes (one language section at a time).
- Greetings, lorebook entries, regex scripts and scripts (triggers and Lua), through the greeting, lorebook, regex and script propose tools. List changes can add, change, delete and move entries, and can create, rename, move and delete folders (not verified: the exact fields of each list kind were not read).
- Modules (including their lorebook entries and regex scripts) and presets (including their regex scripts and prompt templates), through their own propose tools (not verified: the fields of each were not read in this task).
- Moves to the trash and new characters, and settings and persona changes, through their own propose tools (not verified: the fields and the confirmation each one shows were not read in this task).

A card that adds links shows the sites it adds: "Adds links to outside sites: {hosts}". Applying a code card asks for a confirmation first (from the comment in the tool table).

When you tap **Apply**, each field is written as a step of its own in the Studio history, so you can undo it in **Studio > History** (not verified: the outcome texts of a stale, wrong-character or partly applied card were not re-read after the E8 key removal). Iris then sees the outcome as a note line in the conversation.

A card that changed settings, a persona or a preset also has an **Undo** button once it is applied. It puts the old values back as long as none of them has changed since. The old values are kept in the chat with the card, so this still works after a restart, but not when the old text was too long to keep there.

<!-- src/ts/process/mcp/irisclient.ts (PROPOSE_TOOL, HYBRID_TOOL_NAMES); src/ts/process/mcp/toolCapability.ts (iris-propose-*); src/ts/iris/irisProposal.ts (IRIS_PROPOSAL_FIELDS, LINK_WARNING_PATHS); src/ts/iris/irisApply.ts (runIrisTransaction, header comment); src/lib/Others/IrisProposalCard.svelte; src/lang/en.ts (iris.proposal*, iris.list*) -->

## What Iris does not do

- It does not write without your tap on **Apply**.
- It reads only through the tools listed above, and has no access to the other tools of the app unless the assistant is given them (not verified: the grants of the built-in assistant were not traced).
- Its old conversations are not part of a `.bin` backup. A `.bin` has no place for them. When you make a `.bin` backup while Iris conversations exist, the app asks: "A .bin backup has no place for your Iris conversations, so this backup leaves them out. This device keeps them, and .rtb backups include them. Create the backup without them?"

<!-- src/lang/en.ts (backupIrisHistoryConfirm, rtbRestoreSideNames.iris); src/ts/iris/irisDialogue.ts (header comment) -->

## Conversations and limits

- Side chats are kept in History. **Start a fresh side chat** (in the side chat header, or, when a side chat is full, in the row that says so) opens a new side chat and leaves the earlier one in History (MC-15611). When a side chat is full the text says: "This side chat is full. Start a fresh one; this one stays in History."
- Conversations made with the earlier Iris chat are copied once into History as Iris conversations, one per readable stored conversation. From 0.1.5, the copy of the history of a character or group is listed as **Iris history: {name}**, or **Iris history of a removed character** when that character is gone. Copies that 0.1.4 made are named too. The copy never changes the stored Iris conversations. If you delete an imported conversation from History, it is not copied again. Conversations that do not fit the History limits or cannot be read are not copied, and the app says how many. This device keeps them, and full .rtb backups include them.
- At most 3 suggestions, 1 move to the trash and 1 new character can wait for your decision at once in one side chat or assistant chat. The setting **Allow higher Iris limits** raises these ceilings, up to 10 each. Turning it off returns to the defaults and keeps the numbers you saved.
- The number of tool rounds per reply is no longer a setting of Iris. The saved value stays in the data and is not used (MC-15613).

<!-- src/lib/SideChat/SideChatLayer.svelte (header fresh start, full row); src/lang/en.ts (utility.sideChatStartFresh, utility.sideChatFull, the Iris history import notices, settingsShellInputIrisLimitsHint, settingsShellInputIrisHigherLimitsHint); src/ts/iris/irisImport.ts (header comment, settled, gate); src/ts/iris/irisLimits.ts (IRIS_CARD_LIMIT_MAX, IRIS_PENDING_LIMIT_MAX); src/lib/Setting/Pages/IrisLimitsSetting.svelte -->

## Known issues and unverified points

- Whether Iris conversations survive a later change of the stored format is not covered by this page (not verified: no source read for this).
- Side chats on pages without Utility are not available yet (#2786).
- An installed theme pack whose popups rule names the removed Iris modal part fails its popups judgement at the next apply. No bundled pack names it (Agents/stages/2649/PLAN.md, B1).
