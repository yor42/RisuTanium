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
5. **Through a persona** (new settings screen only): A persona can carry its own set of modules. They are on in every chat that uses the persona. See [Persona module sets](#persona-module-sets).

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

## Module presets

A module preset is a named list of modules. When you apply a preset, the app turns on exactly the modules of the list and turns off all other modules in the global list (the list that the globe button of **Settings → Modules** changes). A preset does not touch the modules that you enabled for a chat or a character. Presets are a RisuTanium feature, and they are separate from Loadouts.

Open **Settings → Modules** and expand **Module presets**. It is collapsed at first. The panel says "No presets saved." until you save one. It has these controls:

- **Save enabled modules as preset**: Asks for a **Preset name**, then saves the modules that are enabled globally now. If a preset with that name exists (upper and lower case do not matter), the app asks "Replace the modules in "name" with the enabled modules?". If you accept, the preset keeps its stored name and its place in the list and gets the new modules.
- **Apply** (play icon): Replaces the globally enabled modules with the modules of the preset. The app shows "Applied "name"" with an **Undo** button. Undo restores the previous modules. If you changed the enabled modules after the apply, Undo refuses with "The enabled modules changed since, so nothing was restored." If the enabled modules already equal the preset, the app only says ""name" is already applied".
- **Rename** (pen icon): Asks for a **New preset name**. A default that named the preset follows the new name.
- **Delete** (trash icon): Asks you to accept first. If the preset is the phone default, the PC default, or both, the question says that the default will be cleared.
- **Phone default** and **PC default**: Two lists that appear when at least one preset exists. Choose a preset, or **None**.

A preset stores module references, not copies. A reference matches a module by its internal id or by its non-empty **Namespace**, like the references of **Module Integration** (see [Enabling a module](#enabling-a-module)). When you apply a preset, the app turns on only the modules that exist. The app then adds ". 1 module is not installed." or ". N modules are not installed." to its message. The preset keeps the references of the missing modules, so they work again when you install those modules. A module that you import again from a file gets a new internal id. Without a namespace, a preset does not recognise it.

A preset name has 1 to 50 characters. The app turns control characters into spaces, removes spaces at the start and end, and cuts a longer name to 50 characters. You can save up to 100 presets ("You can save up to 100 presets.") and a preset holds up to 2000 modules ("A preset holds up to 2000 modules."). An empty name gives "Enter a name.".

### Phone default and PC default

When the app starts, the default for the device replaces the globally enabled modules with the modules of that preset. The **Phone default** is used where the user agent of the browser or WebView names Android, iPhone, iPad, iPod, or webOS. The **PC default** is used everywhere else. A device with no default for its kind changes nothing. If a default names a preset that is gone, the app changes nothing. The panel shows this hint: "When the app starts, the phone or PC default turns on its modules and turns off all others. Changes you make after that last until you close and reopen the app."

The app applies the default only on a real start of the app:

- A page reload does not apply it.
- On Android, an app that the system restores from its saved state, or that starts again after the WebView process ended, does not apply it.
- On desktop, a restart that the app itself makes (after a backup restore or an update) does not apply it.
- A page that cannot save (read-only) does not apply it.
- When the app cannot tell whether the start is real, it does not apply the default.

On one Samsung Galaxy Note 9, a start after Force stop, and a start from Recents after leaving the app with Back twice, applied the default. A start from Recents after the system killed the app in the background did not apply it (observed on one device; see the source note).

Deleting a preset that is a default clears that default. Renaming a preset moves the default to the new name. On a hosted server profile that several devices share, the device that starts last is expected to set the shared module list (not verified on a hosted profile; this follows a handoff record).

The app saves presets in the fork-only field `risutaniumModulePresets`. A `.bin` backup and a full `.rtb` backup carry it. A settings-only `.rtb` leaves it out. If the saved value has a shape that this version cannot read, the panel shows "Saved presets can't be read by this version. They are left unchanged." and the app never overwrites it. Upstream RisuAI does not use this field. A `.bin` carries it as an unknown root key (not verified: whether upstream keeps it when it exports the file again).

<!-- src/ts/process/modulePresets.ts (MODULE_PRESET_MAX, MODULE_PRESET_REFS_MAX, savePreset, renamePreset, deletePreset, applyModulePreset, installedRefs, bootModulePresetResult); src/ts/process/modulePresetUndo.ts; src/ts/process/modulePresetLaunch.ts; src/ts/bootstrap.ts (runBootModulePreset); src/ts/platform.ts (isMobile); src/lib/Setting/Pages/Module/ModulePresetPanel.svelte; src/ts/drive/rtb/settingsFields.ts; src/ts/plugins/pluginMeta.ts (isAlias, normaliseAlias); Agents/stages/1682/STAGE_HANDOFF_S2.md; Agents/Findings-2026-12-15-1682-device-rows.md (S2-1 to S2-5) -->

## Persona module sets

A persona module set is a list of modules that is tied to one persona. The modules are on in every chat that uses the persona, in addition to the modules that are already on. A set never turns a module off. This is not the embedded module of a persona that you make from a character or a module (see Notes): an embedded module is a copy inside the persona, and a set only refers to installed modules.

The editor is in the new settings screen only (**New Settings screen (preview)**). Open **Settings → Personas**, choose a persona, and find the **Modules** section at the end of the persona editor. It is collapsed at first, and its header shows how many installed modules the set turns on, for example "3 on". The section shows this hint: "Checked modules turn on in every chat that uses this persona, on top of the modules already on." It has one checkbox for each installed module. From 8 installed modules on, a **Search modules** field appears. If the set names modules that are not installed, the section says "1 module in this set isn't installed." or "N modules in this set aren't installed.". The classic persona page has no such section.

A set holds up to 2000 modules ("A persona can turn on up to 2000 modules."). A reference matches a module by internal id or by its non-empty **Namespace**. If you uncheck a module, the app removes every reference of the set that equals the id or the namespace of that module.

Which persona a chat uses for this:

- The persona that is bound to the chat, if some persona has that id.
- Otherwise the selected persona. This also holds when no chat is open, when the chat has no bound persona, and when the bound persona no longer exists.
- A bound persona that exists but has no set gives no modules. The chat does not fall back to the selected persona then.

The set joins the other module sources in the order of the module list, like the other sources (see [Order](#order)).

More details:

- **Duplicate** on a persona also copies its set to the copy. If the copy cannot be made (the saved value is unreadable, or the persona has no set), the duplicate is still made.
- When you delete a persona, its set stays in the save as an inert entry. If a persona with the same id appears again, the set applies again. Undo of the deletion therefore makes it apply again.
- After a `.bin` round trip through upstream, upstream may give a persona whose image changed a new id, and the set then no longer applies to that persona (not verified: this follows a handoff record of upstream behaviour, not a test).
- If the saved value has a shape that this version cannot read, the section says "Persona module sets can't be read by this version. They are left unchanged." The app never overwrites it.
- A failed change shows "Couldn't change this persona's modules.".
- A persona switch while a message is being sent can make that send fail with the existing text for a module that did not load, as a switch of a global module can (not verified: this follows a handoff record, the send path was not traced).

The app saves the sets in the fork-only field `risutaniumPersonaModules`, keyed by persona id. A `.bin` backup and a full `.rtb` backup carry it. A settings-only `.rtb` leaves it out. If you edit the sets of different personas on two devices before they sync, the app parks one conflict for the whole field.

<!-- src/ts/process/personaModuleSets.ts (modulePersonaIdOf, setPersonaModule, copyPersonaModuleSet, notInstalledCount, PERSONA_SET_REFS_MAX); src/ts/process/moduleRefs.ts (referencedModuleIds, personaSet); src/lib/SettingsShell/persona/PersonaModuleSection.svelte; src/lib/SettingsShell/PersonasShellPage.svelte; src/ts/drive/rtb/settingsFields.ts; Agents/stages/1682/STAGE_HANDOFF_S3.md; Agents/Findings-2026-12-15-1682-device-rows.md (P3-1 to P3-3) -->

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

A toggle can start with a default, written as a fifth field. `key=Label===1` starts a checkbox on. `key=Label=select=Calm,Angry=Angry` starts a choice on **Angry**; the default must be the exact text of one option. Any other default, and a default on a text toggle, is ignored. Until you change the toggle, chats and prompts use the default. Without a default, a checkbox or choice reads `0` and a text toggle reads empty, as in upstream RisuAI. **Reset** on a checkbox or choice removes your value, so the toggle follows the default again; on a text toggle it empties the text. Plugins and loadouts see only the value you saved, not the default.

Defaults are a RisuTanium feature. Upstream RisuAI ignores the fifth field, so there the toggle starts off, a choice shows its first option, and prompts read `0`.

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

## Import from the module manager plugin

The community plugin `module-manager` keeps its own presets, persona module sets, hidden modules and asset folders in its plugin data. RisuTanium can copy this data into its own features: [Module presets](#module-presets), [Persona module sets](#persona-module-sets), module rows, and asset folders. The import only reads the plugin data. It never changes or deletes it. The readers follow the data shapes of module-manager version 2.2.3, which were read from its code (not verified: other versions of the plugin).

### Where it is

- **The offer**: In the new settings screen (**New Settings screen (preview)**), open **Settings → Extensions → Modules**. If the import would write something, a box appears above the search field. Its text reads, for example, "Module Manager has 2 presets, 2 persona module sets, 3 hidden modules, folders for 1 module to import." The box has the buttons **Import** and **Not now**. The classic **Settings → Modules** page shows no offer.
- **The Data page**: The row **Import plugin data** in the new settings screen runs all plugin imports, including this one.

The offer is hidden in these cases:

- The page cannot save. The Data row then says "Saving is off on this page, so plugin data can't be imported."
- An import or an undo is running.
- You pressed **Not now**, or an import already finished and marked itself done. After that the offer does not come back. Undo of an import brings it back (observed on a Note 9).
- The plugin has nothing that the import would write now. The counts in the text are what the import would write now, not what the plugin holds.

If an import is already running when you press **Import**, the app says "An import is already running."

### What the import takes

The import looks for the first plugin whose own name is exactly `module-manager`.

| Plugin data | What the app does |
|---|---|
| Presets (`global_presets`) | Each preset becomes a [module preset](#module-presets) with the modules that are on globally in it. A preset can be a list of entries with `id`, `enabled` and `globalEnabled`, or an object with `moduleStates` and `globalEnabledIds`. A preset with an empty list is skipped. A preset name that is empty or longer than 50 characters is refused. The app reads up to 1000 presets. A preset with more than 20000 entries is skipped. |
| Device defaults (`defaultMobile`, `defaultDesktop`) | Both are copied only when both are text, a preset of that name was imported in this run, and your own default of that kind is not set. The report says "This applies at the next start." |
| Persona module sets (`persona_modules`) | A persona id with a list of module ids becomes a [persona module set](#persona-module-sets). It is imported only for a persona that exists in this app and has no set yet. An empty list is not a set. The key is matched against the persona id. |
| Hidden modules (`__mm_disabledModules__`) | Each hidden module becomes a new row in **Settings → Modules**, with its content, without its own enabled flag. The app reads up to 2000 hidden modules. If the module list already holds a module with that internal id, the module is not imported. When the app adds the row, its id also leaves the globally enabled list. A hidden module with **Low Level Access** is not imported when something already names it: a character, chat or persona module set that is loaded (archived characters are not read), a phone or PC default preset, **Module Integration**, or a globally enabled entry equal to its namespace. |
| Asset folders (`__mmAssetFolders__` on the module bodies) | The folders of the modules that the app holds, and of the imported hidden modules, are created as asset folders of that module. A folder whose assets are already in folders or missing is not created. A nested folder is written as one name with ` / `, for example "Parent / Child". |

If something in your app has the same name or key as the imported item, your own value stays. A preset whose name equals a stored name, upper and lower case aside, is not imported again. A persona that has a set keeps it. A default that you already set stays.

### Report and errors

When the import ends, the app shows one notice with these lines, where each applies:

- "Imported 2 presets, 2 persona module sets, 3 hidden modules." and the folder counts as "Imported 0 memos, 0 thumbnails and 4 folders."
- `"Alpha" set as the phone default. "Night" set as the PC default. This applies at the next start.`
- "Kept your own value for N items."
- "Skipped: " with the reasons and counts: "preset name not allowed", "preset has no modules", "preset list is full", "too many modules", "persona not found", "default preset not copied", "low-level module already in use", "saved presets can't be read", "saved persona module sets can't be read", "plugin data can't be read", "folder data can't be read" and others of the common plugin-import list.
- "Not imported because they would turn on right away with low-level access: " and the module names.
- "N imported modules are named by a character, chat or persona module set and will now switch on there." and "Archived characters weren't checked for these modules."
- "If the plugin is still on, it may overwrite these changes. Turn it off."

An import can stop early with one of these notices. What was imported stays in all cases.

- "Saving didn't confirm, so the import stopped. What was imported stays in this session. Run it again later."
- "Another module is blocking saves, so the import stopped. Fix that module, then run the import again."
- "The import paused to save memory. Run it again to continue."
- "Import canceled. What was imported is kept."

A stop or a transient skip keeps the offer open, so you can run the import again. The app marks the import as done only after the saves are confirmed.

### Undo

The notice has an **Undo** button. Undo removes the presets, persona sets and hidden modules that the import added, and clears the defaults that it set. It removes an item only if you have not changed it since. Otherwise the item stays and the app names it ("Not undone: "). Undo reports "Undoing the import..." and then "Import undone." The module-manager plugin itself stays as it was. On a Note 9 the toast with the **Undo** button stayed for about 1.5 seconds (observed; see the source note).

### Limits

- While module-manager is still on, or after you export a `.bin` for upstream, module-manager lists an imported hidden module a second time (reported in a handoff, not verified against the plugin). Turn the plugin off after the import.
- Archived characters are not checked when the app counts the imported modules that something already names.
- A hidden module's own AssetGod folder data is not imported in the same run. A later run of **Import plugin data** imports it.
- Two pages on one hosted profile that import before they sync park a conflict on the second save. No duplicate row is created (not verified on a hosted profile; this follows a handoff record).
- The Note 9 test did not read back the module lists of a preset or the folder names "Parent / Child" (not verified on a device; unit tests cover them).

<!-- src/ts/pluginImport/moduleManager.ts (readGlobalPresets, readPersonaModules, readHiddenModules, readModuleManagerFolders, MM_* limits); src/ts/pluginImport/offer.ts (moduleManagerOfferState, importModuleManager); src/ts/pluginImport/run.ts (moduleManagerPhase, importHiddenRows, describeRun); src/ts/pluginImport/undo.ts; src/ts/process/modulePresets.ts (planFrom, importModulePresets); src/ts/process/personaModuleSets.ts (planFrom, importPersonaModuleSets); src/lib/Setting/Pages/Module/ModuleImportOffer.svelte; src/lib/Setting/Pages/Module/ModuleSettings.svelte (importOffer); src/lib/SettingsShell/SettingsShellPage.svelte; src/lib/SettingsShell/data/DataPluginImportRow.svelte; src/lang/en.ts (pluginImport*); Agents/stages/1682/STAGE_HANDOFF_S4.md; Agents/Findings-2026-12-15-1682-s4-device-rows.md -->

## MCP modules

An MCP module holds only the address of an MCP (Model Context Protocol) server. When the module is active, the app makes the tools of the server available to the model. You cannot edit or export MCP modules, so the Download and Edit buttons are disabled.

The address can name a local program instead (a `stdio:` address). The desktop app, and a Node server page whose server sets `RISU_MCP_PROGRAMS=1`, ask before they first start it; the Android app cannot start programs. A program other than `node`, `npm`, `npx`, `uvx` and `docker` must first be added in Advanced Settings, "Own programs". See `server/node/readme.md`, "MCP programs".

<!-- src/ts/process/modules.ts (getModuleMcpEntries); src/ts/process/mcp/mcp.ts, stdioSpawn.ts, stdioApproval.ts; server/node/mcpPrograms.cjs -->

## Notes

- If an asset of a module has the same name as one of the own assets of the character, the app uses the asset of the character. See [[CBS Assets]].
- The app compares asset names without regard to upper and lower case. The editor does not check names, so two assets can have the same name. If several assets with the same name have the same file type, the app uses one of them. If their file types differ, only the assets that have the file type of the first one are used. Assets of all active modules are put together in the order of the modules.
- Large asset modules make saves and backups larger. While the module exists, the cleanup of unused assets never removes assets inside modules.
- A persona that you make from a character or a module keeps an embedded module inside the persona. The app applies that embedded module to chats only if you also installed the same module in **Settings → Modules**.
- Some edits, for example to the lorebook or the triggers of a module, can fail to show in an open chat until the chat view refreshes. If you switch chats or characters, the view refreshes.
