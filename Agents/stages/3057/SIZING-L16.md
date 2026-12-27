# Sizing: library skills and MCP servers without a workspace (#3057, row L16)

Read on origin/main 2c0d30ecb, 2026-12-28. Ruling: MC-17082 (replaces MC-7213). MC-7214 stays: the skills of Iris stay with Iris.

## What works without a workspace today

- The built-in tools, the checklist, reminders and sub-tasks (`advertisedFor.ts`), an assistant's server folder, and the folders remembered for an assistant (grants). Utility and Hybrid use the same code.
- Not offered: `read_skill`, library servers, scripts and the workspace file tools. `runSkillCandidates` and `listWorkspaceServerTools` run only with a workspace id (`utilityConversation.svelte.ts`), `advertisedFor` adds them only with a workspace, and the gate refuses a `wsmcp:` call without one (`toolAuthorize.ts`, reason `no-workspace`).
- Scheduled runs have no workspace. They offer only the http servers ticked on the schedule, through the separate input `services`. They call neither function above.

## What a workspace holds for skills and servers

`UtilityWorkspace.config`, in the database: `enabledSkills` (source, id, content hash, version, time) and `enabledMcp` (id, definition hash, time). The skill and the server themselves live in the library (`utilityLibrary`, `utilityMcpServers`). The deny rules and hooks of a workspace also judge these calls; without a workspace there are none.

## Where the choice is stored

| Form | Saved data | Judgement |
|---|---|---|
| One list on this device, `consent/loose-tools.json` | none in the database, presets, `.bin` or `.rtb` | Tier 1. Recommended |
| Per chat, on the conversation record | new saved field; 0.1.3 to 0.1.6 must keep it (MC-350); a synced or imported chat would bring ticks, which only the user may make | Tier 2 |
| Per chat, on the device | none, but the file grows with each chat and needs cleaning when chats are deleted, imported or synced | Tier 1, more code, ticks are repeated in every chat |

The recommended form needs no database field, no rule in `settingsReport.ts` and no migration. 0.1.3 to 0.1.6 never read the file.

## Mechanism (recommended form)

- The device file holds the same two lists as a workspace config. A reserved scope id, which no workspace can have, stands for "no workspace" in the calls that are keyed by workspace: client set, invalidation, program start and its stored approval (`ws:<scope>`). A restore already clears every `ws:` approval.
- The run passes the ticked skills and listed server tools to `assembleRunScope`. `advertisedFor` offers them without a workspace. `toolLoop.workspace` stays unset, so no workspace file tool, script, deny rule or hook appears.
- The gate accepts a `wsmcp:` call without a workspace only when the run began its client set for the reserved scope and the list still offers that server. "Always allow" is offered with its own wording ("in chats without a workspace") and is stored under the reserved scope, so it does not count in any workspace. Without it the user would be asked again in every reply.
- Every question of today stays: tool approval, start of a local program, http address, sign-in.
- A run that offers a ticked skill or server is hidden from request plugins, like a workspace run (MC-3378).
- Text-only model types and plugin models still get no tools (`runsWithoutTools`).

## Cases

- Skill with files: `read_skill` reads any text file of the skill. Its scripts are never run, with or without a workspace.
- Chat and workspace: the workspace choice is fixed after the first message, so a chat never moves in or out later. With a workspace, only the workspace's own list counts. Before the first message, changing the choice changes the list that counts.
- Deleted from the library: the entry is shown as missing, offers nothing and can be removed. A deletion during a reply refuses the next call.
- Changed server or user skill (edited, restored or synced): a tick holds only for the content it was made for. The entry is shown as changed and offers nothing until the user ticks it again. This keeps "an imported backup cannot tick" true without clearing the list on a restore. Bundled skills follow app updates.
- Unreadable file: nothing is offered and the file is never overwritten.

## Touched

`runScope.ts`, `advertisedFor.ts`, `runServerTools.ts`, `runSkills.ts`, `toolAuthorize.ts`, `workspaceclient.ts`, `workspaceStdio.ts`, `stdioApprovalList.ts` (names the group), one new module and one new choice panel on the Utility screen (`LooseTools.svelte`), `WorkspacePicker.svelte` (its "need a workspace" line), a small part of `utilityConversation.svelte.ts`, `en.ts` and 7 locales. `toolLoop.ts` probably unchanged. Nothing under `schedules/`; a test proves that a scheduled run gets nothing from this list.

## Size

Tier 1 with the recommended form: one plan, one review (opus-reviewer, because the tool gate changes; MC-17061), one round of fixes.

## Answered by the maintainer, 2026-12-28

1. One list for all chats without a workspace (MC-17310).
2. Utility and Hybrid (MC-17311).
