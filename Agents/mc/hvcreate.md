### MC-13870 — #2366 rulings: what a character seeds in a new assistant

Maintainer, 2026-12-20, asked in the #2366 session after sizing (the proposal's defaults were recommended and chosen):

- The editable persona draft is built from the character's description and personality, each a separate toggle, both on by default. Scenario, system prompt and creator notes are offered but off. Greeting, examples, lore, scripts, triggers, chats, history, memory, grants, workspace access, voice settings, URLs and credentials never map.
- The portrait becomes the icon. Emotion images and additional assets that are images become selectable state images (at most 16, names editable, each re-prepared to the assistant image caps). An unsupported or oversize image is listed as skipped in the preview and does not block creation.

### MC-13871 — #2366 rulings: snapshot only, and what a failed create leaves

Maintainer, 2026-12-20:

- Snapshot only. The assistant record stores no source character id and this ticket adds no refresh or linked mode; a later refresh ticket decides what it stores.
- A create that fails or is cancelled after some image files were stored leaves those content-addressed files unreferenced for the existing sweep, as the avatar picker does. Nothing is deleted, because a key may be shared with other data. The tested guarantee: no assistant record is added, no reference to the saved keys exists, and the existing assistants and the source character are unchanged.

### MC-13872 — #2366 route note: Opus designer, Sonnet coders, Opus review

Engine-only stage: the Create-from-character screen and the character-menu entry are a separate frontend session. The plan comes from the `designer`, Gate 1 from a fresh independent reviewer, code from Sonnet coders and Gate 2 from a fresh `opus-reviewer`, because a persisted-record and asset-lifecycle contract is touched.
