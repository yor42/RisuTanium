# Settings: Plugin

This page belongs to [[Settings]]. To open it, go to **Settings → Plugin**. To learn how to write a plugin, see [[Plugin Docs]].

## Plugin list

The list shows one row for each installed plugin. Click the header of a row to expand or collapse its list of arguments.

| Element | Shown when | What it does |
|---|---|---|
| "Hot" badge | The plugin is hot-reloading now. | Shows a status only. |
| Version-2 warning icon | The plugin declares API version 2. | Opens a warning that explains the version gap. |
| Custom link icon(s) | The plugin declares one or more `customLink` entries with an http(s) URL. | Opens that link in a new tab. |
| Update-available icon | The plugin has an `updateURL`, and a check finds a newer version. | Asks you to accept, then updates the plugin. |
| Enable/disable (power icon) | Always. | Turns the plugin on or off and reloads the plugins. It is disabled for a V2.1 plugin, which never runs. |
| Remove (trash icon) | Always. | Asks you to accept, then removes the plugin. If the plugin was the selected plugin provider, the app also clears that selection. |

<!-- src/lib/Setting/Pages/PluginSettings.svelte:35-130 -->

## Version 1 and 2.1 plugins

For a V1 or V2.1 plugin, the page shows a fixed warning instead of an argument editor: "This plugin uses API V1, which is not compatible with this version of RisuTanium. Update the plugin to API V3." (or "API V2.1"). You cannot edit the arguments of these plugins on this page. A V2.1 plugin does not run. Its data stays in your save.
<!-- src/lib/Setting/Pages/PluginSettings.svelte:135-140 -->

## Argument editor (V2/V3 plugins)

For a V2 or V3 plugin, the page shows one control for each declared argument. The control depends on the type of the argument. The page skips arguments whose names start with `hidden_`.

| Argument shape | Control shown |
|---|---|
| An array value | Select dropdown |
| `"string"` type | Text field, textarea, or group of radio buttons |
| `"int"` type | Number field, checkbox, or group of radio buttons |

If the plugin marks an argument, the page shows a divider line before it. The plugin supplies the radio buttons as a list of `label|value` pairs. A comma separates the pairs, and a pipe separates the label from the value in each pair.
<!-- src/lib/Setting/Pages/PluginSettings.svelte:142-240 -->

## Adding plugins

| Control | What it does |
|---|---|
| "+" | Opens the plugin import dialog. |
| Code icon (menu) | Opens a menu with three choices. "Import plugin with hot reload" loads the files of the plugin with hot reload on. This helps while you develop a plugin. "Download plugin template" downloads an archive of a starter plugin project. Cancel closes the menu. |

<!-- src/lib/Setting/Pages/PluginSettings.svelte:246-276 -->

## Order and display names

RisuTanium lets you put the plugins in an order and give each plugin a display name. Both are RisuTanium features. The controls are on the Plugins page of the new settings screen (**New Settings screen (preview)**, **Settings → Extensions → Plugins**). The classic **Settings → Plugin** page above shows the display names in its rows, but it has no control to rename or move a plugin.

### Arrange

- **Arrange**: A button above the list. It shows when two or more plugins are installed. While you arrange, it reads **Done**.
- While you arrange, each row shows only two buttons, **Move {name} up** and **Move {name} down**. A button is disabled at the end of the list where it cannot move. The page shows this note: "This order is the list order and the order plugins start in. A new order applies the next time plugins load, for example when the app starts."
- A move changes the order of the stored plugin list by one place. It does not restart or reload any plugin, so a running plugin and a reply in progress are not interrupted.

The stored order is the list order and the start order. It is not the order in which the plugin hooks run: hooks run in the order that their registrations reach the app (not verified by a test: the test harness has no hook runtime; the page makes no claim about hook order).

### Display names

- **Rename {name}** (pen icon on a row, not shown while you arrange): Asks "Display name for "{name}". Leave it empty to show the original name." An empty answer removes the display name.
- A display name has 1 to 50 characters. The app turns control characters into spaces, removes direction-control characters, removes spaces at the start and end, and cuts a longer name to 50 characters.
- The row title shows the display name. If it differs from the real name, the real name appears below it in smaller text. Lists show the display name. Questions about the code of a plugin, such as the permission questions, the question at start about a plugin that was loading when the app closed, and the install, update and write questions, keep the real name of the plugin.
- When you remove a plugin, the app removes its display name with it. If you press **Undo** in the toast, the app puts the display name back, unless you set another display name for that name meanwhile.

The app saves display names in the fork-only field `risutaniumPluginMeta`, by the real name of the plugin. A `.bin` backup and a full `.rtb` backup carry it. A settings-only `.rtb` leaves it out. If the saved value has a shape that this version cannot read, the app says "Saved plugin display names are in a format this version can't edit. Nothing was changed." and does not change the value.

### Import of display names from Plugin Manager

If the Plugin Manager plugin keeps display names, the Plugins page shows a box: "Plugin Manager has N display names to import." with the buttons **Import** and **Not now**. The import reads only the `alias` of each plugin entry and writes it into the display names of RisuTanium. Your own display name always wins. The `displayOrder` of Plugin Manager is not imported. A name that is longer than 50 characters is cut, and the notice says "N display names were cut to 50 characters." The import runs together with the other plugin imports in the row **Import plugin data** (see [[Modules]] for the import from Module Manager).

<!-- src/lib/SettingsShell/PluginsShellPage.svelte; src/lib/SettingsShell/plugins/PluginRow.svelte; src/ts/plugins/pluginOrder.ts (movePlugin); src/ts/plugins/pluginMeta.ts (ALIAS_MAX, normaliseAlias, setPluginAlias, takeAlias, restoreAlias); src/ts/pluginImport/pluginManager.ts; src/lib/Setting/Pages/PluginSettings.svelte (pluginLabel); src/ts/drive/rtb/settingsFields.ts; src/lang/en.ts (pluginsPage, pluginImportOfferPluginManager); Agents/stages/1682/STAGE_HANDOFF.md -->
