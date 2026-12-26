/**
 * The remembered "Always allow" read permissions: one assistant may read one character in every conversation. They live
 * only in this byte-store key, on this device: never in the database, a `.bin` or a `.rtb`. An entry counts only for the
 * assistant's reads epoch it was made under, so every later write of the assistant's app-data switch ends it, and no
 * import, sync or merge can create a permission. A `.bin` import and a `.rtb` restore empty the file
 * (`clearReadGrantsForRestore`).
 *
 * File v1: `{"v":1,"assistants":{[assistantId]:{[chaId]:{"at":ms,"epoch":string}}}}`. Every read is a fresh read of the
 * file (no cache). A file this build cannot read grants nothing and is kept: `newer` (a later `v`) and `corrupt` are
 * replaced only by the restore or import clear. An entry with a missing or malformed field or an unknown key is not
 * honoured, and is written back as it is, like every unknown top-level key.
 *
 * Only `appDataSessionGrants.ts` is imported statically, so a node-run importer (the assistant store) does not pull in
 * the storage layer, the alerts or the language tables.
 */
import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import type { KeptSealedClear, KeptSealedOptions, ToolGrantsClear } from '../toolGrants'
import { endCharacterGrants } from './appDataSessionGrants'

export const APPDATA_READ_GRANTS_KEY = 'consent/appdata-read-grants.json'

const ENTRY_KEYS: readonly string[] = ['at', 'epoch']
/** How many times one write is tried when a guarded write meets another writer's version. */
const WRITE_ATTEMPTS = 5

/** The page's byte store, loaded on demand. */
async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

type Assistants = Record<string, Record<string, unknown>>

type Decoded =
    | { state: 'absent' }
    | { state: 'ok', assistants: Assistants, extra: Record<string, unknown> }
    | { state: 'newer' }
    | { state: 'corrupt' }

/** Every write is a step of this one chain, so two writes of this page never interleave their read and write. */
let chain: Promise<void> = Promise.resolve()
/** While a restore holds the clear, nothing is read as granted and no write is accepted. */
let sealed = false

/** A map without a prototype, so an id such as `__proto__` is an ordinary key. */
function emptyMap<T>(): Record<string, T> {
    return Object.create(null) as Record<string, T>
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function decode(bytes: Uint8Array | null): Decoded {
    if (bytes === null) {
        return { state: 'absent' }
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { state: 'corrupt' }
    }
    if (!isRecord(data) || typeof data.v !== 'number' || !Number.isInteger(data.v) || data.v < 1) {
        return { state: 'corrupt' }
    }
    if (data.v > 1) {
        return { state: 'newer' }
    }
    if (!isRecord(data.assistants)) {
        return { state: 'corrupt' }
    }
    const assistants = emptyMap<Record<string, unknown>>()
    for (const [assistantId, level] of Object.entries(data.assistants)) {
        if (!isRecord(level)) {
            return { state: 'corrupt' }
        }
        assistants[assistantId] = Object.assign(emptyMap<unknown>(), level)
    }
    const extra = emptyMap<unknown>()
    for (const [key, value] of Object.entries(data)) {
        if (key !== 'v' && key !== 'assistants') {
            extra[key] = value
        }
    }
    return { state: 'ok', assistants, extra }
}

function encode(assistants: Assistants, extra: Record<string, unknown>): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: 1, assistants, ...extra }))
}

const EMPTY_FILE = (): Uint8Array => encode(emptyMap(), {})

/** The time of an entry this build honours under `epoch`, or null. */
function honouredAt(entry: unknown, epoch: string): number | null {
    if (!isRecord(entry) || !Object.keys(entry).every(key => ENTRY_KEYS.includes(key))) {
        return null
    }
    return typeof entry.at === 'number' && Number.isFinite(entry.at) && entry.epoch === epoch ? entry.at : null
}

export interface ReadGrantsView {
    readonly state: 'ok' | 'unreadable'
    /** chaId to the time it was allowed, for the entries of the asked epoch only. */
    readonly entries: ReadonlyMap<string, number>
}

/**
 * What the stored file allows one assistant to read under `epoch`, read afresh after every write already queued on this
 * page. A sealed store, a newer or corrupt file and a failed read give `unreadable` with no entries. Never rejects.
 */
export async function readGrantsOf(assistantId: string, epoch: string): Promise<ReadGrantsView> {
    const unreadable: ReadGrantsView = { state: 'unreadable', entries: new Map() }
    if (sealed) {
        return unreadable
    }
    const queued = chain
    let decoded: Decoded
    try {
        await queued
        if (sealed) {
            return unreadable
        }
        const store = await getAppStore()
        decoded = decode((await store.read(APPDATA_READ_GRANTS_KEY)).bytes)
    } catch {
        return unreadable
    }
    if (sealed || decoded.state === 'newer' || decoded.state === 'corrupt') {
        return unreadable
    }
    const entries = new Map<string, number>()
    const level = decoded.state === 'ok' ? decoded.assistants[assistantId] : undefined
    if (level !== undefined) {
        for (const [chaId, entry] of Object.entries(level)) {
            const at = honouredAt(entry, epoch)
            if (at !== null) {
                entries.set(chaId, at)
            }
        }
    }
    return { state: 'ok', entries }
}

/** Changes `assistants` in place and says whether anything changed; an unchanged result writes nothing. */
type Delta = (assistants: Assistants) => boolean

/**
 * The guarded write step, put on the chain synchronously so chained calls run in call order. Each attempt reads fresh; a
 * store that enforces versions writes against the version just read, so another page's removal is never overwritten.
 * False, writing nothing, while sealed and over a newer or corrupt file; false when the write failed. Never rejects.
 */
function writeGrants(delta: Delta): Promise<boolean> {
    if (sealed) {
        return Promise.resolve(false)
    }
    const step = chain.then(async (): Promise<boolean> => {
        try {
            const store = await getAppStore()
            const { StoreVersionConflictError } = await import('src/ts/storage/store/errors')
            for (let attempt = 1; ; attempt++) {
                if (sealed) {
                    return false
                }
                const { bytes, version } = await store.read(APPDATA_READ_GRANTS_KEY)
                const decoded = decode(bytes)
                if (decoded.state === 'newer' || decoded.state === 'corrupt') {
                    return false
                }
                const assistants = decoded.state === 'ok' ? decoded.assistants : emptyMap<Record<string, unknown>>()
                if (!delta(assistants)) {
                    return true
                }
                const condition: StoreCondition = store.capabilities.conditionalWrites && version !== null ? { ifVersion: version } : 'unconditional'
                try {
                    await store.write(APPDATA_READ_GRANTS_KEY, encode(assistants, decoded.state === 'ok' ? decoded.extra : {}), condition)
                    return true
                } catch (error) {
                    if (error instanceof StoreVersionConflictError && condition !== 'unconditional' && attempt < WRITE_ATTEMPTS) {
                        continue
                    }
                    throw error
                }
            }
        } catch (error) {
            console.error('MCP: Failed to save the read permissions:', error)
            return false
        }
    })
    chain = step.then(() => undefined)
    return step
}

/** Logs one revoke made in settings. Loaded on demand; a failure never changes the removal. */
async function logRevoked(chaId: string | null): Promise<void> {
    try {
        const { appendAudit } = await import('../toolAudit')
        const { APPDATA_URL } = await import('./appDataRun')
        appendAudit({ dec: 'revoked', src: 'settings', url: APPDATA_URL, ...(chaId === null ? {} : { target: { kind: 'character', id: chaId } }) })
    } catch (error) {
        console.error('MCP: Failed to record a removed read permission:', error)
    }
}

/**
 * Remembers that `assistantId` may read `chaId` under `epoch`. An honoured entry of the same epoch writes nothing and
 * answers true. False when it was not saved.
 */
export function addReadGrant(assistantId: string, chaId: string, epoch: string): Promise<boolean> {
    if (assistantId === '' || chaId === '') {
        return Promise.resolve(false)
    }
    return writeGrants((assistants) => {
        const level = (assistants[assistantId] ??= emptyMap<unknown>())
        if (honouredAt(level[chaId], epoch) !== null) {
            return false
        }
        level[chaId] = { at: Date.now(), epoch }
        return true
    })
}

/**
 * Takes back one entry. The page's permissions for the pair end at once, whatever the write's outcome; an absent entry
 * writes nothing and answers true. False when the removal could not be saved.
 */
export async function removeReadGrant(assistantId: string, chaId: string): Promise<boolean> {
    endCharacterGrants(assistantId, chaId)
    let removed = false
    const ok = await writeGrants((assistants) => {
        const level = assistants[assistantId]
        removed = level !== undefined && Object.hasOwn(level, chaId)
        if (!removed) {
            return false
        }
        delete level[chaId]
        if (Object.keys(level).length === 0) {
            delete assistants[assistantId]
        }
        return true
    })
    if (ok && removed) {
        await logRevoked(chaId)
    }
    return ok
}

/** Takes back every entry of one assistant. Never rejects; false when it could not be saved. */
export async function forgetAssistantReadGrants(assistantId: string): Promise<boolean> {
    let removed = false
    const ok = await writeGrants((assistants) => {
        removed = Object.hasOwn(assistants, assistantId)
        if (!removed) {
            return false
        }
        delete assistants[assistantId]
        return true
    })
    if (ok && removed) {
        await logRevoked(null)
    }
    return ok
}

/**
 * The restore's and import's clear. Seals first (before any await), so nothing is read as granted and no write is accepted
 * from this moment, then writes the empty v1 file on the chain over any file, newer or unreadable included. `ok:true` keeps
 * the seal until `release()` (a stopped restore); a landed restore keeps it until the page reloads. `ok:false` releases the
 * seal itself. Never rejects.
 *
 * With `{ onFailure: 'keep-sealed' }` a failure keeps the seal and returns `release`, and the result also says whether the
 * clear removed anything: no entry gives false; an entry, a file this build cannot read, or a read that fails gives true.
 */
export async function clearReadGrantsForRestore(): Promise<ToolGrantsClear>
export async function clearReadGrantsForRestore(options: KeptSealedOptions): Promise<KeptSealedClear>
export async function clearReadGrantsForRestore(options?: KeptSealedOptions): Promise<ToolGrantsClear | KeptSealedClear> {
    const keepSealed = options !== undefined
    sealed = true
    const release = () => { sealed = false }
    const step = chain.then(async (): Promise<ToolGrantsClear | KeptSealedClear> => {
        try {
            const store = await getAppStore()
            let removed = false
            if (keepSealed) {
                try {
                    const decoded = decode((await store.read(APPDATA_READ_GRANTS_KEY)).bytes)
                    removed = decoded.state === 'absent' ? false
                        : decoded.state === 'ok' ? Object.values(decoded.assistants).some(level => Object.keys(level).length > 0)
                        : true
                } catch {
                    removed = true
                }
            }
            await store.write(APPDATA_READ_GRANTS_KEY, EMPTY_FILE(), 'unconditional')
            return keepSealed ? { ok: true, release, removed } : { ok: true, release }
        } catch (error) {
            console.error('MCP: Failed to clear the read permissions:', error)
            const detail = error instanceof Error ? error.message : String(error)
            return keepSealed ? { ok: false, detail, release } : { ok: false, detail }
        }
    })
    chain = step.then(() => undefined)
    const result = await step
    if (!result.ok && !keepSealed) {
        release()
    }
    return result
}

/** Forgets the chain and the seal between tests. */
export function resetReadGrantsForTests(): void {
    chain = Promise.resolve()
    sealed = false
}
