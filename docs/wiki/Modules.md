# Modules

A module is a reusable bundle of content. You can switch it on for every chat, for one character, or for one chat. A module is not a [[plugin|Plugin Docs]]. A plugin is JavaScript that extends the app. A module carries only the same kinds of content that a character card carries.

A module can hold:

- **Lorebook** entries (see [[Lorebook]]). The app adds them after the own lore of the character.
- **Regex scripts** (see [[Regex Script]]).
- **Trigger scripts** (see [[Trigger Script]] and [[Lua Scripting]]).
- **Additional assets** (images, audio, video, fonts, and CSS) that CBS asset tags can use (see [[CBS Assets]]).
- **Background Embedding**: HTML that the app adds to the chat background.
- **Custom Toggles**: Switches that appear in the side toggles of the chat.

<!-- src/ts/process/modules.ts (RisuModule, getModuleLorebooks, getModuleRegexScripts, getModuleTriggers, getModuleToggles, getModuleAssets, moduleUpdate) -->

## Managing modules

Open **Settings → Modules**. The page lists every installed module and has a search box.

Each module row has these buttons:

- **Enable Globally** (globe icon): Turns the module on for every character and chat. The icon is blue when the module is on. It is amber when the module is not enabled globally but is enabled through **Module Integration** (see below).
- **Download** (share icon): Exports the module. You choose **CharX (Recommended)** or **RisuM (Legacy)**.
- **Edit** (pen icon).
- **Remove** (trash icon): Asks you to accept first.

The buttons under the list are, from left to right:

- **+**: Creates an empty module and opens the editor.
- **Person icon**: Switches the list into conversion mode. Then click the person icon of a module to add a copy of the module to your characters.
- **Waypoints icon**: Adds an MCP module (see [MCP modules](#mcp-modules)).
- **Upload icon**: Imports a module file.

<!-- src/lib/Setting/Pages/Module/ModuleSettings.svelte; src/ts/process/moduleListOps.ts (setModuleGlobal, convertModuleRow, moduleIntegrationState) -->

### The module editor

The editor has five tabs.

- **Basic Info**: **Name**, **Description**, **Namespace**, **Hide Icon UI**, and **Custom Toggles**.
- **Lore Book**: The lorebook entries and folders of the module, with import and export.
- **Regex Script**: The **Background Embedding** box, then the regex scripts of the module.
- **Trigger Script**: The triggers of the module, and the **Low Level Access** checkbox.
- **Additional Assets**: A table of asset names and files. The accepted files are png, webp, avif, gif, jpeg/jpg, svg, mp4, webm, mp3, ttf, otf, woff, woff2, and css.

<!-- src/lib/Setting/Pages/Module/ModuleMenu.svelte -->

## Enabling a module

A module is active in a chat if you enabled it in any of these places:

1. **Globally**: Use the globe button in **Settings → Modules**.
2. **For the current chat**: Open the chat menu next to the input box and choose **Modules**. Click the check button of a module to turn it on for this chat only. The button is blue.
3. **For the current character**: In the same **Modules** window, right-click or long-press the check button of a module. The module is then on in every chat with that character. The button is violet.
4. **Through Module Integration**: **Settings → Chat Bot → Others → Module Integration** is a text box. Enter module namespaces there, separated by commas, for example `module1,module2`. The app trims spaces around each entry. The app saves this setting with the prompt presets, so a switch of presets can switch modules. An entry can also be the internal id of a module.

A reference matches a module by its internal id or by its **Namespace**, whichever list holds the reference. A module with an empty namespace is never matched by a namespace. If several modules share one namespace, one reference switches all of them on.

The chat Modules window greys out globally enabled modules, because they are already on.

<!-- src/ts/process/moduleRefs.ts (referencedModuleIds, matchesModuleRef); src/ts/process/moduleRefList.ts; src/lib/Setting/Pages/Module/ModuleChatMenu.svelte; src/ts/storage/database.svelte.ts (moduleIntergration in the preset) -->

### Apply Module

In the character settings panel, **Apply Module** opens the module list in a selection mode. Click the check button of a module to choose it. The app then copies the lorebook entries, regex scripts, and triggers of that module into the current character, after the ones the character already has. The copy is a separate set of data: later changes to the module do not reach the character, and the module is not enabled by this. Assets, Custom Toggles, Background Embedding, **Hide Icon UI**, and **Low Level Access** are not copied. In a group chat, choosing a module copies nothing.

<!-- src/ts/process/modules.ts (applyModule); src/lib/SideBars/CharConfigPanel.svelte -->

### Order

When several modules are active, the app combines their lorebooks, regex scripts, triggers, and toggles in the order of the module list in **Settings → Modules**. That list is not sorted by name: a module you create or import goes to the end, and a module that you replace on import keeps its place. The search box only hides rows; it does not change the order. The order is not the order in which you enabled the modules. If you enabled a module in more than one place, the app applies it only one time.

The module content then joins the other sources in a fixed order, which differs by kind:

- **Lorebook**: the lorebook of the character, then the lorebook of the chat, then the modules.
- **Regex scripts**: the regex scripts of the prompt preset, then the character, then the modules. The Edit Translation Display engine uses another order: preset, modules, then character.
- **Triggers**: the triggers of the character, then the modules.

<!-- src/ts/process/moduleRefList.ts (moduleListOf); src/lib/Setting/Pages/Module/ModuleSettings.svelte; src/ts/process/moduleDuplicates.ts (applyModulePlacement); src/ts/process/lorebook.svelte.ts; src/ts/process/scripts.ts (runScriptPass); src/ts/translator/translator.ts; src/ts/process/scriptings.ts -->

## Fields in detail

### Namespace

A namespace is an optional identifier. It stays the same when you import a module again, unless the file you import carries another one. The internal id of an added module is new on every import; a module that you replace keeps its id (see [Import and export](#import-and-export)). **Module Integration** uses the namespace. These CBS functions use it too:

- `{{moduleenabled::namespace}}` (alias `module_enabled`): Returns `1` if a module with that namespace is active, otherwise `0`.
- `{{moduleassetlist::namespace}}` (alias `module_assetlist`): Returns the asset names of the first active module with that namespace, as a JSON array. It returns empty text if no active module has that namespace.

See [[CBS Functions]]. If you do not know what to enter, leave the field blank.

<!-- src/ts/cbs.ts (moduleenabled, moduleassetlist) -->

### Custom Toggles

Each line defines one control in the side toggle panel of the chat:

```
key=Label
key=Label=select=Option A,Option B,Option C
key=Label=text
key=Label=textarea
key=Label=group
key=Label=groupEnd
key=Label=divider
key=Text=caption
```

A line with only `key=Label` is a checkbox. The app stores the value as the global chat variable `toggle_<key>`, so scripts and CBS can read it, for example with `{{getglobalvar::toggle_key}}`. The app shows the toggles of all active modules together with the custom toggles of the prompt preset and of the character.

A toggle can start with a default, written as a fifth field. `key=Label===1` starts a checkbox on. `key=Label=select=Calm,Angry=Angry` starts a choice on **Angry**; the default must be the exact text of one option. Any other default, and a default on a text toggle, is ignored. Until you change the toggle, chats and prompts use the default. **Reset** on a checkbox or choice removes your value, so the toggle follows the default again; on a text toggle it empties the text. Plugins and loadouts see only the value you saved, not the default.

Defaults are a RisuTanium feature. Upstream RisuAI ignores the fifth field, so there the toggle starts off, a choice shows its first option, and prompts read it as unset.

<!-- src/ts/util.ts (parseToggleSyntax); src/ts/process/modules.ts (getModuleToggles); src/lib/SideBars/Toggles.svelte -->

### Hide Icon UI

If any active module has this option checked, the app hides the chat icon of the character.

### Background Embedding

The app joins the Background Embedding of every active module and adds the result to the chat background. It works the same way as the background embedding of a character. If no active module has a Background Embedding, the app clears it, so the embedding of the previous chat does not stay.

### Low Level Access

Triggers that come from a module run with the **Low Level Access** setting of the module. The own setting of each trigger does not matter. Low level access unlocks trigger effects that call the AI model or need heavy computing. Examples are running an LLM, image generation, alerts, and similarity checks. When you import a module or a character card that has Low Level Access on, the app asks you to accept first. Enable it only if you need these features.

<!-- src/ts/process/modules.ts (getLabelledModuleTriggers, moduleUpdate); src/ts/process/triggers.ts -->

## Import and export

**Import** accepts these files:

- `.charx`: A character card. The app converts it into a module.
- `.risum`: The legacy binary module format.
- `.json`: A module exported as JSON, a RisuAI lorebook export, a lorebook in the `entries` format of another app, or a RisuAI regex export.
- `.lorebook`.

A module is a duplicate when an installed module has the same name. The app ignores spaces at the start and end of the name, treats upper and lower case as different, and never matches an MCP module. This applies to every import file type. If the name is not a duplicate, the app adds the module without asking, with a new internal id.

For a duplicate, the app asks what to do with the file and names the file in the question. The choices are **Replace**, **Skip**, and **Add anyway**. If you picked several files and more files follow, the app also offers the same three choices as **... for all remaining files**; that answer then applies to every later duplicate in this import. If you close the question with Cancel, Back, or Escape, the app skips the file and writes nothing.

- **Replace**: The imported module takes the place of the installed one. It keeps the position and the internal id of the installed module, so references that use the id stay. The module's own content (its lorebook, regex scripts, triggers and so on) comes from the file; asset paths and the folder text the installed module already had can stay. If the namespace changes, the app tells you after the import, because the namespace controls what **Module Integration** enables.
- **Skip**: The app does not import the file.
- **Add anyway**: The app adds a second module with the same name and a new internal id.

**Export** offers these choices:

- **CharX (Recommended)**: The app saves the module as a `.charx` character card.
- **RisuM (Legacy)**: The binary `.risum` format. The file stores assets separately inside it. The assets get new asset ids when you import the file again.

When you convert a character into a module, the app keeps its description, first message, alternate greetings, and global note replacement as special lorebook entries. If you convert the module back to a character, the app restores them.

<!-- src/ts/process/modules.ts (importModule, exportModule, readModule); src/ts/process/moduleDuplicates.ts; src/ts/interchangeability.ts -->

## MCP modules

An MCP module holds only the address of an MCP (Model Context Protocol) server. When the module is active, the app makes the tools of the server available to the model. You cannot edit or export MCP modules, so the Download and Edit buttons are disabled.

<!-- src/ts/process/modules.ts (getModuleMcpEntries); src/ts/process/mcp/mcp.ts -->

## Notes

- If an asset of a module has the same name as one of the own assets of the character, the app uses the asset of the character. See [[CBS Assets]].
- The app compares asset names without regard to upper and lower case. The editor does not check names, so two assets can have the same name. If several assets with the same name have the same file type, the app uses one of them. If their file types differ, only the assets that have the file type of the first one are used. Assets of all active modules are put together in the order of the modules.
- Large asset modules make saves and backups larger. While the module exists, the cleanup of unused assets never removes assets inside modules.
- A persona that you make from a character or a module keeps an embedded module inside the persona. The app applies that embedded module to chats only if you also installed the same module in **Settings → Modules**.
- Some edits, for example to the lorebook or the triggers of a module, can fail to show in an open chat until the chat view refreshes. If you switch chats or characters, the view refreshes.
