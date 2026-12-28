import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex } from '@noble/hashes/utils.js'
import { LLMFormat } from '../../../model/types'
import type { IrisCardDraft } from '../conversations/irisCards'
import type { Database } from '../../../storage/database.svelte'
import { snapshotArgs } from '../../mcp/approvalSlot'
import type { UnattendedFolderChange } from '../../request/toolLoop'
import type { TaskPreset } from '../taskPreset'
import { scheduleRunModel } from './scheduleRunTarget'

/**
 * The pure rules of a scheduled run that goes on after a person's answer: the `run` member of a waiting call (what the run did
 * so far), what may not be done again, the note the next request carries, and which models and new files the rules allow.
 * A row holds names, normalized paths and a hash of the arguments, never content, raw arguments, output, a server's URL or id,
 * or a token. The note also repeats the model's own suggestions of the earlier parts with their arguments; it is sent with a
 * request and never stored.
 */

/** A folder change: one that ran, or one the person did not allow. */
export type FileRow = {
    tool: string
    path: string
    /** The destination of a move. */
    to?: string
    outcome: 'ran' | 'denied'
    /** `argsHashOf` of the call, on a `ran` row only. */
    args?: string
    /** A new file was made. */
    made?: true
    /** A person was asked about this change. */
    byAnswer?: true
}

/** The calls of one tool of one outside server. */
export type CalledRow = {
    tool: string
    /** The server's display name. */
    server: string
    outcome: 'called'
    /** Absent means 1. */
    count?: number
}

export type RunRow = FileRow | CalledRow

export type StoredRun = {
    /** The number of the question this member is stored with. */
    asked: number
    /** Tool rounds used so far. */
    rounds: number
    /** Changes used of the per-run change limit. */
    covers: number
    rows: RunRow[]
}

/** The most bytes `run` may take on its own, as the server counts it. */
export const RUN_BYTES = 16 * 1024

const HASH_PATTERN = /^[0-9a-f]{64}$/

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

export function isCalledRow(row: RunRow): row is CalledRow {
    return row.outcome === 'called'
}

function readRow(value: unknown): RunRow | null {
    if (!isObject(value)) {
        return null
    }
    const { tool, outcome, server, count, path, to, args, made, byAnswer } = value
    if (typeof tool !== 'string' || tool === '') {
        return null
    }
    if (outcome === 'called') {
        if (typeof server !== 'string' || (count !== undefined && (!isCount(count) || count < 1))) {
            return null
        }
        return { tool, server, outcome, ...(typeof count === 'number' ? { count } : {}) }
    }
    if ((outcome !== 'ran' && outcome !== 'denied') || typeof path !== 'string'
        || (to !== undefined && typeof to !== 'string')
        || (args !== undefined && (outcome !== 'ran' || typeof args !== 'string' || !HASH_PATTERN.test(args)))
        || (made !== undefined && made !== true) || (byAnswer !== undefined && byAnswer !== true)) {
        return null
    }
    return {
        tool, path, outcome,
        ...(typeof to === 'string' ? { to } : {}),
        ...(typeof args === 'string' ? { args } : {}),
        ...(made === true ? { made } : {}),
        ...(byAnswer === true ? { byAnswer } : {}),
    }
}

/**
 * The `run` member of a stored entry, or null when this page cannot use it, which makes the entry end as one without it.
 * Unknown members are ignored, and a question number above what a writer may store is read.
 */
export function readStoredRun(value: unknown): StoredRun | null {
    if (!isObject(value)) {
        return null
    }
    const { asked, rounds, covers, rows } = value
    if (!isCount(asked) || asked < 1 || !isCount(rounds) || !isCount(covers) || !Array.isArray(rows)) {
        return null
    }
    const read: RunRow[] = []
    for (const each of rows as unknown[]) {
        const row = readRow(each)
        if (row === null) {
            return null
        }
        read.push(row)
    }
    return { asked, rounds, covers, rows: read }
}

/** Whether `run` is small enough for the server to store. */
export function runFits(run: StoredRun): boolean {
    return new TextEncoder().encode(JSON.stringify(run)).length <= RUN_BYTES
}

/** The hash of the canonical text of a call's arguments (`snapshotArgs`): equal arguments in any key order give one hash. */
export function argsHashOfText(text: string): string {
    return bytesToHex(sha256(new TextEncoder().encode(text)))
}

/** The hash of a call's arguments, or null when they are not plain data. Synchronous: it reads the arguments once. */
export function argsHashOf(args: unknown): string | null {
    const text = snapshotArgs(args)
    return text === null ? null : argsHashOfText(text)
}

/** Rows with every call of one tool of one server in one row, so that many calls do not fill `run`. The inputs are not changed. */
export function groupRows(rows: readonly RunRow[]): RunRow[] {
    const grouped: RunRow[] = []
    const called = new Map<string, CalledRow>()
    for (const row of rows) {
        if (!isCalledRow(row)) {
            grouped.push({ ...row })
            continue
        }
        const key = JSON.stringify([row.tool, row.server])
        const have = called.get(key)
        if (have === undefined) {
            const copy = { ...row }
            called.set(key, copy)
            grouped.push(copy)
        } else {
            have.count = (have.count ?? 1) + (row.count ?? 1)
        }
    }
    return grouped
}

/** A path as it is compared: the server's folder may ignore case. */
function fold(text: string): string {
    return text.normalize('NFC').toLowerCase()
}

/**
 * Whether a change of an earlier part forbids this one: `denied` when it touches any path of a change the person did not
 * allow (the source or the destination of either), `done` when the same tool already ran with the same arguments. `earlier`
 * holds the rows the current part started with; its own changes are never compared.
 */
export function repeatedChange(tool: string, rels: readonly string[], argsHash: string | null, earlier: readonly RunRow[]): 'denied' | 'done' | null {
    const touched = new Set(rels.map(fold))
    let done = false
    for (const row of earlier) {
        if (isCalledRow(row)) {
            continue
        }
        if (row.outcome === 'denied') {
            if (touched.has(fold(row.path)) || (row.to !== undefined && touched.has(fold(row.to)))) {
                return 'denied'
            }
        } else if (row.tool === tool && argsHash !== null && row.args === argsHash) {
            done = true
        }
    }
    return done ? 'done' : null
}

/** A path or name as one line of the note: a file name can then neither add a line nor end its block. */
function noteText(text: string, length = 120): string {
    return Array.from(text.replace(/[\p{Cc}\u2028\u2029[\]]/gu, ' ')).slice(0, length).join('')
}

/**
 * The note that follows the schedule's message in the request of a run that went on, or an empty string when there is nothing
 * to say. A move names its source only. `suggested` holds the suggestions the earlier parts made, so the model does not make
 * them again.
 */
export function continuationNote(rows: readonly RunRow[], suggested: readonly IrisCardDraft[] = []): string {
    const done: string[] = []
    const denied: string[] = []
    const called: string[] = []
    for (const row of rows) {
        if (isCalledRow(row)) {
            called.push(`- ${noteText(row.tool)} ${noteText(row.server)}: called`)
        } else if (row.outcome === 'ran') {
            done.push(`- ${noteText(row.tool)} ${noteText(row.path)}: done`)
        } else {
            denied.push(`- ${noteText(row.tool)} ${noteText(row.path)}: not allowed`)
        }
    }
    const block = (head: string, lines: string[]): string[] => lines.length === 0
        ? []
        : [`[${head}\n${lines.join('\n')}\nContinue with what is left of the task.]`]
    return [
        ...block('Done earlier in this same task, before it waited for approval. Do not do it again:', done),
        ...block('Earlier in this same task, a change waited for approval and was not allowed. Do not try it again:', denied),
        ...block('Called earlier in this same task, before it waited for approval. The answers were not kept. Do not repeat a call that sent or changed something:', called),
        ...block('Suggested earlier in this same task, before it waited for approval. These suggestions are kept. Do not make them again:',
            suggested.map((draft) => `- ${noteText(draft.tool)} ${noteText('id' in draft.target ? draft.target.id : draft.target.k)} ${noteText(JSON.stringify(draft.args), 400)}`)),
    ].join('\n\n')
}

/** The request formats a run goes on with: each was checked against a live provider. */
const CONTINUABLE_FORMATS: ReadonlySet<number> = new Set([
    LLMFormat.Anthropic, LLMFormat.GoogleCloud, LLMFormat.OpenAICompatible, LLMFormat.OpenAIResponseAPI,
])

/** Whether a run on `preset` may go on after an answer, by the format its requests are sent in (its own connection included). */
export function runFormatGoesOn(db: Database, preset: TaskPreset): boolean {
    const model = scheduleRunModel(db, preset)
    return model !== null && CONTINUABLE_FORMATS.has(model.format)
}

const WORD_CHAR = /[A-Za-z0-9_-]/

/** Whether the match of a name at `[start, end)` is only a part of a longer ASCII word or file name. */
function insideLongerWord(text: string, start: number, end: number): boolean {
    const word = (at: number): boolean => WORD_CHAR.test(text.charAt(at))
    const before = word(start) && (word(start - 1) || (text.charAt(start - 1) === '.' && word(start - 2)))
    const after = word(end - 1) && (word(end) || (text.charAt(end) === '.' && word(end + 1)))
    return before || after
}

/**
 * Whether `message` names the file at `rel` by its leaf name with its extension, in any case and Unicode form. A match inside
 * a longer word or file name does not count, while other scripts may touch it (`report.md을`).
 */
export function namedInMessage(rel: string, message: string): boolean {
    const leaf = fold(rel.slice(rel.lastIndexOf('/') + 1))
    const text = fold(message)
    if (leaf === '') {
        return false
    }
    for (let at = text.indexOf(leaf); at >= 0; at = text.indexOf(leaf, at + 1)) {
        if (!insideLongerWord(text, at, at + leaf.length)) {
            return true
        }
    }
    return false
}

/**
 * For a run that went on: whether a change needs the person's yes whatever else allows it. It does when it makes a new file
 * the message does not name and the run (any part of it) already made such a file.
 */
export function continuedCreateNeedsYes(change: UnattendedFolderChange, message: string, rows: readonly RunRow[]): boolean {
    return change.op === 'create' && !namedInMessage(change.rels[0] ?? '', message)
        && rows.some((row) => !isCalledRow(row) && row.made === true && !namedInMessage(row.path, message))
}
