import { sha256Hex } from 'src/ts/assetHash'
import { productionRunCommitDeps, type RunCommitDeps } from 'src/ts/storage/commitWait'
import { bootBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { FOLDER_GRANT_ARG, folderArgString } from '../../mcp/folder/folderApproval'
import { grantAliases, listFolderGrants, OPEN_GRANTS_MAX, type FolderGrantView } from '../../mcp/folder/folderGrants'
import { folderRootKey } from '../../mcp/folder/folderUndo'
import { createPauseHold } from './nodePauses'
import type { PauseAuth } from './pausedCall'
import { createPauseLanding, takeBack } from './pauseLanding'
import type { PageRunReport, PauseRunnerSeams } from './scheduledRun'
import { chargeScheduleDay } from './scheduleClaimPort'
import type { ScheduleClaimTicket } from './scheduleClaimRegistry'
import type { ScheduleOwner } from './scheduleLedger'
import { reportPageRun } from './scheduleToolReport'
import { createToolPauses, type ToolPauses } from './toolPauses'
import type { ToolPauseCall } from './toolPausesFile'

/**
 * The waiting calls of the desktop app, as the runner reaches them (`pagePause`): the local store, its landing and the folder
 * permissions an approval holds under.
 */

/** The `folder` argument of the recorded call, or undefined when the call names none. */
function askedAlias(pause: ToolPauseCall): string | undefined {
    const args = pause.ask.args
    if (typeof args !== 'string') {
        return undefined
    }
    try {
        return folderArgString(JSON.parse(args), FOLDER_GRANT_ARG)
    } catch {
        return undefined
    }
}

/**
 * Whether the folder the question was asked about is still the one its call names: the alias rule of a run over the newest
 * folders, and the same folder key. A folder that took the name is another key.
 */
async function askedFolderHeld(rows: readonly FolderGrantView[], pause: ToolPauseCall): Promise<boolean> {
    const alias = askedAlias(pause)
    if (alias === undefined) {
        return false
    }
    const newest = [...rows].sort((a, b) => b.at - a.at).slice(0, OPEN_GRANTS_MAX)
    const named = grantAliases(newest).filter((entry) => entry.alias === alias)
    return named.length === 1 && await folderRootKey(named[0].view.canon) === pause.folderKey
}

/**
 * The permissions an approval holds under, from the assistant's remembered folders. `epoch` hashes all of them and is null
 * while the asked folder is not among them; `grants` counts those with "always". Whether a folder can be reached now is not a
 * revoke, so it is left out. Rejects when the list cannot be read.
 */
export async function desktopPauseBinding(pause: ToolPauseCall): Promise<PauseAuth> {
    const listed = await listFolderGrants()
    if (listed.ok === false) {
        throw new Error(`folder_grants_list was refused (${listed.code})`)
    }
    const rows = listed.grants.filter((view) => view.subject.kind === 'assistant' && view.subject.id === pause.assistant && view.duration === 'remembered')
    const grants = rows.filter((view) => view.always.changes).length
    if (!await askedFolderHeld(rows, pause)) {
        return { epoch: null, grants }
    }
    const held = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((view) => [view.id, view.canon, view.name, view.label, view.rights])
    return { epoch: await sha256Hex(new TextEncoder().encode(JSON.stringify(held))), grants }
}

/** The local store of the waiting calls over the folder permissions. */
export function createDesktopToolPauses(now: () => number = Date.now): ToolPauses {
    return createToolPauses({ binding: desktopPauseBinding, now })
}

export type DesktopPauseDeps = {
    now?: () => number
    commitDeps?: RunCommitDeps
    report?: (report: PageRunReport) => Promise<void>
}

/** The seam the desktop boot hands the runner as `pagePause`. */
export function createDesktopPagePause(owner: ScheduleOwner, deps: DesktopPauseDeps = {}): PauseRunnerSeams {
    const now = deps.now ?? Date.now
    const tickets = new Map<string, ScheduleClaimTicket>()
    const store = createDesktopToolPauses(now)
    const landing = createPauseLanding({ store, now, commitDeps: deps.commitDeps ?? productionRunCommitDeps(), report: deps.report ?? reportPageRun })
    return {
        // No outbox here, so nothing is ever full.
        outboxFull: async () => false,
        baselineStamp: bootBaselineStamp,
        takeBack,
        pauses: async () => ({
            create: store.create,
            list: store.list,
            read: store.read,
            claim: store.claim,
            finish: landing.finish,
            goesOn: true,
            proceed: store.proceed,
            again: store.again,
            chargeDay: chargeScheduleDay,
            ...createPauseHold(tickets, owner),
        }),
    }
}
