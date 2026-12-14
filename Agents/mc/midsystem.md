### MC-12040 — Mid-chat system messages (#2077): flag scope is the catalog plus a custom toggle, 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the midsystem session). Date: 2026-12-14. Related: #2077, #2076; Agents/Findings-2026-12-14-provider-api-gaps.md row 5.

**Ruling.** The new model flag `claudeMidSystem` is carried by the catalog Anthropic entries that Anthropic documents as supporting `role: "system"` inside `messages` (https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages, read 2026-12-14: Fable 5/5.1/5.2, Mythos 5/5.1/5.2, Opus 4.8/5/5.5, Sonnet 5.5, Haiku 5.5; not Sonnet 5). Custom (xcustom) models and the custom-flags list get a toggle for it, labelled with the raw flag name like the other flag buttons. Dynamically registered Anthropic ids, reverse proxies, Bedrock, NanoGPT and Ollama cloud stay unflagged and keep today's conversion. The rejected options were catalog only, and also flagging dynamic ids whose name matches a documented model.

### MC-12041 — Mid-chat system messages (#2077): customised conversion settings win over the flag, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #2077, MC-12040.

**Ruling.** A flagged model sends real mid-conversation system messages only while the Advanced settings "system role replacement" and "system content replacement" are at their defaults. A preset that changes either keeps exactly today's conversion. The rejected option let the flag override both settings.

### MC-12042 — Mid-chat system messages (#2077): the flag takes the fork-reserved value 1000, 2026-12-14

- Tag: maintainer decision, persisted format (AskUserQuestion). Date: 2026-12-14. Related: #2077, MC-223, MC-350.

**Ruling.** `LLMFlags.claudeMidSystem` is 1000, not the next dense value. Flag numbers are saved in `customFlags` and custom models and travel in `.bin`; upstream's flags are dense, so a dense fork value would collide with upstream's next flag and switch the feature on for imported upstream presets, or force a renumbering migration. Nothing in the code assumes dense flag values. The rejected option was 28 (which the #2076 catalog PR took for `claudeThinkingAlwaysOn` in the meantime).

### MC-12043 — Mid-chat system messages (#2077): system blocks may carry operator authority, 2026-12-14

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-14. Related: #2077, MC-12040.

**Ruling.** Anthropic's doc warns that a mid-conversation system message gives its text operator-level authority. On flagged models, every placed system block of the preset (lorebook, memory and character-authored ones included) goes out as a real system message; the preset author chose the role, and leading system blocks already go to the top-level `system` field. The rejected options filed a preset-level opt-out ticket, or restricted real system messages to prompt-template system cards.