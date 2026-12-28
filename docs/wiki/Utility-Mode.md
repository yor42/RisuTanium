# Utility mode

Utility mode lets you talk to a model through a saved task preset, with no character and no chat. You hand the assistant a task. It can read and change a set of text files (a workspace) and use tools from MCP servers. In the app it is one of three modes on the Home screen: Roleplay, Hybrid and Utility.

Note: Utility mode is a RisuTanium feature. Upstream RisuAI has no equivalent. It is early, and this page describes what the code does today.

<!-- src/lang/en.ts settingsShellModesDescUtility, homeLinkUtilityDescription; src/ts/process/utility/utilityConversation.svelte.ts (header comment); docs/wiki/Changes-from-upstream.md "Utility mode"; release v0.1.1 notes -->

## Where it works

Utility mode is available in the desktop app, in the Android app and on a Node server page, on a profile that uses the app's own save format. It is not available in a plain browser page. On a Node server page only scheduled runs need a schedule runner paired with the server. The server's readme explains how to pair one (`server/node/readme.md`, "Schedule runner supervisor" or "Docker runner"). A page checks this when it loads, so reload it after you pair or unpair. On a Node server page, where this page says "this device" or "the device", the data is kept on your server. Where Utility is not available, Home shows only Roleplay and the Utility entries do not appear.

<!-- src/ts/process/utility/utilityAvailable.ts (utilityAllowedIn); src/ts/process/utility/schedules/nodeRunnerGate.ts; server/node/readme.md "Schedule runner supervisor", "Docker runner"; src/lib/UI/Home/homeSwitcher.ts (availableHomeModes) -->

## Switching modes

Home has a **Mode** switcher with **Roleplay**, **Hybrid** and **Utility**. Choose **Utility** to show the Utility Home screen. The app remembers the last mode you chose.

The switcher appears only while two or more modes are shown. You choose which modes Home shows under **Settings → Display & reading**, in the **Home modes** group:

- **Hide unused modes** turns hiding on. While it is off, all three modes show.
- With hiding on, each mode has a checkbox. One mode has to stay visible, so the last checked box cannot be unchecked.
- **Show all modes** asks "Show all modes?". **Show all** then shows every mode and turns **Hide unused modes** off.

You can also open the Utility screen from a chat: the plus menu of the chat has a **Utility** item, and a **Hybrid** item while Hybrid is shown.

Inside the Utility screen, a **Mode** choice of **Utility** or **Hybrid** switches the screen between the two. The choice is fixed once the conversation has a message, and the screen says "Start New to switch." Hybrid is a separate mode with a persona. See [[Hybrid Folder Tools]] and [[Iris]]; this page covers Utility.

<!-- src/lib/UI/Home/HomeModeSwitcher.svelte; src/lib/UI/Home/homeSwitcher.ts (switcherEntries); src/ts/storage/homeModes.ts; src/lib/SettingsShell/ModeVisibilityGroup.svelte; src/lib/SettingsShell/SettingsShellPage.svelte (page index 3); src/ts/settingsShell/settingsPages.ts; src/lib/ChatShell/PlusSheet.svelte; src/lib/Utility/UtilityScreen.svelte (utility-mode-switch); src/ts/process/utility/utilityConversation.svelte.ts (isUtilityWorkspaceLocked); src/lang/en.ts settingsShellModes*, settingsShellPageDisplay, utility.mode -->

## The Utility Home screen

The Utility Home screen greets you with "What do you need done?" and has these parts:

- **New Utility conversation** opens the Utility screen with an empty conversation.
- **Recent conversations** lists your five newest saved Utility conversations. Tap one to open it. With none, it says "No Utility conversations yet." When at least one saved conversation can be read, **All saved conversations** opens the screen with its history panel open.
- **Quick start** lists up to four workspaces (newest first) and the first four task presets as buttons. A workspace button starts a new conversation in that workspace. A task preset button starts a new conversation with that preset and no workspace.
- With no workspace and no task preset, Quick start says "No workspaces or task presets yet." and offers **Create a task preset**.

<!-- src/lib/UI/Home/HomeUtility.svelte; src/lib/UI/Home/homeHybrid.ts (HYBRID_RECENT_LIMIT, recentModeRows, hasReadableConversation); src/lib/Utility/hybridEntry.ts (startHomeConversation); src/lang/en.ts homeUtility*, homeHybridRecentHeading, homeHybridSeeAll, homeHybridStartHeading -->

## Task presets

A task preset is a saved setup for a Utility conversation. Choose it in the **Task preset** list of the Utility screen. **Edit task presets** opens the editor, which has **New task preset**. **Done editing** closes it.

A preset has these fields:

- **Name**.
- **Instructions**.
- **Persona**: used only in Hybrid. It is sent exactly as written, and macros such as `{{user}}` are not replaced.
- **Model**.
- **Temperature**, or **Use the global temperature**.
- **Max response tokens**, or **Use the global max response size**.

Utility requests still use your other global settings, such as additional parameters, thinking and the other sampler values. An additional parameter named temperature replaces the temperature set in the preset.

A preset with a problem cannot be used until it is fixed. The screen lists the problems, and the list marks the preset "(needs fixing)".

The app refuses to send in these cases:

- The preset has no model: "This task preset has no model."
- The model is a plugin model whose plugin is not available: "Plugin not available. Change the model or enable the corresponding plugin."
- The model is not an OpenAI-compatible, Anthropic, Google or plugin model: "Utility supports OpenAI-compatible, Anthropic, Google and plugin models only."
- The model is OpenRouter with the instruct prompt on: "Utility does not support OpenRouter with the instruct prompt on."

A plugin model gets no tools: it cannot read or change files, and it uses no MCP server or script. The workspace's instructions still go into the prompt.

No character, chat, persona, lorebook or trigger reaches a Utility request.

Task presets are saved on this device and in full `.rtb` backups. `.bin` backups leave them out.

<!-- src/lib/Utility/TaskPresetEditor.svelte; src/ts/process/utility/taskPreset.ts; src/ts/process/utility/utilityConversation.svelte.ts (utilityRefusal, header comment); src/lang/en.ts utility.editor, utility.refusal*, utility.damaged* -->

## Workspaces

A workspace is a set of text files that the assistant can read and change when you pick it for a conversation. A conversation uses one workspace or none. The choice stays the same for the whole conversation. To change it, start a new conversation.

Choose a workspace in the **Workspace** list of the Utility screen. **Manage workspaces** opens the manager, where you can:

- Create a workspace with **New workspace** and name it.
- Add files with **Add text files**, or bring many with **Import a .zip**. **Export as .zip** saves the files.
- Delete a file, or use **Delete workspace**. Both are final.
- In the desktop and Android apps, link a folder on your computer or phone to the workspace (see [[Hybrid Folder Tools]]). The section is **Folder** on a computer and **Folder on this phone** on Android.

Limits:

| Limit | Starting value | Highest on a PC or Node server | Highest on a phone or tablet |
|---|---|---|---|
| One file, text only | 1 MiB | 16 MiB | 16 MiB |
| One workspace | 25 MiB and 500 files | 1000 MiB and 10,000 files | 500 MiB and 10,000 files |
| All workspaces together | 100 MiB | 1000 MiB | 500 MiB |
| One imported .zip, unpacked | 100 MiB, or the workspace limit if that is higher | | |

Change the limits under **Workspace limits** in the workspace manager. They are set per device and are not in backups. On a Node server, all browsers share them. Larger workspaces that arrive from a backup or sync stay whole.

A `.zip` import refuses encrypted entries, symbolic links, damaged entries, names that are not allowed and Zip64 archives. When imported names already exist, the app asks once whether to replace all of them, keep the existing files or cancel.

The assistant is given the instruction files of the workspace: its `AGENTS.md` files and the skills. Typing `/skill name` followed by text asks it to follow one skill. `/compact` summarizes earlier turns, and `/?` lists the commands and the skills you can use. A line that starts with `/` but names none of these is sent as a message.

The assistant works on workspace files with seven tools: `list_files`, `read_file`, `search_files`, `write_file`, `edit_file`, `delete_file` and `move_file`. Reading and searching do not ask. Every tool call that changes a file asks first, with **Allow once**, **Always allow this tool in this workspace** or **Deny**. The question shows what will change. A move that would overwrite a file always asks. The tools for a linked folder are separate and have their own answers, described on [[Hybrid Folder Tools]]. **Advanced settings** lists the "always" answers under **Workspace tool approvals**, where you can revoke them, and keeps a **Tool approvals** log on this device. The log is never part of a backup.

Workspaces are saved on this device and in full `.rtb` backups. A `.bin` export leaves them out and names them in a warning first.

A reply in a conversation that has a workspace is not streamed, except with a plugin model.

<!-- src/lib/Utility/WorkspaceManager.svelte; src/lib/Utility/WorkspacePicker.svelte; src/lib/Utility/InstructionSources.svelte; src/ts/process/utility/workspace/workspaceModel.svelte.ts (WORKSPACE_LIMITS); src/ts/process/mcp/workspaceclient.ts (WORKSPACE_TOOLS); src/ts/process/mcp/toolCapability.ts (read: no prompt); src/ts/process/utility/slashUtility.ts; src/ts/process/commandRegistry.ts; src/ts/drive/binLeaveOut.ts; src/ts/process/utility/utilityConversation.svelte.ts (header comment); src/lib/Setting/Pages/AdvancedSettings.svelte; src/lang/en.ts utility.workspaces, utility.toolGrants, utility.toolAudit, toolApproval* -->

## MCP servers

An MCP (Model Context Protocol) server gives the assistant extra tools. Utility keeps its own list of servers, the server library, apart from the MCP modules of Roleplay (see [[Modules]]). A server in the library does nothing until you enable it in a workspace. Its tools are then offered to the assistant in conversations that use that workspace.

### Add and use a server

1. On the Utility screen choose **Manage workspaces** and select a workspace.
2. In the workspace's **Servers** section choose **Server library**, then **Add server**.
3. Choose the **Type**: **HTTP** or **Program (stdio)**. For HTTP enter the **URL**. For a program enter the **Command**, **Arguments** and **Environment variables**. Add **Secrets** if the server needs them. Choose **Save**.
4. Back in the workspace choose **Add server from library** and **Add** the server.

The library also has **Starters**, built-in entries that you copy with **Add**. There are two: DeepWiki (an HTTP server) and Filesystem (a program). The desktop app shows both. A Node server page shows Filesystem only when its server runs programs (see below); otherwise it shows DeepWiki. The Android app lists Filesystem as **Desktop app only**. The Filesystem starter asks for the **Folder the server may access** (on a Node server page, **Folder on the host that the server may access**). The folder is passed to the program as an argument. The app does not enforce it, because a program runs with your own user rights, or on a Node server with the rights of the server.

A secret is sent as a **Header**, a **Bearer token** or an **Environment variable**. A server can also ask you to **Sign in**. The app then says "Sign in through your browser" and asks you to paste the address of the page that fails to load afterwards. On a Node server page, sign-in and all requests to an HTTP server go through your Node server.

A server's tool calls ask first. The answers include **Allow once**, **Allow this server for this reply** and **Allow this server for the rest of this chat**. A workspace row for a server shows **Enabled**, **Changed**, **Missing** or **Unreadable**. If a server changed after you enabled it, the row says what it now connects to or runs, and **Accept change** takes the change. **Remove** takes the server out of the workspace.

### Limits by platform

| | Desktop app | Android app | Node server page |
|---|---|---|---|
| HTTP servers | Yes | Yes | Yes |
| Program (stdio) servers | Yes | No. The server is listed but offers no tools ("Desktop app only"). | Yes, when the server's owner sets `RISU_MCP_PROGRAMS=1`. Otherwise the server library does not show them. |

- The desktop app and a Node server can start a program only through these commands: `node`, `npm`, `npx`, `docker` and `uvx`, or a program you added in Advanced Settings, **Own programs** (a bare name or a full path, without arguments; on Windows an `.exe`). Such a program runs with all your rights on the computer (on a Node server, all the rights of the server's account), so add only one you trust. The first time a program starts, the app asks and shows the command, every argument and each environment entry (a secret's value is not shown). The answers are **Remember**, **This session**, **Once** and **Decline**. **Remember** keeps the approval on this device for exactly that command, arguments and environment (and, for a workspace server, its secret values), so a change to any of them asks again. **This session** holds until the app reloads, and **Once** asks again at the next use. A program you declined is not started on later runs until you choose **Ask again** in the workspace's servers (or until the app reloads).
- On a Node server page the program runs on the computer that hosts your server, with the server's own rights, so it can read and change its files, including the save folder with your chats and saved keys. The approvals are kept on your server and apply on every device you use it from. **This session** holds until the page reloads or the server restarts, and restoring a backup clears the approvals. A program stops 2 minutes after the last page that uses it is gone, or after 30 minutes without use, and starts again at its next use. The server passes it only basic environment variables and the ones you enter. See `server/node/readme.md`, "MCP programs". A scheduled run on the server can start the programs you tick on its schedule; saving the schedule allows them for that schedule only.
- A program runs with your own user rights (on a Node server, the server's). It is not limited to the folders you have granted access to, and the app does not guarantee it stays within them. Start only programs you trust.
- An HTTP address must start with `https://`. An `http://` address is accepted only for this device or a local network address. A local network address needs **Local network access** switched on for that server, after a warning that its requests and secrets go to that host. On a Node server page there is no **Local network access** switch. The server makes the request, and it reaches a local network address only when its operator sets `RISU_PROXY_ALLOW_PRIVATE=1`.
- A server that redirects to another address is refused. Enter its final URL in the server's settings.
- A server has to answer within 20 seconds, or its tools are left out of that reply.
- A server offers at most 64 tools, and one reply carries at most 128 server tools. Tools with an invalid or duplicate name are skipped. Each case shows a notice.
- The library holds at most 64 servers. A server has at most 16 secrets and 64 arguments.

Servers you add are saved on this device and in full `.rtb` backups. `.bin` backups leave them out, with their secrets, and the export warning names them.

<!-- src/lib/Utility/McpServerLibrary.svelte, McpServerEditor.svelte, McpServerSheet.svelte, WorkspaceServers.svelte, WorkspaceManager.svelte; src/ts/process/mcp/library/mcpStarters.ts; src/ts/process/mcp/library/mcpServerRecord.ts (SERVER_LIMITS, admitServerUrl); src/ts/process/mcp/stdioSpawn.ts (stdioSpawnRefusal); src/ts/process/utility/runServerTools.ts (listInto, SERVER_LISTING_BUDGET_MS); src-tauri/capabilities/desktop.json, desktop-npx-unix.json, desktop-npx-windows.json; src/ts/process/mcp/toolCapability.ts; src/ts/drive/binLeaveOut.ts; server/node/mcpPrograms.cjs, mcpProgramLaunch.cjs; src/lib/Setting/Pages/Advanced/OwnPrograms.svelte, src/ts/process/mcp/ownPrograms.ts; src/ts/process/mcp/nodePrograms.ts, stdioApproval.ts; src/lang/en.ts utility.servers, toolApproval* -->

## Other parts of the screen

- **History** lists saved conversations of every workspace, with a **Workspace** filter, **Resume**, **Delete** and **Delete all**. Deleting removes them from this device's history. Backup files you already made are not changed.
- **History limits** cap the saved conversations (for example "Most saved conversations"). The defaults are 200 conversations, 256 KiB per message, 64 KiB per summary, 4 MiB per conversation and 100 MiB in total. Lowering a limit does not delete any saved conversation.
- **Token cap** is the number of tokens one conversation may use before the app asks. 0 turns it off.
- **Compact now** summarizes earlier turns. The full text stays on screen.
- **Copy as Markdown** and **Save as .md** export the conversation.
- A conversation that cannot be saved says "This conversation is not saved. It is lost when you reload or close the app."
- Each workspace also has a **Skill library**, **Hooks** and **Scripts**. A hook is a rule that can block a message or a tool call, or add text for the assistant. A script is a Lua tool you write. The assistant can use it only after you approve it on this device.

<!-- src/lib/Utility/ConversationHistory.svelte, ConversationLimits.svelte; src/ts/process/utility/conversations/conversationLimits.ts (LIMIT_DEFAULTS); src/lib/Utility/WorkspaceHooks.svelte, WorkspaceScripts.svelte, LibraryPage.svelte; src/lang/en.ts utility.history, utility.limits, utility.capLabel, utility.notSavedNote, utility.hooks, utility.scripts, utility.library -->

## Where the data is stored

Task presets, workspaces, saved conversations, the skill library and MCP servers are saved on the device, in the app's own save format. Full `.rtb` backups carry them. A `.bin` backup has no place for them, so a `.bin` export leaves them out and the warning before the export names them. The "always" approvals and the tool approval log stay on the device, and, according to [[Changes from upstream]], a `.rtb` restore forgets the "always" answers (not verified: the restore code was not traced for this).

An older build refuses data that needs a newer one and keeps the data unchanged. For example, the first Android release refuses a profile that has ever held a Utility workspace, even after every workspace is deleted (see [[Changes from upstream]]).

<!-- src/ts/storage/store2/codec/manifest.ts, assemble.ts; src/ts/drive/binLeaveOut.ts; src/ts/drive/rtb/settingsFields.ts; src/lang/en.ts utility.toolAudit.help; docs/wiki/Changes-from-upstream.md lines 48 and 200 -->

## What is not supported

- Plain browser pages: the Utility screen is not available.
- Scheduled runs on a Node server page whose server has no paired schedule runner.
- Program (stdio) MCP servers on Android, and on a Node server page whose server does not set `RISU_MCP_PROGRAMS=1`.
- Linked folders on a Node server page.
- Tools with plugin models.
- Models other than OpenAI-compatible, Anthropic, Google and plugin models.
- Binary files in a workspace: files must be text.
- Changing the workspace in the middle of a conversation.

<!-- src/ts/process/utility/utilityConversation.svelte.ts (utilityRefusal); src/ts/process/utility/utilityAvailable.ts; src/ts/process/utility/runServerTools.ts; src/ts/process/mcp/folder/folderConsent.ts (folderAvailable); src/lang/en.ts utility.workspaces.reason, utility.workspaces.pickerLocked -->
