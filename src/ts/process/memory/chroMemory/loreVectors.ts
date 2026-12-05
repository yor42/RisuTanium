import { getPageStorageMode, type PageStorageMode } from 'src/ts/storage/pageStorageMode'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { rawHash } from './records'

/**
 * The lore vector cache: the embedding of each lore entry body, kept per embedding model so recall can rank by meaning
 * without embedding on the send path. It is fork-local and rebuildable: nothing here is in `loreCache`, the database, a
 * `.bin` or an `.rtb`, and a lost or damaged row costs one re-embed and is never served wrongly.
 *
 * Layout: `derived/lore-vectors/v1/<m>/<at>-<n>x<dim>-<tag>`, `<m>` the model key's `rawHash` made key-safe. A chunk is a
 * u32 LE length J, J bytes of JSON `{f, v, model, label, dim, rows}` padded with spaces so 4 + J is a multiple of 4, then
 * n * dim little-endian f32 values. Rows are content-addressed (`rawHash` of the entry body), so a row is served only for
 * the exact (model, body) pair.
 *
 * Grammar rule: this build counts, reads, deletes and overwrites only keys of the v1 grammar above. Every other key under
 * `LORE_VECTORS_ROOT` (a later version's tree, an unknown name, a temp name) is foreign and left alone.
 *
 * Ownership rule: `useModel` only records the wanted model. Memory, `chunkRows` and `loaded` change hands inside the
 * serialized task chain, between tasks, never during one, and every asynchronous result is applied only while its model
 * is still the wanted one.
 */

/** Never listed or written as a whole: it may hold a later version's tree. */
export const LORE_VECTORS_ROOT = 'derived/lore-vectors/'
/** This build's grammar version. */
export const LORE_VECTORS_PREFIX = 'derived/lore-vectors/v1/'
/** The persisted payload ceiling across all models; memory stays under it too. */
export const LORE_VECTOR_BYTES_CAP = 64 * 1024 * 1024
/** A folder with more chunks than this is compacted. */
export const LORE_CHUNKS_MAX = 64

// The size rules of vectorPersist.ts, repeated here because importing it pulls in the app's whole module graph; the
// values are kept equal to vectorPersist by hand; no test compares the two.
const MAX_RECORD_BYTES = 4_194_304
const MAX_CHUNK_JSON_BYTES = 1_048_576
const MAX_DIM = 8192
const CHUNK_HEADROOM_BYTES = 262_144
const UNIT_META_BUDGET_BYTES = 192

/** The most rows a chunk of this width is planned for. */
function unitsPerChunk(dim: number): number {
    return Math.max(1, Math.floor((MAX_RECORD_BYTES - CHUNK_HEADROOM_BYTES) / (dim * 4 + UNIT_META_BUDGET_BYTES)))
}

/** The hypa model id, the first part of the model key; never a URL. */
function labelOf(modelKey: string): string {
    return modelKey.split('|')[0]
}

/** The folder name of a model key: its `rawHash` with the separators made key-safe. */
function segOf(modelKey: string): string {
    return rawHash(modelKey).replace(/:/g, '-')
}
const MAGIC = 'lore-vectors'
const FOLDER_NAME = /^[0-9]+-[0-9a-f]{1,8}-[0-9a-f]{1,8}$/
const CHUNK_NAME = /^([1-9][0-9]{0,15})-([1-9][0-9]*)x([1-9][0-9]*)-([0-9a-f]{4})$/

export type LoreStorage = 'pending' | 'persist' | 'read-only' | 'memory-only' | 'none'

export interface LoreVectorRow {
    textHash: string
    vec: Float32Array
}

export interface LoreVectorCacheDeps {
    store?: () => Promise<ByteStore>
    mode?: () => PageStorageMode
    now?: () => number
    tag?: () => string
    capBytes?: number
    hidden?: () => boolean
}

export interface LoreVectorCacheInfo {
    storage: LoreStorage
    loaded: boolean
    capped: boolean
    /** The wanted (recorded) model key, or null. */
    model: string | null
    capBytes: number
    memoryBytes: number
}

export interface LoreVectorCache {
    storage(): LoreStorage
    useModel(modelKey: string): void
    open(modelKey: string): Promise<{ storage: LoreStorage, loaded: boolean }>
    lookup(modelKey: string, textHash: string): Float32Array | undefined
    isLoaded(modelKey: string): boolean
    noteQueryDim(modelKey: string, dim: number): void
    add(modelKey: string, rows: readonly LoreVectorRow[]): void
    protect(modelKey: string, textHashes: readonly string[]): number
    protectedBytes(): number
    markCapped(): void
    gc(token: number): Promise<void>
    persist(): Promise<void>
    info(): LoreVectorCacheInfo
    resetForTests(): void
}

interface ListedChunk {
    key: string
    seg: string
    name: string
    at: number
    n: number
    dim: number
    bytes: number
}

interface DecodedChunk {
    hashes: string[]
    rows: Array<[string, Float32Array]>
}

function parseKey(key: string): ListedChunk | null {
    if (!key.startsWith(LORE_VECTORS_PREFIX)) return null
    const parts = key.slice(LORE_VECTORS_PREFIX.length).split('/')
    if (parts.length !== 2 || !FOLDER_NAME.test(parts[0])) return null
    const m = CHUNK_NAME.exec(parts[1])
    if (!m) return null
    const at = Number(m[1])
    const n = Number(m[2])
    const dim = Number(m[3])
    if (!Number.isSafeInteger(at) || !Number.isSafeInteger(n) || !Number.isSafeInteger(dim)) return null
    if (dim > MAX_DIM || n > unitsPerChunk(dim)) return null
    return { key, seg: parts[0], name: parts[1], at, n, dim, bytes: n * dim * 4 }
}

function grammarKeys(keys: readonly string[], onlySeg: string | null): ListedChunk[] {
    const out: ListedChunk[] = []
    for (const key of keys) {
        const parsed = parseKey(key)
        if (parsed !== null && (onlySeg === null || parsed.seg === onlySeg)) out.push(parsed)
    }
    return out
}

function encodeChunk(modelKey: string, dim: number, rows: readonly LoreVectorRow[]): Uint8Array {
    const head = new TextEncoder().encode(JSON.stringify({ f: MAGIC, v: 1, model: rawHash(modelKey), label: labelOf(modelKey), dim, rows: rows.map((r) => r.textHash) }))
    const j = Math.ceil(head.length / 4) * 4
    const out = new Uint8Array(4 + j + rows.length * dim * 4)
    new DataView(out.buffer).setUint32(0, j, true)
    out.set(head, 4)
    out.fill(0x20, 4 + head.length, 4 + j)
    const floats = new Float32Array(out.buffer, 4 + j, rows.length * dim)
    rows.forEach((r, i) => floats.set(r.vec, i * dim))
    return out
}

/** The chunk's rows, or null when the chunk is damaged. A non-finite vector drops only its own row. */
function decodeChunk(modelKey: string, chunk: ListedChunk, bytes: Uint8Array): DecodedChunk | null {
    if (bytes.length < 4 || bytes.length > MAX_RECORD_BYTES) return null
    const j = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true)
    if (j > MAX_CHUNK_JSON_BYTES || (4 + j) % 4 !== 0 || 4 + j + chunk.n * chunk.dim * 4 !== bytes.length) return null
    let head: unknown
    try {
        head = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(4, 4 + j)))
    } catch {
        return null
    }
    if (typeof head !== 'object' || head === null) return null
    const h = head as Record<string, unknown>
    if (h.f !== MAGIC || h.v !== 1 || h.model !== rawHash(modelKey) || h.dim !== chunk.dim) return null
    const hashes = h.rows
    if (!Array.isArray(hashes) || hashes.length !== chunk.n || !hashes.every((x) => typeof x === 'string')) return null
    const floats = new Float32Array(bytes.slice(4 + j).buffer)
    const rows: Array<[string, Float32Array]> = []
    for (let i = 0; i < chunk.n; i++) {
        const vec = floats.subarray(i * chunk.dim, (i + 1) * chunk.dim)
        let finite = true
        for (let k = 0; k < vec.length; k++) {
            if (!Number.isFinite(vec[k])) {
                finite = false
                break
            }
        }
        if (finite) rows.push([hashes[i] as string, vec])
    }
    return { hashes: hashes as string[], rows }
}

function folderOf(modelKey: string): string {
    return `${LORE_VECTORS_PREFIX}${segOf(modelKey)}/`
}

/** The page's byte store, loaded on first use: the store selection pulls in the app's whole module graph. */
async function defaultStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

function pageHidden(): boolean {
    return typeof document !== 'undefined' && document.visibilityState === 'hidden'
}

function randomTag(): string {
    return Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0')
}

export function createLoreVectorCache(deps: LoreVectorCacheDeps = {}): LoreVectorCache {
    const capBytes = deps.capBytes ?? LORE_VECTOR_BYTES_CAP
    const getStore = deps.store ?? defaultStore
    const getMode = deps.mode ?? (() => getPageStorageMode())
    const now = deps.now ?? (() => Date.now())
    const tag = deps.tag ?? randomTag
    const hidden = deps.hidden ?? pageHidden

    // The store resolution: pending until the promise settles, whatever the store.
    let resolution: Promise<void> | null = null
    let resolutionEpoch = 0
    let settled = false
    let store: ByteStore | null = null
    let storeFailed = false
    let writeFailed = false

    // Ownership. `desired` is what callers want; `owner` is the model the memory below belongs to.
    let desired: string | null = null
    let owner: string | null = null
    let loadedFlag = false
    let loadEpoch = 0
    let loadTask: Promise<boolean> | null = null
    let failedLoad: string | null = null
    const memory = new Map<string, Float32Array>()
    let memoryBytes = 0
    const chunkRows = new Map<string, string[]>()
    let damaged: string[] = []
    const wrongWidth = new Set<string>()

    let protectedSet = new Set<string>()
    let protectModel: string | null = null
    let protectToken = 0
    let capped = false

    const queue = new Map<string, LoreVectorRow[]>()
    let persistTask: Promise<void> | null = null
    let lastAt = 0
    let chain: Promise<unknown> = Promise.resolve()

    function ensureResolution(): Promise<void> {
        if (resolution !== null) return resolution
        const mine = resolutionEpoch
        resolution = (async () => {
            try {
                const s = await getStore()
                if (mine === resolutionEpoch) store = s
            } catch {
                if (mine === resolutionEpoch) storeFailed = true
            } finally {
                if (mine === resolutionEpoch) settled = true
            }
        })()
        return resolution
    }

    function storage(): LoreStorage {
        void ensureResolution()
        if (!settled) return 'pending'
        if (storeFailed || store === null) return 'none'
        if (writeFailed) return 'memory-only'
        const kind = getMode().kind
        if (kind === 'store2') return 'persist'
        if (kind === 'read-only') return 'read-only'
        return 'pending'
    }

    function enqueue<T>(task: () => Promise<T>): Promise<T> {
        const run = chain.then(task)
        chain = run.then(() => undefined, () => undefined)
        return run
    }

    function setMemory(hash: string, vec: Float32Array): void {
        const old = memory.get(hash)
        if (old !== undefined) memoryBytes -= old.byteLength
        memory.set(hash, vec)
        memoryBytes += vec.byteLength
        wrongWidth.delete(hash)
    }

    function clearMemory(): void {
        memory.clear()
        memoryBytes = 0
        chunkRows.clear()
        damaged = []
        wrongWidth.clear()
        loadedFlag = false
    }

    /** Drops the oldest unprotected rows until memory fits; protected rows are never dropped. */
    function trim(): void {
        if (memoryBytes <= capBytes) return
        for (const [hash, vec] of memory) {
            if (memoryBytes <= capBytes) break
            if (protectedSet.has(hash)) continue
            memory.delete(hash)
            memoryBytes -= vec.byteLength
        }
    }

    function isLoaded(modelKey: string): boolean {
        return loadedFlag && desired === modelKey && owner === modelKey
    }

    function latch(): void {
        writeFailed = true
        queue.clear()
    }

    async function loadFolder(modelKey: string, epoch: number): Promise<boolean> {
        if (desired !== modelKey || epoch !== loadEpoch) return false
        clearMemory()
        owner = modelKey
        const s = store
        if (s === null) {
            failedLoad = modelKey
            return false
        }
        const rows: Array<[string, Float32Array]> = []
        const names = new Map<string, string[]>()
        const bad: string[] = []
        try {
            const keys = await s.list(folderOf(modelKey))
            for (const chunk of grammarKeys(keys, segOf(modelKey))) {
                const { bytes } = await s.read(chunk.key)
                if (bytes === null) continue
                const decoded = decodeChunk(modelKey, chunk, bytes)
                if (decoded === null) {
                    bad.push(chunk.name)
                    continue
                }
                names.set(chunk.name, decoded.hashes)
                rows.push(...decoded.rows)
            }
        } catch {
            if (desired === modelKey && epoch === loadEpoch) failedLoad = modelKey
            return false
        }
        if (desired !== modelKey || epoch !== loadEpoch || owner !== modelKey) return false
        for (const [hash, vec] of rows) if (!memory.has(hash)) setMemory(hash, vec)
        for (const [name, hashes] of names) chunkRows.set(name, hashes)
        damaged = bad
        loadedFlag = true
        return true
    }

    function queueLoad(modelKey: string): void {
        const epoch = loadEpoch
        loadTask = enqueue(() => loadFolder(modelKey, epoch))
    }

    function useModel(modelKey: string): void {
        const st = storage()
        if (st === 'pending' || st === 'none') return
        if (modelKey === desired) {
            if (failedLoad === modelKey) {
                failedLoad = null
                queueLoad(modelKey)
            }
            return
        }
        desired = modelKey
        loadEpoch++
        failedLoad = null
        queueLoad(modelKey)
    }

    async function open(modelKey: string): Promise<{ storage: LoreStorage, loaded: boolean }> {
        await ensureResolution()
        const st = storage()
        if (st === 'none' || st === 'pending') return { storage: st, loaded: false }
        useModel(modelKey)
        let task = loadTask
        while (task !== null) {
            await task
            if (isLoaded(modelKey) || desired !== modelKey || loadTask === task) break
            task = loadTask
        }
        return { storage: storage(), loaded: isLoaded(modelKey) }
    }

    function lookup(modelKey: string, textHash: string): Float32Array | undefined {
        if (!isLoaded(modelKey)) return undefined
        return memory.get(textHash)
    }

    function noteQueryDim(modelKey: string, dim: number): void {
        if (desired !== modelKey || owner !== modelKey) return
        for (const [hash, vec] of memory) {
            if (vec.length === dim) continue
            memory.delete(hash)
            memoryBytes -= vec.byteLength
            wrongWidth.add(hash)
        }
    }

    function queued(): number {
        let n = 0
        for (const rows of queue.values()) n += rows.length
        return n
    }

    function add(modelKey: string, rows: readonly LoreVectorRow[]): void {
        if (rows.length === 0) return
        if (desired === modelKey && owner === modelKey) {
            for (const r of rows) setMemory(r.textHash, r.vec)
            trim()
        }
        if (storage() !== 'persist') return
        const list = queue.get(modelKey) ?? []
        for (const r of rows) if (r.vec.length >= 1 && r.vec.length <= MAX_DIM) list.push(r)
        queue.set(modelKey, list)
    }

    function nextAt(): number {
        lastAt = Math.max(now(), lastAt + 1)
        return lastAt
    }

    /**
     * Writes rows as chunks under the model's folder. Returns the hashes of every chunk written by name, or null when the
     * write was refused or failed; rows not yet written are queued again when the page is hidden, and a rejected write
     * sets the write-failure latch.
     */
    async function writeRows(modelKey: string, rows: readonly LoreVectorRow[], allowed: () => boolean): Promise<Map<string, string[]> | null> {
        const s = store
        if (s === null) return null
        const byDim = new Map<number, Map<string, LoreVectorRow>>()
        for (const r of rows) {
            const dim = r.vec.length
            if (dim < 1 || dim > MAX_DIM) continue
            const group = byDim.get(dim) ?? new Map<string, LoreVectorRow>()
            group.set(r.textHash, r)
            byDim.set(dim, group)
        }
        const plan: Array<{ dim: number, slice: LoreVectorRow[] }> = []
        for (const [dim, group] of byDim) {
            const all = [...group.values()]
            const per = unitsPerChunk(dim)
            for (let i = 0; i < all.length; i += per) plan.push({ dim, slice: all.slice(i, i + per) })
        }
        const written = new Map<string, string[]>()
        for (let k = 0; k < plan.length; k++) {
            if (!allowed()) return null
            if (hidden()) {
                const rest = queue.get(modelKey) ?? []
                for (const p of plan.slice(k)) rest.push(...p.slice)
                if (storage() === 'persist') queue.set(modelKey, rest)
                return null
            }
            const { dim, slice } = plan[k]
            const name = `${nextAt()}-${slice.length}x${dim}-${tag()}`
            try {
                await s.write(folderOf(modelKey) + name, encodeChunk(modelKey, dim, slice), 'unconditional')
            } catch {
                latch()
                return null
            }
            const hashes = slice.map((r) => r.textHash)
            written.set(name, hashes)
            if (desired === modelKey && owner === modelKey) chunkRows.set(name, hashes)
        }
        return written
    }

    async function flushQueue(): Promise<void> {
        if (storage() !== 'persist') {
            if (storage() !== 'pending') queue.clear()
            return
        }
        if (hidden()) return
        for (const [modelKey, rows] of [...queue]) {
            queue.delete(modelKey)
            if (storage() !== 'persist') return
            if ((await writeRows(modelKey, rows, () => storage() === 'persist')) === null) return
        }
    }

    function persist(): Promise<void> {
        if (persistTask !== null) return persistTask
        if (queued() === 0) return chain.then(() => undefined)
        persistTask = enqueue(async () => {
            persistTask = null
            await flushQueue()
        })
        return persistTask
    }

    function protect(modelKey: string, textHashes: readonly string[]): number {
        protectedSet = new Set(textHashes)
        protectModel = modelKey
        protectToken++
        capped = false
        return protectToken
    }

    function protectedBytes(): number {
        let bytes = 0
        for (const hash of protectedSet) {
            const vec = memory.get(hash)
            if (vec !== undefined) bytes += vec.byteLength
        }
        return bytes
    }

    async function gcPass(token: number): Promise<void> {
        const modelKey = protectModel
        const valid = (): boolean => modelKey !== null && token === protectToken && desired === modelKey && owner === modelKey && loadedFlag && storage() === 'persist'
        if (modelKey === null || !valid()) return
        const s = store
        if (s === null) return
        const prot = new Set(protectedSet)
        const rowsOf = new Map(chunkRows)
        const wrong = new Set(wrongWidth)
        const badAtStart = new Set(damaged)
        const seg = segOf(modelKey)
        const holdsProtected = (name: string): boolean => (rowsOf.get(name) ?? []).some((h) => prot.has(h) && !wrong.has(h))
        let listed: string[]
        try {
            listed = await s.list(LORE_VECTORS_PREFIX)
        } catch {
            return
        }
        if (!valid()) return
        const chunks = grammarKeys(listed, null)
        const gone = new Set<string>()
        let total = 0
        for (const c of chunks) total += c.bytes

        const remove = async (c: ListedChunk): Promise<boolean> => {
            if (!valid()) return false
            try {
                await s.delete(c.key, 'unconditional')
            } catch {
                latch()
                return false
            }
            gone.add(c.key)
            total -= c.bytes
            if (c.seg === seg && desired === modelKey) {
                chunkRows.delete(c.name)
                damaged = damaged.filter((n) => n !== c.name)
            }
            return true
        }

        for (const c of chunks) {
            if (c.seg === seg && badAtStart.has(c.name) && !(await remove(c))) return
        }

        if (total > capBytes) {
            const order = chunks.filter((c) => !gone.has(c.key)).sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
            for (const c of order) {
                if (total <= capBytes) break
                if (c.seg === seg && holdsProtected(c.name)) continue
                if (!(await remove(c))) return
            }
        }

        /** Writes `rows` as new chunks, then removes the listed chunks whose protected rows were all rewritten. */
        const rewrite = async (candidates: ListedChunk[], rows: LoreVectorRow[]): Promise<boolean> => {
            let rewritten = new Set<string>()
            if (rows.length > 0) {
                const written = await writeRows(modelKey, rows, valid)
                if (written === null) return false
                rewritten = new Set([...written.values()].flat())
            }
            for (const c of candidates) {
                const known = rowsOf.get(c.name)
                if (known === undefined) continue
                if (!known.every((h) => !(prot.has(h) && !wrong.has(h)) || rewritten.has(h))) continue
                if (!(await remove(c))) return false
            }
            return true
        }
        const mine = (): ListedChunk[] => chunks.filter((c) => c.seg === seg && !gone.has(c.key))

        const protRows: LoreVectorRow[] = []
        let protBytes = 0
        for (const h of prot) {
            const vec = memory.get(h)
            if (vec === undefined) continue
            protRows.push({ textHash: h, vec })
            protBytes += vec.byteLength
        }
        const folderBytes = mine().reduce((n, c) => n + c.bytes, 0)
        if (total > capBytes && protBytes <= capBytes && protBytes < folderBytes) {
            if (!(await rewrite(mine(), protRows))) return
        }
        const left = mine()
        if (left.length > LORE_CHUNKS_MAX) {
            const under = left.filter((c) => c.n < unitsPerChunk(c.dim) && rowsOf.has(c.name))
            const rows: LoreVectorRow[] = []
            const seen = new Set<string>()
            for (const c of under) {
                for (const h of rowsOf.get(c.name) ?? []) {
                    const vec = memory.get(h)
                    if (vec === undefined || seen.has(h)) continue
                    seen.add(h)
                    rows.push({ textHash: h, vec })
                }
            }
            if (!(await rewrite(under, rows))) return
        }
        if (valid() && protectedBytes() > capBytes) capped = true
    }

    function gc(token: number): Promise<void> {
        return enqueue(() => gcPass(token))
    }

    function resetForTests(): void {
        resolutionEpoch++
        resolution = null
        settled = false
        store = null
        storeFailed = false
        writeFailed = false
        loadEpoch++
        desired = null
        owner = null
        loadTask = null
        failedLoad = null
        clearMemory()
        protectedSet = new Set()
        protectModel = null
        protectToken++
        capped = false
        queue.clear()
        persistTask = null
        lastAt = 0
        chain = Promise.resolve()
    }

    return {
        storage,
        useModel,
        open,
        lookup,
        isLoaded,
        noteQueryDim,
        add,
        protect,
        protectedBytes,
        markCapped: () => { capped = true },
        gc,
        persist,
        info: () => ({ storage: storage(), loaded: desired !== null && isLoaded(desired), capped, model: desired, capBytes, memoryBytes }),
        resetForTests,
    }
}
