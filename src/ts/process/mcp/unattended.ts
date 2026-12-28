import type { RPCToolCallContent } from './mcplib'
import type { FolderCode } from './folder/folderBackend'
import { classifyCapability, type CapabilityClass } from './toolCapability'
import { parseWorkspaceServerUrl } from './workspaceServerUrl'
import type { ToolRefusalReason, ToolStepOutcome, UnattendedException, UnattendedPolicy, UnattendedReason, UnattendedRun, UnattendedSnapshot } from '../request/toolLoop'

/**
 * The decision of a tool call in a run nobody watches. Everything here is pure or takes the run's own seam: this module
 * holds no platform import, because the schedule runner page loads it.
 */

/** The closed set of reasons an unattended refusal carries. The record's exception rows and the page's report accept exactly these. */
export const UNATTENDED_REASONS: readonly UnattendedReason[] = ['tools-off', 'files-off', 'class', 'no-row', 'change-limit', 'no-undo-copy', 'runnable-name', 'log-unwritable', 'workspace-full', 'workspace-off', 'folder-missing', 'refused', 'services-off', 'folder-access', 'checklist-changed']

const PURE_URL = 'internal:pure'
const DELEGATE_URL = 'internal:delegate'
const FOLDER_URL = 'internal:folder'
const APPDATA_URL = 'internal:appdata'
const IRIS_URL = 'internal:iris'
const CHECKLIST_URL = 'internal:checklist'

/**
 * The gate of one call on the tool authority read for it: null lets the call go on to the rest of the decision, otherwise the
 * reason it is refused. With tools off every call is refused `tools-off`. The pure and delegation tools, the folder reads and
 * writes of an assistant folder (needing the folder switch), the deletes there (needing the delete switch with the folder switch, else `class`), the app-data and suggestion tools (needing the app-data switch), the checklist where the run was offered it, and a tool of a picked server, online or a local program (the
 * address names a pick's id and definition hash; any other `wsmcp:` server is `services-off`) go on; every other pair,
 * including an instruction write, another network or stdio address, code, data, memory, reminders
 * and an unknown tool, is `class`.
 */
export function unattendedGate(url: string, cap: CapabilityClass, snap: { readonly tools: boolean, readonly files: boolean, readonly services?: readonly { readonly id: string, readonly hash: string }[], readonly appData?: boolean, readonly deletes?: boolean, readonly checklist?: boolean }): UnattendedReason | null {
    if (!snap.tools) {
        return 'tools-off'
    }
    const server = parseWorkspaceServerUrl(url)
    if (server !== null) {
        return snap.services?.some((pick) => pick.id === server.id && pick.hash === server.hash) === true ? null : 'services-off'
    }
    if ((url === PURE_URL || url === DELEGATE_URL) && cap === 'free') {
        return null
    }
    if (url === FOLDER_URL && (cap === 'folder-read' || cap === 'folder-write')) {
        return snap.files ? null : 'files-off'
    }
    if (url === FOLDER_URL && cap === 'folder-delete' && snap.files && snap.deletes === true) {
        return null
    }
    if ((url === APPDATA_URL || url === IRIS_URL) && (cap === 'read' || cap === 'free') && snap.appData === true) {
        return null
    }
    if (url === CHECKLIST_URL && cap === 'free' && snap.checklist === true) {
        return null
    }
    return 'class'
}

/**
 * The gate with the authority read fresh for this call: a read that rejects or answers `ok: false` counts as tools off, so a
 * failed read refuses. Never rejects.
 */
export async function gateUnattendedCall(run: UnattendedRun, url: string, cap: CapabilityClass): Promise<UnattendedReason | null> {
    let snap: UnattendedSnapshot
    try {
        snap = await run.snapshot()
    } catch {
        return 'tools-off'
    }
    if (snap.ok !== true) {
        return 'tools-off'
    }
    return unattendedGate(url, cap, snap)
}

/** What decided that a folder change could not be covered without asking. */
export type TierMissState = {
    /** The change keeps an Undo copy (the tier's own condition). */
    readonly undoKept: boolean
    /** The change names or makes something a machine can run. */
    readonly runnable: boolean
    /** The reply's change count had no room. */
    readonly spent: boolean
    /** The cover's own log entry could not be written. */
    readonly auditBroken: boolean
}

/** The reason a folder write that no row covered is refused instead of asked, from the first miss in the order the tier judges them. */
export function tierMissReason(state: TierMissState): UnattendedReason {
    if (!state.undoKept) {
        return 'no-undo-copy'
    }
    if (state.runnable) {
        return 'runnable-name'
    }
    if (state.spent) {
        return 'change-limit'
    }
    if (state.auditBroken) {
        return 'log-unwritable'
    }
    return 'no-row'
}

/**
 * Whether a tier miss of a folder write may be put to the run's approver instead of refused. `log-unwritable` never is: a log
 * that cannot be written cannot record the approval.
 */
export function isPausableReason(reason: UnattendedReason): boolean {
    return reason === 'no-row' || reason === 'change-limit' || reason === 'no-undo-copy' || reason === 'runnable-name'
}

/** What a refusal looks like to the mapping: a decision of the gate or the tag of an executed call's result. */
export type RefusalShape = {
    readonly outcome: ToolStepOutcome
    readonly reason?: ToolRefusalReason
    readonly code?: FolderCode
    /** Set only by the unattended gate and tier: the reason is already one of the closed set. */
    readonly unattendedReason?: UnattendedReason
}

function reasonOfCode(code: FolderCode): UnattendedReason | null {
    switch (code) {
        case 'workspace-full':
            return 'workspace-full'
        case 'not-consented':
        case 'folder-unsupported':
            return 'workspace-off'
        case 'root-missing':
        case 'root-revoked':
        case 'identity-changed':
            return 'folder-missing'
        case 'link':
        case 'floor':
        case 'invalid':
        case 'no-right':
        case 'once-used':
        case 'sync-folder':
            return 'refused'
        default:
            return null
    }
}

function reasonOfStepReason(reason: ToolRefusalReason | undefined): UnattendedReason | null {
    switch (reason) {
        case 'unadvertised':
        case 'floor':
        case 'deny-list':
        case 'hook':
            return 'refused'
        case 'no-folder':
            return 'workspace-off'
        case 'folder-missing':
            return 'folder-missing'
        default:
            return null
    }
}

/**
 * The reason an unattended run reports for a refusal, or null when the outcome is not an exception of the run: a stop, an
 * error, a wind-down, a changed server or file, a grant ended, a limit of the native run and every other code pass through
 * untouched. Only a `refused` outcome is ever in the domain; a code decides before the reason.
 */
export function exceptionReasonOf(shape: RefusalShape): UnattendedReason | null {
    if (shape.outcome !== 'refused') {
        return null
    }
    if (shape.unattendedReason !== undefined) {
        return shape.unattendedReason
    }
    if (shape.code !== undefined) {
        return reasonOfCode(shape.code)
    }
    return reasonOfStepReason(shape.reason)
}

/** What the model hears and how the loop counts a call the policy refused. `skip` is refused, `deny` and `notify` are denied. */
export function policyAnswer(name: string, policy: UnattendedPolicy): { content: RPCToolCallContent[], outcome: 'denied' | 'refused' } {
    return policy === 'skip'
        ? { content: [{ type: 'text', text: `Skipped in this scheduled run: ${name}` }], outcome: 'refused' }
        : { content: [{ type: 'text', text: `Not allowed in this scheduled run: ${name}` }], outcome: 'denied' }
}

/** The class of a call as its authorization judged it: the same synchronous classification, never read from the result. */
export function exceptionCap(url: string | undefined, name: string, args: unknown): string | null {
    try {
        return classifyCapability(url ?? '', name, args)
    } catch {
        return null
    }
}

/** Reports one refused call to the run. Called exactly once per call in the domain; a throw never changes the call. */
export function raiseException(run: UnattendedRun, name: string, cap: string | null, reason: UnattendedReason): void {
    const row: UnattendedException = { tool: name, cap, outcome: run.policy === 'skip' ? 'skipped' : 'denied', reason }
    try {
        run.onException(row)
    } catch (error) {
        console.error(error)
    }
}

/**
 * The execution-time seam of `callMCPTool`: a dispatched call whose result is a refusal in the domain (read or write) takes
 * the policy once. The backend's own text and the loop outcome are kept; only the report row is added.
 */
export function noteExecutionRefusal(run: UnattendedRun, name: string, url: string | undefined, args: unknown, outcome: ToolStepOutcome, tag: { readonly code?: FolderCode } | undefined): void {
    const reason = exceptionReasonOf({ outcome, code: tag?.code })
    if (reason === null) {
        return
    }
    raiseException(run, name, exceptionCap(url, name, args), reason)
}
