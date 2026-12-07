---
name: regex-scripts
description: 'Regex scripts: types (input, output, display, request), IN/OUT, flags, scope order, move/inject/repeat_back actions. Not for lorebook keys (lorebook) or trigger scripts.'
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

OUT is the replacement string. It may use `$&` (the match), `$1`, `$2` (groups), named groups `$<name>` and `$$` (a dollar sign). In OUT, `$n` becomes a new line. The data tag (the CBS tag spelled data) is not an alias of the match: use `$&`. On the ordinary replace path the result is then parsed as CBS, but that parse writes no variables, so a setvar tag in OUT sets nothing; the `<move_top>`, `<move_bottom>`, `<inject>` and `<repeat_back>` actions do not parse it.

## Which scripts run

All scripts of the matching type run in this order: the preset's scripts, then the character's, then the enabled modules'. An `<order n>` flag re-sorts them by n, highest first.

`@@emo name` as OUT does not replace text: when IN matches, it shows the character's emotion image called name (ordinary characters only).

## Flags

The native flags are `d g i m s u v y`; other letters are dropped. The flag text counts only while the script's custom flag option is on; with it off the script uses `g`. If custom flag text is on but empty, the flag is `g`; if it has letters and none is native, it is `u`.

Extra actions go in angle brackets after the native flags, for example `gi<cbs><move_top>`:

- `<cbs>`: parse CBS in IN before matching.
- `<move_top>`, `<move_bottom>`: remove the matches and put OUT, filled in from each match, at the top or bottom. They honour the `g` flag (without it only the first match moves) and `$<name>`; `$$` is not handled.
- `<repeat_back>`: only when the script does not match, it looks for IN in the previous message of the same role (the first message if there is none) and adds that match. The second word of OUT picks the place: end, start, end_nl or start_nl; with no word it is added at the end. If IN is not found there either, the script fails and is skipped. It does nothing outside a chat message.
- `<inject>`: on a match, saves the current text into the chat message and removes the matches from the working text. It does nothing outside a chat message.
- `<order n>`: scripts with a higher `n` run first. Without it the order is 0.
- `<no_end_nl>`: no newline is added after OUT when OUT ends with `>`.

Use "Modify Display" for decoration only: it changes what is shown and leaves the chat data as it is.

In an exported script JSON the flag text is the field `flag` (singular), and "Modify Request Data" is the type `editprocess`; the others are `editinput`, `editoutput` and `editdisplay`.
