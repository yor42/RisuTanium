### MC-17620 — #3141 VOICEVOX: a speaker without a chosen style speaks with its first style, 2026-12-29

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, asked by the ticket session of #3141). Sweep ref: none.
- Question: a character has a VOICEVOX speaker but no style chosen, and VOICEVOX refuses the request. Speak with the speaker's first style, or show a message?
- Ruling: "Speak with the first style (Recommended)".
- Rejected: "Show a message".
- Derived: a style that the chosen speaker doesn't have counts as not chosen. With neither a speaker nor a style there is nothing to speak with, so a message says so; a style that is still chosen without a speaker is spoken as before. The first style is only used, not stored.
- Related: MC-17621.

### MC-17621 — #3141 Cohere: the four retired models are hidden from the model list, 2026-12-29

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, asked by the ticket session of #3141). Sweep ref: none.
- Question: requests now name the chosen model, and Cohere retired `command-r`, `command-r-03-2024`, `command-r-plus` and `command-r-plus-04-2024` on 2025-09-15. Hide them from the list, or leave the list as it is?
- Ruling: "Hide them from the list (Recommended)".
- Rejected: "Leave the list as it is".
- Derived: a stored choice of such a model is not changed and is sent as it is. The "recommended" mark moved to the two 08-2024 models.
- Related: MC-17620.
