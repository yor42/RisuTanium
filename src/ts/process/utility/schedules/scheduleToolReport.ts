import { language } from 'src/lang'
import { UNATTENDED_REASONS } from '../../mcp/unattended'
import { DBState } from '../../../stores.svelte'
import { postToast } from 'src/ts/toast/toastHost.svelte'
import { getSavedConversation } from '../conversations/conversationStore'
import { readAssistantBinding, type Turn } from '../conversations/conversationModel'
import { nodeWorkspaceCanon, nodeWorkspaceScopeKey } from '../nodeWorkspace/nodeWorkspaceAddress'
import { noticeName, toolReasonText } from './runCopy'
import { schedRunId, type ToolsMember } from './schedTools'
import type { IntakeBlob } from './scheduleIntake'
import type { ScheduleOutcomeReport } from './scheduleLedger'
import { readSchedules } from './scheduleList'
import { schedRecordKey } from './scheduleRecordKey'
import { runToolsOf } from './scheduleRunRule'

/**
 * What a scheduled run's tool calls tell the page. Two readers meet here and neither reaches the runner: the record's `tools`
 * member (the denial report of a delivered reply or an `exception-report`), and the journal (what a failed run changed, with
 * Undo). It holds no static platform import; the platform and the notification probe load when they are needed.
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
export async function reportRecord(_key: string, blob: IntakeBlob): Promise<void> {
    const member = readToolsMember(blob.tools)
    if (member === null || member.policy === 'skip' || member.exceptions.length === 0) {
        return
    }
    const name = noticeName(blob.text ?? '')
    const sub = language.scheduledRuns.toolsBlockedSub(name, reasonsOf(member))
    postToast({ kind: 'warning', text: language.scheduledRuns.toolsBlocked, sub })
    if (member.policy === 'notify') {
        await notifyOnce(language.scheduledRuns.toolsBlocked, sub)
    }
}

async function notifyOnce(title: string, body: string): Promise<void> {
    try {
        const { canNotify, markNotificationThrew } = await import('./pageCanNotify')
        const can = canNotify()
        if (can.ok !== true || can.denied === true) {
            return
        }
        try {
            new Notification(title, { body })
        } catch {
            markNotificationThrew()
        }
    } catch (error) {
        console.error('Schedules: A tool report notification could not be shown:', error)
    }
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

type ChangedRun = { ws: string, canon: string, run: string, name: string, assistantId: string }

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
        const ws = nodeWorkspaceScopeKey(binding.id)
        const canon = nodeWorkspaceCanon(binding.id)
        if (ws === null || canon === null) {
            return null
        }
        return { ws, canon, run: schedRunId(report.id, report.slot, report.slotAt), name: noticeName(view.envelope.text ?? ''), assistantId: binding.id }
    }
    return null
}

/**
 * The journal carrier: what a failed run of a tools item left changed. Settled changes that Undo can still reverse are listed at
 * once in the held-runs notice (one task toast that stays, MC-15723) and the answer is null: there is nothing for the caller to
 * hold. A write whose outcome is unknown ("may have changed files") and settled changes whose copies are gone are plain warnings,
 * returned as a closure so a hidden page holds them. Null also when there is nothing to say (not a failed outcome, not a tools
 * run bound to an assistant, not a Node page, or no change left in the journal).
 */
export async function reportRunChanges(report: ScheduleOutcomeReport): Promise<(() => void) | null> {
    if (report.state !== 'failed') {
        return null
    }
    const { isNodeServer } = await import('src/ts/platform')
    if (!isNodeServer) {
        return null
    }
    const target = changedRunOf(report)
    if (target === null) {
        return null
    }
    const { runJournalCounts } = await import('../../mcp/folder/folderUndo')
    const counts = await runJournalCounts(target.ws, target.canon, target.run)
    if (counts === null || (counts.done === 0 && counts.pending === 0)) {
        return null
    }
    const sub = target.name === '' ? undefined : target.name
    if (counts.done === 0) {
        return () => { postToast({ kind: 'warning', text: language.scheduledRuns.runMayHaveChanged, ...(sub === undefined ? {} : { sub }) }) }
    }
    const text = counts.pending > 0 ? language.scheduledRuns.runMayHaveChanged : language.scheduledRuns.runChangedFiles(counts.done)
    const { replyUndoState } = await import('../../mcp/folder/folderUndo')
    const state = await replyUndoState(target.ws, target.canon, target.run)
    if (state !== 'available') {
        return () => { postToast({ kind: 'warning', text, sub: language.scheduledRuns.runUndoGoneSub(target.name) }) }
    }
    const { holdRun } = await import('./heldRunChanges.svelte')
    holdRun({ run: target.run, assistantId: target.assistantId, text, name: target.name })
    return null
}
