import { language } from 'src/lang'
import type { SchedAnswer, SchedOutboxBytes, SchedOutboxConsumed, SchedOutboxPage, SchedOutcomeRow } from 'src/ts/android/schedHost'
import { alertToast } from 'src/ts/alert'
import { withCurrentTree } from 'src/ts/storage/store2/saveLoop'
import { DBState } from '../../../stores.svelte'
import { isConversationTombstoned } from '../conversations/conversationStore'
import {
    createScheduleIntake, isNodeTextRule, productionIntakeSeams, replayNodeText, type IntakeBlob, type IntakeHost, type IntakeSeams, type ScheduleIntake,
} from './scheduleIntake'
import type { IntakeCount, IntakeTrigger } from './scheduleHostLifecycle'
import { readSchedules } from './scheduleList'
import { outboxBody, outboxConsume, outboxList, type RunnerAnswer } from './nodeRunnerTransport'

/**
 * The Node `IntakeHost`: the intake core's view of the server outbox. One pass is one snapshot: `listOutcomes()` fetches the
 * whole listing once and `outboxList()` serves the pages from that cache, never a second listing. A deliverable record is
 * synthesised into a `done` row (the core defers an occurrence with no row, and `done` is never reportable) and a terminal
 * V1 listing; an unreadable record has no blob, so the core holds it and never consumes it. Dropped records are the dropped
 * drain's. The consume carries the cached listing's `restoreGen`, so a restore that began after the listing refuses it (409) and
 * the core holds the occurrence. The acknowledgement is a no-op: on Node the consume is the delivery mark.
 */

const LIST_LIMIT = 64

type JsonRecord = Record<string, unknown>

function isRecord(value: unknown): value is JsonRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

interface Cached {
    restoreGen: number
    /** The pages' items in key order, as the intake core reads a listing. */
    items: JsonRecord[]
}

const refusedOf = (answer: RunnerAnswer): SchedAnswer<never> => ({
    kind: 'refused',
    code: isRecord(answer.body) && typeof answer.body.code === 'string' ? answer.body.code : `http-${answer.status}`,
})

async function guarded<T>(run: () => Promise<SchedAnswer<T>>): Promise<SchedAnswer<T>> {
    try {
        return await run()
    } catch {
        return { kind: 'unavailable' }
    }
}

/** One listed record as the core's listing item, or null for a record the core must never see (dropped, or no usable header). */
function itemOf(raw: unknown): { item: JsonRecord, row: SchedOutcomeRow | null } | null {
    if (!isRecord(raw) || typeof raw.key !== 'string') {
        return null
    }
    if (raw.class === 'unreadable') {
        return { item: { key: raw.key, state: 'unreadable' }, row: null }
    }
    if (raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const header = raw.header
    const blob = header.blob
    if (!isRecord(blob) || typeof blob.id !== 'string' || typeof blob.slot !== 'string' || typeof blob.slotAt !== 'number') {
        // A deliverable record whose ticket names no occurrence: the core holds it as a stray.
        return { item: { key: raw.key, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(blob ?? null) }, row: null }
    }
    const item: JsonRecord = { key: raw.key, state: 'terminal', outcome: 'done', status: 200, blob: JSON.stringify(blob) }
    if (Array.isArray(header.needs)) {
        item.needs = header.needs
    }
    if (typeof header.kind === 'string') {
        item.kind = header.kind
    }
    const at = typeof header.at === 'number' && Number.isFinite(header.at) ? header.at : blob.slotAt
    return { item, row: { claimKey: raw.key, id: blob.id, slot: blob.slot, slotAt: blob.slotAt, state: 'done', at } }
}

export function createNodeIntakeHost(): IntakeHost {
    let cache: Cached | null = null

    async function fetchAll(): Promise<{ cached: Cached, rows: SchedOutcomeRow[] } | SchedAnswer<never>> {
        const items: JsonRecord[] = []
        const rows: SchedOutcomeRow[] = []
        let restoreGen: number | null = null
        let cursor: string | undefined
        for (;;) {
            const answer = await outboxList({ ...(cursor === undefined ? {} : { cursor }), limit: LIST_LIMIT })
            const body = answer.body
            if (answer.status !== 200 || !isRecord(body) || !Array.isArray(body.items) || typeof body.restoreGen !== 'number') {
                return answer.status === 200 ? { kind: 'lost' } : refusedOf(answer)
            }
            // The pages of one listing must agree on the generation the consume will carry.
            if (restoreGen !== null && restoreGen !== body.restoreGen) {
                return { kind: 'lost' }
            }
            restoreGen = body.restoreGen
            for (const raw of body.items) {
                const mapped = itemOf(raw)
                if (mapped !== null) {
                    items.push(mapped.item)
                    if (mapped.row !== null) {
                        rows.push(mapped.row)
                    }
                }
            }
            if (typeof body.next !== 'string') {
                return { cached: { restoreGen, items }, rows }
            }
            cursor = body.next
        }
    }

    return {
        listOutcomes: () => guarded(async () => {
            cache = null
            const fetched = await fetchAll()
            if ('kind' in fetched) {
                return fetched
            }
            cache = fetched.cached
            return { kind: 'ok', value: fetched.rows }
        }),
        outboxList: (cursor, limit) => guarded(async (): Promise<SchedAnswer<SchedOutboxPage>> => {
            if (cache === null) {
                return { kind: 'unavailable' }
            }
            const rest = cursor === null ? cache.items : cache.items.filter((item) => typeof item.key === 'string' && item.key > cursor)
            const size = limit ?? LIST_LIMIT
            const items = rest.slice(0, size)
            const last = items[items.length - 1]
            const next = rest.length > items.length && last !== undefined && typeof last.key === 'string' ? last.key : null
            return { kind: 'ok', value: { items, next } }
        }),
        outboxRead: (key, offset, len) => guarded(async (): Promise<SchedAnswer<SchedOutboxBytes>> => {
            const answer = await outboxBody(key, offset, len)
            const body = answer.body
            if (answer.status !== 200 || !isRecord(body) || typeof body.b64 !== 'string' || typeof body.total !== 'number') {
                return answer.status === 200 ? { kind: 'lost' } : refusedOf(answer)
            }
            return { kind: 'ok', value: { b64: body.b64, total: body.total } }
        }),
        outboxConsume: (key) => guarded(async (): Promise<SchedAnswer<SchedOutboxConsumed>> => {
            if (cache === null) {
                return { kind: 'unavailable' }
            }
            const answer = await outboxConsume(key, 'deliver', cache.restoreGen)
            const body = answer.body
            if (answer.status !== 200 || !isRecord(body) || (body.result !== 'removed' && body.result !== 'absent')) {
                return answer.status === 200 ? { kind: 'lost' } : refusedOf(answer)
            }
            return { kind: 'ok', value: { result: body.result, flushed: body.flushed !== false } }
        }),
        ack: async () => ({ kind: 'ok', value: true }),
    }
}

/**
 * What of the occurrence's schedule or conversation is gone, read from the page's database; null when neither is.
 * Schedule gone: the list is readable as a list (an absent or non-array container is held, because a delete through the app
 * writes the array), no entry is unreadable, and no entry's envelope carries the id, whatever its action. Conversation gone:
 * tombstoned on this page, or the conversation list is an array holding no entry of that id (placeholders count as present).
 */
export function goneOfOnPage(blob: IntakeBlob): 'schedule' | 'conversation' | null {
    const db = DBState.db
    const schedules = readSchedules(db.utilitySchedules)
    if (schedules.kind === 'list'
        && !schedules.items.some((view) => view.status === 'unreadable')
        && !schedules.items.some((view) => view.status !== 'unreadable' && view.envelope.id === blob.id)) {
        return 'schedule'
    }
    if (blob.conversationId !== null) {
        if (isConversationTombstoned(blob.conversationId)) {
            return 'conversation'
        }
        const conversations: unknown = db.utilityConversations
        if (Array.isArray(conversations) && !conversations.some((entry) => isRecord(entry) && entry.id === blob.conversationId)) {
            return 'conversation'
        }
    }
    return null
}

let nodeIntake: ScheduleIntake | null = null

/**
 * Shows a record's denial report. The report module loads only for a record that carries a `tools` member, so a tool-free
 * import is exactly today's path and a module that cannot load cannot hold it.
 */
function reportToolsOf(key: string, blob: IntakeBlob): Promise<void> | void {
    if (blob.tools === undefined) {
        return
    }
    return import('./scheduleToolReport').then((module) => module.reportRecord(key, blob))
}

/** The report of a run that gave no reply: its servers, held in a notice, then its denial report. */
function reportWithoutReplyOf(key: string, blob: IntakeBlob): Promise<void> | void {
    if (blob.tools === undefined && blob.external === undefined) {
        return
    }
    return import('./scheduleToolReport').then(async (module) => {
        await module.holdRecordServers(blob)
        await module.reportRecord(key, blob)
    })
}

/** The attended Node page's intake entry: one pass (or the re-run of a pass already running) over the Node seams. */
export function startNodeScheduleIntake(trigger: IntakeTrigger): Promise<IntakeCount | null> {
    nodeIntake ??= createScheduleIntake(nodeIntakeSeams())
    return nodeIntake.start(trigger)
}

/** Forgets the Node intake between tests. */
export function resetNodeIntakeForTests(): void {
    nodeIntake?.resetForTests()
    nodeIntake = null
}

/** The intake seams of an attended Node page: the Android page seams with the Node host, rule, replay and dead discard. */
export function nodeIntakeSeams(): IntakeSeams {
    return {
        ...productionIntakeSeams(),
        host: createNodeIntakeHost(),
        acceptsReadRule: isNodeTextRule,
        replay: replayNodeText,
        proveDead: withCurrentTree,
        goneOf: goneOfOnPage,
        afterImport: reportToolsOf,
        onRecordReport: reportWithoutReplyOf,
        discardDead: () => {
            alertToast(language.scheduledRuns.replyDiscardedGone)
        },
        summaryUnreadable: () => {
            alertToast(language.scheduledRuns.servicesUnreadable)
        },
    }
}
