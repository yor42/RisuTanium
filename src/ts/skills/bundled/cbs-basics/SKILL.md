---
name: cbs-basics
description: 'CBS template syntax: {{ }} calls, variables (setvar/getvar), #if/#when/#each blocks, #func, escaping, when variable writes run. Not for the function list (cbs-functions), Lua or trigger scripts.'
---
# CBS basics

CBS (Curly Braced Syntax) is the templating language of RisuTanium. It can be used in nearly every text field that reaches a chat: description, personality, scenario, example dialogue, first message, main prompt, jailbreak, global note, author's note, lorebook entries, regex script text and the chat messages themselves. The same parser runs when text is shown and when it is sent to the model.

## Calling a function

A call is the function name in double braces, such as `{{char}}`, followed by its arguments, such as `{{random::a::b}}`. Arguments are separated by `::`. Use `::` throughout one call; mixing `:` and `::` in one call does not work as expected.

```
{{char}} greets {{user}}.
{{getvar::mood}}
{{random::red::green::blue}}
{{calc::2 + 3}}
```

Rules:

- Names ignore case, spaces, underscores and hyphens, so `{{not_equal}}`, `{{NotEqual}}` and `{{not-equal}}` are the same function.
- Calls nest: `{{calc::9 + {{getvar::a}} + 1}}`.
- A tag that matches no function is left in the text as it was written, with no error. A misspelled name therefore shows up literally.
- `{{? 1+1}}` is a short form of `calc` and needs a space after the question mark.
- `<char>`, `<user>` and `<bot>` still work, but write `{{char}}`, `{{user}}` and `{{bot}}`.

## Common functions

- `{{char}}`: the character's name (the group name in a group chat). `{{user}}`: the user's name.
- `{{description}}`, `{{personality}}`, `{{scenario}}`, `{{exampledialogue}}`, `{{persona}}`, `{{mainprompt}}`, `{{jb}}`, `{{globalnote}}`, `{{authornote}}`: the text of that field.
- `{{lorebook}}`: the lorebook entries that are active now. `{{history}}`: the chat history.
- `{{getvar::name}}` reads a chat variable and gives `null` when it was never set. `{{setvar::name::value}}`, `{{addvar::name::number}}` and `{{setdefaultvar::name::value}}` write one. Writes take effect only while the prompt for a reply is built; a screen redraw does not repeat them.
- `{{getglobalvar::name}}` reads a variable shared by all chats.
- `{{tempvar::name}}` and `{{settempvar::name::value}}` hold a value for one parsing run only.
- `{{random::a::b::c}}` picks one of its arguments. `{{calc::expression}}` evaluates arithmetic; inside it `$name` is a chat variable and `@name` a global one, read as numbers.

All variables are text. `{{addvar}}` on a non-numeric value gives `NaN`.

## Blocks

A block wraps text and opens with `{{#name ...}}`. Close it with the matching `{{/name}}` or with `{{/}}`. Blocks nest.

`{{#when}}` keeps its text when the condition is true (`1` or `true`) and drops it otherwise. `{{:else}}` is the false branch; in a multi-line block it must stand alone on its own line.

```
{{#when::var::angry}}
{{char}} frowns.
{{:else}}
{{char}} smiles.
{{/when}}
```

Operators need `::` throughout: `not::A`, `A::and::B`, `A::or::B`, `A::is::B`, `A::isnot::B`, `A::>::B`, `A::<::B`, `var::name` (chat variable is true), `toggle::name`, `A::vis::B` (variable `A` equals `B`). Chains are read from right to left, so test long chains before relying on them.

`{{#when::keep::...}}` keeps all whitespace exactly; by default the block trims the edges and the start of each line. `{{#if}}` is the older form: no operators and no `{{:else}}`.

`{{#each}}` repeats its body for each item of an array, which is given as JSON, and `{{slot::name}}` is the current item:

```
{{#each [1, 2, 3] as n}}{{slot::n}} {{/each}}
```

`{{#func name arg}}...{{/func}}` stores a snippet that `{{call::name::value}}` runs later, with `{{arg::0}}` replaced by the first value.

## Writing the characters `{ } ( ) < > :`

Use `{{decbo}}` for `{`, `{{decbc}}` for `}`, `{{bo}}` for two opening braces, `{{bc}}` for two closing braces, `{{debo}}` and `{{debc}}` for parentheses, `{{br}}` for a new line. To keep a whole stretch literal, put it inside `{{#escape}}...{{/escape}}`; `{{#puredisplay}}...{{/puredisplay}}` shows its content unparsed.

Nesting is limited to 20 levels of calls; past that the result is the text `ERROR: Call stack limit reached`.
