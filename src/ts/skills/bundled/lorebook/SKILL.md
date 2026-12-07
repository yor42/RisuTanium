---
name: lorebook
description: 'Lorebook entries: activation keys, regex keys, recursion, budget, @@ decorators, always active. Not for regex scripts or trigger scripts.'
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
- `@@end`: the same as `@@depth 0`, the very end of the prompt.
- `@@is_greeting N`: the entry activates only when the chat's first message is greeting number N (0 is the character's First Message, 1 the first alternate greeting).
- `@@additional_keys a, b`: more keys; the entry also needs ANY one of them to match. `@@exclude_keys a, b`: the entry does not activate when any of these matches.
- `@@exclude_keys_all a, b`: without Use Regex, the entry is excluded only when every listed key is found in each scanned message. With Use Regex on, one match already excludes it.
- `@@match_full_word` and `@@match_partial_word`: whole-word or partial matching for this entry.
- `@@activate` and `@@dont_activate`: force the entry on or off.
- `@@keep_activate_after_match`: once the entry has matched, it stays active on every later turn of that chat. `@@dont_activate_after_match`: once matched, it stays off for the rest of that chat.
- `@@probability N`: the entry activates with a chance of N percent.
- `@@priority N`: the entry's priority; `@@ignore_on_max_context` gives it the lowest.
- `@@recursive` and `@@unrecursive`: let this entry's text be scanned by other entries, or not. `@@no_recursive_search`: this entry matches only chat messages, never other entries' text.
- `@@inject_lore Name`: merge this entry's text into the entry named Name (appended). `@@inject_at Target`: merge it into a prompt template block instead. `@@inject_prepend` puts it before the target's text, and `@@inject_replace text` swaps that literal text in the target for this entry's. The target is looked up after the budget cut; with no target present the injector is dropped.
- `@@disable_ui_prompt system_prompt` or `post_history_instructions`: while this entry is sent, that built-in prompt part is left out.

Always give the argument. A missing or unusable number or value is skipped for the depth, role, scan_depth and activate_only decorators, but `@@position` without an argument raises an error, and `@@probability` or `@@priority` without a number gives an unusable value.

## How activation runs

- Recursion: after an entry activates, its text can activate other entries, and the scan repeats until nothing new activates. "Recursive Scanning" in the lorebook settings sets this for the character (on by default); `@@recursive` and `@@unrecursive` override it for one entry.
- An entry with no key and Always Active off is skipped before its decorators run, so `@@activate` cannot save it. Give it a key or turn Always Active on.
- `@@probability` is rolled again on every scan pass. Recursion adds passes, so a recursive chain raises the real chance above N percent.
- Full-word matching treats a letter of any language as a word character. "SillyTavern-style Word Boundaries" limits words to English letters, digits and `_`. "Word-start Matching for Korean, Japanese and Chinese Keys" makes such a partial-word key match only at the start of a word.

## Token budget

The budget counts the text after CBS has been evaluated, which is what the model sees. Entries are taken in priority order. An entry that does not fit is skipped, and a later, smaller entry can still go in.
