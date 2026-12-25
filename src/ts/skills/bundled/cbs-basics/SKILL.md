---
name: cbs-basics
description: 'CBS template syntax: {{ }} calls, variables (setvar/getvar), #if/#when/#each blocks, #func, escaping, when variable writes run. Not for the function list (cbs-functions), Lua or trigger scripts.'
---
# CBS basics

CBS (Curly Braced Syntax) is the templating language of RisuTanium. It works in character fields, prompts, notes, lorebook entries, regex script text and chat messages. Which tags act depends on where the text is (see When variable writes run).

## Calling a function

A call is the function name in double braces, such as `{{char}}`, followed by its arguments, such as `{{random::a::b}}`. Arguments are separated by `::`. Use `::` throughout one call; mixing `:` and `::` in one call does not work as expected.

```
{{char}} greets {{user}}.
{{getvar::mood}}
{{random::red::green::blue}}
```

Rules:

- Names ignore case, spaces, underscores and hyphens, so `{{not_equal}}`, `{{NotEqual}}` and `{{not-equal}}` are the same function.
- Calls nest: `{{calc::9 + {{getvar::a}} + 1}}`.
- A tag that matches no function is left in the text as it was written, with no error. A misspelled name therefore shows up literally.
- `{{? 1+1}}` is a short form of `calc` and needs a space after the question mark.

## Common functions

- `{{char}}`: the character's name (the group name in a group chat). `{{user}}`: the user's name.
- `{{description}}`, `{{personality}}` and `{{scenario}}`: the text of that field; the other field names are in cbs-functions.
- `{{lorebook}}`: the lorebook entries that are active now. `{{history}}`: the chat history.
- `{{getvar::name}}` reads a chat variable. `{{setvar::name::value}}`, `{{addvar::name::number}}` and `{{setdefaultvar::name::value}}` write one.
- `{{getglobalvar::name}}` reads a variable shared by all chats. An unset variable reads as the text `null`, not empty.
- `{{tempvar::name}}` and `{{settempvar::name::value}}` hold a value for one parsing run only.
- `{{random::a::b::c}}` picks one of its arguments. `{{calc::expression}}` evaluates arithmetic; inside it `$name` is a chat variable and `@name` a global one, read as numbers.
- `{{date::FMT::N}}` and `time` take N in unix milliseconds (`{{unixtime}}` gives seconds); 0 or text means now. The legacy parser takes seconds.

All variables are text. `{{addvar}}` on a non-numeric value gives `NaN`.

## When variable writes run

`setvar`, `addvar` and `setdefaultvar` write only in chat message text when the app expands the messages for a reply, in the Studio preview, and where a plugin passes `runVar`. The expansion replaces the stored message text with its result, so a write runs once and a `getvar` in a message is frozen then. In a description, prompt field or lorebook entry the write does nothing and the tag stays in the text. While a message is only displayed, the tag is removed and nothing is written.

## Blocks

A block wraps text and opens with `{{#name ...}}`. Close it with the matching `{{/name}}` or with `{{/}}`. Blocks nest.

`{{#when}}` keeps its text when the condition is true (`1` or `true`) and drops it otherwise. `{{:else}}` is the false branch; with the legacy parser, put it on its own line in a multi-line block.

```
{{#when::var::angry}}
{{char}} frowns.
{{:else}}
{{char}} smiles.
{{/when}}
```

Operators need `::` throughout: `not::A`, `A::and::B`, `A::or::B`, `A::is::B`, `A::isnot::B`, `A::>::B`, `A::<::B`, `var::name` (chat variable is true), `toggle::name`, `A::vis::B` (variable `A` equals `B`). Chains are read from right to left, so test long chains before relying on them.

Whitespace: the default `{{#when}}` drops blank lines at the start and end of its body and keeps each line's indentation. `{{#when::keep::...}}` keeps everything. `{{#if}}` (the older form: no operators, no `{{:else}}`) and `{{#when::legacy::...}}` also trim the start of every line.

Only the taken branch runs, so a `setvar` in the untaken one writes nothing. With the legacy parser, `{{#when}}` (not `{{#when::legacy::...}}`) evaluates its whole body and then drops the untaken part, so a `setvar` there writes wherever writes run.

`{{#each}}` repeats its body for each item of a JSON array, and `{{slot::name}}` is the current item: `{{#each [1, 2, 3] as n}}{{slot::n}} {{/each}}`.

`{{#func name a b}}...{{/func}}` stores a body and `{{call::name::x::y}}` runs it. Inside, `{{arg::0}}` is the function name, `{{arg::1}}` the first value and `{{arg::2}}` the second; the names after the function name are labels only. A call to an unknown name stays as text. `{{#code}}...{{/code}}` removes line breaks and tabs, then turns `\uXXXX` and `\n` escapes into characters.

## Writing the characters `{ } ( ) < > :`

Use `{{decbo}}` for `{`, `{{decbc}}` for `}`, `{{bo}}` for two opening braces, `{{bc}}` for two closing braces, `{{debo}}` and `{{debc}}` for parentheses, `{{dec}}` for `:`, `{{br}}` for a new line. To keep a whole stretch literal, put it inside `{{#escape}}...{{/escape}}`; `{{#puredisplay}}...{{/puredisplay}}` shows its content unparsed.

## Call limit

A template that runs away shows an `ERROR:` message in the output. With the legacy parser, one counter per parse counts calls and is never lowered, it is not a depth: in one text, 19 calls run and the 20th and later give `ERROR: Call stack limit reached`. A history macro that reuses one parse reaches that limit sooner.

## Mistakes that silently do nothing

- A `setvar` outside message text (see When variable writes run).
- `{{// note}}` stays in the text, in chat and in the prompt; only the legacy parser removes it. `{{:}}` and a plain `func` tag do nothing; use `{{dec}}` and `{{#func}}`.
- `{{cbr::3}}` prints `cbr::3` three times; `{{cbr}}` is a backslash and n, `{{br}}` the line break.
- With the legacy parser, the untaken `#when` branch still runs.
