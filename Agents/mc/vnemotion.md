# MC entries of #2385 (block 16740 to 16749)

### MC-16740 — Emotion images in the side chat's novel view offer three methods, off by default, 2026-12-26
Kind: product ruling
Maintainer answer via AskUserQuestion (all three chosen). An assistant can pick its emotion image (1) on this device with the memory feature's default local model (`multiE5Small`, about 135 MB once), (2) with the model chosen for roleplay emotions, else the auxiliary model (one extra request per reply), or (3) with the OpenRouter decision model (one small paid request per reply). Off stays the default (MC-14716). Every method gets only the last part of the visible reply, never thoughts or tool results.
- Related: `MC-14716`, `MC-15486`, `MC-13897`.

### MC-16741 — The emotion method is chosen per assistant, 2026-12-26
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). The choice sits under Status images on the assistant's Manager page: Off or one of the methods. Each assistant keeps its own choice, stored as one optional field of the assistant record that 0.1.4 and 0.1.5 ignore and keep (MC-350).
- Related: `MC-16740`, `MC-350`.

### MC-16742 — While a reply runs the novel view shows the status image; the emotion comes after it, 2026-12-26
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). Thinking, using tools, waiting for approval and error show as before. When the reply is finished the "done" image shows, then the emotion image replaces it and stays until the next message.
- Related: `MC-16740`.

### MC-16743 — The user can add an emotion name of their own with an image, 2026-12-26
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended). The Manager gets an "Add emotion image" control under Status images. The limit of 16 images per assistant stays.
- Related: `MC-16740`.

### MC-16744 — The chat model's own emotion tag is not wanted for assistants, 2026-12-26
Kind: product ruling
Maintainer answer via AskUserQuestion ("No, three methods are enough", recommended). The roleplay route in which the chat model writes an emotion tag is not built for assistants: it adds an instruction to every prompt and rewrites the reply, which the issue's constraint also forbids. No follow-up issue.
- Related: `MC-16740`.

### MC-16745 — A finished reply always shows one of the assistant's emotion images, 2026-12-26
Kind: product ruling
Maintainer answer via AskUserQuestion (recommended; raised by the grilling step). With a method on, the closest of the added emotions always shows, as in roleplay; there is no "none of these" answer. With only one emotion image, that image shows after every reply and no request is made. A user who wants a calm face adds an emotion named "neutral", and the help text says so. A failed, timed-out or unusable pick still keeps the "done" image.
- Not chosen: keeping "done" when no emotion fits; requiring two emotion images.
- Related: `MC-16740`, `MC-16742`.
