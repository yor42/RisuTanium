// @vitest-environment happy-dom
/**
 * The folder consent store over the real byte-store contract (an in-memory store) and the real folder backend, with the
 * folder commands answered at the invoke wire. Proves which binding is honoured and which native calls narrow the allow
 * set; the native side itself is proved by its own tests.
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { ByteStore } from 'src/ts/storage/store/contract'
import { resetPageStorageModeForTests, setPageStorageMode } from '../../../../storage/pageStorageMode'
import type { WireOs } from '../../../../storage/tests/tauriWireFake'
import { createMemoryByteStore, type MemoryByteStore } from '../../../files/tests/memoryByteStore'
import {
    bindFolder,
    clearFolderConsentForRestore,
    discardPickedFolder,
    FOLDER_CONSENT_KEY,
    folderAvailable,
    forgetAllFolders,
    folderIdentityFold,
    getFolderConsent,
    dropOrphanShareBindings,
    hasFolderConsent,
    pickWorkspaceFolder,
    removeWorkspaceFolderConsent,
    resetFolderConsentForTests,
    takeFolderConsentNotice,
    unbindFolder,
} from '../folderConsent'
import { FOLDER_UNDO_INDEX_KEY } from '../folderUndoPlan'
import { defaultFolderReply, installFolderWire, RejectWith, type FolderWire } from './folderWire'

const h = vi.hoisted(() => ({ store: null as ByteStore | null, tierDrops: [] as string[], tierThrows: false }))

vi.mock('src/ts/storage/store/appStore', () => ({ getAppStore: async () => h.store }))
vi.mock('../../toolGrants', () => ({
    removeFolderTierGrant: async (workspaceId: string) => {
        h.tierDrops.push(workspaceId)
        if (h.tierThrows) {
            throw new Error('tier row')
        }
        return true
    },
}))
vi.mock('src/ts/stores.svelte', () => ({ DBState: { db: {} }, selIdState: { selId: 0 } }))

const X = 'C:\\work\\x'
const Y = 'C:\\work\\y'
// Real native canons: `saf:` plus 32 lower-case hex digits.
const SAF_A = `saf:${'a1'.repeat(16)}`
const SAF_B = `saf:${'b2'.repeat(16)}`
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)
const encode = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))

let store: MemoryByteStore
let fw: FolderWire

function useOs(os: WireOs): void {
    fw.uninstall()
    fw = installFolderWire(os)
}

/** The stored file as the real encoder writes it. */
function putFile(bindings: Record<string, string>): void {
    const entries: Record<string, { canon: string, at: number }> = {}
    for (const [id, canon] of Object.entries(bindings)) {
        entries[id] = { canon, at: 5 }
    }
    store.files.set(FOLDER_CONSENT_KEY, encode({ v: 1, bindings: entries }))
}

function stored(): Record<string, string> {
    const file = JSON.parse(text(store.files.get(FOLDER_CONSENT_KEY)!)) as { v: number, bindings: Record<string, { canon: string }> }
    expect(file.v).toBe(1)
    return Object.fromEntries(Object.entries(file.bindings).map(([id, entry]) => [id, entry.canon]))
}

/** The folder commands in order with the argument that names a canon. */
function narrowing(): unknown[] {
    return fw.calls.map((call) => {
        const args = call.args as { canon?: string, keep?: string[] } | undefined
        if (call.cmd === 'folder_forget') {
            return ['forget', args?.canon]
        }
        if (call.cmd === 'folder_retain') {
            return ['retain', args?.keep]
        }
        return [call.cmd]
    })
}

beforeEach(() => {
    store = createMemoryByteStore()
    h.store = store
    resetFolderConsentForTests()
    h.tierDrops.length = 0
    h.tierThrows = false
    // A row that sets a page mode must not leak it into a later row; every existing row runs with the mode unset.
    resetPageStorageModeForTests()
    fw = installFolderWire('windows')
    vi.spyOn(console, 'error').mockImplementation(() => { })
    vi.spyOn(console, 'warn').mockImplementation(() => { })
})

afterEach(() => {
    fw.uninstall()
    vi.restoreAllMocks()
})

describe('consent file v1 (F13a)', () => {
    test('a bind is persisted, honoured for its own canon only, and read back after a reload', async () => {
        expect(await bindFolder('wsA', X)).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsA: X })
        expect(await hasFolderConsent('wsA', X)).toBe(true)
        expect(await hasFolderConsent('wsA', Y)).toBe(false)
        expect(await hasFolderConsent('wsB', X)).toBe(false)
        expect(await getFolderConsent('wsA')).toBe(X)
        // A first bind makes no native call: the pick already added the root.
        expect(fw.calls).toEqual([])

        resetFolderConsentForTests()
        expect(await hasFolderConsent('wsA', X)).toBe(true)
    })

    test.each([
        ['not json', new TextEncoder().encode('{nope')],
        ['a newer version', encode({ v: 2, bindings: { wsA: { canon: X, at: 1 } } })],
        ['an entry without a canon', encode({ v: 1, bindings: { wsA: { at: 1 } } })],
        ['an empty canon', encode({ v: 1, bindings: { wsA: { canon: '', at: 1 } } })],
        ['an entry without a time', encode({ v: 1, bindings: { wsA: { canon: X } } })],
    ])('%s is kept byte for byte, honoured for nothing, and an in-memory bind is honoured', async (_name, bytes) => {
        store.files.set(FOLDER_CONSENT_KEY, bytes)
        expect(await hasFolderConsent('wsA', X)).toBe(false)
        expect(await bindFolder('wsB', Y)).toEqual({ ok: true, persisted: false })
        expect(await hasFolderConsent('wsB', Y)).toBe(true)
        expect(store.writes).toEqual([])
        expect([...store.files.get(FOLDER_CONSENT_KEY)!]).toEqual([...bytes])
    })

    test('a fold variant of another workspace canon is refused in-use with that id', async () => {
        await bindFolder('wsA', 'C:\\Work\\Proj')
        expect(await bindFolder('wsB', 'c:\\WORK\\proj')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
        expect(stored()).toEqual({ wsA: 'C:\\Work\\Proj' })
    })

    test('a workspace id that is an object property name is an ordinary key', async () => {
        await bindFolder('__proto__', X)
        expect(await hasFolderConsent('__proto__', X)).toBe(true)
        expect(await hasFolderConsent('constructor', X)).toBe(false)
    })
})

describe('an empty canon and bindings of deleted workspaces (#1918)', () => {
    test('(MC-9282) an empty canon is refused before anything is read or written, so the file stays readable', async () => {
        await bindFolder('wsA', X)
        const before = [...store.files.get(FOLDER_CONSENT_KEY)!]
        const writes = store.writes.length
        expect(await bindFolder('wsB', '')).toEqual({ ok: false, reason: 'bad-canon' })
        expect(await bindFolder('wsA', '')).toEqual({ ok: false, reason: 'bad-canon' })
        expect([...store.files.get(FOLDER_CONSENT_KEY)!]).toEqual(before)
        expect(store.writes.length).toBe(writes)
        expect(fw.calls).toEqual([])
        resetFolderConsentForTests()
        expect(await hasFolderConsent('wsA', X)).toBe(true)
    })

    test('(MC-9282) an empty canon is refused on a fresh device and while the file is unreadable', async () => {
        expect(await bindFolder('wsA', '')).toEqual({ ok: false, reason: 'bad-canon' })
        expect(store.files.has(FOLDER_CONSENT_KEY)).toBe(false)
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        expect(await bindFolder('wsA', '')).toEqual({ ok: false, reason: 'bad-canon' })
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{nope')
    })

    test('(MC-9286) a binding of a workspace that no longer exists does not block a bind of the same folder; its root stays because the new binding holds it', async () => {
        putFile({ gone: X })
        expect(await bindFolder('wsB', X, (id) => id !== 'gone')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsB: X })
        // The canon is held again by the new binding, so it is not forgotten; the set is narrowed to the honoured canons.
        expect(narrowing()).toEqual([['retain', [X]]])
    })

    test('(MC-9286) a nested folder is unblocked too, and the orphan root leaves the native set', async () => {
        putFile({ gone: X, live: Y })
        expect(await bindFolder('wsB', `${X}\\sub`, (id) => id !== 'gone')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ live: Y, wsB: `${X}\\sub` })
        expect(narrowing()).toEqual([['forget', X], ['retain', [Y, `${X}\\sub`]]])
    })

    test('(MC-9286) a live workspace still blocks, and the orphan is then kept untouched', async () => {
        putFile({ gone: `${X}\\sub`, live: X })
        const before = [...store.files.get(FOLDER_CONSENT_KEY)!]
        expect(await bindFolder('wsB', X, (id) => id !== 'gone')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'live' })
        expect([...store.files.get(FOLDER_CONSENT_KEY)!]).toEqual(before)
    })

    test('(MC-9286) without a check, or with a throwing one, every binding is kept', async () => {
        putFile({ gone: X })
        expect(await bindFolder('wsB', X)).toEqual({ ok: false, reason: 'in-use', workspaceId: 'gone' })
        expect(await bindFolder('wsB', X, () => { throw new Error('no store') })).toEqual({ ok: false, reason: 'in-use', workspaceId: 'gone' })
        expect(stored()).toEqual({ gone: X })
    })

    test('(MC-9286) the workspace being bound is never treated as an orphan of itself', async () => {
        putFile({ wsA: X })
        expect(await bindFolder('wsA', `${X}\\sub`, () => false)).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsA: `${X}\\sub` })
        expect(narrowing()).toEqual([['forget', X], ['retain', [`${X}\\sub`]]])
    })

    test('(MC-9286) an orphan that does not overlap the new folder is kept untouched', async () => {
        putFile({ gone: Y })
        expect(await bindFolder('wsB', X, (id) => id !== 'gone')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ gone: Y, wsB: X })
        expect(narrowing()).toEqual([])
    })
})

describe('the one-shot notice flag (C-S3)', () => {
    test('true once after an unreadable file is first read, false after', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        expect(takeFolderConsentNotice()).toBe(false)
        await hasFolderConsent('wsA', X)
        expect(takeFolderConsentNotice()).toBe(true)
        expect(takeFolderConsentNotice()).toBe(false)
        await bindFolder('wsA', X)
        await hasFolderConsent('wsA', X)
        expect(takeFolderConsentNotice()).toBe(false)
    })

    test('false for a readable file and for an absent file', async () => {
        await hasFolderConsent('wsA', X)
        expect(takeFolderConsentNotice()).toBe(false)
        resetFolderConsentForTests()
        putFile({ wsA: X })
        await hasFolderConsent('wsA', X)
        await bindFolder('wsB', Y)
        expect(takeFolderConsentNotice()).toBe(false)
    })

    test('true once when a stored value turns unreadable under a loaded page', async () => {
        putFile({ wsA: X })
        expect(await hasFolderConsent('wsA', X)).toBe(true)
        const garbage = new TextEncoder().encode('{nope')
        store.files.set(FOLDER_CONSENT_KEY, garbage)
        expect(await bindFolder('wsB', Y)).toEqual({ ok: true, persisted: false })
        expect(takeFolderConsentNotice()).toBe(true)
        expect(takeFolderConsentNotice()).toBe(false)
        expect([...store.files.get(FOLDER_CONSENT_KEY)!]).toEqual([...garbage])
    })

    test('a page that loaded readable never reports unreadable before its first call', () => {
        expect(takeFolderConsentNotice()).toBe(false)
    })
})

describe('nesting and equality (F25)', () => {
    test('inner, outer and equal canons of another workspace are refused with its id', async () => {
        await bindFolder('wsA', 'C:\\work\\proj')
        expect(await bindFolder('wsB', 'C:\\work\\proj\\sub')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
        expect(await bindFolder('wsB', 'C:\\work')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
        expect(await bindFolder('wsB', 'C:\\work\\proj')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
    })

    test('a sibling that only shares a name prefix is allowed, also under a verbatim prefix', async () => {
        await bindFolder('wsA', 'C:\\a')
        expect(await bindFolder('wsB', 'C:\\ab')).toEqual({ ok: true, persisted: true })
        await bindFolder('wsC', '\\\\?\\D:\\a')
        expect(await bindFolder('wsD', '\\\\?\\D:\\ab')).toEqual({ ok: true, persisted: true })
    })

    test('a macOS spelling variant is refused, a Linux byte variant is allowed', async () => {
        useOs('macos')
        await bindFolder('wsA', '/Users/u/Proj')
        expect(await bindFolder('wsB', '/users/u/proj')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
        expect(await bindFolder('wsB', '/Users/u/Pro\u0301j')).toEqual({ ok: true, persisted: true })

        resetFolderConsentForTests()
        store.files.clear()
        useOs('linux')
        await bindFolder('wsA', '/home/u/Proj')
        expect(await bindFolder('wsB', '/home/u/proj')).toEqual({ ok: true, persisted: true })
        expect(await bindFolder('wsC', '/home/u/Proj/sub')).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
    })

    test('a workspace may rebind to an inner folder of its own old canon', async () => {
        await bindFolder('wsA', 'C:\\work\\proj')
        expect(await bindFolder('wsA', 'C:\\work\\proj\\sub')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsA: 'C:\\work\\proj\\sub' })
    })

    test('the identity fold keeps components, drops empty ones and folds only where the volume does', () => {
        expect(folderIdentityFold('C:\\Work\\A', 'windows')).toEqual(['c:', 'work', 'a'])
        expect(folderIdentityFold('\\\\?\\C:\\a', 'windows')).toEqual(['?', 'c:', 'a'])
        expect(folderIdentityFold('/Users/A/', 'macos')).toEqual(['users', 'a'])
        expect(folderIdentityFold('/Users/A', 'linux')).toEqual(['Users', 'A'])
        expect(folderIdentityFold('/Users\\A', null)).toEqual(['users', 'a'])
        expect(folderIdentityFold('/', 'linux')).toEqual([])
    })
})

describe('the restore seal (F32a, C-S2, C-S2b)', () => {
    test('under the seal bind and unbind answer sealed without throwing, nothing is honoured, and a release reopens', async () => {
        await bindFolder('wsA', X)
        const clear = await clearFolderConsentForRestore()
        expect(clear.ok).toBe(true)
        expect(await hasFolderConsent('wsA', X)).toBe(false)
        expect(await getFolderConsent('wsA')).toBeNull()
        expect(await bindFolder('wsB', Y)).toEqual({ ok: false, reason: 'sealed' })
        expect(await unbindFolder('wsA')).toEqual({ ok: false, reason: 'sealed' })
        expect(await removeWorkspaceFolderConsent('wsA')).toEqual({ ok: false, reason: 'sealed' })
        if (clear.ok) {
            clear.release()
        }
        expect(await bindFolder('wsB', Y)).toEqual({ ok: true, persisted: true })
        expect(await hasFolderConsent('wsB', Y)).toBe(true)
    })

    test('a bind queued behind a running step when the seal is set resolves sealed, forgets its pick, and the file ends empty', async () => {
        await hasFolderConsent('wsA', X)
        let release!: () => void
        const hold = new Promise<void>((resolve) => { release = resolve })
        const original = store.read.bind(store)
        let held = true
        store.read = async (key: string) => {
            if (held) {
                held = false
                await hold
            }
            return await original(key)
        }
        const first = bindFolder('wsA', X)
        // The first step is past its seal check and waits on the held read.
        await new Promise((resolve) => setTimeout(resolve, 0))
        const queued = bindFolder('wsB', Y)
        const clearing = clearFolderConsentForRestore()
        release()
        expect(await first).toEqual({ ok: true, persisted: true })
        expect(await queued).toEqual({ ok: false, reason: 'sealed' })
        expect((await clearing).ok).toBe(true)
        expect(narrowing()).toContainEqual(['forget', Y])
        expect(stored()).toEqual({})
    })

    test('a bind refused on entry by the seal still narrows the native set on the chain', async () => {
        const clear = await clearFolderConsentForRestore()
        fw.calls.length = 0
        expect(await bindFolder('wsB', Y)).toEqual({ ok: false, reason: 'sealed' })
        expect(narrowing()).toEqual([['forget', Y], ['retain', []]])
        if (clear.ok) {
            clear.release()
        }
    })
})

describe('the native set follows every refusal and unbind (F39, F39b)', () => {
    test('an in-use refusal forgets the picked canon and retains the loaded canons', async () => {
        await bindFolder('wsA', 'C:\\work\\proj')
        expect(await bindFolder('wsB', 'C:\\work\\proj\\sub')).toMatchObject({ ok: false, reason: 'in-use' })
        expect(narrowing()).toEqual([['forget', 'C:\\work\\proj\\sub'], ['retain', ['C:\\work\\proj']]])
    })

    test('in unwritable mode the refusal forgets but does not retain', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        await bindFolder('wsA', 'C:\\work\\proj')
        expect(await bindFolder('wsB', 'C:\\work\\proj\\sub')).toMatchObject({ ok: false, reason: 'in-use' })
        expect(narrowing()).toEqual([['forget', 'C:\\work\\proj\\sub']])
    })

    test('not-saved refuses, binds nothing, and forgets the pick', async () => {
        store.failWrite = (key) => key === FOLDER_CONSENT_KEY ? new Error('disk full') : null
        expect(await bindFolder('wsA', X)).toEqual({ ok: false, reason: 'not-saved' })
        expect(await hasFolderConsent('wsA', X)).toBe(false)
        expect(narrowing()).toEqual([['forget', X], ['retain', []]])
    })

    test('an equal-canon refusal does not forget the canon the other workspace holds (F39b)', async () => {
        await bindFolder('wsA', X)
        expect(await bindFolder('wsB', X)).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsA' })
        expect(narrowing()).toEqual([['retain', [X]]])
    })

    test('unbind forgets the canon and retains the rest; a second unbind makes no native call', async () => {
        await bindFolder('wsA', X)
        await bindFolder('wsB', Y)
        expect(await unbindFolder('wsA')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsB: Y })
        expect(narrowing()).toEqual([['forget', X], ['retain', [Y]]])
        fw.calls.length = 0
        expect(await unbindFolder('wsA')).toEqual({ ok: true, persisted: true })
        expect(fw.calls).toEqual([])
    })

    test('in unwritable mode unbind drops the in-memory bind, keeps the bytes, and only forgets', async () => {
        const garbage = new TextEncoder().encode('{nope')
        store.files.set(FOLDER_CONSENT_KEY, garbage)
        await bindFolder('wsA', X)
        expect(await unbindFolder('wsA')).toEqual({ ok: true, persisted: false })
        expect(await hasFolderConsent('wsA', X)).toBe(false)
        expect(narrowing()).toEqual([['forget', X]])
        expect([...store.files.get(FOLDER_CONSENT_KEY)!]).toEqual([...garbage])
    })

    test('unbind with a failing write keeps the binding and makes no native call', async () => {
        await bindFolder('wsA', X)
        store.failWrite = () => new Error('disk full')
        expect(await unbindFolder('wsA')).toEqual({ ok: false, reason: 'not-saved' })
        expect(await hasFolderConsent('wsA', X)).toBe(true)
        expect(fw.calls).toEqual([])
    })

    test('removeWorkspaceFolderConsent is the unbind path', async () => {
        await bindFolder('wsA', X)
        expect(await removeWorkspaceFolderConsent('wsA')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({})
        expect(narrowing()).toEqual([['forget', X], ['retain', []]])
    })

    test('unbind forgets the canon the step read, not the one the caller saw when it asked', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        await bindFolder('wsA', X)
        fw.calls.length = 0
        const rebinding = bindFolder('wsA', Y)
        const unbinding = unbindFolder('wsA')
        await rebinding
        await unbinding
        expect(narrowing()).toEqual([['forget', X], ['forget', Y]])
    })

    test('a failed or rejected native call never changes the consent result', async () => {
        await bindFolder('wsA', X)
        fw.reply = () => new RejectWith('io')
        expect(await unbindFolder('wsA')).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({})
        const warnings = vi.mocked(console.warn).mock.calls.flat().join(' ')
        expect(warnings).not.toContain(X)
        fw.reply = () => { throw new Error('boom') }
        await bindFolder('wsA', X)
        expect(await bindFolder('wsA', Y)).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsA: Y })
    })
})

describe('rebind replaces (F39c)', () => {
    test('in loaded mode the file holds the new canon, the old canon is forgotten, then the loaded canons retained', async () => {
        await bindFolder('wsA', X)
        await bindFolder('wsB', 'C:\\other')
        fw.calls.length = 0
        expect(await bindFolder('wsA', Y)).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsA: Y, wsB: 'C:\\other' })
        expect(narrowing()).toEqual([['forget', X], ['retain', [Y, 'C:\\other']]])
    })

    test('in unwritable mode the old canon is forgotten and nothing is retained', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        await bindFolder('wsA', X)
        expect(await bindFolder('wsA', Y)).toEqual({ ok: true, persisted: false })
        expect(await hasFolderConsent('wsA', Y)).toBe(true)
        expect(narrowing()).toEqual([['forget', X]])
    })

    test('the same canon is a no-op: ok, no native call, no write', async () => {
        await bindFolder('wsA', X)
        const writes = store.writes.length
        expect(await bindFolder('wsA', X)).toEqual({ ok: true, persisted: true })
        expect(fw.calls).toEqual([])
        expect(store.writes.length).toBe(writes)
    })

    test('a replace whose write fails keeps the old binding and forgets only the new pick', async () => {
        await bindFolder('wsA', X)
        store.failWrite = (key) => key === FOLDER_CONSENT_KEY ? new Error('disk full') : null
        expect(await bindFolder('wsA', Y)).toEqual({ ok: false, reason: 'not-saved' })
        expect(stored()).toEqual({ wsA: X })
        expect(await hasFolderConsent('wsA', X)).toBe(true)
        expect(narrowing()).toEqual([['forget', Y], ['retain', [X]]])
    })

    test('loaded mode, a seeded file naming X for A and B: replacing A does not forget X', async () => {
        putFile({ wsA: X, wsB: X })
        expect(await bindFolder('wsA', Y)).toEqual({ ok: true, persisted: true })
        expect(stored()).toEqual({ wsA: Y, wsB: X })
        expect(narrowing()).toEqual([['retain', [Y, X]]])
    })

    test('a replace refused in-use keeps the old binding, skips forgetting the held pick and never forgets the old canon', async () => {
        await bindFolder('wsA', X)
        await bindFolder('wsB', Y)
        fw.calls.length = 0
        expect(await bindFolder('wsA', Y)).toEqual({ ok: false, reason: 'in-use', workspaceId: 'wsB' })
        expect(await hasFolderConsent('wsA', X)).toBe(true)
        expect(stored()).toEqual({ wsA: X, wsB: Y })
        expect(narrowing()).toEqual([['retain', [X, Y]]])
    })
})

describe('the restore clear (C-CLR)', () => {
    test('on a desktop: seal, forget_all, then an empty v1 write, also over an unreadable file', async () => {
        const events: string[] = []
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        store.failWrite = (key) => { events.push(`write ${key}`); return null }
        fw.reply = (cmd) => { events.push(cmd); return {} }
        const clearing = clearFolderConsentForRestore()
        expect(await bindFolder('wsA', X)).toEqual({ ok: false, reason: 'sealed' })
        const result = await clearing
        expect(result.ok).toBe(true)
        expect(events.indexOf('folder_grants_revoke_all')).toBeGreaterThanOrEqual(0)
        expect(events.indexOf('folder_forget_all')).toBeGreaterThan(events.indexOf('folder_grants_revoke_all'))
        expect(events.indexOf(`write ${FOLDER_CONSENT_KEY}`)).toBeGreaterThan(events.indexOf('folder_forget_all'))
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
        if (result.ok) {
            result.release()
        }
        expect(await bindFolder('wsA', X)).toEqual({ ok: true, persisted: true })
    })

    test('a newer file is overwritten by the clear', async () => {
        store.files.set(FOLDER_CONSENT_KEY, encode({ v: 2, bindings: {} }))
        const result = await clearFolderConsentForRestore()
        expect(result.ok).toBe(true)
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
    })

    test('a failed forget_all writes nothing and releases the seal', async () => {
        await bindFolder('wsA', X)
        store.writes.length = 0
        // Only forget_all fails: a blanket rejection would stop at the grants revoke first and no longer test forget_all.
        fw.reply = (cmd) => cmd === 'folder_forget_all' ? new RejectWith('io') : defaultFolderReply(cmd)
        const result = await clearFolderConsentForRestore()
        expect(result).toEqual({ ok: false, detail: 'folder_forget_all: io' })
        expect(store.writes).toEqual([])
        expect(stored()).toEqual({ wsA: X })
        expect(await hasFolderConsent('wsA', X)).toBe(true)
    })

    test('a store write that throws is a failed clear and releases the seal', async () => {
        store.failWrite = () => new Error('disk full')
        const result = await clearFolderConsentForRestore()
        expect(result).toEqual({ ok: false, detail: 'disk full' })
        store.failWrite = null
        expect(await bindFolder('wsA', X)).toEqual({ ok: true, persisted: true })
    })

    test('with no Tauri shell at all no folder command is sent and the file is still emptied', async () => {
        // Uninstalling the wire leaves no operating-system plugin and no invoke: any folder command would fail the clear.
        fw.uninstall()
        putFile({ wsA: X })
        const result = await clearFolderConsentForRestore()
        expect(result.ok).toBe(true)
        expect(fw.calls).toEqual([])
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
    })

    test.each([
        ['unset', { kind: 'unset' }],
        ['store2', { kind: 'store2' }],
    ] as const)('T-S2a2 android restore clear sends only folder_forget_all, never a grant command (mode %s)', async (_name, mode) => {
        useOs('android')
        setPageStorageMode(mode as never)
        putFile({ wsA: SAF_A })

        const result = await clearFolderConsentForRestore()

        expect(result.ok).toBe(true)
        expect(fw.names()).toEqual(['folder_forget_all'])
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
    })

    test('T-S2a2b android folder-unsupported from forget_all counts as cleared; io writes nothing', async () => {
        useOs('android')
        putFile({ wsA: SAF_A })
        fw.reply = (cmd) => cmd === 'folder_forget_all' ? new RejectWith('folder-unsupported') : defaultFolderReply(cmd)
        expect((await clearFolderConsentForRestore()).ok).toBe(true)
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')

        putFile({ wsA: SAF_A })
        const before = Array.from(store.files.get(FOLDER_CONSENT_KEY)!)
        fw.reply = (cmd) => cmd === 'folder_forget_all' ? new RejectWith('io') : defaultFolderReply(cmd)
        expect(await clearFolderConsentForRestore()).toEqual({ ok: false, detail: 'folder_forget_all: io' })
        expect(Array.from(store.files.get(FOLDER_CONSENT_KEY)!)).toEqual(before)
    })

    test('T-S2a3 the android restore clear never sends folder_grants_revoke_all', async () => {
        useOs('android')
        putFile({ wsA: SAF_A })
        await clearFolderConsentForRestore()
        expect(fw.callsOf('folder_grants_revoke_all')).toEqual([])
    })
})

describe('availability (C-AV)', () => {
    test.each([
        ['windows', true],
        ['linux', true],
        ['macos', true],
        ['android', true],
    ] as const)('%s with a store2 page is %s, and never with another storage mode', (os, expected) => {
        useOs(os)
        setPageStorageMode({ kind: 'store2' })
        expect(folderAvailable()).toBe(expected)
        setPageStorageMode({ kind: 'unset' })
        expect(folderAvailable()).toBe(false)
    })
})

const P = 'C:\\work\\picked'
const PICKED = { cancelled: false, canon: P, label: 'picked', kept: true }

/** The page's native allow set is retained once, on the first consent call (A4). */
describe('the first-load allow-set reconcile', () => {
    beforeEach(() => {
        setPageStorageMode({ kind: 'store2' })
    })

    test('RR2 first_load_retains_only_bound_canons', async () => {
        putFile({ w1: X })

        expect(await getFolderConsent('w1')).toBe(X)

        expect(narrowing()).toEqual([['retain', [X]]])
    })

    test.each([
        ['an absent file', () => { /* nothing stored */ }],
        ['an empty v1 file', () => putFile({})],
    ])('RR2-A4 first_load_with_no_bindings_retains_empty (%s)', async (_label, arrange) => {
        arrange()

        expect(await getFolderConsent('w1')).toBeNull()

        expect(narrowing()).toEqual([['retain', []]])
    })

    test('R1 reconcile_runs_once_per_page', async () => {
        putFile({ w1: X })
        fw.reply = (cmd) => cmd === 'folder_pick' ? PICKED : defaultFolderReply(cmd)

        await getFolderConsent('w1')
        await getFolderConsent('w1')
        await pickWorkspaceFolder()
        await bindFolder('w2', Y)

        expect(fw.callsOf('folder_retain').filter((call) => (call.args as { keep: string[] }).keep.length === 1)).toHaveLength(1)
        expect(narrowing()).toEqual([['retain', [X]], ['folder_pick']])
    })

    test('R2 unwritable_first_load_never_retains', async () => {
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))

        expect(await getFolderConsent('w1')).toBeNull()
        fw.reply = (cmd) => cmd === 'folder_pick' ? PICKED : defaultFolderReply(cmd)
        await pickWorkspaceFolder()

        expect(fw.callsOf('folder_retain')).toEqual([])
    })

    test('R3 sealed_first_load_skips_retain_and_pick_runs_owed_reconcile', async () => {
        putFile({ w1: X })
        fw.reply = (cmd) => {
            if (cmd === 'folder_grants_revoke_all') {
                return new RejectWith('io')
            }
            return cmd === 'folder_pick' ? PICKED : defaultFolderReply(cmd)
        }

        const cleared = await clearFolderConsentForRestore()
        expect(cleared).toEqual({ ok: false, detail: 'folder_grants_revoke_all: io' })
        expect(fw.names()).toEqual(['folder_grants_revoke_all'])

        await pickWorkspaceFolder()

        expect(narrowing()).toEqual([['folder_grants_revoke_all'], ['retain', [X]], ['folder_pick']])
    })

    test('R4 no retain off store2; android store2 retains and checks', async () => {
        setPageStorageMode({ kind: 'unset' })
        putFile({ w1: X })
        expect(await getFolderConsent('w1')).toBe(X)
        expect(fw.calls).toEqual([])

        // An Android store2 page retains its saf: binding and checks its root once at load.
        resetFolderConsentForTests()
        setPageStorageMode({ kind: 'store2' })
        useOs('android')
        putFile({ w1: SAF_A })
        expect(await getFolderConsent('w1')).toBe(SAF_A)
        expect(narrowing()).toEqual([['retain', [SAF_A]], ['folder_check_root']])
        expect(fw.callsOf('folder_check_root')[0].args).toEqual({ root: SAF_A })
    })

    test('R4b the android unset leg stays call-free', async () => {
        setPageStorageMode({ kind: 'unset' })
        useOs('android')
        putFile({ w1: SAF_A })
        expect(await getFolderConsent('w1')).toBe(SAF_A)
        expect(fw.calls).toEqual([])
    })

    test('R5 failed_retain_never_changes_consent_result', async () => {
        putFile({ w1: X })
        fw.reply = (cmd) => cmd === 'folder_retain' ? new RejectWith('io') : defaultFolderReply(cmd)

        expect(await getFolderConsent('w1')).toBe(X)
        expect(await hasFolderConsent('w1', X)).toBe(true)
        expect(await bindFolder('w2', Y)).toEqual({ ok: true, persisted: true })
    })

    test('RR2b pick_then_first_bind_keeps_the_picked_root', async () => {
        putFile({ w1: X })
        fw.reply = (cmd) => cmd === 'folder_pick' ? PICKED : defaultFolderReply(cmd)

        const picked = await pickWorkspaceFolder()
        expect(picked).toEqual({ ok: true, ...PICKED })
        expect(await bindFolder('w2', P)).toEqual({ ok: true, persisted: true })
        expect(await unbindFolder('w1')).toEqual({ ok: true, persisted: true })

        const order = narrowing()
        expect(order[0]).toEqual(['retain', [X]])
        expect(order[1]).toEqual(['folder_pick'])
        // The unbind narrows to the honoured bindings, and the picked root is one of them.
        expect(order.slice(2)).toEqual([['forget', X], ['retain', [P]]])
    })

    test('R6 pick_waits_for_a_held_reconcile', async () => {
        putFile({ w1: X })
        let release: (value: unknown) => void = () => { }
        const held = new Promise((resolve) => { release = resolve })
        fw.reply = (cmd) => {
            if (cmd === 'folder_retain') {
                return held
            }
            return cmd === 'folder_pick' ? PICKED : defaultFolderReply(cmd)
        }

        const picking = pickWorkspaceFolder()
        await vi.waitFor(() => expect(fw.names()).toEqual(['folder_retain']))
        await new Promise((resolve) => setTimeout(resolve, 20))
        expect(fw.names()).toEqual(['folder_retain'])

        release({ roots: 1, kept: true })
        expect((await picking).ok).toBe(true)
        expect(fw.names()).toEqual(['folder_retain', 'folder_pick'])
    })

    test('a pick that throws answers io', async () => {
        fw.reply = (cmd) => cmd === 'folder_pick' ? new RejectWith({ weird: true }) : defaultFolderReply(cmd)

        expect(await pickWorkspaceFolder()).toEqual({ ok: false, code: 'io' })
    })
})

describe('the restore clear revokes the grants first (T2)', () => {
    test.each([
        ['unset', { kind: 'unset' }],
        ['read-only', { kind: 'read-only' }],
        ['store2', { kind: 'store2' }],
    ] as const)('T2a restore_clear_revokes_grants_before_forget_all_on_any_desktop_page (mode %s)', async (_name, mode) => {
        putFile({ wsA: X })
        setPageStorageMode(mode as never)

        const result = await clearFolderConsentForRestore()

        expect(result.ok).toBe(true)
        expect(fw.names()).toEqual(['folder_grants_revoke_all', 'folder_forget_all'])
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
    })

    test('T2b failed_grant_revoke_fails_the_clear', async () => {
        putFile({ wsA: X })
        const before = Array.from(store.files.get(FOLDER_CONSENT_KEY)!)
        fw.reply = (cmd) => cmd === 'folder_grants_revoke_all' ? new RejectWith('io') : defaultFolderReply(cmd)

        const result = await clearFolderConsentForRestore()

        expect(result).toEqual({ ok: false, detail: 'folder_grants_revoke_all: io' })
        expect(fw.names()).toEqual(['folder_grants_revoke_all'])
        expect(Array.from(store.files.get(FOLDER_CONSENT_KEY)!)).toEqual(before)
        expect(await bindFolder('wsB', Y)).toEqual({ ok: true, persisted: true })
    })
})

describe('an unbind never calls a grant command (T7b)', () => {
    test('T7b unbind_never_calls_grant_commands', async () => {
        setPageStorageMode({ kind: 'store2' })

        await bindFolder('w1', X)
        await bindFolder('w2', Y)
        await unbindFolder('w1')
        await removeWorkspaceFolderConsent('w2')
        await bindFolder('w3', '\\\\srv\\share\\a')
        await dropOrphanShareBindings(() => false)

        expect(fw.names().filter((name) => /^folder_(grant|run|page_reset)/.test(name))).toEqual([])
        expect(fw.names().length).toBeGreaterThan(0)
    })
})

const SAF_PICK = { cancelled: false, canon: SAF_A, label: 'RisuSafSelftest', kept: true }

/** Android store2 wire whose pick answers SAF_A and whose check_root answers per canon (a code rejects, the rest are ok). */
function androidWire(codes: Record<string, string> = {}): void {
    setPageStorageMode({ kind: 'store2' })
    useOs('android')
    fw.reply = (cmd, args) => {
        if (cmd === 'folder_check_root') {
            const code = codes[(args as { root: string }).root]
            return code === undefined ? { ok: true } : new RejectWith(code)
        }
        return cmd === 'folder_pick' ? SAF_PICK : defaultFolderReply(cmd)
    }
}

function pickArgs(): unknown {
    return fw.callsOf('folder_pick')[0].args
}

describe('the android pick sends the picking workspace\'s own canon as replacing (T-S2h2)', () => {
    test('T-S2h2 (1) a bound workspace sends replacing = its honoured canon', async () => {
        androidWire()
        putFile({ w1: SAF_A, w2: SAF_B })

        await pickWorkspaceFolder('w1')

        expect(pickArgs()).toEqual({ replacing: SAF_A })
    })

    test('T-S2h2 (2) an unbound workspace sends no replacing key', async () => {
        androidWire()
        putFile({ w1: SAF_A, w2: SAF_B })

        await pickWorkspaceFolder('w3')
        expect(pickArgs() ?? {}).not.toHaveProperty('replacing')
    })

    test('T-S2h2 (3) a binding that is not a well-formed saf canon sends no replacing', async () => {
        androidWire()
        putFile({ w1: 'C:\\x', w2: 'saf:ABC', w3: `saf:${'A1'.repeat(16)}` })

        for (const id of ['w1', 'w2', 'w3']) {
            fw.calls.length = 0
            await pickWorkspaceFolder(id)
            expect(pickArgs() ?? {}).not.toHaveProperty('replacing')
        }
    })

    test('T-S2h2 (4) the desktop wire sends no replacing and reads the record no more than today', async () => {
        setPageStorageMode({ kind: 'store2' })
        fw.reply = (cmd) => cmd === 'folder_pick' ? PICKED : defaultFolderReply(cmd)
        putFile({ w1: X })

        await pickWorkspaceFolder('w1')

        expect(pickArgs() ?? {}).not.toHaveProperty('replacing')
        expect(store.reads.filter((key) => key === FOLDER_CONSENT_KEY)).toHaveLength(1)
        expect(narrowing()).toEqual([['retain', [X]], ['folder_pick']])
    })
})

describe('the android pre-pick retain comes from the step\'s own read (T-S2m)', () => {
    async function loadedThenPick(arrange: () => void = () => { }): Promise<unknown[]> {
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        const from = fw.calls.length
        arrange()
        await pickWorkspaceFolder('w1')
        return narrowing().slice(from)
    }

    test('L1 a loaded record retains its canons, then picks with replacing', async () => {
        androidWire()
        expect(await loadedThenPick()).toEqual([['retain', [SAF_A]], ['folder_pick']])
        expect(pickArgs()).toEqual({ replacing: SAF_A })
    })

    test('L2 a second read that throws sends no retain and no replacing, and raises the notice', async () => {
        androidWire()
        const slice = await loadedThenPick(() => {
            store.failRead = (key) => key === FOLDER_CONSENT_KEY ? new Error('transient') : null
        })
        expect(slice).toEqual([['folder_pick']])
        expect(pickArgs() ?? {}).not.toHaveProperty('replacing')
        expect(takeFolderConsentNotice()).toBe(true)
    })

    test('L3 a second read that is undecodable sends no retain and no replacing', async () => {
        androidWire()
        const slice = await loadedThenPick(() => {
            store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        })
        expect(slice).toEqual([['folder_pick']])
        expect(pickArgs() ?? {}).not.toHaveProperty('replacing')
    })

    test('L4 a store that was unwritable from the load sends no retain', async () => {
        androidWire()
        store.failRead = (key) => key === FOLDER_CONSENT_KEY ? new Error('first read') : null
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        store.failRead = null
        const from = fw.calls.length
        await pickWorkspaceFolder('w1')
        expect(narrowing().slice(from)).toEqual([['folder_pick']])
    })

    test('L5 a sealed store sends no retain, and the pick still goes on with replacing', async () => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        const from = fw.calls.length
        const base = fw.reply
        fw.reply = (cmd, args, options) => cmd === 'folder_forget_all' ? new RejectWith('io') : base(cmd, args, options)
        const cleared = await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
        expect(cleared.ok).toBe(false)

        await pickWorkspaceFolder('w1')

        expect(narrowing().slice(from)).toEqual([['folder_forget_all'], ['folder_pick']])
        expect(pickArgs()).toEqual({ replacing: SAF_A })
    })
})

describe('discardPickedFolder (stale or orphan pick answers)', () => {
    test('forgets a canon no binding holds, then retains the honoured set', async () => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        const from = fw.calls.length

        await discardPickedFolder(SAF_B)

        expect(narrowing().slice(from)).toEqual([['forget', SAF_B], ['retain', [SAF_A]]])
    })

    test('does not forget a canon an honoured binding holds', async () => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        const from = fw.calls.length

        await discardPickedFolder(SAF_A)

        expect(narrowing().slice(from)).toEqual([['retain', [SAF_A]]])
    })

    test('a record that could not be read in the step sends nothing and never throws', async () => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        const from = fw.calls.length
        store.failRead = (key) => key === FOLDER_CONSENT_KEY ? new Error('transient') : null

        await expect(discardPickedFolder(SAF_B)).resolves.toBeUndefined()

        expect(narrowing().slice(from)).toEqual([])
    })
})

describe('the android load reconcile (T-S2c)', () => {
    beforeEach(() => {
        putFile({ w1: SAF_A, w2: SAF_B })
    })

    test('only not-consented unbinds; the tier row goes, the journal and the native set are untouched', async () => {
        androidWire({ [SAF_A]: 'not-consented' })
        store.files.set(FOLDER_UNDO_INDEX_KEY, new TextEncoder().encode('journal'))

        expect(await getFolderConsent('w1')).toBeNull()
        expect(await getFolderConsent('w2')).toBe(SAF_B)

        expect(stored()).toEqual({ w2: SAF_B })
        expect(h.tierDrops).toEqual(['w1'])
        expect(store.deletes).toEqual([])
        expect(text(store.files.get(FOLDER_UNDO_INDEX_KEY)!)).toBe('journal')
        expect(fw.names().filter((name) => name === 'folder_forget' || name === 'folder_forget_all')).toEqual([])
        expect(fw.callsOf('folder_retain')).toHaveLength(1)
    })

    test.each(['io', 'not-saved', 'root-revoked', 'root-missing'])('%s keeps the binding', async (code) => {
        androidWire({ [SAF_A]: code, [SAF_B]: code })

        expect(await getFolderConsent('w1')).toBe(SAF_A)
        expect(await getFolderConsent('w2')).toBe(SAF_B)
        expect(store.writes).toEqual([])
        expect(h.tierDrops).toEqual([])
    })

    test('a failed write keeps every binding in memory and on disk, and it runs once', async () => {
        androidWire({ [SAF_A]: 'not-consented' })
        store.failWrite = () => new Error('disk full')

        expect(await getFolderConsent('w1')).toBe(SAF_A)
        expect(await getFolderConsent('w1')).toBe(SAF_A)

        expect(stored()).toEqual({ w1: SAF_A, w2: SAF_B })
        expect(fw.callsOf('folder_check_root')).toHaveLength(2)
    })

    test('it does not run when the store is unwritable, off store2 or on the desktop', async () => {
        androidWire({ [SAF_A]: 'not-consented' })
        setPageStorageMode({ kind: 'unset' })
        expect(await getFolderConsent('w1')).toBe(SAF_A)
        expect(fw.callsOf('folder_check_root')).toEqual([])

        resetFolderConsentForTests()
        setPageStorageMode({ kind: 'store2' })
        store.files.set(FOLDER_CONSENT_KEY, new TextEncoder().encode('{nope'))
        expect(await getFolderConsent('w1')).toBeNull()
        expect(fw.callsOf('folder_check_root')).toEqual([])

        resetFolderConsentForTests()
        putFile({ w1: SAF_A })
        useOs('windows')
        setPageStorageMode({ kind: 'store2' })
        expect(await getFolderConsent('w1')).toBe(SAF_A)
        expect(fw.callsOf('folder_check_root')).toEqual([])
    })

    test('E4 a write that throws and a tier row that throws never reject the load, and a later bind works', async () => {
        androidWire({ [SAF_A]: 'not-consented' })
        store.failWrite = () => new Error('disk full')
        h.tierThrows = true

        await expect(getFolderConsent('w1')).resolves.toBe(SAF_A)

        store.failWrite = null
        expect(await bindFolder('w3', Y)).toEqual({ ok: true, persisted: true })
    })

    test('seal leg: a restore that seals during the checks is not followed by a reconcile write', async () => {
        androidWire({ [SAF_A]: 'not-consented' })
        let release: (value: unknown) => void = () => { }
        const held = new Promise((resolve) => { release = resolve })
        const base = fw.reply
        fw.reply = (cmd, args, options) => cmd === 'folder_check_root' && (args as { root: string }).root === SAF_A ? held : base(cmd, args, options)

        // The load is started by a chain step (a pick), so the clear queues behind it instead of racing it.
        const loading = pickWorkspaceFolder('w1')
        await vi.waitFor(() => expect(fw.callsOf('folder_check_root').length).toBeGreaterThan(0))
        const clearing = clearFolderConsentForRestore()
        release(new RejectWith('not-consented'))
        await loading
        expect((await clearing).ok).toBe(true)

        expect(store.writes).toEqual([FOLDER_CONSENT_KEY])
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
        expect(h.tierDrops).toEqual([])
    })
})

describe('forgetAllFolders (T-S2t)', () => {
    test('T-S2t forget_all, then an empty record; tier rows dropped, journal untouched, dropped ids returned', async () => {
        androidWire()
        putFile({ w1: SAF_A, w2: SAF_B })
        store.files.set(FOLDER_UNDO_INDEX_KEY, new TextEncoder().encode('journal'))
        await getFolderConsent('w1')
        const from = fw.calls.length

        const result = await forgetAllFolders()

        expect(result).toEqual({ ok: true, dropped: ['w1', 'w2'], persisted: true })
        expect(narrowing().slice(from)).toEqual([['folder_forget_all']])
        expect(text(store.files.get(FOLDER_CONSENT_KEY)!)).toBe('{"v":1,"bindings":{}}')
        expect(h.tierDrops.sort()).toEqual(['w1', 'w2'])
        expect(store.deletes).toEqual([])
        expect(text(store.files.get(FOLDER_UNDO_INDEX_KEY)!)).toBe('journal')
        expect(await getFolderConsent('w1')).toBeNull()
    })

    test.each(['io', 'folder-unsupported'])('T-S2t2 a %s answer writes nothing and keeps the bindings', async (code) => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        store.writes.length = 0
        const base = fw.reply
        fw.reply = (cmd, args, options) => cmd === 'folder_forget_all' ? new RejectWith(code) : base(cmd, args, options)

        expect(await forgetAllFolders()).toEqual({ ok: false, reason: 'native', code })

        expect(store.writes).toEqual([])
        expect(await getFolderConsent('w1')).toBe(SAF_A)
    })

    test('T-S2t2 sealed makes no native call', async () => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        const base = fw.reply
        fw.reply = (cmd, args, options) => cmd === 'folder_forget_all' ? new RejectWith('io') : base(cmd, args, options)
        await clearFolderConsentForRestore({ onFailure: 'keep-sealed' })
        fw.calls.length = 0

        expect(await forgetAllFolders()).toEqual({ ok: false, reason: 'sealed' })
        expect(fw.calls).toEqual([])
    })

    test('T-S2t2 the windows wire answers unsupported with no native call and no write', async () => {
        setPageStorageMode({ kind: 'store2' })
        putFile({ w1: X })

        expect(await forgetAllFolders()).toEqual({ ok: false, reason: 'unsupported' })

        expect(fw.callsOf('folder_forget_all')).toEqual([])
        expect(store.writes).toEqual([])
    })

    test('T-S2t3 a record write that fails answers persisted:false, keeps the binding, and the next load unbinds it', async () => {
        androidWire()
        putFile({ w1: SAF_A })
        await getFolderConsent('w1')
        store.failWrite = () => new Error('disk full')

        expect(await forgetAllFolders()).toEqual({ ok: true, dropped: ['w1'], persisted: false })
        expect(await getFolderConsent('w1')).toBe(SAF_A)

        store.failWrite = null
        resetFolderConsentForTests()
        fw.reply = (cmd, args) => cmd === 'folder_check_root' ? new RejectWith('not-consented') : defaultFolderReply(cmd)
        expect(await getFolderConsent('w1')).toBeNull()
        expect(stored()).toEqual({})
    })

    test('T-S2t3 memory leg: an unreadable store keeps its bytes and the in-memory binds die', async () => {
        androidWire()
        const bad = new TextEncoder().encode('{nope')
        store.files.set(FOLDER_CONSENT_KEY, bad)
        expect(await bindFolder('w9', SAF_A)).toEqual({ ok: true, persisted: false })

        expect(await forgetAllFolders()).toEqual({ ok: true, dropped: ['w9'], persisted: false })

        expect(Array.from(store.files.get(FOLDER_CONSENT_KEY)!)).toEqual(Array.from(bad))
        expect(await getFolderConsent('w9')).toBeNull()
    })
})
