import { language } from 'src/lang'
import { pushOnHere } from 'src/ts/push/pushMark'
import { UNATTENDED_REASONS } from '../../mcp/unattended'
import { parseWorkspaceServerUrl } from '../../mcp/workspaceServerUrl'
import { DBState } from '../../../stores.svelte'
import { postToast } from 'src/ts/toast/toastHost.svelte'
import { getSavedConversation } from '../conversations/conversationStore'
import { readAssistantBinding, type Turn } from '../conversations/conversationModel'
import { postConversationNotice } from './conversationNotice'
import { nodeWorkspaceCanon, nodeWorkspaceScopeKey } from '../nodeWorkspace/nodeWorkspaceAddress'
import { noticeName, toolReasonText } from './runCopy'
import { clipToolName, runOfPageReply, schedRunId, type ToolsMember } from './schedTools'
import { readExternalMember } from './schedExternal'
import type { ServiceLogServer } from './heldRunServices.svelte'
import type { IntakeBlob } from './scheduleIntake'
import type { ScheduleOutcomeReport } from './scheduleLedger'
import { readSchedules } from './scheduleList'
import { schedRecordKey } from './scheduleRecordKey'
import { runToolsOf } from './scheduleRunRule'
import type { PageRunReport } from './scheduledRun'

/**
 * What a scheduled run's tool calls tell the page. Its readers meet here and none reaches the runner: the record's `tools`
 * member (the denial report of a delivered reply or an `exception-report`), the record's `external` member of a run without a
 * reply, the desktop runner's own report of a run (`reportPageRun`), the journal (what a failed run changed, with Undo) and
 * the approval log (the servers of a run that could tell nothing of them). It holds no static platform import; the platform
 * and the notification probe load when they are needed.
 */

/** The most reasons one denial toast names. */
const REASONS_SHOWN = 3
/** The most attempt keys the page derives for an imported reply (the intake's own count). */
const ATTEMPT_KEYS = 8

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown, min: number): value is number {
    return typeof value === 'number' && Number.isInteger(value) && value >= min
}

/**
 * Narrows the `tools` member of a record, which reaches the page as an opaque value: null for anything that is not exactly the
 * producer's shape, so a malformed or newer member shows nothing and never holds the record.
 */
export function readToolsMember(value: unknown): ToolsMember | null {
    if (!isRecord(value) || (value.policy !== 'deny' && value.policy !== 'notify' && value.policy !== 'skip') || !Array.isArray(value.exceptions)) {
        return null
    }
    const exceptions: ToolsMember['exceptions'] = []
    for (const row of value.exceptions) {
        if (!isRecord(row)) {
            return null
        }
        const { tool, cap, outcome, reason, n } = row
        const known = UNATTENDED_REASONS.find((candidate) => candidate === reason)
        const capName = typeof cap === 'string' ? cap : null
        if (typeof tool !== 'string' || (cap !== null && capName === null) || (outcome !== 'denied' && outcome !== 'skipped')
            || known === undefined || !isCount(n, 1)) {
            return null
        }
        exceptions.push({ tool, cap: capName, outcome, reason: known, n })
    }
    const { ran, more } = value
    if ((ran !== undefined && !isCount(ran, 0)) || (more !== undefined && !isCount(more, 0))) {
        return null
    }
    if (value.undo !== undefined && !(isRecord(value.undo) && typeof value.undo.ws === 'string' && typeof value.undo.run === 'string')) {
        return null
    }
    if (value.end !== undefined && value.end !== 'day-tokens') {
        return null
    }
    const member: ToolsMember = { ran: typeof ran === 'number' ? ran : 0, policy: value.policy, exceptions }
    if (typeof more === 'number') {
        member.more = more
    }
    if (isRecord(value.undo)) {
        member.undo = { ws: value.undo.ws as string, run: value.undo.run as string }
    }
    if (value.end === 'day-tokens') {
        member.end = 'day-tokens'
    }
    return member
}

/** The reasons a member names, each once in row order, the first few. */
function reasonsOf(member: ToolsMember): string[] {
    const seen: string[] = []
    for (const row of member.exceptions) {
        if (!seen.includes(row.reason)) {
            seen.push(row.reason)
        }
    }
    return seen.slice(0, REASONS_SHOWN).map(toolReasonText)
}

/**
 * Shows the denial report of one record: one toast naming the run and up to three reasons for `deny`, the same plus one
 * notification when the page may notify for `notify`, nothing for `skip`. A record with no member, an unreadable member or no
 * refused call shows nothing and resolves, so the intake consumes it. A toast that cannot be shown rejects: the record stays.
 */
export async function reportRecord(key: string, blob: Pick<IntakeBlob, 'tools' | 'text' | 'conversationId'>): Promise<void> {
    const member = readToolsMember(blob.tools)
    if (member === null) {
        return
    }
    await showRefusals(member, noticeName(blob.text ?? ''), blob.conversationId, key)
}

/** The warning toast of a run's refused calls, which has no timer and so waits for the person, and one notification for `notify`. */
async function showRefusals(member: ToolsMember, name: string, conversationId: string | null, key?: string): Promise<void> {
    if (member.policy === 'skip' || member.exceptions.length === 0) {
        return
    }
    const sub = language.scheduledRuns.toolsBlockedSub(name, reasonsOf(member))
    postToast({ kind: 'warning', text: language.scheduledRuns.toolsBlocked, sub })
    if (member.policy === 'notify') {
        await notifyOnce(language.scheduledRuns.toolsBlocked, sub, conversationId, key)
    }
}

/** What a run on the desktop page has to show: the servers its reply does not hold, then the refused calls. */
export async function reportPageRun(report: PageRunReport): Promise<void> {
    if (report.external !== null) {
        const { holdServices } = await import('./heldRunServices.svelte')
        holdServices({ run: report.run, name: report.name, summary: report.external })
    }
    if (report.tools !== null) {
        await showRefusals(report.tools, report.name, report.conversationId)
    }
}

/**
 * The one notification of a run's refused calls. With push on and a record's key it goes through the worker's registration,
 * under the tag of that record's push, and nobody waits for it: a browser call that hangs must not hold the record.
 */
async function notifyOnce(title: string, body: string, conversationId: string | null, key?: string): Promise<void> {
    try {
        const { canNotify, markNotificationThrew, pagePostsHere } = await import('./pageCanNotify')
        if (!pagePostsHere()) {
            return
        }
        const can = canNotify()
        if (can.ok !== true || can.denied === true) {
            return
        }
        const postHere = (): void => {
            try {
                postConversationNotice(title, { body }, conversationId)
            } catch {
                markNotificationThrew()
            }
        }
        if (key !== undefined && pushOnHere()) {
            void import('src/ts/push/pushNotices')
                .then((push) => push.showThroughWorker(title, { body, tag: `risu-tools-${key}` }, `blocked:${conversationId ?? ''}`))
                .catch(() => null)
                .then((shown) => {
                    if (shown === null) {
                        postHere()
                    }
                })
            return
        }
        postHere()
    } catch (error) {
        console.error('Schedules: A tool report notification could not be shown:', error)
    }
}

/**
 * Holds the server report of a run that gave no reply for the staying notice; a record without one shows nothing, and one
 * that cannot be read is said so. A run already held stays held once.
 */
export async function holdRecordServers(blob: IntakeBlob): Promise<void> {
    if (blob.external === undefined) {
        return
    }
    const summary = readExternalMember(blob.external)
    if (summary === null) {
        postToast({ kind: 'warning', text: language.scheduledRuns.servicesUnreadable })
        return
    }
    const { holdServices } = await import('./heldRunServices.svelte')
    holdServices({ run: schedRunId(blob.id, blob.slot, blob.slotAt), name: noticeName(blob.text ?? ''), summary })
}

/** The servers and tools the approval log says a run was let through to, oldest first; a `revoked` entry takes its call back. */
async function letThrough(run: string): Promise<Array<{ id: string, tool: string }>> {
    const { listAudit } = await import('../../mcp/toolAudit')
    const calls: Array<{ srv: string, tool: string }> = []
    for (const entry of (await listAudit()).reverse()) {
        const { srv, tool } = entry
        if (entry.run !== run || srv === null || tool === null || parseWorkspaceServerUrl(srv) === null) {
            continue
        }
        if (entry.dec === 'covered') {
            calls.push({ srv, tool })
        } else if (entry.dec === 'revoked') {
            const at = calls.map((call) => call.srv === srv && call.tool === tool).lastIndexOf(true)
            if (at >= 0) {
                calls.splice(at, 1)
            }
        }
    }
    return calls.map(({ srv, tool }) => ({ id: parseWorkspaceServerUrl(srv)?.id ?? '', tool }))
}

/** The library's name of a server, or null when no record of that id is left. */
function libraryName(id: string): string | null {
    const list: unknown = DBState.db.utilityMcpServers
    const record = Array.isArray(list) ? list.find((entry: unknown) => isRecord(entry) && entry.id === id) as JsonRecord | undefined : undefined
    return record !== undefined && typeof record.name === 'string' ? clipToolName(record.name) : null
}

function scheduleName(id: string): string {
    const list = readSchedules(DBState.db.utilitySchedules)
    if (list.kind !== 'list') {
        return ''
    }
    const view = list.items.find((candidate) => candidate.status !== 'unreadable' && candidate.envelope.id === id)
    return view === undefined || view.status === 'unreadable' ? '' : noticeName(view.envelope.text ?? '')
}

/** The page whose runs leave files and an approval log to report on: a Node page or the desktop app; null for Android and a plain page. */
async function reportHost(): Promise<'node' | 'desktop' | null> {
    const { isNodeServer, isTauri } = await import('src/ts/platform')
    if (isNodeServer) {
        return 'node'
    }
    if (!isTauri) {
        return null
    }
    const { transportKind } = await import('src/ts/storage/tauriByteTransport')
    return transportKind() === 'android' ? null : 'desktop'
}

/**
 * For a run that could tell nothing of its servers (the runner or the desktop app died, or the reply was not delivered): holds
 * the servers and tools the approval log let through, without results or amounts. Nothing when the log holds none for the run,
 * and nothing on Android or a plain page, which do not read the log.
 */
export async function reportRunServers(report: ScheduleOutcomeReport): Promise<void> {
    if (report.state !== 'failed' || (report.reason !== 'interrupted' && report.reason !== 'not-delivered')) {
        return
    }
    if (await reportHost() === null) {
        return
    }
    const run = schedRunId(report.id, report.slot, report.slotAt)
    const calls = await letThrough(run)
    if (calls.length === 0) {
        return
    }
    const tools = new Map<string, Set<string>>()
    for (const call of calls) {
        tools.set(call.id, (tools.get(call.id) ?? new Set<string>()).add(clipToolName(call.tool)))
    }
    const log: ServiceLogServer[] = [...tools].map(([id, names]) => ({ name: libraryName(id), tools: [...names] }))
    const { holdServices } = await import('./heldRunServices.svelte')
    holdServices({ run, name: scheduleName(report.id), log })
}

/** The journal and audit run id of an imported scheduled reply, from its turn id and the user turn before it; null when it is not one. */
export function scheduledReplyRun(turns: readonly Turn[], turnId: string): string | null {
    const at = turns.findIndex((turn) => turn.id === turnId)
    if (at < 1 || turns[at].role !== 'assistant') {
        return null
    }
    const user = turns[at - 1]
    const sched = user.sched
    if (user.role !== 'user' || !isRecord(sched) || typeof sched.id !== 'string' || typeof sched.slot !== 'string') {
        return null
    }
    const { id, slot } = sched
    for (let attempt = 1; attempt <= ATTEMPT_KEYS; attempt++) {
        if (`${schedRecordKey(id, slot, user.at, attempt)}/a` === turnId) {
            return schedRunId(id, slot, user.at)
        }
    }
    return null
}

/** What the imported reply's control shows: Undo, the line that Undo is gone, or nothing. */
export type ScheduledReplyControl = 'undo' | 'gone' | 'hidden'

/**
 * The control of an imported scheduled reply for the assistant's folder: one journal read, and the approval log only when the
 * journal holds nothing of the run. The log's let-through folder write is the record that the run changed files after its journal
 * entries were evicted; when neither holds the run, or its changes were all undone, nothing is shown.
 */
export async function scheduledReplyControl(assistantId: string, run: string): Promise<ScheduledReplyControl> {
    const ws = nodeWorkspaceScopeKey(assistantId)
    const canon = nodeWorkspaceCanon(assistantId)
    if (ws === null || canon === null) {
        return 'hidden'
    }
    const [{ replyUndoState }, { auditShowsRunWrite }] = await Promise.all([import('../../mcp/folder/folderUndo'), import('../../mcp/toolAudit')])
    switch (await replyUndoState(ws, canon, run)) {
        case 'available': return 'undo'
        case 'gone': return 'gone'
        case 'none': return await auditShowsRunWrite(run) ? 'gone' : 'hidden'
        default: return 'hidden'
    }
}

/** One folder a run of the desktop app changed, as its Undo control shows it. */
export type ScheduledReplyFolder = { rootKey: string, alias: string | null, control: 'undo' | 'gone' }

/**
 * The run of a scheduled reply the desktop app wrote, from its turn id; null when the turn is not one. A reply that was landed
 * after a question has the ids of an imported one, so its run is found from the slot first.
 */
export function pageReplyRun(turns: readonly Turn[], turnId: string): string | null {
    const at = turns.findIndex((turn) => turn.id === turnId)
    if (at < 1 || turns[at].role !== 'assistant' || turns[at - 1].role !== 'user' || !isRecord(turns[at - 1].sched)) {
        return null
    }
    return scheduledReplyRun(turns, turnId) ?? runOfPageReply(turnId)
}

/**
 * The folders a run of the desktop app changed and can still say something about: Undo or the line that Undo is gone. A folder
 * whose changes were all undone is left out. When the journal holds nothing of the run, the approval log's let-through write
 * gives one unnamed folder that is gone, as for the server folder.
 */
export async function scheduledReplyFolders(assistantId: string, run: string): Promise<ScheduledReplyFolder[]> {
    const [{ grantRunChanges }, { auditShowsRunWrite }] = await Promise.all([import('../../mcp/folder/folderUndo'), import('../../mcp/toolAudit')])
    const changes = await grantRunChanges({ kind: 'assistant', id: assistantId }, run)
    if (changes === null) {
        return []
    }
    if (changes.length === 0) {
        return await auditShowsRunWrite(run) ? [{ rootKey: '', alias: null, control: 'gone' }] : []
    }
    return changes.flatMap(({ rootKey, alias, state }) => state === 'reversed' ? [] : [{ rootKey, alias, control: state === 'available' ? 'undo' as const : 'gone' as const }])
}

type ChangedRun = { run: string, name: string, assistantId: string }

/** The run a failed outcome belongs to when it is a tools run in a conversation bound to an assistant, on this page's database. */
function changedRunOf(report: ScheduleOutcomeReport): ChangedRun | null {
    const list = readSchedules(DBState.db.utilitySchedules)
    if (list.kind !== 'list') {
        return null
    }
    for (const view of list.items) {
        if (view.status === 'unreadable' || view.envelope.action !== 'run' || view.envelope.id !== report.id || !runToolsOf(view.raw)) {
            continue
        }
        const target = view.raw.target
        const conversationId = isRecord(target) && typeof target.conversationId === 'string' ? target.conversationId : null
        const saved = conversationId === null ? undefined : getSavedConversation(conversationId)
        const binding = saved === undefined ? null : readAssistantBinding(saved.record)
        if (binding === null || binding.kind !== 'bound') {
            return null
        }
        return { run: schedRunId(report.id, report.slot, report.slotAt), name: noticeName(view.envelope.text ?? ''), assistantId: binding.id }
    }
    return null
}

type RunChanges = { done: number, pending: number, olderGone?: true, undoable: () => Promise<boolean> }

async function serverChangesOf(target: ChangedRun): Promise<RunChanges | null> {
    const ws = nodeWorkspaceScopeKey(target.assistantId)
    const canon = nodeWorkspaceCanon(target.assistantId)
    if (ws === null || canon === null) {
        return null
    }
    const { replyUndoState, runJournalCounts } = await import('../../mcp/folder/folderUndo')
    const counts = await runJournalCounts(ws, canon, target.run)
    return counts === null ? null : { ...counts, undoable: async () => await replyUndoState(ws, canon, target.run) === 'available' }
}

async function folderChangesOf(target: ChangedRun): Promise<RunChanges | null> {
    const { grantRunChanges } = await import('../../mcp/folder/folderUndo')
    const folders = await grantRunChanges({ kind: 'assistant', id: target.assistantId }, target.run)
    return folders === null ? null : {
        done: folders.reduce((sum, folder) => sum + folder.done, 0),
        pending: folders.reduce((sum, folder) => sum + folder.pending, 0),
        ...(folders.some((folder) => folder.olderGone) ? { olderGone: true as const } : {}),
        undoable: async () => folders.some((folder) => folder.state === 'available'),
    }
}

/**
 * The journal carrier: what a failed run of a tools item left changed. Settled changes that Undo can still reverse are listed at
 * once in the held-runs notice (one task toast that stays, MC-15723) and the answer is null: there is nothing for the caller to
 * hold. A write whose outcome is unknown ("may have changed files") and settled changes whose copies are gone are plain warnings,
 * returned as a closure so a hidden page holds them. Null also when there is nothing to say (not a failed outcome, not a tools
 * run bound to an assistant, neither a Node page nor the desktop app, or no change left in the journal). The desktop app adds up the
 * folders the run changed.
 */
export async function reportRunChanges(report: ScheduleOutcomeReport): Promise<(() => void) | null> {
    if (report.state !== 'failed') {
        return null
    }
    const host = await reportHost()
    const target = host === null ? null : changedRunOf(report)
    if (target === null) {
        return null
    }
    const counts = host === 'desktop' ? await folderChangesOf(target) : await serverChangesOf(target)
    if (counts === null || (counts.done === 0 && counts.pending === 0)) {
        return null
    }
    const sub = target.name === '' ? undefined : target.name
    if (counts.done === 0) {
        return () => { postToast({ kind: 'warning', text: language.scheduledRuns.runMayHaveChanged, ...(sub === undefined ? {} : { sub }) }) }
    }
    // With older changes gone the count holds only what the journal still keeps, so it says at least that many (MC-16315).
    const changed = counts.olderGone ? language.scheduledRuns.runChangedFilesAtLeast : language.scheduledRuns.runChangedFiles
    const text = counts.pending > 0 ? language.scheduledRuns.runMayHaveChanged : changed(counts.done)
    if (!await counts.undoable()) {
        return () => { postToast({ kind: 'warning', text, sub: language.scheduledRuns.runUndoGoneSub(target.name) }) }
    }
    const { holdRun } = await import('./heldRunChanges.svelte')
    holdRun({ run: target.run, assistantId: target.assistantId, text, name: target.name })
    return null
}
