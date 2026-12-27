import { language } from 'src/lang'
import { alertPausedCall, alertToast, type ToolApprovalView } from 'src/ts/alert'
import { readFolderChangeLimit } from '../../mcp/folder/folderTier'
import { consentLabelLines } from '../../mcp/consentLabel'
import { describeServer } from '../../mcp/toolApproval'
import { assistantLabel, findAssistant } from '../assistants/assistantModel'
import { readFileChangesGrant, setFileChangesGrant } from '../nodeWorkspace/nodeWorkspace'
import { pauseAnswer, pauseRead, type RunnerAnswer } from './nodeRunnerTransport'
import { readQuestion, type PauseAnswerBody, type Question } from './pausedCall'
import { noticeName, pauseStateText } from './runCopy'
import { isCalledRow, readStoredRun, type RunRow } from './runContinuation'
import { snapshotInStateFile, type ScheduleSnapshotRead } from './scheduleClaimPort'

/**
 * The one flow in which a person answers a waiting call of a scheduled run. Nothing is allowed but by a press on Allow once
 * or Always: every other way out of the window sends nothing, and the call keeps waiting. Each window shows a fresh read,
 * and an approval carries the question and permissions of the read whose window was pressed. The answer goes to the server,
 * so a page whose own saving is parked can still answer.
 */

export type PauseAnswerDeps = {
    read: (key: string) => Promise<RunnerAnswer>
    post: (key: string, body: PauseAnswerBody) => Promise<RunnerAnswer>
    ask: (view: ToolApprovalView) => Promise<'once' | 'always' | 'deny' | 'later'>
    say: (text: string) => void
    /** Whether the "always" of the folder the question was asked about is already on. */
    readGrant: (assistant: string, pause: Entry['pause']) => Promise<boolean>
    /** Turns that "always" on: the assistant's saved file-changes approval, or the one of its remembered folder. */
    setGrant: (assistant: string, pause: Entry['pause']) => Promise<{ ok: boolean }>
    changeLimit: () => Promise<number>
    /** A read of the schedule ledger; it writes nothing. */
    snapshot: (items: readonly { id: string, armHash: string | null }[]) => Promise<ScheduleSnapshotRead>
    /** Set where a run changes the assistant's remembered folders (the desktop app), whose stored view names the folder. */
    rememberedFolders?: true
}

export const defaultPauseAnswerDeps: PauseAnswerDeps = {
    read: pauseRead,
    post: pauseAnswer,
    ask: alertPausedCall,
    say: alertToast,
    readGrant: (assistant) => readFileChangesGrant(assistant),
    setGrant: (assistant) => setFileChangesGrant(assistant, true),
    changeLimit: readFolderChangeLimit,
    snapshot: snapshotInStateFile,
}

type Entry = Extract<Question, { kind: 'entry' }>

async function readEntry(key: string, deps: PauseAnswerDeps): Promise<Question | null> {
    return await deps.read(key).then(readQuestion, () => null)
}

/** The most earlier changes and servers the window names one by one. */
const EARLIER_ITEMS_MAX = 10
/** How long the window waits for the ledger before it opens without the line that needs it. */
const LEDGER_WAIT_MS = 3_000

/** A path or name a model made up, as one clipped line in an isolate of its own, so it cannot reorder the words around it. */
function shownName(text: string): string {
    return `\u2068${consentLabelLines([text])[0] ?? ''}\u2069`
}

/** What the run did before this question, as one line, or null when it did nothing the window names. */
function earlierText(rows: readonly RunRow[]): string | null {
    const text = language.scheduledRuns
    const items: Array<() => string> = []
    const calls = new Map<string, number>()
    for (const row of rows) {
        if (isCalledRow(row)) {
            const before = calls.get(row.server)
            calls.set(row.server, (before ?? 0) + (row.count ?? 1))
            if (before === undefined) {
                items.push(() => text.pauseBeforeCalled(shownName(row.server), calls.get(row.server) as number))
            }
            continue
        }
        const name = shownName(row.to === undefined ? row.path : `${row.path} -> ${row.to}`)
        items.push(() => row.outcome === 'denied' ? text.pauseBeforeDenied(name)
            : row.made === true ? text.pauseBeforeNew(name)
                : row.to !== undefined ? text.pauseBeforeMoved(name) : text.pauseBeforeChanged(name))
    }
    if (items.length === 0) {
        return null
    }
    const shown = items.slice(0, EARLIER_ITEMS_MAX).map((item) => item())
    if (items.length > EARLIER_ITEMS_MAX) {
        shown.push(text.pauseBeforeMore(items.length - EARLIER_ITEMS_MAX))
    }
    return text.pauseBefore(shown.join(', '))
}

/** Whether a later slot of the question's schedule has run. A read that fails or does not come in time says no. */
async function ranAgain(blob: Record<string, unknown>, deps: PauseAnswerDeps): Promise<boolean> {
    const { id, slotAt } = blob
    if (typeof id === 'string' && typeof slotAt === 'number') {
        let timer: ReturnType<typeof setTimeout> | undefined
        const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), LEDGER_WAIT_MS) })
        try {
            const read = await Promise.race([deps.snapshot([{ id, armHash: null }]), late])
            const entry = read !== null && read.ok ? read.views.get(id)?.entry : null
            return entry !== null && entry !== undefined && entry !== 'opaque' && entry.slotAt > slotAt
                && (entry.state === 'claimed' || entry.state === 'done' || entry.state === 'failed')
        } catch (error) {
            console.error('Schedules: The later runs of a waiting question could not be read:', error)
        } finally {
            clearTimeout(timer)
        }
    }
    return false
}

/**
 * The window of one read. Only what describes the change is taken from the stored view: an offer a run stored never becomes
 * a button. "Always" is offered only for a change the run stored as one the setting covers, while the folder is on and the
 * setting is off.
 */
async function buildView(entry: Entry, note: string | null, deps: PauseAnswerDeps): Promise<ToolApprovalView> {
    const text = language.scheduledRuns
    const { ask, assistant, blob } = entry.pause
    const stored = ask.view
    const found = findAssistant(assistant)
    const assistantName = found === undefined ? '' : assistantLabel(found)
    const folderOff = entry.auth.epoch === null
    // Only a remembered folder is named from the stored view; a server folder is worded as the assistant's own.
    const grantFolder = deps.rememberedFolders === true && typeof stored.grantFolder === 'string' ? stored.grantFolder : undefined
    const offerAlways = stored.runClass === 'folder-write' && !folderOff && !(await deps.readGrant(assistant, entry.pause))
    const notes = new Set<string>()
    if (note !== null) {
        notes.add(note)
    }
    if (folderOff) {
        const owner = assistantName === '' ? assistant : assistantName
        notes.add(grantFolder === undefined ? text.pauseFolderOff(owner) : text.pauseFolderOffDesktop(owner))
    }
    if (entry.question > entry.firstQuestion) {
        notes.add(text.pauseAskAgain)
    }
    const earlier = earlierText(readStoredRun(entry.pause.run)?.rows ?? [])
    if (earlier !== null) {
        notes.add(earlier)
    }
    if (await ranAgain(blob, deps)) {
        notes.add(text.pauseRanAgain)
    }
    const changeLimit = offerAlways ? await deps.changeLimit() : undefined
    return {
        action: stored.action,
        ...(stored.folder === undefined ? {} : { folder: stored.folder }),
        instructionTarget: stored.instructionTarget === true,
        replacement: typeof stored.replacement === 'string' ? stored.replacement : null,
        server: await describeServer(ask.url),
        summary: ask.summary,
        run: [typeof blob.text === 'string' ? noticeName(blob.text) : '', assistantName].filter((line) => line !== ''),
        ...(grantFolder === undefined ? { assistantFolder: true } : { grantFolder }),
        runClass: 'folder-write',
        offerAlways,
        ...(changeLimit === undefined ? {} : {
            changeLimit, changesNote: grantFolder === undefined ? text.pauseAlwaysNote(changeLimit) : text.pauseAlwaysNoteFolder(changeLimit),
        }),
        laterLabel: text.pauseLater,
        notes: [...notes],
        onceBlocked: folderOff,
    }
}

async function send(key: string, body: PauseAnswerBody, deps: PauseAnswerDeps): Promise<number | null> {
    return await deps.post(key, body).then((answer) => answer.status, () => null)
}

/**
 * Asks the person about the waiting call under `key` and sends what they decide. Returns when they are done with it: they
 * answered, they left it waiting, or it can no longer be answered. Every new window waits for their press.
 */
export async function answerQuestion(key: string, deps: PauseAnswerDeps = defaultPauseAnswerDeps): Promise<void> {
    const text = language.scheduledRuns
    /** What the next window says about the answer that did not go through. */
    let note: string | null = null
    for (;;) {
        const entry = await readEntry(key, deps)
        if (entry === null) {
            deps.say(text.pauseReadFailed)
            return
        }
        if (entry.kind === 'gone') {
            deps.say(text.pauseOver)
            return
        }
        if (entry.state !== 'waiting' || entry.expired) {
            deps.say(pauseStateText(entry))
            return
        }
        const view = await buildView(entry, note, deps)
        const choice = await deps.ask(view)
        const { question, auth } = entry
        const assistant = entry.pause.assistant
        let body: PauseAnswerBody
        if (choice === 'deny') {
            body = { question, d: 'deny' }
        } else if (choice === 'once' && view.onceBlocked !== true && auth.epoch !== null) {
            body = { question, d: 'once', auth: { epoch: auth.epoch, grants: auth.grants } }
        } else if (choice === 'always' && view.offerAlways && auth.epoch !== null) {
            if (!(await deps.setGrant(assistant, entry.pause)).ok) {
                note = text.pauseSendFailed
                continue
            }
            // The setting's own write moves the permissions by one. Anything else that moved is something the person has
            // not seen, so the call is shown again.
            const after = await readEntry(key, deps)
            if (after === null || after.kind !== 'entry' || after.state !== 'waiting' || after.expired
                || after.question !== question || after.auth.epoch !== auth.epoch || after.auth.grants !== auth.grants + 1) {
                note = text.pauseAskAgain
                continue
            }
            body = { question, d: 'once', auth: { epoch: auth.epoch, grants: after.auth.grants } }
        } else {
            return
        }
        const status = await send(key, body, deps)
        if (status === 200) {
            return
        }
        note = status === 409 ? text.pauseAskAgain : text.pauseSendFailed
    }
}
