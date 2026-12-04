---
name: lorebook
description: 'Lorebook entries: keys, fields, scan limits and @@ decorators.'
---
# Lorebook

A lorebook is a user-made dictionary for the model. The model sees an entry only when one of its activation keys appears in the context.

## Where lorebooks live

A character's settings have a "Lorebook" tab. A lorebook applies at one of three levels: "Character Lorebook applies to all chats in the character", "Group Lorebook applies to all chats in the group", "Chat Lorebook only applies to the current chat".

## An entry's fields

- "Activation keys": comma-separated. One of them in the scanned messages activates the entry.
- "Selective" with a second key: when it is on and the second key is filled, both key lists must match. The second key field shows only while Selective is on, and the editor hides Selective while Use Regex is on.
- "Use Regex": a key written as `/pattern/flags` is a regular expression; a comma inside the slashes belongs to the pattern. Without it, keys are plain text.
- "Case Sensitive": plain keys must match the letter case.
- "Always Active": the entry needs no key match. While it is on, the editor hides the key fields, Use Regex and Case Sensitive.
- "Insertion Order": a higher number affects the model more and is less likely to be cut when many entries activate.

Two settings bound the work: "Lorebook Search Depth" (how many recent messages are scanned) and "Lorebook Max Tokens" (the budget for activated entries).

## Decorators

An entry's text may start with lines of the form `@@name argument`. They change how the entry works:

- `@@depth N` and `@@reverse_depth N`: place the entry at depth N.
- `@@role user|assistant|system`: the role the entry is sent as.
- `@@position after_desc|before_desc|personality|scenario`: where the entry goes (a name starting with `pt_` also works).
- `@@scan_depth N`: scan N recent messages for this entry (N of 0 or more).
- `@@activate_only_after N`: the entry cannot activate while the chat length is below N. The chat length counts the first message too.
- `@@activate_only_every N`: the entry can activate only when the chat length divides evenly by N.
- `@@additional_keys a, b`: more keys that must also match. `@@exclude_keys a, b`: the entry does not activate when these match.
- `@@match_full_word` and `@@match_partial_word`: whole-word or partial matching for this entry.
- `@@activate` and `@@dont_activate`: force the entry on or off.
- `@@probability N`: the entry activates with a chance of N percent.
- `@@priority N`: the entry's priority; `@@ignore_on_max_context` gives it the lowest.

Always give the argument. A missing or unusable number or value is skipped for the depth, role, scan_depth and activate_only decorators, but `@@position` without an argument raises an error, and `@@probability` or `@@priority` without a number gives an unusable value.
