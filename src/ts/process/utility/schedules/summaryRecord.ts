import { sha256Hex } from '../../../assetHash'
import type { TokenUsage } from '../../../usage/usageTypes'
import { HARD_SUMMARY_BYTES, readCompaction, type Compaction, type Conversation, type Turn } from '../conversations/conversationModel'
import type { SummarySource } from './runSummary'

/**
 * The outbox record of a summary the Node runner made of a long conversation: the header line it posts, the reader of a
 * listed record and the test of whether a conversation still is what it read. The body is the summary as UTF-8. The record
 * names what the summary request read by one SHA-256 (`basis`) over the earlier summary and every covered turn, so a summary
 * is used or stored only while the conversation still holds exactly that. The blob names no occurrence (no `id`, `slot` or
 * `slotAt`): a page that does not know the kind never takes it for a reply.
 */

export const SUMMARY_KIND = 'summary'
export const SUMMARY_NEED = 'summary'
const BLOB_KIND = 'sched-summary'
const BASIS_PATTERN = /^[0-9a-f]{64}$/

export type SummaryBlob = {
    conversationId: string
    /** The id of the last turn the summary covers. */
    through: string
    basis: string
    createdAt: number
    modelKey: string
    /** What the provider reported over every try of the summary; null when nothing was reported. */
    usage: TokenUsage | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isUsage(value: unknown): value is TokenUsage {
    return isRecord(value) && ['input', 'output', 'cacheRead', 'cacheWrite'].every((member) => typeof value[member] === 'number' && Number.isFinite(value[member]))
}

/** The digest of what a summary request read: the members the guarded store compares, of the earlier summary and each covered turn. */
export function basisOf(source: Pick<SummarySource, 'previous' | 'covered'>): Promise<string> {
    const { previous, covered } = source
    const read = JSON.stringify([
        previous === null ? null : [previous.through, previous.createdAt, previous.summary],
        covered.map((turn) => [turn.id, turn.role, turn.content, turn.state ?? null, turn.error ?? null]),
    ])
    return sha256Hex(new TextEncoder().encode(read))
}

/** The header line of the record, its members in a fixed order. */
export function summaryHeader(input: { key: string, restoreGen: number, at: number, bodyBytes: number, blob: SummaryBlob }): string {
    const { key, restoreGen, at, bodyBytes, blob } = input
    const { conversationId, through, basis, createdAt, modelKey, usage } = blob
    return JSON.stringify({
        v: 1, kind: SUMMARY_KIND, key, restoreGen, at, needs: [SUMMARY_NEED], bodyBytes,
        blob: { kind: BLOB_KIND, v: 1, conversationId, through, basis, createdAt, modelKey, usage },
    })
}

/** Whether a listed record is a summary, readable or not. */
export function isSummaryItem(raw: unknown): boolean {
    return isRecord(raw) && isRecord(raw.header) && raw.header.kind === SUMMARY_KIND
}

/** A listed record as a summary that can be read, or null. Only a deliverable one that needs nothing else is read. */
export function readSummaryItem(raw: unknown): { key: string, bodyBytes: number, blob: SummaryBlob } | null {
    if (!isRecord(raw) || typeof raw.key !== 'string' || raw.class !== 'deliver' || !isRecord(raw.header)) {
        return null
    }
    const { kind, v, needs, bodyBytes, blob } = raw.header
    if (v !== 1 || kind !== SUMMARY_KIND || !Array.isArray(needs) || needs.length !== 1 || needs[0] !== SUMMARY_NEED
        || typeof bodyBytes !== 'number' || !Number.isSafeInteger(bodyBytes) || bodyBytes < 1 || bodyBytes > HARD_SUMMARY_BYTES
        || !isRecord(blob) || blob.kind !== BLOB_KIND || blob.v !== 1) {
        return null
    }
    const { conversationId, through, basis, createdAt, modelKey, usage } = blob
    const reported = isUsage(usage) ? usage : null
    if (typeof conversationId !== 'string' || conversationId === '' || typeof through !== 'string' || through === ''
        || typeof basis !== 'string' || !BASIS_PATTERN.test(basis) || typeof createdAt !== 'number' || !Number.isFinite(createdAt)
        || typeof modelKey !== 'string' || (usage !== null && reported === null)) {
        return null
    }
    return { key: raw.key, bodyBytes, blob: { conversationId, through, basis, createdAt, modelKey, usage: reported } }
}

function sameSummary(a: Compaction | null, b: Compaction | null): boolean {
    if (a === null || b === null) {
        return a === b
    }
    return a.through === b.through && a.createdAt === b.createdAt && a.summary === b.summary
}

function sameTurn(now: Turn | undefined, read: SummarySource['covered'][number]): boolean {
    return now !== undefined && now.id === read.id && now.role === read.role && now.content === read.content
        && now.state === read.state && now.error === read.error
}

/**
 * Whether `saved` is still what the request of `source` read: the same earlier summary (no clock decides which is newer) and
 * the same covered turns right after it. Turns added after `through` do not matter.
 */
export function sourceFits(saved: Conversation, source: SummarySource): boolean {
    const current = readCompaction(saved) ?? null
    if (!sameSummary(current, source.previous)) {
        return false
    }
    const from = current === null ? 0 : saved.turns.findIndex((turn) => turn.id === current.through) + 1
    return source.covered.every((turn, index) => sameTurn(saved.turns[from + index], turn))
}

/** Whether `compaction` is the summary `saved` holds now. */
export function summaryStored(saved: Conversation, compaction: Compaction): boolean {
    const current = readCompaction(saved)
    return current !== undefined && sameSummary(current, compaction)
}

/**
 * What the record's request read, as `saved` holds it now: the turns after the current summary point through the record's
 * `through`, only while their digest, with the current summary's, is the record's. Null otherwise.
 */
export async function resolveSource(saved: Conversation, blob: SummaryBlob): Promise<SummarySource | null> {
    // Loaded here so the readers of a listing do not load the prompt assembly.
    const { sourceBetween } = await import('./runSummary')
    const previous = readCompaction(saved) ?? null
    const from = previous === null ? 0 : saved.turns.findIndex((turn) => turn.id === previous.through) + 1
    const to = saved.turns.findIndex((turn) => turn.id === blob.through)
    if (to < from) {
        return null
    }
    const source = sourceBetween(saved, previous, from, to)
    return await basisOf(source) === blob.basis ? source : null
}
