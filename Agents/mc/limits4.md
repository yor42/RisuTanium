# Own servers, models, plugins and memory, part 2 (ticket session limits4, #3056, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27, one round of four questions, the first with previews. MC block 17220..17229; 17224 to 17229 are unused. Whether to lift these limits was settled by MC-17080, MC-17086 and MC-17087.

### MC-17220 — The switch for request plugins covers every Hybrid, workspace and assistant request, chats with Iris included, 2026-12-27

Kind: product ruling

- One switch for each plugin, off by default, on this device only, with one warning. The warning names the messages, the remembered notes, the file contents and the characters and chats Iris reads, and says that the plugin could send them elsewhere. It ends when the plugin's script changes.
- The question stated that the safety check of auto-approve and the emotion picks stay closed to plugins.
- Rejected option: leaving out chats where an assistant may read app data.

### MC-17221 — The same switch covers scheduled replies, 2026-12-27

Kind: product ruling

- Plugins the user allowed also edit scheduled Hybrid and assistant replies. The option stated that on Android those replies then wait until the app is open, and that the files are shared with #3045, so one of the two waits for the other.
- Rejected options: later in #3058, and never.

### MC-17222 — Iris may suggest four more groups of settings, 2026-12-27

Kind: product ruling

- Look and size, chat behavior, reply values, and the main and auxiliary model. The user sees the old and the new value and taps Apply every time.
- The model comes only from the models the app already lists, never a plugin model, and the card says that chats then go to that model's provider with the saved key and may cost more.
- Always left out, as the question stated: keys, plugins, server addresses, permissions, experimental switches, custom CSS and HTML, the switches that ask before deleting, automatic translation, retries and several replies at once.

### MC-17223 — Lorebook matching by meaning with an own embedding server starts with an empty field, 2026-12-27

Kind: product ruling

- One field for the threshold and no extra switch. Empty means off: nothing is sent to the server until the user enters a number. The hint suggests 0.50 to start with and shows the best score of the last message.
- Rejected options: a switch that starts at 0.50, and one that starts at 0.40.
