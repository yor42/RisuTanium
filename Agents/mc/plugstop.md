### MC-16320 — Stop a slow plugin (#2891), 2026-12-25: a send waiting on the stopped plugin goes on without it

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2891 ticket session: "Send without the plugin (Recommended)"). Date: 2026-12-25. Sweep ref: none.
- Decided: when "Stop for this session" is pressed while a message waits on that plugin's hook, the plugin's step is skipped and the send goes on with the text as it was, so text the plugin would have rewritten or filtered goes to the AI unchanged. When the plugin is itself the AI model, the send ends with an error and the user's message stays in the chat. Canceling the send was not chosen.
- Related: `MC-9892`, `MC-9893`, `MC-175`.

### MC-16321 — Stop a slow plugin (#2891), 2026-12-25: the plugin row says that it is stopped

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2891 ticket session: "Show it on the row (Recommended)", with the option text saying that switching the plugin off and on starts it earlier). Date: 2026-12-25. Sweep ref: none.
- Decided: while a plugin is stopped for the session its row under Plugins says so. The saved switch stays On. Switching the plugin off and on starts it again before the next app start.
- Related: `MC-9892`, `MC-16212`.

### MC-16322 — Stop a slow plugin (#2891), 2026-12-25: a plugin reload does not restart a stopped plugin

Kind: product ruling

- Tag: ticket-session judgement deriving from MC-9892 ("until the next start"), not a maintainer statement. Date: 2026-12-25. Sweep ref: none.
- Decided: every change to any plugin reloads all plugins, so the stop is remembered in memory by plugin name and script. A reload leaves the stopped plugin stopped. The mark is dropped when the plugin is switched off, removed or has a new script. Nothing is persisted.
- Related: `MC-9892`, `MC-16321`.

### MC-16323 — Stop a slow plugin (#2891), 2026-12-25: a plugin reload ends a send that waits on a plugin hook

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2891 ticket session: "End the send with an error", chosen over leaving the hang for a later ticket and over sending without the plugins). Date: 2026-12-25. Sweep ref: none.
- Decided: when any plugin change reloads the plugins while a message waits on a plugin hook, the send ends with an error. Nothing goes out unfiltered and nothing hangs. This differs from the Stop action (MC-16320), where the user chose to go on without that one plugin.
- Notes, not the maintainer's words: this covers the steps before something goes to the AI (input and request edits, before-request replacers, body interceptors, plugin model providers, plugin tools). Steps on a reply that has already arrived (output edits, after-request replacers, listeners, TTS, display) pass the text through, because an error there would lose the reply.
- Related: `MC-16320`, `MC-9893`, `MC-175`.

### MC-16324 — Stop a slow plugin (#2891), 2026-12-25: a plugin reload ends every message in progress

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2891 ticket session: "Every message in progress (Recommended)", chosen over "Only if a plugin was still answering" and over leaving it for a later ticket). Date: 2026-12-25. Sweep ref: none.
- Decided: when a reload takes down a running plugin, every message being sent at that moment ends, also one no plugin was working on. What has been received is kept, a reply already on its way still arrives, and the message makes no further AI requests (retry, fallback model, tool follow-up, next group member, auto-continue). The error is "Couldn't finish sending because plugins reloaded. Try again."
- This widens MC-16323, which covered only a message waiting on a plugin hook. The Stop action still ends nothing (MC-16320).
- Notes, not the maintainer's words: it covers chat sends. Utility, scheduled and Iris runs were not part of the question; they end only when a plugin hook they wait on is cut off.
- Related: `MC-16320`, `MC-16322`, `MC-16323`, `MC-175`.

### MC-16325 — Stop a slow plugin (#2891), 2026-12-25: images and speech of an arrived reply finish after a plugin reload

Kind: product ruling

- Tag: maintainer decision (AskUserQuestion in the #2891 ticket session: "Let them finish (Recommended)", chosen over stopping them too and over leaving it for a later ticket). Date: 2026-12-25. Sweep ref: none.
- Decided: when a reload ends a message whose reply text has arrived, the images its tags ask for and automatic speech, including the translation of the spoken text, still run, possibly without the plugins' edits. Requests that ask the AI about the chat again, such as choosing an emotion or writing an image prompt, are refused.
- Related: `MC-16323`, `MC-16324`.
