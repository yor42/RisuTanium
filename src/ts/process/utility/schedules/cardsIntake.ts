import { v4 as uuid } from 'uuid'
import { saveAndWait } from 'src/ts/storage/commitWait'
import type { JsonObject } from '../../../storage/blockFrame'
import { DBState, popUpEditorStore } from '../../../stores.svelte'
import { readGrantsOf } from '../../mcp/appdata/appDataReadGrants'
import { isBusy } from '../../memory/busyActions'
import { findAssistant } from '../assistants/assistantModel'
import { readUtilityLimits } from '../conversations/conversationLimits'
import { readOnlyReason, turnBudget, turnBytes, type Conversation, type Turn } from '../conversations/conversationModel'
import { storeRunCards } from '../conversations/conversationStore'
import { IRIS_CARDS_KEY, irisCardReserve, readIrisCardShapes, type PendingIrisItem } from '../conversations/irisCards'
import { reminderCardReserve } from '../conversations/reminderCards'
import { readsAppDataFor } from '../utilityConversation.svelte'
import { overtakenCards } from './cardsOrder'
import { readCardsBody, readCardsRecord } from './cardsRecord'
import type { ChecklistIntakeSeams } from './checklistIntake'
import type { NodeIntakeHost } from './nodeIntakeHost'
import { snapshotInStateFile, type ScheduleSnapshotRead } from './scheduleClaimPort'
import { readBody } from './scheduleIntake'
import { fitTurnSteps } from './schedSteps'
import type { ScheduleArmAuth } from './scheduleState'
import { blocked } from './summaryIntake'

/**
 * The page's half of the suggestion cards a scheduled run made on the server: the cards of a listed record are stored in the
 * reply's turn and, for a run that gave a reply, applied with `applyRunCards`; the cards of a run without one are only stored.
 * A page applies only while it holds the server's take of the record, on a tree
 * proven current after it got the take, and a change and its mark go into one save. The record is removed only after a
 * confirmed save, when its reply or chat is proven gone, or when its cards do not fit in the reply's turn. The reply's text is
 * never changed or lost because of its cards. When a permission cannot be read or the take is lost, the run's cards stop and
 * nothing more is written about the record. Records are tried oldest first, and an older card is left when a later one that
 * will be tried sets the same value (`overtakenCards`).
 */

/** The server's take lasts 60 s from when it got the request; this page stops 45 s after it sent it. */
const TAKE_MS = 45_000
const RETRY_MS = 15_000

export interface CardsIntakeSeams extends Omit<ChecklistIntakeSeams, 'host'> {
    host: NodeIntakeHost
    /** Starts another intake pass, with a new listing. */
    again(): void
}

type CardsRecord = NonNullable<ReturnType<typeof readCardsRecord>>
type CardsBody = NonNullable<ReturnType<typeof readCardsBody>>

/** A listed record with what orders it; `record` is null for one this build cannot read. */
type Entry = { record: CardsRecord | null, conversationId: string, createdAt: number }

/** What one record ended in: it left the outbox, it stays with the later ones of its chat, or the whole pass is tried later. */
type End = 'gone' | 'stays' | 'later'

/** `bytes` is null for a body the server or this build cannot read, and `lost` for one that could not be fetched now. */
type Fetched = Uint8Array | null | 'lost'

/** The later records of a pass and what decides whether their cards will be tried. */
type Later = {
    entries: Entry[]
    bodies: Map<string, CardsBody | null>
    /** The `pairOf` of each schedule and arm hash that may still change characters and settings. */
    armed: ReadonlySet<string>
    grants: Map<string, ReadonlyMap<string, number>>
}

const by = uuid()
/** The records this page load has written something for; the take of one is left to run out, so that the write is saved first. */
const written = new Set<string>()
let next: { items: readonly unknown[], seams: CardsIntakeSeams } | null = null
let running: Promise<void> | null = null
let retry: ReturnType<typeof setTimeout> | null = null

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function listedOf(raw: unknown): Entry | null {
    const record = readCardsRecord(raw)
    if (record !== null) {
        return { record, conversationId: record.blob.conversationId, createdAt: record.blob.createdAt }
    }
    if (!isRecord(raw) || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const blob = raw.header.blob
    return isRecord(blob) && typeof blob.conversationId === 'string' && typeof blob.createdAt === 'number'
        ? { record: null, conversationId: blob.conversationId, createdAt: blob.createdAt }
        : null
}

/** The body of a record, kept for the pass. */
function bodiesOf(seams: CardsIntakeSeams): (key: string) => Promise<Fetched> {
    const kept = new Map<string, Fetched>()
    return async (key) => {
        const held = kept.get(key)
        if (held !== undefined) {
            return held
        }
        let refused: string | null = null
        let answered = false
        const bytes = await readBody({
            outboxRead: async (name, offset, len) => {
                const answer = await seams.host.outboxRead(name, offset, len)
                answered = answer.kind === 'ok'
                refused = answer.kind === 'refused' ? answer.code : null
                return answer
            },
        }, key)
        // Null bytes after an answer are bytes that don't decode; after a refusal only the server's clear word counts.
        const fetched: Fetched = bytes !== null || answered || refused === 'schedule-outbox-unreadable' || refused === 'schedule-outbox-not-found'
            ? bytes
            : 'lost'
        kept.set(key, fetched)
        return fetched
    }
}

/** Whether this page cannot write into the chat now. */
function occupied(seams: CardsIntakeSeams, conversationId: string): boolean {
    return blocked(seams) || isBusy({ ignoreDialogWaits: true }) || popUpEditorStore.open || seams.busyOn(conversationId)
}

function replyTurn(saved: Conversation | undefined, reply: string): Turn | undefined {
    return saved?.turns.find((turn) => turn.id === `${reply}/a` && turn.role === 'assistant')
}

function pendingOf(turn: Turn | undefined): PendingIrisItem[] {
    const read = turn === undefined ? null : readIrisCardShapes(turn)
    return read === null || read.kind !== 'items' ? [] : read.items.flatMap((shape) => shape.kind === 'pending' ? [shape.item] : [])
}

/** The character whose "Always" the card needs, or null for a card that needs none. */
function characterOf(item: PendingIrisItem): string | null {
    return item.target.k === 'character' ? item.target.id : item.target.k === 'module' ? item.target.cha : null
}

const epochKey = (assistantId: string, readsEpoch: string): string => `${assistantId}\u0000${readsEpoch}`

const pairOf = (schedule: string, armHash: string): string => JSON.stringify([schedule, armHash])

/** The authority of the arm in a state read; null where the schedules are off or no arm holds the hash that was asked for. */
function armOf(read: ScheduleSnapshotRead, schedule: string): ScheduleArmAuth | null {
    return read.ok === true && read.switchOn ? read.views.get(schedule)?.arm?.auth ?? null : null
}

/** The reads of the records' schedules: an answer holds one view per schedule, so two arm hashes of one go into two reads. */
function armBatches(records: readonly CardsRecord[]): { id: string, armHash: string }[][] {
    const batches: { id: string, armHash: string }[][] = []
    const seen = new Set<string>()
    for (const { blob } of records) {
        const pair = pairOf(blob.schedule, blob.armHash)
        if (seen.has(pair)) {
            continue
        }
        seen.add(pair)
        const batch = batches.find((items) => !items.some((item) => item.id === blob.schedule))
        if (batch === undefined) {
            batches.push([{ id: blob.schedule, armHash: blob.armHash }])
        } else {
            batch.push({ id: blob.schedule, armHash: blob.armHash })
        }
    }
    return batches
}

/** The bodies of the later records, or null when one of them could not be fetched now. */
async function laterBodies(entries: readonly Entry[], bodyOf: (key: string) => Promise<Fetched>): Promise<Map<string, CardsBody | null> | null> {
    const bodies = new Map<string, CardsBody | null>()
    for (const { record } of entries) {
        if (record === null) {
            continue
        }
        const bytes = await bodyOf(record.key)
        if (bytes === 'lost') {
            return null
        }
        bodies.set(record.key, bytes === null ? null : readCardsBody(bytes))
    }
    return bodies
}

/** The schedules' state and the "Always" lists of the later records, or null when one of them cannot be read. */
async function readLater(entries: Entry[], bodies: Map<string, CardsBody | null>): Promise<Later | null> {
    const records = entries.flatMap((entry) => entry.record === null ? [] : [entry.record])
    const armed = new Set<string>()
    for (const items of armBatches(records)) {
        const read = await snapshotInStateFile(items)
        if (read.ok === false) {
            return null
        }
        for (const { id, armHash } of items) {
            if (armOf(read, id)?.appData === true) {
                armed.add(pairOf(id, armHash))
            }
        }
    }
    const grants = new Map<string, ReadonlyMap<string, number>>()
    for (const { blob } of records) {
        const key = epochKey(blob.assistantId, blob.readsEpoch)
        if (grants.has(key)) {
            continue
        }
        const view = await readGrantsOf(blob.assistantId, blob.readsEpoch)
        if (view.state !== 'ok') {
            return null
        }
        grants.set(key, view.entries)
    }
    return { entries, bodies, armed, grants }
}

/** The cards of the later records that will be tried, oldest first. `heldChats` are the chats this pass already passes over. */
function triedCards(seams: CardsIntakeSeams, later: Later, heldChats: ReadonlySet<string>): PendingIrisItem[][] {
    const held = new Set(heldChats)
    const tried: PendingIrisItem[][] = []
    for (const { record, conversationId } of later.entries) {
        const body = record === null ? null : later.bodies.get(record.key) ?? null
        if (record === null || body === null) {
            held.add(conversationId)
            continue
        }
        if (held.has(conversationId)) {
            continue
        }
        const saved = seams.saved(conversationId)
        const turn = replyTurn(saved, record.blob.reply)
        if (saved === undefined || readOnlyReason(saved) !== null || turn === undefined) {
            held.add(conversationId)
            continue
        }
        const { assistantId, readsEpoch } = record.blob
        if (!record.replied || !later.armed.has(pairOf(record.blob.schedule, record.blob.armHash)) || !readsAppDataFor(assistantId) || findAssistant(assistantId)?.readsEpoch !== readsEpoch) {
            continue
        }
        const cards = turn[IRIS_CARDS_KEY] === undefined ? body.items : pendingOf(turn)
        const always = later.grants.get(epochKey(assistantId, readsEpoch))
        tried.push(cards.filter((item) => {
            const chaId = characterOf(item)
            return chaId === null || always?.has(chaId) === true
        }))
    }
    return tried
}

/**
 * Stores the record's cards in the reply turn, its steps giving way where the turn would be too long with them. `full`: they
 * do not fit even then. `refused`: nothing was stored for another reason.
 */
function storeCards(conversationId: string, turn: Turn, member: JsonObject): 'stored' | 'full' | 'refused' {
    const carrying: Turn = { ...turn, [IRIS_CARDS_KEY]: member }
    const room = turnBudget(readUtilityLimits(DBState.db).turnBytes) - irisCardReserve(carrying) - reminderCardReserve(carrying)
    const fitted = fitTurnSteps(carrying, room)
    if (turnBytes(fitted) > room) {
        return 'full'
    }
    const steps = fitted === carrying ? undefined : {
        ...(fitted.steps === undefined ? {} : { steps: fitted.steps }),
        ...(fitted.stepsOmitted === undefined ? {} : { stepsOmitted: fitted.stepsOmitted }),
    }
    return storeRunCards(conversationId, turn.id, member, steps).ok ? 'stored' : 'refused'
}

/** One record: the steps from the take to the removal. `later` are the records listed after it. */
async function importOne(
    seams: CardsIntakeSeams, record: CardsRecord, later: Entry[], heldChats: ReadonlySet<string>, bodyOf: (key: string) => Promise<Fetched>,
): Promise<End> {
    const { key, restoreGen, replied, blob } = record
    const { conversationId, reply, schedule, armHash, assistantId, readsEpoch } = blob
    if (occupied(seams, conversationId)) {
        return 'later'
    }
    // Read before the take, so that they take nothing of the time the take gives.
    const bodies = await laterBodies(later, bodyOf)
    if (bodies === null) {
        return 'later'
    }
    let takenAt = 0
    const take = async (): Promise<'taken' | 'busy' | 'absent' | 'free' | null> => {
        const sentAt = Date.now()
        const answer = await seams.host.outboxTake(key, by, restoreGen)
        if (answer.kind !== 'ok') {
            return null
        }
        if (answer.value.result === 'taken') {
            takenAt = sentAt
        }
        return answer.value.result
    }
    const first = await take()
    if (first !== 'taken') {
        return first === 'absent' ? 'gone' : 'later'
    }
    /** An end that stops before anything was written lets another page go on at once. */
    const leave = (end: End): End => {
        if (end !== 'gone' && !written.has(key)) {
            void seams.host.outboxTake(key, by, restoreGen, true)
        }
        return end
    }
    const remove = async (): Promise<End> => {
        const answer = await seams.host.outboxConsumeAt(key, restoreGen)
        return answer.kind === 'ok' && (answer.value.result === 'removed' || answer.value.result === 'absent') ? 'gone' : 'stays'
    }

    // Asked before the proof: a page commits a reply before it removes its record, so a gone record's reply is in the proven tree.
    let replyGone = false
    if (replyTurn(seams.saved(conversationId), reply) === undefined) {
        const answer = await seams.host.outboxRead(reply, 0, 1)
        replyGone = answer.kind === 'refused' && answer.code === 'schedule-outbox-not-found'
    }
    const bytes = await bodyOf(key)
    if (bytes === 'lost') {
        return leave('later')
    }
    let cardApply: typeof import('./runCardApply')
    try {
        cardApply = await import('./runCardApply')
        await import('../../../iris/irisCardApply')
    } catch (error) {
        console.error('Schedules: The card apply could not be loaded:', error)
        return leave('later')
    }
    let tried: Later | null = null
    if (later.length > 0) {
        tried = await readLater(later, bodies)
        if (tried === null) {
            return leave('later')
        }
    }
    const proof = await seams.currentTree(() => ({ saved: seams.saved(conversationId), gone: seams.conversationGone(conversationId) }))
    if (!proof.current) {
        return leave('later')
    }
    if (proof.value.gone) {
        return leave(blocked(seams) ? 'later' : await remove())
    }
    if (proof.value.saved === undefined || readOnlyReason(proof.value.saved) !== null) {
        return leave('stays')
    }

    let stop = false
    const stopped = (): boolean => stop || Date.now() - takenAt >= TAKE_MS
    // The synchronous stretch: nothing here awaits, so the checks and the store see one state of the page.
    const step = ((): { kind: 'later' | 'stays' | 'remove' } | { kind: 'apply', skipped: Set<number> } => {
        if (occupied(seams, conversationId) || stopped()) {
            return { kind: 'later' }
        }
        const saved = seams.saved(conversationId)
        if (saved === undefined || readOnlyReason(saved) !== null) {
            return { kind: 'stays' }
        }
        const turn = replyTurn(saved, reply)
        if (turn === undefined) {
            return { kind: replyGone ? 'remove' : 'stays' }
        }
        if (turn[IRIS_CARDS_KEY] === undefined) {
            const body = bytes === null ? null : readCardsBody(bytes)
            if (body === null) {
                return { kind: 'stays' }
            }
            const outcome = storeCards(conversationId, turn, body.member)
            if (outcome !== 'stored') {
                return { kind: outcome === 'full' ? 'remove' : 'stays' }
            }
            written.add(key)
            seams.reload(conversationId)
        }
        const own = pendingOf(replyTurn(seams.saved(conversationId), reply))
        return { kind: 'apply', skipped: overtakenCards(own, tried === null ? [] : triedCards(seams, tried, heldChats)) }
    })()
    if (step.kind !== 'apply') {
        return leave(step.kind === 'remove' ? await remove() : step.kind)
    }

    const readAuth = async (): Promise<ScheduleArmAuth | null> => {
        try {
            if (await take() !== 'taken' || !(await seams.currentTree(() => true)).current) {
                stop = true
                return null
            }
            const read = await snapshotInStateFile([{ id: schedule, armHash }])
            if (read.ok === false) {
                stop = true
                return null
            }
            return armOf(read, schedule)
        } catch {
            stop = true
            return null
        }
    }
    if (replied) {
        cardApply.holdRunCards(key, {
            conversationId, turnId: `${reply}/a`, assistantId, readsEpoch, readAuth,
            skip: (n) => step.skipped.has(n),
            halt: { stop: () => { stop = true }, stopped },
        })
        const before = seams.saved(conversationId)
        await cardApply.applyRunCards({ run: key, replied: true })
        // The writer replaces the conversation object with every write, so another object is a write of this pass or of the page.
        if (seams.saved(conversationId) !== before) {
            written.add(key)
        }
        if (stopped() || pendingOf(replyTurn(seams.saved(conversationId), reply)).some((item) => item.left === 'busy' || item.left === 'editor')) {
            return 'later'
        }
    }
    const renewed = await take()
    if (renewed !== 'taken') {
        return renewed === 'absent' ? 'gone' : 'stays'
    }
    const deps = seams.commitDeps()
    // The save request adds a mark of its own: a commit past `count - 1` covers every earlier write.
    const exit = await saveAndWait(deps, Math.max(0, deps.getMarkCount() - 1), new AbortController().signal)
    if (exit !== 'covered' || seams.cannotSave() !== null) {
        return 'stays'
    }
    return await remove()
}

/** Arms the next try after a pass that ended early. Only a visible page asks for it. */
function tryLater(seams: CardsIntakeSeams): void {
    if (retry !== null) {
        clearTimeout(retry)
    }
    retry = setTimeout(() => {
        retry = null
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
            seams.again()
        }
    }, RETRY_MS)
}

/** One pass over the listed cards records, oldest first. */
export async function importCards(items: readonly unknown[], seams: CardsIntakeSeams): Promise<void> {
    const listed = items.map(listedOf).filter((entry) => entry !== null).sort((a, b) => a.createdAt - b.createdAt)
    const bodyOf = bodiesOf(seams)
    // A later record of a chat may be built on an earlier one, so it waits while that one stays.
    const heldChats = new Set<string>()
    for (const [index, { record, conversationId }] of listed.entries()) {
        if (heldChats.has(conversationId)) {
            continue
        }
        let end: End = 'stays'
        if (record !== null) {
            try {
                end = await importOne(seams, record, listed.slice(index + 1), heldChats, bodyOf)
            } catch (error) {
                console.error('Schedules: A waiting set of cards could not be imported:', error)
            }
        }
        if (end === 'later') {
            tryLater(seams)
            return
        }
        if (end === 'stays') {
            heldChats.add(conversationId)
        }
    }
}

/**
 * Imports the listed cards records, one pass at a time on this page. A call during a pass replaces the list, and one more
 * pass follows. An empty list changes nothing. The answer settles when no pass is left, and never rejects.
 */
export function startCards(items: readonly unknown[], seams: CardsIntakeSeams): Promise<void> {
    if (items.length === 0) {
        return running ?? Promise.resolve()
    }
    next = { items, seams }
    running ??= (async () => {
        try {
            while (next !== null) {
                const work = next
                next = null
                await importCards(work.items, work.seams)
            }
        } catch (error) {
            console.error('Schedules: The waiting cards could not be imported:', error)
        } finally {
            running = null
        }
    })()
    return running
}

/** Forgets the running pass, the retry and what this page load wrote, between tests. */
export function resetCardsIntakeForTests(): void {
    written.clear()
    next = null
    running = null
    if (retry !== null) {
        clearTimeout(retry)
        retry = null
    }
}
