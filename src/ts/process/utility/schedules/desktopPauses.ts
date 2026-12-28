import { sha256Hex } from 'src/ts/assetHash'
import { productionRunCommitDeps, type RunCommitDeps } from 'src/ts/storage/commitWait'
import { bootBaselineStamp } from 'src/ts/storage/store2/baselineStamp'
import { FOLDER_GRANT_ARG, folderArgString } from '../../mcp/folder/folderApproval'
import { grantAliases, listFolderGrants, OPEN_GRANTS_MAX, setFolderGrantAlways, type FolderGrantView } from '../../mcp/folder/folderGrants'
import { folderRootKey } from '../../mcp/folder/folderUndo'
import { createPauseHold } from './nodePauses'
import type { PauseAnswerDeps } from './pauseAnswer'
import type { PauseAuth } from './pausedCall'
import { createPauseLanding, takeBack, type PauseLandingDeps } from './pauseLanding'
import type { PauseWatchSource } from './pauseWatch'
import type { PageRunReport, PauseRunnerSeams } from './scheduledRun'
import { chargeScheduleDay } from './scheduleClaimPort'
import type { ScheduleClaimTicket } from './scheduleClaimRegistry'
import type { ScheduleOwner } from './scheduleLedger'
import { reportPageRun } from './scheduleToolReport'
import { createToolPauses, type ToolPauses } from './toolPauses'
import { setToolPausesListener, type ToolPauseCall } from './toolPausesFile'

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
    const rows = rememberedOf(listed.grants, pause.assistant)
    const grants = rows.filter((view) => view.always.changes).length
    if (!await askedFolderHeld(rows, pause)) {
        return { epoch: null, grants }
    }
    const held = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map((view) => [view.id, view.canon, view.name, view.label, view.rights])
    return { epoch: await sha256Hex(new TextEncoder().encode(JSON.stringify(held))), grants }
}

/** The remembered folders of one assistant, as a run of it may open them. */
function rememberedOf(views: readonly FolderGrantView[], assistant: string): FolderGrantView[] {
    return views.filter((view) => view.subject.kind === 'assistant' && view.subject.id === assistant && view.duration === 'remembered')
}

/**
 * Whether the "always" of the asked folder, picked by its key, is on. A folder that cannot be listed or found reads as on, so
 * "Always" is not offered for it.
 */
async function readFolderAlways(assistant: string, pause: { folderKey?: string }): Promise<boolean> {
    const listed = await listFolderGrants()
    if (listed.ok === false || pause.folderKey === undefined) {
        return true
    }
    for (const view of rememberedOf(listed.grants, assistant)) {
        if (await folderRootKey(view.canon) === pause.folderKey) {
            return view.always.changes
        }
    }
    return true
}

/**
 * Turns "always" for file changes on in the asked folder, picked among the opened folders by its key only: another folder
 * with its name never gets it. Fails when that folder cannot be opened or the setting would not be kept.
 */
async function setFolderAlways(assistant: string, pause: { folderKey?: string }): Promise<{ ok: boolean }> {
    if (pause.folderKey === undefined) {
        return { ok: false }
    }
    const { openRunFolders } = await import('./runFolderGrants')
    const folders = await openRunFolders(assistant)
    try {
        const entry = folders.grants?.entries.find((candidate) => candidate.rootKey === pause.folderKey)
        if (entry === undefined) {
            return { ok: false }
        }
        const set = await setFolderGrantAlways({ kind: 'assistant', id: assistant }, entry.handle, 'changes')
        return { ok: set.ok === true && set.kept }
    } catch (error) {
        console.error('Schedules: The folder setting of a waiting call was not saved:', error)
        return { ok: false }
    } finally {
        folders.close()
    }
}

/** The local store of the waiting calls over the folder permissions. */
export function createDesktopToolPauses(now: () => number = Date.now): ToolPauses {
    return createToolPauses({ binding: desktopPauseBinding, now })
}

export type DesktopPauseDeps = {
    now?: () => number
    commitDeps?: RunCommitDeps
    report?: (report: PageRunReport) => Promise<void>
    applyCards?: PauseLandingDeps['applyCards']
}

/** Applies the cards of a landed reply, as a run's page report does for a run that never waited. */
const applyLandedCards: PauseLandingDeps['applyCards'] = async (run, facts) => {
    const { holdRunCards, applyRunCards } = await import('./runCardApply')
    holdRunCards(run, facts)
    await applyRunCards({ run, replied: true })
}

/**
 * The desktop app's source of the question watcher: the local store, read again after every write of it. An answer that was
 * stored asks for a pass through `trigger`, so the run goes on at once.
 */
export function createDesktopPauseWatch(deps: { trigger: () => void, now?: () => number }): PauseWatchSource {
    const store = createDesktopToolPauses(deps.now)
    const post: PauseAnswerDeps['post'] = async (key, body) => {
        const answered = await store.answer(key, body)
        if (answered.status === 200) {
            deps.trigger()
        }
        return answered
    }
    return {
        list: store.list,
        onChange: (read) => {
            setToolPausesListener(read)
            return () => setToolPausesListener(null)
        },
        // A landing here is written into the conversation by the page itself.
        gone: () => { },
        answer: async (key) => {
            const { answerQuestion, defaultPauseAnswerDeps } = await import('./pauseAnswer')
            await answerQuestion(key, { ...defaultPauseAnswerDeps, read: store.read, post, readGrant: readFolderAlways, setGrant: setFolderAlways, rememberedFolders: true })
        },
    }
}

/** Shows the notice for each question a restore dropped, then removes its marker. */
export async function noticeDroppedPauses(): Promise<void> {
    const { drainDroppedOutbox } = await import('./nodeOutboxDrain')
    const store = createDesktopToolPauses()
    await drainDroppedOutbox({
        // The app has no outbox; only its waiting calls are drained.
        list: async () => ({ status: 404, body: null }),
        pauseCapable: async () => true,
        pauseList: store.list,
        pauseRemove: store.remove,
    })
}

/** The seam the desktop boot hands the runner as `pagePause`. */
export function createDesktopPagePause(owner: ScheduleOwner, deps: DesktopPauseDeps = {}): PauseRunnerSeams {
    const now = deps.now ?? Date.now
    const tickets = new Map<string, ScheduleClaimTicket>()
    const store = createDesktopToolPauses(now)
    const landing = createPauseLanding({
        store, now, commitDeps: deps.commitDeps ?? productionRunCommitDeps(), report: deps.report ?? reportPageRun,
        applyCards: deps.applyCards ?? applyLandedCards,
    })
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
