import { advertisedToolKey, type ToolLoopFolder, type ToolLoopGrantEntry, type ToolLoopGrants, type ToolLoopWorkspace } from '../request/toolLoop'
import { READ_SKILL_TOOL, WORKSPACE_TOOLS } from '../mcp/workspaceclient'
import { PURE_TOOLS, PURE_URL } from '../mcp/pureclient'
import { CHECKLIST_TOOL, CHECKLIST_URL } from '../mcp/checklistclient'
import { REMIND_TOOL, REMIND_URL } from '../mcp/remindclient'
import { DELEGATE_FOLDER_TOOL, DELEGATE_TOOL, DELEGATE_URL } from '../mcp/delegateclient'
import { FOLDER_GRANT_TOOLS, FOLDER_READ_TOOLS, FOLDER_WRITE_TOOLS } from '../mcp/folderclient'
import { FOLDER_GRANT_ARG, folderToolRightsAllow } from '../mcp/folder/folderApproval'
import { APPDATA_OPEN_TOOL, APPDATA_READ_TOOLS, APPDATA_TOOLS, APPDATA_URL } from '../mcp/appdata/appDataClient'
import { hybridIrisTools, IRIS_URL } from '../mcp/irisclient'
import type { RunSkill } from './library/runSkills'
import { parseWorkspaceServerUrl } from '../mcp/workspaceServerUrl'

/** The client URL of the workspace tools. */
export const WORKSPACE_URL = 'internal:workspace'
/** The client URL of the folder tools, read and write. */
export const FOLDER_URL = 'internal:folder'

export type AdvertisedTool = (typeof WORKSPACE_TOOLS)[number] & { mcpURL: string }

/**
 * The grant folder tools a run that holds `entries` is offered: a copy of each tool some entry's rights allow, whose `folder`
 * property is limited to the aliases and describes each alias's rights. Never the shared `FOLDER_GRANT_TOOLS` objects.
 */
function grantTools(entries: readonly ToolLoopGrantEntry[]): AdvertisedTool[] {
    const aliases = entries.map((entry) => entry.alias)
    const listing = entries.map((entry) => `${entry.alias}: ${entry.rights.join(', ')}`).join('; ')
    const description = `The granted folder, by the name it was given to you. Granted folders and what each allows: ${listing}.`
    return FOLDER_GRANT_TOOLS
        .filter((tool) => entries.some((entry) => folderToolRightsAllow(tool.name, entry.rights)))
        .map((tool) => {
            const schema = tool.inputSchema
            return {
                ...tool,
                inputSchema: {
                    ...schema,
                    properties: { ...schema.properties, [FOLDER_GRANT_ARG]: { type: 'string', enum: aliases, description } },
                },
                mcpURL: FOLDER_URL,
            }
        })
}

/** Every tool name a run can be offered by the app itself, whether or not a given run offers it. A server tool never takes one. */
export function builtInToolNames(): string[] {
    return [...PURE_TOOLS, ...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS, ...FOLDER_GRANT_TOOLS, ...WORKSPACE_TOOLS, READ_SKILL_TOOL, CHECKLIST_TOOL, REMIND_TOOL, DELEGATE_TOOL, ...APPDATA_TOOLS, ...hybridIrisTools()]
        .map((tool) => tool.name)
}

/** What an attended run without a workspace takes from the user's own list (`looseTools`): its skills and its servers' tools. */
export type LooseTools = { skills: readonly RunSkill[], servers: readonly AdvertisedTool[] }

const LOOSE_READ_SKILL_TOOL: AdvertisedTool = { ...READ_SKILL_TOOL, description: READ_SKILL_TOOL.description.replace('enabled for this workspace', 'enabled for this chat'), mcpURL: WORKSPACE_URL }

/** The names a server's tool cannot take in a run without a workspace: every built-in one except the workspace file tools, which such a run never offers. */
export function looseReservedNames(): Set<string> {
    const workspaceOnly = new Set(WORKSPACE_TOOLS.map((tool) => tool.name))
    return new Set(builtInToolNames().filter((name) => !workspaceOnly.has(name)))
}

export type AdvertisedFor = {
    /** The tools the request offers the model. */
    tools: AdvertisedTool[]
    /** The `advertisedToolKey` keys of exactly those tools; empty when none are offered. */
    advertised: Set<string>
}

/**
 * The tools a Utility or Hybrid run offers, and the set the gate holds the run's calls to. A run without a workspace is
 * offered no workspace, folder or file-system tool, and its `advertised` set makes the gate refuse a call to one the
 * model invents anyway. Its only tools are the pure built-in tools (`PURE_TOOLS`), and only when `pure` is true; the flag
 * is a boolean so a caller cannot put any other tool under it, and a run with a workspace ignores it. `checklist` adds the checklist tool (`update_checklist`) in either kind of run, a boolean for the same reason: after the pure tools without a workspace, after the workspace and folder tools with one. The two modes follow the same rule. `folder` names the real folder of a workspace the user
 * consented to on this device; a run of either mode whose folder belongs to the run's workspace is offered the folder read tools and then
 * the folder write tools, a `saf:` folder (Android) included. `scripts` are the approved workspace scripts of the run's workspace (already filtered and capped), appended
 * after the workspace and folder tools; `servers` are the tools the run's workspace servers
 * listed (already filtered and capped), appended after the scripts and keyed by their own URLs; both are offered only
 * with a workspace. `read_skill` is added only for a workspace with
 * at least one enabled library skill; the decision uses the passed list (config and records), never skill text. `assistantFolder` is the Node assistant's server folder: it earns the same folder tools, with or without a workspace, but a workspace folder of the
 * run comes first and the assistant folder adds tools only when there are none. Without a workspace they follow the pure tools and
 * precede the grant, checklist, reminder, delegation and app-data tools, none of which is dropped or reordered. `services` are the
 * tools of the servers picked for a scheduled run, online or local programs: honoured only without a workspace and never in
 * a read-only request, only for `wsmcp:` addresses, and appended last. `loose` is the user's list of library skills and servers for chats without a
 * workspace: honoured only without one and never in a read-only request, appended last. It is its own input, so `skills` and
 * `servers` still offer nothing without a workspace and a run whose owner does not pass it gets none. `helper` marks a sub-task's
 * request, offered only without a workspace: the pure tools, and of the folders passed the tools that `within`, the set its
 * turn's own request advertised, holds. Nothing else the input asks for is offered to it.
 */
export function advertisedFor(input: { mode: 'utility' | 'hybrid', workspace: ToolLoopWorkspace | null, folder?: ToolLoopFolder | null, skills?: readonly RunSkill[], scripts?: readonly AdvertisedTool[], servers?: readonly AdvertisedTool[], pure?: boolean, checklist?: boolean, remind?: boolean, delegate?: boolean, readOnly?: boolean, appData?: boolean, propose?: boolean, grants?: ToolLoopGrants | null, assistantFolder?: ToolLoopFolder | null, folderDelete?: boolean, services?: readonly AdvertisedTool[], loose?: LooseTools, helper?: { readonly within: ReadonlySet<string> } }): AdvertisedFor {
    // A read-only request is offered the pure tools alone, and only without a workspace: no checklist, delegation,
    // workspace, folder, script or server tool, whatever else the input asks for.
    if (input.readOnly === true) {
        const readOnlyTools: AdvertisedTool[] = input.workspace === null && input.pure === true ? PURE_TOOLS.map((tool) => ({ ...tool, mcpURL: PURE_URL })) : []
        return { tools: readOnlyTools, advertised: new Set(readOnlyTools.map((tool) => advertisedToolKey(tool.name, tool.mcpURL))) }
    }
    // `folderDelete: false` (an unattended run whose schedule may not delete) leaves `folder_delete` out of every folder tool list below.
    const deleteOffered = (tool: { name: string }): boolean => input.folderDelete !== false || tool.name !== 'folder_delete'
    // The grant tools of a run that holds assistant folder grants (never a read-only request, which returned above). Without a
    // workspace folder they follow the other tools; a workspace folder's own tools win and grants add none (they are never both held).
    const grantToolList: AdvertisedTool[] = input.grants != null && input.grants.entries.length > 0 ? grantTools(input.grants.entries).filter(deleteOffered) : []
    const folderToolList = (): AdvertisedTool[] => [...FOLDER_READ_TOOLS, ...FOLDER_WRITE_TOOLS]
        .filter(deleteOffered)
        .map((tool) => ({ ...tool, mcpURL: FOLDER_URL }))
    const assistantFolderTools: AdvertisedTool[] = input.assistantFolder != null ? folderToolList() : []
    if (input.helper !== undefined) {
        const { within } = input.helper
        const helperTools: AdvertisedTool[] = input.workspace !== null ? [] : [
            ...(input.pure === true ? PURE_TOOLS.map((tool) => ({ ...tool, mcpURL: PURE_URL })) : []),
            ...(assistantFolderTools.length > 0 ? assistantFolderTools : grantToolList).filter((tool) => within.has(advertisedToolKey(tool.name, tool.mcpURL))),
        ]
        return { tools: helperTools, advertised: new Set(helperTools.map((tool) => advertisedToolKey(tool.name, tool.mcpURL))) }
    }
    const checklistTools: AdvertisedTool[] = input.checklist === true ? [{ ...CHECKLIST_TOOL, mcpURL: CHECKLIST_URL }] : []
    // `appData` (default off; only a run registered as an app-data run sets it) adds the five read tools after the other tools of either kind
    // of run, never in a read-only request. `propose` (honoured only with `appData`) adds the Hybrid suggestion tools and
    // `app_open_character` after them, exactly together: the open tool is never offered without the chip that lets the person
    // see where it leads, and never to a run that cannot suggest.
    const appDataTools: AdvertisedTool[] = input.appData === true
        ? [
            ...APPDATA_TOOLS.filter((tool) => APPDATA_READ_TOOLS.includes(tool.name)).map((tool) => ({ ...tool, mcpURL: APPDATA_URL })),
            ...(input.propose === true
                ? [
                    ...hybridIrisTools().map((tool) => ({ ...tool, mcpURL: IRIS_URL })),
                    ...APPDATA_TOOLS.filter((tool) => tool.name === APPDATA_OPEN_TOOL).map((tool) => ({ ...tool, mcpURL: APPDATA_URL })),
                ]
                : []),
        ]
        : []
    if (input.workspace === null) {
        // `delegate` is offered only with the pure tools: a sub-task never holds a tool its parent could not be offered.
        const delegateTools: AdvertisedTool[] = input.delegate === true && input.pure === true ? [{ ...(assistantFolderTools.length + grantToolList.length > 0 ? DELEGATE_FOLDER_TOOL : DELEGATE_TOOL), mcpURL: DELEGATE_URL }] : []
        // `remind` is honored only here: a run with a workspace or a read-only request is never offered the reminder tool.
        const remindTools: AdvertisedTool[] = input.remind === true ? [{ ...REMIND_TOOL, mcpURL: REMIND_URL }] : []
        const serviceTools: AdvertisedTool[] = (input.services ?? []).filter((tool) => parseWorkspaceServerUrl(tool.mcpURL) !== null)
        const looseTools: AdvertisedTool[] = input.loose === undefined ? [] : [...(input.loose.skills.length > 0 ? [LOOSE_READ_SKILL_TOOL] : []), ...input.loose.servers]
        const pureTools: AdvertisedTool[] = [...(input.pure === true ? PURE_TOOLS.map((tool) => ({ ...tool, mcpURL: PURE_URL })) : []), ...assistantFolderTools, ...(assistantFolderTools.length === 0 ? grantToolList : []), ...checklistTools, ...remindTools, ...delegateTools, ...appDataTools, ...serviceTools, ...looseTools]
        return { tools: pureTools, advertised: new Set(pureTools.map((tool) => advertisedToolKey(tool.name, tool.mcpURL))) }
    }
    const offered = input.skills !== undefined && input.skills.length > 0 ? [...WORKSPACE_TOOLS, READ_SKILL_TOOL] : WORKSPACE_TOOLS
    // A folder on an Android phone (a `saf:` canon) is offered the same read and write tools as a desktop folder.
    const folderTools: AdvertisedTool[] = input.folder != null && input.folder.workspaceId === input.workspace.id
        ? folderToolList()
        : assistantFolderTools
    const tools: AdvertisedTool[] = [...offered.map((tool) => ({ ...tool, mcpURL: WORKSPACE_URL })), ...folderTools, ...(folderTools.length === 0 ? grantToolList : []), ...checklistTools, ...(input.scripts ?? []), ...(input.servers ?? []), ...appDataTools]
    return { tools, advertised: new Set(tools.map((tool) => advertisedToolKey(tool.name, tool.mcpURL))) }
}
