import { alertConfirm, alertToolApproval, type ToolApprovalActionPart, type ToolApprovalFolderCard, type ToolApprovalRunClass } from 'src/ts/alert'
import { language } from 'src/lang'
import { consentLabelLines } from './consentLabel'
import { parseMcpUrl, quoteForConsent, stdioSpecHash } from './stdioSpec'
import { isWorkspaceServerUrl, parseWorkspaceServerUrl } from './workspaceServerUrl'
import { SCRIPT_URL } from './toolCapability'

/** What the user is asked to decide about one model-driven tool call. */
export type ToolApprovalRequest = {
    /** The tool the model called. */
    tool: string
    /** The client the call is routed to. */
    url: string
    kind: 'mutating' | 'third-party'
    /** A readable, plain-text rendering of the call and its arguments. */
    summary: string
    /** Display-only lines naming the run that asks (conversation, assistant, workspace); never read by a decision. */
    run?: readonly string[]
    /**
     * Set for a workspace call, which gets the structured dialog: its action line, whether it changes instruction
     * files, the replacement text of an edit, and whether "always for this workspace" is offered.
     */
    view?: {
        action: ToolApprovalActionPart[]
        instructionTarget: boolean
        replacement: string | null
        offerAlways: boolean
        /** Display only. Set when the run has no workspace: "always" then covers all chats without one. */
        noWorkspace?: boolean
        /** "Allow this server for the rest of this chat" is offered. */
        offerServer?: boolean
        /** "Allow this class for this reply" is offered, naming `runClass` (a bound workspace's file write or delete, a real folder's file changes or deletes, or a workspace server's class). */
        offerRun?: boolean
        runClass?: ToolApprovalRunClass
        /** Set for a write to a real folder: the card of what changes. */
        folder?: ToolApprovalFolderCard
        /** Set on a folder card that asks because the reply's count of changes allowed without asking is spent. */
        capReached?: number
        /** Set on a folder card that offers the file-changes answers: the reply's count the note names. */
        changeLimit?: number
        /** Display only. Set on every card of an assistant folder grant: the folder's alias, with its bidi controls escaped. */
        grantFolder?: string
        /** Display only. Set on a grant card of a Session grant that offers "always": that "always" ends with the session. */
        grantSession?: boolean
        /** Display only. Set on a folder card of an assistant's server folder: its "always" is the assistant's saved file-changes approval. */
        assistantFolder?: boolean
        /** Display only. Set on a folder_write card of an armed assistant folder grant that asks although it allows new files without asking: why. */
        autoReason?: 'exists' | 'runnable' | 'no-undo' | 'spent'
        /** Display only. Set with `autoReason` `spent`: the allowance per reply that is used up. */
        autoLimit?: number
    }
}

/**
 * How a client URL is named in an approval dialog. Built-in and http(s) URLs are shown as they are. A `stdio:` URL
 * carries a program with its arguments and environment, so only the command (escaped) and the first 8 hex digits of
 * the spec hash are shown; the full spec is shown by the spawn consent alone. A `stdio:` URL that names another URL
 * shows its scheme, host and port; one that cannot be read shows a fixed marker.
 */
export async function describeServer(url: string): Promise<string> {
    if(url === SCRIPT_URL) {
        return 'workspace script'
    }
    if(isWorkspaceServerUrl(url)) {
        return await describeWorkspaceServer(url)
    }
    const parsed = parseMcpUrl(url)
    switch(parsed.kind) {
        case 'stdio-spawn': {
            const hash = await stdioSpecHash(parsed.spec)
            return `stdio: ${quoteForConsent(parsed.spec.command).slice(1, -1)} (${hash.slice(0, 8)})`
        }
        case 'stdio-url': {
            try {
                const inner = new URL(parsed.url)
                return `stdio: ${quoteForConsent(`${inner.protocol}//${inner.host}`).slice(1, -1)}`
            } catch {
                return 'stdio: (invalid spec)'
            }
        }
        case 'stdio-invalid':
            return 'stdio: (invalid spec)'
        default:
            return url
    }
}

/**
 * A workspace server is named by its current record: "<name> (<origin>)", or "<name> (stdio)", both escaped. The label
 * comes from the record, never from the URL, so an id the model made up names nothing; a record that is gone or cannot
 * be read gives a fixed marker.
 */
async function describeWorkspaceServer(url: string): Promise<string> {
    const parsed = parseWorkspaceServerUrl(url)
    if(parsed === null) {
        return 'workspace server: (invalid address)'
    }
    const [{ DBState }, { readServerList }] = await Promise.all([
        import('src/ts/stores.svelte'),
        import('./library/mcpServerRecord'),
    ])
    const list = readServerList(DBState.db.utilityMcpServers)
    const holders = list.ok ? list.entries.filter(item => typeof item.raw === 'object' && item.raw !== null && (item.raw as { id?: unknown }).id === parsed.id) : []
    if(holders.length !== 1 || holders[0].read.ok === false) {
        return 'workspace server: (removed server)'
    }
    const record = holders[0].read.record
    const name = quoteForConsent(record.name).slice(1, -1)
    if(record.kind !== 'http') {
        return `${name} (stdio)`
    }
    try {
        return `${name} (${quoteForConsent(new URL(record.http?.url ?? '').origin).slice(1, -1)})`
    } catch {
        return `${name} (invalid address)`
    }
}

export type ToolDecision = 'once' | 'always' | 'server' | 'run' | 'deny'

/** The most characters of a call's summary that the prompt shows. */
export const TOOL_SUMMARY_LIMIT = 800

export type ToolApprovalOptions = {
    /** The run's Stop signal: a run that is already stopped is denied without asking. */
    signal?: AbortSignal | null
    /** Offers Stop on the card: it denies the call and runs `onStop`. */
    stop?: { label: string, onStop: () => void }
}

/**
 * Asks the user whether one tool call may run. The prompt is plain text. A run that was stopped before the
 * question is denied without showing it. `always` is returned only when the request offered it.
 */
export async function askToolApproval(request: ToolApprovalRequest, options?: ToolApprovalOptions): Promise<ToolDecision> {
    if(options?.signal?.aborted === true) {
        return 'deny'
    }
    const server = await describeServer(request.url)
    const run = consentLabelLines(request.run)
    if(request.view) {
        return await alertToolApproval({
            server,
            summary: request.summary,
            ...(run.length > 0 ? { run } : {}),
            ...request.view,
        }, { signal: options?.signal ?? null, ...(options?.stop === undefined ? {} : { stop: options.stop }) })
    }
    const base = language.mcpAccessPrompt
        .replace('{{tool}}', () => server)
        .replace('{{action}}', () => request.summary)
    const text = run.length > 0 ? run.join('\n') + '\n\n' + base : base
    return (await alertConfirm(text, { signal: options?.signal ?? null, ...(options?.stop === undefined ? {} : { stop: options.stop }) })) ? 'once' : 'deny'
}
