### MC-15890 — Iris v2 background markup list (#2651), 2026-12-24: the list reports what the proposed code contains, not what will render

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "What the code contains", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the disclosure list on a background proposal (character `backgroundHTML`, module background embedding) names every kind (script code, embedded pages, forms, remote styles, remote media, CBS, encoded styles) whose marker appears anywhere in the raw proposed code, including inside comments or quoted text. It may list more than takes effect. Classification reads only the raw text and never models the render chain. The review tick and the full escaped text stay the control (MC-13893, MC-14193); the list is information only. Not chosen: a render-accurate list (rejected at Gate 1 five times across #2374 and #2651, senior-advisor direction 2026-12-24), parking the ticket, or no list.
- Related: `MC-13893`, `MC-14193`, `MC-15060`.

### MC-15891 — Iris v2 background markup list (#2651), 2026-12-24: the empty result is a scoped line

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Scoped line", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: when the scan finds nothing, the card says that nothing on this list was found in this code, with the fixed note under it. It never states a guarantee about what the background does when shown. Exact wording follows docs/workflow/ui-copy.md.
- Related: `MC-15890`.

### MC-15892 — Iris v2 background markup list (#2651), 2026-12-24: the link warning decodes character references too

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the shipped Iris link warning also names remote addresses hidden behind character references such as `&Tab;` or `&NewLine;` in an attribute, which the browser still resolves. The decoding lives once in `irisLinks.ts` and serves both the link warning and the markup list (shared cause, MC-091).
- Related: `MC-15890`.

### MC-15893 — Iris v2 background markup list (#2651), 2026-12-24: the link warning decodes CSS escapes too

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Include in this PR", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the Iris link warning also names hosts hidden by CSS escapes inside `url()` (for example `\68ttps:\2f\2f`). The CSS unescape lives once in `irisLinks.ts` and serves both the link warning and the markup list (shared cause, MC-091).
- Related: `MC-15892`, `MC-15890`.

### MC-15894 — Iris v2 background markup list (#2651), 2026-12-24: the style line shows for any style code

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-24: "Any style code", recommended). Date: 2026-12-24. Sweep ref: none.
- Decided: the list's style line shows whenever the proposed code holds style code at all (a `style` element or attribute, `<link`, `@import`), without reading the CSS, and says that style code can load files from other sites. Addresses elsewhere are listed by presence-only markers on a normalized text. Not chosen: listing styles only when an address or `@import` is found (rejected at Gate 1 r4 for hidden-address inputs).
- Related: `MC-15890`, `MC-15891`.
