import type { ByteStore } from 'src/ts/storage/store/contract'

/**
 * The waiting calls of paused runs on the desktop app (`consent/tool-pauses.json`), never in the database, a `.bin` or a
 * `.rtb`. It is small on purpose, so the restore step can load it: the format, one chain for every read and write, and the
 * restore's clear. The rules of the calls themselves are `toolPauses.ts`.
 *
 * File v1: `{v:1, items:{<key>: entry}}`. An entry has the members of the Node server's waiting call except `epoch` and
 * `restoreGen`; unknown members are kept. A file that is not UTF-8 JSON, has another shape or another `v` is *unreadable*:
 * its bytes stay and nothing is written over it. One entry that does not read is kept as stored and never acted on. A
 * restore leaves a marker `{state:'dropped', id}` for every call it dropped, with no path and no content.
 */
export const TOOL_PAUSES_KEY = 'consent/tool-pauses.json'

const FORMAT_VERSION = 1
/** The most one entry may hold; the server refuses to read a larger file. */
const ENTRY_BYTES_MAX = 1024 * 1024
const STATES = ['waiting', 'answered', 'resuming', 'continuing'] as const

export type ToolPauseState = typeof STATES[number]
export type ToolPauseAnswer =
    | { d: 'deny', at: number }
    | { d: 'once', at: number, auth: { epoch: string, grants: number } }
export type ToolPauseCall = Record<string, unknown> & { assistant: string, ask: Record<string, unknown> }
export type ToolPauseEntry = {
    v: 1
    storedAt: number
    expires: number
    state: ToolPauseState
    question: number
    firstQuestion?: number
    answer?: ToolPauseAnswer
    claim?: { id: string, at?: number }
    pause: ToolPauseCall
}
export type ToolPauseMarker = { state: 'dropped', id: string }
export type ToolPauseItem =
    | { kind: 'unreadable' }
    | { kind: 'dropped', marker: ToolPauseMarker }
    | { kind: 'entry', entry: ToolPauseEntry }
export type ToolPausesDoc = Record<string, unknown> & { items: Record<string, unknown> }
export type ToolPausesDecoded = { kind: 'absent' } | { kind: 'loaded', doc: ToolPausesDoc } | { kind: 'unreadable' }

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isCount(value: unknown): value is number {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isDoc(value: unknown): value is ToolPausesDoc {
    return isRecord(value) && value.v === FORMAT_VERSION && isRecord(value.items)
}

export function decodeToolPauses(bytes: Uint8Array | null): ToolPausesDecoded {
    if (bytes === null) {
        return { kind: 'absent' }
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { kind: 'unreadable' }
    }
    return isDoc(data) ? { kind: 'loaded', doc: data } : { kind: 'unreadable' }
}

export function emptyToolPauses(): ToolPausesDoc {
    return { v: FORMAT_VERSION, items: {} }
}

function isEntry(value: unknown): value is ToolPauseEntry {
    if (!isRecord(value) || value.v !== FORMAT_VERSION || !STATES.some((state) => state === value.state)
        || !isCount(value.storedAt) || !isCount(value.expires) || !isCount(value.question) || value.question < 1
        || !isRecord(value.pause) || !isRecord(value.pause.ask) || typeof value.pause.assistant !== 'string') {
        return false
    }
    if (value.state === 'waiting') {
        return value.answer === undefined && value.claim === undefined
    }
    const answer = value.answer
    if (!isRecord(answer) || (answer.d !== 'once' && answer.d !== 'deny') || !isCount(answer.at)) {
        return false
    }
    if (answer.d === 'once' && (!isRecord(answer.auth) || typeof answer.auth.epoch !== 'string' || !isCount(answer.auth.grants))) {
        return false
    }
    if (value.state === 'resuming' || value.state === 'continuing') {
        return (value.state === 'continuing' || answer.d === 'once') && isRecord(value.claim) && typeof value.claim.id === 'string'
    }
    return value.claim === undefined
}

/** How one stored item reads: a restore's marker, an entry this build can act on, or one it keeps and leaves alone. */
export function readToolPauseItem(value: unknown): ToolPauseItem {
    if (isRecord(value) && value.state === 'dropped' && typeof value.id === 'string') {
        return { kind: 'dropped', marker: { state: 'dropped', id: value.id } }
    }
    if (!isEntry(value) || new TextEncoder().encode(JSON.stringify(value)).length > ENTRY_BYTES_MAX) {
        return { kind: 'unreadable' }
    }
    return { kind: 'entry', entry: value }
}

/** Every step is the next link of this one chain, so a clear and a change never interleave their read and write. */
let chain: Promise<void> = Promise.resolve()

/** Runs `run` as the next step of the chain. A step that throws rejects its own caller only. */
export function inToolPauseChain<T>(run: () => Promise<T>): Promise<T> {
    const step = chain.then(run)
    chain = step.then(() => undefined, () => undefined)
    return step
}

async function appStoreModule(): Promise<typeof import('src/ts/storage/store/appStore')> {
    return await import('src/ts/storage/store/appStore')
}

export async function openToolPausesStore(): Promise<ByteStore> {
    return await (await appStoreModule()).getAppStore()
}

let listener: (() => void) | null = null

/** The one listener told after every successful write; null removes it. */
export function setToolPausesListener(next: (() => void) | null): void {
    listener = next
}

/** Writes the file; resolved means written. Answers whether the directory flush succeeded. */
export async function writeToolPauses(store: ByteStore, doc: ToolPausesDoc): Promise<boolean> {
    const result = await store.write(TOOL_PAUSES_KEY, new TextEncoder().encode(JSON.stringify(doc)), 'unconditional')
    if (result.flushed === false) {
        console.warn('Schedules: The waiting calls were written without a confirmed flush')
    }
    try {
        listener?.()
    } catch (error) {
        console.error('Schedules: The waiting-call listener failed:', error)
    }
    return result.flushed !== false
}

async function isNodePage(module: typeof import('src/ts/storage/store/appStore')): Promise<boolean> {
    try {
        return await module.getAppStoreKind() === 'node'
    } catch {
        return false
    }
}

/**
 * The restore's clear: every entry this build can read becomes a dropped marker. No file means nothing is written. A file
 * this build cannot read, and one entry it cannot read, stay as stored. A page with no store holds none, and the Node server
 * drops its own. A read or a write that fails answers `ok:false`. Never rejects.
 */
export async function clearToolPausesForRestore(): Promise<{ ok: true } | { ok: false, detail: string }> {
    try {
        return await inToolPauseChain(async (): Promise<{ ok: true }> => {
            const module = await appStoreModule()
            let store: ByteStore
            try {
                store = await module.getAppStore()
            } catch (error) {
                if (error instanceof module.AppStoreUnavailableError) {
                    return { ok: true }
                }
                throw error
            }
            if (await isNodePage(module)) {
                return { ok: true }
            }
            const decoded = decodeToolPauses((await store.read(TOOL_PAUSES_KEY)).bytes)
            if (decoded.kind !== 'loaded') {
                return { ok: true }
            }
            let changed = false
            const items = Object.fromEntries(Object.entries(decoded.doc.items).map(([key, value]): [string, unknown] => {
                const read = readToolPauseItem(value)
                if (read.kind !== 'entry') {
                    return [key, value]
                }
                changed = true
                const blob = read.entry.pause.blob
                const marker: ToolPauseMarker = { state: 'dropped', id: isRecord(blob) && typeof blob.id === 'string' ? blob.id : '' }
                return [key, marker]
            }))
            if (changed) {
                await writeToolPauses(store, { ...decoded.doc, items })
            }
            return { ok: true }
        })
    } catch (error) {
        console.error('Schedules: Failed to clear the waiting calls:', error)
        return { ok: false, detail: error instanceof Error ? error.message : String(error) }
    }
}

/** Forgets the chain and the listener between tests. */
export function resetToolPausesForTests(): void {
    chain = Promise.resolve()
    listener = null
}
