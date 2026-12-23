import { type as osType } from '@tauri-apps/plugin-os'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { getPageStorageMode } from '../../../storage/pageStorageMode'
import { isAndroidTransport, isDesktopTransport } from '../../../storage/tauriByteTransport'
import type { KeptSealedClear, KeptSealedOptions, ToolGrantsClear } from '../toolGrants'
import { nodeWorkspaceCanon, nodeWorkspaceScopeKey, parseNodeWorkspaceScope } from '../../utility/nodeWorkspace/nodeWorkspaceAddress'
import { createFolderBackend, type FolderCode, type FolderPick, type FolderResult } from './folderBackend'
import { nodeFolderPage, nodeWorkspaceAvailable, readBoundWorkspaceIds } from './folderBackendNode'
import { revokeAllFolderGrants, sealFolderGrants } from './folderGrants'
import { countedShareOf } from './folderShare'

/**
 * Which workspace may use which external folder (#1269): `(workspaceId -> canon)`, device-local, never in the database, a
 * `.bin` or a `.rtb`. The canon is the native side's canonical root string; it is kept in memory and in this one key only,
 * and no refusal text, audit entry or step carries it.
 *
 * File v1: `{v:1, bindings:{workspaceId:{canon, at}}}`. A file this build cannot read (it threw, did not parse, is another
 * shape or a newer `v`) is kept byte for byte and honoured for nothing; it is written again only by the restore clear
 * (MC-350, MC-3415). A folder op needs this consent and the native allow set; every call here that changes a binding also
 * narrows the native set to match, and no call here ever widens it (only `pickWorkspaceFolder` adds a root, after the
 * reconcile below).
 *
 * On a desktop or Android store2 page the first load also retains exactly the honoured canons, so a root a previous launch left in the
 * native set without a binding is dropped (also with no binding at all). It runs once per page, never in `unwritable` mode
 * and never while sealed; one skipped under a seal is owed to the next `pickWorkspaceFolder`.
 *
 * On the success path of each native call the allow set holds no root without an honoured binding. A native call that
 * fails or is rejected never changes the consent result: the result stands, the failure is logged without any path, and
 * the root stays until a later narrowing call removes it.
 */
export const FOLDER_CONSENT_KEY = 'consent/folder-bindings.json'

const FORMAT_VERSION = 1

/** The page's byte store, loaded on demand like the grants file does. */
async function getAppStore(): Promise<ByteStore> {
    return (await import('src/ts/storage/store/appStore')).getAppStore()
}

type Binding = { canon: string, at: number }
type Bindings = Record<string, Binding>

/**
 * `loaded`: the stored value was absent or readable; bindings are persisted.
 * `unwritable`: it could not be read. The stored bytes are kept and not written again (except by a restore clear);
 * bindings hold in memory only.
 */
type ConsentState = {
    mode: 'loaded' | 'unwritable'
    bindings: Bindings
    noticeRaised: boolean
}

let statePromise: Promise<ConsentState> | null = null
/** Every write is a step of this one chain, so a bind, an unbind and a clear never interleave their read and write. */
let chain: Promise<void> = Promise.resolve()
/** While a restore holds the clear, nothing is honoured and no change is accepted. */
let sealed = false
/** True from the first time the store enters `unwritable` until `takeFolderConsentNotice` reads it. */
let noticePending = false
/** Whether this page has already retained the native allow set down to the honoured bindings. */
let allowSetReconciled = false

/** A map without a prototype, so a workspace id such as `__proto__` is an ordinary key. */
function emptyMap(): Bindings {
    return Object.create(null) as Bindings
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The bindings of a v1 file, or `null` when the bytes are not such a file of the expected shape. */
function decodeBindings(bytes: Uint8Array): Bindings | null {
    let data: unknown
    try {
        data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
    } catch {
        return null
    }
    if (!isRecord(data) || data.v !== FORMAT_VERSION || !isRecord(data.bindings)) {
        return null
    }
    const bindings = emptyMap()
    for (const [workspaceId, entry] of Object.entries(data.bindings)) {
        if (!isRecord(entry) || typeof entry.canon !== 'string' || entry.canon === '' || typeof entry.at !== 'number') {
            return null
        }
        bindings[workspaceId] = { canon: entry.canon, at: entry.at }
    }
    return bindings
}

function encodeBindings(bindings: Bindings): Uint8Array {
    return new TextEncoder().encode(JSON.stringify({ v: FORMAT_VERSION, bindings }))
}

function cloneBindings(bindings: Bindings): Bindings {
    const copy = emptyMap()
    for (const [workspaceId, binding] of Object.entries(bindings)) {
        copy[workspaceId] = { canon: binding.canon, at: binding.at }
    }
    return copy
}

/** The store cannot be read: nothing stored is honoured, the bytes stay, and one notice flag is raised. */
function enterUnwritable(state: ConsentState): void {
    state.mode = 'unwritable'
    state.bindings = emptyMap()
    if (!state.noticeRaised) {
        state.noticeRaised = true
        noticePending = true
    }
}

function loadState(): Promise<ConsentState> {
    statePromise ??= (async (): Promise<ConsentState> => {
        const state: ConsentState = { mode: 'loaded', bindings: emptyMap(), noticeRaised: false }
        try {
            const store = await getAppStore()
            const { bytes } = await store.read(FOLDER_CONSENT_KEY)
            if (bytes !== null) {
                const bindings = decodeBindings(bytes)
                if (bindings === null) {
                    enterUnwritable(state)
                } else {
                    state.bindings = bindings
                }
            }
        } catch (error) {
            console.error('Folder: Failed to read the folder bindings:', error)
            enterUnwritable(state)
        }
        // Outside the try: nothing here can turn a loaded state into `unwritable`, and the memoized promise settles only
        // after the retain, so every call that awaits the load is ordered after it.
        await reconcileAllowSet(state)
        await reconcileSafBindings(state)
        return state
    })()
    return statePromise
}

/**
 * The bindings as the byte store holds them now, so a change made by another page is honoured here; `null` when the stored
 * bytes cannot be read. In `unwritable` mode the in-memory binds.
 */
async function readFresh(state: ConsentState): Promise<Bindings | null> {
    if (state.mode !== 'loaded') {
        return state.bindings
    }
    try {
        const store = await getAppStore()
        const { bytes } = await store.read(FOLDER_CONSENT_KEY)
        return bytes === null ? emptyMap() : decodeBindings(bytes)
    } catch (error) {
        console.error('Folder: Failed to read the folder bindings:', error)
        return null
    }
}

/** The honoured bindings inside a chain step: a stored value that became unreadable moves the store to `unwritable`. */
async function honouredInStep(state: ConsentState): Promise<Bindings> {
    const fresh = await readFresh(state)
    if (fresh === null) {
        enterUnwritable(state)
        return state.bindings
    }
    return fresh
}

export type FolderOs = string | null

/**
 * The comparison identity of a canonical root as its components: empty components dropped, and on Windows, macOS or an
 * unknown platform (`os` null) NFC and lower case, so a spelling variant of one folder is the same folder. Linux and the
 * other platforms stay byte-exact. A Windows canon splits on `\`; an unknown platform splits on both separators.
 */
export function folderIdentityFold(canon: string, os: FolderOs): string[] {
    const folds = os === null || os === 'windows' || os === 'macos'
    const parts = os === 'windows' ? canon.split('\\') : os === null ? canon.split(/[\\/]/) : canon.split('/')
    return parts.filter((part) => part !== '').map((part) => folds ? part.normalize('NFC').toLowerCase() : part)
}

function platformOs(): FolderOs {
    try {
        return osType()
    } catch {
        return null
    }
}

/** The fold of a canon on this platform: the identity bind equality and nesting compare, so a root key built from it agrees with them. */
export function folderRootFold(canon: string): string[] {
    return folderIdentityFold(canon, platformOs())
}

/** Whether two folds name the same folder or one lies inside the other. */
function nested(a: readonly string[], b: readonly string[]): boolean {
    const shared = Math.min(a.length, b.length)
    for (let index = 0; index < shared; index++) {
        if (a[index] !== b[index]) {
            return false
        }
    }
    return true
}

/** The id of another workspace whose honoured binding is equal to, inside or around `canon`, or `null`. */
function conflictingWorkspace(bindings: Bindings, workspaceId: string, canon: string): string | null {
    const os = platformOs()
    const fold = folderIdentityFold(canon, os)
    for (const [id, binding] of Object.entries(bindings)) {
        if (id !== workspaceId && nested(folderIdentityFold(binding.canon, os), fold)) {
            return id
        }
    }
    return null
}

/** Whether a binding other than `except` (or any, when `except` is null) holds exactly `canon`. */
function holdsCanon(bindings: Bindings, canon: string, except: string | null): boolean {
    return Object.entries(bindings).some(([id, binding]) => id !== except && binding.canon === canon)
}

function canonsOf(bindings: Bindings): string[] {
    return Object.values(bindings).map((binding) => binding.canon)
}

/**
 * One native call that only narrows the allow set. A rejected or failed call never reaches the consent result; the log
 * line names the call and the code, never a path.
 */
async function narrowNative(label: string, run: (backend: ReturnType<typeof createFolderBackend>) => Promise<FolderResult<{ roots: number, kept: boolean }>>): Promise<void> {
    try {
        const result = await run(createFolderBackend())
        if (result.ok === false) {
            console.warn(`Folder: ${label} was refused (${result.code})`)
        } else if (!result.kept) {
            console.warn(`Folder: ${label} was not saved`)
        }
    } catch {
        console.warn(`Folder: ${label} failed`)
    }
}

/**
 * The page's first retain: keeps exactly the honoured canons, with no `bindings.length` condition, so an empty binding set
 * empties a native set a previous launch left behind. Runs once, only for a `loaded` state on a desktop store2 page and
 * never while sealed; the checks sit right before the native call. A failed retain counts as attempted: the next bind or
 * unbind retains again.
 */
async function reconcileAllowSet(state: ConsentState): Promise<void> {
    if (allowSetReconciled || state.mode !== 'loaded' || sealed || !folderAvailable()) {
        return
    }
    allowSetReconciled = true
    await narrowNative('retain', (backend) => backend.retain(canonsOf(state.bindings)))
}

/** The native key of a Storage Access Framework folder: `saf:` and 32 lower-case hex digits. */
const SAF_CANON = /^saf:[0-9a-f]{32}$/

/**
 * The Android load reconcile: a binding whose native row is gone (`not-consented`) is dropped, so the section shows the
 * not-bound view and Choose works again. Any other answer keeps the binding, a revoked or removed root included, because the
 * user's own re-pick re-binds it. Runs once per page inside the memoized load, only for a `loaded`, unsealed Android store2
 * state. The removals are one record write computed from the load's own bindings after the checks, and nothing is written when
 * a restore sealed the store meanwhile. It sends no retain or forget (the rows are already gone natively), never touches the
 * undo journal and never throws: a rejected load would stay memoized for the page's lifetime.
 */
async function reconcileSafBindings(state: ConsentState): Promise<void> {
    try {
        if (state.mode !== 'loaded' || sealed || !isAndroidTransport() || !folderAvailable()) {
            return
        }
        const backend = createFolderBackend()
        const answers = await Promise.all(Object.entries(state.bindings)
            .filter(([, binding]) => binding.canon.startsWith('saf:'))
            .map(async ([workspaceId, binding]) => ({ workspaceId, canon: binding.canon, result: await backend.checkRoot(binding.canon) })))
        if (sealed || state.mode !== 'loaded') {
            return
        }
        const gone = answers.filter((answer) => answer.result.ok === false && answer.result.code === 'not-consented'
            && Object.hasOwn(state.bindings, answer.workspaceId) && state.bindings[answer.workspaceId].canon === answer.canon)
        if (gone.length === 0) {
            return
        }
        const next = cloneBindings(state.bindings)
        for (const answer of gone) {
            delete next[answer.workspaceId]
        }
        const store = await getAppStore()
        await store.write(FOLDER_CONSENT_KEY, encodeBindings(next), 'unconditional')
        state.bindings = next
        for (const answer of gone) {
            await dropFolderTierRow(answer.workspaceId)
        }
    } catch (error) {
        console.error('Folder: Failed to reconcile the folder bindings:', error)
    }
}

/**
 * One read of the bindings record inside a chain step, tagged by what it proves. `loaded` means this step's own read returned
 * a decodable record and the store is still `loaded`; `memory` is an `unwritable` store (in-memory binds only) or a read that
 * failed in this step. `kind` is computed after the read, so a retain's go decision and its set always come from one value.
 */
type StepRecord = { kind: 'loaded' | 'memory', bindings: Bindings }

async function recordInStep(state: ConsentState): Promise<StepRecord> {
    const bindings = await honouredInStep(state)
    return { kind: state.mode === 'loaded' ? 'loaded' : 'memory', bindings }
}

/**
 * Narrows the native set after a consent change: forgets `drop` unless another honoured binding holds exactly that canon,
 * then, only when the consent file is `loaded`, keeps exactly the canons of `kept`.
 */
async function narrowSet(state: ConsentState, drop: string | null, kept: Bindings): Promise<void> {
    if (drop !== null && !holdsCanon(kept, drop, null)) {
        await narrowNative('forget', (backend) => backend.forget(drop))
    }
    if (state.mode === 'loaded') {
        await narrowNative('retain', (backend) => backend.retain(canonsOf(kept)))
    }
}

/** Runs `run` as the next step of the chain; the result of a throwing step is `onThrow`. */
function inChain<T>(run: () => Promise<T>, onThrow: T): Promise<T> {
    const step = chain.then(async (): Promise<T> => {
        try {
            return await run()
        } catch (error) {
            console.error('Folder: Failed to save the folder bindings:', error)
            return onThrow
        }
    })
    chain = step.then(() => undefined)
    return step
}

export type FolderBindResult =
    | { ok: true, persisted: boolean }
    | { ok: false, reason: 'sealed' }
    | { ok: false, reason: 'in-use', workspaceId: string }
    | { ok: false, reason: 'not-saved' }
    /** The canon is empty: a binding with one would make the whole consent file unreadable (MC-9282). Nothing was changed. */
    | { ok: false, reason: 'bad-canon' }

export type FolderUnbindResult =
    | { ok: true, persisted: boolean }
    | { ok: false, reason: 'sealed' }
    | { ok: false, reason: 'not-saved' }

/** A refused bind: the picked canon leaves the native set unless another binding holds it; the old binding stays. */
async function refuseBind(state: ConsentState, fresh: Bindings, canon: string, result: FolderBindResult): Promise<FolderBindResult> {
    await narrowSet(state, canon, fresh)
    return result
}

/**
 * Binds `canon` (the native pick's canonical root) to the workspace. A canon equal to, inside or around another
 * workspace's honoured binding is refused `in-use`; the workspace's own old canon is not compared, it is replaced. The
 * seal is checked on entry and again as the first act of the step; a refusal narrows the native set on the chain.
 * An empty canon is refused `bad-canon` before anything is read or written. When `workspaceExists` is given, a binding that
 * names a workspace it answers false for (MC-9286: deleted outside the delete path, or after a failed delete hook) is not
 * a conflict: a bind that it would have blocked drops it in the same write and forgets its native root. The default keeps every
 * binding, and a throwing check keeps the binding it was asked about.
 */
export async function bindFolder(workspaceId: string, canon: string, workspaceExists?: (workspaceId: string) => boolean): Promise<FolderBindResult> {
    if (canon === '') {
        return { ok: false, reason: 'bad-canon' }
    }
    const sealedRefusal = async (): Promise<FolderBindResult> => {
        const state = await loadState()
        const fresh = await honouredInStep(state)
        return await refuseBind(state, fresh, canon, { ok: false, reason: 'sealed' })
    }
    if (sealed) {
        return await inChain(sealedRefusal, { ok: false, reason: 'sealed' })
    }
    return await inChain(async (): Promise<FolderBindResult> => {
        if (sealed) {
            return await sealedRefusal()
        }
        const state = await loadState()
        const fresh = await honouredInStep(state)
        const own = Object.hasOwn(fresh, workspaceId) ? fresh[workspaceId].canon : undefined
        if (own === canon) {
            return { ok: true, persisted: state.mode === 'loaded' }
        }
        // Only an orphan that would block this bind is dropped; every other binding stays as it is.
        const os = platformOs()
        const wanted = folderIdentityFold(canon, os)
        const orphans = Object.keys(fresh).filter((id) => id !== workspaceId && nested(folderIdentityFold(fresh[id].canon, os), wanted) && !stillExists(workspaceExists, id))
        const live = cloneBindings(fresh)
        for (const id of orphans) {
            delete live[id]
        }
        const other = conflictingWorkspace(live, workspaceId, canon)
        if (other !== null) {
            return await refuseBind(state, fresh, canon, { ok: false, reason: 'in-use', workspaceId: other })
        }
        const next = cloneBindings(live)
        next[workspaceId] = { canon, at: Date.now() }
        if (state.mode === 'loaded') {
            try {
                const store = await getAppStore()
                await store.write(FOLDER_CONSENT_KEY, encodeBindings(next), 'unconditional')
            } catch (error) {
                console.error('Folder: Failed to save the folder bindings:', error)
                return await refuseBind(state, fresh, canon, { ok: false, reason: 'not-saved' })
            }
        }
        state.bindings = next
        await dropFolderTierRow(workspaceId)
        const dropped = [...(own === undefined ? [] : [own]), ...orphans.map((id) => fresh[id].canon)]
        for (const old of dropped) {
            await narrowSet(state, old, next)
        }
        return { ok: true, persisted: state.mode === 'loaded' }
    }, { ok: false, reason: 'not-saved' })
}

/**
 * Ends the workspace's saved "always" for file changes (#2411) once its folder was replaced or removed. The row also carries the
 * root key of the folder it was given for, so a removal that fails is logged without a path and the row stays unhonoured for
 * any other folder (fail closed).
 */
async function dropFolderTierRow(workspaceId: string): Promise<void> {
    try {
        const { removeFolderTierGrant } = await import('../toolGrants')
        if (!(await removeFolderTierGrant(workspaceId))) {
            console.warn('Folder: the saved approval for file changes could not be removed')
        }
    } catch {
        console.warn('Folder: the saved approval for file changes could not be removed')
    }
}

/** Whether the workspace is kept: true when no check was given or the check throws, so a failing check never drops a binding. */
function stillExists(check: ((workspaceId: string) => boolean) | undefined, workspaceId: string): boolean {
    if (check === undefined) {
        return true
    }
    try {
        return check(workspaceId)
    } catch {
        return true
    }
}

/** The one path of an unbind and of a workspace delete: drops the binding and forgets the canon the step read. */
function dropBinding(workspaceId: string): Promise<FolderUnbindResult> {
    if (sealed) {
        return Promise.resolve({ ok: false, reason: 'sealed' })
    }
    return inChain(async (): Promise<FolderUnbindResult> => {
        if (sealed) {
            return { ok: false, reason: 'sealed' }
        }
        const state = await loadState()
        const fresh = await honouredInStep(state)
        if (!Object.hasOwn(fresh, workspaceId)) {
            return { ok: true, persisted: state.mode === 'loaded' }
        }
        const old = fresh[workspaceId].canon
        const next = cloneBindings(fresh)
        delete next[workspaceId]
        if (state.mode === 'loaded') {
            try {
                const store = await getAppStore()
                await store.write(FOLDER_CONSENT_KEY, encodeBindings(next), 'unconditional')
            } catch (error) {
                console.error('Folder: Failed to save the folder bindings:', error)
                return { ok: false, reason: 'not-saved' }
            }
        }
        state.bindings = next
        await dropFolderTierRow(workspaceId)
        await narrowSet(state, old, next)
        return { ok: true, persisted: state.mode === 'loaded' }
    }, { ok: false, reason: 'not-saved' })
}

/**
 * Drops every binding whose workspace `workspaceExists` answers false for and whose canon is a counted network share (the
 * rule `shareInUse` counts by), through the same path as an unbind, so each root also leaves the native set. A binding
 * of a live workspace is never dropped, and a throwing check keeps the binding. Answers how many were dropped.
 */
export async function dropOrphanShareBindings(workspaceExists: (workspaceId: string) => boolean): Promise<number> {
    let dropped = 0
    for (const binding of await listFolderBindings()) {
        if (countedShareOf(binding.canon) !== null && !stillExists(workspaceExists, binding.workspaceId)) {
            const result = await dropBinding(binding.workspaceId)
            if (result.ok) {
                dropped++
            }
        }
    }
    return dropped
}

/** Takes back the workspace's binding and removes its root from the native set. */
export function unbindFolder(workspaceId: string): Promise<FolderUnbindResult> {
    return dropBinding(workspaceId)
}

/** Drops the binding of a deleted workspace: the same path as an unbind. */
export function removeWorkspaceFolderConsent(workspaceId: string): Promise<FolderUnbindResult> {
    return dropBinding(workspaceId)
}

/**
 * The one way a page adds a root to the native set. It first awaits the consent load and the owed allow-set reconcile on the
 * chain, so a root left by an earlier launch is gone before the new one exists and a later bind of the pick is not narrowed
 * away. The dialog itself runs outside the chain, so an open dialog never blocks a bind or an unbind. The seal is not checked:
 * a pick under a seal behaves as before and the bind answers `sealed`. Never throws; a throw is `io`.
 *
 * On Android the step also reads the bindings record once (`recordInStep`). A native pick writes its row before the page binds,
 * so the step first narrows the native set to the honoured canons, only when that one read proved a `loaded`, unsealed store;
 * a read that failed sends no retain. The same read gives `replacing`: the canon the given workspace is bound to, sent only
 * when it is a well-formed `saf:` key, so re-picking a workspace's own folder is not refused as an overlap with itself. It is
 * taken from the record by workspace id, never from a label, leaf or view. A step that throws picks without `replacing`.
 */
export async function pickWorkspaceFolder(workspaceId?: string): Promise<FolderResult<FolderPick>> {
    try {
        const replacing = await inChain(async (): Promise<string | undefined> => {
            const state = await loadState()
            await reconcileAllowSet(state)
            if (!isAndroidTransport()) {
                return undefined
            }
            const record = await recordInStep(state)
            if (record.kind === 'loaded' && !sealed) {
                await narrowNative('retain', (backend) => backend.retain(canonsOf(record.bindings)))
            }
            if (workspaceId === undefined || !Object.hasOwn(record.bindings, workspaceId)) {
                return undefined
            }
            const own = record.bindings[workspaceId].canon
            return SAF_CANON.test(own) ? own : undefined
        }, undefined)
        return await createFolderBackend().pick(replacing)
    } catch (error) {
        console.error(error)
        return { ok: false, code: 'io' }
    }
}

/**
 * Drops the native row of a pick answer the page will not bind (a newer pick started, or the workspace is gone): forgets the
 * canon unless an honoured binding holds exactly it, then retains the honoured set. Both come from one step read; a record
 * that could not be read sends nothing, and the orphan row goes at the next load retain. Never throws.
 */
export async function discardPickedFolder(canon: string): Promise<void> {
    await inChain(async () => {
        const state = await loadState()
        const record = await recordInStep(state)
        if (record.kind === 'loaded' && !sealed) {
            await narrowSet(state, canon, record.bindings)
        }
    }, undefined)
}

export type ForgetAllResult =
    | { ok: true, dropped: string[], persisted: boolean }
    | { ok: false, reason: 'sealed' | 'unsupported' }
    | { ok: false, reason: 'native', code: FolderCode }

/**
 * The Android "Forget all folders" control (MC-14735): the native store forgets every folder and releases every tree grant,
 * which is also the only way out of a native store this build cannot read or that a newer build wrote. The record is written
 * without bindings only after the native forget succeeded, and any native failure, `folder-unsupported` included, writes
 * nothing. A record write that fails leaves the bindings as read: they now answer `not-consented`, and the next load's
 * reconcile removes them. With an unreadable record the bytes stay and the in-memory binds are dropped. The undo journal is
 * never touched. Off the Android transport it answers `unsupported` with no native call; never throws.
 */
export async function forgetAllFolders(): Promise<ForgetAllResult> {
    if (!isAndroidTransport()) {
        return { ok: false, reason: 'unsupported' }
    }
    if (sealed) {
        return { ok: false, reason: 'sealed' }
    }
    return await inChain(async (): Promise<ForgetAllResult> => {
        if (sealed) {
            return { ok: false, reason: 'sealed' }
        }
        const state = await loadState()
        const cleared = await createFolderBackend().forgetAll()
        if (cleared.ok === false) {
            return { ok: false, reason: 'native', code: cleared.code }
        }
        const record = await recordInStep(state)
        const dropped = Object.keys(record.bindings)
        let persisted = false
        if (record.kind === 'loaded') {
            try {
                const store = await getAppStore()
                await store.write(FOLDER_CONSENT_KEY, encodeBindings(emptyMap()), 'unconditional')
                state.bindings = emptyMap()
                persisted = true
            } catch (error) {
                console.error('Folder: Failed to save the folder bindings:', error)
            }
        } else {
            state.bindings = emptyMap()
        }
        for (const workspaceId of dropped) {
            await dropFolderTierRow(workspaceId)
        }
        return { ok: true, dropped, persisted }
    }, { ok: false, reason: 'native', code: 'io' })
}

/**
 * The assistant ids whose workspace switch is on, read fresh from the server, or null when this page has no Node workspace or
 * the server cannot say. Nothing here is written to the consent file: the switch on the server is the whole consent.
 */
async function nodeSwitchedOn(): Promise<string[] | null> {
    if (!(await nodeWorkspaceAvailable())) {
        return null
    }
    return await readBoundWorkspaceIds()
}

/**
 * The canon the workspace is bound to now, or null. Null while sealed or when the stored bytes cannot be read. A Node assistant
 * scope (`assistant:<uuid>`) is answered from the server's switch and never from a stored binding. Never throws.
 */
export async function getFolderConsent(workspaceId: string): Promise<string | null> {
    try {
        if (sealed) {
            return null
        }
        const assistantId = parseNodeWorkspaceScope(workspaceId)
        if (assistantId !== null) {
            const on = await nodeSwitchedOn()
            return sealed || on === null || !on.includes(assistantId) ? null : nodeWorkspaceCanon(assistantId)
        }
        const state = await loadState()
        const bindings = await readFresh(state)
        if (sealed || bindings === null || !Object.hasOwn(bindings, workspaceId)) {
            return null
        }
        return bindings[workspaceId].canon
    } catch (error) {
        console.error(error)
        return null
    }
}

/**
 * Every honoured binding as `{workspaceId, canon}`: the set `getFolderConsent` answers from, the stored ones first and then, on
 * a Node page, one per assistant whose switch is on. Empty while sealed; the stored part is empty when the stored bytes cannot
 * be read. Never throws.
 */
export async function listFolderBindings(): Promise<{ workspaceId: string, canon: string }[]> {
    try {
        if (sealed) {
            return []
        }
        const state = await loadState()
        const bindings = await readFresh(state)
        if (sealed) {
            return []
        }
        const stored = bindings === null ? [] : Object.entries(bindings).map(([workspaceId, binding]) => ({ workspaceId, canon: binding.canon }))
        const on = await nodeSwitchedOn()
        if (sealed) {
            return []
        }
        const node = (on ?? []).flatMap((id) => {
            const canon = nodeWorkspaceCanon(id)
            const workspaceId = nodeWorkspaceScopeKey(id)
            return canon === null || workspaceId === null ? [] : [{ workspaceId, canon }]
        })
        return [...stored, ...node]
    } catch (error) {
        console.error(error)
        return []
    }
}

/** Whether the workspace holds an honoured binding byte-equal to `canon`. Never throws. */
export async function hasFolderConsent(workspaceId: string, canon: string): Promise<boolean> {
    return (await getFolderConsent(workspaceId)) === canon
}

/**
 * True exactly once after the store first enters `unwritable` (at load or on a later unreadable re-read), false
 * otherwise. The store loads on the first consent call; no string and no notice queue is involved.
 */
export function takeFolderConsentNotice(): boolean {
    const raised = noticePending
    noticePending = false
    return raised
}

/**
 * The restore's clear (MC-3415). Seals the consent first, so nothing is honoured and no change is accepted from this
 * moment; on the chain, on a desktop empties the native grants, then the native allow set, and only then writes an empty v1
 * file, overwriting an unreadable or newer file too. This is the one allow-set path that calls a grant command, and it
 * follows the desktop transport rather than the page mode, since the start-up restore runs before the mode is `store2`. On
 * Android it sends only the allow-set forget (never a grant command), also by transport, and a `folder-unsupported` answer
 * counts as cleared. A failed native clear writes nothing. `ok:true` keeps the seals until `release()`; `ok:false` releases them itself and
 * names the cause. Never rejects.
 *
 * With `{ onFailure: 'keep-sealed' }` a failure keeps both seals and returns `release`, and the result also says whether
 * the clear removed a binding. That is read from the byte store before any native call or write, never from the memo, which
 * another page may have outdated; a store this page could not read counts as removed, because the write replaces it. A
 * native root without a binding is not counted: a folder op needs both, so it granted nothing.
 *
 * On a Node-served page the empty file is followed by the server's own clear: every workspace folder switch goes off (the
 * folders and their files stay), and a switch that was on counts as removed. A server that fails or answers without a count
 * fails the clear like a failed write.
 */
export async function clearFolderConsentForRestore(): Promise<ToolGrantsClear>
export async function clearFolderConsentForRestore(options: KeptSealedOptions): Promise<KeptSealedClear>
export async function clearFolderConsentForRestore(options?: KeptSealedOptions): Promise<ToolGrantsClear | KeptSealedClear> {
    const keepSealed = options !== undefined
    sealed = true
    const releaseGrants = sealFolderGrants()
    const release = () => {
        sealed = false
        releaseGrants()
    }
    const step = chain.then(async (): Promise<ToolGrantsClear | KeptSealedClear> => {
        const failed = (detail: string): ToolGrantsClear | KeptSealedClear => keepSealed ? { ok: false, detail, release } : { ok: false, detail }
        try {
            const state = await loadState()
            let removed = false
            if (keepSealed) {
                if (state.mode === 'unwritable') {
                    removed = true
                } else {
                    const fresh = await readFresh(state)
                    removed = fresh === null || Object.keys(fresh).length > 0
                }
            }
            if (isDesktopTransport()) {
                const revoked = await revokeAllFolderGrants()
                if (revoked.ok === false) {
                    return failed(`folder_grants_revoke_all: ${revoked.code}`)
                }
                const cleared = await createFolderBackend().forgetAll()
                if (cleared.ok === false) {
                    return failed(`folder_forget_all: ${cleared.code}`)
                }
            } else if (isAndroidTransport()) {
                // An Android build with no native folder store has nothing to clear (MC-14730); any other failure keeps the file.
                const cleared = await createFolderBackend().forgetAll()
                if (cleared.ok === false && cleared.code !== 'folder-unsupported') {
                    return failed(`folder_forget_all: ${cleared.code}`)
                }
            }
            const store = await getAppStore()
            await store.write(FOLDER_CONSENT_KEY, encodeBindings(emptyMap()), 'unconditional')
            state.bindings = emptyMap()
            state.mode = 'loaded'
            // A Node page also switches off every workspace folder on the server. It is keyed on the page alone, never on page
            // mode, caps or availability: the start-up restore runs before store2, and a failed caps read must not skip it.
            if (nodeFolderPage()) {
                const { clearWorkspaceSwitchesForRestore } = await import('../../utility/nodeWorkspace/nodeWorkspace')
                const cleared = await clearWorkspaceSwitchesForRestore()
                if (cleared.ok === false) {
                    return failed(cleared.detail)
                }
                removed = removed || cleared.off > 0
            }
            return keepSealed ? { ok: true, release, removed } : { ok: true, release }
        } catch (error) {
            console.error('Folder: Failed to clear the folder bindings:', error)
            return failed(error instanceof Error ? error.message : String(error))
        }
    })
    chain = step.then(() => undefined)
    const result = await step
    if (!result.ok && !keepSealed) {
        release()
    }
    return result
}

/** Whether this page can use an external folder: the desktop or Android app on a writable store2 profile. */
export function folderAvailable(): boolean {
    return (isDesktopTransport() || isAndroidTransport()) && getPageStorageMode().kind === 'store2'
}

/** Forgets the loaded state, the chain, the seal and the notice flag between tests. */
export function resetFolderConsentForTests(): void {
    statePromise = null
    chain = Promise.resolve()
    sealed = false
    noticePending = false
    allowSetReconciled = false
}
