### MC-5600 — #1043: plugin-facing strings are in scope for the UI copy passes, 2026-11-30

- Tag: product (maintainer choice, asked with AskUserQuestion). Date: 2026-11-30. Exact times: UNKNOWN. Sweep ref: none. Related: `#1043`, MC-5574, MC-5575, MC-5576, `docs/workflow/ui-copy.md`, `Agents/Findings-2026-11-30-ui-copy-audit.md`.

Question: are plugin-facing strings (plugin consent and risk prompts such as `sendChatConsent`, `pluginWarn`, `pluginRisks*`, tool approval dialogs) in scope for the copy passes? The options were out of scope (recommended), in scope for typos and spelling only, and fully in scope. The maintainer chose **fully in scope**: these strings are treated like any other under the writing philosophy, and the Gate 2 reviewer checks that no consequence or permission detail is lost. The audit found no en.ts key passed to plugin code (host alerts and consent prompts only).

### MC-5601 — #1043: critical storage, backup, restore and security strings go through the same copy batches, 2026-11-30

- Tag: product (maintainer choice, asked with AskUserQuestion). Date: 2026-11-30. Exact times: UNKNOWN. Sweep ref: none. Related: `#1043`, MC-5574, MC-5575, MC-3074, MC-3076.

Question: how are the about 426 critical storage, backup, restore and security strings (boot recovery, export omissions, partial restore, key handling) handled? The options were a separate batch with the maintainer's own review (recommended), never touch, and the same batches as the rest. The maintainer chose **the same batches as the rest**. The philosophy's risk proportionality still governs: these strings may stay detailed, and a copy change must keep the distinctions between permanent loss, temporary unavailability, partial completion and unchanged data. Because the choice removes the separate Opus gate the audit proposed, the ui-copy review questions (distinctions kept, consequences kept) are the check, and a reviewer treats a lost distinction as a blocking finding.

### MC-5602 — #1043: the writing philosophy lives only in the `ui-copy` skill, 2026-11-30

- Tag: implementation (derived from MC-5576, no new maintainer choice). Date: 2026-11-30. Exact times: UNKNOWN. Sweep ref: none. Related: `#1043`, MC-5576, `.claude/skills/ui-copy/SKILL.md`, `docs/workflow/ui-copy.md`, `.claude/agents/translator.md`.

MC-5576 allowed either the skill or `docs/workflow/ui-copy.md` to hold the philosophy. The skill holds the verbatim text, the checklist and the Gate 2 review questions; `docs/workflow/ui-copy.md` holds the scope and the copy-PR process and links to the skill, so the philosophy exists in one place. The translator profile has no Skill tool in its `tools` list, so it loads the skill through its `skills:` frontmatter, the same way it loads `campaign-context`.
