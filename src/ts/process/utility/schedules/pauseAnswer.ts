import { language } from 'src/lang'
import { alertPausedCall, alertToast, type ToolApprovalView } from 'src/ts/alert'
import { readFolderChangeLimit } from '../../mcp/folder/folderTier'
import { describeServer } from '../../mcp/toolApproval'
import { assistantLabel, findAssistant } from '../assistants/assistantModel'
import { readFileChangesGrant, setFileChangesGrant } from '../nodeWorkspace/nodeWorkspace'
import { pauseAnswer, pauseRead, type RunnerAnswer } from './nodeRunnerTransport'
import { readQuestion, type PauseAnswerBody, type Question } from './pausedCall'
import { noticeName, pauseStateText } from './runCopy'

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
    readGrant: (assistant: string) => Promise<boolean>
    /** Turns the assistant's saved file-changes approval on. */
    setGrant: (assistant: string) => Promise<{ ok: boolean }>
    changeLimit: () => Promise<number>
}

export const defaultPauseAnswerDeps: PauseAnswerDeps = {
    read: pauseRead,
    post: pauseAnswer,
    ask: alertPausedCall,
    say: alertToast,
    readGrant: (assistant) => readFileChangesGrant(assistant),
    setGrant: (assistant) => setFileChangesGrant(assistant, true),
    changeLimit: readFolderChangeLimit,
}

type Entry = Extract<Question, { kind: 'entry' }>

async function readEntry(key: string, deps: PauseAnswerDeps): Promise<Question | null> {
    return await deps.read(key).then(readQuestion, () => null)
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
    const offerAlways = stored.runClass === 'folder-write' && !folderOff && !(await deps.readGrant(assistant))
    const notes = new Set<string>()
    if (note !== null) {
        notes.add(note)
    }
    if (folderOff) {
        notes.add(text.pauseFolderOff(assistantName === '' ? assistant : assistantName))
    }
    if (entry.question > 1) {
        notes.add(text.pauseAskAgain)
    }
    return {
        action: stored.action,
        ...(stored.folder === undefined ? {} : { folder: stored.folder }),
        instructionTarget: stored.instructionTarget === true,
        replacement: typeof stored.replacement === 'string' ? stored.replacement : null,
        server: await describeServer(ask.url),
        summary: ask.summary,
        run: [typeof blob.text === 'string' ? noticeName(blob.text) : '', assistantName].filter((line) => line !== ''),
        assistantFolder: true,
        runClass: 'folder-write',
        offerAlways,
        ...(offerAlways ? { changeLimit: await deps.changeLimit() } : {}),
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
            if (!(await deps.setGrant(assistant)).ok) {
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
