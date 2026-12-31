---
name: modules
description: 'Modules: how they turn on (id, namespace), merge order, Low Level Access, toggles, assets, background HTML, Apply Module, import duplicates. Not for the scripts or lore inside a module.'
---
# Modules

A module is a shared bundle that many characters and chats can turn on. It holds lorebook entries, regex scripts, trigger scripts, assets, a Namespace, custom toggles, background HTML, and the flags "Low Level Access" and hide icon.

## When a module is on

A module is on when its id, or its non-empty namespace, appears in any one of these:

- the global list of enabled modules
- the chat's module list
- the character's module list
- the "Module integration" text (names separated by commas; each piece is trimmed)

A namespace works in every one of these lists, not only in "Module integration". An empty namespace never matches.

The id of the module embedded in the persona turns on an installed module with that id. The embedded module's own content is not merged.

Active modules keep the order of the installed list, not the order they were turned on. A module named twice counts once.

## How active modules merge

All active modules join the character's own content:

- Regex scripts: preset, then character, then modules. For the translation display only: preset, then modules, then character.
- Trigger scripts: the character's first, then the modules'.
- Lorebook: the character's lore, then the chat's lore, then the modules'.
- Assets: the character's assets win a name clash. A module only adds names the character lacks.
- Background HTML: the background HTML of every active module is joined.
- Hide icon: on if any active module sets it.

## Low Level Access

Button, form and trigger runs use the flag of the script's owner. A module's triggers use the module's own "Low Level Access" checkbox and ignore the flag on the trigger itself. A module's Lua that needs low level functions therefore needs the checkbox on the module.

A character's own Lua that handles edit events (input, output, display) never gets Low Level Access, whatever the character's checkbox says. A module's edit-event Lua uses the module checkbox.

## Namespace in CBS

- `{{moduleenabled::ns}}` gives 1 when an active module has exactly that namespace (case matters), else 0.
- `{{moduleassetlist::ns}}` gives that module's asset names as a JSON array. It gives empty text when no active module matches.

## Toggles

A module's toggle text has one row per toggle: `key=Label=type=options=default`. The types are select (options separated by commas), text, textarea, group, groupEnd, divider and caption. A row with no type is a checkbox. The toggle text of all active modules is joined.

Read a toggle with `{{getglobalvar::toggle_key}}`, or branch on it with `{{#when::toggle::key}}`.

- A checkbox reads 1 when on.
- A select reads the position of the chosen option, counting from 0. It does not read the option's text.
- The default is the fifth field. For a checkbox only the exact text 1 means on. For a select it is the exact option text (case matters). Other types ignore it.
- When two rows define the same key, the first row decides.
- A toggle nobody has set reads its default. With no default a checkbox or select reads 0 and a text or textarea reads empty.

## Apply Module

The button in the character editor copies the module's lorebook entries, regex scripts and trigger scripts into the open character. It does not copy assets, namespace, toggles, background HTML or flags. It does not turn the module on. Applying twice makes duplicates. It does nothing for a group.

## Import duplicates

When you import module files from the Modules screen and a module has the same name as an installed module (names are trimmed, and case matters), the app asks: Replace, Skip or Add anyway. With several files, "all remaining" choices are offered too. Replace keeps the installed id and its place in the list. Closing the question skips the import. With no duplicate, the module is added without a question. Installed MCP modules are not compared.

## Not covered here

Module file types, MCP buttons, asset name case, CharX or RisuM export and convert-to-character are not described in this skill. Say so instead of guessing.
