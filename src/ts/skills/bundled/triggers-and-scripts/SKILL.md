---
name: triggers-and-scripts
description: 'Trigger scripts: styles, when they run, manual buttons, variables, Low Level Access.'
---
# Triggers and scripts

A trigger script is a script that runs when a condition is met. It can change chat data, run a command, change variables and more. A character's settings keep it in the Scripts tab (heading "Scripts"), under "Trigger script", below "Regex Script". A module can carry triggers too, and they run together with the character's.

## Three ways to write one

The Scripts tab has a button for each style:

- **V2**: a list of events, each with an effect list. This is the current block editor.
- **Lua**: one Lua script. See the lua-api skill for its functions.
- **V1**: the older list. It is deprecated ("Trigger V1 is deprecated. It might be removed in the future."). Its button shows for an empty or V1 list, and otherwise only while the setting "Show Deprecated Trigger V1" is on.

Choosing another style can discard the current triggers; the app first asks "Changing the trigger type discards the current triggers. Continue?".

## When a trigger runs

A V2 event has a "Trigger on" choice. A V1 trigger has the same choice under the label "Type". The labels and their stored values:

- "On chat send" (`start`)
- "On character's output" (`output`)
- "On user's output" (`input`)
- "Manual trigger only" (`manual`)

V2 also offers "Modify Display" (`display`) and "Modify Request Data" (`request`).

A trigger can have conditions. V1 offers "If Value", "If variable", "If text exists on chat" and "If chat index". A manual trigger runs from a button: write `{{button::Display::TriggerName}}` in a message, or an HTML element with the attribute `risu-trigger="TriggerName"`.

A Lua script has no "Trigger on" choice: the functions it defines decide (`onStart`, `onInput`, `onOutput`, `onButtonClick`).

## Variables

A character's "Default Variables" box (in its Advanced Settings tab) takes one `name=value` per line. A trigger or CBS reads and writes them as chat variables, for example `{{getvar::A}}` and `{{setvar::A::B}}`. If a prompt template and the character define the same default variable, the character's value is used.

## Low Level Access

Features that need heavy computing, such as running the AI model from a trigger, work only when "Low Level Access" is on for the character or module. In the V1 editor, an effect that needs it shows "This trigger requires Low Level Access. Enable it in the advanced settings of the character or module." while it is off. Leave it off unless a script needs it.

## Suggesting trigger changes

Read the scripts with iris-read-triggers first, then suggest with iris-propose-script-edit. The user reads the changed code on a card and ticks a confirmation before Apply works, so keep each suggestion small and exact.

- A row is the whole stored object with four keys: `comment`, `type`, `conditions` (a list) and `effect` (a list). Copy the shapes of conditions and effects from iris-read-triggers; do not invent types or leave out keys. Never send `lowLevelAccess`: the switch is the user's, and it is shown on the card.
- Arguments: `edit` (a list of `{index, trigger}`), `add` (a list of rows), `delete` (a list of indexes) and, for a Lua list, `lua`. At most 5 operations in total, and an index appears once.
- `add` appends at the end of a V1 or V2 list only. Never add to a Lua list, and never suggest a first row or a change of mode: the user picks V1, V2 or Lua in the Scripts tab.
- In a Lua list, row 0 is the code: send it as `lua`, the complete new text. Rows 1 and up are edited or deleted by index. Row 0 of a V2 list is its header and cannot be changed.
- Code elements (`triggerlua`, `triggercode`) and elements of a type you do not know are only kept where they stand; you cannot add one or move one.
- Renaming a V2 event changes its `comment`. Rows that run it by that name (`v2RunTrigger` with that target) must be edited to the new name or deleted on the same card, or the suggestion is refused.
