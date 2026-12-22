# Hybrid folder tools

In Hybrid mode the assistant can read and change the text files of a real folder on your computer. These are the same folder tools that Utility mode has, and a Hybrid conversation gets them under exactly the rules of Utility mode.

The tools need a workspace that has a linked folder. They work only in the desktop app. On Android a Hybrid conversation has no folder tools.

<!-- Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md (MC-11880); src/ts/process/utility/advertisedFor.ts (advertisedFor); src/ts/process/mcp/folder/folderConsent.ts (folderAvailable) -->

## Hybrid, Utility and Roleplay

Home can show three modes. You choose which ones in **Home modes** (not verified: the menu path to it in Settings was not opened):

- **Roleplay**: "Carry on stories with characters".
- **Hybrid**: "Work on writing or code with an assistant that speaks in a persona you set".
- **Utility**: "Hand off a task, no character needed".

Hybrid and Utility run on the same screen. The **Mode** choice on that screen switches between them. It is locked once a conversation has started ("Start New to switch."). A Hybrid conversation sends the persona of its task preset first. It adds nothing from a character, a user persona, a lorebook or a chat. Roleplay chats do not use the folder tools, and this page does not cover them (not verified: I traced only the Hybrid and Utility send path).

<!-- src/lang/en.ts (settingsShellModes*, utility.mode); src/ts/process/utility/utilityPrompt.ts; src/lib/Utility/UtilityScreen.svelte; Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md (S4) -->

## Setting it up

1. Make sure Hybrid is shown. The Hybrid entry appears in the plus sheet of the chat screen and in the mode switcher on Home when Hybrid is turned on under **Home modes** (not verified: the exact toggle label in the Settings page was not opened).
2. Create a task preset with a persona. Hybrid needs one. Without any preset the screen says "There are no task presets yet. Create a persona preset to start." A preset without a persona gets "This preset has no persona." The persona text is sent exactly as written: {{user}}, {{char}} and other macros are not replaced.
3. Choose **Manage workspaces** and create or select a workspace. In its **Folder** section press **Choose folder** and pick a folder in the system dialog. This section appears only in the desktop app.
4. Back on the Hybrid screen, pick the workspace in the **Workspace** list. The workspace stays the same for the whole conversation. Without a workspace the screen says "Without a workspace, Hybrid has no file tools."
5. Start the conversation. At each send the app checks that the folder is still linked on this device and still there. If it is not, you see "This workspace's folder isn't available, so this reply runs without it." and the reply runs without folder tools.

**Remove folder** unlinks the folder. The folder and its files are not changed.

<!-- src/lib/Utility/WorkspaceManager.svelte (folderOn block); src/lib/Utility/UtilityScreen.svelte; src/lib/ChatShell/PlusSheet.svelte; src/lang/en.ts (utility.*, utility.workspaces.*); src/ts/process/utility/utilityConversation.svelte.ts (resolveRunFolder and the send path that calls advertisedFor) -->

## What the model can do

The model is offered seven folder tools next to the workspace file tools. Names are exact: the tool descriptions tell the model to list first and then use the names as listed.

Read tools. They run without asking you.

| Tool | Arguments | What it does |
|---|---|---|
| `folder_list` | `dir` (optional) | Lists a directory. With no `dir` it lists the top of the folder. |
| `folder_read` | `path`, `offset` (optional), `limit` (optional) | Reads a text file by line range. At most 64 KiB of text come back per call. |
| `folder_search` | `query`, `path_prefix` (optional), `case_sensitive` (optional, default false) | Finds lines that contain the text. It is a plain substring search, not a pattern. |

Write tools. Each one asks you first (see Approval).

| Tool | Arguments | What it does |
|---|---|---|
| `folder_write` | `path`, `text` | Creates a file, or replaces the whole text of an existing one. |
| `folder_edit` | `path`, `old_text`, `new_text`, `replace_all` (optional, default false) | Replaces text in an existing text file. `old_text` must match exactly once unless `replace_all` is true. |
| `folder_move` | `from`, `to` | Moves or renames a file. It keeps the content and never replaces an existing file. |
| `folder_delete` | `path` | Deletes a file. A copy is kept for Undo when the file is 5 MiB or smaller. |

<!-- src/ts/process/mcp/folderclient.ts (FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS); src/ts/process/mcp/toolCapability.ts (folder-read has no prompt, folder-write prompts); src/ts/process/utility/advertisedFor.ts -->

## Approval

Every write tool shows an approval card before anything changes. The app builds the card from the bytes the write will put on disk, not from the model's reply text. The card shows:

- what will happen, for example "Replace edit.txt";
- the lines added and removed, as a short diff;
- "Undo available" or "No undo for this file";
- the call itself.

You can answer **Allow once** or **Deny**. The card has no "always allow" button and no "this reply" button. If you deny, nothing is written and the model gets the text "Denied by the user" with the tool name. Utility mode shows the same card; Hybrid has no wording of its own.

If a file changes between the preview and the write, nothing is written and the model is told to call the tool again. After three such refusals for one path in one reply, that path is closed for the rest of that reply.

<!-- src/ts/process/mcp/toolAuthorize.ts (folderPlan branch, "Once or deny only"); src/ts/alert.ts (ToolApprovalFolderCard); src/lang/en.ts (toolApproval*); src/ts/process/mcp/folder/folderApproval.ts (FOLDER_CHANGED_CAP); Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (H2, H3) -->

## Refusals that no approval changes

- Files whose names look like secrets are never read or changed. Examples from the source: `.env` (but not `.env.example`, `.env.sample` or `.env.template`); files ending in `.pem`, `.key`, `.p12`, `.pfx`, `.jks` or `.keystore`; names starting with `id_rsa`, `id_dsa`, `id_ecdsa` or `id_ed25519`; `.netrc`, `.npmrc`, `.pypirc`, `.git-credentials`, `credentials.json` and `keystore.properties`; and everything under `.ssh`, `.gnupg`, `.aws`, `.kube`, `.azure`, `.password-store` and the profile folders of Chrome, Edge, Brave, Chromium, Vivaldi, Opera, Firefox and Thunderbird (including the beta, dev and canary channels of Chrome and Edge, and Flatpak installs) and the gcloud config; also `.pgpass`, `pgpass.conf`, `application_default_credentials.json`, `credentials.db`, `access_tokens.db` and files ending in `.kdb`, `.kdbx` or `.ppk`. This list is not complete: the source also refuses, for example, `_netrc`, `.docker/config.json` and `.git/config` for reading, and refuses any write, edit, move or delete on a path inside `.git`. The workspace manager says "Files whose names look like secrets, such as .env files and private keys, are never sent to the AI provider." and "Secret files are recognized by name only. Any other file in the folder can be sent to the AI provider."
- The deny rules of the workspace apply to folder tools too.
- A secret file and a deny rule give the same refusal text: "Tool folder_read is not allowed in this workspace." (with the name of the tool). It never names the rule or the path.
- The app refuses to link a whole drive, your user folder, a folder that holds or sits inside the app's own data, or a folder that is or sits inside a key folder such as `.ssh`, or a folder named like a browser or mail data folder, such as `Google`, `Microsoft`, `Chromium`, `Vivaldi`, `Thunderbird` or `Application Support`.

<!-- src/ts/process/mcp/folder/folderFloor.ts (readFloor and its constants); src/ts/process/mcp/toolAuthorize.ts (PATH_RULE_URLS, folderFloorRefuses); src/lang/en.ts (utility.workspaces.folderRefused*, folderSecretNote, folderDisclaimer); Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (H4) -->

## Undo

A tool step for a write that has a saved copy shows an **Undo** button. For one file the result reads "Restored 1 of 1 file." **Recent folder changes** in the workspace manager lists earlier changes with their own **Undo** buttons. A file over 5 MiB cannot be restored ("{name} is over 5 MiB, so it can't be restored."). If a file changed after the AI edited it, you see "Files changed after the AI's edit" with **Restore anyway** and **Skip changed files**. After **Remove folder**, the undo history stays on this device for up to 30 days and comes back if you choose the same folder again.

<!-- src/lang/en.ts (utility.workspaces.folderUndo*, folderRemoveConfirm, folderRecentChanges); src/lib/Utility/ToolStepList.svelte; src/lib/Utility/WorkspaceManager.svelte; Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (H2) -->

## How the reply is shown

A Hybrid reply is shown as plain text. It is not parsed as Markdown, HTML or CBS. If the model repeats `<b>bold?</b>` from a file, you see those characters. Utility replies work the same way. A later change may add sanitized Markdown to Hybrid and Utility replies (decision MC-11881).

<!-- src/lib/Utility/UtilityScreen.svelte (reply text node); Agents/Findings-2026-12-14-hybrid-folder-tools-sizing.md (S3, MC-11881); Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (H1) -->

## Platforms

| Platform | Folder tools in Hybrid |
|---|---|
| Desktop app (Windows, Linux, macOS) | Available. Only Windows was run by hand. |
| Android app | Not available. The Hybrid screen works, but the **Folder** section does not appear and no folder is linked. |
| Plain web page | Not available. The Hybrid and Utility screens need the desktop or Android app with a writable store. |

<!-- src/ts/process/mcp/folder/folderConsent.ts (folderAvailable); src/lib/Utility/utilityGate.ts (utilityVisible); src/lib/Utility/WorkspaceManager.svelte (folderOn); Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (Not run) -->

## What is not verified

- Windows was checked by hand on a synthetic folder with a mock model endpoint (rows H1 to H4, all PASS): a read, a write with Allow once and Undo, Deny, and a refused `.env`.
- macOS and Linux were not run by hand. The PC findings file says CI unit rows cover them (not verified: no CI result was opened for this page).
- Android was not run.
- Not run: Hybrid with a workspace that has deny rules, a streamed Hybrid reply with folder tools, the changed-file limit in a live run, and a restart between a write and its Undo.
- The audit entry that an Undo writes (mode `hybrid`) was not looked at in the running app. A unit test is its only evidence.
- The `.env` refusal was not separated from a deny rule by a control run, because the workspace had no deny rules.

<!-- Agents/Findings-2026-12-14-hybrid-folder-pc-rows.md (Verdicts, Not run, H2, H4) -->
