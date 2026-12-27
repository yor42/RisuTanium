# VOICEVOX, online voices and local embedding models on phones (ticket session limits5, #3056 part 3, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-27 and 2026-12-28. MC block 17250..17259; 17251 to 17259 are unused. Whether to lift these limits was settled by MC-17080 to MC-17087.

### MC-17250 — A phone may download every local embedding model from huggingface.co once the user turns the switch on, 2026-12-28

Kind: product ruling

- One switch, off by default, for every local embedding model on phones. The phone downloads the model from huggingface.co, the source the desktop app uses.
- The option stated what the warning names: the download, the freeze and the memory, and that larger models freeze the app longer.
- The question gave the Note 9 numbers for Multilingual E5 Small: a 118 MB download, about 6 seconds for the first use after an app start with a freeze of up to 3.6 seconds, then about 0.2 seconds for each text, and app memory from about 0.35 GB to a peak of 1.3 GB.
- Rejected options: only the two small models, not in this ticket, and never.
