import type { ByteStore, StoreCondition } from 'src/ts/storage/store/contract'
import { StoreVersionConflictError } from 'src/ts/storage/store/errors'
import type { ToolGrantsClear } from 'src/ts/process/mcp/toolGrants'
import { isRunnerPage } from 'src/ts/process/utility/schedules/runnerPage'
import type { PluginPermission } from './pluginPermissionCache'

/**
 * The plugins the user allowed on the server runner: each entry names one exact script (by its hash), the permissions it may
 * use there and whether it may edit guarded requests. The file is never part of the database, a `.bin` or a `.rtb`, and a
 * restore or import empties it. Only a press on a page that is not the runner writes it; nothing that is not saved is
 * allowed. The runner reads it once per page life and answers from that copy only. A leaf module: the byte store is loaded on
 * demand.
 */

/** The byte-store key of the file. */
export const RUNNER_PLUGINS_KEY = 'consent/runner-plugins.json'

const WRITE_ATTEMPTS = 3
const HASH = /^[0-9a-f]{64}$/
const PERMISSIONS: Record<PluginPermission, true> = {
    fetchLogs: true, db: true, dbWrite: true, mainDom: true, replacer: true, provider: true, sendChat: true, embedding: true, inlay: true,
}

export type RunnerPluginEntry = { name: string, at: number, permissions: PluginPermission[], edits: boolean }

type Plugins = ReadonlyMap<string, RunnerPluginEntry>

/** `damaged` and `newer` allow nothing and are never overwritten by a press. */
type Decoded = { kind: 'absent' | 'ok', plugins: Map<string, RunnerPluginEntry> } | { kind: 'damaged' | 'newer' }

export type RunnerPluginsRead = { kind: 'absent' | 'ok', plugins: Plugins } | { kind: 'damaged' | 'newer' | 'failed' | 'refused' }

export type RunnerPluginWrite = 'saved' | 'unreadable' | 'failed' | 'refused'

/** Bumped whenever this page changes the file or seals it, so a control reads it again. */
let changes = $state(0)
/** Set while a restore or an import holds the clear: every press is refused. */
let sealed = false
let chain: Promise<void> = Promise.resolve()

/** The runner's copy for this page life; `failed` is a load that could not read, null is no load yet. */
let loaded: { bytes: Uint8Array | null, plugins: Plugins } | 'failed' | null = null

async function getStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

function isObject(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function own(record: Record<string, unknown>, key: string): unknown {
    return Object.hasOwn(record, key) ? record[key] : undefined
}

function isPermission(value: unknown): value is PluginPermission {
    return typeof value === 'string' && Object.hasOwn(PERMISSIONS, value)
}

function entryOf(value: unknown): RunnerPluginEntry | null {
    if (!isObject(value)) {
        return null
    }
    const name = own(value, 'name')
    const at = own(value, 'at')
    const permissions = own(value, 'permissions')
    if (typeof name !== 'string' || typeof at !== 'number' || !Number.isFinite(at) || !Array.isArray(permissions)) {
        return null
    }
    return { name, at, permissions: [...new Set(permissions.filter(isPermission))], edits: own(value, 'edits') === true }
}

/** Malformed entries, keys that are no script hash and unknown permissions are left out. */
function decode(bytes: Uint8Array | null): Decoded {
    if (bytes === null) {
        return { kind: 'absent', plugins: new Map() }
    }
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return { kind: 'damaged' }
    }
    if (!isObject(data)) {
        return { kind: 'damaged' }
    }
    const v = own(data, 'v')
    if (v !== 1) {
        return { kind: typeof v === 'number' && v > 1 ? 'newer' : 'damaged' }
    }
    const stored = own(data, 'plugins')
    if (!isObject(stored)) {
        return { kind: 'damaged' }
    }
    const plugins = new Map<string, RunnerPluginEntry>()
    for (const [hash, value] of Object.entries(stored)) {
        const entry = HASH.test(hash) ? entryOf(value) : null
        if (entry !== null) {
            plugins.set(hash, entry)
        }
    }
    return { kind: 'ok', plugins }
}

function encode(plugins: Plugins): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: 1, plugins: Object.fromEntries(plugins) }))
}

/** Tracks the changes of this page in a component; read it before calling `readRunnerPlugins`. */
export function runnerPluginChanges(): number {
    return changes
}

/** The allowed plugins, read fresh from the store, for the screens. Never throws. */
export async function readRunnerPlugins(): Promise<RunnerPluginsRead> {
    if (sealed) {
        return { kind: 'refused' }
    }
    try {
        const decoded = decode((await (await getStore()).read(RUNNER_PLUGINS_KEY)).bytes)
        return sealed ? { kind: 'refused' } : decoded
    } catch (error) {
        console.error('Server plugins: The list could not be read:', error)
        return { kind: 'failed' }
    }
}

/** Applies `change` to the stored entries with a conditional write. `change` answers false when there is nothing to write. */
function write(change: (plugins: Map<string, RunnerPluginEntry>) => boolean): Promise<RunnerPluginWrite> {
    if (sealed || isRunnerPage()) {
        return Promise.resolve('refused')
    }
    const step = chain.then(async (): Promise<RunnerPluginWrite> => {
        try {
            const store = await getStore()
            for (let attempt = 1; ; attempt++) {
                const read = await store.read(RUNNER_PLUGINS_KEY)
                const decoded = decode(read.bytes)
                if (sealed) {
                    return 'refused'
                }
                if (decoded.kind === 'damaged' || decoded.kind === 'newer') {
                    return 'unreadable'
                }
                if (!change(decoded.plugins)) {
                    return 'saved'
                }
                const condition: StoreCondition = store.capabilities.conditionalWrites && read.version !== null ? { ifVersion: read.version } : 'unconditional'
                try {
                    await store.write(RUNNER_PLUGINS_KEY, encode(decoded.plugins), condition)
                } catch (error) {
                    if (error instanceof StoreVersionConflictError && condition !== 'unconditional' && attempt < WRITE_ATTEMPTS) {
                        continue
                    }
                    throw error
                }
                changes++
                return 'saved'
            }
        } catch (error) {
            console.error('Server plugins: The change could not be saved:', error)
            return 'failed'
        }
    })
    chain = step.then(() => undefined)
    return step
}

/** Allows the script with this hash on the server, replacing its earlier entry. */
export function allowRunnerPlugin(hash: string, grant: { name: string, permissions: readonly PluginPermission[], edits: boolean }): Promise<RunnerPluginWrite> {
    if (!HASH.test(hash)) {
        return Promise.resolve('failed')
    }
    return write((plugins) => {
        plugins.set(hash, { name: grant.name, at: Date.now(), permissions: grant.permissions.filter(isPermission), edits: grant.edits })
        return true
    })
}

export function removeRunnerPlugin(hash: string): Promise<RunnerPluginWrite> {
    return write((plugins) => plugins.delete(hash))
}

/** The runner's one read, before the plugins load. A failed read allows nothing. Never throws. */
export async function loadRunnerPlugins(): Promise<void> {
    try {
        const bytes = (await (await getStore()).read(RUNNER_PLUGINS_KEY)).bytes
        const decoded = decode(bytes)
        loaded = { bytes, plugins: decoded.kind === 'ok' ? decoded.plugins : new Map() }
    } catch (error) {
        console.error('Server plugins: The list could not be read:', error)
        loaded = 'failed'
    }
}

function loadedEntry(hash: string): RunnerPluginEntry | undefined {
    return loaded === null || loaded === 'failed' ? undefined : loaded.plugins.get(hash)
}

/** Whether the loaded file grants `permission` to the script with this hash. */
export function runnerPluginHas(hash: string, permission: PluginPermission): boolean {
    return loadedEntry(hash)?.permissions.includes(permission) ?? false
}

/** Whether the loaded file lets the script with this hash edit guarded requests. */
export function runnerPluginEdits(hash: string): boolean {
    return loadedEntry(hash)?.edits ?? false
}

/** Whether the file now differs from what was loaded; null when it cannot be read. A failed load differs from any read. */
export async function runnerPluginsChanged(): Promise<boolean | null> {
    const at = loaded
    if (at === null) {
        return false
    }
    try {
        const now = (await (await getStore()).read(RUNNER_PLUGINS_KEY)).bytes
        if (at === 'failed') {
            return true
        }
        if (now === null || at.bytes === null) {
            return now !== at.bytes
        }
        return now.length !== at.bytes.length || now.some((byte, index) => byte !== at.bytes[index])
    } catch (error) {
        console.error('Server plugins: The list could not be read:', error)
        return null
    }
}

/**
 * Empties the file for a restore or an import, whatever it holds, after any write in flight; an absent file is not created.
 * The seal holds until `release()`; a failure lifts it itself and answers `ok:false`. A page with no store holds no file.
 */
export function clearRunnerPluginsForRestore(): Promise<ToolGrantsClear> {
    sealed = true
    changes++
    const release = () => {
        sealed = false
        changes++
    }
    const step = chain.then(async (): Promise<ToolGrantsClear> => {
        try {
            const module = await import('src/ts/storage/store/appStore')
            let store: ByteStore
            try {
                store = await module.getAppStore()
            } catch (error) {
                if (error instanceof module.AppStoreUnavailableError) {
                    return { ok: true, release }
                }
                throw error
            }
            if ((await store.read(RUNNER_PLUGINS_KEY)).bytes !== null) {
                await store.write(RUNNER_PLUGINS_KEY, encode(new Map()), 'unconditional')
            }
            return { ok: true, release }
        } catch (error) {
            console.error('Server plugins: The list could not be cleared:', error)
            release()
            return { ok: false, detail: error instanceof Error ? error.message : String(error) }
        }
    })
    chain = step.then(() => undefined)
    return step
}

/** Forgets the loaded copy, the chain and the seal between tests. */
export function resetRunnerPluginsForTests(): void {
    loaded = null
    sealed = false
    chain = Promise.resolve()
}
