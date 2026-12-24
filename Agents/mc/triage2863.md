Block MC-16020..16029. Raised in #2863 (triage of upstream `3bf07ec45..c5c6aa550`). Asked through AskUserQuestion on 2026-12-24.

### MC-16020 — Multi-pass CBS matches upstream, including the first parse (#2868)

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Sweep ref: none.
- Decided: the port of upstream `76eb848d8` loops every parse site in the regex-script pass, the initial parse included. Accepted with it: typed input, AI replies and the Continue path evaluate nested CBS and save the result, and a `{{return::X}}` inside a literal region replaces the whole text.
- Rejected: re-parsing only after a script changes the text.
- Related: `MC-15971`, `MC-175`.

### MC-16021 — A size stop on the multi-pass loop (#2868)

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Sweep ref: none.
- Decided: the fork stops further passes once the text grows past a large bound, although upstream has no limit. Output for normal cards stays identical to upstream's. The bound is set by the port's plan.
- Related: `MC-16020`.

### MC-16022 — The chat behind an open HTML onboarding updates live (#2869)

Kind: product ruling

- Tag: decisions (maintainer ruling, 2026-12-24). Sweep ref: none.
- Decided: port upstream's refresh of the chat behind an open HTML onboarding, which PR #2859 left out as a known limitation.
- Related: `MC-15980`, `MC-15971`.
