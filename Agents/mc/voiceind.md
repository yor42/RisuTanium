Block MC-17190..17199. Raised in #2925 (HV-TTS-11).

### MC-17190 — The speaking mark and the speaking style ship in one PR (#2925)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Both in this PR", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: #2925 delivers both parts, although they share only the Voice settings page.
- Rejected: the mark now and the style in a follow-up issue; no speaking style at all.

### MC-17191 — A speaking style is chosen from a short list or written by the user (#2925)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "List plus own text", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: an assistant's Voice settings offer a few ready-made styles and "Custom" with the user's own instruction. The default is none. The style goes to the speech server with each sentence, only when one is chosen, and the setting is hidden for device voices.
- Rejected: the list only; own text only.
- Related: `MC-13912`, which had deferred the delivery style.

### MC-17192 — The speaking mark is a small badge of sound bars (#2925)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Small sound bars", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: while the voice can be heard, small moving bars show in the corner of the assistant's picture in the Hybrid chat and Quick Chat. Without a picture they show beside the title. They stay off while speech loads, waits or is paused, and when a browser never reports that its voice started. With reduced motion the bars are shown without movement.
- Rejected: a pulsing ring; bars on a picture only.

### MC-17193 — Each assistant has a switch for the movement of the speaking mark (#2925)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-27: "Switch per assistant", recommended). Date: 2026-12-27. Sweep ref: none.
- Decided: a switch in the assistant's Voice settings, on by default. Off keeps the mark still while the voice speaks. The app's Reduced motion setting stops the movement in every case.
- Rejected: Reduced motion alone; the same switch off by default.
