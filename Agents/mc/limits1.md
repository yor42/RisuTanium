# Own servers, models, plugins and memory, part 1 (ticket session limits1, #3056, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27, one round of three questions with previews. MC block 17120..17129; 17123 to 17129 are unused. Whether to lift these limits was settled by MC-17080, MC-17081 and MC-17086.

### MC-17120 — "Keep my answer" is a checkbox in the plugin list, 2026-12-27

Kind: product ruling

- One checkbox under each plugin's name in Settings > Plugins, off by default, on this device only, with one confirmation when it is turned on. Access the user allowed then stays allowed until the plugin's script changes.
- The permission question itself stays as it is. Rejected options: a second question after Allow, and both together.

### MC-17121 — Attached images: a list of five sizes, 2026-12-27

Kind: product ruling

- 1024 x 1024 (default), 1536 x 1536, 2048 x 2048, 4096 x 4096 and the original size, next to Vision Quality in Advanced settings. The help names Vision Quality, because "Low" makes some models shrink the image again.
- Rejected option: a free number.

### MC-17122 — The notice for unsent tools and captioned images appears once per model, 2026-12-27

Kind: product ruling

- The first time for each model and reason after the app starts, then quiet until the next start. It names the setting that changes it.
- Rejected option: on every reply. The existing notice for plugin models was not part of the question and stays as it is.
