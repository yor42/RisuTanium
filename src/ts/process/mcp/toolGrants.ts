import type { ByteStore, StoreCondition, StoreVersion } from 'src/ts/storage/store/contract'
import { StoreVersionConflictError } from 'src/ts/storage/store/errors'
import { clearAutoApproveForRestore, releaseAutoApprove, sealAutoApprove } from './autoApprove.svelte'
import { parseNodeWorkspaceScope } from '../utility/nodeWorkspace/nodeWorkspaceAddress'
import { baseCapability, capabilityFlags, classifiedInternalUrls, isCapabilityClass } from './toolCapability'
import { bumpAllowanceEpoch, endAllowancesFor } from './toolAllowance.svelte'
import { clearServerConversationGrants } from './serverConversationGrants'
import { parseWorkspaceServerUrl } from './workspaceServerUrl'
import { FOLDER_DELETE_KEY, FOLDER_TIER_KEY, FOLDER_TIER_URL, folderTierAllowanceKey, isFolderDeleteEpoch } from './folder/folderTier'
import { folderDeleteAllowanceKey, noteFolderDeleteSwitchOff, writeFolderDeleteSwitchOff } from './folder/folderDeleteSwitch'

/**
 * "Always for this workspace" grants (MC-3371, MC-3409, MC-7195): one mutating tool of one client in one workspace, keyed
 * `(workspaceId, url, tool)`. They live only in this byte-store key, on this device: never in the database, a `.bin` or a
 * `.rtb`. A restore clears them (`clearToolGrantsForRestore`, MC-3415), so a restored workspace asks again.
 *
 * File v2: `{v:2, grants:{workspaceId:{url:{tool:{at, cap, exp}}}}}`. `cap` is the tool's base class when the grant was
 * written and `exp` an expiry in ms or null. The reader also accepts v1 (`{workspaceId:{tool:{at}}}`), whose entries
 * belong to `internal:workspace` and are stamped with the current base class; every write is v2.
 *
 * Two more rows live here: the file-changes tier of a workspace folder (#2411), at `grants[workspaceId]['internal:folder']['folder-write']`
 * as `{at, cap:'folder-write', exp:null, root}`, `root` being the 64-hex key of the folder it was given for, and the delete tier
 * beside it in the slot `folder-delete` with `cap:'folder-delete'` and one more key, `epoch` (32 hex digits, the epoch of the turn-on of
 * the delete switch it was given under). No folder tool is named like a slot, and the row has a key an
 * older build does not know, so an older build reads it as a stale row, lists it and never honours it. This build honours a row
 * only while the workspace's folder still has that root key, and a delete row only while the delete switch is on under the very
 * epoch the row carries. The file-changes row of an assistant's server folder (`assistant:<uuid>`) carries `epoch` too: the epoch
 * the server minted when that folder's switch was turned on, honoured only while the server still reports that very epoch.
 */
export const WORKSPACE_TOOL_GRANTS_KEY = 'consent/workspace-tool-grants.json'

const FORMAT_VERSION = 2
const LEGACY_FORMAT_VERSION = 1
/** The only client a v1 file could hold grants for. */
const LEGACY_URL = 'internal:workspace'
/** The keys of an entry this build understands; an entry with any other key is read as stale and kept as it is. */
const ENTRY_KEYS: readonly string[] = ['at', 'cap', 'exp']
/** The keys of the folder tier's row: the ordinary ones and the root key of the folder it was given for. */
const FOLDER_TIER_ENTRY_KEYS: readonly string[] = ['at', 'cap', 'exp', 'root']
/** The keys of the delete tier's row: the folder tier's and the epoch of the turn-on of the delete switch it was given under. */
const FOLDER_DELETE_ENTRY_KEYS: readonly string[] = ['at', 'cap', 'exp', 'root', 'epoch']
/** How many times one grants write is tried when a guarded write meets another writer's version. */
const GRANT_WRITE_ATTEMPTS = 5
/** The slots of the folder tier's rows under `internal:folder`: file changes and deletes. */
const FOLDER_TIER_SLOTS: readonly string[] = [FOLDER_TIER_KEY, FOLDER_DELETE_KEY]

/** A slot of the folder tier: the class its row carries and the class of the allowance beside it. */
export type FolderTierSlot = typeof FOLDER_TIER_KEY | typeof FOLDER_DELETE_KEY

/** The page's byte store, loaded on demand: a model-level importer of this file (the workspace model) must not pull in the storage layer. */
async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

/**
 * A stored entry is kept as parsed (`unknown`): an entry this build cannot interpret is stale and is written back with its
 * parsed value, so a rewrite for another grant does not interpret, stamp or drop it.
 */
type Grants = Record<string, Record<string, Record<string, unknown>>>

/**
 * `loaded`: the stored value was absent or readable; grants are persisted.
 * `unwritable`: it could not be read (it threw, did not parse, or is another format). The stored bytes are kept as
 * they are and are not written again (except by a restore clear); grants hold in memory only, with one notice.
 */
type GrantState = {
    mode: 'loaded' | 'unwritable'
    grants: Grants
    noticeShown: boolean
}

let statePromise: Promise<GrantState> | null = null
/** Every write is a step of this one chain, so a revoke and an add never interleave their read and write. */
let chain: Promise<void> = Promise.resolve()
/** While a restore holds the clear, nothing matches, no grant is offered and no delta is accepted. */
let sealed = false

/** A map without a prototype, so a workspace id such as `__proto__` is an ordinary key. */
function emptyMap<T>(): Record<string, T> {
    return Object.create(null) as Record<string, T>
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The grants of a v1 or v2 file, or `null` when the bytes are not such a file of the expected shape. */
function decodeGrants(bytes: Uint8Array): Grants | null {
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return null
    }
    if (!isRecord(data) || (data.v !== FORMAT_VERSION && data.v !== LEGACY_FORMAT_VERSION) || !isRecord(data.grants)) {
        return null
    }
    const grants = emptyMap<Grants[string]>()
    for (const [workspaceId, level] of Object.entries(data.grants)) {
        if (!isRecord(level)) {
            return null
        }
        const urls = emptyMap<Record<string, unknown>>()
        if (data.v === LEGACY_FORMAT_VERSION) {
            const tools = emptyMap<unknown>()
            for (const [tool, meta] of Object.entries(level)) {
                if (!isRecord(meta)) {
                    return null
                }
                tools[tool] = { at: typeof meta.at === 'number' ? meta.at : 0, cap: baseCapability(LEGACY_URL, tool), exp: null }
            }
            urls[LEGACY_URL] = tools
        } else {
            for (const [url, toolMap] of Object.entries(level)) {
                if (!isRecord(toolMap)) {
                    return null
                }
                const tools = emptyMap<unknown>()
                for (const [tool, entry] of Object.entries(toolMap)) {
                    tools[tool] = entry
                }
                urls[url] = tools
            }
        }
        grants[workspaceId] = urls
    }
    return grants
}

function encodeGrants(grants: Grants): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, grants }))
}

function cloneGrants(grants: Grants): Grants {
    const copy = emptyMap<Grants[string]>()
    for (const [workspaceId, urls] of Object.entries(grants)) {
        const urlCopy = emptyMap<Record<string, unknown>>()
        for (const [url, tools] of Object.entries(urls)) {
            urlCopy[url] = Object.assign(emptyMap<unknown>(), tools)
        }
        copy[workspaceId] = urlCopy
    }
    return copy
}

function loadState(): Promise<GrantState> {
    statePromise ??= (async (): Promise<GrantState> => {
        try {
            const store = await getAppStore()
            const { bytes } = await store.read(WORKSPACE_TOOL_GRANTS_KEY)
            if (bytes === null) {
                return { mode: 'loaded', grants: emptyMap(), noticeShown: false }
            }
            const grants = decodeGrants(bytes)
            if (grants === null) {
                return { mode: 'unwritable', grants: emptyMap(), noticeShown: false }
            }
            return { mode: 'loaded', grants, noticeShown: false }
        } catch (error) {
            console.error('MCP: Failed to read the workspace tool grants:', error)
            return { mode: 'unwritable', grants: emptyMap(), noticeShown: false }
        }
    })()
    return statePromise
}

/**
 * Whether a client URL may hold an "always" grant: a built-in client with a class table, or a well-formed workspace server
 * URL (its definition hash makes an edited server a different key). Module http, module stdio and plugin URLs never do.
 */
export function mayHoldAlwaysGrant(url: string): boolean {
    return classifiedInternalUrls().includes(url) || parseWorkspaceServerUrl(url) !== null
}

/** Whether `value` is the key of a folder: the 64 lower-case hex digits of a sha256. */
function isRootKey(value: unknown): value is string {
    return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value)
}

function validKey(workspaceId: string, url: string, tool: string): boolean {
    return typeof workspaceId === 'string' && workspaceId !== ''
        && typeof url === 'string' && url !== ''
        && typeof tool === 'string' && tool !== ''
}

/**
 * The grants as the byte store holds them now, so a revoke made by another page is honoured here. Unreadable or
 * absent-and-failing reads fall back to nothing granted, never to a stale cache.
 */
async function freshGrants(state: GrantState): Promise<Grants | null> {
    if (state.mode !== 'loaded') {
        return state.grants
    }
    return (await freshRead()).grants
}

/** One read of the stored grants with the version it was read at (null on a store without versions); `grants` is null when unreadable. */
async function freshRead(): Promise<{ grants: Grants | null, version: StoreVersion | null }> {
    try {
        const store = await getAppStore()
        const { bytes, version } = await store.read(WORKSPACE_TOOL_GRANTS_KEY)
        if (bytes === null) {
            return { grants: emptyMap(), version }
        }
        return { grants: decodeGrants(bytes), version }
    } catch (error) {
        console.error('MCP: Failed to read the workspace tool grants:', error)
        return { grants: null, version: null }
    }
}

export type ToolGrantStatus = 'active' | 'stale'

/**
 * One stored grant as a settings list shows it. `cap` is the stored class text, null when the entry has none or it is not
 * a string; `exp` is the expiry in ms, null for none or for a malformed value. A `stale` row is kept but never honoured.
 */
export type ToolGrantRow = {
    workspaceId: string
    url: string
    tool: string
    at: number
    cap: string | null
    exp: number | null
    /**
     * `active` means well-formed and not expired, not honoured now: a row with an `epoch` (a delete row, or the file-changes
     * row of an assistant's server folder) is honoured only under the epoch a live read reports, which a list must compare itself.
     */
    status: ToolGrantStatus
    /** The root key of the folder a folder tier row was given for; set only on that row, when it holds a well-formed one. */
    root?: string
    /** The epoch a delete row (the delete switch's) or an assistant folder's file-changes row (the folder switch's) was given under; set only on such a row, when it holds a well-formed one. */
    epoch?: string
}

/**
 * Whether a folder tier row carries an epoch: every delete row, and the file-changes row of an assistant's server folder
 * (`assistant:<uuid>`). The desktop file-changes row has none, and a stray one makes it stale.
 */
function isEpochRow(workspaceId: string | undefined, slot: string): boolean {
    return slot === FOLDER_DELETE_KEY || (slot === FOLDER_TIER_KEY && parseNodeWorkspaceScope(workspaceId) !== null)
}

type EntryView = { at: number, cap: string | null, exp: number | null, status: ToolGrantStatus, root?: string, epoch?: string }

/**
 * Reads one stored entry, argument-free. It is `active` only when it has no key this build does not know, its `cap` is a
 * known class equal to the tool's base class now, that class allows "always", and `exp` is null or still ahead. Under
 * `internal:folder` only a tier slot can be active, only with the class of its own slot and a well-formed root key; a per-tool
 * row there is stale.
 */
function viewEntry(url: string, tool: string, entry: unknown, now: number, workspaceId?: string): EntryView {
    if (!isRecord(entry)) {
        return { at: 0, cap: null, exp: null, status: 'stale' }
    }
    const at = typeof entry.at === 'number' ? entry.at : 0
    const cap = typeof entry.cap === 'string' ? entry.cap : null
    const expIsNull = entry.exp === null
    const exp = typeof entry.exp === 'number' && Number.isFinite(entry.exp) ? entry.exp : null
    const expValid = expIsNull || exp !== null
    if (url === FOLDER_TIER_URL) {
        const tier = FOLDER_TIER_SLOTS.includes(tool)
        const root = tier && isRootKey(entry.root) ? entry.root : undefined
        const deleteSlot = tool === FOLDER_DELETE_KEY
        const epochRow = isEpochRow(workspaceId, tool)
        const epoch = epochRow && isFolderDeleteEpoch(entry.epoch) ? entry.epoch : undefined
        const tierActive = tier
            && Object.keys(entry).every(key => (epochRow ? FOLDER_DELETE_ENTRY_KEYS : FOLDER_TIER_ENTRY_KEYS).includes(key))
            && cap === tool
            && root !== undefined
            && (!epochRow || epoch !== undefined)
            && expValid
            && (exp === null || exp > now)
        return { at, cap, exp, status: tierActive ? 'active' : 'stale', ...(root === undefined ? {} : { root }), ...(epoch === undefined ? {} : { epoch }) }
    }
    const known = Object.keys(entry).every(key => ENTRY_KEYS.includes(key))
    const active = known
        && cap !== null && isCapabilityClass(cap)
        && cap === baseCapability(url, tool)
        && capabilityFlags(cap).always
        && mayHoldAlwaysGrant(url)
        && expValid
        && (exp === null || exp > now)
    return { at, cap, exp, status: active ? 'active' : 'stale' }
}

/**
 * Whether the tool is granted for the workspace and the client: the stored entry is `active` and the call's own class
 * `cap` is the class the grant was given for, so a call that escalated (an instruction file, an overwriting move) is not
 * covered and the row is left as it is. Never throws; false while sealed or when the grants cannot be read.
 */
export async function hasToolGrant(workspaceId: string, url: string, tool: string, cap: string): Promise<boolean> {
    return (await lookupToolGrant(workspaceId, url, tool, cap)) === 'active'
}

/**
 * One fresh read of the stored row of a tool: `active` when `hasToolGrant` would honour it, `stale` when a row is stored
 * but is not honoured now (expired, another class than `cap`, an unknown class or key), `none` when there is no row, the
 * grants cannot be read, or a restore holds the seal (so a restore never reports a stale row). Never throws.
 */
export async function lookupToolGrant(workspaceId: string, url: string, tool: string, cap: string): Promise<'active' | 'stale' | 'none'> {
    try {
        if (sealed || !validKey(workspaceId, url, tool)) {
            return 'none'
        }
        const state = await loadState()
        const grants = await freshGrants(state)
        // Sealed again means a restore began while this read was in flight.
        if (sealed || grants === null) {
            return 'none'
        }
        const tools = Object.hasOwn(grants, workspaceId) && Object.hasOwn(grants[workspaceId], url) ? grants[workspaceId][url] : undefined
        if (tools === undefined || !Object.hasOwn(tools, tool)) {
            return 'none'
        }
        const view = viewEntry(url, tool, tools[tool], Date.now(), workspaceId)
        return view.status === 'active' && view.cap === cap ? 'active' : 'stale'
    } catch (error) {
        console.error(error)
        return 'none'
    }
}

/**
 * One fresh read of a folder tier row of a workspace (the file-changes slot unless `slot` names the delete slot), held to the
 * folder the caller's run holds: `active` when the row is honoured and was given for exactly `rootKey` (and, for the delete slot,
 * under exactly `epoch`, the current epoch of the delete switch), `stale` when a row is stored but is not honoured now (another
 * folder or epoch, a malformed or unknown shape, expired), `none` when there is no row, the grants cannot be read, or a restore
 * holds the seal. Never throws.
 */
export async function lookupFolderTierGrant(workspaceId: string, rootKey: string, slot: FolderTierSlot = FOLDER_TIER_KEY, epoch?: string): Promise<'active' | 'stale' | 'none'> {
    try {
        if (sealed || !validKey(workspaceId, FOLDER_TIER_URL, slot)) {
            return 'none'
        }
        const state = await loadState()
        const grants = await freshGrants(state)
        if (sealed || grants === null) {
            return 'none'
        }
        const tools = Object.hasOwn(grants, workspaceId) && Object.hasOwn(grants[workspaceId], FOLDER_TIER_URL) ? grants[workspaceId][FOLDER_TIER_URL] : undefined
        if (tools === undefined || !Object.hasOwn(tools, slot)) {
            return 'none'
        }
        const view = viewEntry(FOLDER_TIER_URL, slot, tools[slot], Date.now(), workspaceId)
        const epochHolds = !isEpochRow(workspaceId, slot) || (isFolderDeleteEpoch(epoch) && view.epoch === epoch)
        return view.status === 'active' && view.root === rootKey && epochHolds ? 'active' : 'stale'
    } catch (error) {
        console.error(error)
        return 'none'
    }
}

/**
 * A grant end made in settings or by a workspace delete, for the approval log. The log module is loaded on demand and
 * nothing here waits for it or fails because of it, so the grants keep their static graph.
 */
function logRevoked(fields: { workspaceId: string | null, url: string | null, tool: string | null }): void {
    void import('./toolAudit').then(({ appendAudit }) => appendAudit({
        dec: 'revoked',
        src: 'settings',
        ws: fields.workspaceId,
        url: fields.url,
        tool: fields.tool,
        cap: fields.url === FOLDER_TIER_URL && (fields.tool === FOLDER_TIER_KEY || fields.tool === FOLDER_DELETE_KEY)
            ? fields.tool
            : fields.url !== null && fields.tool !== null ? baseCapability(fields.url, fields.tool) : null,
    })).catch(() => { })
}

async function revoked(done: Promise<boolean>, fields: { workspaceId: string | null, url: string | null, tool: string | null }): Promise<boolean> {
    const ok = await done
    if (ok) {
        logRevoked(fields)
    }
    return ok
}

/** Whether a prompt may offer "always" now: not while a restore holds the clear. */
export function toolGrantsOffered(): boolean {
    return !sealed
}

type Delta = (grants: Grants) => void

/**
 * Applies one delta to the grants as stored now and writes the result, on the shared chain. Resolves true when the
 * delta is in effect (persisted, or held in memory in `unwritable` mode) and false when it was refused or lost.
 */
function applyDelta(delta: Delta): Promise<boolean> {
    if (sealed) {
        return Promise.resolve(false)
    }
    const step = chain.then(async (): Promise<boolean> => {
        try {
            if (sealed) {
                return false
            }
            const state = await loadState()
            if (state.mode === 'loaded') {
                // A store that enforces versions guards each write with the version just read, so another page's revoke between
                // this read and write is never overwritten; a conflict re-reads and re-applies the delta, a bounded number of times.
                for (let attempt = 1; attempt <= GRANT_WRITE_ATTEMPTS; attempt++) {
                    if (sealed) {
                        return false
                    }
                    const { grants: base, version } = await freshRead()
                    if (base === null) {
                        // The stored bytes changed under this page into something unreadable: keep them, hold in memory.
                        state.mode = 'unwritable'
                        // Grants loaded earlier no longer reflect the stored bytes: fail closed rather than keep matching them.
                        state.grants = emptyMap()
                        break
                    }
                    const next = cloneGrants(base)
                    delta(next)
                    const store = await getAppStore()
                    const condition: StoreCondition = store.capabilities.conditionalWrites && version !== null ? { ifVersion: version } : 'unconditional'
                    try {
                        await store.write(WORKSPACE_TOOL_GRANTS_KEY, encodeGrants(next), condition)
                    } catch (error) {
                        if (error instanceof StoreVersionConflictError && condition !== 'unconditional' && attempt < GRANT_WRITE_ATTEMPTS) {
                            continue
                        }
                        throw error
                    }
                    state.grants = next
                    return true
                }
            }
            delta(state.grants)
            if (!state.noticeShown) {
                state.noticeShown = true
                // Loaded on demand: a model-level importer of this file must not pull in the platform probe (it reads
                // `window` at load), the alert machinery or the language tables.
                const { isTauri } = await import('src/ts/platform')
                const location = isTauri ? `${WORKSPACE_TOOL_GRANTS_KEY} (app data folder)` : WORKSPACE_TOOL_GRANTS_KEY
                const { queueNotice } = await import('src/ts/alertPrompts')
                const { language } = await import('src/lang')
                queueNotice(language.alerts.workspaceToolGrantsUnreadable(location))
            }
            return true
        } catch (error) {
            console.error('MCP: Failed to save the workspace tool grants:', error)
            return false
        }
    })
    chain = step.then(() => undefined)
    return step
}

/**
 * Records "always" for one tool of one built-in client or workspace server in one workspace, stamped with the tool's base
 * class and no expiry; a stale row of the same key is replaced. False, writing nothing, when the key is invalid, `url` may
 * not hold a grant (`mayHoldAlwaysGrant`), or the base class does not allow "always". Otherwise false when it was not recorded.
 */
export function addToolGrant(workspaceId: string, url: string, tool: string): Promise<boolean> {
    // A folder row is the tier's alone, written by `addFolderTierGrant` with the folder it is given for.
    if (!validKey(workspaceId, url, tool) || !mayHoldAlwaysGrant(url) || url === FOLDER_TIER_URL) {
        return Promise.resolve(false)
    }
    const cap = baseCapability(url, tool)
    if (!capabilityFlags(cap).always) {
        return Promise.resolve(false)
    }
    return applyDelta((grants) => {
        const urls = (grants[workspaceId] ??= emptyMap<Record<string, unknown>>())
        const tools = (urls[url] ??= emptyMap<unknown>())
        tools[tool] = { at: Date.now(), cap, exp: null }
    })
}

/**
 * Records "always" for the file-changes tier of one workspace's folder, stamped with the folder's root key and no expiry; a
 * row of the same slot is replaced. False, writing nothing, when the key is invalid, `rootKey` is not 64 hex digits, or a
 * restore holds the seal. Otherwise false when it was not recorded.
 */
export function addFolderTierGrant(workspaceId: string, rootKey: string, slot: FolderTierSlot = FOLDER_TIER_KEY, epoch?: string): Promise<boolean> {
    if (!validKey(workspaceId, FOLDER_TIER_URL, slot) || !isRootKey(rootKey)) {
        return Promise.resolve(false)
    }
    // An epoch row is stamped with the epoch it is given under (the delete switch's, or the assistant folder's), and is not written without one.
    const epochRow = isEpochRow(workspaceId, slot)
    if (epochRow && !isFolderDeleteEpoch(epoch)) {
        return Promise.resolve(false)
    }
    return applyDelta((grants) => {
        const urls = (grants[workspaceId] ??= emptyMap<Record<string, unknown>>())
        const tools = (urls[FOLDER_TIER_URL] ??= emptyMap<unknown>())
        tools[slot] = epochRow
            ? { at: Date.now(), cap: slot, exp: null, root: rootKey, epoch }
            : { at: Date.now(), cap: slot, exp: null, root: rootKey }
    })
}

/**
 * Takes back both folder tier rows (file changes and deletes) of one workspace, whether they were given for this folder or
 * another, and ends the permissions held for a reply beside them at once, whatever the write's outcome.
 */
export async function removeFolderTierGrant(workspaceId: string): Promise<boolean> {
    if (!validKey(workspaceId, FOLDER_TIER_URL, FOLDER_TIER_KEY)) {
        return false
    }
    endAllowancesFor(folderTierAllowanceKey(workspaceId))
    endAllowancesFor(folderDeleteAllowanceKey(workspaceId))
    // A workspace with no row writes nothing; a store that cannot be read is written through the chain as any removal is.
    const held = await freshGrants(await loadState())
    if (held !== null && !FOLDER_TIER_SLOTS.some((slot) => Object.hasOwn(held, workspaceId) && Object.hasOwn(held[workspaceId], FOLDER_TIER_URL) && Object.hasOwn(held[workspaceId][FOLDER_TIER_URL], slot))) {
        return !sealed
    }
    const removeFileChanges = deleteSlot(workspaceId, FOLDER_TIER_URL, FOLDER_TIER_KEY)
    const removeDeletes = deleteSlot(workspaceId, FOLDER_TIER_URL, FOLDER_DELETE_KEY)
    return await applyDelta((grants) => {
        removeFileChanges(grants)
        removeDeletes(grants)
    })
}

/**
 * Takes back the saved delete rows of every workspace, except the rows given under `exceptEpoch` when one is named, and logs one
 * revoke. A workspace with no such row writes nothing. False when a removal could not be saved. A row left behind never covers
 * a delete: it carries an epoch the switch no longer has.
 */
export async function removeFolderDeleteGrants(exceptEpoch?: string): Promise<boolean> {
    const taken = (entry: unknown) => !(exceptEpoch !== undefined && isRecord(entry) && entry.epoch === exceptEpoch)
    const held = await freshGrants(await loadState())
    if (held !== null && !Object.values(held).some((urls) => Object.hasOwn(urls, FOLDER_TIER_URL) && Object.hasOwn(urls[FOLDER_TIER_URL], FOLDER_DELETE_KEY) && taken(urls[FOLDER_TIER_URL][FOLDER_DELETE_KEY]))) {
        return !sealed
    }
    return await revoked(applyDelta((grants) => {
        for (const workspaceId of Object.keys(grants)) {
            const tools = Object.hasOwn(grants[workspaceId], FOLDER_TIER_URL) ? grants[workspaceId][FOLDER_TIER_URL] : undefined
            if (tools !== undefined && Object.hasOwn(tools, FOLDER_DELETE_KEY) && taken(tools[FOLDER_DELETE_KEY])) {
                deleteSlot(workspaceId, FOLDER_TIER_URL, FOLDER_DELETE_KEY)(grants)
            }
        }
    }), { workspaceId: null, url: FOLDER_TIER_URL, tool: FOLDER_DELETE_KEY })
}

/** The delta that removes one slot and the empty levels above it. */
function deleteSlot(workspaceId: string, url: string, tool: string): Delta {
    return (grants) => {
        const urls = grants[workspaceId]
        const tools = urls === undefined ? undefined : urls[url]
        if (tools === undefined) {
            return
        }
        delete tools[tool]
        if (Object.keys(tools).length === 0) {
            delete urls[url]
        }
        if (Object.keys(urls).length === 0) {
            delete grants[workspaceId]
        }
    }
}

/** Takes back one tool's grant of one client in one workspace. */
export function revokeToolGrant(workspaceId: string, url: string, tool: string): Promise<boolean> {
    if (!validKey(workspaceId, url, tool)) {
        return Promise.resolve(false)
    }
    if (url === FOLDER_TIER_URL && tool === FOLDER_TIER_KEY) {
        // The permission held for a reply ends with the saved row it sits beside, in every run.
        endAllowancesFor(folderTierAllowanceKey(workspaceId))
    }
    if (url === FOLDER_TIER_URL && tool === FOLDER_DELETE_KEY) {
        endAllowancesFor(folderDeleteAllowanceKey(workspaceId))
    }
    return revoked(applyDelta(deleteSlot(workspaceId, url, tool)), { workspaceId, url, tool })
}

/** Takes back every grant. In `unwritable` mode this empties the in-memory hold only; the stored bytes are kept. */
export function revokeAllToolGrants(): Promise<boolean> {
    // Live "allow for this reply" allowances end with the saved grants, whatever the write's outcome. An approval answered
    // after this is fresh and is granted at the new epoch.
    bumpAllowanceEpoch()
    return revoked(applyDelta((grants) => {
        for (const workspaceId of Object.keys(grants)) {
            delete grants[workspaceId]
        }
    }), { workspaceId: null, url: null, tool: null })
}

/** Drops every grant of a deleted workspace, whatever its client. */
export function removeWorkspaceToolGrants(workspaceId: string): Promise<boolean> {
    if (typeof workspaceId !== 'string' || workspaceId === '') {
        return Promise.resolve(false)
    }
    endAllowancesFor(folderTierAllowanceKey(workspaceId))
    endAllowancesFor(folderDeleteAllowanceKey(workspaceId))
    return revoked(applyDelta((grants) => {
        delete grants[workspaceId]
    }), { workspaceId, url: null, tool: null })
}

/** Every stored grant, stale ones included, for a settings list. Empty while sealed. */
export async function listToolGrants(): Promise<ToolGrantRow[]> {
    try {
        if (sealed) {
            return []
        }
        const grants = await freshGrants(await loadState())
        if (grants === null) {
            return []
        }
        const now = Date.now()
        return Object.entries(grants).flatMap(([workspaceId, urls]) => Object.entries(urls).flatMap(([url, tools]) =>
            Object.entries(tools).map(([tool, entry]) => ({ workspaceId, url, tool, ...viewEntry(url, tool, entry, now, workspaceId) }))))
    } catch (error) {
        console.error(error)
        return []
    }
}

export type ToolGrantsClear = { ok: true, release: () => void } | { ok: false, detail: string }

/** The option of a clear that keeps its seal on failure, for a caller that settles the seal itself (the `.bin` import). */
export type KeptSealedOptions = { onFailure: 'keep-sealed' }

/**
 * The result of a clear called with `{ onFailure: 'keep-sealed' }`. A failure keeps the seal and hands back `release`, so
 * the caller decides when it lifts. `removed` is whether the clear took something away that the person had approved;
 * `kept` names an unreadable file that was left untouched.
 */
export type KeptSealedClear =
    | { ok: true, release: () => void, removed: boolean, kept?: string }
    | { ok: false, detail: string, release: () => void }

function holdsToolEntry(grants: Grants): boolean {
    return Object.values(grants).some((urls) => Object.values(urls).some((tools) => Object.keys(tools).length > 0))
}

/**
 * The restore's clear (MC-3415). Seals the grants first, so nothing matches and no delta is accepted from this moment,
 * then writes the delete switch off, no auto-approve choice and an empty v2 file on the chain and waits for them, overwriting an unreadable file too. `ok:true` keeps the
 * seal until `release()` (a stopped restore); a landed restore keeps it until the page reloads. `ok:false` releases the
 * seal itself and names the cause. Never rejects.
 *
 * With `{ onFailure: 'keep-sealed' }` a failure keeps the seal and returns `release`, and the result also says whether the
 * clear removed anything. That is read from the byte store before the write, never from the memo, which another page may
 * have outdated; a store this page could not read counts as removed, because the write replaces it.
 */
export async function clearToolGrantsForRestore(): Promise<ToolGrantsClear>
export async function clearToolGrantsForRestore(options: KeptSealedOptions): Promise<KeptSealedClear>
export async function clearToolGrantsForRestore(options?: KeptSealedOptions): Promise<ToolGrantsClear | KeptSealedClear> {
    const keepSealed = options !== undefined
    // All synchronous and first: from this moment no live allowance, sealed workspace grant or conversation server grant matches.
    bumpAllowanceEpoch()
    // The delete switch is part of the tool approvals a restore ends: this page reads it off from here on, whatever the write does.
    noteFolderDeleteSwitchOff()
    // So are the auto-approve choices: every call asks from here on.
    sealAutoApprove()
    sealed = true
    clearServerConversationGrants()
    const release = () => {
        sealed = false
        releaseAutoApprove()
    }
    const step = chain.then(async (): Promise<ToolGrantsClear | KeptSealedClear> => {
        try {
            const state = await loadState()
            let removed = false
            if (keepSealed) {
                if (state.mode === 'unwritable') {
                    removed = true
                } else {
                    const fresh = await freshGrants(state)
                    removed = fresh === null || holdsToolEntry(fresh)
                }
            }
            const store = await getAppStore()
            // The switch goes off before the grants are replaced: a switch that cannot be saved stops here with the grants
            // untouched, and a grants write that fails afterwards leaves the switch off.
            const switchWasOn = await writeFolderDeleteSwitchOff(store)
            const autoWasOn = await clearAutoApproveForRestore(store)
            removed = removed || switchWasOn || autoWasOn
            await store.write(WORKSPACE_TOOL_GRANTS_KEY, encodeGrants(emptyMap()), 'unconditional')
            state.grants = emptyMap()
            state.mode = 'loaded'
            return keepSealed ? { ok: true, release, removed } : { ok: true, release }
        } catch (error) {
            console.error('MCP: Failed to clear the workspace tool grants:', error)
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

/** Forgets the loaded state, the chain and the seal between tests. */
export function resetToolGrantsForTests(): void {
    statePromise = null
    chain = Promise.resolve()
    sealed = false
}
