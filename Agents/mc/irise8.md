# Iris v2 E8 (#2649) decisions

### MC-15610 — Iris chat button hidden on pages without Utility; side chats there built later
- Kind: scope cut
- Date: 2026-12-23. Source: maintainer via AskUserQuestion in the #2649 session, answer "Hide; build later (Recommended)".
- Context: deleting the old Iris sheet leaves the chat's Iris button with nothing to open on pages where `utilityVisible` is false (a Node-server-hosted page, any profile not in store2 mode). Before E8 those pages opened the old sheet.
- Decision: in #2649 the button is hidden wherever `utilityVisible` is false. Stored Iris history stays in `iris_dialogues` and imports once Utility is available there.
- Deferred: side chats on pages without Utility, follow-up issue #2786. As a scope cut this bounds only #2649 and is never a criterion for the follow-up.

### MC-15611 — Side chat gets an always-visible fresh-start action
- Kind: product ruling
- Date: 2026-12-23. Source: maintainer via AskUserQuestion in the #2649 session (parity check of the old sheet), selected "Reset button".
- Decision: the side chat offers "Start a fresh side chat" at any time, not only on `conversation-full`, replacing the old sheet's Reset. It uses the existing `startFreshSideChat` path; the earlier conversation stays in History.

### MC-15612 — Old sheet intro/tip lines and novel backlog panel are not carried over
- Kind: product ruling
- Date: 2026-12-23. Source: maintainer via AskUserQuestion in the #2649 session; "Intro and tips" and "Novel backlog" were offered and not selected, with "anything not selected is dropped with no follow-up" stated in the question.
- Decision: the side chat shows no intro or tip lines and the novel view has no backlog panel. No follow-up issue.

### MC-15613 — "Tool rounds per reply" Iris limit hidden
- Kind: product ruling
- Date: 2026-12-23. Source: maintainer via AskUserQuestion in the #2649 session, answer "Hide it here (Recommended)".
- Context: after the old sheet is deleted, `irisToolRounds` has no reader except the settings page; side chats use the Utility tool-round setting.
- Decision: #2649 hides the field in the Iris limits setting and rewords the limits hint. The stored `irisToolRounds` value stays and backups keep carrying it.

### MC-15614 — Iris setting hint and privacy help describe the side chat
- Kind: product ruling
- Date: 2026-12-23. Source: maintainer via AskUserQuestion in the #2649 session, answer "Reword in this PR (Recommended)".
- Decision: `settingsShellInputIrisHint` and `help.irisPrivacy` are reworded to say the Iris button opens a side chat in the new chat screen, Iris is added to the assistants, it can read characters, chats, modules and presets, and what it reads goes to the model of Iris's preset. Wording follows ui-copy; the translator writes the 7 other locales.