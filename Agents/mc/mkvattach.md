### MC-16160 — #2865: the chat composer accepts .mkv

Kind: product ruling

Maintainer ruling (2026-12-24, AskUserQuestion): `.mkv` takes the same composer attach path as `.mp4` and `.webm`, and a new attachment is labelled `video/x-matroska`. Accepted limits: some MKV files do not play (depends on codec and browser), and Gemini's and OpenRouter's documented video formats do not list MKV, so a provider may reject the send while the attachment stays in the chat history.

### MC-16161 — #2865: the composer's file picker names the files it cannot take

Kind: product ruling

Maintainer ruling (2026-12-24, AskUserQuestion): a file the composer's picker returns but cannot attach gets the same warning that drop and paste already show, naming the file and the supported types, instead of being ignored silently.
