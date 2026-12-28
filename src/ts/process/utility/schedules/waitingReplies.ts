import type { BaselineStamp } from '../../../storage/store2/baselineStamp'
import type { CurrentTreeAnswer } from '../../../storage/store2/saveLoop'
import type { TokenUsage } from '../../../usage/usageTypes'
import { checklistJson, readChecklist } from '../conversations/checklist'
import type { Compaction, Conversation, Turn } from '../conversations/conversationModel'
import { addUsage, emptyUsage, usedTokens } from '../conversations/conversationUsage'
import { listBasis, listState, readChecklistRecord, replyTurnOf, type ChecklistBlob } from './checklistRecord'
import type { RunnerAnswer } from './nodeRunnerTransport'
import type { IntakeBlob } from './scheduleIntake'
import type { SummarySource } from './runSummary'
import { readSummaryItem, resolveSource, sourceFits, summaryStored, type SummaryBlob } from './summaryRecord'

/**
 * The replies, summaries and checklists of scheduled runs that wait on the server for a page to import them, as the Node
 * runner's next run sees them. It reads only: it writes nothing to the save and removes no record.
 *
 * A page commits an import before it removes the record. So the order is fixed: the whole list, then the bodies, then a proof that
 * this page's tree is current. Whatever was gone from the list or a body was committed before the proof, and is in the tree; what
 * is still there is in the result.
 *
 * A waiting reply is already saved when either of its turn ids is in the conversation at hand. The request and the token count
 * apply that test to the same conversation object, so a reply is in each exactly once: as saved turns and usage, or as a waiting
 * one, since an import writes both in one step.
 *
 * A waiting summary is used only while it fits the conversation (`sourceFits`), in the order they were made, so one made on top
 * of a waiting one applies after it. It is applied to a copy, for a request and its plan, and counts toward the token cap until
 * the conversation holds it, whether it fits or not: it was paid for.
 *
 * A waiting checklist is used only with its reply, while the conversation or the waiting replies hold it and no page has stored
 * the list. It is applied to a copy, for a request, in the order the lists were made, and only over the list its run started
 * from. It counts no tokens.
 */

/**
 * A waiting reply, summary or checklist. `pair` is null when a reply's text was left unread, which then only counts toward the
 * token cap, and always for a summary or a checklist. A summary has `summary`, a checklist has `checklist`, and the `slotAt` of
 * either is the time it was made; `source` is null when a summary does not fit the conversation read with it.
 */
export type WaitingReply = {
    key: string
    slotAt: number
    usage: TokenUsage | null
    pair: { user: Turn, assistant: Turn } | null
    summary?: { compaction: Compaction, source: SummarySource | null }
    checklist?: ChecklistBlob
}

export interface WaitingSeams {
    /** One page of the `deliver` records. Rejects on a transport failure. */
    list: (cursor: string | undefined) => Promise<RunnerAnswer>
    /** A byte range of one record's body. Rejects on a transport failure. */
    body: (key: string, offset: number, len: number) => Promise<RunnerAnswer>
    stamp: () => BaselineStamp
    /** The ids of the run items the database holds. */
    runIds: () => ReadonlySet<string>
    /** The conversation as the database holds it. */
    saved: (conversationId: string) => Conversation | undefined
    currentTree: <T>(judge: () => T) => Promise<CurrentTreeAnswer<T>>
    sleep: (ms: number) => Promise<void>
    now: () => number
}

const RANGE_BYTES = 64 * 1024
/** Bodies are read newest first until about this much text, or this long; the newest is always read. */
const TEXT_LIMIT_BYTES = 1024 * 1024
const READ_LIMIT_MS = 45_000
const PROOF_TRIES = 3
const PROOF_RETRY_MS = 2_000
const PAUSED_CALL_NEED = 'paused-call'
const PAUSED_RUN_NEED = 'paused-run'

type Intake = typeof import('./scheduleIntake')

type Candidate = {
    key: string
    blob: IntakeBlob
    usage: TokenUsage | null
    bytes: number
    /** The calls a run asked about, as the import stores them; null for an ordinary reply. */
    asked: Parameters<Intake['scheduledPairOf']>[4]
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A listed record as a reply the page would import into `conversationId`, or null. */
function candidateOf(intake: Intake, raw: unknown, conversationId: string, stamp: BaselineStamp): Candidate | null {
    if (!isRecord(raw) || typeof raw.key !== 'string' || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const header = raw.header
    const needs: readonly unknown[] | null = Array.isArray(header.needs) ? header.needs : null
    if (header.kind !== 'reply' || intake.needsUnknown({ needs }) || typeof header.bodyBytes !== 'number') {
        return null
    }
    const blob = intake.readBlob(JSON.stringify(header.blob ?? null))
    if (blob === null || blob.conversationId !== conversationId || blob.text === null || !stamp.known || blob.stamp !== stamp.stamp
        || !intake.isNodeTextRule(blob.readRule)) {
        return null
    }
    const hasText = header.bodyBytes > 0
    const wentOn = needs?.includes(PAUSED_RUN_NEED) === true
    let asked: Candidate['asked'] = null
    if (needs?.includes(PAUSED_CALL_NEED) === true) {
        if (wentOn) {
            // Only whether there is text is asked, and the header says it.
            asked = intake.runStepsOf(blob, hasText ? 'text' : '')
        } else if (!hasText && blob.call !== undefined) {
            asked = [{ ...blob.call }]
        }
        if (asked === null) {
            return null
        }
    } else if (wentOn || !hasText) {
        return null
    }
    return { key: raw.key, blob, usage: blob.readRule.usage, bytes: header.bodyBytes, asked }
}

type SummaryCandidate = { key: string, bytes: number, blob: SummaryBlob }

/** The whole listing's items, `'refused'` by a server that does not let the runner read it, or null without a clear answer. */
async function listRecords(seams: WaitingSeams): Promise<unknown[] | 'refused' | null> {
    const items: unknown[] = []
    let cursor: string | undefined
    for (;;) {
        const answer = await seams.list(cursor)
        const body = answer.body
        if (cursor === undefined && answer.status === 403 && isRecord(body) && body.code === 'schedule-runner-refused') {
            return 'refused'
        }
        if (answer.status !== 200 || !isRecord(body) || !Array.isArray(body.items)) {
            return null
        }
        items.push(...body.items as unknown[])
        if (typeof body.next !== 'string') {
            return items
        }
        cursor = body.next
    }
}

/** One body: its bytes, `'gone'` for a record that was removed or cannot be read, or null without a clear answer. */
async function readBytes(seams: WaitingSeams, key: string): Promise<Uint8Array | 'gone' | null> {
    const chunks: Uint8Array[] = []
    let offset = 0
    let total = Number.POSITIVE_INFINITY
    while (offset < total) {
        const answer = await seams.body(key, offset, RANGE_BYTES)
        if (answer.status === 404 || answer.status === 409) {
            return 'gone'
        }
        const body = answer.body
        if (answer.status !== 200 || !isRecord(body) || typeof body.b64 !== 'string' || typeof body.total !== 'number') {
            return null
        }
        const chunk = Uint8Array.from(atob(body.b64), (char) => char.charCodeAt(0))
        total = body.total
        if (chunk.length === 0 && offset < total) {
            return null
        }
        chunks.push(chunk)
        offset += chunk.length
    }
    const whole = new Uint8Array(offset)
    let at = 0
    for (const chunk of chunks) {
        whole.set(chunk, at)
        at += chunk.length
    }
    return whole
}

/**
 * The waiting summaries as items, oldest first, each resolved against `saved` with the earlier ones that fit applied to it.
 */
async function summaryItems(
    saved: Conversation | undefined, read: ReadonlyArray<SummaryCandidate & { text: string }>,
): Promise<WaitingReply[]> {
    const items: WaitingReply[] = []
    let base = saved
    for (const { key, blob, text } of [...read].sort((a, b) => a.blob.createdAt - b.blob.createdAt)) {
        const compaction: Compaction = { summary: text, through: blob.through, createdAt: blob.createdAt, modelKey: blob.modelKey }
        const source = base === undefined ? null : await resolveSource(base, blob)
        const item: WaitingReply = { key, slotAt: blob.createdAt, usage: blob.usage, pair: null, summary: { compaction, source } }
        items.push(item)
        if (base !== undefined) {
            base = withSummaries(base, [item])
        }
    }
    return items
}

/**
 * The reader of what waits for one conversation: the summaries, oldest first, then the checklists, oldest first, then the
 * replies in slot order; null without a clear answer from the server or without a proven tree, and empty from a server that
 * does not let the runner list them. A summary is read whether or not its schedule still exists. Texts stay in memory by record key, since a record is never
 * rewritten, until the key leaves the list.
 */
export function createWaitingReplies(seams: WaitingSeams): (conversationId: string) => Promise<WaitingReply[] | null> {
    const texts = new Map<string, string>()

    async function read(conversationId: string): Promise<WaitingReply[] | null> {
        const intake = await import('./scheduleIntake')
        const listed = await listRecords(seams)
        if (listed === 'refused') {
            return []
        }
        if (listed === null) {
            return null
        }
        const keys = new Set(listed.map((raw) => (isRecord(raw) ? raw.key : undefined)))
        for (const key of [...texts.keys()]) {
            if (!keys.has(key)) {
                texts.delete(key)
            }
        }
        const stamp = seams.stamp()
        // One reply per occurrence, the first by key, in slot order; the listing is in key order and the sort is stable.
        const occurrences = new Map<string, Candidate>()
        for (const raw of listed) {
            const found = candidateOf(intake, raw, conversationId, stamp)
            if (found === null) {
                continue
            }
            const occurrence = JSON.stringify([found.blob.id, found.blob.slot, found.blob.slotAt])
            if (!occurrences.has(occurrence)) {
                occurrences.set(occurrence, found)
            }
        }
        const candidates = [...occurrences.values()].sort((a, b) => a.blob.slotAt - b.blob.slotAt)

        /** A record's text, from memory or the server: `'gone'` for one to pass over, or null without a clear answer. */
        const textOf = async (key: string, size: number): Promise<{ text: string } | 'gone' | null> => {
            const held = size === 0 ? '' : texts.get(key)
            if (held !== undefined) {
                return { text: held }
            }
            const got = await readBytes(seams, key)
            if (got === null) {
                return null
            }
            if (got === 'gone') {
                return 'gone'
            }
            let text: string
            try {
                text = new TextDecoder('utf-8', { fatal: true }).decode(got)
            } catch {
                return 'gone'
            }
            texts.set(key, text)
            return { text }
        }

        // Every summary's text is read: a later one can only fit on top of an earlier one.
        const summaries: Array<SummaryCandidate & { text: string }> = []
        for (const raw of listed) {
            const found = readSummaryItem(raw)
            if (found === null || found.blob.conversationId !== conversationId) {
                continue
            }
            const got = await textOf(found.key, found.bodyBytes)
            if (got === null) {
                return null
            }
            if (got !== 'gone') {
                summaries.push({ key: found.key, bytes: found.bodyBytes, blob: found.blob, text: got.text })
            }
        }

        const lists = listed.flatMap((raw) => {
            const found = readChecklistRecord(raw)
            return found !== null && found.blob.conversationId === conversationId ? [found] : []
        }).sort((a, b) => a.blob.createdAt - b.blob.createdAt)

        const replies: Array<WaitingReply & { id: string }> = []
        const startedAt = seams.now()
        let bytes = 0
        // Once a text is left unread every older one is too, so what is sent has no gap.
        let full = false
        for (let i = candidates.length - 1; i >= 0; i--) {
            const { key, blob, usage, asked, bytes: size } = candidates[i]
            // The newest reply that is still there is always read: nothing counts before one is in the result.
            full ||= replies.length > 0 && (bytes + size > TEXT_LIMIT_BYTES || seams.now() - startedAt >= READ_LIMIT_MS)
            let text: string | null = null
            if (!full) {
                const got = await textOf(key, size)
                if (got === null) {
                    return null
                }
                if (got === 'gone') {
                    continue
                }
                text = got.text
                bytes += size
            }
            replies.unshift({
                id: blob.id, key, slotAt: blob.slotAt, usage,
                pair: text === null ? null : intake.scheduledPairOf(key, blob, text, seams.now(), asked),
            })
        }

        for (let attempt = 0; attempt < PROOF_TRIES; attempt++) {
            if (attempt > 0) {
                await seams.sleep(PROOF_RETRY_MS)
            }
            // The schedules and the conversation are read from the proven tree too.
            const proven = await seams.currentTree(() => ({ runs: seams.runIds(), saved: seams.saved(conversationId) }))
            if (proven.current) {
                const { runs, saved } = proven.value
                const kept = replies.filter((reply) => runs.has(reply.id)).map(({ id: _id, ...reply }) => reply)
                const replyKeys = new Set(kept.map((reply) => reply.key))
                const usable = lists.filter(({ blob }) => (replyKeys.has(blob.reply) || (saved !== undefined && replyTurnOf(saved, blob) !== undefined))
                    && (saved === undefined || listState(saved, blob) !== 'taken'))
                return [
                    ...await summaryItems(saved, summaries),
                    ...usable.map(({ key, blob }): WaitingReply => ({ key, slotAt: blob.createdAt, usage: null, pair: null, checklist: blob })),
                    ...kept,
                ]
            }
        }
        return null
    }

    return (conversationId) => read(conversationId).catch((error: unknown) => {
        console.error('Schedules: The waiting replies could not be read:', error)
        return null
    })
}

function savedAlready(saved: Conversation, key: string): boolean {
    return saved.turns.some((turn) => turn.id === `${key}/u` || turn.id === `${key}/a`)
}

/** The replies whose text was read and whose turns `saved` does not hold. */
function unsaved(saved: Conversation, waiting: readonly WaitingReply[]): WaitingReply[] {
    return waiting.filter((reply) => reply.pair !== null && !savedAlready(saved, reply.key))
}

/** `saved` with each waiting summary that still fits applied in order, in memory only; `saved` itself when none does. */
export function withSummaries(saved: Conversation, waiting: readonly WaitingReply[]): Conversation {
    let result = saved
    for (const { summary } of waiting) {
        if (summary !== undefined && summary.source !== null && sourceFits(result, summary.source)) {
            result = { ...result, record: { ...result.record, compaction: summary.compaction } }
        }
    }
    return result
}

/** `saved` with each waiting list that was started from the list at hand applied in order, in memory only. */
function withChecklists(saved: Conversation, waiting: readonly WaitingReply[]): Conversation {
    let result = saved
    for (const { checklist } of waiting) {
        if (checklist === undefined) {
            continue
        }
        const stored = readChecklist(result.record.checklist)
        if (stored.unreadable !== true && listBasis(stored.items) === checklist.basis) {
            result = { ...result, record: { ...result.record, checklist: checklistJson(checklist.items, stored.extra) } }
        }
    }
    return result
}

/**
 * `saved` with the waiting summaries and checklists applied and the waiting replies it does not hold appended, for a request
 * only; `saved` itself when there is nothing to add.
 */
export function withWaiting(saved: Conversation, waiting: readonly WaitingReply[]): Conversation {
    const turns = unsaved(saved, waiting).flatMap((reply) => (reply.pair === null ? [] : [reply.pair.user, reply.pair.assistant]))
    const summarized = withChecklists(withSummaries(saved, waiting), waiting)
    return turns.length === 0 ? summarized : { ...summarized, turns: [...summarized.turns, ...turns] }
}

/** The tokens of every waiting reply and summary `saved` does not hold, sent or not, counted as an import adds them. */
export function waitingTokens(saved: Conversation, waiting: readonly WaitingReply[]): number {
    let usage = emptyUsage()
    for (const reply of waiting) {
        const held = reply.summary === undefined ? savedAlready(saved, reply.key) : summaryStored(saved, reply.summary.compaction)
        if (!held) {
            usage = addUsage(usage, { modelKey: 'waiting', reported: reply.usage, estimated: null })
        }
    }
    return usedTokens(usage)
}

/**
 * The waiting summaries and checklists, then the newest waiting replies with which the request is not too long; the oldest
 * replies are left out of this request only, and no summary or checklist is. A check that throws counts as not too long.
 */
export async function fitWaiting(
    saved: Conversation, waiting: readonly WaitingReply[], tooLong: (candidate: Conversation) => Promise<boolean>,
): Promise<WaitingReply[]> {
    const always = waiting.filter((item) => item.summary !== undefined || item.checklist !== undefined)
    const all = unsaved(saved, waiting)
    const over = async (replies: readonly WaitingReply[]): Promise<boolean> => {
        try {
            return await tooLong(withWaiting(saved, [...always, ...replies]))
        } catch {
            return false
        }
    }
    if (all.length === 0 || !await over(all)) {
        return [...always, ...all]
    }
    // How many of the oldest to leave out: the fewest that fits, at most all of them.
    let low = 1
    let high = all.length
    while (low < high) {
        const middle = (low + high) >> 1
        if (await over(all.slice(middle))) {
            low = middle + 1
        } else {
            high = middle
        }
    }
    return [...always, ...all.slice(low)]
}
