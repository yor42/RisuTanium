Block MC-16840..16849. Raised in #3006 (conflict questions wait for the running reply). Asked through AskUserQuestion on 2026-12-26, before the plan.

### MC-16840 — Every conflict question waits for the running reply, and a line says at once that the tab saves nothing (#3006)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Clear line, at once", recommended; the wait itself was approved with "Build later, file an issue" on 2026-12-26, recorded in MC-16541). Date: 2026-12-26. Sweep ref: none.
- Decided: a question about a character, a chat, the settings or another conversation waits until no Utility, Hybrid or scheduled reply runs or is being prepared on this page, as workspace questions do. While a question waits, a line in the top right corner says, without a delay, that this tab saves nothing until the reply has finished and that the person will then be asked which version to keep. The line also applies to workspace questions, which already waited.
- Reason: during the wait the person's edits and the reply exist only in the open tab, and nothing else shows it. Before this ticket the dialog itself showed it.
- Derived, not asked: in a side chat, which covers the whole screen and has its close button in that corner, the line is a row under the header. Other waits, where no question follows, keep their line and its 30 seconds. A reply on the chat screen is not stopped by an open question, so questions do not wait for it.
- Rejected: the new text after 30 seconds; keeping the old line.
- Related: `MC-16541`, `MC-16349`.

### MC-16841 — A peer change to the replying conversation keeps its old waiting line (#3006)

Kind: product ruling

- Tag: decisions (maintainer answer via AskUserQuestion, 2026-12-26: "Leave it as it is", recommended). Date: 2026-12-26. Sweep ref: none.
- Decided: when another tab changes the conversation whose reply is running in this tab, the tab waits as before and shows the old line after 30 seconds. The new line of MC-16840 promises a question, and here none may follow.
- Rejected: a second new text at once that promises no question; the new line at once.
- Related: `MC-16840`.
