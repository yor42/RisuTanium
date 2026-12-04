---
name: regex-scripts
description: 'Regex scripts: types, IN and OUT, flags and actions.'
---
# Regex scripts

A regex script replaces text that matches IN with OUT. A character keeps its regex scripts in the Scripts tab, under "Regex Script". Each script has a "Name", a "Modification type", IN, OUT and flags (the box labelled "Custom flag").

## Modification type

The type says when the script runs:

- "Modify Input": the user's input.
- "Modify Output": the character's output.
- "Modify Request Data": the chat data as it is sent to the model.
- "Modify Display": the text as it is shown, without changing the stored chat.
- "Edit Translation Display": the translation as it is shown.
- "Disabled": the script does not run.

## IN and OUT

IN is a JavaScript regular expression written without the surrounding slashes and without flags. A script whose IN is empty does nothing.

OUT is the replacement string. It may use `$&` (the match), `$1`, `$2` (groups) and `$$` (a dollar sign). In OUT, `$n` becomes a new line. On the ordinary replace path the result is then parsed as CBS; the `<move_top>`, `<move_bottom>`, `<inject>` and `<repeat_back>` actions do not parse it.

## Flags

The native flags are `d g i m s u v y`; other letters are dropped. The flag text counts only while the script's custom flag option is on; with it off the script uses `g`. If custom flag text is on but empty, the flag is `g`; if it has letters and none is native, it is `u`.

Extra actions go in angle brackets after the native flags, for example `gi<cbs><move_top>`:

- `<cbs>`: parse CBS in IN before matching.
- `<move_top>`, `<move_bottom>`: move the result to the top or bottom of the text.
- `<repeat_back>`: when the script does not match, it looks for IN in the previous message of the same role instead and uses that match.
- `<inject>`: on a match, saves the current text into the chat message and removes the matches from the working text. It does nothing outside a chat message.
- `<order n>`: scripts with a higher `n` run first. Without it the order is 0.
- `<no_end_nl>`: no newline is added after OUT when OUT ends with `>`.

Use "Modify Display" for decoration only: it changes what is shown and leaves the chat data as it is.
