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
import { outboxBody, outboxConsume, outboxList, outboxTake, type RunnerAnswer } from './nodeRunnerTransport'
import { isCardsItem } from './cardsRecord'
import type { CardsIntakeSeams } from './cardsIntake'
import { isChecklistItem } from './checklistRecord'
import type { ChecklistIntakeSeams } from './checklistIntake'
import type { SummaryIntakeSeams } from './summaryIntake'
import { isSummaryItem } from './summaryRecord'

/**
 * The Node `IntakeHost`: the intake core's view of the server outbox. One pass is one snapshot: `listOutcomes()` fetches the
 * whole listing once and `outboxList()` serves the pages from that cache, never a second listing. A deliverable record is
 * synthesised into a `done` row (the core defers an occurrence with no row, and `done` is never reportable) and a terminal
 * V1 listing; an unreadable record has no blob, so the core holds it and never consumes it. Dropped records are the dropped
 * drain's. A summary, checklist or suggestion-cards record is no reply: the listing sets it aside for `importSetAside` and the
 * core never sees it. The core's consume carries the cached listing's `restoreGen`; `outboxConsumeAt` and `outboxTake` are
 * given the record's own, because a later listing empties the cache while cards are still being applied. The server refuses to
 * remove, as deliverable, a record a restore has dropped (409), and the core holds the occurrence. The acknowledgement is a
 * no-op: on Node the consume is the delivery mark.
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

export type NodeTakeResult = 'taken' | 'busy' | 'absent' | 'free'

/** The Node host: the intake core's host, plus the records its latest listing set aside and what cards need of the outbox. */
export type NodeIntakeHost = IntakeHost & {
    /** The summaries, checklists and cards of the latest listing, handed out once. */
    takeSummaries(): unknown[]
    /** Takes or renews this page's take of one record, or lets it go with `free`. */
    outboxTake(key: string, by: string, restoreGen: number, free?: boolean): Promise<SchedAnswer<{ result: NodeTakeResult }>>
    /** Consumes one record as delivered under the `restoreGen` given, without a cached listing. */
    outboxConsumeAt(key: string, restoreGen: number): Promise<SchedAnswer<SchedOutboxConsumed>>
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

function isTakeResult(value: unknown): value is NodeTakeResult {
    return value === 'taken' || value === 'busy' || value === 'absent' || value === 'free'
}

function consumeAt(key: string, restoreGen: number): Promise<SchedAnswer<SchedOutboxConsumed>> {
    return guarded(async (): Promise<SchedAnswer<SchedOutboxConsumed>> => {
        const answer = await outboxConsume(key, 'deliver', restoreGen)
        const body = answer.body
        if (answer.status !== 200 || !isRecord(body) || (body.result !== 'removed' && body.result !== 'absent')) {
            return answer.status === 200 ? { kind: 'lost' } : refusedOf(answer)
        }
        return { kind: 'ok', value: { result: body.result, flushed: body.flushed !== false } }
    })
}

export function createNodeIntakeHost(): NodeIntakeHost {
    let cache: Cached | null = null
    let summaries: unknown[] = []

    async function fetchAll(): Promise<{ cached: Cached, rows: SchedOutcomeRow[], summaries: unknown[] } | SchedAnswer<never>> {
        const items: JsonRecord[] = []
        const aside: unknown[] = []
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
                if (isSummaryItem(raw) || isChecklistItem(raw) || isCardsItem(raw)) {
                    aside.push(raw)
                    continue
                }
                const mapped = itemOf(raw)
                if (mapped !== null) {
                    items.push(mapped.item)
                    if (mapped.row !== null) {
                        rows.push(mapped.row)
                    }
                }
            }
            if (typeof body.next !== 'string') {
                return { cached: { restoreGen, items }, rows, summaries: aside }
            }
            cursor = body.next
        }
    }

    return {
        takeSummaries: () => {
            const taken = summaries
            summaries = []
            return taken
        },
        listOutcomes: () => guarded(async () => {
            cache = null
            summaries = []
            const fetched = await fetchAll()
            if ('kind' in fetched) {
                return fetched
            }
            cache = fetched.cached
            summaries = fetched.summaries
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
        outboxConsume: async (key) => cache === null ? { kind: 'unavailable' } : await consumeAt(key, cache.restoreGen),
        outboxConsumeAt: consumeAt,
        outboxTake: (key, by, restoreGen, free) => guarded(async (): Promise<SchedAnswer<{ result: NodeTakeResult }>> => {
            const answer = await outboxTake(key, by, restoreGen, free)
            const body = answer.body
            if (answer.status !== 200 || !isRecord(body) || !isTakeResult(body.result)) {
                return answer.status === 200 ? { kind: 'lost' } : refusedOf(answer)
            }
            return { kind: 'ok', value: { result: body.result } }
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
    if (blob.conversationId !== null && conversationGoneOnPage(blob.conversationId)) {
        return 'conversation'
    }
    return null
}

/** Whether the conversation is gone: tombstoned on this page, or the conversation list is an array holding no entry of that id. */
export function conversationGoneOnPage(conversationId: string): boolean {
    if (isConversationTombstoned(conversationId)) {
        return true
    }
    const conversations: unknown = DBState.db.utilityConversations
    return Array.isArray(conversations) && !conversations.some((entry) => isRecord(entry) && entry.id === conversationId)
}

let nodeIntake: { intake: ScheduleIntake, host: NodeIntakeHost, seams: IntakeSeams } | null = null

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

/**
 * The records a listing set aside: the summaries, then the checklists, which come after the replies they name, then the
 * suggestion cards. A failure of one kind is only logged and does not stop the others. The cards are started and not awaited,
 * so an export or the intake's count never waits for changes; without `cardsSeams` they stay.
 */
export async function importSetAside(
    items: readonly unknown[], seams: SummaryIntakeSeams & ChecklistIntakeSeams, cardsSeams?: CardsIntakeSeams,
): Promise<void> {
    const summaries = items.filter((item) => !isChecklistItem(item) && !isCardsItem(item))
    const checklists = items.filter(isChecklistItem)
    const cards = items.filter(isCardsItem)
    if (summaries.length > 0) {
        try {
            const { importSummaries } = await import('./summaryIntake')
            await importSummaries(summaries, seams)
        } catch (error) {
            console.error('Schedules: The waiting summaries could not be imported:', error)
        }
    }
    if (checklists.length > 0) {
        try {
            const { importChecklists } = await import('./checklistIntake')
            await importChecklists(checklists, seams)
        } catch (error) {
            console.error('Schedules: The waiting checklists could not be imported:', error)
        }
    }
    if (cards.length > 0 && cardsSeams !== undefined) {
        void import('./cardsIntake').then((module) => module.startCards(cards, cardsSeams)).catch((error: unknown) => {
            console.error('Schedules: The waiting cards could not be imported:', error)
        })
    }
}

/**
 * The attended Node page's intake entry: one pass (or the re-run of a pass already running) over the Node seams, then the
 * summaries, checklists and cards of its listing. The replies are imported before any of them, and a failure of those is only
 * logged: the answer is the core's count.
 */
export async function startNodeScheduleIntake(trigger: IntakeTrigger): Promise<IntakeCount | null> {
    if (nodeIntake === null) {
        const host = createNodeIntakeHost()
        const seams = nodeIntakeSeams(host)
        nodeIntake = { intake: createScheduleIntake(seams), host, seams }
    }
    const { intake, host, seams } = nodeIntake
    const count = await intake.start(trigger)
    const page = { ...seams, currentTree: withCurrentTree, conversationGone: conversationGoneOnPage }
    await importSetAside(host.takeSummaries(), page, {
        ...page, host, again: () => { void startNodeScheduleIntake('visible') },
    })
    return count
}

/** Forgets the Node intake between tests. */
export function resetNodeIntakeForTests(): void {
    nodeIntake?.intake.resetForTests()
    nodeIntake = null
}

/** The intake seams of an attended Node page: the Android page seams with the Node host, rule, replay and dead discard. */
export function nodeIntakeSeams(host: IntakeHost = createNodeIntakeHost()): IntakeSeams {
    return {
        ...productionIntakeSeams(),
        host,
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
